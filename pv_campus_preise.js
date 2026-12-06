/*
 * pv_campus_preise.js – Strompreise, Einspeiseerlöse und Preisentwicklung (#18)
 *
 * Reine Rechenfunktionen ohne DOM: Energiepreis als Festpreis oder Spotprofil
 * (Day-Ahead-Börsenpreise aus data/spot/, erzeugt mit tools/build_spot_profiles.js),
 * Einspeiseerlöse (Marktprämie, sonstige Direktvermarktung, keine Vergütung bei
 * negativen Preisen), Preissteigerung je Bestandteil und Umsatzsteuer bei
 * fehlendem Vorsteuerabzug.
 *
 * Im Browser global `PVCPreise`, in Node per `require`.
 */
(function (root) {
    'use strict';

    var P = root.PVCParams;
    var STAND = '2026-12-06';
    var JAHRE_RUECKFALL = [2023, 2024, 2025];
    var QUELLE_SPOT = 'Energy-Charts (Fraunhofer ISE), Day-Ahead DE-LU; Daten: Bundesnetzagentur | SMARD.de, CC BY 4.0';
    var FOLIE = 'Folienszenario (Tagung Energiemanagement 2026) – durch eigene Werte ersetzen';

    function getterStandard(n) { return root.PVCData ? root.PVCData.get(n) : null; }

    /** Verfügbare Referenzjahre der Börsenpreise. */
    function spotJahre(getter) {
        var idx = (getter || getterStandard)('spot/index');
        return idx && idx.jahre && idx.jahre.length ? idx.jahre.map(function (j) { return j.jahr; }) : JAHRE_RUECKFALL.slice();
    }
    function spotIndexEintrag(jahr, getter) {
        var idx = (getter || getterStandard)('spot/index');
        return idx && idx.jahre ? idx.jahre.filter(function (j) { return j.jahr === Number(jahr); })[0] || null : null;
    }

    function istSpot(s) { return P.getValue(s, 'pr_modell') === 'spot'; }
    function verguetung(s) { return P.getValue(s, 'pr_verguetung'); }
    function boerseNoetig(s) { return istSpot(s) || verguetung(s) !== 'keine'; }

    if (P && P.register) {
        P.registerGroups({
            'preise.energie': { label: 'Preise – Energiebezug', tab: 'tab-preise' },
            'preise.einspeisung': { label: 'Preise – Einspeisung', tab: 'tab-preise' },
            'preise.steigerung': { label: 'Preise – Preisentwicklung', tab: 'tab-preise' },
            'preise.steuer': { label: 'Preise – Umsatzsteuer', tab: 'tab-preise' }
        });
        P.register([
            {
                id: 'pr_modell', group: 'preise.energie', label: 'Energiepreis-Modell', type: 'select', category: 'stellschraube', default: 'fest',
                options: [{ value: 'fest', label: 'Festpreis (Liefervertrag)' }, { value: 'spot', label: 'Spotprofil (Börsenpreis je Stunde)' }],
                source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Festpreis: Jede eingesparte kWh ist gleich viel wert. Spotprofil: Der vermiedene Bezug wird zeitgleich mit dem Börsenpreis bewertet – PV-Strom mittags ist dann weniger wert.'
            },
            {
                id: 'pr_energie', group: 'preise.energie', label: 'Energiepreis (Lieferant)', unit: 'ct/kWh', type: 'number', step: 0.1, min: -50, max: 100,
                category: 'annahme', default: 9.0, source: FOLIE, asOf: STAND,
                relevant: function (s) { return !istSpot(s); },
                help: 'Reiner Energieanteil des Liefervertrags, netto, ohne Netzentgelte, Steuern und Umlagen (diese stehen in Tab 2 und oben).'
            },
            {
                id: 'pr_spot_jahr', group: 'preise.energie', label: 'Referenzjahr Börsenpreise', type: 'select', category: 'annahme', default: 2025,
                options: function () { return spotJahre().map(function (j) { return { value: j, label: String(j) }; }); },
                relevant: boerseNoetig, source: QUELLE_SPOT, asOf: STAND,
                help: 'Stundenverlauf der Day-Ahead-Preise dieses Jahres (Gebotszone DE-LU, MEZ). Er bestimmt beim Spotprofil den Wert des vermiedenen Bezugs und in jedem Fall die Einspeiseerlöse (Marktwert Solar, negative Preise). Das Preisniveau stellt der nächste Wert ein.'
            },
            {
                id: 'pr_spot_mittel', group: 'preise.energie', label: 'Mittlerer Börsenpreis (Niveau)', unit: 'ct/kWh', type: 'number', step: 0.1, min: 0, max: 100,
                category: 'annahme', relevant: boerseNoetig, asOf: STAND,
                default: function (s) { var e = spotIndexEintrag(P.getValue(s, 'pr_spot_jahr')); return e ? e.statistik.mittelCtKWh : 9; },
                source: function (s) { return 'Mittelwert des Referenzjahres ' + P.getValue(s, 'pr_spot_jahr') + ' – auf das erwartete Preisniveau anpassen'; },
                help: 'Der Stundenverlauf des Referenzjahres wird auf diesen Mittelwert skaliert (Form bleibt, auch negative Preise).'
            },
            {
                id: 'pr_spot_aufschlag', group: 'preise.energie', label: 'Lieferantenaufschlag auf den Börsenpreis', unit: 'ct/kWh', type: 'number', step: 0.1, min: 0, max: 20,
                category: 'annahme', default: 1.5, relevant: istSpot, source: 'Annahme: Beschaffungs- und Vertriebskosten des Lieferanten', asOf: STAND,
                help: 'Fester Aufschlag je bezogener kWh bei einem börsenindizierten Liefervertrag.'
            },
            {
                id: 'pr_einspeise_art', group: 'preise.einspeisung', label: 'Betriebsweise', type: 'select', category: 'stellschraube', default: 'ueberschuss',
                options: [{ value: 'ueberschuss', label: 'Überschusseinspeisung (Eigenverbrauch zuerst)' }, { value: 'voll', label: 'Volleinspeisung (kein Eigenverbrauch)' }],
                source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Volleinspeisung: Der gesamte PV-Strom wird verkauft, die Liegenschaft bezieht weiter alles aus dem Netz. Speicher und Netzentgelt-Vorteile entfallen dann.'
            },
            {
                id: 'pr_verguetung', group: 'preise.einspeisung', label: 'Vergütung', type: 'select', category: 'stellschraube', default: 'marktpraemie',
                options: [{ value: 'marktpraemie', label: 'Marktprämie (geförderte Direktvermarktung, EEG)' }, { value: 'sonstige', label: 'Sonstige Direktvermarktung / PPA zum Marktpreis' }, { value: 'keine', label: 'Keine Vergütung' }],
                source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Marktprämie: Erlös = Börsenpreis + Marktprämie (anzulegender Wert minus Monatsmarktwert Solar). Sonstige: nur Börsenpreis. Jeweils abzüglich Vermarktungsentgelt.'
            },
            {
                id: 'pr_anzulegender_wert', group: 'preise.einspeisung', label: 'Anzulegender Wert', unit: 'ct/kWh', type: 'number', step: 0.01, min: 0, max: 30,
                category: 'annahme', default: 4.5, source: FOLIE + ' (Zuschlagswert der Ausschreibung bzw. Wert nach § 48 EEG)', asOf: STAND,
                relevant: function (s) { return verguetung(s) === 'marktpraemie'; },
                help: 'Über die Förderdauer fester Wert in ct/kWh. Liegt der Monatsmarktwert Solar darüber, gibt es keine Prämie, der Erlös folgt dann dem Markt.'
            },
            {
                id: 'pr_vermarktung', group: 'preise.einspeisung', label: 'Vermarktungsentgelt', unit: 'ct/kWh', type: 'number', step: 0.05, min: 0, max: 5,
                category: 'annahme', default: 0.4, source: 'Annahme: übliches Entgelt des Direktvermarkters', asOf: STAND,
                relevant: function (s) { return verguetung(s) !== 'keine'; },
                help: 'Je eingespeister kWh an den Direktvermarkter.'
            },
            {
                id: 'pr_negativ', group: 'preise.einspeisung', label: 'Negative Börsenpreise', type: 'bool', category: 'gesetzlich', default: true, wide: true,
                checkLabel: 'Keine Vergütung in Stunden mit negativem Börsenpreis (§ 51 EEG, Solarspitzengesetz)',
                relevant: function (s) { return verguetung(s) !== 'keine'; },
                source: '§ 51 EEG 2023 i. d. F. des Solarspitzengesetzes (gilt für Neuanlagen ab 25.02.2025)', asOf: '2025-02-25',
                help: 'In Stunden mit negativem Preis gibt es keine Marktprämie; die Anlage wird abgeregelt bzw. erlöst nichts. Ausschalten nur für Bestandsanlagen mit älterem Recht.'
            },
            {
                id: 'pr_foerderdauer', group: 'preise.einspeisung', label: 'Förderdauer', unit: 'a', type: 'number', step: 1, min: 0, max: 30,
                category: 'gesetzlich', default: 20, source: '§ 25 EEG 2023: 20 Jahre ab Inbetriebnahme', asOf: '2023-01-01',
                relevant: function (s) { return verguetung(s) === 'marktpraemie'; },
                help: 'Danach wird der Strom zum Marktwert Solar abzüglich Vermarktungsentgelt verkauft.'
            },
            {
                id: 'pr_st_energie', group: 'preise.steigerung', label: 'Steigerung Energiepreis', unit: '%/a', type: 'number', step: 0.1, min: -10, max: 20,
                category: 'annahme', default: 2, source: FOLIE, asOf: STAND,
                help: 'Jährliche nominale Änderung des Energiepreises bzw. Börsenpreisniveaus. Gilt auch für den Marktwert Solar nach Förderende.'
            },
            {
                id: 'pr_st_netz', group: 'preise.steigerung', label: 'Steigerung Netzentgelte', unit: '%/a', type: 'number', step: 0.1, min: -10, max: 20,
                category: 'annahme', default: 2, source: FOLIE, asOf: STAND, help: 'Arbeits- und Leistungspreis sowie Messstellenbetrieb.'
            },
            {
                id: 'pr_st_umlagen', group: 'preise.steigerung', label: 'Steigerung Steuern und Umlagen', unit: '%/a', type: 'number', step: 0.1, min: -10, max: 20,
                category: 'annahme', default: 2, source: FOLIE, asOf: STAND, help: 'Stromsteuer, KWKG, Offshore, Aufschlag besondere Netznutzung, Konzessionsabgabe.'
            },
            {
                id: 'pr_st_betrieb', group: 'preise.steigerung', label: 'Steigerung Betriebskosten', unit: '%/a', type: 'number', step: 0.1, min: -10, max: 20,
                category: 'annahme', default: 2, source: FOLIE, asOf: STAND, help: 'Wartung, Versicherung, Messung, Pacht; auch Speicherbetrieb.'
            },
            {
                id: 'pr_ohne_vorsteuer', group: 'preise.steuer', label: 'Vorsteuerabzug', type: 'bool', category: 'standort', default: false, wide: true,
                checkLabel: 'Ohne Vorsteuerabzug (Bund, hoheitliche Nutzung): Bezug, Investition und Betrieb brutto',
                source: 'Eingabe Nutzer – steuerliche Stellung der Liegenschaft', asOf: STAND,
                help: 'Ohne Vorsteuerabzug zählen Bezugskosten, Investition und Betrieb mit Umsatzsteuer – eingesparter Bezug ist entsprechend mehr wert. Einspeiseerlöse bleiben netto (die Umsatzsteuer darauf wird abgeführt).'
            },
            {
                id: 'pr_ust', group: 'preise.steuer', label: 'Umsatzsteuersatz', unit: '%', type: 'number', step: 1, min: 0, max: 30,
                category: 'gesetzlich', default: 19, source: '§ 12 Abs. 1 UStG', asOf: '2007-01-01',
                relevant: function (s) { return !!P.getValue(s, 'pr_ohne_vorsteuer'); },
                help: 'Regelsteuersatz.'
            }
        ]);
    }

    /* ------------------------------------------------------------------ */

    /** Faktor auf Kosten, die ohne Vorsteuerabzug brutto zählen. */
    function bruttoFaktor(v) { return v.pr_ohne_vorsteuer ? 1 + Number(v.pr_ust) / 100 : 1; }

    /** Preisindex eines Bestandteils im Betriebsjahr n (Jahr 1 = 1). */
    function index(v, bestandteil, n) {
        var g = Number(v['pr_st_' + bestandteil]) / 100 || 0;
        return Math.pow(1 + g, n - 1);
    }

    /**
     * Börsenpreise des Referenzjahres, auf das gewählte Niveau skaliert (ct/kWh, 8.760 h).
     * @returns {{ jahr, werte: Float64Array, faktor, refMittelCt, mittelCt, stundenNegativ, quelle, lizenz } | null}
     */
    function spotProfil(v, getter) {
        getter = getter || getterStandard;
        var jahr = Number(v.pr_spot_jahr) || spotJahre(getter).slice(-1)[0];
        var d = getter('spot/' + jahr);
        if (!d || !d.werte || d.werte.length !== 8760) return null;
        var ref = 0;
        for (var k = 0; k < 8760; k++) ref += d.werte[k] / 8760;
        var ziel = v.pr_spot_mittel !== undefined && v.pr_spot_mittel !== null && v.pr_spot_mittel !== '' ? Number(v.pr_spot_mittel) : ref;
        var f = ref !== 0 ? ziel / ref : 1, w = new Float64Array(8760), neg = 0;
        for (var h = 0; h < 8760; h++) { w[h] = d.werte[h] * f; if (w[h] < 0) neg++; }
        return { jahr: jahr, werte: w, faktor: f, refMittelCt: ref, mittelCt: ziel, stundenNegativ: neg, quelle: d.quelle, lizenz: d.lizenz, stand: d.stand };
    }

    /** Monatsmarktwert Solar (mit PV-Erzeugung gewichteter Börsenpreis) und Jahresmarktwert, ct/kWh. */
    function marktwertSolar(spot, pvStunden) {
        var mj = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
        var s = new Float64Array(12), e = new Float64Array(12), S = 0, E = 0;
        for (var h = 0; h < 8760; h++) {
            var m = mj ? mj[h] : Math.min(11, Math.floor(h / 730)), g = pvStunden[h] || 0;
            s[m] += g * spot[h]; e[m] += g; S += g * spot[h]; E += g;
        }
        var monate = [];
        for (var k = 0; k < 12; k++) monate.push(e[k] > 0 ? s[k] / e[k] : 0);
        return { monateCt: monate, jahrCt: E > 0 ? S / E : 0 };
    }

    /**
     * Erlös je eingespeister kWh in Stunde h (ct/kWh, netto), ohne Steigerung.
     * Liefert eine Funktion h → ct; nach Förderende (nachFoerderung) zum Marktwert.
     */
    function erloesFunktion(v, spot, mw, nachFoerderung) {
        var art = v.pr_verguetung, ve = Number(v.pr_vermarktung) || 0, neg = !!v.pr_negativ;
        var mj = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
        var AW = Number(v.pr_anzulegender_wert) || 0;
        if (art === 'keine') return function () { return 0; };
        if (!spot) {
            // ohne Börsenpreise: Marktprämienmodell ≈ anzulegender Wert
            return function () { return art === 'marktpraemie' && !nachFoerderung ? AW - ve : 0; };
        }
        var sp = spot.werte;
        if (art === 'sonstige' || nachFoerderung) {
            return function (h) { var p = sp[h]; return neg && p < 0 ? 0 : p - ve; };
        }
        var mp = mw.monateCt.map(function (x) { return Math.max(0, AW - x); });
        return function (h) {
            var p = sp[h];
            if (neg && p < 0) return 0;
            return p + mp[mj ? mj[h] : Math.min(11, Math.floor(h / 730))] - ve;
        };
    }

    /**
     * Bewertung eines Jahres (Jahr 1, ohne Steigerung, netto): vermiedener Energiebezug
     * und Einspeiseerlöse aus den Zeitreihen der Energiebilanz bzw. Speichersimulation.
     * @param {object} a { v, last (kW je Schritt), netzbezug (kW je Schritt), einspeisung (kW je Schritt),
     *                     schrittH, pvStunden (kW je Stunde), getter }
     */
    function bewertung(a) {
        var v = a.v, dt = a.schrittH, n = a.last.length, spH = Math.round(1 / dt);
        var spot = spotProfil(v, a.getter);
        var mw = spot && a.pvStunden ? marktwertSolar(spot.werte, a.pvStunden) : null;
        var fest = v.pr_modell !== 'spot' || !spot;
        var aufschlag = Number(v.pr_spot_aufschlag) || 0, festCt = Number(v.pr_energie);
        var erl = erloesFunktion(v, spot, mw, false), erlNach = erloesFunktion(v, spot, mw, true);
        var vermieden = 0, wert = 0, wertSpotForm = 0, ein = 0, erloes = 0, erloesNach = 0, einNeg = 0, marktpraemie = 0;
        for (var i = 0; i < n; i++) {
            var h = Math.floor(i / spH);
            var dv = Math.max(0, (a.last[i] || 0) - (a.netzbezug[i] || 0)) * dt;
            var de = (a.einspeisung[i] || 0) * dt;
            vermieden += dv;
            if (spot) wertSpotForm += dv * spot.werte[h];
            wert += dv * (fest ? festCt : spot.werte[h] + aufschlag);
            if (de > 0) {
                ein += de;
                var r = erl(h);
                erloes += de * r; erloesNach += de * erlNach(h);
                if (spot && spot.werte[h] < 0) einNeg += de;
                if (spot && v.pr_verguetung === 'marktpraemie') marktpraemie += de * Math.max(0, r - (spot.werte[h] - (Number(v.pr_vermarktung) || 0)));
            }
        }
        var out = {
            modell: fest ? 'fest' : 'spot', spot: spot ? { jahr: spot.jahr, mittelCt: spot.mittelCt, refMittelCt: spot.refMittelCt, faktor: spot.faktor, stundenNegativ: spot.stundenNegativ, quelle: spot.quelle, werte: spot.werte } : null,
            vermiedenKWh: vermieden, energieWertEUR: wert / 100, energieWertCt: vermieden > 0 ? wert / vermieden : 0,
            einspeisungKWh: ein, erloesEUR: erloes / 100, erloesCt: ein > 0 ? erloes / ein : 0,
            erloesNachFoerderungEUR: erloesNach / 100, erloesNachFoerderungCt: ein > 0 ? erloesNach / ein : 0,
            einspeisungNegativKWh: einNeg, marktpraemieEUR: marktpraemie / 100,
            marktwertSolarCt: mw ? mw.jahrCt : null, marktwertSolarMonateCt: mw ? mw.monateCt : null
        };
        // Profilwert: Börsenpreis zur Zeit des vermiedenen Bezugs im Verhältnis zum Jahresmittel
        if (spot && vermieden > 0) {
            out.profilwertCt = wertSpotForm / vermieden;
            out.profilfaktor = spot.mittelCt !== 0 ? out.profilwertCt / spot.mittelCt : 1;
        }
        // Spot gegenüber einem Festpreis gleichen Mittelwerts (Grundlastpreis + Aufschlag)
        if (!fest) {
            out.festVergleichCt = spot.mittelCt + aufschlag;
            out.festVergleichEUR = vermieden * out.festVergleichCt / 100;
            out.differenzEUR = out.energieWertEUR - out.festVergleichEUR;
        }
        return out;
    }

    /** Mittlerer Tagesverlauf der Börsenpreise (ct/kWh) je Stunde, gesamt, Sommer (Apr–Sep), Winter. */
    function tagesverlauf(spot) {
        var mj = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
        var g = new Float64Array(24), so = new Float64Array(24), wi = new Float64Array(24), ns = 0, nw = 0;
        for (var h = 0; h < 8760; h++) {
            var m = mj ? mj[h] : Math.floor(h / 730), k = h % 24, p = spot.werte[h];
            g[k] += p / 365;
            if (m >= 3 && m <= 8) { so[k] += p; if (k === 0) ns++; } else { wi[k] += p; if (k === 0) nw++; }
        }
        return { gesamt: Array.from(g), sommer: Array.from(so).map(function (x) { return x / ns; }), winter: Array.from(wi).map(function (x) { return x / nw; }) };
    }

    var api = {
        STAND: STAND,
        QUELLE_SPOT: QUELLE_SPOT,
        spotJahre: spotJahre,
        spotProfil: spotProfil,
        marktwertSolar: marktwertSolar,
        erloesFunktion: erloesFunktion,
        bewertung: bewertung,
        bruttoFaktor: bruttoFaktor,
        index: index,
        tagesverlauf: tagesverlauf
    };
    root.PVCPreise = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
