/*
 * pv_campus_ui.js – Darstellung des PV-Campus Analysators
 * Rendering der Eingabefelder, Kennzahlen, Diagramme und Narrative.
 */
(function (root) {
    'use strict';

    var fmt = root.ValeriCore ? root.ValeriCore.formatNumber : function (v) { return String(v); };
    var fmtEUR = root.ValeriCore ? root.ValeriCore.formatEUR : function (v) { return String(v); };

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    /** Einmalige Initialisierung (Event-Handler). */
    function init() {}

    /** Eingabefelder aus dem Zustand aufbauen. */
    function renderInputs(state) {}

    /** Ergebnisse darstellen; wird nach jeder Neuberechnung aufgerufen. */
    function render(state, results) {}

    root.PVCUI = { init: init, renderInputs: renderInputs, render: render, esc: esc, el: el, fmt: fmt, fmtEUR: fmtEUR };
    if (root.PVC && root.PVC.onUpdate) root.PVC.onUpdate(render);
})(typeof globalThis !== 'undefined' ? globalThis : this);
