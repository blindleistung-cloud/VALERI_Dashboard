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
    var SCHEMA_VERSION = 1;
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
    function createDefaultState() {
        return {
            schemaVersion: SCHEMA_VERSION,
            values: {},          // parameterId → Wert (nur Abweichungen von der Vorgabe)
            overrides: {},       // parameterId → { value, source, asOf } für überschriebene gesperrte Vorgabewerte
            sources: {},         // parameterId → { source, asOf } eigene Quellenangaben (z. B. VNB-Preisblatt)
            anlagen: [],         // Teilanlagen (#11)
            lastgang: null,      // Metadaten des importierten Lastgangs, Werte in IndexedDB (#6)
            szenarien: { worst: {}, best: {} },  // Abweichungen je Szenario (#19)
            ui: { activeTab: TABS[0] }
        };
    }

    /** Ergänzt fehlende Felder mit Vorgaben, verwirft unbekannte Strukturen nicht. */
    function normalizeState(s) {
        var d = createDefaultState();
        var out = Object.assign({}, d, s);
        out.values = isPlainObject(s.values) ? s.values : {};
        out.overrides = isPlainObject(s.overrides) ? s.overrides : {};
        out.sources = isPlainObject(s.sources) ? s.sources : {};
        out.anlagen = Array.isArray(s.anlagen) ? s.anlagen : [];
        out.lastgang = isPlainObject(s.lastgang) ? s.lastgang : null;
        out.szenarien = isPlainObject(s.szenarien) ? s.szenarien : d.szenarien;
        if (!isPlainObject(out.szenarien.worst)) out.szenarien.worst = {};
        if (!isPlainObject(out.szenarien.best)) out.szenarien.best = {};
        out.ui = Object.assign({}, d.ui, isPlainObject(s.ui) ? s.ui : {});
        if (TABS.indexOf(out.ui.activeTab) < 0) out.ui.activeTab = TABS[0];
        out.schemaVersion = SCHEMA_VERSION;
        return out;
    }

    /**
     * Migrationen je Schemaversion: MIGRATIONS[n] hebt einen Zustand von
     * Version n auf n+1. Bisher gibt es nur Version 1.
     */
    var MIGRATIONS = {};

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

    function setState(next, opts) {
        state = normalizeState(next);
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

    var recalcTimer = null;
    function scheduleRecalculate() {
        if (recalcTimer) clearTimeout(recalcTimer);
        recalcTimer = setTimeout(function () { recalcTimer = null; recalculate(); }, 120);
    }

    function recalculate() {
        try {
            results = (root.PVCMath && root.PVCMath.computeAll) ? root.PVCMath.computeAll(state, root.PVC.context) : {};
        } catch (e) {
            console.error(e);
            showStatus('Berechnung fehlgeschlagen: ' + e.message, 'error');
            results = {};
        }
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
        var tab = state.ui.activeTab;
        state = createDefaultState();
        state.ui.activeTab = tab;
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

    /** Baut die Eingabefelder neu auf (nach Import/Reset). */
    function renderAll() {
        if (root.PVCUI && root.PVCUI.renderInputs) root.PVCUI.renderInputs(state);
    }

    function init() {
        state = load();
        document.querySelectorAll('#pvc-tabs .tab-link').forEach(function (b) {
            b.addEventListener('click', function () { openTab(b.getAttribute('data-tab')); });
        });
        if (root.PVCUI && root.PVCUI.init) root.PVCUI.init();
        renderAll();
        openTab(state.ui.activeTab);
        recalculate();
    }

    root.PVC = {
        STORAGE_KEY: STORAGE_KEY,
        SCHEMA_VERSION: SCHEMA_VERSION,
        APP_ID: APP_ID,
        TABS: TABS,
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
        updateSource: updateSource
    };

    if (hasDOM && typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', function () {
            if (document.getElementById('pvc-form')) init();
        });
    }
    if (typeof module !== 'undefined' && module.exports) module.exports = root.PVC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
