'use strict';
/* #61 Übergabe des künftigen Lastgangs an den PV-Campus, PV-Überlagerung, CSV-Export */
const { loadSB, loadPVC, near, nearRel, assert } = require('./helpers');

function setup(values, verbraucher, pvc) {
    const ctx = loadSB();
    const V = ctx.SBVerbraucher;
    const state = { schemaVersion: 1, values: Object.assign({ sb_jahr_start: 2027, sb_jahr_ende: 2040, sb_bezugsjahr: 2035 }, values || {}), overrides: {}, sources: {}, basis: null,
        verbraucher: (verbraucher || []).map(([typ, w]) => V.createVerbraucher(typ, w)), ui: { szenario: 'likely' } };
    const context = { cache: {}, zeitreihen: {}, pvc: pvc ? { zustand: pvc(ctx) } : null };
    return { ctx, state, context, r: () => ctx.SBMath.computeAll(state, context) };
}
const dauer = (kw, jahr) => ['sonstige', { art_sonstige: 'konstant', ganzjaehrig: true, leistung_kw: kw, startjahr: jahr }];
const pvAnlage = kWp => ctx => ({ values: {}, overrides: {}, anlagen: [ctx.PVCPV.createAnlage('dach', { kWp: kWp })] });

function pvcState(values) {
    return { values: Object.assign({ lg_lastquelle: 'sb' }, values || {}), overrides: {}, sources: {}, anlagen: [] };
}

test('Übergabeprofil = Bezugsjahr ohne PV, Energie und Spitze stimmen mit dem Ausbaujahr überein', () => {
    const { r } = setup({}, [dauer(100, 2030), dauer(80, 2038)]);
    const x = r();
    assert.ok(x.ok, x.fehler);
    const u = x.uebergabe, j = x.ausbau.jahre.find(y => y.jahr === 2035);
    assert.strictEqual(u.meta.bezugsjahr, 2035);
    assert.strictEqual(u.werte.length, 35040);
    assert.strictEqual(u.jahr, x.basis.jahr);
    nearRel(u.meta.energieKWh, j.energieKWh, 1e-9, 'Energie');
    near(u.meta.peakKW, j.peakKW, 1e-9, 'Spitze');
    near(u.meta.energieKWh, x.basis.stat.energieKWh + 100 * 8760, 1e-3, 'nur der Verbraucher ab 2030');
    assert.strictEqual(u.meta.verbraucher.length, 1);
    assert.ok(!u.meta.pvAbhaengig);
});

test('PV-Campus rechnet mit dem übergebenen Lastgang unverändert (Faktor 100 %, Zusatz 0)', () => {
    const { r } = setup({}, [dauer(100, 2030)]);
    const u = r().uebergabe;
    const pvc = loadPVC();
    const ctxP = { cache: {}, lastgangSB: { id: 'sb-1', jahr: u.jahr, werte: Float64Array.from(u.werte), meta: u.meta } };
    const prof = pvc.PVCMath.aktivesLastprofil(pvcState(), ctxP);
    assert.strictEqual(prof.quelle, 'lastgang');
    assert.strictEqual(prof.herkunft, 'sb');
    assert.strictEqual(prof.hinweise.length, 0);
    let e = 0, p = 0;
    for (let i = 0; i < prof.werte.length; i++) { e += prof.werte[i] * 0.25; p = Math.max(p, prof.werte[i]); }
    nearRel(e, u.meta.energieKWh, 1e-12, 'Energie im PV-Campus');
    near(p, u.meta.peakKW, 1e-9, 'Spitze im PV-Campus');
    // Gemessener Lastgang bleibt davon unberührt
    const mess = pvc.PVCMath.aktivesLastprofil(pvcState({ lg_lastquelle: 'lastgang' }), { cache: {}, lastgang: { id: 'm', jahr: u.jahr, werte: new Float64Array(35040).fill(10) }, lastgangSB: ctxP.lastgangSB });
    assert.strictEqual(mess.herkunft, 'messung');
    near(mess.werte[0], 10, 1e-12);
});

test('PV-Campus: Hinweis auf Doppelzählung bei Skalierung, Rückfall auf synthetisch ohne Daten', () => {
    const { r } = setup({}, [dauer(100, 2030)]);
    const u = r().uebergabe;
    const pvc = loadPVC();
    const lg = { id: 'sb-1', jahr: u.jahr, werte: Float64Array.from(u.werte), meta: u.meta };
    const prof = pvc.PVCMath.aktivesLastprofil(pvcState({ lg_lastgang_faktor: 110 }), { cache: {}, lastgangSB: lg });
    assert.ok(prof.skaliert);
    assert.ok(prof.hinweise.some(h => /Doppelzählung/.test(h)));
    const z = pvc.PVCMath.aktivesLastprofil(pvcState({ lg_lastgang_zusatz: 20 }), { cache: {}, lastgangSB: lg });
    assert.ok(z.hinweise.some(h => /Doppelzählung/.test(h)));
    const syn = pvc.PVCMath.aktivesLastprofil(pvcState(), { cache: {} });
    assert.notStrictEqual(syn.herkunft, 'sb');
    assert.ok(syn.hinweise.some(h => /Zukünftiger Strombedarf/.test(h)));
});

