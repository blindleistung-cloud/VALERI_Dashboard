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
        var sb = v.lg_lastquelle === 'sb';
        var lg = context && (sb ? context.lastgangSB : context.lastgang);
        if ((v.lg_lastquelle === 'lastgang' || sb) && lg && lg.werte) {
            var f = (Number(v.lg_lastgang_faktor) || 0) / 100, z = Number(v.lg_lastgang_zusatz) || 0;
            var fp = '';
            if (sb && lg.meta && lg.meta.pvAbhaengig && root.PVCPV && root.PVCPV.fingerabdruck) fp = root.PVCPV.fingerabdruck(state.anlagen, v.erz_standortfaktor);
            var lkey = [v.lg_lastquelle, lg.id, f, z, fp].join('|');
            if (cache && cache.lgKey === lkey) return cache.lg;
            var werte = new Float64Array(lg.werte.length);
            for (var i = 0; i < werte.length; i++) werte[i] = lg.werte[i] * f + z;
            // Der künftige Lastgang (#61) ist wie der gemessene ein ¼-h-Lastgang; herkunft unterscheidet beide.
            var prof = { werte: werte, schrittH: 0.25, quelle: 'lastgang', herkunft: sb ? 'sb' : 'messung', ok: true, hinweise: [], tage: kalender(lg.jahr), jahr: lg.jahr, skaliert: f !== 1 || z !== 0 };
            if (sb) {
                prof.sb = lg.meta || {};
                if (prof.skaliert) prof.hinweise.push('Doppelzählung prüfen: Der künftige Lastgang enthält die neuen Verbraucher bereits. Skalierung (' + (f * 100).toLocaleString('de-DE') + ' %) und Zusatzlast (' + z.toLocaleString('de-DE') + ' kW) nur für darüber hinausgehenden Mehrverbrauch verwenden.');
                prof.veraltet = !!(fp && prof.sb.pvFingerabdruck && fp !== prof.sb.pvFingerabdruck);
                if (prof.veraltet) prof.hinweise.push('Der künftige Lastgang ist veraltet: Er enthält PV-geführtes Laden, und die PV-Teilanlagen haben sich seit der Übergabe geändert. Bitte in „Zukünftiger Strombedarf“ erneut übergeben.');
            }
            if (cache) { cache.lgKey = lkey; cache.lg = prof; }
            return prof;
        }
        var key = [v.lg_verbrauch, v.lg_peak, v.lg_grundlast, v.lg_profiltyp, v.preisjahr, v.lg_lastquelle].join('|');
        if (cache && cache.synthKey === key) return cache.synth;
        var syn = synthLastprofil({ verbrauchKWh: v.lg_verbrauch, peakKW: v.lg_peak, grundlastKW: v.lg_grundlast, typ: v.lg_profiltyp, jahr: Number(v.preisjahr) });
        if (v.lg_lastquelle === 'lastgang') syn.hinweise.unshift('Gespeicherter Lastgang nicht verfügbar – es wird mit dem synthetischen Profil gerechnet.');
        if (v.lg_lastquelle === 'sb') syn.hinweise.unshift('Künftiger Lastgang aus „Zukünftiger Strombedarf“ in diesem Browser nicht verfügbar – es wird mit dem synthetischen Profil gerechnet.');
        if (cache) { cache.synthKey = key; cache.synth = syn; }
        return syn;
    }

    /* ------------------------------------------------------------------ */
    /* Energiebilanz Last × Erzeugung (#13)                                */
    /* ------------------------------------------------------------------ */

    /**
     * Zeitschrittsimulation über ein Jahr. Last in kW je Schritt (¼ h oder 1 h,
     * 365 Tage), PV als Stundenwerte (kWh je Stunde = mittlere kW, 8.760 h).
     * Je Schritt: Eigenverbrauch = min(Last, PV), Netzbezug = Rest der Last,
     * Überschuss wird bis zur Einspeisegrenze eingespeist, darüber abgeregelt.
     * @param {Float64Array|number[]} last  kW je Schritt
     * @param {number} schrittH             0,25 oder 1
     * @param {Float64Array|number[]} pv    kW je Stunde (8.760)
     * @param {number} grenzeKW             Einspeisegrenze (Infinity = keine)
     * @param {object} [opt] { reihen: true → Zeitreihen Netzbezug/Einspeisung zurückgeben }
     */
    function energiebilanz(last, schrittH, pv, grenzeKW, opt) {
        opt = opt || {};
        var n = last.length, spH = Math.round(1 / schrittH);
        var grenze = grenzeKW >= 0 ? grenzeKW : Infinity;
        var monate = [];
        for (var m = 0; m < 12; m++) monate.push({ verbrauch: 0, erzeugung: 0, eigenverbrauch: 0, einspeisung: 0, abregelung: 0, netzbezug: 0 });
        var sV = 0, sE = 0, sEV = 0, sEin = 0, sAb = 0, sB = 0;
        var maxL = 0, maxLi = 0, maxB = 0, maxBi = 0, maxEin = 0;
        var bezugR = opt.reihen ? new Float64Array(n) : null;
        var einR = opt.reihen ? new Float64Array(n) : null;
        var monatJeStunde = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
        for (var i = 0; i < n; i++) {
            var h = Math.floor(i / spH);
            var L = last[i] > 0 ? last[i] : 0;
            var G = h < pv.length ? pv[h] : 0;
            var ev = L < G ? L : G;
            var b = L - ev, u = G - ev;
            var ein = u < grenze ? u : grenze;
            var ab = u - ein;
            if (L > maxL) { maxL = L; maxLi = i; }
            if (b > maxB) { maxB = b; maxBi = i; }
            if (ein > maxEin) maxEin = ein;
            if (bezugR) { bezugR[i] = b; einR[i] = ein; }
            var mo = monatJeStunde ? monatJeStunde[h] : Math.min(11, Math.floor(h / 730));
            var M = monate[mo];
            M.verbrauch += L * schrittH; M.erzeugung += G * schrittH; M.eigenverbrauch += ev * schrittH;
            M.einspeisung += ein * schrittH; M.abregelung += ab * schrittH; M.netzbezug += b * schrittH;
            sV += L; sE += G; sEV += ev; sEin += ein; sAb += ab; sB += b;
        }
        var r = {
            schrittH: schrittH, schritte: n, grenzeKW: grenze,
            verbrauchKWh: sV * schrittH, erzeugungKWh: sE * schrittH, eigenverbrauchKWh: sEV * schrittH,
            einspeisungKWh: sEin * schrittH, abregelungKWh: sAb * schrittH, netzbezugKWh: sB * schrittH,
            spitzeVorherKW: maxL, spitzeVorherIndex: maxLi, spitzeNachherKW: maxB, spitzeNachherIndex: maxBi,
            pvBeiSpitzeVorherKW: pv[Math.floor(maxLi / spH)] || 0,
            hoechsteEinspeisungKW: maxEin,
            monate: monate
        };
        r.eigenverbrauchsquote = r.erzeugungKWh > 0 ? r.eigenverbrauchKWh / r.erzeugungKWh : 0;
        r.autarkiegrad = r.verbrauchKWh > 0 ? r.eigenverbrauchKWh / r.verbrauchKWh : 0;
        r.bilanzfehler = r.erzeugungKWh > 0 ? Math.abs(r.erzeugungKWh - r.eigenverbrauchKWh - r.einspeisungKWh - r.abregelungKWh) / r.erzeugungKWh : 0;
        if (bezugR) { r.netzbezugReihe = bezugR; r.einspeisungReihe = einR; }
        return r;
    }

    /** Dauerlinie: absteigend sortierte Werte, auf `punkte` Stützstellen verdichtet. */
    function dauerlinie(werte, schrittH, punkte) {
        var s = Float64Array.from(werte).sort().reverse();
        var n = s.length, k = Math.min(punkte || 200, n), out = [];
        for (var j = 0; j < k; j++) {
            var i = Math.round(j * (n - 1) / (k - 1 || 1));
            out.push({ h: i * schrittH, kw: s[i] });
        }
        return out;
    }

    /** Mittlerer Tagesgang (kW, 24 Stunden) einer Zeitreihe für eine Tagesauswahl. */
    function mittlererTag(werte, schrittH, tagFilter) {
        var spD = Math.round(24 / schrittH), spH = Math.round(1 / schrittH);
        var out = new Array(24).fill(0), n = 0;
        for (var d = 0; d * spD < werte.length; d++) {
            if (!tagFilter(d)) continue;
            n++;
            for (var q = 0; q < spD; q++) out[Math.floor(q / spH)] += werte[d * spD + q] / spH;
        }
        return out.map(function (x) { return n ? x / n : 0; });
    }

    /** Wirksame Einspeisegrenze in kW aus den Parametern. */
    function einspeisegrenzeKW(v, kWp) {
        var g = Number(v.lg_einspeisegrenze);
        if (!(g >= 0)) g = Infinity;
        if (v.erz_einspeise_modus === 'prozent') g = Math.min(g, kWp * (Number(v.erz_einspeise_prozent) || 0) / 100);
        return g;
    }

    var STUETZJAHRE = [1, 10, 20, 30];

    /**
     * Energiebilanz der Liegenschaft mit allen aktiven Teilanlagen: Jahr 1,
     * Beiträge je Teilanlage (inkrementell: Bilanz ohne diese Anlage) und
     * Neusimulation in Stützjahren für die Degradation.
     */
    function bilanzLiegenschaft(prof, anlagen, v, erzJahr1) {
        var PV = root.PVCPV;
        var sf = Number(v.erz_standortfaktor) || 1;
        var grenze = einspeisegrenzeKW(v, erzJahr1.kWp);
        var b = energiebilanz(prof.werte, prof.schrittH, erzJahr1.stunden, grenze, { reihen: true });
        b.erzeugungQuelle = erzJahr1.quelle;
        // Beiträge je Teilanlage: Gesamtbilanz minus Bilanz ohne diese Anlage
        var aktiv = (anlagen || []).filter(function (a) { return a.aktiv; });
        b.beitraege = erzJahr1.anlagen.map(function (r) {
            var ohne = new Float64Array(erzJahr1.stunden.length);
            for (var i = 0; i < ohne.length; i++) ohne[i] = Math.max(0, erzJahr1.stunden[i] - r.stunden[i]);
            var kWpOhne = erzJahr1.kWp - (aktiv.filter(function (a) { return a.id === r.id; })[0] || { kWp: 0 }).kWp;
            var bo = energiebilanz(prof.werte, prof.schrittH, ohne, einspeisegrenzeKW(v, kWpOhne));
            return {
                id: r.id, erzeugungKWh: r.ertragKWh,
                eigenverbrauchKWh: b.eigenverbrauchKWh - bo.eigenverbrauchKWh,
                einspeisungKWh: b.einspeisungKWh - bo.einspeisungKWh,
                abregelungKWh: b.abregelungKWh - bo.abregelungKWh,
                netzbezugMinusKWh: bo.netzbezugKWh - b.netzbezugKWh,
                spitzeMinusKW: bo.spitzeNachherKW - b.spitzeNachherKW,
                eigenverbrauchsquote: r.ertragKWh > 0 ? (b.eigenverbrauchKWh - bo.eigenverbrauchKWh) / r.ertragKWh : 0
            };
        });
        // Degradation: Neusimulation in Stützjahren
        b.verlauf = STUETZJAHRE.map(function (j) {
            var e = j === 1 ? erzJahr1 : PV.erzeugung(anlagen, { standortfaktor: sf, betriebsjahr: j });
            var bj = j === 1 ? b : energiebilanz(prof.werte, prof.schrittH, e.stunden, grenze);
            return { jahr: j, erzeugungKWh: bj.erzeugungKWh, eigenverbrauchKWh: bj.eigenverbrauchKWh, einspeisungKWh: bj.einspeisungKWh,
                abregelungKWh: bj.abregelungKWh, netzbezugKWh: bj.netzbezugKWh, spitzeNachherKW: bj.spitzeNachherKW };
        });
        return b;
    }

    /** Bilanzgrößen im Betriebsjahr n, linear zwischen den Stützjahren interpoliert. */
    function bilanzImJahr(verlauf, n) {
        var v = verlauf;
        if (n <= v[0].jahr) return v[0];
        for (var i = 0; i < v.length - 1; i++) {
            if (n <= v[i + 1].jahr) {
                var t = (n - v[i].jahr) / (v[i + 1].jahr - v[i].jahr), o = { jahr: n };
                Object.keys(v[i]).forEach(function (k) { if (k !== 'jahr') o[k] = v[i][k] + t * (v[i + 1][k] - v[i][k]); });
                return o;
            }
        }
        var a = v[v.length - 2], z = v[v.length - 1], t2 = (n - a.jahr) / (z.jahr - a.jahr), o2 = { jahr: n };
        Object.keys(z).forEach(function (k) { if (k !== 'jahr') o2[k] = Math.max(0, a[k] + t2 * (z[k] - a[k])); });
        return o2;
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
        // Energiebilanz Last × Erzeugung, Netzkosten mit Anlage (#13)
        if (out.erzeugung && prof.ok && out.erzeugung.anlagen.length) {
            var bkey = [ekey, prof === (cacheE && cacheE.lg) ? cacheE.lgKey : (cacheE && cacheE.synthKey), v.lg_einspeisegrenze, v.erz_einspeise_modus, v.erz_einspeise_prozent].join('§');
            var bil;
            if (cacheE && cacheE.bilKey === bkey) bil = cacheE.bil;
            else {
                bil = bilanzLiegenschaft(prof, state.anlagen, v, out.erzeugung);
                if (cacheE) { cacheE.bilKey = bkey; cacheE.bil = bil; }
            }
            out.bilanz = bil;
            // Übergabe an die Netzkosten: Netzbezug und Spitze der Liegenschaft, um die Bilanzwirkung vermindert.
            // Die Spitze wird im Verhältnis Profilspitze nachher/vorher skaliert (synthetisches Profil ≈ Eingabewert).
            var lgK = out.liegenschaft;
            var faktorSpitze = bil.spitzeVorherKW > 0 ? bil.spitzeNachherKW / bil.spitzeVorherKW : 1;
            var mit = {
                netzbezugKWh: Math.max(0, lgK.verbrauchKWh - bil.eigenverbrauchKWh),
                hoechstleistungKW: lgK.peakKW * faktorSpitze
            };
            mit.benutzungsdauerH = benutzungsdauer(mit.netzbezugKWh, mit.hoechstleistungKW);
            bil.mit = mit;
            if (out.netz) {
                out.netz.mit = mit;
                out.netz.vergleich = root.PVCNetz.vergleich({ netzbezugKWh: lgK.verbrauchKWh, hoechstleistungKW: lgK.peakKW }, mit,
                    out.netz.tarif, out.netz.umlagen, v.netz_msb);
            }
        }
        // Batteriespeicher (#14): eigene Simulation mit Ladezustand, Vergleich ohne/mit Speicher
        if (root.PVCSpeicher && v.sp_aktiv && prof.ok) {
            var cacheS = context && context.cache;
            var skey = JSON.stringify([ekey || null, cacheS && (prof === cacheS.lg ? cacheS.lgKey : cacheS.synthKey),
                root.PVCParams.PARAMS.filter(function (p) { return /^(sp_|lg_einspeise|erz_einspeise|netz_|ul_|preisjahr|pr_(?!st_))/.test(p.id); }).map(function (p) { return v[p.id]; }),
                v.sp_invest_modus === 'aufstellung' ? state.kostenSpeicher || {} : null]);
            if (cacheS && cacheS.spKey === skey) out.speicher = cacheS.sp;
            else {
                var kWpS = out.erzeugung ? out.erzeugung.kWp : 0;
                out.speicher = root.PVCSpeicher.auswertung({
                    prof: prof, v: v, erzeugung: out.erzeugung && out.erzeugung.anlagen.length ? out.erzeugung : null,
                    anlagen: state.anlagen, liegenschaft: out.liegenschaft, netz: out.netz || null, grenzeKW: einspeisegrenzeKW(v, kWpS),
                    kostenSpeicher: state.kostenSpeicher || {}
                });
                if (cacheS) { cacheS.spKey = skey; cacheS.sp = out.speicher; }
            }
        }
        // Energiepreis und Einspeiseerlöse Jahr 1 (#18): vermiedener Bezug und Einspeisung zeitgleich bewertet
        if (root.PVCPreise && out.bilanz && out.bilanz.netzbezugReihe) {
            var Pr = root.PVCPreise, pvS = out.erzeugung.stunden;
            out.preise = { pv: Pr.bewertung({ v: v, last: prof.werte, netzbezug: out.bilanz.netzbezugReihe, einspeisung: out.bilanz.einspeisungReihe, schrittH: prof.schrittH, pvStunden: pvS }) };
            if (out.speicher && out.speicher.sim.netzbezugReihe) {
                // vorzeichenrichtig; Verschiebung gegenüber „nur PV“ zum Stundenwert (#38)
                out.preise.speicher = Pr.bewertung({ v: v, last: prof.werte, netzbezug: out.speicher.sim.netzbezugReihe, einspeisung: out.speicher.sim.einspeisungReihe, schrittH: prof.schrittH, pvStunden: pvS,
                    referenz: out.bilanz.netzbezugReihe });
            }
            // Volleinspeisung: gesamte Erzeugung bis zur Einspeisegrenze verkauft, kein vermiedener Bezug
            var gV = einspeisegrenzeKW(v, out.erzeugung.kWp), sphV = Math.round(1 / prof.schrittH), einV = new Float64Array(prof.werte.length);
            for (var iv = 0; iv < einV.length; iv++) einV[iv] = Math.min(pvS[Math.floor(iv / sphV)] || 0, gV >= 0 ? gV : Infinity);
            out.preise.voll = Pr.bewertung({ v: v, last: prof.werte, netzbezug: prof.werte, einspeisung: einV, schrittH: prof.schrittH, pvStunden: pvS });
            out.preise.art = v.pr_einspeise_art === 'voll' ? 'voll' : 'ueberschuss';
        }
        // Wirtschaftlichkeit (#19): Zahlungsreihen, Kapitalwert, Investgrenze, Szenarien, Varianten
        if (root.PVCWirtschaft && out.preise) {
            out.wirtschaft = root.PVCWirtschaft.auswertung(out, v, state.anlagen, {
                cache: context && context.cache, profKey: prof === (cacheE && cacheE.lg) ? cacheE.lgKey : (cacheE && cacheE.synthKey)
            });
        }
        // Sensitivität (#20): Tornado, Spinne, Break-even, Knickstellen, Übergabe an Monte Carlo
        if (root.PVCSensitivitaet && out.wirtschaft) {
            out.sensitivitaet = root.PVCSensitivitaet.auswertung(out, v, { cache: context && context.cache });
        }
        // Einordnung Netzanschluss (#34): NELEV, VDE-AR-N 4110, Nachweise, Schwellen und Hebel
        if (root.PVCRegelwerk) {
            out.einordnung = root.PVCRegelwerk.einordnung(state.anlagen, v);
            if (out.einordnung && out.einordnung.klasse.zertifikat) {
                var cacheR = context && context.cache;
                var rkey = JSON.stringify([ekey || null, prof.ok && (prof === (cacheR && cacheR.lg) ? cacheR.lgKey : (cacheR && cacheR.synthKey)),
                    v.lg_einspeisegrenze, v.erz_einspeise_modus, v.erz_einspeise_prozent, v.sp_aktiv, v.sp_entladeleistung, v.ne_bestand_kw]);
                if (cacheR && cacheR.hebelKey === rkey) out.einordnung.hebel = cacheR.hebel;
                else {
                    out.einordnung.hebel = root.PVCRegelwerk.hebel(out.einordnung, { anlagen: state.anlagen, v: v, prof: prof.ok ? prof : null,
                        erzeugung: out.erzeugung, basis: out.bilanz || null });
                    if (cacheR) { cacheR.hebelKey = rkey; cacheR.hebel = out.einordnung.hebel; }
                }
            } else if (out.einordnung) out.einordnung.hebel = [];
        }
        // 2.500-h-Grenze je Variante (#23): Benutzungsdauer, Tarif, Abstand zur Grenze, Wert der nächsten kW/kWh
        if (out.netz) {
            var N2 = root.PVCNetz, var23 = [{ key: 'ohne', titel: 'ohne PV und Speicher', netzbezugKWh: out.liegenschaft.verbrauchKWh, hoechstleistungKW: out.liegenschaft.peakKW }];
            if (out.netz.mit) var23.push({ key: 'pv', titel: 'mit PV', netzbezugKWh: out.netz.mit.netzbezugKWh, hoechstleistungKW: out.netz.mit.hoechstleistungKW });
            if (out.speicher && out.speicher.mit) var23.push({ key: 'speicher', titel: 'mit PV + Speicher', netzbezugKWh: out.speicher.mit.netzbezugKWh, hoechstleistungKW: out.speicher.mit.hoechstleistungKW });
            var23.forEach(function (x) {
                x.grenzwerte = N2.grenzwerte(x.netzbezugKWh, x.hoechstleistungKW, out.netz.tarif, out.netz.umlagen);
                x.netzentgeltEUR = N2.calcGridCharges(x.netzbezugKWh, x.hoechstleistungKW, out.netz.tarif).summeEUR;
            });
            out.netz.varianten = var23;
        }
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Eckwerte für die Rechenstand-Leiste                                 */
    /* ------------------------------------------------------------------ */

    /**
     * Eckwerte eines Rechenergebnisses für die Rechenstand-Leiste (#31). An ihnen
     * sieht man sofort, ob und wie eine Eingabe wirkt (Diagramme skalieren ihre
     * Achsen automatisch und sehen bei proportionalen Änderungen gleich aus).
     * Zahlen stehen in `wert` (fehlend = null), Textwerte in `text`; `zusatz`
     * ist eine kurze Einordnung unter dem Wert.
     * @returns {Array<{id, label, wert, text?, einheit, nachkomma, zusatz?, vorzeichen?}>}
     */
    function eckwerte(r) {
        r = r || {};
        var e = r.erzeugung || {}, b = r.bilanz || {}, h = (r.wirtschaft && r.wirtschaft.haupt) || null;
        var lik = h && h.szenarien && h.szenarien.likely;
        function zahl(x) { return typeof x === 'number' && isFinite(x) ? x : null; }
        function de(x, n) { return x.toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }); }

        // Hauptvariante: bestimmt Kapitalwert, Investgrenze und Amortisation
        var VARIANTE = { pv: 'PV', speicher: 'PV + Speicher', voll: 'Volleinspeisung' };
        var variante = h ? (VARIANTE[h.id] || h.titel || null) : null;

        // Netzseite der Hauptvariante: Netzbezug und Spitze nach PV (und Speicher); Volleinspeisung = wie ohne PV
        var nv = null, ohne = null;
        if (r.netz && r.netz.varianten && r.bilanz) {
            var key = h ? (h.id === 'voll' ? 'ohne' : h.id) : (r.speicher && r.speicher.mit ? 'speicher' : 'pv');
            r.netz.varianten.forEach(function (x) { if (x.key === key) nv = x; if (x.key === 'ohne') ohne = x; });
        }
        var bd = nv && nv.grenzwerte ? zahl(nv.grenzwerte.benutzungsdauerH) : null;
        var G = (r.netz && r.netz.tarif && r.netz.tarif.grenzeH) || GRENZE_BENUTZUNGSDAUER_H;
        var ne = nv ? zahl(nv.netzentgeltEUR) : null;
        var ersparnis = ne !== null && ohne ? ohne.netzentgeltEUR - ne : null;

        var amort = lik ? zahl(lik.amortisation) : null;
        var T = h && h.modell ? h.modell.T : null;

        return [
            { id: 'variante', label: 'Hauptvariante', wert: null, text: variante, einheit: '', nachkomma: 0,
                zusatz: h && h.titel && h.titel !== variante ? h.titel : null },
            { id: 'kwp', label: 'PV-Leistung', wert: zahl(e.kWp), einheit: 'kWp', nachkomma: 1 },
            nelevEckwert(r.einordnung),
            { id: 'ertrag', label: 'PV-Ertrag', wert: zahl(e.ertragKWh) === null ? null : e.ertragKWh / 1000, einheit: 'MWh/a', nachkomma: 1 },
            { id: 'ev', label: 'Eigenverbrauch', wert: zahl(b.eigenverbrauchsquote) === null ? null : b.eigenverbrauchsquote * 100, einheit: '%', nachkomma: 1 },
            { id: 'bd', label: 'Benutzungsdauer', wert: bd, einheit: 'h', nachkomma: 0,
                zusatz: bd === null ? null : (bd >= G ? 'ab ' : 'unter ') + de(G, 0) + ' h' },
            { id: 'ne', label: 'Netzentgelt nachher', wert: ne, einheit: '€/a', nachkomma: 0,
                zusatz: ersparnis === null ? null : (Math.round(ersparnis) >= 0 ? 'Ersparnis ' + de(Math.round(ersparnis), 0) : 'Mehrkosten ' + de(-Math.round(ersparnis), 0)) + ' €/a ggü. ohne PV' },
            { id: 'kw', label: 'Kapitalwert', wert: lik ? zahl(lik.kapitalwert) : null, einheit: '€', nachkomma: 0, vorzeichen: true },
            { id: 'grenze', label: 'Investgrenze', wert: h ? zahl(h.investgrenzeJeKWp) : null, einheit: '€/kWp', nachkomma: 0 },
            { id: 'amort', label: 'Amortisation dyn.', wert: amort, einheit: 'a', nachkomma: 1,
                text: lik && amort === null ? 'keine' : undefined, zusatz: lik && amort === null && T ? 'nicht innerhalb von ' + T + ' Jahren' : null }
        ];
    }

    /** Eckwert der Einordnung Netzanschluss (#34): Textwert mit Ampel, ΣP_E,max als Zusatz. */
    function nelevEckwert(E) {
        var x = { id: 'nelev', label: 'Netzanschluss (NELEV)', wert: null, text: undefined, einheit: '', nachkomma: 0, zusatz: null, ampel: null };
        if (!E || !(E.groessen.summePEmax > 0)) return x;
        var k = E.klasse;
        x.text = k.zertifikat ? 'Zertifikat ' + k.typ : k.id === 'unter' ? 'VDE 4105' : 'ohne Zertifikat';
        x.ampel = k.zertifikat ? 'rot' : E.naechste && E.naechste.ampel === 'gelb' ? 'gelb' : 'gruen';
        x.zusatz = 'ΣP_E,max ' + Math.round(E.groessen.summePEmax).toLocaleString('de-DE') + ' kW AC' +
            (E.groessen.begrenzt ? ', Einspeisung ' + Math.round(E.groessen.pAVE).toLocaleString('de-DE') + ' kW' : '');
        x.titel = E.satz;
        return x;
    }

    /** Was die Leiste für einen Eckwert anzeigt – Zahl in angezeigter Genauigkeit, sonst Text oder null. */
    function eckwertAnzeige(x) {
        if (!x) return null;
        if (x.wert !== null && x.wert !== undefined) return Math.round(x.wert * Math.pow(10, x.nachkomma || 0));
        return x.text === undefined ? null : x.text;
    }

    /**
     * Vergleicht zwei Eckwert-Listen. Eine Änderung zählt erst, wenn sie in der
     * angezeigten Genauigkeit sichtbar ist. Textwerte und Wechsel zwischen Zahl
     * und „fehlt“ zählen als Änderung ohne Differenz (delta = null).
     * @returns {Object<string, {delta, geaendert}>}
     */
    function eckwerteVergleich(alt, neu) {
        var out = {};
        var a = {};
        (alt || []).forEach(function (x) { a[x.id] = x; });
        (neu || []).forEach(function (x) {
            var v = a[x.id];
            var geaendert = !!v && eckwertAnzeige(v) !== eckwertAnzeige(x);
            var beideZahl = v && typeof v.wert === 'number' && typeof x.wert === 'number';
            out[x.id] = { delta: beideZahl ? x.wert - v.wert : null, geaendert: geaendert };
        });
        return out;
    }

    /**
     * Bezug der Änderungsanzeige: der gemerkte Vergleichsstand, sonst die
     * vorherige Berechnung. Mit Vergleichsstand summieren sich die Wirkungen
     * mehrerer Eingaben.
     * @param {Array} neu      Eckwerte der aktuellen Berechnung
     * @param {Array|null} vorher   Eckwerte der vorherigen Berechnung
     * @param {Array|null} gemerkt  Eckwerte des gemerkten Vergleichsstands
     * @returns {{bezug: 'vergleich'|'vorher'|null, vergleich: Object, anzahl: number}}
     */
    function eckwerteBezug(neu, vorher, gemerkt) {
        var basis = gemerkt || vorher || null;
        var vgl = basis ? eckwerteVergleich(basis, neu) : {};
        return {
            bezug: gemerkt ? 'vergleich' : vorher ? 'vorher' : null,
            vergleich: vgl,
            anzahl: Object.keys(vgl).filter(function (k) { return vgl[k].geaendert; }).length
        };
    }

    /**
     * Was im Ergebnis fehlt, warum und in welchem Tab es sich beheben lässt.
     * @returns {Array<{text, tab}>} leere Liste = vollständig
     */
    function rechenlueckenDetails(r) {
        r = r || {};
        var out = [];
        var lpUngueltig = r.lastprofil && !r.lastprofil.ok;
        var keinePV = !r.erzeugung || !r.erzeugung.anlagen || !r.erzeugung.anlagen.length;
        if (lpUngueltig) out.push({ text: 'Lastprofil (Tab 1) ungültig' + (r.lastprofil.hinweise && r.lastprofil.hinweise.length ? ' – ' + r.lastprofil.hinweise[0] : ''), tab: 'tab-liegenschaft' });
        if (keinePV) out.push({ text: 'keine aktive PV-Teilanlage (Tab 3)', tab: 'tab-erzeugung' });
        if (!r.netz) out.push({ text: 'Netzentgelte unvollständig (Tab 2)', tab: 'tab-netz' });
        if (!r.bilanz) out.push({ text: 'Energiebilanz fehlt', tab: lpUngueltig ? 'tab-liegenschaft' : 'tab-erzeugung' });
        if (!r.wirtschaft) out.push({ text: 'Wirtschaftlichkeit fehlt', tab: lpUngueltig ? 'tab-liegenschaft' : keinePV ? 'tab-erzeugung' : 'tab-preise' });
        return out;
    }

    /**
     * Was im Ergebnis fehlt und warum – für die Rechenstand-Leiste.
     * @returns {string[]} leere Liste = vollständig
     */
    function rechenluecken(r) {
        return rechenlueckenDetails(r).map(function (x) { return x.text; });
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
        energiebilanz: energiebilanz,
        dauerlinie: dauerlinie,
        mittlererTag: mittlererTag,
        einspeisegrenzeKW: einspeisegrenzeKW,
        STUETZJAHRE: STUETZJAHRE,
        bilanzLiegenschaft: bilanzLiegenschaft,
        bilanzImJahr: bilanzImJahr,
        computeAll: computeAll,
        eckwerte: eckwerte,
        eckwerteVergleich: eckwerteVergleich,
        eckwerteBezug: eckwerteBezug,
        rechenlueckenDetails: rechenlueckenDetails,
        rechenluecken: rechenluecken
    };

    root.PVCMath = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
