'use strict';
/* #20 – Sensitivität: Tornado, Break-even, Knickstellen, Übergabe an Monte Carlo */
const fs = require('fs');
const { loadPVC, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCWirtschaft: W, PVCSensitivitaet: S, ValeriCore: C } = ctx;

const FOLIE = { unter: { ap: 5.64, lp: 19.02 }, ab: { ap: 0.82, lp: 139.46 }, grenzeH: 2500 };
const U2026 = { stromsteuer: 2.05, kwkg: 0.446, offshore: 0.941, aufschlagA: 1.559, aufschlagB: 0.050, staffelgrenzeKWh: 1e6, konzession: 0.11 };

/** Folienszenario wie in #19, mit Investition 900 €/kWp. */
function folienModell(extra) {
    const kWp = 1250;
    return Object.assign({
        T: 25, r: 0.02,
        jahr: t => {
            const f = Math.pow(0.996, t - 1), ev = 1e6 * f;
            return { vermiedenKWh: ev, einKWh: 250000 * f, netzbezugKWh: 2.2e6 - ev, peakKW: 690, erzeugungKWh: 1.25e6 * f };
        },
        ohne: { netzbezugKWh: 2.2e6, peakKW: 690 }, tarif: FOLIE, umlagen: U2026,
        energieCt: 9, erloesCt: 4.5, erloesNachCt: 4.5, foerderdauer: 25,
        st: { energie: 0.02, netz: 0.02, umlagen: 0.02, betrieb: 0.02 }, brutto: 1,
        investEUR: kWp * 900, investPVEUR: kWp * 900, betriebEURa: 15 * kWp, ersatz: [], endeEUR: 0, kWp,
        investSpEUR: 0, betriebSpEURa: 0, restwertSpEUR: 0
    }, extra || {});
}

test('#20 Tornado: nach Einfluss sortiert, Basis = Kapitalwert Likely, Veränderung 0 ändert nichts', () => {
    const m = folienModell();
    const kw = W.zahlungsreihe(m).kapitalwert;
    const t = S.tornado(m, { ziel: 'kapitalwert', rel: 10, pp: 1 });
    near(t.basis, kw, 1e-6);
    for (let i = 1; i < t.balken.length; i++) assert.ok(t.balken[i - 1].spanne >= t.balken[i].spanne, 'sortiert');
    for (const b of t.balken) near(W.zahlungsreihe(S.variiere(m, b.key, 0)).kapitalwert, kw, 1e-6, b.key);
    // Richtung: höherer Energiepreis hilft, höherer Zins schadet; ohne Speicher keine Speicherkosten
    const e = t.balken.find(b => b.key === 'energie'), z = t.balken.find(b => b.key === 'zins');
    assert.ok(e.hoch.wert > kw && e.niedrig.wert < kw && z.hoch.wert < kw && z.niedrig.wert > kw);
    assert.ok(!t.balken.some(b => b.key === 'speicher'));
    // Zielgröße Investgrenze: PV-Investition entfällt, Basis = Investgrenze je 100 kWp
    const ti = S.tornado(m, { ziel: 'investgrenze', rel: 10, pp: 1 });
    assert.ok(!ti.balken.some(b => b.key === 'invest'));
    near(ti.basis, W.zahlungsreihe(m).investgrenzeEUR / 1250 * 100, 1e-6);
});

test('#20 Eigenverbrauch verschiebt Einspeisung (Energieerhaltung) und ist durch die Erzeugung begrenzt', () => {
    const m = folienModell();
    const y = S.variiere(m, 'ev', 0.1).jahr(1), y0 = m.jahr(1);
    near(y.vermiedenKWh + y.einKWh, y0.vermiedenKWh + y0.einKWh, 1e-6);
    near(y.netzbezugKWh, y0.netzbezugKWh - 1e5, 1e-6);
    const yMax = S.variiere(m, 'ev', 1).jahr(1);
    near(yMax.einKWh, 0, 1e-6);
    near(yMax.vermiedenKWh, 1.25e6, 1e-6);
});

