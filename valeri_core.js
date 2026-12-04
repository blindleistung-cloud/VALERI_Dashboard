/*
 * valeri_core.js – gemeinsamer Barwert-Kern des VALERI Dashboards
 *
 * Klassisches Script (kein Modul, kein Build): stellt im Browser das globale
 * Objekt `ValeriCore` bereit und ist in Node per `require` testbar.
 * Kein DOM-Zugriff.
 *
 * Konvention für die Preissteigerung (Eskalations-Exponent), siehe README:
 *   't'   – Jahr 1 ist bereits eskaliert: Preis_t = P0 · (1 + i)^t
 *           (bisheriges Verfahren des Dashboards, Standard der Startseite)
 *   't-1' – Jahr 1 zum Basispreis:        Preis_t = P0 · (1 + i)^(t−1)
 *           (übliche Vorlagen für Wirtschaftlichkeitsuntersuchungen)
 * Abgezinst wird immer nachschüssig: Zahlungen des Jahres t mit (1 + r)^t.
 */
(function (root) {
    'use strict';

    var ESCALATION = Object.freeze({
        YEAR1_ESCALATED: 't',
        YEAR1_BASE: 't-1'
    });

    function escalationExponent(t, mode) {
        return mode === ESCALATION.YEAR1_BASE ? t - 1 : t;
    }

    /** Wert eines jährlich mit `rate` steigenden Betrags im Jahr t (t ≥ 1). */
    function escalate(base, rate, t, mode) {
        return base * Math.pow(1 + rate, escalationExponent(t, mode));
    }

    /** Abzinsungsfaktor 1 / (1 + r)^t. */
    function discountFactor(r, t) {
        return 1 / Math.pow(1 + r, t);
    }

    /** Rentenbarwertfaktor: Barwert von 1 €/a über T Jahre (nachschüssig). */
    function presentValueFactor(r, T) {
        if (T <= 0) return 0;
        if (Math.abs(r) < 1e-12) return T;
        return (1 - Math.pow(1 + r, -T)) / r;
    }

    /**
     * Barwert einer jährlich mit g steigenden Zahlung (Jahr 1 = a · (1+g)^e,
     * e nach Eskalations-Konvention) über T Jahre bei Zins r.
     */
    function growingPresentValueFactor(r, g, T, mode) {
        var sum = 0;
        for (var t = 1; t <= T; t++) {
            sum += Math.pow(1 + g, escalationExponent(t, mode)) / Math.pow(1 + r, t);
        }
        return sum;
    }

    /** Annuitätenfaktor (Kapitalwiedergewinnungsfaktor) = 1 / Rentenbarwertfaktor. */
    function annuity(r, T) {
        if (T <= 0) return 0;
        if (Math.abs(r) < 1e-12) return 1 / T;
        var q = Math.pow(1 + r, T);
        return r * q / (q - 1);
    }

    /** Kapitalwert einer Zahlungsreihe; flows[0] fällt in t = 0 an. */
    function npv(flows, r) {
        var sum = 0;
        for (var t = 0; t < flows.length; t++) {
            sum += flows[t] / Math.pow(1 + r, t);
        }
        return sum;
    }

    /**
     * Dynamische Amortisationszeit aus diskontierten Zahlungen
     * (discFlows[0] = t = 0). Lineare Interpolation innerhalb des Jahres.
     * Liefert null, wenn sich die Investition im Betrachtungszeitraum nicht amortisiert.
     */
    function dynamicPayback(discFlows) {
        if (!discFlows || discFlows.length === 0) return null;
        var cum = discFlows[0];
        if (cum >= 0) return 0;
        var prev = cum;
        for (var t = 1; t < discFlows.length; t++) {
            cum += discFlows[t];
            if (cum >= 0) {
                return (t - 1) + Math.abs(prev) / discFlows[t];
            }
            prev = cum;
        }
        return null;
    }

    /**
     * Interner Zinsfuß per Bisektion (flows[0] in t = 0). null, wenn kein
     * Vorzeichenwechsel im Suchintervall liegt.
     */
    function irr(flows, lo, hi) {
        lo = (lo === undefined) ? -0.99 : lo;
        hi = (hi === undefined) ? 1.0 : hi;
        var fLo = npv(flows, lo);
        var fHi = npv(flows, hi);
        if (!isFinite(fLo) || !isFinite(fHi) || fLo * fHi > 0) return null;
        for (var i = 0; i < 200; i++) {
            var mid = (lo + hi) / 2;
            var fMid = npv(flows, mid);
            if (Math.abs(fMid) < 1e-9 || (hi - lo) / 2 < 1e-10) return mid;
            if (fLo * fMid < 0) { hi = mid; fHi = fMid; } else { lo = mid; fLo = fMid; }
        }
        return (lo + hi) / 2;
    }

    /**
     * Barwert-Strom des Startseiten-Modells (DIN EN 17463).
     *
     * @param {Object} p
     *   invest, subsidy       – Investition und Förderung in t = 0 (€)
     *   opsCost, otherRev     – Betriebskosten / sonstige Erträge im Basisjahr (€/a)
     *   savings, basePrice    – Energieeinsparung (kWh/a) und Basis-Energiepreis (€/kWh)
     *   priceInc, serviceInc  – Steigerungsraten als Dezimalzahl (0,03 = 3 %/a)
     *   rate                  – Kalkulationszins als Dezimalzahl
     *   life                  – Laufzeit T in Jahren (einzige Begrenzung)
     *   escalation            – 't' (Standard) oder 't-1', siehe oben
     *   horizon               – Länge von chartPoints (≥ life, für gemeinsame Diagrammachsen)
     *   detail                – false: nur npv berechnen (schnell, für Monte Carlo)
     * @returns {{npv:number, payback:(number|null), cashFlows:Array, chartPoints:Array}}
     */
    function npvStream(p) {
        var I0 = p.invest || 0;
        var subsidy = p.subsidy || 0;
        var opsCost = p.opsCost || 0;
        var otherRev = p.otherRev || 0;
        var savings = p.savings || 0;
        var P0 = p.basePrice || 0;
        var iP = p.priceInc || 0;
        var iS = p.serviceInc || 0;
        var r = p.rate || 0;
        var T = Math.max(0, Math.floor(p.life || 0));
        var mode = p.escalation || ESCALATION.YEAR1_ESCALATED;
        var detail = p.detail !== false;
        var horizon = Math.max(T, Math.floor(p.horizon || 0));

        var npvSum = -I0 + subsidy;
        var cumDiscounted = npvSum;
        var prevCumDiscounted = cumDiscounted;
        var payback = cumDiscounted >= 0 ? 0 : null;

        var cashFlows = detail ? [{ year: 0, flow: npvSum, disc: npvSum, cum: npvSum }] : null;
        var chartPoints = detail ? [] : null;

        for (var t = 1; t <= T; t++) {
            var savingsVolume = savings * escalate(P0, iP, t, mode);
            var costs = escalate(opsCost, iS, t, mode);
            var revs = escalate(otherRev, iS, t, mode);
            var flow = savingsVolume - costs + revs;
            var discFlow = flow / Math.pow(1 + r, t);

            npvSum += discFlow;
            cumDiscounted += discFlow;

            if (detail) {
                chartPoints.push(savingsVolume);
                cashFlows.push({ year: t, flow: flow, disc: discFlow, cum: cumDiscounted });
            }
            if (payback === null && cumDiscounted >= 0) {
                payback = (t - 1) + Math.abs(prevCumDiscounted) / discFlow;
            }
            prevCumDiscounted = cumDiscounted;
        }

        if (detail) {
            for (var k = T + 1; k <= horizon; k++) chartPoints.push(null);
        }

        return { npv: npvSum, payback: payback, cashFlows: cashFlows, chartPoints: chartPoints };
    }

    var _fmtCache = {};
    function _fmt(key, opts) {
        if (!_fmtCache[key]) _fmtCache[key] = new Intl.NumberFormat('de-DE', opts);
        return _fmtCache[key];
    }

    /** Euro-Betrag im de-DE-Format, z. B. „114.267 €“. */
    function formatEUR(value, digits) {
        if (value === null || value === undefined || isNaN(value)) return '–';
        var d = digits === undefined ? 0 : digits;
        return _fmt('eur' + d, { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d }).format(value);
    }

    /** Zahl im de-DE-Format mit fester Nachkommastellenzahl (Standard 0). */
    function formatNumber(value, digits) {
        if (value === null || value === undefined || isNaN(value)) return '–';
        var d = digits === undefined ? 0 : digits;
        return _fmt('num' + d, { minimumFractionDigits: d, maximumFractionDigits: d }).format(value);
    }

    var api = {
        ESCALATION: ESCALATION,
        escalationExponent: escalationExponent,
        escalate: escalate,
        discountFactor: discountFactor,
        presentValueFactor: presentValueFactor,
        growingPresentValueFactor: growingPresentValueFactor,
        annuity: annuity,
        npv: npv,
        irr: irr,
        dynamicPayback: dynamicPayback,
        npvStream: npvStream,
        formatEUR: formatEUR,
        formatNumber: formatNumber
    };

    root.ValeriCore = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
