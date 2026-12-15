'use strict';
/* #38 – Speicher-Strategie Preisoptimierung am Spotmarkt, strukturierte Beschaffung */
const fs = require('fs');
const { loadPVC, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCSpeicher: S, PVCPreise: Pr } = ctx;

/* ---------- synthetischer Tag: Abendspitze im Preis ---------- */
// 24 h, Last 100 kW (Stunde 12: 200 kW), keine PV, Speicher 100 kWh, 50 kW, Wirkungsgrad 100 %.
// Börsenpreis 10 ct, 2–4 Uhr 2 ct, 19–21 Uhr 30 ct.
function synthetisch(o) {
    const last = new Array(24).fill(100); last[12] = 200;
    const preis = new Array(24).fill(10); preis[2] = preis[3] = 2; preis[19] = preis[20] = 30;
    const cfg = {
        K: 100, Pl: 50, Pe: 50, eta: 1, socMin: 0, socMax: 1, ev: null, reserve: null, peak: null,
        preis: Object.assign({ modell: 'spot', wertCt: preis, spotCt: preis, erloesCt: new Array(24).fill(0), nebenkostenCt: 0,
            netzladen: true, minSpreadCt: 0, verschleissCt: 0, ev: false }, o || {})
    };
    const d = { last, schrittH: 1, pv: new Array(24).fill(0), grenzeKW: Infinity, preisCt: preis };
    return { r: S.simuliere(d, cfg, { startE: 0, reihen: true }), last };
}

test('#38 Abendspitze: günstig (2 ct) aus dem Netz laden, teuer (30 ct) entladen – Erlös wie von Hand gerechnet', () => {
    const { r, last } = synthetisch();
    const b = Array.from(r.netzbezugReihe);
    // Laden 2–4 Uhr mit je 50 kW, Entladen 19–21 Uhr mit je 50 kW, sonst Netzbezug = Last
    assert.deepStrictEqual(b, last.map((L, h) => h === 2 || h === 3 ? 150 : h === 19 || h === 20 ? 50 : L));
    near(r.ladungNetzKWh, 100, 1e-6);
    near(r.entladungPreisKWh, 100, 1e-6);
    // Handrechnung: 100 kWh × (30 − 2) ct = 2.800 ct = 28 €; verschobene Menge netto 0 kWh
    near(r.verschiebung.wertCt, 2800, 1e-6);
    near(r.verschiebung.kWh, 0, 1e-6);
    near(r.preis.ladepreisCt, 2, 1e-9);
    near(r.preis.entladepreisCt, 30, 1e-9);
    near(r.preis.spreadCt, 28, 1e-9);
    assert.strictEqual(r.preis.tageMitNetzladung, 1);
    assert.ok(r.bilanzfehler < 1e-9);
    // Netzladung erzeugt keine neue Jahreshöchstleistung (200 kW in Stunde 12)
    assert.ok(r.spitzeNachherKW <= 200 + 1e-9);
});

test('#38 Netzladung bleibt unter der Kappung; ohne Netzladung keine Verschiebung', () => {
    const { r } = synthetisch({ capKW: 130 });
    const b = Array.from(r.netzbezugReihe);
    b.forEach((x, h) => { if (h !== 12) assert.ok(x <= 130 + 1e-9, 'Stunde ' + h + ': ' + x + ' kW'); });
    // knappere Ladeleistung → zusätzlich in 10-ct-Stunden geladen, Erlös kleiner als 28 €
    assert.ok(r.verschiebung.wertCt > 0 && r.verschiebung.wertCt < 2800);
    const ohne = synthetisch({ netzladen: false }).r;
    assert.strictEqual(ohne.ladungNetzKWh, 0);
    assert.strictEqual(ohne.entladungKWh, 0);
});

