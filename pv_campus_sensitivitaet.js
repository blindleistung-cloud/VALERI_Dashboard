/*
 * pv_campus_sensitivitaet.js – Sensitivität der Wirtschaftlichkeit (#20):
 * Tornado, Spinnendiagramm, Break-even-Werte, Knickstellen (2.500 h,
 * Staffelgrenze 1 GWh) und Übergabe an die Monte-Carlo-Simulation.
 *
 * Reine Rechenfunktionen, kein DOM-Zugriff. Globales Objekt `PVCSensitivitaet`.
 * Grundlage ist das Modell der Hauptvariante aus PVCWirtschaft (Likely);
 * jede Stellschraube wird einzeln verändert, alle übrigen bleiben auf Likely.
 */
(function (root) {
    'use strict';

    var P = root.PVCParams;
    var STAND = '2026-12-06';

    if (P && P.register) {
        P.registerGroups({
            'sen.grund': { label: 'Sensitivität – Zielgröße und Spannweite', tab: 'tab-sensitivitaet' }
        });
        P.register([
            {
                id: 'sen_ziel', group: 'sen.grund', label: 'Zielgröße', type: 'select', category: 'stellschraube', default: 'kapitalwert',
                options: [{ value: 'kapitalwert', label: 'Kapitalwert der Hauptvariante' }, { value: 'investgrenze', label: 'Investgrenze PV je 100 kWp' }],
                source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Größe, deren Veränderung das Tornado-Diagramm zeigt. Die Investgrenze hängt nicht von der PV-Investition ab; diese Stellschraube entfällt dann.'
            },
            {
                id: 'sen_rel', group: 'sen.grund', label: 'Spannweite relativ', unit: '± %', type: 'number', step: 1, min: 1, max: 50,
                category: 'stellschraube', default: 10, source: 'Annahme', asOf: STAND,
                help: 'Veränderung der Preise, Mengen und Kosten nach unten und oben.'
            },
            {
                id: 'sen_pp', group: 'sen.grund', label: 'Spannweite Zins und Steigerung', unit: '± Prozentpunkte', type: 'number', step: 0.25, min: 0.25, max: 5,
                category: 'stellschraube', default: 1, source: 'Annahme', asOf: STAND,
                help: 'Veränderung von Zinssatz und Preissteigerung in Prozentpunkten.'
            }
        ]);
    }

    /* ------------------------------------------------------------------ */
    /* Stellschrauben                                                       */
    /* ------------------------------------------------------------------ */

    /**
     * Stellschrauben. art 'rel': x ist eine relative Änderung (0,1 = +10 %),
     * art 'pp': x ist eine Änderung in Prozentpunkten (1 = +1 Pp.).
     */
    var TREIBER = [
        { key: 'energie', label: 'Energiepreis', art: 'rel' },
        { key: 'spread', label: 'Preisspread (Speicher)', art: 'rel' },
        { key: 'ev', label: 'Eigenverbrauch', art: 'rel' },
        { key: 'ertrag', label: 'PV-Ertrag', art: 'rel' },
        { key: 'zins', label: 'Zinssatz', art: 'pp' },
        { key: 'steig', label: 'Preissteigerung', art: 'pp' },
        { key: 'netz', label: 'Netzentgelte', art: 'rel' },
        { key: 'invest', label: 'Investition PV', art: 'rel' },
        { key: 'speicher', label: 'Speicherkosten', art: 'rel' },
        { key: 'betrieb', label: 'Betriebskosten', art: 'rel' },
        { key: 'erloes', label: 'Einspeiseerlös', art: 'rel' }
    ];

    /** Stellschrauben, die für das Modell eine Wirkung haben können. */
    function treiberFuer(m, ziel) {
        var y1 = m.jahr(1);
        // große Positionen der Kostenaufstellung (≥ 10 % der PV-Baukosten, #33) als eigene Balken
        var pos = ziel === 'investgrenze' ? [] : (m.kostenPos || []).map(function (k) {
            return { key: 'kpos:' + k.id, label: 'Kosten ' + k.label, art: 'rel', pos: true, eur: k.eur };
        });
        return TREIBER.filter(function (t) {
            if (t.key === 'speicher') return m.investSpEUR > 0;
            if (t.key === 'ev') return y1.vermiedenKWh > 0;
            if (t.key === 'spread') return Math.abs(y1.zeitEUR || 0) > 0.5;
            if (t.key === 'erloes') return y1.einKWh > 0;
            if (t.key === 'invest') return ziel !== 'investgrenze' && m.investPVEUR > 0;
            return true;
        }).concat(pos);
    }

    /**
     * Modell mit einer veränderten Stellschraube.
     * @param {object} m   Grundmodell (PVCWirtschaft.modell)
     * @param {string} key Stellschraube
     * @param {number} x   relative Änderung bzw. Prozentpunkte
     * @param {object} ctx { ertragSkala(f) → Skalen } für den PV-Ertrag
     */
    function variiere(m, key, x, ctx) {
        var f = 1 + x, d = x / 100, basis = m.jahr;
        var o = Object.assign({}, m);
        switch (key) {
            case 'energie':
                o.energieCt = m.energieCt * f; o.erloesNachCt = m.erloesNachCt * f; break;
            case 'spread':
                // Preisunterschiede skaliert, Mittel unverändert: wirkt auf den Zeitwert der Verschiebung (#38)
                o.zeitFaktor = (m.zeitFaktor === undefined ? 1 : m.zeitFaktor) * f; break;
            case 'ev':
                // Eigenverbrauch verschiebt sich zulasten bzw. zugunsten der Einspeisung (Energieerhaltung)
                o.jahr = function (t, sk) {
                    var y = basis(t, sk), dv = Math.max(-y.vermiedenKWh, Math.min(y.vermiedenKWh * x, y.einKWh));
                    return Object.assign({}, y, { vermiedenKWh: y.vermiedenKWh + dv, einKWh: y.einKWh - dv, netzbezugKWh: Math.max(0, y.netzbezugKWh - dv) });
                };
                break;
            case 'ertrag':
                var sk = ctx && ctx.ertragSkala ? ctx.ertragSkala(f) : { ev: f, ein: f, erz: f };
                o.jahr = function (t) { return basis(t, sk); };
                break;
            case 'zins':
                o.r = m.r + d; break;
            case 'steig':
                o.st = { energie: m.st.energie + d, netz: m.st.netz + d, umlagen: m.st.umlagen + d, betrieb: m.st.betrieb }; break;
            case 'netz':
                o.netzFaktor = (m.netzFaktor === undefined ? 1 : m.netzFaktor) * f; break;
            case 'invest':
                o.investEUR = m.investEUR + m.investPVEUR * x; o.investPVEUR = m.investPVEUR * f;
                o.ersatz = m.ersatz.map(function (e) { return e.art === 'wr' ? Object.assign({}, e, { eur: e.eur * f }) : e; });
                break;
            case 'speicher':
                o.investEUR = m.investEUR + m.investSpEUR * x; o.investSpEUR = m.investSpEUR * f;
                o.betriebEURa = m.betriebEURa + m.betriebSpEURa * x; o.betriebSpEURa = m.betriebSpEURa * f;
                o.ersatz = m.ersatz.map(function (e) { return e.art === 'speicher' ? Object.assign({}, e, { eur: e.eur * f }) : e; });
                o.endeEUR = m.endeEUR - m.restwertSpEUR * x; o.restwertSpEUR = m.restwertSpEUR * f;
                break;
            case 'betrieb':
                o.betriebEURa = m.betriebEURa * f; o.betriebSpEURa = m.betriebSpEURa * f; break;
            case 'erloes':
                o.erloesCt = m.erloesCt * f; break;
            default:
                if (key.indexOf('kpos:') === 0) {
                    var k = (m.kostenPos || []).filter(function (p) { return 'kpos:' + p.id === key; })[0];
                    if (k) { o.investEUR = m.investEUR + k.eur * x; o.investPVEUR = m.investPVEUR + k.eur * x; }
                }
        }
        return o;
    }

    /** Zielgröße einer Zahlungsreihe. */
    function zielwert(sc, m, ziel) {
        if (ziel === 'investgrenze') return m.kWp > 0 ? ((sc.investgrenzeEUR / m.brutto) - m.investSpEUR - (m.investNetzEUR || 0) - (m.investNachweiseEUR || 0)) / m.kWp * 100 : null;
        return sc.kapitalwert;
    }

    /** Lage zu den Knickstellen je Jahr: Tarifstufe und Umlagen-Kategorie. */
    function lage(sc, m) {
        var g = m.umlagen && m.umlagen.staffelgrenzeKWh;
        return sc.zeilen.map(function (z) { return { stufe: z.tarifstufe, ueber1GWh: g ? z.netzbezugKWh > g : false }; });
    }
    function knickVergleich(a, b) {
        var k2500 = false, k1 = false;
        for (var i = 0; i < Math.min(a.length, b.length); i++) {
            if (a[i].stufe !== b[i].stufe) k2500 = true;
            if (a[i].ueber1GWh !== b[i].ueber1GWh) k1 = true;
        }
        return { grenze2500: k2500, grenze1GWh: k1 };
    }

    /* ------------------------------------------------------------------ */
    /* Auswertung                                                           */
    /* ------------------------------------------------------------------ */

    function rechner(m, ziel, ctx) {
        var W = root.PVCWirtschaft;
        var sc0 = W.zahlungsreihe(m), lage0 = lage(sc0, m);
        return {
            sc0: sc0, basis: zielwert(sc0, m, ziel), lage0: lage0,
            lauf: function (key, x) {
                var mv = variiere(m, key, x, ctx), sc = W.zahlungsreihe(mv);
                return { wert: zielwert(sc, mv, ziel), kapitalwert: sc.kapitalwert, knick: knickVergleich(lage0, lage(sc, mv)), sc: sc, m: mv };
            }
        };
    }

    /** Tornado: jede Stellschraube einzeln nach unten und oben, sortiert nach Spannweite. */
    function tornado(m, opt, ctx) {
        var ziel = opt.ziel || 'kapitalwert', rel = (opt.rel === undefined ? 10 : opt.rel) / 100, pp = opt.pp === undefined ? 1 : opt.pp;
        var R = rechner(m, ziel, ctx);
        var balken = treiberFuer(m, ziel).map(function (t) {
            var x = t.art === 'rel' ? rel : pp;
            var lo = R.lauf(t.key, -x), hi = R.lauf(t.key, x);
            return {
                key: t.key, label: t.label, art: t.art, delta: t.art === 'rel' ? x * 100 : x,
                niedrig: { wert: lo.wert, knick: lo.knick }, hoch: { wert: hi.wert, knick: hi.knick },
                spanne: Math.abs(hi.wert - lo.wert),
                knick: { grenze2500: lo.knick.grenze2500 || hi.knick.grenze2500, grenze1GWh: lo.knick.grenze1GWh || hi.knick.grenze1GWh }
            };
        });
        balken.sort(function (a, b) { return b.spanne - a.spanne; });
        return { ziel: ziel, basis: R.basis, balken: balken };
    }

    /** Spinnendiagramm: relative Stellschrauben in Schritten, Knick als Markierung je Punkt. */
    function spinne(m, opt, ctx) {
        var ziel = opt.ziel || 'kapitalwert', schritte = opt.schritte || [-30, -20, -10, 0, 10, 20, 30];
        var R = rechner(m, ziel, ctx);
        var reihen = treiberFuer(m, ziel).filter(function (t) { return t.art === 'rel' && !t.pos; }).map(function (t) {
            return {
                key: t.key, label: t.label,
                punkte: schritte.map(function (p) {
                    if (p === 0) return { x: 0, wert: R.basis, knick: { grenze2500: false, grenze1GWh: false } };
                    var r = R.lauf(t.key, p / 100);
                    return { x: p, wert: r.wert, knick: r.knick };
                })
            };
        });
        return { ziel: ziel, schritte: schritte, basis: R.basis, reihen: reihen };
    }

    /** Nullstelle des Kapitalwerts in x ∈ [lo, hi] per Bisektion; null ohne Vorzeichenwechsel. */
    function nullstelle(fn, lo, hi, it) {
        var flo = fn(lo), fhi = fn(hi);
        if (!isFinite(flo) || !isFinite(fhi)) return null;
        if (flo === 0) return lo;
        if (flo * fhi > 0) return null;
        for (var i = 0; i < (it || 40); i++) {
            var mid = (lo + hi) / 2, fm = fn(mid);
            if (fm === 0 || hi - lo < 1e-6) return mid;
            if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
        }
        return (lo + hi) / 2;
    }

    /**
     * Break-even-Werte: Wert einer Stellschraube, bei dem der Kapitalwert
     * der Hauptvariante null wird (alle anderen auf Likely).
     */
    function breakEven(m, ctx) {
        var W = root.PVCWirtschaft;
        var sc0 = W.zahlungsreihe(m), y1 = m.jahr(1);
        var kw = function (key) { return function (x) { return W.zahlungsreihe(variiere(m, key, x, ctx)).kapitalwert; }; };
        var out = [];
        function eintrag(key, label, unit, basisWert, wertAus, lo, hi, hinweis) {
            var x = nullstelle(kw(key), lo, hi, key === 'ertrag' ? 22 : 40);
            var e = { key: key, label: label, unit: unit, basis: basisWert, x: x, wert: x === null ? null : wertAus(x), hinweis: hinweis || '' };
            if (x === null) e.lage = sc0.kapitalwert >= 0 ? 'immer_positiv' : 'nie_positiv';
            out.push(e);
        }
        if (y1.vermiedenKWh > 0 || m.energieCt > 0) {
            eintrag('energie', 'Energiepreis (Jahr 1)', 'ct/kWh', m.energieCt, function (x) { return m.energieCt * (1 + x); }, -1, 9,
                'Ab diesem Preis für die vermiedene kWh rechnet sich die Hauptvariante.');
        }
        if (y1.vermiedenKWh > 0 && y1.erzeugungKWh > 0) {
            var q0 = y1.vermiedenKWh / y1.erzeugungKWh;
            eintrag('ev', 'Eigenverbrauchsquote (Jahr 1)', '%', q0 * 100, function (x) { return q0 * (1 + x) * 100; }, -1, Math.max(0, 1 / q0 - 1),
                'Anteil der PV-Erzeugung, der in der Liegenschaft verbraucht wird.');
        }
        if (y1.erzeugungKWh > 0 && m.kWp > 0) {
            var sp0 = y1.erzeugungKWh / m.kWp;
            eintrag('ertrag', 'Spezifischer PV-Ertrag (Jahr 1)', 'kWh/kWp', sp0, function (x) { return sp0 * (1 + x); }, -0.9, 1.5,
                'Ertrag je kWp bei gleichem Lastgang; Eigenverbrauch und Einspeisung neu simuliert.');
        }
        eintrag('netz', 'Netzentgelte', '% der Eingabe', 100, function (x) { return (1 + x) * 100; }, -1, 9,
            'Faktor auf Arbeits- und Leistungspreis beider Tarife.');
        eintrag('steig', 'Preissteigerung Energie, Netz, Umlagen', '%/a', m.st.energie * 100, function (x) { return m.st.energie * 100 + x; }, -15, 15,
            'Gemeinsame Verschiebung aller Steigerungsraten der Vorteile.');
        out.push({ key: 'invest', label: 'Investition gesamt (Investgrenze)', unit: '€', basis: m.investEUR * m.brutto, wert: sc0.investgrenzeEUR, x: null,
            hinweis: 'Investition, bei der der Kapitalwert null wird.' });
        out.push({ key: 'zins', label: 'Zinssatz (interner Zinsfuß)', unit: '%/a', basis: m.r * 100, wert: sc0.izf === null ? null : sc0.izf * 100, x: null,
            hinweis: 'Zinssatz, bei dem der Kapitalwert null wird.', lage: sc0.izf === null ? (sc0.kapitalwert >= 0 ? 'immer_positiv' : 'nie_positiv') : undefined });
        return out;
    }

    /**
     * Knickstellen der Basis: Abstand zur 2.500-h-Grenze und zur Staffelgrenze
     * (1 GWh) in Jahr 1 sowie Wechsel innerhalb der Laufzeit.
     */
    function knickstellen(m) {
        var sc = root.PVCWirtschaft.zahlungsreihe(m), z1 = sc.zeilen[0], zT = sc.zeilen[sc.zeilen.length - 1];
        var gH = (m.tarif && m.tarif.grenzeH) || 2500, gK = m.umlagen && m.umlagen.staffelgrenzeKWh;
        var wechselH = null, wechsel1 = null;
        for (var i = 1; i < sc.zeilen.length; i++) {
            if (wechselH === null && sc.zeilen[i].tarifstufe !== sc.zeilen[i - 1].tarifstufe) wechselH = sc.zeilen[i].jahr;
            if (gK && wechsel1 === null && (sc.zeilen[i].netzbezugKWh > gK) !== (sc.zeilen[i - 1].netzbezugKWh > gK)) wechsel1 = sc.zeilen[i].jahr;
        }
        var ohneH = m.ohne.peakKW > 0 ? m.ohne.netzbezugKWh / m.ohne.peakKW : null;
        return {
            grenzeH: gH, staffelgrenzeKWh: gK || null,
            ohne: { benutzungsdauerH: ohneH, netzbezugKWh: m.ohne.netzbezugKWh },
            jahr1: { benutzungsdauerH: z1.benutzungsdauerH, stufe: z1.tarifstufe, netzbezugKWh: z1.netzbezugKWh },
            jahrT: { benutzungsdauerH: zT.benutzungsdauerH, stufe: zT.tarifstufe, netzbezugKWh: zT.netzbezugKWh },
            abstandH: z1.benutzungsdauerH - gH, abstandHRel: (z1.benutzungsdauerH - gH) / gH,
            abstandKWh: gK ? z1.netzbezugKWh - gK : null, abstandKWhRel: gK ? (z1.netzbezugKWh - gK) / gK : null,
            tarifwechselDurchAnlage: ohneH !== null && (ohneH >= gH) !== (z1.benutzungsdauerH >= gH),
            kategoriewechselDurchAnlage: gK ? (m.ohne.netzbezugKWh > gK) !== (z1.netzbezugKWh > gK) : false,
            wechselJahrH: wechselH, wechselJahr1GWh: wechsel1,
            nahe2500: Math.abs(z1.benutzungsdauerH - gH) / gH < 0.1,
            nahe1GWh: gK ? Math.abs(z1.netzbezugKWh - gK) / gK < 0.1 : false
        };
    }

    /* ------------------------------------------------------------------ */
    /* Übergabe an die Monte-Carlo-Simulation (gemeinsamer Kern, #3)        */
    /* ------------------------------------------------------------------ */

    /**
     * Szenarien der Hauptvariante im Format der Monte-Carlo-Seite
     * (ValeriCore.npvStream, Konvention 't-1'): Jahresvorteil in €/a als
     * „savings“ mit basePrice 1. Steigerung des Vorteils aus der Zahlungsreihe
     * (inkl. Degradation, Knick und Staffel); das Niveau ist so kalibriert, dass
     * jedes der drei Szenarien seinen Kapitalwert aus Tab 6 exakt trifft
     * (Ersatz, Rückbau und Restwert sind darin enthalten).
     */
    function mcSzenario(sc, m) {
        var C = root.ValeriCore, T = sc.T, r = sc.r, z = sc.zeilen;
        var vort = function (zz) { return zz.energie + zz.netzentgelt + zz.umlagen + zz.einspeisung; };
        var v1 = vort(z[0]), vT = vort(z[T - 1]);
        var g = (T > 1 && v1 > 0 && vT > 0) ? Math.pow(vT / v1, 1 / (T - 1)) - 1 : m.st.energie;
        var ops = -z[0].betrieb, gs = m.st.betrieb;
        var A = C.growingPresentValueFactor(r, g, T, 't-1'), B = C.growingPresentValueFactor(r, gs, T, 't-1');
        var savings = A > 0 ? (sc.kapitalwert + sc.investEUR + ops * B) / A : 0;
        return {
            invest: sc.investEUR, subsidy: 0, ops_cost: ops, other_rev: 0, savings: savings,
            p_inc: g * 100, s_inc: gs * 100, life: T, req: r * 100, rdebt: r * 100,
            vorteilJahr1EUR: v1
        };
    }

    function mcUebergabe(w, v) {
        if (!w || !w.haupt) return null;
        var h = w.haupt, S = {}, W = root.PVCWirtschaft;
        ['likely', 'worst', 'best'].forEach(function (n) {
            S[n] = mcSzenario(h.szenarien[n], W.szenario(h.modell, v, n, w.skalen));
        });
        return {
            schemaVersion: 1, quelle: 'pv-campus', variante: h.titel,
            erstellt: new Date().toISOString(), escalationMode: 't-1', equity: 100, debt: 0, basePrice: 1,
            kapitalwerte: { likely: h.szenarien.likely.kapitalwert, worst: h.szenarien.worst.kapitalwert, best: h.szenarien.best.kapitalwert },
            scenarios: S,
            hinweis: 'Näherung: Der Jahresvorteil wächst mit einer konstanten Rate; sein Niveau ist so kalibriert, dass Worst, Likely und Best die Kapitalwerte des PV-Campus Analysators exakt treffen. ' +
                'Zwischenwerte werden aus Dreiecksverteilungen gezogen; Knick (2.500 h) und Staffel (1 GWh) wirken nur über die drei Szenarien.'
        };
    }

    /**
     * Gesamtauswertung für Tab 7.
     * @param {object} res  Ergebnis von computeAll (mit wirtschaft)
     * @param {object} v    Parameterwerte
     * @param {object} opt  { cache }
     */
    function auswertung(res, v, opt) {
        opt = opt || {};
        var W = root.PVCWirtschaft;
        if (!res || !res.wirtschaft || !res.wirtschaft.haupt || !W) return null;
        var h = res.wirtschaft.haupt, m = h.modell;
        // Ertrags-Skalen sind teuer (Bilanz neu): je Faktor zwischenspeichern
        var cache = opt.cache ? (opt.cache.senErtrag = opt.cache.senErtrag || {}) : {};
        var schluessel = [res.bilanz.eigenverbrauchKWh, res.bilanz.einspeisungKWh, res.bilanz.spitzeNachherKW, res.erzeugung.kWp, res.lastprofil.werte.length].join('|');
        if (cache.schluessel !== schluessel) { for (var k in cache) delete cache[k]; cache.schluessel = schluessel; }
        var ctx = {
            ertragSkala: function (f) {
                var key = 'f' + f.toFixed(6);
                if (!cache[key]) cache[key] = W.ertragSkala(res, v, f);
                return cache[key];
            }
        };
        var o = { ziel: v.sen_ziel || 'kapitalwert', rel: Number(v.sen_rel) || 10, pp: Number(v.sen_pp) || 1 };
        var t = tornado(m, o, ctx);
        return {
            variante: h.titel, haupt: h.id, ziel: o.ziel, rel: o.rel, pp: o.pp,
            tornado: t,
            spinne: spinne(m, { ziel: o.ziel }, ctx),
            breakEven: breakEven(m, ctx),
            knick: knickstellen(m),
            mc: mcUebergabe(res.wirtschaft, v)
        };
    }

    var api = {
        TREIBER: TREIBER,
        variiere: variiere,
        tornado: tornado,
        spinne: spinne,
        breakEven: breakEven,
        knickstellen: knickstellen,
        nullstelle: nullstelle,
        mcSzenario: mcSzenario,
        mcUebergabe: mcUebergabe,
        auswertung: auswertung
    };
    root.PVCSensitivitaet = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
