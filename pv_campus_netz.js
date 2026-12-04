/*
 * pv_campus_netz.js – Netzgebiet und Netzentgelt-Katalog (Mittelspannung)
 *
 * Die Regelzone (50Hertz, Amprion, TenneT, TransnetBW) dient nur als
 * Regionsschlüssel für Durchschnittswerte der Verteilnetzbetreiber. Das
 * Übertragungsnetzentgelt ist bundeseinheitlich und steckt bereits in den
 * Entgelten des Verteilnetzbetreibers.
 *
 * Kataloge: data/netzentgelte/<jahr>.json (geladen über PVCData).
 * Rein rechnend, kein DOM. Im Browser global `PVCNetz`, in Node per `require`.
 */
(function (root) {
    'use strict';

    var REGELZONEN = [
        { id: '50hertz', label: '50Hertz' },
        { id: 'amprion', label: 'Amprion' },
        { id: 'tennet', label: 'TenneT' },
        { id: 'transnetbw', label: 'TransnetBW' }
    ];

    /* Schematische Zuordnung der Länder zur überwiegenden Regelzone (Kachelkarte). */
    var LAENDER = [
        { k: 'SH', name: 'Schleswig-Holstein', zone: 'tennet', x: 2, y: 0 },
        { k: 'MV', name: 'Mecklenburg-Vorpommern', zone: '50hertz', x: 3, y: 0 },
        { k: 'HB', name: 'Bremen', zone: 'tennet', x: 1, y: 1 },
        { k: 'HH', name: 'Hamburg', zone: '50hertz', x: 2, y: 1 },
        { k: 'BE', name: 'Berlin', zone: '50hertz', x: 3, y: 1 },
        { k: 'NW', name: 'Nordrhein-Westfalen', zone: 'amprion', x: 0, y: 2 },
        { k: 'NI', name: 'Niedersachsen', zone: 'tennet', x: 1, y: 2, teil: 'amprion' },
        { k: 'ST', name: 'Sachsen-Anhalt', zone: '50hertz', x: 2, y: 2 },
        { k: 'BB', name: 'Brandenburg', zone: '50hertz', x: 3, y: 2 },
        { k: 'RP', name: 'Rheinland-Pfalz', zone: 'amprion', x: 0, y: 3 },
        { k: 'HE', name: 'Hessen', zone: 'tennet', x: 1, y: 3, teil: 'amprion' },
        { k: 'TH', name: 'Thüringen', zone: '50hertz', x: 2, y: 3 },
        { k: 'SN', name: 'Sachsen', zone: '50hertz', x: 3, y: 3 },
        { k: 'SL', name: 'Saarland', zone: 'amprion', x: 0, y: 4 },
        { k: 'BW', name: 'Baden-Württemberg', zone: 'transnetbw', x: 1, y: 4, teil: 'amprion' },
        { k: 'BY', name: 'Bayern', zone: 'tennet', x: 2, y: 4, teil: 'amprion' }
    ];

    var ZONEN_FARBEN = { '50hertz': '#38bdf8', amprion: '#f472b6', tennet: '#facc15', transnetbw: '#4ade80' };

    function zoneLabel(id) {
        var z = REGELZONEN.filter(function (r) { return r.id === id; })[0];
        return z ? z.label : String(id);
    }

    function runde(x, d) { var f = Math.pow(10, d); return Math.round(x * f * (1 + 1e-12)) / f; }

    function mittel(arr) { return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length; }

    function spanne(arr) { return [Math.min.apply(null, arr), Math.max.apply(null, arr)]; }

    /**
     * Katalog eines Preisjahres. Fehlt das Jahr, wird der jüngste ältere
     * Katalog verwendet (fortgeschrieben = true).
     * @param {number} jahr
     * @param {function(string):object} [getter] Datenzugriff (Standard: PVCData.get)
     */
    function katalog(jahr, getter) {
        getter = getter || function (n) { return root.PVCData ? root.PVCData.get(n) : null; };
        jahr = Number(jahr);
        for (var j = jahr; j >= jahr - 10; j--) {
            var k = getter('netzentgelte/' + j);
            if (k) return { jahr: j, daten: k, fortgeschrieben: j !== jahr };
        }
        return null;
    }

    /**
     * Regionaler Durchschnitt (ungewichtet) einer Regelzone.
     * AP in ct/kWh (3 Nachkommastellen), LP in €/(kW·a) (2 Nachkommastellen).
     */
    function durchschnitt(kat, zoneId) {
        if (!kat) return null;
        var z = (kat.regelzonen || []).filter(function (r) { return r.id === zoneId; })[0];
        if (!z || !z.stichprobe || !z.stichprobe.length) return null;
        var s = z.stichprobe;
        function feld(t, k) { return s.map(function (e) { return e[t][k]; }); }
        var stand = s.map(function (e) { return e.stand; }).sort();
        var msb = kat.messstellenbetrieb && kat.messstellenbetrieb.stichprobe || [];
        var msbWerte = msb.map(function (m) { return m.wert; });
        return {
            zone: z.id,
            zoneLabel: z.name,
            bundeslaender: z.bundeslaender,
            jahr: kat.jahr,
            status: kat.status,
            spannungsebene: kat.spannungsebene,
            grenzeH: kat.grenzeBenutzungsdauerH,
            n: s.length,
            stichprobe: s.map(function (e) { return e.vnb; }),
            vorjahr: s.filter(function (e) { return e.status === 'vorjahr'; }).map(function (e) { return e.vnb; }),
            sekundaer: s.filter(function (e) { return e.sekundaerquelle; }).map(function (e) { return e.vnb; }),
            eintraege: s,
            unter: { ap: runde(mittel(feld('unter', 'ap')), 3), lp: runde(mittel(feld('unter', 'lp')), 2) },
            ab: { ap: runde(mittel(feld('ab', 'ap')), 3), lp: runde(mittel(feld('ab', 'lp')), 2) },
            bandbreite: {
                unter: { ap: spanne(feld('unter', 'ap')), lp: spanne(feld('unter', 'lp')) },
                ab: { ap: spanne(feld('ab', 'ap')), lp: spanne(feld('ab', 'lp')) }
            },
            msb: msbWerte.length ? runde(mittel(msbWerte), 2) : null,
            msbBandbreite: msbWerte.length ? spanne(msbWerte) : null,
            msbN: msbWerte.length,
            standVon: stand[0],
            standBis: stand[stand.length - 1],
            methode: kat.methode
        };
    }

    /** Durchschnitt für Preisjahr und Regelzone inkl. Jahres-Fortschreibung. */
    function regionalwerte(jahr, zoneId, getter) {
        var k = katalog(jahr, getter);
        if (!k) return null;
        var d = durchschnitt(k.daten, zoneId);
        if (!d) return null;
        d.katalogJahr = k.jahr;
        d.fortgeschrieben = k.fortgeschrieben;
        return d;
    }

    /** Kurztext der Herkunft eines Durchschnittswerts (für Quelle-Spalte und Report). */
    function quelltext(d) {
        if (!d) return 'Netzentgelt-Katalog nicht geladen';
        var t = 'Regionaler Durchschnitt Regelzone ' + d.zoneLabel + ' ' + d.jahr + ' (' +
            (d.status === 'vorlaeufig' ? 'vorläufig, ' : '') + 'Ø von ' + d.n + ' VNB: ' + d.stichprobe.join(', ') + ')';
        if (d.vorjahr.length) t += '; Werte ' + (d.jahr - 1) + ' für ' + d.vorjahr.join(', ');
        if (d.fortgeschrieben) t += '; Katalog ' + d.katalogJahr + ' fortgeschrieben';
        return t;
    }

    /**
     * Knick-Probe: An der Grenze (2.500 h) kosten beide Tarife je kW nahezu
     * gleich viel. Liefert die relative Abweichung |K_unter − K_ab| / K_ab.
     * Große Abweichungen deuten auf vertauschte Spalten oder Tippfehler.
     */
    function knickProbe(unter, ab, grenzeH) {
        grenzeH = grenzeH || 2500;
        var ku = unter.lp + unter.ap / 100 * grenzeH;
        var ka = ab.lp + ab.ap / 100 * grenzeH;
        return Math.abs(ku - ka) / ka;
    }

    var api = {
        REGELZONEN: REGELZONEN,
        LAENDER: LAENDER,
        ZONEN_FARBEN: ZONEN_FARBEN,
        zoneLabel: zoneLabel,
        katalog: katalog,
        durchschnitt: durchschnitt,
        regionalwerte: regionalwerte,
        quelltext: quelltext,
        knickProbe: knickProbe
    };

    root.PVCNetz = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
