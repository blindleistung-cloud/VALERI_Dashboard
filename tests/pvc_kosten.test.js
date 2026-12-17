'use strict';
/* #33 – Kostenaufstellung je Teilanlage und Speicher */
const fs = require('fs');
const { loadPVC, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));

function aufAnlage(A, typ, felder) {
    const a = A.createAnlage(typ, felder && felder.kWp ? { kWp: felder.kWp } : undefined);
    for (const k of Object.keys(felder || {})) if (k !== 'kWp') A.setFeld(a, k, felder[k]);
    assert.ok(A.setFeld(a, 'investModus', 'aufstellung').ok);
    return a;
}
const pos = (r, id) => r.positionen.filter(e => e.id === id)[0];

test('#33 Kostendaten: Spannen min ≤ typ ≤ max je Position und Bauform, Quelle und Stand; Spiegel aktuell', () => {
    const { PVCKosten: K, PVCPV: A } = loadPVC();
    for (const name of ['pv', 'speicher', 'netzanschluss']) {
        const D = JSON.parse(fs.readFileSync('data/kosten/' + name + '.json', 'utf8'));
        assert.deepStrictEqual(JSON.parse(JSON.stringify(K.daten(name))), D, 'Spiegel ' + name);
        for (const p of D.positionen) {
            assert.ok(p.quelle && p.stand && p.label && p.einheit && p.gruppe, name + '/' + p.id);
            const sp = p.preis.typ !== undefined ? { _: p.preis } : p.preis;
            for (const k of Object.keys(sp)) assert.ok(sp[k].min <= sp[k].typ && sp[k].typ <= sp[k].max, name + '/' + p.id + '/' + k);
        }
    }
    const D = K.daten('pv');
    for (const t of A.TYP_ORDER) {
        const r = K.pv(A.createAnlage(t, { kWp: 200 }));
        assert.ok(r && r.positionen.length >= 12, 'Positionen für ' + t);
        for (const id of ['module', 'wechselrichter', 'unterkonstruktion', 'dc', 'ac', 'trasse', 'abgang', 'montage', 'planung', 'unvorhergesehen']) assert.ok(pos(r, id), t + ' ' + id);
    }
    assert.ok(D.degression.quelle);
});

test('#33 Größendegression: Stützwerte, monoton fallend, außerhalb konstant', () => {
    const { PVCKosten: K } = loadPVC();
    const deg = K.daten('pv').degression;
    deg.stuetzKWp.forEach((x, i) => near(K.degressionsFaktor(deg, x), deg.faktor[i], 1e-12, 'Stütze ' + x));
    near(K.degressionsFaktor(deg, 5), deg.faktor[0], 1e-12);
    near(K.degressionsFaktor(deg, 1e5), deg.faktor[deg.faktor.length - 1], 1e-12);
    let vor = Infinity;
    for (let k = 10; k <= 5000; k *= 1.3) { const f = K.degressionsFaktor(deg, k); assert.ok(f <= vor + 1e-12, 'monoton bei ' + k); vor = f; }
    // log-linear zwischen 100 und 300 kWp: bei √(100·300) genau in der Mitte
    near(K.degressionsFaktor(deg, Math.sqrt(100 * 300)), (deg.faktor[1] + deg.faktor[2]) / 2, 1e-12);
    assert.strictEqual(K.degressionsFaktor(null, 100), 1);
});

