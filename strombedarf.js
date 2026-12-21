/*
 * strombedarf.js – Controller der Seite „Zukünftiger Strombedarf“ (#36)
 *
 * Aufgaben: Zustand halten, Eingaben übernehmen, unter `valeri_sb_inputs`
 * speichern, große Zeitreihen in IndexedDB (`valeri_sb`), JSON-Export/-Import
 * mit schemaVersion und Migration, Tabs/Report-Ansicht, Berechnung anstoßen.
 * Rechnen: sb_math.js · Darstellen: sb_ui.js
 *
 * Die Zustandsfunktionen (createDefaultState, migrateState, buildExport …)
 * greifen nicht auf das DOM zu und sind in Node testbar.
 */
(function (root) {
    'use strict';

    var STORAGE_KEY = 'valeri_sb_inputs';
    var SCHEMA_VERSION = 1;
    var APP_ID = 'VALERI Zukünftiger Strombedarf';
    var PVC_APP_ID = 'VALERI PV-Campus Analysator';
    var TABS = ['tab-basis', 'tab-verbraucher', 'tab-waerme', 'tab-ausbau', 'tab-diagramme', 'tab-uebergabe'];
    var SZENARIEN = ['likely', 'worst', 'best'];
    var RECALC_MS = 120;

    /** Statische Datensätze (data/…), per fetch bzw. .js-Spiegel geladen. */
    var DATENSAETZE = ['netzentgelte/2026', 'netzentgelte/2027', 'pv/flaechen', 'wetter/hannover/temperatur', 'slp/gebaeude'];
    var PV_PROFIL_INDEX = 'pv/hannover/index';

    /* ------------------------------------------------------------------ */
    /* Zustand (DOM-frei)                                                   */
    /* ------------------------------------------------------------------ */

    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

    function createDefaultState() {
        return {
            schemaVersion: SCHEMA_VERSION,
            values: {},          // parameterId → Wert (nur Abweichungen von der Vorgabe)
            overrides: {},       // parameterId → { value, source, asOf } für überschriebene gesperrte Werte
            sources: {},         // parameterId → { source, asOf } eigene Quellenangaben
            basis: null,         // Metadaten eines eigenen Basislastgangs (Werte in IndexedDB)
            verbraucher: [],     // neue Verbraucher (sb_verbraucher.js)
            uebergabe: null,     // Metadaten der letzten Übergabe an den PV-Campus
            beispiel: null,      // Kennzeichnung, wenn aus dem Beispielprojekt geladen (#62)
            ui: { activeTab: TABS[0], szenario: 'likely', jahr: null }
        };
    }

    function normalizeState(s) {
        var d = createDefaultState();
        var out = Object.assign({}, d, s);
        out.values = isPlainObject(s.values) ? s.values : {};
        out.overrides = isPlainObject(s.overrides) ? s.overrides : {};
        out.sources = isPlainObject(s.sources) ? s.sources : {};
        out.basis = isPlainObject(s.basis) ? s.basis : null;
        out.uebergabe = isPlainObject(s.uebergabe) ? s.uebergabe : null;
        out.beispiel = isPlainObject(s.beispiel) ? s.beispiel : null;
        var V = root.SBVerbraucher;
        out.verbraucher = Array.isArray(s.verbraucher) ? s.verbraucher.filter(isPlainObject) : [];
        if (V) out.verbraucher = out.verbraucher.map(V.normalize).filter(Boolean);
        out.ui = Object.assign({}, d.ui, isPlainObject(s.ui) ? s.ui : {});
        if (TABS.indexOf(out.ui.activeTab) < 0) out.ui.activeTab = TABS[0];
        if (SZENARIEN.indexOf(out.ui.szenario) < 0) out.ui.szenario = 'likely';
        if (out.ui.jahr !== null && !isFinite(Number(out.ui.jahr))) out.ui.jahr = null;
        out.schemaVersion = SCHEMA_VERSION;
        return out;
    }

    /** Migrationen je Schemaversion: MIGRATIONS[n] hebt einen Zustand von Version n auf n+1. */
    var MIGRATIONS = {};

    function migrateState(raw) {
        if (!isPlainObject(raw)) throw new Error('Ungültiges Format: kein JSON-Objekt.');
        if (raw.app === PVC_APP_ID) throw new Error('Die Datei ist ein Export des PV-Campus Analysators – bitte dort importieren.');
        if (raw.app && raw.app !== APP_ID) throw new Error('Die Datei stammt nicht von dieser Seite (' + raw.app + ').');
        var s = clone(raw);
        if (isPlainObject(s.inputs) && s.app === APP_ID) s = s.inputs;
        var v = s.schemaVersion === undefined ? 1 : Number(s.schemaVersion);
        if (!isFinite(v) || v < 1) throw new Error('Ungültige schemaVersion: ' + s.schemaVersion);
        if (v > SCHEMA_VERSION) throw new Error('Die Datei stammt aus einer neueren Version (schemaVersion ' + v + ', unterstützt: ' + SCHEMA_VERSION + ').');
        while (v < SCHEMA_VERSION) {
            if (!MIGRATIONS[v]) throw new Error('Keine Migration von schemaVersion ' + v + ' vorhanden.');
            s = MIGRATIONS[v](s);
            v++;
        }
        s.schemaVersion = v;
        return normalizeState(s);
    }

    function buildExport(state, now) {
        return { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: (now || new Date()).toISOString(), inputs: clone(state) };
    }
    function serializeState(state) { return JSON.stringify(state); }
    function deserializeState(text) { return migrateState(JSON.parse(text)); }

    /* ------------------------------------------------------------------ */
    /* Browser-Teil                                                        */
    /* ------------------------------------------------------------------ */

    var hasDOM = typeof document !== 'undefined' && typeof document.getElementById === 'function';
    var state = createDefaultState();
    var results = null;
    var listeners = [];
    var context = { cache: {}, zeitreihen: {}, pvc: null };

    function getState() { return state; }
    function getResults() { return results; }
    function onUpdate(fn) { listeners.push(fn); }

    function save() {
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, serializeState(state));
        } catch (e) {
            showStatus('Speichern im Browser fehlgeschlagen: ' + e.message, 'error');
        }
    }
    function load() {
        try {
            var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
            if (raw) return deserializeState(raw);
        } catch (e) {
            showStatus('Gespeicherte Eingaben konnten nicht gelesen werden (' + e.message + ') – Vorgabewerte geladen.', 'error');
        }
        return createDefaultState();
    }

    function setState(next, opts) {
        state = next;
        save();
        if (!opts || opts.recalc !== false) scheduleRecalculate();
    }

    var recalcTimer = null;
    function scheduleRecalculate() {
        if (hasDOM) {
            var st = document.getElementById('sb-cockpit-status');
            if (st) { st.textContent = '⟳ rechnet …'; st.className = 'pvc-rs-status rechnet'; }
        }
        clearTimeout(recalcTimer);
        recalcTimer = setTimeout(recalculate, RECALC_MS);
    }

    function recalculate() {
        clearTimeout(recalcTimer);
        var t0 = Date.now();
        try {
            results = root.SBMath.computeAll(state, context);
        } catch (e) {
            results = { ok: false, fehler: e.message, hinweise: [] };
            if (typeof console !== 'undefined') console.error(e);
        }
        results.rechenzeitMs = Date.now() - t0;
        listeners.forEach(function (fn) { fn(state, results); });
        return results;
    }

    function showStatus(msg, kind) {
        if (!hasDOM) return;
        var el = document.getElementById('sb-status');
        if (!el) return;
        el.textContent = msg || '';
        el.className = 'pvc-status' + (msg ? ' visible ' + (kind || 'info') : '');
        if (msg && kind !== 'error') {
            clearTimeout(showStatus._t);
            showStatus._t = setTimeout(function () { el.className = 'pvc-status'; el.textContent = ''; }, 6000);
        }
    }

    function openTab(tabId) {
        if (!hasDOM || TABS.indexOf(tabId) < 0) return;
        if (document.body.classList.contains('report-mode')) return;
        TABS.forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.classList.toggle('active', id === tabId);
        });
        document.querySelectorAll('#sb-tabs .tab-link').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-tab') === tabId);
        });
        if (state.ui.activeTab !== tabId) { state.ui.activeTab = tabId; save(); }
        if (root.Chart && root.Chart.instances) {
            Object.keys(root.Chart.instances).forEach(function (k) { root.Chart.instances[k].resize(); });
        }
        listeners.forEach(function (fn) { if (fn.onTab) fn.onTab(tabId); });
    }

    function toggleReportMode(on) {
        if (!hasDOM) return;
        document.body.classList.toggle('report-mode', !!on);
        Array.prototype.forEach.call(document.querySelectorAll('details.pvc-report-open'), function (d) {
            if (on) { if (d._warOffen === undefined) d._warOffen = d.open; d.open = true; }
            else if (d._warOffen !== undefined) { d.open = d._warOffen; delete d._warOffen; }
        });
        var cb = document.getElementById('sb-report-toggle');
        if (cb) cb.checked = !!on;
        if (!on) openTab(state.ui.activeTab);
        recalculate();
    }

    function drucken() {
        var war = document.body.classList.contains('report-mode');
        if (!war) toggleReportMode(true);
        setTimeout(function () {
            if (typeof root.print === 'function') root.print();
            if (!war) toggleReportMode(false);
        }, 400);
    }

    function downloadText(filename, text, mime) {
        var blob = new Blob([text], { type: mime || 'text/plain' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    }

    function datum() { return new Date().toISOString().slice(0, 10); }

    /* ---------- Eingaben ---------- */

    function renderAll() { listeners.forEach(function (fn) { if (fn.renderInputs) fn.renderInputs(state); }); }

    function afterChange(neuAufbauen) {
        save();
        if (neuAufbauen) renderAll();
        scheduleRecalculate();
    }

    function updateValue(id, raw) {
        var res = root.PVCParams.setValue(state, id, raw);
        afterChange(false);
        listeners.forEach(function (fn) { if (fn.refreshInputs) fn.refreshInputs(state, id); });
        return res;
    }
    function overrideParam(id) { root.PVCParams.startOverride(state, id); afterChange(true); }
    function resetParam(id) { root.PVCParams.resetValue(state, id); afterChange(true); }
    function updateSource(id, source, asOf) { root.PVCParams.setSource(state, id, source, asOf); afterChange(false); }

    function setSzenario(sz) {
        if (SZENARIEN.indexOf(sz) < 0) return;
        state.ui.szenario = sz;
        afterChange(false);
    }
    function setJahr(jahr) {
        state.ui.jahr = jahr === null || jahr === '' ? null : Number(jahr);
        save();
        listeners.forEach(function (fn) { fn(state, results); });
    }

    /* ---------- Verbraucher (#52) ---------- */

    function findeVerbraucher(id) { return state.verbraucher.filter(function (x) { return x.id === id; })[0] || null; }

    function addVerbraucher(typ, werte) {
        var V = root.SBVerbraucher;
        var neu = V.createVerbraucher(typ, Object.assign({ startjahr: root.PVCParams.getValue(state, 'sb_jahr_start') }, werte || {}));
        state.verbraucher.push(neu);
        afterChange(true);
        return neu;
    }
    function duplicateVerbraucher(id) {
        var v = findeVerbraucher(id);
        if (!v) return null;
        var c = root.SBVerbraucher.duplicate(v);
        state.verbraucher.splice(state.verbraucher.indexOf(v) + 1, 0, c);
        afterChange(true);
        return c;
    }
    function deleteVerbraucher(id) {
        var v = findeVerbraucher(id);
        if (!v) return;
        if (typeof confirm === 'function' && !confirm('Verbraucher „' + v.name + '“ löschen?')) return;
        state.verbraucher.splice(state.verbraucher.indexOf(v), 1);
        if (v.profil) zeitreiheLoeschen('profil:' + v.id);
        afterChange(true);
    }
    function moveVerbraucher(id, richtung) {
        var v = findeVerbraucher(id);
        if (!v) return;
        var i = state.verbraucher.indexOf(v), j = i + richtung;
        if (j < 0 || j >= state.verbraucher.length) return;
        state.verbraucher.splice(i, 1);
        state.verbraucher.splice(j, 0, v);
        afterChange(true);
    }
    /** Feld eines Verbrauchers setzen; neuAufbauen, wenn sich die sichtbaren Felder ändern können. */
    function updateVerbraucher(id, key, raw) {
        var v = findeVerbraucher(id);
        if (!v) return { ok: false };
        var f = root.SBVerbraucher.feld(v.typ, key);
        var res = root.SBVerbraucher.setFeld(v, key, raw);
        afterChange(!!(f && (f.type === 'select' || f.type === 'bool' || f.neuAufbauen)));
        return res;
    }

    /* ---------- IndexedDB ---------- */

    function openDB(name) {
        return new Promise(function (resolve, reject) {
            if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB nicht verfügbar')); return; }
            var req = indexedDB.open(name, 1);
            req.onupgradeneeded = function () { req.result.createObjectStore('zeitreihen'); };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error); };
        });
    }
    /** Zugriff auf den Speicher „zeitreihen“ einer Datenbank (valeri_sb oder valeri_pvc). */
    function idb(dbName, mode, fn) {
        return openDB(dbName).then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction('zeitreihen', mode), st = tx.objectStore('zeitreihen'), req = fn(st);
                tx.oncomplete = function () { db.close(); resolve(req && req.result); };
                tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
            });
        });
    }

    function streamBytes(bytes, stream) {
        return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
    }
    /** Zeitreihe (kW je ¼ h) packen wie der Lastgang-Import des PV-Campus: Differenzen in W, gzip. */
    function packen(werte) {
        var raw = new Uint8Array(root.PVCLastgang.encode(werte).buffer);
        if (typeof CompressionStream === 'undefined') return Promise.resolve({ format: 'roh', bytes: raw });
        return streamBytes(raw, new CompressionStream('gzip')).then(function (b) { return { format: 'gzip', bytes: b }; });
    }
    function entpacken(pack) {
        var p = pack.format === 'gzip' ? streamBytes(pack.bytes, new DecompressionStream('gzip')) : Promise.resolve(pack.bytes);
        return p.then(function (b) {
            var copy = new Uint8Array(b.length); copy.set(b);
            return root.PVCLastgang.decode(new Int32Array(copy.buffer));
        });
    }
    function toBase64(bytes) {
        var s = '';
        for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(s);
    }
    function fromBase64(b64) {
        var s = atob(b64), out = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
        return out;
    }

    /** Zeitreihe unter einem Schlüssel in valeri_sb ablegen und im Kontext merken. */
    function zeitreiheSpeichern(key, id, jahr, werte) {
        context.zeitreihen[key] = { id: id, jahr: jahr, werte: werte };
        context.cache = {};
        return packen(werte).then(function (pack) {
            return idb('valeri_sb', 'readwrite', function (st) { return st.put({ id: id, jahr: jahr, format: pack.format, bytes: pack.bytes }, key); });
        });
    }
    function zeitreiheLaden(key, id) {
        return idb('valeri_sb', 'readonly', function (st) { return st.get(key); }).then(function (rec) {
            if (!rec || (id && rec.id !== id)) throw new Error('nicht gefunden');
            return entpacken(rec).then(function (werte) {
                context.zeitreihen[key] = { id: rec.id, jahr: rec.jahr, werte: werte };
                return context.zeitreihen[key];
            });
        });
    }
    function zeitreiheLoeschen(key) {
        delete context.zeitreihen[key];
        context.cache = {};
        return idb('valeri_sb', 'readwrite', function (st) { return st.delete(key); }).catch(function () {});
    }

    /** Schlüssel aller Zeitreihen, die der Zustand braucht: { key: id }. */
    function benoetigteZeitreihen(s) {
        var out = {};
        if (s.basis && s.basis.id) out.basis = s.basis.id;
        (s.verbraucher || []).forEach(function (v) { if (v.profil && v.profil.id) out['profil:' + v.id] = v.profil.id; });
        return out;
    }

    function zeitreihenLaden() {
        var need = benoetigteZeitreihen(state);
        return Promise.all(Object.keys(need).map(function (key) {
            if (context.zeitreihen[key] && context.zeitreihen[key].id === need[key]) return null;
            return zeitreiheLaden(key, need[key]).catch(function (e) {
                showStatus('Gespeicherte Zeitreihe „' + key + '“ ist in diesem Browser nicht vorhanden (' + e.message + ') – bitte erneut einlesen.', 'warn');
            });
        }));
    }

    /* ---------- Export / Import ---------- */

    function exportJSON() {
        var data = buildExport(state);
        var need = benoetigteZeitreihen(state);
        var keys = Object.keys(need).filter(function (k) { return context.zeitreihen[k]; });
        Promise.all(keys.map(function (k) {
            var z = context.zeitreihen[k];
            return packen(z.werte).then(function (pack) { return { key: k, id: z.id, jahr: z.jahr, format: pack.format, base64: toBase64(pack.bytes) }; });
        })).then(function (liste) {
            if (liste.length) data.zeitreihen = liste;
            downloadText('valeri_strombedarf_' + datum() + '.json', JSON.stringify(data, null, 2), 'application/json');
            showStatus('Eingaben exportiert' + (liste.length ? ' (inkl. ' + liste.length + ' Zeitreihe' + (liste.length > 1 ? 'n' : '') + ').' : '.'), 'info');
        });
    }

    function importJSON(event) {
        var file = event && event.target && event.target.files && event.target.files[0];
        if (!file) return;
        file.text().then(function (text) {
            var raw = JSON.parse(text);
            var next = migrateState(raw);
            var liste = Array.isArray(raw.zeitreihen) ? raw.zeitreihen : [];
            return Promise.all(liste.map(function (z) {
                var pack = { format: z.format, bytes: fromBase64(z.base64) };
                return entpacken(pack).then(function (werte) {
                    context.zeitreihen[z.key] = { id: z.id, jahr: z.jahr, werte: werte };
                    return idb('valeri_sb', 'readwrite', function (st) { return st.put({ id: z.id, jahr: z.jahr, format: pack.format, bytes: pack.bytes }, z.key); }).catch(function () {});
                });
            })).then(function () {
                context.cache = {};
                state = next;
                save();
                renderAll();
                openTab(state.ui.activeTab);
                return zeitreihenLaden().then(recalculate);
            }).then(function () {
                showStatus('Eingaben aus „' + file.name + '“ geladen' + (liste.length ? ' (inkl. Zeitreihen).' : '.'), 'info');
            });
        }).catch(function (err) {
            showStatus('Import fehlgeschlagen: ' + err.message, 'error');
        });
        event.target.value = '';
    }

    function resetAll() {
        if (typeof confirm === 'function' && !confirm('Alle Eingaben auf die Vorgabewerte zurücksetzen? Eigene Zeitreihen werden gelöscht.')) return;
        var keys = Object.keys(benoetigteZeitreihen(state));
        state = createDefaultState();
        Promise.all(keys.map(zeitreiheLoeschen)).then(function () {
            save();
            renderAll();
            openTab(state.ui.activeTab);
            recalculate();
            showStatus('Alle Eingaben zurückgesetzt.', 'info');
        });
    }

    /* ---------- Basislastgang (#51) ---------- */

    var PVC_STORAGE_KEY = 'valeri_pvc_inputs';

    /** Zustand des PV-Campus aus localStorage (nur lesend). */
    function pvcZustand() {
        try {
            var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PVC_STORAGE_KEY) : null;
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    /** Gemessenen Lastgang des PV-Campus aus dessen IndexedDB lesen (valeri_pvc, Schlüssel „lastgang“). */
    function ladePVC() {
        var ps = pvcZustand();
        context.pvc = { zustand: ps, lastgang: null };
        if (!ps || !ps.lastgang || !ps.lastgang.id) return Promise.resolve(null);
        return idb('valeri_pvc', 'readonly', function (st) { return st.get('lastgang'); }).then(function (rec) {
            if (!rec || rec.id !== ps.lastgang.id) return null;
            return entpacken(rec).then(function (werte) {
                context.pvc.lastgang = { id: rec.id, jahr: rec.jahr, werte: werte, name: ps.lastgang.name, importedAt: ps.lastgang.importedAt };
                context.cache = {};
                return context.pvc.lastgang;
            });
        }).catch(function () { return null; });
    }

    /* ---------- Übergabe an den PV-Campus (#61) ---------- */

    /** Was liegt im PV-Campus unter lastgang_sb? (nur Herkunft, ohne Werte) */
    function ladeUebergabeStatus() {
        return idb('valeri_pvc', 'readonly', function (st) { return st.get('lastgang_sb'); }).then(function (rec) {
            context.pvcSB = rec ? { id: rec.id, jahr: rec.jahr, meta: rec.meta || {} } : null;
            return context.pvcSB;
        }).catch(function () { context.pvcSB = null; return null; });
    }

    /** Lastgang des Bezugsjahres (aktuelles Szenario, ohne PV) in die IndexedDB des PV-Campus schreiben. */
    function uebergeben() {
        var r = results;
        if (!r || !r.ok || !r.uebergabe || !r.uebergabe.werte) { showStatus('Keine Rechenergebnisse – Übergabe nicht möglich.', 'error'); return Promise.resolve(null); }
        var u = r.uebergabe, id = 'sb-' + Date.now().toString(36);
        var meta = Object.assign({}, u.meta, { uebergebenAm: new Date().toISOString() });
        return packen(u.werte).then(function (pack) {
            return idb('valeri_pvc', 'readwrite', function (st) { return st.put({ id: id, jahr: u.jahr, meta: meta, format: pack.format, bytes: pack.bytes }, 'lastgang_sb'); });
        }).then(function () {
            state.uebergabe = Object.assign({ id: id }, meta);
            save();
            context.pvcSB = { id: id, jahr: u.jahr, meta: meta };
            listeners.forEach(function (fn) { fn(state, results); });
            showStatus('An den PV-Campus übergeben: Bezugsjahr ' + meta.bezugsjahr + ', Szenario ' + meta.szenarioLabel + ', ' + Math.round(meta.energieKWh / 1000).toLocaleString('de-DE') + ' MWh/a, Höchstleistung ' +
                Math.round(meta.peakKW).toLocaleString('de-DE') + ' kW. Im PV-Campus unter Tab 1 „Rechnen mit“ auswählen.', 'info');
            return state.uebergabe;
        }).catch(function (e) {
            showStatus('Übergabe fehlgeschlagen: ' + e.message, 'error');
            return null;
        });
    }

    function exportLastgangCSV() {
        var r = results;
        if (!r || !r.ok || !r.uebergabe) return;
        var u = r.uebergabe;
        downloadText('strombedarf_lastgang_' + u.meta.bezugsjahr + '_' + r.szenario + '.csv', root.SBMath.lastgangCSV(u.jahr, u.werte, u.meta), 'text/csv;charset=utf-8');
        showStatus('Lastgang ' + u.meta.bezugsjahr + ' als CSV exportiert (¼ h, kW, MEZ).', 'info');
    }

    function dateiLesen(file) {
        return file.arrayBuffer().then(function (buf) {
            var bytes = new Uint8Array(buf);
            if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
                return root.PVCLastgang.readXlsx(bytes, function (b) {
                    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('Dieser Browser kann XLSX nicht entpacken – bitte als CSV speichern.'));
                    return streamBytes(b, new DecompressionStream('deflate-raw'));
                });
            }
            var text = new TextDecoder('utf-8').decode(bytes);
            if (text.indexOf('\ufffd') >= 0) text = new TextDecoder('windows-1252').decode(bytes);
            return root.PVCLastgang.parseCSV(text).rows;
        });
    }

    /** ¼-h-Zeitreihe aus CSV/XLSX lesen (gleicher Leser wie der Lastgang-Import des PV-Campus, #6). */
    function zeitreiheEinlesen(file, opt) {
        return dateiLesen(file).then(function (rows) {
            var res = root.PVCLastgang.processRows(rows, opt || {});
            res.stats = root.PVCLastgang.kennzahlen(res.werte, res.jahr);
            return res;
        });
    }

    function importBasis(file, opt) {
        showStatus('Lastgang „' + file.name + '“ wird eingelesen …', 'info');
        return zeitreiheEinlesen(file, opt).then(function (res) {
            var id = 'sb-basis-' + Date.now().toString(36);
            return zeitreiheSpeichern('basis', id, res.jahr, res.werte).catch(function (e) {
                res.hinweise.push('Speichern in IndexedDB fehlgeschlagen (' + e.message + ') – der Lastgang gilt nur bis zum Neuladen der Seite.');
            }).then(function () {
                state.basis = {
                    id: id, name: file.name, importedAt: new Date().toISOString(), jahr: res.jahr, info: res.info, hinweise: res.hinweise,
                    stats: { energieKWh: res.stats.energieKWh, peakKW: res.stats.peakKW, peakZeit: res.stats.peakZeit, grundlastKW: res.stats.grundlastKW }
                };
                state.values.sb_basis_quelle = 'import';
                afterChange(true);
                showStatus('Lastgang eingelesen: ' + res.info.messwerte.toLocaleString('de-DE') + ' Werte.', 'info');
            });
        }).catch(function (e) {
            showStatus('Lastgang konnte nicht eingelesen werden: ' + e.message, 'error');
        });
    }

    /** Eigenes Profil eines sonstigen Verbrauchers einlesen (#58). */
    function importProfil(vbId, file, opt) {
        var v = findeVerbraucher(vbId);
        if (!v) return Promise.resolve();
        showStatus('Profil „' + file.name + '“ wird eingelesen …', 'info');
        return zeitreiheEinlesen(file, opt).then(function (res) {
            var id = 'sb-profil-' + Date.now().toString(36);
            return zeitreiheSpeichern('profil:' + v.id, id, res.jahr, res.werte).catch(function (e) {
                res.hinweise.push('Speichern in IndexedDB fehlgeschlagen (' + e.message + ') – das Profil gilt nur bis zum Neuladen der Seite.');
            }).then(function () {
                v.profil = { id: id, name: file.name, importedAt: new Date().toISOString(), jahr: res.jahr, energieKWh: res.stats.energieKWh, peakKW: res.stats.peakKW, hinweise: res.hinweise };
                v.art_sonstige = 'profil';
                afterChange(true);
                showStatus('Profil eingelesen: ' + res.info.messwerte.toLocaleString('de-DE') + ' Werte, ' + (res.stats.energieKWh / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MWh/a.' +
                    (res.hinweise.length ? ' ' + res.hinweise.join(' ') : ''), 'info');
            });
        }).catch(function (e) {
            showStatus('Profil konnte nicht eingelesen werden: ' + e.message, 'error');
        });
    }
    function deleteProfil(vbId) {
        var v = findeVerbraucher(vbId);
        if (!v || !v.profil) return;
        if (typeof confirm === 'function' && !confirm('Profil „' + v.profil.name + '“ löschen?')) return;
        zeitreiheLoeschen('profil:' + v.id).then(function () {
            delete v.profil;
            afterChange(true);
        });
    }

    function deleteBasis() {
        if (!state.basis) return;
        if (typeof confirm === 'function' && !confirm('Eigenen Lastgang „' + state.basis.name + '“ löschen?')) return;
        zeitreiheLoeschen('basis').then(function () {
            state.basis = null;
            delete state.values.sb_basis_quelle;
            afterChange(true);
        });
    }

    /* ---------- Daten laden, Start ---------- */

    function ladePVProfile() {
        return root.PVCData.load(PV_PROFIL_INDEX).then(function (idx) {
            return root.PVCData.loadAll(idx.dateien || []);
        }).catch(function () { /* ohne PVGIS-Profile rechnet PVCPV mit dem Ersatzmodell */ });
    }

    function init() {
        state = load();
        document.querySelectorAll('#sb-tabs .tab-link').forEach(function (b) {
            b.addEventListener('click', function () { openTab(b.getAttribute('data-tab')); });
        });
        if (root.SBUI && root.SBUI.init) root.SBUI.init();
        // PV-Teilanlagen oder Lastgang im PV-Campus (anderer Tab) geändert → neu lesen
        if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', function (e) {
            if (e.key !== PVC_STORAGE_KEY) return;
            Promise.all([ladePVC(), ladeUebergabeStatus()]).then(function () { context.cache = {}; recalculate(); });
        });
        root.PVCData.loadAll(DATENSAETZE).then(function (r) {
            return Promise.all([ladePVProfile(), zeitreihenLaden(), ladePVC(), ladeUebergabeStatus()]).then(function () { return r; });
        }).then(function (r) {
            renderAll();
            openTab(state.ui.activeTab);
            recalculate();
            if (r.fehler.length) showStatus(r.fehler.join(' · '), 'error');
        });
    }

    /* ---------- Beispielprojekt (#62) ---------- */

    var BEISPIEL = 'beispiele/strombedarf/beispiel1';

    /** Zustand aus einem Beispiel-Datensatz (data/beispiele/strombedarf/beispiel1.json); rein, in Node testbar. */
    function beispielZustand(b) {
        var V = root.SBVerbraucher, z = b && b.zustand;
        if (!z || !Array.isArray(z.verbraucher)) throw new Error('Beispiel-Datensatz ohne Zustand.');
        var s = createDefaultState();
        s.values = clone(z.values || {});
        s.verbraucher = z.verbraucher.map(function (x) { return V.normalize(Object.assign(V.createVerbraucher(x.typ), clone(x))); }).filter(Boolean);
        s.ui.activeTab = 'tab-ausbau';
        s.beispiel = { id: b.id, titel: b.titel, kennzeichnung: b.kennzeichnung, steckbrief: b.steckbrief || null };
        return normalizeState(s);
    }

    function ladeBeispiel() {
        if (!root.PVCData) return Promise.resolve();
        if (typeof confirm === 'function' && !confirm('Beispielprojekt laden?\n\nDie aktuellen Eingaben und eigene Zeitreihen werden ersetzt. ' +
            'Wenn Sie sie behalten möchten, sichern Sie sie vorher mit „⬇️ Export“ als JSON.')) return Promise.resolve();
        return root.PVCData.load(BEISPIEL).then(function (b) {
            var keys = Object.keys(benoetigteZeitreihen(state));
            var z = beispielZustand(b);
            return Promise.all(keys.map(function (k) { return zeitreiheLoeschen(k).catch(function () {}); })).then(function () {
                state = z;
                context.cache = {};
                save();
                renderAll();
                openTab(state.ui.activeTab);
                recalculate();
                showStatus('„' + b.titel + '“ geladen – ' + b.kennzeichnung + '.', 'info');
                return z;
            });
        }).catch(function (e) {
            showStatus('Beispielprojekt konnte nicht geladen werden: ' + e.message, 'error');
        });
    }

    root.SB = {
        STORAGE_KEY: STORAGE_KEY,
        SCHEMA_VERSION: SCHEMA_VERSION,
        APP_ID: APP_ID,
        TABS: TABS,
        SZENARIEN: SZENARIEN,
        DATENSAETZE: DATENSAETZE,
        context: context,
        createDefaultState: createDefaultState,
        normalizeState: normalizeState,
        migrateState: migrateState,
        buildExport: buildExport,
        serializeState: serializeState,
        deserializeState: deserializeState,
        benoetigteZeitreihen: benoetigteZeitreihen,
        getState: getState,
        getResults: getResults,
        setState: setState,
        save: save,
        onUpdate: onUpdate,
        recalculate: recalculate,
        scheduleRecalculate: scheduleRecalculate,
        showStatus: showStatus,
        openTab: openTab,
        toggleReportMode: toggleReportMode,
        drucken: drucken,
        exportDiagramme: function () { if (root.SBUI && root.SBUI.exportDiagramme) root.SBUI.exportDiagramme(); },
        downloadText: downloadText,
        datum: datum,
        renderAll: renderAll,
        afterChange: afterChange,
        updateValue: updateValue,
        overrideParam: overrideParam,
        resetParam: resetParam,
        updateSource: updateSource,
        setSzenario: setSzenario,
        setJahr: setJahr,
        findeVerbraucher: findeVerbraucher,
        addVerbraucher: addVerbraucher,
        duplicateVerbraucher: duplicateVerbraucher,
        deleteVerbraucher: deleteVerbraucher,
        moveVerbraucher: moveVerbraucher,
        updateVerbraucher: updateVerbraucher,
        idb: idb,
        packen: packen,
        entpacken: entpacken,
        zeitreiheSpeichern: zeitreiheSpeichern,
        zeitreiheLaden: zeitreiheLaden,
        zeitreiheLoeschen: zeitreiheLoeschen,
        pvcZustand: pvcZustand,
        ladePVC: ladePVC,
        zeitreiheEinlesen: zeitreiheEinlesen,
        importBasis: importBasis,
        importProfil: importProfil,
        uebergeben: uebergeben,
        exportLastgangCSV: exportLastgangCSV,
        ladeUebergabeStatus: ladeUebergabeStatus,
        deleteProfil: deleteProfil,
        deleteBasis: deleteBasis,
        exportJSON: exportJSON,
        importJSON: importJSON,
        resetAll: resetAll,
        beispielZustand: beispielZustand,
        ladeBeispiel: ladeBeispiel,
        init: init
    };

    if (hasDOM && typeof document.addEventListener === 'function' && document.getElementById('sb-form')) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
        else init();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