test('#38 Spread unter der Schwelle (Verluste + Verschleiß + Mindest-Spread) → keine zusätzlichen Zyklen', () => {
    // Abstand 28 ct: Mindest-Spread 29 ct → nichts; 27 ct → voller Zyklus
    const hoch = synthetisch({ minSpreadCt: 29 }).r;
    assert.strictEqual(hoch.ladungNetzKWh, 0);
    assert.strictEqual(hoch.entladungKWh, 0);
    assert.strictEqual(hoch.vollzyklen, 0);
    const knapp = synthetisch({ minSpreadCt: 27 }).r;
    near(knapp.entladungKWh, 100, 1e-6);
    // Verschleiß 30 ct je entladener kWh frisst den Abstand auf
    assert.strictEqual(synthetisch({ verschleissCt: 30 }).r.entladungKWh, 0);
    // Wirkungsgrad: bei 80 % lohnt sich 2 → 30 ct noch, 25 → 30 ct nicht mehr (25 / 0,8 > 30)
    const last = new Array(24).fill(100), preis = new Array(24).fill(25); preis[19] = preis[20] = 30;
    const cfg = { K: 100, Pl: 50, Pe: 50, eta: 0.8, socMin: 0, socMax: 1, ev: null, reserve: null, peak: null,
        preis: { modell: 'spot', wertCt: preis, spotCt: preis, erloesCt: new Array(24).fill(0), nebenkostenCt: 0, netzladen: true, minSpreadCt: 0, verschleissCt: 0, ev: false } };
    const r = S.simuliere({ last, schrittH: 1, pv: new Array(24).fill(0), grenzeKW: Infinity, preisCt: preis }, cfg, { startE: 0 });
    assert.strictEqual(r.ladungNetzKWh, 0);
});

test('#38 Tagesfahrplan: Horizont bis Tagesende, ab 12 Uhr bis zum Ende des Folgetags', () => {
    const last = new Array(72).fill(100), preis = new Array(72).fill(10);
    const cfg = { K: 100, Pl: 50, Pe: 50, eta: 1, socMin: 0, socMax: 1, ev: null, reserve: null, peak: null,
        preis: { modell: 'spot', wertCt: preis, spotCt: preis, erloesCt: [0], nebenkostenCt: 0, netzladen: true, minSpreadCt: 0, verschleissCt: 0, ev: false } };
    const r = S.simuliere({ last, schrittH: 1, pv: new Array(72).fill(0), grenzeKW: Infinity, preisCt: preis }, cfg, { startE: 0 });
    // Pläne: 0 Uhr Tag 1, 12 Uhr an jedem der drei Tage
    assert.strictEqual(r.preis.fahrplaene, 4);
    assert.ok(r.preis.stufen >= 12 && r.preis.stufen <= 48);
});

/* ---------- Gesamtmodell ---------- */
function zustand(werte) {
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    for (const [k, v] of Object.entries(werte || {})) P.setValue(s, k, v);
    return s;
}
const cache = {};
function rechne(werte) { return M.computeAll(zustand(werte), { cache }); }

test('#38 Festpreis: Preisoptimierung ohne Wirkung, Wirtschaftlichkeit unverändert', () => {
    const aus = rechne({ pr_modell: 'fest' }), an = rechne({ pr_modell: 'fest', sp_strat_preis: true });
    assert.strictEqual(an.speicher.cfg.preis, null);
    assert.ok(!an.speicher.ohnePreis);
    assert.strictEqual(an.wirtschaft.haupt.szenarien.likely.kapitalwert, aus.wirtschaft.haupt.szenarien.likely.kapitalwert);
    assert.strictEqual(an.speicher.sim.vollzyklen, aus.speicher.sim.vollzyklen);
    assert.ok(!an.wirtschaft.preisMehrwert);
    // Hinweis am Parameter
    const p = P.PARAMS.find(x => x.id === 'sp_strat_preis');
    assert.ok(/Festpreis/.test(p.abgeleitet(zustand({ pr_modell: 'fest', sp_strat_preis: true }))));
    assert.strictEqual(p.abgeleitet(zustand({ pr_modell: 'spot', sp_strat_preis: true })), '');
});

