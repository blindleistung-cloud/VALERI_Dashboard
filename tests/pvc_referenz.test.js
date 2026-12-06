'use strict';
/*
 * #22 – Referenzfälle des PV-Campus Analysators an einer Stelle (Tabelle in
 * CLAUDE.md) und Aussagen der Beispielprojekte (#28). Einzelheiten stehen in
 * den Testdateien der jeweiligen Issues; hier wird jeder Referenzwert direkt
 * gegen den Rechenkern geprüft.
 */
const fs = require('fs');
const { loadPVC, readJSON, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCNetz: N, PVCMath: M, PVCWirtschaft: W, PVCBeispiele: B } = ctx;

const FOLIE = { unter: { ap: 5.64, lp: 19.02 }, ab: { ap: 0.82, lp: 139.46 }, grenzeH: 2500 };
const U2026 = { stromsteuer: 2.05, kwkg: 0.446, offshore: 0.941, aufschlagA: 1.559, aufschlagB: 0.050, staffelgrenzeKWh: 1e6, konzession: 0.11 };

test('Referenz Netzentgelt Folie 30/31: 114.267,40 € → 80.803,80 € (Δ 33.463,60 €), 480 kW ≈ 76.800 €, 400 kW = 65.624,00 €', () => {
    const a = N.calcGridCharges(2200000, 690, FOLIE), b = N.calcGridCharges(1200000, 690, FOLIE);
    near(a.summeEUR, 114267.40, 0.005); near(a.benutzungsdauerH, 3188.4, 0.05); assert.strictEqual(a.stufe, 'ab');
    near(b.summeEUR, 80803.80, 0.005); near(b.benutzungsdauerH, 1739.1, 0.05); assert.strictEqual(b.stufe, 'unter');
    near(a.summeEUR - b.summeEUR, 33463.60, 0.01);
    near(N.calcGridCharges(1200000, 480, FOLIE).summeEUR, 76800, 100);
    near(N.calcGridCharges(1200000, 400, FOLIE).summeEUR, 65624.00, 0.005);
});

test('Referenz Knick statt Sprung: beide Tarife an der 2.500-h-Grenze gleich, Kostenkurve stetig', () => {
    const P = 480, E = 2500 * P;
    const unter = E * FOLIE.unter.ap / 100 + P * FOLIE.unter.lp, ab = E * FOLIE.ab.ap / 100 + P * FOLIE.ab.lp;
    assert.ok(Math.abs(unter - ab) / ab < 0.01, 'Tarife an der Grenze ≈ gleich');
    const links = N.calcGridCharges(E - 1, P, FOLIE).summeEUR, rechts = N.calcGridCharges(E + 1, P, FOLIE).summeEUR;
    assert.ok(Math.abs(rechts - links) < 0.01 * ab, 'kein Sprung');
});

test('Referenz Umlagen-Staffel: 2,2 → 0,8 GWh spart 1,2 GWh zum B-Satz und 0,2 GWh zum A-Satz', () => {
    const vorteil = N.calcUmlagen(2.2e6, U2026).summeEUR - N.calcUmlagen(0.8e6, U2026).summeEUR;
    const fest = 2.05 + 0.446 + 0.941 + 0.11;
    near(vorteil, 1.4e6 * fest / 100 + 1.2e6 * 0.050 / 100 + 0.2e6 * 1.559 / 100, 1e-6);
});

test('Referenz Investgrenze Folienszenario: ≈ 276.000 € je 100 kWp gesamt, ≈ 60.500 € nur Netzentgelte', () => {
    const kWp = 1250;
    const z = W.zahlungsreihe({
        T: 25, r: 0.02,
        jahr: t => { const f = Math.pow(0.996, t - 1), ev = 1e6 * f; return { vermiedenKWh: ev, einKWh: 250000 * f, netzbezugKWh: 2.2e6 - ev, peakKW: 690, erzeugungKWh: 1.25e6 * f }; },
        ohne: { netzbezugKWh: 2.2e6, peakKW: 690 }, tarif: FOLIE, umlagen: U2026,
        energieCt: 9, erloesCt: 4.5, erloesNachCt: 4.5, foerderdauer: 25,
        st: { energie: 0.02, netz: 0.02, umlagen: 0.02, betrieb: 0.02 }, brutto: 1,
        investEUR: 0, betriebEURa: 15 * kWp, ersatz: [], endeEUR: 0, kWp
    });
    near(z.investgrenzeEUR / kWp * 100, 276000, 1000);
    near(z.investgrenzeNetzentgeltEUR / kWp * 100, 60500, 500);
});

/* ---------- Beispielprojekte (#28) ---------- */
function rechneBeispiel(id) {
    const b = readJSON('data/beispiele/' + id + '.json');
    const z = B.zustand(b, PVC);
    const r = M.computeAll(z.state, { cache: {}, lastgang: z.lastgang });
    const w = r.wirtschaft, g = k => w.varianten.find(x => x.id === k).szenarien.likely;
    return { r, w, pv: g('pv'), sp: g('speicher') };
}

test('Beispiel 1 (Depot): Kapitalwert PV < 0 und PV + Speicher < 0', () => {
    const { pv, sp, r } = rechneBeispiel('beispiel1');
    assert.strictEqual(r.lastprofil.quelle, 'lastgang');
    assert.ok(pv.kapitalwert < 0, 'PV ' + pv.kapitalwert);
    assert.ok(sp.kapitalwert < 0, 'PV + Speicher ' + sp.kapitalwert);
});

test('Beispiel 2 (Werkstätten): Kapitalwert PV deutlich > 0, Mehrwert des Speichers ≤ 0', () => {
    const { pv, w } = rechneBeispiel('beispiel2');
    assert.ok(pv.kapitalwert > 0.5 * pv.investEUR, 'PV ' + pv.kapitalwert);
    assert.ok(w.speicherMehrwert.kapitalwertEUR <= 0, 'Mehrwert ' + w.speicherMehrwert.kapitalwertEUR);
});

test('Beispiel 3 (Prüfzentrum): KW PV + Speicher > KW PV > 0, Benutzungsdauer mit Speicher ≥ 2.500 h', () => {
    const { pv, sp } = rechneBeispiel('beispiel3');
    assert.ok(pv.kapitalwert > 0, 'PV ' + pv.kapitalwert);
    assert.ok(sp.kapitalwert > pv.kapitalwert, 'PV + Speicher ' + sp.kapitalwert + ' vs. ' + pv.kapitalwert);
    sp.zeilen.forEach(z => assert.ok(z.benutzungsdauerH >= 2500, 'Jahr ' + z.jahr + ': ' + z.benutzungsdauerH + ' h'));
});

test('Beispielprojekte: Energieerhaltung in Bilanz und Speicher mit ¼-h-Lastgang', () => {
    for (const id of ['beispiel1', 'beispiel2', 'beispiel3']) {
        const { r } = rechneBeispiel(id);
        assert.ok(r.bilanz.bilanzfehler < 1e-3, id + ' Bilanz ' + r.bilanz.bilanzfehler);
        assert.ok(r.speicher.sim.bilanzfehler < 1e-3, id + ' Speicher ' + r.speicher.sim.bilanzfehler);
        assert.strictEqual(r.lastprofil.werte.length, 35040);
    }
});
