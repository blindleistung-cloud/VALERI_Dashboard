/*
 * sb_verbraucher.js – Verbraucher der Seite „Zukünftiger Strombedarf“ (#36)
 *
 * Typen, Felder je Typ (mit Kategorie, Einheit, Hilfetext), Anlegen,
 * Normalisieren und Duplizieren. DOM-frei, global `SBVerbraucher`.
 */
(function (root) {
    'use strict';

    var TYPEN = {};
    var TYP_ORDER = [];

    function normalize(v) { return v; }

    var api = {
        TYPEN: TYPEN,
        TYP_ORDER: TYP_ORDER,
        normalize: normalize
    };

    root.SBVerbraucher = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