test('#33 Mengen aus der Teilanlage: kWp, kW AC, Fläche, Trassenlänge; Prozentpositionen auf die Baukosten', () => {
    const { PVCKosten: K, PVCPV: A } = loadPVC();
    const a = aufAnlage(A, 'schraegdach', { kWp: 200, flaeche: 1200, neigung: 30 });
    const r = K.pv(a);
    assert.strictEqual(pos(r, 'module').menge, 200);
    near(pos(r, 'wechselrichter').menge, 200 / a.dcac, 1e-9, 'kW AC');
    near(pos(r, 'geruest').menge, A.kwpAusFlaeche(a).geneigtM2, 1e-9, 'Gerüst auf der geneigten Fläche');
    assert.strictEqual(r.flaecheGeschaetzt, false);
    assert.strictEqual(pos(r, 'trasse').menge, K.daten('pv').positionen.filter(p => p.id === 'trasse')[0].menge.schraegdach);
    const bau = r.positionen.filter(e => !e.prozent).reduce((s, e) => s + e.summe, 0);
    near(r.baukosten, bau, 1e-6);
    near(pos(r, 'planung').summe, bau * pos(r, 'planung').preis / 100, 1e-6, 'Planung auf die Baukosten');
    near(pos(r, 'unvorhergesehen').summe, (bau + pos(r, 'planung').summe) * pos(r, 'unvorhergesehen').preis / 100, 1e-6, 'Unvorhergesehenes auf alles');
    near(r.positionen.reduce((s, e) => s + e.summe, 0), r.summe, 1e-6);
    near(r.positionen.reduce((s, e) => s + e.anteil, 0), 1, 1e-9);
    near(r.jeKWp, r.summe / 200, 1e-9);
    // ohne Fläche: aus der Leistung geschätzt und gekennzeichnet
    const b = aufAnlage(A, 'schraegdach', { kWp: 200 });
    const rb = K.pv(b);
    assert.ok(rb.flaecheGeschaetzt && pos(rb, 'geruest').geschaetzt && rb.flaecheM2 > 0);
    // Investition der Teilanlage = Summe der Aufstellung
    near(A.investition(a), r.summe, 1e-6);
    // Mindestbetrag (Abgang NSHV) bei kleinen Anlagen
    const k = K.pv(aufAnlage(A, 'schraegdach', { kWp: 10 }));
    assert.ok(pos(k, 'abgang').mindest && pos(k, 'abgang').summe === K.daten('pv').positionen.filter(p => p.id === 'abgang')[0].mindestEUR);
});

test('#33 Plausibilität: Summe je Bauform bei Referenzgröße höchstens ± 15 % vom Pauschalwert', () => {
    const { PVCKosten: K, PVCPV: A } = loadPVC();
    for (const t of A.TYP_ORDER) {
        const r = K.referenzPV(t);
        assert.ok(Math.abs(r.abweichung) <= 0.15, t + ': ' + Math.round(r.jeKWp) + ' €/kWp gegenüber ' + r.pauschalEURkWp + ' (' + Math.round(r.abweichung * 100) + ' %)');
    }
    // Speicher 500 kWh / 250 kW gegenüber den Pauschalwerten (sp_invest_kwh / sp_invest_kw)
    const { PVCParams: P, PVC } = loadPVC();
    const s = PVC.createDefaultState();
    const pausch = 500 * P.getValue(s, 'sp_invest_kwh') + 250 * P.getValue(s, 'sp_invest_kw');
    const sp = K.speicher(500, 250, {});
    assert.ok(Math.abs(sp.summe / pausch - 1) <= 0.15, 'Speicher ' + Math.round(sp.summe) + ' gegenüber ' + pausch);
});

test('#33 Überschreiben: Menge und Preis je Position, leer = Vorgabe, ungültige Werte abgelehnt; eigene Preise ohne Spanne', () => {
    const { PVCKosten: K, PVCPV: A } = loadPVC();
    const a = aufAnlage(A, 'flachdach_sued', { kWp: 300 });
    const r0 = K.pv(a);
    assert.ok(A.setKosten(a, 'module', 'preis', '150').ok);
    const r1 = K.pv(a);
    assert.strictEqual(pos(r1, 'module').preis, 150);
    assert.ok(pos(r1, 'module').eigenPreis);
    near(pos(r1, 'module').summe, 300 * 150, 1e-9);
    assert.ok(r1.summe !== r0.summe);
    assert.ok(A.setKosten(a, 'trasse', 'menge', '120,5').ok, 'Dezimalkomma');
    assert.strictEqual(K.pv(a).positionen.filter(e => e.id === 'trasse')[0].menge, 120.5);
    assert.strictEqual(A.setKosten(a, 'montage', 'preis', '-5').ok, false);
    assert.strictEqual(A.setKosten(a, 'montage', 'preis', 'abc').ok, false);
    assert.strictEqual(A.setKosten(a, 'montage', 'xyz', '5').ok, false);
    // eigener Preis: diese Position trägt nichts zur Spanne bei
    assert.ok(r1.spanneSumme.max - r1.summe < r0.spanneSumme.max - r0.summe);
    // leer = zurück zur Vorgabe
    A.setKosten(a, 'module', 'preis', ''); A.setKosten(a, 'trasse', 'menge', '');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(a.kosten)), {});
    near(K.pv(a).summe, r0.summe, 1e-6);
    // normalizeOverrides: unbekannte Positionen und negative Werte fallen weg
    assert.deepStrictEqual(JSON.parse(JSON.stringify(K.normalizeOverrides({ module: { preis: '120' }, foo: { preis: 1 }, dc: { menge: -1 } }, 'pv'))), { module: { preis: 120 } });
});

