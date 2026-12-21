'use strict';
/* #62 Szenarien Likely/Worst/Best, Beispielprojekt, Report-Anhang */
const { loadSB, readJSON, near, nearRel, assert } = require('./helpers');

function setup(values, verbraucher, sz) {
    const ctx = loadSB();
    const V = ctx.SBVerbraucher;
    const state = { schemaVersion: 1, values: Object.assign({ sb_jahr_start: 2027, sb_jahr_ende: 2040 }, values || {}), overrides: {}, sources: {}, basis: null,
        verbraucher: (verbraucher || []).map(([typ, w]) => V.createVerbraucher(typ, w)), ui: { szenario: sz || 'likely' } };
    const context = { cache: {}, zeitreihen: {} };
    return { ctx, state, context, r: () => ctx.SBMath.computeAll(state, context) };
}
const dauer = (kw, jahr) => ['sonstige', { art_sonstige: 'konstant', ganzjaehrig: true, leistung_kw: kw, startjahr: jahr }];

test('Szenario-Faktoren: Likely neutral, Worst/Best aus den Annahmen', () => {
    const { ctx, state } = setup();
    const M = ctx.SBMath;
    assert.deepStrictEqual(JSON.parse(JSON.stringify(M.szenarioFaktoren(state, 'likely'))), { energie: 1, tempK: 0, startVerschiebung: 0 });
    const w = M.szenarioFaktoren(state, 'worst'), b = M.szenarioFaktoren(state, 'best');
    near(w.energie, 1.1, 1e-12); near(w.tempK, -2, 1e-12); assert.strictEqual(w.startVerschiebung, -1);
    near(b.energie, 0.9, 1e-12); near(b.tempK, 1, 1e-12); assert.strictEqual(b.startVerschiebung, 1);
    state.values.sb_sz_worst_energie = 150; state.values.sb_sz_worst_start = -2;
    const w2 = M.szenarioFaktoren(state, 'worst');
    near(w2.energie, 1.5, 1e-12); assert.strictEqual(w2.startVerschiebung, -2);
    ['worst', 'best'].forEach(sz => ['energie', 'temp', 'start'].forEach(a => {
        assert.strictEqual(ctx.PVCParams.BY_ID['sb_sz_' + sz + '_' + a].category, 'annahme', sz + ' ' + a);
    }));
});

test('Worst: Energie +10 %, Startjahr ein Jahr früher; Best umgekehrt', () => {
    const { r, state } = setup({}, [dauer(100, 2030)]);
    const x = r();
    const L = x.szenarien.find(s => s.szenario === 'likely'), W = x.szenarien.find(s => s.szenario === 'worst'), B = x.szenarien.find(s => s.szenario === 'best');
    const basisE = x.basis.stat.energieKWh, basisP = x.basis.stat.peakKW;
    assert.strictEqual(x.szenarien.length, 3);
    near(L.maxPeakKW, basisP + 100, 1e-9);
    near(W.maxPeakKW, basisP + 110, 1e-9);
    near(B.maxPeakKW, basisP + 90, 1e-9);
    // Startjahr: Grenze knapp oberhalb der Basis, damit jedes Szenario im Startjahr des Verbrauchers rot wird
    state.values.lg_anschlussleistung = Math.ceil(basisP + 10);
    const y = r();
    const j = k => y.szenarien.find(s => s.szenario === k).erstesRot;
    assert.strictEqual(j('likely'), 2030);
    assert.strictEqual(j('worst'), 2029);
    assert.strictEqual(j('best'), 2031);
    nearRel(y.szenarien.find(s => s.szenario === 'worst').bezug.energieKWh, basisE + 110 * 8760, 1e-9);
});

test('Gewähltes Szenario steuert alle Auswertungen und stimmt mit dem Vergleich überein', () => {
    const { r, state } = setup({}, [['waermepumpe', { startjahr: 2029, leistung_kw: 150 }], dauer(50, 2031)]);
    const L = r();
    state.ui.szenario = 'worst';
    const W = r();
    assert.strictEqual(W.szenario, 'worst');
    const v = W.szenarien.find(s => s.szenario === 'worst');
    near(v.maxPeakKW, W.ausbau.maxPeakKW, 1e-9);
    near(W.szenarien.find(s => s.szenario === 'likely').maxPeakKW, L.ausbau.maxPeakKW, 1e-9, 'Likely im Vergleich = Likely gewählt');
    assert.ok(W.ausbau.maxPeakKW > L.ausbau.maxPeakKW, 'kälteres Jahr, mehr Wärme → höhere Spitze');
    assert.strictEqual(W.uebergabe.meta.szenario, 'worst');
    assert.notStrictEqual(W.uebergabe.meta.signatur, L.uebergabe.meta.signatur);
});

