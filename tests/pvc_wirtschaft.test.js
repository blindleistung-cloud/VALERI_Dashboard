'use strict';
/* #19 – Wirtschaftlichkeit: Barwert, Investgrenze, Szenarien */
const fs = require('fs');
const { loadPVC, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCWirtschaft: W, ValeriCore: C } = ctx;

const FOLIE = { unter: { ap: 5.64, lp: 19.02 }, ab: { ap: 0.82, lp: 139.46 }, grenzeH: 2500 };
const U2026 = { stromsteuer: 2.05, kwkg: 0.446, offshore: 0.941, aufschlagA: 1.559, aufschlagB: 0.050, staffelgrenzeKWh: 1e6, konzession: 0.11 };

/** Folienszenario: 1.250 kWp, 1.000 kWh/kWp, 80 % EV, 9 ct, 4,5 ct, 15 €/kWp·a, 25 J., 2 %/2 %, 0,4 % Degradation. */
function folienModell(extra) {
    const kWp = 1250, d = 0.004;
    return Object.assign({
        T: 25, r: 0.02,
        jahr: t => {
            const f = Math.pow(1 - d, t - 1), ev = 1e6 * f;
            return { vermiedenKWh: ev, einKWh: 250000 * f, netzbezugKWh: 2.2e6 - ev, peakKW: 690, erzeugungKWh: 1.25e6 * f };
        },
        ohne: { netzbezugKWh: 2.2e6, peakKW: 690 }, tarif: FOLIE, umlagen: U2026,
        energieCt: 9, erloesCt: 4.5, erloesNachCt: 4.5, foerderdauer: 25,
        st: { energie: 0.02, netz: 0.02, umlagen: 0.02, betrieb: 0.02 }, brutto: 1,
        investEUR: 0, betriebEURa: 15 * kWp, ersatz: [], endeEUR: 0, kWp
    }, extra || {});
}

test('#19 Referenz Investgrenze Folienszenario: ≈ 276.000 € je 100 kWp gesamt, ≈ 60.500 € nur Netzentgelte', () => {
    const z = W.zahlungsreihe(folienModell());
    const je100 = z.investgrenzeEUR / 1250 * 100, ne100 = z.investgrenzeNetzentgeltEUR / 1250 * 100;
    assert.ok(Math.abs(je100 - 276000) < 1000, 'je 100 kWp ' + je100);
    assert.ok(Math.abs(ne100 - 60500) < 500, 'nur Netzentgelt ' + ne100);
    // Jahr 1: Netzentgelt-Vorteil der Folie 114.267,40 − 80.803,80 €
    near(z.zeilen[0].netzentgelt, 114267.40 - 80803.80, 0.01);
    assert.strictEqual(z.zeilen[0].tarifstufe, 'unter');
    near(z.zeilen[0].energie, 90000, 1e-6);
    near(z.zeilen[0].einspeisung, 11250, 1e-6);
    near(z.zeilen[0].betrieb, -18750, 1e-6);
});

test('#19 Kapitalwert, Amortisation, IZF und Annuität sind konsistent', () => {
    const inv = 1250 * 900;
    const z = W.zahlungsreihe(folienModell({ investEUR: inv }));
    near(z.kapitalwert, z.investgrenzeEUR - inv, 1e-6);
    const flows = [-inv].concat(z.zeilen.map(r => r.cashflow));
    near(C.npv(flows, 0.02), z.kapitalwert, 1e-6);
    assert.ok(z.izf > 0.02 && Math.abs(C.npv(flows, z.izf)) < 1e-3);
    assert.ok(z.amortisation > 0 && z.amortisation < 25);
    near(z.annuitaetEUR, z.kapitalwert * C.annuity(0.02, 25), 1e-6);
    // Investgrenze: Kapitalwert genau 0
    near(W.zahlungsreihe(folienModell({ investEUR: z.investgrenzeEUR })).kapitalwert, 0, 1e-6);
});

test('#19 Ohne Vorsteuerabzug: Bezug, Investition und Betrieb brutto, Einspeisung netto', () => {
    const n = W.zahlungsreihe(folienModell({ investEUR: 1e6 }));
    const b = W.zahlungsreihe(folienModell({ investEUR: 1e6, brutto: 1.19 }));
    near(b.zeilen[0].energie, n.zeilen[0].energie * 1.19, 1e-6);
    near(b.zeilen[0].netzentgelt, n.zeilen[0].netzentgelt * 1.19, 1e-6);
    near(b.zeilen[0].betrieb, n.zeilen[0].betrieb * 1.19, 1e-6);
    near(b.zeilen[0].einspeisung, n.zeilen[0].einspeisung, 1e-9);
    near(b.investEUR, 1.19e6, 1e-6);
});

test('#19 Zinssatz: BHO oder WACC wie auf der Startseite (50 % × 7 % + 50 % × 6 % = 6,5 %)', () => {
    const v = P.getValues(PVC.createDefaultState());
    near(W.zinssatz(v), 0.02, 1e-12);
    near(W.zinssatz(Object.assign({}, v, { wi_zinsmodell: 'wacc' })), 0.065, 1e-12);
});

test('#19 Speicher: Ersatz nach der Lebensdauer und Restwert am Ende', () => {
    const e = W.speicherErsatz({ investEUR: 100000, ersatzEUR: 60000, lebensdauerA: 15 }, 25);
    assert.strictEqual(e.ersatz.length, 1);
    assert.strictEqual(e.ersatz[0].jahr, 15);
    near(e.restwertEUR, 60000 * 5 / 15, 1e-9);
    const e2 = W.speicherErsatz({ investEUR: 100000, ersatzEUR: 60000, lebensdauerA: 15 }, 10);
    assert.strictEqual(e2.ersatz.length, 0);
    near(e2.restwertEUR, 100000 * 5 / 15, 1e-9);
});

test('#19 Rechenkern: Varianten und Szenarien Worst ≤ Likely ≤ Best', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(ctx.PVCPV.createAnlage('flachdach_sued', { kWp: 400 }));
    P.setValue(s, 'sp_aktiv', true);
    const r = M.computeAll(s, { cache: {} });
    const w = r.wirtschaft;
    const ids = w.varianten.map(x => x.id);
    assert.ok(ids.includes('pv') && ids.includes('speicher') && ids.includes('voll') && ids.filter(i => /^teil-/.test(i)).length === 2, ids.join(','));
    assert.strictEqual(w.haupt.id, 'speicher');
    for (const x of w.varianten) {
        const sc = x.szenarien;
        assert.ok(sc.worst.kapitalwert < sc.likely.kapitalwert && sc.likely.kapitalwert < sc.best.kapitalwert, x.id);
        assert.strictEqual(sc.likely.zeilen.length, 25);
    }
    const pv = w.varianten.find(x => x.id === 'pv');
    near(pv.investgrenzeJe100kWp, pv.investgrenzeJeKWp * 100, 1e-9);
    assert.ok(pv.lcoeCt > 3 && pv.lcoeCt < 20, 'LCOE ' + pv.lcoeCt);
    assert.ok(w.speicherMehrwert && isFinite(w.speicherMehrwert.kapitalwertEUR));
    // Teilanlagen ergeben zusammen etwa die Gesamtanlage (Wechselwirkung beim Eigenverbrauch erlaubt)
    const teil = w.varianten.filter(x => x.art === 'teil');
    assert.ok(teil.every(x => x.szenarien.likely.zeilen[0].vermiedenKWh <= pv.szenarien.likely.zeilen[0].vermiedenKWh + 1e-6));
});
