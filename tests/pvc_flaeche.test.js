'use strict';
/* #35 – Leistung einer Teilanlage aus Fläche und Neigung */
const fs = require('fs');
const { loadPVC, assert } = require('./helpers');

const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' ' + a + ' ≠ ' + b);

function flaechenAnlage(A, typ, felder) {
    const a = A.createAnlage(typ);
    A.setFeld(a, 'leistungModus', 'flaeche');
    for (const k of Object.keys(felder || {})) A.setFeld(a, k, felder[k]);
    return a;
}

test('#35 Vorgaben je Bauform: Spanne min ≤ typ ≤ max, Quelle und Stand; Spiegel aktuell', () => {
    const V = JSON.parse(fs.readFileSync('data/pv/flaechen.json', 'utf8'));
    const { PVCPV: A, PVCData } = loadPVC();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(PVCData.get('pv/flaechen'))), V);
    const sp = (x, n) => assert.ok(x.min <= x.typ && x.typ <= x.max, n);
    sp(V.leistungsdichte, 'Leistungsdichte'); assert.ok(V.leistungsdichte.quelle);
    for (const t of A.TYP_ORDER) {
        const b = V.bauformen[t];
        assert.ok(b, 'Bauform ' + t);
        assert.ok(b.quelle && b.stand && b.aufstellung, t);
        sp(b.nutzbar, t);
        if (b.aufstellung === 'reihen') { sp(b.verschattungswinkel, t); assert.ok(b.modultiefe > 0, t); }
        if (b.aufstellung === 'ost-west') sp(b.belegungsgrad, t);
    }
    assert.ok(/Belegungsplan/.test(V.hinweis));
});

test('#35 Schrägdach: 500 m² geneigt → 82,5 kWp; 500 m² Grundfläche bei 30° → 577,4 m² → 95,3 kWp', () => {
    const { PVCPV: A } = loadPVC();
    const a = flaechenAnlage(A, 'schraegdach', { flaeche: 500, nutzbarAnteil: 75, leistungsdichte: 0.22, neigung: 30 });
    const r = A.kwpAusFlaeche(a);
    near(r.kWp, 82.5, 1e-9, 'kWp');
    near(r.geneigtM2, 500, 1e-9); near(r.nutzbarM2, 375, 1e-9); near(r.modulflaecheM2, 375, 1e-9); assert.strictEqual(r.gcr, 1);
    assert.strictEqual(a.kWp, 82.5, 'kWp der Teilanlage übernommen');
    A.setFeld(a, 'flaecheBezug', 'grund');
    const g = A.kwpAusFlaeche(a);
    near(g.geneigtM2, 577.35, 0.01, 'geneigt');
    near(g.kWp, 95.26, 0.01, 'kWp');
    assert.strictEqual(a.kWp, 95.3);
    // Vorgaben ohne eigene Werte: typisch 75 % und 0,22 kWp/m²
    const b = flaechenAnlage(A, 'schraegdach', { flaeche: 500 });
    near(b.kWp, 82.5, 1e-9);
});

test('#35 Flachdach Süd: Reihenabstand und GCR gegen Handrechnung, 0,08–0,13 kWp/m² Dachfläche', () => {
    const { PVCPV: A } = loadPVC();
    // Handrechnung: β = 15°, α = 18°, L = 1,13 m → d = 1,13·(cos15° + sin15°/tan18°) = 1,13·(0,96593 + 0,25882/0,32492) = 1,13·1,76249 = 1,99161 m
    const a = flaechenAnlage(A, 'flachdach_sued', { flaeche: 1000, neigung: 15, verschattungswinkel: 18, modultiefe: 1.13, nutzbarAnteil: 80, leistungsdichte: 0.22 });
    const r = A.kwpAusFlaeche(a);
    near(r.reihenabstandM, 1.99161, 1e-4, 'Reihenabstand');
    near(r.gcr, 1.13 / 1.99161, 1e-4, 'GCR');
    near(r.kWp, 1000 * 0.8 * (1.13 / 1.99161) * 0.22, 0.05, 'kWp');
    const v = flaechenAnlage(A, 'flachdach_sued', { flaeche: 1000 });
    const rv = A.kwpAusFlaeche(v);
    assert.ok(rv.kWpJeM2 >= 0.08 && rv.kWpJeM2 <= 0.13, 'Vorgaben ' + rv.kWpJeM2);
    // GCR hängt nicht von der Modultiefe ab, wohl aber der Reihenabstand
    A.setFeld(v, 'modultiefe', 2.26);
    near(A.kwpAusFlaeche(v).gcr, rv.gcr, 1e-12); near(A.kwpAusFlaeche(v).reihenabstandM, 2 * rv.reihenabstandM, 1e-9);
});

