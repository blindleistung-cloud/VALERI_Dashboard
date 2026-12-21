/*
 * pv_campus_params.js – zentrale Parameterdefinition des PV-Campus Analysators
 *
 * Jeder Parameter hat: id, Label, Einheit, Vorgabe, Min/Max, Kategorie,
 * Quelle, Stand und Hilfetext. Kategorien:
 *   gesetzlich    – gesetzlich/gegeben (gesperrt, per „Überschreiben“ änderbar)
 *   standort      – standortgegeben (Netzentgelte, Verbrauch, Anschluss …)
 *   annahme       – Annahme (Preissteigerung, Degradation, Profiltyp …)
 *   stellschraube – Stellschraube (kWp, Speichergröße, Strategie, Invest …)
 *
 * Werte im Zustand:
 *   state.values[id]    – vom Nutzer gesetzter Wert (nicht gesperrte Parameter)
 *   state.overrides[id] – { value, source, asOf } für überschriebene gesperrte Werte
 *   state.sources[id]   – { source, asOf } eigene Quellenangabe (z. B. VNB-Preisblatt)
 * Ohne Eintrag gilt die Vorgabe der Definition (ggf. abhängig vom Preisjahr).
 *
 * DOM-frei, im Browser global `PVCParams`, in Node per `require`.
 */
