'use strict';
/* #14 – Batteriespeicher: Grundmodell, Ladezustand, Energiebilanz, Strategie-Priorität */
const { loadPVC, near, assert } = require('./helpers');

const ctx = loadPVC();
const { PVC, PVCParams: P, PVCMath: M, PVCSpeicher: S } = ctx;

function pvMittag(kw) {
    const pv = new Float64Array(8760);
    for (let i = 0; i < 8760; i++) { const h = i % 24; if (h >= 10 && h < 14) pv[i] = kw; }
    return pv;
}
const CFG = { K: 200, Pl: 100, Pe: 100, eta: 0.81, socMin: 0, socMax: 1, ev: { prognose: false }, reserve: null, peak: null };
const lastKonst = kw => new Float64Array(8760).fill(kw);

test('Parameter Tab 4: Kategorien, Quelle, Stand; Speicher standardmäßig aus', () => {
    const ids = P.PARAMS.filter(p => /^sp_/.test(p.id));
    assert.ok(ids.length >= 15);
    for (const p of ids) assert.ok(p.source && p.asOf && P.CATEGORIES[p.category], p.id);
    const s = PVC.createDefaultState();
    assert.strictEqual(P.getValue(s, 'sp_aktiv'), false);
    assert.strictEqual(M.computeAll(s, { cache: {} }).speicher, undefined);
    assert.ok(!P.isRelevant(s, 'sp_kapazitaet'));
    P.setValue(s, 'sp_aktiv', true);
    assert.ok(P.isRelevant(s, 'sp_kapazitaet'));
});

test('Eigenverbrauch, Rechteckfall: tägliche Ladung 222,2 kWh aus PV, Entladung 180 kWh (η = 81 %)', () => {
    const r = S.simuliere({ last: lastKonst(100), schrittH: 1, pv: pvMittag(250), grenzeKW: Infinity }, CFG);
    near(r.ladungPVKWh, 365 * 200 / 0.9, 1e-6 * 365 * 222);
    near(r.entladungKWh, 365 * 200 * 0.9, 1e-6 * 365 * 180);
    near(r.vollzyklen, 365 * 0.9, 1e-6 * 365);
    near(r.verlusteKWh, r.ladungPVKWh - r.entladungKWh, 1e-6);
    near(r.startE, r.endeE, 1e-9);                     // periodischer Jahresanfang
    assert.ok(r.bilanzfehler < 1e-12);
    const ohne = M.energiebilanz(lastKonst(100), 1, pvMittag(250), Infinity);
    near(r.eigenverbrauchKWh - ohne.eigenverbrauchKWh, r.ladungPVKWh, 1e-6);
    near(ohne.netzbezugKWh - r.netzbezugKWh, r.entladungKWh, 1e-6);
});

test('Ladezustand bleibt immer in den Grenzen, Bilanz inkl. Verlusten schließt (¼ h, reale Profile)', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(ctx.PVCPV.createAnlage('freiflaeche', { kWp: 900 }));
    P.setValue(s, 'sp_aktiv', true);
    P.setValue(s, 'sp_soc_min', 10); P.setValue(s, 'sp_soc_max', 90);
    P.setValue(s, 'lg_lastquelle', 'lastgang');
    const werte = new Float64Array(35040);
    for (let i = 0; i < werte.length; i++) werte[i] = 250 + 200 * Math.max(0, Math.sin((i % 96) / 96 * 2 * Math.PI - 1));
    const r = M.computeAll(s, { cache: {}, lastgang: { id: 'x', jahr: 2025, werte } });
    const x = r.speicher.sim;
    assert.strictEqual(x.schritte, 35040);
    let lo = 1, hi = 0;
    for (const v of x.socReihe) { if (v < lo) lo = v; if (v > hi) hi = v; }
    assert.ok(lo >= 0.1 - 1e-6 && hi <= 0.9 + 1e-6, 'SoC ' + lo + '…' + hi);
    assert.ok(x.bilanzfehler < 1e-9, 'Bilanzfehler ' + x.bilanzfehler);
    near(x.erzeugungKWh + x.netzbezugKWh, x.verbrauchKWh + x.einspeisungKWh + x.abregelungKWh + x.verlusteKWh + (x.endeE - x.startE), 1e-6 * x.verbrauchKWh);
    assert.ok(x.eigenverbrauchsquote >= r.speicher.nurPV.sim.eigenverbrauchsquote - 1e-12);
});