test('#20 Knickstellen: 2.500-h-Grenze und 1-GWh-Staffel werden im Tornado markiert', () => {
    const m = folienModell();
    const k = S.knickstellen(m);
    // ohne Anlage 3.188 h (ab), mit Anlage 1.739 h (unter) → Tarifwechsel durch die Anlage
    near(k.ohne.benutzungsdauerH, 3188.4, 0.1);
    near(k.jahr1.benutzungsdauerH, 1739.1, 0.1);
    assert.strictEqual(k.tarifwechselDurchAnlage, true);
    assert.strictEqual(k.jahr1.stufe, 'unter');
    // −60 % Eigenverbrauch: 1,8 GWh / 690 kW = 2.609 h → Tarifstufe wechselt
    const t = S.tornado(m, { rel: 60, pp: 1 });
    const ev = t.balken.find(b => b.key === 'ev'), en = t.balken.find(b => b.key === 'energie');
    assert.strictEqual(ev.niedrig.knick.grenze2500, true);
    assert.strictEqual(en.knick.grenze2500, false);
    // +25 % Eigenverbrauch: Netzbezug 0,95 GWh < 1 GWh → Umlagen-Kategorie wechselt
    const t2 = S.tornado(m, { rel: 25, pp: 1 });
    assert.strictEqual(t2.balken.find(b => b.key === 'ev').hoch.knick.grenze1GWh, true);
    // Knick, kein Sprung: Kapitalwert über den Eigenverbrauch stetig (kleiner Schritt → kleine Änderung)
    const f = x => W.zahlungsreihe(S.variiere(m, 'ev', x)).kapitalwert;
    let xs = -0.55;
    while (xs > -0.65 && W.zahlungsreihe(S.variiere(m, 'ev', xs - 0.001)).zeilen[0].tarifstufe === 'unter') xs -= 0.001;
    assert.ok(Math.abs(f(xs) - f(xs - 0.001)) < 0.01 * Math.abs(f(xs)), 'stetig am Knick');
});

test('#20 Break-even: Energiepreis mit Kapitalwert 0, Investgrenze und IZF', () => {
    // Bei 900 €/kWp bleibt der Kapitalwert auch ohne Energiepreis positiv (Netzentgelt- und Umlagenvorteil)
    assert.strictEqual(S.breakEven(folienModell()).find(b => b.key === 'energie').lage, 'immer_positiv');
    const m = folienModell({ investEUR: 1250 * 2500, investPVEUR: 1250 * 2500 });
    const be = S.breakEven(m);
    const e = be.find(b => b.key === 'energie');
    assert.ok(e.wert > 0 && e.wert < 9, 'Break-even ' + e.wert);
    near(W.zahlungsreihe(S.variiere(m, 'energie', e.x)).kapitalwert, 0, 1);
    const sc = W.zahlungsreihe(m);
    near(be.find(b => b.key === 'invest').wert, sc.investgrenzeEUR, 1e-6);
    near(be.find(b => b.key === 'zins').wert, sc.izf * 100, 1e-9);
    const q = be.find(b => b.key === 'ev');
    near(q.basis, 80, 1e-9);
    assert.ok(q.wert < 80);
    near(W.zahlungsreihe(S.variiere(m, 'ev', q.x)).kapitalwert, 0, 1);
});

test('#20 Übergabe an Monte Carlo: gemeinsamer Kern trifft die Kapitalwerte aller drei Szenarien', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(ctx.PVCPV.createAnlage('flachdach_sued', { kWp: 400 }));
    P.setValue(s, 'sp_aktiv', true);
    const r = M.computeAll(s, { cache: {} });
    const se = r.sensitivitaet, mc = se.mc;
    assert.strictEqual(mc.quelle, 'pv-campus');
    assert.strictEqual(mc.escalationMode, 't-1');
    assert.strictEqual(mc.equity, 100);
    for (const n of ['worst', 'likely', 'best']) {
        const q = mc.scenarios[n];
        const npv = C.npvStream({ invest: q.invest, subsidy: q.subsidy, opsCost: q.ops_cost, otherRev: q.other_rev, savings: q.savings, basePrice: mc.basePrice,
            priceInc: q.p_inc / 100, serviceInc: q.s_inc / 100, rate: (mc.equity * q.req + mc.debt * q.rdebt) / 10000, life: q.life, escalation: mc.escalationMode, detail: false }).npv;
        near(npv, r.wirtschaft.haupt.szenarien[n].kapitalwert, 1e-3, n);
    }
    // Dreiecksverteilung braucht min ≤ Modus ≤ max
    for (const k of ['invest', 'savings', 'ops_cost', 'req']) {
        const w = [mc.scenarios.worst[k], mc.scenarios.likely[k], mc.scenarios.best[k]];
        assert.ok(Math.min(...w) <= mc.scenarios.likely[k] && mc.scenarios.likely[k] <= Math.max(...w));
    }
    // Rechenkern in computeAll: Tornado der Hauptvariante inkl. Speicherkosten
    assert.ok(se.tornado.balken.some(b => b.key === 'speicher'));
    near(se.tornado.basis, r.wirtschaft.haupt.szenarien.likely.kapitalwert, 1e-6);
    assert.strictEqual(se.spinne.reihen[0].punkte.length, 7);
});