(function (root) {
    'use strict';

    var CATEGORIES = {
        gesetzlich: {
            label: 'Gesetzlich/gegeben', color: '#c084fc', locked: true,
            beschreibung: 'Gesetzlich festgelegte oder bundeseinheitlich veröffentlichte Werte. Gesperrt; nur bewusst über „Überschreiben“ änderbar.'
        },
        standort: {
            label: 'Standortgegeben', color: '#38bdf8', locked: false,
            beschreibung: 'Durch die Liegenschaft, den Netzbetreiber oder den Standort vorgegeben (Verbrauch, Anschluss, Netzentgelte, Strahlung).'
        },
        annahme: {
            label: 'Annahme', color: '#facc15', locked: false,
            beschreibung: 'Annahmen über die Zukunft oder Modellannahmen (Preisentwicklung, Degradation, Lastprofil). Im Report ausgewiesen.'
        },
        stellschraube: {
            label: 'Stellschraube', color: '#4ade80', locked: false,
            beschreibung: 'Größen, die Sie gestalten: Anlagengröße, Ausrichtung, Speicher, Strategie, Investition.'
        }
    };
    var CATEGORY_ORDER = ['gesetzlich', 'standort', 'annahme', 'stellschraube'];

    /*
     * Versionierte Tabelle Steuern und Umlagen (ct/kWh, netto) je Preisjahr.
     * Aufschlag für besondere Netznutzung: Kategorie A bis 1 GWh je
     * Abnahmestelle und Jahr, Kategorie B für Mengen darüber.
     */
    var QUELLE_UMLAGEN_2026 = 'Übertragungsnetzbetreiber, Veröffentlichung netzentgeltbasierte Umlagen 2026 (netztransparenz.de)';
    var QUELLE_UMLAGEN_2027 = 'Übertragungsnetzbetreiber, Veröffentlichung netzentgeltbasierte Umlagen 2027 (netztransparenz.de); vorläufig, Vorbehalt der ÜNB bis 07.12.2026';
    var UMLAGEN = {
        2026: {
            stromsteuer: { wert: 2.05, quelle: '§ 3 StromStG (Regelsteuersatz)', stand: '2026-01-01' },
            kwkg: { wert: 0.446, quelle: QUELLE_UMLAGEN_2026, stand: '2025-10' },
            offshore: { wert: 0.941, quelle: QUELLE_UMLAGEN_2026, stand: '2025-10' },
            aufschlag_a: { wert: 1.559, quelle: QUELLE_UMLAGEN_2026, stand: '2025-10' },
            aufschlag_b: { wert: 0.050, quelle: QUELLE_UMLAGEN_2026 + '; Kategorie B gesetzlich begrenzt', stand: '2025-10' },
            ka_sonder: { wert: 0.11, quelle: '§ 2 Abs. 3 KAV (Sondervertragskunden)', stand: '2026-01-01' }
        },
        2027: {
            stromsteuer: { wert: 2.05, quelle: '§ 3 StromStG (Regelsteuersatz, unverändert)', stand: '2026-12-04' },
            kwkg: { wert: 0.451, quelle: QUELLE_UMLAGEN_2027, stand: '2026-10' },
            offshore: { wert: 1.143, quelle: QUELLE_UMLAGEN_2027, stand: '2026-10' },
            aufschlag_a: { wert: 2.027, quelle: QUELLE_UMLAGEN_2027, stand: '2026-10' },
            aufschlag_b: { wert: 0.050, quelle: QUELLE_UMLAGEN_2027 + '; Kategorie B gesetzlich begrenzt', stand: '2026-10' },
            ka_sonder: { wert: 0.11, quelle: '§ 2 Abs. 3 KAV (Sondervertragskunden, unverändert)', stand: '2026-12-04' }
        }
    };
    var JAHRE = Object.keys(UMLAGEN).map(Number).sort();
    var STAFFELGRENZE_KWH = 1000000;

    /** Umlagen eines Jahres; für unbekannte Jahre das nächstältere vorhandene (mit Kennzeichnung). */
    function umlagenFuerJahr(jahr) {
        jahr = Number(jahr);
        if (UMLAGEN[jahr]) return { jahr: jahr, werte: UMLAGEN[jahr], fortgeschrieben: false };
        var kandidaten = JAHRE.filter(function (j) { return j <= jahr; });
        var j = kandidaten.length ? kandidaten[kandidaten.length - 1] : JAHRE[0];
        return { jahr: j, werte: UMLAGEN[j], fortgeschrieben: true };
    }

    function preisjahr(state) {
        var v = state && state.values && state.values.preisjahr;
        return Number(v || JAHRE[0]);
    }

    function umlageParam(key, label, help) {
        return {
            id: 'ul_' + key, group: 'preise.umlagen', label: label, unit: 'ct/kWh',
            type: 'number', step: 0.001, min: 0, max: 20, category: 'gesetzlich',
            default: function (s) { return umlagenFuerJahr(preisjahr(s)).werte[key].wert; },
            source: function (s) {
                var u = umlagenFuerJahr(preisjahr(s));
                return u.werte[key].quelle + (u.fortgeschrieben ? ' (Wert ' + u.jahr + ' fortgeschrieben)' : '');
            },
            asOf: function (s) { return umlagenFuerJahr(preisjahr(s)).werte[key].stand; },
            help: help
        };
    }

    /* ---------- Netzentgelte (#8): regionaler Durchschnitt oder VNB-Preisblatt ---------- */
    function netzKatalog(s) {
        var N = root.PVCNetz;
        return N ? N.regionalwerte(preisjahr(s), getValue(s, 'netz_regelzone')) : null;
    }
    function vnbAktiv(s) { return !!getValue(s, 'netz_vnb_werte'); }

    function netzParam(id, tarif, key, label, unit, step, max, help) {
        return {
            id: id, group: 'netz.entgelte', label: label, unit: unit, type: 'number', step: step, min: 0, max: max,
            category: 'standort',
            categoryFn: function (s) { return vnbAktiv(s) ? 'standort' : 'annahme'; },
            categoryNote: function (s) { return vnbAktiv(s) ? 'VNB-Preisblatt' : 'regionaler Durchschnitt'; },
            readonly: function (s) { return !vnbAktiv(s); },
            keepSource: true, // geänderte Werte stammen aus dem VNB-Preisblatt (Quelle/Stand oben)
            default: function (s) {
                var d = netzKatalog(s);
                if (!d) return null;
                return tarif ? d[tarif][key] : d.msb;
            },
            source: function (s) {
                if (vnbAktiv(s)) {
                    if (getStatus(s, id) === 'vorgabe') return 'Unverändert regionaler Durchschnitt – Wert aus dem VNB-Preisblatt eintragen';
                    var q = getValue(s, 'netz_vnb_quelle');
                    return q ? q : 'VNB-Preisblatt – Quelle und Stand oben eintragen (Startwert: regionaler Durchschnitt)';
                }
                var d = netzKatalog(s);
                if (!tarif && d) return 'Bundesweiter Durchschnitt Messstellenbetrieb (Ø von ' + d.msbN + ' Preisblättern ' + d.jahr + ')';
                return root.PVCNetz ? root.PVCNetz.quelltext(d) : 'Netzentgelt-Katalog nicht geladen';
            },
            asOf: function (s) {
                if (vnbAktiv(s)) return getValue(s, 'netz_vnb_stand') || '';
                var d = netzKatalog(s);
                return d ? d.standBis : '';
            },
            help: help
        };
    }

    var NUTZER = 'Eingabe Nutzer';
    var NUTZER_STAMM = 'Stammdaten (Eingabe Nutzer)';

    var BEISPIEL = 'Fallbeispiel „Kaserne am Standort A“ (Tagung Energiemanagement 2026) – durch Werte der Liegenschaft ersetzen';
    var HEUTE_DATEN = '2026-12-04';

    /* Parameterliste – Reihenfolge = Anzeigereihenfolge je Gruppe */
    var PARAMS = [
        /* ---------- Tab 1: Liegenschaft (#5) ---------- */
        {
            id: 'lg_name', group: 'lg.stamm', label: 'Bezeichnung', type: 'text', category: 'standort', default: '',
            placeholder: 'z. B. Kaserne am Standort A', source: NUTZER_STAMM, asOf: HEUTE_DATEN, report: false,
            help: 'Name der Liegenschaft für Report und Export.'
        },
        {
            id: 'lg_nummer', group: 'lg.stamm', label: 'Liegenschaftsnummer', type: 'text', category: 'standort', default: '',
            placeholder: 'z. B. 123456', source: NUTZER_STAMM, asOf: HEUTE_DATEN, report: false,
            help: 'Interne Nummer der Liegenschaft (z. B. aus dem Liegenschaftsinformationssystem).'
        },
        {
            id: 'lg_abnahmestellen', group: 'lg.stamm', label: 'Abnahmestelle(n) / Marktlokation', type: 'text', category: 'standort', default: '',
            placeholder: 'z. B. DE000… / Zählpunkt', source: NUTZER_STAMM, asOf: HEUTE_DATEN, report: false,
            help: 'Marktlokation(en) bzw. Zählpunkt(e) der RLM-Messung. Die Staffel des Aufschlags für besondere Netznutzung gilt je Abnahmestelle.'
        },
        {
            id: 'lg_verbrauch', group: 'lg.last', label: 'Jahresverbrauch (Netzbezug heute)', unit: 'kWh/a', type: 'number',
            step: 1000, min: 1000, max: 500000000, category: 'standort', default: 2200000, source: BEISPIEL, asOf: HEUTE_DATEN,
            help: 'Bezogene Strommenge eines Jahres laut Netzbetreiber-Abrechnung bzw. RLM-Lastgang (ohne PV).'
        },
        {
            id: 'lg_peak', group: 'lg.last', label: 'Jahreshöchstleistung', unit: 'kW', type: 'number',
            step: 1, min: 1, max: 200000, category: 'standort', default: 690, source: BEISPIEL, asOf: HEUTE_DATEN,
            help: 'Höchste Viertelstunden-Leistung des Jahres (abrechnungsrelevant für den Leistungspreis).'
        },
        {
            id: 'lg_grundlast', group: 'lg.last', label: 'Grundlast (Baseline)', unit: 'kW', type: 'number',
            step: 1, min: 0, max: 200000, category: 'standort', default: 140, source: 'Schätzwert – aus Lastgang (5-%-Quantil) ersetzen', asOf: HEUTE_DATEN,
            help: 'Dauerhaft anliegende Last (Nacht, Wochenende). Aus dem Lastgang als 5-%-Quantil ermittelbar.'
        },
        {
            id: 'lg_spannungsebene', group: 'lg.anschluss', label: 'Spannungsebene des Netzanschlusses', unit: '', type: 'fixed',
            category: 'annahme', default: 'Mittelspannung',
            source: 'Festlegung des Werkzeugs: eigener Anschluss der Liegenschaft an die örtliche Mittelspannung', asOf: HEUTE_DATEN,
            help: 'Alle betrachteten Liegenschaften haben einen eigenen Mittelspannungsanschluss; Netzentgelte werden nur für diese Ebene geführt.'
        },
        {
            id: 'lg_anschlussleistung', group: 'lg.anschluss', label: 'Vereinbarte Anschlussleistung', unit: 'kW', type: 'number',
            step: 10, min: 1, max: 500000, category: 'standort', default: 1000, source: 'Netzanschlussvertrag – Schätzwert, bitte ersetzen', asOf: HEUTE_DATEN,
            help: 'Netzanschlusskapazität laut Netzanschlussvertrag. Begrenzt Bezug und – sofern nicht anders vereinbart – Einspeisung.'
        },
        {
            id: 'lg_einspeisegrenze', group: 'lg.anschluss', label: 'Einspeisegrenze', unit: 'kW', type: 'number',
            step: 10, min: 0, max: 500000, category: 'standort',
            default: function (s) { return getValue(s, 'lg_anschlussleistung'); },
            source: 'Vorgabe = vereinbarte Anschlussleistung; Zusage des Netzbetreibers eintragen', asOf: HEUTE_DATEN,
            help: 'Höchste zulässige Einspeiseleistung am Netzverknüpfungspunkt. Darüber wird PV abgeregelt (oder ein Speicher geladen).'
        },
        {
            id: 'lg_profiltyp', group: 'lg.profil', label: 'Profiltyp (synthetisches Lastprofil)', type: 'select', category: 'annahme',
            default: 'kaserne',
            options: [
                { value: 'kaserne', label: 'Kaserne (Dienstbetrieb + Unterkunft)' },
                { value: 'verwaltung', label: 'Verwaltung / Büro' },
                { value: 'werkstatt', label: 'Werkstatt / Instandsetzung' }
            ],
            source: 'Modellannahme – Wochenmuster Dienstbetrieb werktags, Wochenende/Feiertage, Sommer/Winter', asOf: HEUTE_DATEN,
            help: 'Form des synthetischen Lastprofils, solange kein gemessener Lastgang vorliegt. Skaliert auf Jahresverbrauch, Höchstleistung und Grundlast.'
        },
        {
            id: 'lg_lastquelle', group: 'lg.lastgang', label: 'Rechnen mit', type: 'select', category: 'annahme',
            default: function (s) { return s && s.lastgang ? 'lastgang' : 'synthetisch'; },
            options: [
                { value: 'lastgang', label: 'gemessenem Lastgang (¼ h)' },
                { value: 'sb', label: 'künftigem Lastgang (Zukünftiger Strombedarf, ¼ h)' },
                { value: 'synthetisch', label: 'synthetischem Lastprofil (1 h)' }
            ],
            relevant: function (s) { return !!(s && (s.lastgang || s.lastgangSB)); },
            source: 'Wahl der Datengrundlage', asOf: HEUTE_DATEN,
            help: 'Mit dem gemessenen Lastgang werden Eigenverbrauch, Netzspitze und Peak Shaving belastbar bestimmt. Der künftige Lastgang kommt aus der Seite „Zukünftiger Strombedarf“ (Basislast plus neue Verbraucher im dort gewählten Bezugsjahr und Szenario).'
        },
        {
            id: 'lg_lastgang_faktor', group: 'lg.lastgang', label: 'Skalierung Lastgang', unit: '%', type: 'number',
            step: 1, min: 0, max: 500, category: 'stellschraube', default: 100,
            relevant: function (s) { return !!(s && (s.lastgang || s.lastgangSB)); },
            source: 'Szenario künftiger Verbrauch (z. B. Wärmepumpen, E-Mobilität)', asOf: HEUTE_DATEN,
            help: 'Multipliziert jeden Viertelstundenwert. 110 % bilden z. B. einen pauschalen Mehrverbrauch von 10 % ab.'
        },
        {
            id: 'lg_lastgang_zusatz', group: 'lg.lastgang', label: 'Zusätzliche Dauerlast', unit: 'kW', type: 'number',
            step: 1, min: -100000, max: 100000, category: 'stellschraube', default: 0,
            relevant: function (s) { return !!(s && (s.lastgang || s.lastgangSB)); },
            source: 'Szenario künftiger Verbrauch', asOf: HEUTE_DATEN,
            help: 'Konstante Zusatzlast in jeder Viertelstunde (z. B. neue Server, Grundlast einer Wärmepumpe). Negative Werte senken die Last.'
        },
        /* ---------- Tab 2: Standort & Netz (#8) ---------- */
        {
            id: 'netz_regelzone', group: 'netz.gebiet', label: 'Regelzone (Netzgebiet)', type: 'select', category: 'standort',
            default: 'tennet',
            options: [
                { value: '50hertz', label: '50Hertz' },
                { value: 'amprion', label: 'Amprion' },
                { value: 'tennet', label: 'TenneT' },
                { value: 'transnetbw', label: 'TransnetBW' }
            ],
            source: 'Lage der Liegenschaft – Vorgabe TenneT (Referenzstandort Hannover)', asOf: HEUTE_DATEN,
            help: 'Regelzone des Übertragungsnetzbetreibers, in der die Liegenschaft liegt. Sie dient nur als Regionsschlüssel für die Durchschnittswerte der Verteilnetzbetreiber; das Übertragungsnetzentgelt selbst ist bundeseinheitlich und in den Entgelten des Verteilnetzbetreibers bereits enthalten.'
        },
        {
            id: 'netz_vnb', group: 'netz.gebiet', label: 'Verteilnetzbetreiber (Freitext)', type: 'text', category: 'standort', default: '',
            placeholder: 'z. B. Avacon Netz GmbH', source: NUTZER_STAMM, asOf: HEUTE_DATEN,
            help: 'Zuständiger Verteilnetzbetreiber laut Netzanschlussvertrag bzw. Netznutzungsabrechnung. Nur für den Report.'
        },
        {
            id: 'netz_vnb_werte', group: 'netz.entgelte.schalter', label: 'Eigene Werte vom VNB', type: 'bool', category: 'standort', default: false, wide: true,
            checkLabel: 'Netzentgelte aus dem Preisblatt des zuständigen Verteilnetzbetreibers eintragen',
            source: 'Wahl der Datengrundlage Netzentgelte', asOf: HEUTE_DATEN,
            help: 'Aus: Arbeits- und Leistungspreise sind regionale Durchschnittswerte der Regelzone (gesperrt). Ein: Felder frei editierbar, Kennzeichnung „standortgegeben (VNB-Preisblatt)“ mit Quelle und Stand.'
        },
        {
            id: 'netz_vnb_quelle', group: 'netz.entgelte.schalter', label: 'Quelle VNB-Preisblatt', type: 'text', category: 'standort', default: '',
            placeholder: 'z. B. Preisblatt Netzentgelte Strom 2026, Avacon Netz', source: NUTZER, asOf: HEUTE_DATEN,
            relevant: function (s) { return !!getValue(s, 'netz_vnb_werte'); },
            help: 'Bezeichnung des Preisblatts – erscheint als Quelle bei allen Netzentgelt-Werten im Report.'
        },
        {
            id: 'netz_vnb_stand', group: 'netz.entgelte.schalter', label: 'Stand VNB-Preisblatt', type: 'text', inputType: 'date', category: 'standort', default: '',
            source: NUTZER, asOf: HEUTE_DATEN,
            relevant: function (s) { return !!getValue(s, 'netz_vnb_werte'); },
            help: 'Gültigkeits- bzw. Veröffentlichungsdatum des Preisblatts.'
        },
        netzParam('netz_lp_unter', 'unter', 'lp', 'Leistungspreis unter 2.500 h', '€/(kW·a)', 0.01, 1000,
            'Leistungspreis je kW Jahreshöchstleistung bei einer Benutzungsdauer unter 2.500 h/a (Tarif mit niedrigem Leistungs- und hohem Arbeitspreis).'),
        netzParam('netz_ap_unter', 'unter', 'ap', 'Arbeitspreis unter 2.500 h', 'ct/kWh', 0.001, 50,
            'Arbeitspreis je bezogener kWh bei einer Benutzungsdauer unter 2.500 h/a.'),
        netzParam('netz_lp_ab', 'ab', 'lp', 'Leistungspreis ab 2.500 h', '€/(kW·a)', 0.01, 1000,
            'Leistungspreis je kW Jahreshöchstleistung bei einer Benutzungsdauer ab 2.500 h/a (Tarif mit hohem Leistungs- und niedrigem Arbeitspreis).'),
        netzParam('netz_ap_ab', 'ab', 'ap', 'Arbeitspreis ab 2.500 h', 'ct/kWh', 0.001, 50,
            'Arbeitspreis je bezogener kWh bei einer Benutzungsdauer ab 2.500 h/a.'),
        netzParam('netz_msb', null, 'msb', 'Messstellenbetrieb (RLM, Mittelspannung)', '€/a', 0.01, 100000,
            'Jährliches Entgelt für Messstellenbetrieb einer RLM-Messung mit Wandlern in der Mittelspannung. Der Katalogwert ist ein bundesweiter Durchschnitt.'),
        /* ---------- Tab 3: Erzeugung (#12) ---------- */
        {
            id: 'erz_standortfaktor', group: 'erz.standort', label: 'Standortfaktor PV-Ertrag', unit: '', type: 'number',
            step: 0.01, min: 0.5, max: 1.5, category: 'stellschraube', default: 1.00,
            categoryNote: 'Annahme',
            source: 'Annahme: Ertrag wie Referenzstandort Hannover (1,00)', asOf: HEUTE_DATEN,
            help: 'Multipliziert den Ertrag aller Teilanlagen gegenüber dem Referenzstandort Hannover. Beispiele: Norddeutsche Küste ≈ 1,00–1,03, Rhein-Main ≈ 1,05, Süddeutschland ≈ 1,08–1,12. Die Form der Profile bleibt die von Hannover.'
        },
        {
            id: 'erz_einspeise_modus', group: 'erz.bilanz', label: 'Einspeisebegrenzung', type: 'select', category: 'standort',
            default: 'anschluss',
            options: [
                { value: 'anschluss', label: 'kW (Tab 1)' },
                { value: 'prozent', label: '% der PV-Leistung' }
            ],
            source: 'Netzanschlusszusage des Netzbetreibers', asOf: HEUTE_DATEN,
            help: 'Wie die Einspeisung am Netzverknüpfungspunkt begrenzt ist: absolut über die Einspeisegrenze aus Tab 1 oder relativ zur installierten PV-Leistung (z. B. 60 %). Die Einspeisegrenze aus Tab 1 gilt in beiden Fällen zusätzlich.'
        },
        {
            id: 'erz_einspeise_prozent', group: 'erz.bilanz', label: 'Einspeisebegrenzung', unit: '% kWp', type: 'number',
            step: 1, min: 0, max: 100, category: 'standort', default: 60,
            relevant: function (s) { return getValue(s, 'erz_einspeise_modus') === 'prozent'; },
            source: 'Netzanschlusszusage des Netzbetreibers – Vorgabe 60 %', asOf: HEUTE_DATEN,
            help: 'Höchste Einspeiseleistung in Prozent der installierten Leistung aller aktiven Teilanlagen. Überschuss darüber wird abgeregelt.'
        },
        /* ---------- Tab 5: Preisjahr, Steuern und Umlagen ---------- */
        {
            id: 'preisjahr', group: 'preise.jahr', label: 'Preisjahr', unit: '', type: 'select', category: 'annahme',
            default: 2026,
            options: JAHRE.map(function (j) { return { value: j, label: String(j) }; }),
            source: 'Wahl des Basisjahres der Untersuchung', asOf: '2026-12-04',
            help: 'Bestimmt, welche Netzentgelte, Steuern und Umlagen als Vorgabe verwendet werden. Spätere Jahre werden über die Preissteigerung fortgeschrieben.'
        },
        umlageParam('stromsteuer', 'Stromsteuer', 'Regelsteuersatz nach § 3 StromStG. Entfällt für selbst erzeugten und vor Ort verbrauchten PV-Strom (§ 9 StromStG, Anlagen bis 2 MW).'),
        umlageParam('kwkg', 'KWKG-Umlage', 'Umlage nach dem Kraft-Wärme-Kopplungsgesetz, je bezogener kWh.'),
        umlageParam('offshore', 'Offshore-Netzumlage', 'Umlage nach § 17f EnWG, je bezogener kWh.'),
        umlageParam('aufschlag_a', 'Aufschlag besondere Netznutzung – Kategorie A', 'Gilt für die ersten 1.000.000 kWh je Abnahmestelle und Jahr (ehem. § 19-StromNEV-Umlage).'),
        umlageParam('aufschlag_b', 'Aufschlag besondere Netznutzung – Kategorie B', 'Gilt für den Verbrauch oberhalb von 1.000.000 kWh je Abnahmestelle und Jahr. Eingesparte kWh werden zum Grenzsatz bewertet.'),
        {
            id: 'ul_staffelgrenze', group: 'preise.umlagen', label: 'Staffelgrenze Aufschlag A/B', unit: 'kWh/a',
            type: 'number', step: 1000, min: 0, max: 100000000, category: 'gesetzlich', default: STAFFELGRENZE_KWH,
            source: 'Festlegung zum Aufschlag für besondere Netznutzung (BNetzA)', asOf: '2025-01-01',
            help: 'Bis zu dieser Jahresmenge je Abnahmestelle gilt Kategorie A, darüber Kategorie B.'
        },
        umlageParam('ka_sonder', 'Konzessionsabgabe (Sondervertrag)', 'Höchstbetrag für Sondervertragskunden nach § 2 Abs. 3 KAV.')
    ];

    /* Gruppen: Überschriften für Eingabeblöcke und die Parametertabelle im Report */
    var GROUPS = {
        'lg.stamm': { label: 'Liegenschaft – Stammdaten', tab: 'tab-liegenschaft' },
        'lg.last': { label: 'Liegenschaft – Verbrauch und Leistung', tab: 'tab-liegenschaft' },
        'lg.anschluss': { label: 'Liegenschaft – Netzanschluss', tab: 'tab-liegenschaft' },
        'lg.profil': { label: 'Liegenschaft – Lastprofil', tab: 'tab-liegenschaft' },
        'lg.lastgang': { label: 'Liegenschaft – gemessener Lastgang', tab: 'tab-liegenschaft' },
        'netz.gebiet': { label: 'Standort & Netz – Netzgebiet', tab: 'tab-netz' },
        'netz.entgelte.schalter': { label: 'Standort & Netz – Datengrundlage Netzentgelte', tab: 'tab-netz' },
        'netz.entgelte': { label: 'Standort & Netz – Netzentgelte Mittelspannung', tab: 'tab-netz' },
        'erz.standort': { label: 'Erzeugung – Standort', tab: 'tab-erzeugung' },
        'erz.bilanz': { label: 'Erzeugung – Einspeisebegrenzung', tab: 'tab-erzeugung' },
        'preise.jahr': { label: 'Preisjahr', tab: 'tab-preise' },
        'preise.umlagen': { label: 'Steuern und Umlagen', tab: 'tab-preise' }
    };

    function registerGroups(obj) {
        Object.keys(obj).forEach(function (k) { GROUPS[k] = obj[k]; });
    }

    /*
     * Einfacher Modus / Expertenmodus (#32): Stufe je Parameter. Im einfachen
     * Modus zeigt die Oberfläche nur die Parameter der Stufe „einfach“; gerechnet
     * wird immer mit allen Werten. Die Stufe steht als Attribut `stufe` an jedem
     * Parameter; ohne eigene Angabe gilt diese Liste, alles andere ist „experte“.
     */
    var STUFEN = ['einfach', 'experte'];
    var EINFACH = [
        // Tab 1: Verbrauch, Höchstleistung, Grundlast; Lastgang-Import (Datenquelle)
        'lg_verbrauch', 'lg_peak', 'lg_grundlast', 'lg_lastquelle',
        // Tab 2: Regelzone bzw. eigene VNB-Werte
        'netz_regelzone', 'netz_vnb_werte', 'netz_lp_unter', 'netz_ap_unter', 'netz_lp_ab', 'netz_ap_ab',
        // Tab 4: Speicher ja/nein, Kapazität, Leistung, Strategie, Investition
        'sp_aktiv', 'sp_kapazitaet', 'sp_ladeleistung', 'sp_entladeleistung',
        'sp_strat_reserve', 'sp_strat_peak', 'sp_strat_preis', 'sp_strat_ev', 'sp_invest_kwh', 'sp_invest_kw',
        // Tab 5: Energiepreis, Einspeiseart
        'pr_modell', 'pr_energie', 'pr_mischpreis', 'pr_einspeise_art',
        // Tab 6: Zinssatz, Betrachtungszeitraum
        'wi_zinsmodell', 'wi_zins', 'wi_ek_anteil', 'wi_ek_rendite', 'wi_fk_zins', 'wi_laufzeit',
        // Tab 7: Zielgröße der Sensitivität
        'sen_ziel'
    ];
    var EINFACH_SET = {};
    EINFACH.forEach(function (id) { EINFACH_SET[id] = true; });

    function setzeStufe(p) {
        if (STUFEN.indexOf(p.stufe) < 0) p.stufe = EINFACH_SET[p.id] ? 'einfach' : 'experte';
    }

    var BY_ID = {};
    PARAMS.forEach(function (p) { setzeStufe(p); BY_ID[p.id] = p; });

    function def(id) {
        var p = BY_ID[id];
        if (!p) throw new Error('Unbekannter Parameter: ' + id);
        return p;
    }

    /** Ergänzt Parameter (für spätere Module); überschreibt vorhandene ids nicht. */
    function register(list) {
        list.forEach(function (p) {
            if (BY_ID[p.id]) throw new Error('Parameter doppelt definiert: ' + p.id);
            if (!CATEGORIES[p.category]) throw new Error('Unbekannte Kategorie bei ' + p.id + ': ' + p.category);
            setzeStufe(p);
            PARAMS.push(p);
            BY_ID[p.id] = p;
        });
    }

    function resolve(x, state) { return typeof x === 'function' ? x(state) : x; }

    function isLocked(id) { return !!CATEGORIES[def(id).category].locked || def(id).type === 'fixed'; }

    /** Zustandsabhängig schreibgeschützt (z. B. Netzentgelte, solange Durchschnittswerte aktiv sind). */
    function isReadonly(state, id) {
        var p = def(id);
        return typeof p.readonly === 'function' ? !!p.readonly(state) : false;
    }

    /** Kategorie im aktuellen Zustand (kann z. B. von „Annahme“ zu „Standortgegeben“ wechseln). */
    function categoryOf(state, id) {
        var p = def(id);
        return typeof p.categoryFn === 'function' ? p.categoryFn(state) : p.category;
    }

    function categoryLabel(state, id) {
        var p = def(id);
        var note = typeof p.categoryNote === 'function' ? p.categoryNote(state) : p.categoryNote;
        return CATEGORIES[categoryOf(state, id)].label + (note ? ' (' + note + ')' : '');
    }

    function getDefault(state, id) { return resolve(def(id).default, state); }

    function hasOverride(state, id) {
        var o = state && state.overrides && state.overrides[id];
        return !!(o && Object.prototype.hasOwnProperty.call(o, 'value'));
    }

    /** Aktueller Wert eines Parameters (Überschreibung > Nutzerwert > Vorgabe). */
    function getValue(state, id) {
        var p = def(id);
        if (isReadonly(state, id)) return getDefault(state, id);
        if (hasOverride(state, id)) return state.overrides[id].value;
        if (!CATEGORIES[p.category].locked && p.type !== 'fixed' && state && state.values &&
            Object.prototype.hasOwnProperty.call(state.values, id)) {
            return state.values[id];
        }
        return getDefault(state, id);
    }

    /** Alle Werte als flaches Objekt id → Wert. */
    function getValues(state) {
        var out = {};
        PARAMS.forEach(function (p) { out[p.id] = getValue(state, p.id); });
        return out;
    }

    function parseValue(p, raw) {
        if (p.type === 'number') {
            if (raw === '' || raw === null || raw === undefined) return null;
            var n = typeof raw === 'number' ? raw : parseFloat(String(raw).replace(',', '.'));
            return isFinite(n) ? n : null;
        }
        if (p.type === 'select') {
            var opt = (resolve(p.options, null) || []).filter(function (o) { return String(o.value) === String(raw); })[0];
            return opt ? opt.value : null;
        }
        if (p.type === 'bool') return !!raw;
        return raw === null || raw === undefined ? '' : String(raw);
    }

    /** Liefert eine Fehlermeldung oder null. */
    function validate(p, v) {
        if (p.type !== 'number') return null;
        if (v === null) return 'Bitte eine Zahl eingeben.';
        if (p.min !== undefined && v < p.min) return 'Mindestens ' + p.min + (p.unit ? ' ' + p.unit : '');
        if (p.max !== undefined && v > p.max) return 'Höchstens ' + p.max + (p.unit ? ' ' + p.unit : '');
        return null;
    }

    /**
     * Setzt einen Wert. Gesperrte Parameter nur bei aktiver Überschreibung.
     * @returns {{ok:boolean, error:(string|null), value:*}}
     */
    function setValue(state, id, raw) {
        var p = def(id);
        if (p.type === 'fixed') return { ok: false, error: 'Fester Wert des Werkzeugs.', value: getValue(state, id) };
        if (isReadonly(state, id)) return { ok: false, error: p.readonlyText || 'Regionaler Durchschnitt – zum Ändern „Eigene Werte vom VNB“ einschalten.', value: getValue(state, id) };
        var v = parseValue(p, raw);
        var err = validate(p, v);
        if (v === null) return { ok: false, error: err || 'Ungültiger Wert.', value: getValue(state, id) };
        if (CATEGORIES[p.category].locked) {
            if (!hasOverride(state, id)) return { ok: false, error: 'Gesperrt – erst „Überschreiben“ wählen.', value: getValue(state, id) };
            state.overrides[id].value = v;
        } else {
            state.values[id] = v;
        }
        return { ok: !err, error: err, value: v };
    }

    function today() { return new Date().toISOString().slice(0, 10); }

    /** Entsperrt einen gesetzlichen Wert zum Überschreiben (Startwert = Vorgabe). */
    function startOverride(state, id, source, asOf) {
        if (!state.overrides) state.overrides = {};
        state.overrides[id] = { value: getDefault(state, id), source: source || 'Eigene Angabe', asOf: asOf || today() };
    }

    /** Stellt die Vorgabe wieder her (Wert, Überschreibung und eigene Quelle). */
    function resetValue(state, id) {
        if (state.values) delete state.values[id];
        if (state.overrides) delete state.overrides[id];
        if (state.sources) delete state.sources[id];
    }

    function setSource(state, id, source, asOf) {
        if (hasOverride(state, id)) {
            state.overrides[id].source = source;
            state.overrides[id].asOf = asOf;
            return;
        }
        if (!state.sources) state.sources = {};
        if (!source && !asOf) delete state.sources[id];
        else state.sources[id] = { source: source || '', asOf: asOf || '' };
    }

    function valuesEqual(a, b) {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b));
        return String(a) === String(b);
    }

    /**
     * Status eines Parameters:
     *   'vorgabe'       – Vorgabewert der Definition
     *   'ueberschrieben'– gesperrter Wert bewusst überschrieben
     *   'geaendert'     – vom Nutzer abweichend von der Vorgabe gesetzt
     */
    function getStatus(state, id) {
        if (isReadonly(state, id)) return 'vorgabe';
        if (hasOverride(state, id)) return 'ueberschrieben';
        var p = def(id);
        if (state && state.values && Object.prototype.hasOwnProperty.call(state.values, id) && !CATEGORIES[p.category].locked &&
            !valuesEqual(state.values[id], getDefault(state, id))) return 'geaendert';
        return 'vorgabe';
    }

    /** Quelle und Stand eines Werts (eigene Angabe vor Definition). */
    function getSource(state, id) {
        var p = def(id);
        if (isReadonly(state, id)) return { source: resolve(p.source, state) || NUTZER, asOf: resolve(p.asOf, state) || '', eigen: false };
        if (hasOverride(state, id)) {
            var o = state.overrides[id];
            return { source: o.source || 'Eigene Angabe', asOf: o.asOf || '', eigen: true };
        }
        var s = state && state.sources && state.sources[id];
        if (s && (s.source || s.asOf)) return { source: s.source || NUTZER, asOf: s.asOf || '', eigen: true };
        var status = getStatus(state, id);
        if (status === 'geaendert' && !p.keepSource) {
            return { source: NUTZER, asOf: '', eigen: true, vorgabeQuelle: resolve(p.source, state) };
        }
        return { source: resolve(p.source, state) || NUTZER, asOf: resolve(p.asOf, state) || '', eigen: false };
    }

    /** Parameter ohne Bedeutung im aktuellen Zustand (z. B. Lastgang-Skalierung ohne Lastgang) werden ausgeblendet. */
    function isRelevant(state, id) {
        var p = def(id);
        return typeof p.relevant === 'function' ? !!p.relevant(state) : true;
    }

    /** Stufe eines Parameters: 'einfach' | 'experte' (#32). */
    function stufeOf(id) { return def(id).stufe; }
    function istExperte(id) { return def(id).stufe === 'experte'; }

    /** Gruppe enthält nur Expertenparameter → ganzer Abschnitt im einfachen Modus ausgeblendet. */
    function gruppeNurExperte(group) {
        var l = byGroup(group);
        return l.length > 0 && l.every(function (p) { return p.stufe === 'experte'; });
    }

    /**
     * Expertenwerte, die von ihrer Vorgabe abweichen (geändert oder überschrieben)
     * und im aktuellen Zustand wirken – im einfachen Modus als Hinweis je Tab.
     * @returns {Array<{id, label, group, tab, status}>}
     */
    function expertenAbweichungen(state) {
        return PARAMS.filter(function (p) {
            return p.stufe === 'experte' && !p.hidden && p.type !== 'fixed' && isRelevant(state, p.id) && getStatus(state, p.id) !== 'vorgabe';
        }).map(function (p) {
            return { id: p.id, label: p.label, group: p.group, tab: GROUPS[p.group] ? GROUPS[p.group].tab : null, status: getStatus(state, p.id) };
        });
    }

    function byGroup(group) { return PARAMS.filter(function (p) { return p.group === group; }); }
    function byCategory(cat) { return PARAMS.filter(function (p) { return p.category === cat; }); }

    /** Anzeigetext eines Werts (de-DE, ohne Einheit). */
    function displayValue(state, id) {
        var p = def(id);
        var v = getValue(state, id);
        if (p.type === 'select') {
            var o = (resolve(p.options, state) || []).filter(function (x) { return String(x.value) === String(v); })[0];
            return o ? o.label : String(v);
        }
        if (p.type === 'number') {
            if (v === null || v === undefined || v === '') return '–';
            var d = p.decimals !== undefined ? p.decimals : decimalsFromStep(p.step);
            return new Intl.NumberFormat('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d }).format(v);
        }
        if (p.type === 'bool') return v ? 'ja' : 'nein';
        return String(v === undefined || v === null ? '' : v);
    }

    function decimalsFromStep(step) {
        if (!step || step >= 1) return 0;
        var s = String(step);
        var i = s.indexOf('.');
        return i < 0 ? 0 : Math.min(6, s.length - i - 1);
    }

    function formatDate(iso) {
        if (!iso) return '–';
        var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(iso);
        if (!m) return iso;
        return m[3] ? m[3] + '.' + m[2] + '.' + m[1] : m[2] + '/' + m[1];
    }

    /** Zeilen für die Parametertabelle im Report: jeder Wert mit Kategorie, Quelle und Stand. */
    function reportRows(state, filter) {
        return PARAMS.filter(function (p) { return (!filter || filter(p)) && p.report !== false && isRelevant(state, p.id); }).map(function (p) {
            var src = getSource(state, p.id);
            var status = getStatus(state, p.id);
            return {
                id: p.id, label: p.label, group: p.group, unit: p.unit || '',
                value: getValue(state, p.id), display: displayValue(state, p.id),
                category: categoryOf(state, p.id), categoryLabel: categoryLabel(state, p.id),
                source: src.source, asOf: src.asOf, asOfDisplay: formatDate(src.asOf),
                status: status,
                statusLabel: status === 'ueberschrieben' ? 'überschrieben' : status === 'geaendert' ? 'geändert' : 'Vorgabe',
                defaultDisplay: status === 'vorgabe' ? '' : formatDefault(state, p)
            };
        });
    }

    function formatDefault(state, p) {
        var d = getDefault(state, p.id);
        if (p.type === 'number' && (d === null || d === undefined)) return '–';
        if (p.type === 'bool') return d ? 'ja' : 'nein';
        if (p.type === 'number') return new Intl.NumberFormat('de-DE', { maximumFractionDigits: decimalsFromStep(p.step) }).format(d);
        if (p.type === 'select') {
            var o = (resolve(p.options, state) || []).filter(function (x) { return String(x.value) === String(d); })[0];
            return o ? o.label : String(d);
        }
        return String(d === '' ? '(leer)' : d);
    }

    var api = {
        CATEGORIES: CATEGORIES,
        CATEGORY_ORDER: CATEGORY_ORDER,
        UMLAGEN: UMLAGEN,
        JAHRE: JAHRE,
        STAFFELGRENZE_KWH: STAFFELGRENZE_KWH,
        PARAMS: PARAMS,
        BY_ID: BY_ID,
        GROUPS: GROUPS,
        STUFEN: STUFEN,
        EINFACH: EINFACH,
        stufeOf: stufeOf,
        istExperte: istExperte,
        gruppeNurExperte: gruppeNurExperte,
        expertenAbweichungen: expertenAbweichungen,
        registerGroups: registerGroups,
        umlagenFuerJahr: umlagenFuerJahr,
        preisjahr: preisjahr,
        def: def,
        register: register,
        resolve: resolve,
        isLocked: isLocked,
        isReadonly: isReadonly,
        categoryOf: categoryOf,
        categoryLabel: categoryLabel,
        getDefault: getDefault,
        hasOverride: hasOverride,
        getValue: getValue,
        getValues: getValues,
        parseValue: parseValue,
        validate: validate,
        setValue: setValue,
        startOverride: startOverride,
        resetValue: resetValue,
        setSource: setSource,
        getStatus: getStatus,
        getSource: getSource,
        byGroup: byGroup,
        isRelevant: isRelevant,
        byCategory: byCategory,
        displayValue: displayValue,
        decimalsFromStep: decimalsFromStep,
        formatDate: formatDate,
        formatDefault: function (state, id) { return formatDefault(state, def(id)); },
        reportRows: reportRows
    };

    root.PVCParams = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