test('Beispielprojekt: Datensatz gekennzeichnet, lädt ohne Hinweise und überschreitet den Anschluss in einem Ausbaujahr', () => {
    const b = readJSON('data/beispiele/strombedarf/beispiel1.json');
    assert.ok(/fiktive Liegenschaft/.test(b.kennzeichnung));
    const typen = b.zustand.verbraucher.map(v => v.typ).sort();
    assert.deepStrictEqual(typen, ['emob', 'emob', 'gebaeude', 'waermepumpe']);
    const wp = b.zustand.verbraucher.find(v => v.typ === 'waermepumpe');
    assert.strictEqual(wp.art, 'luft'); assert.strictEqual(wp.bestand_typ, 'gas');
    const ctx = loadSB();
    const state = ctx.SB.beispielZustand(b);
    assert.strictEqual(state.verbraucher.length, 4);
    assert.strictEqual(state.beispiel.id, 'beispiel1');
    assert.strictEqual(state.ui.activeTab, 'tab-ausbau');
    // Rundreise über Export/Import
    const s2 = ctx.SB.deserializeState(JSON.stringify(ctx.SB.buildExport(state)));
    assert.strictEqual(s2.verbraucher.length, 4);
    const r = ctx.SBMath.computeAll(s2, { cache: {}, zeitreihen: {} });
    assert.ok(r.ok, r.fehler);
    assert.deepStrictEqual(Array.from(r.hinweise), []);
    assert.ok(r.ausbau.erstesRot !== null, 'Überschreitung erwartet');
    assert.ok(r.ausbau.erstesRot > s2.values.sb_jahr_start, 'nicht schon im ersten Jahr');
    assert.strictEqual(r.basisAmpel, 'gruen');
    assert.ok(r.ausbau.fehlendKW > 0);
    // Ein Hebel verschiebt die Überschreitung
    const lm = r.hebel.find(h => h.key === 'emob_lm');
    assert.ok(lm.anwendbar && (lm.erstesRot === null || lm.erstesRot > r.ausbau.erstesRot));
    // Szenarien: Worst nicht später, Best nicht früher
    const j = k => { const x = r.szenarien.find(s => s.szenario === k).erstesRot; return x === null ? Infinity : x; };
    assert.ok(j('worst') <= j('likely') && j('likely') <= j('best'));
});

test('Report-Anhang: alle Parameter der Seite mit Kategorie, Quelle und Stand', () => {
    const { ctx, state } = setup({}, [dauer(10, 2030)]);
    const P = ctx.PVCParams, ids = ctx.SBParams.alleIds();
    ['sb_sz_worst_energie', 'sb_sz_best_start', 'sb_pv_ueberlagern', 'sb_bezugsjahr', 'lg_anschlussleistung'].forEach(id => assert.ok(ids.includes(id), id));
    const rows = P.reportRows(state, p => ids.includes(p.id));
    assert.ok(rows.length >= 20);
    rows.forEach(x => {
        assert.ok(x.source, 'Quelle fehlt: ' + x.id);
        assert.ok(x.asOf, 'Stand fehlt: ' + x.id);
        assert.ok(P.CATEGORIES[x.category], 'Kategorie: ' + x.id);
    });
});

test('Bezugsjahr wandert mit der Startjahr-Verschiebung: jedes Szenario übergibt denselben Ausbaustand', () => {
    const vb = [dauer(100, 2027), dauer(200, 2032)];
    const res = {};
    for (const sz of ['likely', 'worst', 'best']) {
        const { r, state } = setup({ sb_bezugsjahr: 2032 }, vb, sz);
        const x = r();
        res[sz] = x;
        assert.strictEqual(x.uebergabe.meta.verbraucher.length, 2, sz + ': beide Verbraucher in der Übergabe');
        assert.ok(x.uebergabe.werte && x.uebergabe.werte.length === 35040, sz + ': Lastgang vorhanden');
    }
    assert.strictEqual(res.likely.ausbau.bezug.jahr, 2032);
    assert.strictEqual(res.worst.ausbau.bezug.jahr, 2031);
    assert.strictEqual(res.best.ausbau.bezug.jahr, 2033);
    const basisP = res.likely.basis.stat.peakKW;
    near(res.likely.uebergabe.meta.peakKW, basisP + 300, 1e-9);
    near(res.best.uebergabe.meta.peakKW, basisP + 270, 1e-9);
    near(res.worst.uebergabe.meta.peakKW, basisP + 330, 1e-9);
    assert.ok(res.best.hinweise.some(h => /Bezugsjahr wandert mit/.test(h)));
    assert.ok(!res.likely.hinweise.some(h => /Bezugsjahr wandert mit/.test(h)));
    // Vergleichstabelle: alle Szenarien mit beiden Verbrauchern im Bezugsjahr
    res.likely.szenarien.forEach(s => assert.strictEqual(Math.round(s.bezug.peakKW - basisP), { likely: 300, worst: 330, best: 270 }[s.szenario], s.szenario));
});