test('Ohne Strategie bleibt der Speicher ungenutzt; Ergebnis wie ohne Speicher', () => {
    const c = Object.assign({}, CFG, { ev: null });
    const r = S.simuliere({ last: lastKonst(100), schrittH: 1, pv: pvMittag(250), grenzeKW: Infinity }, c);
    near(r.entladungKWh, 0, 1e-9);
    const ohne = M.energiebilanz(lastKonst(100), 1, pvMittag(250), Infinity);
    near(r.netzbezugKWh, ohne.netzbezugKWh, 1e-6);
    near(r.einspeisungKWh, ohne.einspeisungKWh, 1e-6);
});

test('Lade- und Entladeleistung begrenzen; Einspeisegrenze und Abregelung mit Speicher', () => {
    const c = Object.assign({}, CFG, { K: 10000, Pl: 50, Pe: 30 });
    const r = S.simuliere({ last: lastKonst(100), schrittH: 1, pv: pvMittag(250), grenzeKW: 60 }, c, { reihen: true });
    for (let i = 0; i < 8760; i++) { assert.ok(r.ladungReihe[i] <= 50 + 1e-9); assert.ok(r.entladungReihe[i] <= 30 + 1e-9); }
    // Überschuss 150 kW: 50 kW laden, 60 kW einspeisen, 40 kW abregeln
    near(r.abregelungKWh, 365 * 4 * 40, 1e-6);
});

test('Alterung: kalendarisch + zyklisch, Ersatz nach der Lebensdauer; Kosten', () => {
    const v = { sp_kapazitaet: 1000, sp_lebensdauer: 15, sp_alterung_kal: 1, sp_alterung_zyk: 0.5, sp_invest_kwh: 400, sp_invest_kw: 150,
        sp_ladeleistung: 300, sp_entladeleistung: 500, sp_betrieb: 1.5, sp_ersatz: 60 };
    near(S.kapazitaetImJahr(v, 1, 200), 1000, 0);
    near(S.kapazitaetImJahr(v, 11, 200), 1000 * (1 - 10 * (0.01 + 2 * 0.005)), 1e-9);
    near(S.kapazitaetImJahr(v, 16, 200), 1000, 0);          // ersetzt
    const k = S.kosten(v);
    near(k.investEUR, 1000 * 400 + 500 * 150, 0);
    near(k.betriebEURa, k.investEUR * 0.015, 1e-9);
    near(k.ersatzEUR, k.investEUR * 0.6, 1e-9);
});

test('Rechenkern: Vergleich ohne/nur PV/PV+Speicher, Beitrag je Strategie, Stützjahre', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(ctx.PVCPV.createAnlage('freiflaeche', { kWp: 1000 }));
    P.setValue(s, 'sp_aktiv', true);
    const r = M.computeAll(s, { cache: {} });
    const sp = r.speicher;
    assert.ok(sp.sim.entladungKWh > 0);
    assert.ok(sp.mit.netzbezugKWh < sp.nurPV.mit.netzbezugKWh);
    near(sp.nurPV.mit.netzbezugKWh, r.bilanz.mit.netzbezugKWh, 1e-6);
    near(sp.speicherVorteilEUR, sp.vergleich.vorteilEUR - sp.nurPV.vergleich.vorteilEUR, 1e-9);
    near(sp.beitraege.reduce((a, b) => a + b.vorteilEUR, 0), sp.speicherVorteilEUR, 1e-6);
    assert.deepStrictEqual(Array.from(sp.verlauf.map(j => j.jahr)), Array.from(M.STUETZJAHRE));
    assert.ok(sp.verlauf[1].kapazitaetKWh < sp.verlauf[0].kapazitaetKWh);
    assert.ok(sp.verlauf[2].kapazitaetKWh > sp.verlauf[1].kapazitaetKWh, 'nach 15 Jahren ersetzt');
    // Speicher ohne PV: Simulation läuft, nichts zu laden
    s.anlagen[0].aktiv = false; s.anlagen[1].aktiv = false;
    const r2 = M.computeAll(s, { cache: {} });
    near(r2.speicher.sim.entladungKWh, 0, 1e-9);
});

