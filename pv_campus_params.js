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

    var NUTZER = 'Eingabe Nutzer';

    /* Parameterliste – Reihenfolge = Anzeigereihenfolge je Gruppe */
    var PARAMS = [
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
        'preise.jahr': { label: 'Preisjahr', tab: 'tab-preise' },
        'preise.umlagen': { label: 'Steuern und Umlagen', tab: 'tab-preise' }
    };

    function registerGroups(obj) {
        Object.keys(obj).forEach(function (k) { GROUPS[k] = obj[k]; });
    }

    var BY_ID = {};
    PARAMS.forEach(function (p) { BY_ID[p.id] = p; });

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
            PARAMS.push(p);
            BY_ID[p.id] = p;
        });
    }

    function resolve(x, state) { return typeof x === 'function' ? x(state) : x; }

    function isLocked(id) { return !!CATEGORIES[def(id).category].locked || def(id).type === 'fixed'; }

    function getDefault(state, id) { return resolve(def(id).default, state); }

    function hasOverride(state, id) {
        var o = state && state.overrides && state.overrides[id];
        return !!(o && Object.prototype.hasOwnProperty.call(o, 'value'));
    }

    /** Aktueller Wert eines Parameters (Überschreibung > Nutzerwert > Vorgabe). */
    function getValue(state, id) {
        var p = def(id);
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
        if (hasOverride(state, id)) return 'ueberschrieben';
        var p = def(id);
        if (state && state.values && Object.prototype.hasOwnProperty.call(state.values, id) && !CATEGORIES[p.category].locked &&
            !valuesEqual(state.values[id], getDefault(state, id))) return 'geaendert';
        return 'vorgabe';
    }

    /** Quelle und Stand eines Werts (eigene Angabe vor Definition). */
    function getSource(state, id) {
        var p = def(id);
        if (hasOverride(state, id)) {
            var o = state.overrides[id];
            return { source: o.source || 'Eigene Angabe', asOf: o.asOf || '', eigen: true };
        }
        var s = state && state.sources && state.sources[id];
        if (s && (s.source || s.asOf)) return { source: s.source || NUTZER, asOf: s.asOf || '', eigen: true };
        var status = getStatus(state, id);
        if (status === 'geaendert') {
            return { source: NUTZER, asOf: '', eigen: true, vorgabeQuelle: resolve(p.source, state) };
        }
        return { source: resolve(p.source, state) || NUTZER, asOf: resolve(p.asOf, state) || '', eigen: false };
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
        return PARAMS.filter(function (p) { return (!filter || filter(p)) && p.report !== false; }).map(function (p) {
            var src = getSource(state, p.id);
            var status = getStatus(state, p.id);
            return {
                id: p.id, label: p.label, group: p.group, unit: p.unit || '',
                value: getValue(state, p.id), display: displayValue(state, p.id),
                category: p.category, categoryLabel: CATEGORIES[p.category].label,
                source: src.source, asOf: src.asOf, asOfDisplay: formatDate(src.asOf),
                status: status,
                statusLabel: status === 'ueberschrieben' ? 'überschrieben' : status === 'geaendert' ? 'geändert' : 'Vorgabe',
                defaultDisplay: status === 'vorgabe' ? '' : formatDefault(state, p)
            };
        });
    }

    function formatDefault(state, p) {
        var d = getDefault(state, p.id);
        if (p.type === 'number') return new Intl.NumberFormat('de-DE', { maximumFractionDigits: decimalsFromStep(p.step) }).format(d);
        return String(d);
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
        registerGroups: registerGroups,
        umlagenFuerJahr: umlagenFuerJahr,
        preisjahr: preisjahr,
        def: def,
        register: register,
        resolve: resolve,
        isLocked: isLocked,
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
        byCategory: byCategory,
        displayValue: displayValue,
        decimalsFromStep: decimalsFromStep,
        formatDate: formatDate,
        reportRows: reportRows
    };

    root.PVCParams = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