test('#33 Spanne der Summe: unabhängige Positionen, enger als alle Positionen gleichzeitig auf min/max', () => {
    const { PVCKosten: K, PVCPV: A } = loadPVC();
    const a = aufAnlage(A, 'schraegdach', { kWp: 250 });
    const r = K.pv(a), lo = K.pv(a, 'min'), hi = K.pv(a, 'max');
    assert.ok(lo.summe < r.spanneSumme.min && r.spanneSumme.min < r.summe && r.summe < r.spanneSumme.max && r.spanneSumme.max < hi.summe);
    assert.ok(r.spanneSumme.max / r.summe - 1 > 0.08 && r.spanneSumme.max / r.summe - 1 < 0.3, 'Worst ' + (r.spanneSumme.max / r.summe));
});

test('#33 Wechsel des Investitionsmodus ohne Verlust; Typwechsel setzt die Aufstellung zurück', () => {
    const { PVCPV: A } = loadPVC();
    const a = A.createAnlage('carport', { kWp: 120 });
    A.setFeld(a, 'investEURkWp', 1700);
    A.setFeld(a, 'investModus', 'aufstellung');
    A.setKosten(a, 'unterkonstruktion', 'preis', 700);
    const auf = A.investition(a);
    A.setFeld(a, 'investModus', 'kwp');
    assert.strictEqual(a.investEURkWp, 1700, '€/kWp bleibt');
    near(A.investition(a), 1700 * 120, 1e-9);
    A.setFeld(a, 'investModus', 'aufstellung');
    near(A.investition(a), auf, 1e-9, 'Überschreibungen bleiben');
    assert.strictEqual(a.kosten.unterkonstruktion.preis, 700);
    A.setFeld(a, 'typ', 'fassade');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(a.kosten)), {}, 'Typwechsel');
    A.setFeld(a, 'investModus', 'xyz');
    assert.strictEqual(a.investModus, 'kwp', 'unbekannter Modus → €/kWp');
});

test('#33 Export → Import identisch; Migration aus Schema 2 ergänzt leere Aufstellungen', () => {
    const { PVC, PVCPV: A, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    const a = aufAnlage(A, 'schraegdach', { kWp: 180, flaeche: 1100 });
    A.setKosten(a, 'montage', 'preis', 175); A.setKosten(a, 'kran', 'menge', 2);
    s.anlagen.push(a);
    P.setValue(s, 'sp_aktiv', true); P.setValue(s, 'sp_invest_modus', 'aufstellung');
    s.kostenSpeicher = { batterie: { preis: 210 } };
    const ex = PVC.buildExport(s);
    const s2 = PVC.deserializeState(JSON.stringify(ex.inputs));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(s2.anlagen)), JSON.parse(JSON.stringify(s.anlagen)));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(s2.kostenSpeicher)), { batterie: { preis: 210 } });
    assert.strictEqual(P.getValue(s2, 'sp_invest_modus'), 'aufstellung');
    assert.deepStrictEqual(PVC.buildExport(s2).inputs, ex.inputs);
    const alt = PVC.migrateState({ schemaVersion: 2, values: {}, anlagen: [{ id: 'x', name: 'Dach', typ: 'schraegdach', kWp: 100, investModus: 'kwp' }] });
    assert.strictEqual(alt.schemaVersion, PVC.SCHEMA_VERSION);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(alt.anlagen[0].kosten)), {});
    assert.deepStrictEqual(JSON.parse(JSON.stringify(alt.kostenSpeicher)), {});
    assert.strictEqual(alt.anlagen[0].investModus, 'kwp');
});

