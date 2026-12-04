'use strict';
/* #13 – Energiebilanz Last × Erzeugung (Eigenverbrauch, Einspeisung, Abregelung, Netzspitze) */
const { loadPVC, near, assert } = require('./helpers');

const ctx = loadPVC();
const { PVC, PVCParams: P, PVCMath: M, PVCPV: A } = ctx;

/** Einfache Testreihen: konstante Last, PV als Rechteck mittags. */
function pvMittag(kw) {
    const pv = new Float64Array(8760);
    for (let i = 0; i < 8760; i++) { const h = i % 24; if (h >= 10 && h < 14) pv[i] = kw; }
    return pv;
}

test('Energieerhaltung: Erzeugung = Eigenverbrauch + Einspeisung + Abregelung (±0,1 %)', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(A.createAnlage('freiflaeche', { kWp: 1500 }));
    P.setValue(s, 'lg_einspeisegrenze', 300);
    const r = M.computeAll(s, { cache: {} });
    const b = r.bilanz;
    assert.ok(b.abregelungKWh > 0 && b.einspeisungKWh > 0);
    assert.ok(Math.abs(b.erzeugungKWh - b.eigenverbrauchKWh - b.einspeisungKWh - b.abregelungKWh) <= 0.001 * b.erzeugungKWh);
    assert.ok(b.bilanzfehler < 1e-9);
    // Lastseite: Verbrauch = Eigenverbrauch + Netzbezug
    near(b.verbrauchKWh, b.eigenverbrauchKWh + b.netzbezugKWh, 1e-6 * b.verbrauchKWh);
    near(b.erzeugungKWh, r.erzeugung.ertragKWh, 1e-6 * b.erzeugungKWh);
    // Monatswerte summieren sich zum Jahr
    const sm = k => b.monate.reduce((a, m) => a + m[k], 0);
    for (const k of ['verbrauch', 'erzeugung', 'eigenverbrauch', 'einspeisung', 'abregelung', 'netzbezug']) near(sm(k), b[k + 'KWh'], 1e-6 * Math.max(1, b[k + 'KWh']));
});

test('Zeitschritt: Eigenverbrauch = min(Last, PV), Einspeisegrenze, Abregelung', () => {
    const last = new Float64Array(8760).fill(100);
    const b = M.energiebilanz(last, 1, pvMittag(250), 120);
    near(b.erzeugungKWh, 365 * 4 * 250, 1e-6);
    near(b.eigenverbrauchKWh, 365 * 4 * 100, 1e-6);
    near(b.einspeisungKWh, 365 * 4 * 120, 1e-6);
    near(b.abregelungKWh, 365 * 4 * 30, 1e-6);
    near(b.netzbezugKWh, 8760 * 100 - 365 * 4 * 100, 1e-6);
    near(b.eigenverbrauchsquote, 0.4, 1e-12);
    near(b.autarkiegrad, 4 / 24, 1e-12);
    // ohne Grenze keine Abregelung
    assert.strictEqual(M.energiebilanz(last, 1, pvMittag(250), Infinity).abregelungKWh, 0);
});

test('¼-h-Lastgang: PV-Stundenwert gilt für alle vier Viertelstunden', () => {
    const last = new Float64Array(35040);
    for (let i = 0; i < last.length; i++) last[i] = (i % 4 === 0) ? 200 : 50;    // Spitzen in der ersten ¼ h
    const b = M.energiebilanz(last, 0.25, pvMittag(100), Infinity);
    assert.strictEqual(b.schritte, 35040);
    // je Mittagsstunde: EV = 0,25·(100 + 3·50) = 62,5 kWh, Einspeisung = 0,25·3·50 = 37,5 kWh
    near(b.eigenverbrauchKWh, 365 * 4 * 62.5, 1e-6);
    near(b.einspeisungKWh, 365 * 4 * 37.5, 1e-6);
    near(b.verbrauchKWh, 365 * 24 * (200 + 150) / 4, 1e-6);
});

test('Jahresspitze am Winterabend: PV senkt sie nicht', () => {
    const last = new Float64Array(8760).fill(300);
    last[10 * 24 + 18] = 700;                // 11. Januar, 18 Uhr – dunkel
    const b = M.energiebilanz(last, 1, pvMittag(200), Infinity);
    near(b.spitzeVorherKW, 700, 0);
    near(b.spitzeNachherKW, 700, 0);
    assert.strictEqual(b.spitzeNachherIndex, 10 * 24 + 18);
    near(b.pvBeiSpitzeVorherKW, 0, 0);
    // Spitze mittags: PV senkt sie
    last[10 * 24 + 18] = 300; last[10 * 24 + 12] = 700;
    const b2 = M.energiebilanz(last, 1, pvMittag(200), Infinity);
    near(b2.spitzeNachherKW, 500, 1e-9);
});

test('Einspeisebegrenzung in % der installierten Leistung (zusätzlich zur kW-Grenze)', () => {
    const v = { lg_einspeisegrenze: 1000, erz_einspeise_modus: 'prozent', erz_einspeise_prozent: 60 };
    near(M.einspeisegrenzeKW(v, 500), 300, 1e-9);
    near(M.einspeisegrenzeKW(v, 2000), 1000, 1e-9);
    near(M.einspeisegrenzeKW(Object.assign({}, v, { erz_einspeise_modus: 'anschluss' }), 500), 1000, 1e-9);
    const s = PVC.createDefaultState();
    P.setValue(s, 'erz_einspeise_modus', 'prozent');
    P.setValue(s, 'erz_einspeise_prozent', 10);
    const r = M.computeAll(s, { cache: {} });
    near(r.bilanz.grenzeKW, 25, 1e-9);
    assert.ok(r.bilanz.hoechsteEinspeisungKW <= 25 + 1e-9);
    assert.ok(P.isRelevant(s, 'erz_einspeise_prozent'));
    assert.ok(!P.isRelevant(PVC.createDefaultState(), 'erz_einspeise_prozent'));
});

