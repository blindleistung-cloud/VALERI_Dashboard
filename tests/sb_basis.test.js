'use strict';
/* #51 – Zukünftiger Strombedarf: Basislastgang, Netzanschluss, Netzentgelte mit dem Rechenkern des PV-Campus */
const { loadSB, near, assert } = require('./helpers');

function zustand(SB, values) { const s = SB.createDefaultState(); Object.assign(s.values, values || {}); return s; }

test('Synthetische Basis entspricht dem synthetischen Profil des PV-Campus (Energie, Spitze)', () => {
    const ctx = loadSB();
    const s = zustand(ctx.SB);
    const b = ctx.SBMath.basisProfil(s, { cache: {} });
    assert.ok(b.ok);
    assert.strictEqual(b.werte.length, 35040);
    near(b.stat.energieKWh, 2200000, 1, 'Jahresenergie');
    const syn = ctx.PVCMath.synthLastprofil({ verbrauchKWh: 2200000, peakKW: 690, grundlastKW: 140, typ: 'kaserne', jahr: 2026 });
    near(b.stat.peakKW, Math.max.apply(null, Array.from(syn.werte)), 1e-9, 'Höchstleistung');
});

test('Gemessener Lastgang aus dem PV-Campus wird unverändert übernommen', () => {
    const ctx = loadSB();
    const s = zustand(ctx.SB, { sb_basis_quelle: 'pvc' });
    const werte = new Float64Array(35040).map((_, i) => 300 + 200 * Math.sin(i / 96 * 2 * Math.PI));
    const L = ctx.PVCLastgang;
    const rund = L.decode(L.encode(werte));
    const b = ctx.SBMath.basisProfil(s, { cache: {}, pvc: { lastgang: { id: 'lg-1', jahr: 2025, werte: rund, name: 'rlm.csv' } } });
    assert.strictEqual(b.quelle, 'pvc');
    assert.strictEqual(b.jahr, 2025);
    const k = L.kennzahlen(rund, 2025);
    near(b.stat.energieKWh, k.energieKWh, 1e-6, 'Jahresenergie wie im PV-Campus');
    near(b.stat.peakKW, k.peakKW, 1e-9, 'Höchstleistung wie im PV-Campus');
});

test('Fehlt die gewählte Quelle, wird synthetisch gerechnet – mit Hinweis', () => {
    const ctx = loadSB();
    const b = ctx.SBMath.basisProfil(zustand(ctx.SB, { sb_basis_quelle: 'pvc' }), { cache: {} });
    assert.strictEqual(b.quelle, 'synthetisch');
    assert.ok(b.hinweise.some(h => /PV-Campus/.test(h)));
});

test('Netzgrenze: kleinere von Anschlussleistung und Trafo-Wirkleistung, Ampel', () => {
    const ctx = loadSB();
    const M = ctx.SBMath;
    let g = M.netzgrenze({ lg_anschlussleistung: 1000, sb_trafo_kva: 1000, sb_cosphi: 0.9, sb_ampel_gelb: 90 });
    assert.strictEqual(g.grenzeKW, 900);
    assert.strictEqual(g.massgeblich, 'trafo');
    g = M.netzgrenze({ lg_anschlussleistung: 800, sb_trafo_kva: 0, sb_cosphi: 0.95, sb_ampel_gelb: 90 });
    assert.strictEqual(g.grenzeKW, 800);
    assert.strictEqual(M.ampel(700, g), 'gruen');
    assert.strictEqual(M.ampel(760, g), 'gelb');
    assert.strictEqual(M.ampel(800, g), 'gelb');
    assert.strictEqual(M.ampel(801, g), 'rot');
    assert.strictEqual(M.viertelUeber([799, 801, 900], 800), 2);
});

test('Netzentgelte mit dem Rechenkern des PV-Campus – Referenzfälle aus CLAUDE.md', () => {
    const ctx = loadSB();
    const v = { netz_ap_unter: 5.64, netz_lp_unter: 19.02, netz_ap_ab: 0.82, netz_lp_ab: 139.46, netz_msb: 0,
        ul_stromsteuer: 0, ul_kwkg: 0, ul_offshore: 0, ul_aufschlag_a: 0, ul_aufschlag_b: 0, ul_staffelgrenze: 1e6, ul_ka_sonder: 0 };
    near(ctx.SBMath.netzkosten(2200000, 690, v).netzentgelt.summeEUR, 114267.40, 0.01);
    near(ctx.SBMath.netzkosten(1200000, 690, v).netzentgelt.summeEUR, 80803.80, 0.01);
    near(ctx.SBMath.netzkosten(1200000, 400, v).netzentgelt.summeEUR, 65624.00, 0.01);
});

test('Kalender Niedersachsen: Reformationstag ist Feiertag, bundesweit nicht', () => {
    const ctx = loadSB();
    const ni = ctx.SBMath.kalender(2027, 'ni'), bund = ctx.SBMath.kalender(2027, 'bund');
    const i = ni.findIndex(t => t.iso === '2027-10-31');
    assert.strictEqual(ni[i].typ, 'sonntag');   // 31.10.2027 ist ein Sonntag – Prüfung mit 2028 (Dienstag)
    const ni28 = ctx.SBMath.kalender(2028, 'ni'), b28 = ctx.SBMath.kalender(2028, 'bund');
    const j = ni28.findIndex(t => t.iso === '2028-10-31');
    assert.strictEqual(ni28[j].typ, 'sonntag');
    assert.strictEqual(b28[j].typ, 'werktag');
    assert.strictEqual(ni.length, 365); assert.strictEqual(bund.length, 365);
});

test('computeAll liefert Basis, Netzgrenze und Netzkosten', () => {
    const ctx = loadSB();
    const r = ctx.SBMath.computeAll(zustand(ctx.SB), { cache: {}, zeitreihen: {} });
    assert.ok(r.ok, r.fehler);
    assert.ok(r.basisNetz.summeEUR > 0);
    assert.strictEqual(r.netzgrenze.grenzeKW, 1000);
});
