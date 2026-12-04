'use strict';
/* #5 – Liegenschaftsdaten, Kennzahlen und synthetisches Lastprofil */
const { loadScripts, near, nearRel, assert } = require('./helpers');

const ctx = loadScripts(['valeri_core.js', 'pv_campus_params.js', 'pv_campus_math.js', 'pv_campus.js']);
const M = ctx.PVCMath, P = ctx.PVCParams, PVC = ctx.PVC;

test('Kennzahlen Folienfall 2.200.000 kWh / 690 kW', () => {
    const k = M.liegenschaftKennzahlen(2200000, 690, 140);
    near(k.benutzungsdauerH, 3188.4058, 1e-3, 'h');
    assert.strictEqual(k.tarif, 'ab');
    near(k.grenzleistungKW, 880, 1e-9, 'P*');
    near(k.abstandEnergieKWh, 475000, 1e-6, 'kWh bis zur Grenze');
    near(k.netzbezugAnGrenzeKWh, 1725000, 1e-6);
    near(k.lastfaktor, 2200000 / 8760 / 690, 1e-12);
    near(k.spreadKW, 550, 1e-12);
});

test('Kennzahlen Folienfall mit PV 1.200.000 kWh / 690 kW: unter der Grenze', () => {
    const k = M.liegenschaftKennzahlen(1200000, 690, 140);
    near(k.benutzungsdauerH, 1739.13, 0.01);
    assert.strictEqual(k.tarif, 'unter');
    near(k.grenzleistungKW, 480, 1e-9);
});

test('Kalender: 365 Tage, Ostern und bundesweite Feiertage', () => {
    assert.deepStrictEqual(Array.from(M.ostersonntag(2026)), [4, 5]);
    assert.deepStrictEqual(Array.from(M.ostersonntag(2027)), [3, 28]);
    assert.deepStrictEqual(Array.from(M.ostersonntag(2028)), [4, 16]);
    const f = M.feiertage(2026);
    for (const d of ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14', '2026-05-25', '2026-10-03', '2026-12-25', '2026-12-26']) assert.ok(f[d], d);
    const k = M.kalender(2028);
    assert.strictEqual(k.length, 365, 'Schaltjahr ohne 29.02.');
    assert.ok(!k.some(t => t.iso === '2028-02-29'));
    const k26 = M.kalender(2026);
    assert.strictEqual(k26[0].typ, 'sonntag', 'Neujahr');
    assert.strictEqual(k26[2].typ, 'samstag', '03.01.2026 ist Samstag');
    assert.strictEqual(k26[4].typ, 'werktag', '05.01.2026 ist Montag');
});

test('Synthetisches Profil trifft Jahresverbrauch exakt, Peak und Grundlast auf ±1 %', () => {
    const faelle = [[2200000, 690, 140], [1200000, 480, 60], [500000, 300, 20], [5000000, 900, 400], [800000, 250, 30]];
    for (const typ of ['kaserne', 'verwaltung', 'werkstatt']) {
        for (const [E, Pk, B] of faelle) {
            const r = M.synthLastprofil({ verbrauchKWh: E, peakKW: Pk, grundlastKW: B, typ, jahr: 2026 });
            assert.ok(r.ok, typ + ' ' + E + ': ' + r.hinweise.join(';'));
            assert.strictEqual(r.werte.length, 8760);
            const s = M.lastStatistik(r.werte, 1);
            near(s.energieKWh, E, 1e-3, `Energie ${typ} ${E}`);
            nearRel(s.peakKW, Pk, 0.01, `Peak ${typ} ${E}`);
            nearRel(s.minKW, B, 0.01, `Grundlast ${typ} ${E}`);
        }
    }
});

test('Profiltypen unterscheiden Werktag und Wochenende, Winter > Sommer', () => {
    const r = M.synthLastprofil({ verbrauchKWh: 2200000, peakKW: 690, grundlastKW: 140, typ: 'verwaltung', jahr: 2026 });
    const tag = (d) => r.werte.slice(d * 24, d * 24 + 24).reduce((a, b) => a + b, 0);
    // 05.01.2026 Montag vs. 10.01.2026 Samstag
    assert.ok(tag(4) > 1.5 * tag(9), 'Werktag deutlich über Samstag');
    // Mittwoch im Januar vs. Mittwoch im Juli
    assert.ok(tag(6) > tag(188), 'Winterwerktag über Sommerwerktag');
});

test('Unplausible Eingaben liefern Hinweise statt Unsinn', () => {
    assert.ok(!M.synthLastprofil({ verbrauchKWh: 1000000, peakKW: 690, grundlastKW: 200, typ: 'kaserne' }).ok, 'E < B·8760');
    assert.ok(!M.synthLastprofil({ verbrauchKWh: 2200000, peakKW: 200, grundlastKW: 100, typ: 'kaserne' }).ok, 'E > P·8760');
    assert.ok(!M.synthLastprofil({ verbrauchKWh: 2200000, peakKW: 690, grundlastKW: 700, typ: 'kaserne' }).ok, 'B ≥ P');
});

test('computeAll liefert Kennzahlen und Profil aus dem Zustand', () => {
    const s = PVC.createDefaultState();
    const r = M.computeAll(s, { cache: {} });
    near(r.liegenschaft.benutzungsdauerH, 2200000 / 690, 1e-9);
    assert.ok(r.lastprofil.ok);
    near(r.lastprofilStat.energieKWh, 2200000, 1e-3);
    P.setValue(s, 'lg_verbrauch', 1200000);
    const r1 = M.computeAll(s, { cache: {} });
    assert.ok(!r1.lastprofil.ok, 'Grundlast 140 kW × 8.760 h > 1,2 GWh wird erkannt');
    assert.ok(r1.lastprofil.hinweise.length > 0);
    P.setValue(s, 'lg_grundlast', 60);
    const r2 = M.computeAll(s, { cache: {} });
    near(r2.lastprofilStat.energieKWh, 1200000, 1e-3);
});

test('Liegenschaft: Spannungsebene fest Mittelspannung, Einspeisegrenze folgt Anschlussleistung', () => {
    const s = PVC.createDefaultState();
    assert.strictEqual(P.getValue(s, 'lg_spannungsebene'), 'Mittelspannung');
    assert.strictEqual(P.setValue(s, 'lg_spannungsebene', 'Niederspannung').ok, false);
    assert.strictEqual(P.getValue(s, 'lg_einspeisegrenze'), 1000);
    P.setValue(s, 'lg_anschlussleistung', 800);
    assert.strictEqual(P.getValue(s, 'lg_einspeisegrenze'), 800);
    P.setValue(s, 'lg_einspeisegrenze', 500);
    assert.strictEqual(P.getValue(s, 'lg_einspeisegrenze'), 500);
});
