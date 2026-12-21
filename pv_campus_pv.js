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
        { key: 'name', label: 'Bezeichnung', type: 'text', cat: 'standort', stufe: 'einfach' },
        { key: 'gebaeude', label: 'Gebäude / Fläche', type: 'text', cat: 'standort', stufe: 'experte' },
        { key: 'typ', label: 'Typ', type: 'select', cat: 'standort', stufe: 'einfach' },
        { key: 'leistungModus', label: 'Leistungsangabe', type: 'select', cat: 'stellschraube', stufe: 'einfach',
            options: [{ value: 'kwp', label: 'eingeben (kWp)' }, { value: 'flaeche', label: 'aus Fläche ermitteln' }],
            help: 'Früh in der Planung ist meist nur die Fläche bekannt: Dann schätzt das Tool die installierbare Leistung aus Fläche, Neigung und Bauform (#35).' },
        { key: 'kWp', label: 'Leistung', unit: 'kWp', type: 'number', min: 0.1, max: 100000, step: 1, cat: 'stellschraube', stufe: 'einfach' },
        { key: 'flaeche', label: 'Fläche', unit: 'm²', type: 'number', min: 0, max: 10000000, step: 1, cat: 'standort', stufe: 'einfach',
            help: 'Dach-, Fassaden- oder Grundfläche der Teilanlage, z. B. aus Lageplan, Bauakte oder Luftbild. Im Modus „Leistung eingeben“ dient sie zur Plausibilitätsprüfung.' },
        { key: 'flaecheBezug', label: 'Bezug der Fläche', type: 'select', cat: 'standort', stufe: 'einfach',
            options: [{ value: 'geneigt', label: 'geneigte Dachfläche' }, { value: 'grund', label: 'Grundfläche / Draufsicht' }],
            help: 'Grundfläche (z. B. aus dem Lageplan) wird mit der Neigung auf die geneigte Dachfläche umgerechnet: Fläche ÷ cos(Neigung).' },
        { key: 'nutzbarAnteil', label: 'Nutzbarer Anteil', unit: '%', type: 'number', min: 1, max: 100, step: 1, cat: 'annahme', stufe: 'experte', optional: true,
            help: 'Anteil der Fläche, der nach Rand- und Brandschutzabständen, Dachaufbauten und Öffnungen belegt werden kann (Fassade: opaker Anteil). Leer = Vorgabe der Bauform.' },
        { key: 'leistungsdichte', label: 'Modul-Leistungsdichte', unit: 'kWp/m²', type: 'number', min: 0.05, max: 0.35, step: 0.005, cat: 'annahme', stufe: 'experte', optional: true,
            help: 'Nennleistung je m² Modulfläche (≈ Modulwirkungsgrad × 1 kW/m²). Leer = Vorgabe.' },
        { key: 'verschattungswinkel', label: 'Reihen-Verschattungswinkel', unit: '°', type: 'number', min: 5, max: 45, step: 1, cat: 'stellschraube', stufe: 'experte', optional: true,
            help: 'Nur aufgeständerte Reihen: Sonnenhöhe, bis zu der sich die Reihen nicht gegenseitig verschatten. Kleiner = größerer Reihenabstand. Leer = Vorgabe der Bauform.' },
        { key: 'modultiefe', label: 'Modultiefe je Reihe', unit: 'm', type: 'number', min: 0.5, max: 10, step: 0.01, cat: 'stellschraube', stufe: 'experte', optional: true,
            help: 'Nur aufgeständerte Reihen: Tiefe einer Modulreihe in Neigungsrichtung; bestimmt den Reihenabstand (nicht den Belegungsgrad). Leer = Vorgabe der Bauform.' },
        { key: 'neigung', label: 'Neigung', unit: '°', type: 'number', min: 0, max: 90, step: 1, cat: 'standort', stufe: 'einfach' },
        { key: 'azimut', label: 'Azimut (0° = Süd, −90° = Ost)', unit: '°', type: 'number', min: -180, max: 180, step: 1, cat: 'standort', stufe: 'einfach' },
        { key: 'dcac', label: 'DC/AC-Verhältnis', unit: '', type: 'number', min: 0.5, max: 2, step: 0.01, cat: 'stellschraube', stufe: 'experte',
            help: 'Modulleistung ÷ Wechselrichterleistung. Über 1 wird die AC-Leistung bei Spitzen gekappt.' },
        { key: 'verluste', label: 'Systemverluste', unit: '%', type: 'number', min: 0, max: 50, step: 0.5, cat: 'annahme', stufe: 'experte',
            help: 'Kabel, Wechselrichter, Verschmutzung, Mismatch (PVGIS-Standard 14 %). Performance Ratio ≈ 100 % − Verluste.' },
        { key: 'verschattung', label: 'Pauschale Verschattung', unit: '%', type: 'number', min: 0, max: 80, step: 0.5, cat: 'standort', stufe: 'experte' },
        { key: 'degradation', label: 'Degradation', unit: '%/a', type: 'number', min: 0, max: 3, step: 0.05, cat: 'annahme', stufe: 'experte' },
        { key: 'ibnJahr', label: 'Inbetriebnahmejahr', unit: '', type: 'number', min: 2020, max: 2060, step: 1, cat: 'stellschraube', stufe: 'experte' },
        { key: 'investModus', label: 'Investition angeben als', type: 'select', cat: 'stellschraube', stufe: 'einfach',
            options: [{ value: 'kwp', label: '€/kWp' }, { value: 'gesamt', label: 'Gesamtbetrag €' }, { value: 'aufstellung', label: 'Kostenaufstellung' }],
            help: 'Kostenaufstellung (#33): Investition aus Positionen (Module, Wechselrichter, Unterkonstruktion, Installation, Montage, Nebenkosten) mit Vorgaben je Bauform und Größe; Menge und Preis je Position im Expertenmodus änderbar.' },
        { key: 'investEURkWp', label: 'Investition spezifisch', unit: '€/kWp', type: 'number', min: 0, max: 10000, step: 10, cat: 'stellschraube', stufe: 'einfach' },
        { key: 'investGesamt', label: 'Investition gesamt', unit: '€', type: 'number', min: 0, max: 1e9, step: 1000, cat: 'stellschraube', stufe: 'einfach' },
        { key: 'betriebEURkWpa', label: 'Betriebskosten', unit: '€/(kWp·a)', type: 'number', min: 0, max: 200, step: 0.5, cat: 'annahme', stufe: 'experte' }
    ];
    var FELD = {};
    FELDER.forEach(function (f) { FELD[f.key] = f; });
    var INVEST_MODI = ['kwp', 'gesamt', 'aufstellung'];
    /** Felder, deren Änderung im Flächenmodus die Leistung neu bestimmt. */
    var FLAECHEN_FELDER = { flaeche: 1, neigung: 1, nutzbarAnteil: 1, leistungsdichte: 1, verschattungswinkel: 1, modultiefe: 1 };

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
        var vorgaben = feldVorgaben(a.typ);
        delete vorgaben.gebaeude;
        Object.keys(vorgaben).forEach(function (k) { a[k] = clamp(zahl(a[k], vorgaben[k]), FELD[k]); });
        if (INVEST_MODI.indexOf(a.investModus) < 0) a.investModus = 'kwp';
        a.kosten = root.PVCKosten ? root.PVCKosten.normalizeOverrides(a.kosten, 'pv') : (a.kosten && typeof a.kosten === 'object' ? a.kosten : {});
        a.investGesamt = clamp(zahl(a.investGesamt, Math.round(a.investEURkWp * a.kWp)), FELD.investGesamt);
        // Leistung aus Fläche (#35); ältere Teilanlagen bleiben im Modus „kwp“
        a.leistungModus = a.leistungModus === 'flaeche' ? 'flaeche' : 'kwp';
        a.flaeche = clamp(zahl(a.flaeche, 0), FELD.flaeche);
        a.flaecheBezug = a.flaecheBezug === 'grund' ? 'grund' : 'geneigt';
        ['nutzbarAnteil', 'leistungsdichte', 'verschattungswinkel', 'modultiefe'].forEach(function (k) {
            var n = a[k] === null || a[k] === undefined || a[k] === '' ? NaN : zahl(a[k], NaN);
            a[k] = isFinite(n) ? clamp(n, FELD[k]) : null;
        });
        var ke = a.kWpEingabe === null || a.kWpEingabe === undefined ? NaN : zahl(a.kWpEingabe, NaN);
        a.kWpEingabe = isFinite(ke) ? clamp(ke, FELD.kWp) : null;
        flaecheAnwenden(a);
        return a;
    }

    /** Vorgaben der Felder einer Teilanlage des Typs (ohne Bezeichnung und Investitionsart). */
    function feldVorgaben(typ) {
        var t = TYPEN[typ] || TYPEN.schraegdach;
        return { gebaeude: '', kWp: 100, neigung: t.neigung, azimut: t.azimut, dcac: 1.1, verluste: 14, verschattung: 0, degradation: 0.4, ibnJahr: 2026,
            investEURkWp: t.investEURkWp, betriebEURkWpa: t.betriebEURkWpa };
    }

    /* ------------------------------------------------------------------ */
    /* Leistung aus Fläche (#35)                                            */
    /* ------------------------------------------------------------------ */

    /** Vorgaben aus data/pv/flaechen.json (null, solange nicht geladen). */
    function flaechenVorgaben() {
        return (root.PVCData && root.PVCData.get && root.PVCData.get('pv/flaechen')) || (root.PVC_DATA && root.PVC_DATA['pv/flaechen']) || null;
    }

    function wert(eigen, spanne, variante) {
        if (eigen !== null && eigen !== undefined && eigen !== '') return { wert: Number(eigen), eigen: true };
        return { wert: spanne ? Number(spanne[variante || 'typ']) : NaN, eigen: false };
    }

    function rad(g) { return g * Math.PI / 180; }

    /**
     * Installierbare Leistung aus Fläche, Neigung und Bauform – reine Rechenfunktion.
     * Kette: Fläche → (geneigte Fläche) → nutzbare Fläche → Modulfläche → kWp.
     * @param {object} a  Teilanlage (typ, flaeche, flaecheBezug, neigung, nutzbarAnteil, leistungsdichte, verschattungswinkel, modultiefe)
     * @param {object} vorgaben  Inhalt von data/pv/flaechen.json
     * @param {string} [variante] 'typ' (Vorgabe) | 'min' | 'max' – Spanne für die nicht selbst gesetzten Werte
     *                 von nutzbarem Anteil und Leistungsdichte
     * @returns {{ok, grund?, kWp, flaecheM2, aufstellung, geneigtM2, nutzbarAnteil, nutzbarM2, gcr, reihenabstandM,
     *            modulflaecheM2, leistungsdichte, kWpJeM2, annahmen}}
     */
    function kwpAusFlaeche(a, vorgaben, variante) {
        var V = vorgaben || flaechenVorgaben();
        if (!V || !V.bauformen) return { ok: false, grund: 'Vorgaben für die Flächenschätzung nicht geladen' };
        var b = V.bauformen[a.typ];
        if (!b) return { ok: false, grund: 'Keine Flächenvorgaben für den Typ ' + a.typ };
        var F = Number(a.flaeche);
        if (!(F > 0)) return { ok: false, grund: 'Fläche eingeben' };
        var vari = variante || 'typ';
        var nA = wert(a.nutzbarAnteil, b.nutzbar, vari), dI = wert(a.leistungsdichte, V.leistungsdichte, vari);
        var out = { ok: true, flaecheM2: F, aufstellung: b.aufstellung, flaecheText: b.flaeche, bezug: 'geneigt', geneigtM2: F, gcr: 1, reihenabstandM: null,
            nutzbarAnteil: nA.wert / 100, leistungsdichte: dI.wert, annahmen: [] };
        out.annahmen.push({ key: 'nutzbarAnteil', label: b.aufstellung === 'fassade' ? 'Opaker Anteil' : 'Nutzbarer Anteil', wert: nA.wert, einheit: '%', eigen: nA.eigen, spanne: b.nutzbar, text: b.nutzbarText, quelle: b.quelle });
        out.annahmen.push({ key: 'leistungsdichte', label: 'Modul-Leistungsdichte', wert: dI.wert, einheit: 'kWp/m²', eigen: dI.eigen, spanne: V.leistungsdichte, quelle: V.leistungsdichte.quelle });
        var n = Number(a.neigung) || 0;
        if (b.aufstellung === 'parallel' && a.flaecheBezug === 'grund' && n < 89) {
            out.bezug = 'grund';
            out.geneigtM2 = F / Math.cos(rad(n));
        }
        out.nutzbarM2 = out.geneigtM2 * out.nutzbarAnteil;
        if (b.aufstellung === 'reihen') {
            var al = wert(a.verschattungswinkel, b.verschattungswinkel, 'typ'), L = wert(a.modultiefe, b.modultiefe ? { typ: b.modultiefe } : null, 'typ');
            var beta = rad(n), alpha = rad(al.wert);
            var k = Math.cos(beta) + Math.sin(beta) / Math.tan(alpha);                  // Reihenabstand je Meter Modultiefe
            out.gcr = 1 / k;
            out.reihenabstandM = L.wert * k;
            out.modultiefeM = L.wert; out.verschattungswinkel = al.wert; out.modulneigung = n;
            out.annahmen.push({ key: 'verschattungswinkel', label: 'Reihen-Verschattungswinkel', wert: al.wert, einheit: '°', eigen: al.eigen, spanne: b.verschattungswinkel, text: b.verschattungswinkelText, quelle: b.quelle });
            out.annahmen.push({ key: 'modultiefe', label: 'Modultiefe je Reihe', wert: L.wert, einheit: 'm', eigen: L.eigen, text: b.modultiefeText, quelle: b.quelle });
        } else if (b.aufstellung === 'ost-west') {
            out.gcr = Number(b.belegungsgrad.typ);
            out.annahmen.push({ key: 'belegungsgrad', label: 'Belegungsgrad Ost-West', wert: out.gcr, einheit: '', eigen: false, spanne: b.belegungsgrad, text: b.belegungsgradText, quelle: b.quelle });
        }
        out.modulflaecheM2 = out.nutzbarM2 * out.gcr;
        out.kWp = out.modulflaecheM2 * out.leistungsdichte;
        out.kWpJeM2 = out.kWp / F;
        if (!(out.kWp > 0)) return { ok: false, grund: 'Ergebnis 0 kWp – Annahmen prüfen' };
        return out;
    }

    /** Typische, kleinste und größte Leistung aus der Fläche (Spanne der nicht selbst gesetzten Annahmen). */
    function flaechenSpanne(a, vorgaben) {
        var t = kwpAusFlaeche(a, vorgaben, 'typ');
        if (!t.ok) return null;
        return { typ: t.kWp, min: kwpAusFlaeche(a, vorgaben, 'min').kWp, max: kwpAusFlaeche(a, vorgaben, 'max').kWp };
    }

    /** Im Flächenmodus: kWp aus der Fläche übernehmen (gerundet auf 0,1 kWp) und Investition nachführen. */
    function flaecheAnwenden(a, vorgaben) {
        if (a.leistungModus !== 'flaeche') return null;
        var r = kwpAusFlaeche(a, vorgaben);
        if (!r.ok) return r;
        a.kWp = clamp(Math.round(r.kWp * 10) / 10, FELD.kWp);
        if (a.investModus === 'kwp') a.investGesamt = Math.round(a.investEURkWp * a.kWp);
        else if (a.investModus === 'gesamt' && a.kWp > 0) a.investEURkWp = Math.round(a.investGesamt / a.kWp * 100) / 100;
        return r;
    }

    /**
     * Plausibilität im kWp-Modus: Ist eine Fläche hinterlegt, Vergleich der
     * eingegebenen Leistung mit dem Flächenpotenzial.
     * @returns {null|{kWpJeM2, potenzial:{typ,min,max}, ueberTyp:boolean, ueberMax:boolean}}
     */
    function plausibilitaet(a, vorgaben) {
        if (a.leistungModus === 'flaeche' || !(Number(a.flaeche) > 0)) return null;
        var sp = flaechenSpanne(a, vorgaben);
        return { kWpJeM2: a.kWp / a.flaeche, potenzial: sp, ueberTyp: !!sp && a.kWp > sp.typ * 1.0005, ueberMax: !!sp && a.kWp > sp.max * 1.0005 };
    }

    /**
     * Expertenfelder einer Teilanlage, die von der Vorgabe ihres Typs abweichen
     * (#32) – im einfachen Modus ausgeblendet, daher als Hinweis gezeigt.
     * @returns {Array<{key, label}>}
     */
    function expertenAbweichungen(a) {
        var v = feldVorgaben(a && a.typ);
        return FELDER.filter(function (f) {
            if (f.stufe === 'experte' && f.optional) return a.leistungModus === 'flaeche' && a[f.key] !== null && a[f.key] !== undefined;
            if (f.stufe !== 'experte' || !(f.key in v)) return false;
            return f.type === 'number' ? Math.abs(Number(a[f.key]) - v[f.key]) > 1e-9 : String(a[f.key] || '') !== String(v[f.key]);
        }).map(function (f) { return { key: f.key, label: f.label }; }).concat(
            a && a.investModus === 'aufstellung' && a.kosten && Object.keys(a.kosten).length
                ? [{ key: 'kosten', label: 'Kostenaufstellung (' + Object.keys(a.kosten).length + ' Position' + (Object.keys(a.kosten).length > 1 ? 'en' : '') + ')' }] : []);
    }

    /** Liefert eine Fehlermeldung zu einem Feldwert oder null. */
    function validateFeld(key, raw) {
        var f = FELD[key];
        if (!f || f.type !== 'number') return null;
        if (f.optional && (raw === '' || raw === null || raw === undefined)) return null;  // leer = Vorgabe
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
        if (key === 'kWp' && a.leistungModus === 'flaeche') return { ok: false, error: 'Im Modus „aus Fläche ermitteln“ wird die Leistung berechnet.' };
        if (f.type === 'number') {
            var err = validateFeld(key, raw);
            if (err) return { ok: false, error: err };
            if (f.optional && (raw === '' || raw === null || raw === undefined)) a[key] = null;
            else a[key] = zahl(raw, a[key]);
            if (FLAECHEN_FELDER[key]) { flaecheAnwenden(a); return { ok: true, error: null }; }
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
            a.kosten = {};                                                               // Kostenvorgaben je Bauform
            a.nutzbarAnteil = null; a.verschattungswinkel = null; a.modultiefe = null;   // Vorgaben je Bauform
            if (a.investModus === 'kwp') a.investGesamt = Math.round(a.investEURkWp * a.kWp);
            flaecheAnwenden(a);
            return { ok: true, error: null };
        }
        if (key === 'investModus') { a.investModus = INVEST_MODI.indexOf(raw) >= 0 ? raw : 'kwp'; return { ok: true, error: null }; }
        if (key === 'flaecheBezug') { a.flaecheBezug = raw === 'grund' ? 'grund' : 'geneigt'; flaecheAnwenden(a); return { ok: true, error: null }; }
        if (key === 'leistungModus') {
            var neu = raw === 'flaeche' ? 'flaeche' : 'kwp';
            if (neu === a.leistungModus) return { ok: true, error: null };
            if (neu === 'flaeche') {
                a.kWpEingabe = a.kWp;                                                    // eingegebene Leistung merken
                a.leistungModus = 'flaeche';
                flaecheAnwenden(a);
            } else {
                a.leistungModus = 'kwp';
                if (a.kWpEingabe !== null && a.kWpEingabe !== undefined) a.kWp = a.kWpEingabe;
                a.kWpEingabe = null;
                if (a.investModus === 'kwp') a.investGesamt = Math.round(a.investEURkWp * a.kWp);
                else if (a.investModus === 'gesamt' && a.kWp > 0) a.investEURkWp = Math.round(a.investGesamt / a.kWp * 100) / 100;
            }
            return { ok: true, error: null };
        }
        a[key] = raw === null || raw === undefined ? '' : String(raw);
        return { ok: true, error: null };
    }

    /**
     * Investition einer Teilanlage (netto, €). Modus „Kostenaufstellung“ (#33): Summe der
     * Positionen; solange die Kostendaten fehlen, ersatzweise der €/kWp-Wert.
     */
    function investition(a, variante) {
        if (a.investModus === 'gesamt') return a.investGesamt;
        if (a.investModus === 'aufstellung' && root.PVCKosten) {
            var s = root.PVCKosten.summePV(a, variante);
            if (s !== null) return s;
        }
        return a.investEURkWp * a.kWp;
    }

    /** Überschreibt Menge oder Preis einer Kostenposition (leer = Vorgabe). */
    function setKosten(a, posId, feld, raw) {
        if (!root.PVCKosten) return { ok: false, error: 'Kostenmodul fehlt' };
        a.kosten = a.kosten || {};
        return root.PVCKosten.setOverride(a.kosten, posId, feld, raw);
    }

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
        feldVorgaben: feldVorgaben,
        flaechenVorgaben: flaechenVorgaben,
        kwpAusFlaeche: kwpAusFlaeche,
        flaechenSpanne: flaechenSpanne,
        flaecheAnwenden: flaecheAnwenden,
        plausibilitaet: plausibilitaet,
        expertenAbweichungen: expertenAbweichungen,
        setFeld: setFeld,
        investition: investition,
        setKosten: setKosten,
        INVEST_MODI: INVEST_MODI,
        teilflaechen: teilflaechen,
        acLeistung: acLeistung,
        summen: summen,
        azimutText: azimutText
    };

    root.PVCPV = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ====================================================================== */
