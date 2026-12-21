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
        var catId = P.categoryOf(state, p.id);
        var cat = P.CATEGORIES[catId];
        var uid = cssId(p.id) + (opts.mirror ? '-m' + (++fieldCounter) : '');
        var v = P.getValue(state, p.id);
        if (v === null || v === undefined) v = '';
        var locked = (P.isLocked(p.id) && !P.hasOverride(state, p.id)) || P.isReadonly(state, p.id);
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
                : ' type="' + (p.inputType || 'text') + '"' + (p.placeholder ? ' placeholder="' + esc(p.placeholder) + '"' : '');
            input = '<input id="' + uid + '" data-pid="' + p.id + '"' + attrs + ' value="' + esc(v) + '"' + (locked ? ' disabled' : '') + '>';
        }
        var actions = '';
        if (P.isLocked(p.id) && p.type !== 'fixed') {
            actions += '<button type="button" class="pvc-icon-btn pvc-lock" data-action="override" data-pid="' + p.id + '" title="Vorgabewert überschreiben">🔒</button>';
        }
        actions += '<button type="button" class="pvc-icon-btn pvc-reset" data-action="reset" data-pid="' + p.id + '" title="Vorgabewert wiederherstellen">↺</button>';
        actions += '<button type="button" class="pvc-icon-btn pvc-info-btn" data-action="info" data-pid="' + p.id + '" title="Hilfe, Quelle und Stand">ⓘ</button>';

        return '<div class="pvc-field cat-' + catId + (p.wide ? ' pvc-wide' : '') + (p.stufe === 'experte' ? ' pvc-experte' : '') + '" data-field="' + p.id + '" style="--cat-color:' + cat.color + '"' + (P.isRelevant(state, p.id) ? '' : ' hidden') + '>' +
            '<label for="' + uid + '"><span class="pvc-cat-dot" title="' + esc(P.categoryLabel(state, p.id)) + '"></span>' + esc(p.label) +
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
            c.classList.toggle('pvc-experte', groups.every(function (g) { return P.gruppeNurExperte(g.trim()); }));
        });
        document.querySelectorAll('[data-param-ids]').forEach(function (c) {
            var ids = c.getAttribute('data-param-ids').split(',').map(function (id) { return id.trim(); });
            c.innerHTML = ids.map(function (id) { return fieldHTML(state, P.def(id), { mirror: true }); }).join('');
            c.classList.toggle('pvc-experte', ids.every(P.istExperte));
        });
        // Überschriften und Erläuterungen reiner Expertenabschnitte (#32); die Einstufung kommt aus dem Parameter-Modell
        document.querySelectorAll('[data-abschnitt]').forEach(function (e) {
            e.classList.toggle('pvc-experte', e.getAttribute('data-abschnitt').split(',').every(function (g) { return P.gruppeNurExperte(g.trim()); }));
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
        var readonly = P.isReadonly(state, id);
        var locked = (P.isLocked(id) && !P.hasOverride(state, id)) || readonly;
        var v = P.getValue(state, id);
        if (v === null || v === undefined) v = '';
        var catId = P.categoryOf(state, id);
        var relevant = P.isRelevant(state, id);
        var err = p.type === 'number' && v !== '' ? P.validate(p, typeof v === 'number' ? v : P.parseValue(p, v)) : null;
        document.querySelectorAll('.pvc-field[data-field="' + id + '"]').forEach(function (f) {
            f.classList.toggle('is-overridden', status === 'ueberschrieben');
            f.classList.toggle('is-modified', status === 'geaendert');
            f.classList.toggle('is-locked', locked);
            f.classList.toggle('is-invalid', !!err);
            f.classList.toggle('is-readonly', readonly);
            if (!f.classList.contains('cat-' + catId)) {
                P.CATEGORY_ORDER.forEach(function (c) { f.classList.remove('cat-' + c); });
                f.classList.add('cat-' + catId);
                f.style.setProperty('--cat-color', P.CATEGORIES[catId].color);
            }
            var dot = f.querySelector('.pvc-cat-dot');
            if (dot) dot.title = P.categoryLabel(state, id);
            f.hidden = !relevant;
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
                var abg = p.abgeleitet && !err ? P.resolve(p.abgeleitet, state) : '';
                if (abg) parts.push('<b class="pvc-abgeleitet">' + esc(abg) + '</b>');
                if (p.type === 'number' && Math.abs(Number(v)) >= 10000) parts.push('<b>' + esc(P.displayValue(state, id)) + (p.unit ? ' ' + esc(p.unit) : '') + '</b>');
                if (status === 'ueberschrieben') parts.push('<span class="pvc-badge warn">überschrieben</span>');
                else if (status === 'geaendert') parts.push('<span class="pvc-badge">geändert</span>');
                parts.push(esc(src.source) + (src.asOf ? ' · Stand ' + esc(P.formatDate(src.asOf)) : ''));
                if (status !== 'vorgabe') {
                    parts.push('Vorgabe: ' + esc(P.formatDefault(state, id)) + (p.unit ? ' ' + esc(p.unit) : ''));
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
        var cat = P.CATEGORIES[P.categoryOf(state, p.id)];
        var src = P.getSource(state, p.id);
        var readonly = P.isReadonly(state, p.id);
        var editable = (!P.isLocked(p.id) || P.hasOverride(state, p.id)) && !readonly;
        var html = '<p><b>' + esc(P.categoryLabel(state, p.id)) + ':</b> ' + esc(cat.beschreibung) + '</p>';
        if (p.help) html += '<p>' + esc(p.help) + '</p>';
        if (editable && p.type !== 'fixed') {
            html += '<div class="pvc-source-edit">' +
                '<label>Quelle <input type="text" data-src-pid="' + p.id + '" data-src-field="source" value="' + esc(src.eigen ? src.source : '') + '" placeholder="' + esc(P.resolve(p.source, state) || 'z. B. Preisblatt VNB 2026') + '"></label>' +
                '<label>Stand <input type="date" data-src-pid="' + p.id + '" data-src-field="asOf" value="' + esc(/^\d{4}-\d{2}-\d{2}$/.test(src.asOf) && src.eigen ? src.asOf : '') + '"></label>' +
                '</div>';
        } else if (readonly) {
            html += '<p class="pvc-muted">' + esc(p.readonlyText || 'Regionaler Durchschnitt aus dem Netzentgelt-Katalog – zum Ändern „Eigene Werte vom VNB“ einschalten.') + '</p>';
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
        var list = P.byCategory('stellschraube').filter(function (p) { return !p.hidden && p.panel !== false && P.isRelevant(state, p.id); });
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
        // Abgeleitete Werte (z. B. nutzbare Kapazität) hängen auch an anderen Feldern
        P.PARAMS.forEach(function (p) { if (p.abgeleitet) refreshField(state, p.id); });
        zyklus++;
        root.PVCUI.renderers.forEach(function (fn) {
            try { fn(state, results); } catch (e) { console.error(e); }
        });
        veralteteDiagramme();
        tabellenEinfassen();
    }

    /**
     * Breite Tabellen bleiben in ihrem Kasten (#41): Jede Ergebnistabelle, die noch
     * nicht in einem Scroll-Rahmen steht, bekommt einen – bei schmalem Fenster wird
     * sie waagerecht verschiebbar statt über den Rand zu laufen.
     */
    function tabellenEinfassen() {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        var liste = document.querySelectorAll('.pvc-container table.comparison-table');
        for (var i = 0; i < liste.length; i++) {
            var t = liste[i], p = t.parentNode;
            if (!p || (p.classList && p.classList.contains('pvc-table-scroll'))) continue;
            var w = document.createElement('div');
            w.className = 'pvc-table-scroll';
            p.insertBefore(w, t);
            w.appendChild(t);
        }
    }

    /*
     * Sicherheitsnetz gegen veraltete Diagramme: Jedes Diagramm, das in einem
     * Durchlauf nicht neu gezeichnet wurde (z. B. weil Lastprofil oder Teilanlage
     * fehlen und der Renderer früh aussteigt), wird ausgegraut und als
     * „keine aktuellen Daten“ gekennzeichnet, statt still den alten Stand zu zeigen.
     */
    var zyklus = 0, pluginDa = false;
    function veralteteDiagramme() {
        var C = root.Chart;
        if (!C || !C.instances || typeof document === 'undefined') return;
        if (!pluginDa && C.register) {
            C.register({ id: 'pvcAktuell', afterUpdate: function (ch) { ch.$pvcZyklus = zyklus; } });
            pluginDa = true;
            Object.keys(C.instances).forEach(function (k) { C.instances[k].$pvcZyklus = zyklus; });   // vor dem Plugin entstanden
            return;
        }
        Object.keys(C.instances).forEach(function (k) {
            var ch = C.instances[k], box = ch.canvas && ch.canvas.closest && ch.canvas.closest('.pvc-chart-box');
            if (box) box.classList.toggle('pvc-veraltet', ch.$pvcZyklus !== zyklus);
        });
    }

    /* ------------------------------------------------------------------ */
    /* ⓘ-Erklärungen zu Begriffen (#37)                                     */
    /* ------------------------------------------------------------------ */

    /** ⓘ mit Formel, Vorzeichen und Beispiel aus den aktuellen Zahlen (PVCGlossar). */
    function info(id, w) {
        var Gl = root.PVCGlossar, e = Gl && Gl.erklaerung(id, w);
        if (!e) return '';
        return '<details class="pvc-info pvc-no-report"><summary title="Erklärung: ' + esc(e.begriff) + '" aria-label="Erklärung: ' + esc(e.begriff) + '">ⓘ</summary>' +
            '<div class="pvc-info-pop" role="note"><b>' + esc(e.begriff) + '</b><p class="pvc-formel">' + esc(e.formel) + '</p>' +
            '<p>' + esc(e.bedeutung) + '</p>' + (e.vorzeichen ? '<p>' + esc(e.vorzeichen) + '</p>' : '') +
            (e.beispiel ? '<p class="pvc-info-bsp"><b>Mit Ihren Zahlen:</b> ' + esc(e.beispiel) + '</p>' : '') + '</div></details>';
    }

    /** Glossar als Definitionsliste (Speicher-Tab, Report-Anhang). */
    function glossarHTML(gruppen) {
        var Gl = root.PVCGlossar;
        if (!Gl) return '';
        return '<dl class="pvc-glossar">' + Gl.glossar(gruppen).map(function (b) {
            return '<dt>' + esc(b.begriff) + '</dt><dd><span class="pvc-formel">' + esc(b.formel) + '</span> ' + esc(b.bedeutung) + (b.vorzeichen ? ' ' + esc(b.vorzeichen) : '') + '</dd>';
        }).join('') + '</dl>';
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        // Offene Erklärungen schließen, sobald woanders geklickt wird
        document.addEventListener('click', function (ev) {
            if (!document.querySelectorAll) return;
            document.querySelectorAll('details.pvc-info[open]').forEach(function (d) { if (!d.contains(ev.target)) d.open = false; });
        });
        // Erklärung am rechten Rand nach links aufklappen
        document.addEventListener('toggle', function (ev) {
            var d = ev.target;
            if (!d || !d.classList || !d.classList.contains('pvc-info') || !d.open) return;
            var pop = d.querySelector('.pvc-info-pop');
            if (!pop) return;
            pop.style.left = ''; pop.style.right = '';
            if (pop.getBoundingClientRect().right > (root.innerWidth || 1e9) - 8) { pop.style.left = 'auto'; pop.style.right = '0'; }
        }, true);
    }

    root.PVCUI = {
        info: info,
        glossarHTML: glossarHTML,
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

/* ====================================================================== */
/* Tab 1 – Liegenschaft (#5)                                               */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, M = root.PVCMath;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }

    function renderKennzahlen(state, results) {
        var box = U.el('pvc-lg-kpis');
        if (!box || !results.liegenschaft) return;
        var k = results.liegenschaft;
        var v = P.getValues(state);
        var G = M.GRENZE_BENUTZUNGSDAUER_H;
        var ueber = k.tarif === 'ab';
        var nz = results.netz, w = { netzbezugKWh: k.verbrauchKWh, hoechstleistungKW: k.peakKW, grenzwerte: nz && nz.grenzwerte, tarif: nz && nz.tarif };
        box.innerHTML =
            kpi('Benutzungsdauer', fmt(k.benutzungsdauerH), 'h/a', ueber ? 'ab 2.500 h: hoher Leistungs-, niedriger Arbeitspreis' : 'unter 2.500 h: hoher Arbeits-, niedriger Leistungspreis', ueber ? 'warn' : 'good', U.info('benutzungsdauer', w)) +
            kpi('Abstand zur 2.500-h-Grenze', (k.abstandGrenzeH >= 0 ? '+' : '') + fmt(k.abstandGrenzeH), 'h',
                ueber ? 'Netzbezug bis zur Grenze: ' + fmt(k.abstandEnergieKWh) + ' kWh/a' : 'Grenze bereits unterschritten') +
            kpi('Grenzleistung P*', fmt(k.grenzleistungKW), 'kW', 'Netzbezug ÷ 2.500 h – bei Spitze ≤ P* gilt h ≥ 2.500 h', '', U.info('grenzleistung', w)) +
            kpi('Mittlere Last', fmt(k.mittlereLastKW), 'kW', 'Jahresverbrauch ÷ 8.760 h') +
            kpi('Lastfaktor', fmt(k.lastfaktor * 100, 1), '%', 'mittlere Last ÷ Höchstleistung') +
            kpi('Spread Peak – Grundlast', fmt(k.spreadKW), 'kW', 'Peak = ' + (isFinite(k.spreadFaktor) ? fmt(k.spreadFaktor, 1).replace(/^/, '') + '-fache Grundlast' : '–')) +
            kpi('Grundlastanteil am Verbrauch', fmt(k.grundlastAnteilEnergie * 100, 0), '%', 'Grundlast × 8.760 h ÷ Jahresverbrauch');

        var nar = U.el('pvc-lg-narrativ');
        if (nar) {
            var name = v.lg_name ? '„' + esc(v.lg_name) + '“' : 'Die Liegenschaft';
            var t = name + ' bezieht ' + fmt(v.lg_verbrauch) + ' kWh/a bei einer Jahreshöchstleistung von ' + fmt(v.lg_peak) +
                ' kW über einen eigenen Mittelspannungsanschluss. Daraus ergibt sich eine Benutzungsdauer von <b>' + fmt(k.benutzungsdauerH) + ' h/a</b>. ';
            if (ueber) {
                t += 'Sie liegt damit <b>oberhalb der 2.500-h-Grenze</b> des Jahresleistungspreissystems (Tarif mit hohem Leistungs- und niedrigem Arbeitspreis). ' +
                    'Sinkt der Netzbezug – etwa durch PV-Eigenverbrauch – um rund ' + fmt(k.abstandEnergieKWh) + ' kWh/a auf ' + fmt(k.netzbezugAnGrenzeKWh) +
                    ' kWh/a, wird die Grenze erreicht. ';
            } else {
                t += 'Sie liegt <b>unterhalb der 2.500-h-Grenze</b> (Tarif mit hohem Arbeits- und niedrigem Leistungspreis). ';
            }
            t += 'An der Grenze sind beide Tarife etwa gleich teuer: Die Netzentgelt-Kurve hat dort einen <b>Knick, keinen Sprung</b> – es ändert sich vor allem der Wert jeder weiteren eingesparten kWh bzw. kW.';
            nar.innerHTML = t;
        }
    }

    /** Index der ersten Stunde des ersten Montags ab Tag `abTag`. */
    function wochenStart(tage, abTag) {
        for (var d = abTag; d < tage.length - 7; d++) if (tage[d].wochentag === 1) return d;
        return abTag;
    }

    function renderWoche(state, results) {
        var canvas = U.el('pvc-lg-woche-chart');
        var prof = results.lastprofil;
        var hint = U.el('pvc-lg-profil-hinweis');
        if (hint) {
            var html = '';
            if (prof && prof.quelle === 'synthetisch') {
                html += '<div class="pvc-note warn">Ohne echten ¼-h-Lastgang sind Eigenverbrauch und Peak Shaving nur <b>grobe Schätzungen</b>. ' +
                    'Das synthetische Profil trifft Jahresverbrauch, Höchstleistung und Grundlast, die zeitliche Verteilung ist aber angenommen. ' +
                    'Für belastbare Ergebnisse den RLM-Lastgang importieren.</div>';
            }
            if (prof && prof.hinweise && prof.hinweise.length) html += '<div class="pvc-note danger">' + prof.hinweise.map(esc).join('<br>') + '</div>';
            hint.innerHTML = html;
        }
        if (!canvas || !root.Chart || !prof || !prof.ok) return;
        var spH = Math.round(1 / prof.schrittH);           // Werte je Stunde
        var tage = prof.tage || M.kalender(Number(P.getValue(state, 'preisjahr')));
        var w = wochenStart(tage, 14), s = wochenStart(tage, 189);
        var labels = [], winter = [], sommer = [];
        var wt = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
        for (var i = 0; i < 7 * 24; i++) {
            var d = Math.floor(i / 24), h = i % 24;
            labels.push(wt[(d + 1) % 7] + ' ' + (h < 10 ? '0' : '') + h + ':00');
            var mw = 0, ms = 0;
            for (var q = 0; q < spH; q++) { mw += prof.werte[(w * 24 + i) * spH + q]; ms += prof.werte[(s * 24 + i) * spH + q]; }
            winter.push(mw / spH); sommer.push(ms / spH);
        }
        var cap = U.el('pvc-lg-woche-caption');
        if (cap) cap.textContent = 'Stundenmittel einer Winterwoche (ab ' + P.formatDate(tage[w].iso) + ') und einer Sommerwoche (ab ' + P.formatDate(tage[s].iso) + '), Quelle: ' +
            (prof.quelle === 'synthetisch' ? 'synthetisches Profil „' + M.PROFILTYPEN[prof.profiltyp].label + '“' : 'importierter Lastgang') + '. Zeitbasis MEZ ohne Sommerzeit.';
        var data = {
            labels: labels,
            datasets: [
                { label: 'Winterwoche', data: winter, borderColor: '#38bdf8', backgroundColor: 'rgba(56,189,248,0.15)', borderWidth: 1.5, pointRadius: 0, fill: false, tension: 0.2 },
                { label: 'Sommerwoche', data: sommer, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.15)', borderWidth: 1.5, pointRadius: 0, fill: false, tension: 0.2 }
            ]
        };
        if (charts.woche) { charts.woche.data = data; charts.woche.update('none'); return; }
        charts.woche = new root.Chart(canvas.getContext('2d'), {
            type: 'line', data: data,
            options: U.chartOptions({ yTitle: 'Leistung [kW]', xTicks: 7 })
        });
    }

    /**
     * Tooltip-Zeile einer Datenreihe (#37): Einheit und Nachkommastellen je Datenreihe
     * (dataset.einheit / dataset.nachkomma), sonst die des Diagramms, sonst „kW“.
     */
    U.tooltipText = function (ds, y, o) {
        o = o || {};
        var e = ds.einheit !== undefined ? ds.einheit : (o.unit !== undefined ? o.unit : 'kW');
        var d = ds.nachkomma !== undefined ? ds.nachkomma : (o.decimals || 0);
        return ds.label + ': ' + fmt(y, d) + (e ? ' ' + e : '');
    };

    /** Gemeinsame Diagrammoptionen (dunkles Thema, de-DE). */
    U.chartOptions = function (o) {
        o = o || {};
        // Farben als Funktionen, damit die Report-Ansicht (weißer Hintergrund) lesbar bleibt
        var rep = function () { return document.body.classList.contains('report-mode'); };
        var tick = { color: function () { return rep() ? '#222' : 'rgba(255,255,255,0.75)'; } };
        var grid = { color: function () { return rep() ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.08)'; } };
        return {
            responsive: true, maintainAspectRatio: false, animation: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { color: tick.color } },
                tooltip: { callbacks: { label: function (c) { return U.tooltipText(c.dataset, c.parsed.y, o); } } }
            },
            scales: {
                x: Object.assign({ ticks: Object.assign({ maxTicksLimit: o.xTicks || 12, autoSkip: true, maxRotation: 0 }, tick), grid: { display: false } },
                    o.xTitle ? { title: { display: true, text: o.xTitle, color: tick.color } } : {}),
                y: { ticks: Object.assign({ callback: function (v) { return fmt(v); } }, tick), grid: grid, beginAtZero: true,
                    title: { display: !!o.yTitle, text: o.yTitle || '', color: tick.color } }
            }
        };
    };

    U.renderers.push(renderKennzahlen, renderWoche);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 1 – gemessener Lastgang (#6)                                         */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, L = root.PVCLastgang;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var lastHeatKey = null;

    function bindImport() {
        var inp = U.el('pvc-lg-file');
        if (!inp || inp._bound) return;
        inp._bound = true;
        inp.addEventListener('change', function () {
            var f = inp.files && inp.files[0];
            if (!f) return;
            var opt = { unit: U.el('pvc-lg-opt-unit').value, stamp: U.el('pvc-lg-opt-stamp').value, zone: U.el('pvc-lg-opt-zone').value };
            root.PVC.importLastgang(f, opt).catch(function () {}).then(function () { inp.value = ''; });
        });
    }

    /** Künftiger Lastgang aus „Zukünftiger Strombedarf“ (#61): Herkunft, Stand, Status. */
    function sbHTML(state, results) {
        var m = state.lastgangSB;
        if (!m) return '';
        var aktiv = results.lastprofil && results.lastprofil.herkunft === 'sb';
        var da = !!root.PVC.context.lastgangSB;
        var st = aktiv ? results.lastprofilStat : null;
        var vb = (m.verbraucher || []).map(function (x) { return esc(x.name) + ' (ab ' + x.startjahr + ')'; }).join(', ');
        var html = '<div class="pvc-note' + (aktiv ? '' : ' muted') + '"><b>Künftiger Lastgang aus „Zukünftiger Strombedarf“</b> – Bezugsjahr ' + esc(m.bezugsjahr) + ', Szenario ' + esc(m.szenarioLabel || m.szenario) +
            ', übergeben am ' + esc(new Date(m.uebergebenAm).toLocaleString('de-DE')) + '. ' +
            fmt(st ? st.energieKWh : m.energieKWh) + ' kWh/a, Höchstleistung ' + fmt(st ? st.peakKW : m.peakKW, 1) + ' kW' + (aktiv && results.lastprofil.skaliert ? ' (skaliert)' : '') + '. ' +
            'Basis: ' + esc(m.basisLabel || '–') + (vb ? '; neue Verbraucher: ' + vb : '; keine neuen Verbraucher') + '. ' +
            (aktiv ? '<b>Es wird mit diesem Lastgang gerechnet.</b>' : 'Zum Rechnen oben unter „Rechnen mit“ auswählen.') + '</div>';
        if (!da) html += '<div class="pvc-note danger">Die Werte des künftigen Lastgangs sind in diesem Browser nicht gespeichert – bitte in „Zukünftiger Strombedarf“ erneut übergeben.</div>';
        if (aktiv) (results.lastprofil.hinweise || []).forEach(function (h) { html += '<div class="pvc-note warn">' + esc(h) + '</div>'; });
        html += '<div class="pvc-btn-row"><a class="btn-secondary" href="strombedarf.html">⚡ Zukünftiger Strombedarf öffnen</a>' +
            '<button type="button" class="btn-secondary" onclick="PVC.deleteLastgangSB()">🗑 Künftigen Lastgang löschen</button></div>';
        return html;
    }

    function infoHTML(state, results) {
        return sbHTML(state, results) + infoMessungHTML(state, results);
    }

    function infoMessungHTML(state, results) {
        var lg = state.lastgang;
        if (!lg) {
            return '<div class="pvc-note">Noch kein Lastgang importiert. Erwartet wird ein Jahr mit 35.040 Viertelstundenwerten (Zeitstempel + kW oder kWh je ¼ h); ' +
                'Trennzeichen, Dezimalkomma, Zeitumstellung, Lücken und Duplikate werden automatisch erkannt.</div>';
        }
        var aktiv = results.lastprofil && results.lastprofil.quelle === 'lastgang' && results.lastprofil.herkunft !== 'sb';
        var st = aktiv ? results.lastprofilStat : null;
        var i = lg.info || {};
        var html = '<div class="pvc-kpis">' +
            kpi('Datei', esc(lg.name), '', 'eingelesen ' + esc(new Date(lg.importedAt).toLocaleString('de-DE')) + ' · Jahr ' + lg.jahr) +
            kpi('Messwerte', fmt(i.messwerte), '', 'Raster ' + i.rasterMin + ' min · ' + esc(i.einheit) + ' · Abdeckung ' + fmt((i.abdeckung || 0) * 100, 1) + ' %') +
            kpi('Jahresverbrauch', fmt(st ? st.energieKWh : lg.stats.energieKWh), 'kWh/a', aktiv && results.lastprofil.skaliert ? 'skaliert' : 'gemessen') +
            kpi('Höchstleistung', fmt(st ? st.peakKW : lg.stats.peakKW, 1), 'kW', st ? esc(L.formatSlot(results.lastprofil.jahr, st.peakIndex)) + ' (MEZ)' : esc(lg.stats.peakZeit)) +
            kpi('Grundlast (5-%-Quantil)', fmt(st ? st.grundlast5KW : lg.stats.grundlastKW, 1), 'kW', 'Minimum ' + fmt(st ? st.minKW : lg.stats.minKW, 1) + ' kW') +
            kpi('Benutzungsdauer', fmt(st ? st.benutzungsdauerH : lg.stats.benutzungsdauerH), 'h/a', 'Verbrauch ÷ höchste ¼ h') +
            '</div>';
        html += '<p class="pvc-muted">Erkannt: Zeitspalte „' + esc(i.spalten && i.spalten.zeit) + '“, Wertspalte „' + esc(i.spalten && i.spalten.wert) + '“, Zeitstempel = ' +
            (i.stempel === 'end' ? 'Intervallende' : 'Intervallbeginn') + ', ' + esc(i.zoneText) + '. Alle Zeiten in MEZ ohne Sommerzeit.</p>';
        if (lg.hinweise && lg.hinweise.length) {
            html += '<div class="pvc-note warn"><b>Hinweise zur Datenaufbereitung</b><ul class="pvc-hinweise">' +
                lg.hinweise.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') + '</ul></div>';
        }
        if (!root.PVC.context.lastgang) {
            html += '<div class="pvc-note danger">Die Messwerte sind in diesem Browser nicht (mehr) gespeichert – bitte die Datei erneut einlesen. Bis dahin wird mit dem synthetischen Profil gerechnet.</div>';
        }
        html += '<div class="pvc-btn-row">' +
            '<button type="button" class="btn-secondary" onclick="PVC.applyLastgangKennzahlen()" title="Jahresverbrauch, Höchstleistung und Grundlast des (skalierten) Lastgangs in die Felder oben übernehmen">⤴ Kennzahlen in Stammdaten übernehmen</button>' +
            '<button type="button" class="btn-secondary" onclick="PVC.deleteLastgang()">🗑 Lastgang löschen</button></div>';
        return html;
    }

    function kpi(label, value, unit, sub) {
        return '<div class="pvc-kpi"><div class="k-label">' + esc(label) + '</div><div class="k-value" style="font-size:1.1rem">' + value +
            (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' + (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }

    /* Farbskala (plasma-ähnlich) */
    var STOPS = [[13, 8, 135], [126, 3, 168], [204, 71, 120], [248, 149, 64], [240, 249, 33]];
    function farbe(t) {
        t = Math.max(0, Math.min(1, t)) * (STOPS.length - 1);
        var i = Math.min(STOPS.length - 2, Math.floor(t)), f = t - i, a = STOPS[i], b = STOPS[i + 1];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }

    function drawHeatmap(canvas, werte, jahr) {
        var ctx = canvas.getContext('2d');
        var W = canvas.width, H = canvas.height, ml = 44, mb = 24, mt = 6, mr = 110;
        var pw = W - ml - mr, ph = H - mb - mt;
        var rep = document.body.classList.contains('report-mode');
        ctx.clearRect(0, 0, W, H);
        var min = Infinity, max = -Infinity;
        for (var i = 0; i < werte.length; i++) { if (werte[i] < min) min = werte[i]; if (werte[i] > max) max = werte[i]; }
        var img = ctx.createImageData(365, 96);
        for (var d = 0; d < 365; d++) {
            for (var q = 0; q < 96; q++) {
                var c = farbe((werte[d * 96 + q] - min) / ((max - min) || 1));
                var o = (q * 365 + d) * 4;
                img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
            }
        }
        var tmp = document.createElement('canvas'); tmp.width = 365; tmp.height = 96;
        tmp.getContext('2d').putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, ml, mt, pw, ph);
        ctx.fillStyle = rep ? '#222' : 'rgba(255,255,255,0.8)';
        ctx.font = '12px Inter, sans-serif';
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        for (var h = 0; h <= 24; h += 6) ctx.fillText((h < 10 ? '0' : '') + h + ':00', ml - 6, mt + ph * h / 24);
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        var mon = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
        var tageBis = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
        for (var m = 0; m < 12; m++) ctx.fillText(mon[m], ml + pw * (tageBis[m] + 15) / 365, mt + ph + 6);
        // Farblegende rechts
        var lx = W - mr + 10, lw = 14;
        for (var y = 0; y < ph; y++) {
            var cc = farbe(1 - y / ph);
            ctx.fillStyle = 'rgb(' + cc[0] + ',' + cc[1] + ',' + cc[2] + ')';
            ctx.fillRect(lx, mt + y, lw, 1);
        }
        ctx.fillStyle = rep ? '#222' : 'rgba(255,255,255,0.8)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top'; ctx.fillText(fmt(max) + ' kW', lx + lw + 6, mt);
        ctx.textBaseline = 'bottom'; ctx.fillText(fmt(min) + ' kW', lx + lw + 6, mt + ph);
    }

    function render(state, results) {
        bindImport();
        var info = U.el('pvc-lg-info');
        if (info) info.innerHTML = infoHTML(state, results);
        var detail = U.el('pvc-lg-detail');
        var aktiv = results.lastprofil && results.lastprofil.quelle === 'lastgang' && results.lastprofil.herkunft !== 'sb';
        var vorhanden = !!(state.lastgang && root.PVC.context.lastgang);
        if (detail) detail.hidden = !state.lastgang;
        if (!vorhanden) return;
        var lg = root.PVC.context.lastgang;
        var werte = aktiv ? results.lastprofil.werte : lg.werte;

        // Dauerlinie
        var canvas = U.el('pvc-lg-dauer-chart');
        if (canvas && root.Chart) {
            var dl = L.dauerlinie(werte, 400).map(function (p) { return { x: p.h, y: p.kw }; });
            var ds = [{ label: aktiv && results.lastprofil.skaliert ? 'Lastgang (skaliert)' : 'Lastgang', data: dl, borderColor: '#38bdf8', backgroundColor: 'rgba(56,189,248,0.15)', fill: true, pointRadius: 0, borderWidth: 1.5 }];
            if (aktiv && results.lastprofil.skaliert) {
                ds.push({ label: 'Lastgang (gemessen)', data: L.dauerlinie(lg.werte, 400).map(function (p) { return { x: p.h, y: p.kw }; }), borderColor: '#94a3b8', borderDash: [4, 4], pointRadius: 0, borderWidth: 1, fill: false });
            }
            var opts = U.chartOptions({ yTitle: 'Leistung [kW]', xTitle: 'Stunden im Jahr [h]' });
            opts.scales.x.type = 'linear'; opts.scales.x.min = 0; opts.scales.x.max = 8760;
            opts.scales.x.ticks.callback = function (v) { return fmt(v); };
            opts.plugins.tooltip.callbacks.title = function (c) { return fmt(c[0].parsed.x) + ' h'; };
            if (charts.dauer) { charts.dauer.data.datasets = ds; charts.dauer.options = opts; charts.dauer.update('none'); }
            else charts.dauer = new root.Chart(canvas.getContext('2d'), { type: 'line', data: { datasets: ds }, options: opts });
        }

        // Top-10
        var top = U.el('pvc-lg-top10');
        if (top) {
            var list = L.topSpitzen(werte, lg.jahr, 10);
            top.innerHTML = '<table class="comparison-table pvc-top10"><thead><tr><th>#</th><th>Zeitpunkt (MEZ)</th><th>Leistung</th></tr></thead><tbody>' +
                list.map(function (t, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(t.zeit) + '</td><td>' + fmt(t.kw, 1) + ' kW</td></tr>'; }).join('') +
                '</tbody></table><p class="pvc-chart-caption">Höchste Viertelstunde je Tag. Bereits eine einzige ¼ h setzt die abrechnungsrelevante Jahresspitze.</p>';
        }

        // Heatmap (nur bei Änderung neu zeichnen)
        var hm = U.el('pvc-lg-heatmap');
        var key = [lg.id, aktiv, P.getValue(state, 'lg_lastgang_faktor'), P.getValue(state, 'lg_lastgang_zusatz'), document.body.classList.contains('report-mode')].join('|');
        if (hm && key !== lastHeatKey) { drawHeatmap(hm, werte, lg.jahr); lastHeatKey = key; }
    }

    U.renderers.push(render);
    U.drawHeatmap = drawHeatmap;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 2 – Standort & Netz: Regelzone und Netzentgelt-Katalog (#8, #9)      */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, N = root.PVCNetz;
    var fmt = U.fmt, esc = U.esc;

    var HINWEIS_DURCHSCHNITT = 'Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.';

    function regionalwerte(state) {
        return N ? N.regionalwerte(P.getValue(state, 'preisjahr'), P.getValue(state, 'netz_regelzone')) : null;
    }

    /** Schematische Kachelkarte: Länder nach überwiegender Regelzone. */
    function karteSVG(zone) {
        var w = 62, h = 44, g = 6, ox = 4, oy = 4;
        var rep = document.body.classList.contains('report-mode');
        var html = '<svg viewBox="0 0 ' + (ox * 2 + 4 * w + 3 * g) + ' ' + (oy * 2 + 5 * h + 4 * g) + '" role="img">' +
            '<title>Schematische Zuordnung der Länder zur überwiegenden Regelzone</title>' +
            '<defs><pattern id="pvc-teil" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
            '<rect width="3" height="6" fill="' + N.ZONEN_FARBEN.amprion + '" opacity="0.55"></rect></pattern></defs>';
        N.LAENDER.forEach(function (l) {
            var x = ox + l.x * (w + g), y = oy + l.y * (h + g);
            var aktiv = l.zone === zone || l.teil === zone;
            var farbe = N.ZONEN_FARBEN[l.zone];
            html += '<g class="pvc-tile' + (aktiv ? ' aktiv' : '') + '" data-zone="' + l.zone + '" tabindex="0">' +
                '<title>' + esc(l.name) + ': überwiegend ' + esc(N.zoneLabel(l.zone)) + (l.teil ? ', teilweise ' + esc(N.zoneLabel(l.teil)) : '') + '</title>' +
                '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="6" fill="' + farbe + '" fill-opacity="' + (l.zone === zone ? 0.85 : 0.22) + '"' +
                ' stroke="' + (aktiv ? (rep ? '#000' : '#fff') : farbe) + '" stroke-width="' + (aktiv ? 2 : 1) + '"></rect>' +
                (l.teil ? '<rect x="' + (x + w - 16) + '" y="' + (y + 4) + '" width="12" height="12" rx="2" fill="url(#pvc-teil)" stroke="' + N.ZONEN_FARBEN[l.teil] + '"></rect>' : '') +
                '<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 5) + '" text-anchor="middle">' + l.k + '</text></g>';
        });
        html += '</svg>';
        var legende = '<div class="pvc-legend">' + N.REGELZONEN.map(function (r) {
            return '<span class="pvc-legend-item' + (r.id === zone ? ' aktiv' : '') + '" style="--cat-color:' + N.ZONEN_FARBEN[r.id] + '"><span class="pvc-cat-dot"></span>' + esc(r.label) + '</span>';
        }).join('') + '</div>';
        return html + legende + '<figcaption class="pvc-chart-caption">Schematisch: Länder nach überwiegender Regelzone; ' +
            'Ecke schraffiert = teilweise Amprion. Die Grenzen der Regelzonen folgen nicht den Landesgrenzen. Klick auf ein Land wählt dessen Regelzone.</figcaption>';
    }

    function zahl(x, d) { return fmt(x, d).replace(/^-?$/, '–'); }

    function katalogHTML(d) {
        if (!d) return '<div class="pvc-note danger">Der Netzentgelt-Katalog konnte nicht geladen werden (data/netzentgelte). Bitte eigene VNB-Werte eintragen.</div>';
        var statusText = { endgueltig: 'endgültig', vorlaeufig: 'vorläufig', vorjahr: 'Wert ' + (d.jahr - 1) };
        var html = '<table class="comparison-table pvc-netz-table"><thead><tr>' +
            '<th rowspan="2">Verteilnetzbetreiber</th><th colspan="2">unter 2.500 h</th><th colspan="2">ab 2.500 h</th><th rowspan="2">Status</th><th rowspan="2">Stand</th><th rowspan="2">Quelle</th></tr>' +
            '<tr><th>AP [ct/kWh]</th><th>LP [€/(kW·a)]</th><th>AP [ct/kWh]</th><th>LP [€/(kW·a)]</th></tr></thead><tbody>';
        d.eintraege.forEach(function (e) {
            html += '<tr' + (e.status === 'vorjahr' ? ' class="pvc-vorjahr"' : '') + '><td>' + esc(e.vnb) + (e.sekundaerquelle ? ' <span class="pvc-badge" title="Werte aus Sekundärquelle, mit Original-Preisblatt abgleichen">Sekundärquelle</span>' : '') + '</td>' +
                '<td class="num">' + zahl(e.unter.ap, 2) + '</td><td class="num">' + zahl(e.unter.lp, 2) + '</td>' +
                '<td class="num">' + zahl(e.ab.ap, 2) + '</td><td class="num">' + zahl(e.ab.lp, 2) + '</td>' +
                '<td>' + esc(statusText[e.status] || e.status) + '</td><td>' + esc(P.formatDate(e.stand)) + '</td>' +
                '<td class="pvc-src">' + (e.url ? '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(e.quelle) + '</a>' : esc(e.quelle)) +
                (e.hinweis ? '<br><span class="pvc-muted">' + esc(e.hinweis) + '</span>' : '') + '</td></tr>';
        });
        var b = d.bandbreite;
        html += '<tr class="pvc-sum-row"><td>Ø ungewichtet (n = ' + d.n + ')</td>' +
            '<td class="num">' + zahl(d.unter.ap, 3) + '</td><td class="num">' + zahl(d.unter.lp, 2) + '</td>' +
            '<td class="num">' + zahl(d.ab.ap, 3) + '</td><td class="num">' + zahl(d.ab.lp, 2) + '</td><td colspan="3">Vorgabewerte der Regelzone ' + esc(d.zoneLabel) + '</td></tr>' +
            '<tr class="pvc-range-row"><td>Bandbreite (min–max)</td>' +
            '<td class="num">' + zahl(b.unter.ap[0], 2) + '–' + zahl(b.unter.ap[1], 2) + '</td><td class="num">' + zahl(b.unter.lp[0], 2) + '–' + zahl(b.unter.lp[1], 2) + '</td>' +
            '<td class="num">' + zahl(b.ab.ap[0], 2) + '–' + zahl(b.ab.ap[1], 2) + '</td><td class="num">' + zahl(b.ab.lp[0], 2) + '–' + zahl(b.ab.lp[1], 2) + '</td>' +
            '<td colspan="3">speist später das Worst-/Best-Szenario</td></tr></tbody></table>';
        html += '<p class="pvc-chart-caption">' + esc(d.methode) + ' Messstellenbetrieb: bundesweiter Durchschnitt aus ' + d.msbN + ' Preisblättern (' +
            fmt(d.msbBandbreite[0], 2) + '–' + fmt(d.msbBandbreite[1], 2) + ' €/a). Alle Preise netto.</p>';
        return html;
    }

    /** Hinweisblock: Durchschnitt oder VNB-Werte (erscheint auch im Report). */
    function hinweisHTML(state, d) {
        var vnb = !!P.getValue(state, 'netz_vnb_werte');
        if (vnb) {
            var q = P.getValue(state, 'netz_vnb_quelle'), st = P.getValue(state, 'netz_vnb_stand');
            var name = P.getValue(state, 'netz_vnb');
            return '<div class="pvc-note"><b>Netzentgelte aus dem VNB-Preisblatt</b>' + (name ? ' (' + esc(name) + ')' : '') + ': ' +
                (q ? esc(q) : '<i>Quelle noch nicht eingetragen</i>') + (st ? ', Stand ' + esc(P.formatDate(st)) : '') + '. Kategorie: standortgegeben (VNB-Preisblatt).</div>';
        }
        var html = '<div class="pvc-note warn pvc-netz-durchschnitt"><b>' + esc(HINWEIS_DURCHSCHNITT) + '</b>';
        if (d) {
            html += '<br>Regelzone ' + esc(d.zoneLabel) + ', Preisjahr ' + d.jahr + (d.status === 'vorlaeufig' ? ' (vorläufige Preisblätter)' : '') +
                ': ungewichteter Mittelwert von ' + d.n + ' Verteilnetzbetreiber' + (d.n === 1 ? '' : 'n') + ' (' + esc(d.stichprobe.join(', ')) + ').';
            if (d.vorjahr.length) html += ' Für ' + esc(d.vorjahr.join(', ')) + ' sind die Preisblätter ' + d.jahr + ' noch nicht erfasst – es gehen die Werte ' + (d.jahr - 1) + ' ein.';
            if (d.fortgeschrieben) html += ' Für ' + d.jahr + ' liegt kein Katalog vor; Werte ' + d.katalogJahr + ' fortgeschrieben.';
            if (d.n < 2) html += ' Die Stichprobe ist klein – die Abweichung zum tatsächlichen VNB kann erheblich sein.';
        }
        return html + '</div>';
    }

    function render(state) {
        var d = regionalwerte(state);
        var zone = P.getValue(state, 'netz_regelzone');
        var karte = U.el('pvc-netz-karte');
        var key = zone + '|' + document.body.classList.contains('report-mode');
        if (karte && karte._key !== key) { karte.innerHTML = karteSVG(zone); karte._key = key; }
        var h = U.el('pvc-netz-hinweis');
        if (h) h.innerHTML = hinweisHTML(state, d);
        var k = U.el('pvc-netz-katalog');
        if (k) k.innerHTML = katalogHTML(d);
        var rep = U.el('pvc-report-netz');
        if (rep) rep.innerHTML = hinweisHTML(state, d);
    }

    function onClick(e) {
        var t = e.target.closest && e.target.closest('#pvc-netz-karte [data-zone]');
        if (!t) return;
        root.PVC.updateValue('netz_regelzone', t.getAttribute('data-zone'));
        document.querySelectorAll('[data-pid="netz_regelzone"]').forEach(function (s) { s.value = t.getAttribute('data-zone'); });
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('click', onClick);
        document.addEventListener('keydown', function (e) { if (e.key === 'Enter') onClick(e); });
    }

    U.HINWEIS_DURCHSCHNITT = HINWEIS_DURCHSCHNITT;
    U.netzHinweisHTML = hinweisHTML;
    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 2 – Netzkosten heute, Grenzwerte, Kostenkurve (#10)                  */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, N = root.PVCNetz;
    var fmt = U.fmt, esc = U.esc;
    var chart = null;

    function eur(x) { return fmt(x, 0) + ' €'; }

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }

    function kostenTabelle(k, uml) {
        var ne = k.netzentgelt, ul = k.umlagen;
        var E = ne.netzbezugKWh;
        var zeilen = [
            ['Netzentgelt – Arbeitspreis', fmt(E) + ' kWh × ' + fmt(ne.ap, 3) + ' ct/kWh', ne.arbeitEUR],
            ['Netzentgelt – Leistungspreis', fmt(ne.hoechstleistungKW, 1) + ' kW × ' + fmt(ne.lp, 2) + ' €/(kW·a)', ne.leistungEUR],
            ['Stromsteuer', fmt(uml.stromsteuer, 3) + ' ct/kWh', ul.positionen.stromsteuer],
            ['KWKG-Umlage', fmt(uml.kwkg, 3) + ' ct/kWh', ul.positionen.kwkg],
            ['Offshore-Netzumlage', fmt(uml.offshore, 3) + ' ct/kWh', ul.positionen.offshore],
            ['Aufschlag bes. Netznutzung – Kat. A', fmt(ul.mengeA) + ' kWh × ' + fmt(uml.aufschlagA, 3) + ' ct/kWh', ul.positionen.aufschlagA],
            ['Aufschlag bes. Netznutzung – Kat. B', fmt(ul.mengeB) + ' kWh × ' + fmt(uml.aufschlagB, 3) + ' ct/kWh', ul.positionen.aufschlagB],
            ['Konzessionsabgabe (Sondervertrag)', fmt(uml.konzession, 3) + ' ct/kWh', ul.positionen.konzession],
            ['Messstellenbetrieb', 'je Jahr', k.msbEUR]
        ];
        return '<table class="comparison-table pvc-netz-table"><thead><tr><th>Bestandteil</th><th>Berechnung</th><th>€/a</th><th>ct/kWh</th></tr></thead><tbody>' +
            zeilen.map(function (z) {
                return '<tr><td>' + esc(z[0]) + '</td><td>' + esc(z[1]) + '</td><td class="num">' + eur(z[2]) + '</td><td class="num">' + (E > 0 ? fmt(z[2] / E * 100, 2) : '–') + '</td></tr>';
            }).join('') +
            '<tr class="pvc-sum-row"><td colspan="2">Summe netzbezugsabhängige Kosten (netto, ohne Energiebeschaffung)</td><td class="num">' + eur(k.summeEUR) +
            '</td><td class="num">' + (E > 0 ? fmt(k.summeEUR / E * 100, 2) : '–') + '</td></tr></tbody></table>';
    }

    function vz(x, d) { return (x > 0 ? '+' : x < 0 ? '−' : '') + fmt(Math.abs(x), d || 0); }

    /** 2.500-h-Grenze je Variante (#23): Benutzungsdauer, Tarif, Abstand, Wert der nächsten kW/kWh. */
    function variantenGrenzeHTML(nz) {
        var vs = nz && nz.varianten;
        if (!vs || !vs.length) return '';
        var G = nz.tarif.grenzeH || 2500;
        // Beispiele der ⓘ-Erklärungen aus der letzten Spalte (geplanter Zustand)
        var xl = vs[vs.length - 1];
        var w = { netzbezugKWh: xl.netzbezugKWh, hoechstleistungKW: xl.hoechstleistungKW, grenzwerte: xl.grenzwerte, tarif: nz.tarif, titel: vs.length > 1 ? xl.titel : '' };
        var zeilen = [
            ['Netzbezug [kWh/a]', function (x) { return fmt(x.netzbezugKWh); }],
            ['Jahreshöchstleistung [kW]', function (x) { return fmt(x.hoechstleistungKW, 1); }],
            ['Benutzungsdauer [h/a]', function (x) { return '<b>' + fmt(x.grenzwerte.benutzungsdauerH) + '</b>'; }, 'benutzungsdauer'],
            ['Angewandter Tarif', function (x) { var t = nz.tarif[x.grenzwerte.stufe]; return (x.grenzwerte.stufe === 'ab' ? 'ab' : 'unter') + ' 2.500 h<br><small>' + fmt(t.ap, 2) + ' ct/kWh · ' + fmt(t.lp, 2) + ' €/kW·a</small>'; }, 'knick'],
            ['Grenzleistung P* [kW]', function (x) { return fmt(x.grenzwerte.grenzleistungKW, 1); }, 'grenzleistung'],
            ['Abstand Spitze − P* [kW]', function (x) { return vz(x.grenzwerte.abstandLeistungKW, 1); }, 'abstandLeistung'],
            ['Abstand Netzbezug − Grenze [kWh/a]', function (x) { return vz(x.grenzwerte.eigenverbrauchBisGrenzeKWh); }, 'abstandNetzbezug'],
            ['Wert der nächsten kW Spitzenreduktion [€/kW·a]', function (x) { return fmt(x.grenzwerte.naechsteKWEURa, 2); }, 'naechsteKW'],
            ['Wert der nächsten kWh Eigenverbrauch [ct/kWh]', function (x) { return fmt(x.grenzwerte.naechsteKWhCt, 2) + '<br><small>Netzentgelt ' + fmt(x.grenzwerte.naechsteKWhNetzentgeltCt, 2) + ' + Umlagen ' + fmt(x.grenzwerte.naechsteKWhUmlagenCt, 2) + '</small>'; }, 'naechsteKWh'],
            ['Netzentgelt [€/a]', function (x) { return eur(x.netzentgeltEUR); }]
        ];
        return '<table class="comparison-table pvc-netz-table pvc-grenze-table"><thead><tr><th>2.500-h-Grenze</th>' + vs.map(function (x) { return '<th>' + esc(x.titel) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + (z[2] ? U.info(z[2], w) : '') + '</td>' + vs.map(function (x) { return '<td class="num">' + z[1](x) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table><p class="pvc-chart-caption">P* = Netzbezug ÷ ' + fmt(G) + ' h. Abstand in kW positiv: Die Spitze liegt über P* (Tarif unter 2.500 h) – so viel Spitzenreduktion bis zur Grenze. ' +
            'Abstand in kWh positiv: So viel Netzbezug kann noch entfallen (z. B. durch Eigenverbrauch), bevor h unter 2.500 h fällt. PV senkt den Netzbezug (h sinkt), Peak Shaving senkt die Spitze (h steigt). ' +
            'An der Grenze kosten beide Tarife etwa gleich viel – Knick, kein Sprung; es ändert sich der Wert jeder weiteren kW und kWh. ⓘ erklärt jede Zeile mit Formel und Ihren Zahlen.</p>';
    }
    U.variantenGrenzeHTML = variantenGrenzeHTML;

    function render(state, results) {
        var box = U.el('pvc-netz-kpis');
        if (!box) return;
        var nz = results.netz;
        if (!nz) {
            box.innerHTML = '';
            U.el('pvc-netz-kosten').innerHTML = '<div class="pvc-note danger">Netzentgelte unvollständig – bitte Regelzone wählen bzw. VNB-Werte eintragen.</div>';
            return;
        }
        var k = nz.ohne, g = nz.grenzwerte, ab = g.stufe === 'ab';
        var lg = results.liegenschaft;
        var w = { netzbezugKWh: k.netzentgelt.netzbezugKWh, hoechstleistungKW: k.netzentgelt.hoechstleistungKW, grenzwerte: g, tarif: nz.tarif };
        box.innerHTML =
            kpi('Netzkosten heute', fmt(k.summeEUR), '€/a', 'davon Netzentgelt ' + eur(k.netzentgelt.summeEUR)) +
            kpi('Benutzungsdauer', fmt(g.benutzungsdauerH), 'h/a', 'Tarif ' + (ab ? 'ab' : 'unter') + ' 2.500 h' + (lg.quelle === 'lastgang' ? ' · aus Lastgang' : ''), ab ? 'warn' : 'good', U.info('benutzungsdauer', w)) +
            kpi('Grenzleistung P*', fmt(g.grenzleistungKW), 'kW', 'Netzbezug ÷ 2.500 h', '', U.info('grenzleistung', w)) +
            kpi('Wert der nächsten kW Spitze', fmt(g.naechsteKWEURa, 2), '€/(kW·a)', ab ? 'Leistungspreis ab 2.500 h' : 'nur Leistungspreis unter 2.500 h', '', U.info('naechsteKW', w)) +
            kpi('Wert der nächsten kWh', fmt(g.naechsteKWhCt, 2), 'ct/kWh', 'Netzentgelt ' + fmt(g.naechsteKWhNetzentgeltCt, 2) + ' + Umlagen/Steuern ' + fmt(g.naechsteKWhUmlagenCt, 2) + ' (Grenzsatz)', '', U.info('naechsteKWh', w)) +
            kpi(ab ? 'Eigenverbrauch bis zur Grenze' : 'Spitzenreduktion bis zur Grenze',
                ab ? fmt(g.eigenverbrauchBisGrenzeKWh) : fmt(g.abstandLeistungKW), ab ? 'kWh/a' : 'kW',
                ab ? 'darunter gilt der Tarif unter 2.500 h' : 'darunter gilt wieder der Tarif ab 2.500 h', '', U.info(ab ? 'abstandNetzbezug' : 'abstandLeistung', w));
        U.el('pvc-netz-kosten').innerHTML = kostenTabelle(k, nz.umlagen);
        var vbox = U.el('pvc-netz-varianten');
        if (vbox) vbox.innerHTML = nz.varianten && nz.varianten.length > 1 ? '<h4>2.500-h-Grenze je Variante</h4>' + variantenGrenzeHTML(nz) : '';

        var nar = U.el('pvc-netz-narrativ');
        if (nar) {
            var t = 'Mit ' + fmt(k.netzentgelt.netzbezugKWh) + ' kWh/a Netzbezug und ' + fmt(k.netzentgelt.hoechstleistungKW) + ' kW Jahreshöchstleistung liegt die Benutzungsdauer bei <b>' +
                fmt(g.benutzungsdauerH) + ' h/a</b>; es gilt der Tarif <b>' + (ab ? 'ab' : 'unter') + ' 2.500 h</b>. ';
            if (ab) {
                t += 'Jede eingesparte kWh Netzbezug spart derzeit ' + fmt(g.naechsteKWhCt, 2) + ' ct (davon nur ' + fmt(g.naechsteKWhNetzentgeltCt, 2) + ' ct Netzentgelt), jede kW weniger Spitze ' +
                    fmt(g.naechsteKWEURa, 2) + ' €/a. Sinkt der Netzbezug – etwa durch PV-Eigenverbrauch – um mehr als ' + fmt(g.eigenverbrauchBisGrenzeKWh) +
                    ' kWh/a, wird die 2.500-h-Grenze unterschritten: Dann steigt der Wert jeder weiteren kWh auf ' + fmt(g.arbeitspreisNachWechselCt, 2) +
                    ' ct Netzentgelt, während eine kW Spitzenreduktion nur noch ' + fmt(g.leistungspreisNachWechselEURa, 2) + ' €/a bringt. ';
            } else {
                t += 'Jede eingesparte kWh spart derzeit ' + fmt(g.naechsteKWhCt, 2) + ' ct (davon ' + fmt(g.naechsteKWhNetzentgeltCt, 2) + ' ct Netzentgelt). Peak Shaving lohnt sich wenig: ' +
                    'Die ersten ' + fmt(g.abstandLeistungKW) + ' kW Spitzenreduktion bis zur Grenzleistung P* = ' + fmt(g.grenzleistungKW) + ' kW bringen nur ' +
                    fmt(g.naechsteKWEURa, 2) + ' €/(kW·a), erst darunter ' + fmt(nz.tarif.ab.lp, 2) + ' €/(kW·a). ';
            }
            t += 'An der Grenze kosten beide Tarife etwa gleich viel – die Kostenkurve hat einen <b>Knick, keinen Sprung</b>.';
            nar.innerHTML = t;
        }

        var canvas = U.el('pvc-netz-kurve');
        if (!canvas || !root.Chart) return;
        var E = k.netzentgelt.netzbezugKWh, Pk = k.netzentgelt.hoechstleistungKW;
        var vs = nz.varianten && nz.varianten.length ? nz.varianten : [{ key: 'ohne', titel: 'Ist', netzbezugKWh: E, hoechstleistungKW: Pk, grenzwerte: g }];
        var bis = 0;
        vs.forEach(function (x) { bis = Math.max(bis, x.hoechstleistungKW, x.grenzwerte.grenzleistungKW); });
        bis *= 1.3;
        var FARBE = { ohne: '#38bdf8', pv: '#f59e0b', speicher: '#34d399' }, NAME = { ohne: 'Ist', pv: 'mit PV', speicher: 'mit PV + Speicher' };
        var ds = [];
        vs.forEach(function (x, ix) {
            var f = FARBE[x.key] || '#38bdf8';
            ds.push({ label: (NAME[x.key] || x.titel) + ': ' + fmt(x.netzbezugKWh) + ' kWh/a', data: N.kostenkurve(x.netzbezugKWh, nz.tarif, Math.max(1, bis * 0.15), bis, 120).map(function (p) { return { x: p.kw, y: p.eur }; }),
                borderColor: f, pointRadius: 0, borderWidth: ix === 0 ? 2 : 1.5, borderDash: ix === 0 ? [] : ix === 1 ? [6, 3] : [2, 3], fill: false });
            ds.push({ label: NAME[x.key] || x.titel, marker: true, data: [{ x: x.hoechstleistungKW, y: N.calcGridCharges(x.netzbezugKWh, x.hoechstleistungKW, nz.tarif).summeEUR }],
                borderColor: f, backgroundColor: f, pointRadius: 6, showLine: false });
            ds.push({ label: 'P* ' + (NAME[x.key] || ''), marker: true, data: [{ x: x.grenzwerte.grenzleistungKW, y: N.calcGridCharges(x.netzbezugKWh, x.grenzwerte.grenzleistungKW, nz.tarif).summeEUR }],
                borderColor: f, backgroundColor: 'transparent', pointRadius: 5, pointStyle: 'rectRot', borderWidth: 2, showLine: false });
        });
        var opts = U.chartOptions({ yTitle: 'Netzentgelt [€/a]', xTitle: 'Jahreshöchstleistung [kW]', unit: '€' });
        opts.scales.x.type = 'linear';
        opts.scales.x.ticks.callback = function (v) { return fmt(v); };
        opts.interaction = { mode: 'nearest', intersect: false };
        opts.plugins.tooltip.callbacks.title = function (c) { return fmt(c[0].parsed.x) + ' kW'; };
        opts.plugins.legend = opts.plugins.legend || {};
        opts.plugins.legend.labels = Object.assign({}, opts.plugins.legend.labels, { filter: function (it, data) { return !data.datasets[it.datasetIndex].marker; } });
        if (chart) { chart.data.datasets = ds; chart.options = opts; chart.update('none'); }
        else chart = new root.Chart(canvas.getContext('2d'), { type: 'line', data: { datasets: ds }, options: opts });
        var cap = U.el('pvc-netz-kurve-caption');
        if (cap) cap.textContent = 'Netzentgelt über der Jahreshöchstleistung, je Kurve bei festem Netzbezug der Variante (Punkt = Variante, Raute = Grenzleistung P*). Links von P* (heute ' + fmt(g.grenzleistungKW) +
            ' kW) gilt der Tarif ab 2.500 h (steil: ' + fmt(nz.tarif.ab.lp, 2) + ' €/kW), rechts davon der Tarif unter 2.500 h (flach: ' + fmt(nz.tarif.unter.lp, 2) + ' €/kW). Knick, kein Sprung. ' +
            (vs.length > 1 ? 'PV senkt den Netzbezug und verschiebt P* nach links; Peak Shaving bewegt den Punkt auf der Kurve nach links.' : '');
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3 – Erzeugung: Teilanlagen (#11)                                     */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, A = root.PVCPV;
    var fmt = U.fmt, esc = U.esc;

    function feldHTML(a, f) {
        var cat = P.CATEGORIES[f.cat];
        var v = a[f.key];
        var attrs = ' data-anlage-id="' + esc(a.id) + '" data-akey="' + f.key + '"';
        var input;
        if (f.key === 'typ') {
            input = '<select' + attrs + '>' + A.TYP_ORDER.map(function (k) {
                return '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + esc(A.TYPEN[k].label) + '</option>';
            }).join('') + '</select>';
        } else if (f.type === 'select') {
            input = '<select' + attrs + '>' + f.options.map(function (o) {
                return '<option value="' + o.value + '"' + (o.value === v ? ' selected' : '') + '>' + esc(o.label) + '</option>';
            }).join('') + '</select>';
        } else if (f.type === 'number') {
            var berechnet = f.key === 'kWp' && a.leistungModus === 'flaeche';
            var ph = f.optional ? vorgabeText(a, f.key) : '';
            input = '<input type="number" inputmode="decimal" step="' + f.step + '" min="' + f.min + '" max="' + f.max + '" value="' + esc(v === null || v === undefined ? '' : v) + '"' +
                (ph ? ' placeholder="' + esc(ph) + '"' : '') + (berechnet ? ' readonly class="pvc-berechnet"' : '') + attrs + '>';
        } else {
            input = '<input type="text" value="' + esc(v) + '"' + attrs + '>';
        }
        var meta = f.key === 'kWp' && a.leistungModus === 'flaeche' ? 'aus Fläche ermittelt (Rechenweg unten)' : f.optional ? 'leer = Vorgabe' + (vorgabeText(a, f.key) ? ' ' + vorgabeText(a, f.key) : '') : '';
        return '<div class="pvc-field cat-' + f.cat + (f.stufe === 'experte' ? ' pvc-experte' : '') + '" style="--cat-color:' + cat.color + '"' + (f.help ? ' title="' + esc(f.help) + '"' : '') + '>' +
            '<label><span class="pvc-cat-dot" title="' + esc(cat.label) + '"></span>' + esc(f.label) + (f.unit ? ' <span class="pvc-unit">[' + esc(f.unit) + ']</span>' : '') + '</label>' +
            '<div class="pvc-input-row">' + input + '</div><div class="pvc-meta" data-ameta="' + f.key + '">' + esc(meta) + '</div></div>';
    }

    /* ---------- Leistung aus Fläche (#35) ---------- */

    /** Vorgabe eines optionalen Flächenfelds als Text (für Platzhalter). */
    function vorgabeText(a, key) {
        var r = A.kwpAusFlaeche(Object.assign({}, a, { flaeche: a.flaeche > 0 ? a.flaeche : 100 }));
        if (!r.ok) return '';
        var an = r.annahmen.filter(function (x) { return x.key === key; })[0];
        if (!an) return '';
        return fmt(an.eigen ? vorgabeOhneEigen(a, key) : an.wert, key === 'leistungsdichte' ? 3 : key === 'modultiefe' ? 2 : 0);
    }
    function vorgabeOhneEigen(a, key) {
        var o = {}; o[key] = null;
        var r = A.kwpAusFlaeche(Object.assign({}, a, { flaeche: 100 }, o));
        var an = r.ok && r.annahmen.filter(function (x) { return x.key === key; })[0];
        return an ? an.wert : NaN;
    }

    function aufstellung(a) {
        var V = A.flaechenVorgaben(), b = V && V.bauformen && V.bauformen[a.typ];
        return b ? b.aufstellung : null;
    }

    function feldSichtbar(a, f) {
        if (f.key === 'investEURkWp') return a.investModus === 'kwp';
        if (f.key === 'investGesamt') return a.investModus === 'gesamt';
        var auf = aufstellung(a);
        if (f.key === 'flaecheBezug') return auf === 'parallel';
        if (f.key === 'nutzbarAnteil' || f.key === 'leistungsdichte') return a.leistungModus === 'flaeche';
        if (f.key === 'verschattungswinkel' || f.key === 'modultiefe') return a.leistungModus === 'flaeche' && auf === 'reihen';
        return true;
    }

    function zahlTxt(x, d) { return fmt(x, d === undefined ? 1 : d); }

    /** Rechenweg (Flächenmodus) bzw. Plausibilitätsprüfung (kWp-Modus mit Fläche). */
    function flaecheHTML(a, offen) {
        var V = A.flaechenVorgaben();
        if (a.leistungModus === 'flaeche') {
            var r = A.kwpAusFlaeche(a);
            if (!r.ok) return '<div class="pvc-note warn">Leistung aus Fläche: ' + esc(r.grund) + '. Bis dahin rechnet das Tool mit ' + zahlTxt(a.kWp) + ' kWp.</div>';
            var sp = A.flaechenSpanne(a);
            var schritte = [];
            if (r.bezug === 'grund') {
                schritte.push('Grundfläche ' + zahlTxt(r.flaecheM2, 0) + ' m² ÷ cos(' + zahlTxt(a.neigung, 0) + '°) = <b>' + zahlTxt(r.geneigtM2, 0) + ' m²</b> geneigte Dachfläche');
            } else {
                schritte.push(esc(r.flaecheText || 'Fläche') + ' <b>' + zahlTxt(r.flaecheM2, 0) + ' m²</b>');
            }
            var nA = r.annahmen[0];
            schritte.push('× ' + esc(nA.label.toLowerCase()) + ' ' + zahlTxt(nA.wert, 0) + ' %' + (nA.eigen ? ' (eigener Wert)' : ' (Vorgabe ' + zahlTxt(nA.spanne.min, 0) + '–' + zahlTxt(nA.spanne.max, 0) + ' %)') +
                ' = <b>' + zahlTxt(r.nutzbarM2, 0) + ' m²</b> nutzbar' + (nA.text ? ' <span class="pvc-muted">– abgezogen: ' + esc(nA.text) + '</span>' : ''));
            if (r.aufstellung === 'reihen') {
                schritte.push('× Belegungsgrad ' + zahlTxt(r.gcr, 3) + ' = 1 ÷ (cos ' + zahlTxt(r.modulneigung, 0) + '° + sin ' + zahlTxt(r.modulneigung, 0) + '° ÷ tan ' + zahlTxt(r.verschattungswinkel, 0) +
                    '°) – Reihenabstand ' + zahlTxt(r.reihenabstandM, 2) + ' m bei ' + zahlTxt(r.modultiefeM, 2) + ' m Modultiefe und ' + zahlTxt(r.verschattungswinkel, 0) + '° Verschattungswinkel = <b>' +
                    zahlTxt(r.modulflaecheM2, 0) + ' m²</b> Modulfläche');
            } else if (r.aufstellung === 'ost-west') {
                schritte.push('× Belegungsgrad Ost-West ' + zahlTxt(r.gcr, 2) + ' = <b>' + zahlTxt(r.modulflaecheM2, 0) + ' m²</b> Modulfläche');
            } else {
                schritte.push('Modulfläche = nutzbare Fläche (' + (r.aufstellung === 'fassade' ? 'Module in der Fassadenebene' : 'Module parallel zur Fläche') + ') = <b>' + zahlTxt(r.modulflaecheM2, 0) + ' m²</b>');
            }
            var dI = r.annahmen[1];
            schritte.push('× Leistungsdichte ' + zahlTxt(r.leistungsdichte, 3) + ' kWp/m²' + (dI.eigen ? ' (eigener Wert)' : ' (Vorgabe ' + zahlTxt(dI.spanne.min, 2) + '–' + zahlTxt(dI.spanne.max, 2) + ')') +
                ' = <b>' + zahlTxt(r.kWp) + ' kWp</b> (' + zahlTxt(r.kWpJeM2, 3) + ' kWp je m² Fläche)');
            var quellen = [];
            r.annahmen.forEach(function (x) { if (x.quelle && quellen.indexOf(x.quelle) < 0) quellen.push(x.quelle); });
            return '<details class="pvc-rechenweg pvc-report-open"' + (offen ? ' open' : '') + '><summary>Rechenweg: ' + zahlTxt(r.flaecheM2, 0) + ' m² → ' + zahlTxt(a.kWp) + ' kWp' +
                (sp ? ' <span class="pvc-muted">(Spanne ' + zahlTxt(sp.min, 0) + '–' + zahlTxt(sp.max, 0) + ' kWp)</span>' : '') + '</summary>' +
                '<ol>' + schritte.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' +
                (sp ? '<p class="pvc-muted">Spanne aus den Vorgaben für nutzbaren Anteil und Leistungsdichte (soweit nicht selbst gesetzt): ' + zahlTxt(sp.min) + ' bis ' + zahlTxt(sp.max) + ' kWp.</p>' : '') +
                '<p class="pvc-muted">Quellen: ' + quellen.map(esc).join(' · ') + '</p></details>' +
                '<div class="pvc-note warn pvc-flaeche-hinweis">' + esc(V && V.hinweis || 'Leistung aus Fläche geschätzt.') + '</div>';
        }
        var pl = A.plausibilitaet(a);
        if (!pl || !pl.potenzial) return '';
        var txt = 'Plausibilität: ' + zahlTxt(a.kWp) + ' kWp auf ' + zahlTxt(a.flaeche, 0) + ' m² = ' + zahlTxt(pl.kWpJeM2, 3) + ' kWp/m². Aus der Fläche typisch ' + zahlTxt(pl.potenzial.typ, 0) +
            ' kWp (Spanne ' + zahlTxt(pl.potenzial.min, 0) + '–' + zahlTxt(pl.potenzial.max, 0) + ' kWp).';
        if (pl.ueberMax) return '<div class="pvc-note warn pvc-plausi">⚠ ' + esc(txt) + ' Die Leistung liegt über dem, was auf diese Fläche typischerweise passt – Leistung, Fläche oder Bauform prüfen.</div>';
        if (pl.ueberTyp) return '<div class="pvc-note pvc-plausi">' + esc(txt) + ' Die Leistung liegt über dem typischen Wert, aber in der Spanne.</div>';
        return '<p class="pvc-muted pvc-plausi">' + esc(txt) + '</p>';
    }

    function abgeleitetHTML(a) {
        var tf = A.teilflaechen(a);
        var t = 'AC-Leistung ' + fmt(A.acLeistung(a), 1) + ' kW · Investition ' + fmt(A.investition(a)) + ' € (' + fmt(A.investition(a) / a.kWp) + ' €/kWp) · Betrieb ' +
            fmt(a.betriebEURkWpa * a.kWp) + ' €/a';
        if (tf.length > 1) {
            t += ' · Ost-West: ' + tf.map(function (f) { return f.seite + ' ' + fmt(f.kWp, 1) + ' kWp (Azimut ' + fmt(f.azimut) + '°)'; }).join(', ');
        } else {
            t += ' · Ausrichtung ' + A.azimutText(a.azimut) + ', ' + fmt(a.neigung) + '° Neigung';
        }
        return t;
    }

    /* ---------- Kostenaufstellung (#33) ---------- */

    /**
     * Tabelle einer Kostenaufstellung mit Eingaben für Menge und Preis.
     * @param {object} r      Ergebnis von PVCKosten.pv / .speicher / .netzanschluss().aufstellung
     * @param {string} attrs  Datenattribute der Eingaben (Ziel der Überschreibung); leer = nur lesen
     */
    /** Quelle gekürzt für die Tabelle (vollständig im Tooltip und im Anhang des Reports). */
    function kurzQuelle(q) {
        q = String(q || '');
        var k = q.split(';')[0].trim();
        if (k.length > 70) k = k.slice(0, 67).replace(/\s+\S*$/, '') + ' …';
        return k.length < q.length && !/…$/.test(k) ? k + ' …' : k;
    }

    function kostenTabelle(r, attrs) {
        var K = root.PVCKosten;
        // gleich im Scroll-Rahmen (#41): sonst verschiebt tabellenEinfassen die Tabelle nach der Berechnung und der Fokus geht verloren
        var html = '<div class="pvc-table-scroll"><table class="comparison-table pvc-kosten-tabelle"><thead><tr><th>Position</th><th>Menge</th><th>Einheit</th><th>Preis</th><th>Summe [€]</th><th>Anteil</th>' +
            '<th>Spanne Preis (min–max)</th><th>Quelle, Stand</th></tr></thead><tbody>';
        // nach Gruppen geordnet (Reihenfolge des ersten Auftretens), innerhalb der Gruppe wie in den Daten
        var ordnung = [];
        r.positionen.forEach(function (e) { if (ordnung.indexOf(e.gruppe) < 0) ordnung.push(e.gruppe); });
        var liste = r.positionen.slice().sort(function (x, y) { return ordnung.indexOf(x.gruppe) - ordnung.indexOf(y.gruppe) || r.positionen.indexOf(x) - r.positionen.indexOf(y); });
        var gruppe = null;
        liste.forEach(function (e) {
            if (e.gruppe !== gruppe) { gruppe = e.gruppe; html += '<tr class="pvc-kosten-gruppe"><td colspan="8">' + esc(gruppe) + '</td></tr>'; }
            var dP = e.prozent ? 1 : e.preis < 10 ? 2 : 0;
            var inp = function (feld, wert, vorgabe, eigen, d) {
                if (!attrs) return fmt(wert, d);
                return '<input type="number" inputmode="decimal" min="0" step="any" class="pvc-kosten-input' + (eigen ? ' pvc-eigen' : '') + '"' + attrs +
                    ' data-kpos="' + esc(e.id) + '" data-kfeld="' + feld + '" value="' + (eigen ? esc(wert) : '') + '" placeholder="' + esc(fmt(vorgabe, d)) + '"' +
                    ' title="leer = ' + (feld === 'menge' ? 'abgeleitet' : 'Vorgabe') + ' (' + esc(fmt(vorgabe, d)) + ')">';
            };
            var menge = e.prozent ? '<span class="pvc-muted">' + fmt(e.menge) + ' €</span>'
                : e.basis === 'pauschal' && !e.eigenMenge ? (attrs ? inp('menge', e.menge, 1, false, 0) : '1')
                : inp('menge', e.menge, e.menge, e.eigenMenge, e.menge < 10 ? 1 : 0) + (e.geschaetzt ? ' <span class="pvc-badge" title="Fläche aus der Leistung geschätzt – Fläche der Teilanlage eingeben">≈</span>' : '');
            var spanne = e.eigenPreis ? '<span class="pvc-muted">eigener Preis</span>' : fmt(e.spanne.min, dP) + '–' + fmt(e.spanne.max, dP) +
                (e.degression && Math.abs(e.degression - 1) > 0.005 ? ' <span class="pvc-muted" title="Größendegression">(×' + fmt(e.degression, 2) + ')</span>' : '');
            html += '<tr' + (e.eigenMenge || e.eigenPreis ? ' class="pvc-kosten-eigen"' : '') + ' title="' + esc(e.text) + '"><td>' + esc(e.label) + (e.mindest ? ' <span class="pvc-muted">(Mindestbetrag)</span>' : '') + '</td>' +
                '<td class="num">' + menge + '</td><td>' + esc(e.prozent ? 'Bezug' : e.mengeEinheit) + '</td>' +
                '<td class="num">' + inp('preis', e.preis, e.preisVorgabe, e.eigenPreis, dP) + ' <span class="pvc-unit">' + esc(e.einheit) + '</span></td>' +
                '<td class="num">' + fmt(e.summe) + '</td><td class="num">' + fmt(e.anteil * 100, 1) + ' %</td><td class="num">' + spanne + '</td>' +
                '<td class="pvc-kosten-quelle" title="' + esc(e.quelle + (e.stand ? ' (Stand ' + e.stand + ')' : '')) + '">' + esc(kurzQuelle(e.quelle)) + (e.stand ? ' <span class="pvc-muted">(' + esc(e.stand) + ')</span>' : '') + '</td></tr>';
        });
        html += '<tr class="pvc-sum-row"><td colspan="4">Summe (netto)</td><td class="num">' + fmt(r.summe) + '</td><td class="num">100 %</td><td class="num" title="Positionen unabhängig (Wurzel aus der Summe der Quadrate)">' +
            fmt(r.spanneSumme.min) + '–' + fmt(r.spanneSumme.max) + '</td><td></td></tr></tbody></table></div>';
        return html;
    }
    U.kostenTabelle = kostenTabelle;

    /** Zusammenfassung (auch im einfachen Modus) und aufklappbare Tabelle (Expertenmodus). */
    function kostenHTML(a, offen) {
        var K = root.PVCKosten;
        if (a.investModus !== 'aufstellung') return '';
        var r = K && K.pv(a);
        if (!r) return '<div class="pvc-note warn">Kostendaten nicht geladen – das Tool rechnet mit dem Pauschalwert ' + fmt(a.investEURkWp) + ' €/kWp.</div>';
        var ref = A.TYPEN[a.typ].investEURkWp;
        var gross = r.positionen.filter(function (e) { return !e.prozent; }).sort(function (x, y) { return y.summe - x.summe; }).slice(0, 3);
        var eigen = r.positionen.filter(function (e) { return e.eigenMenge || e.eigenPreis; }).length;
        var zus = '<p class="pvc-kosten-summe"><b>Kostenaufstellung: ' + fmt(r.summe) + ' € = ' + fmt(r.jeKWp) + ' €/kWp</b> ' +
            '<span class="pvc-muted">(Spanne ' + fmt(r.spanneSumme.min / a.kWp) + '–' + fmt(r.spanneSumme.max / a.kWp) + ' €/kWp; Pauschalwert der Bauform ' + fmt(ref) + ' €/kWp)</span>' +
            ' · größte Positionen: ' + gross.map(function (e) { return esc(e.label) + ' ' + fmt(e.anteil * 100) + ' %'; }).join(', ') +
            (eigen ? ' · <span class="pvc-badge">' + eigen + ' eigene Werte</span>' : '') + '</p>';
        return zus + (r.flaecheGeschaetzt ? '<p class="pvc-muted pvc-kosten-hinweis">Flächenbezogene Positionen (Gerüst) mit einer aus der Leistung geschätzten Fläche von ' + fmt(r.flaecheM2) + ' m² – für eine genauere Aufstellung die Fläche eingeben.</p>' : '') +
            '<details class="pvc-rechenweg pvc-kosten pvc-report-open pvc-experte"' + (offen ? ' open' : '') + '><summary>Kosten nach Positionen (' + r.positionen.length + ' Positionen, Größendegression ×' + fmt(r.degression, 2) + ')</summary>' +
            kostenTabelle(r, ' data-kosten-anlage="' + esc(a.id) + '"') +
            '<p class="pvc-muted">Menge und Preis je Position überschreibbar (leer = abgeleitet bzw. Vorgabe). Preise netto, Stand der Daten siehe Quelle. Spannen wirken in Worst/Best (Tab 6), große Positionen in der Sensitivität (Tab 7).</p></details>';
    }

    /** Fokus in einer neu gezeichneten Tabelle wiederherstellen (Tab-Taste zwischen den Eingaben). */
    function mitFokus(box, fn) {
        var f = document.activeElement, sel = null;
        if (f && box.contains(f) && f.getAttribute('data-kpos')) sel = '[data-kpos="' + f.getAttribute('data-kpos') + '"][data-kfeld="' + f.getAttribute('data-kfeld') + '"]';
        fn();
        if (sel) { var n = box.querySelector(sel); if (n) n.focus(); }
    }
    U.kostenMitFokus = mitFokus;

    function karteHTML(a, i, n) {
        var felder = A.FELDER.filter(function (f) { return feldSichtbar(a, f); });
        return '<div class="pvc-anlage glass-card' + (a.aktiv ? '' : ' inaktiv') + '" data-anlage="' + esc(a.id) + '">' +
            '<div class="pvc-anlage-kopf"><span class="pvc-anlage-nr">' + (i + 1) + '</span>' +
            '<b class="pvc-anlage-titel">' + esc(a.name || A.TYPEN[a.typ].label) + '</b>' +
            '<span class="pvc-muted">' + esc(A.TYPEN[a.typ].label) + ' · ' + fmt(a.kWp, 1) + ' kWp</span>' +
            '<span class="pvc-anlage-aktionen">' +
            '<label class="pvc-check pvc-no-report"><input type="checkbox" data-anlage-id="' + esc(a.id) + '" data-akey="aktiv"' + (a.aktiv ? ' checked' : '') + '> aktiv</label>' +
            '<button type="button" class="pvc-icon-btn pvc-no-report" data-anlage-aktion="hoch" data-id="' + esc(a.id) + '" title="nach oben"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button type="button" class="pvc-icon-btn pvc-no-report" data-anlage-aktion="runter" data-id="' + esc(a.id) + '" title="nach unten"' + (i === n - 1 ? ' disabled' : '') + '>↓</button>' +
            '<button type="button" class="pvc-icon-btn pvc-no-report" data-anlage-aktion="kopie" data-id="' + esc(a.id) + '" title="duplizieren">⧉</button>' +
            '<button type="button" class="pvc-icon-btn pvc-no-report" data-anlage-aktion="loeschen" data-id="' + esc(a.id) + '" title="löschen">🗑</button>' +
            (a.aktiv ? '' : '<span class="pvc-badge warn">inaktiv – nicht in der Berechnung</span>') +
            '</span></div>' +
            '<div class="pvc-fields">' + felder.map(function (f) { return feldHTML(a, f); }).join('') + '</div>' +
            '<div class="pvc-anlage-flaeche">' + flaecheHTML(a, false) + '</div>' +
            '<div class="pvc-anlage-kosten">' + kostenHTML(a, false) + '</div>' +
            '<p class="pvc-muted pvc-anlage-abgeleitet">' + esc(abgeleitetHTML(a)) + '</p></div>';
    }

    function renderListe(state) {
        var box = U.el('pvc-anlagen');
        if (!box) return;
        var sel = U.el('pvc-anlage-neu-typ');
        if (sel && !sel.options.length) {
            sel.innerHTML = A.TYP_ORDER.map(function (k) { return '<option value="' + k + '">' + esc(A.TYPEN[k].label) + '</option>'; }).join('');
        }
        var n = state.anlagen.length;
        box.innerHTML = n ? state.anlagen.map(function (a, i) { return karteHTML(a, i, n); }).join('')
            : '<div class="pvc-note">Noch keine Teilanlage angelegt. Typ wählen und „＋ Teilanlage hinzufügen“.</div>';
        renderSumme(state, root.PVC.getResults && root.PVC.getResults());
    }

    /** Übersichtstabelle; Erträge ergänzt der Ertragsteil (#12) über U.anlagenSpalten. */
    function renderSumme(state, results) {
        var box = U.el('pvc-anlagen-summe');
        if (!box) return;
        var s = A.summen(state.anlagen);
        var extra = (U.anlagenSpalten || []);
        var html = '<table class="comparison-table pvc-netz-table"><thead><tr><th>#</th><th>Teilanlage</th><th>Typ</th><th>Leistung [kWp]</th><th>Fläche [m²]</th><th>kWp/m²</th><th>Neigung / Azimut</th>' +
            extra.map(function (c) { return '<th>' + c.titel + '</th>'; }).join('') +
            '<th>Investition [€]</th><th>Betrieb [€/a]</th></tr></thead><tbody>';
        state.anlagen.forEach(function (a, i) {
            html += '<tr' + (a.aktiv ? '' : ' class="pvc-vorjahr"') + '><td>' + (i + 1) + '</td><td>' + esc(a.name) + (a.aktiv ? '' : ' (inaktiv)') + '</td><td>' + esc(A.TYPEN[a.typ].label) + '</td>' +
                '<td class="num">' + (a.leistungModus === 'flaeche' ? '<span title="aus Fläche ermittelt">≈ </span>' : '') + fmt(a.kWp, 1) + '</td>' +
                '<td class="num">' + (a.flaeche > 0 ? fmt(a.flaeche) : '–') + '</td><td class="num">' + (a.flaeche > 0 ? fmt(a.kWp / a.flaeche, 3) : '–') + '</td>' +
                '<td class="num">' + fmt(a.neigung) + '° / ' + fmt(a.azimut) + '°' + (A.TYPEN[a.typ].ostWest ? ' (O/W)' : '') + '</td>' +
                extra.map(function (c) { return '<td class="num">' + c.wert(a, results) + '</td>'; }).join('') +
                '<td class="num">' + fmt(A.investition(a)) + '</td><td class="num">' + fmt(a.betriebEURkWpa * a.kWp) + '</td></tr>';
        });
        html += '<tr class="pvc-sum-row"><td></td><td colspan="2">Summe aktive Teilanlagen (' + s.aktiv + ' von ' + s.anzahl + ')</td><td class="num">' + fmt(s.kWp, 1) + '</td><td></td><td></td><td class="num">AC ' + fmt(s.kWac, 1) + ' kW</td>' +
            extra.map(function (c) { return '<td class="num">' + (c.summe ? c.summe(state, results) : '') + '</td>'; }).join('') +
            '<td class="num">' + fmt(s.investEUR) + '</td><td class="num">' + fmt(s.betriebEURa) + '</td></tr></tbody></table>' +
            '<p class="pvc-chart-caption">Investition und Betriebskosten: ' + esc(A.QUELLE_INVEST) + '.' +
            (state.anlagen.some(function (a) { return a.leistungModus === 'flaeche'; }) ? ' ≈ Leistung aus Fläche geschätzt – vor der Ausschreibung durch Belegungsplan ersetzen.' : '') + '</p>';
        box.innerHTML = html;
    }

    function refreshKarte(state, id) {
        var a = state.anlagen.filter(function (x) { return x.id === id; })[0];
        var k = document.querySelector('.pvc-anlage[data-anlage="' + id + '"]');
        if (!a || !k) return;
        k.querySelector('.pvc-anlage-titel').textContent = a.name || A.TYPEN[a.typ].label;
        k.querySelector('.pvc-anlage-kopf .pvc-muted').textContent = A.TYPEN[a.typ].label + ' · ' + fmt(a.kWp, 1) + ' kWp';
        k.querySelector('.pvc-anlage-abgeleitet').textContent = abgeleitetHTML(a);
        var fb = k.querySelector('.pvc-anlage-flaeche');
        if (fb) { var d = fb.querySelector('details'); fb.innerHTML = flaecheHTML(a, !!(d && d.open)); }
        var kb = k.querySelector('.pvc-anlage-kosten');
        if (kb) { var dk = kb.querySelector('details'); mitFokus(kb, function () { kb.innerHTML = kostenHTML(a, !!(dk && dk.open)); }); }
        // abgeleitete Investitionsfelder nachführen
        ['investEURkWp', 'investGesamt'].forEach(function (key) {
            var inp = k.querySelector('[data-akey="' + key + '"]');
            if (inp && document.activeElement !== inp) inp.value = a[key];
        });
        document.querySelectorAll('[data-anlage-id="' + id + '"][data-akey="kWp"]').forEach(function (inp) {
            if (document.activeElement !== inp) inp.value = a.kWp;
        });
    }

    function onKosten(e) {
        var t = e.target, id = t.getAttribute('data-kosten-anlage'), sp = t.hasAttribute('data-kosten-speicher');
        if (e.type !== 'change') return true;
        var res = sp ? root.PVC.updateKostenSpeicher(t.getAttribute('data-kpos'), t.getAttribute('data-kfeld'), t.value)
            : root.PVC.updateAnlageKosten(id, t.getAttribute('data-kpos'), t.getAttribute('data-kfeld'), t.value);
        t.classList.toggle('is-invalid', !res.ok);
        t.title = res.ok ? '' : res.error;
        if (res.ok && !sp) {
            // erst nach dem Fokuswechsel (Tab-Taste) neu zeichnen, damit der Fokus auf der nächsten Eingabe bleibt
            setTimeout(function () {
                refreshKarte(root.PVC.getState(), id);
                renderSumme(root.PVC.getState(), root.PVC.getResults());
            }, 0);
        }
        return true;
    }

    function onInput(e) {
        var t = e.target;
        if (t.getAttribute && t.getAttribute('data-kpos')) { onKosten(e); return; }
        var id = t.getAttribute && t.getAttribute('data-anlage-id');
        if (!id) return;
        var key = t.getAttribute('data-akey');
        if (t.type === 'text' && e.type === 'change') return;
        var feld = A.FELDER.filter(function (f) { return f.key === key; })[0];
        if (t.type === 'number' && t.value === '' && !(feld && feld.optional && e.type === 'change')) return;   // optionale Felder: leer = Vorgabe
        if ((t.tagName === 'SELECT' || t.type === 'checkbox') && e.type === 'input') return; // nur change
        var raw = t.type === 'checkbox' ? t.checked : t.value;
        var res = root.PVC.updateAnlage(id, key, raw);
        var meta = t.closest('.pvc-field') && t.closest('.pvc-field').querySelector('.pvc-meta');
        if (meta) meta.innerHTML = res.ok ? '' : '<span class="pvc-err">' + esc(res.error) + '</span>';
        if (t.closest('.pvc-field')) t.closest('.pvc-field').classList.toggle('is-invalid', !res.ok);
        if (res.ok) {
            refreshKarte(root.PVC.getState(), id);
            renderSumme(root.PVC.getState(), root.PVC.getResults());
        }
    }

    function onClick(e) {
        var b = e.target.closest && e.target.closest('[data-anlage-aktion]');
        if (b) {
            var id = b.getAttribute('data-id'), act = b.getAttribute('data-anlage-aktion');
            if (act === 'hoch') root.PVC.moveAnlage(id, -1);
            else if (act === 'runter') root.PVC.moveAnlage(id, 1);
            else if (act === 'kopie') root.PVC.duplicateAnlage(id);
            else if (act === 'loeschen') root.PVC.deleteAnlage(id);
            return;
        }
        if (e.target.id === 'pvc-anlage-neu') {
            var a = root.PVC.addAnlage(U.el('pvc-anlage-neu-typ').value);
            var k = document.querySelector('.pvc-anlage[data-anlage="' + a.id + '"]');
            if (k && k.scrollIntoView) k.scrollIntoView({ block: 'nearest' });
        }
    }

    /** Stellschrauben-Panel: Leistung je aktiver Teilanlage. */
    function panelExtra(state) {
        var aktiv = state.anlagen.filter(function (a) { return a.aktiv; });
        if (!aktiv.length) return '';
        var cat = P.CATEGORIES.stellschraube;
        return aktiv.map(function (a) {
            var fl = a.leistungModus === 'flaeche';
            return '<div class="pvc-field cat-stellschraube" style="--cat-color:' + cat.color + '"><label><span class="pvc-cat-dot"></span>PV ' + esc(a.name) +
                ' <span class="pvc-unit">[kWp]</span></label><div class="pvc-input-row"><input type="number" step="1" min="0.1" value="' + esc(a.kWp) +
                '" data-anlage-id="' + esc(a.id) + '" data-akey="kWp"' + (fl ? ' readonly class="pvc-berechnet"' : '') + '></div><div class="pvc-meta">Teilanlage in Tab 3 · ' + esc(A.TYPEN[a.typ].label) +
                (fl ? ' · aus ' + fmt(a.flaeche) + ' m² Fläche ermittelt' : '') + '</div></div>';
        }).join('');
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('input', onInput);
        document.addEventListener('change', onInput);
        document.addEventListener('click', onClick);
    }

    U.panelExtras.push(panelExtra);
    U.afterRenderInputs.push(renderListe);
    U.renderers.push(function (state, results) { renderSumme(state, results); });
    U.renderSummeAnlagen = renderSumme;
    U.anlagenSpalten = U.anlagenSpalten || [];
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3/4 – Kostenaufstellung: Vergleich, Netzanschluss, Speicher (#33)    */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, A = root.PVCPV, P = root.PVCParams;
    if (!U || !A) return;
    var fmt = U.fmt, esc = U.esc;
    var chartObj = null;
    // Kategoriale Farben in fester Reihenfolge je Kostengruppe (validierte Palette, dunkle Stufen)
    var GRUPPEN_FARBEN = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
    var PAUSCHAL_FARBE = '#9c9c9c';

    function rep() { return document.body.classList.contains('report-mode'); }

    function investgrenzeJeKWp(results, a, n) {
        var w = results && results.wirtschaft;
        if (!w) return null;
        var id = n > 1 ? 'teil-' + a.id : 'pv';
        var x = w.varianten.filter(function (v) { return v.id === id; })[0];
        return x ? x.investgrenzeJeKWp : null;
    }

    function renderVergleich(state, results) {
        var K = root.PVCKosten, box = U.el('pvc-kosten-bereich');
        if (!box || !K) return;
        var akt = state.anlagen.filter(function (a) { return a.aktiv && a.kWp > 0; });
        var mitAuf = akt.filter(function (a) { return a.investModus === 'aufstellung'; });
        box.hidden = !mitAuf.length;
        if (!mitAuf.length) { if (chartObj) { chartObj.destroy(); chartObj = null; } return; }
        var D = K.daten('pv');
        var gruppen = [];
        D.positionen.forEach(function (p) { if (gruppen.indexOf(p.gruppe) < 0) gruppen.push(p.gruppe); });
        var auf = {};
        mitAuf.forEach(function (a) { auf[a.id] = K.pv(a); });
        var labels = akt.map(function (a) { return a.name; });
        var ds = gruppen.map(function (g, i) {
            return {
                type: 'bar', label: g, einheit: '€/kWp', stack: 'k', backgroundColor: GRUPPEN_FARBEN[i % GRUPPEN_FARBEN.length], borderRadius: 0, maxBarThickness: 56,
                data: akt.map(function (a) {
                    var r = auf[a.id];
                    if (!r) return null;
                    var x = r.gruppen.filter(function (y) { return y.gruppe === g; })[0];
                    return x ? x.summe / a.kWp : 0;
                })
            };
        });
        if (akt.length > mitAuf.length) {
            ds.push({ type: 'bar', label: 'Pauschalwert (ohne Aufstellung)', einheit: '€/kWp', stack: 'k', backgroundColor: PAUSCHAL_FARBE, maxBarThickness: 56,
                data: akt.map(function (a) { return auf[a.id] ? null : A.investition(a) / a.kWp; }) });
        }
        var grenzen = akt.map(function (a) { return investgrenzeJeKWp(results, a, akt.length); });
        if (grenzen.some(function (x) { return x !== null; })) {
            ds.push({ type: 'line', label: 'Investgrenze (Kapitalwert = 0)', einheit: '€/kWp', data: grenzen, showLine: false,
                pointStyle: 'line', pointRadius: 22, pointHoverRadius: 24, pointBorderWidth: 3, borderWidth: 3,
                borderColor: function () { return rep() ? '#111' : '#f8fafc'; }, backgroundColor: function () { return rep() ? '#111' : '#f8fafc'; } });
        }
        var o = U.chartOptions({ yTitle: 'Investition [€/kWp] netto', unit: '€/kWp' });
        o.scales.x.stacked = true; o.scales.y.stacked = true;
        o.interaction = { mode: 'index', intersect: false };
        o.plugins.tooltip.filter = function (c) { return c.parsed.y !== null && c.parsed.y !== undefined && c.parsed.y !== 0; };
        o.plugins.tooltip.callbacks.footer = function (items) {
            var i = items.length ? items[0].dataIndex : -1, a = akt[i];
            if (!a) return '';
            var g = grenzen[i], kosten = A.investition(a) / a.kWp;
            return 'Summe ' + fmt(kosten) + ' €/kWp' + (g !== null ? ' · Investgrenze ' + fmt(g) + ' €/kWp' : '');
        };
        var c = U.el('pvc-kosten-vergleich');
        if (c && root.Chart) {
            var cfg = { type: 'bar', data: { labels: labels, datasets: ds }, options: o };
            if (chartObj) { chartObj.data = cfg.data; chartObj.options = o; chartObj.update('none'); }
            else chartObj = new root.Chart(c.getContext('2d'), cfg);
        }
        var cap = U.el('pvc-kosten-vergleich-caption');
        if (cap) cap.textContent = 'Investition je kWp nach Kostengruppen (netto, typische Preise). Strich: Investgrenze, bei der der Kapitalwert der Teilanlage im Szenario Likely null wird' +
            (akt.length > 1 ? ' (je Teilanlage einzeln gerechnet, ohne Netzanschluss).' : ' (ohne Netzanschluss und Speicher).');
        var tb = U.el('pvc-kosten-vergleich-tabelle');
        if (tb) {
            tb.innerHTML = '<table class="comparison-table pvc-netz-table"><thead><tr><th>Teilanlage</th><th>Kostenansatz</th><th>Investition [€/kWp]</th><th>Spanne [€/kWp]</th><th>Investgrenze [€/kWp]</th><th>Abstand</th></tr></thead><tbody>' +
                akt.map(function (a, i) {
                    var r = auf[a.id], k = A.investition(a) / a.kWp, g = grenzen[i];
                    return '<tr><td>' + esc(a.name) + '</td><td>' + (r ? 'Kostenaufstellung' : a.investModus === 'gesamt' ? 'Gesamtbetrag' : 'Pauschal je kWp') + '</td><td class="num">' + fmt(k) + '</td>' +
                        '<td class="num">' + (r ? fmt(r.spanneSumme.min / a.kWp) + '–' + fmt(r.spanneSumme.max / a.kWp) : '–') + '</td>' +
                        '<td class="num">' + (g !== null ? fmt(g) : '–') + '</td><td class="num">' + (g !== null ? (g >= k ? '<span class="pvc-pos">+' : '<span class="pvc-neg">') + fmt(g - k) + ' €/kWp</span>' : '–') + '</td></tr>';
                }).join('') + '</tbody></table>';
        }
    }

    function renderNetz(state, results) {
        var K = root.PVCKosten, box = U.el('pvc-kosten-netz');
        if (!box || !K) return;
        var v = P.getValues(state);
        var n = K.netzanschluss(state.anlagen, v);
        if (!n.noetig) {
            box.innerHTML = K.nutztAufstellung(state.anlagen, v) || n.modus !== 'auto' ? '<p class="pvc-muted pvc-netz-kosten">Netzanschluss Mittelspannung: nicht angesetzt – ' + esc(n.grund) + '.</p>' : '';
            return;
        }
        var d = box.querySelector('details');
        box.innerHTML = '<div class="pvc-note' + (n.modus === 'auto' ? ' warn' : '') + ' pvc-netz-kosten"><b>Netzanschluss Mittelspannung: ' + fmt(n.summe) + ' € angesetzt</b> – ' + esc(n.grund) +
            '. Einmal je Liegenschaft, in den Varianten aller Teilanlagen (mit und ohne Speicher), nicht in den Einzelvarianten der Teilanlagen.</div>' +
            '<details class="pvc-rechenweg pvc-kosten pvc-report-open pvc-experte"' + (d && d.open ? ' open' : '') + '><summary>Positionen Netzanschluss (' + fmt(n.kVA) + ' kVA)</summary>' + U.kostenTabelle(n.aufstellung, '') + '</details>';
    }

    function renderSpeicher(state, results) {
        var K = root.PVCKosten, box = U.el('pvc-sp-kosten');
        if (!box || !K) return;
        var v = P.getValues(state);
        if (!v.sp_aktiv || v.sp_invest_modus !== 'aufstellung') { box.innerHTML = ''; return; }
        var Kap = Number(v.sp_kapazitaet), L = Math.max(Number(v.sp_ladeleistung), Number(v.sp_entladeleistung));
        var r = K.speicher(Kap, L, state.kostenSpeicher || {});
        if (!r) { box.innerHTML = '<div class="pvc-note warn">Kostendaten für den Speicher nicht geladen – das Tool rechnet mit den Pauschalwerten.</div>'; return; }
        var pausch = Kap * Number(v.sp_invest_kwh) + L * Number(v.sp_invest_kw);
        var d = box.querySelector('details');
        U.kostenMitFokus(box, function () {
            box.innerHTML = '<p class="pvc-kosten-summe"><b>Kostenaufstellung Speicher: ' + fmt(r.summe) + ' € = ' + fmt(r.jeKWh) + ' €/kWh</b> <span class="pvc-muted">(Spanne ' +
                fmt(r.spanneSumme.min) + '–' + fmt(r.spanneSumme.max) + ' €; Pauschalwerte ergäben ' + fmt(pausch) + ' €)</span></p>' +
                '<details class="pvc-rechenweg pvc-kosten pvc-report-open pvc-experte"' + (d && d.open ? ' open' : '') + '><summary>Speicherkosten nach Positionen (' + fmt(Kap) + ' kWh, ' + fmt(L) + ' kW)</summary>' +
                U.kostenTabelle(r, ' data-kosten-speicher="1"') + '<p class="pvc-muted">Betrieb und Ersatz weiter als Prozent der Investition (Technik, Alterung und Kosten); der Verschleiß je kWh nutzt den Batteriepreis der Aufstellung.</p></details>';
        });
    }

    function renderReport(state) {
        var K = root.PVCKosten, box = U.el('pvc-report-kosten');
        if (!box || !K) return;
        var v = P.getValues(state);
        if (!K.nutztAufstellung(state.anlagen, v)) { box.innerHTML = ''; return; }
        var gesehen = {};
        var zeilen = K.quellen().filter(function (q) { var k = q.bereich + '|' + q.quelle; if (gesehen[k]) return false; gesehen[k] = 1; return true; });
        box.innerHTML = '<h4>Quellen der Kostenaufstellung</h4><table class="comparison-table pvc-netz-table"><thead><tr><th>Bereich</th><th>Position</th><th>Quelle</th><th>Stand</th></tr></thead><tbody>' +
            zeilen.map(function (q) { return '<tr><td>' + esc(q.bereich) + '</td><td>' + esc(q.label) + '</td><td>' + esc(q.quelle) + '</td><td>' + esc(q.stand) + '</td></tr>'; }).join('') +
            '</tbody></table><p class="pvc-muted">Öffentliche Richtwerte (netto). Sie ersetzen keine Angebote; vor der Ausschreibung durch Preise aus Markterkundung oder Kostenschätzung des Planers ersetzen.</p>';
    }

    U.renderers.push(function (state, results) {
        renderVergleich(state, results);
        renderNetz(state, results);
        renderSpeicher(state, results);
        renderReport(state);
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3 – Einordnung Netzanschluss und Nachweise (#34)                    */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams;
    if (!U || !P || typeof document === 'undefined') return;
    var fmt = U.fmt, esc = U.esc;
    // Kategoriale Slots 1 und 2 der validierten Dunkelpalette; Form (Kreis/Raute) und Beschriftung tragen die Identität mit
    var FARBE = { summe: '#338ced', pave: '#e76624' };
    var AMPEL = { gruen: 'unter der Schwelle', gelb: 'knapp unter der Schwelle', rot: 'überschritten', grau: 'nicht relevant' };

    function mwh(x) { return (x >= 0 ? '+' : '−') + fmt(Math.abs(x) / 1000, 1) + ' MWh/a'; }

    /** Leistungsachse: Schwellen 135/270/500/950 kW und Marker für ΣP_E,max und P_AV,E (SVG, mit Tooltips). */
    function achseSVG(E) {
        var g = E.groessen, N = E.ausgabe;
        var D = root.PVCRegelwerk.daten();
        var marken = [{ kw: D.nelev.typBabKW, text: 'VDE-AR-N 4110 voll' }];
        D.nelev.ohneZertifikat.forEach(function (r, i) {
            marken.push({ kw: r.maxInstalliertKW, text: i === 0 ? 'bis hier ohne Prüfprotokoll' : 'darüber Anlagenzertifikat' });
        });
        marken.push({ kw: N.zertifikatAUeberKW, text: 'darüber Zertifikat A' });
        var max = Math.max(N.zertifikatAUeberKW * 1.12, g.summePEmax * 1.1);
        var W = 720, L = 16, R = 16, Y = 58, H = 112;
        function x(kw) { return L + (W - L - R) * Math.min(kw, max) / max; }
        var out = '<svg class="pvc-ne-achse" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Leistungsachse mit Schwellen und den Werten der Konfiguration">';
        // Zone „ohne Anlagenzertifikat“ (bis 500 kW) dezent hinterlegt
        var z = D.nelev.ohneZertifikat[D.nelev.ohneZertifikat.length - 1].maxInstalliertKW;
        out += '<rect x="' + x(0) + '" y="' + (Y - 6) + '" width="' + (x(z) - x(0)) + '" height="12" rx="4" class="zone"><title>Bereich ohne Anlagenzertifikat (ΣP_E,max ≤ ' + fmt(z) + ' kW, Einspeisung ≤ ' + fmt(D.nelev.ohneZertifikat[0].maxEinspeisungKW) + ' kW)</title></rect>';
        out += '<line x1="' + x(0) + '" x2="' + (W - R) + '" y1="' + Y + '" y2="' + Y + '" class="achse"/>';
        marken.forEach(function (m) {
            out += '<g class="schwelle"><title>' + esc(fmt(m.kw) + ' kW: ' + m.text) + '</title><line x1="' + x(m.kw) + '" x2="' + x(m.kw) + '" y1="' + (Y - 14) + '" y2="' + (Y + 14) + '"/>' +
                '<text x="' + x(m.kw) + '" y="' + (Y + 30) + '" text-anchor="middle">' + fmt(m.kw) + '</text></g>';
        });
        out += '<text x="' + (W - R) + '" y="' + (Y + 46) + '" text-anchor="end" class="einheit">kW AC</text>';
        var gleich = Math.abs(g.summePEmax - g.pAVE) < 0.5;
        function marker(kw, art, oben) {
            var cx = x(kw), cy = Y, f = FARBE[art];
            var name = art === 'summe' ? (gleich ? 'ΣP_E,max = P_AV,E' : 'ΣP_E,max') : 'P_AV,E';
            var form = art === 'summe' ? '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="' + f + '"/>'
                : '<rect x="' + (cx - 5.5) + '" y="' + (cy - 5.5) + '" width="11" height="11" transform="rotate(45 ' + cx + ' ' + cy + ')" fill="' + f + '"/>';
            var ty = oben ? cy - 18 : cy + 46, anker = cx < 90 ? 'start' : cx > W - 90 ? 'end' : 'middle';
            return '<g class="marker"><title>' + esc(name + ': ' + fmt(kw) + ' kW' + (art === 'summe' ? ' installiert (AC)' : ' vereinbarte Einspeisung')) + '</title>' +
                '<circle cx="' + cx + '" cy="' + cy + '" r="14" class="treffer"/>' + form +
                '<text x="' + cx + '" y="' + ty + '" text-anchor="' + anker + '">' + esc(name + ' ' + fmt(kw) + ' kW') + '</text></g>';
        }
        if (!gleich) out += marker(g.pAVE, 'pave', false);
        out += marker(g.summePEmax, 'summe', true);
        return out + '</svg>';
    }

    function legendeHTML(E) {
        var g = E.groessen;
        if (Math.abs(g.summePEmax - g.pAVE) < 0.5) return '<p class="pvc-chart-caption">Ohne Einspeisegrenze ist P_AV,E = ΣP_E,max. Hinterlegt: Bereich ohne Anlagenzertifikat.</p>';
        return '<p class="pvc-chart-caption pvc-ne-legende"><span><i class="kreis" style="background:' + FARBE.summe + '"></i>ΣP_E,max installiert (AC)</span>' +
            '<span><i class="raute" style="background:' + FARBE.pave + '"></i>P_AV,E vereinbarte Einspeisung</span><span>Hinterlegt: Bereich ohne Anlagenzertifikat</span></p>';
    }

    function liste(eintraege) {
        return '<ul class="pvc-ne-liste">' + eintraege.map(function (n) { return '<li>' + esc(n.label) + (n.quelle ? ' <span class="pvc-muted">(' + esc(n.quelle) + ')</span>' : '') + '</li>'; }).join('') + '</ul>';
    }

    function schwellenTabelle(liste) {
        return '<table class="comparison-table pvc-netz-table pvc-ne-schwellen"><thead><tr><th>Schwelle</th><th>Wert</th><th>Abstand</th><th>Folge</th></tr></thead><tbody>' +
            liste.map(function (x) {
                var abst = x.nichtRelevant ? '–' : x.ueber ? 'überschritten um ' + fmt(Math.abs(x.abstand)) + ' ' + x.einheit : 'noch ' + fmt(Math.max(0, Math.floor(x.abstand))) + ' ' + x.einheit;
                return '<tr><td><span class="pvc-ampel ' + x.ampel + '" title="' + esc(AMPEL[x.ampel]) + '" aria-label="' + esc(AMPEL[x.ampel]) + '"></span>' + esc(x.label) + '</td>' +
                    '<td class="num">' + fmt(x.wert) + ' ' + esc(x.einheit) + '</td><td class="num">' + esc(abst) + '</td><td>' + esc(x.folge) + ' <span class="pvc-muted">(' + esc(x.quelle) + ')</span></td></tr>';
            }).join('') + '</tbody></table>';
    }

    function hebelHTML(E) {
        if (!E.hebel || !E.hebel.length) return '';
        return '<h5>Hebel, um ohne Anlagenzertifikat auszukommen</h5><ul class="pvc-ne-liste">' + E.hebel.map(function (h) {
            var w = h.wirkung;
            var wt = w ? ' – Wirkung im ersten Jahr: Ertrag ' + mwh(w.ertragKWh) + ', Eigenverbrauch ' + mwh(w.eigenverbrauchKWh) + ', Einspeisung ' + mwh(w.einspeisungKWh) + ', Abregelung ' + mwh(w.abregelungKWh) : '';
            return '<li' + (h.machbar ? '' : ' class="pvc-muted"') + '>' + esc(h.text) + esc(wt) + '</li>';
        }).join('') + '</ul><p class="pvc-muted">Wirkung aus der Energiebilanz mit dem aktiven Lastprofil; eine Teilanlage zu verkleinern senkt auch die Investition.</p>';
    }

    function kostenHTML(state, v) {
        var K = root.PVCKosten;
        if (!K || !K.nachweise) return '';
        var nPV = K.nachweise(state.anlagen, Object.assign({}, v, { sp_aktiv: false }));
        var nSp = v.sp_aktiv ? K.nachweise(state.anlagen, v) : null;
        function block(n, titel) {
            if (!n.noetig) return '<p class="pvc-muted">' + esc(titel) + ': nicht angesetzt – ' + esc(n.grund) + '.</p>';
            return '<p><b>' + esc(titel) + ': ' + fmt(n.summe) + ' €</b> <span class="pvc-muted">(Spanne ' + fmt(n.aufstellung.spanneSumme.min) + '–' + fmt(n.aufstellung.spanneSumme.max) + ' €, ' + esc(n.grund) + ')</span></p>' +
                U.kostenTabelle(n.aufstellung, '');
        }
        var gleich = nSp && nSp.noetig === nPV.noetig && Math.abs(nSp.summe - nPV.summe) < 0.5;
        return '<h5>Kosten der Nachweise und Einrichtungen (Annahme)</h5>' +
            block(nPV, nSp && !gleich ? 'Varianten nur PV' : 'In den Gesamtvarianten') + (nSp && !gleich ? block(nSp, 'Varianten mit Speicher') : '') +
            '<p class="pvc-muted">Einmal je Liegenschaft, in den Varianten aller Teilanlagen; nicht in den Einzelvarianten der Teilanlagen.</p>';
    }

    function render(state, results) {
        var box = U.el('pvc-ne-karte');
        if (!box) return;
        var E = results && results.einordnung;
        if (!E || !(E.groessen.summePEmax > 0)) {
            box.innerHTML = '<p class="pvc-muted">' + (E ? 'Noch keine aktive Teilanlage – die Einordnung folgt aus der installierten Leistung.' : 'Regelwerksdaten nicht geladen.') + '</p>';
            return;
        }
        var v = P.getValues(state), g = E.groessen, k = E.klasse;
        var cls = k.zertifikat ? 'rot' : E.naechste && E.naechste.ampel === 'gelb' ? 'gelb' : 'gruen';
        var offen = {};
        Array.prototype.forEach.call(box.querySelectorAll('details[data-ne]'), function (d) { offen[d.getAttribute('data-ne')] = d.open; });
        function det(id, titel, inhalt, standardOffen) {
            var o = offen[id] === undefined ? standardOffen : offen[id];
            return '<details class="pvc-rechenweg pvc-report-open pvc-experte" data-ne="' + id + '"' + (o ? ' open' : '') + '><summary>' + esc(titel) + '</summary>' + inhalt + '</details>';
        }
        var html = '<div class="pvc-ne-kopf"><span class="pvc-ne-badge ' + cls + '">' + esc(k.zertifikat ? 'Anlagenzertifikat ' + k.typ + ' erforderlich' : 'NELEV: ' + E.kurz) + '</span>' +
            '<span class="pvc-ne-satz">' + esc(E.erlaeuterung) + '</span></div>';
        html += E.hinweise.filter(function (h) { return h.art === 'warn'; }).map(function (h) { return '<div class="pvc-note warn">' + esc(h.text) + '</div>'; }).join('');
        // Größen: AC für NELEV und TAR, DC für das EEG
        var groessen = '<div class="pvc-kpis pvc-ne-kpis">' +
            '<div class="pvc-kpi"><div class="k-label">ΣP_E,max (AC)</div><div class="k-value">' + fmt(g.summePEmax) + ' <small>kW</small></div><div class="k-sub">PV ' + fmt(g.pvAC) + (g.speicherKW ? ' + Speicher ' + fmt(g.speicherKW) : '') + (g.bestandKW ? ' + Bestand ' + fmt(g.bestandKW) : '') + ' kW</div></div>' +
            '<div class="pvc-kpi"><div class="k-label">P_AV,E (AC)</div><div class="k-value">' + fmt(g.pAVE) + ' <small>kW</small></div><div class="k-sub">' + (g.nulleinspeisung ? 'Nulleinspeisung' : g.begrenzt ? 'Einspeisegrenze' : 'ohne Grenze = ΣP_E,max') + '</div></div>' +
            '<div class="pvc-kpi"><div class="k-label">Modulleistung (DC)</div><div class="k-value">' + fmt(g.kWp, 1) + ' <small>kWp</small></div><div class="k-sub">maßgeblich für das EEG</div></div>' +
            '<div class="pvc-kpi"><div class="k-label">Regelwerk</div><div class="k-value pvc-ne-klein">' + esc(E.ausgabe.ausgabe.replace('VDE-AR-N ', '')) + '</div><div class="k-sub">Inbetriebnahme ' + g.ibnJahr + ', RfG-Typ ' + esc(E.rfg || '–') + '</div></div></div>' +
            '<p class="pvc-muted">NELEV und VDE-AR-N 4110 rechnen mit der Wirkleistung der Einheiten (AC, hier Wechselrichter = kWp ÷ DC/AC) – Speicher und weitere Erzeuger am selben Verknüpfungspunkt zählen mit. Das EEG rechnet mit der Modulleistung (DC).</p>';
        html += det('groessen', 'Größen und Leistungsachse', groessen + '<div class="pvc-ne-achse-box">' + achseSVG(E) + '</div>' + legendeHTML(E), true);
        html += det('schwellen', 'Schwellen mit Abstand (Ampel)', schwellenTabelle(E.schwellen.filter(function (x) { return x.art === 'netz'; })) + hebelHTML(E), true);
        html += det('nachweise', 'Nachweise und technische Einrichtungen', '<h5>Nachweise</h5>' + liste(E.nachweise) +
            (E.einrichtungen.length ? '<h5>Technische Einrichtungen nach ' + esc(E.ausgabe.ausgabe) + '</h5>' + liste(E.einrichtungen) : '<p class="pvc-muted">Unter ' + fmt(E.ausgabe.vollAbKW) + ' kW gelten die Anforderungen der VDE-AR-N 4105.</p>') +
            (k.zertifikat && E.ausgabe.einzelnachweis ? '<p class="pvc-muted">' + esc(E.ausgabe.einzelnachweis) + '.</p>' : '') +
            E.hinweise.filter(function (h) { return h.art === 'info'; }).map(function (h) { return '<div class="pvc-note">' + esc(h.text) + '</div>'; }).join('') + kostenHTML(state, v), !!k.zertifikat);
        var eeg = E.eeg.nichtRelevant ? '<p class="pvc-note">' + esc(E.eeg.nichtRelevant) + '</p>' : '';
        html += det('eeg', 'EEG-Schwellen (nur zur Information, DC)', eeg + (E.eeg.schwellen.length ? schwellenTabelle(E.eeg.schwellen) : '<p class="pvc-muted">Keine aktive Teilanlage.</p>'), false);
        html += '<p class="pvc-ne-haftung">' + esc(E.hinweis) + ' Regelwerksstand ' + esc(E.stand) + ' (' + esc(E.ausgabe.ausgabe) + (E.ausgabe.geprueft ? '' : ', ungeprüft') + ').</p>';
        box.className = 'pvc-ne-karte ampel-' + cls;
        box.innerHTML = html;
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3 – Ertrag der Teilanlagen (#12)                                    */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, A = root.PVCPV;
    if (!U || !A) return;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
    var FARBEN = ['#f59e0b', '#38bdf8', '#a78bfa', '#34d399', '#f472b6', '#fb923c', '#60a5fa', '#facc15', '#4ade80', '#c084fc'];
    var ERSATZ_HINWEIS = 'Ersatzmodell – PVGIS-Profile noch nicht erzeugt (tools/build_pv_profiles.py). Die Erträge sind eine Näherung aus Sonnenstand und Monatssummen der Globalstrahlung; für ein belastbares Ergebnis die PVGIS-Profile erzeugen.';

    function ergebnisVon(results, id) {
        var e = results && results.erzeugung;
        if (!e) return null;
        for (var i = 0; i < e.anlagen.length; i++) if (e.anlagen[i].id === id) return e.anlagen[i];
        return null;
    }

    // Ertragsspalten in der Übersichtstabelle (#11 stellt die Tabelle bereit)
    U.anlagenSpalten = (U.anlagenSpalten || []).concat([
        {
            titel: 'Ertrag Jahr 1 [kWh/a]',
            wert: function (a, r) { var e = ergebnisVon(r, a.id); return e ? fmt(e.ertragKWh) : '–'; },
            summe: function (s, r) { return r && r.erzeugung ? fmt(r.erzeugung.ertragKWh) : ''; }
        },
        {
            titel: 'Spez. Ertrag [kWh/kWp]',
            wert: function (a, r) { var e = ergebnisVon(r, a.id); return e ? fmt(e.spezKWhkWp) : '–'; },
            summe: function (s, r) { return r && r.erzeugung ? fmt(r.erzeugung.spezKWhkWp) : ''; }
        }
    ]);

    function hinweisHTML(e) {
        if (!e) return '';
        var t = '<b>Datengrundlage PV-Ertrag:</b> ' + esc(A.quelltext(e)) + '.';
        if (e.quelle === 'pvgis') {
            var p = e.index.pvgis || {};
            var tm = p.tmy_monate ? Object.keys(p.tmy_monate).map(function (m) { return MONATE[m - 1] + ' ' + p.tmy_monate[m]; }).join(', ') : '';
            t += ' Typisches Jahr aus den Monaten ' + esc(tm) + '. Profile ohne Verluste (loss = 0 %); Systemverluste, Verschattung, Wechselrichter-Kappung, Degradation und Standortfaktor rechnet der Analysator.';
            return '<div class="pvc-note">' + t + '</div>';
        }
        return '<div class="pvc-note warn"><b>' + esc(ERSATZ_HINWEIS.split(' – ')[0]) + '</b> – ' + esc(ERSATZ_HINWEIS.split(' – ').slice(1).join(' – ')) +
            (e.unvollstaendig ? ' (PVGIS-Index vorhanden, aber nicht alle Profildateien geladen.)' : '') + '</div>';
    }

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }

    /** Mittlerer Tagesgang (kW) eines Monats. */
    function tagesgang(stunden, monat) {
        var out = new Array(24).fill(0), n = 0;
        for (var i = 0; i < A.STUNDEN; i++) {
            if (A.MONAT_JE_STUNDE[i] !== monat) continue;
            out[i % 24] += stunden[i];
            if (i % 24 === 0) n++;
        }
        return out.map(function (x) { return n ? x / n : 0; });
    }

    function render(state, results) {
        var e = results && results.erzeugung;
        var hin = U.el('pvc-erz-hinweis');
        if (hin) hin.innerHTML = hinweisHTML(e);
        var rep = U.el('pvc-report-erz');
        if (rep) rep.innerHTML = hinweisHTML(e);
        var box = U.el('pvc-erz-kpis');
        if (!box || !e) return;
        var hinweise = [];
        e.anlagen.forEach(function (r) { r.hinweise.forEach(function (h) { if (hinweise.indexOf(h) < 0) hinweise.push(h); }); });
        box.innerHTML =
            kpi('PV-Ertrag Jahr 1', fmt(e.ertragKWh), 'kWh/a', fmt(e.kWp, 1) + ' kWp aktiv', e.quelle === 'pvgis' ? 'good' : 'warn') +
            kpi('Spezifischer Ertrag', fmt(e.spezKWhkWp), 'kWh/kWp', 'nach Verlusten, Verschattung und Kappung') +
            kpi('Höchste PV-Leistung', fmt(e.spitzeKW, 1), 'kW', 'Stundenmittel, Summe aller Teilanlagen (AC)') +
            kpi('Wechselrichter-Kappung', fmt(e.kappungKWh), 'kWh/a', e.ertragKWh + e.kappungKWh > 0 ? fmt(e.kappungKWh / (e.ertragKWh + e.kappungKWh) * 100, 1) + ' % des DC-Ertrags' : '');
        if (hinweise.length) box.innerHTML += '<div class="pvc-note warn" style="grid-column:1/-1">' + hinweise.map(esc).join('<br>') + '</div>';

        var nar = U.el('pvc-erz-narrativ');
        if (nar) {
            if (!e.anlagen.length) nar.innerHTML = 'Noch keine aktive Teilanlage – ohne Anlage gibt es keinen Ertrag.';
            else {
                var so = e.monate.slice(3, 9).reduce(function (a, b) { return a + b; }, 0);
                nar.innerHTML = 'Die ' + e.anlagen.length + ' aktive' + (e.anlagen.length > 1 ? 'n Teilanlagen' : ' Teilanlage') + ' mit zusammen ' + fmt(e.kWp, 1) +
                    ' kWp erzeugen im ersten Betriebsjahr rund <b>' + fmt(e.ertragKWh) + ' kWh</b> (' + fmt(e.spezKWhkWp) + ' kWh/kWp). ' +
                    fmt(e.ertragKWh > 0 ? so / e.ertragKWh * 100 : 0) + ' % davon fallen von April bis September an. ' +
                    'Wie viel davon in der Liegenschaft selbst verbraucht wird und welche Spitze verbleibt, zeigt die Energiebilanz weiter unten. ' +
                    (Math.abs((Number(root.PVCParams.getValue(state, 'erz_standortfaktor')) || 1) - 1) > 1e-9 ? 'Standortfaktor ' + fmt(root.PVCParams.getValue(state, 'erz_standortfaktor'), 2) + ' gegenüber Hannover berücksichtigt. ' : '') +
                    (e.quelle === 'pvgis' ? '' : '<b>Achtung:</b> Näherung aus dem Ersatzmodell, nicht aus PVGIS.');
            }
        }
        if (!root.Chart) return;
        var namen = {};
        state.anlagen.forEach(function (a) { namen[a.id] = a.name || A.TYPEN[a.typ].label; });

        var cm = U.el('pvc-erz-monate');
        if (cm) {
            var ds = e.anlagen.map(function (r, i) {
                return { label: namen[r.id], data: r.monate, backgroundColor: FARBEN[i % FARBEN.length], borderWidth: 0, stack: 'pv' };
            });
            var om = U.chartOptions({ yTitle: 'Ertrag [kWh]', unit: 'kWh' });
            om.scales.x.stacked = true; om.scales.y.stacked = true;
            if (charts.monate) { charts.monate.data = { labels: MONATE, datasets: ds }; charts.monate.options = om; charts.monate.update('none'); }
            else charts.monate = new root.Chart(cm.getContext('2d'), { type: 'bar', data: { labels: MONATE, datasets: ds }, options: om });
            var c1 = U.el('pvc-erz-monate-caption');
            if (c1) c1.textContent = 'Monatlicher PV-Ertrag im ersten Betriebsjahr, gestapelt nach Teilanlage (AC, nach Verlusten und Kappung).';
        }
        var ct = U.el('pvc-erz-tag');
        if (ct) {
            var labels = []; for (var h = 0; h < 24; h++) labels.push((h < 10 ? '0' : '') + h + ':00');
            var dt = [
                { label: 'Juni', data: tagesgang(e.stunden, 5), borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.15)', fill: true, pointRadius: 0, borderWidth: 2, tension: 0.3 },
                { label: 'März', data: tagesgang(e.stunden, 2), borderColor: '#34d399', fill: false, pointRadius: 0, borderWidth: 1.5, tension: 0.3 },
                { label: 'Dezember', data: tagesgang(e.stunden, 11), borderColor: '#38bdf8', fill: false, pointRadius: 0, borderWidth: 1.5, tension: 0.3 }
            ];
            var ot = U.chartOptions({ yTitle: 'Leistung [kW]', xTicks: 8, decimals: 1 });
            if (charts.tag) { charts.tag.data = { labels: labels, datasets: dt }; charts.tag.update('none'); }
            else charts.tag = new root.Chart(ct.getContext('2d'), { type: 'line', data: { labels: labels, datasets: dt }, options: ot });
            var c2 = U.el('pvc-erz-tag-caption');
            if (c2) c2.textContent = 'Mittlerer Tagesgang aller aktiven Teilanlagen (Stundenmittel, MEZ ohne Sommerzeit). Ost-West-Anlagen liefern einen breiteren, flacheren Verlauf als Südanlagen.';
        }
    }

    U.ERSATZ_HINWEIS = ERSATZ_HINWEIS;
    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 3 – Energiebilanz Last × Erzeugung (#13)                            */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, M = root.PVCMath, P = root.PVCParams, A = root.PVCPV;
    if (!U || !M) return;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
    var F = { last: '#94a3b8', pv: '#f59e0b', bezug: '#38bdf8', ev: '#34d399', ein: '#a78bfa', ab: '#f87171' };

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }
    function pct(x) { return fmt(x * 100, 1) + ' %'; }
    function eur(x) { return fmt(x, 0) + ' €'; }

    /** Zeitpunkt eines Simulationsschritts als Text (Datum, Uhrzeit MEZ). */
    function zeitpunkt(prof, i) {
        var spD = Math.round(24 / prof.schrittH);
        var d = Math.floor(i / spD), min = Math.round((i % spD) * prof.schrittH * 60);
        var t = prof.tage && prof.tage[d];
        var hh = Math.floor(min / 60), mm = min % 60;
        var wt = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
        return (t ? wt[t.wochentag] + ' ' + P.formatDate(t.iso) : 'Tag ' + (d + 1)) + ', ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm + ' Uhr';
    }

    function spitzeHTML(b, prof, results) {
        var red = b.spitzeVorherKW - b.spitzeNachherKW;
        var lgK = results.liegenschaft;
        var synth = prof.quelle !== 'lastgang';
        var t;
        if (red < 0.5) {
            t = '<b>Die PV senkt die Jahreshöchstleistung nicht.</b> Die Spitze tritt am ' + esc(zeitpunkt(prof, b.spitzeVorherIndex)) + ' auf; die PV liefert dann ' +
                fmt(b.pvBeiSpitzeVorherKW, 1) + ' kW. Der Leistungspreis bleibt unverändert.';
        } else {
            t = '<b>Die PV senkt die Jahreshöchstleistung um ' + fmt(red / b.spitzeVorherKW * lgK.peakKW, 1) + ' kW</b> (von ' + fmt(lgK.peakKW, 1) + ' auf ' + fmt(b.mit.hoechstleistungKW, 1) + ' kW). ' +
                'Die bisherige Spitze lag am ' + esc(zeitpunkt(prof, b.spitzeVorherIndex)) + ' (PV dann ' + fmt(b.pvBeiSpitzeVorherKW, 1) + ' kW); ' +
                (b.spitzeNachherIndex === b.spitzeVorherIndex ? 'sie bleibt die höchste ' + (prof.schrittH < 1 ? 'Viertelstunde' : 'Stunde') + ' des Jahres, nur um die PV-Leistung vermindert.'
                    : 'die neue Spitze liegt am ' + esc(zeitpunkt(prof, b.spitzeNachherIndex)) + '.');
        }
        if (synth) t += ' <i>Mit dem synthetischen Lastprofil ist die Lage der Spitze nur grob bekannt – für eine belastbare Aussage den gemessenen ¼-h-Lastgang importieren (Tab 1).</i>';
        return '<div class="pvc-note' + (red < 0.5 ? ' warn' : '') + '">' + t + '</div>';
    }

    function netzkostenHTML(v) {
        if (!v) return '';
        return '<h5>Netzkosten ohne und mit PV</h5><table class="comparison-table pvc-netz-table"><thead><tr><th>Bestandteil</th><th>ohne PV [€/a]</th><th>mit PV [€/a]</th><th>Vorteil [€/a]</th></tr></thead><tbody>' +
            v.zeilen.map(function (z) {
                return '<tr><td>' + esc(z.label) + '</td><td class="num">' + eur(z.ohneEUR) + '</td><td class="num">' + eur(z.mitEUR) + '</td><td class="num">' + eur(z.vorteilEUR) + '</td></tr>';
            }).join('') +
            '<tr class="pvc-sum-row"><td>Summe</td><td class="num">' + eur(v.ohne.summeEUR) + '</td><td class="num">' + eur(v.mit.summeEUR) + '</td><td class="num">' + eur(v.vorteilEUR) + '</td></tr></tbody></table>' +
            '<p class="pvc-chart-caption">Tarif ' + (v.ohne.netzentgelt.stufe === 'ab' ? 'ab' : 'unter') + ' 2.500 h ohne PV, ' + (v.mit.netzentgelt.stufe === 'ab' ? 'ab' : 'unter') + ' 2.500 h mit PV' +
            (v.tarifwechsel ? ' – <b>Tarifwechsel</b>.' : '.') + ' Netzentgelt-Vorteil je eingesparter kWh: ' + fmt(v.netzentgeltVorteilCtJeKWh, 2) + ' ct/kWh, gesamt ' + fmt(v.gesamtVorteilCtJeKWh, 2) +
            ' ct/kWh. Ohne Energiebeschaffung und Einspeiseerlöse (siehe Tab 5 und 6).</p>';
    }

    function beitraegeHTML(b, state) {
        if (!b.beitraege || !b.beitraege.length) return '';
        var namen = {};
        state.anlagen.forEach(function (a) { namen[a.id] = a.name || A.TYPEN[a.typ].label; });
        return '<h5>Beitrag je Teilanlage (inkrementell)</h5><table class="comparison-table pvc-netz-table"><thead><tr><th>Teilanlage</th><th>Erzeugung [kWh/a]</th><th>Eigenverbrauch [kWh/a]</th><th>EV-Quote</th><th>Einspeisung [kWh/a]</th><th>Spitze − [kW]</th></tr></thead><tbody>' +
            b.beitraege.map(function (r) {
                return '<tr><td>' + esc(namen[r.id] || r.id) + '</td><td class="num">' + fmt(r.erzeugungKWh) + '</td><td class="num">' + fmt(r.eigenverbrauchKWh) + '</td><td class="num">' + pct(r.eigenverbrauchsquote) +
                    '</td><td class="num">' + fmt(r.einspeisungKWh) + '</td><td class="num">' + fmt(r.spitzeMinusKW, 1) + '</td></tr>';
            }).join('') + '</tbody></table>' +
            '<p class="pvc-chart-caption">Inkrementell: Bilanz mit allen aktiven Teilanlagen minus Bilanz ohne die jeweilige Teilanlage. Die Summe der Beiträge kann von der Gesamtbilanz abweichen, weil sich Teilanlagen den Eigenverbrauch teilen.</p>';
    }

    function verlaufHTML(b) {
        if (!b.verlauf) return '';
        return '<h5>Degradation: Neusimulation in Stützjahren</h5><table class="comparison-table pvc-netz-table"><thead><tr><th>Betriebsjahr</th><th>Erzeugung [kWh/a]</th><th>Eigenverbrauch [kWh/a]</th><th>Einspeisung [kWh/a]</th><th>Netzbezug [kWh/a]</th></tr></thead><tbody>' +
            b.verlauf.map(function (j) {
                return '<tr><td>' + j.jahr + '</td><td class="num">' + fmt(j.erzeugungKWh) + '</td><td class="num">' + fmt(j.eigenverbrauchKWh) + '</td><td class="num">' + fmt(j.einspeisungKWh) + '</td><td class="num">' + fmt(j.netzbezugKWh) + '</td></tr>';
            }).join('') + '</tbody></table><p class="pvc-chart-caption">Zwischen den Stützjahren linear interpoliert (Grundlage für die Wirtschaftlichkeit).</p>';
    }

    function chart(id, cfg) {
        var c = U.el(id);
        if (!c || !root.Chart) return;
        if (charts[id]) { charts[id].data = cfg.data; charts[id].options = cfg.options; charts[id].update('none'); }
        else charts[id] = new root.Chart(c.getContext('2d'), cfg);
    }
    function caption(id, t) { var c = U.el(id); if (c) c.textContent = t; }

    function leeren() {
        ['pvc-bil-spitze', 'pvc-bil-kpis', 'pvc-bil-narrativ', 'pvc-bil-netzkosten', 'pvc-bil-beitraege', 'pvc-bil-verlauf'].forEach(function (id) { var e = U.el(id); if (e) e.innerHTML = ''; });
    }

    function render(state, results) {
        var box = U.el('pvc-bil-kpis');
        if (!box) return;
        var b = results.bilanz, prof = results.lastprofil;
        if (!b) {
            leeren();
            var grund = [];
            if (!prof || !prof.ok) grund.push('Das Lastprofil aus Tab 1 ist ungültig' + (prof && prof.hinweise && prof.hinweise.length ? ': ' + prof.hinweise.join(' ') : '.'));
            if (!results.erzeugung || !results.erzeugung.anlagen.length) grund.push('Es ist keine aktive PV-Teilanlage vorhanden.');
            box.innerHTML = '<div class="pvc-note danger" style="grid-column:1/-1"><b>Energiebilanz nicht berechnet.</b> ' + esc(grund.join(' ') || 'Lastprofil (Tab 1) oder aktive Teilanlage fehlt.') +
                ' Die Diagramme dieses Abschnitts zeigen deshalb keine aktuellen Daten.</div>';
            return;
        }
        var lgK = results.liegenschaft, v = results.netz && results.netz.vergleich;
        U.el('pvc-bil-spitze').innerHTML = spitzeHTML(b, prof, results);
        var hV = lgK.benutzungsdauerH, hN = b.mit.benutzungsdauerH;
        box.innerHTML =
            kpi('Eigenverbrauchsquote', pct(b.eigenverbrauchsquote), '', fmt(b.eigenverbrauchKWh) + ' kWh/a von ' + fmt(b.erzeugungKWh) + ' kWh/a', 'good') +
            kpi('Autarkiegrad', pct(b.autarkiegrad), '', 'Anteil PV am Verbrauch') +
            kpi('Netzbezug mit PV', fmt(b.mit.netzbezugKWh), 'kWh/a', '−' + fmt(b.eigenverbrauchKWh) + ' kWh/a') +
            kpi('Einspeisung', fmt(b.einspeisungKWh), 'kWh/a', 'höchste Einspeiseleistung ' + fmt(b.hoechsteEinspeisungKW, 1) + ' kW') +
            kpi('Abregelung', fmt(b.abregelungKWh), 'kWh/a', 'Einspeisegrenze ' + (isFinite(b.grenzeKW) ? fmt(b.grenzeKW, 1) + ' kW' : 'keine'), b.abregelungKWh > 0 ? 'warn' : '') +
            kpi('Jahreshöchstleistung', fmt(lgK.peakKW, 1) + ' → ' + fmt(b.mit.hoechstleistungKW, 1), 'kW', b.spitzeVorherKW - b.spitzeNachherKW < 0.5 ? 'PV senkt die Spitze nicht' : 'Spitze sinkt') +
            kpi('Benutzungsdauer', fmt(hV) + ' → ' + fmt(hN), 'h/a', 'Tarif ' + (hV >= 2500 ? 'ab' : 'unter') + ' → ' + (hN >= 2500 ? 'ab' : 'unter') + ' 2.500 h', (hV >= 2500) !== (hN >= 2500) ? 'warn' : '') +
            (v ? kpi('Netzkosten-Vorteil', fmt(v.vorteilEUR), '€/a', 'davon Netzentgelt ' + eur(v.vorteilNetzentgeltEUR) + ', Umlagen/Steuern ' + eur(v.vorteilUmlagenEUR), 'good') : '');

        U.el('pvc-bil-netzkosten').innerHTML = netzkostenHTML(v);
        U.el('pvc-bil-beitraege').innerHTML = beitraegeHTML(b, state);
        U.el('pvc-bil-verlauf').innerHTML = verlaufHTML(b);

        var nar = U.el('pvc-bil-narrativ');
        if (nar) {
            var t = 'Von ' + fmt(b.erzeugungKWh) + ' kWh PV-Strom im ersten Jahr verbraucht die Liegenschaft <b>' + pct(b.eigenverbrauchsquote) + '</b> selbst; das deckt ' + pct(b.autarkiegrad) + ' des Verbrauchs. ';
            t += b.einspeisungKWh > 0 ? fmt(b.einspeisungKWh) + ' kWh werden eingespeist' + (b.abregelungKWh > 0 ? ', ' + fmt(b.abregelungKWh) + ' kWh wegen der Einspeisegrenze abgeregelt. ' : '. ') : 'Es wird praktisch nichts eingespeist. ';
            t += 'Der Netzbezug sinkt auf ' + fmt(b.mit.netzbezugKWh) + ' kWh/a; die Benutzungsdauer ' + (hN < hV ? 'fällt' : 'ändert sich') + ' von ' + fmt(hV) + ' auf ' + fmt(hN) + ' h/a. ';
            if ((hV >= 2500) && (hN < 2500)) t += '<b>Die 2.500-h-Grenze wird unterschritten</b>: Es gilt der Tarif mit hohem Arbeits- und niedrigem Leistungspreis (Knick, kein Sprung in den Kosten). ';
            if (v) t += 'Bei Netzentgelten, Umlagen und Steuern spart die Liegenschaft rund <b>' + eur(v.vorteilEUR) + ' pro Jahr</b>, im Mittel ' + fmt(v.gesamtVorteilCtJeKWh, 2) + ' ct je eingesparter kWh.';
            nar.innerHTML = t;
        }

        // Monatsbilanz
        var mon = b.monate;
        var om = U.chartOptions({ yTitle: 'Energie [kWh]', unit: 'kWh' });
        om.scales.x.stacked = true; om.scales.y.stacked = true;
        chart('pvc-bil-monate', {
            type: 'bar', options: om,
            data: {
                labels: MONATE, datasets: [
                    { label: 'Eigenverbrauch', data: mon.map(function (m) { return m.eigenverbrauch; }), backgroundColor: F.ev, stack: 'last' },
                    { label: 'Netzbezug', data: mon.map(function (m) { return m.netzbezug; }), backgroundColor: F.bezug, stack: 'last' },
                    { label: 'Einspeisung', data: mon.map(function (m) { return m.einspeisung; }), backgroundColor: F.ein, stack: 'pv' },
                    { label: 'Abregelung', data: mon.map(function (m) { return m.abregelung; }), backgroundColor: F.ab, stack: 'pv' }
                ]
            }
        });
        caption('pvc-bil-monate-caption', 'Monatsbilanz: linker Balken = Verbrauch (Eigenverbrauch + Netzbezug), rechter Balken = PV-Überschuss (Einspeisung + Abregelung).');

        // Dauerlinie Netzbezug
        var dv = M.dauerlinie(prof.werte, prof.schrittH, 300), dn = M.dauerlinie(b.netzbezugReihe, prof.schrittH, 300);
        var od = U.chartOptions({ yTitle: 'Netzbezug [kW]', xTitle: 'Stunden im Jahr [h]' });
        od.scales.x.type = 'linear'; od.scales.x.max = 8760;
        od.scales.x.ticks.callback = function (x) { return fmt(x); };
        od.plugins.tooltip.callbacks.title = function (c) { return fmt(c[0].parsed.x) + ' h'; };
        chart('pvc-bil-dauer', {
            type: 'line', options: od,
            data: {
                datasets: [
                    { label: 'ohne PV', data: dv.map(function (p) { return { x: p.h, y: p.kw }; }), borderColor: F.last, pointRadius: 0, borderWidth: 2, fill: false },
                    { label: 'mit PV', data: dn.map(function (p) { return { x: p.h, y: p.kw }; }), borderColor: F.bezug, pointRadius: 0, borderWidth: 2, fill: false }
                ]
            }
        });
        caption('pvc-bil-dauer-caption', 'Dauerlinie des Netzbezugs: alle ' + (prof.schrittH < 1 ? 'Viertelstunden' : 'Stunden') + ' des Jahres nach Höhe sortiert. Ganz links die Jahreshöchstleistung – sie bestimmt den Leistungspreis.');

        // typische Tage
        var tage = prof.tage || [];
        function tagbild(id, capId, monate, titel) {
            var filt = function (d) { return tage[d] && monate.indexOf(tage[d].monat) >= 0 && tage[d].typ === 'werktag'; };
            var pvR = new Float64Array(prof.werte.length), spH = Math.round(1 / prof.schrittH);
            for (var i = 0; i < pvR.length; i++) pvR[i] = results.erzeugung.stunden[Math.floor(i / spH)] || 0;
            var labels = []; for (var h = 0; h < 24; h++) labels.push((h < 10 ? '0' : '') + h + ':00');
            chart(id, {
                type: 'line', options: U.chartOptions({ yTitle: 'Leistung [kW]', xTicks: 8, decimals: 1 }),
                data: {
                    labels: labels, datasets: [
                        { label: 'Last', data: M.mittlererTag(prof.werte, prof.schrittH, filt), borderColor: F.last, pointRadius: 0, borderWidth: 2, fill: false },
                        { label: 'PV', data: M.mittlererTag(pvR, prof.schrittH, filt), borderColor: F.pv, backgroundColor: 'rgba(245,158,11,0.15)', pointRadius: 0, borderWidth: 2, fill: true },
                        { label: 'Netzbezug', data: M.mittlererTag(b.netzbezugReihe, prof.schrittH, filt), borderColor: F.bezug, pointRadius: 0, borderWidth: 2, borderDash: [5, 3], fill: false }
                    ]
                }
            });
            caption(capId, titel + ': Mittel aller Werktage, Stundenwerte MEZ ohne Sommerzeit.');
        }
        tagbild('pvc-bil-sommer', 'pvc-bil-sommer-caption', [6, 7, 8], 'Typischer Sommertag (Juni–August)');
        tagbild('pvc-bil-winter', 'pvc-bil-winter-caption', [12, 1, 2], 'Typischer Wintertag (Dezember–Februar)');
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 4 – Batteriespeicher (#14)                                          */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, S = root.PVCSpeicher, P = root.PVCParams, M = root.PVCMath;
    if (!U || !S) return;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var F = { last: '#94a3b8', pv: '#f59e0b', bezug: '#38bdf8', soc: '#34d399', lad: '#a78bfa', ent: '#f472b6' };

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }
    function pct(x) { return fmt(x * 100, 1) + ' %'; }
    function eur(x) { return fmt(x, 0) + ' €'; }
    function chart(id, cfg) {
        var c = U.el(id);
        if (!c || !root.Chart) return;
        if (charts[id]) { charts[id].data = cfg.data; charts[id].options = cfg.options; charts[id].update('none'); }
        else charts[id] = new root.Chart(c.getContext('2d'), cfg);
    }
    function caption(id, t) { var c = U.el(id); if (c) c.textContent = t; }

    /** Tabelle ohne Anlage | nur PV | PV + Speicher. */
    function vergleichHTML(results, sp) {
        var lg = results.liegenschaft;
        var spalten = [
            { titel: 'ohne PV und Speicher', sim: null, mit: { netzbezugKWh: lg.verbrauchKWh, hoechstleistungKW: lg.peakKW, benutzungsdauerH: lg.benutzungsdauerH }, v: null },
            { titel: 'nur PV', sim: sp.nurPV.sim, mit: sp.nurPV.mit, v: sp.nurPV.vergleich }
        ];
        if (sp.ohnePreis) spalten.push({ titel: 'PV + Speicher (Eigenverbrauch)', sim: sp.ohnePreis.sim, mit: sp.ohnePreis.mit, v: sp.ohnePreis.vergleich });
        spalten.push({ titel: sp.ohnePreis ? 'PV + Speicher (Preisoptimierung)' : 'PV + Speicher', sim: sp.sim, mit: sp.mit, v: sp.vergleich });
        var zeilen = [
            ['Netzbezug [kWh/a]', function (c) { return fmt(c.mit.netzbezugKWh); }],
            ['Jahreshöchstleistung [kW]', function (c) { return fmt(c.mit.hoechstleistungKW, 1); }],
            ['Benutzungsdauer [h/a]', function (c) { return fmt(c.mit.benutzungsdauerH) + ' (' + (c.mit.benutzungsdauerH >= 2500 ? 'ab' : 'unter') + ' 2.500 h)'; }],
            ['Eigenverbrauchsquote', function (c) { return c.sim && c.sim.erzeugungKWh > 0 ? pct(c.sim.eigenverbrauchsquote) : '–'; }],
            ['Autarkiegrad', function (c) { return c.sim ? pct(c.sim.autarkiegrad) : '–'; }],
            ['Einspeisung [kWh/a]', function (c) { return c.sim ? fmt(c.sim.einspeisungKWh) : '–'; }],
            ['Abregelung [kWh/a]', function (c) { return c.sim ? fmt(c.sim.abregelungKWh) : '–'; }],
            ['Ladung aus dem Netz [kWh/a]', function (c) { return c.sim && c.sim.mitSpeicher ? fmt(c.sim.ladungNetzKWh) : '–'; }],
            ['Netzkosten [€/a]', function (c) { return c.v ? eur(c.v.mit.summeEUR) : results.netz ? eur(results.netz.ohne.summeEUR) : '–'; }],
            ['Vorteil gegenüber heute [€/a]', function (c) { return c.v ? eur(c.v.vorteilEUR) : '–'; }]
        ];
        return '<table class="comparison-table pvc-netz-table"><thead><tr><th></th>' + spalten.map(function (c) { return '<th>' + esc(c.titel) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + '</td>' + spalten.map(function (c) { return '<td class="num">' + z[1](c) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table><p class="pvc-chart-caption">Netzkosten = Netzentgelte, Umlagen, Steuern und Messstellenbetrieb (ohne Energiebeschaffung und Einspeiseerlöse – diese in Tab 5 und 6).</p>';
    }

    function beitraegeHTML(sp) {
        if (!sp.beitraege.length) return '<div class="pvc-note warn">Keine Strategie gewählt – der Speicher bleibt ungenutzt.</div>';
        return '<h5>Beitrag je Strategie (nacheinander hinzugenommen)</h5><table class="comparison-table pvc-netz-table"><thead><tr><th>Strategie</th><th>Eigenverbrauch + [kWh/a]</th><th>Netzbezug − [kWh/a]</th><th>Spitze − [kW]</th><th>Entladung [kWh/a]</th>' +
            '<th>Netzkosten-Vorteil [€/a]</th><th>Energiewert [€/a]</th><th>Summe [€/a]</th></tr></thead><tbody>' +
            sp.beitraege.map(function (b) {
                return '<tr><td>' + esc(b.label) + '</td><td class="num">' + fmt(b.eigenverbrauchPlusKWh) + '</td><td class="num">' + fmt(b.netzbezugMinusKWh) + '</td><td class="num">' + fmt(b.spitzeMinusKW, 1) +
                    '</td><td class="num">' + fmt(b.entladungKWh) + '</td><td class="num">' + eur(b.vorteilEUR) + '</td><td class="num">' + eur(b.energieEUR || 0) + '</td><td class="num"><b>' + eur(b.gesamtEUR !== undefined ? b.gesamtEUR : b.vorteilEUR) + '</b></td></tr>';
            }).join('') + '</tbody></table><p class="pvc-chart-caption">Reihenfolge Reserve → Peak Shaving → Eigenverbrauch → Preisoptimierung; jede Zeile zeigt, was die Strategie zu den vorherigen hinzufügt. ' +
            'Die Preisoptimierung steht daher am Ende: ihr Beitrag ist der Mehrwert gegenüber dem Betrieb ohne sie (beim Fahren hat sie Vorrang vor dem Eigenverbrauch). ' +
            'Energiewert = zusätzlich vermiedener bzw. verschobener Energiebezug nach dem Energiepreis-Modell in Tab 5; Netzkosten-Vorteil = Netzentgelte, Umlagen und Steuern.</p>';
    }

    function verlaufHTML(sp) {
        if (!sp.verlauf) return '';
        return '<h5>Alterung und Ersatz: Neusimulation in Stützjahren</h5><table class="comparison-table pvc-netz-table"><thead><tr><th>Betriebsjahr</th><th>Kapazität [kWh]</th><th>Vollzyklen</th><th>Eigenverbrauch [kWh/a]</th><th>Netzbezug [kWh/a]</th><th>Spitze [kW]</th><th>Vorteil [€/a]</th></tr></thead><tbody>' +
            sp.verlauf.map(function (j) {
                return '<tr><td>' + j.jahr + '</td><td class="num">' + fmt(j.kapazitaetKWh) + '</td><td class="num">' + fmt(j.vollzyklen) + '</td><td class="num">' + fmt(j.eigenverbrauchKWh) +
                    '</td><td class="num">' + fmt(j.netzbezugKWh) + '</td><td class="num">' + fmt(j.spitzeNachherKW, 1) + '</td><td class="num">' + eur(j.vorteilEUR) + '</td></tr>';
            }).join('') + '</tbody></table><p class="pvc-chart-caption">PV-Degradation und Speicheralterung (kalendarisch und zyklisch); nach ' + fmt(sp.kosten.lebensdauerA) +
            ' Jahren wird der Speicher ersetzt. Zwischen den Stützjahren linear interpoliert.</p>';
    }

    var HINWEIS_NOTSTROM = 'Notstrom- bzw. Inselbetrieb braucht passende Hardware (Netztrennung, Schwarzstartfähigkeit, Ersatznetzbildung, Schutzkonzept). Hier wird nur der vorgehaltene Energieinhalt bewertet, kein echter Netzausfall simuliert.';

    /** Auswertung der Reserve-Strategie (#16). */
    function reserveHTML(sp, results) {
        var r = sp.sim.reserve, k = sp.reserveKosten;
        if (!r) return '';
        var tage = results.lastprofil.tage || [];
        var liste = r.verfehlt.slice(0, 12).map(function (f) { return tage[f.tag] ? P.formatDate(tage[f.tag].iso) : 'Tag ' + (f.tag + 1); }).join(', ');
        var cfgR = sp.cfg.reserve;
        return '<h5>Reserve / Backup</h5><div class="pvc-kpis">' +
            kpi('Reserve zur Zieluhrzeit', fmt(r.zielKWh), 'kWh', fmt(r.zielSoc * 100) + ' % um ' + (cfgR.uhrzeit < 10 ? '0' : '') + cfgR.uhrzeit + ':00 Uhr') +
            kpi('Ziel erreicht', fmt(r.tageAktiv - r.tageVerfehlt) + ' von ' + fmt(r.tageAktiv), 'Tagen', r.tageVerfehlt ? fmt(r.tageVerfehlt) + ' Tage verfehlt' : 'an jedem Tag', r.tageVerfehlt ? 'warn' : 'good') +
            kpi('Überbrückbare Zeit', r.ueberbrueckungH === null ? '–' : fmt(r.ueberbrueckungH, 1), 'h', 'bei ' + fmt(cfgR.notlastKW) + ' kW Notlast (Reserve bis Mindest-Ladezustand)') +
            (k ? kpi('Kosten der Reserve', fmt(k.mehrkostenEUR), '€/a', 'entgangener Eigenverbrauch ' + fmt(k.entgangenerEigenverbrauchKWh) + ' kWh · Netzladung ' + fmt(k.netzladungKWh) + ' kWh', k.mehrkostenEUR > 0 ? 'warn' : '') : '') +
            '</div>' +
            (r.tageVerfehlt ? '<div class="pvc-note warn">Ziel verfehlt am ' + esc(liste) + (r.tageVerfehlt > 12 ? ' und an ' + fmt(r.tageVerfehlt - 12) + ' weiteren Tagen' : '') +
                (cfgR.netz ? '.' : '. Mit „Nachladen aus dem Netz“ wird das Ziel an jedem Tag erreicht.') + '</div>' : '') +
            '<p class="pvc-chart-caption">Kosten der Reserve = Netzkosten mit Reserve minus Netzkosten mit gleicher Konfiguration ohne Reserve (entgangener Eigenverbrauch, Netzladung; ohne Energiebeschaffung). ' +
            (cfgR.netz ? 'Nachgeladen wird so spät wie möglich, damit PV-Überschuss Vorrang hat.' : 'Ohne Netzladung nutzt der Speicher die Reserve nur, soweit PV-Überschuss sie bis zur Zieluhrzeit wieder füllt (ideale Prognose).') + '</p>' +
            '<div class="pvc-note">' + esc(HINWEIS_NOTSTROM) + '</div>';
    }

    /* ---------- Preisoptimierung am Spotmarkt (#38) ---------- */
    var MONATE_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
    function ctW(x, n) { return x === null || x === undefined || !isFinite(x) ? '–' : fmt(x, n === undefined ? 2 : n); }

    /** Auswertung der Preisoptimierung: Kennzahlen, Vergleich mit dem Eigenverbrauch, Monate, Referenzjahre. */
    function preisHTML(sp, results, state) {
        if (!P.getValue(state, 'sp_strat_preis')) return '';
        var x = sp.sim, r = x.preis, cp = sp.cfg.preis;
        if (!cp || !r) {
            return '<h5>Preisoptimierung (Spotmarkt)</h5><div class="pvc-note warn"><b>Preisoptimierung gewählt, aber ohne Wirkung:</b> Beim Energiepreis-Modell „Festpreis“ ist jede kWh zu jeder Stunde gleich viel wert – ' +
                'zeitliches Verschieben brächte nur Verluste. Die Strategie bleibt deshalb aus. Für die Bewertung in Tab 5 „Spotprofil“ oder „Strukturierte Beschaffung (Termin + Spot)“ wählen.</div>';
        }
        var op = sp.ohnePreis, mw = sp.preisMehrwertEUR, al = sp.alterung, skala = sp.skala || 1;
        var eta = sp.cfg.eta, wAC = cp.verschleissCt * Math.sqrt(eta) + cp.minSpreadCt;
        var html = '<h5>Preisoptimierung (Spotmarkt)</h5><div class="pvc-kpis">' +
            kpi('Mehrwert der Preisoptimierung', fmt(mw), '€/a', 'Jahr 1, Energie und Netzkosten, gegenüber dem gleichen Speicher im Eigenverbrauch', mw > 0 ? 'good' : 'warn') +
            kpi('In teuren Stunden entladen', fmt(r.entladungKWh), 'kWh/a', 'davon vorher aus dem Netz geladen ' + fmt(r.netzladungKWh) + ' kWh an ' + fmt(r.tageMitNetzladung) + ' Tagen') +
            kpi('Mittlerer Preisabstand', ctW(r.spreadCt), 'ct/kWh', 'Börsenpreis beim Entladen ' + ctW(r.entladepreisCt) + ' − beim Laden ' + ctW(r.ladepreisCt) + ' ct/kWh', '',
                U.info('preisabstand', { entladepreisCt: r.entladepreisCt, ladepreisCt: r.ladepreisCt })) +
            kpi('Fahrschwelle je geladener kWh', fmt(wAC, 2), 'ct/kWh', 'Verschleiß ' + fmt(cp.verschleissCt, 1) + ' ct je entladener kWh + Mindest-Spread ' + fmt(cp.minSpreadCt, 1) + ' ct; dazu die Verluste (Wirkungsgrad ' +
                fmt(eta * 100) + ' %) auf Energie und ' + fmt(cp.nebenkostenCt, 2) + ' ct Netzentgelt/Umlagen', '', U.info('fahrschwelle', { schwelleCt: wAC, eta: eta })) +
            kpi('Vollzyklen', fmt(x.vollzyklen), '1/a', 'ohne Preisoptimierung ' + fmt(op ? op.sim.vollzyklen : 0) + (al && isFinite(al.zyklenfestigkeit) ? ' · Zyklenfestigkeit ≈ ' + fmt(al.zyklenfestigkeit) + ' bis 80 %' : ''),
                al && al.ueberschritten ? 'warn' : '') +
            '</div>';
        // Vergleich der Betriebsweisen
        if (op) {
            var spalten = [{ t: 'Eigenverbrauch (ohne Preisoptimierung)', s: op.sim, m: op.mit, e: op.speicherEnergieEUR, n: op.speicherVorteilEUR || 0 },
                { t: 'mit Preisoptimierung', s: x, m: sp.mit, e: sp.speicherEnergieEUR, n: sp.speicherVorteilEUR || 0 }];
            var zeilen = [
                ['Vollzyklen [1/a]', function (c) { return fmt(c.s.vollzyklen); }],
                ['Entladung [kWh/a]', function (c) { return fmt(c.s.entladungKWh); }],
                ['Ladung aus PV / aus dem Netz [kWh/a]', function (c) { return fmt(c.s.ladungPVKWh) + ' / ' + fmt(c.s.ladungNetzKWh); }],
                ['Speicherverluste [kWh/a]', function (c) { return fmt(c.s.verlusteKWh); }],
                ['Netzbezug [kWh/a]', function (c) { return fmt(c.m.netzbezugKWh); }],
                ['Jahreshöchstleistung [kW]', function (c) { return fmt(c.m.hoechstleistungKW, 1); }],
                ['Energiewert gegenüber nur PV [€/a]', function (c) { return eur(c.e); }],
                ['Netzkosten gegenüber nur PV [€/a]', function (c) { return eur(c.n); }],
                ['Summe Jahr 1 [€/a]', function (c) { return '<b>' + eur(c.e + c.n) + '</b>'; }]
            ];
            html += '<table class="comparison-table pvc-netz-table"><thead><tr><th>Speicher im Jahr 1</th>' + spalten.map(function (c) { return '<th>' + esc(c.t) + '</th>'; }).join('') + '</tr></thead><tbody>' +
                zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + '</td>' + spalten.map(function (c) { return '<td class="num">' + z[1](c) + '</td>'; }).join('') + '</tr>'; }).join('') +
                '</tbody></table><p class="pvc-chart-caption">Energiewert = verschobener bzw. vermiedener Bezug, bewertet nach dem Energiepreis-Modell in Tab 5 (' +
                (cp.modell === 'struktur' ? 'strukturierte Beschaffung: Verschiebung zum Börsenpreis der Stunde' : 'Spotprofil: Börsenpreis der Stunde + Aufschlag') +
                '). Bei Netzladung fallen Netzentgelt und Umlagen für die geladene Menge an und werden beim Entladen vermieden – netto zählen nur die Verluste. Die Kapitalwerte beider Betriebsweisen stehen in Tab 6.</p>';
        }
        // Monatsübersicht
        var mon = r.monate;
        html += '<details class="pvc-param-details" open><summary>Verlagerte Energie und Preisabstand je Monat</summary><div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table"><thead><tr><th>Monat</th>' +
            '<th>aus dem Netz geladen [kWh]</th><th>geladen gesamt [kWh]</th><th>in teuren Stunden entladen [kWh]</th><th>Börsenpreis beim Laden [ct/kWh]</th><th>beim Entladen [ct/kWh]</th><th>Abstand [ct/kWh]</th></tr></thead><tbody>' +
            mon.map(function (m, k) {
                return '<tr><td>' + MONATE_KURZ[k] + '</td><td class="num">' + fmt(m.netzladungKWh) + '</td><td class="num">' + fmt(m.ladungKWh) + '</td><td class="num">' + fmt(m.entladungKWh) +
                    '</td><td class="num">' + ctW(m.ladepreisCt) + '</td><td class="num">' + ctW(m.entladepreisCt) + '</td><td class="num">' + ctW(m.spreadCt) + '</td></tr>';
            }).join('') +
            '<tr><td><b>Jahr</b></td><td class="num"><b>' + fmt(r.netzladungKWh) + '</b></td><td class="num"><b>' + fmt(r.ladungKWh) + '</b></td><td class="num"><b>' + fmt(r.entladungKWh) + '</b></td><td class="num">' +
            ctW(r.ladepreisCt) + '</td><td class="num">' + ctW(r.entladepreisCt) + '</td><td class="num"><b>' + ctW(r.spreadCt) + '</b></td></tr></tbody></table></div>' +
            '<p class="pvc-chart-caption">Börsenpreise (Day-Ahead, skaliert) gewichtet mit der geladenen bzw. in teuren Stunden entladenen Energie. „Geladen gesamt“ enthält auch PV-Überschuss.</p></details>';
        // Referenzjahre
        if (sp.preisJahre && sp.preisJahre.length) {
            html += '<table class="comparison-table pvc-netz-table"><thead><tr><th>Referenzjahr Börsenpreise</th><th>Ø Preis [ct/kWh]</th><th>Spread teuerste − günstigste 4 h [ct/kWh]</th><th>Vollzyklen</th>' +
                '<th>Netzladung [kWh/a]</th><th>Mehrwert der Preisoptimierung [€/a]</th></tr></thead><tbody>' +
                sp.preisJahre.map(function (j) {
                    return '<tr' + (j.aktuell ? ' class="pvc-haupt"' : '') + '><td>' + j.jahr + (j.aktuell ? ' ★' : '') + '</td><td class="num">' + ctW(j.mittelCt) + '</td><td class="num">' + ctW(j.spread4hCt) +
                        '</td><td class="num">' + fmt(j.vollzyklen) + '</td><td class="num">' + fmt(j.netzladungKWh) + '</td><td class="num">' + eur(j.mehrwertEUR) + '</td></tr>';
                }).join('') + '</tbody></table><p class="pvc-chart-caption">★ gewähltes Referenzjahr (Tab 5). Alle Jahre auf dasselbe Preisniveau skaliert – nur der Stundenverlauf und damit der Spread unterscheidet sich. ' +
                'Spread = Mittel über alle Tage aus den vier teuersten minus den vier günstigsten Stunden. Das Jahr 2026 folgt, sobald es vollständig vorliegt.</p>';
        }
        html += '<div class="pvc-note"><b>Annahmen:</b> Day-Ahead-Preise ideal bekannt – der Fahrplan wird täglich um 12 Uhr bis zum Ende des Folgetags aufgestellt (dann liegen dessen Auktionsergebnisse vor), Last und PV ebenfalls ideal vorhergesagt. ' +
            'Netzladung ' + (cp.netzladen ? 'erlaubt, höchstens bis ' + fmt(r.kappungKW / skala) + ' kW Netzbezug (keine neue Jahreshöchstleistung)' : 'ausgeschaltet – nur PV-Überschuss') + '; keine Rückspeisung ins Netz. ' +
            'Der Fahrplan muss in die Residualprognose bzw. den Day-Ahead-Fahrplan des Bilanzkreises eingehen; sonst landen die Abweichungen als Ausgleichsenergie im Bilanzkreis und der Nutzen kann sich umkehren.</div>';
        return html;
    }

    function zeitpunkt(i, prof) {
        var spD = Math.round(24 / prof.schrittH), tag = Math.floor(i / spD), min = Math.round((i % spD) * prof.schrittH * 60);
        var hh = Math.floor(min / 60), mm = min % 60;
        var datum = prof.tage && prof.tage[tag] ? P.formatDate(prof.tage[tag].iso) : 'Tag ' + (tag + 1);
        return datum + ', ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm + ' Uhr';
    }

    var AMPEL = { gruen: ['Grün', 'good', 'kurze, seltene Spitzen – gut kappbar'], gelb: ['Gelb', 'warn', 'mittellange Spitzen – Kapazität prüfen'], rot: ['Rot', 'bad', 'lange Plateaus oder geringe Spreizung – Peak Shaving kaum wirtschaftlich'] };

    /** Auswertung Peak Shaving (#17). */
    function peakHTML(sp, results) {
        var pk = sp.sim.peak, cfgP = sp.cfg.peak;
        if (!pk || !cfgP) return '';
        var prof = results.lastprofil, skala = sp.skala || 1;
        var b = sp.beitraege.filter(function (x) { return x.strategie === 'peak'; })[0];
        var nurNE = sp.nurPV.vergleich ? sp.nurPV.vergleich.mit.netzentgelt : null, mitNE = sp.vergleich ? sp.vergleich.mit.netzentgelt : null;
        var st = sp.peakStruktur, am = st ? AMPEL[st.ampel] : null;
        var sicherheit = (cfgP.grenzeKW - cfgP.zielKW) / skala;
        var html = '<h5>Peak Shaving</h5><div class="pvc-kpis">' +
            kpi('Leistungsgrenze', fmt(cfgP.grenzeLiegenschaftKW, 1), 'kW', 'Speicher regelt auf ' + fmt(cfgP.grenzeLiegenschaftKW - sicherheit, 1) + ' kW (Sicherheitsabstand ' + fmt(sicherheit) + ' kW)') +
            kpi('Neue Jahreshöchstleistung', fmt(sp.mit.hoechstleistungKW, 1), 'kW', 'nur PV: ' + fmt(sp.nurPV.mit.hoechstleistungKW, 1) + ' kW · heute: ' + fmt(results.liegenschaft.peakKW, 1) + ' kW',
                pk.gehalten ? 'good' : 'warn') +
            (b ? kpi('Vorteil Peak Shaving', fmt(b.vorteilEUR), '€/a', '−' + fmt(b.spitzeMinusKW, 1) + ' kW Jahreshöchstleistung · Entladung ' + fmt(b.entladungKWh) + ' kWh/a', b.vorteilEUR > 0 ? 'good' : 'warn') : '') +
            (mitNE ? kpi('Wert der nächsten kW', fmt(mitNE.lp, 2), '€/kW·a', 'Leistungspreis bei ' + fmt(mitNE.benutzungsdauerH) + ' h (' + (mitNE.stufe === 'ab' ? 'ab' : 'unter') + ' 2.500 h)') : '') +
            (am ? kpi('Eignung der Spitzenstruktur', am[0], '', am[2] + ' · größter Spitzenblock ' + fmt(st.maxBlockKWh / skala) + ' kWh in ' + fmt(st.maxDauerH, 2) + ' h · ' + fmt(st.bloecke) + ' Überschreitungsblöcke', am[1]) : '') +
            '</div>';
        html += '<div class="pvc-btn-row"><button type="button" class="btn-secondary" id="pvc-sp-peak-suche" title="Bisektion über die Jahressimulation: kleinste Grenze, die dieser Speicher übers Jahr hält; der Sicherheitsabstand wird aufgeschlagen">🔍 Kleinste haltbare Grenze suchen</button></div>';
        if (!pk.gehalten) {
            html += '<div class="pvc-note danger"><b>Grenze nicht gehalten:</b> ' + fmt(pk.ueberschreitungen) + (prof.schrittH < 1 ? ' Viertelstunden' : ' Stunden') + ' über ' + fmt(cfgP.grenzeLiegenschaftKW, 1) +
                ' kW, erstmals am ' + esc(zeitpunkt(pk.ersteIndex, prof)) + ', am stärksten am ' + esc(zeitpunkt(pk.maxIndex, prof)) + ' (+' + fmt(pk.maxUeberschreitungKW / skala, 1) +
                ' kW). Die Jahreshöchstleistung steigt damit auf ' + fmt(sp.mit.hoechstleistungKW, 1) + ' kW. Grenze anheben, Kapazität/Leistung erhöhen oder „Kleinste haltbare Grenze suchen“.</div>';
        }
        var gealtert = (sp.verlauf || []).filter(function (j) { return j.jahr > 1 && j.spitzeNachherKW > cfgP.grenzeLiegenschaftKW + 0.05; });
        if (gealtert.length) {
            html += '<div class="pvc-note warn">Mit gealtertem Speicher wird die Grenze nicht mehr gehalten: ' + gealtert.map(function (j) {
                return 'Betriebsjahr ' + j.jahr + ' ' + fmt(j.spitzeNachherKW, 1) + ' kW (' + fmt(j.kapazitaetKWh) + ' kWh)';
            }).join(', ') + '. Kapazitätsreserve einplanen oder die Grenze mit den Jahren anheben.</div>';
        }
        if (st && !st.belastbar) html += '<div class="pvc-note warn">Die Ampel beruht auf dem synthetischen Stundenprofil. Belastbar ist sie erst mit dem gemessenen ¼-h-Lastgang (Tab 1): Spitzen innerhalb einer Stunde sind im Stundenprofil nicht sichtbar.</div>';
        if (mitNE && mitNE.stufe === 'unter') {
            html += '<div class="pvc-note warn">Die Benutzungsdauer liegt auch mit Speicher unter 2.500 h. Dort gilt der Tarif mit niedrigem Leistungspreis (' + fmt(mitNE.lp, 2) +
                ' €/kW·a) – jedes gekappte kW bringt entsprechend wenig. Peak Shaving lohnt sich vor allem oberhalb von 2.500 h.</div>';
        } else if (nurNE && mitNE && nurNE.stufe === 'unter' && mitNE.stufe === 'ab') {
            html += '<div class="pvc-note">Durch die gekappte Spitze steigt die Benutzungsdauer über 2.500 h: Es gilt nun der Tarif mit hohem Leistungspreis (' + fmt(mitNE.lp, 2) +
                ' €/kW·a) und niedrigem Arbeitspreis. Die Netzentgeltkurve hat bei 2.500 h einen Knick, keinen Sprung – ab hier ist jedes weitere kW mehr wert.</div>';
        }
        html += '<p class="pvc-chart-caption">Peak Shaving hat Vorrang vor dem Eigenverbrauch; der Vorlade-Ladezustand (' + fmt(cfgP.vorhalt * 100) + ' %) bleibt für Spitzen reserviert' +
            (cfgP.netzladen ? ' und wird unterhalb der Grenze aus dem Netz nachgeladen.' : '; nachgeladen wird nur aus PV-Überschuss.') +
            ' Die Simulation kennt den Lastverlauf vorab; im Betrieb braucht es eine Lastprognose oder einen Sicherheitsabstand.</p>' +
            '<div class="pvc-note warn">Risiko: Eine einzige verfehlte Viertelstunde setzt die Jahreshöchstleistung für das ganze Jahr. Ein Speicherausfall oder eine ungewöhnliche Lastspitze kann den Vorteil eines Jahres zunichtemachen.' +
            (sp.peakRisiko ? ' Bei ' + fmt(sp.peakRisiko.ausfallP * 100) + ' % Ausfallrisiko je Jahr: Erwartungswert Peak Shaving ' + eur(sp.peakRisiko.erwartungEUR) + '/a statt ' + eur(sp.peakRisiko.vorteilPeakEUR) +
                '/a; Worst Case (Ausfall zur Spitze) 0 €/a – der Speicher bringt dann nur noch ' + eur(sp.peakRisiko.speicherVorteilWorstEUR) + '/a.' : '') + '</div>';
        return html;
    }

    function peakSucheBinden(sp) {
        var btn = U.el('pvc-sp-peak-suche');
        if (!btn) return;
        btn.onclick = function () {
            if (!sp.daten || !sp.cfg.peak) return;
            var k = S.kleinsteGrenze(sp.daten, sp.cfg);
            var sicherheit = (sp.cfg.peak.grenzeKW - sp.cfg.peak.zielKW) / (sp.skala || 1);
            var wert = Math.ceil(k.grenzeKW / (sp.skala || 1) + sicherheit);
            root.PVC.updateValue('sp_peak_modus', 'grenze');
            root.PVC.updateValue('sp_peak_grenze', wert);
            if (root.PVC.showStatus) root.PVC.showStatus('Kleinste haltbare Grenze: ' + fmt(k.grenzeKW / (sp.skala || 1), 1) + ' kW, mit Sicherheitsabstand ' + fmt(wert) + ' kW übernommen.', 'info');
        };
    }

    /* ---------- 2.500-h-Grenze: Dimensionierung und PV-Varianten (#23) ---------- */
    var EMPF = {
        keins: 'Bei diesen Speicherkosten lohnt sich Peak Shaving nicht: Jede gekappte kW kostet mehr Speicher, als sie an Netzkosten spart.',
        bis_grenze: 'Peak Shaving lohnt sich nur bis in die Nähe der Grenzleistung P*. Das Überschreiten der 2.500-h-Grenze lohnt sich bei diesen Speicherkosten nicht.',
        unter_grenze: 'Es lohnt sich, die Spitze unter die Grenzleistung P* zu drücken: Unterhalb von P* bringt jede kW den hohen Leistungspreis und deckt die zusätzlichen Speicherkosten.',
        oberhalb: 'Die Benutzungsdauer liegt schon über 2.500 h – jede kW Spitzenreduktion bringt den hohen Leistungspreis. Die beste Grenze liegt dort, wo die Grenzkosten des Speichers diesen Wert übersteigen.'
    };

    /** Skizze der Netzentgelt-Kurve: steil links von P*, flach rechts davon – Knick, kein Sprung. */
    function skizzeSVG(g, spitzeKW) {
        var x0 = 30, x1 = 290, xs = 150, y0 = 110, yk = 45, y1 = 25;
        var heute = '';
        if (g && isFinite(spitzeKW) && g.grenzleistungKW > 0) {
            var r = Math.max(0.15, Math.min(1.85, spitzeKW / g.grenzleistungKW));       // Lage relativ zu P*
            var hx = r <= 1 ? x0 + (xs - x0) * (r - 0.15) / 0.85 : xs + (x1 - xs) * (r - 1) / 0.85;
            var hy = hx <= xs ? y0 - (y0 - yk) * (hx - x0) / (xs - x0) : yk - (yk - y1) * (hx - xs) / (x1 - xs);
            heute = '<circle cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="5" fill="#34d399"/><text x="' + hx.toFixed(1) + '" y="' + (hy - 9).toFixed(1) + '" text-anchor="middle" font-size="10" fill="#34d399">heute</text>';
        }
        return '<svg class="pvc-skizze" viewBox="0 0 320 150" role="img" aria-label="Skizze: Netzentgelt über der Jahreshöchstleistung mit Knick bei P*">' +
            '<line x1="' + x0 + '" y1="120" x2="305" y2="120" stroke="currentColor" stroke-opacity="0.5"/><line x1="' + x0 + '" y1="120" x2="' + x0 + '" y2="12" stroke="currentColor" stroke-opacity="0.5"/>' +
            '<polyline points="' + x0 + ',' + y0 + ' ' + xs + ',' + yk + ' ' + x1 + ',' + y1 + '" fill="none" stroke="#38bdf8" stroke-width="2.5"/>' +
            '<line x1="' + xs + '" y1="' + yk + '" x2="' + xs + '" y2="120" stroke="#f472b6" stroke-dasharray="4 3"/>' +
            '<text x="' + xs + '" y="135" text-anchor="middle" font-size="11" fill="#f472b6">P*</text>' +
            '<text x="' + (x0 + 6) + '" y="22" font-size="9.5" fill="currentColor">steil: h &gt; 2.500 h,</text><text x="' + (x0 + 6) + '" y="34" font-size="9.5" fill="currentColor">hoher Leistungspreis</text>' +
            '<text x="' + (xs + 14) + '" y="92" font-size="9.5" fill="currentColor">flach: h &lt; 2.500 h,</text><text x="' + (xs + 14) + '" y="104" font-size="9.5" fill="currentColor">niedriger Leistungspreis</text>' +
            '<text x="' + (xs + 6) + '" y="' + (yk + 16) + '" font-size="9.5" fill="currentColor">Knick</text>' +
            heute +
            '<text x="305" y="146" text-anchor="end" font-size="9.5" fill="currentColor">Jahreshöchstleistung →</text>' +
            '<text x="12" y="70" font-size="9.5" fill="currentColor" transform="rotate(-90 12 70)" text-anchor="middle">Netzentgelt €/a</text></svg>';
    }

    /** Leseanleitung zur 2.500-h-Grenze mit Skizze (Tab 4, Glossar). */
    function leseanleitungHTML(w) {
        var Gl = root.PVCGlossar;
        if (!Gl) return '';
        return '<div class="pvc-lesehilfe">' + skizzeSVG(w.grenzwerte, w.hoechstleistungKW) + '<ul>' +
            Gl.leseanleitung(w).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
    }

    /** Annahmen der Bemessungshilfe mit den aktuellen Werten (#37). */
    function annahmenHTML(v, dm) {
        var spanne = Number(v.sp_soc_max) - Number(v.sp_soc_min);
        var li = [
            'Speicherkosten: ' + fmt(v.sp_invest_kwh) + ' €/kWh Nennkapazität + ' + fmt(v.sp_invest_kw) + ' €/kW Leistung',
            'Lebensdauer ' + fmt(v.sp_lebensdauer) + ' Jahre, Betrieb ' + fmt(v.sp_betrieb, 1) + ' %/a der Investition',
            'Rundlauf-Wirkungsgrad ' + fmt(v.sp_wirkungsgrad, 1) + ' %, Ladezustand ' + fmt(v.sp_soc_min) + '–' + fmt(v.sp_soc_max) + ' % (Spanne ' + fmt(spanne) + ' %)',
            'Ideale Lastkenntnis: Der bemessene Speicher weiß, wann die Spitzen kommen, und lädt unterhalb der Grenze aus dem Netz nach',
            'Nutzen nur aus den Netzkosten (Leistungspreis, Tarifwechsel an der 2.500-h-Grenze, Verluste als Mehrbezug) – kein Eigenverbrauch, kein Energiepreis',
            'Ohne Zins: Jahreskosten = Investition ÷ Lebensdauer + Betrieb; die volle Rechnung mit Zins steht in Tab 6',
            'Geprüft: ' + fmt(dm.punkte.length) + ' Grenzen zwischen der heutigen Spitze nach PV (' + fmt(dm.peakKW, 1) + ' kW) und 40 % davon'
        ];
        return '<details class="pvc-param-details pvc-annahmen"><summary>Annahmen der Bemessungshilfe (ändern unter „Technik, Alterung und Kosten“ oben)</summary><ul class="pvc-rep-liste">' +
            li.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></details>';
    }

    /** Gegenüberstellung eingestellter ↔ bemessener Speicher (#37). */
    function gegenueberHTML(sp, v) {
        var dm = sp.dimensionierung, b = dm.beste, k = sp.kosten;
        var peakAn = !!sp.cfg.peak;
        var spitzeVor = sp.nurPV && sp.nurPV.mit ? sp.nurPV.mit.hoechstleistungKW : dm.peakKW;
        var spitzeMit = sp.mit ? sp.mit.hoechstleistungKW : spitzeVor;
        var kostenIhr = k.investEUR / Math.max(1, k.lebensdauerA) + k.betriebEURa;
        var nutzenIhr = sp.speicherVorteilEUR || 0;
        var bem = b.reduktionKW > 0;
        var zeilen = [
            ['Nennkapazität [kWh]', fmt(v.sp_kapazitaet), bem ? fmt(b.kapazitaetKWh) : '–'],
            ['Entladeleistung [kW]', fmt(v.sp_entladeleistung), bem ? fmt(b.leistungKW) : '–'],
            ['Peak Shaving', peakAn ? 'an' : '<b>aus</b>', bem ? 'an, ideale Lastkenntnis' : '–'],
            ['Jahreshöchstleistung nach PV → mit Speicher [kW]', fmt(spitzeVor, 1) + ' → <b>' + fmt(spitzeMit, 1) + '</b>', fmt(dm.peakKW, 1) + ' → <b>' + fmt(b.grenzeKW, 1) + '</b>'],
            ['Netzkosten-Ersparnis durch den Speicher [€/a]', eur(nutzenIhr), eur(b.nutzenEURa)],
            ['Speicherkosten vereinfacht [€/a]', eur(kostenIhr), eur(b.kostenEURa)],
            ['Netto [€/a]', '<b>' + eur(nutzenIhr - kostenIhr) + '</b>', '<b>' + eur(b.nettoEURa) + '</b>']
        ];
        var html = '<table class="comparison-table pvc-netz-table pvc-gegenueber"><thead><tr><th></th><th>Ihr Speicher (eingestellt)</th><th>Bemessener Speicher (beste Grenze)</th></tr></thead><tbody>' +
            zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + '</td><td class="num">' + z[1] + '</td><td class="num">' + z[2] + '</td></tr>'; }).join('') +
            '</tbody></table><p class="pvc-chart-caption">Netzkosten-Ersparnis Ihres Speichers: Netzkosten mit PV + Speicher gegenüber nur PV, einschließlich Eigenverbrauch (Arbeitspreis, Umlagen). ' +
            'Beim bemessenen Speicher nur die Spitzenreduktion. Speicherkosten in beiden Spalten vereinfacht als Investition ÷ Lebensdauer + Betrieb, ohne Zins.</p>';
        if (!peakAn) {
            var red = spitzeVor - spitzeMit;
            html += '<div class="pvc-note warn"><b>Peak Shaving ist ausgeschaltet – Ihr Speicher senkt die Jahreshöchstleistung nicht gezielt.</b> ' +
                (red > 0.5 ? 'Sie sinkt nur nebenbei durch die Eigenverbrauchs-Entladung um ' + fmt(red, 1) + ' kW; darauf ist kein Verlass. ' : 'Sie bleibt bei ' + fmt(spitzeMit, 1) + ' kW. ') +
                'Zum Einschalten unter „Strategien“ Peak Shaving wählen oder unten die beste Grenze übernehmen.</div>';
        }
        return html;
    }

    function vorschauHTML(liste) {
        return liste.map(function (a) {
            var wert = function (x) {
                if (a.id === 'sp_strat_peak') return x ? 'an' : 'aus';
                if (a.id === 'sp_peak_modus') return x === 'grenze' ? 'Grenze in kW' : x === 'reduktion_kw' ? 'Reduktion in kW' : x === 'reduktion_pct' ? 'Reduktion in %' : String(x);
                return fmt(x) + (a.einheit ? ' ' + a.einheit : '');
            };
            return '<li' + (a.aendert ? '' : ' class="pvc-muted"') + '>' + esc(a.label) + ': ' + (a.aendert ? esc(wert(a.alt)) + ' → <b>' + esc(wert(a.neu)) + '</b>' : esc(wert(a.neu)) + ' (bleibt)') + '</li>';
        }).join('');
    }

    function grenzeHTML(sp, results, state) {
        var dm = sp.dimensionierung, nz = results.netz;
        if (!dm || !nz) return '';
        var b = dm.beste, aP = dm.anGrenze, v = P.getValues(state);
        var vPV = (nz.varianten || []).filter(function (x) { return x.key === 'pv'; })[0] || (nz.varianten || [])[0];
        var wPV = vPV ? { netzbezugKWh: vPV.netzbezugKWh, hoechstleistungKW: vPV.hoechstleistungKW, grenzwerte: vPV.grenzwerte, tarif: nz.tarif } : {};
        var wDm = { dm: dm };
        var html = '<h5>2.500-h-Grenze: PV, Speicher und Tarif</h5>' + (U.variantenGrenzeHTML ? U.variantenGrenzeHTML(nz) : '');
        html += '<details class="pvc-param-details pvc-lesehilfe-box"><summary>Leseanleitung: Wo liegt die Spitze zur Grenzleistung P*?</summary>' + leseanleitungHTML(wPV) + '</details>';
        html += '<h5>Bemessungshilfe Peak Shaving – unabhängig vom eingestellten Speicher</h5>' +
            '<p class="pvc-intro">Für jede geprüfte Grenze des Netzbezugs wird ein Speicher so bemessen, dass er alle Spitzen darüber gerade abdeckt. ' +
            'Verglichen werden die eingesparten Netzkosten mit den Jahreskosten dieses Speichers; die Grenze mit dem höchsten Netto ist die wirtschaftlich beste. ' +
            'Kapazität und Leistung Ihres eingestellten Speichers spielen dafür keine Rolle – übernommen werden nur seine spezifischen Kosten und technischen Annahmen.</p>' +
            annahmenHTML(v, dm) +
            '<div class="pvc-kpis">' +
            kpi('Grenzleistung P* nach PV', fmt(dm.grenzleistungKW, 1), 'kW', 'Spitze nach PV ' + fmt(dm.peakKW, 1) + ' kW · Netzbezug ' + fmt(dm.netzbezugKWh) + ' kWh/a', '', U.info('grenzleistung', wPV)) +
            kpi('Netzbezug begrenzen auf', b.reduktionKW > 0 ? fmt(b.grenzeKW, 1) : '–', b.reduktionKW > 0 ? 'kW' : '',
                b.reduktionKW > 0 ? '−' + fmt(b.reduktionKW, 1) + ' kW gegenüber der Spitze nach PV (' + fmt(dm.peakKW, 1) + ' kW)' : 'kein Peak Shaving lohnend', b.nettoEURa > 0 ? 'good' : '', U.info('bhGrenze', wDm)) +
            (b.reduktionKW > 0 ? kpi('Benötigter Speicher', fmt(b.kapazitaetKWh) + ' / ' + fmt(b.leistungKW), 'kWh / kW', 'Nennkapazität / Entladeleistung bei idealer Lastkenntnis', '', U.info('bhSpeicher', wDm)) : '') +
            (b.reduktionKW > 0 ? kpi('Netto bei dieser Grenze', fmt(b.nettoEURa), '€/a', 'Netzkosten-Ersparnis ' + eur(b.nutzenEURa) + ' − Speicherkosten ' + eur(b.kostenEURa), b.nettoEURa > 0 ? 'good' : '', U.info('bhNetto', wDm)) : '') +
            (aP ? kpi('Netto bei Grenze = P*', fmt(aP.nettoEURa), '€/a', 'Ersparnis ' + eur(aP.nutzenEURa) + ' (je kW nur ' + fmt(dm.wertUnterEURkW, 2) + ' €/a) − Speicher ' + eur(aP.kostenEURa) + ' für ' + fmt(aP.kapazitaetKWh) + ' kWh', aP.nettoEURa > 0 ? 'good' : 'warn', U.info('bhNetto', { dm: { beste: aP, peakKW: dm.peakKW } })) : '') +
            (dm.grenzkostenUnterPEURkW !== null ? kpi('Grenzkosten je kW unter P*', fmt(dm.grenzkostenUnterPEURkW, 2), '€/kW·a', 'Wert ab 2.500 h: ' + fmt(dm.wertAbEURkW, 2) + ' €/kW·a',
                dm.grenzkostenUnterPEURkW < dm.wertAbEURkW ? 'good' : 'warn', U.info('bhGrenzkosten', wDm)) : '') +
            '</div><div class="pvc-note' + (dm.empfehlung === 'keins' ? ' warn' : '') + '"><b>Empfehlung:</b> ' + esc(EMPF[dm.empfehlung]) + '</div>';
        html += '<h5>Ihr Speicher und der bemessene Speicher</h5>' + gegenueberHTML(sp, v);
        if (b.reduktionKW > 0 && S.uebernahme) {
            html += '<div class="pvc-uebernahme"><div><button type="button" class="btn-secondary" id="pvc-sp-beste-grenze">⤴ Beste Grenze übernehmen</button><ul class="pvc-vorschau">' + vorschauHTML(S.uebernahme(v, b, false)) + '</ul></div>' +
                '<div><button type="button" class="btn-secondary" id="pvc-sp-beste-groesse">⤴ Grenze und Speichergröße übernehmen</button><ul class="pvc-vorschau">' + vorschauHTML(S.uebernahme(v, b, true)) + '</ul></div></div>' +
                '<p class="pvc-chart-caption">Eingetragen wird die beste Grenze plus Sicherheitsabstand (' + fmt(v.sp_peak_sicherheit) + ' kW), weil der Speicher auf Grenze − Sicherheitsabstand regelt. Kapazität und Leistung werden nur vergrößert, nie verkleinert.</p>';
        }
        html += '<div class="pvc-two-col"><div><div class="pvc-chart-box"><canvas id="pvc-sp-dim"></canvas></div><p class="pvc-chart-caption" id="pvc-sp-dim-caption"></p></div><div>';
        if (sp.variantenPV) {
            html += '<table class="comparison-table pvc-netz-table"><thead><tr><th>PV [kWp]</th><th>h [h/a]</th><th>P* [kW]</th><th>Spitze − P* [kW]</th><th>Speicher bis P*</th><th>beste Grenze [kW]</th><th>Netto [€/a]</th></tr></thead><tbody>' +
                sp.variantenPV.map(function (x) {
                    var g = x.grenzwerte, d = x.dimensionierung, an = d.anGrenze;
                    return '<tr' + (x.faktor === 1 ? ' class="pvc-sum-row"' : '') + '><td class="num">' + fmt(x.kWp) + (x.faktor === 1 ? ' (aktuell)' : '') + '</td><td class="num">' + fmt(g.benutzungsdauerH) +
                        ' (' + (g.stufe === 'ab' ? 'ab' : 'unter') + ')</td><td class="num">' + fmt(g.grenzleistungKW) + '</td><td class="num">' + (g.abstandLeistungKW > 0 ? fmt(g.abstandLeistungKW) : '–') +
                        '</td><td class="num">' + (an ? fmt(an.kapazitaetKWh) + ' kWh / ' + fmt(an.leistungKW) + ' kW' : '–') + '</td><td class="num">' + (d.beste.reduktionKW > 0 ? fmt(d.beste.grenzeKW) : '–') +
                        '</td><td class="num">' + eur(d.beste.nettoEURa) + '</td></tr>';
                }).join('') + '</tbody></table><p class="pvc-chart-caption">Wechselwirkung PV ↔ Speicher: Mehr PV senkt den Netzbezug und verschiebt P* nach unten, die Abendspitze bleibt meist. ' +
                'Bis zur Grenze muss dann mehr Spitze für nur ' + fmt(dm.wertUnterEURkW, 2) + ' €/kW·a gekappt werden – Peak Shaving wird teurer erkauft. ' +
                '„Speicher bis P*“: Speicher, der die Spitze genau auf P* senkt; „–“ heißt, die Spitze liegt schon unter P* (Tarif ab 2.500 h), es gibt nichts bis zur Grenze zu kappen. ' +
                '„beste Grenze“ „–“: Kein Peak Shaving lohnt sich.</p>';
        }
        html += '</div></div><p class="pvc-chart-caption">Bemessung mit idealer Lastkenntnis: Der Speicher wird je Grenze so groß gewählt, dass er die Spitzen gerade abdeckt und unterhalb der Grenze aus dem Netz nachlädt. ' +
            'Speicherkosten vereinfacht als Investition ÷ ' + fmt(sp.kosten.lebensdauerA) + ' Jahre + Betrieb, ohne Zins und Eigenverbrauchsnutzen; die volle Wirtschaftlichkeit mit Zins und Energiepreisen zeigt Tab 6.</p>';
        return html;
    }

    function grenzeChart(sp) {
        var dm = sp.dimensionierung;
        if (!dm || !U.el('pvc-sp-dim')) return;
        var pk = dm.punkte.slice().sort(function (x, y) { return x.grenzeKW - y.grenzeKW; });
        var line = function (fn) { return pk.map(function (q) { return { x: q.grenzeKW, y: fn(q) }; }); };
        var o = U.chartOptions({ yTitle: 'Nutzen bzw. Kosten [€/a]', xTitle: 'Grenze des Netzbezugs (Peak-Grenze) [kW]', unit: '€/a' });
        o.scales.x.type = 'linear';
        o.scales.x.ticks.callback = function (v) { return fmt(v); };
        o.interaction = { mode: 'nearest', intersect: false };
        o.plugins.tooltip.callbacks.title = function (c) { return 'Grenze ' + fmt(c[0].parsed.x) + ' kW'; };
        o.animation = false;
        var maxN = 1;
        pk.forEach(function (q) { if (q.nutzenEURa > maxN) maxN = q.nutzenEURa; });
        var stufe = Math.pow(10, Math.floor(Math.log10(maxN))) / 2;
        o.scales.y.min = -Math.ceil(maxN * 0.6 / stufe) * stufe;      // sehr teure, tiefe Grenzen abschneiden
        o.scales.y.max = Math.ceil(maxN * 1.2 / stufe) * stufe;
        var ns = U.el('pvc-sp-dim'); if (charts['pvc-sp-dim'] && charts['pvc-sp-dim'].canvas !== ns) { charts['pvc-sp-dim'].destroy(); delete charts['pvc-sp-dim']; }
        chart('pvc-sp-dim', {
            type: 'line', options: o,
            data: {
                datasets: [
                    { label: 'Netzkosten-Ersparnis', data: line(function (q) { return q.nutzenEURa; }), borderColor: F.bezug, pointRadius: 0, borderWidth: 2, fill: false },
                    { label: 'Speicherkosten', data: line(function (q) { return q.kostenEURa; }), borderColor: F.ent, pointRadius: 0, borderWidth: 2, fill: false },
                    { label: 'Netto', data: line(function (q) { return q.nettoEURa; }), borderColor: F.soc, pointRadius: 0, borderWidth: 2, borderDash: [5, 3], fill: false },
                    { label: 'Beste Grenze', data: [{ x: dm.beste.grenzeKW, y: dm.beste.nettoEURa }], borderColor: F.soc, backgroundColor: F.soc, pointRadius: 6, showLine: false }
                ].concat(dm.anGrenze ? [{ label: 'Grenzleistung P*', data: [{ x: dm.grenzleistungKW, y: dm.anGrenze.nutzenEURa }], borderColor: '#f472b6', backgroundColor: 'transparent', pointRadius: 6, pointStyle: 'rectRot', borderWidth: 2, showLine: false }] : [])
            }
        });
        caption('pvc-sp-dim-caption', 'x-Achse: Grenze, auf die der Netzbezug begrenzt wird – ganz rechts die heutige Spitze nach PV (' + fmt(dm.peakKW) + ' kW, also kein Peak Shaving), nach links immer stärkeres Peak Shaving. ' +
            'Blau: eingesparte Netzkosten; rosa: Jahreskosten des dafür bemessenen Speichers; grün gestrichelt: Netto = Ersparnis − Speicherkosten; Punkt: beste Grenze; Raute: P*. ' + (dm.peakKW > dm.grenzleistungKW ?
            'Die Ersparnis knickt bei P* = ' + fmt(dm.grenzleistungKW) + ' kW: rechts davon ' + fmt(dm.wertUnterEURkW, 2) + ' €/kW·a, links ' + fmt(dm.wertAbEURkW, 2) + ' €/kW·a.' :
            'Die Spitze liegt bereits unter P* = ' + fmt(dm.grenzleistungKW) + ' kW: Jede kW bringt ' + fmt(dm.wertAbEURkW, 2) + ' €/kW·a.'));
    }

    function grenzeBinden(sp, state) {
        var dm = sp.dimensionierung;
        if (!dm) return;
        function uebernehmen(groesse) {
            var b = dm.beste, liste = S.uebernahme(P.getValues(state), b, groesse);
            liste.forEach(function (a) { if (a.aendert) root.PVC.updateValue(a.id, a.neu); });
            var grenze = liste.filter(function (a) { return a.id === 'sp_peak_grenze'; })[0].neu;
            var kap = liste.filter(function (a) { return a.id === 'sp_kapazitaet'; })[0], le = liste.filter(function (a) { return a.id === 'sp_entladeleistung'; })[0];
            if (root.PVC.showStatus) root.PVC.showStatus('Peak-Grenze ' + fmt(grenze) + ' kW übernommen (beste Grenze ' + fmt(b.grenzeKW, 1) + ' kW + Sicherheitsabstand)' +
                (groesse ? ', Speicher mindestens ' + fmt(kap.neu) + ' kWh / ' + fmt(le.neu) + ' kW.' : '.'), 'info');
        }
        var b1 = U.el('pvc-sp-beste-grenze'), b2 = U.el('pvc-sp-beste-groesse');
        if (b1) b1.onclick = function () { uebernehmen(false); };
        if (b2) b2.onclick = function () { uebernehmen(true); };
    }

    /** Kennzahlen der Eigenverbrauchsstrategie (#15). */
    function evKPIs(sp) {
        var kz = sp.kennzahlen;
        if (!kz || !sp.cfg.ev) return '';
        return kpi('Zusätzlicher Eigenverbrauch', fmt(kz.zusatzEigenverbrauchKWh), 'kWh/a', '+' + fmt(kz.zusatzEigenverbrauchsquote * 100, 1) + ' Prozentpunkte Eigenverbrauchsquote' +
                (sp.cfg.ev.prognose ? ' · prognosebasiert' : ''), 'good') +
            kpi('Wert je kWh Speicherdurchsatz', kz.wertJeKWhCt === null ? '–' : fmt(kz.wertJeKWhCt, 2), 'ct/kWh', 'nur Netzkosten-Anteil; mit Energiepreis siehe Tab 6') +
            kpi('Speicher-Gestehungskosten', kz.gestehungskostenCt === null ? '–' : fmt(kz.gestehungskostenCt, 1), 'ct/kWh', 'vereinfacht: (Investition ÷ Lebensdauer + Betrieb) ÷ Entladung, ohne Zins',
                kz.wertJeKWhCt !== null && kz.gestehungskostenCt !== null && kz.wertJeKWhCt < kz.gestehungskostenCt ? 'warn' : '');
    }

    function render(state, results) {
        var inhalt = U.el('pvc-sp-inhalt');
        if (!inhalt) return;
        var an = !!P.getValue(state, 'sp_aktiv');
        inhalt.hidden = !an;
        var sp = results.speicher;
        if (!an || !sp) return;
        var x = sp.sim, k = sp.kosten;
        var hin = U.el('pvc-sp-hinweis');
        var notes = [];
        if (!results.erzeugung || !results.erzeugung.anlagen.length) notes.push('Keine aktive PV-Teilanlage – der Speicher kann nur aus dem Netz laden (Reserve, Peak Shaving).');
        if (results.lastprofil.quelle !== 'lastgang') notes.push('Gerechnet mit dem synthetischen Stundenprofil. Speicherergebnisse – vor allem Peak Shaving – sind erst mit dem gemessenen ¼-h-Lastgang belastbar.');
        if (hin) hin.innerHTML = notes.map(function (t) { return '<div class="pvc-note warn">' + esc(t) + '</div>'; }).join('');
        U.el('pvc-sp-kpis').innerHTML =
            kpi('Vorteil durch den Speicher', fmt(sp.speicherVorteilEUR || 0), '€/a', 'Netzkosten PV + Speicher gegenüber nur PV', (sp.speicherVorteilEUR || 0) > 0 ? 'good' : 'warn') +
            (sp.basis ? kpi('Energiewert durch den Speicher', fmt(sp.speicherEnergieEUR || 0), '€/a', 'vermiedener bzw. verschobener Energiebezug gegenüber nur PV, bewertet nach Tab 5 (' +
                ({ fest: 'Festpreis', spot: 'Spotprofil', struktur: 'strukturierte Beschaffung' })[sp.basis.modell] + ')', (sp.speicherEnergieEUR || 0) > 0 ? 'good' : '') : '') +
            kpi('Vollzyklen', fmt(x.vollzyklen), '1/a', 'Entladung ' + fmt(x.entladungKWh) + ' kWh/a ÷ nutzbare Kapazität ' + fmt(x.nutzbarKWh) + ' kWh', '',
                U.info('vollzyklen', { entladungKWh: x.entladungKWh, nutzbarKWh: x.nutzbarKWh })) +
            kpi('Mittlerer Ladezustand', pct(x.mittlererSoc), '', 'Spanne ' + fmt(P.getValue(state, 'sp_soc_min')) + '–' + fmt(P.getValue(state, 'sp_soc_max')) + ' %') +
            kpi('Speicherverluste', fmt(x.verlusteKWh), 'kWh/a', 'Rundlauf-Wirkungsgrad ' + fmt(P.getValue(state, 'sp_wirkungsgrad'), 1) + ' %') +
            kpi('Ladung aus PV / Netz', fmt(x.ladungPVKWh) + ' / ' + fmt(x.ladungNetzKWh), 'kWh/a', '') +
            kpi('Investition Speicher', fmt(k.investEUR), '€', 'Betrieb ' + eur(k.betriebEURa) + '/a · Ersatz nach ' + fmt(k.lebensdauerA) + ' a: ' + eur(k.ersatzEUR)) +
            evKPIs(sp);
        var kz = sp.kennzahlen;
        if (hin && kz && kz.hinweise.length) hin.innerHTML += kz.hinweise.map(function (t) { return '<div class="pvc-note warn">' + esc(t) + '</div>'; }).join('');
        U.el('pvc-sp-reserve').innerHTML = reserveHTML(sp, results);
        var pe = U.el('pvc-sp-peak');
        if (pe) { pe.innerHTML = peakHTML(sp, results); peakSucheBinden(sp); }
        var pz = U.el('pvc-sp-preis');
        if (pz) pz.innerHTML = preisHTML(sp, results, state);
        var gr = U.el('pvc-sp-grenze');
        if (gr) { gr.innerHTML = grenzeHTML(sp, results, state); grenzeChart(sp); grenzeBinden(sp, state); }
        U.el('pvc-sp-vergleich').innerHTML = vergleichHTML(results, sp);
        U.el('pvc-sp-beitraege').innerHTML = beitraegeHTML(sp);
        U.el('pvc-sp-verlauf').innerHTML = verlaufHTML(sp);
        var nar = U.el('pvc-sp-narrativ');
        if (nar) {
            nar.innerHTML = 'Der Speicher mit ' + fmt(x.kapazitaetKWh) + ' kWh Nennkapazität (davon ' + fmt(x.nutzbarKWh) + ' kWh nutzbar) durchläuft rund <b>' + fmt(x.vollzyklen) + ' Vollzyklen im Jahr</b> und gibt ' +
                fmt(x.entladungKWh) + ' kWh ab; ' + fmt(x.verlusteKWh) + ' kWh gehen als Verluste verloren. ' +
                (sp.vergleich ? 'Zusammen mit der PV sinken die Netzkosten um ' + eur(sp.vergleich.vorteilEUR) + ' pro Jahr, davon <b>' + eur(sp.speicherVorteilEUR) + '</b> durch den Speicher. ' : '') +
                (sp.cfg.preis && sp.sim.preis ? 'Die Preisoptimierung verlagert ' + fmt(sp.sim.preis.entladungKWh) + ' kWh im Jahr in teure Stunden (mittlerer Preisabstand ' + ctW(sp.sim.preis.spreadCt) + ' ct/kWh) und bringt gegenüber dem reinen Eigenverbrauch <b>' +
                    eur(sp.preisMehrwertEUR) + '</b> pro Jahr. ' : '') +
                'Ob sich das bei ' + eur(k.investEUR) + ' Investition rechnet, zeigt die Wirtschaftlichkeit in Tab 6.';
        }

        // Ladezustand im Jahresverlauf (Wochenmittel, Minimum, Maximum)
        var prof = results.lastprofil, spD = Math.round(24 / prof.schrittH), soc = x.socReihe;
        var tage = Math.floor(soc.length / spD), mit = [], mn = [], mx = [], labels = [];
        for (var wo = 0; wo * 7 < tage; wo++) {
            var s0 = 0, n0 = 0, lo = 1, hi = 0;
            for (var d = wo * 7; d < Math.min(tage, wo * 7 + 7); d++) {
                for (var q = 0; q < spD; q++) { var w = soc[d * spD + q]; s0 += w; n0++; if (w < lo) lo = w; if (w > hi) hi = w; }
            }
            mit.push(s0 / n0 * 100); mn.push(lo * 100); mx.push(hi * 100);
            labels.push(prof.tage && prof.tage[wo * 7] ? P.formatDate(prof.tage[wo * 7].iso).slice(0, 6) : 'KW ' + (wo + 1));
        }
        var os = U.chartOptions({ yTitle: 'Ladezustand [%]', unit: '%', xTicks: 12 });
        os.scales.y.max = 100;
        chart('pvc-sp-soc', {
            type: 'line', options: os,
            data: {
                labels: labels, datasets: [
                    { label: 'Maximum', data: mx, borderColor: 'rgba(52,211,153,0.4)', backgroundColor: 'rgba(52,211,153,0.15)', pointRadius: 0, borderWidth: 1, fill: '+1' },
                    { label: 'Minimum', data: mn, borderColor: 'rgba(52,211,153,0.4)', pointRadius: 0, borderWidth: 1, fill: false },
                    { label: 'Wochenmittel', data: mit, borderColor: F.soc, pointRadius: 0, borderWidth: 2, fill: false }
                ]
            }
        });
        caption('pvc-sp-soc-caption', 'Ladezustand im Jahresverlauf: Wochenmittel mit Spanne zwischen Minimum und Maximum der Woche.');

        tagLetzt = { state: state, results: results };
        tagChart(state, results);
    }

    /* ---------- Beispieltag (#37): Tagesauswahl, PV je Teilanlage, Monatsmittel ---------- */
    var tagWahl = { modus: 'entladung', tag: null }, tagLetzt = null, tagGebunden = false;
    var MODUS_TEXT = { entladung: 'mit der höchsten Entladung', sonnig: 'mit dem höchsten PV-Ertrag', spitze: 'mit der höchsten Netzbezugsspitze (mit Speicher)', spread: 'mit dem größten Börsenpreis-Abstand', datum: '' };
    // PV je Teilanlage als eigene Linie (#37: Ausrichtungen sichtbar). Gelb und Violett sind gegen die Fläche validiert;
    // ab der dritten Teilanlage trägt zusätzlich das Linienmuster die Zuordnung.
    var PVF = ['#d28e05', '#9887ef', '#e76624', '#eb6263'];
    var PV_STRICH = [[], [], [6, 3], [2, 3], [8, 3, 2, 3], [1, 2]];
    var MONATSNAMEN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

    function tagNeu() { if (tagLetzt) { try { tagChart(tagLetzt.state, tagLetzt.results); } catch (e) { console.error(e); } } }

    function tagBinden() {
        if (tagGebunden) return;
        var mo = U.el('pvc-sp-tag-modus'), da = U.el('pvc-sp-tag-datum'), zu = U.el('pvc-sp-tag-zurueck'), vo = U.el('pvc-sp-tag-vor');
        if (!mo) return;
        tagGebunden = true;
        mo.onchange = function () { tagWahl.modus = mo.value; tagNeu(); };
        var schritt = function (k) { return function () { tagWahl.modus = 'datum'; tagWahl.tag = (tagWahl.tag || 0) + k; tagNeu(); }; };
        if (zu) zu.onclick = schritt(-1);
        if (vo) vo.onclick = schritt(1);
        if (da) da.onchange = function () {
            var prof = tagLetzt && tagLetzt.results.lastprofil;
            if (!prof || !prof.tage) return;
            for (var d = 0; d < prof.tage.length; d++) if (prof.tage[d].iso === da.value) { tagWahl.modus = 'datum'; tagWahl.tag = d; tagNeu(); return; }
        };
    }

    /** Mittlerer Stundenwert der PV je Stunde im Monat m (aus 8.760 h). */
    function pvMonatsmittel(stunden, monatJeStunde, m) {
        var s0 = new Array(24).fill(0), n0 = new Array(24).fill(0);
        for (var h = 0; h < stunden.length; h++) if (monatJeStunde[h] === m) { s0[h % 24] += stunden[h]; n0[h % 24]++; }
        return s0.map(function (x, k) { return n0[k] ? x / n0[k] : 0; });
    }

    /** Tag mit dem größten Abstand zwischen höchstem und niedrigstem Börsenpreis (Stundenwerte). */
    function spreadTag(spot, tage) {
        var best = 0, bw = -Infinity;
        for (var d = 0; d < tage; d++) {
            var lo = Infinity, hi = -Infinity;
            for (var q = 0; q < 24; q++) { var p = spot[(d * 24 + q) % spot.length]; if (p < lo) lo = p; if (p > hi) hi = p; }
            if (hi - lo > bw + 1e-9) { bw = hi - lo; best = d; }
        }
        return best;
    }

    function tagChart(state, results) {
        tagBinden();
        var sp = results.speicher, x = sp && sp.sim, prof = results.lastprofil;
        if (!x || !prof || !prof.werte) return;
        var spD = Math.round(24 / prof.schrittH), spH = Math.round(1 / prof.schrittH), soc = x.socReihe;
        var erz = results.erzeugung && results.erzeugung.anlagen.length ? results.erzeugung : null;
        var bt = S.beispieltage({ schrittH: prof.schrittH, entladung: x.entladungReihe, netzbezug: x.netzbezugReihe, pv: erz ? erz.stunden : null });
        var cp = sp.cfg && sp.cfg.preis, spot = cp && cp.spotCt && cp.spotCt.length ? cp.spotCt : null;
        var prSpot = results.preise && results.preise.pv && results.preise.pv.spot;
        if (!spot && prSpot && prSpot.werte) spot = prSpot.werte;
        bt.spread = spot ? spreadTag(spot, bt.tage) : bt.entladung;
        // Typischer Tag (Median im Quartal, #41) oder einzelner Beispieltag
        var quartal = /^q:/.test(tagWahl.modus) ? tagWahl.modus.slice(2) : null;
        if (quartal && !S.QUARTALE[quartal]) { quartal = null; tagWahl.modus = 'entladung'; }
        var tageQ = quartal ? S.quartalsTage(quartal, bt.tage, prof.tage) : null;
        if (!quartal) {
            if (tagWahl.modus !== 'datum' || tagWahl.tag === null) tagWahl.tag = bt[tagWahl.modus === 'datum' ? 'entladung' : tagWahl.modus];
            tagWahl.tag = Math.max(0, Math.min(bt.tage - 1, tagWahl.tag));
        }
        var d = quartal ? tageQ[0] : tagWahl.tag, tagInfo = !quartal && prof.tage && prof.tage[d];
        var monat = tagInfo ? tagInfo.monat - 1 : Math.min(11, Math.floor(d / 30.5));

        // Bedienelemente auf den aktuellen Stand bringen
        var mo = U.el('pvc-sp-tag-modus'), da = U.el('pvc-sp-tag-datum');
        if (mo) mo.value = tagWahl.modus;
        if (da && prof.tage && prof.tage.length) { da.min = prof.tage[0].iso; da.max = prof.tage[prof.tage.length - 1].iso; da.value = tagInfo ? tagInfo.iso : ''; }
        var dw = da && da.parentNode && da.parentNode.classList && da.parentNode.classList.contains('pvc-tag-datumwahl') ? da.parentNode : null;
        if (dw) dw.hidden = !!quartal;

        var lab = [], dl = [], db = [], dsoc = [], dmit = [], dpr = [], dsLo = [], dsHi = [];
        var namen = {};
        (state.anlagen || []).forEach(function (a) { namen[a.id] = a.name || a.id; });
        var pvJe = erz ? erz.anlagen.map(function () { return []; }) : [];
        var mittel = !quartal && erz && root.PVCPV ? pvMonatsmittel(erz.stunden, root.PVCPV.MONAT_JE_STUNDE, monat) : null;
        var tt = null;
        if (quartal) {
            var std = {};
            var pvM = {};
            if (erz) erz.anlagen.forEach(function (r, k) { pvM['pv' + k] = r.stunden; });
            if (spot) std.spot = spot;
            // Ladezustand als Mittelwert mit Quartilen statt Median (zweigeteilte Verteilung: leer oder voll);
            // PV als Mittelwert je Stunde (glatt, ohne Wetterzacken einzelner Stunden, passt zum Ertrag)
            tt = S.typischerTag({ tage: tageQ, schrittH: prof.schrittH, schritte: { last: prof.werte, bezug: x.netzbezugReihe }, verteilung: { soc: soc }, stunden: std, mittelStunden: pvM });
        }
        // Zeitachse 00:00 … 24:00 (spD + 1 Punkte): Mittelwerte eines Schritts gelten für [t, t + Δt) und werden
        // als Treppe über ihren Schritt gezeichnet (Endpunkt 24:00 wiederholt den letzten Wert); der Ladezustand ist
        // ein Zustand am Ende eines Schritts und liegt deshalb auf dem Zeitpunkt t + Δt.
        function uhr(min) { return (Math.floor(min / 60) < 10 ? '0' : '') + Math.floor(min / 60) + ':' + (min % 60 < 10 ? '0' : '') + (min % 60); }
        var soc0 = tt ? tt.verteilung.soc : null;
        dsoc.push((tt ? soc0.mittel[spD - 1] : soc[Math.max(0, d * spD - 1)]) * 100);
        if (tt) { dsLo.push(soc0.p25[spD - 1] * 100); dsHi.push(soc0.p75[spD - 1] * 100); }
        for (var q = 0; q < spD; q++) {
            var ii = d * spD + q, hh = Math.floor(ii / spH), hT = Math.floor(q / spH);
            lab.push(uhr(Math.round(q * prof.schrittH * 60)));
            if (tt) {
                dl.push(tt.schritte.last[q]); db.push(tt.schritte.bezug[q]); dsoc.push(soc0.mittel[q] * 100);
                dsLo.push(soc0.p25[q] * 100); dsHi.push(soc0.p75[q] * 100);
                if (erz) erz.anlagen.forEach(function (r, k) { pvJe[k].push(tt.mittelStunden['pv' + k][hT]); });
                if (spot) dpr.push(tt.stunden.spot[hT]);
                continue;
            }
            dl.push(prof.werte[ii]); db.push(x.netzbezugReihe[ii]); dsoc.push(soc[ii] * 100);
            if (erz) erz.anlagen.forEach(function (r, k) { pvJe[k].push(r.stunden[hh] || 0); });
            if (mittel) dmit.push(mittel[hT]);
            if (spot) dpr.push(spot[(d * 24 + hT) % spot.length]);
        }
        lab.push('24:00');
        [dl, db, dmit, dpr].concat(pvJe).forEach(function (r) { if (r.length) r.push(r[r.length - 1]); });
        // Schwerpunkt des Tagesgangs je Teilanlage (Stundenwerte, Intervallmitte)
        var pvStunden = pvJe.map(function (r) { var z = []; for (var h = 0; h < 24; h++) z.push(r[h * spH]); return z; });
        function uhrDez(h) { var m = Math.round(h * 60); return uhr(m); }
        var os = U.chartOptions({ yTitle: 'Ladezustand [%]' });
        var ot = U.chartOptions({ yTitle: 'Leistung [kW]', xTicks: 8, decimals: 1 });
        ot.scales.y2 = { position: 'right', min: 0, max: 100, grid: { display: false }, ticks: { color: os.scales.y.ticks.color, callback: function (v) { return v + ' %'; } }, title: { display: true, text: 'Ladezustand [%]', color: os.scales.y.ticks.color } };
        var med = quartal ? ' (Median)' : '';
        var ds = [{ label: 'Last' + med, data: dl, borderColor: F.last, pointRadius: 0, borderWidth: 2, fill: false, stepped: 'before', order: 1 }];
        // Summe als Fläche dahinter (bei mehreren Teilanlagen), jede Teilanlage als eigene Linie – nicht gestapelt,
        // damit Lage und Zeitpunkt des Maximums je Ausrichtung erkennbar bleiben
        var stufe = 'before';                         // Wert gilt vom Punkt bis zum nächsten Punkt
        if (pvJe.length > 1) {
            var summe = pvJe[0].map(function (_, i) { return pvJe.reduce(function (s0, r0) { return s0 + (r0[i] || 0); }, 0); });
            ds.push({ label: 'PV gesamt' + (quartal ? ' (Mittel)' : ''), data: summe, borderColor: 'rgba(245,158,11,0.45)', backgroundColor: 'rgba(245,158,11,0.14)', pointRadius: 0, borderWidth: 1,
                fill: 'origin', stepped: stufe, order: 5 });
        }
        pvJe.forEach(function (reihe, k) {
            var r = erz.anlagen[k], farbe = PVF[k % PVF.length], einzeln = pvJe.length === 1;
            var spk = S.schwerpunktStunde(pvStunden[k]);
            ds.push({ label: 'PV ' + (namen[r.id] || 'Teilanlage ' + (k + 1)) + (quartal ? ' (Mittel' : ' (') + (spk !== null ? (quartal ? ', ' : '') + 'Schwerpunkt ' + uhrDez(spk) : '') + ')', data: reihe, borderColor: einzeln ? '#f59e0b' : farbe, backgroundColor: einzeln ? 'rgba(245,158,11,0.2)' : 'transparent',
                pointRadius: 0, borderWidth: 2, borderDash: PV_STRICH[k % PV_STRICH.length], fill: einzeln ? 'origin' : false, stepped: stufe, order: 3 });
        });
        if (mittel) ds.push({ label: 'PV Monatsmittel ' + MONATSNAMEN[monat], data: dmit, borderColor: 'rgba(245,158,11,0.75)', pointRadius: 0, borderWidth: 1, borderDash: [2, 3], fill: false, stepped: stufe, order: 2 });
        ds.push({ label: 'Netzbezug' + med, data: db, borderColor: F.bezug, pointRadius: 0, borderWidth: 2, borderDash: [5, 3], fill: false, stepped: stufe, order: 1 });
        ds.push({ label: 'Ladezustand' + (quartal ? ' (Mittel)' : ''), data: dsoc, borderColor: F.soc, pointRadius: 0, borderWidth: 2, fill: false, yAxisID: 'y2', einheit: '%', nachkomma: 0, order: 0, zeitpunkt: true });
        if (quartal) {
            // Band: mittlere Hälfte der Tage (25 %- bis 75 %-Quantil); in der Legende ein Eintrag, im Tooltip beide Grenzen
            var iLo = ds.length;
            ds.push({ label: 'Ladezustand 25 %-Quantil', data: dsLo, borderColor: F.soc + '66', borderWidth: 1, pointRadius: 0, fill: false, yAxisID: 'y2', einheit: '%', nachkomma: 0, order: 4, ohneLegende: true, zeitpunkt: true });
            ds.push({ label: 'Ladezustand 75 %-Quantil', legendText: 'Ladezustand mittlere Hälfte der Tage', data: dsHi, borderColor: F.soc + '66', backgroundColor: F.soc + '26', borderWidth: 1, pointRadius: 0,
                fill: { target: iLo }, yAxisID: 'y2', einheit: '%', nachkomma: 0, order: 4, zeitpunkt: true });
        }
        if (spot) {
            ot.scales.y3 = { position: 'right', grid: { display: false }, ticks: { color: os.scales.y.ticks.color, callback: function (v) { return fmt(v) + ' ct'; } },
                title: { display: true, text: 'Börsenpreis [ct/kWh]', color: os.scales.y.ticks.color } };
            ds.push({ label: 'Börsenpreis (Day-Ahead)' + med, data: dpr, borderColor: '#e879f9', pointRadius: 0, borderWidth: 1.5, borderDash: [1, 2], fill: false, stepped: stufe,
                yAxisID: 'y3', einheit: 'ct/kWh', nachkomma: 2, stack: 'preis', order: 0 });
        }
        // Legende und Tooltip in fachlicher Reihenfolge, gezeichnet wird nach „order“ (PV hinten, Ladezustand vorn)
        ot.plugins.legend.labels.sort = function (a, b) { return a.datasetIndex - b.datasetIndex; };
        ot.plugins.legend.labels.filter = function (it, data) { return !data.datasets[it.datasetIndex].ohneLegende; };
        if (root.Chart && root.Chart.defaults.plugins.legend.labels.generateLabels) {
            var basis = root.Chart.defaults.plugins.legend.labels.generateLabels;
            ot.plugins.legend.labels.generateLabels = function (c) {
                return basis(c).map(function (it) { var d = c.data.datasets[it.datasetIndex]; if (d && d.legendText) it.text = d.legendText; return it; });
            };
        }
        ot.plugins.tooltip.itemSort = function (a, b) { return a.datasetIndex - b.datasetIndex; };
        // Tooltip: Zeitspanne des Schritts; Mittelwerte gelten für die Spanne, der Ladezustand für ihren Beginn
        ot.plugins.tooltip.filter = function (it) { return it.dataIndex < spD || !!it.dataset.zeitpunkt; };
        ot.plugins.tooltip.callbacks.title = function (items) {
            var i = items.length ? items[0].dataIndex : 0;
            return i < spD ? lab[i] + '–' + lab[i + 1] : lab[i];
        };
        var labelStandard = ot.plugins.tooltip.callbacks.label;
        ot.plugins.tooltip.callbacks.label = function (c) {
            if (!c.dataset.zeitpunkt) return labelStandard(c);
            return U.tooltipText(Object.assign({}, c.dataset, { label: c.dataset.label + ' um ' + lab[c.dataIndex] }), c.parsed.y, {});
        };
        var alt = charts['pvc-sp-tag'];
        if (alt && alt.data.datasets.length !== ds.length) { alt.destroy(); delete charts['pvc-sp-tag']; }   // Anzahl Teilanlagen geändert
        chart('pvc-sp-tag', { type: 'line', options: ot, data: { labels: lab, datasets: ds } });

        if (quartal) {
            caption('pvc-sp-tag-caption', 'Typischer Tag im ' + S.QUARTALE[quartal].label + ': je ' + (prof.schrittH < 1 ? 'Viertelstunde' : 'Stunde') + ' der Median über ' + fmt(tt.tage) +
                ' Tage, für Last, Netzbezug mit Speicher' + (spot ? ' und Börsenpreis' : '') + ' jeweils getrennt gebildet. ' +
                (erz ? 'PV je Teilanlage ist der Mittelwert je Stunde – glatt, ohne Wetterzacken einzelner Stunden; der Schwerpunkt in der Legende zeigt, wann die Teilanlage im Mittel erzeugt (Sonnenhöchststand in Hannover ≈ 12:20 MEZ). ' : '') +
                'Der Ladezustand ist als Mittelwert dargestellt, das Band zeigt die mittlere Hälfte der Tage (25 %- bis 75 %-Quantil): Der Speicher ist an manchen Tagen fast leer, an anderen voll – ein Median läge dann fast immer am Mindest-Ladezustand. ' +
                'Die Kurven zeigen das übliche Verhalten in der Jahreszeit; weil jede für sich gemittelt ist, ergibt Last − PV nicht genau den Netzbezug. ' +
                'Jeder Wert gilt für seinen Zeitschritt und ist als Stufe darüber gezeichnet (z. B. 11:00–12:00), Zeiten in MEZ ohne Sommerzeit. ' +
                (pvJe.length > 1 ? 'Jede Teilanlage ist eine eigene Linie, damit die Ausrichtung am Tagesgang erkennbar ist; die Fläche dahinter ist ihre Summe. ' : '') +
                (quartal === 'winter' ? 'Der Winter umfasst Januar, Februar und Dezember desselben Simulationsjahres. ' : '') +
                (!erz ? 'Keine aktive PV-Teilanlage. ' : erz.quelle === 'pvgis' ? 'PV aus dem typischen Wetterjahr (PVGIS). ' : 'PV aus dem Ersatzmodell. '));
            return;
        }
        var tmy = erz && erz.quelle === 'pvgis' && erz.index && erz.index.pvgis && erz.index.pvgis.tmy_monate;
        var jahrTMY = tmy ? tmy[String(monat + 1)] : null;
        var wetter = !erz ? 'Keine aktive PV-Teilanlage. ' : jahrTMY ? 'PV mit dem Wetter des typischen Jahres (PVGIS, ' + MONATSNAMEN[monat] + ' = ' + jahrTMY + ') – einzelne Tage können bewölkt sein; die dünne Linie zeigt das Monatsmittel. '
            : erz.quelle !== 'pvgis' ? 'PV aus dem Ersatzmodell (Näherung ohne reales Wetter). ' : 'PV mit dem Wetter des typischen Jahres (PVGIS) – einzelne Tage können bewölkt sein. ';
        var datum = tagInfo ? P.formatDate(tagInfo.iso) : 'Tag ' + (d + 1);
        caption('pvc-sp-tag-caption', 'Beispieltag ' + (tagWahl.modus === 'datum' ? '' : MODUS_TEXT[tagWahl.modus] + ' ') + '(' + datum + '): Last' + (prof.schrittH < 1 ? ' (¼-h-Werte)' : ' (Stundenwerte)') +
            ', PV je Teilanlage als eigene Linie' + (pvJe.length > 1 ? ' (Fläche = Summe)' : '') + ' mit Schwerpunkt des Tagesgangs, Netzbezug mit Speicher und Ladezustand (rechte Achse)' +
            (spot ? ', dazu der Börsenpreis der Stunde (äußere rechte Achse' + (cp ? '; die Preisoptimierung lädt in den günstigen und entlädt in den teuren Stunden' : '') + ')' : '') +
            '. Jeder Wert gilt für seinen Zeitschritt und ist als Stufe darüber gezeichnet (z. B. 11:00–12:00), Zeiten in MEZ ohne Sommerzeit; der Ladezustand gilt für den Zeitpunkt. ' + wetter);
    }

    /** Glossar im Speicher-Tab und im Report-Anhang (#37); Texte ohne Zahlen, daher einmalig. */
    function glossarRender() {
        var a = U.el('pvc-sp-glossar');
        if (a && !a.innerHTML) a.innerHTML = U.glossarHTML();
        var r = U.el('pvc-report-glossar');
        if (r && !r.innerHTML) r.innerHTML = '<h4>Begriffe der 2.500-h-Grenze und des Speichers</h4>' + U.glossarHTML();
    }

    U.renderers.push(render, glossarRender);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 5 – Preise: Energiepreis, Einspeiseerlöse, Preisentwicklung (#18)   */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, Pr = root.PVCPreise, P = root.PVCParams;
    if (!U || !Pr) return;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }
    function eur(x) { return fmt(x, 0) + ' €'; }
    function ct(x) { return x === null || x === undefined ? '–' : fmt(x, 2); }
    function chart(id, cfg) {
        var c = U.el(id);
        if (!c || !root.Chart) return;
        if (charts[id]) { charts[id].data = cfg.data; charts[id].options = cfg.options; charts[id].update('none'); }
        else charts[id] = new root.Chart(c.getContext('2d'), cfg);
    }

    function tabelle(pr, v) {
        var spalten = [{ t: 'Überschuss, nur PV', b: pr.pv }];
        if (pr.speicher) spalten.push({ t: 'Überschuss, PV + Speicher', b: pr.speicher });
        spalten.push({ t: 'Volleinspeisung', b: pr.voll });
        var foerd = v.pr_verguetung === 'marktpraemie';
        var zeilen = [
            ['Vermiedener Energiebezug [kWh/a]', function (b) { return fmt(b.vermiedenKWh); }],
            ['Wert des vermiedenen Bezugs [€/a]', function (b) { return eur(b.energieWertEUR); }],
            ['… je kWh [ct/kWh]', function (b) { return ct(b.energieWertCt); }],
            ['Einspeisung [kWh/a]', function (b) { return fmt(b.einspeisungKWh); }],
            ['Einspeiseerlös [€/a]', function (b) { return eur(b.erloesEUR); }],
            ['… je kWh [ct/kWh]', function (b) { return ct(b.erloesCt); }]
        ];
        if (pr.speicher && pr.speicher.zeitwertEUR !== undefined) {
            zeilen.splice(3, 0, ['davon zeitliche Verschiebung durch den Speicher [€/a]', function (b) { return b.zeitwertEUR !== undefined ? eur(b.zeitwertEUR) : '–'; }]);
        }
        if (foerd) zeilen.push(['davon Marktprämie [€/a]', function (b) { return eur(b.marktpraemieEUR); }]);
        zeilen.push(['Einspeisung bei negativen Preisen [kWh/a]', function (b) { return fmt(b.einspeisungNegativKWh); }]);
        if (foerd) zeilen.push(['Erlös nach Förderende [ct/kWh]', function (b) { return ct(b.erloesNachFoerderungCt); }]);
        return '<table class="comparison-table pvc-netz-table"><thead><tr><th>Jahr 1, netto</th>' + spalten.map(function (s) { return '<th>' + esc(s.t) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + '</td>' + spalten.map(function (s) { return '<td class="num">' + z[1](s.b) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table><p class="pvc-chart-caption">Nur der Energieanteil des Bezugs; Netzentgelte, Steuern und Umlagen stehen in Tab 2–4. ' +
            'Volleinspeisung zum Vergleich: gesamte Erzeugung bis zur Einspeisegrenze verkauft, kein Eigenverbrauch, keine Netzentgelt-Vorteile.' +
            (pr.speicher && pr.speicher.zeitwertEUR !== undefined ? ' Zeitliche Verschiebung = was der Speicher dadurch gewinnt, dass er Bezug aus teuren in günstige Stunden verlegt (Stundenwert minus ' + ct(pr.speicher.refCt) + ' ct/kWh Bezugswert); ' +
                'lädt er aus dem Netz, sinkt der vermiedene Bezug dafür um die Verluste.' : '') + '</p>';
    }

    function entwicklungHTML(v) {
        var jahre = [1, 5, 10, 15, 20, 25, 30], teile = [['energie', 'Energiepreis'], ['netz', 'Netzentgelte'], ['umlagen', 'Steuern und Umlagen'], ['betrieb', 'Betriebskosten']];
        return '<table class="comparison-table pvc-netz-table"><thead><tr><th>Preisindex (Jahr 1 = 100)</th><th>%/a</th>' + jahre.map(function (j) { return '<th>Jahr ' + j + '</th>'; }).join('') + '</tr></thead><tbody>' +
            teile.map(function (t) {
                return '<tr><td>' + esc(t[1]) + '</td><td class="num">' + fmt(Number(v['pr_st_' + t[0]]), 1) + '</td>' + jahre.map(function (j) { return '<td class="num">' + fmt(100 * Pr.index(v, t[0], j), 0) + '</td>'; }).join('') + '</tr>';
            }).join('') + '</tbody></table><p class="pvc-chart-caption">Nominale Fortschreibung je Bestandteil. Der anzulegende Wert bleibt über die Förderdauer fest; danach folgt der Erlös dem Marktwert Solar und steigt mit dem Energiepreis.</p>';
    }

    function render(state, results) {
        var box = U.el('pvc-pr-kpis');
        if (!box) return;
        var v = P.getValues(state), pr = results.preise;
        var hin = U.el('pvc-pr-hinweis'), notes = [];
        U.el('pvc-pr-entwicklung').innerHTML = entwicklungHTML(v);
        if (!pr) {
            box.innerHTML = '';
            U.el('pvc-pr-tabelle').innerHTML = '';
            if (hin) hin.innerHTML = '<div class="pvc-note warn">Erlöse und Energiewerte erscheinen, sobald in Tab 3 eine aktive PV-Teilanlage angelegt ist.</div>';
            return;
        }
        var b = pr.speicher || pr.pv, spot = b.spot;
        if (!spot) notes.push(['warn', 'Börsenpreise nicht geladen: Einspeiseerlöse ohne Stundenwerte (anzulegender Wert), kein Spotprofil möglich.']);
        if (spot) notes.push(['', 'Börsenpreise ' + spot.jahr + ' (Day-Ahead DE-LU, Stundenmittel MEZ) skaliert auf ' + fmt(spot.mittelCt, 2) + ' ct/kWh (Faktor ' + fmt(spot.faktor, 3) + '). ' +
            'Quelle: ' + Pr.QUELLE_SPOT + '. Das PV-Profil ist ein typisches Wetterjahr (TMY) und kennt die Kopplung von Sonnenstunden und Preisen im Referenzjahr nicht – der Marktwert Solar fällt dadurch eher etwas zu hoch aus.']);
        if (v.pr_ohne_vorsteuer) notes.push(['', 'Ohne Vorsteuerabzug: Bezugskosten, Investition und Betrieb zählen in der Wirtschaftlichkeit mit ' + fmt(Number(v.pr_ust)) + ' % Umsatzsteuer (Faktor ' + fmt(Pr.bruttoFaktor(v), 2) + '); die Tabellen hier sind netto. Einspeiseerlöse bleiben netto.']);
        if (pr.art === 'voll') notes.push(['warn', 'Volleinspeisung gewählt: In der Wirtschaftlichkeit (Tab 6) zählen nur die Erlöse der Spalte „Volleinspeisung“ – kein vermiedener Bezug, keine Netzentgelt-Vorteile, kein Speicher.']);
        if (b.modell === 'struktur') notes.push(['', 'Strukturierte Beschaffung: Die Grundmenge ist über Terminprodukte (Base/Peak) abgesichert, die Restmenge wird am Spotmarkt beschafft. Vermiedener Bezug zählt mit dem Mischpreis ' + ct(b.mischCt) +
            ' ct/kWh (Annahme, ' + esc(Pr.QUELLE_MISCHPREIS) + '). Verschiebt ein Speicher Bezug in andere Stunden, ändert sich nur die Spot-Residualmenge – diese Verschiebung zählt mit dem Börsenpreis der Stunde (Mischpreis + Abweichung vom Jahresmittel).']);
        if (b.modell === 'fest' && v.sp_aktiv && v.sp_strat_preis) notes.push(['warn', 'Speicher-Strategie „Preisoptimierung“ gewählt, aber Energiepreis „Festpreis“: Bei einem Festpreis ist jede Stunde gleich viel wert, die Strategie bleibt ohne Wirkung. Für die Preisoptimierung „Spotprofil“ oder „Strukturierte Beschaffung“ wählen.']);
        if (hin) hin.innerHTML = notes.map(function (n) { return '<div class="pvc-note ' + n[0] + '">' + esc(n[1]) + '</div>'; }).join('');

        var negAnteil = b.einspeisungKWh > 0 ? b.einspeisungNegativKWh / b.einspeisungKWh : 0;
        // Mit Speicher-Verschiebung (#38): Wert je kWh ohne den Zeitwert, der separat in €/a steht
        var mitZeit = b.zeitwertEUR !== undefined && Math.abs(b.zeitwertEUR) > 0.5 && b.vermiedenKWh > 0;
        var wertCt = mitZeit ? (b.energieWertEUR - b.zeitwertEUR) * 100 / b.vermiedenKWh : b.energieWertCt;
        box.innerHTML =
            kpi('Wert je vermiedener kWh', ct(wertCt), 'ct/kWh', (b.modell === 'spot' ? 'Spotprofil + ' + fmt(Number(v.pr_spot_aufschlag), 2) + ' ct Aufschlag'
                : b.modell === 'struktur' ? 'Mischpreis Strukturbeschaffung' : 'Festpreis Liefervertrag') +
                (mitZeit ? '; dazu zeitliche Verschiebung durch den Speicher ' + eur(b.zeitwertEUR) + '/a' : '')) +
            (b.profilfaktor !== undefined ? kpi('Profilfaktor vermiedener Bezug', fmt(b.profilfaktor, 2), '', 'Börsenpreis zur Zeit des Eigenverbrauchs ÷ Jahresmittel', b.profilfaktor < 0.8 ? 'warn' : '') : '') +
            (b.differenzEUR !== undefined ? kpi('Spot gegenüber Festpreis', fmt(b.differenzEUR), '€/a', 'bei gleichem Mittel ' + ct(b.festVergleichCt) + ' ct/kWh: ' + ct(b.energieWertCt) + ' statt ' + ct(b.festVergleichCt) + ' ct je kWh', b.differenzEUR < 0 ? 'warn' : 'good') : '') +
            kpi('Erlös je eingespeister kWh', ct(b.erloesCt), 'ct/kWh', ({ marktpraemie: 'Marktprämie, AW ' + fmt(Number(v.pr_anzulegender_wert), 2) + ' ct', sonstige: 'sonstige Direktvermarktung', keine: 'keine Vergütung' })[v.pr_verguetung] + ' − ' + fmt(Number(v.pr_vermarktung), 2) + ' ct Vermarktung') +
            (b.marktwertSolarCt !== null ? kpi('Marktwert Solar', ct(b.marktwertSolarCt), 'ct/kWh', 'mit dem PV-Profil gewichteter Börsenpreis') : '') +
            (spot ? kpi('Einspeisung bei negativen Preisen', fmt(negAnteil * 100, 1), '%', fmt(b.einspeisungNegativKWh) + ' kWh/a · ' + fmt(spot.stundenNegativ) + ' Stunden mit negativem Preis', negAnteil > 0.2 ? 'warn' : '') : '');
        U.el('pvc-pr-tabelle').innerHTML = tabelle(pr, v);

        var nar = U.el('pvc-pr-narrativ');
        if (nar) {
            var t = 'Jede selbst verbrauchte kWh spart im ersten Jahr <b>' + ct(wertCt) + ' ct</b> Energiepreis (netto, zuzüglich der Netzentgelte, Steuern und Umlagen aus Tab 2), jede eingespeiste kWh bringt <b>' + ct(b.erloesCt) + ' ct</b>. ';
            if (b.modell === 'spot' && b.differenzEUR !== undefined) {
                t += 'Mit dem Spotprofil ist der vermiedene Bezug ' + eur(Math.abs(b.differenzEUR)) + ' pro Jahr ' + (b.differenzEUR < 0 ? 'weniger' : 'mehr') + ' wert als bei einem Festpreis gleichen Mittelwerts, weil PV-Strom vor allem mittags anfällt, wenn der Börsenpreis niedrig ist. ';
            } else if (b.modell === 'struktur') {
                t += 'Bei strukturierter Beschaffung ersetzt eigener PV-Strom Bezug zum Mischpreis von ' + ct(b.mischCt) + ' ct/kWh' +
                    (b.zeitwertEUR !== undefined ? '; der Speicher verschiebt zusätzlich ' + fmt(Math.abs(b.verschiebungKWh)) + ' kWh Netzbezug zeitlich und gewinnt dadurch ' + eur(b.zeitwertEUR) + ' pro Jahr' : '') + '. ';
            } else if (b.profilfaktor !== undefined) {
                t += 'Beim Festpreis spielt die Uhrzeit keine Rolle. Mit einem börsenindizierten Vertrag wäre der vermiedene Bezug nur das ' + fmt(b.profilfaktor, 2) + '-Fache des mittleren Börsenpreises wert. ';
            }
            if (spot && negAnteil > 0.05) t += fmt(negAnteil * 100, 0) + ' % der Einspeisung fallen in Stunden mit negativem Preis' + (v.pr_negativ ? ' und werden nicht vergütet.' : '.');
            nar.innerHTML = t;
        }

        // Diagramme: mittlerer Tagesverlauf und Monatsmarktwerte
        var sp = Pr.spotProfil(v);
        if (!sp) return;
        var tv = Pr.tagesverlauf(sp), pvTag = new Array(24).fill(0), pvS = results.erzeugung.stunden;
        for (var h = 0; h < 8760; h++) pvTag[h % 24] += pvS[h] / 365;
        var o = U.chartOptions({ yTitle: 'Börsenpreis [ct/kWh]', unit: 'ct/kWh', decimals: 2, xTicks: 12 });
        o.scales.y.beginAtZero = false;
        o.scales.y2 = { position: 'right', beginAtZero: true, grid: { display: false }, ticks: { color: o.scales.y.ticks.color, callback: function (x) { return fmt(x); } }, title: { display: true, text: 'PV [kW]', color: o.scales.y.ticks.color } };
        chart('pvc-pr-tag', {
            type: 'line', options: o,
            data: {
                labels: tv.gesamt.map(function (_, k) { return (k < 10 ? '0' : '') + k + ':00'; }), datasets: [
                    { label: 'Sommer (Apr–Sep)', data: tv.sommer, borderColor: '#f472b6', pointRadius: 0, borderWidth: 2, fill: false },
                    { label: 'Winter (Okt–Mär)', data: tv.winter, borderColor: '#38bdf8', pointRadius: 0, borderWidth: 2, fill: false },
                    { label: 'Jahresmittel', data: tv.gesamt, borderColor: '#94a3b8', pointRadius: 0, borderWidth: 1, borderDash: [4, 3], fill: false },
                    { label: 'PV mittlerer Tag', data: pvTag, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.15)', pointRadius: 0, borderWidth: 1.5, fill: true, yAxisID: 'y2', einheit: 'kW', nachkomma: 0 }
                ]
            }
        });
        var cap = U.el('pvc-pr-tag-caption');
        if (cap) cap.textContent = 'Mittlerer Tagesverlauf der Börsenpreise ' + sp.jahr + ' (skaliert) und der PV-Erzeugung: Mittags drückt PV die Preise, besonders im Sommer.';
        if (b.marktwertSolarMonateCt) {
            var mm = new Array(12).fill(0), mn = new Array(12).fill(0), mj = root.PVCPV.MONAT_JE_STUNDE;
            for (var h2 = 0; h2 < 8760; h2++) { mm[mj[h2]] += sp.werte[h2]; mn[mj[h2]]++; }
            var om = U.chartOptions({ yTitle: 'ct/kWh', unit: 'ct/kWh', decimals: 2 });
            om.scales.y.beginAtZero = false;
            var ds = [
                { type: 'bar', label: 'Börsenpreis Monatsmittel', data: mm.map(function (x, k) { return x / mn[k]; }), backgroundColor: 'rgba(56,189,248,0.5)' },
                { type: 'bar', label: 'Marktwert Solar', data: b.marktwertSolarMonateCt, backgroundColor: 'rgba(245,158,11,0.7)' }
            ];
            if (v.pr_verguetung === 'marktpraemie') ds.push({ type: 'line', label: 'Anzulegender Wert', data: new Array(12).fill(Number(v.pr_anzulegender_wert)), borderColor: '#34d399', pointRadius: 0, borderWidth: 2, borderDash: [5, 3] });
            chart('pvc-pr-monate', { type: 'bar', options: om, data: { labels: MONATE, datasets: ds } });
            var cm = U.el('pvc-pr-monate-caption');
            if (cm) cm.textContent = 'Monatsmarktwert Solar gegenüber dem mittleren Börsenpreis. Liegt der Marktwert unter dem anzulegenden Wert, gleicht die Marktprämie die Differenz aus (außer in Stunden mit negativem Preis).';
        }
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 6 – Ergebnisse: Wirtschaftlichkeit (#19)                             */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, W = root.PVCWirtschaft, P = root.PVCParams;
    if (!U || !W) return;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var SZ = [['worst', 'Worst'], ['likely', 'Likely'], ['best', 'Best']];
    var FARBE = { worst: '#f87171', likely: '#38bdf8', best: '#34d399' };

    function kpi(label, value, unit, sub, cls, inf) {
        return '<div class="pvc-kpi ' + (cls || '') + '"><div class="k-label">' + esc(label) + (inf || '') + '</div>' +
            '<div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + sub + '</div>' : '') + '</div>';
    }
    function eur(x) { return x === null || x === undefined || !isFinite(x) ? '–' : fmt(x, 0) + ' €'; }
    function jahre(x) { return x === null || x === undefined ? 'nicht im Zeitraum' : fmt(x, 1) + ' a'; }
    function pct(x) { return x === null || x === undefined ? '–' : fmt(x * 100, 1) + ' %'; }
    function chart(id, cfg) {
        var c = U.el(id);
        if (!c || !root.Chart) return;
        if (charts[id]) { charts[id].data = cfg.data; charts[id].options = cfg.options; charts[id].update('none'); }
        else charts[id] = new root.Chart(c.getContext('2d'), cfg);
    }

    function szenarioTabelle(h, v, peakRisiko) {
        var g = function (id, k) { return Number(v['wi_sz_' + id + k]); };
        var zeilen = [
            ['Kapitalwert', function (z) { return eur(z.kapitalwert); }],
            ['Investgrenze PV je 100 kWp (netto)', function (z, n) { return eur(h.szenarienGrenze[n]); }],
            ['Dynamische Amortisation', function (z) { return jahre(z.amortisation); }],
            ['Interner Zinsfuß', function (z) { return pct(z.izf); }],
            ['Zinssatz', function (z) { return pct(z.r); }]
        ];
        var ann = function (k) {
            var u = k === '_w' ? 'w' : 'b';
            return ['Energiepreis ' + vz(g('energie', k)) + ' %', 'Steigerung ' + vz(g('steig', k)) + ' Pp.', 'PV-Ertrag ' + vz(g('ertrag', k)) + ' %', 'Netzentgelte ' + vz(g('netz', k)) + ' %',
                'Investition ' + vz(g('invest', k)) + ' %', 'Betrieb ' + vz(g('betrieb', k)) + ' %', 'Zins ' + vz(g('zins', k)) + ' Pp.'].join(' · ') +
                (u === 'w' && h.id === 'speicher' && peakRisiko ? ' · Peak Shaving verfehlt (Jahreshöchstleistung wie ohne Speicher)' : '');
        };
        return '<table class="comparison-table pvc-netz-table"><thead><tr><th>' + esc(h.titel) + '</th>' + SZ.map(function (s) { return '<th>' + s[1] + '</th>'; }).join('') + '</tr></thead><tbody>' +
            zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + '</td>' + SZ.map(function (s) { return '<td class="num">' + z[1](h.szenarien[s[0]], s[0]) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table><p class="pvc-chart-caption" style="margin-bottom:1.2rem"><b>Worst:</b> ' + esc(ann('_w')) + '<br><b>Best:</b> ' + esc(ann('_b')) + '</p>';
    }
    function vz(x) { return (x > 0 ? '+' : '') + fmt(x, 1); }

    function variantenTabelle(w) {
        var vs = w.varianten;
        var zeilen = [
            ['PV-Leistung [kWp]', function (x) { return fmt(x.kWp); }],
            ['Investition [€]', function (x) { return eur(x.modell.investEUR * x.modell.brutto); }],
            ['Kapitalwert Likely [€]', function (x) { return '<b>' + eur(x.szenarien.likely.kapitalwert) + '</b>'; }],
            ['Kapitalwert Worst / Best [€]', function (x) { return eur(x.szenarien.worst.kapitalwert) + ' / ' + eur(x.szenarien.best.kapitalwert); }],
            ['Investgrenze PV je kWp [€/kWp]', function (x) { return eur(x.investgrenzeJeKWp); }],
            ['Investgrenze PV je 100 kWp [€]', function (x) { return eur(x.investgrenzeJe100kWp); }],
            ['… nur Netzentgelt-Vorteil je 100 kWp [€]', function (x) { return eur(x.nurNetzentgeltJe100kWp); }],
            ['Dynamische Amortisation', function (x) { return jahre(x.szenarien.likely.amortisation); }],
            ['Interner Zinsfuß', function (x) { return pct(x.szenarien.likely.izf); }],
            ['Stromgestehungskosten PV [ct/kWh]', function (x) { return x.lcoeCt === null || x.lcoeCt === undefined ? '–' : fmt(x.lcoeCt, 2); }],
            ['Speicher-Gestehungskosten [ct/kWh]', function (x) { return x.lcosCt === null || x.lcosCt === undefined ? '–' : fmt(x.lcosCt, 1); }]
        ];
        return '<table class="comparison-table pvc-netz-table"><thead><tr><th>Variante</th>' + vs.map(function (x) { return '<th' + (x === w.haupt ? ' class="pvc-haupt"' : '') + '>' + esc(x.titel) + (x === w.haupt ? ' ★' : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
            zeilen.map(function (z) { return '<tr><td>' + esc(z[0]) + '</td>' + vs.map(function (x) { return '<td class="num">' + z[1](x) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table><p class="pvc-chart-caption">★ Hauptvariante. Investgrenze = Investition in die PV, bei der der Kapitalwert (Likely) null wird; beim Speicher bei gegebener Speicherinvestition. ' +
            '„Nur Netzentgelt-Vorteil“ entspricht der Folienlogik ohne Energie, Umlagen, Einspeisung und Betrieb. Teilanlagen einzeln gerechnet – zusammen ergeben sie wegen des gemeinsamen Eigenverbrauchs nicht genau die Gesamtanlage.</p>';
    }

    function reiheHTML(z) {
        var k = ['jahr', 'vermiedenKWh', 'einspeisungKWh', 'benutzungsdauerH', 'energie', 'netzentgelt', 'umlagen', 'einspeisung', 'betrieb', 'ersatz', 'cashflow', 'barwert', 'kumuliert'];
        var kopf = ['Jahr', 'Vermiedener Bezug [kWh]', 'Einspeisung [kWh]', 'h [h/a]', 'Energie [€]', 'Netzentgelt [€]', 'Umlagen/Steuern [€]', 'Einspeisung [€]', 'Betrieb [€]', 'Ersatz/Ende [€]', 'Zahlung [€]', 'Barwert [€]', 'kumuliert [€]'];
        var zeile0 = '<tr><td class="num">0</td><td colspan="9">Investition</td><td class="num">' + fmt(-z.investEUR) + '</td><td class="num">' + fmt(-z.investEUR) + '</td><td class="num">' + fmt(-z.investEUR) + '</td></tr>';
        return '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table pvc-reihe"><thead><tr>' + kopf.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' + zeile0 +
            z.zeilen.map(function (r) {
                return '<tr>' + k.map(function (key) {
                    var x = key === 'ersatz' ? r.ersatz + r.ende : r[key];
                    var t = key === 'benutzungsdauerH' ? fmt(x) + (r.tarifstufe === 'ab' ? ' (ab)' : ' (unter)') : fmt(x);
                    return '<td class="num">' + t + '</td>';
                }).join('') + '</tr>';
            }).join('') + '</tbody></table></div>';
    }

    function render(state, results) {
        var box = U.el('pvc-wi-kpis');
        if (!box) return;
        var w = results.wirtschaft, v = P.getValues(state);
        var hin = U.el('pvc-wi-hinweis');
        if (!w) {
            box.innerHTML = '';
            ['pvc-wi-szenarien', 'pvc-wi-varianten', 'pvc-wi-reihe', 'pvc-wi-narrativ'].forEach(function (id) { var e = U.el(id); if (e) e.innerHTML = ''; });
            if (hin) hin.innerHTML = '<div class="pvc-note warn">Die Wirtschaftlichkeit erscheint, sobald in Tab 3 eine aktive PV-Teilanlage angelegt ist und die Netzentgelte vollständig sind.</div>';
            return;
        }
        var h = w.haupt, L = h.szenarien.likely, br = h.modell.brutto;
        // Investgrenze je Szenario (netto, PV, je 100 kWp)
        h.szenarienGrenze = {};
        SZ.forEach(function (s) {
            var z = h.szenarien[s[0]], spInv = (h.modell.investEUR - h.modell.investPVEUR) * (s[0] === 'likely' ? 1 : 1 + Number(v['wi_sz_invest' + (s[0] === 'worst' ? '_w' : '_b')]) / 100);
            h.szenarienGrenze[s[0]] = h.kWp > 0 ? (z.investgrenzeEUR / br - spInv) / h.kWp * 100 : null;
        });
        var notes = [];
        if (results.netz && !v.netz_vnb_werte) notes.push(['warn', 'Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.']);
        if (results.lastprofil.quelle !== 'lastgang') notes.push(['warn', 'Gerechnet mit dem synthetischen Lastprofil. Eigenverbrauch und Spitze sind erst mit dem gemessenen ¼-h-Lastgang belastbar.']);
        if (br > 1) notes.push(['', 'Ohne Vorsteuerabzug: Kapitalwert und Zahlungsreihe brutto (Bezug, Investition, Betrieb mit ' + fmt(Number(v.pr_ust)) + ' % USt). Investgrenzen netto angegeben – brutto das ' + fmt(br, 2) + '-Fache.']);
        if (hin) hin.innerHTML = notes.map(function (n) { return '<div class="pvc-note ' + n[0] + '">' + esc(n[1]) + '</div>'; }).join('');

        box.innerHTML =
            kpi('Kapitalwert (Likely)', fmt(L.kapitalwert), '€', h.titel + ' · ' + fmt(h.modell.T) + ' a · Zins ' + fmt(w.zins * 100, 2) + ' %', L.kapitalwert >= 0 ? 'good' : 'warn') +
            kpi('Investgrenze PV', fmt(h.investgrenzeJeKWp), '€/kWp', fmt(h.investgrenzeJe100kWp) + ' € je 100 kWp · geplant ' + fmt(h.modell.investPVEUR / Math.max(1e-9, h.kWp)) + ' €/kWp',
                h.investgrenzeJeKWp >= h.modell.investPVEUR / Math.max(1e-9, h.kWp) ? 'good' : 'warn') +
            kpi('Nur Netzentgelt-Vorteil', fmt(h.nurNetzentgeltJe100kWp), '€ je 100 kWp', 'Folienlogik zum Vergleich') +
            kpi('Dynamische Amortisation', L.amortisation === null ? '–' : fmt(L.amortisation, 1), L.amortisation === null ? '' : 'a', L.amortisation === null ? 'nicht innerhalb des Betrachtungszeitraums' : 'Kapitalwert kumuliert ≥ 0') +
            kpi('Interner Zinsfuß', L.izf === null ? '–' : fmt(L.izf * 100, 1), L.izf === null ? '' : '%', 'Vergleich: Zins ' + fmt(w.zins * 100, 2) + ' %', L.izf !== null && L.izf > w.zins ? 'good' : '') +
            kpi('Stromgestehungskosten PV', h.lcoeCt === null || h.lcoeCt === undefined ? '–' : fmt(h.lcoeCt, 2), 'ct/kWh', 'Barwert der Kosten ÷ Barwert der Erzeugung' + (h.lcosCt ? ' · Speicher ' + fmt(h.lcosCt, 1) + ' ct je entladener kWh' : '')) +
            (w.speicherMehrwert ? kpi('Mehrwert des Speichers', fmt(w.speicherMehrwert.kapitalwertEUR), '€', 'Kapitalwert PV + Speicher − nur PV (Likely)', w.speicherMehrwert.kapitalwertEUR >= 0 ? 'good' : 'warn') : '') +
            (w.preisMehrwert ? kpi('Mehrwert der Preisoptimierung', fmt(w.preisMehrwert.kapitalwertEUR), '€', 'Kapitalwert Preisoptimierung − Eigenverbrauch (Likely) · Worst ' + eur(w.preisMehrwert.worstEUR) + ' · Best ' + eur(w.preisMehrwert.bestEUR),
                w.preisMehrwert.kapitalwertEUR >= 0 ? 'good' : 'warn') : '');
        U.el('pvc-wi-szenarien').innerHTML = szenarioTabelle(h, v, results.speicher && results.speicher.peakRisiko);
        U.el('pvc-wi-varianten').innerHTML = variantenTabelle(w);
        U.el('pvc-wi-reihe').innerHTML = reiheHTML(L);

        var nar = U.el('pvc-wi-narrativ');
        if (nar) {
            var z1 = L.zeilen[0];
            var t = 'Die Hauptvariante <b>' + esc(h.titel) + '</b> erreicht im Szenario Likely einen <b>Kapitalwert von ' + eur(L.kapitalwert) + '</b> über ' + fmt(h.modell.T) + ' Jahre bei ' + fmt(w.zins * 100, 2) + ' % Zins' +
                (L.amortisation !== null ? ' und amortisiert sich nach ' + fmt(L.amortisation, 1) + ' Jahren. ' : '; sie amortisiert sich im Betrachtungszeitraum nicht. ') +
                'Im ersten Jahr tragen der vermiedene Energiebezug ' + eur(z1.energie) + ', die Netzentgelte ' + eur(z1.netzentgelt) + ', Steuern und Umlagen ' + eur(z1.umlagen) + ' und die Einspeisung ' + eur(z1.einspeisung) +
                ' bei; der Betrieb kostet ' + eur(-z1.betrieb) + '. ' +
                'Die PV dürfte höchstens <b>' + eur(h.investgrenzeJe100kWp) + ' je 100 kWp</b> kosten (' + eur(h.investgrenzeJeKWp) + ' je kWp); nach der reinen Netzentgelt-Logik der Folien wären es nur ' + eur(h.nurNetzentgeltJe100kWp) + '. ' +
                'Die Spanne Worst bis Best reicht von ' + eur(h.szenarien.worst.kapitalwert) + ' bis ' + eur(h.szenarien.best.kapitalwert) + '.';
            if (w.speicherMehrwert) t += ' Der Speicher ' + (w.speicherMehrwert.kapitalwertEUR >= 0 ? 'erhöht' : 'senkt') + ' den Kapitalwert gegenüber „nur PV“ um ' + eur(Math.abs(w.speicherMehrwert.kapitalwertEUR)) + '.';
            if (w.preisMehrwert) t += ' Die Preisoptimierung am Spotmarkt ' + (w.preisMehrwert.kapitalwertEUR >= 0 ? 'bringt' : 'kostet') + ' gegenüber dem gleichen Speicher im Eigenverbrauch ' + eur(Math.abs(w.preisMehrwert.kapitalwertEUR)) +
                ' Kapitalwert (Worst ' + eur(w.preisMehrwert.worstEUR) + ', Best ' + eur(w.preisMehrwert.bestEUR) + ' – das Szenario „Preisspread“ skaliert den zeitlichen Mehrwert).';
            nar.innerHTML = t;
        }

        // Wasserfall Jahr 1
        var z0 = L.zeilen[0], teile = [['Energie', z0.energie], ['Netzentgelt', z0.netzentgelt], ['Steuern/Umlagen', z0.umlagen], ['Einspeisung', z0.einspeisung], ['Betrieb', z0.betrieb]];
        var lauf = 0, bars = [], farben = [];
        teile.forEach(function (tt) { bars.push([lauf, lauf + tt[1]]); farben.push(tt[1] >= 0 ? 'rgba(52,211,153,0.75)' : 'rgba(248,113,113,0.75)'); lauf += tt[1]; });
        bars.push([0, lauf]); farben.push('rgba(56,189,248,0.85)');
        var ow = U.chartOptions({ yTitle: '€ im Jahr 1', unit: '€' });
        ow.plugins.legend = { display: false };
        ow.scales.x.ticks = Object.assign({}, ow.scales.x.ticks, { autoSkip: false, maxRotation: 30, minRotation: 0 });
        ow.plugins.tooltip.callbacks.label = function (c) { var r = c.raw; return fmt(r[1] - r[0]) + ' €'; };
        chart('pvc-wi-wasserfall', { type: 'bar', options: ow, data: { labels: teile.map(function (x) { return x[0]; }).concat(['Zahlung Jahr 1']), datasets: [{ label: 'Jahr 1', data: bars, backgroundColor: farben }] } });
        // Barwert-Kurve
        var ob = U.chartOptions({ yTitle: 'kumulierter Barwert [€]', xTitle: 'Jahr', unit: '€', xTicks: 13 });
        ob.scales.y.beginAtZero = false;
        chart('pvc-wi-kurve', {
            type: 'line', options: ob,
            data: {
                labels: [0].concat(L.zeilen.map(function (r) { return r.jahr; })),
                datasets: SZ.map(function (s) {
                    var z = h.szenarien[s[0]];
                    return { label: s[1], data: [-z.investEUR].concat(z.zeilen.map(function (r) { return r.kumuliert; })), borderColor: FARBE[s[0]], pointRadius: 0, borderWidth: s[0] === 'likely' ? 2.5 : 1.5, fill: false };
                })
            }
        });
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Tab 7 – Sensitivität (#20)                                               */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams;
    if (!U || !root.PVCSensitivitaet) return;
    var fmt = U.fmt, esc = U.esc;
    var charts = {};
    var FARBEN = ['#38bdf8', '#f59e0b', '#34d399', '#f87171', '#a78bfa', '#fb7185', '#facc15', '#2dd4bf', '#94a3b8', '#e879f9'];
    var letzteMC = null;

    function eur(x) { return x === null || x === undefined || !isFinite(x) ? '–' : fmt(x, 0) + ' €'; }
    function chart(id, cfg) {
        var c = U.el(id);
        if (!c || !root.Chart) return;
        if (charts[id]) { charts[id].data = cfg.data; charts[id].options = cfg.options; charts[id].update('none'); }
        else charts[id] = new root.Chart(c.getContext('2d'), cfg);
    }
    function zielText(s) { return s.ziel === 'investgrenze' ? 'Investgrenze PV je 100 kWp' : 'Kapitalwert'; }
    function spanneText(b) { return b.art === 'pp' ? '± ' + fmt(b.delta, 2) + ' Pp.' : '± ' + fmt(b.delta) + ' %'; }
    function knickMarke(k) { return (k.grenze2500 ? ' ⚑ 2.500 h' : '') + (k.grenze1GWh ? ' ⚑ 1 GWh' : ''); }

    function knickHTML(s, results) {
        var k = s.knick, n = [];
        var h = function (x) { return fmt(x) + ' h'; }, mwh = function (x) { return fmt(x / 1000) + ' MWh'; };
        n.push('<li>Benutzungsdauer ohne Anlage <b>' + h(k.ohne.benutzungsdauerH) + '</b>, mit ' + esc(s.variante) + ' im Jahr 1 <b>' + h(k.jahr1.benutzungsdauerH) + '</b> (' +
            (k.jahr1.stufe === 'ab' ? 'Tarif ab' : 'Tarif unter') + ' ' + fmt(k.grenzeH) + ' h, Abstand ' + (k.abstandH >= 0 ? '+' : '') + fmt(k.abstandHRel * 100, 1) + ' %).</li>');
        if (k.tarifwechselDurchAnlage) n.push('<li class="warn">Die Anlage verschiebt die Benutzungsdauer über die 2.500-h-Grenze. Die Netzentgeltkurve hat dort einen <b>Knick, keinen Sprung</b>: Beide Tarife kosten an der Grenze fast gleich viel, aber darunter ist jede eingesparte kWh mehr und jedes eingesparte kW weniger wert.</li>');
        else if (k.nahe2500) n.push('<li class="warn">Die Benutzungsdauer liegt weniger als 10 % neben der 2.500-h-Grenze. Kleine Änderungen bei Eigenverbrauch, Ertrag oder Spitze verschieben die Bewertung (Knick, kein Sprung).</li>');
        if (k.wechselJahrH) n.push('<li>Durch die Degradation wechselt die Tarifstufe im <b>Jahr ' + fmt(k.wechselJahrH) + '</b> (Jahr ' + fmt(results.wirtschaft.laufzeit) + ': ' + h(k.jahrT.benutzungsdauerH) + ').</li>');
        if (k.staffelgrenzeKWh) {
            n.push('<li>Netzbezug Jahr 1 <b>' + mwh(k.jahr1.netzbezugKWh) + '</b> – Staffelgrenze des Aufschlags für besondere Netznutzung ' + mwh(k.staffelgrenzeKWh) +
                ' (darunter Kategorie A, darüber B; eingesparte kWh zum Grenzsatz).</li>');
            if (k.kategoriewechselDurchAnlage) n.push('<li class="warn">Die Anlage senkt den Netzbezug unter 1 GWh: Ab hier gilt für jede weitere eingesparte kWh der höhere Satz der Kategorie A.</li>');
            else if (k.nahe1GWh) n.push('<li class="warn">Der Netzbezug liegt weniger als 10 % neben der 1-GWh-Grenze: Ändert sich der Eigenverbrauch, ändert sich der Grenzsatz der Umlage.</li>');
            if (k.wechselJahr1GWh) n.push('<li>Durch die Degradation wechselt die Umlagen-Kategorie im <b>Jahr ' + fmt(k.wechselJahr1GWh) + '</b>.</li>');
        }
        var betroffen = s.tornado.balken.filter(function (b) { return b.knick.grenze2500 || b.knick.grenze1GWh; });
        if (betroffen.length) n.push('<li>Im Tornado überschreiten diese Stellschrauben eine Knickstelle: ' + betroffen.map(function (b) { return '<b>' + esc(b.label) + '</b>' + knickMarke(b.knick); }).join(', ') +
            '. Ihre Wirkung ist deshalb nach oben und unten nicht symmetrisch.</li>');
        return '<ul class="pvc-knick">' + n.join('') + '</ul>';
    }

    function breakEvenHTML(s) {
        var zeilen = s.breakEven.map(function (b) {
            var dig = b.unit === 'ct/kWh' || b.unit === '%/a' ? 2 : b.unit === '€' ? 0 : 1;
            var f = function (x) { return x === null || x === undefined ? '–' : (b.unit === '€' ? eur(x) : fmt(x, dig) + ' ' + esc(b.unit)); };
            var be;
            if (b.wert !== null && b.wert !== undefined) be = f(b.wert);
            else be = b.lage === 'immer_positiv' ? 'immer positiv' : 'nicht erreichbar';
            var abst = b.wert !== null && b.wert !== undefined && b.basis ? (b.wert - b.basis) / Math.abs(b.basis) * 100 : null;
            if (b.unit === '%/a' && b.wert !== null && b.wert !== undefined) abst = null;
            var abstText = abst === null ? (b.unit === '%/a' && b.wert !== null && b.wert !== undefined ? (b.wert - b.basis >= 0 ? '+' : '') + fmt(b.wert - b.basis, 2) + ' Pp.' : '–') : (abst >= 0 ? '+' : '') + fmt(abst, 1) + ' %';
            return '<tr><td>' + esc(b.label) + '</td><td class="num">' + f(b.basis) + '</td><td class="num"><b>' + be + '</b></td><td class="num">' + abstText + '</td><td class="pvc-small">' + esc(b.hinweis) + '</td></tr>';
        }).join('');
        return '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table pvc-sen-table"><thead><tr><th>Stellschraube</th><th class="num">Likely</th><th class="num">Break-even (Kapitalwert = 0)</th><th class="num">Abstand</th><th>Erläuterung</th></tr></thead><tbody>' +
            zeilen + '</tbody></table></div><p class="pvc-chart-caption">Je Zeile wird nur diese Stellschraube verändert. „Immer positiv“: Der Kapitalwert bleibt im ganzen Suchbereich positiv (z. B. auch ganz ohne Netzentgelt-Vorteil).</p>';
    }

    function mcHTML(mc) {
        if (!mc) return '';
        var s = mc.scenarios;
        var zeilen = [
            ['Investition', 'invest', function (x) { return eur(x); }],
            ['Jahresvorteil Jahr 1 (kalibriert)', 'savings', function (x) { return eur(x) + '/a'; }],
            ['Steigerung des Vorteils', 'p_inc', function (x) { return fmt(x, 2) + ' %/a'; }],
            ['Betriebskosten Jahr 1', 'ops_cost', function (x) { return eur(x) + '/a'; }],
            ['Steigerung Betrieb', 's_inc', function (x) { return fmt(x, 2) + ' %/a'; }],
            ['Zinssatz', 'req', function (x) { return fmt(x, 2) + ' %/a'; }]
        ].map(function (z) {
            var w = [s.worst[z[1]], s.likely[z[1]], s.best[z[1]]];
            return '<tr><td>' + z[0] + '</td><td class="num">' + z[2](Math.min.apply(null, w)) + '</td><td class="num">' + z[2](s.likely[z[1]]) + '</td><td class="num">' + z[2](Math.max.apply(null, w)) + '</td></tr>';
        }).join('');
        return '<p>Die Szenarien Worst, Likely und Best der Hauptvariante werden als Dreiecksverteilungen an die <b>Monte-Carlo-Simulation</b> des Dashboards übergeben (gemeinsamer Barwert-Kern). ' +
            'Ergebnis: Verteilung des Kapitalwerts und Wahrscheinlichkeit für einen positiven Kapitalwert.</p>' +
            '<div class="pvc-table-scroll"><table class="comparison-table pvc-netz-table pvc-sen-table"><thead><tr><th>Dreiecksverteilung</th><th class="num">Minimum</th><th class="num">Modus (Likely)</th><th class="num">Maximum</th></tr></thead><tbody>' + zeilen + '</tbody></table></div>' +
            '<p class="pvc-chart-caption">' + esc(mc.hinweis) + '</p>' +
            '<button type="button" class="btn-primary pvc-no-report" id="pvc-sen-mc-start">▶ An die Monte-Carlo-Simulation übergeben</button>';
    }

    function render(state, results) {
        var box = U.el('pvc-sen-narrativ');
        if (!box) return;
        var s = results.sensitivitaet, v = P.getValues(state);
        var hin = U.el('pvc-sen-hinweis');
        if (!s) {
            ['pvc-sen-narrativ', 'pvc-sen-knick', 'pvc-sen-breakeven', 'pvc-sen-mc', 'pvc-sen-tornado-caption'].forEach(function (id) { var e = U.el(id); if (e) e.innerHTML = ''; });
            if (hin) hin.innerHTML = '<div class="pvc-note warn">Die Sensitivität erscheint, sobald die Wirtschaftlichkeit (Tab 6) berechnet ist.</div>';
            return;
        }
        var notes = [];
        if (results.netz && !v.netz_vnb_werte) notes.push(['warn', 'Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.']);
        if (results.lastprofil.quelle !== 'lastgang') notes.push(['warn', 'Gerechnet mit dem synthetischen Lastprofil – Eigenverbrauch, Benutzungsdauer und Knickstellen sind erst mit dem gemessenen ¼-h-Lastgang belastbar.']);
        if (hin) hin.innerHTML = notes.map(function (n) { return '<div class="pvc-note ' + n[0] + '">' + esc(n[1]) + '</div>'; }).join('');

        var T = s.tornado, zt = zielText(s), einheit = s.ziel === 'investgrenze' ? '€ je 100 kWp' : '€';
        // Tornado: schwebende Balken um den Basiswert
        var labels = T.balken.map(function (b) { return b.label + ' ' + spanneText(b) + knickMarke(b.knick); });
        var o = U.chartOptions({ unit: '€' });
        o.indexAxis = 'y';
        o.interaction = { mode: 'nearest', intersect: true };
        o.scales.x.ticks.callback = function (x) { return fmt(x); };
        o.scales.x.ticks.maxTicksLimit = 8;
        o.scales.x.grid = { display: true, color: o.scales.y.grid.color };
        o.scales.x.title = { display: true, text: zt + ' [' + einheit + ']', color: o.scales.y.ticks.color };
        o.scales.y = { ticks: { color: o.scales.y.ticks.color, autoSkip: false }, grid: { display: false }, stacked: true };
        o.scales.x.stacked = false;
        o.scales.x.beginAtZero = false;
        o.scales.x.grace = '5%';
        o.plugins.tooltip.callbacks.label = function (c) { return c.dataset.label + ': ' + fmt(c.raw[1]) + ' ' + einheit + ' (Basis ' + fmt(T.basis) + ')'; };
        chart('pvc-sen-tornado', {
            type: 'bar', options: o,
            data: {
                labels: labels, datasets: [
                    { label: 'Stellschraube niedriger', data: T.balken.map(function (b) { return [T.basis, b.niedrig.wert]; }), backgroundColor: 'rgba(56,189,248,0.75)', grouped: false },
                    { label: 'Stellschraube höher', data: T.balken.map(function (b) { return [T.basis, b.hoch.wert]; }), backgroundColor: 'rgba(245,158,11,0.75)', grouped: false }
                ]
            }
        });
        var cap = U.el('pvc-sen-tornado-caption');
        if (cap) cap.innerHTML = esc(zt) + ' der Hauptvariante „' + esc(s.variante) + '“ (Likely ' + fmt(T.basis) + ' ' + esc(einheit) + '), sortiert nach Einfluss. ' +
            'Blau: Stellschraube um die Spannweite gesenkt, orange: erhöht. ⚑ = Knickstelle (2.500 h bzw. 1 GWh) wird überschritten.' +
            (s.ziel === 'investgrenze' ? ' Die PV-Investition selbst verändert die Investgrenze nicht und fehlt daher.' : '');

        // Narrativ
        var b0 = T.balken[0], b1 = T.balken[1];
        var be = s.breakEven.filter(function (x) { return x.key === 'energie'; })[0];
        var t = 'Am stärksten wirkt <b>' + esc(b0.label) + '</b> (' + spanneText(b0) + '): ' + esc(zt) + ' zwischen ' + fmt(Math.min(b0.niedrig.wert, b0.hoch.wert)) + ' und ' + fmt(Math.max(b0.niedrig.wert, b0.hoch.wert)) + ' ' + esc(einheit) + '.';
        if (b1) t += ' Danach folgt <b>' + esc(b1.label) + '</b> mit einer Spannweite von ' + fmt(b1.spanne) + ' ' + esc(einheit) + '.';
        if (be && be.wert !== null && be.wert !== undefined) t += ' Die Hauptvariante rechnet sich ab einem <b>Energiepreis von ' + fmt(be.wert, 2) + ' ct/kWh</b> im ersten Jahr (Likely ' + fmt(be.basis, 2) + ' ct/kWh).';
        else if (be) t += be.lage === 'immer_positiv' ? ' Der Kapitalwert bleibt auch ohne Energiepreisvorteil positiv.' : ' Auch ein sehr hoher Energiepreis macht den Kapitalwert nicht positiv.';
        if (s.knick.tarifwechselDurchAnlage || s.knick.nahe2500) t += ' Achtung: Die Benutzungsdauer liegt an der 2.500-h-Grenze – hier knickt die Netzentgeltkurve.';
        box.innerHTML = t;

        U.el('pvc-sen-knick').innerHTML = knickHTML(s, results);
        U.el('pvc-sen-breakeven').innerHTML = breakEvenHTML(s);

        // Spinne
        var SP = s.spinne;
        var os = U.chartOptions({ unit: einheit, xTitle: 'Veränderung der Stellschraube [%]', yTitle: zt + ' [' + einheit + ']' });
        os.scales.y.beginAtZero = false;
        os.scales.x.type = 'linear';
        os.scales.x.ticks.callback = function (x) { return (x > 0 ? '+' : '') + fmt(x) + ' %'; };
        os.scales.x.ticks.stepSize = 10;
        os.interaction = { mode: 'nearest', intersect: false };
        os.plugins.tooltip.callbacks.label = function (c) { var p = c.raw; return c.dataset.label + ' ' + (p.x > 0 ? '+' : '') + fmt(p.x) + ' %: ' + fmt(p.y) + ' ' + einheit + (p.knick ? knickMarke(p.knick) : ''); };
        chart('pvc-sen-spinne', {
            type: 'line', options: os,
            data: {
                datasets: SP.reihen.map(function (r, i) {
                    return {
                        label: r.label, borderColor: FARBEN[i % FARBEN.length], backgroundColor: FARBEN[i % FARBEN.length], fill: false, borderWidth: 2,
                        data: r.punkte.map(function (p) { return { x: p.x, y: p.wert, knick: p.knick }; }),
                        pointStyle: r.punkte.map(function (p) { return p.knick.grenze2500 || p.knick.grenze1GWh ? 'triangle' : 'circle'; }),
                        pointRadius: r.punkte.map(function (p) { return p.knick.grenze2500 || p.knick.grenze1GWh ? 5 : 2; })
                    };
                })
            }
        });

        // Monte Carlo
        letzteMC = s.mc;
        var mcBox = U.el('pvc-sen-mc');
        mcBox.innerHTML = mcHTML(s.mc);
        var btn = U.el('pvc-sen-mc-start');
        if (btn) btn.addEventListener('click', function () {
            if (!letzteMC) return;
            try { root.localStorage.setItem('valeri_mc_pvc', JSON.stringify(letzteMC)); } catch (e) { return; }
            root.open('monte-carlo.html?quelle=pv-campus', '_blank');
        });
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Report: Gliederung nach WU § 7 BHO, Textbausteine, PNG-Knöpfe (#21)      */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, R = root.PVCReport;
    if (!U || !R) return;
    var fmt = U.fmt, esc = U.esc;

    function setText(id, t) { var e = U.el(id); if (e) e.textContent = t || ''; }
    function liste(id, arr) { var e = U.el(id); if (e) e.innerHTML = (arr || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); }
    function kpi(label, value, unit, sub) {
        return '<div class="pvc-kpi"><div class="k-label">' + esc(label) + '</div><div class="k-value">' + value + (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div>' +
            (sub ? '<div class="k-sub">' + esc(sub) + '</div>' : '') + '</div>';
    }

    /** Kleiner PNG-Knopf an jedem Diagramm (nicht in der Report-Ansicht, nicht im Druck). */
    function pngKnoepfe() {
        var boxen = document.querySelectorAll('.pvc-chart-box');
        Array.prototype.forEach.call(boxen, function (b) {
            var c = b.querySelector('canvas');
            if (!c || !c.id || b.querySelector('.pvc-png-btn')) return;
            var btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'pvc-png-btn pvc-no-report'; btn.title = 'Diagramm als PNG speichern'; btn.textContent = 'PNG';
            btn.addEventListener('click', function () { root.PVC.exportDiagramm(c.id); });
            b.appendChild(btn);
        });
    }

    function render(state, results) {
        pngKnoepfe();
        var v = P.getValues(state);
        var t = R.texte(results, v, state.anlagen, state.beispiel);
        setText('pvc-rep-ausgangslage', t.ausgangslage);
        setText('pvc-rep-varianten', t.varianten);
        setText('pvc-rep-zusammenfassung', t.zusammenfassung || 'Noch kein Ergebnis – bitte mindestens eine aktive PV-Teilanlage anlegen.');
        liste('pvc-rep-risiken', t.risiken);
        liste('pvc-rep-empfehlung', t.empfehlung);
        liste('pvc-rep-grenzen', t.grenzen);
        var meta = U.el('pvc-rep-meta');
        if (meta) meta.textContent = [v.lg_name || 'Liegenschaft ohne Bezeichnung', v.lg_nummer ? 'Nr. ' + v.lg_nummer : '', 'Regelzone ' + R.regelzone(v),
            'Stand ' + new Date().toLocaleDateString('de-DE')].filter(Boolean).join(' · ');
        var k = U.el('pvc-rep-kpis'), w = results.wirtschaft;
        if (k) {
            if (!w) { k.innerHTML = ''; return; }
            var h = w.haupt, L = h.szenarien.likely;
            k.innerHTML = kpi('Kapitalwert Likely', fmt(L.kapitalwert), '€', h.titel) +
                kpi('Kapitalwert Worst / Best', fmt(h.szenarien.worst.kapitalwert) + ' / ' + fmt(h.szenarien.best.kapitalwert), '€', '') +
                kpi('Investgrenze PV', fmt(h.investgrenzeJe100kWp), '€ je 100 kWp', 'netto, Szenario Likely') +
                kpi('Dynamische Amortisation', L.amortisation === null ? '–' : fmt(L.amortisation, 1), L.amortisation === null ? '' : 'a', '') +
                kpi('Interner Zinsfuß', L.izf === null ? '–' : fmt(L.izf * 100, 1), L.izf === null ? '' : '%', 'Zinssatz ' + fmt(w.zins * 100, 2) + ' %');
        }
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Beispielprojekte: Auswahl, Kennzeichnung, Steckbrief (#28)               */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI;
    if (!U) return;
    var fmt = U.fmt, esc = U.esc;

    function auswahl() {
        var sel = U.el('pvc-beispiel-wahl');
        if (!sel || sel._gefuellt) return;
        var idx = root.PVCData && root.PVCData.get('beispiele/index');
        if (!idx || !idx.beispiele) return;
        idx.beispiele.forEach(function (b) {
            var o = document.createElement('option');
            o.value = b.id; o.textContent = b.titel; o.title = b.kurz || '';
            sel.appendChild(o);
        });
        sel._gefuellt = true;
    }

    function render(state, results) {
        auswahl();
        var box = U.el('pvc-beispiel');
        if (!box) return;
        var b = state.beispiel;
        if (!b) { box.hidden = true; box.innerHTML = ''; return; }
        var sb = b.steckbrief || {}, w = results.wirtschaft, aktuell = '';
        if (w) {
            var pv = w.varianten.filter(function (x) { return x.id === 'pv'; })[0], sp = w.varianten.filter(function (x) { return x.id === 'speicher'; })[0];
            aktuell = 'Aktuell (Likely): Kapitalwert nur PV ' + fmt(pv.szenarien.likely.kapitalwert) + ' €' +
                (sp ? ', PV + Speicher ' + fmt(sp.szenarien.likely.kapitalwert) + ' € (Mehrwert des Speichers ' + fmt(w.speicherMehrwert.kapitalwertEUR) + ' €), Benutzungsdauer mit Speicher ' +
                    fmt(sp.szenarien.likely.zeilen[0].benutzungsdauerH) + ' h' : '') + '.';
        }
        var offen = box.querySelector('details') ? box.querySelector('details').open : false;
        box.hidden = false;
        box.innerHTML = '<div class="pvc-beispiel-kopf"><span class="pvc-badge">Beispiel ' + esc(String(b.nr || '')) + '</span> <b>' + esc(b.kennzeichnung || root.PVCBeispiele.KENNZEICHNUNG) + '</b> · ' + esc(b.titel) + '</div>' +
            '<details class="pvc-report-open"' + (offen || document.body.classList.contains('report-mode') ? ' open' : '') + '><summary>Steckbrief</summary>' +
            '<p><b>Ausgangslage:</b> ' + esc(sb.ausgangslage || '') + '</p>' +
            '<p><b>Ergebnis:</b> ' + esc(sb.ergebnis || '') + (aktuell ? ' <i>' + esc(aktuell) + '</i>' : '') + '</p>' +
            '<p><b>Die drei wichtigsten Stellschrauben:</b></p><ol>' + (sb.stellschrauben || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' +
            '<p><b>Damit das Ergebnis kippt:</b> ' + esc(sb.kippt || '') + '</p></details>';
    }

    U.renderers.push(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Rechenstand-Leiste (#31): Ergebnis-Cockpit mit Kacheln, Änderung        */
/* gegenüber der vorherigen Berechnung oder einem gemerkten Vergleichsstand */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, M = root.PVCMath;
    if (!U || !M || !M.eckwerte || typeof document === 'undefined') return;
    var fmt = U.fmt, esc = U.esc;
    var LEUCHTEN_MS = 3000;
    var letzteNr = -1;

    function uhrzeit(d) {
        return d ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    }

    function deltaHTML(x, d, bezug) {
        if (!d || !d.geaendert) return '<span class="pvc-rs-delta ruhig">&nbsp;</span>';
        var gegen = bezug === 'vergleich' ? 'gegenüber dem gemerkten Vergleichsstand' : 'gegenüber der vorherigen Berechnung';
        if (d.delta === null) return '<span class="pvc-rs-delta neutral" title="Geändert ' + gegen + '">◆ geändert</span>';
        var auf = d.delta > 0;
        return '<span class="pvc-rs-delta ' + (auf ? 'auf' : 'ab') + '" title="Änderung ' + gegen + '">' +
            (auf ? '▲ +' : '▼ −') + esc(fmt(Math.abs(d.delta), x.nachkomma)) + ' ' + esc(x.einheit === '%' ? '%-Pkt.' : x.einheit) + '</span>';
    }

    function kachelHTML(x, d, leuchtet, bezug) {
        var hatZahl = x.wert !== null && x.wert !== undefined;
        var wert = hatZahl ? esc(fmt(x.wert, x.nachkomma)) + (x.einheit ? ' <small>' + esc(x.einheit) + '</small>' : '')
            : x.text ? esc(x.text) : '–';
        var klasse = 'pvc-rs-kachel' + (leuchtet ? ' leuchtet' : '') + (!hatZahl && !x.text ? ' fehlt' : '') +
            (x.vorzeichen && hatZahl ? (x.wert >= 0 ? ' pos' : ' neg') : '') +
            (x.ampel ? ' ampel-' + x.ampel : '') + (!hatZahl && x.text && x.text.length > 12 ? ' lang' : '');
        return '<div class="' + klasse + '" data-eckwert="' + esc(x.id) + '" title="' + esc(x.titel || (x.label + (x.zusatz ? ': ' + x.zusatz : ''))) + '">' +
            '<span class="pvc-rs-label">' + esc(x.label) + '</span>' +
            '<span class="pvc-rs-zahl">' + wert + '</span>' +
            '<span class="pvc-rs-zusatz">' + (x.zusatz ? esc(x.zusatz) : '&nbsp;') + '</span>' +
            deltaHTML(x, d, bezug) + '</div>';
    }

    /** Zeichnet die Leiste aus dem Rechenstand; `nachRechnung` = Kacheln mit Änderung leuchten lassen. */
    function zeichne(results, nachRechnung) {
        var box = U.el('pvc-rechenstand');
        if (!box) return;
        var rs = root.PVC.getRechenstand();
        var neu = rs.eckwerte || M.eckwerte(results);
        var vs = root.PVC.getVergleichsstand ? root.PVC.getVergleichsstand() : null;
        var anz = M.eckwerteBezug(neu, rs.vorher, vs && vs.eckwerte);
        var frisch = nachRechnung && rs.vorher ? M.eckwerteVergleich(rs.vorher, neu) : {};

        U.el('pvc-rs-werte').innerHTML = neu.map(function (x) {
            return kachelHTML(x, anz.vergleich[x.id], !!(frisch[x.id] && frisch[x.id].geaendert), anz.bezug);
        }).join('');
        if (nachRechnung) {
            clearTimeout(zeichne._t);
            zeichne._t = setTimeout(function () {
                Array.prototype.forEach.call(document.querySelectorAll('#pvc-rs-werte .leuchtet'), function (k) { k.classList.remove('leuchtet'); });
            }, LEUCHTEN_MS);
        }

        var luecken = M.rechenlueckenDetails(results);
        box.classList.remove('ausstehend');
        box.classList.toggle('unvollstaendig', luecken.length > 0);
        U.el('pvc-rs-status').textContent = luecken.length ? '⚠ unvollständig:' : '✓ berechnet ' + uhrzeit(rs.zeit);
        U.el('pvc-rs-luecken').innerHTML = luecken.map(function (l) {
            return '<button type="button" class="pvc-rs-sprung" data-tab="' + esc(l.tab) + '" title="Zum Tab springen, in dem sich das beheben lässt">' + esc(l.text) + ' →</button>';
        }).join('');

        var bezugText = '';
        if (anz.bezug === 'vergleich') {
            bezugText = '📌 Bezug: Vergleich von ' + uhrzeit(vs.zeit) + ' – ' + (anz.anzahl ? anz.anzahl + (anz.anzahl === 1 ? ' Eckwert' : ' Eckwerte') + ' abweichend' : 'keine Abweichung');
        } else if (anz.bezug === 'vorher') {
            bezugText = 'Bezug: vorherige Berechnung – ' + (anz.anzahl ? anz.anzahl + (anz.anzahl === 1 ? ' Eckwert' : ' Eckwerte') + ' geändert' : 'Eckwerte unverändert');
        }
        U.el('pvc-rs-bezug').textContent = bezugText;
        var knopf = U.el('pvc-rs-vergleich');
        knopf.disabled = !rs.eckwerte;
        knopf.textContent = vs ? '✕ Vergleich lösen' : '📌 Als Vergleich merken';
        knopf.classList.toggle('aktiv', !!vs);
        knopf.title = vs ? 'Änderungen wieder auf die vorherige Berechnung beziehen.'
            : 'Aktuellen Stand merken: Danach beziehen sich die Änderungen auf diesen Stand, so dass sich die Wirkung mehrerer Eingaben aufsummiert.';
    }

    function render(state, results) {
        var rs = root.PVC.getRechenstand ? root.PVC.getRechenstand() : { nr: 0 };
        if (rs.nr === letzteNr) return;                                     // nur nach echter Neuberechnung
        letzteNr = rs.nr;
        zeichne(results, true);
    }

    function ausstehend() {
        var box = U.el('pvc-rechenstand');
        if (!box) return;
        box.classList.add('ausstehend');
        U.el('pvc-rs-status').textContent = '⟳ rechnet …';
    }

    function einrichten() {
        var box = U.el('pvc-rechenstand');
        if (!box || box._eingerichtet) return;
        box._eingerichtet = true;
        U.el('pvc-rs-vergleich').addEventListener('click', function () {
            if (root.PVC.getVergleichsstand()) root.PVC.loeseVergleich(); else root.PVC.merkeVergleich();
            zeichne(root.PVC.getResults(), false);
        });
        U.el('pvc-rs-luecken').addEventListener('click', function (ev) {
            var b = ev.target.closest ? ev.target.closest('.pvc-rs-sprung') : null;
            if (!b) return;
            root.PVC.openTab(b.getAttribute('data-tab'));
            var nav = U.el('pvc-tabs');
            if (nav && nav.scrollIntoView) nav.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }

    U.renderers.push(function (state, results) { einrichten(); render(state, results); });
    if (root.PVC && root.PVC.onPending) root.PVC.onPending(ausstehend);
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Einfacher Modus / Expertenmodus (#32): Umschalter und Hinweis je Tab     */
/* auf geänderte, ausgeblendete Expertenwerte                              */
/* ====================================================================== */
(function (root) {
    'use strict';
    var U = root.PVCUI, P = root.PVCParams, A = root.PVCPV;
    if (!U || !P || !P.expertenAbweichungen || typeof document === 'undefined' || !root.PVC || !root.PVC.onModus) return;
    var esc = U.esc;
    var TAB_IDS = ['tab-liegenschaft', 'tab-netz', 'tab-erzeugung', 'tab-speicher', 'tab-preise', 'tab-ergebnisse', 'tab-sensitivitaet'];

    /** Geänderte Expertenwerte je Tab: Parameter aus dem Modell, Felder der Teilanlagen in Tab 3. */
    function abweichungenJeTab(state) {
        var out = {};
        TAB_IDS.forEach(function (t) { out[t] = []; });
        P.expertenAbweichungen(state).forEach(function (x) { if (out[x.tab]) out[x.tab].push(x.label); });
        if (A && A.expertenAbweichungen) {
            (state.anlagen || []).forEach(function (a) {
                A.expertenAbweichungen(a).forEach(function (f) { out['tab-erzeugung'].push(f.label + ' (' + (a.name || 'Teilanlage') + ')'); });
            });
        }
        return out;
    }

    function hinweisBox(tabId) {
        var tab = U.el(tabId);
        if (!tab) return null;
        var box = tab.querySelector(':scope > .pvc-experten-hinweis');
        if (!box) {
            box = document.createElement('div');
            box.className = 'pvc-experten-hinweis pvc-no-report';
            box.setAttribute('role', 'note');
            var nach = tab.querySelector(':scope > .pvc-intro') || tab.querySelector(':scope > h3');
            if (nach && nach.nextSibling) tab.insertBefore(box, nach.nextSibling); else tab.insertBefore(box, tab.firstChild);
        }
        return box;
    }

    function zeigeHinweise(state) {
        var einfach = state.ui.modus === 'einfach';
        var je = einfach ? abweichungenJeTab(state) : {};
        TAB_IDS.forEach(function (t) {
            var box = hinweisBox(t);
            if (!box) return;
            var l = je[t] || [];
            box.hidden = !l.length;
            box.innerHTML = l.length ? '⚙ <b>' + l.length + (l.length === 1 ? ' Expertenwert' : ' Expertenwerte') + ' geändert</b> – im einfachen Modus ausgeblendet, ' +
                'wirken aber in der Berechnung: <span class="pvc-muted">' + esc(l.join(' · ')) + '</span> ' +
                '<button type="button" class="pvc-experten-zeigen" data-modus="experte">anzeigen</button>' : '';
        });
    }

    function synchronisiere(modus, state) {
        Array.prototype.forEach.call(document.querySelectorAll('input[name="pvc-modus"]'), function (r) { r.checked = r.value === modus; });
        zeigeHinweise(state);
    }

    document.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.pvc-experten-zeigen') : null;
        if (b) root.PVC.setModus('experte');
    });

    root.PVC.onModus(synchronisiere);
    // nach jeder Neuberechnung (jede Eingabe löst eine aus) die Hinweise aktualisieren
    U.renderers.push(function (state) { zeigeHinweise(state); });
})(typeof globalThis !== 'undefined' ? globalThis : this);
