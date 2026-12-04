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

    /* ------------------------------------------------------------------ */
    /* Rechenkern Netzentgelte, Umlagen und Steuern (#10)                  */
    /* ------------------------------------------------------------------ */

    var GRENZE_H = 2500;

    /** Tarif {unter:{ap,lp}, ab:{ap,lp}, grenzeH} aus den Parameterwerten (AP ct/kWh, LP €/(kW·a)). */
    function tarifAusParametern(v) {
        var t = { unter: { ap: v.netz_ap_unter, lp: v.netz_lp_unter }, ab: { ap: v.netz_ap_ab, lp: v.netz_lp_ab }, grenzeH: GRENZE_H };
        var ok = [t.unter.ap, t.unter.lp, t.ab.ap, t.ab.lp].every(function (x) { return typeof x === 'number' && isFinite(x); });
        return ok ? t : null;
    }

    /** Umlagen und Steuern (ct/kWh) aus den Parameterwerten. */
    function umlagenAusParametern(v) {
        return {
            stromsteuer: v.ul_stromsteuer, kwkg: v.ul_kwkg, offshore: v.ul_offshore,
            aufschlagA: v.ul_aufschlag_a, aufschlagB: v.ul_aufschlag_b, staffelgrenzeKWh: v.ul_staffelgrenze,
            konzession: v.ul_ka_sonder
        };
    }

    /**
     * Netzentgelt im Jahresleistungspreissystem.
     * Benutzungsdauer h = Netzbezug / Jahreshöchstleistung; h < Grenze → Tarif „unter“
     * (hoher AP, niedriger LP), h ≥ Grenze → Tarif „ab“.
     * @returns {{benutzungsdauerH, stufe, ap, lp, arbeitEUR, leistungEUR, summeEUR}}
     */
    function calcGridCharges(netzbezugKWh, hoechstleistungKW, tarif) {
        var G = tarif.grenzeH || GRENZE_H;
        var E = Math.max(0, netzbezugKWh), P = Math.max(0, hoechstleistungKW);
        var h = P > 0 ? E / P : 0;
        var stufe = h >= G ? 'ab' : 'unter';
        var t = tarif[stufe];
        var arbeit = E * t.ap / 100;
        var leistung = P * t.lp;
        return {
            netzbezugKWh: E, hoechstleistungKW: P,
            benutzungsdauerH: h, stufe: stufe, ap: t.ap, lp: t.lp,
            arbeitEUR: arbeit, leistungEUR: leistung, summeEUR: arbeit + leistung
        };
    }

    /**
     * Umlagen und Steuern auf den Netzbezug. Aufschlag für besondere Netznutzung:
     * Kategorie A bis zur Staffelgrenze (1 GWh je Abnahmestelle), Kategorie B darüber.
     */
    function calcUmlagen(netzbezugKWh, u) {
        var E = Math.max(0, netzbezugKWh);
        var grenze = u.staffelgrenzeKWh;
        var mengeA = Math.min(E, grenze), mengeB = Math.max(0, E - grenze);
        var pos = {
            stromsteuer: E * u.stromsteuer / 100,
            kwkg: E * u.kwkg / 100,
            offshore: E * u.offshore / 100,
            aufschlagA: mengeA * u.aufschlagA / 100,
            aufschlagB: mengeB * u.aufschlagB / 100,
            konzession: E * u.konzession / 100
        };
        var summe = 0;
        Object.keys(pos).forEach(function (k) { summe += pos[k]; });
        return { mengeA: mengeA, mengeB: mengeB, positionen: pos, summeEUR: summe };
    }

    /** Grenzsatz der Umlagen/Steuern (ct/kWh) für die nächste eingesparte kWh. */
    function umlagenGrenzsatz(netzbezugKWh, u) {
        var aufschlag = netzbezugKWh > u.staffelgrenzeKWh ? u.aufschlagB : u.aufschlagA;
        return u.stromsteuer + u.kwkg + u.offshore + u.konzession + aufschlag;
    }

    /** Alle netzbezugsabhängigen Kosten eines Jahres. */
    function netzkosten(netzbezugKWh, hoechstleistungKW, tarif, u, msbEURa) {
        var ne = calcGridCharges(netzbezugKWh, hoechstleistungKW, tarif);
        var ul = calcUmlagen(netzbezugKWh, u);
        var msb = Number(msbEURa) || 0;
        return { netzentgelt: ne, umlagen: ul, msbEUR: msb, summeEUR: ne.summeEUR + ul.summeEUR + msb };
    }

    var BESTANDTEILE = [
        { key: 'arbeit', label: 'Netzentgelt – Arbeitspreis', get: function (k) { return k.netzentgelt.arbeitEUR; } },
        { key: 'leistung', label: 'Netzentgelt – Leistungspreis', get: function (k) { return k.netzentgelt.leistungEUR; } },
        { key: 'stromsteuer', label: 'Stromsteuer', get: function (k) { return k.umlagen.positionen.stromsteuer; } },
        { key: 'kwkg', label: 'KWKG-Umlage', get: function (k) { return k.umlagen.positionen.kwkg; } },
        { key: 'offshore', label: 'Offshore-Netzumlage', get: function (k) { return k.umlagen.positionen.offshore; } },
        { key: 'aufschlagA', label: 'Aufschlag besondere Netznutzung (Kat. A)', get: function (k) { return k.umlagen.positionen.aufschlagA; } },
        { key: 'aufschlagB', label: 'Aufschlag besondere Netznutzung (Kat. B)', get: function (k) { return k.umlagen.positionen.aufschlagB; } },
        { key: 'konzession', label: 'Konzessionsabgabe', get: function (k) { return k.umlagen.positionen.konzession; } },
        { key: 'msb', label: 'Messstellenbetrieb', get: function (k) { return k.msbEUR; } }
    ];

    /**
     * Vergleich ohne/mit Anlage: Kosten und Vorteil je Bestandteil sowie
     * Netzentgelt-Vorteil je eingesparter kWh Netzbezug.
     * @param {{netzbezugKWh, hoechstleistungKW}} ohne
     * @param {{netzbezugKWh, hoechstleistungKW}} mit
     */
    function vergleich(ohne, mit, tarif, u, msbEURa) {
        var ko = netzkosten(ohne.netzbezugKWh, ohne.hoechstleistungKW, tarif, u, msbEURa);
        var km = netzkosten(mit.netzbezugKWh, mit.hoechstleistungKW, tarif, u, msbEURa);
        var zeilen = BESTANDTEILE.map(function (b) {
            var a = b.get(ko), c = b.get(km);
            return { key: b.key, label: b.label, ohneEUR: a, mitEUR: c, vorteilEUR: a - c };
        });
        var eingespart = ohne.netzbezugKWh - mit.netzbezugKWh;
        var vorteilNE = ko.netzentgelt.summeEUR - km.netzentgelt.summeEUR;
        var vorteilUL = ko.umlagen.summeEUR - km.umlagen.summeEUR;
        return {
            ohne: ko, mit: km, zeilen: zeilen,
            eingespartKWh: eingespart,
            spitzeReduziertKW: ohne.hoechstleistungKW - mit.hoechstleistungKW,
            vorteilEUR: ko.summeEUR - km.summeEUR,
            vorteilNetzentgeltEUR: vorteilNE,
            vorteilUmlagenEUR: vorteilUL,
            netzentgeltVorteilCtJeKWh: eingespart > 0 ? vorteilNE / eingespart * 100 : null,
            gesamtVorteilCtJeKWh: eingespart > 0 ? (ko.summeEUR - km.summeEUR) / eingespart * 100 : null,
            tarifwechsel: ko.netzentgelt.stufe !== km.netzentgelt.stufe
        };
    }

    /**
     * Grenzwerte im aktuellen Zustand: Wert der nächsten eingesparten kWh und
     * der nächsten kW Spitzenreduktion, Abstand zur 2.500-h-Grenze.
     */
    function grenzwerte(netzbezugKWh, hoechstleistungKW, tarif, u) {
        var G = tarif.grenzeH || GRENZE_H;
        var ne = calcGridCharges(netzbezugKWh, hoechstleistungKW, tarif);
        var t = tarif[ne.stufe];
        var grenzleistung = netzbezugKWh / G;
        var netzbezugAnGrenze = G * hoechstleistungKW;
        return {
            stufe: ne.stufe,
            benutzungsdauerH: ne.benutzungsdauerH,
            grenzleistungKW: grenzleistung,                                   // P* = Netzbezug / 2.500 h
            abstandLeistungKW: hoechstleistungKW - grenzleistung,              // > 0: so viel Spitzenreduktion bis zur Grenze (h steigt)
            eigenverbrauchBisGrenzeKWh: netzbezugKWh - netzbezugAnGrenze,      // > 0: so viel weniger Netzbezug bis zur Grenze (h sinkt)
            netzbezugAnGrenzeKWh: netzbezugAnGrenze,
            naechsteKWEURa: t.lp,                                              // Wert der nächsten kW Spitzenreduktion
            naechsteKWhNetzentgeltCt: t.ap,                                    // Netzentgelt-Anteil der nächsten kWh
            naechsteKWhUmlagenCt: umlagenGrenzsatz(netzbezugKWh, u),           // Umlagen/Steuern zum Grenzsatz
            naechsteKWhCt: t.ap + umlagenGrenzsatz(netzbezugKWh, u),
            leistungspreisNachWechselEURa: tarif.unter.lp,                     // unterhalb der Grenze: nur noch LP „unter“
            arbeitspreisNachWechselCt: tarif.unter.ap
        };
    }

    /** Kostenkurve Netzentgelt über der Jahreshöchstleistung bei festem Netzbezug (Knick bei P*). */
    function kostenkurve(netzbezugKWh, tarif, vonKW, bisKW, schritte) {
        var out = [];
        schritte = schritte || 100;
        for (var i = 0; i <= schritte; i++) {
            var p = vonKW + (bisKW - vonKW) * i / schritte;
            if (p <= 0) continue;
            out.push({ kw: p, eur: calcGridCharges(netzbezugKWh, p, tarif).summeEUR });
        }
        return out;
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
        knickProbe: knickProbe,
        GRENZE_H: GRENZE_H,
        BESTANDTEILE: BESTANDTEILE,
        tarifAusParametern: tarifAusParametern,
        umlagenAusParametern: umlagenAusParametern,
        calcGridCharges: calcGridCharges,
        calcUmlagen: calcUmlagen,
        umlagenGrenzsatz: umlagenGrenzsatz,
        netzkosten: netzkosten,
        vergleich: vergleich,
        grenzwerte: grenzwerte,
        kostenkurve: kostenkurve
    };

    root.PVCNetz = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
