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

/* ---------- #16 Reserve / Backup ---------- */

function zustandReserve(netz, extra) {
    const s = PVC.createDefaultState();
    s.anlagen.push(ctx.PVCPV.createAnlage('freiflaeche', { kWp: 600 }));
    P.setValue(s, 'sp_aktiv', true); P.setValue(s, 'sp_strat_reserve', true); P.setValue(s, 'sp_res_netz', netz);
    for (const [k, v] of Object.entries(extra || {})) P.setValue(s, k, v);
    return s;
}

test('#16 Mit Netznachladung wird das Ziel an jedem Tag erreicht, Mehrkosten ausgewiesen', () => {
    const s = zustandReserve(true, { sp_res_uhrzeit: 18, sp_res_soc: 70, sp_res_monate: 'ganzjaehrig' });
    const sp = M.computeAll(s, { cache: {} }).speicher;
    const r = sp.sim.reserve;
    assert.strictEqual(r.tageAktiv, 365);
    assert.strictEqual(r.tageVerfehlt, 0);
    for (let d = 0; d < 365; d++) assert.ok(sp.sim.socReihe[d * 24 + 17] >= 0.7 - 1e-6, 'Tag ' + d);
    assert.ok(sp.reserveKosten.netzladungKWh > 0);
    assert.ok(sp.reserveKosten.mehrkostenEUR > 0);
    assert.ok(sp.sim.bilanzfehler < 1e-9);
});

test('#16 Reserve wird im Vorhaltefenster nicht angetastet; Zeitraum Oktober–März', () => {
    const s = zustandReserve(true, { sp_res_uhrzeit: 18, sp_res_bis: 6, sp_res_soc: 50, sp_res_monate: 'winter' });
    const sp = M.computeAll(s, { cache: {} }).speicher;
    const soc = sp.sim.socReihe;
    // Januar: von 18 bis 6 Uhr nie unter 50 %
    for (let d = 0; d < 31; d++) for (const h of [18, 20, 23, 2, 5]) { const i = (h < 6 ? d + 1 : d) * 24 + h; assert.ok(soc[i] >= 0.5 - 1e-6, d + '/' + h); }
    assert.strictEqual(sp.sim.reserve.tageAktiv, 31 + 28 + 31 + 31 + 30 + 31);   // Jan–Mär, Okt–Dez
});

test('#16 Ohne Netznachladung: keine Netzladung, verfehlte Tage werden gezählt; überbrückbare Zeit', () => {
    const s = zustandReserve(false, { sp_res_soc: 90, sp_res_monate: 'winter', sp_strat_ev: true, sp_res_notlast: 100 });
    const sp = M.computeAll(s, { cache: {} }).speicher;
    near(sp.sim.ladungNetzKWh, 0, 1e-9);
    assert.ok(sp.sim.reserve.tageVerfehlt > 0, 'im Winter reicht der PV-Überschuss nicht');
    const v = P.getValues(s);
    near(sp.sim.reserve.ueberbrueckungH, (0.9 - 0.05) * 500 * Math.sqrt(0.9) / 100, 1e-6);
    assert.ok(v.sp_res_notlast === 100);
});

/* ---------- #17 Peak Shaving ---------- */
// Werktags 9–12 Uhr eine Spitze von 400 kW auf 200 kW Grundlast (Stundenwerte, keine PV)
function lastSpitzen() {
    const l = new Float64Array(8760).fill(200);
    for (let i = 0; i < 8760; i++) { const h = i % 24, t = Math.floor(i / 24); if (t % 7 < 5 && h >= 9 && h < 12) l[i] = 400; }
    return l;
}
const PEAK = (g, extra) => Object.assign({}, CFG, { K: 500, Pl: 150, Pe: 150, eta: 0.9, socMin: 0.05, socMax: 0.95, ev: null,
    peak: Object.assign({ grenzeKW: g, zielKW: g, vorhalt: 0.95, netzladen: true }, extra || {}) });

