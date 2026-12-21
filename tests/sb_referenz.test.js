'use strict';
/*
 * #63 Referenzfälle „Zukünftiger Strombedarf“ (#36).
 * Bereits in den Modul-Tests abgedeckt und hier nur aufgeführt:
 *   WP: Monotonie über der Temperatur, Spitze in der kältesten Stunde, JAZ 3,5–4,5, Wärme ± 1 %  → sb_waermepumpe.test.js
 *   E-Mobilität: Energie ± 1 %, ungesteuert > Lastmanagement, Seed reproduzierbar                → sb_emob.test.js
 *   Gebäude: Jahressumme exakt                                                                   → sb_gebaeude.test.js
 *   Übergabe: Profil im PV-Campus, CSV-Rundreise                                                 → sb_uebergabe.test.js
 * Hier: Netzentgelte über den Rechenweg dieser Seite (Referenzwerte aus CLAUDE.md), Übergabe bis
 * in die Gesamtrechnung des PV-Campus und das Beispielprojekt als Regressionsfall.
 */
const { loadSB, loadPVC, readJSON, near, nearRel, assert } = require('./helpers');

const FOLIE = { netz_vnb_werte: true, netz_ap_unter: 5.64, netz_lp_unter: 19.02, netz_ap_ab: 0.82, netz_lp_ab: 139.46 };

function sbState(ctx, values, verbraucher) {
    const V = ctx.SBVerbraucher;
    return { schemaVersion: 1, values: Object.assign({ sb_jahr_start: 2027, sb_jahr_ende: 2040 }, values || {}), overrides: {}, sources: {}, basis: null,
        verbraucher: (verbraucher || []).map(([typ, w]) => V.createVerbraucher(typ, w)), ui: { szenario: 'likely' } };
}

test('Netzentgelte: Referenzwerte aus CLAUDE.md über den Rechenkern der Seite (MS-Folienwerte)', () => {
    const ctx = loadSB();
    const s = sbState(ctx, FOLIE);
    const v = ctx.PVCParams.getValues(s);
    const k = (e, p) => ctx.SBMath.netzkosten(e, p, v).netzentgelt;
    near(k(2200000, 690).summeEUR, 114267.40, 0.005, '2,2 GWh / 690 kW');
    assert.strictEqual(Math.round(2200000 / 690), 3188);
    near(k(1200000, 690).summeEUR, 80803.80, 0.005, '1,2 GWh / 690 kW');
    assert.ok(Math.abs(k(1200000, 480).summeEUR - 76800) < 100, '1,2 GWh / 480 kW an der Grenze');
    near(k(1200000, 400).summeEUR, 65624.00, 0.005, '1,2 GWh / 400 kW');
    // gleicher Rechenkern wie der PV-Campus
    const N = ctx.PVCNetz;
    near(k(1700000, 600).summeEUR, N.calcGridCharges(1700000, 600, { unter: { ap: 5.64, lp: 19.02 }, ab: { ap: 0.82, lp: 139.46 }, grenzeH: 2500 }).summeEUR, 1e-9);
});

test('Netzentgelte: Basislast 2,2 GWh / 690 kW ergibt in Tab 1 und im ersten Ausbaujahr 114.267,40 € Netzentgelt', () => {
    const ctx = loadSB();
    const s = sbState(ctx, Object.assign({ sb_basis_quelle: 'synthetisch', lg_verbrauch: 2200000, lg_peak: 690 }, FOLIE));
    const r = ctx.SBMath.computeAll(s, { cache: {}, zeitreihen: {} });
    assert.ok(r.ok, r.fehler);
    nearRel(r.basis.stat.energieKWh, 2200000, 1e-9);
    near(r.basis.stat.peakKW, 690, 1e-6);
    near(r.basisNetz.netzentgelt.summeEUR, 114267.40, 0.01);
    near(r.ausbau.jahre[0].netz.netzentgelt.summeEUR, 114267.40, 0.01);
});

test('Übergabe: Jahresenergie und Höchstleistung in der Gesamtrechnung des PV-Campus gleich', () => {
    const sb = loadSB();
    const s = sbState(sb, {}, [['waermepumpe', { startjahr: 2029, leistung_kw: 150 }], ['emob', { startjahr: 2030 }], ['gebaeude', { startjahr: 2031 }]]);
    const r = sb.SBMath.computeAll(s, { cache: {}, zeitreihen: {} });
    const u = r.uebergabe;
    const pvc = loadPVC();
    const st = pvc.PVC.createDefaultState();
    st.values.lg_lastquelle = 'sb';
    const res = pvc.PVCMath.computeAll(st, { cache: {}, lastgangSB: { id: 'sb-ref', jahr: u.jahr, werte: Float64Array.from(u.werte), meta: u.meta } });
    assert.strictEqual(res.lastprofil.herkunft, 'sb');
    nearRel(res.lastprofilStat.energieKWh, u.meta.energieKWh, 1e-9, 'Jahresenergie');
    near(res.lastprofilStat.peakKW, u.meta.peakKW, 1e-6, 'Höchstleistung');
});

test('Beispielprojekt (Regression): Überschreitung ab 2031, Anfrage 2029, Lastmanagement beseitigt sie', () => {
    const ctx = loadSB();
    const s = ctx.SB.beispielZustand(readJSON('data/beispiele/strombedarf/beispiel1.json'));
    const r = ctx.SBMath.computeAll(s, { cache: {}, zeitreihen: {} });
    assert.ok(r.ok, r.fehler);
    const a = r.ausbau;
    assert.strictEqual(a.erstesRot, 2031);
    assert.strictEqual(a.spaetesteAnfrage, 2029);
    assert.strictEqual(a.bezug.jahr, 2033);
    nearRel(a.bezug.peakKW, 1112, 0.01, 'Höchstlast Bezugsjahr');
    nearRel(a.benoetigtKW, 1278, 0.01, 'benötigte Anschlussleistung');
    const lm = r.hebel.find(h => h.key === 'emob_lm');
    assert.strictEqual(lm.erstesRot, null);
    assert.strictEqual(r.szenarien.map(x => x.szenario + ':' + x.erstesRot).join(' '), 'likely:2031 worst:2030 best:2032');
});
