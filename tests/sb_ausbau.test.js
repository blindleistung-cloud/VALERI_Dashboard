'use strict';
/* #59 Überlagerung je Ausbaujahr, Eckwerte, Ampel, erstes Jahr mit Überschreitung, Hebelvergleich */
const { loadSB, near, nearRel, assert } = require('./helpers');

function setup(values, verbraucher) {
    const ctx = loadSB();
    const V = ctx.SBVerbraucher;
    const state = { schemaVersion: 1, values: Object.assign({ sb_jahr_start: 2027, sb_jahr_ende: 2040 }, values || {}), overrides: {}, sources: {}, basis: null,
        verbraucher: (verbraucher || []).map(([typ, w]) => V.createVerbraucher(typ, w)), ui: { szenario: 'likely' } };
    const context = { cache: {}, zeitreihen: {} };
    const r = () => ctx.SBMath.computeAll(state, context);
    return { ctx, state, context, r };
}
const dauer = (kw, jahr) => ['sonstige', { art_sonstige: 'konstant', ganzjaehrig: true, leistung_kw: kw, startjahr: jahr }];

test('Ohne Verbraucher entspricht jedes Ausbaujahr der Basislast', () => {
    const { r } = setup();
    const x = r();
    assert.ok(x.ok, x.fehler);
    assert.strictEqual(x.ausbau.jahre.length, 14);
    x.ausbau.jahre.forEach(j => {
        near(j.energieKWh, x.basis.stat.energieKWh, 1e-6, 'Energie ' + j.jahr);
        near(j.peakKW, x.basis.stat.peakKW, 1e-9, 'Spitze ' + j.jahr);
        assert.strictEqual(j.peakIndex, x.basis.stat.peakIndex);
        assert.strictEqual(j.aktivIds.length, 0);
    });
});

test('Überlagerung: Verbraucher zählen ab ihrem Startjahr, inaktive nie', () => {
    const { r, state } = setup({}, [dauer(100, 2030), dauer(50, 2033)]);
    state.verbraucher.push(loadSB().SBVerbraucher.createVerbraucher('sonstige', { ganzjaehrig: true, leistung_kw: 999, startjahr: 2027, aktiv: false }));
    const x = r(), B = x.basis.stat;
    const j = jahr => x.ausbau.jahre.find(y => y.jahr === jahr);
    near(j(2029).peakKW, B.peakKW, 1e-9);
    near(j(2030).peakKW, B.peakKW + 100, 1e-9);
    near(j(2033).peakKW, B.peakKW + 150, 1e-9);
    near(j(2033).energieKWh, B.energieKWh + 150 * 8760, 1e-3);
    assert.strictEqual(j(2040).aktivIds.length, 2);
    // Anteile: Energie und Spitze summieren sich auf 100 %
    const a = j(2035).anteile;
    near(a.reduce((s, y) => s + y.anteilEnergie, 0), 1, 1e-9);
    near(a.reduce((s, y) => s + y.anteilSpitze, 0), 1, 1e-9);
    near(a.find(y => y.id !== 'basis' && y.spitzeKW === 100).anteilSpitze, 100 / j(2035).peakKW, 1e-12);
});

test('Netzentgelte je Jahr stimmen mit PVCNetz.netzkosten überein', () => {
    const { r, ctx, state } = setup({}, [dauer(120, 2031)]);
    const x = r(), v = ctx.PVCParams.getValues(state), N = ctx.PVCNetz;
    x.ausbau.jahre.forEach(j => {
        const ref = N.netzkosten(j.energieKWh, j.peakKW, N.tarifAusParametern(v), N.umlagenAusParametern(v), v.netz_msb);
        near(j.netz.summeEUR, ref.summeEUR, 1e-6, String(j.jahr));
        assert.strictEqual(j.unter2500, j.energieKWh / j.peakKW < 2500);
    });
});

test('Ampel: grün unter Gelbschwelle, gelb bis 100 %, rot darüber; Viertelstunden über der Grenze', () => {
    const base = setup().r();
    const P = base.basis.stat.peakKW;
    // Grenze so wählen, dass 2027 grün, 2030 (+ 0,12·P) gelb, 2033 (+ weitere 0,1·P) rot ist
    const grenze = P * 1.2;
    const { r } = setup({ lg_anschlussleistung: grenze, sb_trafo_kva: 1e6, sb_ampel_gelb: 90 }, [dauer(P * 0.12, 2030), dauer(P * 0.1, 2033)]);
    const x = r();
    const j = jahr => x.ausbau.jahre.find(y => y.jahr === jahr);
    assert.strictEqual(j(2027).ampel, 'gruen');
    assert.strictEqual(j(2030).ampel, 'gelb');
    assert.strictEqual(j(2033).ampel, 'rot');
    assert.strictEqual(x.ausbau.erstesGelb, 2030);
    assert.strictEqual(x.ausbau.erstesRot, 2033);
    assert.strictEqual(j(2030).viertelUeber, 0);
    assert.ok(j(2033).viertelUeber > 0);
    // Zählung direkt nachgerechnet
    const M = loadSB().SBMath;
    assert.strictEqual(M.viertelUeber(Float64Array.from([1, 5, 5.0000001, 7]), 5), 2);
});