test('Übergabe an die Netzkosten (#10): neuer Netzbezug, neue Spitze, Benutzungsdauer, Vergleich', () => {
    const s = PVC.createDefaultState();
    const r = M.computeAll(s, { cache: {} });
    const b = r.bilanz, lg = r.liegenschaft;
    near(b.mit.netzbezugKWh, lg.verbrauchKWh - b.eigenverbrauchKWh, 1e-6);
    assert.ok(b.mit.hoechstleistungKW <= lg.peakKW + 1e-9);
    near(b.mit.benutzungsdauerH, b.mit.netzbezugKWh / b.mit.hoechstleistungKW, 1e-9);
    const v = r.netz.vergleich;
    near(v.mit.netzentgelt.netzbezugKWh, b.mit.netzbezugKWh, 1e-6);
    near(v.ohne.summeEUR - v.mit.summeEUR, v.vorteilEUR, 1e-6);
    assert.ok(v.vorteilEUR > 0);
    // große Anlage: Benutzungsdauer fällt unter 2.500 h → Tarifwechsel
    s.anlagen.push(A.createAnlage('freiflaeche', { kWp: 1000 }));
    const r2 = M.computeAll(s, { cache: {} });
    assert.ok(r2.bilanz.mit.benutzungsdauerH < 2500);
    assert.ok(r2.netz.vergleich.tarifwechsel);
});

test('Degradation: Neusimulation in Stützjahren, Interpolation dazwischen', () => {
    const s = PVC.createDefaultState();
    const b = M.computeAll(s, { cache: {} }).bilanz;
    assert.deepStrictEqual(Array.from(b.verlauf.map(j => j.jahr)), Array.from(M.STUETZJAHRE));
    near(b.verlauf[1].erzeugungKWh, b.verlauf[0].erzeugungKWh * Math.pow(0.996, 9), 1e-6 * b.verlauf[0].erzeugungKWh);
    for (let i = 1; i < b.verlauf.length; i++) assert.ok(b.verlauf[i].eigenverbrauchKWh <= b.verlauf[i - 1].eigenverbrauchKWh + 1e-6);
    const j5 = M.bilanzImJahr(b.verlauf, 5);
    near(j5.erzeugungKWh, b.verlauf[0].erzeugungKWh + 4 / 9 * (b.verlauf[1].erzeugungKWh - b.verlauf[0].erzeugungKWh), 1e-6);
    near(M.bilanzImJahr(b.verlauf, 1).erzeugungKWh, b.verlauf[0].erzeugungKWh, 0);
    assert.ok(M.bilanzImJahr(b.verlauf, 35).erzeugungKWh < b.verlauf[3].erzeugungKWh);
});

test('Beitrag je Teilanlage (inkrementell) und Hilfsfunktionen für Diagramme', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(A.createAnlage('flachdach_ow', { kWp: 400 }));
    const r = M.computeAll(s, { cache: {} });
    const bt = r.bilanz.beitraege;
    assert.strictEqual(bt.length, 2);
    for (const x of bt) {
        assert.ok(x.eigenverbrauchKWh > 0 && x.eigenverbrauchKWh <= x.erzeugungKWh + 1e-6);
        near(x.eigenverbrauchKWh + x.einspeisungKWh + x.abregelungKWh, x.erzeugungKWh, 1e-6 * x.erzeugungKWh);
    }
    // Inkrementell ist die Summe der Eigenverbrauchsbeiträge höchstens der Gesamtwert
    assert.ok(bt[0].eigenverbrauchKWh + bt[1].eigenverbrauchKWh <= r.bilanz.eigenverbrauchKWh + 1e-6);
    const dl = M.dauerlinie(r.bilanz.netzbezugReihe, 1, 100);
    assert.strictEqual(dl.length, 100);
    near(dl[0].kw, r.bilanz.spitzeNachherKW, 1e-9);
    for (let i = 1; i < dl.length; i++) assert.ok(dl[i].kw <= dl[i - 1].kw);
    const tag = M.mittlererTag(new Float64Array(35040).fill(4), 0.25, () => true);
    assert.strictEqual(tag.length, 24); near(tag[5], 4, 1e-12);
});

test('Ohne aktive Teilanlage keine Bilanz, Rechenzeit ¼-h-Jahr mit 5 Teilanlagen < 1 s', () => {
    const s = PVC.createDefaultState();
    s.anlagen[0].aktiv = false;
    assert.strictEqual(M.computeAll(s, { cache: {} }).bilanz, undefined);
    const s2 = PVC.createDefaultState();
    for (const t of ['flachdach_ow', 'fassade', 'carport', 'freiflaeche']) s2.anlagen.push(A.createAnlage(t, { kWp: 150 }));
    P.setValue(s2, 'lg_lastquelle', 'lastgang');
    const werte = new Float64Array(35040).fill(250);
    const t0 = Date.now();
    const r = M.computeAll(s2, { cache: {}, lastgang: { id: 't', jahr: 2025, werte } });
    assert.strictEqual(r.bilanz.schrittH, 0.25);
    assert.ok(Date.now() - t0 < 1000, 'Rechenzeit ' + (Date.now() - t0) + ' ms');
});