test('#35 Ost-West 0,15–0,20 kWp/m², Freifläche 10.000 m² 0,8–1,2 MWp, Fassade = Fläche × opaker Anteil × Dichte', () => {
    const { PVCPV: A } = loadPVC();
    const ow = A.kwpAusFlaeche(flaechenAnlage(A, 'flachdach_ow', { flaeche: 2000 }));
    assert.ok(ow.kWpJeM2 >= 0.15 && ow.kWpJeM2 <= 0.20, 'OW ' + ow.kWpJeM2);
    const ff = A.kwpAusFlaeche(flaechenAnlage(A, 'freiflaeche', { flaeche: 10000 }));
    assert.ok(ff.kWp >= 800 && ff.kWp <= 1200, 'Freifläche ' + ff.kWp);
    const fa = A.kwpAusFlaeche(flaechenAnlage(A, 'fassade', { flaeche: 300, nutzbarAnteil: 50 }));
    near(fa.kWp, 300 * 0.5 * 0.22, 1e-9);
    const cp = A.kwpAusFlaeche(flaechenAnlage(A, 'carport', { flaeche: 1000 }));
    near(cp.kWpJeM2, 0.9 * 0.22, 1e-9);
    // Spanne: min ≤ typ ≤ max
    const sp = A.flaechenSpanne(flaechenAnlage(A, 'freiflaeche', { flaeche: 10000 }));
    assert.ok(sp.min < sp.typ && sp.typ < sp.max);
    // eigener Wert fixiert die Spanne dieses Faktors
    const fix = A.flaechenSpanne(flaechenAnlage(A, 'schraegdach', { flaeche: 100, nutzbarAnteil: 75, leistungsdichte: 0.22 }));
    near(fix.min, fix.max, 1e-12);
});

test('#35 Moduswechsel kwp ↔ flaeche verliert keine Werte; kWp im Flächenmodus nicht direkt änderbar', () => {
    const { PVCPV: A } = loadPVC();
    const a = A.createAnlage('schraegdach', { kWp: 123 });
    A.setFeld(a, 'flaeche', 400);                 // im kWp-Modus nur hinterlegt
    assert.strictEqual(a.kWp, 123);
    A.setFeld(a, 'nutzbarAnteil', 70);
    A.setFeld(a, 'leistungModus', 'flaeche');
    near(a.kWp, 400 * 0.7 * 0.22, 0.05);
    assert.strictEqual(a.kWpEingabe, 123);
    assert.strictEqual(A.setFeld(a, 'kWp', 50).ok, false);
    const vorher = JSON.stringify(a);
    A.setFeld(a, 'leistungModus', 'kwp');
    assert.strictEqual(a.kWp, 123);
    assert.strictEqual(a.flaeche, 400); assert.strictEqual(a.nutzbarAnteil, 70);
    A.setFeld(a, 'leistungModus', 'flaeche');
    assert.strictEqual(JSON.stringify(a), vorher);
    // leer = Vorgabe
    assert.strictEqual(A.setFeld(a, 'nutzbarAnteil', '').ok, true);
    assert.strictEqual(a.nutzbarAnteil, null);
    near(a.kWp, 400 * 0.75 * 0.22, 1e-9);
    // Investition je kWp folgt der ermittelten Leistung
    assert.strictEqual(a.investGesamt, Math.round(a.investEURkWp * a.kWp));
});

test('#35 Plausibilität im kWp-Modus: Warnung über dem Flächenpotenzial, Kennwert kWp/m²', () => {
    const { PVCPV: A } = loadPVC();
    const a = A.createAnlage('schraegdach', { kWp: 50 });
    assert.strictEqual(A.plausibilitaet(a), null, 'ohne Fläche keine Prüfung');
    A.setFeld(a, 'flaeche', 500);
    let p = A.plausibilitaet(a);
    near(p.kWpJeM2, 0.1, 1e-12);
    assert.ok(!p.ueberTyp && !p.ueberMax);
    A.setFeld(a, 'kWp', 120);
    p = A.plausibilitaet(a);
    assert.ok(p.ueberMax, 'über max ' + p.potenzial.max);
    A.setFeld(a, 'leistungModus', 'flaeche');
    assert.strictEqual(A.plausibilitaet(a), null, 'im Flächenmodus nicht nötig');
});

