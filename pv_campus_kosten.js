/*
 * pv_campus_kosten.js – Kostenaufstellung nach Positionen (#33)
 *
 * Reine Rechenfunktionen ohne DOM (in Node testbar):
 *   - PV-Teilanlage: Module, Wechselrichter, Unterkonstruktion, DC/AC-Installation,
 *     Kabeltrasse, Abgang NSHV, Montage, Gerüst, Kran, Nebenkosten, Unvorhergesehenes
 *   - Batteriespeicher: Batterie, Umrichter, Gehäuse, Brandschutz, EMS, Anbindung, Montage, Planung
 *   - Netzanschluss Mittelspannung einmal je Liegenschaft, falls die Anschlussleistung nicht reicht
 *
 * Werte, Spannen min/typ/max, Größendegression, Quelle und Stand stehen in
 * data/kosten/{pv,speicher,netzanschluss,nachweise}.json. Je Position lassen sich Menge
 * und Preis überschreiben (leer = abgeleitet bzw. Vorgabe).
 */
(function (root) {
    'use strict';
    var P = root.PVCParams;
    var STAND = '2026-12-17';
    var VARIANTEN = ['min', 'typ', 'max'];

    if (P && P.register) {
        P.registerGroups({
            'ko.netz': { label: 'Netzanschluss Mittelspannung (Kostenaufstellung)', tab: 'tab-erzeugung' }
        });
        P.register([{
            id: 'ko_netz_ms', group: 'ko.netz', label: 'Erweiterung des MS-Anschlusses', type: 'select', category: 'stellschraube', default: 'auto',
            options: [
                { value: 'auto', label: 'automatisch, wenn die Anschlussleistung nicht reicht' },
                { value: 'ja', label: 'immer ansetzen' },
                { value: 'nein', label: 'nicht ansetzen' }
            ],
            source: 'Gestaltungsvariante', asOf: STAND,
            help: 'Kosten für Trafo-/Übergabestation, Schutztechnik und Messung, einmal je Liegenschaft. Automatisch nur, wenn die AC-Leistung aller aktiven PV-Teilanlagen die vereinbarte Anschlussleistung (Tab 1) übersteigt und mindestens eine Kostenaufstellung genutzt wird – die Pauschalwerte enthalten keinen Netzanschluss.'
        }]);
    }

    /* ------------------------------------------------------------------ */
    /* Daten                                                                */
    /* ------------------------------------------------------------------ */

    function daten(name) {
        var k = 'kosten/' + name;
        return (root.PVCData && root.PVCData.get && root.PVCData.get(k)) || (root.PVC_DATA && root.PVC_DATA[k]) || null;
    }

    function zahl(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
        return isFinite(n) ? n : null;
    }

    /** Spanne einer Position für die Bauform (Objekt mit typ oder je Bauform). */
    function spanne(pos, typ) {
        var p = pos.preis;
        if (!p) return null;
        if (p.typ !== undefined) return p;
        return p[typ] || null;
    }

    /** Degressionsfaktor: lineare Interpolation über log10(Größe), außerhalb konstant. */
    function degressionsFaktor(deg, groesse) {
        if (!deg) return 1;
        var x = deg.stuetzKWp || deg.stuetzKWh, f = deg.faktor;
        if (!x || !f || !(groesse > 0)) return 1;
        if (groesse <= x[0]) return f[0];
        if (groesse >= x[x.length - 1]) return f[f.length - 1];
        var lg = Math.log10(groesse);
        for (var i = 1; i < x.length; i++) {
            if (groesse <= x[i]) {
                var a = Math.log10(x[i - 1]), b = Math.log10(x[i]);
                return f[i - 1] + (f[i] - f[i - 1]) * (lg - a) / (b - a);
            }
        }
        return 1;
    }

    var MENGEN_EINHEIT = { kWp: 'kWp', kWac: 'kW AC', meter: 'm', flaeche: 'm²', pauschal: 'Stk.', kWh: 'kWh', kW: 'kW', kVA: 'kVA', prozent_bau: '€', prozent_alle: '€' };

    /**
     * Allgemeine Aufstellung.
     * @param {object} D        Datensatz (positionen, degression)
     * @param {object} ctx      { typ, mengen: { kWp, kWac, flaeche, kWh, kW, kVA }, groesse (für Degression), kWp (für abKWp), mengeText }
     * @param {object} ov       Überschreibungen { posId: { menge, preis } }
     * @param {string} variante 'min' | 'typ' | 'max'
     */
    function aufstellung(D, ctx, ov, variante) {
        variante = VARIANTEN.indexOf(variante) >= 0 ? variante : 'typ';
        ov = ov || {};
        var fDeg = degressionsFaktor(D.degression, ctx.groesse);
        var pos = [], bau = 0;
        D.positionen.forEach(function (p) {
            var o = ov[p.id] || {};
            var sp = spanne(p, ctx.typ);
            if (p.abKWp !== undefined && !(ctx.kWp >= p.abKWp)) sp = p.preisUnter || sp;
            if (!sp) return;
            var prozent = p.basis === 'prozent_bau' || p.basis === 'prozent_alle';
            var eigenPreis = zahl(o.preis), eigenMenge = prozent ? null : zahl(o.menge);
            var deg = p.degression ? fDeg : 1;
            var preis = eigenPreis !== null ? eigenPreis : sp[variante] * deg;
            var menge;
            if (prozent) menge = null;
            else if (eigenMenge !== null) menge = eigenMenge;
            else if (p.basis === 'pauschal') menge = 1;
            else if (p.basis === 'meter') menge = p.menge && p.menge[ctx.typ] !== undefined ? p.menge[ctx.typ] : 0;
            else menge = Number(ctx.mengen[p.basis]) || 0;
            var e = {
                id: p.id, label: p.label, gruppe: p.gruppe, einheit: p.einheit, basis: p.basis, prozent: prozent,
                menge: menge, mengeEinheit: MENGEN_EINHEIT[p.basis] || '', preis: preis, preisVorgabe: sp[variante] * deg,
                spanne: { min: sp.min * deg, typ: sp.typ * deg, max: sp.max * deg }, degression: deg,
                eigenMenge: eigenMenge !== null, eigenPreis: eigenPreis !== null,
                geschaetzt: p.basis === 'flaeche' && eigenMenge === null && !!ctx.flaecheGeschaetzt,
                text: p.text || '', quelle: p.quelle || '', stand: p.stand || '', summe: 0
            };
            if (!prozent) {
                e.summe = menge * preis;
                if (p.mindestEUR && menge > 0 && preis > 0 && e.summe < p.mindestEUR) { e.summe = p.mindestEUR; e.mindest = true; }
                bau += e.summe;
            }
            pos.push(e);
        });
        // Prozentpositionen: erst auf die Baukosten, dann auf alles Übrige
        var nachBau = bau;
        pos.forEach(function (e) { if (e.basis === 'prozent_bau') { e.menge = bau; e.summe = bau * e.preis / 100; nachBau += e.summe; } });
        var summe = nachBau;
        pos.forEach(function (e) { if (e.basis === 'prozent_alle') { e.menge = nachBau; e.summe = nachBau * e.preis / 100; summe += e.summe; } });
        pos.forEach(function (e) { e.anteil = summe > 0 ? e.summe / summe : 0; });
        var r = { positionen: pos, summe: summe, baukosten: bau, degression: fDeg, variante: variante };
        r.spanneSumme = spanneSumme(r);
        return r;
    }

    /**
     * Spanne der Summe bei unabhängigen Abweichungen der Positionen (Wurzel aus der
     * Summe der Quadrate). Alle Positionen gleichzeitig auf min bzw. max wäre unrealistisch.
     * Eigene Preise haben keine Spanne.
     */
    function spanneSumme(r) {
        var plus = 0, minus = 0;
        r.positionen.forEach(function (e) {
            if (e.eigenPreis) return;
            var hoch, tief;
            if (e.prozent) { hoch = e.menge * (e.spanne.max - e.preis) / 100; tief = e.menge * (e.preis - e.spanne.min) / 100; }
            else {
                var m = e.menge || 0;
                hoch = Math.max(e.summe, m * e.spanne.max) - e.summe;
                tief = e.summe - (e.mindest ? e.summe : m * e.spanne.min);
            }
            plus += hoch * hoch; minus += Math.max(0, tief) * Math.max(0, tief);
        });
        return { min: r.summe - Math.sqrt(minus), max: r.summe + Math.sqrt(plus) };
    }

    /** Summe je Gruppe (Reihenfolge wie in den Daten). */
    function gruppen(a) {
        var out = [], idx = {};
        a.positionen.forEach(function (e) {
            if (!(e.gruppe in idx)) { idx[e.gruppe] = out.length; out.push({ gruppe: e.gruppe, summe: 0 }); }
            out[idx[e.gruppe]].summe += e.summe;
        });
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* PV-Teilanlage                                                        */
    /* ------------------------------------------------------------------ */

    /** Fläche für flächenbezogene Positionen: eingegebene (geneigte) Fläche, sonst aus der Leistung geschätzt. */
    function flaecheFuer(a) {
        var A = root.PVCPV;
        if (Number(a.flaeche) > 0) {
            var r = A && A.kwpAusFlaeche ? A.kwpAusFlaeche(a) : null;
            return { m2: r && r.ok ? r.geneigtM2 : Number(a.flaeche), geschaetzt: false };
        }
        var t = A && A.kwpAusFlaeche ? A.kwpAusFlaeche(Object.assign({}, a, { flaeche: 1000, flaecheBezug: 'geneigt' })) : null;
        return { m2: t && t.ok && t.kWpJeM2 > 0 ? a.kWp / t.kWpJeM2 : 0, geschaetzt: true };
    }

    /**
     * Kostenaufstellung einer PV-Teilanlage.
     * @param {object} a        Teilanlage (typ, kWp, dcac, flaeche …, kosten: Überschreibungen)
     * @param {string} [variante]
     * @returns {null|{positionen, summe, jeKWp, gruppen, degression, flaecheM2, flaecheGeschaetzt}}
     */
    function pv(a, variante) {
        var D = daten('pv');
        if (!D || !a || !(a.kWp > 0)) return null;
        var fl = flaecheFuer(a);
        var kWac = a.kWp / (Number(a.dcac) || 1);
        var r = aufstellung(D, { typ: a.typ, groesse: a.kWp, kWp: a.kWp, flaecheGeschaetzt: fl.geschaetzt,
            mengen: { kWp: a.kWp, kWac: kWac, flaeche: fl.m2 } }, a.kosten, variante);
        r.jeKWp = r.summe / a.kWp;
        r.gruppen = gruppen(r);
        r.flaecheM2 = fl.m2; r.flaecheGeschaetzt = fl.geschaetzt;
        r.wechselrichterEUR = r.positionen.filter(function (e) { return e.id === 'wechselrichter'; }).reduce(function (s, e) { return s + e.summe; }, 0);
        return r;
    }

    /** Investition einer Teilanlage im Modus „Kostenaufstellung“ (typisch); null, wenn die Daten fehlen. */
    function summePV(a, variante) {
        var r = pv(a, variante);
        return r ? r.summe : null;
    }

    /** Vergleich mit dem Pauschalwert der Bauform bei der Referenzgröße (Plausibilität). */
    function referenzPV(typ) {
        var D = daten('pv'), A = root.PVCPV;
        if (!D || !A) return null;
        var kWp = (D.referenzKWp && D.referenzKWp[typ]) || 250;
        var a = A.createAnlage(typ, { kWp: kWp });
        var r = pv(a);
        var pauschal = A.TYPEN[typ].investEURkWp;
        return { kWp: kWp, jeKWp: r.jeKWp, pauschalEURkWp: pauschal, abweichung: r.jeKWp / pauschal - 1 };
    }

    /* ------------------------------------------------------------------ */
    /* Speicher                                                             */
    /* ------------------------------------------------------------------ */

    /** Kostenaufstellung eines Speichers mit Kapazität K (kWh) und Leistung L (kW). */
    function speicher(K, L, ov, variante) {
        var D = daten('speicher');
        if (!D || !(K > 0)) return null;
        var r = aufstellung(D, { typ: 'speicher', groesse: K, mengen: { kWh: K, kW: L } }, ov, variante);
        r.jeKWh = r.summe / K;
        r.gruppen = gruppen(r);
        r.kapazitaetEURkWh = r.positionen.filter(function (e) { return e.gruppe === 'Batterie' && e.basis === 'kWh'; }).reduce(function (s, e) { return s + e.preis; }, 0);
        return r;
    }

    /* ------------------------------------------------------------------ */
    /* Netzanschluss je Liegenschaft                                        */
    /* ------------------------------------------------------------------ */

    function nutztAufstellung(anlagen, v) {
        return (anlagen || []).some(function (a) { return a.aktiv && a.investModus === 'aufstellung'; }) || (v && v.sp_aktiv && v.sp_invest_modus === 'aufstellung');
    }

    /**
     * Erweiterung des Mittelspannungsanschlusses (einmal je Liegenschaft).
     * @returns {{noetig:boolean, grund:string, kVA:number, anschlussKW:number, aufstellung:null|object, summe:number}}
     */
    function netzanschluss(anlagen, v, variante) {
        var A = root.PVCPV;
        var kVA = (anlagen || []).filter(function (a) { return a.aktiv; }).reduce(function (s, a) { return s + (A ? A.acLeistung(a) : a.kWp); }, 0);
        var ansch = Number(v.lg_anschlussleistung) || 0, modus = v.ko_netz_ms || 'auto';
        var out = { noetig: false, grund: '', kVA: kVA, anschlussKW: ansch, modus: modus, aufstellung: null, summe: 0 };
        if (modus === 'nein') { out.grund = 'nicht angesetzt (Einstellung)'; return out; }
        if (modus === 'auto') {
            if (!nutztAufstellung(anlagen, v)) { out.grund = 'keine Kostenaufstellung genutzt – Pauschalwerte enthalten keinen Netzanschluss'; return out; }
            if (!(kVA > ansch)) { out.grund = 'PV-AC-Leistung ' + Math.round(kVA) + ' kW ≤ Anschlussleistung ' + Math.round(ansch) + ' kW'; return out; }
            out.grund = 'PV-AC-Leistung ' + Math.round(kVA) + ' kW > Anschlussleistung ' + Math.round(ansch) + ' kW';
        } else out.grund = 'immer angesetzt (Einstellung)';
        var D = daten('netzanschluss');
        if (!D || !(kVA > 0)) { out.grund += D ? '' : ' – Kostendaten nicht geladen'; return out; }
        out.noetig = true;
        out.aufstellung = aufstellung(D, { typ: 'netz', groesse: kVA, mengen: { kVA: kVA } }, null, variante);
        out.summe = out.aufstellung.summe;
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Nachweise und Einrichtungen aus der Einordnung (#34)                  */
    /* ------------------------------------------------------------------ */

    /**
     * Kosten der Nachweise und Einrichtungen, die die Einordnung des Netzanschlusses
     * verlangt (Anlagenzertifikat, Konformitätserklärung, EZA-Regler, P_AV,E-Überwachung,
     * Prüfprotokoll), einmal je Liegenschaft. Je Position entscheidet ihr Feld `wenn`.
     * @param {Array}  anlagen
     * @param {object} v         Parameterwerte (sp_aktiv steuert, ob der Speicher mitzählt)
     * @returns {{noetig:boolean, grund:string, modus, einordnung, aufstellung:null|object, summe:number}}
     */
    function nachweise(anlagen, v, variante) {
        var R = root.PVCRegelwerk, modus = v.ko_nachweise || 'auto';
        var out = { noetig: false, grund: '', modus: modus, einordnung: null, aufstellung: null, summe: 0 };
        if (modus === 'nein') { out.grund = 'nicht angesetzt (Einstellung)'; return out; }
        if (modus === 'auto' && !nutztAufstellung(anlagen, v)) { out.grund = 'keine Kostenaufstellung genutzt – Pauschalwerte enthalten die Nachweise nicht'; return out; }
        var E = R ? R.einordnung(anlagen, v) : null;
        var D = daten('nachweise');
        if (!E || !D) { out.grund = 'Regelwerks- oder Kostendaten nicht geladen'; return out; }
        out.einordnung = E;
        var pos = D.positionen.filter(function (p) { return E.flags[p.wenn]; });
        if (!pos.length) { out.grund = 'die Einordnung verlangt keine kostenpflichtigen Nachweise (' + E.kurz + ')'; return out; }
        out.grund = E.kurz + (E.flags.pave ? ', Einspeisung begrenzt' : '');
        out.noetig = true;
        out.aufstellung = aufstellung(Object.assign({}, D, { positionen: pos }), { typ: 'nachweise', mengen: {} }, null, variante);
        out.summe = out.aufstellung.summe;
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Wirtschaftlichkeit: Spannen, Wechselrichter-Ersatz                    */
    /* ------------------------------------------------------------------ */

    /**
     * Spanne der Kostenaufstellungen für Worst/Best: je Aufstellung die Spanne der Summe
     * (unabhängige Positionen, siehe spanneSumme), über die Aufstellungen addiert.
     * @param {Array} anlagen   aktive Teilanlagen der Variante
     * @param {object} opt      { speicher: Aufstellung | {K, L, ov} | null, netz: Aufstellung | null, nachweise: Aufstellung | null }
     * @returns {null|{typ, worst, best, pv, speicher, netz, nachweise}} Summen der abgedeckten Positionen (Likely = typ)
     */
    function kostenSpanne(anlagen, opt) {
        opt = opt || {};
        var s = { typ: 0, worst: 0, best: 0, pv: 0, speicher: 0, netz: 0, nachweise: 0 };
        function add(r, art) { if (!r) return; s.typ += r.summe; s.worst += r.spanneSumme.max; s.best += r.spanneSumme.min; s[art] += r.summe; }
        (anlagen || []).forEach(function (a) { if (a.investModus === 'aufstellung') add(pv(a), 'pv'); });
        if (opt.speicher) add(opt.speicher.positionen ? opt.speicher : speicher(opt.speicher.K, opt.speicher.L, opt.speicher.ov), 'speicher');
        if (opt.netz) add(opt.netz, 'netz');
        if (opt.nachweise) add(opt.nachweise, 'nachweise');
        return s.typ > 0 ? s : null;
    }

    /**
     * Ersatz der Wechselrichter: Teilanlagen mit Kostenaufstellung nach jeweils L Jahren
     * (Gerätepreis der Position), Restwert am Ende; übrige wie bisher einmalig als
     * Prozent der Investition im Jahr L.
     * @returns {{ersatz:[{jahr, eur, art:'wr'}], restwertEUR}}
     */
    function wrErsatz(anlagen, v, T, investition) {
        var L = Math.round(Number(v.wi_wr_jahr)), pct = Number(v.wi_wr_ersatz) / 100;
        var proJahr = {}, rest = 0;
        if (!(L > 0)) return { ersatz: [], restwertEUR: 0 };
        function add(j, eur) { if (eur > 0) proJahr[j] = (proJahr[j] || 0) + eur; }
        (anlagen || []).forEach(function (a) {
            if (a.investModus === 'aufstellung') {
                var r = pv(a);
                var wr = r ? r.wechselrichterEUR : 0, letzter = 0;
                for (var j = L; j < T; j += L) { add(j, wr); letzter = j; }
                var uebrig = (letzter || 0) + L - T;
                if (wr > 0 && letzter > 0 && uebrig > 0) rest += wr * uebrig / L;     // nur ein Ersatzgerät hat am Ende noch Restwert
            } else if (L < T && pct > 0) {
                add(L, investition(a) * pct);
            }
        });
        var ersatz = Object.keys(proJahr).map(Number).sort(function (x, y) { return x - y; }).map(function (j) { return { jahr: j, eur: proJahr[j], art: 'wr' }; });
        return { ersatz: ersatz, restwertEUR: rest };
    }

    /** Größte Kostenpositionen (über Teilanlagen mit Aufstellung summiert) für den Tornado. */
    function grossePositionen(anlagen, anzahl) {
        var sum = {}, label = {}, gesamt = 0;
        (anlagen || []).forEach(function (a) {
            if (a.investModus !== 'aufstellung') return;
            var r = pv(a);
            if (!r) return;
            r.positionen.forEach(function (e) {
                if (e.prozent) return;
                sum[e.id] = (sum[e.id] || 0) + e.summe; label[e.id] = e.label; gesamt += e.summe;
            });
        });
        return Object.keys(sum).map(function (id) { return { id: id, label: label[id], eur: sum[id], anteil: gesamt > 0 ? sum[id] / gesamt : 0 }; })
            .filter(function (x) { return x.anteil >= 0.1; })
            .sort(function (x, y) { return y.eur - x.eur; }).slice(0, anzahl || 3);
    }

    /** Überschreibungen bereinigen: nur bekannte Positionen, Zahlen ≥ 0. */
    function normalizeOverrides(ov, name) {
        var D = daten(name), out = {};
        if (!ov || typeof ov !== 'object') return out;
        var ids = D ? D.positionen.map(function (p) { return p.id; }) : Object.keys(ov);
        Object.keys(ov).forEach(function (id) {
            if (ids.indexOf(id) < 0 || !ov[id] || typeof ov[id] !== 'object') return;
            var e = {};
            ['menge', 'preis'].forEach(function (k) { var n = zahl(ov[id][k]); if (n !== null && n >= 0) e[k] = n; });
            if (Object.keys(e).length) out[id] = e;
        });
        return out;
    }

    /**
     * Setzt eine Überschreibung (leer = Vorgabe). Liefert { ok, error }.
     * @param {object} ov  Überschreibungen (wird verändert)
     */
    function setOverride(ov, posId, feld, raw) {
        if (feld !== 'menge' && feld !== 'preis') return { ok: false, error: 'Unbekanntes Feld' };
        if (raw === '' || raw === null || raw === undefined) {
            if (ov[posId]) { delete ov[posId][feld]; if (!Object.keys(ov[posId]).length) delete ov[posId]; }
            return { ok: true, error: null };
        }
        var n = zahl(raw);
        if (n === null) return { ok: false, error: 'Bitte eine Zahl eingeben.' };
        if (n < 0) return { ok: false, error: 'Nicht negativ.' };
        ov[posId] = ov[posId] || {};
        ov[posId][feld] = n;
        return { ok: true, error: null };
    }

    /** Alle Quellen der Kostendaten (für den Report-Anhang). */
    function quellen() {
        var out = [];
        [['pv', 'PV-Teilanlage'], ['speicher', 'Batteriespeicher'], ['netzanschluss', 'Netzanschluss Mittelspannung'], ['nachweise', 'Nachweise und Einrichtungen (NELEV, VDE-AR-N 4110)']].forEach(function (x) {
            var D = daten(x[0]);
            if (!D) return;
            D.positionen.forEach(function (p) { out.push({ bereich: x[1], label: p.label, einheit: p.einheit, quelle: p.quelle, stand: p.stand }); });
            if (D.degression) out.push({ bereich: x[1], label: 'Größendegression', einheit: 'Faktor', quelle: D.degression.quelle, stand: D.degression.stand });
            (D.quellenAllgemein || []).forEach(function (q) { out.push({ bereich: x[1], label: 'Plausibilisierung der Summe', einheit: '', quelle: q, stand: D.stand }); });
        });
        return out;
    }

    var api = {
        STAND: STAND,
        VARIANTEN: VARIANTEN,
        daten: daten,
        degressionsFaktor: degressionsFaktor,
        aufstellung: aufstellung,
        spanneSumme: spanneSumme,
        gruppen: gruppen,
        pv: pv,
        summePV: summePV,
        referenzPV: referenzPV,
        speicher: speicher,
        netzanschluss: netzanschluss,
        nachweise: nachweise,
        nutztAufstellung: nutztAufstellung,
        kostenSpanne: kostenSpanne,
        wrErsatz: wrErsatz,
        grossePositionen: grossePositionen,
        normalizeOverrides: normalizeOverrides,
        setOverride: setOverride,
        quellen: quellen
    };
    root.PVCKosten = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
