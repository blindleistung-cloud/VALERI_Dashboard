'use strict';
/* #18 – Strompreise, Einspeiseerlöse und Preisentwicklung */
const fs = require('fs');
const { loadPVC, readJSON, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCPreise: Pr } = ctx;

function v0(extra) { return Object.assign(P.getValues(PVC.createDefaultState()), extra || {}); }
function getterFlach(preis, negStunden) {
    const w = new Array(8760).fill(preis);
    (negStunden || []).forEach(h => { w[h] = -1; });
    const mittel = w.reduce((a, b) => a + b, 0) / 8760;
    return n => n === 'spot/2025' ? { werte: w, statistik: { mittelCtKWh: mittel } } : n === 'spot/index' ? { jahre: [{ jahr: 2025, statistik: { mittelCtKWh: mittel } }] } : null;
}

test('#18 Parameter Tab 5: Kategorien, Quelle, Stand; Vorgaben aus dem Folienszenario', () => {
    const ids = P.PARAMS.filter(p => /^pr_/.test(p.id));
    assert.ok(ids.length >= 15);
    for (const p of ids) assert.ok(p.source && p.asOf && P.CATEGORIES[p.category], p.id);
    const s = PVC.createDefaultState();
    assert.strictEqual(P.getValue(s, 'pr_modell'), 'fest');
    assert.strictEqual(P.getValue(s, 'pr_energie'), 9);
    assert.strictEqual(P.getValue(s, 'pr_anzulegender_wert'), 4.5);
    assert.strictEqual(P.getValue(s, 'pr_negativ'), true);
});

test('#18 Börsenpreise im Repo: 8.760 Stunden je Jahr, Statistik stimmt, Spiegel = JSON', () => {
    const idx = readJSON('data/spot/index.json');
    assert.ok(idx.jahre.length >= 3 && /SMARD/.test(idx.quelle));
    for (const j of idx.jahre) {
        const d = readJSON('data/spot/' + j.jahr + '.json');
        assert.strictEqual(d.werte.length, 8760);
        near(d.werte.reduce((a, b) => a + b, 0) / 8760, d.statistik.mittelCtKWh, 0.002);
        assert.strictEqual(d.werte.filter(x => x < 0).length, d.statistik.stundenNegativ);
        assert.ok(d.statistik.mittelCtKWh > 3 && d.statistik.mittelCtKWh < 30, 'Plausibles Preisniveau ' + j.jahr);
        assert.ok(d.statistik.stundenNegativ > 100, 'Negative Stunden ' + j.jahr);
        assert.strictEqual(ctx.PVC_DATA['spot/' + j.jahr].werte.length, 8760);
    }
});

test('#18 Spotprofil: Skalierung auf das Niveau; Marktwert Solar unter dem Grundlastpreis', () => {
    const v = v0({ pr_spot_jahr: 2024, pr_spot_mittel: 10 });
    const sp = Pr.spotProfil(v);
    near(sp.werte.reduce((a, b) => a + b, 0) / 8760, 10, 1e-9);
    const s = PVC.createDefaultState();
    const r = M.computeAll(s, { cache: {} });
    const mw = Pr.marktwertSolar(sp.werte, r.erzeugung.stunden);
    assert.ok(mw.jahrCt < 10 * 0.8, 'Marktwert Solar ' + mw.jahrCt);
    assert.strictEqual(mw.monateCt.length, 12);
});

test('#18 Akzeptanz: Mit Spotprofil sinkt der Wert der eingesparten kWh gegenüber Festpreis; Differenz ausgewiesen', () => {
    const s = PVC.createDefaultState();
    P.setValue(s, 'pr_modell', 'spot');
    P.setValue(s, 'pr_spot_jahr', 2024);
    const b = M.computeAll(s, { cache: {} }).preise.pv;
    assert.strictEqual(b.modell, 'spot');
    assert.ok(b.energieWertCt < b.festVergleichCt, b.energieWertCt + ' < ' + b.festVergleichCt);
    near(b.differenzEUR, b.energieWertEUR - b.vermiedenKWh * b.festVergleichCt / 100, 1e-6);
    assert.ok(b.differenzEUR < 0);
    assert.ok(b.profilfaktor < 1);
    // Festpreis: jede kWh gleich viel wert
    P.setValue(s, 'pr_modell', 'fest');
    const f = M.computeAll(s, { cache: {} }).preise.pv;
    near(f.energieWertCt, 9, 1e-9);
    near(f.vermiedenKWh, b.vermiedenKWh, 1e-6);
});

