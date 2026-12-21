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