/* ---------- #15 Eigenverbrauchsoptimierung ---------- */

function pvGlocke(peak) {
    const pv = new Float64Array(8760);
    for (let i = 0; i < 8760; i++) { const h = i % 24; if (h >= 6 && h < 18) pv[i] = peak * Math.sin((h + 0.5 - 6) / 12 * Math.PI); }
    return pv;
}

test('#15 Eigenverbrauchsquote mit Speicher nie unter dem Wert ohne Speicher', () => {
    for (const [K, kWp] of [[100, 300], [500, 800], [2000, 1500]]) {
        const c = Object.assign({}, CFG, { K, Pl: K / 2, Pe: K / 2, eta: 0.9 });
        const d = { last: lastKonst(120), schrittH: 1, pv: pvGlocke(kWp), grenzeKW: 200 };
        const mit = S.simuliere(d, c), mitP = S.simuliere(d, Object.assign({}, c, { ev: { prognose: true } }));
        const ohne = M.energiebilanz(d.last, 1, d.pv, 200);
        assert.ok(mit.eigenverbrauchsquote >= ohne.eigenverbrauchsquote - 1e-12);
        assert.ok(mitP.eigenverbrauchsquote >= ohne.eigenverbrauchsquote - 1e-12);
        assert.ok(mitP.bilanzfehler < 1e-9);
    }
});

test('#15 Prognosebasiertes Laden: Speicher füllt sich zur Mittagsspitze, weniger Abregelung', () => {
    const c = Object.assign({}, CFG, { K: 600, Pl: 300, Pe: 300, eta: 0.9 });
    const d = { last: lastKonst(80), schrittH: 1, pv: pvGlocke(450), grenzeKW: 250 };
    const basis = S.simuliere(d, c, { reihen: true });
    const prog = S.simuliere(d, Object.assign({}, c, { ev: { prognose: true } }), { reihen: true });
    assert.ok(basis.abregelungKWh > 0);
    assert.ok(prog.abregelungKWh < 0.5 * basis.abregelungKWh, prog.abregelungKWh + ' vs. ' + basis.abregelungKWh);
    assert.ok(prog.eigenverbrauchKWh >= basis.eigenverbrauchKWh - 1e-6);
    // um 10 Uhr ist der Speicher mit Prognose leerer als ohne (Tag 180)
    const i = 180 * 24 + 10;
    assert.ok(prog.socReihe[i] < basis.socReihe[i]);
    // Tagesschwelle: genau der freie Platz wird geladen
    assert.ok(S.tagesSchwelle({ d, cfg: c, dt: 1, spH: 1, spD: 24, tag: 0, i: 7, Emax: 600, E: 600, ec: Math.sqrt(0.9) }) > 0);
});

test('#15 Kennzahlen: zusätzlicher Eigenverbrauch, Wert je kWh, Speicher-Gestehungskosten, Hinweis', () => {
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    const r = M.computeAll(s, { cache: {} });     // 250 kWp Beispiel, 2,2 GWh: kaum Überschuss
    const k = r.speicher.kennzahlen;
    near(k.zusatzEigenverbrauchKWh, r.speicher.sim.eigenverbrauchKWh - r.bilanz.eigenverbrauchKWh, 1e-6);
    const x = r.speicher.sim, ko = r.speicher.kosten;
    if (x.entladungKWh > 0) near(k.gestehungskostenCt, (ko.investEUR / ko.lebensdauerA + ko.betriebEURa) / x.entladungKWh * 100, 1e-9);
    assert.ok(k.hinweise.some(h => /Hohe Tageslast/.test(h)), 'Hinweis bei hoher Tageslast');
});
