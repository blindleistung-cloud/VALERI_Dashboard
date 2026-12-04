/*
 * pv_campus_math.js – Rechenkern des PV-Campus Analysators
 *
 * Reine Funktionen ohne DOM-Zugriff, im Browser als globales `PVCMath`,
 * in Node per `require` testbar. Nutzt den gemeinsamen Barwert-Kern
 * `ValeriCore` (valeri_core.js).
 */
(function (root) {
    'use strict';

    var GRENZE_BENUTZUNGSDAUER_H = 2500;   // Jahresleistungspreissystem
    var STUNDEN_JAHR = 8760;

    /** Benutzungsdauer h = Netzbezug (kWh) / Jahreshöchstleistung (kW). */
    function benutzungsdauer(netzbezugKWh, hoechstleistungKW) {
        if (!(hoechstleistungKW > 0)) return 0;
        return netzbezugKWh / hoechstleistungKW;
    }

    /**
     * Gesamtberechnung aus dem Zustand des Controllers. Wird mit jedem Issue
     * um weitere Ergebnisblöcke erweitert.
     * @param {Object} state   Zustand (siehe PVC.createDefaultState)
     * @param {Object} context Laufzeitdaten außerhalb des Zustands (z. B. Lastgang-Werte)
     */
    function computeAll(state, context) {
        return {};
    }

    var api = {
        GRENZE_BENUTZUNGSDAUER_H: GRENZE_BENUTZUNGSDAUER_H,
        STUNDEN_JAHR: STUNDEN_JAHR,
        benutzungsdauer: benutzungsdauer,
        computeAll: computeAll
    };

    root.PVCMath = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
