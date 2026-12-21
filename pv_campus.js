/*
 * pv_campus.js – Controller des PV-Campus Analysators
 *
 * Aufgaben: Zustand halten, Eingaben lesen, unter `valeri_pvc_inputs`
 * speichern, JSON-Export/-Import (mit schemaVersion und Migration),
 * Tabs/Report-Ansicht steuern und die Berechnung anstoßen.
 * Rechnen: pv_campus_math.js · Darstellen: pv_campus_ui.js
 *
 * Die Zustandsfunktionen (createDefaultState, migrateState, serialize …)
 * greifen nicht auf das DOM zu und sind in Node testbar.
 */
(function (root) {
    'use strict';

    var STORAGE_KEY = 'valeri_pvc_inputs';
    var SCHEMA_VERSION = 3;
    var APP_ID = 'VALERI PV-Campus Analysator';
    var TABS = ['tab-liegenschaft', 'tab-netz', 'tab-erzeugung', 'tab-speicher', 'tab-preise', 'tab-ergebnisse', 'tab-sensitivitaet'];

    /* ------------------------------------------------------------------ */
    /* Zustand (DOM-frei)                                                   */
    /* ------------------------------------------------------------------ */

    function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

    function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

    /**
     * Vollständiger Ausgangszustand. `values` enthält nur vom Nutzer gesetzte
     * Werte; fehlende Werte liefert die Parameterdefinition (pv_campus_params.js).
     */
    /** Eingabemodus (#32): nur Sichtbarkeit, gerechnet wird immer mit allen Werten. */
    var MODI = ['einfach', 'experte'];

    function createDefaultState() {
        return {
            schemaVersion: SCHEMA_VERSION,
            values: {},          // parameterId → Wert (nur Abweichungen von der Vorgabe)
            overrides: {},       // parameterId → { value, source, asOf } für überschriebene gesperrte Vorgabewerte
            sources: {},         // parameterId → { source, asOf } eigene Quellenangaben (z. B. VNB-Preisblatt)
            anlagen: beispielAnlagen(), // Teilanlagen (#11)
            lastgang: null,      // Metadaten des importierten Lastgangs, Werte in IndexedDB (#6)
            lastgangSB: null,    // Metadaten des künftigen Lastgangs aus „Zukünftiger Strombedarf“, Werte in IndexedDB (#61)
            szenarien: { worst: {}, best: {} },  // Abweichungen je Szenario (#19)
            kostenSpeicher: {},  // Kostenaufstellung Speicher (#33): posId → { menge, preis } (nur Abweichungen)
            ui: { activeTab: TABS[0], modus: 'einfach' }   // modus: Sichtbarkeit der Eingaben (#32), kein Einfluss auf das Ergebnis
        };
    }

    /** Beispiel für den Start: eine Teilanlage, damit Ergebnisse sofort sichtbar sind. */
    function beispielAnlagen() {
        if (!root.PVCPV) return [];
        return [root.PVCPV.createAnlage('schraegdach', { name: 'Dachfläche A (Beispiel)', kWp: 250 })];
    }

    /** Ergänzt fehlende Felder mit Vorgaben, verwirft unbekannte Strukturen nicht. */
    function normalizeState(s) {
        var d = createDefaultState();
        var out = Object.assign({}, d, s);
        out.values = isPlainObject(s.values) ? s.values : {};
        out.overrides = isPlainObject(s.overrides) ? s.overrides : {};
        out.sources = isPlainObject(s.sources) ? s.sources : {};
        out.anlagen = Array.isArray(s.anlagen) ? s.anlagen.filter(isPlainObject) : [];
        if (root.PVCPV) out.anlagen = out.anlagen.map(root.PVCPV.normalizeAnlage);
        out.lastgang = isPlainObject(s.lastgang) ? s.lastgang : null;
        out.lastgangSB = isPlainObject(s.lastgangSB) ? s.lastgangSB : null;
        out.kostenSpeicher = root.PVCKosten ? root.PVCKosten.normalizeOverrides(s.kostenSpeicher, 'speicher') : (isPlainObject(s.kostenSpeicher) ? s.kostenSpeicher : {});
        out.szenarien = isPlainObject(s.szenarien) ? s.szenarien : d.szenarien;
        if (!isPlainObject(out.szenarien.worst)) out.szenarien.worst = {};
        if (!isPlainObject(out.szenarien.best)) out.szenarien.best = {};
        out.ui = Object.assign({}, d.ui, isPlainObject(s.ui) ? s.ui : {});
        if (TABS.indexOf(out.ui.activeTab) < 0) out.ui.activeTab = TABS[0];
        if (MODI.indexOf(out.ui.modus) < 0) out.ui.modus = d.ui.modus;
        out.schemaVersion = SCHEMA_VERSION;
        return out;
    }

    /**
     * Migrationen je Schemaversion: MIGRATIONS[n] hebt einen Zustand von
     * Version n auf n+1.
     */
    var MIGRATIONS = {
        // 1 → 2 (#35): Teilanlagen erhalten den Leistungsmodus; bisherige Anlagen bleiben bei „kWp eingeben“.
        1: function (s) {
            if (Array.isArray(s.anlagen)) s.anlagen.forEach(function (a) { if (isPlainObject(a) && !a.leistungModus) a.leistungModus = 'kwp'; });
            return s;
        },
        // 2 → 3 (#33): Kostenaufstellung – Überschreibungen je Teilanlage und für den Speicher, anfangs leer.
        2: function (s) {
            if (Array.isArray(s.anlagen)) s.anlagen.forEach(function (a) { if (isPlainObject(a) && !isPlainObject(a.kosten)) a.kosten = {}; });
            if (!isPlainObject(s.kostenSpeicher)) s.kostenSpeicher = {};
            return s;
        }
    };

    function migrateState(raw) {
        if (!isPlainObject(raw)) throw new Error('Ungültiges Format: kein JSON-Objekt.');
        var s = clone(raw);
        // Export-Hülle entfernen
        if (isPlainObject(s.inputs) && s.app === APP_ID) s = s.inputs;
        var v = s.schemaVersion === undefined ? 1 : Number(s.schemaVersion);
        if (!isFinite(v) || v < 1) throw new Error('Ungültige schemaVersion: ' + s.schemaVersion);
        if (v > SCHEMA_VERSION) {
            throw new Error('Die Datei stammt aus einer neueren Version (schemaVersion ' + v + ', unterstützt: ' + SCHEMA_VERSION + ').');
        }
        while (v < SCHEMA_VERSION) {
            if (!MIGRATIONS[v]) throw new Error('Keine Migration von schemaVersion ' + v + ' vorhanden.');
            s = MIGRATIONS[v](s);
            v++;
        }
        s.schemaVersion = v;
        return normalizeState(s);
    }

    /** Exportformat: Hülle mit Kennung und Zeitstempel, darin der Zustand. */
    function buildExport(state, now) {
        return {
            app: APP_ID,
            schemaVersion: SCHEMA_VERSION,
            exportedAt: (now || new Date()).toISOString(),
            inputs: clone(state)
        };
    }

    function serializeState(state) { return JSON.stringify(state); }

    function deserializeState(text) { return migrateState(JSON.parse(text)); }

    /* ------------------------------------------------------------------ */
    /* Browser-Teil                                                        */
    /* ------------------------------------------------------------------ */

    var state = createDefaultState();
    var results = null;
    var listeners = [];
    var hasDOM = typeof document !== 'undefined' && typeof document.getElementById === 'function';

    function getState() { return state; }
    function getResults() { return results; }

    /**
     * Übernimmt einen neuen Zustand (Import, Beispielprojekt, Tests). Der
     * Eingabemodus ist eine Bedienvorliebe und bleibt erhalten, außer
     * `opts.modusUebernehmen` ist gesetzt.
     */
    function setState(next, opts) {
        var modus = state.ui.modus;
        state = normalizeState(next);
        if (!(opts && opts.modusUebernehmen)) state.ui.modus = modus;
        if (!opts || opts.save !== false) save();
        recalculate();
    }

    function save() {
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, serializeState(state));
        } catch (e) {
            showStatus('Eingaben konnten nicht gespeichert werden: ' + e.message, 'error');
        }
    }

    function load() {
        try {
            var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
            if (raw) return deserializeState(raw);
        } catch (e) {
            showStatus('Gespeicherte Eingaben waren unlesbar und wurden ignoriert (' + e.message + ').', 'warn');
        }
        return createDefaultState();
    }

    /** Registriert eine Funktion, die nach jeder Neuberechnung aufgerufen wird. */
    function onUpdate(fn) { listeners.push(fn); }

    /** Registriert eine Funktion, die bei erkannter Eingabe (vor der Neuberechnung) aufgerufen wird. */
    var pendingListeners = [];
    function onPending(fn) { pendingListeners.push(fn); }

    /**
     * Rechenstand: laufende Nummer, Zeitpunkt und Dauer der letzten Berechnung,
     * ihre Eckwerte und die der vorherigen Berechnung (#31).
     */
    var rechenstand = { nr: 0, zeit: null, dauerMs: null, ausstehend: false, eckwerte: null, vorher: null };
    function getRechenstand() { return rechenstand; }

    /**
     * Vergleichsstand der Rechenstand-Leiste (#31): gemerkte Eckwerte, auf die sich
     * die Änderungen beziehen, bis der Vergleich gelöst wird. Bewusst nur im
     * Speicher – er gilt bis zum Neuladen der Seite und gehört nicht ins Projekt.
     */
    var vergleichsstand = null;
    function getVergleichsstand() { return vergleichsstand; }
    function merkeVergleich() {
        if (!rechenstand.eckwerte) return null;
        vergleichsstand = { eckwerte: rechenstand.eckwerte, zeit: rechenstand.zeit, nr: rechenstand.nr };
        return vergleichsstand;
    }
    function loeseVergleich() { vergleichsstand = null; }

    var RECALC_VERZOEGERUNG_MS = 120;
    var recalcTimer = null;
    function scheduleRecalculate() {
        if (recalcTimer) clearTimeout(recalcTimer);
        rechenstand.ausstehend = true;
        for (var i = 0; i < pendingListeners.length; i++) {
            try { pendingListeners[i](rechenstand); } catch (e) { console.error(e); }
        }
        recalcTimer = setTimeout(function () { recalcTimer = null; recalculate(); }, RECALC_VERZOEGERUNG_MS);
    }

    function recalculate() {
        if (recalcTimer) { clearTimeout(recalcTimer); recalcTimer = null; }
        var t0 = Date.now();
        try {
            results = (root.PVCMath && root.PVCMath.computeAll) ? root.PVCMath.computeAll(state, root.PVC.context) : {};
        } catch (e) {
            console.error(e);
            showStatus('Berechnung fehlgeschlagen: ' + e.message, 'error');
            results = {};
        }
        var ew = root.PVCMath && root.PVCMath.eckwerte ? root.PVCMath.eckwerte(results) : null;
        rechenstand = { nr: rechenstand.nr + 1, zeit: new Date(), dauerMs: Date.now() - t0, ausstehend: false, eckwerte: ew, vorher: rechenstand.eckwerte };
        for (var i = 0; i < listeners.length; i++) {
            try { listeners[i](state, results); } catch (e) { console.error(e); }
        }
    }

    function showStatus(msg, kind) {
        if (!hasDOM) return;
        var el = document.getElementById('pvc-status');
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
        document.querySelectorAll('#pvc-tabs .tab-link').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-tab') === tabId);
        });
        if (state.ui.activeTab !== tabId) {
            state.ui.activeTab = tabId;
            save();
        }
        // Diagramme in vorher verborgenen Tabs neu vermessen
        if (root.Chart && root.Chart.instances) {
            Object.keys(root.Chart.instances).forEach(function (k) { root.Chart.instances[k].resize(); });
        }
    }

    function toggleReportMode(on) {
        if (!hasDOM) return;
        document.body.classList.toggle('report-mode', !!on);
        // Aufklappbereiche, die in den Report gehören (Zahlungsreihe, Grenzen des Modells), öffnen und danach zurücksetzen
        Array.prototype.forEach.call(document.querySelectorAll('details.pvc-report-open'), function (d) {
            if (on) { if (d._warOffen === undefined) d._warOffen = d.open; d.open = true; }
            else if (d._warOffen !== undefined) { d.open = d._warOffen; delete d._warOffen; }
        });
        var cb = document.getElementById('pvc-report-toggle');
        if (cb) cb.checked = !!on;
        if (!on) openTab(state.ui.activeTab);
        recalculate();
    }

    function downloadText(filename, text, mime) {
        var blob = new Blob([text], { type: mime || 'text/plain' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function exportJSON() {
        var data = buildExport(state);
        var date = data.exportedAt.slice(0, 10);
        downloadText('valeri_pv_campus_' + date + '.json', JSON.stringify(data, null, 2), 'application/json');
        showStatus('Eingaben exportiert (schemaVersion ' + SCHEMA_VERSION + ').', 'info');
    }

    function importJSON(event) {
        var file = event && event.target && event.target.files && event.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (e) {
            try {
                var next = deserializeState(e.target.result);
                setState(next);
                renderAll();
                openTab(state.ui.activeTab);
                showStatus('Eingaben aus „' + file.name + '“ geladen.', 'info');
            } catch (err) {
                showStatus('Import fehlgeschlagen: ' + err.message, 'error');
            }
        };
        reader.readAsText(file);
        event.target.value = '';
    }

    function resetAll() {
        if (hasDOM && typeof confirm === 'function' && !confirm('Alle Eingaben des PV-Campus Analysators auf die Vorgabewerte zurücksetzen?')) return;
        var tab = state.ui.activeTab, modus = state.ui.modus;
        state = createDefaultState();
        state.ui.activeTab = tab;
        state.ui.modus = modus;
        save();
        renderAll();
        recalculate();
        showStatus('Eingaben zurückgesetzt.', 'info');
    }

    /* ---------- Parameteränderungen aus der Oberfläche (#4) ---------- */

    function afterParamChange(id) {
        save();
        // Abhängige Vorgaben (z. B. Umlagen je Preisjahr) mitaktualisieren
        if (root.PVCUI && root.PVCUI.refreshAll) root.PVCUI.refreshAll(state);
        scheduleRecalculate();
    }

    /** Wert aus einem Eingabefeld übernehmen. */
    function updateValue(id, raw) {
        var res = root.PVCParams.setValue(state, id, raw);
        if (res.value !== null && res.value !== undefined) afterParamChange(id);
        return res;
    }

    function overrideParam(id) {
        root.PVCParams.startOverride(state, id);
        afterParamChange(id);
    }

    function resetParam(id) {
        root.PVCParams.resetValue(state, id);
        afterParamChange(id);
    }

    function updateSource(id, source, asOf) {
        root.PVCParams.setSource(state, id, source, asOf);
        afterParamChange(id);
    }

    /* ---------- Teilanlagen (#11) ---------- */

    function findeAnlage(id) {
        for (var i = 0; i < state.anlagen.length; i++) if (state.anlagen[i].id === id) return i;
        return -1;
    }

    function anlagenGeaendert(neuAufbauen) {
        save();
        if (neuAufbauen) renderAll();
        scheduleRecalculate();
    }

    function addAnlage(typ) {
        var a = root.PVCPV.createAnlage(typ || 'schraegdach', { name: 'Teilanlage ' + (state.anlagen.length + 1), ibnJahr: Number(root.PVCParams.getValue(state, 'preisjahr')) });
        state.anlagen.push(a);
        anlagenGeaendert(true);
        return a;
    }

    function duplicateAnlage(id) {
        var i = findeAnlage(id);
        if (i < 0) return null;
        var kopie = clone(state.anlagen[i]);
        kopie.id = root.PVCPV.createAnlage(kopie.typ).id;
        kopie.name = kopie.name + ' (Kopie)';
        state.anlagen.splice(i + 1, 0, kopie);
        anlagenGeaendert(true);
        return kopie;
    }

    function deleteAnlage(id) {
        var i = findeAnlage(id);
        if (i < 0) return;
        if (hasDOM && typeof confirm === 'function' && !confirm('Teilanlage „' + state.anlagen[i].name + '“ löschen?')) return;
        state.anlagen.splice(i, 1);
        anlagenGeaendert(true);
    }

    function moveAnlage(id, richtung) {
        var i = findeAnlage(id), j = i + richtung;
        if (i < 0 || j < 0 || j >= state.anlagen.length) return;
        var a = state.anlagen[i];
        state.anlagen[i] = state.anlagen[j];
        state.anlagen[j] = a;
        anlagenGeaendert(true);
    }

    /** Feld einer Teilanlage setzen; Typwechsel baut die Karte neu auf. */
    function updateAnlage(id, key, raw) {
        var i = findeAnlage(id);
        if (i < 0) return { ok: false, error: 'Teilanlage nicht gefunden' };
        var res = root.PVCPV.setFeld(state.anlagen[i], key, raw);
        if (res.ok) anlagenGeaendert(key === 'typ' || key === 'investModus' || key === 'aktiv' || key === 'leistungModus');
        return res;
    }

    /** Kostenaufstellung (#33): Menge oder Preis einer Position einer Teilanlage überschreiben (leer = Vorgabe). */
    function updateAnlageKosten(id, posId, feld, raw) {
        var i = findeAnlage(id);
        if (i < 0) return { ok: false, error: 'Teilanlage nicht gefunden' };
        var res = root.PVCPV.setKosten(state.anlagen[i], posId, feld, raw);
        if (res.ok) anlagenGeaendert(false);
        return res;
    }

    /** Kostenaufstellung des Speichers (#33): Menge oder Preis einer Position überschreiben. */
    function updateKostenSpeicher(posId, feld, raw) {
        if (!root.PVCKosten) return { ok: false, error: 'Kostenmodul fehlt' };
        state.kostenSpeicher = state.kostenSpeicher || {};
        var res = root.PVCKosten.setOverride(state.kostenSpeicher, posId, feld, raw);
        if (res.ok) { save(); scheduleRecalculate(); }
        return res;
    }

    /** Baut die Eingabefelder neu auf (nach Import/Reset). */
    function renderAll() {
        if (root.PVCUI && root.PVCUI.renderInputs) root.PVCUI.renderInputs(state);
        applyModus();
    }

    /* ---------- Einfacher Modus / Expertenmodus (#32) ---------- */

    var modusListeners = [];
    /** Registriert eine Funktion, die nach einem Moduswechsel (und nach renderAll) aufgerufen wird. */
    function onModus(fn) { modusListeners.push(fn); }
    function getModus() { return state.ui.modus; }

    function applyModus() {
        if (hasDOM && document.body && document.body.classList && typeof document.body.classList.toggle === 'function') {
            document.body.classList.toggle('modus-einfach', state.ui.modus === 'einfach');
            document.body.classList.toggle('modus-experte', state.ui.modus === 'experte');
        }
        for (var i = 0; i < modusListeners.length; i++) {
            try { modusListeners[i](state.ui.modus, state); } catch (e) { console.error(e); }
        }
    }

    /**
     * Wechselt den Eingabemodus. Ändert nur die Sichtbarkeit: keine Neuberechnung,
     * die Werte bleiben unverändert.
     */
    function setModus(modus) {
        if (MODI.indexOf(modus) < 0) return false;
        if (state.ui.modus !== modus) {
            state.ui.modus = modus;
            save();
        }
        applyModus();
        return true;
    }

    /* Statische Datensätze unter data/, vor dem ersten Rendern geladen (fetch bzw. .js-Spiegel). */
    var DATENSAETZE = ['netzentgelte/2026', 'netzentgelte/2027', 'beispiele/index', 'pv/flaechen', 'kosten/pv', 'kosten/speicher', 'kosten/netzanschluss', 'kosten/nachweise', 'regelwerk/netzanschluss'];
    var PV_PROFIL_INDEX = 'pv/hannover/index';

    /**
     * PV-Profile (optional): index.json und die darin genannten Neigungsdateien.
     * Fehlen sie, rechnet PVCPV mit dem gekennzeichneten Ersatzmodell – kein Fehler.
     */
    function ladePVProfile() {
        return root.PVCData.load(PV_PROFIL_INDEX).then(function (idx) {
            return root.PVCData.loadAll(idx.dateien || []).then(function (r) {
                if (r.fehler.length) showStatus('PV-Profile unvollständig – Ersatzmodell aktiv: ' + r.fehler.join(' · '), 'error');
            });
        }).catch(function () { /* noch keine PVGIS-Profile erzeugt */ });
    }

    /** Börsenpreise (#18): index.json und alle darin genannten Jahre (je rund 55 kB). */
    function ladeSpotpreise() {
        return root.PVCData.load('spot/index').then(function (idx) {
            return root.PVCData.loadAll((idx.jahre || []).map(function (j) { return j.datei; })).then(function (r) {
                if (r.fehler.length) showStatus('Börsenpreise unvollständig: ' + r.fehler.join(' · '), 'error');
            });
        }).catch(function () { showStatus('Börsenpreise nicht geladen – Einspeiseerlöse ohne Stundenwerte (anzulegender Wert).', 'warn'); });
    }

    function init() {
        state = load();
        document.querySelectorAll('#pvc-tabs .tab-link').forEach(function (b) {
            b.addEventListener('click', function () { openTab(b.getAttribute('data-tab')); });
        });
        if (root.PVCUI && root.PVCUI.init) root.PVCUI.init();
        function start() {
            // Flächenvorgaben sind erst jetzt geladen: Leistung der Flächen-Teilanlagen bestimmen
            if (root.PVCPV) state.anlagen.forEach(function (a) { root.PVCPV.flaecheAnwenden(a); });
            renderAll();
            openTab(state.ui.activeTab);
            recalculate();
        }
        if (!root.PVCData) { start(); return; }
        root.PVCData.loadAll(DATENSAETZE).then(function (r) {
            return Promise.all([ladePVProfile(), ladeSpotpreise()]).then(function () { return r; });
        }).then(function (r) {
            start();
            if (r.fehler.length) showStatus(r.fehler.join(' · '), 'error');
        });
    }

    root.PVC = {
        STORAGE_KEY: STORAGE_KEY,
        SCHEMA_VERSION: SCHEMA_VERSION,
        APP_ID: APP_ID,
        TABS: TABS,
        DATENSAETZE: DATENSAETZE,
        PV_PROFIL_INDEX: PV_PROFIL_INDEX,
        context: { cache: {} },
        createDefaultState: createDefaultState,
        normalizeState: normalizeState,
        migrateState: migrateState,
        buildExport: buildExport,
        serializeState: serializeState,
        deserializeState: deserializeState,
        getState: getState,
        getResults: getResults,
        setState: setState,
        save: save,
        onUpdate: onUpdate,
        onPending: onPending,
        getRechenstand: getRechenstand,
        MODI: MODI,
        getModus: getModus,
        setModus: setModus,
        onModus: onModus,
        getVergleichsstand: getVergleichsstand,
        merkeVergleich: merkeVergleich,
        loeseVergleich: loeseVergleich,
        RECALC_VERZOEGERUNG_MS: RECALC_VERZOEGERUNG_MS,
        recalculate: recalculate,
        scheduleRecalculate: scheduleRecalculate,
        showStatus: showStatus,
        openTab: openTab,
        toggleReportMode: toggleReportMode,
        downloadText: downloadText,
        exportJSON: exportJSON,
        importJSON: importJSON,
        resetAll: resetAll,
        renderAll: renderAll,
        updateValue: updateValue,
        overrideParam: overrideParam,
        resetParam: resetParam,
        updateSource: updateSource,
        addAnlage: addAnlage,
        duplicateAnlage: duplicateAnlage,
        deleteAnlage: deleteAnlage,
        moveAnlage: moveAnlage,
        updateAnlage: updateAnlage,
        updateAnlageKosten: updateAnlageKosten,
        updateKostenSpeicher: updateKostenSpeicher
    };

    if (hasDOM && typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', function () {
            if (document.getElementById('pvc-form')) init();
        });
    }
    if (typeof module !== 'undefined' && module.exports) module.exports = root.PVC;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Lastgang: Import, IndexedDB-Speicherung, Export (#6)                     */
/* ====================================================================== */
(function (root) {
    'use strict';
    var PVC = root.PVC;
    if (!PVC) return;
    var L = root.PVCLastgang;
    var DB_NAME = 'valeri_pvc', STORE = 'zeitreihen', KEY = 'lastgang', KEY_SB = 'lastgang_sb';

    /* ---------- IndexedDB ---------- */
    function openDB() {
        return new Promise(function (resolve, reject) {
            if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB nicht verfügbar')); return; }
            var req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error); };
        });
    }
    function idb(mode, fn) {
        return openDB().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(STORE, mode), st = tx.objectStore(STORE), req = fn(st);
                tx.oncomplete = function () { db.close(); resolve(req && req.result); };
                tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
            });
        });
    }

    /* ---------- Kompression (gzip über CompressionStream, sonst unkomprimiert) ---------- */
    function streamBytes(bytes, stream) {
        return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
    }
    function packen(werte) {
        var raw = new Uint8Array(L.encode(werte).buffer);
        if (typeof CompressionStream === 'undefined') return Promise.resolve({ format: 'roh', bytes: raw });
        return streamBytes(raw, new CompressionStream('gzip')).then(function (b) { return { format: 'gzip', bytes: b }; });
    }
    function entpacken(pack) {
        var p = pack.format === 'gzip' ? streamBytes(pack.bytes, new DecompressionStream('gzip')) : Promise.resolve(pack.bytes);
        return p.then(function (b) {
            var copy = new Uint8Array(b.length); copy.set(b);
            return L.decode(new Int32Array(copy.buffer));
        });
    }
    function inflateRaw(bytes) {
        if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('Dieser Browser kann XLSX nicht entpacken – bitte als CSV speichern.'));
        return streamBytes(bytes, new DecompressionStream('deflate-raw'));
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

    function speichern(id, jahr, werte) {
        return packen(werte).then(function (pack) {
            return idb('readwrite', function (st) { return st.put({ id: id, jahr: jahr, format: pack.format, bytes: pack.bytes }, KEY); })
                .then(function () { return pack; });
        });
    }

    /** Lädt den gespeicherten Lastgang in PVC.context.lastgang. */
    function laden() {
        var s = PVC.getState();
        if (!s.lastgang) { PVC.context.lastgang = null; return Promise.resolve(null); }
        return idb('readonly', function (st) { return st.get(KEY); }).then(function (rec) {
            if (!rec || rec.id !== s.lastgang.id) throw new Error('nicht gefunden');
            return entpacken(rec).then(function (werte) {
                PVC.context.lastgang = { id: rec.id, jahr: rec.jahr, werte: werte };
                return PVC.context.lastgang;
            });
        }).catch(function (e) {
            PVC.context.lastgang = null;
            PVC.showStatus('Der gespeicherte Lastgang „' + s.lastgang.name + '“ ist in diesem Browser nicht vorhanden (' + e.message + '). Bitte erneut importieren.', 'warn');
            return null;
        });
    }

    /**
     * Künftigen Lastgang aus „Zukünftiger Strombedarf“ (#61) laden: IndexedDB valeri_pvc, Schlüssel lastgang_sb,
     * gleiches Format wie der Import (#6) plus Herkunft (meta). Die Herkunft wird in den Zustand übernommen,
     * damit Auswahl, Report und Export sie kennen.
     */
    function ladenSB() {
        return idb('readonly', function (st) { return st.get(KEY_SB); }).then(function (rec) {
            var s = PVC.getState();
            if (!rec || !rec.bytes) {
                PVC.context.lastgangSB = null;
                return null;
            }
            return entpacken(rec).then(function (werte) {
                PVC.context.lastgangSB = { id: rec.id, jahr: rec.jahr, werte: werte, meta: rec.meta || {} };
                if (!s.lastgangSB || s.lastgangSB.id !== rec.id) {
                    s.lastgangSB = Object.assign({ id: rec.id, jahr: rec.jahr }, rec.meta || {});
                    PVC.setState(s);
                }
                return PVC.context.lastgangSB;
            });
        }).catch(function () { PVC.context.lastgangSB = null; return null; });
    }

    function deleteLastgangSB() {
        var s = PVC.getState();
        if (!s.lastgangSB) return Promise.resolve();
        if (typeof confirm === 'function' && !confirm('Künftigen Lastgang aus „Zukünftiger Strombedarf“ hier löschen? Auf der Seite „Zukünftiger Strombedarf“ bleibt er erhalten und kann erneut übergeben werden.')) return Promise.resolve();
        return idb('readwrite', function (st) { return st.delete(KEY_SB); }).catch(function () {}).then(function () {
            s.lastgangSB = null;
            if (s.values.lg_lastquelle === 'sb') delete s.values.lg_lastquelle;
            PVC.context.lastgangSB = null;
            PVC.context.cache = {};
            PVC.setState(s);
            PVC.renderAll();
            PVC.showStatus('Künftiger Lastgang gelöscht.', 'info');
        });
    }

    /* ---------- Datei lesen ---------- */
    function dateiLesen(file) {
        return file.arrayBuffer().then(function (buf) {
            var bytes = new Uint8Array(buf);
            if (bytes[0] === 0x50 && bytes[1] === 0x4b) return L.readXlsx(bytes, inflateRaw);       // „PK“ = ZIP/XLSX
            var text = new TextDecoder('utf-8').decode(bytes);
            if (text.indexOf('�') >= 0) text = new TextDecoder('windows-1252').decode(bytes);  // ANSI-Exporte
            return L.parseCSV(text).rows;
        });
    }

    /** Übernimmt Jahresverbrauch, Höchstleistung und Grundlast (skaliert) in Tab 1. */
    function kennzahlenUebernehmen(stats, name) {
        var s = PVC.getState(), P = root.PVCParams;
        var quelle = 'Aus Lastgang „' + name + '“';
        var heute = new Date().toISOString().slice(0, 10);
        P.setValue(s, 'lg_verbrauch', Math.round(stats.energieKWh));
        P.setValue(s, 'lg_peak', Math.round(stats.peakKW * 10) / 10);
        P.setValue(s, 'lg_grundlast', Math.round(stats.grundlastKW * 10) / 10);
        ['lg_verbrauch', 'lg_peak', 'lg_grundlast'].forEach(function (id) { P.setSource(s, id, quelle, heute); });
    }

    function importLastgang(file, opt) {
        var t0 = Date.now();
        PVC.showStatus('Lastgang „' + file.name + '“ wird eingelesen …', 'info');
        return dateiLesen(file).then(function (rows) {
            var res = L.processRows(rows, opt || {});
            var stats = L.kennzahlen(res.werte, res.jahr);
            var id = 'lg-' + Date.now().toString(36);
            return speichern(id, res.jahr, res.werte).catch(function (e) {
                res.hinweise.push('Speichern in IndexedDB fehlgeschlagen (' + e.message + ') – der Lastgang gilt nur bis zum Neuladen der Seite.');
            }).then(function () {
                var s = PVC.getState();
                s.lastgang = {
                    id: id, name: file.name, groesseBytes: file.size, importedAt: new Date().toISOString(), jahr: res.jahr,
                    info: res.info, hinweise: res.hinweise,
                    stats: { energieKWh: stats.energieKWh, peakKW: stats.peakKW, peakZeit: stats.peakZeit, grundlastKW: stats.grundlastKW, minKW: stats.minKW, benutzungsdauerH: stats.benutzungsdauerH }
                };
                delete s.values.lg_lastquelle;
                kennzahlenUebernehmen(stats, file.name);
                PVC.context.lastgang = { id: id, jahr: res.jahr, werte: res.werte };
                PVC.context.cache = {};
                PVC.setState(s);
                PVC.renderAll();
                PVC.showStatus('Lastgang eingelesen: ' + res.info.messwerte.toLocaleString('de-DE') + ' Werte in ' + ((Date.now() - t0) / 1000).toFixed(2).replace('.', ',') + ' s.', 'info');
                return res;
            });
        }).catch(function (e) {
            PVC.showStatus('Lastgang konnte nicht eingelesen werden: ' + e.message, 'error');
            throw e;
        });
    }

    function deleteLastgang() {
        var s = PVC.getState();
        if (!s.lastgang) return Promise.resolve();
        if (typeof confirm === 'function' && !confirm('Gespeicherten Lastgang „' + s.lastgang.name + '“ löschen? Es wird dann mit dem synthetischen Profil gerechnet.')) return Promise.resolve();
        return idb('readwrite', function (st) { return st.delete(KEY); }).catch(function () {}).then(function () {
            s.lastgang = null;
            ['lg_lastquelle', 'lg_lastgang_faktor', 'lg_lastgang_zusatz'].forEach(function (id) { root.PVCParams.resetValue(s, id); });
            PVC.context.lastgang = null;
            PVC.context.cache = {};
            PVC.setState(s);
            PVC.renderAll();
            PVC.showStatus('Lastgang gelöscht.', 'info');
        });
    }

    function applyLastgangKennzahlen() {
        var r = PVC.getResults();
        var s = PVC.getState();
        if (!s.lastgang || !r || !r.lastprofilStat || r.lastprofil.quelle !== 'lastgang') return;
        var st = r.lastprofilStat;
        kennzahlenUebernehmen({ energieKWh: st.energieKWh, peakKW: st.peakKW, grundlastKW: st.grundlast5KW }, s.lastgang.name + (r.lastprofil.skaliert ? ' (skaliert)' : ''));
        PVC.setState(s);
        PVC.renderAll();
        PVC.showStatus('Kennzahlen des Lastgangs in die Stammdaten übernommen.', 'info');
    }

    /* ---------- Export/Import mit Lastgang ---------- */
    var baseBuildExport = PVC.buildExport;
    var exportJSONBase = PVC.exportJSON;
    PVC.exportJSON = function () {
        var lg = PVC.getState().lastgang ? PVC.context.lastgang : null;
        var sb = PVC.getState().lastgangSB ? PVC.context.lastgangSB : null;
        if (!lg && !sb) return exportJSONBase();
        Promise.all([lg ? packen(lg.werte) : null, sb ? packen(sb.werte) : null]).then(function (p) {
            var data = baseBuildExport(PVC.getState());
            if (lg) data.lastgangDaten = { id: lg.id, jahr: lg.jahr, format: p[0].format, base64: toBase64(p[0].bytes) };
            if (sb) data.lastgangSBDaten = { id: sb.id, jahr: sb.jahr, meta: sb.meta, format: p[1].format, base64: toBase64(p[1].bytes) };
            PVC.downloadText('valeri_pv_campus_' + data.exportedAt.slice(0, 10) + '.json', JSON.stringify(data, null, 2), 'application/json');
            PVC.showStatus('Eingaben inkl. ' + (lg && sb ? 'gemessenem und künftigem Lastgang' : lg ? 'Lastgang' : 'künftigem Lastgang') + ' exportiert.', 'info');
        });
    };

    var importJSONBase = PVC.importJSON;
    PVC.importJSON = function (event) {
        var file = event && event.target && event.target.files && event.target.files[0];
        if (!file) return;
        file.text().then(function (text) {
            var raw = JSON.parse(text);
            var next = PVC.migrateState(raw);
            var d = raw.lastgangDaten;
            var schritt = Promise.resolve();
            if (d && next.lastgang && d.id === next.lastgang.id) {
                var pack = { format: d.format, bytes: fromBase64(d.base64) };
                schritt = entpacken(pack).then(function (werte) {
                    PVC.context.lastgang = { id: d.id, jahr: d.jahr, werte: werte };
                    return idb('readwrite', function (st) { return st.put({ id: d.id, jahr: d.jahr, format: pack.format, bytes: pack.bytes }, KEY); }).catch(function () {});
                });
            } else {
                PVC.context.lastgang = null;
            }
            var dsb = raw.lastgangSBDaten;
            if (dsb && next.lastgangSB && dsb.id === next.lastgangSB.id) {
                var packSB = { format: dsb.format, bytes: fromBase64(dsb.base64) };
                schritt = schritt.then(function () { return entpacken(packSB); }).then(function (werte) {
                    PVC.context.lastgangSB = { id: dsb.id, jahr: dsb.jahr, werte: werte, meta: dsb.meta || {} };
                    return idb('readwrite', function (st) { return st.put({ id: dsb.id, jahr: dsb.jahr, meta: dsb.meta || {}, format: packSB.format, bytes: packSB.bytes }, KEY_SB); }).catch(function () {});
                });
            } else {
                PVC.context.lastgangSB = null;
            }
            return schritt.then(function () {
                PVC.context.cache = {};
                PVC.setState(next);
                PVC.renderAll();
                PVC.openTab(next.ui.activeTab);
                if (next.lastgang && !PVC.context.lastgang) laden().then(PVC.recalculate);
                PVC.showStatus('Eingaben aus „' + file.name + '“ geladen' + (d ? ' (inkl. Lastgang).' : '.'), 'info');
            });
        }).catch(function (err) {
            PVC.showStatus('Import fehlgeschlagen: ' + err.message, 'error');
        });
        event.target.value = '';
    };

    var resetAllBase = PVC.resetAll;
    PVC.resetAll = function () {
        var had = PVC.getState().lastgang, hadSB = PVC.getState().lastgangSB;
        resetAllBase();
        if (had && !PVC.getState().lastgang) {
            PVC.context.lastgang = null; PVC.context.cache = {};
            idb('readwrite', function (st) { return st.delete(KEY); }).catch(function () {});
            PVC.recalculate();
        }
        if (hadSB && !PVC.getState().lastgangSB) {
            PVC.context.lastgangSB = null; PVC.context.cache = {};
            idb('readwrite', function (st) { return st.delete(KEY_SB); }).catch(function () {});
            PVC.recalculate();
        }
    };

    /* ---------- Beispielprojekte (#28) ---------- */
    function ladeBeispiel(id) {
        if (!id) return Promise.resolve();
        var B = root.PVCBeispiele;
        if (!B || !root.PVCData) return Promise.resolve();
        if (typeof confirm === 'function' && !confirm('Beispielprojekt laden?\n\nDie aktuellen Eingaben und ein gespeicherter Lastgang werden ersetzt. ' +
            'Wenn Sie sie behalten möchten, sichern Sie sie vorher mit „⬇️ Export“ als JSON.')) return Promise.resolve();
        return root.PVCData.load('beispiele/' + id).then(function (b) {
            var z = B.zustand(b, PVC);
            return speichern(z.lastgang.id, z.lastgang.jahr, z.lastgang.werte).catch(function () {
                PVC.showStatus('Lastgang des Beispiels konnte nicht in IndexedDB gespeichert werden – er gilt bis zum Neuladen der Seite.', 'warn');
            }).then(function () {
                z.state.ui = Object.assign({}, z.state.ui, { activeTab: 'tab-ergebnisse' });
                PVC.context.lastgang = z.lastgang;
                PVC.context.cache = {};
                PVC.setState(z.state);
                PVC.renderAll();
                PVC.openTab('tab-ergebnisse');
                PVC.showStatus('„' + b.titel + '“ geladen – ' + B.KENNZEICHNUNG + '.', 'info');
                return z;
            });
        }).catch(function (e) {
            PVC.showStatus('Beispielprojekt konnte nicht geladen werden: ' + e.message, 'error');
        });
    }

    PVC.ladeBeispiel = ladeBeispiel;
    PVC.importLastgang = importLastgang;
    PVC.deleteLastgang = deleteLastgang;
    PVC.applyLastgangKennzahlen = applyLastgangKennzahlen;
    PVC.ladenLastgang = laden;
    PVC.ladenLastgangSB = ladenSB;
    PVC.deleteLastgangSB = deleteLastgangSB;

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', function () {
            if (!document.getElementById('pvc-form')) return;
            if (PVC.getState().lastgang) laden().then(function (lg) { if (lg) { PVC.context.cache = {}; PVC.recalculate(); } });
            ladenSB().then(function (sb) {
                if (sb || PVC.getState().lastgangSB) { PVC.context.cache = {}; PVC.renderAll(); PVC.recalculate(); }
            });
        });
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Report: Exporte (CSV, PNG) und Druck (#21)                               */
/* ====================================================================== */
(function (root) {
    'use strict';
    var PVC = root.PVC;
    if (!PVC) return;
    var hasDOM = typeof document !== 'undefined' && document && typeof document.createElement === 'function';

    function datum() { return new Date().toISOString().slice(0, 10); }
    function titel() {
        var v = root.PVCParams.getValues(PVC.getState());
        return v.lg_name || 'Liegenschaft';
    }
    function dateiname(art, endung) {
        var n = titel().replace(/[^A-Za-z0-9ÄÖÜäöüß_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'liegenschaft';
        return 'valeri_pv_campus_' + n + '_' + art + '_' + datum() + '.' + endung;
    }

    function exportZahlungsreihe() {
        var r = PVC.getResults();
        if (!r || !r.wirtschaft) { PVC.showStatus('Keine Zahlungsreihe – zuerst eine aktive PV-Teilanlage anlegen.', 'error'); return; }
        PVC.downloadText(dateiname('zahlungsreihe', 'csv'), root.PVCReport.csvZahlungsreihe(r.wirtschaft, { titel: titel(), datum: datum() }), 'text/csv;charset=utf-8');
        PVC.showStatus('Zahlungsreihe als CSV exportiert (Semikolon, Dezimalkomma).', 'info');
    }

    function exportZeitreihen() {
        var r = PVC.getResults();
        if (!r || !r.lastprofil || !r.lastprofil.werte) { PVC.showStatus('Keine Zeitreihen vorhanden.', 'error'); return; }
        PVC.downloadText(dateiname('zeitreihen', 'csv'), root.PVCReport.csvZeitreihen(r), 'text/csv;charset=utf-8');
        PVC.showStatus('Zeitreihen des ersten Betriebsjahres als CSV exportiert.', 'info');
    }

    function exportKosten() {
        var st = PVC.getState();
        var txt = root.PVCReport.csvKosten(st.anlagen, root.PVCParams.getValues(st), st.kostenSpeicher || {}, { titel: titel(), datum: datum() });
        if (!txt) { PVC.showStatus('Keine Kostenaufstellung – bei einer Teilanlage „Kostenaufstellung“ als Investition wählen.', 'error'); return; }
        PVC.downloadText(dateiname('kostenaufstellung', 'csv'), txt, 'text/csv;charset=utf-8');
        PVC.showStatus('Kostenaufstellung als CSV exportiert (Semikolon, Dezimalkomma).', 'info');
    }

    /** PNG eines Diagramms mit dem aktuellen Hintergrund (dunkel bzw. weiß in der Report-Ansicht). */
    function canvasPNG(canvas) {
        var c = document.createElement('canvas');
        c.width = canvas.width; c.height = canvas.height;
        var g = c.getContext('2d');
        g.fillStyle = document.body.classList.contains('report-mode') ? '#ffffff' : '#0f172a';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(canvas, 0, 0);
        return c.toDataURL('image/png');
    }
    function ladePNG(canvas, name) {
        var a = document.createElement('a');
        a.href = canvasPNG(canvas);
        a.download = name;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
    }
    function exportDiagramm(id) {
        var c = document.getElementById(id);
        if (c) ladePNG(c, dateiname(id.replace(/^pvc-/, ''), 'png'));
    }
    /** Alle sichtbaren Diagramme des aktiven Tabs (in der Report-Ansicht alle) als PNG. */
    function exportDiagramme() {
        var liste = Array.prototype.slice.call(document.querySelectorAll('.pvc-chart-box canvas')).filter(function (c) { return c.offsetParent !== null && c.width > 0; });
        if (!liste.length) { PVC.showStatus('Keine sichtbaren Diagramme.', 'error'); return; }
        liste.forEach(function (c, i) { setTimeout(function () { exportDiagramm(c.id); }, i * 250); });
        PVC.showStatus(liste.length + ' Diagramm' + (liste.length > 1 ? 'e' : '') + ' als PNG exportiert.', 'info');
    }

    /* ---------- Druck: immer in der Report-Ansicht, Diagramme neu vermessen ---------- */
    var druckModus = false;
    function chartsNeu() {
        if (root.Chart && root.Chart.instances) Object.keys(root.Chart.instances).forEach(function (k) { root.Chart.instances[k].resize(); });
    }
    function vorDruck() {
        if (!document.body.classList.contains('report-mode')) { druckModus = true; PVC.toggleReportMode(true); }
        chartsNeu();
    }
    function nachDruck() {
        if (druckModus) { druckModus = false; PVC.toggleReportMode(false); }
        chartsNeu();
    }
    function drucken() {
        vorDruck();
        setTimeout(function () { root.print(); }, 300);
    }
    if (hasDOM && typeof root.addEventListener === 'function') {
        root.addEventListener('beforeprint', vorDruck);
        root.addEventListener('afterprint', nachDruck);
    }

    PVC.exportZahlungsreihe = exportZahlungsreihe;
    PVC.exportZeitreihen = exportZeitreihen;
    PVC.exportKosten = exportKosten;
    PVC.exportDiagramm = exportDiagramm;
    PVC.exportDiagramme = exportDiagramme;
    PVC.drucken = drucken;
})(typeof globalThis !== 'undefined' ? globalThis : this);
