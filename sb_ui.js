/*
 * sb_ui.js – Darstellung der Seite „Zukünftiger Strombedarf“ (#36)
 *
 * Eingabefelder aus dem Parameter-Modell, Verbraucherliste, Kennzahlen,
 * Tabellen, Diagramme (Chart.js), Narrative und Report.
 */
(function (root) {
    'use strict';

    var P = root.PVCParams;
    var SB = root.SB;
    if (!SB || typeof document === 'undefined') return;

    var UI = root.SBUI = { teile: [] };

    function el(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function fmt(x, d) {
        if (typeof x !== 'number' || !isFinite(x)) return '–';
        return x.toLocaleString('de-DE', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
    }
    function kW(x) { return fmt(x, x < 100 ? 1 : 0) + ' kW'; }
    function kWh(x) { return Math.abs(x) >= 1e6 ? fmt(x / 1e6, 2) + ' GWh' : Math.abs(x) >= 1e4 ? fmt(x / 1e3, 0) + ' MWh' : fmt(x, 0) + ' kWh'; }
    function eur(x) { return fmt(x, 0) + ' €'; }
    UI.el = el; UI.esc = esc; UI.fmt = fmt; UI.kW = kW; UI.kWh = kWh; UI.eur = eur;

    /* ------------------------------------------------------------------ */
    /* Parameterfelder                                                      */
    /* ------------------------------------------------------------------ */

    var zaehler = 0;
    function fieldHTML(state, p) {
        var catId = P.categoryOf(state, p.id);
        var cat = P.CATEGORIES[catId];
        var uid = 'sb-f-' + p.id + '-' + (++zaehler);
        var v = P.getValue(state, p.id);
        if (v === null || v === undefined) v = '';
        var locked = (P.isLocked(p.id) && !P.hasOverride(state, p.id)) || P.isReadonly(state, p.id);
        var input;
        if (p.type === 'select') {
            var options = P.resolve(p.options, state) || [];
            input = '<select id="' + uid + '" data-pid="' + p.id + '"' + (locked ? ' disabled' : '') + '>' + options.map(function (o) {
                return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(v) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
            }).join('') + '</select>';
        } else if (p.type === 'fixed') {
            input = '<div class="pvc-fixed" id="' + uid + '">' + esc(P.displayValue(state, p.id)) + '</div>';
        } else if (p.type === 'bool') {
            input = '<label class="pvc-check"><input type="checkbox" id="' + uid + '" data-pid="' + p.id + '"' + (v ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + esc(p.checkLabel || 'ja') + '</label>';
        } else {
            var attrs = p.type === 'number'
                ? ' type="number" inputmode="decimal"' + (p.step !== undefined ? ' step="' + p.step + '"' : ' step="any"') +
                  (p.min !== undefined ? ' min="' + p.min + '"' : '') + (p.max !== undefined ? ' max="' + p.max + '"' : '')
                : ' type="' + (p.inputType || 'text') + '"' + (p.placeholder ? ' placeholder="' + esc(p.placeholder) + '"' : '');
            input = '<input id="' + uid + '" data-pid="' + p.id + '"' + attrs + ' value="' + esc(v) + '"' + (locked ? ' disabled' : '') + '>';
        }
        var actions = '';
        if (P.isLocked(p.id) && p.type !== 'fixed') actions += '<button type="button" class="pvc-icon-btn pvc-lock" data-action="override" data-pid="' + p.id + '" title="Vorgabewert überschreiben">🔒</button>';
        actions += '<button type="button" class="pvc-icon-btn pvc-reset" data-action="reset" data-pid="' + p.id + '" title="Vorgabewert wiederherstellen">↺</button>';
        actions += '<button type="button" class="pvc-icon-btn pvc-info-btn" data-action="info" data-pid="' + p.id + '" title="Hilfe, Quelle und Stand">ⓘ</button>';
        return '<div class="pvc-field cat-' + catId + (p.wide ? ' pvc-wide' : '') + '" data-field="' + p.id + '" style="--cat-color:' + cat.color + '"' + (P.isRelevant(state, p.id) ? '' : ' hidden') + '>' +
            '<label for="' + uid + '"><span class="pvc-cat-dot" title="' + esc(P.categoryLabel(state, p.id)) + '"></span>' + esc(p.label) +
            (p.unit ? ' <span class="pvc-unit">[' + esc(p.unit) + ']</span>' : '') + '</label>' +
            '<div class="pvc-input-row">' + input + '<span class="pvc-actions-inline">' + actions + '</span></div>' +
            '<div class="pvc-meta"></div><div class="pvc-details" hidden></div></div>';
    }

    function detailsHTML(state, p) {
        var cat = P.CATEGORIES[P.categoryOf(state, p.id)];
        var src = P.getSource(state, p.id);
        var readonly = P.isReadonly(state, p.id);
        var editable = (!P.isLocked(p.id) || P.hasOverride(state, p.id)) && !readonly;
        var html = '<p><b>' + esc(P.categoryLabel(state, p.id)) + ':</b> ' + esc(cat.beschreibung) + '</p>';
        if (p.help) html += '<p>' + esc(p.help) + '</p>';
        if (editable && p.type !== 'fixed') {
            html += '<div class="pvc-source-edit">' +
                '<label>Quelle <input type="text" data-src-pid="' + p.id + '" data-src-field="source" value="' + esc(src.eigen ? src.source : '') + '" placeholder="' + esc(P.resolve(p.source, state) || '') + '"></label>' +
                '<label>Stand <input type="date" data-src-pid="' + p.id + '" data-src-field="asOf" value="' + esc(/^\d{4}-\d{2}-\d{2}$/.test(src.asOf) && src.eigen ? src.asOf : '') + '"></label></div>';
        } else if (readonly) {
            html += '<p class="pvc-muted">' + esc(p.readonlyText || 'Regionaler Durchschnitt aus dem Netzentgelt-Katalog – zum Ändern „Eigene Werte vom VNB“ einschalten.') + '</p>';
        } else if (P.isLocked(p.id)) {
            html += '<p class="pvc-muted">Zum Ändern „🔒 Überschreiben“ wählen; der Wert wird dann im Report als überschrieben ausgewiesen.</p>';
        }
        return html;
    }

    function refreshField(state, id) {
        var p = P.BY_ID[id];
        if (!p) return;
        var status = P.getStatus(state, id);
        var src = P.getSource(state, id);
        var readonly = P.isReadonly(state, id);
        var locked = (P.isLocked(id) && !P.hasOverride(state, id)) || readonly;
        var v = P.getValue(state, id);
        if (v === null || v === undefined) v = '';
        var catId = P.categoryOf(state, id);
        var err = p.type === 'number' && v !== '' ? P.validate(p, typeof v === 'number' ? v : P.parseValue(p, v)) : null;
        document.querySelectorAll('.pvc-field[data-field="' + id + '"]').forEach(function (f) {
            f.classList.toggle('is-overridden', status === 'ueberschrieben');
            f.classList.toggle('is-modified', status === 'geaendert');
            f.classList.toggle('is-locked', locked);
            f.classList.toggle('is-invalid', !!err);
            f.classList.toggle('is-readonly', readonly);
            P.CATEGORY_ORDER.forEach(function (c) { f.classList.toggle('cat-' + c, c === catId); });
            f.style.setProperty('--cat-color', P.CATEGORIES[catId].color);
            f.hidden = !P.isRelevant(state, id);
            var inp = f.querySelector('[data-pid]');
            if (inp) {
                inp.disabled = locked;
                if (inp.tagName === 'SELECT') {
                    var opts = P.resolve(p.options, state) || [];
                    var html = opts.map(function (o) { return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(v) ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('');
                    if (inp.innerHTML !== html) inp.innerHTML = html;
                }
                if (document.activeElement !== inp) {
                    if (inp.type === 'checkbox') inp.checked = !!v;
                    else if (String(inp.value) !== String(v)) inp.value = v;
                }
                inp.title = err || '';
            }
            var fixed = f.querySelector('.pvc-fixed');
            if (fixed) fixed.textContent = P.displayValue(state, id);
            var meta = f.querySelector('.pvc-meta');
            if (meta) {
                var parts = [];
                var abg = p.abgeleitet && !err ? P.resolve(p.abgeleitet, state) : '';
                if (abg) parts.push('<b class="pvc-abgeleitet">' + esc(abg) + '</b>');
                if (p.type === 'number' && Math.abs(Number(v)) >= 10000) parts.push('<b>' + esc(P.displayValue(state, id)) + (p.unit ? ' ' + esc(p.unit) : '') + '</b>');
                if (status === 'ueberschrieben') parts.push('<span class="pvc-badge warn">überschrieben</span>');
                else if (status === 'geaendert') parts.push('<span class="pvc-badge">geändert</span>');
                parts.push(esc(src.source) + (src.asOf ? ' · Stand ' + esc(P.formatDate(src.asOf)) : ''));
                if (status !== 'vorgabe') parts.push('Vorgabe: ' + esc(P.formatDefault(state, id)) + (p.unit ? ' ' + esc(p.unit) : ''));
                if (err) parts.push('<span class="pvc-err">' + esc(err) + '</span>');
                meta.innerHTML = parts.join(' · ');
            }
            var details = f.querySelector('.pvc-details');
            if (details && !details.hidden) details.innerHTML = detailsHTML(state, p);
        });
    }

    function renderInputs(state) {
        document.querySelectorAll('[data-param-ids]').forEach(function (box) {
            var ids = box.getAttribute('data-param-ids').split(',').filter(function (id) { return !!P.BY_ID[id]; });
            box.innerHTML = ids.map(function (id) { return fieldHTML(state, P.BY_ID[id]); }).join('');
            box.hidden = !ids.length;
            ids.forEach(function (id) { refreshField(state, id); });
        });
        UI.teile.forEach(function (t) { if (t.renderInputs) t.renderInputs(state); });
        var sz = el('sb-szenario');
        if (sz) sz.value = state.ui.szenario;
    }
    function refreshInputs(state) {
        var seen = {};
        document.querySelectorAll('.pvc-field[data-field]').forEach(function (f) {
            var id = f.getAttribute('data-field');
            if (!seen[id]) { seen[id] = true; refreshField(state, id); }
        });
        UI.teile.forEach(function (t) { if (t.refreshInputs) t.refreshInputs(state); });
    }
    UI.fieldHTML = fieldHTML;
    UI.refreshField = refreshField;

    /* ------------------------------------------------------------------ */
    /* Ereignisse                                                          */
    /* ------------------------------------------------------------------ */

    function onInput(e) {
        var t = e.target;
        var pid = t.getAttribute && t.getAttribute('data-pid');
        if (pid) {
            if (t.tagName === 'INPUT' && t.type === 'text' && e.type === 'change') return;
            var raw = t.type === 'checkbox' ? t.checked : t.value;
            if (t.type === 'number' && raw === '') return;
            SB.updateValue(pid, raw);
            return;
        }
        var spid = t.getAttribute && t.getAttribute('data-src-pid');
        if (spid && e.type === 'change') {
            var box = t.closest('.pvc-source-edit');
            SB.updateSource(spid, box.querySelector('[data-src-field="source"]').value.trim(), box.querySelector('[data-src-field="asOf"]').value);
            return;
        }
        UI.teile.forEach(function (tl) { if (tl.onInput) tl.onInput(e); });
    }

    function onClick(e) {
        var b = e.target.closest && e.target.closest('[data-action]');
        if (!b) return;
        var pid = b.getAttribute('data-pid');
        var action = b.getAttribute('data-action');
        var state = SB.getState();
        if (action === 'override') {
            if (P.hasOverride(state, pid)) { SB.resetParam(pid); return; }
            SB.overrideParam(pid);
        } else if (action === 'reset') {
            SB.resetParam(pid);
        } else if (action === 'info') {
            var field = b.closest('.pvc-field');
            var d = field.querySelector('.pvc-details');
            d.hidden = !d.hidden;
            if (!d.hidden) d.innerHTML = detailsHTML(state, P.BY_ID[pid]);
        } else {
            UI.teile.forEach(function (t) { if (t.onClick) t.onClick(action, b, e); });
        }
    }

    /* ------------------------------------------------------------------ */
    /* Kleine Bausteine                                                    */
    /* ------------------------------------------------------------------ */

    UI.kpi = function (label, value, unit, sub, cls) {
        return '<div class="pvc-kpi' + (cls ? ' ' + cls : '') + '"><div class="k-label">' + esc(label) + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    };
    UI.hinweis = function (text, art) { return '<div class="sb-hinweis' + (art ? ' ' + art : '') + '">' + text + '</div>'; };
    UI.kachel = function (label, zahl, einheit, zusatz, cls) {
        return '<div class="pvc-rs-kachel' + (cls ? ' ' + cls : '') + '"><span class="pvc-rs-label">' + esc(label) + '</span>' +
            '<span class="pvc-rs-zahl">' + zahl + (einheit ? ' <small>' + esc(einheit) + '</small>' : '') + '</span>' +
            (zusatz ? '<span class="pvc-rs-zusatz">' + zusatz + '</span>' : '') + '</div>';
    };

    /** Chart.js-Diagramm anlegen bzw. ersetzen. */
    var charts = {};
    UI.chart = function (id, config) {
        var c = el(id);
        if (!c || !root.Chart) return null;
        if (charts[id]) charts[id].destroy();
        var bericht = document.body.classList.contains('report-mode');
        config.options = config.options || {};
        config.options.animation = false;
        config.options.locale = 'de-DE';
        config.options.responsive = true;
        config.options.maintainAspectRatio = false;
        var farbe = bericht ? '#000' : '#cbd5e1', gitter = bericht ? '#ddd' : 'rgba(255,255,255,0.08)';
        config.options.plugins = config.options.plugins || {};
        config.options.plugins.legend = Object.assign({ labels: { color: farbe, boxWidth: 12 } }, config.options.plugins.legend || {});
        Object.keys(config.options.scales || {}).forEach(function (k) {
            var s = config.options.scales[k];
            s.ticks = Object.assign({ color: farbe }, s.ticks || {});
            s.grid = Object.assign({ color: gitter }, s.grid || {});
            if (s.title) s.title = Object.assign({ color: farbe }, s.title);
        });
        charts[id] = new root.Chart(c.getContext('2d'), config);
        return charts[id];
    };
    UI.charts = charts;

    /* ------------------------------------------------------------------ */
    /* Cockpit und Gesamtdarstellung                                       */
    /* ------------------------------------------------------------------ */

    function renderCockpit(state, r) {
        var st = el('sb-cockpit-status');
        if (st) {
            st.textContent = r && r.ok ? '✓ gerechnet (' + fmt(r.rechenzeitMs || 0) + ' ms)' : '⚠ ' + ((r && r.fehler) || 'nicht gerechnet');
            st.className = 'pvc-rs-status';
        }
        var box = el('sb-cockpit');
        if (box) box.classList.toggle('unvollstaendig', !(r && r.ok));
        var w = el('sb-cockpit-werte');
        if (w) w.innerHTML = UI.cockpitKacheln ? UI.cockpitKacheln(state, r) : '';
        var h = el('sb-cockpit-hinweis');
        if (h) h.innerHTML = r && r.hinweise && r.hinweise.length ? '<span class="pvc-muted">' + esc(r.hinweise[0]) + (r.hinweise.length > 1 ? ' (+' + (r.hinweise.length - 1) + ')' : '') + '</span>' : '';
    }

    function render(state, r) {
        renderCockpit(state, r);
        UI.teile.forEach(function (t) {
            try { if (t.render) t.render(state, r); } catch (e) { if (root.console) console.error(e); }
        });
    }
    render.renderInputs = renderInputs;
    render.refreshInputs = refreshInputs;
    render.onTab = function () { var s = SB.getState(); UI.teile.forEach(function (t) { if (t.onTab) t.onTab(s, SB.getResults()); }); };

    UI.init = function () {
        document.body.addEventListener('input', onInput);
        document.body.addEventListener('change', onInput);
        document.body.addEventListener('click', onClick);
    };

    SB.onUpdate(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 1: Basislastgang und Netzanschluss (#51)                           */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB, P = root.PVCParams;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;

    /** Auswahl Einheit/Zeitstempel/Zeitangaben wie beim Lastgang-Import des PV-Campus. */
    UI.importOptHTML = function (prefix) {
        return '<label>Einheit <select id="' + prefix + '-unit"><option value="auto">automatisch</option><option value="kW">kW (Leistungsmittelwert)</option><option value="kWh">kWh je Intervall</option></select></label>' +
            '<label>Zeitstempel kennzeichnet <select id="' + prefix + '-stamp"><option value="auto">automatisch</option><option value="start">Beginn des Intervalls</option><option value="end">Ende des Intervalls</option></select></label>' +
            '<label>Zeitangaben <select id="' + prefix + '-zone"><option value="auto">automatisch</option><option value="lokal">Ortszeit mit Sommerzeit</option><option value="mez">MEZ ohne Umstellung</option><option value="utc">UTC</option></select></label>';
    };
    UI.importOpt = function (prefix) {
        var g = function (k) { var x = el(prefix + '-' + k); return x ? x.value : 'auto'; };
        return { unit: g('unit'), stamp: g('stamp'), zone: g('zone') };
    };

    function quelleBox(state) {
        var box = el('sb-basis-quelle-box');
        if (!box) return;
        var q = P.getValue(state, 'sb_basis_quelle');
        var html = '';
        if (q === 'pvc') {
            var lg = SB.context.pvc && SB.context.pvc.lastgang;
            html = lg
                ? UI.hinweis('Gelesen aus dem PV-Campus: <b>' + esc(lg.name) + '</b> (Bezugsjahr ' + lg.jahr + (lg.importedAt ? ', eingelesen am ' + esc(P.formatDate(lg.importedAt.slice(0, 10))) : '') + '). Skalierung und Zusatzlast des PV-Campus bleiben hier unberücksichtigt.', 'info')
                : UI.hinweis('Im PV-Campus ist in diesem Browser kein gemessener Lastgang gespeichert. Bitte dort in Tab 1 einlesen oder hier einen eigenen Lastgang wählen.');
            html += '<div class="sb-knoepfe pvc-no-report"><button type="button" class="btn-secondary" data-action="sb-pvc-neu">⟳ Erneut aus dem PV-Campus lesen</button></div>';
        } else if (q === 'import') {
            html = '<div class="sb-import-row pvc-no-report"><label class="pvc-file-btn btn-secondary">📂 Lastgang einlesen …<input type="file" id="sb-basis-file" accept=".csv,.txt,.xlsx,text/csv" hidden></label>' + UI.importOptHTML('sb-basis-opt') + '</div>';
            if (state.basis) {
                html += UI.hinweis('Eigener Lastgang: <b>' + esc(state.basis.name) + '</b> (Bezugsjahr ' + state.basis.jahr + ', eingelesen am ' + esc(P.formatDate(state.basis.importedAt.slice(0, 10))) + ')' +
                    (state.basis.hinweise && state.basis.hinweise.length ? '<ul class="pvc-hinweise">' + state.basis.hinweise.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') + '</ul>' : '') +
                    ' <button type="button" class="pvc-icon-btn pvc-no-report" data-action="sb-basis-loeschen" title="Eigenen Lastgang löschen">🗑️</button>', 'info');
            } else {
                html += '<p class="pvc-muted">CSV- oder XLSX-Export des Netzbetreibers bzw. Energiemanagements (¼-h-Werte). Die Datei wird nur lokal im Browser verarbeitet und in IndexedDB gespeichert.</p>';
            }
        }
        if (box._html !== html) { box.innerHTML = html; box._html = html; }
        var syn = document.querySelector('[data-param-ids^="lg_verbrauch"]');
        if (syn) syn.hidden = q !== 'synthetisch' && !(SB.getResults() && SB.getResults().basis && SB.getResults().basis.quelle === 'synthetisch');
        var f = el('sb-basis-file');
        if (f && !f._gebunden) {
            f._gebunden = true;
            f.addEventListener('change', function () {
                if (f.files && f.files[0]) SB.importBasis(f.files[0], UI.importOpt('sb-basis-opt'));
                f.value = '';
            });
        }
    }

    function netzHinweis(state) {
        var box = el('sb-netz-hinweis');
        if (!box) return;
        box.innerHTML = P.getValue(state, 'netz_vnb_werte') ? '' :
            UI.hinweis('<b>Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.</b> Die Netzentgelte gelten im Jahresleistungspreissystem: unter 2.500 Benutzungsstunden der Tarif mit hohem Arbeits- und niedrigem Leistungspreis, darüber umgekehrt. Bei 2.500 h hat die Kostenkurve einen Knick, keinen Sprung.');
    }

    /** Woche (Mo–So) um einen Viertelstundenindex. */
    function wocheUm(idx, tage) {
        var tag = Math.floor(idx / 96);
        var start = tag;
        while (start > 0 && tage[start].wochentag !== 1) start--;
        return Math.min(start, 365 - 7);
    }

    function render(state, r) {
        quelleBox(state);
        netzHinweis(state);
        var k = el('sb-basis-kpis');
        if (!r || !r.basis || !r.basis.ok) {
            if (k) k.innerHTML = UI.hinweis(esc(r && r.fehler || 'Basislastgang nicht verfügbar.'), 'fehler');
            return;
        }
        var b = r.basis, st = b.stat, g = r.netzgrenze, n = r.basisNetz;
        var L = root.PVCLastgang;
        if (k) {
            k.innerHTML = UI.kpi('Jahresenergie', fmt(st.energieKWh / 1000, 0), 'MWh/a', esc(b.label)) +
                UI.kpi('Jahreshöchstleistung', fmt(st.peakKW, 0), 'kW', esc(L.formatSlot(b.jahr, st.peakIndex))) +
                UI.kpi('Benutzungsdauer', fmt(st.benutzungsdauerH, 0), 'h/a', st.benutzungsdauerH >= 2500 ? 'ab 2.500 h: Tarif mit hohem Leistungspreis' : 'unter 2.500 h: Tarif mit hohem Arbeitspreis') +
                UI.kpi('Maßgebliche Anschlussgrenze', isFinite(g.grenzeKW) ? fmt(g.grenzeKW, 0) : '–', 'kW', g.massgeblich === 'trafo' ? 'Trafo (' + fmt(g.trafoKW, 0) + ' kW Wirkleistung)' : 'vereinbarte Netzanschlussleistung', r.basisAmpel === 'rot' ? 'bad' : r.basisAmpel === 'gelb' ? 'warn' : 'good') +
                UI.kpi('Auslastung heute', isFinite(g.grenzeKW) ? fmt(st.peakKW / g.grenzeKW * 100, 0) : '–', '%', '<span class="sb-ampel ' + r.basisAmpel + '"></span>' + fmt(r.basisViertelUeber) + ' Viertelstunden über der Grenze') +
                (n ? UI.kpi('Netzentgelte, Umlagen, Messung', fmt(n.summeEUR, 0), '€/a', 'davon Netzentgelt ' + fmt(n.netzentgelt.summeEUR, 0) + ' € (' + (n.netzentgelt.stufe === 'ab' ? 'ab' : 'unter') + ' 2.500 h)') : '');
        }
        // Woche mit der Jahreshöchstleistung
        var tage = root.SBMath.kalender(b.jahr, P.getValue(state, 'sb_feiertage'));
        var w0 = wocheUm(st.peakIndex, tage);
        var labels = [], daten = [];
        for (var i = w0 * 96; i < (w0 + 7) * 96; i++) { labels.push(L.formatSlot(b.jahr, i).slice(0, 15)); daten.push(Math.round(b.werte[i] * 10) / 10); }
        var ds = [{ label: 'Basislast [kW]', data: daten, borderColor: '#38bdf8', backgroundColor: 'rgba(56,189,248,0.15)', fill: true, pointRadius: 0, borderWidth: 1.2, stepped: true }];
        if (isFinite(g.grenzeKW)) ds.push({ label: 'Anschlussgrenze [kW]', data: daten.map(function () { return g.grenzeKW; }), borderColor: '#ef4444', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5, fill: false });
        UI.chart('sb-basis-chart', {
            type: 'line', data: { labels: labels, datasets: ds },
            options: { scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true, title: { display: true, text: 'kW' } } }, plugins: { tooltip: { mode: 'index', intersect: false } } }
        });
        var cap = el('sb-basis-caption');
        if (cap) cap.textContent = 'Woche mit der Jahreshöchstleistung (' + L.formatSlot(b.jahr, st.peakIndex) + ', ' + fmt(st.peakKW, 0) + ' kW), Viertelstundenwerte. Rote Linie: maßgebliche Anschlussgrenze.';
    }

    UI.teile.push({
        renderInputs: function (state) { quelleBox(state); netzHinweis(state); },
        refreshInputs: function (state) { quelleBox(state); netzHinweis(state); },
        render: render,
        onClick: function (action) {
            if (action === 'sb-basis-loeschen') SB.deleteBasis();
            else if (action === 'sb-pvc-neu') SB.ladePVC().then(function (lg) {
                SB.showStatus(lg ? 'Lastgang aus dem PV-Campus gelesen.' : 'Im PV-Campus ist kein gemessener Lastgang gespeichert.', lg ? 'info' : 'warn');
                SB.renderAll(); SB.recalculate();
            });
        }
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 2: Verbraucher-Verwaltung (#52)                                    */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB, P = root.PVCParams, V = root.SBVerbraucher;
    if (!UI || !SB || !V) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;

    function optionen(f, v) { return typeof f.options === 'function' ? f.options(v) : f.options || []; }

    function feldHTML(v, f) {
        var cat = P.CATEGORIES[f.cat || 'annahme'];
        var x = v[f.key];
        var attrs = ' data-vb-id="' + esc(v.id) + '" data-vkey="' + f.key + '"';
        var input;
        if (f.type === 'select') {
            input = '<select' + attrs + '>' + optionen(f, v).map(function (o) {
                return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(x) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
            }).join('') + '</select>';
        } else if (f.type === 'bool') {
            input = '<label class="pvc-check"><input type="checkbox"' + attrs + (x ? ' checked' : '') + '> ' + esc(f.checkLabel || 'ja') + '</label>';
        } else if (f.type === 'number') {
            input = '<input type="number" inputmode="decimal" step="' + (f.step || 'any') + '"' + (f.min !== undefined ? ' min="' + f.min + '"' : '') + (f.max !== undefined ? ' max="' + f.max + '"' : '') + ' value="' + esc(x === null || x === undefined ? '' : x) + '"' + attrs + '>';
        } else {
            input = '<input type="text" value="' + esc(x) + '"' + attrs + '>';
        }
        var unit = typeof f.unit === 'function' ? f.unit(v) : f.unit;
        var meta = (f.quelle ? esc(f.quelle) : '') + (f.vorgabeText ? (f.quelle ? ' · ' : '') + 'Vorgabe ' + esc(f.vorgabeText) : '');
        return '<div class="pvc-field cat-' + (f.cat || 'annahme') + (f.wide ? ' pvc-wide' : '') + '" data-vfeld="' + f.key + '" style="--cat-color:' + cat.color + '"' + (f.help ? ' title="' + esc(f.help) + '"' : '') + (V.sichtbar(v, f) ? '' : ' hidden') + '>' +
            '<label><span class="pvc-cat-dot" title="' + esc(cat.label) + '"></span>' + esc(f.label) + (unit ? ' <span class="pvc-unit">[' + esc(unit) + ']</span>' : '') + '</label>' +
            '<div class="pvc-input-row">' + input + '</div><div class="pvc-meta" data-vmeta="' + f.key + '">' + meta + '</div></div>';
    }

    function karteHTML(v, i, n) {
        var t = V.TYPEN[v.typ];
        var abschnitte = [], nachAbschnitt = {};
        t.felder.forEach(function (f) {
            var a = f.abschnitt || 'Eingaben';
            if (!nachAbschnitt[a]) { nachAbschnitt[a] = []; abschnitte.push(a); }
            nachAbschnitt[a].push(f);
        });
        var felderHTML = abschnitte.map(function (a) {
            return '<h5>' + esc(a) + '</h5><div class="pvc-fields">' + nachAbschnitt[a].map(function (f) { return feldHTML(v, f); }).join('') + '</div>';
        }).join('');
        var extra = t.extraHTML ? t.extraHTML(v) : '';
        return '<div class="sb-vb' + (v.aktiv ? '' : ' inaktiv') + '" data-vb="' + esc(v.id) + '">' +
            '<div class="sb-vb-kopf"><span class="sb-vb-typ" title="' + esc(t.label) + '">' + t.icon + '</span>' +
            '<input type="text" class="sb-vb-name" value="' + esc(v.name) + '" data-vb-id="' + esc(v.id) + '" data-vkey="name" aria-label="Bezeichnung">' +
            '<span class="pvc-badge">' + esc(t.label) + '</span>' +
            '<label class="pvc-check">ab <input type="number" step="1" min="2000" max="2100" value="' + v.startjahr + '" data-vb-id="' + esc(v.id) + '" data-vkey="startjahr" style="width:6rem" aria-label="Startjahr"></label>' +
            '<label class="pvc-check"><input type="checkbox"' + (v.aktiv ? ' checked' : '') + ' data-vb-id="' + esc(v.id) + '" data-vkey="aktiv"> aktiv</label>' +
            '<span class="sb-vb-knoepfe pvc-no-report">' +
            '<button type="button" class="pvc-icon-btn" data-action="sb-vb-hoch" data-vb-id="' + esc(v.id) + '" title="nach oben"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button type="button" class="pvc-icon-btn" data-action="sb-vb-runter" data-vb-id="' + esc(v.id) + '" title="nach unten"' + (i === n - 1 ? ' disabled' : '') + '>↓</button>' +
            '<button type="button" class="pvc-icon-btn" data-action="sb-vb-kopie" data-vb-id="' + esc(v.id) + '" title="Duplizieren">⧉</button>' +
            '<button type="button" class="pvc-icon-btn" data-action="sb-vb-loeschen" data-vb-id="' + esc(v.id) + '" title="Löschen">🗑️</button></span></div>' +
            '<p class="sb-vb-kurz" data-vkurz="' + esc(v.id) + '">' + esc(V.kurz(v)) + '</p>' +
            '<div class="sb-vb-ergebnis" data-verg="' + esc(v.id) + '"></div>' +
            (felderHTML || extra ? '<details' + (offen[v.id] ? ' open' : '') + ' data-vdetails="' + esc(v.id) + '"><summary>Eingaben</summary>' + felderHTML + extra + '</details>' : '') +
            '</div>';
    }

    var offen = {};

    function renderListe(state) {
        var add = el('sb-vb-add');
        if (add && !add.innerHTML) {
            add.innerHTML = V.TYP_ORDER.map(function (k) {
                return '<button type="button" class="btn-secondary" data-action="sb-vb-neu" data-typ="' + k + '">' + V.TYPEN[k].icon + ' + ' + esc(V.TYPEN[k].label) + '</button>';
            }).join('');
        }
        var box = el('sb-vb-liste');
        if (!box) return;
        var n = state.verbraucher.length;
        box.innerHTML = n ? state.verbraucher.map(function (v, i) { return karteHTML(v, i, n); }).join('')
            : '<p class="pvc-muted">Noch keine neuen Verbraucher. Mit den Knöpfen oben anlegen – oder das Beispielprojekt laden.</p>';
        box.querySelectorAll('details[data-vdetails]').forEach(function (d) {
            d.addEventListener('toggle', function () { offen[d.getAttribute('data-vdetails')] = d.open; });
        });
        UI.teile.forEach(function (t) { if (t.nachListe) t.nachListe(state); });
    }

    /** Sichtbarkeit und Kurzbeschreibung nach einer Eingabe ohne Neuaufbau aktualisieren. */
    function refreshKarte(v) {
        var karte = document.querySelector('.sb-vb[data-vb="' + v.id + '"]');
        if (!karte) return;
        karte.classList.toggle('inaktiv', !v.aktiv);
        V.felder(v.typ).forEach(function (f) {
            var fe = karte.querySelector('[data-vfeld="' + f.key + '"]');
            if (fe) fe.hidden = !V.sichtbar(v, f);
        });
        var k = karte.querySelector('[data-vkurz]');
        if (k) k.textContent = V.kurz(v);
    }

    function onInput(e) {
        var t = e.target;
        var pid = t.getAttribute && t.getAttribute('data-vb-profil');
        if (pid && t.type === 'file') {
            if (e.type === 'change' && t.files && t.files[0]) SB.importProfil(pid, t.files[0], UI.importOpt('sb-vbp-' + pid));
            return;
        }
        if (t.closest && t.closest('[data-import-opt]')) return;   // Import-Optionen gehören zu keinem Feld
        var id = t.getAttribute && t.getAttribute('data-vb-id');
        var key = t.getAttribute && t.getAttribute('data-vkey');
        if (!id || !key) return;
        if (t.tagName === 'INPUT' && t.type === 'text' && e.type === 'change') return;
        if (t.type === 'number' && t.value === '') return;
        if (t.tagName === 'SELECT' && e.type === 'input') return;
        var res = SB.updateVerbraucher(id, key, t.type === 'checkbox' ? t.checked : t.value);
        t.classList.toggle('is-invalid', !!(res && res.error));
        t.title = res && res.error || '';
        var v = SB.findeVerbraucher(id);
        if (v) refreshKarte(v);
    }

    function onClick(action, b) {
        var id = b.getAttribute('data-vb-id');
        if (action === 'sb-vb-neu') { var neu = SB.addVerbraucher(b.getAttribute('data-typ')); offen[neu.id] = true; renderListe(SB.getState()); }
        else if (action === 'sb-vb-kopie') SB.duplicateVerbraucher(id);
        else if (action === 'sb-vb-loeschen') SB.deleteVerbraucher(id);
        else if (action === 'sb-vb-hoch') SB.moveVerbraucher(id, -1);
        else if (action === 'sb-vb-runter') SB.moveVerbraucher(id, 1);
        else if (action === 'sb-vb-profil-loeschen') SB.deleteProfil(id);
        else if (action === 'sb-vb-geb-wp') {
            var g = SB.findeVerbraucher(id);
            if (!g) return;
            var wp = SB.addVerbraucher('waermepumpe', V.TYPEN.gebaeude.wpVorgabe(g));
            offen[wp.id] = true;
            renderListe(SB.getState());
        }
    }

    /** Sonstige: Import eines eigenen Profils (#58) – gleicher Leser wie der Lastgang-Import. */
    V.TYPEN.sonstige.extraHTML = function (v) {
        if (v.art_sonstige !== 'profil') return '';
        var p = v.profil;
        return '<h5>Eigenes Profil</h5>' +
            (p ? '<p>📄 <b>' + esc(p.name) + '</b> · Jahr ' + p.jahr + ' · ' + fmt(p.energieKWh / 1000, 1) + ' MWh/a · Spitze ' + fmt(p.peakKW, 0) + ' kW · eingelesen ' +
                esc(new Date(p.importedAt).toLocaleDateString('de-DE')) + ' <button type="button" class="pvc-icon-btn pvc-no-report" data-action="sb-vb-profil-loeschen" data-vb-id="' + esc(v.id) + '" title="Profil löschen">🗑️</button></p>' +
                (p.hinweise && p.hinweise.length ? UI.hinweis(p.hinweise.map(esc).join('<br>')) : '')
                : '<p class="pvc-muted">Noch kein Profil eingelesen. Format wie beim Lastgang-Import: Zeitstempel und Leistung (kW) oder Energie (kWh) je ¼ h oder Stunde, CSV oder XLSX.</p>') +
            '<div class="sb-import-row pvc-no-report" data-import-opt><label class="pvc-file-btn btn-secondary">📂 Profil einlesen …<input type="file" accept=".csv,.txt,.xlsx,text/csv" hidden data-vb-profil="' + esc(v.id) + '"></label>' +
            UI.importOptHTML('sb-vbp-' + v.id) + '</div>';
    };

    /** Neues Gebäude: Verknüpfung zu einer eigenen Wärmepumpe (#57). */
    V.TYPEN.gebaeude.extraHTML = function (v) {
        var wps = SB.getState().verbraucher.filter(function (x) { return x.typ === 'waermepumpe' && x.gebaeudeId === v.id; });
        return '<h5>Wärmeversorgung</h5><p class="pvc-muted">Der Stromkennwert enthält keine Wärmepumpe. Wird das Gebäude mit einer Wärmepumpe beheizt, diese als eigenen Verbraucher anlegen – mit Startjahr und Wärmebedarf des Gebäudes.</p>' +
            (wps.length ? '<p>Verknüpft: ' + wps.map(function (x) { return '🔥 ' + esc(x.name); }).join(', ') + '</p>' : '') +
            '<button type="button" class="btn-secondary pvc-no-report" data-action="sb-vb-geb-wp" data-vb-id="' + esc(v.id) + '">🔥 + Wärmepumpe für dieses Gebäude</button>';
    };

    UI.teile.push({ renderInputs: renderListe, onInput: onInput, onClick: onClick });
    UI.vbFeldHTML = feldHTML;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3: Wärme – Wetterdaten (#53)                                       */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;

    /** „Stunde h des typischen Jahres“ als Datum (ohne Jahr). */
    UI.stundeText = function (h) {
        var d = new Date(Date.UTC(2027, 0, 1) + Math.floor(h / 24) * 86400000);
        var p = function (x) { return (x < 10 ? '0' : '') + x; };
        return p(d.getUTCDate()) + '.' + p(d.getUTCMonth() + 1) + '. ' + p(h % 24) + ':00';
    };

    function render(state, r) {
        var box = el('sb-wetter-info');
        if (!box || !r) return;
        var w = r.wetter;
        if (!w || !w.ok) { box.innerHTML = UI.hinweis(esc(w && w.hinweise[0] || 'Temperaturdaten fehlen.'), 'fehler'); return; }
        var k = w.kennwerte, m = w.meta;
        var monate = m.pvgis && m.pvgis.tmy_monate ? Object.keys(m.pvgis.tmy_monate).map(function (x) { return x + '/' + m.pvgis.tmy_monate[x]; }).join(', ') : '';
        box.innerHTML = '<div class="pvc-kpis">' +
            UI.kpi('Jahresmittel', fmt(k.mittelC + w.verschiebungK, 1), '°C', 'typisches Jahr Hannover' + (w.verschiebungK ? ', verschoben um ' + fmt(w.verschiebungK, 1) + ' K' : '')) +
            UI.kpi('Kälteste Stunde', fmt(k.minC + w.verschiebungK, 1), '°C', UI.stundeText(k.minStunde) + ' (MEZ)') +
            UI.kpi('Heizgradstunden unter 15 °C', fmt(root.SBMath.heizgradstunden(w.werte, 15) / 1000, 1), 'kKh/a', 'ohne Verschiebung ' + fmt(k.heizgradstundenKh / 1000, 1) + ' kKh') +
            UI.kpi('Gleiches Wetterjahr wie PV', w.tmyGleich === null ? '–' : w.tmyGleich ? 'ja' : 'nein', '', w.tmyGleich === false ? 'TMY-Monate weichen ab' : 'TMY-Monate identisch', w.tmyGleich === false ? 'bad' : 'good') +
            '</div><p class="pvc-muted">Quelle: ' + esc(m.quelle) + ' (' + esc(m.pvgis && m.pvgis.raddatabase || '') + ', erzeugt ' + esc(m.erzeugt) + '). TMY-Monate: ' + esc(monate) + '.</p>';
    }

    UI.teile.push({ render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3: Wärmepumpen und Bestand (#54, #55); Kurzergebnis je Verbraucher  */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB, M = root.SBMath, V = root.SBVerbraucher;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;

    function prozent(x) { return fmt(x * 100, 1) + ' %'; }
    function einheiten(x, B) { return fmt(x, x < 100 ? 1 : 0) + ' ' + esc(B.einheit); }

    function wpHTML(x) {
        var v = x.v, r = x.r, s = r.summen, w = r.waerme;
        if (!s) return '<h4>' + esc(v.name) + '</h4>' + UI.hinweis(esc((r.hinweise || []).join(' ')), 'fehler');
        var B = w.bestand, vor = w.vorher, nach = w.nachher;
        var html = '<h4>' + V.TYPEN.waermepumpe.icon + ' ' + esc(v.name) + (v.aktiv ? '' : ' <span class="pvc-badge">inaktiv</span>') + ' <span class="pvc-muted">· ab ' + v.startjahr + '</span></h4>' +
            '<p class="pvc-muted">' + esc(V.kurz(v)) + '</p><div class="pvc-kpis">' +
            UI.kpi('Wärme am Erzeuger', fmt(s.waermeKWh / 1000, 0), 'MWh/a', 'Norm-Heizlast ' + fmt(r.qN, 0) + ' kW' + (r.waermeWWKWh ? ', davon WW ' + fmt(r.waermeWWKWh / 1000, 0) + ' MWh' : '')) +
            UI.kpi('Jahresarbeitszahl', s.jaz ? fmt(s.jaz, 2) : '–', '', 'mit Heizstab ' + (s.jazGesamt ? fmt(s.jazGesamt, 2) : '–'), s.jaz && s.jaz < 3 ? 'warn' : '') +
            UI.kpi('Strom WP + Heizstab', fmt((s.wpElKWh + s.heizstabKWh) / 1000, 0), 'MWh/a', 'Änderung Netzbezug ' + fmt(r.energieKWh / 1000, 0) + ' MWh/a') +
            UI.kpi('Elektrische Spitze', fmt(s.peakElKW, 0), 'kW', 'bei ' + fmt(s.peakTempC, 1) + ' °C (' + UI.stundeText(s.peakStunde) + ')' + (s.peakStunde === s.kaeltesteStunde ? ' = kälteste Stunde' : '')) +
            UI.kpi('Deckung Energie', prozent(s.anteilWP), 'WP', 'Bestand ' + prozent(s.anteilBestand) + ' · Heizstab ' + prozent(s.anteilHeizstab)) +
            UI.kpi('Deckung Leistung', fmt(s.peakWPthKW, 0), 'kW WP', 'Bestand max. ' + fmt(w.maxBestandKW, 0) + ' kW · Heizstab max. ' + fmt(s.peakHeizstabKW, 0) + ' kW') +
            '</div>';
        html += '<table class="comparison-table sb-tabelle"><thead><tr><th>Wärme – Kosten und CO₂</th><th class="num">vorher</th><th class="num">nachher</th></tr></thead><tbody>' +
            '<tr><td>' + esc(B.typ === 'keiner' ? 'Brennstoff' : B.label) + ' – Brennstoff/Bezug</td><td class="num">' + UI.eur(vor.brennstoffEUR) + '</td><td class="num">' + UI.eur(nach.brennstoffEUR) + '</td></tr>' +
            '<tr><td>CO₂-Preis (BEHG/ETS 2)</td><td class="num">' + UI.eur(vor.co2PreisEUR) + '</td><td class="num">' + UI.eur(nach.co2PreisEUR) + '</td></tr>' +
            '<tr><td>Strom WP/Heizstab' + (B.typ === 'direkt' ? ' bzw. Direktheizung' : '') + '</td><td class="num">' + UI.eur(vor.stromEUR) + '</td><td class="num">' + UI.eur(nach.stromEUR) + '</td></tr>' +
            '<tr><td>Wartung, Grund- und Messpreise</td><td class="num">' + UI.eur(vor.fixEUR) + '</td><td class="num">' + UI.eur(nach.fixEUR) + '</td></tr>' +
            '<tr><th>Wärmekosten gesamt</th><th class="num">' + UI.eur(vor.summeEUR) + '</th><th class="num">' + UI.eur(nach.summeEUR) + '</th></tr>' +
            '<tr><td>CO₂-Emissionen</td><td class="num">' + fmt(vor.co2t, 1) + ' t/a</td><td class="num">' + fmt(nach.co2t, 1) + ' t/a</td></tr>' +
            (B.typ !== 'keiner' && B.typ !== 'direkt' ? '<tr><td>Brennstoffbezug</td><td class="num">' + einheiten(w.brennstoffVorEinheiten, B) + '</td><td class="num">' + einheiten(w.brennstoffNachEinheiten, B) + '</td></tr>' : '') +
            (B.typ === 'fernwaerme' ? '<tr><td>Fernwärme-Anschlusswert</td><td class="num">' + fmt(w.fwAnschlussVorKW) + ' kW</td><td class="num">' + (w.fwAnschlussNachKW ? fmt(w.fwAnschlussNachKW) + ' kW (möglich)' : 'entfällt') + '</td></tr>' : '') +
            (w.bhkw ? '<tr><td>BHKW-Stromerzeugung</td><td class="num">' + fmt(w.bhkw.stromVorKWh / 1000, 0) + ' MWh/a</td><td class="num">' + fmt(w.bhkw.stromNachKWh / 1000, 0) + ' MWh/a</td></tr>' : '') +
            '</tbody></table><p class="pvc-muted">Preise netto; Strom mit ' + fmt(root.PVCParams.getValue(SB.getState(), 'sb_strompreis_wp'), 1) + ' ct/kWh bewertet. ' + esc(M.BESTAND_QUELLE) + '. Investitionen sind nicht enthalten – die Wirtschaftlichkeit der Wärmepumpe rechnet das Modul „Gas → Wärmepumpe“ (heat-substitution.html) als Jahresbilanz.</p>';
        var h = (r.hinweise || []);
        if (h.length) html += UI.hinweis(h.map(esc).join('<br>'));
        return '<div class="sb-vb">' + html + '</div>';
    }

    function render(state, r) {
        var box = el('sb-waerme');
        if (box && r && r.profile) {
            var wps = r.profile.liste.filter(function (x) { return x.v.typ === 'waermepumpe'; });
            box.innerHTML = wps.length ? wps.map(wpHTML).join('') : '<p class="pvc-muted">Noch keine Wärmepumpe angelegt (Tab 2).</p>';
        }
        // Kurzergebnis je Verbraucher in Tab 2
        if (r && r.profile) r.profile.liste.forEach(function (x) {
            var e = document.querySelector('[data-verg="' + x.v.id + '"]');
            if (!e) return;
            e.innerHTML = '<p class="sb-vb-kurz"><b>' + fmt(x.r.energieKWh / 1000, 1) + ' MWh/a</b> · Spitze <b>' + fmt(x.r.peakKW, 0) + ' kW</b>' +
                (x.r.peakKW > 0 ? ' (' + esc(root.PVCLastgang.formatSlot(r.basis.jahr, x.r.peakIndex)) + ')' : '') +
                (x.r.summen && x.r.summen.jaz ? ' · JAZ ' + fmt(x.r.summen.jaz, 2) : '') + (x.r.zusatz ? ' · ' + esc(x.r.zusatz) : '') + '</p>';
        });
    }

    UI.teile.push({ render: render, nachListe: function () { var r = SB.getResults(); if (r) render(SB.getState(), r); } });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Ausbaupfad, Netzanschluss-Ampel, Hebel und Cockpit (#59)               */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB, P = root.PVCParams;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;
    var AMPEL_TEXT = { gruen: 'ausreichend', gelb: 'knapp', rot: 'überschritten' };
    var DURCHSCHNITT = 'Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.';

    function heute() { return new Date().getFullYear(); }
    function punkt(a) { return '<span class="sb-ampel ' + a + '" aria-hidden="true"></span>'; }
    function slot(jahr, i) { return root.PVCLastgang.formatSlot(jahr, i); }
    function grenzeText(ng) {
        if (!isFinite(ng.grenzeKW)) return 'keine Grenze eingetragen';
        return fmt(ng.grenzeKW, 0) + ' kW (' + (ng.massgeblich === 'trafo' ? 'Trafo ' + fmt(ng.trafoKW, 0) + ' kW = kVA × cos φ' : 'vereinbarte Anschlussleistung') + ')';
    }
    function anfrageText(a) {
        if (a.spaetesteAnfrage === null) return { text: 'nicht nötig', sub: 'keine Überschreitung bis ' + a.bis, cls: 'ampel-gruen' };
        var h = heute();
        return a.spaetesteAnfrage < h
            ? { text: 'sofort', sub: 'rechnerisch ' + a.spaetesteAnfrage + ' – Vorlauf ' + a.vorlauf + ' Jahre', cls: 'ampel-rot' }
            : { text: String(a.spaetesteAnfrage), sub: 'Überschreitung ' + a.erstesRot + ' − ' + a.vorlauf + ' Jahre Vorlauf', cls: a.spaetesteAnfrage - h <= 1 ? 'ampel-gelb' : '' };
    }

    /** Cockpit-Kacheln (immer sichtbar). */
    UI.cockpitKacheln = function (state, r) {
        if (!r || !r.ok || !r.ausbau) return '';
        var a = r.ausbau, b = a.bezug, an = anfrageText(a);
        return UI.kachel('Netzanschluss ' + b.jahr, punkt(b.ampel) + fmt(b.auslastung * 100, 0), '%', esc(AMPEL_TEXT[b.ampel]) + ' · ' + fmt(b.peakKW, 0) + ' kW', 'ampel-' + b.ampel) +
            UI.kachel('Erstes Jahr über der Grenze', a.erstesRot === null ? 'keins' : String(a.erstesRot), '', a.erstesRot === null ? 'bis ' + a.bis : fmt(a.jahre.filter(function (x) { return x.jahr === a.erstesRot; })[0].peakKW, 0) + ' kW', a.erstesRot === null ? 'ampel-gruen' : 'ampel-rot') +
            UI.kachel('Späteste Anschlussanfrage', esc(an.text), '', esc(an.sub), an.cls) +
            UI.kachel('Benötigte Anschlussleistung', fmt(a.benoetigtKW, 0), 'kW', 'Höchstlast ' + fmt(a.maxPeakKW, 0) + ' kW + ' + fmt(a.reserve * 100, 0) + ' % Reserve') +
            UI.kachel('Mehrverbrauch ' + b.jahr, fmt((b.energieKWh - r.basis.stat.energieKWh) / 1000, 0), 'MWh/a', '+' + fmt(r.basis.stat.energieKWh > 0 ? (b.energieKWh / r.basis.stat.energieKWh - 1) * 100 : 0, 0) + ' % gegenüber heute');
    };

    function kpis(r) {
        var a = r.ausbau, b = a.bezug, ng = a.netzgrenze, an = anfrageText(a);
        return UI.kpi('Maßgebliche Grenze', isFinite(ng.grenzeKW) ? fmt(ng.grenzeKW, 0) : '–', 'kW', esc(grenzeText(ng))) +
            UI.kpi('Höchstlast Bezugsjahr ' + b.jahr, punkt(b.ampel) + fmt(b.peakKW, 0), 'kW', fmt(b.auslastung * 100, 0) + ' % der Grenze · ' + esc(slot(r.basis.jahr, b.peakIndex)), 'ampel-' + b.ampel) +
            UI.kpi('Erstes Jahr über der Grenze', a.erstesRot === null ? 'keins' : String(a.erstesRot), '', a.erstesRot === null ? 'bis ' + a.bis + (a.erstesGelb !== null ? ' · knapp ab ' + a.erstesGelb : '') : (a.erstesGelb < a.erstesRot ? 'knapp ab ' + a.erstesGelb + ' · ' : '') + fmt(a.jahre.filter(function (x) { return x.jahr === a.erstesRot; })[0].viertelUeber, 0) + ' ¼ h über der Grenze') +
            UI.kpi('Späteste Anschlussanfrage', esc(an.text), '', esc(an.sub)) +
            UI.kpi('Benötigte Anschlussleistung', fmt(a.benoetigtKW, 0), 'kW', 'max. Höchstlast ' + fmt(a.maxPeakKW, 0) + ' kW (' + a.maxJahr + ') + ' + fmt(a.reserve * 100, 0) + ' % Reserve' + (a.fehlendKW > 0 ? ' · <b>' + fmt(a.fehlendKW, 0) + ' kW mehr als heute</b>' : ''));
    }

    function narrativ(state, r) {
        var a = r.ausbau, b = a.bezug, ng = a.netzgrenze, basisPeak = r.basis.stat.peakKW;
        var n = state.verbraucher.filter(function (v) { return v.aktiv; }).length;
        var s = [];
        if (!n) s.push('Noch keine neuen Verbraucher angelegt – jedes Ausbaujahr entspricht der heutigen Basislast (' + fmt(basisPeak, 0) + ' kW, ' + fmt(r.basis.stat.energieKWh / 1000, 0) + ' MWh/a).');
        else s.push('Mit ' + n + (n === 1 ? ' neuem Verbraucher' : ' neuen Verbrauchern') + ' steigt die Jahreshöchstleistung im Bezugsjahr ' + b.jahr + ' von ' + fmt(basisPeak, 0) + ' kW auf <b>' + fmt(b.peakKW, 0) + ' kW</b> (' + fmt(b.peakKW - basisPeak, 0) + ' kW mehr), der Jahresverbrauch auf ' + fmt(b.energieKWh / 1000, 0) + ' MWh.');
        if (!isFinite(ng.grenzeKW)) s.push('Ohne eingetragene Anschlussleistung und Trafogröße lässt sich keine Ampel bilden.');
        else if (a.erstesRot === null) s.push('Der Netzanschluss mit ' + fmt(ng.grenzeKW, 0) + ' kW reicht im ganzen Ausbaupfad bis ' + a.bis + (a.erstesGelb !== null ? ', ab ' + a.erstesGelb + ' wird es mit über ' + fmt(ng.gelbAnteil * 100, 0) + ' % Auslastung allerdings knapp.' : '.'));
        else {
            var j = a.jahre.filter(function (x) { return x.jahr === a.erstesRot; })[0];
            s.push('<b>Ab ' + a.erstesRot + ' reicht der Netzanschluss nicht mehr:</b> ' + fmt(j.peakKW, 0) + ' kW Höchstlast gegenüber ' + fmt(ng.grenzeKW, 0) + ' kW ' + (ng.massgeblich === 'trafo' ? 'Trafoleistung' : 'Anschlussleistung') + ', in ' + fmt(j.viertelUeber, 0) + ' Viertelstunden des Jahres darüber.');
            s.push('Bei ' + a.vorlauf + ' Jahren Vorlauf für Netzanfrage und Umbau ist die Erhöhung auf rund <b>' + fmt(a.benoetigtKW, 0) + ' kW</b> spätestens ' + (a.spaetesteAnfrage < heute() ? '<b>sofort</b>' : a.spaetesteAnfrage) + ' beim Verteilnetzbetreiber anzufragen.');
        }
        var beste = (r.hebel || []).filter(function (h) { return h.anwendbar && h.key !== 'beide'; }).sort(function (x, y) { return y.einsparungBezugKW - x.einsparungBezugKW; })[0];
        if (beste && beste.einsparungBezugKW > 1) s.push('Größter einzelner Hebel: ' + esc(beste.label) + ' senkt die Höchstlast im Bezugsjahr um ' + fmt(beste.einsparungBezugKW, 0) + ' kW.');
        if (b.unter2500 !== (r.basis.stat.benutzungsdauerH < 2500)) s.push('Die Benutzungsdauer wechselt dabei über die 2.500-h-Grenze (' + fmt(r.basis.stat.benutzungsdauerH, 0) + ' h → ' + fmt(b.benutzungsdauerH, 0) + ' h) – die Netzentgeltkurve hat dort einen Knick, keinen Sprung.');
        return '<p>' + s.join(' ') + '</p>';
    }

    UI.ausbauNarrativ = narrativ; UI.ausbauKpis = kpis; UI.ampelPunkt = punkt; UI.anfrageText = anfrageText; UI.DURCHSCHNITT = DURCHSCHNITT;

    function tabelle(state, r) {
        var a = r.ausbau, gew = state.ui && state.ui.jahr ? Number(state.ui.jahr) : a.bezug.jahr;
        var name = {};
        state.verbraucher.forEach(function (v) { name[v.id] = v.name; });
        var vorher = [];
        var zeilen = a.jahre.map(function (x) {
            var neu = x.aktivIds.filter(function (id) { return vorher.indexOf(id) < 0; });
            var weg = vorher.filter(function (id) { return x.aktivIds.indexOf(id) < 0; });
            vorher = x.aktivIds;
            var aend = neu.map(function (id) { return '+ ' + esc(name[id]); }).concat(weg.map(function (id) { return '− ' + esc(name[id]); })).join('<br>');
            return '<tr class="sb-klick' + (x.jahr === gew ? ' sb-gewaehlt' : '') + '" data-action="sb-jahr" data-jahr="' + x.jahr + '" title="Jahr ' + x.jahr + ' in den Diagrammen zeigen">' +
                '<td>' + x.jahr + (x.jahr === a.bezug.jahr ? ' <span class="pvc-badge">Bezugsjahr</span>' : '') + '</td>' +
                '<td>' + (aend || '<span class="pvc-muted">–</span>') + '</td>' +
                '<td class="num">' + fmt(x.energieKWh / 1000, 0) + '</td>' +
                '<td class="num"><b>' + fmt(x.peakKW, 0) + '</b></td>' +
                '<td class="sb-nowrap">' + esc(slot(r.basis.jahr, x.peakIndex).replace(/\.\d{4} /, '. ')) + '</td>' +
                '<td class="num">' + fmt(x.benutzungsdauerH, 0) + (x.unter2500 ? ' <span class="pvc-muted" title="unter 2.500 h: Tarif mit hohem Arbeits- und niedrigem Leistungspreis">&lt;</span>' : '') + '</td>' +
                '<td class="num">' + (x.netz ? fmt(x.netz.summeEUR, 0) : '–') + '</td>' +
                '<td class="num">' + punkt(x.ampel) + fmt(x.auslastung * 100, 0) + ' %</td>' +
                '<td class="num">' + fmt(x.viertelUeber, 0) + '</td></tr>';
        }).join('');
        return '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table sb-tabelle"><thead><tr><th>Jahr</th><th>Neu in Betrieb</th><th class="num">Energie MWh/a</th><th class="num">Höchstlast kW</th><th>Zeitpunkt</th>' +
            '<th class="num" title="Benutzungsdauer = Netzbezug / Jahreshöchstleistung">Benutzungs­dauer h</th><th class="num" title="Netzentgelte, Umlagen und Messstellenbetrieb">Netzkosten €/a</th><th class="num">Auslastung</th><th class="num" title="Viertelstunden über der maßgeblichen Grenze">¼ h über</th></tr></thead><tbody>' + zeilen + '</tbody></table></div>' +
            '<p class="pvc-muted">Zeile anklicken, um das Jahr in Tab 5 zu zeigen. Ampel: grün unter ' + fmt(a.netzgrenze.gelbAnteil * 100, 0) + ' %, gelb bis 100 %, rot darüber (Grenze ' + esc(grenzeText(a.netzgrenze)) + '). ' +
            'Netzentgelte im Jahresleistungspreissystem mit dem Rechenkern des PV-Campus; „&lt;“ = unter 2.500 h (Tarif mit hohem Arbeitspreis). Bei 2.500 h hat die Kostenkurve einen Knick, keinen Sprung.</p>' +
            (P.getValue(state, 'netz_vnb_werte') ? '' : UI.hinweis('<b>' + DURCHSCHNITT + '</b>')) +
            anteile(r, gew);
    }

    function anteile(r, jahr) {
        var x = r.ausbau.jahre.filter(function (y) { return y.jahr === jahr; })[0] || r.ausbau.bezug;
        var rows = x.anteile.map(function (a) {
            return '<tr><td>' + esc(a.name) + '</td><td class="num">' + fmt(a.energieKWh / 1000, 1) + '</td><td class="num">' + fmt(a.anteilEnergie * 100, 1) + ' %</td>' +
                '<td class="num">' + fmt(a.spitzeKW, 0) + '</td><td class="num">' + fmt(a.anteilSpitze * 100, 1) + ' %</td></tr>';
        }).join('');
        return '<h5>Anteile im Jahr ' + x.jahr + '</h5><div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table sb-tabelle"><thead><tr><th>Verbraucher</th><th class="num">Energie MWh/a</th><th class="num">Anteil Energie</th>' +
            '<th class="num">Beitrag zur Spitze kW</th><th class="num">Anteil Spitze</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
            '<p class="pvc-muted">Beitrag zur Spitze = Last des Verbrauchers in der Viertelstunde der Jahreshöchstleistung (' + esc(slot(r.basis.jahr, x.peakIndex)) + ').</p>';
    }

    function hebel(r) {
        var a = r.ausbau;
        var rows = (r.hebel || []).map(function (h) {
            if (!h.anwendbar) return '<tr><td><b>' + esc(h.label) + '</b><br><span class="pvc-muted">' + esc(h.text) + '</span></td><td colspan="5" class="pvc-muted">nicht anwendbar – kein passender Verbraucher' +
                (h.key === 'emob_lm' ? ' (alle Ladeparks schon gesteuert oder keiner angelegt)' : h.key === 'wp_biv' ? ' (keine monovalente Wärmepumpe mit Bestandserzeuger)' : '') + '</td></tr>';
            var det = h.betroffen.map(function (x) { return esc(x.name) + (x.deckelKW !== null ? ': Deckel ' + fmt(x.deckelKW, 0) + ' kW' : '') + (x.tBiv !== null ? ': Bestand unter ' + fmt(x.tBiv, 1) + ' °C' : ''); }).join('<br>');
            var jahre = h.gewinnJahre === null ? 'keine Überschreitung mehr bis ' + a.bis : a.erstesRot === null ? '–' : (h.gewinnJahre > 0 ? '+' + h.gewinnJahre + (h.gewinnJahre === 1 ? ' Jahr' : ' Jahre') + ' (' + h.erstesRot + ')' : 'kein Aufschub (' + h.erstesRot + ')');
            return '<tr><td><b>' + esc(h.label) + '</b><br><span class="pvc-muted">' + esc(h.text) + '</span><br><small>' + det + '</small></td>' +
                '<td class="num">' + fmt(h.bezugPeakKW, 0) + ' kW</td><td class="num"><b>' + (h.einsparungBezugKW >= 0 ? '−' : '+') + fmt(Math.abs(h.einsparungBezugKW), 0) + ' kW</b></td>' +
                '<td class="num">' + (h.einsparungMaxKW >= 0 ? '−' : '+') + fmt(Math.abs(h.einsparungMaxKW), 0) + ' kW</td><td>' + jahre + '</td><td class="num">' + fmt(h.benoetigtKW, 0) + ' kW</td></tr>';
        }).join('');
        return '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table sb-tabelle"><thead><tr><th>Hebel</th><th class="num">Höchstlast ' + a.bezug.jahr + '</th><th class="num">Einsparung ' + a.bezug.jahr + '</th>' +
            '<th class="num">Einsparung max. Jahr</th><th>Überschreitung verschoben</th><th class="num">Benötigte Anschlussleistung</th></tr></thead><tbody>' +
            '<tr><td>ohne Hebel (Eingaben)</td><td class="num">' + fmt(a.bezug.peakKW, 0) + ' kW</td><td class="num">–</td><td class="num">–</td><td>' + (a.erstesRot === null ? 'keine bis ' + a.bis : 'ab ' + a.erstesRot) + '</td><td class="num">' + fmt(a.benoetigtKW, 0) + ' kW</td></tr>' +
            rows + '</tbody></table></div>' +
            '<p class="pvc-muted">Gleiche Rechnung mit geänderter Steuerung; alle übrigen Eingaben bleiben. Der Deckel des Lastmanagements ist der kleinste, bei dem höchstens 0,5 % der Ladeenergie bis zur Abfahrt offen bleiben.</p>';
    }

    function render(state, r) {
        var k = el('sb-ausbau-kpis');
        if (!k) return;
        if (!r || !r.ok || !r.ausbau) { k.innerHTML = ''; el('sb-ausbau-narrativ').innerHTML = ''; el('sb-ausbau-tabelle').innerHTML = ''; el('sb-hebel').innerHTML = ''; return; }
        k.innerHTML = kpis(r);
        el('sb-ausbau-narrativ').innerHTML = narrativ(state, r);
        el('sb-ausbau-tabelle').innerHTML = tabelle(state, r);
        el('sb-hebel').innerHTML = hebel(r);
    }

    function onClick(action, b) {
        if (action === 'sb-jahr') SB.setJahr(Number(b.getAttribute('data-jahr')));
    }

    UI.teile.push({ render: render, onClick: onClick });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Diagramme (#60): Typtage, Dauerlinie, Heatmap, Entwicklung, WP, PNG    */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;

    /* Kategoriale Farben je Verbraucher (feste Reihenfolge der Liste, geprüft auf dunklem Grund);
       Basislast neutral grau, Anschlussgrenze in Statusrot (immer mit Beschriftung). */
    var FARBEN = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
    var WEITERE = '#94a3b8', BASIS = '#64748b', GRENZE = '#dc3c3d', GRENZE_ZUGABE = 'Anschlussgrenze';
    function farbe(index) { return index < 0 ? BASIS : index < FARBEN.length ? FARBEN[index] : WEITERE; }
    function alpha(hex, a) {
        var n = parseInt(hex.slice(1), 16);
        return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
    }
    function bericht() { return document.body.classList.contains('report-mode'); }
    function sichtbar() { var t = el('tab-diagramme'); return bericht() || !!(t && t.classList.contains('active')); }
    function uhr(q) { var m = q * 15; return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2); }
    function gewJahr(state, r) {
        var j = state.ui && state.ui.jahr ? Number(state.ui.jahr) : r.ausbau.bezug.jahr;
        return isFinite(j) ? j : r.ausbau.bezug.jahr;
    }
    function grenzeDS(ng, n, xy) {
        if (!isFinite(ng.grenzeKW)) return null;
        return { label: GRENZE_ZUGABE + ' ' + fmt(ng.grenzeKW, 0) + ' kW', data: xy ? xy : new Array(n).fill(ng.grenzeKW), borderColor: GRENZE, borderWidth: 2, borderDash: [6, 4],
            pointRadius: 0, fill: false, stack: 'grenze', order: -1 };
    }
    function tooltipKW(ctx) { return ctx.dataset.label + ': ' + fmt(ctx.parsed.y, 0) + ' kW'; }

    function jahrWahl(state, r) {
        var s = el('sb-jahr-wahl');
        if (!s) return;
        var a = r.ausbau, jahre = [];
        for (var j = a.von; j <= a.bis; j++) jahre.push(j);
        if (jahre.indexOf(a.bezug.jahr) < 0) jahre.push(a.bezug.jahr);
        var gew = gewJahr(state, r);
        if (jahre.indexOf(gew) < 0) jahre.push(gew);
        jahre.sort(function (x, y) { return x - y; });
        var html = jahre.map(function (x) { return '<option value="' + x + '"' + (x === gew ? ' selected' : '') + '>' + x + (x === a.bezug.jahr ? ' (Bezugsjahr)' : '') + '</option>'; }).join('');
        if (s._html !== html) { s.innerHTML = html; s._html = html; }
        if (!s._gebunden) { s._gebunden = true; s.addEventListener('change', function () { SB.setJahr(Number(s.value)); }); }
    }

    function typtage(d) {
        var box = el('sb-typtage');
        if (!box) return;
        var soll = d.typtage.map(function (t) { return t.key; }).join(',');
        if (box._keys !== soll) {
            box.innerHTML = d.typtage.map(function (t) {
                return '<figure class="sb-typtag"><figcaption><b>' + esc(t.label) + '</b> <span class="pvc-muted">' + esc(t.info) + '</span></figcaption>' +
                    '<div class="pvc-chart-box"><canvas id="sb-tt-' + t.key + '"></canvas></div></figure>';
            }).join('');
            box._keys = soll;
        }
        var labels = []; for (var q = 0; q < 96; q++) labels.push(uhr(q));
        var yMax = 0;
        d.typtage.forEach(function (t) { t.summe.forEach(function (x) { if (x > yMax) yMax = x; }); });
        if (isFinite(d.netzgrenze.grenzeKW)) yMax = Math.max(yMax, d.netzgrenze.grenzeKW);
        yMax = Math.ceil(yMax * 1.08 / 50) * 50;
        d.typtage.forEach(function (t) {
            var ds = t.serien.map(function (s, i) {
                var f = farbe(s.index);
                // gestapelt: jede Fläche nur bis zur darunterliegenden Serie füllen, sonst überlagern sich die Flächen zu Mischfarben
                return { label: s.name, data: Array.prototype.map.call(s.werte, function (x) { return Math.round(x * 10) / 10; }), borderColor: f, backgroundColor: alpha(f, 0.55),
                    borderWidth: 1, pointRadius: 0, fill: i === 0 ? 'origin' : '-1', stack: 'last' };
            });
            var g = grenzeDS(d.netzgrenze, 96);
            if (g) ds.push(g);
            UI.chart('sb-tt-' + t.key, {
                type: 'line', data: { labels: labels, datasets: ds },
                options: {
                    interaction: { mode: 'index', intersect: false },
                    plugins: { legend: { display: t.key === 'kalt' || d.typtage.length === 1, position: 'bottom' },
                        tooltip: { callbacks: { label: tooltipKW, footer: function (items) {
                            var i = items[0].dataIndex; return 'Summe: ' + fmt(t.summe[i], 0) + ' kW';
                        } } } },
                    scales: { x: { ticks: { maxTicksLimit: 9, autoSkip: true } }, y: { stacked: true, min: 0, max: yMax, title: { display: true, text: 'kW' } } }
                }
            });
        });
    }

    function dauer(d) {
        var ds = [
            { label: 'heute (Basislast)', data: d.dauer.vorher.map(function (p) { return { x: p.h, y: p.kW }; }), borderColor: BASIS, borderWidth: 2, pointRadius: 0, fill: false },
            { label: d.jahr + ' mit neuen Verbrauchern', data: d.dauer.nachher.map(function (p) { return { x: p.h, y: p.kW }; }), borderColor: FARBEN[0], borderWidth: 2, pointRadius: 0, fill: false }
        ];
        var g = grenzeDS(d.netzgrenze, 0, [{ x: 0, y: d.netzgrenze.grenzeKW }, { x: 8760, y: d.netzgrenze.grenzeKW }]);
        if (g) ds.push(g);
        UI.chart('sb-ch-dauer', {
            type: 'line', data: { datasets: ds },
            options: { interaction: { mode: 'nearest', axis: 'x', intersect: false }, parsing: true,
                plugins: { tooltip: { callbacks: { title: function (it) { return fmt(it[0].parsed.x, 0) + ' h'; }, label: tooltipKW } } },
                scales: { x: { type: 'linear', min: 0, max: 8760, title: { display: true, text: 'Stunden im Jahr, absteigend sortiert' } }, y: { min: 0, title: { display: true, text: 'kW' } } } }
        });
        var c = el('sb-ch-dauer-caption');
        if (c) c.textContent = 'Jahresdauerlinie ' + d.jahr + ': Höchstlast ' + fmt(d.stat.peakKW, 0) + ' kW (heute ' + fmt(d.dauer.vorher[0].kW, 0) + ' kW), Benutzungsdauer ' + fmt(d.stat.benutzungsdauerH, 0) + ' h.' +
            (isFinite(d.netzgrenze.grenzeKW) ? ' Über der Anschlussgrenze: ' + fmt(root.SBMath.viertelUeber(d.reihe, d.netzgrenze.grenzeKW) / 4, 2) + ' h.' : '');
    }

    /* Heatmap: Tage nach rechts, Uhrzeit nach unten; Blau-Rampe nach Auslastung, über der Grenze Statusrot. */
    var RAMPE = [[0x13, 0x2a, 0x4a], [0x1d, 0x5a, 0xa8], [0x33, 0x8c, 0xed], [0x93, 0xc5, 0xfd], [0xe0, 0xf2, 0xfe]];
    function rampe(t) {
        t = Math.max(0, Math.min(1, t)) * (RAMPE.length - 1);
        var i = Math.min(RAMPE.length - 2, Math.floor(t)), f = t - i, a = RAMPE[i], b = RAMPE[i + 1];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    var HM = { links: 46, oben: 10, unten: 22, zelle: 4 };
    function heatmap(d, r) {
        var c = el('sb-heatmap');
        if (!c || !c.getContext) return;
        var ng = d.netzgrenze, skala = isFinite(ng.grenzeKW) && ng.grenzeKW > 0 ? ng.grenzeKW : d.stat.peakKW || 1;
        var W = HM.links + 365 * HM.zelle, H = HM.oben + 96 * HM.zelle + HM.unten;
        c.width = W; c.height = H;
        var g = c.getContext('2d');
        var hell = bericht();
        g.fillStyle = hell ? '#ffffff' : '#0f172a';
        g.fillRect(0, 0, W, H);
        var img = g.createImageData(365, 96);
        for (var dd = 0; dd < 365; dd++) {
            for (var q = 0; q < 96; q++) {
                var x = d.reihe[dd * 96 + q] / skala, k = (q * 365 + dd) * 4, col;
                col = x > 1 + 1e-9 ? [0xdc, 0x3c, 0x3d] : rampe(x);
                img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = 255;
            }
        }
        var tmp = document.createElement('canvas');
        tmp.width = 365; tmp.height = 96;
        tmp.getContext('2d').putImageData(img, 0, 0);
        g.imageSmoothingEnabled = false;
        g.drawImage(tmp, HM.links, HM.oben, 365 * HM.zelle, 96 * HM.zelle);
        g.fillStyle = hell ? '#000' : '#cbd5e1';
        g.font = '12px system-ui, sans-serif';
        g.textAlign = 'right'; g.textBaseline = 'middle';
        [0, 6, 12, 18, 24].forEach(function (h) { g.fillText(('0' + h).slice(-2) + ':00', HM.links - 6, HM.oben + h * 4 * HM.zelle); });
        g.textAlign = 'center'; g.textBaseline = 'top';
        var tage = r.profile.ctx.tage, mon = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
        tage.forEach(function (t, i) { if (t.tag === 15) g.fillText(mon[t.monat - 1], HM.links + i * HM.zelle, HM.oben + 96 * HM.zelle + 5); });
        c._daten = { d: d, skala: skala, jahr: r.basis.jahr };
        if (!c._gebunden) {
            c._gebunden = true;
            c.addEventListener('mousemove', function (e) {
                var z = c._daten; if (!z) return;
                var rect = c.getBoundingClientRect(), sx = c.width / rect.width;
                var day = Math.floor(((e.clientX - rect.left) * sx - HM.links) / HM.zelle), q = Math.floor(((e.clientY - rect.top) * sx - HM.oben) / HM.zelle);
                if (day < 0 || day >= 365 || q < 0 || q >= 96) { c.title = ''; return; }
                var i = day * 96 + q, kw = z.d.reihe[i];
                c.title = root.PVCLastgang.formatSlot(z.jahr, i) + ' – ' + fmt(kw, 0) + ' kW (' + fmt(kw / z.skala * 100, 0) + ' %' + (isFinite(z.d.netzgrenze.grenzeKW) ? ' der Anschlussgrenze' : ' der Höchstlast') + ')';
            });
        }
        var cap = el('sb-heatmap-caption');
        if (cap) cap.innerHTML = 'Last ' + d.jahr + ' je Tag (nach rechts) und Viertelstunde (nach unten). Farbe: Anteil an ' + (isFinite(ng.grenzeKW) ? 'der Anschlussgrenze ' + fmt(ng.grenzeKW, 0) + ' kW' : 'der Höchstlast') +
            ' – dunkelblau 0 %, hellblau 100 %; <span style="color:' + GRENZE + '">■</span> rot = über der Grenze (' + fmt(root.SBMath.viertelUeber(d.reihe, ng.grenzeKW), 0) + ' Viertelstunden). Mauszeiger zeigt den Wert.';
    }

    function entwicklung(r) {
        var a = r.ausbau, labels = a.jahre.map(function (x) { return String(x.jahr); });
        var AMP = { gruen: '#0aac23', gelb: '#fbb315', rot: GRENZE };
        var ds = [{ label: 'Jahreshöchstleistung', data: a.jahre.map(function (x) { return Math.round(x.peakKW); }), borderColor: FARBEN[0], borderWidth: 2,
            pointRadius: 5, pointBackgroundColor: a.jahre.map(function (x) { return AMP[x.ampel]; }), pointBorderColor: a.jahre.map(function (x) { return AMP[x.ampel]; }), fill: false }];
        if (isFinite(a.netzgrenze.grenzeKW)) ds.push({ label: GRENZE_ZUGABE + ' ' + fmt(a.netzgrenze.grenzeKW, 0) + ' kW', data: labels.map(function () { return a.netzgrenze.grenzeKW; }), borderColor: GRENZE, borderDash: [6, 4], borderWidth: 2, pointRadius: 0, fill: false });
        ds.push({ label: 'Benötigt inkl. Reserve ' + fmt(a.benoetigtKW, 0) + ' kW', data: labels.map(function () { return Math.round(a.benoetigtKW); }), borderColor: '#94a3b8', borderDash: [2, 3], borderWidth: 1.5, pointRadius: 0, fill: false });
        UI.chart('sb-ch-entwicklung', {
            type: 'line', data: { labels: labels, datasets: ds },
            options: { interaction: { mode: 'index', intersect: false },
                plugins: { tooltip: { callbacks: { label: tooltipKW, afterBody: function (it) { var x = a.jahre[it[0].dataIndex]; return 'Ampel: ' + ({ gruen: 'grün', gelb: 'gelb', rot: 'rot' })[x.ampel] + ' (' + fmt(x.auslastung * 100, 0) + ' %)'; } } } },
                scales: { y: { min: 0, title: { display: true, text: 'kW' } } } }
        });
        var c = el('sb-ch-entwicklung-caption');
        if (c) c.textContent = 'Punktfarbe = Ampel des Jahres (grün, gelb, rot). ' + (a.erstesRot === null ? 'Keine Überschreitung bis ' + a.bis + '.' : 'Erste Überschreitung ' + a.erstesRot + ', Anschlussanfrage spätestens ' + a.spaetesteAnfrage + '.');

        // Energie gestapelt je Verbraucher
        var liste = r.profile.liste, versch = r.profile.faktoren.startVerschiebung || 0;
        var eds = [{ label: 'Basislast', data: a.jahre.map(function () { return Math.round(r.basis.stat.energieKWh / 1000); }), backgroundColor: BASIS, stack: 'e', borderColor: 'transparent', borderWidth: 1 }];
        liste.forEach(function (x, k) {
            var aktivIrgendwann = a.jahre.some(function (j) { return root.SBVerbraucher.aktivImJahr(x.v, j.jahr, versch); });
            if (!aktivIrgendwann) return;
            eds.push({ label: x.v.name, data: a.jahre.map(function (j) { return root.SBVerbraucher.aktivImJahr(x.v, j.jahr, versch) ? Math.round(x.r.energieKWh / 1000) : 0; }),
                backgroundColor: farbe(k), stack: 'e', borderColor: 'transparent', borderWidth: 1 });
        });
        UI.chart('sb-ch-energie', {
            type: 'bar', data: { labels: labels, datasets: eds },
            options: { interaction: { mode: 'index', intersect: false },
                plugins: { tooltip: { callbacks: { label: function (ctx) { return ctx.dataset.label + ': ' + fmt(ctx.parsed.y, 0) + ' MWh'; },
                    footer: function (it) { return 'Summe: ' + fmt(a.jahre[it[0].dataIndex].energieKWh / 1000, 0) + ' MWh'; } } } },
                scales: { x: { stacked: true }, y: { stacked: true, min: 0, title: { display: true, text: 'MWh/a' } } } }
        });
        var ce = el('sb-ch-energie-caption');
        if (ce) ce.textContent = 'Jahresverbrauch je Ausbaujahr, gestapelt nach Basislast und neuen Verbrauchern (Szenario ' + (r.szenario || 'likely') + ').';
    }

    function wpStreu(r) {
        var wps = r.profile.liste.map(function (x, k) { return { x: x, k: k }; }).filter(function (o) { return o.x.v.typ === 'waermepumpe' && o.x.r.wpEl; });
        var t = r.profile.ctx.temp, c = el('sb-ch-wp-caption');
        if (!wps.length || !t) {
            UI.chart('sb-ch-wp', { type: 'scatter', data: { datasets: [] }, options: { scales: { x: { title: { display: true, text: '°C' } }, y: { title: { display: true, text: 'kW' } } } } });
            if (c) c.textContent = 'Keine Wärmepumpe angelegt.';
            return;
        }
        var zeigen = wps.slice(0, 3);
        var ds = zeigen.map(function (o) {
            var w = o.x.r, pts = [];
            for (var h = 0; h < t.length; h++) pts.push({ x: Math.round(t[h] * 10) / 10, y: Math.round((w.wpEl[h] + w.hsTh[h]) * 10) / 10 });
            return { label: o.x.v.name, data: pts, backgroundColor: alpha(farbe(o.k), 0.35), borderColor: alpha(farbe(o.k), 0.35), pointRadius: 2, pointHoverRadius: 5 };
        });
        UI.chart('sb-ch-wp', {
            type: 'scatter', data: { datasets: ds },
            options: { plugins: { tooltip: { callbacks: { label: function (ctx) { return ctx.dataset.label + ': ' + fmt(ctx.parsed.y, 1) + ' kW bei ' + fmt(ctx.parsed.x, 1) + ' °C'; } } } },
                scales: { x: { title: { display: true, text: 'Außentemperatur °C (Hannover, Wetterjahr der PV-Profile)' } }, y: { min: 0, title: { display: true, text: 'elektrische Leistung WP + Heizstab, kW' } } } }
        });
        if (c) c.textContent = 'Stundenwerte eines Jahres je Wärmepumpe (unabhängig vom Ausbaujahr). Die Streuung bei gleicher Temperatur kommt von Tageszeit, Nachtabsenkung und Warmwasser.' +
            (wps.length > 3 ? ' Gezeigt sind die ersten drei von ' + wps.length + ' Wärmepumpen.' : '');
    }

    var offen = false;
    function zeichnen(state, r) {
        if (!r || !r.ok || !r.ausbau) return;
        var d = root.SBMath.diagrammDaten(r, gewJahr(state, r));
        typtage(d); dauer(d); heatmap(d, r); entwicklung(r); wpStreu(r);
        offen = false;
    }
    function render(state, r) {
        if (!r || !r.ok || !r.ausbau) return;
        jahrWahl(state, r);
        if (sichtbar()) zeichnen(state, r); else offen = true;
    }
    function onTab(state, r) { if (offen && sichtbar()) zeichnen(state, r); }

    /** Alle Diagramme der Seite als ein PNG (dunkler Grund, mit Überschriften). */
    UI.exportDiagramme = function () {
        var r = SB.getResults(), state = SB.getState();
        if (!r || !r.ok) return;
        if (offen || !sichtbar()) { SB.openTab('tab-diagramme'); zeichnen(state, r); }
        var teile = [];
        el('tab-diagramme').querySelectorAll('canvas').forEach(function (cv) {
            if (!cv.width || !cv.height) return;
            var fig = cv.closest('figure'), titel = fig ? fig.querySelector('figcaption').textContent : '';
            if (!titel) { var p = cv.closest('.pvc-chart-box, .sb-heatmap-box'), h = p && p.previousElementSibling; while (h && h.tagName !== 'H4') h = h.previousElementSibling; titel = h ? h.textContent : ''; }
            teile.push({ cv: cv, titel: titel });
        });
        var B = 1500, pad = 24, kopf = 30, hoehe = 60;
        var mass = teile.map(function (t) { var w = B - 2 * pad, h = Math.round(t.cv.height * w / t.cv.width); hoehe += kopf + h + pad; return { w: w, h: h }; });
        var out = document.createElement('canvas'); out.width = B; out.height = hoehe;
        var g = out.getContext('2d');
        g.fillStyle = '#0f172a'; g.fillRect(0, 0, B, hoehe);
        g.fillStyle = '#f1f5f9'; g.font = 'bold 22px system-ui, sans-serif'; g.textBaseline = 'top';
        g.fillText('Zukünftiger Strombedarf – Ausbaujahr ' + gewJahr(state, r) + ', Szenario ' + (r.szenario || 'likely'), pad, 18);
        var y = 60;
        teile.forEach(function (t, i) {
            g.fillStyle = '#cbd5e1'; g.font = 'bold 16px system-ui, sans-serif'; g.fillText(t.titel, pad, y + 4);
            y += kopf;
            g.drawImage(t.cv, pad, y, mass[i].w, mass[i].h);
            y += mass[i].h + pad;
        });
        var a = document.createElement('a');
        a.download = 'strombedarf_diagramme_' + gewJahr(state, r) + '_' + (r.szenario || 'likely') + '.png';
        a.href = out.toDataURL('image/png');
        document.body.appendChild(a); a.click(); a.remove();
    };

    UI.teile.push({ render: render, onTab: onTab });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Übergabe an den PV-Campus und PV-Überlagerung (#61)                    */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB, P = root.PVCParams;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;
    var TYP_ICON = function (t) { var T = root.SBVerbraucher.TYPEN[t]; return T ? T.icon : ''; };

    function datum(iso) { try { return new Date(iso).toLocaleString('de-DE'); } catch (e) { return iso || ''; } }

    function uebergabe(state, r) {
        var box = el('sb-uebergabe');
        if (!box) return;
        if (!r || !r.ok || !r.uebergabe) { box.innerHTML = ''; return; }
        var u = r.uebergabe, m = u.meta, im = SB.context.pvcSB, letzte = state.uebergabe;
        var html = '<div class="pvc-kpis">' +
            UI.kpi('Bezugsjahr', String(m.bezugsjahr), '', 'einstellbar in Tab 2 · Szenario ' + esc(m.szenarioLabel)) +
            UI.kpi('Jahresenergie', fmt(m.energieKWh / 1000, 0), 'MWh/a', 'heute ' + fmt(r.basis.stat.energieKWh / 1000, 0) + ' MWh/a') +
            UI.kpi('Höchstleistung', fmt(m.peakKW, 0), 'kW', esc(root.PVCLastgang.formatSlot(u.jahr, m.peakIndex))) +
            UI.kpi('Neue Verbraucher', String(m.verbraucher.length), '', m.verbraucher.map(function (x) { return TYP_ICON(x.typ) + ' ' + esc(x.name); }).join(', ') || 'keine') +
            '</div>';
        html += '<p class="pvc-muted">Übergeben wird der Lastgang ohne PV: Basislast (' + esc(m.basisLabel) + ', Zeitbasis ' + u.jahr + ') plus alle im Bezugsjahr aktiven Verbraucher, ¼ h in kW. ' +
            'Im PV-Campus steht er dann unter Tab 1 „Rechnen mit → künftigem Lastgang“ zur Wahl – zusätzlich zum gemessenen Lastgang, der unverändert bleibt.</p>';
        if (m.pvAbhaengig) html += UI.hinweis('PV-geführtes Laden hängt von den PV-Teilanlagen des PV-Campus ab. Ändern sich diese, markiert der PV-Campus den übergebenen Lastgang als veraltet.', 'info');
        // Stand im PV-Campus
        if (im && im.meta) {
            var gleich = im.meta.signatur === m.signatur;
            html += UI.hinweis((gleich ? '✓ Im PV-Campus liegt der aktuelle Stand' : '⚠ Im PV-Campus liegt ein <b>älterer Stand</b>') + ': Bezugsjahr ' + esc(im.meta.bezugsjahr) + ', Szenario ' + esc(im.meta.szenarioLabel || im.meta.szenario) +
                ', ' + fmt(im.meta.energieKWh / 1000, 0) + ' MWh/a, ' + fmt(im.meta.peakKW, 0) + ' kW, übergeben am ' + esc(datum(im.meta.uebergebenAm)) + '.' +
                (gleich ? '' : ' Die Eingaben haben sich seitdem geändert – bitte erneut übergeben.'), gleich ? 'info' : '');
        } else if (letzte) {
            html += UI.hinweis('Zuletzt übergeben am ' + esc(datum(letzte.uebergebenAm)) + ', im PV-Campus dieses Browsers aber nicht (mehr) vorhanden.');
        } else {
            html += '<p class="pvc-muted">Noch nicht übergeben.</p>';
        }
        html += '<div class="sb-knoepfe pvc-no-report"><button type="button" class="btn-primary" data-action="sb-uebergeben">➜ An PV-Campus übergeben</button>' +
            '<button type="button" class="btn-secondary" data-action="sb-csv">⬇️ Lastgang als CSV</button>' +
            '<a class="btn-secondary" href="pv-campus.html">☀️ PV-Campus öffnen</a></div>';
        if (box._html !== html) { box.innerHTML = html; box._html = html; }
    }

    function pv(state, r) {
        var box = el('sb-pv');
        if (!box) return;
        if (!r || !r.ok) { box.innerHTML = ''; return; }
        if (!r.pv || !r.pv.ok) { box.innerHTML = '<p class="pvc-muted">' + esc(r.pv ? r.pv.grund : '') + ' PV-geführtes Laden rechnet dann wie Lastmanagement.</p>'; return; }
        if (!P.getValue(state, 'sb_pv_ueberlagern') || !r.pvBilanz) {
            box.innerHTML = '<p class="pvc-muted">' + fmt(r.pv.anzahl) + ' PV-Teilanlage(n) mit ' + fmt(r.pv.kWp, 0) + ' kWp im PV-Campus – Überlagerung ausgeschaltet.</p>';
            return;
        }
        var a = r.pvBilanz.basis, b = r.pvBilanz.bezug, j = r.ausbau.bezug.jahr;
        var zeile = function (label, x, y, unit, d) { return '<tr><td>' + label + '</td><td class="num">' + fmt(x, d || 0) + ' ' + unit + '</td><td class="num">' + fmt(y, d || 0) + ' ' + unit + '</td></tr>'; };
        box.innerHTML = '<p>' + fmt(r.pv.anzahl) + ' PV-Teilanlage(n) mit zusammen <b>' + fmt(r.pv.kWp, 0) + ' kWp</b> aus dem PV-Campus, ' + fmt(r.pv.ertragKWh / 1000, 0) + ' MWh/a im ersten Betriebsjahr. ' +
            '<span class="pvc-muted">' + esc(r.pv.quelle) + '</span></p>' +
            '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table sb-tabelle"><thead><tr><th></th><th class="num">heute (Basislast)</th><th class="num">Bezugsjahr ' + j + '</th></tr></thead><tbody>' +
            zeile('Verbrauch', a.lastKWh / 1000, b.lastKWh / 1000, 'MWh/a') +
            zeile('PV-Eigenverbrauch', a.eigenverbrauchKWh / 1000, b.eigenverbrauchKWh / 1000, 'MWh/a') +
            zeile('PV-Überschuss (Einspeisung)', a.ueberschussKWh / 1000, b.ueberschussKWh / 1000, 'MWh/a') +
            zeile('Netzbezug', a.netzbezugKWh / 1000, b.netzbezugKWh / 1000, 'MWh/a') +
            zeile('Eigenverbrauchsquote', a.evQuote * 100, b.evQuote * 100, '%', 1) +
            zeile('Autarkiegrad', a.autarkie * 100, b.autarkie * 100, '%', 1) +
            zeile('Höchstleistung Netzbezug', a.netzPeakKW, b.netzPeakKW, 'kW') +
            '</tbody></table></div>' +
            '<p class="pvc-muted">Ohne Speicher, PV im ersten Betriebsjahr. Neue Verbraucher heben den Eigenverbrauch, wenn sie tagsüber laufen; die Höchstleistung sinkt durch PV kaum, weil sie meist an trüben Wintertagen auftritt. ' +
            'Ampel und Netzentgelte in Tab 4 rechnen ohne PV (sichere Seite); die vollständige Wirtschaftlichkeit rechnet der PV-Campus mit dem übergebenen Lastgang.</p>';
    }

    function render(state, r) { uebergabe(state, r); pv(state, r); }
    function onClick(action) {
        if (action === 'sb-uebergeben') SB.uebergeben();
        else if (action === 'sb-csv') SB.exportLastgangCSV();
    }
    UI.teile.push({ render: render, onClick: onClick });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Szenarien im Vergleich, Report, Grenzen des Modells (#62)              */
/* ====================================================================== */
(function (root) {
    'use strict';
    var UI = root.SBUI, SB = root.SB, P = root.PVCParams, V = root.SBVerbraucher;
    if (!UI || !SB) return;
    var el = UI.el, esc = UI.esc, fmt = UI.fmt;

    function vz(x, d) { return (x > 0 ? '+' : x < 0 ? '−' : '±') + fmt(Math.abs(x), d || 0); }
    function faktorText(f) {
        return fmt(f.energie * 100, 0) + ' % Energie · ' + vz(f.tempK, 1) + ' K · Start ' + vz(f.startVerschiebung) + ' J.';
    }

    /** Tabelle Worst / Likely / Best (Tab 4 und Report). */
    function szenarienHTML(state, r) {
        var sz = r.szenarien || [];
        if (!sz.length) return '';
        var ord = ['worst', 'likely', 'best'].map(function (k) { return sz.filter(function (x) { return x.szenario === k; })[0]; }).filter(Boolean);
        function zeile(label, f, title) {
            return '<tr' + (title ? ' title="' + esc(title) + '"' : '') + '><td>' + label + '</td>' + ord.map(function (x) {
                return '<td class="num' + (x.szenario === r.szenario ? ' sb-gewaehlt' : '') + '">' + f(x) + '</td>';
            }).join('') + '</tr>';
        }
        var jahr = function (j) { return j === null ? 'keins' : String(j); };
        var html = '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table sb-tabelle sb-szenario-tabelle"><thead><tr><th></th>' +
            ord.map(function (x) { return '<th class="num' + (x.szenario === r.szenario ? ' sb-gewaehlt' : '') + '">' + esc(x.label) + (x.szenario === r.szenario ? ' <span class="pvc-badge">gewählt</span>' : '') + '</th>'; }).join('') +
            '</tr></thead><tbody>' +
            zeile('Annahmen', function (x) { return x.szenario === 'likely' ? 'Eingaben' : esc(faktorText(x.faktoren)); }, 'Energie bzw. Fahrleistung, Temperaturverschiebung, Verschiebung der Startjahre') +
            zeile('Erstes Jahr über der Grenze', function (x) { return '<b>' + jahr(x.erstesRot) + '</b>'; }) +
            zeile('Erstes Jahr knapp (gelb)', function (x) { return jahr(x.erstesGelb); }) +
            zeile('Späteste Anschlussanfrage', function (x) { return esc(UI.anfrageText({ erstesRot: x.erstesRot, spaetesteAnfrage: x.spaetesteAnfrage, vorlauf: r.ausbau.vorlauf }).text); }) +
            zeile('Höchste Jahreshöchstleistung', function (x) { return fmt(x.maxPeakKW, 0) + ' kW <span class="pvc-muted">(' + x.maxJahr + ')</span>'; }) +
            zeile('Benötigte Anschlussleistung', function (x) { return '<b>' + fmt(x.benoetigtKW, 0) + ' kW</b>' + (x.fehlendKW > 0 ? ' <span class="pvc-muted">(+' + fmt(x.fehlendKW, 0) + ')</span>' : ''); }) +
            zeile('Bezugsjahr: Energie', function (x) { return fmt(x.bezug.energieKWh / 1000, 0) + ' MWh/a'; }) +
            zeile('Bezugsjahr: Höchstlast', function (x) { return UI.ampelPunkt(x.bezug.ampel) + fmt(x.bezug.peakKW, 0) + ' kW'; }) +
            zeile('Bezugsjahr: Netzkosten', function (x) { return x.bezug.netzKostenEUR === null ? '–' : fmt(x.bezug.netzKostenEUR, 0) + ' €/a'; }) +
            '</tbody></table></div>' +
            '<p class="pvc-muted">Worst und Best sind Annahmen für die Planungsunsicherheit (Faktoren unten, im Report-Anhang mit Quelle). Sie verändern alle Verbraucher gleichartig: ' +
            'Wärmebedarf, Fahrleistung und Verbrauch neuer Gebäude bzw. sonstiger Verbraucher, die Außentemperatur der Wärmepumpen und die Startjahre. Die Basislast bleibt in allen Szenarien gleich. ' +
            'Über die Auswahl „Szenario“ oben wird ein Szenario für alle Tabs, Diagramme und die Übergabe gewählt.</p>';
        return html;
    }

    var GRENZEN = [
        'Ein typisches Wetterjahr (Hannover, PVGIS-TMY) für alle Ausbaujahre; ein kälteres Jahr nur über die Temperaturverschiebung bzw. das Szenario Worst.',
        'Zeitbasis 365 Tage in MEZ ohne Sommerzeit (29. Februar entfällt), Viertelstunden in kW; Wärmepumpen werden stündlich gerechnet und auf Viertelstunden verteilt.',
        'Die Basislast bleibt über alle Ausbaujahre unverändert. Effizienzgewinne oder Wachstum im Bestand bitte als sonstigen Verbraucher (auch mit negativer Wirkung über ein Profil) abbilden.',
        'Neue Verbraucher wirken ab ihrem Startjahr mit dem vollen Jahresprofil – kein Hochlauf innerhalb des Jahres, kein Abbau.',
        'Gebäudeprofile sind Modellprofile in Anlehnung an die Standardlastprofile (G1, G3, H0) mit Jahreszeit und Tagtyp, keine amtlichen BDEW-Werte, ohne Monatskalibrierung.',
        'E-Mobilität ist eine stochastische Simulation mit festem Startwert (Seed): gleiche Eingaben ergeben immer dasselbe Ergebnis; ein anderer Seed zeigt die Streuung.',
        'Wärmepumpen: COP aus Carnot-Gütegrad, Vorlauf- und Quellentemperatur; Speicher, Taktung und Regelverhalten werden nicht abgebildet.',
        'Gleichzeitigkeit ergibt sich allein aus den Zeitreihen. Blindleistung wird nur über den Leistungsfaktor bei der Trafogrenze berücksichtigt; Oberschwingungen und Spannungshaltung nicht.',
        'Netzentgelte nach dem Preisblatt des gewählten Preisjahres ohne Preissteigerung über die Ausbaujahre.',
        'Hebel sind vereinfachte Steuerungen (Leistungsdeckel des Ladeparks, bivalenter Betrieb). Batteriespeicher und Wirtschaftlichkeit rechnet der PV-Campus mit dem übergebenen Lastgang.',
        'Die PV-Überlagerung rechnet ohne Speicher mit dem Ertrag des ersten Betriebsjahres; Ampel und Anschlussleistung bleiben ohne PV (sichere Seite).',
        'Szenarien Worst und Best sind Bandbreiten ohne Eintrittswahrscheinlichkeit.'
    ];

    function grenzen() {
        var ul = el('sb-rep-grenzen');
        if (ul && !ul.children.length) ul.innerHTML = GRENZEN.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    }

    function datumDe(d) { return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); }

    /** Zahl eines Verbraucherfelds: Jahreszahlen ohne Tausenderpunkt, Nachkommastellen nach Schrittweite (höchstens). */
    function zahl(f, w) {
        if (typeof w !== 'number' || !isFinite(w)) return '–';
        if (f.key === 'startjahr' || (!f.unit && f.step === 1 && w >= 1900 && w <= 2200)) return String(w);
        var d = f.step && f.step < 1 ? (String(f.step).split('.')[1] || '').length : 0;
        return w.toLocaleString('de-DE', { maximumFractionDigits: d });
    }

    /** Eingaben der Verbraucher mit Kategorie und Quelle (Report-Anhang). */
    function verbraucherAnhang(state) {
        if (!state.verbraucher.length) return '';
        var html = '<h4>Eingaben der Verbraucher</h4>';
        state.verbraucher.forEach(function (v) {
            var T = V.TYPEN[v.typ];
            html += '<h5>' + esc((T ? T.icon + ' ' : '') + v.name) + ' <span class="pvc-muted">(' + esc(T ? T.label : v.typ) + ', ab ' + v.startjahr + (v.aktiv ? '' : ', inaktiv') + ')</span></h5>' +
                '<table class="comparison-table pvc-param-table"><thead><tr><th>Eingabe</th><th>Wert</th><th>Kategorie</th><th>Quelle / Hinweis</th></tr></thead><tbody>';
            var abschnitt = null;
            V.felder(v.typ).forEach(function (f) {
                if (f.key === 'name' || f.key === 'aktiv' || !V.sichtbar(v, f)) return;
                if (f.abschnitt && f.abschnitt !== abschnitt) { abschnitt = f.abschnitt; html += '<tr class="pvc-group-row"><td colspan="4">' + esc(abschnitt) + '</td></tr>'; }
                var w = v[f.key], txt;
                if (f.type === 'bool') txt = w ? 'ja' : 'nein';
                else if (f.type === 'select') { var o = (typeof f.options === 'function' ? f.options(v) : f.options || []).filter(function (x) { return String(x.value) === String(w); })[0]; txt = o ? o.label : String(w); }
                else if (f.type === 'number') txt = zahl(f, w) + (f.unit ? ' ' + f.unit : '');
                else txt = String(w === undefined || w === null ? '' : w);
                var c = P.CATEGORIES[f.cat || 'annahme'];
                html += '<tr><td>' + esc(f.label) + '</td><td class="num">' + esc(txt) + '</td>' +
                    '<td><span class="pvc-chip" style="--cat-color:' + c.color + '">' + esc(c.label) + '</span></td>' +
                    '<td class="pvc-src">' + esc(f.quelle || '') + '</td></tr>';
            });
            html += '</tbody></table>';
            if (v.typ === 'sonstige' && v.profil) html += '<p class="pvc-muted">Eigenes Profil „' + esc(v.profil.name) + '“ (Werte in IndexedDB dieses Browsers).</p>';
        });
        return html;
    }

    function paramAnhang(state) {
        var ids = root.SBParams.alleIds(), set = {};
        ids.forEach(function (id) { set[id] = true; });
        var rows = P.reportRows(state, function (p) { return set[p.id]; });
        var html = '<table class="comparison-table pvc-param-table"><thead><tr><th>Parameter</th><th>Wert</th><th>Kategorie</th><th>Quelle</th><th>Stand</th><th>Status</th></tr></thead><tbody>';
        var g0 = null;
        rows.forEach(function (x) {
            if (x.group !== g0) { g0 = x.group; var g = P.GROUPS[x.group]; html += '<tr class="pvc-group-row"><td colspan="6">' + esc(g ? g.label : x.group) + '</td></tr>'; }
            var c = P.CATEGORIES[x.category];
            html += '<tr class="st-' + x.status + '"><td>' + esc(x.label) + '</td><td class="num">' + esc(x.display) + (x.unit ? ' ' + esc(x.unit) : '') + '</td>' +
                '<td><span class="pvc-chip" style="--cat-color:' + c.color + '">' + esc(x.categoryLabel) + '</span></td>' +
                '<td class="pvc-src">' + esc(x.source) + '</td><td>' + esc(x.asOfDisplay) + '</td>' +
                '<td>' + esc(x.statusLabel) + (x.defaultDisplay ? ' <span class="pvc-muted">(Vorgabe ' + esc(x.defaultDisplay) + ')</span>' : '') + '</td></tr>';
        });
        return html + '</tbody></table>' + verbraucherAnhang(state);
    }

    function zusammenfassung(state, r) {
        var s = '';
        if (state.beispiel) s += UI.hinweis('<b>' + esc(state.beispiel.kennzeichnung || 'Beispielprojekt') + '.</b> ' + esc(state.beispiel.titel || ''));
        var st = state.beispiel && state.beispiel.steckbrief;
        if (st) s += '<p>' + esc(st.ausgangslage || '') + ' ' + esc(st.vorhaben || '') + '</p>' + (st.frage ? '<p><i>' + esc(st.frage) + '</i></p>' : '');
        s += UI.ausbauNarrativ(state, r);
        var sz = r.szenarien || [], w = sz.filter(function (x) { return x.szenario === 'worst'; })[0], b = sz.filter(function (x) { return x.szenario === 'best'; })[0];
        if (w && b && isFinite(r.ausbau.netzgrenze.grenzeKW)) {
            var j = function (x) { return x.erstesRot === null ? 'keins bis ' + r.ausbau.bis : x.erstesRot; };
            s += '<p>Bandbreite der Szenarien: erstes Jahr über der Grenze Worst ' + j(w) + ' · Best ' + j(b) + ', benötigte Anschlussleistung ' +
                fmt(Math.min(w.benoetigtKW, b.benoetigtKW), 0) + '–' + fmt(Math.max(w.benoetigtKW, b.benoetigtKW), 0) + ' kW.</p>';
        }
        if (!P.getValue(state, 'netz_vnb_werte')) s += UI.hinweis('<b>' + UI.DURCHSCHNITT + '</b>');
        return s;
    }

    function render(state, r) {
        grenzen();
        var box = el('sb-szenarien');
        if (box) box.innerHTML = r && r.ok ? szenarienHTML(state, r) : '';
        var report = typeof document !== 'undefined' && document.body.classList.contains('report-mode');
        if (!report) return;
        var meta = el('sb-rep-meta');
        if (meta) meta.textContent = 'Zukünftiger Strombedarf · Stand ' + datumDe(new Date()) + ' · Szenario ' + (r && r.szenario ? ({ likely: 'Likely', worst: 'Worst', best: 'Best' })[r.szenario] : '–') +
            (state.beispiel ? ' · ' + (state.beispiel.kennzeichnung || 'Beispielprojekt') : '');
        var z = el('sb-rep-zusammenfassung'), k = el('sb-rep-kpis');
        if (r && r.ok) {
            if (z) z.innerHTML = zusammenfassung(state, r);
            if (k) k.innerHTML = UI.ausbauKpis(r);
        } else {
            if (z) z.innerHTML = '<p>' + esc(r && r.fehler || 'Keine Berechnung.') + '</p>';
            if (k) k.innerHTML = '';
        }
        var pa = el('sb-report-params');
        if (pa) pa.innerHTML = paramAnhang(state);
    }

    UI.szenarienHTML = szenarienHTML;
    UI.paramAnhang = paramAnhang;
    UI.GRENZEN = GRENZEN;
    UI.teile.push({ render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