test('#33 Wechselrichter-Ersatz: Aufstellung alle n Jahre mit Restwert, pauschal einmalig wie bisher', () => {
    const { PVCKosten: K, PVCPV: A } = loadPVC();
    const v = { wi_wr_jahr: 12, wi_wr_ersatz: 8 };
    const a = aufAnlage(A, 'schraegdach', { kWp: 250 }), p = A.createAnlage('schraegdach', { kWp: 100 });
    const wr = K.pv(a).wechselrichterEUR;
    assert.ok(wr > 0);
    const r = K.wrErsatz([a, p], v, 25, A.investition);
    // Aufstellung: Jahr 12 und 24; pauschal: Jahr 12 mit 8 % der Investition
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r.ersatz.map(e => e.jahr))), [12, 24]);
    near(r.ersatz[0].eur, wr + A.investition(p) * 0.08, 1e-6);
    near(r.ersatz[1].eur, wr, 1e-6);
    near(r.restwertEUR, wr * (24 + 12 - 25) / 12, 1e-6, 'Restwert des zweiten Ersatzes');
    // ohne Ersatz im Zeitraum kein Restwert des Erstgeräts
    assert.strictEqual(K.wrErsatz([a], { wi_wr_jahr: 30, wi_wr_ersatz: 8 }, 25, A.investition).restwertEUR, 0);
    assert.strictEqual(K.wrErsatz([a], { wi_wr_jahr: 0, wi_wr_ersatz: 8 }, 25, A.investition).ersatz.length, 0);
});

const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCPV: A, PVCKosten: K, PVCWirtschaft: W } = ctx;
const vari = (r, id) => r.wirtschaft.varianten.filter(x => x.id === id)[0];

test('#33 Ohne Kostenaufstellung bleibt die Wirtschaftlichkeit unverändert (kein Netzanschluss, Ersatz wie bisher)', () => {
    const s = PVC.createDefaultState();
    s.anlagen = [A.createAnlage('flachdach_sued', { kWp: 1500 })];
    P.setValue(s, 'lg_anschlussleistung', 500);
    const r = M.computeAll(s, { cache: {} });
    const m = vari(r, 'pv').modell;
    assert.strictEqual(m.investNetzEUR, 0);
    assert.strictEqual(r.wirtschaft.netzanschluss.noetig, false);
    assert.strictEqual(m.kostenSpanne, null);
    const v = P.getValues(s);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(m.ersatz.map(e => [e.jahr, Math.round(e.eur)]))), [[Number(v.wi_wr_jahr), Math.round(A.investition(s.anlagen[0]) * v.wi_wr_ersatz / 100)]]);
    assert.strictEqual(m.restwertWrEUR, 0);
});

