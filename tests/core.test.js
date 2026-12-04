'use strict';
/* #3 – Gemeinsamer Barwert-Kern und Regression der Startseiten-Ergebnisse */
const { loadScripts, near, prng, assert } = require('./helpers');
const legacy = require('./fixtures/legacy_npv');
const core = require('../valeri_core.js');

const page = loadScripts(['valeri_core.js', 'script.js']);

function randomInputs(rand, life) {
    const r = (a, b) => a + (b - a) * rand();
    const scen = () => {
        const req = Math.round(r(2, 12) * 10) / 10, rdebt = Math.round(r(1, 10) * 10) / 10;
        return {
            invest: Math.round(r(10000, 500000)), subsidy: Math.round(r(0, 20000)),
            ops_cost: Math.round(r(0, 5000)), other_rev: Math.round(r(0, 2000)),
            savings: Math.round(r(10000, 400000)), p_inc: Math.round(r(-1, 6) * 10) / 10,
            s_inc: Math.round(r(0, 4) * 10) / 10, life: life || 1 + Math.floor(rand() * 20),
            req, rdebt, wacc_disp: (0.5 * req + 0.5 * rdebt).toFixed(2) + '%'
        };
    };
    return { basePrice: Math.round(r(0.05, 0.35) * 1000) / 1000, equity: 50, debt: 50,
        scenarios: { likely: scen(), worst: scen(), best: scen() } };
}

test('Regression: Startseiten-Ergebnisse bei T ≤ 20 unverändert (500 Zufallsfälle)', () => {
    const rand = prng(17463);
    for (let n = 0; n < 500; n++) {
        const data = randomInputs(rand);
        const oldRes = legacy.performCalculations(data);
        const newRes = page.performCalculations(JSON.parse(JSON.stringify(data)));
        for (const scen of ['likely', 'worst', 'best']) {
            const o = oldRes.cases[scen], m = newRes.cases[scen];
            near(m.npv, o.npv, 1e-6, `NPV ${scen} Fall ${n}`);
            assert.strictEqual(m.payback === null, o.payback === null, `Amortisation null ${scen} Fall ${n}`);
            if (o.payback !== null) near(m.payback, o.payback, 1e-9, `Amortisation ${scen} Fall ${n}`);
            assert.strictEqual(m.cashFlows.length, o.cashFlows.length, `Anzahl Zahlungen ${scen}`);
            m.cashFlows.forEach((row, i) => {
                near(row.flow, o.cashFlows[i].flow, 1e-6, 'flow');
                near(row.disc, o.cashFlows[i].disc, 1e-6, 'disc');
                near(row.cum, o.cashFlows[i].cum, 1e-6, 'cum');
            });
            // Einsparvolumen der ersten Jahre identisch
            for (let t = 0; t < m.life; t++) {
                near(newRes.chartData.datasets[scen][t], oldRes.chartData.datasets[scen][t], 1e-6, 'chartPoints');
            }
        }
    }
});

test('Standard-Eingaben der Startseite ergeben die bekannten Werte', () => {
    const data = {
        basePrice: 0.20, equity: 50, debt: 50,
        scenarios: {
            likely: { invest: 60000, subsidy: 0, ops_cost: 1000, other_rev: 0, savings: 150000, p_inc: 3, s_inc: 2, life: 15, req: 7, rdebt: 6, wacc_disp: '6.50%' },
            worst: { invest: 85000, subsidy: 0, ops_cost: 1500, other_rev: 0, savings: 100000, p_inc: 1.5, s_inc: 1.5, life: 8, req: 8.5, rdebt: 11, wacc_disp: '9.75%' },
            best: { invest: 50000, subsidy: 5000, ops_cost: 800, other_rev: 0, savings: 175000, p_inc: 4.5, s_inc: 3, life: 15, req: 5.5, rdebt: 3, wacc_disp: '4.25%' }
        }
    };
    const o = legacy.performCalculations(data), m = page.performCalculations(data);
    for (const s of ['likely', 'worst', 'best']) near(m.cases[s].npv, o.cases[s].npv, 1e-6, s);
    assert.strictEqual(m.chartData.labels.length, 15, 'Achse bis zur längsten Laufzeit');
});

test('Laufzeit > 20 Jahre wird nicht mehr abgeschnitten', () => {
    const data = randomInputs(prng(1), 30);
    const m = page.performCalculations(data);
    assert.strictEqual(m.cases.likely.cashFlows.length, 31);
    assert.strictEqual(m.chartData.labels.length, 30);
    assert.strictEqual(m.chartData.datasets.likely.length, 30);
    const o = legacy.performCalculations(data);
    assert.ok(Math.abs(m.cases.likely.npv - o.cases.likely.npv) > 1, 'alter Kern schnitt bei 20 Jahren ab');
});