test('#35 Migration: alte Eingaben ohne leistungModus laden unverändert; Export → Import identisch', () => {
    const { PVC } = loadPVC();
    assert.ok(PVC.SCHEMA_VERSION >= 2);
    const alt = { schemaVersion: 1, values: {}, anlagen: [{ id: 'x1', name: 'Dach', typ: 'schraegdach', kWp: 210, neigung: 35, azimut: 0 }] };
    const s = PVC.migrateState(alt);
    assert.strictEqual(s.schemaVersion, PVC.SCHEMA_VERSION);
    assert.strictEqual(s.anlagen[0].leistungModus, 'kwp');
    assert.strictEqual(s.anlagen[0].kWp, 210);
    assert.strictEqual(s.anlagen[0].flaeche, 0);
    // Export → Import
    const st = PVC.createDefaultState();
    st.anlagen = [s.anlagen[0]];
    const { PVCPV: A } = loadPVC();
    const f = A.createAnlage('flachdach_sued', { name: 'Halle' });
    A.setFeld(f, 'leistungModus', 'flaeche'); A.setFeld(f, 'flaeche', 1500); A.setFeld(f, 'verschattungswinkel', 20);
    st.anlagen.push(JSON.parse(JSON.stringify(f)));
    const exp = PVC.buildExport(st);
    const imp = PVC.migrateState(JSON.parse(JSON.stringify(exp)));
    assert.strictEqual(JSON.stringify(imp.anlagen), JSON.stringify(st.anlagen));
    // Beispielprojekte (schemaVersion 1) laden weiter
    for (const fn of fs.readdirSync('data/beispiele').filter(x => /\.json$/.test(x) && x !== 'index.json')) {
        const b = JSON.parse(fs.readFileSync('data/beispiele/' + fn, 'utf8'));
        const m = PVC.migrateState(b.eingaben);
        assert.ok(m.anlagen.every(a => a.leistungModus === 'kwp'), fn);
    }
});

test('#35 Szenarien: Spanne der Flächenschätzung verschiebt Worst/Best; ohne Flächenanlage unverändert', () => {
    const ctx = loadPVC({}, PVF);
    const { PVC, PVCMath: M, PVCParams: P, PVCPV: A } = ctx;
    const s = PVC.createDefaultState();
    const f = A.createAnlage('flachdach_sued', { name: 'Halle' });
    A.setFeld(f, 'leistungModus', 'flaeche'); A.setFeld(f, 'flaeche', 3000);
    s.anlagen = [f];
    const sp = A.flaechenSpanne(f);
    const mit = M.computeAll(s, { cache: {} }).wirtschaft;
    near(mit.flaechenSpanne.worst.kWp, sp.min, 1e-9); near(mit.flaechenSpanne.best.kWp, sp.max, 1e-9);
    const pv = mit.varianten.find(x => x.id === 'pv');
    assert.ok(pv.szenarien.worst.kapitalwert < pv.szenarien.likely.kapitalwert && pv.szenarien.likely.kapitalwert < pv.szenarien.best.kapitalwert);
    P.setValue(s, 'wi_sz_flaeche', false);
    const ohne = M.computeAll(s, { cache: {} }).wirtschaft;
    assert.strictEqual(ohne.flaechenSpanne, null);
    const pv0 = ohne.varianten.find(x => x.id === 'pv');
    near(pv0.szenarien.likely.kapitalwert, pv.szenarien.likely.kapitalwert, 1e-6, 'Likely unverändert');
    assert.ok(pv.szenarien.worst.kapitalwert < pv0.szenarien.worst.kapitalwert, 'Worst sinkt mit der Spanne');
    assert.ok(pv.szenarien.best.kapitalwert > pv0.szenarien.best.kapitalwert, 'Best steigt mit der Spanne');
    // Investition der Worst-Variante enthält die kleinere Leistung
    const W = ctx.PVCWirtschaft;
    const mW = W.szenario(pv.modell, P.getAllValues ? P.getAllValues(s) : s.values, 'worst');
    assert.ok(mW.kWp < pv.modell.kWp);
    // Parameter nur relevant, wenn eine aktive Teilanlage im Flächenmodus existiert
    assert.ok(P.isRelevant(s, 'wi_sz_flaeche'));
    f.leistungModus = 'kwp';
    assert.ok(!P.isRelevant(s, 'wi_sz_flaeche'));
});