test('Maßgebliche Grenze = Minimum aus Anschlussleistung und Trafo (kVA × cos φ)', () => {
    const { ctx } = setup();
    const g = ctx.SBMath.netzgrenze({ lg_anschlussleistung: 1000, sb_trafo_kva: 1000, sb_cosphi: 0.9, sb_ampel_gelb: 90 });
    near(g.grenzeKW, 900, 1e-9);
    assert.strictEqual(g.massgeblich, 'trafo');
    assert.strictEqual(ctx.SBMath.ampel(800, g), 'gruen');
    assert.strictEqual(ctx.SBMath.ampel(810, g), 'gelb');
    assert.strictEqual(ctx.SBMath.ampel(900, g), 'gelb');
    assert.strictEqual(ctx.SBMath.ampel(901, g), 'rot');
});

test('Erstes Jahr mit Überschreitung, späteste Anfrage = Jahr − Vorlauf, benötigte Leistung = Höchstlast × (1 + Reserve)', () => {
    const P = setup().r().basis.stat.peakKW;
    const { r } = setup({ lg_anschlussleistung: P + 50, sb_trafo_kva: 1e6, sb_vorlauf: 3, sb_reserve: 20 }, [dauer(40, 2029), dauer(30, 2032), dauer(25, 2036)]);
    const x = r().ausbau;
    assert.strictEqual(x.erstesRot, 2032);
    assert.strictEqual(x.spaetesteAnfrage, 2029);
    near(x.maxPeakKW, P + 95, 1e-9);
    assert.strictEqual(x.maxJahr, 2036);
    near(x.benoetigtKW, (P + 95) * 1.2, 1e-9);
    near(x.fehlendKW, (P + 95) * 1.2 - (P + 50), 1e-9);
    // keine Überschreitung → keine Anfrage
    const ok = setup({ lg_anschlussleistung: P * 3, sb_trafo_kva: 1e6 }, [dauer(40, 2029)]).r().ausbau;
    assert.strictEqual(ok.erstesRot, null);
    assert.strictEqual(ok.spaetesteAnfrage, null);
});

test('Bezugsjahr: Eckwerte und Lastgang des Bezugsjahres werden mitgeliefert, auch außerhalb des Zeitraums', () => {
    const { r, state } = setup({}, [dauer(100, 2030)]);
    state.values.sb_bezugsjahr = 2045;
    const x = r();
    assert.strictEqual(x.ausbau.bezug.jahr, 2045);
    near(x.ausbau.bezug.peakKW, x.basis.stat.peakKW + 100, 1e-9);
    assert.strictEqual(x.ausbau.reihen[2045].length, 35040);
    near(x.ausbau.reihen[2045][123], x.basis.werte[123] + 100, 1e-9);
});

test('Hebel Lastmanagement E-Mobilität senkt die Spitze und verschiebt die Überschreitung', () => {
    const P = setup().r().basis.stat.peakKW;
    const { r } = setup({ lg_anschlussleistung: P + 60, sb_trafo_kva: 1e6 }, [['emob', { startjahr: 2030, g1_anzahl: 30, lp_anzahl: 30, g1_ankunft: 7, g1_abfahrt: 16 }]]);
    const x = r();
    const h = x.hebel.find(y => y.key === 'emob_lm');
    assert.ok(h.anwendbar);
    assert.ok(h.betroffen[0].deckelKW > 0 && h.betroffen[0].deckelKW < x.profile.liste[0].r.peakKW);
    assert.ok(h.einsparungBezugKW > 0, 'Einsparung ' + h.einsparungBezugKW);
    // Deckel hält die Ladeenergie (≤ 0,5 % offen)
    const lm = loadSB().SBMath.emobilitaet(Object.assign({}, x.profile.liste[0].v, { strategie: 'lastmanagement', lm_deckel_kw: h.betroffen[0].deckelKW }), { tage: x.profile.ctx.tage });
    assert.ok(lm.summen.anteilUnerfuellt <= 0.0051, String(lm.summen.anteilUnerfuellt));
    if (x.ausbau.erstesRot !== null) assert.ok(h.gewinnJahre === null || h.gewinnJahre >= 0);
    // ohne passende Verbraucher nicht anwendbar
    assert.strictEqual(x.hebel.find(y => y.key === 'wp_biv').anwendbar, false);
});

test('Hebel bivalente Wärmepumpe: Bestand übernimmt unter dem Bivalenzpunkt, Spitze sinkt', () => {
    const { r } = setup({}, [['waermepumpe', { startjahr: 2028, leistung_kw: 150, bestand_typ: 'gas' }]]);
    const x = r();
    const h = x.hebel.find(y => y.key === 'wp_biv');
    assert.ok(h.anwendbar);
    assert.ok(h.einsparungBezugKW > 10, String(h.einsparungBezugKW));
    const beide = x.hebel.find(y => y.key === 'beide');
    near(beide.einsparungBezugKW, h.einsparungBezugKW, 1e-9, 'ohne E-Mobilität wirkt nur der WP-Hebel');
});

test('Profil-Cache bleibt begrenzt, auch nach vielen Eingabeänderungen', () => {
    const { r, state, context } = setup({}, [['waermepumpe', { startjahr: 2028 }], dauer(10, 2029)]);
    for (let i = 0; i < 8; i++) { state.verbraucher[0].waerme_jahr = 300000 + i * 1000; r(); }
    // 2 Verbraucher × 3 Szenarien (#62) + Hebelvariante der WP
    assert.ok(Object.keys(context.cache.vb).length <= 7, String(Object.keys(context.cache.vb).length));
});
