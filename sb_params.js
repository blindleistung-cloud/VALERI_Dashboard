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

    /** Geteilte PV-Campus-Parameter, die die Seite verwendet (Reihenfolge = Anzeige im Report). */
    var PVC_IDS = ['lg_verbrauch', 'lg_peak', 'lg_grundlast', 'lg_profiltyp', 'lg_spannungsebene', 'lg_anschlussleistung',
        'netz_regelzone', 'netz_vnb', 'netz_vnb_werte', 'netz_vnb_quelle', 'netz_vnb_stand',
        'netz_lp_unter', 'netz_ap_unter', 'netz_lp_ab', 'netz_ap_ab', 'netz_msb',
        'preisjahr', 'ul_stromsteuer', 'ul_kwkg', 'ul_offshore', 'ul_aufschlag_a', 'ul_aufschlag_b', 'ul_staffelgrenze', 'ul_ka_sonder'];
    var SB_PARAMS = [];

    function registriere(liste) {
        var neu = liste.filter(function (p) { return !P.BY_ID[p.id]; });
        P.register(neu);
        neu.forEach(function (p) { SB_PARAMS.push(p.id); });
    }

    function v(s, id) { return P.getValue(s, id); }

    P.registerGroups({
        'sb.basis': { label: 'Basislastgang', tab: 'tab-basis' },
        'sb.anschluss': { label: 'Netzanschluss', tab: 'tab-basis' },
        'sb.standort': { label: 'Standort', tab: 'tab-basis' }
    });

    /* ---------- Basislastgang und Netzanschluss (#51) ---------- */
    registriere([
        {
            id: 'sb_basis_quelle', group: 'sb.basis', label: 'Basislastgang', type: 'select', category: 'annahme', wide: true,
            default: function (s) { return s && s.basis ? 'import' : 'synthetisch'; },
            options: [
                { value: 'pvc', label: 'gemessener Lastgang aus dem PV-Campus (¼ h)' },
                { value: 'import', label: 'eigener Lastgang (CSV/XLSX, ¼ h)' },
                { value: 'synthetisch', label: 'synthetisches Profil aus Jahresverbrauch und Höchstleistung' }
            ],
            source: 'Wahl der Datengrundlage', asOf: STAND,
            help: 'Grundlage, auf die alle neuen Verbraucher addiert werden. Der gemessene Lastgang des PV-Campus wird nur gelesen, nie verändert; seine Skalierung und Zusatzlast dort bleiben hier unberücksichtigt, weil diese Seite den künftigen Mehrverbrauch zeitlich aufgelöst abbildet.'
        },
        {
            id: 'sb_trafo_kva', group: 'sb.anschluss', label: 'Trafo-Bemessungsleistung (Summe)', unit: 'kVA', type: 'number',
            step: 10, min: 0, max: 500000, category: 'standort', default: 1260,
            source: 'Typenschild bzw. Bestandsunterlagen der Übergabestation – Schätzwert (2 × 630 kVA), bitte ersetzen', asOf: STAND,
            help: 'Summe der Bemessungsscheinleistung der Transformatoren am Netzanschluss. 0 = Trafo nicht begrenzend. Mit cos φ ergibt sich die übertragbare Wirkleistung.'
        },
        {
            id: 'sb_cosphi', group: 'sb.anschluss', label: 'Leistungsfaktor cos φ', unit: '', type: 'number',
            step: 0.01, min: 0.5, max: 1, category: 'annahme', default: 0.95,
            source: 'Annahme: typischer Leistungsfaktor einer Liegenschaft mit Kompensation', asOf: STAND,
            help: 'Umrechnung der Trafo-Scheinleistung (kVA) in Wirkleistung (kW): P = S · cos φ.',
            abgeleitet: function (s) { var kva = v(s, 'sb_trafo_kva'); return kva > 0 ? '≈ ' + Math.round(kva * v(s, 'sb_cosphi')).toLocaleString('de-DE') + ' kW Wirkleistung' : ''; }
        },
        {
            id: 'sb_reserve', group: 'sb.anschluss', label: 'Reserve für die Anschlussanfrage', unit: '%', type: 'number',
            step: 1, min: 0, max: 100, category: 'stellschraube', default: 15,
            source: 'Planungsannahme – Reserve für Lastwachstum und Unsicherheit der Profile', asOf: STAND,
            help: 'Benötigte Anschlussleistung = gleichzeitige Höchstlast im Betrachtungszeitraum × (1 + Reserve).'
        },
        {
            id: 'sb_vorlauf', group: 'sb.anschluss', label: 'Vorlaufzeit der Anschlussanfrage', unit: 'Jahre', type: 'number',
            step: 0.5, min: 0, max: 10, category: 'annahme', default: 2,
            source: 'Annahme: Bearbeitung durch den VNB, Planung und Bau einer Netzverstärkung in der Mittelspannung', asOf: STAND,
            help: 'Zeit von der Netzanschlussanfrage beim Verteilnetzbetreiber bis zur Inbetriebnahme der erhöhten Anschlussleistung. Späteste Anfrage = erstes Jahr mit Überschreitung − Vorlaufzeit.'
        },
        {
            id: 'sb_ampel_gelb', group: 'sb.anschluss', label: 'Ampel gelb ab Auslastung', unit: '%', type: 'number',
            step: 1, min: 50, max: 100, category: 'annahme', default: 90,
            source: 'Annahme: Warnschwelle vor Erreichen der Anschlussgrenze', asOf: STAND,
            help: 'Grün unter dieser Auslastung der maßgeblichen Grenze, gelb bis 100 %, rot darüber.'
        },
        {
            id: 'sb_feiertage', group: 'sb.standort', label: 'Feiertage', type: 'select', category: 'standort', default: 'ni',
            options: [
                { value: 'ni', label: 'Niedersachsen (Referenz)' },
                { value: 'bund', label: 'nur bundesweite Feiertage' }
            ],
            source: 'Referenzstandort Hannover – Feiertage Niedersachsen (inkl. Reformationstag)', asOf: STAND,
            help: 'Bestimmt Werktage, Samstage und Sonn-/Feiertage der Profile neuer Verbraucher (Gebäude, E-Mobilität, Betriebszeiten). 24.–31.12. gelten wie Sonntage.'
        }
    ]);

    /* ---------- Ausbaupfad (#52) ---------- */
    P.registerGroups({ 'sb.ausbau': { label: 'Ausbaupfad', tab: 'tab-verbraucher' } });
    registriere([
        {
            id: 'sb_jahr_start', group: 'sb.ausbau', label: 'Ausbaupfad von', unit: '', type: 'number', step: 1, min: 2020, max: 2080,
            category: 'stellschraube', default: 2027, source: 'Betrachtungszeitraum der Untersuchung', asOf: STAND,
            help: 'Erstes Ausbaujahr der Auswertung. Verbraucher mit früherem Startjahr sind ab diesem Jahr enthalten.'
        },
        {
            id: 'sb_jahr_ende', group: 'sb.ausbau', label: 'Ausbaupfad bis', unit: '', type: 'number', step: 1, min: 2020, max: 2100,
            category: 'stellschraube', default: 2040, source: 'Betrachtungszeitraum der Untersuchung', asOf: STAND,
            help: 'Letztes Ausbaujahr der Auswertung (höchstens 40 Jahre nach dem Startjahr).'
        },
        {
            id: 'sb_bezugsjahr', group: 'sb.ausbau', label: 'Bezugsjahr für die Übergabe', unit: '', type: 'number', step: 1, min: 2020, max: 2100,
            category: 'stellschraube',
            default: function (s) {
                var V = root.SBVerbraucher;
                return V ? V.bezugsjahrAuto(s && s.verbraucher, v(s, 'sb_jahr_start')) : 2027;
            },
            source: 'Vorgabe: erstes Jahr, in dem alle aktiven Verbraucher in Betrieb sind (entschieden 10.12.2026)', asOf: '2026-12-10',
            help: 'Der Lastgang dieses Ausbaujahres wird an den PV-Campus übergeben und gilt dort für den gesamten Betrachtungszeitraum.'
        }
    ]);

    /* ---------- Wetter (#53) ---------- */
    P.registerGroups({ 'sb.waerme': { label: 'Wärme – gemeinsame Annahmen', tab: 'tab-waerme' } });
    registriere([
        {
            id: 'sb_temp_verschiebung', group: 'sb.waerme', label: 'Temperaturverschiebung (Auslegungsfall)', unit: 'K', type: 'number',
            step: 0.5, min: -15, max: 10, category: 'stellschraube', default: 0,
            source: 'Referenz: typisches Jahr Hannover (PVGIS-TMY) ohne Verschiebung', asOf: STAND,
            help: 'Verschiebt die Außentemperatur jeder Stunde. −3 K bilden ein deutlich kälteres Jahr bzw. eine Kältewoche ab, damit die Spitze der Wärmepumpen nicht unterschätzt wird. Der Jahreswärmebedarf wird gegen das unverschobene Jahr kalibriert und steigt im kalten Jahr entsprechend.'
        },
        {
            id: 'sb_strompreis_wp', group: 'sb.waerme', label: 'Strompreis für Wärmepumpen (Grenzpreis)', unit: 'ct/kWh', type: 'number',
            step: 0.1, min: 0, max: 200, category: 'annahme', default: 22,
            source: 'Annahme: Energie, Netzentgelt-Arbeitspreis, Umlagen und Stromsteuer je zusätzlicher kWh, netto', asOf: STAND,
            help: 'Bewertet den Strom von WP und Heizstab in den Wärmekosten und steuert die kostengeführte Betriebsweise (Grenzkosten WP = Strompreis / COP).'
        },
        {
            id: 'sb_co2_preis', group: 'sb.waerme', label: 'CO₂-Preis Brennstoffe', unit: '€/t', type: 'number',
            step: 1, min: 0, max: 1000, category: 'annahme', default: 65,
            source: 'Annahme: BEHG-Preiskorridor 2026 (55–65 €/t), ab dem Übergang in den EU-ETS 2 marktbasiert', asOf: STAND,
            help: 'Aufschlag auf Erdgas und Heizöl über die Brennstoffemissionsfaktoren (Erdgas 0,201, Heizöl 0,266 kg/kWh Hi).'
        },
        {
            id: 'sb_co2_strom', group: 'sb.waerme', label: 'CO₂-Faktor Strom (Netzbezug)', unit: 'kg/kWh', type: 'number',
            step: 0.001, min: 0, max: 1.5, category: 'annahme', default: 0.363,
            source: 'Annahme: Umweltbundesamt, Emissionsfaktor Strommix Deutschland 2024 (vorläufig), sinkend erwartet', asOf: STAND,
            help: 'Für die CO₂-Bilanz von Wärmepumpe und Heizstab. Mit fortschreitendem Ausbau der Erneuerbaren sinkt der Wert.'
        }
    ]);

    /* ---------- Übergabe und PV-Überlagerung (#61) ---------- */
    P.registerGroups({ 'sb.uebergabe': { label: 'Übergabe an den PV-Campus', tab: 'tab-uebergabe' } });
    registriere([
        {
            id: 'sb_pv_ueberlagern', group: 'sb.uebergabe', label: 'PV-Anlagen des PV-Campus überlagern', type: 'bool', category: 'stellschraube', default: true, wide: true,
            source: 'Teilanlagen aus dem PV-Campus (nur gelesen), PV-Profile Hannover', asOf: STAND,
            help: 'Zeigt Eigenverbrauch, Überschuss und Netzbezug mit den PV-Teilanlagen des PV-Campus und den neuen Verbrauchern. Übergeben wird immer der Lastgang ohne PV – die PV rechnet der PV-Campus selbst.'
        }
    ]);

    /* ---------- Szenarien Worst / Best (#62) ---------- */
    P.registerGroups({ 'sb.szenarien': { label: 'Szenario-Faktoren', tab: 'tab-ausbau' } });
    var SZ_QUELLE = 'Annahme: Bandbreite für die Planungsunsicherheit, keine statistische Herleitung';
    function szParams(sz, energie, temp, start) {
        var n = sz === 'worst' ? 'Worst' : 'Best';
        return [
            { id: 'sb_sz_' + sz + '_energie', group: 'sb.szenarien', label: n + ': Energie bzw. Fahrleistung', unit: '%', type: 'number', step: 1, min: 10, max: 300,
                category: 'annahme', default: energie, source: SZ_QUELLE, asOf: STAND,
                help: 'Skaliert Wärmebedarf der Wärmepumpen, Fahrleistung der E-Fahrzeuge sowie den Verbrauch neuer Gebäude und sonstiger Verbraucher. 100 % = Eingaben wie im Szenario Likely.' },
            { id: 'sb_sz_' + sz + '_temp', group: 'sb.szenarien', label: n + ': Temperaturverschiebung', unit: 'K', type: 'number', step: 0.5, min: -15, max: 15,
                category: 'annahme', default: temp, source: SZ_QUELLE, asOf: STAND,
                help: 'Zusätzlich zur Temperaturverschiebung in Tab 3. Negativ = kälteres Jahr, höhere Spitze der Wärmepumpen.' },
            { id: 'sb_sz_' + sz + '_start', group: 'sb.szenarien', label: n + ': Startjahre verschieben', unit: 'Jahre', type: 'number', step: 1, min: -10, max: 10,
                category: 'annahme', default: start, source: SZ_QUELLE, asOf: STAND,
                help: 'Verschiebt das Startjahr aller Verbraucher: −1 = ein Jahr früher in Betrieb, +1 = ein Jahr später.' }
        ];
    }
    registriere(szParams('worst', 110, -2, -1).concat(szParams('best', 90, 1, 1)));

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
