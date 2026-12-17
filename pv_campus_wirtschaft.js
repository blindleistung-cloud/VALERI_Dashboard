/*
 * pv_campus_wirtschaft.js – Wirtschaftlichkeit: Zahlungsreihe, Kapitalwert,
 * Investgrenze, Amortisation, interner Zinsfuß, Stromgestehungskosten,
 * Szenarien Likely/Worst/Best und Variantenvergleich (#19).
 *
 * Konventionen:
 *  - Preise des Jahres 1 = Basispreise (Eskalations-Exponent t − 1, siehe valeri_core.js),
 *    abgezinst nachschüssig mit (1 + r)^t; Investition in t = 0.
 *  - Netzentgelt- und Umlagen-Vorteil werden je Betriebsjahr aus Netzbezug und
 *    Jahreshöchstleistung neu berechnet (Knick bei 2.500 h, Staffel A/B).
 *  - Physikalische Jahreswerte (Eigenverbrauch, Einspeisung, Spitze) aus den
 *    Stützjahren 1/10/20/30 der Simulation, dazwischen linear interpoliert.
 *
 * Reine Rechenfunktionen ohne DOM. Im Browser global `PVCWirtschaft`.
 */
(function (root) {
    'use strict';

    var P = root.PVCParams;
    var STAND = '2026-12-06';
    var FOLIE = 'Folienszenario (Tagung Energiemanagement 2026) – durch eigene Werte ersetzen';
    var STUETZ = [1, 10, 20, 30];

    function istWacc(s) { return P.getValue(s, 'wi_zinsmodell') === 'wacc'; }

    if (P && P.register) {
        P.registerGroups({
            'wi.grund': { label: 'Wirtschaftlichkeit – Zinssatz und Betrachtungszeitraum', tab: 'tab-ergebnisse' },
            'wi.kosten': { label: 'Wirtschaftlichkeit – Ersatz und Rückbau', tab: 'tab-ergebnisse' },
            'wi.szenarien': { label: 'Wirtschaftlichkeit – Szenarien Worst/Best', tab: 'tab-ergebnisse' }
        });
        var sz = function (id, label, unit, w, b, help) {
            return [
                { id: 'wi_sz_' + id + '_w', group: 'wi.szenarien', label: label + ' – Worst', unit: unit, type: 'number', step: 0.5, min: -100, max: 100,
                    category: 'annahme', default: w, source: 'Annahme: Bandbreite der Unsicherheit', asOf: STAND, help: help },
                { id: 'wi_sz_' + id + '_b', group: 'wi.szenarien', label: label + ' – Best', unit: unit, type: 'number', step: 0.5, min: -100, max: 100,
                    category: 'annahme', default: b, source: 'Annahme: Bandbreite der Unsicherheit', asOf: STAND, help: help }
            ];
        };
        P.register([
            {
                id: 'wi_zinsmodell', group: 'wi.grund', label: 'Zinssatz', type: 'select', category: 'stellschraube', default: 'bho',
                options: [{ value: 'bho', label: 'Kalkulationszins für WU nach § 7 BHO' }, { value: 'wacc', label: 'WACC wie auf der Startseite' }],
                source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Öffentliche Hand: Kalkulationszinssatz aus dem BMF-Rundschreiben zu Wirtschaftlichkeitsuntersuchungen (laufzeitabhängig). Sonst gewichtete Kapitalkosten aus Eigen- und Fremdkapital.'
            },
            {
                id: 'wi_zins', group: 'wi.grund', label: 'Kalkulationszinssatz', unit: '%/a', type: 'number', step: 0.05, min: -5, max: 20,
                category: 'gesetzlich', default: 2.0, relevant: function (s) { return !istWacc(s); },
                source: FOLIE + ' (Wert des BMF-Rundschreibens „Personalkostensätze, Sachkostenpauschale und Kalkulationszinssätze“ für die Laufzeit eintragen)', asOf: STAND,
                help: 'Nominaler Zinssatz für die Abzinsung der Zahlungen.'
            },
            {
                id: 'wi_ek_anteil', group: 'wi.grund', label: 'Eigenkapitalquote', unit: '%', type: 'number', step: 1, min: 0, max: 100,
                category: 'annahme', default: 50, relevant: istWacc, source: 'Vorgabe der Startseite', asOf: STAND, help: 'Rest ist Fremdkapital.'
            },
            {
                id: 'wi_ek_rendite', group: 'wi.grund', label: 'Eigenkapitalrendite', unit: '%/a', type: 'number', step: 0.1, min: 0, max: 30,
                category: 'annahme', default: 7.0, relevant: istWacc, source: 'Vorgabe der Startseite (Likely)', asOf: STAND, help: 'Erwartete Verzinsung des Eigenkapitals.'
            },
            {
                id: 'wi_fk_zins', group: 'wi.grund', label: 'Fremdkapitalzins', unit: '%/a', type: 'number', step: 0.1, min: 0, max: 30,
                category: 'annahme', default: 6.0, relevant: istWacc, source: 'Vorgabe der Startseite (Likely)', asOf: STAND, help: 'Zins des Fremdkapitals.'
            },
            {
                id: 'wi_laufzeit', group: 'wi.grund', label: 'Betrachtungszeitraum', unit: 'a', type: 'number', step: 1, min: 1, max: 40,
                category: 'stellschraube', default: 25, source: FOLIE, asOf: STAND,
                help: 'Nutzungsdauer der PV-Anlage. Über 30 Jahre hinaus werden Ertrag und Speicherwirkung aus den letzten Stützjahren fortgeschrieben.'
            },
            {
                id: 'wi_wr_ersatz', group: 'wi.kosten', label: 'Ersatz der Wechselrichter', unit: '% der PV-Investition', type: 'number', step: 0.5, min: 0, max: 50,
                category: 'annahme', default: 8, source: 'Annahme: Wechselrichteranteil an den Systemkosten', asOf: STAND,
                help: 'Einmalige Ersatzinvestition (in heutigen Preisen, mit den Betriebskosten fortgeschrieben). Teilanlagen mit Kostenaufstellung (#33) ersetzen stattdessen den Gerätepreis der Position „Wechselrichter“ alle n Jahre; ein am Ende noch nicht abgeschriebener Ersatz zählt als Restwert.'
            },
            {
                id: 'wi_wr_jahr', group: 'wi.kosten', label: 'Ersatz der Wechselrichter im Jahr', unit: 'a', type: 'number', step: 1, min: 0, max: 40,
                category: 'annahme', default: 15, source: 'Annahme: Lebensdauer Wechselrichter 12–15 Jahre', asOf: STAND,
                help: '0 = kein Ersatz. Bei Teilanlagen mit Kostenaufstellung zugleich die Lebensdauer: Ersatz in jedem n-ten Jahr.'
            },
            {
                id: 'wi_rueckbau', group: 'wi.kosten', label: 'Rückbau abzüglich Restwert', unit: '€/kWp', type: 'number', step: 1, min: -500, max: 500,
                category: 'annahme', default: 0, source: 'Annahme: Rückbaukosten durch Restwert gedeckt', asOf: STAND,
                help: 'Am Ende des Betrachtungszeitraums. Negativ = Restwert übersteigt den Rückbau.'
            }
        ].concat(
            sz('energie', 'Energiepreis', '%', -20, 20, 'Abweichung des Energiepreises (Festpreis, Mischpreis bzw. Börsenpreisniveau) gegenüber Likely.'),
            sz('spread', 'Preisspread (Speicher)', '%', -30, 30, 'Abweichung der Preisunterschiede zwischen günstigen und teuren Stunden (#38). Wirkt auf den Wert der zeitlichen Verschiebung durch den Speicher; der Fahrplan bleibt unverändert, ein größerer Spread würde in Wirklichkeit zusätzlich mehr Zyklen auslösen.'),
            sz('steig', 'Preissteigerung', 'Prozentpunkte', -1, 1, 'Abweichung aller Preissteigerungsraten (Energie, Netz, Umlagen; Betrieb gegenläufig).'),
            sz('ertrag', 'PV-Ertrag', '%', -5, 5, 'Abweichung des PV-Ertrags (Wetter, Verschattung, Verfügbarkeit). Eigenverbrauch und Einspeisung werden neu simuliert.'),
            sz('netz', 'Netzentgelte', '%', -10, 10, 'Abweichung der Netzentgelte (Arbeits- und Leistungspreis). Bei regionalen Durchschnittswerten eher größer ansetzen.'),
            sz('invest', 'Investition', '%', 15, -10, 'Abweichung der Investitionen (PV und Speicher).'),
            sz('betrieb', 'Betriebskosten', '%', 20, -10, 'Abweichung der Betriebskosten.'),
            sz('zins', 'Zinssatz', 'Prozentpunkte', 1, -1, 'Abweichung des Zinssatzes.'),
            [{
                id: 'wi_sz_flaeche', group: 'wi.szenarien', label: 'Spanne der Flächenschätzung', type: 'bool', category: 'annahme', default: true, wide: true,
                relevant: function (s) { return (s.anlagen || []).some(function (a) { return a.aktiv && a.leistungModus === 'flaeche'; }); },
                source: 'Spannen min/max aus data/pv/flaechen.json (#35)', asOf: STAND,
                help: 'Nur für Teilanlagen im Modus „aus Fläche ermitteln“: Worst rechnet mit der kleinsten, Best mit der größten Leistung aus der Spanne von nutzbarem Anteil und Leistungsdichte. Ertrag, Rückbau sowie Investition und Betrieb je kWp ändern sich mit; eine als Gesamtbetrag eingegebene Investition bleibt fest.'
            }, {
                id: 'wi_sz_kosten', group: 'wi.szenarien', label: 'Spannen der Kostenaufstellung', type: 'bool', category: 'annahme', default: true, wide: true,
                relevant: function (s) {
                    return (s.anlagen || []).some(function (a) { return a.aktiv && a.investModus === 'aufstellung'; }) ||
                        (P.getValue(s, 'sp_aktiv') && P.getValue(s, 'sp_invest_modus') === 'aufstellung');
                },
                source: 'Spannen min/max je Position aus data/kosten/*.json (#33)', asOf: STAND,
                help: 'Für Kostenaufstellungen (PV-Teilanlagen, Speicher, Netzanschluss): Worst und Best setzen statt der pauschalen Abweichung der Investition die Spanne der Positionen an. Die Positionen weichen unabhängig voneinander ab (Wurzel aus der Summe der Quadrate); eigene Preise haben keine Spanne. Die pauschale Abweichung gilt weiter für alle übrigen Investitionen.'
            }]
        ));
    }

    /* ------------------------------------------------------------------ */
    /* Zahlungsreihe                                                        */
    /* ------------------------------------------------------------------ */

    function zinssatz(v) {
        if (v.wi_zinsmodell === 'wacc') {
            var ek = Number(v.wi_ek_anteil) / 100;
            return ek * Number(v.wi_ek_rendite) / 100 + (1 - ek) * Number(v.wi_fk_zins) / 100;
        }
        return Number(v.wi_zins) / 100;
    }

    /** Lineare Interpolation in Stützjahren, jenseits des letzten Stützjahres fortgeschrieben. */
    function interpol(werte, t, jahre) {
        jahre = jahre || STUETZ;
        var n = jahre.length;
        if (t <= jahre[0]) return werte[0];
        for (var i = 1; i < n; i++) {
            if (t <= jahre[i]) return werte[i - 1] + (werte[i] - werte[i - 1]) * (t - jahre[i - 1]) / (jahre[i] - jahre[i - 1]);
        }
        var s = (werte[n - 1] - werte[n - 2]) / (jahre[n - 1] - jahre[n - 2]);
        return Math.max(0, werte[n - 1] + s * (t - jahre[n - 1]));
    }

    /**
     * Zahlungsreihe einer Variante.
     * @param {object} m {
     *   T, r, jahr(t) → { vermiedenKWh, einKWh, netzbezugKWh, peakKW, erzeugungKWh, entladungKWh, zeitEUR? },
     *   zeitFaktor (Szenario Preisspread, Standard 1),
     *   ohne { netzbezugKWh, peakKW }, tarif, umlagen,
     *   energieCt, erloesCt, erloesNachCt, foerderdauer,
     *   st { energie, netz, umlagen, betrieb } (Dezimal), brutto,
     *   investEUR, betriebEURa, ersatz [{ jahr, eur }], endeEUR (Rückbau − Restwert in T),
     *   netzFaktor (Szenario, Standard 1) }
     */
    function zahlungsreihe(m) {
        var N = root.PVCNetz, C = root.ValeriCore;
        var T = Math.max(1, Math.round(m.T)), r = m.r, br = m.brutto || 1, fN = m.netzFaktor === undefined ? 1 : m.netzFaktor;
        var tarif = m.tarif;
        if (fN !== 1) tarif = { unter: { ap: tarif.unter.ap * fN, lp: tarif.unter.lp * fN }, ab: { ap: tarif.ab.ap * fN, lp: tarif.ab.lp * fN }, grenzeH: tarif.grenzeH };
        var ko = N.netzkosten(m.ohne.netzbezugKWh, m.ohne.peakKW, tarif, m.umlagen, 0);
        var I0 = (m.investEUR || 0) * br;
        var zeilen = [], flows = [-I0], disc = [-I0];
        var bw = { energie: 0, netzentgelt: 0, umlagen: 0, einspeisung: 0, betrieb: 0, ersatz: 0, ende: 0, erzeugungKWh: 0, entladungKWh: 0 };
        var cum = -I0;
        for (var t = 1; t <= T; t++) {
            var y = m.jahr(t), d = 1 / Math.pow(1 + r, t);
            var ix = function (g) { return Math.pow(1 + (g || 0), t - 1); };
            var km = N.netzkosten(y.netzbezugKWh, y.peakKW, tarif, m.umlagen, 0);
            var z = {
                jahr: t,
                vermiedenKWh: y.vermiedenKWh, einspeisungKWh: y.einKWh, netzbezugKWh: y.netzbezugKWh, hoechstleistungKW: y.peakKW,
                benutzungsdauerH: km.netzentgelt.benutzungsdauerH, tarifstufe: km.netzentgelt.stufe,
                // vermiedener Bezug zum Bezugswert + Zeitwert der Verschiebung durch den Speicher (#38)
                energie: (y.vermiedenKWh * m.energieCt / 100 + (y.zeitEUR || 0) * (m.zeitFaktor === undefined ? 1 : m.zeitFaktor)) * ix(m.st.energie) * br,
                netzentgelt: (ko.netzentgelt.summeEUR - km.netzentgelt.summeEUR) * ix(m.st.netz) * br,
                umlagen: (ko.umlagen.summeEUR - km.umlagen.summeEUR) * ix(m.st.umlagen) * br,
                einspeisung: y.einKWh * (t <= m.foerderdauer ? m.erloesCt : m.erloesNachCt * ix(m.st.energie)) / 100,
                betrieb: -(m.betriebEURa || 0) * ix(m.st.betrieb) * br,
                ersatz: 0, ende: 0
            };
            (m.ersatz || []).forEach(function (e) { if (e.jahr === t) z.ersatz -= e.eur * ix(m.st.betrieb) * br; });
            if (t === T && m.endeEUR) z.ende = -m.endeEUR * ix(m.st.betrieb) * br;
            z.cashflow = z.energie + z.netzentgelt + z.umlagen + z.einspeisung + z.betrieb + z.ersatz + z.ende;
            z.barwert = z.cashflow * d;
            cum += z.barwert;
            z.kumuliert = cum;
            ['energie', 'netzentgelt', 'umlagen', 'einspeisung', 'betrieb', 'ersatz', 'ende'].forEach(function (k) { bw[k] += z[k] * d; });
            bw.erzeugungKWh += (y.erzeugungKWh || 0) * d;
            bw.entladungKWh += (y.entladungKWh || 0) * d;
            zeilen.push(z);
            flows.push(z.cashflow); disc.push(z.barwert);
        }
        var kw = cum;
        var res = {
            T: T, r: r, investEUR: I0, zeilen: zeilen, barwerte: bw, kapitalwert: kw,
            vorteileBW: bw.energie + bw.netzentgelt + bw.umlagen + bw.einspeisung,
            investgrenzeEUR: kw + I0,                              // Investition, bei der der Kapitalwert 0 wird (inkl. USt, falls brutto)
            amortisation: C ? C.dynamicPayback(disc) : null,
            izf: C ? C.irr(flows, -0.5, 1) : null
        };
        res.investgrenzeNetzentgeltEUR = bw.netzentgelt;          // „Folienlogik“: nur der Netzentgelt-Vorteil
        res.annuitaetEUR = C ? kw * C.annuity(r, T) : null;
        return res;
    }

    /* ------------------------------------------------------------------ */
    /* Varianten aus den Simulationsergebnissen                             */
    /* ------------------------------------------------------------------ */

    /** Jahreswerte nur PV aus Bilanz und Stützjahren (Liegenschaftsmaßstab). */
    function physikPV(bil, lg) {
        var vl = bil.verlauf, f = bil.spitzeVorherKW > 0 ? lg.peakKW / bil.spitzeVorherKW : 1;
        var ev = vl.map(function (j) { return j.eigenverbrauchKWh; }), ein = vl.map(function (j) { return j.einspeisungKWh; });
        var pk = vl.map(function (j) { return j.spitzeNachherKW * f; }), erz = vl.map(function (j) { return j.erzeugungKWh; });
        var jahre = vl.map(function (j) { return j.jahr; });
        return function (t, sk) {
            sk = sk || {};
            var v0 = interpol(ev, t, jahre) * (sk.ev || 1);
            return { vermiedenKWh: v0, einKWh: interpol(ein, t, jahre) * (sk.ein || 1), netzbezugKWh: Math.max(0, lg.verbrauchKWh - v0),
                peakKW: interpol(pk, t, jahre) * (sk.peak || 1), erzeugungKWh: interpol(erz, t, jahre) * (sk.erz || 1), entladungKWh: 0 };
        };
    }

    /**
     * Jahreswerte PV + Speicher aus den Stützjahren der Speichersimulation. Der Zeitwert
     * (Verschiebung gegenüber „nur PV“ zum Stundenwert, #38) wird mit interpoliert.
     */
    function physikSpeicher(sp, lg, pvPhys) {
        var vl = sp.verlauf, V = sp.sim.verbrauchKWh, jahre = vl.map(function (j) { return j.jahr; });
        var verm = vl.map(function (j) { return V - j.netzbezugKWh; }), ein = vl.map(function (j) { return j.einspeisungKWh; });
        var zeit = vl.map(function (j) { return j.zeitEUR || 0; });
        var pk = vl.map(function (j) { return j.spitzeNachherKW; }), erz = vl.map(function (j) { return j.erzeugungKWh; });
        var ent = sp.sim.entladungKWh;
        return function (t, sk) {
            sk = sk || {};
            var v0 = interpol(verm, t, jahre) * (sk.ev || 1);
            var peak = interpol(pk, t, jahre) * (sk.peak || 1);
            if (sk.peakAusfall && pvPhys) peak = pvPhys(t, sk).peakKW;            // Worst Case: Peak Shaving verfehlt
            return { vermiedenKWh: v0, einKWh: interpol(ein, t, jahre) * (sk.ein || 1), netzbezugKWh: Math.max(0, lg.verbrauchKWh - v0),
                peakKW: peak, erzeugungKWh: interpol(erz, t, jahre) * (sk.erz || 1), entladungKWh: ent, zeitEUR: t <= jahre[jahre.length - 1] ? interpol(zeit, t, jahre) : zeit[zeit.length - 1] };
        };
    }

    /** Volleinspeisung: gesamte Erzeugung (bis zur Einspeisegrenze) verkauft. */
    function physikVoll(bil, lg, vollEinKWh) {
        var vl = bil.verlauf, erz = vl.map(function (j) { return j.erzeugungKWh; }), jahre = vl.map(function (j) { return j.jahr; });
        var e1 = erz[0] || 1;
        return function (t, sk) {
            sk = sk || {};
            var e = interpol(erz, t, jahre);
            return { vermiedenKWh: 0, einKWh: vollEinKWh * e / e1 * (sk.ein || 1), netzbezugKWh: lg.verbrauchKWh, peakKW: lg.peakKW, erzeugungKWh: e * (sk.erz || 1), entladungKWh: 0 };
        };
    }

    function investitionEine(a) {
        var PV = root.PVCPV;
        if (PV && PV.investition) return PV.investition(a);
        return a.investModus === 'gesamt' ? a.investGesamt : a.investEURkWp * a.kWp;
    }
    function investitionPV(anlagen) {
        return anlagen.reduce(function (s, a) { return s + investitionEine(a); }, 0);
    }
    function betriebPV(anlagen) { return anlagen.reduce(function (s, a) { return s + a.betriebEURkWpa * a.kWp; }, 0); }

    /** Ersatz des Speichers nach der Lebensdauer, Restwert des letzten Speichers am Ende. */
    function speicherErsatz(kosten, T) {
        var L = Math.max(1, Math.round(kosten.lebensdauerA)), out = [], rest = 0;
        for (var j = L; j < T; j += L) out.push({ jahr: j, eur: kosten.ersatzEUR });
        var letzter = out.length ? out[out.length - 1].jahr : 0, wert = out.length ? kosten.ersatzEUR : kosten.investEUR;
        var uebrig = letzter + L - T;
        if (uebrig > 0) rest = wert * uebrig / L;
        return { ersatz: out, restwertEUR: rest };
    }

    /**
     * Grundmodell einer Variante (Likely) aus Parametern und Bewertung Jahr 1.
     * @param {object} a { v, phys, ohne, tarif, umlagen, bew (PVCPreise.bewertung), energieCt? (Bezugswert, sonst bew.energieWertCt),
     *                     investPV, betriebPV, kWp, speicher (kosten|null),
     *                     anlagen? (Teilanlagen: Wechselrichter-Ersatz je Kostenaufstellung, #33),
     *                     investNetz? (Netzanschluss MS, #33), investNachweise? (Nachweise und Einrichtungen, #34),
     *                     kostenSpanne? (PVCKosten.kostenSpanne) }
     */
    function modell(a) {
        var v = a.v, T = Math.round(Number(v.wi_laufzeit)) || 25;
        var ersatz = [], ende = Number(v.wi_rueckbau) * a.kWp, rwWr = 0;
        var K = root.PVCKosten;
        if (a.anlagen && K) {
            var wr = K.wrErsatz(a.anlagen, v, T, investitionEine);
            ersatz = wr.ersatz; rwWr = wr.restwertEUR; ende -= rwWr;
        } else {
            var wrJ = Math.round(Number(v.wi_wr_jahr));
            if (wrJ > 0 && wrJ < T && Number(v.wi_wr_ersatz) > 0) ersatz.push({ jahr: wrJ, eur: a.investPV * Number(v.wi_wr_ersatz) / 100, art: 'wr' });
        }
        var investNetz = a.investNetz || 0, investNw = a.investNachweise || 0;
        var invest = a.investPV + investNetz + investNw, betrieb = a.betriebPV, rwSp = 0;
        if (a.speicher) {
            var se = speicherErsatz(a.speicher, T);
            invest += a.speicher.investEUR; betrieb += a.speicher.betriebEURa;
            ersatz = ersatz.concat(se.ersatz.map(function (e) { return { jahr: e.jahr, eur: e.eur, art: 'speicher' }; }));
            ende -= se.restwertEUR; rwSp = se.restwertEUR;
        }
        return {
            T: T, r: zinssatz(v), jahr: a.phys, ohne: a.ohne, tarif: a.tarif, umlagen: a.umlagen,
            energieCt: a.energieCt !== undefined ? a.energieCt : a.bew.energieWertCt, erloesCt: a.bew.erloesCt, erloesNachCt: a.bew.erloesNachFoerderungCt,
            foerderdauer: v.pr_verguetung === 'marktpraemie' ? Number(v.pr_foerderdauer) : 0,
            st: { energie: Number(v.pr_st_energie) / 100, netz: Number(v.pr_st_netz) / 100, umlagen: Number(v.pr_st_umlagen) / 100, betrieb: Number(v.pr_st_betrieb) / 100 },
            brutto: root.PVCPreise ? root.PVCPreise.bruttoFaktor(v) : 1,
            investEUR: invest, investPVEUR: a.investPV, betriebEURa: betrieb, ersatz: ersatz, endeEUR: ende, kWp: a.kWp,
            investSpEUR: a.speicher ? a.speicher.investEUR : 0, betriebSpEURa: a.speicher ? a.speicher.betriebEURa : 0, restwertSpEUR: rwSp,
            investNetzEUR: investNetz, investNachweiseEUR: investNw, restwertWrEUR: rwWr, kostenSpanne: a.kostenSpanne || null,
            kostenPos: a.anlagen && K ? K.grossePositionen(a.anlagen, 3) : []
        };
    }

    /** Szenario auf ein Grundmodell anwenden ('likely' | 'worst' | 'best'). */
    function szenario(m, v, name, skalen) {
        if (name === 'likely') return m;
        var k = name === 'worst' ? '_w' : '_b', g = function (id) { return Number(v['wi_sz_' + id + k]) || 0; };
        var dSt = g('steig') / 100, fE = 1 + g('energie') / 100, fS = 1 + g('spread') / 100;
        var sk = (m.skalen && m.skalen[name]) || (skalen && skalen[name]) || {};
        var fl = (m.flaeche && m.flaeche[name]) || {};                              // Spanne der Flächenschätzung (#35)
        var basisJahr = m.jahr;
        var inv = m.investEUR + (fl.dInvest || 0), bet = m.betriebEURa + (fl.dBetrieb || 0);
        // Kostenaufstellungen (#33): deren Spanne statt der pauschalen Abweichung
        var ks = v.wi_sz_kosten !== false ? m.kostenSpanne : null;
        var invSz = ks ? (inv - ks.typ) * (1 + g('invest') / 100) + ks[name] : inv * (1 + g('invest') / 100);
        return Object.assign({}, m, {
            r: m.r + g('zins') / 100,
            energieCt: m.energieCt * fE, erloesNachCt: m.erloesNachCt * fE,
            zeitFaktor: (m.zeitFaktor === undefined ? 1 : m.zeitFaktor) * fS,
            st: { energie: m.st.energie + dSt, netz: m.st.netz + dSt, umlagen: m.st.umlagen + dSt, betrieb: m.st.betrieb - dSt },
            investEUR: invSz,
            betriebEURa: bet * (1 + g('betrieb') / 100),
            ersatz: m.ersatz.map(function (e) { return { jahr: e.jahr, eur: e.eur * (1 + g('invest') / 100) * (e.art === 'wr' && fl.investPV ? fl.investPV / m.investPVEUR : 1), art: e.art }; }),
            investPVEUR: fl.investPV !== undefined ? fl.investPV : m.investPVEUR, kWp: fl.kWp !== undefined ? fl.kWp : m.kWp, endeEUR: m.endeEUR + (fl.ende || 0),
            netzFaktor: 1 + g('netz') / 100,
            jahr: function (t) { return basisJahr(t, sk); }
        });
    }

    /**
     * Skalen für einen um den Faktor f veränderten PV-Ertrag: Bilanz Jahr 1 mit
     * skalierter Erzeugung neu gerechnet, Verhältnis zu den Basiswerten
     * (Eigenverbrauch, Einspeisung, Spitze). Für Szenarien und Sensitivität.
     */
    function ertragSkala(res, v, f) {
        if (Math.abs(f - 1) < 1e-9) return {};
        var M = root.PVCMath, prof = res.lastprofil;
        var grenze = M.einspeisegrenzeKW(v, res.erzeugung.kWp);
        var pvF = res.erzeugung.stunden.map(function (x) { return x * f; });
        var b = M.energiebilanz(prof.werte, prof.schrittH, pvF, grenze);
        var b0 = res.bilanz;
        return {
            ev: b0.eigenverbrauchKWh > 0 ? b.eigenverbrauchKWh / b0.eigenverbrauchKWh : 1,
            ein: b0.einspeisungKWh > 0 ? b.einspeisungKWh / b0.einspeisungKWh : 1,
            peak: b0.spitzeNachherKW > 0 ? b.spitzeNachherKW / b0.spitzeNachherKW : 1,
            erz: f
        };
    }

    /**
     * Spanne der Flächenschätzung (#35) für Worst/Best: Leistung der Teilanlagen im
     * Flächenmodus auf min bzw. max, Investition und Betrieb je kWp mitgeführt.
     * @returns {null|{worst:{kWp,faktor,dInvest,dBetrieb,ende,investPV}, best:{…}}}
     */
    function flaechenSpanne(anlagen, v) {
        var PV = root.PVCPV;
        if (!PV || !PV.flaechenSpanne || v.wi_sz_flaeche === false) return null;
        var fl = anlagen.filter(function (a) { return a.leistungModus === 'flaeche'; });
        if (!fl.length) return null;
        var kWp0 = anlagen.reduce(function (t, a) { return t + a.kWp; }, 0), inv0 = investitionPV(anlagen);
        var out = {};
        [['worst', 'min'], ['best', 'max']].forEach(function (p) {
            var d = { kWp: 0, dInvest: 0, dBetrieb: 0 };
            anlagen.forEach(function (a) {
                var sp = a.leistungModus === 'flaeche' && PV.flaechenSpanne(a);
                var k = sp ? sp[p[1]] : a.kWp, dk = k - a.kWp;
                d.kWp += k;
                if (a.investModus !== 'gesamt' && dk) d.dInvest += investitionEine(Object.assign({}, a, { kWp: k })) - investitionEine(a);
                d.dBetrieb += dk * a.betriebEURkWpa;
            });
            d.faktor = kWp0 > 0 ? d.kWp / kWp0 : 1;
            d.ende = Number(v.wi_rueckbau) * (d.kWp - kWp0);
            d.investPV = inv0 + d.dInvest;
            out[p[0]] = d;
        });
        return out;
    }

    /**
     * Wirtschaftlichkeit aller Varianten mit Szenarien.
     * @param {object} res Ergebnis von PVCMath.computeAll (bilanz, preise, netz, speicher, erzeugung, lastprofil)
     * @param {object} v   Parameterwerte
     * @param {Array}  anlagen  aktive Teilanlagen
     */
    function auswertung(res, v, anlagen, opt) {
        opt = opt || {};
        if (!res.bilanz || !res.netz || !res.preise || !res.erzeugung) return null;
        var M = root.PVCMath, PV = root.PVCPV, Pr = root.PVCPreise;
        var lg = res.liegenschaft, prof = res.lastprofil;
        var akt = (anlagen || []).filter(function (a) { return a.aktiv; });
        var ohne = { netzbezugKWh: lg.verbrauchKWh, peakKW: lg.peakKW };
        var basis = { v: v, ohne: ohne, tarif: res.netz.tarif, umlagen: res.netz.umlagen };
        var kWp = res.erzeugung.kWp, invPV = investitionPV(akt), betPV = betriebPV(akt);
        // Kostenaufstellung (#33): Netzanschluss je Liegenschaft, Spannen je Variante
        var Ko = root.PVCKosten;
        var netz = Ko ? Ko.netzanschluss(akt, v) : null;
        var investNetz = netz && netz.noetig ? netz.summe : 0;
        // Nachweise und Einrichtungen aus der Einordnung (#34): ohne Speicher für PV/Volleinspeisung, mit Speicher für die Speichervarianten
        var nwPV = Ko && Ko.nachweise ? Ko.nachweise(akt, Object.assign({}, v, { sp_aktiv: false })) : null;
        var nwSp = Ko && Ko.nachweise && v.sp_aktiv ? Ko.nachweise(akt, v) : null;
        function nwSumme(nw) { return nw && nw.noetig ? nw.summe : 0; }
        var spAuf = res.speicher && res.speicher.kosten ? res.speicher.kosten.aufstellung : null;
        function spanneFuer(anl, mitNetz, mitSp) {
            var nw = mitNetz ? (mitSp ? nwSp : nwPV) : null;
            return Ko ? Ko.kostenSpanne(anl, { netz: mitNetz && netz && netz.noetig ? netz.aufstellung : null, speicher: mitSp ? spAuf : null,
                nachweise: nw && nw.noetig ? nw.aufstellung : null }) : null;
        }
        var grenze = M.einspeisegrenzeKW(v, kWp);

        // Ertrags-Szenarien: Bilanz Jahr 1 mit skalierter Erzeugung neu rechnen → Verhältnisse
        var flGesamt = flaechenSpanne(akt, v);
        function skalenFuer(fl) {
            var sk = {};
            ['worst', 'best'].forEach(function (n) {
                sk[n] = ertragSkala(res, v, (1 + (Number(v['wi_sz_ertrag' + (n === 'worst' ? '_w' : '_b')]) || 0) / 100) * (fl ? fl[n].faktor : 1));
            });
            if (res.speicher && res.speicher.peakRisiko) sk.worst = Object.assign({}, sk.worst, { peakAusfall: true });
            return sk;
        }
        var skalen = skalenFuer(flGesamt);

        function rechne(id, titel, m, extra) {
            if (m.flaeche === undefined) m.flaeche = flGesamt;
            if (m.flaeche === flGesamt) m.skalen = skalen; else m.skalen = skalenFuer(m.flaeche);
            var sc = {};
            ['likely', 'worst', 'best'].forEach(function (n) { sc[n] = zahlungsreihe(szenario(m, v, n, skalen)); });
            var L = sc.likely;
            var out = Object.assign({ id: id, titel: titel, modell: m, szenarien: sc, kWp: m.kWp }, extra || {});
            // Investgrenze PV: bei gegebenem Speicher und Netzanschluss (deren Investition bleibt fest)
            var spInv = m.investEUR - m.investPVEUR;
            out.investgrenzePVEUR = (L.investgrenzeEUR / m.brutto) - spInv;          // netto
            out.investgrenzeJeKWp = m.kWp > 0 ? out.investgrenzePVEUR / m.kWp : null;
            out.investgrenzeJe100kWp = out.investgrenzeJeKWp !== null ? out.investgrenzeJeKWp * 100 : null;
            out.nurNetzentgeltJe100kWp = m.kWp > 0 ? L.investgrenzeNetzentgeltEUR / m.brutto / m.kWp * 100 : null;
            out.kostenBW = m.investEUR * m.brutto - L.barwerte.betrieb - L.barwerte.ersatz - L.barwerte.ende;   // Barwert aller Kosten
            out.lcoeCt = !extra || extra.art !== 'speicher' ? (L.barwerte.erzeugungKWh > 0 ? out.kostenBW / L.barwerte.erzeugungKWh * 100 : null) : null;
            return out;
        }

        var varianten = [];
        // je Teilanlage einzeln (nur bei mehreren)
        if (akt.length > 1 && opt.teilanlagen !== false) {
            akt.forEach(function (a) {
                var cacheK = opt.cache ? JSON.stringify([a, v.erz_standortfaktor, prof.schrittH, prof.werte.length, grenze, opt.profKey]) : null;
                var phys = null, bew = null;
                if (opt.cache && opt.cache.wiTeil && opt.cache.wiTeil[cacheK]) { phys = opt.cache.wiTeil[cacheK].phys; bew = opt.cache.wiTeil[cacheK].bew; }
                if (!phys) {
                    var sf = Number(v.erz_standortfaktor) || 1, lgA = M.einspeisegrenzeKW(v, a.kWp);
                    var verlauf = STUETZ.map(function (j) {
                        var e = PV.erzeugung([a], { standortfaktor: sf, betriebsjahr: j });
                        var b = M.energiebilanz(prof.werte, prof.schrittH, e.stunden, lgA, { reihen: j === 1 });
                        if (j === 1) bew = Pr.bewertung({ v: v, last: prof.werte, netzbezug: b.netzbezugReihe, einspeisung: b.einspeisungReihe, schrittH: prof.schrittH, pvStunden: e.stunden });
                        return { jahr: j, eigenverbrauchKWh: b.eigenverbrauchKWh, einspeisungKWh: b.einspeisungKWh, spitzeNachherKW: b.spitzeNachherKW, erzeugungKWh: b.erzeugungKWh, spitzeVorher: b.spitzeVorherKW };
                    });
                    phys = physikPV({ verlauf: verlauf, spitzeVorherKW: verlauf[0].spitzeVorher }, lg);
                    if (opt.cache) { opt.cache.wiTeil = opt.cache.wiTeil || {}; opt.cache.wiTeil[cacheK] = { phys: phys, bew: bew }; }
                }
                var mT = modell(Object.assign({}, basis, {
                    phys: phys, bew: bew, investPV: investitionPV([a]), betriebPV: betriebPV([a]), kWp: a.kWp, speicher: null,
                    anlagen: [a], kostenSpanne: spanneFuer([a], false, false)
                }));
                mT.flaeche = flaechenSpanne([a], v) || false;
                varianten.push(rechne('teil-' + a.id, a.name + ' (' + Math.round(a.kWp) + ' kWp)', mT, { art: 'teil' }));
            });
        }
        var physA = physikPV(res.bilanz, lg);
        varianten.push(rechne('pv', akt.length > 1 ? 'Alle Teilanlagen' : 'PV', modell(Object.assign({}, basis, {
            phys: physA, bew: res.preise.pv, investPV: invPV, betriebPV: betPV, kWp: kWp, speicher: null,
            anlagen: akt, investNetz: investNetz, investNachweise: nwSumme(nwPV), kostenSpanne: spanneFuer(akt, true, false)
        })), { art: 'pv' }));
        varianten.push(rechne('voll', (akt.length > 1 ? 'Alle Teilanlagen' : 'PV') + ' – Volleinspeisung', modell(Object.assign({}, basis, {
            phys: physikVoll(res.bilanz, lg, res.preise.voll.einspeisungKWh), bew: res.preise.voll, investPV: invPV, betriebPV: betPV, kWp: kWp, speicher: null,
            anlagen: akt, investNetz: investNetz, investNachweise: nwSumme(nwPV), kostenSpanne: spanneFuer(akt, true, false)
        })), { art: 'voll' }));
        if (res.speicher && res.preise.speicher && res.speicher.verlauf) {
            // Bezugswert des Eigenverbrauchs; die Verschiebung durch den Speicher kommt als Zeitwert je Stützjahr dazu (#38)
            var refCt = res.speicher.basis ? res.speicher.basis.refCt : res.preise.speicher.energieWertCt;
            var pvName = akt.length > 1 ? 'Alle Teilanlagen' : 'PV', op = res.speicher.ohnePreis;
            if (op && op.verlauf) {
                varianten.push(rechne('speicher-ev', pvName + ' + Speicher (Eigenverbrauch)', modell(Object.assign({}, basis, {
                    phys: physikSpeicher(op, lg, physA), bew: res.preise.speicher, energieCt: refCt, investPV: invPV, betriebPV: betPV, kWp: kWp, speicher: res.speicher.kosten,
                    anlagen: akt, investNetz: investNetz, investNachweise: nwSumme(nwSp), kostenSpanne: spanneFuer(akt, true, true)
                })), { art: 'speicher' }));
            }
            varianten.push(rechne('speicher', pvName + ' + Speicher' + (op ? ' (Preisoptimierung)' : ''), modell(Object.assign({}, basis, {
                phys: physikSpeicher(res.speicher, lg, physA), bew: res.preise.speicher, energieCt: refCt, investPV: invPV, betriebPV: betPV, kWp: kWp, speicher: res.speicher.kosten,
                anlagen: akt, investNetz: investNetz, investNachweise: nwSumme(nwSp), kostenSpanne: spanneFuer(akt, true, true)
            })), { art: 'speicher' }));
        }
        var haupt = v.pr_einspeise_art === 'voll' ? 'voll' : res.speicher ? 'speicher' : 'pv';
        var h = varianten.filter(function (x) { return x.id === haupt; })[0];
        var out = { varianten: varianten, haupt: h, zins: zinssatz(v), laufzeit: h.modell.T, brutto: h.modell.brutto, skalen: skalen, flaechenSpanne: flGesamt, netzanschluss: netz, nachweise: { pv: nwPV, speicher: nwSp } };
        // Mehrwert des Speichers gegenüber nur PV
        var vp = varianten.filter(function (x) { return x.id === 'pv'; })[0], vs = varianten.filter(function (x) { return x.id === 'speicher'; })[0];
        if (vp && vs) {
            out.speicherMehrwert = { kapitalwertEUR: vs.szenarien.likely.kapitalwert - vp.szenarien.likely.kapitalwert, investEUR: vs.modell.investEUR - vp.modell.investEUR };
            // Stromgestehungskosten: PV wie „nur PV“, Speicher aus den Mehrkosten je entladener kWh (LCOS)
            vs.lcoeCt = vp.lcoeCt;
            var ent = vs.szenarien.likely.barwerte.entladungKWh;
            vs.lcosCt = ent > 0 ? (vs.kostenBW - vp.kostenBW) / ent * 100 : null;
            var ve = varianten.filter(function (x) { return x.id === 'speicher-ev'; })[0];
            if (ve) {
                ve.lcoeCt = vp.lcoeCt;
                var entE = ve.szenarien.likely.barwerte.entladungKWh;
                ve.lcosCt = entE > 0 ? (ve.kostenBW - vp.kostenBW) / entE * 100 : null;
                // Mehrwert der Preisoptimierung gegenüber dem gleichen Speicher im Eigenverbrauch
                out.preisMehrwert = {
                    kapitalwertEUR: vs.szenarien.likely.kapitalwert - ve.szenarien.likely.kapitalwert,
                    worstEUR: vs.szenarien.worst.kapitalwert - ve.szenarien.worst.kapitalwert,
                    bestEUR: vs.szenarien.best.kapitalwert - ve.szenarien.best.kapitalwert
                };
            }
        }
        return out;
    }

    var api = {
        STAND: STAND,
        STUETZ: STUETZ,
        zinssatz: zinssatz,
        interpol: interpol,
        zahlungsreihe: zahlungsreihe,
        modell: modell,
        szenario: szenario,
        ertragSkala: ertragSkala,
        flaechenSpanne: flaechenSpanne,
        speicherErsatz: speicherErsatz,
        physikPV: physikPV,
        auswertung: auswertung
    };
    root.PVCWirtschaft = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
