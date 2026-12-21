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
