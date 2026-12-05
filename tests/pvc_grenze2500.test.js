'use strict';
/* #23 – Benutzungsdauer und 2.500-h-Grenze: Zusammenspiel PV, Speicher und Tarif */
const { loadPVC, near, assert } = require('./helpers');

const ctx = loadPVC();
const { PVC, PVCParams: P, PVCMath: M, PVCSpeicher: S, PVCNetz: N } = ctx;
const FOLIE = { unter: { ap: 5.64, lp: 19.02 }, ab: { ap: 0.82, lp: 139.46 }, grenzeH: 2500 };
const U0 = { stromsteuer: 0, kwkg: 0, offshore: 0, aufschlagA: 0, aufschlagB: 0, staffelgrenzeKWh: 1e6, konzession: 0 };

// Folie 31: 1.200.000 kWh, 690 kW Spitze – Stundenprofil mit täglicher 2-h-Spitze
function folienProfil() {
    const n = 8760, l = new Float64Array(n);
    for (let i = 0; i < n; i++) l[i] = (i % 24 === 18 || i % 24 === 19) ? 690 : 0;
    const spitze = 690 * 2 * 365, rest = (1200000 - spitze) / (n - 2 * 365);
    for (let i = 0; i < n; i++) if (!l[i]) l[i] = rest;
    return l;
}
const vDim = (extra) => Object.assign({ sp_wirkungsgrad: 100, sp_soc_min: 0, sp_soc_max: 100, sp_lebensdauer: 15, sp_invest_kwh: 400, sp_invest_kw: 150, sp_betrieb: 1.5 }, extra || {});

test('#23 Referenzwerte Folie 31: 690 kW = 80.803,80 €, 480 kW ≈ 76.800 €, 400 kW = 65.624,00 €', () => {
    near(N.calcGridCharges(1200000, 690, FOLIE).summeEUR, 80803.80, 0.005);
    assert.ok(Math.abs(N.calcGridCharges(1200000, 480, FOLIE).summeEUR - 76800) < 100);
    near(N.calcGridCharges(1200000, 400, FOLIE).summeEUR, 65624.00, 0.005);
    const g = N.grenzwerte(1200000, 690, FOLIE, U0);
    near(g.grenzleistungKW, 480, 1e-9);
    near(g.abstandLeistungKW, 210, 1e-9);
    assert.strictEqual(g.naechsteKWEURa, 19.02);
});

test('#23 Kapazitätsbedarf für eine Grenze: Rechteckspitze, Wirkungsgrad', () => {
    const l = new Float64Array(48).fill(200);
    for (let i = 9; i < 12; i++) l[i] = 400;
    const b = S.bedarfFuerGrenze(l, 1, 260, 1);
    near(b.inhaltKWh, 420, 1e-9); near(b.leistungKW, 140, 1e-9); near(b.energieUeberKWh, 420, 1e-9);
    near(S.bedarfFuerGrenze(l, 1, 260, 0.81).inhaltKWh, 420 / 0.9, 1e-9);
});

test('#23 Dimensionierung über den Knick: bis P* nur 19,02 €/kW·a, darunter 139,46 €/kW·a', () => {
    const l = folienProfil();
    const d = S.peakDimensionierung({ netto: l, schrittH: 1, netzbezugKWh: 1200000, peakKW: 690, v: vDim(), tarif: FOLIE, umlagen: U0 });
    near(d.grenzleistungKW, 480, 1e-9);
    assert.ok(d.anGrenze, 'Rasterpunkt bei P*');
    near(d.anGrenze.nutzenEURa, 80803.80 - N.calcGridCharges(1200000, 480, FOLIE).summeEUR, 1e-6);   // ≈ 4.000 €/a für 210 kW
    assert.ok(d.anGrenze.nutzenEURa > 3900 && d.anGrenze.nutzenEURa < 4100);
    // Steigung unterhalb von P*: 139,46 €/kW·a (Netzbezug unverändert, η = 100 %)
    const unter = d.punkte.filter(q => q.grenzeKW < 480 - 1e-6).sort((a, b) => b.grenzeKW - a.grenzeKW)[0];
    near((unter.nutzenEURa - d.anGrenze.nutzenEURa) / (480 - unter.grenzeKW), 139.46, 1e-6);
    // Mit teurem Speicher lohnt sich nichts, mit billigem lohnt das Unterschreiten von P*
    const teuer = S.peakDimensionierung({ netto: l, schrittH: 1, netzbezugKWh: 1200000, peakKW: 690, v: vDim({ sp_invest_kwh: 2000 }), tarif: FOLIE, umlagen: U0 });
    assert.strictEqual(teuer.empfehlung, 'keins');
    const billig = S.peakDimensionierung({ netto: l, schrittH: 1, netzbezugKWh: 1200000, peakKW: 690, v: vDim({ sp_invest_kwh: 60, sp_invest_kw: 20 }), tarif: FOLIE, umlagen: U0 });
    assert.strictEqual(billig.empfehlung, 'unter_grenze');
    assert.ok(billig.beste.grenzeKW < 480 && billig.beste.nettoEURa > 0);
    assert.ok(billig.grenzkostenUnterPEURkW < 139.46);
});

