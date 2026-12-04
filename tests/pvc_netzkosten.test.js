'use strict';
/* #10 – Rechenkern Netzentgelte, Umlagen und Steuern (Referenzwerte aus CLAUDE.md, Folie 30/31) */
const { loadPVC, near, assert } = require('./helpers');

const ctx = loadPVC();
const N = ctx.PVCNetz;
const FOLIE = { unter: { ap: 5.64, lp: 19.02 }, ab: { ap: 0.82, lp: 139.46 }, grenzeH: 2500 };
const U2026 = { stromsteuer: 2.05, kwkg: 0.446, offshore: 0.941, aufschlagA: 1.559, aufschlagB: 0.050, staffelgrenzeKWh: 1e6, konzession: 0.11 };

test('Referenz: 2.200.000 kWh / 690 kW → 114.267,40 € (3.188 h, Tarif ab 2.500 h)', () => {
    const r = N.calcGridCharges(2200000, 690, FOLIE);
    near(r.summeEUR, 114267.40, 0.005);
    assert.strictEqual(Math.round(r.benutzungsdauerH), 3188);
    assert.strictEqual(r.stufe, 'ab');
    near(r.arbeitEUR, 18040, 1e-6);
    near(r.leistungEUR, 96227.40, 1e-6);
});

test('Referenz: 1.200.000 kWh / 690 kW → 80.803,80 € (1.739 h, Tarif unter 2.500 h)', () => {
    const r = N.calcGridCharges(1200000, 690, FOLIE);
    near(r.summeEUR, 80803.80, 0.005);
    assert.strictEqual(Math.round(r.benutzungsdauerH), 1739);
    assert.strictEqual(r.stufe, 'unter');
    near(r.arbeitEUR, 67680, 1e-6);
    near(r.leistungEUR, 13123.80, 1e-6);
});

test('Referenz: 1.200.000 kWh / 480 kW ≈ 76.800 € (genau an der Grenze), / 400 kW = 65.624,00 €', () => {
    const g = N.calcGridCharges(1200000, 480, FOLIE);
    assert.strictEqual(g.benutzungsdauerH, 2500);
    assert.strictEqual(g.stufe, 'ab', 'h ≥ 2.500 → Tarif ab');
    assert.ok(Math.abs(g.summeEUR - 76800) < 100, g.summeEUR);
    // beide Tarife kosten an der Grenze fast gleich viel – Knick, kein Sprung
    const unter = 1200000 * 5.64 / 100 + 480 * 19.02;
    assert.ok(Math.abs(unter - g.summeEUR) / g.summeEUR < 0.001, 'kein Sprung an der Grenze');
    near(N.calcGridCharges(1200000, 400, FOLIE).summeEUR, 65624.00, 0.005);
});

test('Kostenkurve über der Spitze ist stetig (Knick bei P*), Steigung wechselt von 19,02 auf 139,46 €/kW', () => {
    const kurve = N.kostenkurve(1200000, FOLIE, 300, 700, 400);
    for (let i = 1; i < kurve.length; i++) {
        const sprung = Math.abs(kurve[i].eur - kurve[i - 1].eur);
        assert.ok(sprung < 139.46 * (kurve[i].kw - kurve[i - 1].kw) + 50, 'kein Sprung bei ' + kurve[i].kw.toFixed(1) + ' kW');
    }
    const d = (a, b) => (N.calcGridCharges(1200000, b, FOLIE).summeEUR - N.calcGridCharges(1200000, a, FOLIE).summeEUR) / (b - a);
    near(d(600, 650), 19.02, 1e-9);
    near(d(400, 450), 139.46, 1e-9);
    // Folie 31: die ersten 210 kW Peak Shaving (690 → 480 kW) bringen nur rund 4.000 €/a
    const ersteStufe = N.calcGridCharges(1200000, 690, FOLIE).summeEUR - N.calcGridCharges(1200000, 480, FOLIE).summeEUR;
    assert.ok(ersteStufe > 3500 && ersteStufe < 4500, ersteStufe);
});

test('Umlagen-Staffel: Kategorie A bis 1 GWh, B darüber', () => {
    const r = N.calcUmlagen(2200000, U2026);
    near(r.mengeA, 1e6, 0); near(r.mengeB, 1.2e6, 0);
    near(r.positionen.aufschlagA, 15590, 1e-6);
    near(r.positionen.aufschlagB, 600, 1e-6);
    near(r.positionen.stromsteuer, 45100, 1e-6);
    near(r.positionen.kwkg, 9812, 1e-6);
    near(r.positionen.offshore, 20702, 1e-6);
    near(r.positionen.konzession, 2420, 1e-6);
    near(r.summeEUR, 15590 + 600 + 45100 + 9812 + 20702 + 2420, 1e-6);
    const klein = N.calcUmlagen(800000, U2026);
    near(klein.positionen.aufschlagA, 12472, 1e-6);
    assert.strictEqual(klein.positionen.aufschlagB, 0);
});