test('#17 Haltbare Grenze: neue Jahresspitze ≤ Grenze, Netzladung bleibt unter der Grenze', () => {
    const d = { last: lastSpitzen(), schrittH: 1, pv: new Float64Array(8760), grenzeKW: Infinity };
    const r = S.simuliere(d, PEAK(260), { reihen: true });                 // 3 h × 140 kW = 420 kWh ≤ 0,9 · 0,95… nutzbar
    assert.ok(r.peak.gehalten, 'Überschreitungen ' + r.peak.ueberschreitungen);
    assert.ok(r.spitzeNachherKW <= 260 + 1e-6, 'Spitze ' + r.spitzeNachherKW);
    assert.ok(r.ladungNetzKWh > 0);
    for (let i = 0; i < r.netzbezugReihe.length; i++) assert.ok(r.netzbezugReihe[i] <= 260 + 1e-6);
});

test('#17 Zu ehrgeizige Grenze: Warnung mit Zeitpunkt der Überschreitung', () => {
    const d = { last: lastSpitzen(), schrittH: 1, pv: new Float64Array(8760), grenzeKW: Infinity };
    const r = S.simuliere(d, PEAK(220));                 // 3 h × 180 kW = 540 kWh > nutzbar
    assert.ok(!r.peak.gehalten);
    assert.ok(r.peak.ueberschreitungen > 0 && r.peak.maxUeberschreitungKW > 0);
    assert.ok(r.peak.ersteIndex >= 0 && r.peak.maxIndex >= 0);
    assert.ok(r.spitzeNachherKW > 220);
});

test('#17 Automatische Suche findet die kleinste Grenze, die der Speicher hält', () => {
    const d = { last: lastSpitzen(), schrittH: 1, pv: new Float64Array(8760), grenzeKW: Infinity };
    const cfg = PEAK(400);
    const k = S.kleinsteGrenze(d, cfg);
    // nutzbar 450 kWh · √0,9 ≈ 426,9 kWh am Ausgang über 3 h → Grenze ≈ 400 − 142,3 = 257,7 kW
    near(k.grenzeKW, 400 - 450 * Math.sqrt(0.9) / 3, 1);
    const r = S.simuliere(d, PEAK(k.grenzeKW));
    assert.ok(r.peak.gehalten);
    const r2 = S.simuliere(d, PEAK(k.grenzeKW - 2));
    assert.ok(!r2.peak.gehalten);
});

test('#17 Ampel: kurze Spitzen grün, lange Plateaus rot', () => {
    const kurz = new Float64Array(35040).fill(100);
    for (let t = 0; t < 365; t++) kurz[t * 96 + 40] = 300;                 // je Tag eine ¼ h
    const a = S.spitzenStruktur(kurz, 0.25, 50, 100);
    assert.strictEqual(a.ampel, 'gruen');
    near(a.maxBlockKWh, 12.5, 1e-9);
    assert.strictEqual(a.bloecke, 365);
    const lang = new Float64Array(35040).fill(250);
    for (let t = 0; t < 365; t++) for (let k = 32; k < 72; k++) lang[t * 96 + k] = 300;   // 10 h Plateau
    const b = S.spitzenStruktur(lang, 0.25, 30, 250);
    assert.strictEqual(b.ampel, 'rot');
    near(b.maxDauerH, 10, 1e-9);
});

test('#17 Rechenkern: Grenze aus Reduktion, Skalierung auf Liegenschaft, Leistungspreis-Ersparnis', () => {
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    P.setValue(s, 'sp_strat_ev', false);
    P.setValue(s, 'sp_strat_peak', true);
    P.setValue(s, 'sp_peak_modus', 'reduktion_pct');
    P.setValue(s, 'sp_peak_reduktion_pct', 5);
    P.setValue(s, 'sp_peak_sicherheit', 0);
    const r = M.computeAll(s, { cache: {} });
    const sp = r.speicher;
    const peak = sp.nurPV.mit.hoechstleistungKW;            // Bezug: Jahreshöchstleistung mit PV
    near(sp.cfg.peak.grenzeLiegenschaftKW, peak * 0.95, 1e-9);
    assert.ok(sp.peakStruktur && ['gruen', 'gelb', 'rot'].includes(sp.peakStruktur.ampel));
    if (sp.sim.peak.gehalten) {
        assert.ok(sp.mit.hoechstleistungKW <= peak * 0.95 + 1e-6);
        assert.ok(sp.vergleich.mit.netzentgelt.hoechstleistungKW < sp.nurPV.vergleich.mit.netzentgelt.hoechstleistungKW - 1);
        assert.ok(sp.speicherVorteilEUR > 0);
    }
    assert.ok(sp.beitraege.length === 1 && sp.beitraege[0].strategie === 'peak');
});