/* Ertragsprofile Referenzstandort Hannover (#12)                           */
/* ====================================================================== */
/*
 * Quelle 1 (Ziel): PVGIS-Profile aus data/pv/hannover/ (tools/build_pv_profiles.py),
 *   Wh je kWp und Stunde eines typischen Jahres, Raster Neigung × Azimut,
 *   Zwischenwerte bilinear interpoliert.
 * Quelle 2 (Rückfall): eingebautes Ersatzmodell (Sonnenstand, Monatssummen der
 *   Globalstrahlung, Erbs/Hay-Davies), solange die PVGIS-Dateien fehlen –
 *   in Oberfläche und Report deutlich als Näherung gekennzeichnet.
 * Zeitbasis immer MEZ ohne Sommerzeit, 8.760 Stunden, Index 0 = 01.01. 00–01 Uhr.
 */
(function (root) {
    'use strict';
    var A = root.PVCPV;
    var STUNDEN = 8760;
    var HANNOVER = { name: 'Hannover', lat: 52.374, lon: 9.738 };
    var TAGE_MONAT = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    var MONAT_JE_STUNDE = (function () {
        var m = new Uint8Array(STUNDEN), i = 0;
        for (var k = 0; k < 12; k++) for (var d = 0; d < TAGE_MONAT[k] * 24; d++) m[i++] = k;
        return m;
    })();

    function getterStandard(n) { return root.PVCData ? root.PVCData.get(n) : null; }

    /* ---------- Ersatzmodell ---------- */

    // Monatssummen Globalstrahlung horizontal [kWh/m²] und Monatsmittel Lufttemperatur [°C] für Hannover
    // (Näherung aus langjährigen Mittelwerten; nur bis zum Vorliegen der PVGIS-Profile verwendet).
    var ERSATZ = {
        ghiMonat: [20, 38, 80, 122, 155, 160, 157, 135, 92, 55, 24, 16],
        taMonat: [1.5, 2.5, 5.5, 9.5, 14, 16.5, 18.5, 18, 14.5, 10, 5.5, 2.5],
        albedo: 0.2,
        seed: 52374
    };

    function mulberry32(a) {
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    var wetterCache = null;
    /** Stündliche Strahlungskomponenten des Ersatzmodells (einmalig berechnet). */
    function ersatzWetter() {
        if (wetterCache) return wetterCache;
        var rad = Math.PI / 180, phi = HANNOVER.lat * rad;
        var cosZ = new Float64Array(STUNDEN), azS = new Float64Array(STUNDEN), g0 = new Float64Array(STUNDEN), g0n = new Float64Array(STUNDEN);
        for (var d = 0; d < 365; d++) {
            var n = d + 1;
            var B = 2 * Math.PI * (n - 1) / 365;
            var eot = 229.18 * (0.000075 + 0.001868 * Math.cos(B) - 0.032077 * Math.sin(B) - 0.014615 * Math.cos(2 * B) - 0.04089 * Math.sin(2 * B));
            var decl = 23.45 * rad * Math.sin(2 * Math.PI * (284 + n) / 365);
            var e0 = 1367 * (1 + 0.033 * Math.cos(2 * Math.PI * n / 365));
            for (var h = 0; h < 24; h++) {
                var i = d * 24 + h;
                var tSolar = (h + 0.5) - 1 + HANNOVER.lon / 15 + eot / 60;     // MEZ → UTC → wahre Ortszeit
                var w = 15 * (tSolar - 12) * rad;
                var cz = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(w);
                cosZ[i] = cz;
                var sz = Math.sqrt(Math.max(0, 1 - cz * cz));
                var c = sz > 1e-6 ? (cz * Math.sin(phi) - Math.sin(decl)) / (sz * Math.cos(phi)) : 1;
                azS[i] = (w < 0 ? -1 : 1) * Math.acos(Math.max(-1, Math.min(1, c)));   // 0 = Süd, + = West
                g0[i] = cz > 0 ? e0 * cz : 0;
                g0n[i] = e0;
            }
        }
        // Tagesklarheit: Zufallsfolge (fest), je Monat auf die Monatssumme skaliert
        var rnd = mulberry32(ERSATZ.seed);
        var ktTag = new Float64Array(365);
        var ghi = new Float64Array(STUNDEN);
        var t0 = 0;
        for (var m = 0; m < 12; m++) {
            var tage = TAGE_MONAT[m];
            var h0 = new Float64Array(tage);
            var summeH0 = 0;
            for (var dd = 0; dd < tage; dd++) {
                for (var hh = 0; hh < 24; hh++) h0[dd] += g0[(t0 + dd) * 24 + hh];
                summeH0 += h0[dd];
                ktTag[t0 + dd] = 0.25 + 1.5 * Math.pow(rnd(), 0.8);
            }
            var ziel = ERSATZ.ghiMonat[m] * 1000;
            for (var it = 0; it < 8; it++) {           // skalieren mit Obergrenze kt ≤ 0,78
                var ist = 0;
                for (dd = 0; dd < tage; dd++) ist += ktTag[t0 + dd] * h0[dd];
                var f = ziel / ist;
                for (dd = 0; dd < tage; dd++) ktTag[t0 + dd] = Math.min(0.78, ktTag[t0 + dd] * f);
            }
            for (dd = 0; dd < tage; dd++) for (hh = 0; hh < 24; hh++) {
                var k = (t0 + dd) * 24 + hh;
                ghi[k] = ktTag[t0 + dd] * g0[k];
            }
            t0 += tage;
        }
        var dhi = new Float64Array(STUNDEN), dni = new Float64Array(STUNDEN), ta = new Float64Array(STUNDEN);
        for (var j = 0; j < STUNDEN; j++) {
            var kt = ktTag[Math.floor(j / 24)];
            var fd = kt <= 0.22 ? 1 - 0.09 * kt : kt <= 0.8 ? 0.9511 - 0.1604 * kt + 4.388 * kt * kt - 16.638 * Math.pow(kt, 3) + 12.336 * Math.pow(kt, 4) : 0.165;
            if (cosZ[j] < 0.087) fd = 1;                 // tiefer Sonnenstand: nur diffus
            dhi[j] = ghi[j] * fd;
            dni[j] = cosZ[j] > 0.087 ? (ghi[j] - dhi[j]) / cosZ[j] : 0;
            ta[j] = ERSATZ.taMonat[MONAT_JE_STUNDE[j]];
        }
        wetterCache = { cosZ: cosZ, azS: azS, g0n: g0n, ghi: ghi, dhi: dhi, dni: dni, ta: ta };
        return wetterCache;
    }

    var ersatzCache = {};
    /** Ersatzprofil Wh je kWp und Stunde (loss = 0 %) für Neigung/Azimut in Grad. */
    function ersatzProfil(neigung, azimut) {
        var key = neigung + '/' + azimut;
        if (ersatzCache[key]) return ersatzCache[key];
        var W = ersatzWetter(), rad = Math.PI / 180;
        var b = neigung * rad, g = azimut * rad, cb = Math.cos(b), sb = Math.sin(b);
        var out = new Float64Array(STUNDEN);
        for (var i = 0; i < STUNDEN; i++) {
            if (W.ghi[i] <= 0) continue;
            var cz = W.cosZ[i], sz = Math.sqrt(Math.max(0, 1 - cz * cz));
            var cosI = cz * cb + sz * sb * Math.cos(W.azS[i] - g);
            var beam = W.dni[i] * Math.max(0, cosI);
            var ai = W.dni[i] / W.g0n[i];
            var rb = cz > 0.087 ? Math.max(0, cosI) / cz : 0;
            var diff = W.dhi[i] * ((1 - ai) * (1 + cb) / 2 + ai * rb);
            var boden = W.ghi[i] * ERSATZ.albedo * (1 - cb) / 2;
            var iam = cosI > 0.05 ? Math.max(0, 1 - 0.05 * (1 / cosI - 1)) : 0;
            var poa = beam * iam + diff * 0.96 + boden * 0.9;
            var tc = W.ta[i] + 0.032 * poa;
            out[i] = Math.max(0, poa * (1 - 0.004 * (tc - 25)));
        }
        ersatzCache[key] = out;
        return out;
    }

    /* ---------- PVGIS-Raster ---------- */

    function quelle(getter) {
        getter = getter || getterStandard;
        var idx = getter('pv/hannover/index');
        if (!idx || idx.quelle !== 'pvgis' || !(idx.dateien || []).length) return { quelle: 'ersatzmodell', index: idx || null };
        var vollstaendig = (idx.dateien || []).every(function (f) { return !!getter(f); });
        return vollstaendig ? { quelle: 'pvgis', index: idx } : { quelle: 'ersatzmodell', index: idx, unvollstaendig: true };
    }

    function klammer(liste, x) {
        var l = liste.slice().sort(function (a, b) { return a - b; });
        if (x <= l[0]) return [l[0], l[0], 0];
        if (x >= l[l.length - 1]) return [l[l.length - 1], l[l.length - 1], 0];
        for (var i = 0; i < l.length - 1; i++) {
            if (x >= l[i] && x <= l[i + 1]) return [l[i], l[i + 1], (x - l[i]) / (l[i + 1] - l[i])];
        }
        return [l[0], l[0], 0];
    }

    function rasterProfil(getter, n, a) {
        var f = getter('pv/hannover/neigung_' + n);
        if (!f) throw new Error('PV-Profil Neigung ' + n + '° fehlt');
        var p = n === 0 ? f.profile['0'] : f.profile[String(a)];
        if (!p) throw new Error('PV-Profil ' + n + '°/' + a + '° fehlt');
        return p;
    }

    var profilCache = {};
    /**
     * Basisprofil (Wh je kWp und Stunde, loss = 0 %) für beliebige Neigung/Azimut.
     * @returns {{werte: Float64Array, quelle: string, hinweise: string[]}}
     */
    function basisProfil(neigung, azimut, getter) {
        getter = getter || getterStandard;
        var q = quelle(getter);
        var hinweise = [];
        var az = azimut;
        if (Math.abs(az) > 90) {
            hinweise.push('Azimut ' + Math.round(az) + '° liegt außerhalb des Rasters (−90° bis +90°); gerechnet mit ' + (az > 0 ? '+90°' : '−90°') + ' – Ertrag eher überschätzt.');
            az = az > 0 ? 90 : -90;
        }
        var key = q.quelle + '|' + neigung + '|' + az;
        if (profilCache[key]) return { werte: profilCache[key], quelle: q.quelle, hinweise: hinweise };
        var werte;
        if (q.quelle === 'ersatzmodell') {
            werte = ersatzProfil(neigung, az);
        } else {
            var tn = klammer(q.index.neigungen, neigung), ta = klammer(q.index.azimute, az);
            var teile = [];
            [[tn[0], 1 - tn[2]], [tn[1], tn[2]]].forEach(function (t) {
                if (t[1] <= 0) return;
                [[ta[0], 1 - ta[2]], [ta[1], ta[2]]].forEach(function (z) {
                    if (z[1] <= 0) return;
                    teile.push({ p: rasterProfil(getter, t[0], z[0]), w: t[1] * z[1] });
                });
            });
            werte = new Float64Array(STUNDEN);
            teile.forEach(function (t) { for (var i = 0; i < STUNDEN; i++) werte[i] += t.p[i] * t.w; });
        }
        profilCache[key] = werte;
        return { werte: werte, quelle: q.quelle, hinweise: hinweise };
    }

    /**
     * Stündliche AC-Erzeugung einer Teilanlage (kWh je Stunde).
     * Profil × kWp × (1 − Verluste) × (1 − Verschattung) × Standortfaktor × Degradation,
     * anschließend Kappung auf die Wechselrichterleistung (kWp ÷ DC/AC).
     * @param {object} a  Teilanlage
     * @param {object} [opt] { standortfaktor, betriebsjahr (1 = erstes Jahr), getter }
     */
    function anlagenErtrag(a, opt) {
        opt = opt || {};
        var sf = opt.standortfaktor === undefined ? 1 : opt.standortfaktor;
        var jahr = Math.max(1, opt.betriebsjahr || 1);
        var deg = Math.pow(1 - a.degradation / 100, jahr - 1);
        var faktor = (1 - a.verluste / 100) * (1 - a.verschattung / 100) * sf * deg / 1000;
        var dc = new Float64Array(STUNDEN);
        var hinweise = [], q = null;
        A.teilflaechen(a).forEach(function (t) {
            var b = basisProfil(t.neigung, t.azimut, opt.getter);
            q = b.quelle;
            hinweise = hinweise.concat(b.hinweise);
            for (var i = 0; i < STUNDEN; i++) dc[i] += b.werte[i] * t.kWp * faktor;
        });
        var pac = A.acLeistung(a);
        var ac = new Float64Array(STUNDEN), monate = new Float64Array(12);
        var summeDC = 0, summeAC = 0;
        for (var i = 0; i < STUNDEN; i++) {
            ac[i] = Math.min(dc[i], pac);
            summeDC += dc[i];
            summeAC += ac[i];
            monate[MONAT_JE_STUNDE[i]] += ac[i];
        }
        return {
            id: a.id, stunden: ac, quelle: q, hinweise: hinweise,
            dcKWh: summeDC, ertragKWh: summeAC, kappungKWh: summeDC - summeAC,
            spezKWhkWp: a.kWp > 0 ? summeAC / a.kWp : 0,
            monate: Array.prototype.slice.call(monate)
        };
    }

    /** Erzeugung aller aktiven Teilanlagen im Betriebsjahr (Standard: Jahr 1). */
    function erzeugung(anlagen, opt) {
        opt = opt || {};
        var q = quelle(opt.getter);
        var gesamt = new Float64Array(STUNDEN), monate = new Array(12).fill(0);
        var liste = [], summe = 0, kWp = 0, kappung = 0;
        (anlagen || []).forEach(function (a) {
            if (!a.aktiv) return;
            var r = anlagenErtrag(a, opt);
            liste.push(r);
            for (var i = 0; i < STUNDEN; i++) gesamt[i] += r.stunden[i];
            for (var m = 0; m < 12; m++) monate[m] += r.monate[m];
            summe += r.ertragKWh; kWp += a.kWp; kappung += r.kappungKWh;
        });
        var peak = 0;
        for (var j = 0; j < STUNDEN; j++) if (gesamt[j] > peak) peak = gesamt[j];
        return {
            quelle: q.quelle, unvollstaendig: !!q.unvollstaendig, index: q.index,
            standort: HANNOVER, anlagen: liste, stunden: gesamt, monate: monate,
            ertragKWh: summe, kWp: kWp, spezKWhkWp: kWp > 0 ? summe / kWp : 0, kappungKWh: kappung, spitzeKW: peak
        };
    }

    /** Kurzbeschreibung der Datengrundlage für Oberfläche und Report. */
    function quelltext(erz) {
        if (!erz) return '';
        if (erz.quelle === 'pvgis' && erz.index) {
            var p = erz.index.pvgis || {};
            return 'PVGIS (' + (p.version || 'JRC') + ', ' + (p.raddatabase || '') + '), typisches Jahr, Referenzstandort Hannover – erzeugt ' + (erz.index.erzeugt || '');
        }
        return 'Ersatzmodell (Näherung: Sonnenstand + Monatssummen der Globalstrahlung Hannover) – PVGIS-Profile noch nicht erzeugt (tools/build_pv_profiles.py)';
    }

    A.STUNDEN = STUNDEN;
    A.HANNOVER = HANNOVER;
    A.MONAT_JE_STUNDE = MONAT_JE_STUNDE;
    A.ERSATZ = ERSATZ;
    A.ersatzProfil = ersatzProfil;
    A.profilQuelle = quelle;
    A.basisProfil = basisProfil;
    A.anlagenErtrag = anlagenErtrag;
    A.erzeugung = erzeugung;
    A.quelltext = quelltext;

    /**
     * Fingerabdruck der ertragswirksamen PV-Konfiguration (aktive Teilanlagen, Standortfaktor).
     * Dient der Übergabe aus „Zukünftiger Strombedarf“ (#61): Hängt ein übergebener Lastgang
     * vom PV-Profil ab (PV-geführtes Laden), gilt er als veraltet, sobald sich dieser Wert ändert.
     */
    var ERTRAGSFELDER = ['typ', 'kWp', 'neigung', 'azimut', 'dcac', 'verluste', 'verschattung'];
    A.fingerabdruck = function (anlagen, standortfaktor) {
        var teile = (anlagen || []).filter(function (a) { return a && a.aktiv; }).map(function (a) {
            return ERTRAGSFELDER.map(function (k) { return a[k] === undefined ? '' : String(a[k]); }).join(',');
        });
        teile.sort();
        var txt = teile.join(';') + '|' + (standortfaktor === undefined ? 1 : standortfaktor);
        var h = 5381;
        for (var i = 0; i < txt.length; i++) h = ((h << 5) + h + txt.charCodeAt(i)) >>> 0;
        return 'pv-' + h.toString(36) + '-' + teile.length;
    };
    A._leereCaches = function () { profilCache = {}; };
})(typeof globalThis !== 'undefined' ? globalThis : this);
