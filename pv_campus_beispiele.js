/*
 * pv_campus_beispiele.js – Beispielprojekte des PV-Campus Analysators (#28).
 *
 * Die Beispiele liegen unter data/beispiele/ (JSON + .js-Spiegel). Jedes
 * enthält die Eingaben (Export-Format mit schemaVersion), einen Steckbrief
 * und die Beschreibung eines synthetischen ¼-h-Lastgangs. Der Lastgang wird
 * hier mit festem Seed reproduzierbar erzeugt und danach wie ein importierter
 * Lastgang behandelt (IndexedDB), damit Peak Shaving belastbar rechnet.
 *
 * Reine Funktionen, kein DOM-Zugriff. Globales Objekt `PVCBeispiele`.
 */
(function (root) {
    'use strict';

    var KENNZEICHNUNG = 'Beispielprojekt – fiktive Liegenschaft, keine reale Planung';

    /** Mulberry32 – kleiner, reproduzierbarer Zufallsgenerator (wie monte-carlo.js). */
    function mulberry32(a) {
        return function () {
            var t = a += 0x6D2B79F5;
            t = Math.imul(t ^ t >>> 15, t | 1);
            t ^= t + Math.imul(t ^ t >>> 7, t | 61);
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    /** Weiches Zeitfenster [von, bis) in Stunden mit Rampe (h): 0 … 1. */
    function fenster(h, von, bis, rampe) {
        if (von === undefined || bis === undefined || bis <= von) return 0;
        rampe = rampe || 0.0001;
        if (h <= von - rampe || h >= bis + rampe) return 0;
        if (h < von) return (h - (von - rampe)) / rampe;
        if (h > bis) return ((bis + rampe) - h) / rampe;
        return 1;
    }

    /**
     * Synthetischer ¼-h-Lastgang (kW) eines Jahres, MEZ ohne Sommerzeit,
     * 365 Tage (35.040 Werte). Reproduzierbar über `seed`.
     *
     * @param {object} s {
     *   seed, jahr,
     *   grundlastKW            – Dauerlast (Nacht, Wochenende),
     *   winter                 – relative Erhöhung der Grundlast Mitte Januar (Kosinus über das Jahr),
     *   tagKW, tagVon, tagBis, rampeH – zusätzliche Last werktags im Tagesfenster,
     *   tagWinter              – relative Erhöhung der Tageslast im Winter,
     *   wochenende             – Anteil der Tageslast am Wochenende (0 … 1),
     *   abendKW, abendVon, abendBis – zusätzliche Last am Abend (alle Tage),
     *   rauschen               – relative Schwankung (geglättet), Standard 0,05,
     *   spitzen [{ kw, dauerQh, jeWoche, von, bis, werktags }] – kurze Lastspitzen
     * }
     */
    function lastgang(s) {
        var rng = mulberry32((s.seed >>> 0) || 1);
        var tage = 365, n = tage * 96, w = new Float64Array(n);
        var jahr = s.jahr || 2025;
        var wt0 = new Date(Date.UTC(jahr, 0, 1)).getUTCDay();                  // 0 = Sonntag
        var rausch = s.rauschen === undefined ? 0.05 : s.rauschen, e = 0;
        var werktagListe = [];
        for (var d = 0; d < tage; d++) {
            var dow = (wt0 + d) % 7, werktag = dow >= 1 && dow <= 5;
            if (werktag) werktagListe.push(d);
            var saison = Math.cos(2 * Math.PI * (d - 15) / 365);                // +1 Mitte Januar, −1 Mitte Juli
            var gl = (s.grundlastKW || 0) * (1 + (s.winter || 0) * saison);
            var tf = (s.tagKW || 0) * (1 + (s.tagWinter || 0) * saison) * (werktag ? 1 : (s.wochenende || 0));
            var tagSchwank = 1 + 0.08 * (rng() - 0.5);
            for (var q = 0; q < 96; q++) {
                var h = q / 4 + 0.125;
                e = 0.92 * e + 0.08 * (rng() - 0.5) * 2;
                var x = gl + tf * tagSchwank * fenster(h, s.tagVon, s.tagBis, s.rampeH || 1) + (s.abendKW || 0) * fenster(h, s.abendVon, s.abendBis, 0.5);
                w[d * 96 + q] = Math.max(0, x * (1 + rausch * e * 3));
            }
        }
        // kurze Spitzen (Prüfstände, Ladevorgänge, Küche): je Woche zufällig verteilt
        (s.spitzen || []).forEach(function (sp) {
            var wochen = Math.floor(tage / 7);
            for (var k = 0; k < wochen; k++) {
                // höchstens eine Spitze je Tag und Art: Tage der Woche ohne Zurücklegen ziehen
                var kand = sp.werktags !== false ? werktagListe.filter(function (t) { return t >= k * 7 && t < k * 7 + 7; }) : [0, 1, 2, 3, 4, 5, 6].map(function (x) { return k * 7 + x; });
                for (var j = 0; j < (sp.jeWoche || 1) && kand.length; j++) {
                    var tagIdx = kand.splice(Math.floor(rng() * kand.length), 1)[0];
                    var startQ = Math.floor(((sp.von || 0) + rng() * Math.max(0, (sp.bis || 24) - (sp.von || 0))) * 4);
                    var hoehe = sp.kw * (0.85 + 0.15 * rng());
                    for (var m = 0; m < (sp.dauerQh || 1); m++) {
                        var i = tagIdx * 96 + startQ + m;
                        if (i < n) w[i] += hoehe;
                    }
                }
            }
        });
        for (var i2 = 0; i2 < n; i2++) w[i2] = Math.round(w[i2] * 10) / 10;
        return w;
    }

    /**
     * Zustand und Lastgang eines Beispiels.
     * @param {object} b    Beispiel-Datensatz (data/beispiele/<id>.json)
     * @param {object} PVC  Controller (migrateState)
     * @returns {{ state, lastgang: { id, jahr, werte } }}
     */
    function zustand(b, PVC) {
        var P = root.PVCParams, L = root.PVCLastgang;
        var s = PVC.migrateState(b.eingaben);
        var werte = lastgang(b.lastgang);
        var jahr = b.lastgang.jahr || 2025;
        var st = L.kennzahlen(werte, jahr);
        var id = 'beispiel-' + b.id + '-' + (b.lastgang.seed >>> 0);
        var heute = new Date().toISOString().slice(0, 10);
        s.lastgang = {
            id: id, name: b.titel + ' (synthetischer Lastgang)', groesseBytes: 0, importedAt: new Date().toISOString(), jahr: jahr,
            info: { messwerte: werte.length, schrittMin: 15, quelle: 'beispiel' }, hinweise: ['Synthetischer Lastgang des Beispielprojekts (Seed ' + b.lastgang.seed + ') – keine Messung.'],
            stats: { energieKWh: st.energieKWh, peakKW: st.peakKW, peakZeit: st.peakZeit, grundlastKW: st.grundlastKW, minKW: st.minKW, benutzungsdauerH: st.benutzungsdauerH }
        };
        delete s.values.lg_lastquelle;
        P.setValue(s, 'lg_verbrauch', Math.round(st.energieKWh));
        P.setValue(s, 'lg_peak', Math.round(st.peakKW * 10) / 10);
        P.setValue(s, 'lg_grundlast', Math.round(st.grundlastKW * 10) / 10);
        ['lg_verbrauch', 'lg_peak', 'lg_grundlast'].forEach(function (k) { P.setSource(s, k, 'Aus synthetischem Lastgang des Beispielprojekts', heute); });
        s.beispiel = { id: b.id, nr: b.nr, titel: b.titel, kennzeichnung: KENNZEICHNUNG, steckbrief: b.steckbrief };
        return { state: s, lastgang: { id: id, jahr: jahr, werte: werte } };
    }

    var api = {
        KENNZEICHNUNG: KENNZEICHNUNG,
        mulberry32: mulberry32,
        lastgang: lastgang,
        zustand: zustand
    };
    root.PVCBeispiele = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