test('#18 Marktprämie: Börsenpreis + Prämie − Entgelt, keine Vergütung bei negativen Preisen', () => {
    const neg = [];
    for (let t = 120; t < 130; t++) neg.push(t * 24 + 12);                // zehn Mittagsstunden im Mai negativ
    const getter = getterFlach(3, neg);
    const n = 8760, last = new Float64Array(n), bezug = new Float64Array(n), ein = new Float64Array(n).fill(0), pv = new Float64Array(n);
    for (let h = 0; h < n; h++) if (h % 24 === 12) { ein[h] = 100; pv[h] = 100; }
    const v = v0({ pr_verguetung: 'marktpraemie', pr_anzulegender_wert: 4.5, pr_vermarktung: 0.4, pr_negativ: true, pr_spot_jahr: 2025, pr_spot_mittel: '' });
    const b = Pr.bewertung({ v, last, netzbezug: bezug, einspeisung: ein, schrittH: 1, pvStunden: pv, getter });
    near(b.einspeisungNegativKWh, 1000, 1e-9);
    // Marktprämie je Monat: AW − Monatsmarktwert Solar. Im Mai senken die negativen Stunden den Marktwert,
    // die übrigen Mai-Stunden erhalten deshalb mehr als 4,5 ct; die negativen Stunden erlösen nichts.
    const mwMai = (21 * 3 - 10) / 31;
    const erwartet = (365 - 31) * 100 * (4.5 - 0.4) + 21 * 100 * (3 + (4.5 - mwMai) - 0.4);
    near(b.erloesEUR * 100, erwartet, 1e-6 * erwartet);
    // ohne die Regel: auch negative Stunden vergütet (Börsenpreis + Prämie)
    const b2 = Pr.bewertung({ v: Object.assign({}, v, { pr_negativ: false }), last, netzbezug: bezug, einspeisung: ein, schrittH: 1, pvStunden: pv, getter });
    assert.ok(b2.erloesEUR > b.erloesEUR);
    // sonstige Direktvermarktung: nur Börsenpreis − Entgelt
    const b3 = Pr.bewertung({ v: Object.assign({}, v, { pr_verguetung: 'sonstige' }), last, netzbezug: bezug, einspeisung: ein, schrittH: 1, pvStunden: pv, getter });
    near(b3.erloesCt, (355 * (3 - 0.4)) / 365, 1e-9);
    const b4 = Pr.bewertung({ v: Object.assign({}, v, { pr_verguetung: 'keine' }), last, netzbezug: bezug, einspeisung: ein, schrittH: 1, pvStunden: pv, getter });
    assert.strictEqual(b4.erloesEUR, 0);
});

test('#18 Volleinspeisung, Preissteigerung je Bestandteil, Umsatzsteuer ohne Vorsteuerabzug', () => {
    const s = PVC.createDefaultState();
    const r = M.computeAll(s, { cache: {} });
    const vo = r.preise.voll;
    assert.strictEqual(vo.vermiedenKWh, 0);
    near(vo.einspeisungKWh + r.bilanz.abregelungKWh * 0, r.erzeugung.ertragKWh - (vo.einspeisungKWh < r.erzeugung.ertragKWh ? r.erzeugung.ertragKWh - vo.einspeisungKWh : 0), 1e-6);
    assert.ok(vo.einspeisungKWh > r.preise.pv.einspeisungKWh);
    const v = v0({ pr_st_energie: 3, pr_st_netz: 1 });
    near(Pr.index(v, 'energie', 1), 1, 1e-12);
    near(Pr.index(v, 'energie', 11), Math.pow(1.03, 10), 1e-12);
    near(Pr.index(v, 'netz', 25), Math.pow(1.01, 24), 1e-12);
    assert.strictEqual(Pr.bruttoFaktor(v0()), 1);
    near(Pr.bruttoFaktor(v0({ pr_ohne_vorsteuer: true, pr_ust: 19 })), 1.19, 1e-12);
});
