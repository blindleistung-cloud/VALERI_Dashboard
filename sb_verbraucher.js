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
        if (x === null) return { ok: false, error: err || 'Ungültiger Wert.', value: v[key] };
        v[key] = f.key === 'startjahr' ? Math.round(x) : x;
        return { ok: !err, error: err, value: x };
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