test('#33 Wirtschaftlichkeit mit Aufstellung: Investition, Netzanschluss nur in Gesamtvarianten, Worst/Best aus den Spannen', () => {
    const s = PVC.createDefaultState();
    const a1 = aufAnlage(A, 'flachdach_sued', { kWp: 800 }), a2 = A.createAnlage('schraegdach', { kWp: 300 });
    a1.id = 'a1'; a2.id = 'a2';
    s.anlagen = [a1, a2];
    P.setValue(s, 'lg_anschlussleistung', 600);
    const r = M.computeAll(s, { cache: {} });
    const v = P.getValues(s);
    const n = K.netzanschluss(s.anlagen, v);
    assert.ok(n.noetig && n.summe > 0, 'AC-Leistung > Anschlussleistung');
    const mPV = vari(r, 'pv').modell, mT1 = vari(r, 'teil-a1').modell, mT2 = vari(r, 'teil-a2').modell;
    near(mPV.investPVEUR, K.summePV(a1) + A.investition(a2), 1e-6);
    const nw = K.nachweise(s.anlagen, Object.assign({}, v, { sp_aktiv: false }));
    assert.ok(nw.noetig && nw.einordnung.klasse.typ === 'A', 'über 950 kW: Anlagenzertifikat A (#34)');
    near(mPV.investNachweiseEUR, nw.summe, 1e-6);
    near(mPV.investEUR, mPV.investPVEUR + n.summe + nw.summe, 1e-6, 'Netzanschluss und Nachweise in der Gesamtvariante');
    assert.strictEqual(mT1.investNetzEUR, 0, 'nicht in der Einzelvariante');
    near(mT1.investEUR, K.summePV(a1), 1e-6);
    assert.strictEqual(mT2.kostenSpanne, null, 'pauschale Teilanlage ohne Spanne');
    // Worst/Best: Spanne der Aufstellungen statt pauschaler Abweichung, Rest pauschal
    const ks = mPV.kostenSpanne;
    near(ks.typ, K.summePV(a1) + n.summe + nw.summe, 1e-6);
    const gw = Number(v.wi_sz_invest_w) / 100, gb = Number(v.wi_sz_invest_b) / 100;
    near(W.szenario(mPV, v, 'worst').investEUR, (mPV.investEUR - ks.typ) * (1 + gw) + ks.worst, 1e-6);
    near(W.szenario(mPV, v, 'best').investEUR, (mPV.investEUR - ks.typ) * (1 + gb) + ks.best, 1e-6);
    assert.ok(ks.worst > ks.typ && ks.best < ks.typ);
    const sc = vari(r, 'pv').szenarien;
    assert.ok(sc.worst.kapitalwert <= sc.likely.kapitalwert && sc.likely.kapitalwert <= sc.best.kapitalwert);
    // abgeschaltet: pauschale Abweichung auf alles
    const v2 = Object.assign({}, v, { wi_sz_kosten: false });
    near(W.szenario(mPV, v2, 'worst').investEUR, mPV.investEUR * (1 + gw), 1e-6);
    // Investgrenze PV ohne Netzanschluss und Nachweise (die bleiben fest)
    const vp = vari(r, 'pv');
    near(vp.investgrenzePVEUR, sc.likely.investgrenzeEUR / mPV.brutto - n.summe - nw.summe, 1e-6);
    // Wechselrichter-Ersatz der Aufstellung in der Zahlungsreihe
    const L = Number(v.wi_wr_jahr), T = mPV.T, wr = K.pv(a1).wechselrichterEUR;
    const e1 = mPV.ersatz.filter(e => e.jahr === L)[0];
    near(e1.eur, wr + A.investition(a2) * v.wi_wr_ersatz / 100, 1e-6, 'Gerätepreis + pauschaler Anteil im Jahr ' + L);
    near(mPV.restwertWrEUR, wr * (L + L - T) / L, 1e-6, 'Restwert des Ersatzgeräts');
    // Netzanschluss „nein“: entfällt; „ja“ auch ohne Überschreitung
    P.setValue(s, 'ko_netz_ms', 'nein');
    assert.strictEqual(vari(M.computeAll(s, { cache: {} }), 'pv').modell.investNetzEUR, 0);
    P.setValue(s, 'ko_netz_ms', 'ja'); P.setValue(s, 'lg_anschlussleistung', 5000);
    assert.ok(vari(M.computeAll(s, { cache: {} }), 'pv').modell.investNetzEUR > 0);
    P.setValue(s, 'ko_netz_ms', 'auto');
    assert.strictEqual(vari(M.computeAll(s, { cache: {} }), 'pv').modell.investNetzEUR, 0, 'Anschluss reicht');
});

test('#33 Spanne der Flächenschätzung nutzt die Aufstellung bei der jeweiligen Leistung', () => {
    const s = PVC.createDefaultState();
    const a = aufAnlage(A, 'schraegdach', { flaeche: 2000 });
    A.setFeld(a, 'leistungModus', 'flaeche');
    s.anlagen = [a];
    const fl = W.flaechenSpanne(s.anlagen, P.getValues(s));
    const sp = A.flaechenSpanne(a);
    near(fl.worst.dInvest, A.investition(Object.assign({}, a, { kWp: sp.min })) - A.investition(a), 1e-6);
    near(fl.best.dInvest, A.investition(Object.assign({}, a, { kWp: sp.max })) - A.investition(a), 1e-6);
});