test('#23 Varianten im Ergebnis: Benutzungsdauer, Tarif, Abstand kW/kWh, Wert der nächsten kW/kWh', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(ctx.PVCPV.createAnlage('freiflaeche', { kWp: 1250 }));
    P.setValue(s, 'sp_aktiv', true);
    P.setValue(s, 'sp_strat_ev', false);                 // nur Peak Shaving: Spitze sinkt, Netzbezug kaum
    P.setValue(s, 'sp_strat_peak', true);
    P.setValue(s, 'sp_peak_modus', 'reduktion_pct');
    P.setValue(s, 'sp_peak_reduktion_pct', 5);
    const r = M.computeAll(s, { cache: {} });
    const vs = r.netz.varianten;
    assert.strictEqual(vs.map(x => x.key).join(','), 'ohne,pv,speicher');
    for (const x of vs) {
        const g = x.grenzwerte;
        for (const k of ['benutzungsdauerH', 'stufe', 'abstandLeistungKW', 'eigenverbrauchBisGrenzeKWh', 'naechsteKWEURa', 'naechsteKWhCt']) assert.ok(g[k] !== undefined, k);
        near(g.benutzungsdauerH, x.netzbezugKWh / x.hoechstleistungKW, 1e-9);
        near(g.abstandLeistungKW, x.hoechstleistungKW - x.netzbezugKWh / 2500, 1e-9);
    }
    // PV senkt den Netzbezug → P* sinkt; Peak Shaving senkt die Spitze → h steigt gegenüber nur PV
    assert.ok(vs[1].grenzwerte.grenzleistungKW < vs[0].grenzwerte.grenzleistungKW);
    assert.ok(vs[2].grenzwerte.benutzungsdauerH > vs[1].grenzwerte.benutzungsdauerH);
    // PV-Varianten: mehr PV verschiebt P* nach unten
    const pv = r.speicher.variantenPV;
    assert.strictEqual(pv.length, 5);
    for (let i = 1; i < pv.length; i++) assert.ok(pv[i].grenzwerte.grenzleistungKW <= pv[i - 1].grenzwerte.grenzleistungKW + 1e-9);
    assert.ok(r.speicher.dimensionierung && r.speicher.dimensionierung.beste);
});

test('#23 Ausfallrisiko: Erwartungswert und Worst Case des Peak Shavings', () => {
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    P.setValue(s, 'sp_strat_ev', false);
    P.setValue(s, 'sp_strat_peak', true);
    P.setValue(s, 'sp_peak_ausfall', 20);
    const sp = M.computeAll(s, { cache: {} }).speicher;
    const rk = sp.peakRisiko;
    near(rk.erwartungEUR, 0.8 * rk.vorteilPeakEUR, 1e-9);
    assert.strictEqual(rk.worstCaseEUR, 0);
    near(rk.speicherVorteilWorstEUR, sp.speicherVorteilEUR - rk.vorteilPeakEUR, 1e-9);
    assert.ok(P.BY_ID.sp_peak_ausfall.category === 'annahme' && P.BY_ID.sp_peak_ausfall.source);
});