test('#38 Spotprofil: Preisoptimierung als eigenes Szenario neben dem Eigenverbrauch', () => {
    const r = rechne({ pr_modell: 'spot', sp_strat_preis: true });
    const sp = r.speicher, x = sp.sim, w = r.wirtschaft;
    assert.ok(sp.cfg.preis && x.preis);
    // lädt im Mittel günstig und entlädt teuer
    assert.ok(x.preis.spreadCt > 5, 'Spread ' + x.preis.spreadCt);
    assert.ok(x.preis.entladungKWh > 0 && x.preis.netzladungKWh > 0);
    assert.strictEqual(x.preis.monate.length, 12);
    // Vergleich mit dem gleichen Speicher im Eigenverbrauch
    assert.ok(sp.ohnePreis && sp.ohnePreis.sim && !sp.ohnePreis.cfg.preis);
    near(sp.preisMehrwertEUR, (sp.speicherEnergieEUR - sp.ohnePreis.speicherEnergieEUR) + ((sp.speicherVorteilEUR || 0) - (sp.ohnePreis.speicherVorteilEUR || 0)), 1e-6);
    const ids = w.varianten.map(v => v.id);
    assert.ok(ids.includes('speicher') && ids.includes('speicher-ev'), ids.join(','));
    assert.ok(/Preisoptimierung/.test(w.varianten.find(v => v.id === 'speicher').titel));
    assert.ok(/Eigenverbrauch/.test(w.varianten.find(v => v.id === 'speicher-ev').titel));
    assert.ok(w.preisMehrwert && w.preisMehrwert.worstEUR <= w.preisMehrwert.kapitalwertEUR && w.preisMehrwert.kapitalwertEUR <= w.preisMehrwert.bestEUR);
    const kv = id => w.varianten.find(v => v.id === id).szenarien.likely.kapitalwert;
    near(w.preisMehrwert.kapitalwertEUR, kv('speicher') - kv('speicher-ev'), 1e-6);
    // Netzladung hebt die Jahreshöchstleistung nicht an
    assert.ok(sp.mit.hoechstleistungKW <= sp.nurPV.mit.hoechstleistungKW + 1e-6, sp.mit.hoechstleistungKW + ' > ' + sp.nurPV.mit.hoechstleistungKW);
    // Beiträge: Preisoptimierung zuletzt, Summe aus Netzkosten und Energiewert
    const bp = sp.beitraege[sp.beitraege.length - 1];
    assert.strictEqual(bp.strategie, 'preis');
    near(bp.gesamtEUR, bp.vorteilEUR + bp.energieEUR, 1e-6);
    // Referenzjahre der Börsenpreise
    assert.strictEqual(sp.preisJahre.length, Pr.spotJahre().length);
    assert.strictEqual(sp.preisJahre.filter(j => j.aktuell).length, 1);
    sp.preisJahre.forEach(j => assert.ok(j.spread4hCt > 0 && isFinite(j.mehrwertEUR)));
    // Sensitivität: Treiber Preisspread
    assert.ok(r.sensitivitaet.tornado.balken.some(b => b.key === 'spread'));
});

test('#38 Bewertung vorzeichenrichtig: Energiewert der Wirtschaftlichkeit (Jahr 1) = Bewertung Tab 5', () => {
    for (const modell of ['spot', 'struktur']) {
        const r = rechne({ pr_modell: modell, sp_strat_preis: true });
        const b = r.preise.speicher, z = r.wirtschaft.varianten.find(v => v.id === 'speicher').szenarien.likely.zeilen[0];
        near(z.energie, b.energieWertEUR, Math.max(1, Math.abs(b.energieWertEUR) * 1e-6), modell);
        // Zeitwert getrennt ausgewiesen; Netzladung → mehr Netzbezug als ohne Speicher möglich
        assert.ok(b.zeitwertEUR > 0, modell + ' Zeitwert ' + b.zeitwertEUR);
        near(r.speicher.speicherZeitEUR, b.zeitwertEUR, Math.max(1, Math.abs(b.zeitwertEUR) * 1e-3), modell);
    }
});