test('#33 Speicher mit Kostenaufstellung: Investition, Verschleiß aus dem Batteriepreis, Spanne in den Speichervarianten', () => {
    const s = PVC.createDefaultState();
    s.anlagen.push(A.createAnlage('flachdach_sued', { kWp: 400 }));
    P.setValue(s, 'sp_aktiv', true);
    const r0 = M.computeAll(s, { cache: {} });
    assert.strictEqual(r0.speicher.kosten.aufstellung, null);
    P.setValue(s, 'sp_invest_modus', 'aufstellung');
    s.kostenSpeicher = { batterie: { preis: 200 } };
    const r = M.computeAll(s, { cache: {} });
    const v = P.getValues(s);
    const Kap = Number(v.sp_kapazitaet), L = Math.max(Number(v.sp_ladeleistung), Number(v.sp_entladeleistung));
    const auf = K.speicher(Kap, L, s.kostenSpeicher);
    near(r.speicher.kosten.investEUR, auf.summe, 1e-6);
    near(r.speicher.kosten.betriebEURa, auf.summe * v.sp_betrieb / 100, 1e-6);
    const vs = vari(r, 'speicher').modell;
    near(vs.investSpEUR, auf.summe, 1e-6);
    near(vs.kostenSpanne.speicher, auf.summe, 1e-6);
    assert.strictEqual(vari(r, 'pv').modell.kostenSpanne, null, 'nur-PV-Variante ohne Speicherspanne');
    // Verschleißkosten-Vorgabe aus dem Batteriepreis der Aufstellung (200 + Gehäuse … je kWh)
    const gehaeuse = auf.positionen.filter(e => e.gruppe === 'Batterie' && e.basis === 'kWh').reduce((t, e) => t + e.preis, 0);
    assert.strictEqual(Math.round(auf.kapazitaetEURkWh), Math.round(gehaeuse));
    assert.ok(gehaeuse >= 200);
    // eigene Werte ändern das Ergebnis (Cache berücksichtigt die Überschreibungen)
    const cache = {};
    const k1 = M.computeAll(s, { cache }).speicher.kosten.investEUR;
    s.kostenSpeicher = { batterie: { preis: 300 } };
    assert.ok(M.computeAll(s, { cache }).speicher.kosten.investEUR > k1);
});

test('#33 Sensitivität: große Kostenpositionen als eigene Balken (nicht bei Zielgröße Investgrenze)', () => {
    const s = PVC.createDefaultState();
    s.anlagen = [aufAnlage(A, 'flachdach_sued', { kWp: 600 })];
    const r = M.computeAll(s, { cache: {} });
    const keys = r.sensitivitaet.tornado.balken.map(b => b.key);
    const kpos = keys.filter(k => k.indexOf('kpos:') === 0);
    assert.ok(kpos.length >= 1 && kpos.length <= 3, keys.join(','));
    const gp = K.grossePositionen(s.anlagen, 3);
    assert.ok(gp.every(x => x.anteil >= 0.1));
    const b = r.sensitivitaet.tornado.balken.filter(x => x.key === 'kpos:' + gp[0].id)[0];
    assert.ok(b.hoch.wert < r.sensitivitaet.tornado.basis && b.niedrig.wert > r.sensitivitaet.tornado.basis, 'höhere Kosten senken den Kapitalwert');
    P.setValue(s, 'sen_ziel', 'investgrenze');
    const r2 = M.computeAll(s, { cache: {} });
    assert.ok(!r2.sensitivitaet.tornado.balken.some(x => x.key.indexOf('kpos:') === 0));
});

test('#33 CSV der Kostenaufstellung: Positionen, Summen, Dezimalkomma; ohne Aufstellung null', () => {
    const { PVCReport: R } = ctx;
    const s = PVC.createDefaultState();
    s.anlagen.push(A.createAnlage('schraegdach', { kWp: 100 }));
    assert.strictEqual(R.csvKosten(s.anlagen, P.getValues(s), {}, {}), null);
    const a = aufAnlage(A, 'schraegdach', { kWp: 150.5 });
    a.name = 'Dach Nord';
    A.setKosten(a, 'module', 'preis', 130.25);
    s.anlagen.push(a);
    const csv = R.csvKosten(s.anlagen, P.getValues(s), {}, { titel: 'Test', datum: '2026-12-17' });
    const zeilen = csv.split('\r\n');
    assert.ok(/^\ufeff/.test(csv));
    assert.ok(zeilen.some(z => z.startsWith('Bereich;Gruppe;Position;Menge')));
    const mod = zeilen.filter(z => z.indexOf(';Module;') > 0 && z.indexOf('Dach Nord') >= 0)[0];
    assert.ok(mod && mod.indexOf(';130,25;') > 0 && mod.indexOf(';Preis;') > 0, mod);
    assert.ok(zeilen.some(z => z.indexOf(';Summe;') > 0));
    assert.ok(!zeilen.some(z => z.indexOf('Schrägdach (100') >= 0), 'pauschale Teilanlage nicht aufgeführt');
});
