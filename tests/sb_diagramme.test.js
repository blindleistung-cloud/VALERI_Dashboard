'use strict';
/* #60 Diagrammdaten: Typtage, Dauerlinie, Jahreswahl */
const { loadSB, near, assert } = require('./helpers');

function setup() {
    const ctx = loadSB();
    const V = ctx.SBVerbraucher;
    const state = { schemaVersion: 1, values: {}, overrides: {}, sources: {}, basis: null, ui: { szenario: 'likely' },
        verbraucher: [V.createVerbraucher('waermepumpe', { startjahr: 2029 }), V.createVerbraucher('sonstige', { ganzjaehrig: true, leistung_kw: 40, startjahr: 2032 })] };
    const r = ctx.SBMath.computeAll(state, { cache: {}, zeitreihen: {} });
    return { ctx, state, r, M: ctx.SBMath };
}

test('Typtage: kältester Tag, Höchstlast-Tag, Winter-/Sommerwerktag, Wochenende; Schichten ergeben die Summe', () => {
    const { r, M } = setup();
    const d = M.diagrammDaten(r, 2035);
    assert.deepStrictEqual(d.typtage.map(t => t.key).join(','), 'kalt,spitze,winter,sommer,wochenende');
    // kältester Tag = Tag mit dem niedrigsten Tagesmittel
    const t = r.profile.ctx.temp, mittel = [];
    for (let k = 0; k < 365; k++) { let s = 0; for (let h = 0; h < 24; h++) s += t[k * 24 + h]; mittel.push(s / 24); }
    assert.strictEqual(d.typtage[0].tage[0], mittel.indexOf(Math.min(...mittel)));
    assert.strictEqual(d.typtage[1].tage[0], Math.floor(d.stat.peakIndex / 96));
    d.typtage.forEach(tt => {
        assert.strictEqual(tt.serien.length, 3, 'Basis + 2 aktive Verbraucher');
        for (let q = 0; q < 96; q++) near(tt.serien.reduce((s, x) => s + x.werte[q], 0), tt.summe[q], 1e-6, tt.key + ' ' + q);
    });
    assert.ok(d.typtage[2].tage.every(k => r.profile.ctx.tage[k].typ === 'werktag'));
    assert.ok(d.typtage[4].tage.every(k => [0, 6].includes(r.profile.ctx.tage[k].wochentag)));
});

test('Diagramme folgen dem Ausbaujahr: weniger Schichten und niedrigere Dauerlinie vor dem Start', () => {
    const { r, M } = setup();
    const frueh = M.diagrammDaten(r, 2028), spaet = M.diagrammDaten(r, 2035);
    assert.strictEqual(frueh.komponenten.length, 1);
    assert.strictEqual(spaet.komponenten.length, 3);
    near(frueh.dauer.nachher[0].kW, r.basis.stat.peakKW, 1e-9);
    assert.ok(spaet.dauer.nachher[0].kW > frueh.dauer.nachher[0].kW);
    // Jahr ohne mitgelieferte Reihe wird nachgerechnet
    const j = M.diagrammDaten(r, 2033);
    near(M.statistik(j.reihe).energieKWh, r.ausbau.jahre.find(x => x.jahr === 2033).energieKWh, 1e-6);
});

test('Dauerlinie: absteigend, beginnt bei der Höchstlast und endet bei 8.760 h', () => {
    const { r, M } = setup();
    const p = M.dauerlinie(M.diagrammDaten(r, 2035).reihe);
    for (let i = 1; i < p.length; i++) { assert.ok(p[i].kW <= p[i - 1].kW + 1e-12); assert.ok(p[i].h > p[i - 1].h); }
    assert.strictEqual(p[p.length - 1].h, 8760);
    near(p[0].kW, r.ausbau.jahre.find(x => x.jahr === 2035).peakKW, 1e-9);
});

test('Tagesmittel über mehrere Tage', () => {
    const { M } = setup();
    const w = new Float64Array(35040);
    for (let i = 0; i < 96; i++) { w[i] = 1; w[96 + i] = 3; }
    const m = M.tagesmittel(w, [0, 1]);
    assert.strictEqual(m.length, 96);
    near(m[50], 2, 1e-12);
});