test('#38 Reserve wird gehalten, Peak-Grenze nicht überschritten', () => {
    const r = rechne({ pr_modell: 'spot', sp_strat_preis: true, sp_strat_reserve: true, sp_res_netz: true, sp_res_soc: 50, sp_res_monate: 'ganzjaehrig' });
    const res = r.speicher.sim.reserve;
    assert.ok(res && res.tageAktiv > 300);
    assert.strictEqual(res.tageVerfehlt, 0);
    assert.ok(r.speicher.sim.preis.entladungKWh > 0);
    assert.ok(r.speicher.mit.hoechstleistungKW <= r.speicher.nurPV.mit.hoechstleistungKW + 1e-6);
});

test('#38 Strukturierte Beschaffung: Mischpreis 2026 = 11,0 / 2027 = 12,5 ct (Annahme), Worst/Best ± 1,5 ct', () => {
    assert.strictEqual(Pr.mischpreisVorgabe(2026), 11.0);
    assert.strictEqual(Pr.mischpreisVorgabe(2027), 12.5);
    const p = P.PARAMS.find(x => x.id === 'pr_mischpreis');
    assert.ok(p && p.category === 'annahme' && p.source && p.asOf && p.unit === 'ct/kWh');
    assert.ok(P.PARAMS.find(x => x.id === 'pr_modell').options.some(o => o.value === 'struktur'));
    // Eigenverbrauch „nur PV“ zum Mischpreis
    const r = rechne({ pr_modell: 'struktur' });
    near(r.preise.pv.energieWertCt, P.getValue(zustand({ pr_modell: 'struktur' }), 'pr_mischpreis'), 1e-9);
    const h = r.wirtschaft.haupt.szenarien;
    assert.ok(h.worst.kapitalwert < h.likely.kapitalwert && h.likely.kapitalwert < h.best.kapitalwert);
});

test('#38 Parameter: Netzladung (Standard an), Mindest-Spread, Verschleiß mit Vorgabe; keine Rückspeisung', () => {
    const s = zustand(), v = P.getValues(s);
    assert.strictEqual(v.sp_strat_preis, false);
    assert.strictEqual(v.sp_preis_netzladen, true);
    assert.ok(v.sp_preis_min_spread >= 0);
    near(v.sp_preis_verschleiss, Math.round(S.verschleissCt(v) * 10) / 10, 1e-9);
    assert.ok(S.verschleissCt(v) > 0);
    for (const id of ['sp_strat_preis', 'sp_preis_netzladen', 'sp_preis_min_spread', 'sp_preis_verschleiss']) {
        const p = P.PARAMS.find(x => x.id === id);
        assert.ok(p && p.source && p.asOf && P.CATEGORIES[p.category], id);
    }
    assert.ok(!P.PARAMS.some(p => /^sp_preis_/.test(p.id) && /rueckspeis|einspeis/i.test(p.id)), 'keine Rückspeisung als Option');
    // Rechnet die Preisoptimierung, speist der Speicher nicht ins Netz zurück
    const r = rechne({ pr_modell: 'spot', sp_strat_preis: true });
    assert.ok(r.speicher.sim.einspeisungKWh <= r.speicher.nurPV.sim.einspeisungKWh + 1e-6);
});

test('#38 Seite: Parametergruppe, Ausgabebereich und Beispieltag „größter Börsenpreis-Abstand“', () => {
    const html = fs.readFileSync('pv-campus.html', 'utf8');
    assert.ok(/data-param-group="sp\.preis"/.test(html));
    assert.ok(/id="pvc-sp-preis"/.test(html));
    assert.ok(/<option value="spread">/.test(html));
    assert.ok(/Reserve → Peak Shaving → Preisoptimierung → Eigenverbrauch/.test(html));
});