test('Eingesparte kWh werden zum Grenzsatz bewertet, nicht zum Durchschnitt', () => {
    // Über 1 GWh: nächste kWh spart nur Kategorie B (0,050 ct), nicht A
    const oben = N.umlagenGrenzsatz(2200000, U2026);
    near(oben, 2.05 + 0.446 + 0.941 + 0.11 + 0.050, 1e-12);
    const unten = N.umlagenGrenzsatz(800000, U2026);
    near(unten, 2.05 + 0.446 + 0.941 + 0.11 + 1.559, 1e-12);
    // Vergleich 2,2 GWh → 1,2 GWh: Aufschlag-Vorteil komplett zum B-Satz
    const v = N.vergleich({ netzbezugKWh: 2200000, hoechstleistungKW: 690 }, { netzbezugKWh: 1200000, hoechstleistungKW: 690 }, FOLIE, U2026, 600);
    const zeile = k => v.zeilen.find(z => z.key === k);
    near(zeile('aufschlagA').vorteilEUR, 0, 1e-9);
    near(zeile('aufschlagB').vorteilEUR, 1e6 * 0.050 / 100, 1e-9);
    // 2,2 GWh → 0,8 GWh: oberhalb der Grenze B, darunter A
    const v2 = N.vergleich({ netzbezugKWh: 2200000, hoechstleistungKW: 690 }, { netzbezugKWh: 800000, hoechstleistungKW: 690 }, FOLIE, U2026, 600);
    near(v2.vorteilUmlagenEUR, 1.4e6 * (2.05 + 0.446 + 0.941 + 0.11) / 100 + 1.2e6 * 0.050 / 100 + 0.2e6 * 1.559 / 100, 1e-6);
});

test('Vergleich ohne/mit Anlage: Vorteil je Bestandteil, Netzentgelt-Vorteil je kWh, Tarifwechsel', () => {
    const v = N.vergleich({ netzbezugKWh: 2200000, hoechstleistungKW: 690 }, { netzbezugKWh: 1200000, hoechstleistungKW: 690 }, FOLIE, U2026, 600);
    near(v.vorteilNetzentgeltEUR, 114267.40 - 80803.80, 0.005);
    near(v.netzentgeltVorteilCtJeKWh, (114267.40 - 80803.80) / 1e6 * 100, 1e-6);  // ≈ 3,35 ct/kWh
    assert.ok(v.tarifwechsel);
    near(v.zeilen.find(z => z.key === 'msb').vorteilEUR, 0, 0);
    const summe = v.zeilen.reduce((a, z) => a + z.vorteilEUR, 0);
    near(summe, v.vorteilEUR, 1e-6);
    near(v.ohne.summeEUR - v.mit.summeEUR, v.vorteilEUR, 1e-6);
});

test('Grenzwerte: nächste kW, nächste kWh, Eigenverbrauch bis zur 2.500-h-Grenze', () => {
    const g = N.grenzwerte(2200000, 690, FOLIE, U2026);
    assert.strictEqual(g.stufe, 'ab');
    near(g.grenzleistungKW, 880, 1e-9);
    near(g.eigenverbrauchBisGrenzeKWh, 2200000 - 2500 * 690, 1e-9);   // 475.000 kWh
    near(g.naechsteKWEURa, 139.46, 0);
    near(g.naechsteKWhNetzentgeltCt, 0.82, 0);
    near(g.naechsteKWhCt, 0.82 + 2.05 + 0.446 + 0.941 + 0.11 + 0.050, 1e-12);
    const u = N.grenzwerte(1200000, 690, FOLIE, U2026);
    assert.strictEqual(u.stufe, 'unter');
    near(u.naechsteKWEURa, 19.02, 0);
    near(u.grenzleistungKW, 480, 1e-9);
    near(u.abstandLeistungKW, 210, 1e-9);           // Peak Shaving bis zur Grenze
    assert.ok(u.eigenverbrauchBisGrenzeKWh < 0);    // Grenze bereits unterschritten
});

test('Rechenkern im Zustand: Netzkosten heute mit Katalog- bzw. VNB-Werten', () => {
    const { PVC, PVCParams: P, PVCMath: M } = ctx;
    const s = PVC.createDefaultState();
    P.setValue(s, 'netz_vnb_werte', true);
    for (const [id, v] of [['netz_lp_unter', 19.02], ['netz_ap_unter', 5.64], ['netz_lp_ab', 139.46], ['netz_ap_ab', 0.82], ['netz_msb', 600]]) P.setValue(s, id, v);
    const r = M.computeAll(s, { cache: {} });
    near(r.netz.ohne.netzentgelt.summeEUR, 114267.40, 0.005);
    near(r.netz.ohne.msbEUR, 600, 0);
    near(r.netz.ohne.umlagen.positionen.aufschlagB, 600, 1e-6);
    near(r.netz.ohne.summeEUR, 114267.40 + 94224 + 600, 0.01);
    // ohne VNB-Werte: Regionaler Durchschnitt TenneT
    const s2 = PVC.createDefaultState();
    const r2 = M.computeAll(s2, { cache: {} });
    near(r2.netz.tarif.ab.lp, 90.31, 1e-9);
    near(r2.netz.ohne.netzentgelt.summeEUR, 2200000 * 0.0089 + 690 * 90.31, 0.01);
});
