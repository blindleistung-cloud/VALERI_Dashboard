/*
 * sb_params.js – Parameter der Seite „Zukünftiger Strombedarf“ (#36)
 *
 * Nutzt das Parameter-Modell des PV-Campus (pv_campus_params.js): gleiche
 * Kategorien (gesetzlich/gegeben · standortgegeben · Annahme · Stellschraube),
 * gleiche Felder (Quelle, Stand, Hilfetext). Die Seite registriert ihre
 * eigenen Parameter mit dem Präfix `sb_` und verwendet für Basislast,
 * Netzanschluss, Netzentgelte und Umlagen dieselben Parameter wie der
 * PV-Campus (lg_*, netz_*, ul_*, preisjahr) – mit eigenem Zustand.
 *
 * DOM-frei, im Browser global `SBParams`, in Node per `require`.
 */
(function (root) {
    'use strict';

    var P = root.PVCParams;
    if (!P) throw new Error('sb_params.js benötigt pv_campus_params.js');

    var STAND = '2026-12-21';
    var NUTZER = 'Eingabe Nutzer';

    var GRUPPEN = {};

    /** Parameter, die die Seite im Report und in der Parametertabelle ausweist (Reihenfolge = Anzeige). */
    var PVC_IDS = [];
    var SB_PARAMS = [];

    function registriere(liste) {
        var neu = liste.filter(function (p) { return !P.BY_ID[p.id]; });
        P.register(neu);
        neu.forEach(function (p) { SB_PARAMS.push(p.id); });
    }

    /** Alle Parameter-IDs der Seite: geteilte PV-Campus-Parameter und eigene. */
    function alleIds() { return PVC_IDS.concat(SB_PARAMS).filter(function (id) { return !!P.BY_ID[id]; }); }

    var api = {
        STAND: STAND,
        NUTZER: NUTZER,
        GRUPPEN: GRUPPEN,
        PVC_IDS: PVC_IDS,
        SB_PARAMS: SB_PARAMS,
        registriere: registriere,
        alleIds: alleIds
    };

    root.SBParams = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