test('PV-geführtes Laden: Lastgang wird im PV-Campus veraltet, wenn sich die PV-Teilanlagen ändern', () => {
    const emob = ['emob', { startjahr: 2030, strategie: 'pv' }];
    const { r, ctx } = setup({}, [emob], pvAnlage(300));
    const x = r();
    assert.ok(x.pv.ok, x.pv.grund);
    const u = x.uebergabe;
    assert.ok(u.meta.pvAbhaengig);
    assert.ok(/^pv-/.test(u.meta.pvFingerabdruck));
    const pvc = loadPVC();
    const lg = { id: 'sb-1', jahr: u.jahr, werte: Float64Array.from(u.werte), meta: u.meta };
    const gleich = pvcState(); gleich.anlagen = [pvc.PVCPV.createAnlage('dach', { kWp: 300 })];
    const p1 = pvc.PVCMath.aktivesLastprofil(gleich, { cache: {}, lastgangSB: lg });
    assert.ok(!p1.veraltet, p1.hinweise.join(' '));
    const anders = pvcState(); anders.anlagen = [pvc.PVCPV.createAnlage('dach', { kWp: 400 })];
    const p2 = pvc.PVCMath.aktivesLastprofil(anders, { cache: {}, lastgangSB: lg });
    assert.ok(p2.veraltet);
    assert.ok(p2.hinweise.some(h => /veraltet/.test(h)));
    // Ohne PV-geführtes Laden ist der Lastgang von der PV unabhängig
    assert.strictEqual(ctx.SBMath.pvAbhaengig([], 2035, 0), false);
});

test('Signatur ändert sich mit Bezugsjahr und Szenario-relevanten Eingaben', () => {
    const { r, state } = setup({}, [dauer(100, 2030)]);
    const s1 = r().uebergabe.meta.signatur;
    assert.strictEqual(r().uebergabe.meta.signatur, s1);
    state.values.sb_bezugsjahr = 2029;
    const s2 = r().uebergabe.meta.signatur;
    assert.notStrictEqual(s1, s2);
    state.values.sb_bezugsjahr = 2035;
    state.verbraucher[0].leistung_kw = 120;
    assert.notStrictEqual(r().uebergabe.meta.signatur, s1);
});

test('CSV-Export: Rundreise über den Lastgang-Import des PV-Campus ergibt dieselbe Energie und Spitze', () => {
    const { r, ctx } = setup({}, [dauer(100, 2030)]);
    const u = r().uebergabe;
    const csv = ctx.SBMath.lastgangCSV(u.jahr, u.werte, u.meta);
    const zeilen = csv.split(/\r?\n/).filter(Boolean);
    assert.ok(zeilen.some(z => /^Datum;Uhrzeit von;Leistung \[kW\]/.test(z)));
    assert.ok(zeilen.length >= 35040 + 2);
    const L = ctx.PVCLastgang;
    const parsed = L.parseCSV(csv);
    const res = L.processRows(parsed.rows || parsed, { jahr: u.jahr });
    assert.ok(res.ok !== false, JSON.stringify(res.fehler || res.hinweise));
    let e = 0, p = 0;
    for (let i = 0; i < res.werte.length; i++) { e += res.werte[i] * 0.25; p = Math.max(p, res.werte[i]); }
    nearRel(e, u.meta.energieKWh, 1e-4, 'Energie');
    near(p, u.meta.peakKW, 0.01, 'Spitze');
});

test('PV-Überlagerung: Bilanzidentitäten und Ausschalter', () => {
    const { r, state } = setup({}, [dauer(100, 2030)], pvAnlage(500));
    const x = r();
    assert.ok(x.pv.ok);
    near(x.pv.kWp, 500, 1e-9);
    [x.pvBilanz.basis, x.pvBilanz.bezug].forEach(b => {
        nearRel(b.eigenverbrauchKWh + b.ueberschussKWh, b.pvKWh, 1e-9, 'EV + Überschuss = PV');
        nearRel(b.eigenverbrauchKWh + b.netzbezugKWh, b.lastKWh, 1e-9, 'EV + Netzbezug = Last');
        assert.ok(b.evQuote > 0 && b.evQuote <= 1);
        assert.ok(b.autarkie > 0 && b.autarkie < 1);
    });
    // Mehr Last → mehr Eigenverbrauch, weniger Überschuss
    assert.ok(x.pvBilanz.bezug.eigenverbrauchKWh >= x.pvBilanz.basis.eigenverbrauchKWh);
    assert.ok(x.pvBilanz.bezug.ueberschussKWh <= x.pvBilanz.basis.ueberschussKWh);
    nearRel(x.pvBilanz.bezug.lastKWh, x.uebergabe.meta.energieKWh, 1e-9);
    state.values.sb_pv_ueberlagern = false;
    assert.ok(!r().pvBilanz);
});

test('Ohne PV-Campus-Zustand: kein PV-Profil, Übergabe trotzdem möglich', () => {
    const { r } = setup({}, [dauer(50, 2030)]);
    const x = r();
    assert.ok(!x.pv.ok);
    assert.ok(x.pv.grund);
    assert.ok(!x.pvBilanz);
    assert.ok(x.uebergabe && x.uebergabe.werte.length === 35040);
});
