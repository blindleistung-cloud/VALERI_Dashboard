/*
 * pv_campus_ui.js – Darstellung des PV-Campus Analysators
 * Eingabefelder aus der Parameterdefinition (pv_campus_params.js),
 * Kennzahlen, Diagramme, Narrative und Report-Tabellen.
 */
(function (root) {
    'use strict';

    var P = root.PVCParams;
    var fmt = root.ValeriCore.formatNumber;
    var fmtEUR = root.ValeriCore.formatEUR;

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function cssId(id) { return 'pvc-f-' + id; }

    /* ------------------------------------------------------------------ */
    /* Eingabefelder                                                       */
    /* ------------------------------------------------------------------ */

    var fieldCounter = 0;

    /** HTML eines Eingabefelds inkl. Kategorie, Quelle/Stand und Aktionen. */
    function fieldHTML(state, p, opts) {
        opts = opts || {};
        var cat = P.CATEGORIES[p.category];
        var uid = cssId(p.id) + (opts.mirror ? '-m' + (++fieldCounter) : '');
        var v = P.getValue(state, p.id);
        var locked = P.isLocked(p.id) && !P.hasOverride(state, p.id);
        var input;
        if (p.type === 'select') {
            var options = P.resolve(p.options, state) || [];
            input = '<select id="' + uid + '" data-pid="' + p.id + '"' + (locked ? ' disabled' : '') + '>' +
                options.map(function (o) {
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
                : ' type="text"' + (p.placeholder ? ' placeholder="' + esc(p.placeholder) + '"' : '');
            input = '<input id="' + uid + '" data-pid="' + p.id + '"' + attrs + ' value="' + esc(v) + '"' + (locked ? ' disabled' : '') + '>';
        }
        var actions = '';
        if (P.isLocked(p.id) && p.type !== 'fixed') {
            actions += '<button type="button" class="pvc-icon-btn pvc-lock" data-action="override" data-pid="' + p.id + '" title="Vorgabewert überschreiben">🔒</button>';
        }
        actions += '<button type="button" class="pvc-icon-btn pvc-reset" data-action="reset" data-pid="' + p.id + '" title="Vorgabewert wiederherstellen">↺</button>';
        actions += '<button type="button" class="pvc-icon-btn pvc-info-btn" data-action="info" data-pid="' + p.id + '" title="Hilfe, Quelle und Stand">ⓘ</button>';

        return '<div class="pvc-field cat-' + p.category + '" data-field="' + p.id + '" style="--cat-color:' + cat.color + '">' +
            '<label for="' + uid + '"><span class="pvc-cat-dot" title="' + esc(cat.label) + '"></span>' + esc(p.label) +
            (p.unit ? ' <span class="pvc-unit">[' + esc(p.unit) + ']</span>' : '') + '</label>' +
            '<div class="pvc-input-row">' + input + '<span class="pvc-actions-inline">' + actions + '</span></div>' +
            '<div class="pvc-meta"></div>' +
            '<div class="pvc-details" hidden></div>' +
            '</div>';
    }

    /** Füllt alle Container mit data-param-group bzw. data-param-ids. */
    function renderInputs(state) {
        document.querySelectorAll('[data-param-group]').forEach(function (c) {
            var groups = c.getAttribute('data-param-group').split(',');
            var html = '';
            groups.forEach(function (g) {
                P.byGroup(g.trim()).forEach(function (p) { if (!p.hidden) html += fieldHTML(state, p); });
            });
            c.innerHTML = html;
        });
        document.querySelectorAll('[data-param-ids]').forEach(function (c) {
            c.innerHTML = c.getAttribute('data-param-ids').split(',').map(function (id) {
                return fieldHTML(state, P.def(id.trim()), { mirror: true });
            }).join('');
        });
        renderStellschraubenPanel(state);
        refreshAll(state);
        if (root.PVCUI.afterRenderInputs) root.PVCUI.afterRenderInputs.forEach(function (fn) { fn(state); });
    }

    /** Aktualisiert Status, Quelle und Sperre aller Felder eines Parameters ohne Neuaufbau. */
    function refreshField(state, id) {
        var p = P.BY_ID[id];
        if (!p) return;
        var status = P.getStatus(state, id);
        var src = P.getSource(state, id);
        var locked = P.isLocked(id) && !P.hasOverride(state, id);
        var v = P.getValue(state, id);
        var err = p.type === 'number' ? P.validate(p, typeof v === 'number' ? v : P.parseValue(p, v)) : null;
        document.querySelectorAll('.pvc-field[data-field="' + id + '"]').forEach(function (f) {
            f.classList.toggle('is-overridden', status === 'ueberschrieben');
            f.classList.toggle('is-modified', status === 'geaendert');
            f.classList.toggle('is-locked', locked);
            f.classList.toggle('is-invalid', !!err);
            var inp = f.querySelector('[data-pid]');
            if (inp) {
                inp.disabled = locked;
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
                if (p.type === 'number' && Math.abs(Number(v)) >= 10000) parts.push('<b>' + esc(P.displayValue(state, id)) + (p.unit ? ' ' + esc(p.unit) : '') + '</b>');
                if (status === 'ueberschrieben') parts.push('<span class="pvc-badge warn">überschrieben</span>');
                else if (status === 'geaendert') parts.push('<span class="pvc-badge">geändert</span>');
                parts.push(esc(src.source) + (src.asOf ? ' · Stand ' + esc(P.formatDate(src.asOf)) : ''));
                if (status !== 'vorgabe') {
                    parts.push('Vorgabe: ' + esc(P.reportRows(state, function (x) { return x.id === id; })[0].defaultDisplay) + (p.unit ? ' ' + esc(p.unit) : ''));
                }
                if (err) parts.push('<span class="pvc-err">' + esc(err) + '</span>');
                meta.innerHTML = parts.join(' · ');
            }
            var details = f.querySelector('.pvc-details');
            if (details && !details.hidden) details.innerHTML = detailsHTML(state, p);
        });
    }

    function refreshAll(state) {
        P.PARAMS.forEach(function (p) { refreshField(state, p.id); });
    }

    function detailsHTML(state, p) {
        var cat = P.CATEGORIES[p.category];
        var src = P.getSource(state, p.id);
        var editable = !P.isLocked(p.id) || P.hasOverride(state, p.id);
        var html = '<p><b>' + esc(cat.label) + ':</b> ' + esc(cat.beschreibung) + '</p>';
        if (p.help) html += '<p>' + esc(p.help) + '</p>';
        if (editable && p.type !== 'fixed') {
            html += '<div class="pvc-source-edit">' +
                '<label>Quelle <input type="text" data-src-pid="' + p.id + '" data-src-field="source" value="' + esc(src.eigen ? src.source : '') + '" placeholder="' + esc(P.resolve(p.source, state) || 'z. B. Preisblatt VNB 2026') + '"></label>' +
                '<label>Stand <input type="date" data-src-pid="' + p.id + '" data-src-field="asOf" value="' + esc(/^\d{4}-\d{2}-\d{2}$/.test(src.asOf) && src.eigen ? src.asOf : '') + '"></label>' +
                '</div>';
        } else if (P.isLocked(p.id)) {
            html += '<p class="pvc-muted">Zum Ändern „🔒 Überschreiben“ wählen; der Wert wird dann im Report als überschrieben ausgewiesen.</p>';
        }
        return html;
    }

    /* ------------------------------------------------------------------ */
    /* Panel „Ihre Stellschrauben“ und Kategorien-Legende                   */
    /* ------------------------------------------------------------------ */

    function legendHTML() {
        return '<div class="pvc-legend">' + P.CATEGORY_ORDER.map(function (k) {
            var c = P.CATEGORIES[k];
            return '<span class="pvc-legend-item" style="--cat-color:' + c.color + '" title="' + esc(c.beschreibung) + '"><span class="pvc-cat-dot"></span>' + esc(c.label) + '</span>';
        }).join('') + '</div>';
    }

    function renderStellschraubenPanel(state) {
        var box = el('pvc-stellschrauben-fields');
        if (!box) return;
        var list = P.byCategory('stellschraube').filter(function (p) { return !p.hidden && p.panel !== false; });
        var html = list.map(function (p) { return fieldHTML(state, p, { mirror: true }); }).join('');
        var extras = (root.PVCUI.panelExtras || []).map(function (fn) { return fn(state) || ''; }).join('');
        box.innerHTML = (html || extras) ? html + extras
            : '<p class="pvc-muted">Noch keine Stellschrauben vorhanden – sie entstehen mit Teilanlagen, Speicher und Investition.</p>';
        var leg = el('pvc-legend');
        if (leg && !leg.innerHTML) leg.innerHTML = legendHTML();
    }

    /* ------------------------------------------------------------------ */
    /* Parametertabelle (Report)                                           */
    /* ------------------------------------------------------------------ */

    function paramTableHTML(state) {
        var rows = P.reportRows(state);
        var over = rows.filter(function (r) { return r.status === 'ueberschrieben'; });
        var html = '';
        if (over.length) {
            html += '<div class="pvc-note warn"><b>Überschriebene Vorgabewerte:</b> ' + over.map(function (r) {
                return esc(r.label) + ' ' + esc(r.display) + ' ' + esc(r.unit) + ' (Vorgabe ' + esc(r.defaultDisplay) + ')';
            }).join('; ') + '</div>';
        }
        html += '<table class="comparison-table pvc-param-table"><thead><tr>' +
            '<th>Parameter</th><th>Wert</th><th>Kategorie</th><th>Quelle</th><th>Stand</th><th>Status</th></tr></thead><tbody>';
        var lastGroup = null;
        rows.forEach(function (r) {
            if (r.group !== lastGroup) {
                lastGroup = r.group;
                var g = P.GROUPS[r.group];
                html += '<tr class="pvc-group-row"><td colspan="6">' + esc(g ? g.label : r.group) + '</td></tr>';
            }
            var c = P.CATEGORIES[r.category];
            html += '<tr class="st-' + r.status + '">' +
                '<td>' + esc(r.label) + '</td>' +
                '<td class="num">' + esc(r.display) + (r.unit ? ' ' + esc(r.unit) : '') + '</td>' +
                '<td><span class="pvc-chip" style="--cat-color:' + c.color + '">' + esc(r.categoryLabel) + '</span></td>' +
                '<td class="pvc-src">' + esc(r.source) + '</td>' +
                '<td>' + esc(r.asOfDisplay) + '</td>' +
                '<td>' + esc(r.statusLabel) + (r.defaultDisplay ? ' <span class="pvc-muted">(Vorgabe ' + esc(r.defaultDisplay) + ')</span>' : '') + '</td>' +
                '</tr>';
        });
        html += '</tbody></table>';
        return html;
    }

    function renderParamTables(state) {
        document.querySelectorAll('.pvc-param-table-box').forEach(function (box) {
            if (box.closest('details') && !box.closest('details').open && !document.body.classList.contains('report-mode')) return;
            box.innerHTML = paramTableHTML(state);
        });
    }

    /* ------------------------------------------------------------------ */
    /* Ereignisse                                                          */
    /* ------------------------------------------------------------------ */

    function init() {
        var root_ = document.body;
        root_.addEventListener('input', onInput);
        root_.addEventListener('change', onInput);
        root_.addEventListener('click', onClick);
        document.querySelectorAll('details.pvc-param-details').forEach(function (d) {
            d.addEventListener('toggle', function () { if (d.open) renderParamTables(root.PVC.getState()); });
        });
    }

    function onInput(e) {
        var t = e.target;
        var pid = t.getAttribute && t.getAttribute('data-pid');
        if (pid) {
            if (t.tagName === 'INPUT' && t.type === 'text' && e.type === 'change') return; // bereits per input übernommen
            var raw = t.type === 'checkbox' ? t.checked : t.value;
            if (t.type === 'number' && raw === '') return; // leeres Feld während der Eingabe ignorieren
            var res = root.PVC.updateValue(pid, raw);
            // Spiegel-Felder synchronisieren
            document.querySelectorAll('[data-pid="' + pid + '"]').forEach(function (o) {
                if (o === t) return;
                if (o.type === 'checkbox') o.checked = !!res.value; else o.value = res.value;
            });
            return;
        }
        var spid = t.getAttribute && t.getAttribute('data-src-pid');
        if (spid && e.type === 'change') {
            var box = t.closest('.pvc-source-edit');
            var source = box.querySelector('[data-src-field="source"]').value.trim();
            var asOf = box.querySelector('[data-src-field="asOf"]').value;
            root.PVC.updateSource(spid, source, asOf);
        }
    }

    function onClick(e) {
        var b = e.target.closest && e.target.closest('[data-action]');
        if (!b) return;
        var pid = b.getAttribute('data-pid');
        var action = b.getAttribute('data-action');
        var state = root.PVC.getState();
        if (action === 'override') {
            if (P.hasOverride(state, pid)) { root.PVC.resetParam(pid); return; }
            root.PVC.overrideParam(pid);
            var f = b.closest('.pvc-field');
            var inp = f && f.querySelector('[data-pid]');
            if (inp) { inp.disabled = false; inp.focus(); }
        } else if (action === 'reset') {
            root.PVC.resetParam(pid);
        } else if (action === 'info') {
            var field = b.closest('.pvc-field');
            var d = field.querySelector('.pvc-details');
            d.hidden = !d.hidden;
            if (!d.hidden) d.innerHTML = detailsHTML(state, P.def(pid));
        }
        if (root.PVCUI.onAction) root.PVCUI.onAction.forEach(function (fn) { fn(action, b, e); });
    }

    /* ------------------------------------------------------------------ */
    /* Ergebnisse                                                          */
    /* ------------------------------------------------------------------ */

    /** Wird nach jeder Neuberechnung aufgerufen; Module hängen sich über renderers an. */
    function render(state, results) {
        renderParamTables(state);
        root.PVCUI.renderers.forEach(function (fn) {
            try { fn(state, results); } catch (e) { console.error(e); }
        });
    }

    root.PVCUI = {
        init: init,
        renderInputs: renderInputs,
        refreshField: refreshField,
        refreshAll: refreshAll,
        render: render,
        renderers: [],
        afterRenderInputs: [],
        panelExtras: [],
        onAction: [],
        fieldHTML: fieldHTML,
        paramTableHTML: paramTableHTML,
        esc: esc, el: el, fmt: fmt, fmtEUR: fmtEUR
    };
    if (root.PVC && root.PVC.onUpdate) root.PVC.onUpdate(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);
