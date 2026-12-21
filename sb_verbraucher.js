/*
 * sb_verbraucher.js – Verbraucher der Seite „Zukünftiger Strombedarf“ (#36, #52)
 *
 * Typen, Felder je Typ (mit Kategorie, Einheit, Hilfetext), Anlegen,
 * Normalisieren, Duplizieren, Ausbaupfad (Startjahr, Bezugsjahr).
 * Die Felder der einzelnen Modelle tragen die Modell-Issues ein
 * (Wärmepumpe, E-Mobilität, Gebäude, Sonstige).
 * DOM-frei, global `SBVerbraucher`, in Node testbar.
 */
(function (root) {
    'use strict';

    var JAHR_START = 2027;

    /**
     * Felddefinition: { key, label, unit, type: 'number'|'select'|'bool'|'text',
     *   step, min, max, default, cat: Kategorie, help, options, abschnitt,
     *   sichtbar(v) → bool, quelle }
     */
    var ALLGEMEIN = [
        { key: 'name', label: 'Bezeichnung', type: 'text', default: '', cat: 'stellschraube' },
        { key: 'startjahr', label: 'Startjahr (Inbetriebnahme)', unit: '', type: 'number', step: 1, min: 2000, max: 2100, default: JAHR_START, cat: 'stellschraube',
            help: 'Ab diesem Jahr ist der Verbraucher in Betrieb und wird auf den Basislastgang addiert (ganzes Jahr).' },
        { key: 'aktiv', label: 'aktiv', type: 'bool', default: true, cat: 'stellschraube', help: 'Inaktive Verbraucher zählen in keinem Ausbaujahr mit.' }
    ];

    var TYPEN = {
        waermepumpe: { label: 'Wärmepumpe', icon: '🔥', felder: [], name: 'Wärmepumpe' },
        emob: { label: 'E-Mobilität', icon: '🚗', felder: [], name: 'Ladepark' },
        gebaeude: { label: 'Neues Gebäude', icon: '🏢', felder: [], name: 'Neues Gebäude' },
        sonstige: { label: 'Sonstige', icon: '⚙️', felder: [], name: 'Sonstiger Verbraucher' }
    };
    var TYP_ORDER = ['waermepumpe', 'emob', 'gebaeude', 'sonstige'];

    /** Felder eines Typs registrieren (von den Modell-Issues verwendet). */
    function felderRegistrieren(typ, felder) {
        if (!TYPEN[typ]) throw new Error('Unbekannter Verbrauchertyp: ' + typ);
        felder.forEach(function (f) {
            if (feld(typ, f.key)) throw new Error('Feld doppelt definiert: ' + typ + '.' + f.key);
            TYPEN[typ].felder.push(f);
        });
    }

    function felder(typ) { return ALLGEMEIN.concat(TYPEN[typ] ? TYPEN[typ].felder : []); }
    function feld(typ, key) { return felder(typ).filter(function (f) { return f.key === key; })[0] || null; }

    function vorgabe(f, v) { return typeof f.default === 'function' ? f.default(v) : f.default; }

    var zaehler = 0;
    function neueId() { return 'vb-' + Date.now().toString(36) + '-' + (++zaehler).toString(36); }

    function createVerbraucher(typ, werte) {
        if (!TYPEN[typ]) throw new Error('Unbekannter Verbrauchertyp: ' + typ);
        var v = { id: neueId(), typ: typ };
        felder(typ).forEach(function (f) { v[f.key] = vorgabe(f, v); });
        v.name = TYPEN[typ].name;
        Object.keys(werte || {}).forEach(function (k) { v[k] = werte[k]; });
        return normalize(v);
    }

    function parseFeld(f, raw) {
        if (f.type === 'number') {
            if (raw === '' || raw === null || raw === undefined) return null;
            var n = typeof raw === 'number' ? raw : parseFloat(String(raw).replace(',', '.'));
            return isFinite(n) ? n : null;
        }
        if (f.type === 'select') {
            var opt = (typeof f.options === 'function' ? f.options() : f.options || []).filter(function (o) { return String(o.value) === String(raw); })[0];
            return opt ? opt.value : null;
        }
        if (f.type === 'bool') return raw === true || raw === 'true' || raw === 1 || raw === 'on';
        return raw === null || raw === undefined ? '' : String(raw);
    }
    function validateFeld(f, x) {
        if (f.type !== 'number') return null;
        if (x === null) return 'Bitte eine Zahl eingeben.';
        if (f.min !== undefined && x < f.min) return 'Mindestens ' + f.min.toLocaleString('de-DE') + (f.unit ? ' ' + f.unit : '');
        if (f.max !== undefined && x > f.max) return 'Höchstens ' + f.max.toLocaleString('de-DE') + (f.unit ? ' ' + f.unit : '');
        return null;
    }

    /** Ergänzt fehlende Felder, verwirft ungültige Werte; unbekannter Typ → null. */
    function normalize(raw) {
        if (!raw || typeof raw !== 'object' || !TYPEN[raw.typ]) return null;
        var v = Object.assign({}, raw);
        if (!v.id || typeof v.id !== 'string') v.id = neueId();
        felder(v.typ).forEach(function (f) {
            if (!Object.prototype.hasOwnProperty.call(v, f.key)) { v[f.key] = vorgabe(f, v); return; }
            if (f.type === 'bool') { v[f.key] = !!v[f.key]; return; }
            var x = parseFeld(f, v[f.key]);
            if (x === null || validateFeld(f, x)) x = vorgabe(f, v);
            v[f.key] = x;
        });
        if (!v.name) v.name = TYPEN[v.typ].name;
        v.startjahr = Math.round(v.startjahr);
        return v;
    }

    function duplicate(v) {
        var c = JSON.parse(JSON.stringify(v));
        c.id = neueId();
        c.name = (v.name || TYPEN[v.typ].name) + ' (Kopie)';
        delete c.profil;   // eigene CSV-Zeitreihe gehört zum Original
        return normalize(c);
    }

    /** Setzt ein Feld; liefert { ok, error, value }. */
    function setFeld(v, key, raw) {
        var f = feld(v.typ, key);
        if (!f) return { ok: false, error: 'Unbekanntes Feld' };
        var x = parseFeld(f, raw);
        var err = validateFeld(f, x);
        // Ungültige Werte (leer, außerhalb von min/max) nicht übernehmen: gerechnet wird weiter mit dem
        // letzten gültigen Wert, sonst setzte normalize() ihn erst beim Neuladen still auf die Vorgabe zurück.
        if (x === null || err) return { ok: false, error: err || 'Ungültiger Wert.', value: v[key] };
        v[key] = f.key === 'startjahr' ? Math.round(x) : x;
        return { ok: true, error: null, value: v[key] };
    }

    function sichtbar(v, f) { return typeof f.sichtbar === 'function' ? !!f.sichtbar(v) : true; }

    /** Ist ein Verbraucher in einem Ausbaujahr in Betrieb? (Verschiebung des Startjahrs durch Szenarien) */
    function aktivImJahr(v, jahr, verschiebung) {
        return !!v.aktiv && jahr >= v.startjahr + (verschiebung || 0);
    }

    /** Vorgabe Bezugsjahr: erstes Jahr, in dem alle aktiven Verbraucher in Betrieb sind. */
    function bezugsjahrAuto(liste, jahrStart) {
        var j = jahrStart || JAHR_START;
        (liste || []).forEach(function (v) { if (v.aktiv && v.startjahr > j) j = v.startjahr; });
        return j;
    }

    /** Kurzbeschreibung für Liste und Report (Modelle ergänzen TYPEN[typ].kurz). */
    function kurz(v) {
        var t = TYPEN[v.typ];
        return t && typeof t.kurz === 'function' ? t.kurz(v) : '';
    }

    /* ------------------------------------------------------------------ */
    /* Wärmepumpe (#54)                                                    */
    /* ------------------------------------------------------------------ */

    var STAND = '2026-12-21';
    function de(x, d) { return Number(x).toLocaleString('de-DE', { maximumFractionDigits: d || 0 }); }

    felderRegistrieren('waermepumpe', [
        { key: 'bedarf_modus', abschnitt: 'Wärmebedarf', label: 'Wärmebedarf aus', type: 'select', default: 'jahr', cat: 'standort',
            options: [{ value: 'jahr', label: 'Jahreswärmebedarf (kWh/a)' }, { value: 'heizlast', label: 'Norm-Heizlast (kW)' }],
            help: 'Jahreswärmebedarf: die Heizlast wird über die Heizgradstunden des Wetterjahres zurückgerechnet. Norm-Heizlast: Wärmeleistung bei Norm-Außentemperatur nach DIN EN 12831.' },
        { key: 'waerme_jahr', abschnitt: 'Wärmebedarf', label: 'Jahreswärmebedarf (Raumwärme + Warmwasser)', unit: 'kWh/a', type: 'number', step: 1000, min: 0, max: 1e9, default: 400000, cat: 'standort',
            sichtbar: function (v) { return v.bedarf_modus === 'jahr'; }, quelle: 'Schätzwert – aus Verbrauchsabrechnung bzw. Wärmemengenzähler ersetzen',
            help: 'Wärme am Erzeuger (Heizzentrale) im typischen Wetterjahr Hannover, einschließlich Warmwasser.' },
        { key: 'heizlast_kw', abschnitt: 'Wärmebedarf', label: 'Norm-Heizlast', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e6, default: 200, cat: 'standort',
            sichtbar: function (v) { return v.bedarf_modus === 'heizlast'; }, quelle: 'Heizlastberechnung nach DIN EN 12831 – Schätzwert, bitte ersetzen' },
        { key: 't_norm', abschnitt: 'Wärmebedarf', label: 'Norm-Außentemperatur', unit: '°C', type: 'number', step: 0.1, min: -30, max: 5, default: -12, cat: 'annahme',
            quelle: 'Annahme in Anlehnung an DIN/TS 12831-1 für Hannover – Wert des Standorts prüfen',
            help: 'Außentemperatur, bei der die Norm-Heizlast anliegt. Bestimmt die Steigung der Heizkennlinie und die Heizkurve (Vorlauftemperatur).' },
        { key: 't_hg', abschnitt: 'Wärmebedarf', label: 'Heizgrenztemperatur', unit: '°C', type: 'number', step: 0.5, min: 5, max: 22, default: 15, cat: 'annahme',
            quelle: 'Annahme: Bestandsgebäude 15 °C (Neubau eher 10–12 °C)', help: 'Oberhalb dieser Außentemperatur wird nicht geheizt (nur Warmwasser). Heizkennlinie Q(T) = Q_N · (T_HG − T)/(T_HG − T_N).' },
        { key: 'betrieb_von', abschnitt: 'Wärmebedarf', label: 'Heizbetrieb von', unit: 'Uhr', type: 'number', step: 1, min: 0, max: 23, default: 6, cat: 'annahme', quelle: 'Annahme: Dienstbetrieb' },
        { key: 'betrieb_bis', abschnitt: 'Wärmebedarf', label: 'Heizbetrieb bis', unit: 'Uhr', type: 'number', step: 1, min: 0, max: 24, default: 22, cat: 'annahme', quelle: 'Annahme: Dienstbetrieb' },
        { key: 'absenkung', abschnitt: 'Wärmebedarf', label: 'Nachtabsenkung', unit: '%', type: 'number', step: 1, min: 0, max: 100, default: 20, cat: 'annahme',
            quelle: 'Annahme', help: 'Minderung der Raumwärme außerhalb der Betriebszeit. 0 % = durchgehender Betrieb (z. B. Unterkunft).' },
        { key: 'ww_anteil', abschnitt: 'Wärmebedarf', label: 'Anteil Warmwasser', unit: '%', type: 'number', step: 1, min: 0, max: 90, default: 10, cat: 'annahme',
            quelle: 'Annahme: Verwaltung/Werkstatt 5–10 %, Unterkunft/Kantine 20–30 %', help: 'Anteil des Warmwassers an der Jahreswärme. Sockellast mit Tagesgang (Spitzen morgens, mittags, abends), ganzjährig.' },
        { key: 'art', abschnitt: 'Wärmepumpe', label: 'Wärmequelle', type: 'select', default: 'luft', cat: 'stellschraube',
            options: [{ value: 'luft', label: 'Luft/Wasser' }, { value: 'sole', label: 'Sole/Wasser (Erdsonden)' }] },
        { key: 'leistung_kw', abschnitt: 'Wärmepumpe', label: 'Thermische Nennleistung (A2/W35 bzw. B0/W35)', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e6, default: 0, cat: 'stellschraube',
            vorgabeText: '0 = Norm-Heizlast', help: 'Heizleistung der WP. Luft/Wasser: bei Kälte geringer (−2 % je K unter 2 °C, mindestens 60 %). 0 = so groß wie die Norm-Heizlast (monovalente Auslegung). Was die WP nicht deckt, übernimmt der Bestandserzeuger oder der Heizstab.' },
        { key: 'vl_norm', abschnitt: 'Wärmepumpe', label: 'Vorlauf bei Norm-Außentemperatur', unit: '°C', type: 'number', step: 1, min: 25, max: 95, default: 55, cat: 'standort',
            quelle: 'Heizkurve bzw. Netzvorlauf der Nahwärme – Schätzwert', help: 'Bei Nahwärme: Vorlauftemperatur des Netzes. Bestimmt maßgeblich den COP; über 65 °C nur mit Hochtemperatur-WP.' },
        { key: 'vl_hg', abschnitt: 'Wärmepumpe', label: 'Vorlauf an der Heizgrenze', unit: '°C', type: 'number', step: 1, min: 20, max: 95, default: 35, cat: 'standort', quelle: 'Heizkurve – Schätzwert' },
        { key: 'ww_vl', abschnitt: 'Wärmepumpe', label: 'Temperatur Warmwasserbereitung', unit: '°C', type: 'number', step: 1, min: 35, max: 90, default: 55, cat: 'annahme', quelle: 'Annahme: Trinkwarmwasser mit Legionellenschutz' },
        { key: 'guetegrad', abschnitt: 'Wärmepumpe', label: 'Gütegrad (Anteil am Carnot-COP)', unit: '%', type: 'number', step: 1, min: 20, max: 70, default: 45, cat: 'annahme',
            quelle: 'Annahme: marktübliche Geräte 40–50 % (Sole eher 50 %)', help: 'COP = Gütegrad · T_VL / (T_VL − T_Quelle) mit Temperaturen in Kelvin; höchstens 8.' },
        { key: 'abtau', abschnitt: 'Wärmepumpe', label: 'Abtauverluste unter 7 °C', unit: '%', type: 'number', step: 1, min: 0, max: 30, default: 8, cat: 'annahme',
            sichtbar: function (v) { return v.art !== 'sole'; }, quelle: 'Annahme' },
        { key: 't_quelle', abschnitt: 'Wärmepumpe', label: 'Quellentemperatur Sole', unit: '°C', type: 'number', step: 0.5, min: -5, max: 20, default: 4, cat: 'annahme',
            sichtbar: function (v) { return v.art === 'sole'; }, quelle: 'Annahme: Erdsonden, Mittel der Heizperiode' },
        { key: 'heizstab_kw', abschnitt: 'Wärmepumpe', label: 'Heizstab (COP 1), höchstens', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e6, default: 0, cat: 'stellschraube',
            vorgabeText: '0 = unbegrenzt', help: 'Elektrische Zusatzheizung für die Spitze, wenn WP und Bestandserzeuger nicht reichen. Entscheidend für die Jahreshöchstleistung am kältesten Tag.' }
    ]);
    /* ---------- Bestehende Wärmeerzeugung und Betriebsweise (#55) ---------- */
    feld('waermepumpe', 'bedarf_modus').options.push({ value: 'kalibrierung', label: 'gemessenem Verbrauch des Bestands' });
    function bestandTyp(v) { var M = root.SBMath; return M && M.BESTAND[v.bestand_typ] || null; }
    function mitBestand(v) { return v.bestand_typ !== 'keiner'; }
    var BW_LABEL = { monovalent: 'monovalent', parallel: 'bivalent-parallel', alternativ: 'bivalent-alternativ', teilparallel: 'bivalent-teilparallel', kosten: 'kostengeführt' };
    var BW_ZUSATZ = { monovalent: ' (Rest Heizstab)', parallel: ' (WP zuerst, Bestand ergänzt)', alternativ: ' (unter T_biv nur Bestand)', teilparallel: ' (unter T_aus nur Bestand)', kosten: ' (günstigerer Erzeuger je Stunde)' };
    felderRegistrieren('waermepumpe', [
        { key: 'bestand_typ', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Bestandserzeuger', type: 'select', default: 'gas', cat: 'standort',
            options: [{ value: 'keiner', label: 'kein Bestand (Neubau)' }, { value: 'gas', label: 'Erdgaskessel / Nahwärme Gas' }, { value: 'oel', label: 'Heizölkessel' },
                { value: 'fernwaerme', label: 'Fernwärme' }, { value: 'pellets', label: 'Holzpellets' }, { value: 'hackschnitzel', label: 'Hackschnitzel' },
                { value: 'direkt', label: 'Elektro-Direktheizung / Nachtspeicher' }],
            help: 'Erzeuger, den die Wärmepumpe ersetzt oder ergänzt. Bestimmt Wärmekosten und CO₂ vorher/nachher; bei bivalentem Betrieb deckt er die Spitze. Elektro-Direktheizung ist bereits im Basislastgang enthalten und wird dort abgezogen.' },
        { key: 'verbrauch', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Gemessener Jahresverbrauch des Bestands', type: 'number', step: 1, min: 0, max: 1e10, default: 450000, cat: 'standort',
            unit: function (v) { var t = bestandTyp(v); return t ? t.einheit + '/a' : ''; },
            sichtbar: function (v) { return v.bedarf_modus === 'kalibrierung' && mitBestand(v); }, quelle: 'Abrechnung bzw. Zähler – Schätzwert, bitte ersetzen',
            help: 'Wärme = Verbrauch × Heizwert je Einheit × Nutzungsgrad (Gas: kWh Hs × 0,901 Hi/Hs; Öl: l × 9,8 kWh/l; Pellets: t × 4.800 kWh/t; Fernwärme: gemessene Wärme). Mittel mehrerer Jahre bzw. witterungsbereinigt eintragen.' },
        { key: 'netzverlust', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Verluste des Nahwärmenetzes', unit: '%', type: 'number', step: 1, min: 0, max: 50, default: 0, cat: 'standort',
            sichtbar: function (v) { return v.bedarf_modus !== 'kalibrierung'; }, quelle: 'Annahme: 0 % (kein Netz bzw. Wärmebedarf am Erzeuger eingegeben)',
            help: 'Wenn Wärmebedarf bzw. Heizlast für die Gebäude gelten, die WP aber in der Heizzentrale das Netz speist: Wärme am Erzeuger = Bedarf / (1 − Verluste). Bei Kalibrierung aus dem Verbrauch sind die Verluste bereits enthalten.' },
        { key: 'betriebsweise', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Betriebsweise', type: 'select', default: 'monovalent', cat: 'stellschraube',
            options: Object.keys(BW_LABEL).map(function (k) { return { value: k, label: BW_LABEL[k] + BW_ZUSATZ[k] }; }),
            help: 'monovalent: WP ersetzt den Bestand vollständig, Rest Heizstab. bivalent-parallel: WP deckt bis zu ihrer Leistungsgrenze, der Bestand ergänzt. bivalent-alternativ: unterhalb des Bivalenzpunkts nur der Bestand (z. B. Netzvorlauf zu hoch). bivalent-teilparallel: darüber beide, unter der Abschalttemperatur nur der Bestand. kostengeführt: je Stunde zuerst der Erzeuger mit den geringeren Grenzkosten (Strompreis/COP gegen Brennstoffpreis/Nutzungsgrad + CO₂).' },
        { key: 't_biv', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Bivalenzpunkt (Umschalttemperatur)', unit: '°C', type: 'number', step: 0.5, min: -25, max: 15, default: -2, cat: 'stellschraube',
            sichtbar: function (v) { return v.betriebsweise === 'alternativ' && mitBestand(v); } },
        { key: 't_aus', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Abschalttemperatur der WP', unit: '°C', type: 'number', step: 0.5, min: -25, max: 15, default: -7, cat: 'stellschraube',
            sichtbar: function (v) { return v.betriebsweise === 'teilparallel' && mitBestand(v); } },
        { key: 'bestand_kw', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Nennleistung Bestand', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e6, default: 0, cat: 'standort',
            vorgabeText: '0 = ausreichend', sichtbar: mitBestand },
        { key: 'bestand_eta', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Jahresnutzungsgrad (bezogen auf Hi)', unit: '%', type: 'number', step: 1, min: 0, max: 120, default: 0, cat: 'annahme',
            vorgabeText: '0 = typisch (Gas 92, Öl 88, Pellets 85, Hackschnitzel 80, Fernwärme/Strom 100)', sichtbar: mitBestand },
        { key: 'bestand_preis', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Brennstoffpreis (netto)', type: 'number', step: 0.1, min: 0, max: 1e6, default: 0, cat: 'annahme',
            unit: function (v) { var t = bestandTyp(v); return t ? t.preisEinheit : ''; },
            vorgabeText: '0 = typisch (Gas 7 ct/kWh Hs, Öl 95 ct/l, Fernwärme 12 ct/kWh, Pellets 320 €/t, Hackschnitzel 130 €/t, Strom wie Tab 3)', sichtbar: mitBestand },
        { key: 'bestand_co2', abschnitt: 'Bestehende Wärmeerzeugung', label: 'CO₂-Faktor Endenergie', unit: 'kg/kWh', type: 'number', step: 0.001, min: 0, max: 2, default: 0, cat: 'annahme',
            vorgabeText: '0 = GEG Anlage 9 (Gas 0,240, Öl 0,310, Fernwärme 0,180, Holz 0,020)', sichtbar: mitBestand },
        { key: 'bestand_wartung', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Wartung und Betrieb Bestand', unit: '€/a', type: 'number', step: 100, min: 0, max: 1e7, default: 2000, cat: 'annahme', sichtbar: mitBestand,
            help: 'Entfällt nachher, wenn der Bestand nicht mehr läuft (monovalent).' },
        { key: 'bestand_rnd', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Restnutzungsdauer Bestand', unit: 'Jahre', type: 'number', step: 1, min: 0, max: 50, default: 10, cat: 'standort', sichtbar: mitBestand,
            help: 'Ab heute. Bei bivalentem Betrieb Hinweis, wenn der Bestand vor Ende des Ausbaupfads ausfällt.' },
        { key: 'fw_lp', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Fernwärme: Leistungs-/Grundpreis', unit: '€/(kW·a)', type: 'number', step: 1, min: 0, max: 1000, default: 45, cat: 'standort',
            sichtbar: function (v) { return v.bestand_typ === 'fernwaerme'; }, quelle: 'Preisblatt des Fernwärmeversorgers – Schätzwert' },
        { key: 'fw_anschluss', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Fernwärme: Anschlusswert heute', unit: 'kW', type: 'number', step: 10, min: 0, max: 1e6, default: 0, cat: 'standort',
            vorgabeText: '0 = Höchstlast der Wärme', sichtbar: function (v) { return v.bestand_typ === 'fernwaerme'; } },
        { key: 'fw_mess', abschnitt: 'Bestehende Wärmeerzeugung', label: 'Fernwärme: Messpreis', unit: '€/a', type: 'number', step: 10, min: 0, max: 1e6, default: 400, cat: 'standort',
            sichtbar: function (v) { return v.bestand_typ === 'fernwaerme'; } },
        { key: 'bhkw', abschnitt: 'BHKW im Bestand', label: 'BHKW vorhanden', type: 'bool', default: false, cat: 'standort', checkLabel: 'BHKW in der Heizzentrale',
            sichtbar: function (v) { return v.bestand_typ === 'gas' || v.bestand_typ === 'oel'; },
            help: 'Wärmegeführt gerechnet. Seine Stromerzeugung ist im heutigen Lastgang bereits als geringerer Netzbezug enthalten.' },
        { key: 'bhkw_el', abschnitt: 'BHKW im Bestand', label: 'BHKW elektrische Leistung', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e5, default: 50, cat: 'standort', sichtbar: function (v) { return v.bhkw; } },
        { key: 'bhkw_th', abschnitt: 'BHKW im Bestand', label: 'BHKW thermische Leistung', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e5, default: 100, cat: 'standort', sichtbar: function (v) { return v.bhkw; } },
        { key: 'bhkw_min', abschnitt: 'BHKW im Bestand', label: 'BHKW Mindestlast', unit: '%', type: 'number', step: 5, min: 0, max: 100, default: 50, cat: 'annahme', sichtbar: function (v) { return v.bhkw; } },
        { key: 'bhkw_eta', abschnitt: 'BHKW im Bestand', label: 'BHKW Gesamtnutzungsgrad (bezogen auf Hi)', unit: '%', type: 'number', step: 1, min: 50, max: 110, default: 88, cat: 'annahme',
            sichtbar: function (v) { return v.bhkw; }, quelle: 'Annahme: typische Erdgas-BHKW 85–90 % (Strom + Wärme), Datenblatt prüfen',
            help: 'Brennstoff des BHKW = (Wärme + Strom) / Gesamtnutzungsgrad, bewertet mit dem Brennstoffpreis und CO₂-Faktor des Bestandserzeugers.' },
        { key: 'bhkw_bleibt', abschnitt: 'BHKW im Bestand', label: 'BHKW bleibt in Betrieb', type: 'bool', default: true, cat: 'stellschraube', checkLabel: 'BHKW deckt weiter die Grundlast',
            sichtbar: function (v) { return v.bhkw; },
            help: 'Bleibt das BHKW, erzeugt es weiter Strom und hat Vorrang vor der WP. Fällt es weg, steigt der Netzbezug doppelt: WP-Last plus entfallene Eigenerzeugung.' }
    ]);
    TYPEN.waermepumpe.BETRIEBSWEISEN = BW_LABEL;

    TYPEN.waermepumpe.kurz = function (v) {
        return (v.art === 'sole' ? 'Sole/Wasser' : 'Luft/Wasser') + ' · ' +
            (v.bedarf_modus === 'heizlast' ? 'Norm-Heizlast ' + de(v.heizlast_kw) + ' kW' : v.bedarf_modus === 'jahr' ? de(v.waerme_jahr / 1000) + ' MWh/a Wärme' : 'Wärme aus Verbrauch') +
            ' · Vorlauf ' + de(v.vl_norm) + '/' + de(v.vl_hg) + ' °C · ' + (BW_LABEL[v.betriebsweise] || '') +
            (v.bestand_typ && v.bestand_typ !== 'keiner' ? ' · Bestand: ' + ((bestandTyp(v) || {}).label || v.bestand_typ) : '');
    };

    /* ------------------------------------------------------------------ */
    /* E-Mobilität (#56)                                                   */
    /* ------------------------------------------------------------------ */

    var TAGE_OPT = [
        { value: 'werktage', label: 'Mo–Fr (ohne Feiertage)' },
        { value: 'mo_sa', label: 'Mo–Sa (ohne Feiertage)' },
        { value: 'taeglich', label: 'täglich' }
    ];
    var STRATEGIEN = {
        ungesteuert: 'ungesteuert (sofort mit voller Leistung)',
        lastmanagement: 'Lastmanagement (Leistungsdeckel)',
        pv: 'PV-geführt (Überschuss bevorzugt)'
    };

    function gruppenFelder(g, def) {
        var p = 'g' + g + '_', ab = 'Fahrzeuggruppe ' + g;
        var vis = g === 1 ? undefined : function (v) { return v.g2; };
        return [
            { key: p + 'name', abschnitt: ab, label: 'Bezeichnung der Gruppe', type: 'text', default: def.name, cat: 'stellschraube', sichtbar: vis },
            { key: p + 'anzahl', abschnitt: ab, label: 'Anzahl Fahrzeuge', unit: 'Stk.', type: 'number', step: 1, min: 0, max: 1e5, default: def.anzahl, cat: 'stellschraube', sichtbar: vis },
            { key: p + 'km', abschnitt: ab, label: 'Fahrleistung je Einsatztag', unit: 'km/Tag', type: 'number', step: 1, min: 0, max: 2000, default: def.km, cat: 'annahme', sichtbar: vis },
            { key: p + 'verbrauch', abschnitt: ab, label: 'Verbrauch inkl. Ladeverluste', unit: 'kWh/100 km', type: 'number', step: 0.5, min: 5, max: 200, default: def.verbrauch, cat: 'annahme', sichtbar: vis,
                quelle: 'Annahme: Pkw 18–22, Transporter 25–35, Lkw 100–130 kWh/100 km' },
            { key: p + 'quote', abschnitt: ab, label: 'Anwesenheit (Fahrzeug lädt an einem Einsatztag)', unit: '%', type: 'number', step: 1, min: 0, max: 100, default: def.quote, cat: 'annahme', sichtbar: vis,
                help: 'Urlaub, Außentermine, Werkstatt: Anteil der Einsatztage, an denen ein Fahrzeug tatsächlich am Standort lädt (zufällig je Fahrzeug und Tag).' },
            { key: p + 'tage', abschnitt: ab, label: 'Einsatztage', type: 'select', options: TAGE_OPT, default: def.tage, cat: 'annahme', sichtbar: vis },
            { key: p + 'ankunft', abschnitt: ab, label: 'Ankunft am Standort (Mittelwert)', unit: 'Uhr', type: 'number', step: 0.25, min: 0, max: 23.75, default: def.ankunft, cat: 'annahme', sichtbar: vis,
                help: 'Dezimal: 7,5 = 07:30 Uhr. Liegt die Abfahrt vor der Ankunft, steht das Fahrzeug über Nacht.' },
            { key: p + 'ankunft_s', abschnitt: ab, label: 'Streuung Ankunft (Standardabweichung)', unit: 'h', type: 'number', step: 0.25, min: 0, max: 6, default: def.streuung, cat: 'annahme', sichtbar: vis },
            { key: p + 'abfahrt', abschnitt: ab, label: 'Abfahrt (Mittelwert)', unit: 'Uhr', type: 'number', step: 0.25, min: 0, max: 23.75, default: def.abfahrt, cat: 'annahme', sichtbar: vis },
            { key: p + 'abfahrt_s', abschnitt: ab, label: 'Streuung Abfahrt (Standardabweichung)', unit: 'h', type: 'number', step: 0.25, min: 0, max: 6, default: def.streuung, cat: 'annahme', sichtbar: vis },
            { key: p + 'kw', abschnitt: ab, label: 'Max. Ladeleistung des Fahrzeugs (AC/DC)', unit: 'kW', type: 'number', step: 1, min: 1, max: 1000, default: def.kw, cat: 'annahme', sichtbar: vis,
                help: 'Begrenzt zusammen mit der Ladepunktleistung. Viele Pkw laden AC nur mit 11 kW.' }
        ];
    }

    felderRegistrieren('emob', gruppenFelder(1, { name: 'Dienstfahrzeuge', anzahl: 20, km: 60, verbrauch: 20, quote: 90, tage: 'werktage', ankunft: 7.5, abfahrt: 16.5, streuung: 1, kw: 11 })
        .concat([{ key: 'g2', abschnitt: 'Fahrzeuggruppe 2', label: 'Zweite Fahrzeuggruppe', type: 'bool', default: false, cat: 'stellschraube', checkLabel: 'weitere Gruppe am selben Ladepark',
            help: 'Zum Beispiel Pendler- oder Besucherfahrzeuge neben der Dienstflotte. Beide Gruppen teilen sich Ladepunkte und Leistungsdeckel.' }])
        .concat(gruppenFelder(2, { name: 'Pendlerfahrzeuge', anzahl: 30, km: 40, verbrauch: 18, quote: 80, tage: 'werktage', ankunft: 8, abfahrt: 16, streuung: 1, kw: 11 }))
        .concat([
            { key: 'lp_anzahl', abschnitt: 'Ladeinfrastruktur und Strategie', label: 'Anzahl Ladepunkte', unit: 'Stk.', type: 'number', step: 1, min: 1, max: 1e5, default: 20, cat: 'stellschraube',
                help: 'Sind mehr Fahrzeuge da als Ladepunkte, warten sie, bis ein Ladepunkt frei wird.' },
            { key: 'lp_kw', abschnitt: 'Ladeinfrastruktur und Strategie', label: 'Leistung je Ladepunkt', unit: 'kW', type: 'number', step: 1, min: 1, max: 1000, default: 11, cat: 'stellschraube',
                help: 'AC 11 oder 22 kW, DC 50–150 kW.' },
            { key: 'lp_freigabe', abschnitt: 'Ladeinfrastruktur und Strategie', label: 'Ladepunkt wird frei', type: 'select', default: 'abfahrt', cat: 'annahme',
                options: [{ value: 'abfahrt', label: 'erst bei Abfahrt (Fahrzeug bleibt stehen)' }, { value: 'voll', label: 'nach Vollladung (Fahrzeug wird umgeparkt)' }] },
            { key: 'strategie', abschnitt: 'Ladeinfrastruktur und Strategie', label: 'Ladestrategie', type: 'select', default: 'ungesteuert', cat: 'stellschraube',
                options: Object.keys(STRATEGIEN).map(function (k) { return { value: k, label: STRATEGIEN[k] }; }),
                help: 'Lastmanagement verteilt den Leistungsdeckel nach frühester Abfahrt. PV-geführt lädt so viel wie nötig, um bis zur Abfahrt voll zu sein, und darüber hinaus nur mit PV-Überschuss aus dem PV-Campus.' },
            { key: 'lm_deckel_kw', abschnitt: 'Ladeinfrastruktur und Strategie', label: 'Leistungsdeckel des Ladeparks', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e6, default: 100, cat: 'stellschraube',
                sichtbar: function (v) { return v.strategie !== 'ungesteuert'; },
                help: 'Höchstleistung aller Ladepunkte zusammen. Bei „PV-geführt“ 0 = ohne Deckel.' },
            { key: 'seed', abschnitt: 'Ladeinfrastruktur und Strategie', label: 'Startwert der Zufallszahlen (Seed)', unit: '', type: 'number', step: 1, min: 1, max: 2147483647, default: 1, cat: 'stellschraube',
                help: 'Gleicher Seed ergibt exakt dasselbe Ladeprofil. Ein anderer Seed zeigt, wie stark Spitze und Gleichzeitigkeit vom Zufall abhängen.' }
        ]));
    TYPEN.emob.STRATEGIEN = STRATEGIEN;

    TYPEN.emob.kurz = function (v) {
        var n = v.g1_anzahl + (v.g2 ? v.g2_anzahl : 0);
        var kwh = v.g1_anzahl * v.g1_km * v.g1_verbrauch / 100 + (v.g2 ? v.g2_anzahl * v.g2_km * v.g2_verbrauch / 100 : 0);
        return de(n) + ' Fahrzeuge · ≈ ' + de(kwh) + ' kWh je Einsatztag · ' + de(v.lp_anzahl) + ' × ' + de(v.lp_kw) + ' kW · ' +
            (STRATEGIEN[v.strategie] || '').replace(/ \(.*\)$/, '') + (v.strategie !== 'ungesteuert' && v.lm_deckel_kw > 0 ? ' ' + de(v.lm_deckel_kw) + ' kW' : '');
    };

    /* ------------------------------------------------------------------ */
    /* Neues Gebäude (#57)                                                 */
    /* ------------------------------------------------------------------ */

    /** Gebäudetypen (Profile und Kennwerte in data/slp/gebaeude.json). */
    var GEBAEUDETYPEN = [
        { value: 'buero', label: 'Büro/Verwaltung' },
        { value: 'werkstatt', label: 'Werkstatt' },
        { value: 'unterkunft', label: 'Unterkunft/Wohnheim' },
        { value: 'kantine', label: 'Kantine/Küche' },
        { value: 'rechenzentrum', label: 'Rechenzentrum/Serverraum' },
        { value: 'lager', label: 'Lager/Halle' }
    ];
    function slpProfil(typ) {
        var d = root.PVCData ? root.PVCData.get('slp/gebaeude') : null;
        return d && d.profile ? d.profile[typ] || null : null;
    }

    felderRegistrieren('gebaeude', [
        { key: 'gebaeudetyp', abschnitt: 'Gebäude', label: 'Gebäudetyp', type: 'select', options: GEBAEUDETYPEN, default: 'buero', cat: 'standort',
            help: 'Bestimmt den Tagesgang (Modellprofil im Aufbau der BDEW-Standardlastprofile). Die nächstgelegene BDEW-Profilklasse steht im Ergebnis.' },
        { key: 'verbrauch_modus', abschnitt: 'Gebäude', label: 'Jahresverbrauch aus', type: 'select', default: 'kennwert', cat: 'stellschraube',
            options: [{ value: 'kennwert', label: 'Kennwert × Fläche' }, { value: 'jahr', label: 'Jahresverbrauch direkt' }] },
        { key: 'bgf', abschnitt: 'Gebäude', label: 'Brutto-Grundfläche (BGF)', unit: 'm²', type: 'number', step: 10, min: 0, max: 1e7, default: 3000, cat: 'standort',
            sichtbar: function (v) { return v.verbrauch_modus === 'kennwert'; } },
        { key: 'kennwert', abschnitt: 'Gebäude', label: 'Stromkennwert', unit: 'kWh/(m²·a)', type: 'number', step: 1, min: 0, max: 1e5, default: 0, cat: 'annahme',
            sichtbar: function (v) { return v.verbrauch_modus === 'kennwert'; },
            help: '0 = Orientierungswert des Gebäudetyps. Ohne Wärmepumpe und Ladepunkte – diese als eigene Verbraucher anlegen.' },
        { key: 'jahresverbrauch', abschnitt: 'Gebäude', label: 'Jahresstromverbrauch', unit: 'kWh/a', type: 'number', step: 1000, min: 0, max: 1e10, default: 150000, cat: 'standort',
            sichtbar: function (v) { return v.verbrauch_modus === 'jahr'; } }
    ]);
    TYPEN.gebaeude.GEBAEUDETYPEN = GEBAEUDETYPEN;
    TYPEN.gebaeude.slpProfil = slpProfil;

    /** Kennwert des Gebäudes (0 = Orientierungswert des Typs). */
    function gebaeudeKennwert(v) {
        if (v.kennwert > 0) return v.kennwert;
        var p = slpProfil(v.gebaeudetyp);
        return p ? p.kennwertKWhM2a : 0;
    }
    function gebaeudeJahresverbrauch(v) {
        return v.verbrauch_modus === 'jahr' ? v.jahresverbrauch : gebaeudeKennwert(v) * v.bgf;
    }
    /**
     * Vorgaben für die Wärmepumpe eines neuen Gebäudes: kein Bestand, Flächenheizung,
     * Wärmebedarf aus der BGF mit einem Neubau-Kennwert (Annahme, im Verbraucher anpassbar).
     */
    var NEUBAU_WAERME_KWH_M2 = 45;
    TYPEN.gebaeude.wpVorgabe = function (v) {
        var bgf = v.verbrauch_modus === 'kennwert' && v.bgf > 0 ? v.bgf : 2000;
        return { name: 'Wärmepumpe ' + (v.name || 'Neubau'), startjahr: v.startjahr, gebaeudeId: v.id, bedarf_modus: 'jahr',
            waerme_jahr: Math.round(bgf * NEUBAU_WAERME_KWH_M2 / 1000) * 1000, vl_norm: 35, vl_hg: 28, bestand_typ: 'keiner', betriebsweise: 'monovalent' };
    };
    TYPEN.gebaeude.kennwert = gebaeudeKennwert;
    TYPEN.gebaeude.jahresverbrauch = gebaeudeJahresverbrauch;

    TYPEN.gebaeude.kurz = function (v) {
        var t = GEBAEUDETYPEN.filter(function (o) { return o.value === v.gebaeudetyp; })[0];
        return (t ? t.label : v.gebaeudetyp) + ' · ' + (v.verbrauch_modus === 'jahr' ? de(v.jahresverbrauch / 1000, 1) + ' MWh/a' :
            de(v.bgf) + ' m² BGF × ' + de(gebaeudeKennwert(v)) + ' kWh/(m²·a) = ' + de(gebaeudeJahresverbrauch(v) / 1000, 1) + ' MWh/a');
    };

    /* ------------------------------------------------------------------ */
    /* Sonstige Verbraucher (#58)                                          */
    /* ------------------------------------------------------------------ */

    function konstant(v) { return v.art_sonstige === 'konstant'; }
    function zeitweise(v) { return konstant(v) && !v.ganzjaehrig; }

    felderRegistrieren('sonstige', [
        { key: 'art_sonstige', abschnitt: 'Lastprofil', label: 'Art des Profils', type: 'select', default: 'konstant', cat: 'stellschraube',
            options: [{ value: 'konstant', label: 'konstante Last mit Betriebszeiten' }, { value: 'profil', label: 'eigenes Profil (CSV/XLSX, ¼ h oder Stunde)' }] },
        { key: 'leistung_kw', abschnitt: 'Lastprofil', label: 'Leistung im Betrieb', unit: 'kW', type: 'number', step: 1, min: 0, max: 1e6, default: 100, cat: 'standort', sichtbar: konstant },
        { key: 'ganzjaehrig', abschnitt: 'Lastprofil', label: 'Betrieb', type: 'bool', default: false, cat: 'annahme', checkLabel: 'durchgehend (8.760 h/a)', sichtbar: konstant },
        { key: 'von', abschnitt: 'Lastprofil', label: 'Betrieb von', unit: 'Uhr', type: 'number', step: 0.25, min: 0, max: 23.75, default: 7, cat: 'annahme', sichtbar: zeitweise,
            help: 'Dezimal: 7,5 = 07:30 Uhr. Liegt „bis“ vor „von“, läuft der Verbraucher über Mitternacht bis zum Folgetag.' },
        { key: 'bis', abschnitt: 'Lastprofil', label: 'Betrieb bis', unit: 'Uhr', type: 'number', step: 0.25, min: 0, max: 24, default: 16, cat: 'annahme', sichtbar: zeitweise },
        { key: 'tage', abschnitt: 'Lastprofil', label: 'Betriebstage', type: 'select', options: TAGE_OPT, default: 'werktage', cat: 'annahme', sichtbar: zeitweise },
        { key: 'skalieren', abschnitt: 'Lastprofil', label: 'Skalierung', type: 'bool', default: false, cat: 'stellschraube', checkLabel: 'auf eine Jahresenergie skalieren',
            sichtbar: function (v) { return !konstant(v); },
            help: 'Form des eingelesenen Profils behalten, Jahressumme auf den eingegebenen Wert setzen.' },
        { key: 'jahresenergie', abschnitt: 'Lastprofil', label: 'Jahresenergie', unit: 'kWh/a', type: 'number', step: 1000, min: 0, max: 1e10, default: 100000, cat: 'annahme',
            sichtbar: function (v) { return !konstant(v) && v.skalieren; } }
    ]);

    TYPEN.sonstige.kurz = function (v) {
        if (!konstant(v)) {
            return 'Eigenes Profil' + (v.profil ? ' „' + v.profil.name + '“ (' + de(v.profil.energieKWh / 1000, 1) + ' MWh/a, Spitze ' + de(v.profil.peakKW) + ' kW)' : ' – noch nicht eingelesen') +
                (v.skalieren ? ' · skaliert auf ' + de(v.jahresenergie / 1000, 1) + ' MWh/a' : '');
        }
        if (v.ganzjaehrig) return de(v.leistung_kw, 1) + ' kW durchgehend';
        var opt = TAGE_OPT.filter(function (o) { return o.value === v.tage; })[0];
        var uhr = function (h) { var m = Math.round(h * 60); return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2); };
        return de(v.leistung_kw, 1) + ' kW · ' + uhr(v.von) + '–' + uhr(v.bis) + ' Uhr · ' + (opt ? opt.label : v.tage);
    };

    var api = {
        JAHR_START: JAHR_START,
        ALLGEMEIN: ALLGEMEIN,
        TYPEN: TYPEN,
        TYP_ORDER: TYP_ORDER,
        felderRegistrieren: felderRegistrieren,
        felder: felder,
        feld: feld,
        createVerbraucher: createVerbraucher,
        parseFeld: parseFeld,
        validateFeld: validateFeld,
        normalize: normalize,
        duplicate: duplicate,
        setFeld: setFeld,
        sichtbar: sichtbar,
        aktivImJahr: aktivImJahr,
        bezugsjahrAuto: bezugsjahrAuto,
        kurz: kurz
    };

    root.SBVerbraucher = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
