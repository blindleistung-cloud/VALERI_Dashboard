/*
 * pv_campus_math.js – Rechenkern des PV-Campus Analysators
 *
 * Reine Funktionen ohne DOM-Zugriff, im Browser als globales `PVCMath`,
 * in Node per `require` testbar. Nutzt den gemeinsamen Barwert-Kern
 * `ValeriCore` (valeri_core.js).
 */
(function (root) {
    'use strict';

    var GRENZE_BENUTZUNGSDAUER_H = 2500;   // Jahresleistungspreissystem
    var STUNDEN_JAHR = 8760;

    /** Benutzungsdauer h = Netzbezug (kWh) / Jahreshöchstleistung (kW). */
    function benutzungsdauer(netzbezugKWh, hoechstleistungKW) {
        if (!(hoechstleistungKW > 0)) return 0;
        return netzbezugKWh / hoechstleistungKW;
    }

    /* ------------------------------------------------------------------ */
    /* Liegenschaft: Kennzahlen (#5)                                         */
    /* ------------------------------------------------------------------ */

    /**
     * Abgeleitete Kennzahlen aus Jahresverbrauch, Höchstleistung und Grundlast.
     * Grenzleistung P* = Netzbezug / 2.500 h: Bei P ≤ P* liegt h ≥ 2.500 h.
     */
    function liegenschaftKennzahlen(verbrauchKWh, peakKW, grundlastKW, grenzeH) {
        var G = grenzeH || GRENZE_BENUTZUNGSDAUER_H;
        var h = benutzungsdauer(verbrauchKWh, peakKW);
        var mittlereLast = verbrauchKWh / STUNDEN_JAHR;
        return {
            verbrauchKWh: verbrauchKWh,
            peakKW: peakKW,
            benutzungsdauerH: h,
            tarif: h >= G ? 'ab' : 'unter',
            abstandGrenzeH: h - G,
            grenzleistungKW: verbrauchKWh / G,                 // P*
            abstandLeistungKW: verbrauchKWh / G - peakKW,      // > 0: Spitze dürfte um so viel steigen
            netzbezugAnGrenzeKWh: G * peakKW,                  // Netzbezug, bei dem h = 2.500 h (gleiche Spitze)
            abstandEnergieKWh: verbrauchKWh - G * peakKW,      // > 0: so viel Netzbezug bis zur Grenze einsparbar
            mittlereLastKW: mittlereLast,
            lastfaktor: peakKW > 0 ? mittlereLast / peakKW : 0,
            spreadKW: peakKW - grundlastKW,
            spreadFaktor: grundlastKW > 0 ? peakKW / grundlastKW : Infinity,
            grundlastAnteilEnergie: verbrauchKWh > 0 ? grundlastKW * STUNDEN_JAHR / verbrauchKWh : 0
        };
    }

    /* ------------------------------------------------------------------ */
    /* Kalender: Wochentage und bundesweite Feiertage                      */
    /* ------------------------------------------------------------------ */

    /** Ostersonntag (gregorianisch, Algorithmus nach Meeus/Jones/Butcher) als [Monat 1–12, Tag]. */
    function ostersonntag(jahr) {
        var a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100;
        var d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
        var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
        var l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
        var monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
        return [monat, tag];
    }

    function isoDate(jahr, monat, tag) {
        return jahr + '-' + (monat < 10 ? '0' : '') + monat + '-' + (tag < 10 ? '0' : '') + tag;
    }

    /** Bundesweite gesetzliche Feiertage eines Jahres als Menge von ISO-Daten. */
    function feiertage(jahr) {
        var o = ostersonntag(jahr);
        var ostern = Date.UTC(jahr, o[0] - 1, o[1]);
        var tag = 86400000;
        var rel = function (n) { var d = new Date(ostern + n * tag); return isoDate(jahr, d.getUTCMonth() + 1, d.getUTCDate()); };
        var set = {};
        [isoDate(jahr, 1, 1), rel(-2), rel(1), isoDate(jahr, 5, 1), rel(39), rel(50), isoDate(jahr, 10, 3),
            isoDate(jahr, 12, 25), isoDate(jahr, 12, 26)].forEach(function (d) { set[d] = true; });
        return set;
    }

    /**
     * 365 Tage eines Jahres (29. Februar entfällt, damit alle Zeitreihen
     * 8.760 h bzw. 35.040 ¼ h lang sind) mit Tagtyp:
     * 'werktag' | 'samstag' | 'sonntag' (Sonn- und Feiertage, 24.–31.12.)
     */
    function kalender(jahr) {
        var ft = feiertage(jahr);
        var out = [];
        var t = Date.UTC(jahr, 0, 1);
        while (out.length < 365) {
            var d = new Date(t);
            t += 86400000;
            var mo = d.getUTCMonth() + 1, da = d.getUTCDate();
            if (mo === 2 && da === 29) continue;
            var wd = d.getUTCDay();
            var iso = isoDate(jahr, mo, da);
            var typ = (wd === 0 || ft[iso] || (mo === 12 && da >= 24)) ? 'sonntag' : wd === 6 ? 'samstag' : 'werktag';
            out.push({ iso: iso, monat: mo, tag: da, wochentag: wd, typ: typ, feiertag: !!ft[iso] });
        }
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Synthetisches Lastprofil (#5)                                       */
    /* ------------------------------------------------------------------ */

    function stufen(def) {
        // def: Liste [abStunde, Wert] → 24 Stundenwerte
        var out = new Array(24);
        for (var h = 0; h < 24; h++) {
            var v = def[0][1];
            for (var i = 0; i < def.length; i++) if (h >= def[i][0]) v = def[i][1];
            out[h] = v;
        }
        return out;
    }

    /** Relative Tagesgänge (0…1) je Profiltyp und Tagtyp sowie Winterzuschlag. */
    var PROFILTYPEN = {
        kaserne: {
            label: 'Kaserne',
            winter: 0.10,
            werktag: stufen([[0, 0.25], [6, 0.55], [7, 0.95], [11, 1.0], [13, 0.95], [16, 0.7], [18, 0.6], [22, 0.35]]),
            samstag: stufen([[0, 0.25], [7, 0.38], [11, 0.42], [14, 0.38], [18, 0.45], [22, 0.3]]),
            sonntag: stufen([[0, 0.25], [7, 0.33], [11, 0.38], [14, 0.33], [18, 0.42], [22, 0.3]])
        },
        verwaltung: {
            label: 'Verwaltung',
            winter: 0.08,
            werktag: stufen([[0, 0.08], [6, 0.3], [7, 0.8], [9, 1.0], [12, 0.95], [13, 1.0], [16, 0.7], [17, 0.4], [18, 0.2], [20, 0.08]]),
            samstag: stufen([[0, 0.08], [8, 0.12], [14, 0.08]]),
            sonntag: stufen([[0, 0.07]])
        },
        werkstatt: {
            label: 'Werkstatt',
            winter: 0.05,
            werktag: stufen([[0, 0.06], [5, 0.3], [6, 1.0], [9, 0.95], [10, 1.0], [12, 0.85], [13, 1.0], [14, 0.8], [15, 0.4], [16, 0.12], [18, 0.06]]),
            samstag: stufen([[0, 0.06], [7, 0.12], [13, 0.06]]),
            sonntag: stufen([[0, 0.05]])
        }
    };

    function mulberry32(seed) {
        var a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /** Normierte Profilform s ∈ [0, 1] (8.760 Stundenwerte). */
    function profilForm(typ, jahr) {
        var T = PROFILTYPEN[typ] || PROFILTYPEN.kaserne;
        var tage = kalender(jahr);
        var rnd = mulberry32(17463 + jahr);
        var raw = new Float64Array(STUNDEN_JAHR);
        var min = Infinity, max = -Infinity;
        for (var d = 0; d < 365; d++) {
            // Winterzuschlag mit Maximum Mitte Januar
            var saison = 1 + T.winter * Math.cos(2 * Math.PI * (d - 15) / 365);
            var gang = T[tage[d].typ];
            var tagesStreuung = 1 + 0.06 * (rnd() - 0.5);
            for (var h = 0; h < 24; h++) {
                var v = saison * gang[h] * tagesStreuung * (1 + 0.04 * (rnd() - 0.5));
                raw[d * 24 + h] = v;
                if (v < min) min = v;
                if (v > max) max = v;
            }
        }
        for (var i = 0; i < STUNDEN_JAHR; i++) raw[i] = (raw[i] - min) / (max - min);
        return { form: raw, tage: tage };
    }

    function summePotenz(form, g) {
        var s = 0;
        for (var i = 0; i < form.length; i++) s += form[i] > 0 ? Math.pow(form[i], g) : 0;
        return s;
    }

    /**
     * Synthetisches Stundenlastprofil: L = Grundlast + (Peak − Grundlast) · k · s^γ.
     * γ wird so bestimmt, dass der Jahresverbrauch getroffen wird; k korrigiert
     * den Rest exakt. Minimum = Grundlast, Maximum ≈ Höchstleistung.
     * @returns {{werte:Float64Array, schrittH:number, gamma:number, hinweise:string[], ok:boolean, tage:Array}}
     */
    function synthLastprofil(opts) {
        var E = opts.verbrauchKWh, P = opts.peakKW, B = Math.max(0, opts.grundlastKW || 0);
        var jahr = opts.jahr || 2026;
        var hinweise = [];
        var res = { werte: null, schrittH: 1, gamma: null, hinweise: hinweise, ok: false, tage: null, quelle: 'synthetisch', profiltyp: opts.typ };
        if (!(E > 0) || !(P > 0)) { hinweise.push('Jahresverbrauch und Höchstleistung müssen größer als 0 sein.'); return res; }
        if (B >= P) { hinweise.push('Die Grundlast muss kleiner als die Jahreshöchstleistung sein.'); return res; }
        if (E <= B * STUNDEN_JAHR) {
            hinweise.push('Der Jahresverbrauch ist kleiner als Grundlast × 8.760 h (' + Math.round(B * STUNDEN_JAHR).toLocaleString('de-DE') + ' kWh) – Grundlast prüfen.');
            return res;
        }
        if (E >= P * STUNDEN_JAHR) { hinweise.push('Der Jahresverbrauch ist größer als Höchstleistung × 8.760 h – Werte prüfen.'); return res; }

        var pf = profilForm(opts.typ, jahr);
        var form = pf.form;
        var ziel = (E - B * STUNDEN_JAHR) / (P - B);      // geforderte Summe von s^γ
        var lo = Math.log(1e-3), hi = Math.log(1e3);
        var sLo = summePotenz(form, Math.exp(lo)), sHi = summePotenz(form, Math.exp(hi));
        var g;
        if (ziel >= sLo) { g = Math.exp(lo); hinweise.push('Profilform reicht für diesen hohen Lastfaktor kaum aus – Profiltyp prüfen.'); }
        else if (ziel <= sHi) { g = Math.exp(hi); hinweise.push('Profilform reicht für diesen niedrigen Lastfaktor kaum aus – Profiltyp prüfen.'); }
        else {
            for (var it = 0; it < 80; it++) {
                var mid = (lo + hi) / 2;
                var sm = summePotenz(form, Math.exp(mid));
                if (sm > ziel) lo = mid; else hi = mid;           // Summe fällt mit γ
                if (hi - lo < 1e-12) break;
            }
            g = Math.exp((lo + hi) / 2);
        }
        var summe = summePotenz(form, g);
        var k = ziel / summe;
        var werte = new Float64Array(STUNDEN_JAHR);
        for (var i = 0; i < STUNDEN_JAHR; i++) {
            werte[i] = B + (P - B) * k * (form[i] > 0 ? Math.pow(form[i], g) : 0);
        }
        if (Math.abs(k - 1) > 0.01) hinweise.push('Höchstleistung weicht um ' + ((k - 1) * 100).toFixed(1).replace('.', ',') + ' % ab.');
        res.werte = werte;
        res.gamma = g;
        res.tage = pf.tage;
        res.ok = true;
        return res;
    }

    /** Statistik einer Lastzeitreihe (kW je Schritt). */
    function lastStatistik(werte, schrittH) {
        var n = werte.length, sum = 0, max = -Infinity, maxIdx = 0, min = Infinity;
        for (var i = 0; i < n; i++) {
            var v = werte[i];
            sum += v;
            if (v > max) { max = v; maxIdx = i; }
            if (v < min) min = v;
        }
        var sorted = Float64Array.from(werte).sort();
        var q05 = sorted[Math.floor(0.05 * (n - 1))];
        var energie = sum * schrittH;
        return {
            energieKWh: energie, peakKW: max, peakIndex: maxIdx, minKW: min, grundlast5KW: q05,
            mittelKW: sum / n, benutzungsdauerH: max > 0 ? energie / max : 0
        };
    }

    /**
     * Lastprofil, mit dem gerechnet wird: gemessener Lastgang (¼ h, skaliert),
     * sofern vorhanden und gewählt, sonst das synthetische Stundenprofil.
     * context.lastgang = { id, jahr, werte: Float64Array(35.040) } (aus IndexedDB)
     */
    function aktivesLastprofil(state, context) {
        var P = root.PVCParams;
        var v = P.getValues(state);
        var cache = context && context.cache;
        var lg = context && context.lastgang;
        if (v.lg_lastquelle === 'lastgang' && lg && lg.werte) {
            var f = (Number(v.lg_lastgang_faktor) || 0) / 100, z = Number(v.lg_lastgang_zusatz) || 0;
            var lkey = [lg.id, f, z].join('|');
            if (cache && cache.lgKey === lkey) return cache.lg;
            var werte = new Float64Array(lg.werte.length);
            for (var i = 0; i < werte.length; i++) werte[i] = lg.werte[i] * f + z;
            var prof = { werte: werte, schrittH: 0.25, quelle: 'lastgang', ok: true, hinweise: [], tage: kalender(lg.jahr), jahr: lg.jahr, skaliert: f !== 1 || z !== 0 };
            if (cache) { cache.lgKey = lkey; cache.lg = prof; }
            return prof;
        }
        var key = [v.lg_verbrauch, v.lg_peak, v.lg_grundlast, v.lg_profiltyp, v.preisjahr].join('|');
        if (cache && cache.synthKey === key) return cache.synth;
        var syn = synthLastprofil({ verbrauchKWh: v.lg_verbrauch, peakKW: v.lg_peak, grundlastKW: v.lg_grundlast, typ: v.lg_profiltyp, jahr: Number(v.preisjahr) });
        if (v.lg_lastquelle === 'lastgang') syn.hinweise.unshift('Gespeicherter Lastgang nicht verfügbar – es wird mit dem synthetischen Profil gerechnet.');
        if (cache) { cache.synthKey = key; cache.synth = syn; }
        return syn;
    }

    /**
     * Gesamtberechnung aus dem Zustand des Controllers. Wird mit jedem Issue
     * um weitere Ergebnisblöcke erweitert.
     * @param {Object} state   Zustand (siehe PVC.createDefaultState)
     * @param {Object} context Laufzeitdaten außerhalb des Zustands (Cache, Lastgang-Werte)
     */
    function computeAll(state, context) {
        var P = root.PVCParams;
        var v = P.getValues(state);
        var out = {};
        var prof = aktivesLastprofil(state, context);
        out.lastprofil = prof;
        out.lastprofilStat = prof.ok ? lastStatistik(prof.werte, prof.schrittH) : null;
        if (prof.quelle === 'lastgang') {
            // Kennzahlen aus dem (skalierten) gemessenen Lastgang
            var st = out.lastprofilStat;
            out.liegenschaft = liegenschaftKennzahlen(st.energieKWh, st.peakKW, st.grundlast5KW);
            out.liegenschaft.quelle = 'lastgang';
        } else {
            out.liegenschaft = liegenschaftKennzahlen(v.lg_verbrauch, v.lg_peak, v.lg_grundlast);
            out.liegenschaft.quelle = 'eingabe';
        }
        // Netzkosten heute (ohne Anlage): Netzentgelte, Umlagen, Steuern, Messstellenbetrieb (#10)
        if (root.PVCNetz) {
            var tarif = root.PVCNetz.tarifAusParametern(v);
            var uml = root.PVCNetz.umlagenAusParametern(v);
            if (tarif) {
                out.netz = {
                    tarif: tarif, umlagen: uml,
                    ohne: root.PVCNetz.netzkosten(out.liegenschaft.verbrauchKWh, out.liegenschaft.peakKW, tarif, uml, v.netz_msb),
                    grenzwerte: root.PVCNetz.grenzwerte(out.liegenschaft.verbrauchKWh, out.liegenschaft.peakKW, tarif, uml)
                };
            }
        }
        // PV-Erzeugung im ersten Betriebsjahr, Referenzstandort Hannover (#12)
        if (root.PVCPV && root.PVCPV.erzeugung && state.anlagen) {
            var cacheE = context && context.cache;
            var ekey = JSON.stringify([state.anlagen, v.erz_standortfaktor, root.PVCPV.profilQuelle().quelle]);
            if (cacheE && cacheE.erzKey === ekey) out.erzeugung = cacheE.erz;
            else {
                out.erzeugung = root.PVCPV.erzeugung(state.anlagen, { standortfaktor: Number(v.erz_standortfaktor) || 1 });
                if (cacheE) { cacheE.erzKey = ekey; cacheE.erz = out.erzeugung; }
            }
        }
        return out;
    }

    var api = {
        GRENZE_BENUTZUNGSDAUER_H: GRENZE_BENUTZUNGSDAUER_H,
        STUNDEN_JAHR: STUNDEN_JAHR,
        benutzungsdauer: benutzungsdauer,
        liegenschaftKennzahlen: liegenschaftKennzahlen,
        ostersonntag: ostersonntag,
        feiertage: feiertage,
        kalender: kalender,
        PROFILTYPEN: PROFILTYPEN,
        profilForm: profilForm,
        synthLastprofil: synthLastprofil,
        lastStatistik: lastStatistik,
        aktivesLastprofil: aktivesLastprofil,
        mulberry32: mulberry32,
        computeAll: computeAll
    };

    root.PVCMath = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
