/*
 * pv_campus_pv.js – Erzeugungsanlagen (Teilanlagen) und Ertragsprofile
 *
 * Teilanlagen (#11): Datenmodell, Vorgaben je Typ, Normalisierung,
 * Ost-West-Aufteilung, Summen.
 * Ertragsprofile (#12): siehe zweiter Abschnitt.
 *
 * Rein rechnend, kein DOM. Im Browser global `PVCPV`, in Node per `require`.
 *
 * Konventionen: Azimut 0° = Süd, −90° = Ost, +90° = West (wie PVGIS „aspect“);
 * Neigung 0° = waagerecht, 90° = senkrecht (Fassade).
 */
(function (root) {
    'use strict';

    /*
     * Erzeugertypen. `art` bestimmt, woher das Erzeugungsprofil kommt:
     *   'pv'     – Ertragsprofil Referenzstandort Hannover je Neigung/Azimut (#12)
     * Spätere Erzeuger (z. B. BHKW, Wind) mit eigenem CSV-Profil erhalten eine
     * eigene `art` und einen Eintrag in ERZEUGER_ARTEN.
     */
    var TYPEN = {
        schraegdach: { label: 'Schrägdach', art: 'pv', neigung: 30, azimut: 0, investEURkWp: 1000, betriebEURkWpa: 15 },
        flachdach_sued: { label: 'Flachdach Süd (aufgeständert)', art: 'pv', neigung: 15, azimut: 0, investEURkWp: 950, betriebEURkWpa: 15 },
        flachdach_ow: { label: 'Flachdach Ost-West', art: 'pv', neigung: 10, azimut: -90, investEURkWp: 900, betriebEURkWpa: 15, ostWest: true },
        fassade: { label: 'Fassade', art: 'pv', neigung: 90, azimut: 0, investEURkWp: 1500, betriebEURkWpa: 15 },
        carport: { label: 'Carport', art: 'pv', neigung: 10, azimut: 0, investEURkWp: 1600, betriebEURkWpa: 18 },
        freiflaeche: { label: 'Freifläche', art: 'pv', neigung: 20, azimut: 0, investEURkWp: 700, betriebEURkWpa: 12 }
    };
    var TYP_ORDER = ['schraegdach', 'flachdach_sued', 'flachdach_ow', 'fassade', 'carport', 'freiflaeche'];

    var ERZEUGER_ARTEN = {
        pv: { label: 'Photovoltaik', profil: 'Ertragsprofil Referenzstandort Hannover' }
    };

    var QUELLE_INVEST = 'Annahme: typische Nettopreise 2026 für Anlagen 100 kWp – 1 MWp je Bauform; durch Angebot/Kostenschätzung ersetzen';

    /*
     * Feldbeschreibung einer Teilanlage (Reihenfolge = Anzeige).
     * cat: Parameter-Kategorie (für Farbe und Report)
     */
    var FELDER = [
        { key: 'name', label: 'Bezeichnung', type: 'text', cat: 'standort' },
        { key: 'gebaeude', label: 'Gebäude / Fläche', type: 'text', cat: 'standort' },
        { key: 'typ', label: 'Typ', type: 'select', cat: 'standort' },
        { key: 'kWp', label: 'Leistung', unit: 'kWp', type: 'number', min: 0.1, max: 100000, step: 1, cat: 'stellschraube' },
        { key: 'neigung', label: 'Neigung', unit: '°', type: 'number', min: 0, max: 90, step: 1, cat: 'standort' },
        { key: 'azimut', label: 'Azimut (0° = Süd, −90° = Ost)', unit: '°', type: 'number', min: -180, max: 180, step: 1, cat: 'standort' },
        { key: 'dcac', label: 'DC/AC-Verhältnis', unit: '', type: 'number', min: 0.5, max: 2, step: 0.01, cat: 'stellschraube',
            help: 'Modulleistung ÷ Wechselrichterleistung. Über 1 wird die AC-Leistung bei Spitzen gekappt.' },
        { key: 'verluste', label: 'Systemverluste', unit: '%', type: 'number', min: 0, max: 50, step: 0.5, cat: 'annahme',
            help: 'Kabel, Wechselrichter, Verschmutzung, Mismatch (PVGIS-Standard 14 %). Performance Ratio ≈ 100 % − Verluste.' },
        { key: 'verschattung', label: 'Pauschale Verschattung', unit: '%', type: 'number', min: 0, max: 80, step: 0.5, cat: 'standort' },
        { key: 'degradation', label: 'Degradation', unit: '%/a', type: 'number', min: 0, max: 3, step: 0.05, cat: 'annahme' },
        { key: 'ibnJahr', label: 'Inbetriebnahmejahr', unit: '', type: 'number', min: 2020, max: 2060, step: 1, cat: 'stellschraube' },
        { key: 'investModus', label: 'Investition angeben als', type: 'select', cat: 'stellschraube',
            options: [{ value: 'kwp', label: '€/kWp' }, { value: 'gesamt', label: 'Gesamtbetrag €' }] },
        { key: 'investEURkWp', label: 'Investition spezifisch', unit: '€/kWp', type: 'number', min: 0, max: 10000, step: 10, cat: 'stellschraube' },
        { key: 'investGesamt', label: 'Investition gesamt', unit: '€', type: 'number', min: 0, max: 1e9, step: 1000, cat: 'stellschraube' },
        { key: 'betriebEURkWpa', label: 'Betriebskosten', unit: '€/(kWp·a)', type: 'number', min: 0, max: 200, step: 0.5, cat: 'annahme' }
    ];
    var FELD = {};
    FELDER.forEach(function (f) { FELD[f.key] = f; });

    var zaehler = 0;
    function neueId() {
        zaehler++;
        return 'a' + Date.now().toString(36) + zaehler.toString(36) + Math.floor(Math.random() * 1296).toString(36);
    }

    /** Neue Teilanlage mit Vorgaben des Typs. */
    function createAnlage(typ, opts) {
        typ = TYPEN[typ] ? typ : 'schraegdach';
        var t = TYPEN[typ];
        opts = opts || {};
        var kWp = opts.kWp || 100;
        return normalizeAnlage(Object.assign({
            id: neueId(),
            name: opts.name || t.label,
            gebaeude: '',
            typ: typ,
            aktiv: true,
            kWp: kWp,
            neigung: t.neigung,
            azimut: t.azimut,
            dcac: 1.1,
            verluste: 14,
            verschattung: 0,
            degradation: 0.4,
            ibnJahr: opts.ibnJahr || 2026,
            investModus: 'kwp',
            investEURkWp: t.investEURkWp,
            investGesamt: Math.round(t.investEURkWp * kWp),
            betriebEURkWpa: t.betriebEURkWpa
        }, opts));
    }

    function zahl(v, d) {
        var n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
        return isFinite(n) ? n : d;
    }

    function clamp(v, f) {
        if (f.min !== undefined && v < f.min) v = f.min;
        if (f.max !== undefined && v > f.max) v = f.max;
        return v;
    }

    /** Ergänzt fehlende Felder, begrenzt Zahlen auf gültige Bereiche. */
    function normalizeAnlage(a) {
        a = Object.assign({}, a || {});
        if (!TYPEN[a.typ]) a.typ = 'schraegdach';
        var t = TYPEN[a.typ];
        if (!a.id) a.id = neueId();
        a.name = a.name === undefined || a.name === null ? t.label : String(a.name);
        a.gebaeude = a.gebaeude === undefined || a.gebaeude === null ? '' : String(a.gebaeude);
        a.aktiv = a.aktiv !== false;
        var vorgaben = { kWp: 100, neigung: t.neigung, azimut: t.azimut, dcac: 1.1, verluste: 14, verschattung: 0, degradation: 0.4, ibnJahr: 2026,
            investEURkWp: t.investEURkWp, betriebEURkWpa: t.betriebEURkWpa };
        Object.keys(vorgaben).forEach(function (k) { a[k] = clamp(zahl(a[k], vorgaben[k]), FELD[k]); });
        if (a.investModus !== 'gesamt') a.investModus = 'kwp';
        a.investGesamt = clamp(zahl(a.investGesamt, Math.round(a.investEURkWp * a.kWp)), FELD.investGesamt);
        return a;
    }

    /** Liefert eine Fehlermeldung zu einem Feldwert oder null. */
    function validateFeld(key, raw) {
        var f = FELD[key];
        if (!f || f.type !== 'number') return null;
        var n = zahl(raw, NaN);
        if (!isFinite(n)) return 'Bitte eine Zahl eingeben.';
        if (f.min !== undefined && n < f.min) return 'Mindestens ' + f.min + (f.unit ? ' ' + f.unit : '');
        if (f.max !== undefined && n > f.max) return 'Höchstens ' + f.max + (f.unit ? ' ' + f.unit : '');
        return null;
    }

    /**
     * Setzt ein Feld. Beim Typwechsel werden Neigung, Azimut und spezifische
     * Kosten auf die Vorgaben des neuen Typs gesetzt.
     * @returns {{ok:boolean, error:(string|null)}}
     */
    function setFeld(a, key, raw) {
        var f = FELD[key];
        if (key === 'aktiv') { a.aktiv = !!raw; return { ok: true, error: null }; }
        if (!f) return { ok: false, error: 'Unbekanntes Feld ' + key };
        if (f.type === 'number') {
            var err = validateFeld(key, raw);
            if (err) return { ok: false, error: err };
            a[key] = zahl(raw, a[key]);
            if (key === 'investEURkWp' || (key === 'kWp' && a.investModus === 'kwp')) a.investGesamt = Math.round(a.investEURkWp * a.kWp);
            if (key === 'investGesamt' && a.kWp > 0) a.investEURkWp = Math.round(a.investGesamt / a.kWp * 100) / 100;
            if (key === 'kWp' && a.investModus === 'gesamt' && a.kWp > 0) a.investEURkWp = Math.round(a.investGesamt / a.kWp * 100) / 100;
            return { ok: true, error: null };
        }
        if (key === 'typ') {
            if (!TYPEN[raw]) return { ok: false, error: 'Unbekannter Typ' };
            var t = TYPEN[raw];
            a.typ = raw;
            a.neigung = t.neigung; a.azimut = t.azimut;
            a.investEURkWp = t.investEURkWp; a.betriebEURkWpa = t.betriebEURkWpa;
            if (a.investModus === 'kwp') a.investGesamt = Math.round(a.investEURkWp * a.kWp);
            return { ok: true, error: null };
        }
        if (key === 'investModus') { a.investModus = raw === 'gesamt' ? 'gesamt' : 'kwp'; return { ok: true, error: null }; }
        a[key] = raw === null || raw === undefined ? '' : String(raw);
        return { ok: true, error: null };
    }

    function investition(a) { return a.investModus === 'gesamt' ? a.investGesamt : a.investEURkWp * a.kWp; }

    /**
     * Teilflächen für die Ertragsberechnung. Ost-West wird als zwei Flächen
     * mit je halber Leistung abgebildet (Azimut a und a + 180°).
     */
    function teilflaechen(a) {
        if (TYPEN[a.typ] && TYPEN[a.typ].ostWest) {
            var west = a.azimut + 180;
            if (west > 180) west -= 360;
            return [
                { kWp: a.kWp / 2, neigung: a.neigung, azimut: a.azimut, seite: 'Ost' },
                { kWp: a.kWp / 2, neigung: a.neigung, azimut: west, seite: 'West' }
            ];
        }
        return [{ kWp: a.kWp, neigung: a.neigung, azimut: a.azimut, seite: '' }];
    }

    /** Wechselrichter-Nennleistung (AC) in kW. */
    function acLeistung(a) { return a.kWp / a.dcac; }

    /** Summen über aktive Teilanlagen. */
    function summen(anlagen) {
        var s = { anzahl: 0, aktiv: 0, kWp: 0, kWac: 0, investEUR: 0, betriebEURa: 0 };
        (anlagen || []).forEach(function (a) {
            s.anzahl++;
            if (!a.aktiv) return;
            s.aktiv++;
            s.kWp += a.kWp;
            s.kWac += acLeistung(a);
            s.investEUR += investition(a);
            s.betriebEURa += a.betriebEURkWpa * a.kWp;
        });
        return s;
    }

    function azimutText(az) {
        var r = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest', 'Nord'];
        return r[Math.round((az + 180) / 45)];
    }

    var api = {
        TYPEN: TYPEN,
        TYP_ORDER: TYP_ORDER,
        ERZEUGER_ARTEN: ERZEUGER_ARTEN,
        FELDER: FELDER,
        FELD: FELD,
        QUELLE_INVEST: QUELLE_INVEST,
        createAnlage: createAnlage,
        normalizeAnlage: normalizeAnlage,
        validateFeld: validateFeld,
        setFeld: setFeld,
        investition: investition,
        teilflaechen: teilflaechen,
        acLeistung: acLeistung,
        summen: summen,
        azimutText: azimutText
    };

    root.PVCPV = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
