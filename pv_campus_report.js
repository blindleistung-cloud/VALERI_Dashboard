/*
 * pv_campus_report.js – Report und Exporte des PV-Campus Analysators (#21):
 * Textbausteine für die Gliederung nach WU § 7 BHO (Ausgangslage,
 * Zusammenfassung, Risiken, Empfehlung, Grenzen des Modells) sowie
 * CSV-Exporte (Zahlungsreihe, Zeitreihen).
 *
 * Reine Funktionen ohne DOM-Zugriff. Globales Objekt `PVCReport`.
 * Texte sind Klartext; die Oberfläche maskiert sie vor der Ausgabe.
 */
(function (root) {
    'use strict';

    /* ------------------------------------------------------------------ */
    /* Zahlenformate                                                        */
    /* ------------------------------------------------------------------ */

    function nf(x, d) {
        if (x === null || x === undefined || !isFinite(x)) return '–';
        d = d || 0;
        return Number(x).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
    }
    function eur(x) { return nf(x, 0) + ' €'; }
    function mwh(x) { return nf(x / 1000, 0) + ' MWh'; }

    /** Zahl für CSV (Excel, de-DE): Dezimalkomma, keine Tausenderpunkte. */
    function csvZahl(x, d) {
        if (x === null || x === undefined || !isFinite(x)) return '';
        var s = (d === undefined ? Math.round(x * 100) / 100 : Number(x).toFixed(d)).toString();
        return s.replace('.', ',');
    }
    function csvText(t) {
        t = t === null || t === undefined ? '' : String(t);
        return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    }
    function csvZeile(werte) { return werte.map(function (w) { return typeof w === 'number' ? csvZahl(w) : csvText(w); }).join(';'); }

    /* ------------------------------------------------------------------ */
    /* CSV: Zahlungsreihe                                                   */
    /* ------------------------------------------------------------------ */

    var REIHE_SPALTEN = [
        ['jahr', 'Jahr'], ['vermiedenKWh', 'Vermiedener Bezug [kWh]'], ['einspeisungKWh', 'Einspeisung [kWh]'], ['netzbezugKWh', 'Netzbezug [kWh]'],
        ['hoechstleistungKW', 'Jahreshöchstleistung [kW]'], ['benutzungsdauerH', 'Benutzungsdauer [h]'], ['tarifstufe', 'Tarifstufe (unter/ab 2.500 h)'],
        ['energie', 'Energie [€]'], ['netzentgelt', 'Netzentgelt [€]'], ['umlagen', 'Steuern und Umlagen [€]'], ['einspeisung', 'Einspeiseerlös [€]'],
        ['betrieb', 'Betrieb [€]'], ['ersatz', 'Ersatz [€]'], ['ende', 'Rückbau/Restwert [€]'], ['cashflow', 'Zahlung [€]'], ['barwert', 'Barwert [€]'], ['kumuliert', 'Kapitalwert kumuliert [€]']
    ];

    /**
     * Zahlungsreihe der Hauptvariante (alle drei Szenarien) und Variantenvergleich.
     * @param {object} w   Ergebnis von PVCWirtschaft.auswertung
     * @param {object} meta { titel, datum }
     */
    function csvZahlungsreihe(w, meta) {
        meta = meta || {};
        var h = w.haupt, z = [];
        z.push(csvZeile(['VALERI PV-Campus Analysator – Zahlungsreihe']));
        z.push(csvZeile(['Liegenschaft', meta.titel || '']));
        z.push(csvZeile(['Erstellt', meta.datum || '']));
        z.push(csvZeile(['Hauptvariante', h.titel]));
        z.push(csvZeile(['Zinssatz [%/a]', w.zins * 100]));
        z.push(csvZeile(['Betrachtungszeitraum [a]', h.modell.T]));
        z.push(csvZeile(['Umsatzsteuer', h.modell.brutto > 1 ? 'brutto (ohne Vorsteuerabzug)' : 'netto']));
        z.push('');
        z.push(csvZeile(['Kennzahl', 'Worst', 'Likely', 'Best']));
        var sc = h.szenarien, n = ['worst', 'likely', 'best'];
        z.push(csvZeile(['Kapitalwert [€]'].concat(n.map(function (k) { return sc[k].kapitalwert; }))));
        z.push(csvZeile(['Investition [€]'].concat(n.map(function (k) { return sc[k].investEUR; }))));
        z.push(csvZeile(['Investgrenze gesamt [€]'].concat(n.map(function (k) { return sc[k].investgrenzeEUR; }))));
        z.push(csvZeile(['Dynamische Amortisation [a]'].concat(n.map(function (k) { return sc[k].amortisation === null ? '' : sc[k].amortisation; }))));
        z.push(csvZeile(['Interner Zinsfuß [%]'].concat(n.map(function (k) { return sc[k].izf === null ? '' : sc[k].izf * 100; }))));
        z.push(csvZeile(['Zinssatz [%/a]'].concat(n.map(function (k) { return sc[k].r * 100; }))));
        n.forEach(function (k) {
            var s = sc[k];
            z.push('');
            z.push(csvZeile(['Zahlungsreihe Szenario ' + k.charAt(0).toUpperCase() + k.slice(1)]));
            z.push(csvZeile(REIHE_SPALTEN.map(function (c) { return c[1]; })));
            z.push(csvZeile([0, '', '', '', '', '', '', '', '', '', '', '', '', '', -s.investEUR, -s.investEUR, -s.investEUR]));
            s.zeilen.forEach(function (r) { z.push(csvZeile(REIHE_SPALTEN.map(function (c) { return r[c[0]]; }))); });
        });
        z.push('');
        z.push(csvZeile(['Variantenvergleich (Likely)']));
        z.push(csvZeile(['Variante', 'PV-Leistung [kWp]', 'Investition [€]', 'Kapitalwert Worst [€]', 'Kapitalwert Likely [€]', 'Kapitalwert Best [€]',
            'Investgrenze PV je kWp [€/kWp]', 'Nur Netzentgelt-Vorteil je 100 kWp [€]', 'Stromgestehungskosten PV [ct/kWh]', 'Speichergestehungskosten [ct/kWh]']));
        w.varianten.forEach(function (x) {
            z.push(csvZeile([x.titel + (x === h ? ' (Hauptvariante)' : ''), x.kWp, x.modell.investEUR * x.modell.brutto, x.szenarien.worst.kapitalwert, x.szenarien.likely.kapitalwert,
                x.szenarien.best.kapitalwert, x.investgrenzeJeKWp, x.nurNetzentgeltJe100kWp, x.lcoeCt === null || x.lcoeCt === undefined ? '' : x.lcoeCt, x.lcosCt ? x.lcosCt : '']));
        });
        return '﻿' + z.join('\r\n') + '\r\n';
    }

    /* ------------------------------------------------------------------ */
    /* CSV: Zeitreihen Jahr 1                                               */
    /* ------------------------------------------------------------------ */

    var MONATSTAGE = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

    /** Zeitstempel „TT.MM. HH:MM“ (MEZ ohne Sommerzeit) für Schritt i. */
    function zeitstempel(i, schrittH) {
        var min = Math.round(i * schrittH * 60), tag = Math.floor(min / 1440), m = 0;
        while (m < 11 && tag >= MONATSTAGE[m]) { tag -= MONATSTAGE[m]; m++; }
        var hh = Math.floor((min % 1440) / 60), mm = min % 60;
        var p = function (x) { return (x < 10 ? '0' : '') + x; };
        return p(tag + 1) + '.' + p(m + 1) + '. ' + p(hh) + ':' + p(mm);
    }

    /**
     * Zeitreihen des ersten Betriebsjahres in der Auflösung des Lastprofils:
     * Last, PV, Netzbezug und Einspeisung ohne/mit Speicher, Ladezustand,
     * Börsenpreis. Leistungen als Mittelwert des Intervalls in kW.
     */
    function csvZeitreihen(res) {
        var prof = res.lastprofil, dt = prof.schrittH, n = prof.werte.length, sph = Math.round(1 / dt);
        var pv = res.erzeugung ? res.erzeugung.stunden : null, b = res.bilanz, sp = res.speicher && res.speicher.sim;
        var spot = res.preise && res.preise.pv && res.preise.pv.spot && res.preise.pv.spot.werte;
        var kopf = ['Zeit (MEZ, Beginn)', 'Last [kW]'];
        if (pv) kopf.push('PV-Erzeugung [kW]');
        if (b && b.netzbezugReihe) kopf.push('Netzbezug mit PV [kW]', 'Einspeisung mit PV [kW]');
        if (sp && sp.netzbezugReihe) kopf.push('Netzbezug mit PV + Speicher [kW]', 'Einspeisung mit PV + Speicher [kW]');
        if (sp && sp.socReihe) kopf.push('Ladezustand Speicher [%]');
        if (spot) kopf.push('Börsenpreis Day-Ahead [ct/kWh]');
        var z = [csvZeile(['VALERI PV-Campus Analysator – Zeitreihen Betriebsjahr 1 (Auflösung ' + nf(dt * 60) + ' min, Energie je Intervall = Leistung × ' + nf(dt, 2) + ' h)']), csvZeile(kopf)];
        for (var i = 0; i < n; i++) {
            var h = Math.floor(i / sph), r = [zeitstempel(i, dt), csvZahl(prof.werte[i], 2)];
            if (pv) r.push(csvZahl(pv[h] || 0, 2));
            if (b && b.netzbezugReihe) r.push(csvZahl(b.netzbezugReihe[i], 2), csvZahl(b.einspeisungReihe[i], 2));
            if (sp && sp.netzbezugReihe) r.push(csvZahl(sp.netzbezugReihe[i], 2), csvZahl(sp.einspeisungReihe[i], 2));
            if (sp && sp.socReihe) r.push(csvZahl(sp.socReihe[i] * 100, 1));
            if (spot) r.push(csvZahl(spot[h], 3));
            z.push(r.join(';'));
        }
        return '﻿' + z.join('\r\n') + '\r\n';
    }

    /* ------------------------------------------------------------------ */
    /* Textbausteine                                                        */
    /* ------------------------------------------------------------------ */

    var REGELZONEN = { '50hertz': '50Hertz', amprion: 'Amprion', tennet: 'TenneT', transnetbw: 'TransnetBW' };
    function regelzone(v) { return REGELZONEN[v.netz_regelzone] || v.netz_regelzone || '–'; }

    /**
     * Textbausteine für den Report.
     * @param {object} res  Ergebnis von computeAll
     * @param {object} v    Parameterwerte
     * @param {Array}  anlagen
     * @param {object} [beispiel] Kennzeichnung eines Beispielprojekts (#28)
     * @returns {{ ausgangslage, varianten, zusammenfassung, risiken: string[], empfehlung: string[], grenzen: string[] }}
     */
    function texte(res, v, anlagen, beispiel) {
        var out = { ausgangslage: '', varianten: '', zusammenfassung: '', risiken: [], empfehlung: [], grenzen: [] };
        if (!res || !res.liegenschaft) return out;
        var lg = res.liegenschaft, w = res.wirtschaft, se = res.sensitivitaet, akt = (anlagen || []).filter(function (a) { return a.aktiv; });
        var name = v.lg_name ? '„' + v.lg_name + '“' : 'Die Liegenschaft';
        var lastgang = res.lastprofil && res.lastprofil.quelle === 'lastgang';
        var kuenftig = lastgang && res.lastprofil.herkunft === 'sb' ? (res.lastprofil.sb || {}) : null;
        var durchschnitt = !v.netz_vnb_werte;

        out.ausgangslage = name + (kuenftig ? ' bezieht im Bezugsjahr ' + kuenftig.bezugsjahr + ' voraussichtlich ' : ' bezieht heute ') + mwh(lg.verbrauchKWh) + ' im Jahr bei einer Jahreshöchstleistung von ' + nf(lg.peakKW) + ' kW über einen eigenen Mittelspannungsanschluss ' +
            '(Benutzungsdauer ' + nf(lg.benutzungsdauerH) + ' h, ' + (lg.benutzungsdauerH >= 2500 ? 'Tarif ab' : 'Tarif unter') + ' 2.500 h). ' +
            'Grundlage ist ' + (beispiel ? 'ein synthetischer ¼-h-Lastgang (Beispielprojekt, fiktive Liegenschaft)' : kuenftig ? 'der künftige Lastgang aus „Zukünftiger Strombedarf“ (Bezugsjahr ' + kuenftig.bezugsjahr + ', Szenario ' + (kuenftig.szenarioLabel || kuenftig.szenario) + ', übergeben am ' + String(kuenftig.uebergebenAm || '').slice(0, 10).split('-').reverse().join('.') + ')' : lastgang ? 'der gemessene Lastgang' : 'ein synthetisches Lastprofil') + '; die Netzentgelte stammen ' +
            (durchschnitt ? 'aus regionalen Durchschnittswerten der Regelzone ' + regelzone(v) : 'aus dem Preisblatt des Verteilnetzbetreibers' + (v.netz_vnb ? ' ' + v.netz_vnb : '')) + '.';

        if (kuenftig) out.risiken.push('Der Lastgang ist eine Prognose aus „Zukünftiger Strombedarf“ (Basislast plus neue Verbraucher) – Annahmen zu Wärmepumpen, E-Mobilität und Neubauten bestimmen Eigenverbrauch und Netzspitze.' + (res.lastprofil.veraltet ? ' Er ist veraltet, weil sich die PV-Teilanlagen seit der Übergabe geändert haben.' : ''));
        if (res.erzeugung && akt.length) {
            out.varianten = 'Untersucht werden ' + nf(akt.length) + ' PV-Teilanlage' + (akt.length > 1 ? 'n' : '') + ' mit zusammen ' + nf(res.erzeugung.kWp) + ' kWp (' +
                nf(res.erzeugung.spezKWhkWp) + ' kWh/kWp im ersten Jahr)' + (res.speicher ? ' sowie ein Batteriespeicher mit ' + nf(res.speicher.sim.kapazitaetKWh) + ' kWh' : '') +
                '. Verglichen werden die Varianten ' + (w ? w.varianten.map(function (x) { return '„' + x.titel + '“'; }).join(', ') : '–') + '; Referenz ist der heutige Zustand ohne Anlage.';
            var ausFlaeche = akt.filter(function (a) { return a.leistungModus === 'flaeche'; });
            if (ausFlaeche.length) {
                var kwpF = ausFlaeche.reduce(function (t, a) { return t + a.kWp; }, 0);
                out.varianten += ' Davon ' + nf(kwpF) + ' kWp (' + nf(ausFlaeche.length) + ' Teilanlage' + (ausFlaeche.length > 1 ? 'n' : '') + ') sind aus der Fläche geschätzt.';
                out.risiken.push('Leistung aus Fläche geschätzt – vor der Ausschreibung durch Belegungsplan ersetzen (' + ausFlaeche.map(function (a) { return a.name; }).join(', ') + ').');
            }
            // Kostenaufstellung (#33)
            var Ko = root.PVCKosten, mitAuf = akt.filter(function (a) { return a.investModus === 'aufstellung'; });
            var spAuf = res.speicher && res.speicher.kosten && res.speicher.kosten.aufstellung;
            if (Ko && (mitAuf.length || spAuf)) {
                var teile = mitAuf.map(function (a) { var r = Ko.pv(a); return r ? a.name + ' ' + eur(r.jeKWp) + ' je kWp' : a.name; });
                if (spAuf) teile.push('Speicher ' + eur(spAuf.jeKWh) + ' je kWh');
                out.varianten += ' Die Investition ist nach Positionen aufgestellt (' + teile.join(', ') + '; öffentliche Richtwerte, netto).';
                out.risiken.push('Kostenaufstellung aus öffentlichen Richtwerten: Einzelpreise schwanken stark (Module, Unterkonstruktion, Montage); vor der Ausschreibung durch Angebote oder die Kostenschätzung des Planers ersetzen.');
            }
            var na = w && w.netzanschluss;
            if (na && na.noetig) {
                out.varianten += ' Für die Erweiterung des Mittelspannungsanschlusses sind ' + eur(na.summe) + ' angesetzt (' + na.grund + ').';
                if (na.modus === 'auto') out.risiken.push('Die AC-Leistung der PV übersteigt die vereinbarte Anschlussleistung: Netzverträglichkeitsprüfung und Anschlusszusage des Netzbetreibers frühzeitig anfragen; Kosten und Fristen des Netzanschlusses sind unsicher.');
            }
            // Einordnung Netzanschluss (#34)
            var ein = res.einordnung;
            if (ein && ein.groessen.summePEmax > 0) {
                out.varianten += ' Einordnung Netzanschluss (' + ein.ausgabe.ausgabe + ', NELEV): ' + ein.satz;
                var nwK = w && w.nachweise && w.nachweise.pv;
                if (nwK && nwK.noetig) out.varianten += ' Für Nachweise und Einrichtungen sind ' + eur(nwK.summe) + ' angesetzt.';
                if (ein.klasse.zertifikat) out.risiken.push('Anlagenzertifikat ' + ein.klasse.typ + ' nötig: Zertifizierungsstelle früh einbinden – Bewertung der Planung, EZA-Regler und Konformitätserklärung verlängern die Vorlaufzeit bis zur Inbetriebnahme.');
                if (!ein.ausgabe.geprueft) out.risiken.push(ein.ausgabe.ausgabe + ' lag nicht als Normtext vor: Schwellen aus der Vorausgabe übernommen – vor der Planung prüfen.');
                out.risiken.push('Einordnung Netzanschluss: ' + ein.hinweis);
            }
        } else {
            out.varianten = 'Noch keine aktive PV-Teilanlage angelegt.';
        }

        if (w && w.haupt) {
            var h = w.haupt, L = h.szenarien.likely, Wc = h.szenarien.worst, B = h.szenarien.best;
            out.zusammenfassung = 'Die Hauptvariante „' + h.titel + '“ erreicht im Szenario Likely einen Kapitalwert von ' + eur(L.kapitalwert) + ' über ' + nf(h.modell.T) + ' Jahre bei ' +
                nf(w.zins * 100, 2) + ' % Zins' + (L.amortisation !== null ? ' und amortisiert sich nach ' + nf(L.amortisation, 1) + ' Jahren' : ' und amortisiert sich im Betrachtungszeitraum nicht') +
                '. Worst bis Best: ' + eur(Wc.kapitalwert) + ' bis ' + eur(B.kapitalwert) + '. Die PV dürfte höchstens ' + eur(h.investgrenzeJe100kWp) + ' je 100 kWp kosten (netto).';
            if (w.speicherMehrwert) out.zusammenfassung += ' Der Speicher ' + (w.speicherMehrwert.kapitalwertEUR >= 0 ? 'erhöht' : 'senkt') + ' den Kapitalwert gegenüber „nur PV“ um ' + eur(Math.abs(w.speicherMehrwert.kapitalwertEUR)) + '.';
            var spP = res.speicher && res.speicher.cfg && res.speicher.cfg.preis && res.speicher.sim.preis;
            if (w.preisMehrwert && spP) {
                out.zusammenfassung += ' Mit der Strategie Preisoptimierung lädt der Speicher in günstigen Börsenstunden' + (res.speicher.cfg.preis.netzladen ? ' (auch aus dem Netz, ' + mwh(spP.netzladungKWh) + ' im Jahr)' : '') +
                    ' und entlädt in teuren (mittlerer Preisabstand ' + nf(spP.spreadCt, 1) + ' ct/kWh, ' + nf(res.speicher.sim.vollzyklen) + ' Vollzyklen); das ' + (w.preisMehrwert.kapitalwertEUR >= 0 ? 'erhöht' : 'senkt') +
                    ' den Kapitalwert gegenüber dem Eigenverbrauchsbetrieb um ' + eur(Math.abs(w.preisMehrwert.kapitalwertEUR)) + ' (Worst ' + eur(w.preisMehrwert.worstEUR) + ', Best ' + eur(w.preisMehrwert.bestEUR) + ').';
            }

            // Risiken
            if (Wc.kapitalwert < 0) out.risiken.push('Im Szenario Worst ist der Kapitalwert negativ (' + eur(Wc.kapitalwert) + '): Das Ergebnis hängt an den Annahmen zu Energiepreis, Ertrag und Investition.');
            if (se && se.tornado && se.tornado.balken.length) {
                var b0 = se.tornado.balken[0];
                out.risiken.push('Größter Einzeleinfluss: ' + b0.label + ' (± ' + nf(b0.delta, b0.art === 'pp' ? 2 : 0) + (b0.art === 'pp' ? ' Prozentpunkte' : ' %') + ' verschieben den ' +
                    (se.ziel === 'investgrenze' ? 'Wert' : 'Kapitalwert') + ' um ' + nf(b0.spanne) + (se.ziel === 'investgrenze' ? ' € je 100 kWp' : ' €') + ').');
            }
            if (se && se.knick) {
                if (se.knick.tarifwechselDurchAnlage || se.knick.nahe2500) out.risiken.push('Die Benutzungsdauer liegt an der 2.500-h-Grenze (' + nf(se.knick.jahr1.benutzungsdauerH) + ' h im Jahr 1). Die Netzentgeltkurve hat dort einen Knick, keinen Sprung – der Wert jeder eingesparten kWh und jedes kW ändert sich.');
                if (se.knick.kategoriewechselDurchAnlage || se.knick.nahe1GWh) out.risiken.push('Der Netzbezug liegt an der Staffelgrenze von 1 GWh für den Aufschlag für besondere Netznutzung.');
            }
            if (spP) {
                out.risiken.push('Preisoptimierung: Der Mehrwert hängt am Preisabstand zwischen günstigen und teuren Stunden (Referenzjahr ' + (res.speicher.basis && res.speicher.basis.spotJahr ? res.speicher.basis.spotJahr : '–') +
                    '). Der Fahrplan muss in die Residualprognose des Bilanzkreises eingehen, sonst wird die Verschiebung als Ausgleichsenergie abgerechnet.');
                if (res.speicher.alterung && res.speicher.alterung.ueberschritten) out.risiken.push('Mit ' + nf(res.speicher.sim.vollzyklen) + ' Vollzyklen im Jahr erreicht der Speicher seine Zyklenfestigkeit vor dem Ende der kalendarischen Lebensdauer – Ersatz früher als angesetzt.');
            }
            if (res.speicher && res.speicher.peakRisiko) out.risiken.push('Peak Shaving: Verfehlt der Speicher die Spitze in einem einzigen Viertelstundenwert, entfällt der Leistungspreisvorteil des Jahres (angesetzte Ausfallwahrscheinlichkeit ' + nf(res.speicher.peakRisiko.ausfallP * 100) + ' %/a; im Worst Case ganz).');
            var pr = res.preise && res.preise.pv;
            if (pr && pr.einspeisungNegativKWh > 0) out.risiken.push('In Stunden mit negativen Börsenpreisen entfällt die Marktprämie (' + mwh(pr.einspeisungNegativKWh) + ' Einspeisung im Referenzjahr).');
            if (durchschnitt) out.risiken.push('Netzentgelte als regionaler Durchschnitt: Die tatsächlichen Preise des Verteilnetzbetreibers können deutlich abweichen.');
            if (!lastgang) out.risiken.push('Synthetisches Lastprofil: Eigenverbrauch, Jahreshöchstleistung und Speicherwirkung sind erst mit dem gemessenen ¼-h-Lastgang belastbar.');

            // Empfehlung
            var geplant = h.kWp > 0 ? h.modell.investPVEUR / h.kWp : null;
            if (L.kapitalwert >= 0 && Wc.kapitalwert >= 0) out.empfehlung.push('Die Hauptvariante „' + h.titel + '“ ist auch im Szenario Worst wirtschaftlich. Empfehlung: weiterverfolgen und Angebote einholen.');
            else if (L.kapitalwert >= 0) out.empfehlung.push('Die Hauptvariante „' + h.titel + '“ ist im Szenario Likely wirtschaftlich, im Worst Case nicht. Empfehlung: weiterverfolgen, die größten Unsicherheiten (Sensitivität) vor der Entscheidung absichern.');
            else out.empfehlung.push('Die Hauptvariante „' + h.titel + '“ ist im Szenario Likely nicht wirtschaftlich. Empfehlung: in dieser Form nicht umsetzen; Varianten oder Kosten prüfen.');
            if (geplant !== null && h.investgrenzeJeKWp !== null) out.empfehlung.push('Ausschreibungsgrenze: PV-Angebote bis ' + eur(h.investgrenzeJeKWp) + ' je kWp netto (geplant ' + eur(geplant) + ' je kWp) halten den Kapitalwert im Szenario Likely positiv.');
            var best = w.varianten.filter(function (x) { return x.art !== 'teil'; }).slice().sort(function (a, b) { return b.szenarien.likely.kapitalwert - a.szenarien.likely.kapitalwert; })[0];
            if (best && best !== h) out.empfehlung.push('Die Variante „' + best.titel + '“ erreicht einen höheren Kapitalwert (' + eur(best.szenarien.likely.kapitalwert) + ') als die Hauptvariante.');
            if (w.speicherMehrwert) out.empfehlung.push(w.speicherMehrwert.kapitalwertEUR >= 0 ? 'Der Speicher trägt sich selbst – mit PV gemeinsam umsetzen.' : 'Der Speicher trägt sich unter den getroffenen Annahmen nicht; PV ohne Speicher umsetzen und den Speicher bei sinkenden Preisen neu bewerten.');
            if (w.preisMehrwert && spP && w.preisMehrwert.kapitalwertEUR > 0) out.empfehlung.push('Preisoptimierung: mit dem Energieversorger bzw. Bilanzkreisverantwortlichen klären, wie der Speicherfahrplan in die Day-Ahead-Beschaffung eingeht und ob Netzladung vertraglich möglich ist.');
            if (durchschnitt) out.empfehlung.push('Nächster Schritt: Preisblatt des zuständigen Verteilnetzbetreibers eintragen.');
            if (!lastgang) out.empfehlung.push('Nächster Schritt: gemessenen ¼-h-Lastgang des Vorjahres importieren.');
        }

        // Grenzen des Modells
        out.grenzen.push(lastgang ? 'Lastgang: ein gemessenes Jahr, in die Zukunft fortgeschrieben (keine Lastentwicklung außer der eingestellten Skalierung).' :
            'Lastprofil: synthetisch aus Jahresverbrauch, Höchstleistung und Profiltyp – Gleichzeitigkeit von Last und PV nur näherungsweise.');
        out.grenzen.push('PV-Ertrag: typisches meteorologisches Jahr (PVGIS, Referenzstandort Hannover) mit Standortfaktor; einzelne Jahre weichen um etwa ± 5–10 % ab. Degradation geometrisch, Stützjahre 1, 10, 20, 30 interpoliert.');
        out.grenzen.push('Netzentgelte und Umlagen: Werte des Bezugsjahres, danach mit einer einheitlichen Steigerungsrate fortgeschrieben; künftige Tarifreformen (z. B. Änderung des Jahresleistungspreissystems) sind nicht abgebildet.');
        if (res.preise && res.preise.pv && res.preise.pv.spot) out.grenzen.push('Börsenpreise: Stundenprofil des Referenzjahres ' + res.preise.pv.spot.jahr + ', auf das eingestellte Niveau skaliert. Wetterjahr der PV und Preisjahr stammen nicht aus demselben Jahr – die Korrelation von Sonne und niedrigen Preisen ist nur näherungsweise erfasst.');
        out.grenzen.push('Anzulegender Wert nominal fest über die Förderdauer; Einspeisung danach zum Marktpreis.');
        if (res.speicher) out.grenzen.push('Speicher: Fahrplan ohne Prognosefehler, außer wo die Strategie es abbildet; Alterung über Ersatz nach der Lebensdauer.');
        if (res.speicher && res.speicher.cfg && res.speicher.cfg.preis) out.grenzen.push('Preisoptimierung: Day-Ahead-Preise, Last und PV als ideal bekannt angenommen (Fahrplan täglich um 12 Uhr bis zum Ende des Folgetags); keine Intraday- oder Regelenergie-Erlöse, keine Rückspeisung ins Netz. ' +
            'Der Verschleiß je entladener kWh geht als Fahrschwelle ein, die Alterung selbst weiter über den Ersatz nach der Lebensdauer.');
        out.grenzen.push('Szenarien Worst/Best verändern alle Annahmen gleichzeitig in die ungünstige bzw. günstige Richtung; die Sensitivität verändert je eine Annahme. Keine Steuern auf Ertrag, keine Finanzierungsstruktur außer dem Zinssatz.');
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* CSV: Kostenaufstellung (#33)                                         */
    /* ------------------------------------------------------------------ */

    /**
     * Kostenaufstellungen aller aktiven Teilanlagen im Modus „Kostenaufstellung“,
     * des Speichers und des Netzanschlusses.
     * @param {Array} anlagen  Teilanlagen
     * @param {object} v       Parameterwerte
     * @param {object} ovSp    Überschreibungen des Speichers
     * @param {object} meta    { titel, datum }
     * @returns {string|null}  null, wenn keine Aufstellung genutzt wird
     */
    function csvKosten(anlagen, v, ovSp, meta) {
        var K = root.PVCKosten;
        if (!K) return null;
        meta = meta || {};
        var bloecke = [];
        (anlagen || []).forEach(function (a) {
            if (!a.aktiv || a.investModus !== 'aufstellung') return;
            var r = K.pv(a);
            if (r) bloecke.push({ bereich: 'PV ' + a.name + ' (' + csvZahl(a.kWp, 1) + ' kWp)', r: r, je: a.kWp, jeEinheit: '€/kWp' });
        });
        if (v.sp_aktiv && v.sp_invest_modus === 'aufstellung') {
            var Kap = Number(v.sp_kapazitaet), L = Math.max(Number(v.sp_ladeleistung), Number(v.sp_entladeleistung));
            var rs = K.speicher(Kap, L, ovSp || {});
            if (rs) bloecke.push({ bereich: 'Speicher (' + csvZahl(Kap, 0) + ' kWh)', r: rs, je: Kap, jeEinheit: '€/kWh' });
        }
        var n = K.netzanschluss(anlagen, v);
        if (n.noetig) bloecke.push({ bereich: 'Netzanschluss MS (' + csvZahl(n.kVA, 0) + ' kVA)', r: n.aufstellung });
        var nw = K.nachweise ? K.nachweise(anlagen, v) : null;
        if (nw && nw.noetig) bloecke.push({ bereich: 'Nachweise und Einrichtungen (' + nw.einordnung.kurz + ')', r: nw.aufstellung });
        if (!bloecke.length) return null;
        var z = [];
        z.push(csvZeile(['VALERI PV-Campus Analysator – Kostenaufstellung']));
        z.push(csvZeile(['Liegenschaft', meta.titel || '']));
        z.push(csvZeile(['Erstellt', meta.datum || '']));
        z.push(csvZeile(['Preise netto, typische Werte; Spanne der Summe: Positionen unabhängig (Wurzel aus der Summe der Quadrate)']));
        z.push('');
        z.push(csvZeile(['Bereich', 'Gruppe', 'Position', 'Menge', 'Mengeneinheit', 'Preis', 'Preiseinheit', 'Eigener Wert', 'Summe [€]', 'Anteil [%]', 'Preis min', 'Preis max', 'Degression', 'Quelle', 'Stand']));
        bloecke.forEach(function (b) {
            b.r.positionen.forEach(function (e) {
                var eigen = [e.eigenMenge ? 'Menge' : '', e.eigenPreis ? 'Preis' : ''].filter(Boolean).join(' und ');
                z.push([csvText(b.bereich), csvText(e.gruppe), csvText(e.label), csvZahl(e.menge), csvText(e.prozent ? '€ (Bezug)' : e.mengeEinheit), csvZahl(e.preis),
                    csvText(e.einheit), csvText(eigen), csvZahl(e.summe, 0), csvZahl(e.anteil * 100, 1), csvZahl(e.spanne.min), csvZahl(e.spanne.max), csvZahl(e.degression, 3),
                    csvText(e.quelle), csvText(e.stand)].join(';'));
            });
            z.push(csvZeile([b.bereich, '', 'Summe', '', '', b.je ? csvZahl(b.r.summe / b.je, 0) : '', b.je ? b.jeEinheit : '', '', csvZahl(b.r.summe, 0), '100', '', '', '', '', '']));
            z.push(csvZeile([b.bereich, '', 'Spanne der Summe min/max [€]', '', '', '', '', '', '', '', csvZahl(b.r.spanneSumme.min, 0), csvZahl(b.r.spanneSumme.max, 0), '', '', '']));
        });
        return '\ufeff' + z.join('\r\n') + '\r\n';
    }

    var api = {
        csvZahl: csvZahl,
        csvKosten: csvKosten,
        csvZahlungsreihe: csvZahlungsreihe,
        csvZeitreihen: csvZeitreihen,
        zeitstempel: zeitstempel,
        texte: texte,
        regelzone: regelzone
    };
    root.PVCReport = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
