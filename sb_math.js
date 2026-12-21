/*
 * sb_math.js – Rechenkern der Seite „Zukünftiger Strombedarf“ (#36)
 *
 * Reine Funktionen ohne DOM (global `SBMath`, in Node testbar).
 * Zeitbasis wie im PV-Campus: 365 Tage (29. Februar entfällt), MEZ ohne
 * Sommerzeit, Rechenschritt ¼ h (35.040 Werte, kW je Viertelstunde).
 * Wärmepumpe und Gebäude werden stündlich gerechnet und gleichmäßig auf
 * die vier Viertelstunden einer Stunde verteilt.
 */
(function (root) {
    'use strict';

    var SLOTS_TAG = 96;
    var SLOTS = 365 * SLOTS_TAG;      // 35.040
    var STUNDEN = 8760;

    function M() { return root.PVCMath; }

    /* ------------------------------------------------------------------ */
    /* Kalender                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Kalender eines Jahres (365 Tage) mit Tagtyp werktag/samstag/sonntag.
     * Grundlage: PVCMath.kalender (bundesweite Feiertage, 24.–31.12. wie
     * Sonntag). Für Niedersachsen ('ni') zusätzlich der Reformationstag
     * (31.10., gesetzlicher Feiertag seit 2018).
     */
    function kalender(jahr, land) {
        var tage = M().kalender(jahr).map(function (t) { return Object.assign({}, t); });
        if (land === 'ni' && jahr >= 2018) {
            tage.forEach(function (t) {
                if (t.monat === 10 && t.tag === 31) { t.typ = 'sonntag'; t.feiertag = true; }
            });
        }
        return tage;
    }

    /** Stundenwerte (8.760) gleichmäßig auf Viertelstunden (35.040) verteilen. */
    function stundenZuViertel(stunden) {
        var out = new Float64Array(SLOTS);
        for (var h = 0; h < STUNDEN; h++) {
            var v = stunden[h];
            var i = h * 4;
            out[i] = v; out[i + 1] = v; out[i + 2] = v; out[i + 3] = v;
        }
        return out;
    }

    /** Kennzahlen einer ¼-h-Lastreihe (kW). */
    function statistik(werte) {
        var n = werte.length, sum = 0, max = -Infinity, maxIdx = 0, min = Infinity;
        for (var i = 0; i < n; i++) {
            var v = werte[i];
            sum += v;
            if (v > max) { max = v; maxIdx = i; }
            if (v < min) min = v;
        }
        var energie = sum * 0.25;
        return { energieKWh: energie, peakKW: max, peakIndex: maxIdx, minKW: min, mittelKW: sum / n, benutzungsdauerH: max > 0 ? energie / max : 0 };
    }

    /* ------------------------------------------------------------------ */
    /* Gesamtrechnung                                                      */
    /* ------------------------------------------------------------------ */

    function computeAll(state, context) {
        return { ok: true, hinweise: [] };
    }

    var api = {
        SLOTS_TAG: SLOTS_TAG,
        SLOTS: SLOTS,
        STUNDEN: STUNDEN,
        kalender: kalender,
        stundenZuViertel: stundenZuViertel,
        statistik: statistik,
        computeAll: computeAll
    };

    root.SBMath = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