test('Diagrammreihen werden bis zur längsten Laufzeit mit null aufgefüllt', () => {
    const data = randomInputs(prng(2));
    data.scenarios.likely.life = 25; data.scenarios.worst.life = 10; data.scenarios.best.life = 12;
    const m = page.performCalculations(data);
    assert.strictEqual(m.chartData.datasets.worst.length, 25);
    assert.strictEqual(m.chartData.datasets.worst[10], null);
    assert.notStrictEqual(m.chartData.datasets.worst[9], null);
});

test('Eskalations-Konvention t−1: Jahr 1 zum Basispreis', () => {
    const p = { invest: 0, savings: 1000, basePrice: 0.1, priceInc: 0.05, rate: 0, life: 3 };
    const a = core.npvStream(p);
    const b = core.npvStream(Object.assign({}, p, { escalation: 't-1' }));
    near(a.cashFlows[1].flow, 105, 1e-9, 'Exponent t');
    near(b.cashFlows[1].flow, 100, 1e-9, 'Exponent t−1');
    near(b.cashFlows[3].flow, 100 * 1.05 * 1.05, 1e-9, 'Jahr 3');
    near(a.npv / b.npv, 1.05, 1e-12, 'Verhältnis');
});

test('Startseite reicht die Eskalations-Konvention durch', () => {
    const data = randomInputs(prng(3), 10);
    const a = page.performCalculations(data);
    const b = page.performCalculations(Object.assign({}, data, { escalationMode: 't-1' }));
    assert.ok(b.cases.likely.npv !== a.cases.likely.npv);
});

test('discountFactor, presentValueFactor, annuity', () => {
    near(core.discountFactor(0.02, 25), 1 / Math.pow(1.02, 25), 1e-15);
    near(core.presentValueFactor(0.02, 25), 19.523456, 1e-6, 'RBF 2 %/25 J');
    near(core.annuity(0.02, 25), 1 / 19.523456, 1e-8, 'ANF');
    near(core.presentValueFactor(0, 10), 10, 1e-12);
    near(core.annuity(0, 10), 0.1, 1e-12);
    near(core.annuity(0.05, 20) * core.presentValueFactor(0.05, 20), 1, 1e-12);
});

test('growingPresentValueFactor entspricht Summe der Einzelbarwerte', () => {
    let s = 0;
    for (let t = 1; t <= 25; t++) s += Math.pow(1.02, t - 1) / Math.pow(1.02, t);
    near(core.growingPresentValueFactor(0.02, 0.02, 25, 't-1'), s, 1e-12);
    near(core.growingPresentValueFactor(0.02, 0.02, 25, 't-1'), 25 / 1.02, 1e-9);
});

test('npv, irr und dynamicPayback', () => {
    const flows = [-1000, 300, 300, 300, 300];
    near(core.npv(flows, 0), 200, 1e-12);
    const r = core.irr(flows);
    near(core.npv(flows, r), 0, 1e-6, 'IRR erfüllt NPV = 0');
    near(r, 0.07714, 1e-4);
    const disc = flows.map((f, t) => f / Math.pow(1.05, t));
    const pb = core.dynamicPayback(disc);
    assert.ok(pb > 3 && pb < 4, 'Amortisation zwischen 3 und 4 Jahren');
    assert.strictEqual(core.dynamicPayback([-1000, 100, 100]), null);
    assert.strictEqual(core.dynamicPayback([0, 1]), 0);
});

test('npvStream: Amortisation konsistent mit dynamicPayback', () => {
    const s = core.npvStream({ invest: 50000, savings: 100000, basePrice: 0.2, priceInc: 0.03, opsCost: 1000, serviceInc: 0.02, rate: 0.06, life: 25 });
    const pb = core.dynamicPayback(s.cashFlows.map(c => c.disc));
    near(s.payback, pb, 1e-12);
    const quick = core.npvStream({ invest: 50000, savings: 100000, basePrice: 0.2, priceInc: 0.03, opsCost: 1000, serviceInc: 0.02, rate: 0.06, life: 25, detail: false });
    near(quick.npv, s.npv, 1e-9);
    assert.strictEqual(quick.cashFlows, null);
});

test('formatEUR / formatNumber im de-DE-Format', () => {
    assert.strictEqual(core.formatEUR(114267.4, 2).replace(/\s/g, ' '), '114.267,40 €');
    assert.strictEqual(core.formatEUR(-1500).replace(/\s/g, ' '), '-1.500 €');
    assert.strictEqual(core.formatNumber(3188.4058, 0), '3.188');
    assert.strictEqual(core.formatNumber(0.446, 3), '0,446');
});

test('Monte Carlo nutzt den gemeinsamen Kern (kein Duplikat mehr)', () => {
    const fs = require('fs');
    const src = fs.readFileSync(require('path').join(__dirname, '..', 'monte-carlo.js'), 'utf8');
    assert.ok(!/calculateNPVStreamLocal|maxCalc/.test(src), 'Duplikat entfernt');
    assert.ok(/ValeriCore\.npvStream/.test(src));
    const main = fs.readFileSync(require('path').join(__dirname, '..', 'script.js'), 'utf8');
    assert.ok(!/maxCalc|function calculateNPVStream/.test(main), 'Kern aus script.js ausgelagert');
});
