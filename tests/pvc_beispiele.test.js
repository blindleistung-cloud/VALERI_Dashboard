'use strict';
/* #28 – Beispielprojekte: Datensätze, reproduzierbarer Lastgang, Zustand (Aussagen der Beispiele: #22) */
const fs = require('fs');
const { loadPVC, readJSON, assert } = require('./helpers');

const ctx = loadPVC();
const { PVC, PVCBeispiele: B, PVCParams: P } = ctx;

test('#28 Index und drei Beispiel-Datensätze mit Steckbrief, Kennzeichnung und schemaVersion', () => {
    const idx = readJSON('data/beispiele/index.json');
    assert.strictEqual(idx.beispiele.length, 3);
    for (const e of idx.beispiele) {
        const b = readJSON('data/' + e.datei + '.json');
        assert.strictEqual(b.id, e.id);
        assert.strictEqual(b.kennzeichnung, 'Beispielprojekt – fiktive Liegenschaft, keine reale Planung');
        assert.ok(b.eingaben && b.eingaben.schemaVersion >= 1 && b.eingaben.inputs, 'Eingaben im Export-Format');
        const sb = b.steckbrief;
        assert.ok(sb.ausgangslage && sb.ergebnis && sb.kippt && sb.stellschrauben.length === 3, e.id + ' Steckbrief');
        assert.ok(fs.existsSync('data/' + e.datei + '.js'), 'Spiegel ' + e.datei);
    }
});

test('#28 Lastgang: 35.040 Viertelstundenwerte, mit festem Seed reproduzierbar, Seed ändert das Profil', () => {
    const b = readJSON('data/beispiele/beispiel3.json');
    const a1 = B.lastgang(b.lastgang), a2 = B.lastgang(b.lastgang);
    assert.strictEqual(a1.length, 35040);
    assert.ok(a1.every((x, i) => x === a2[i] && x >= 0));
    const a3 = B.lastgang(Object.assign({}, b.lastgang, { seed: b.lastgang.seed + 1 }));
    assert.ok(a1.some((x, i) => x !== a3[i]));
    // Spitzen: höchstens eine je Tag und Art – Jahreshöchstleistung ≈ Grund- + Tageslast + Spitze
    const max = Math.max(...a1), g = b.lastgang;
    assert.ok(max < (g.grundlastKW * (1 + g.winter) + g.tagKW * 1.1 + g.spitzen[0].kw) * 1.15, 'keine überlagerten Spitzen: ' + max);
});

test('#28 Zustand: Lastgang wie importiert, Kennzahlen übernommen, Kennzeichnung im Zustand, Export → Import unverändert', () => {
    const b = readJSON('data/beispiele/beispiel1.json');
    const z = B.zustand(b, PVC);
    const v = P.getValues(z.state);
    assert.strictEqual(v.lg_lastquelle, 'lastgang');
    assert.strictEqual(z.state.lastgang.id, z.lastgang.id);
    assert.strictEqual(Math.round(z.state.lastgang.stats.energieKWh), v.lg_verbrauch);
    assert.strictEqual(z.state.beispiel.id, 'beispiel1');
    assert.ok(v.netz_vnb_werte, 'Folienwerte als VNB-Preisblatt');
    const wieder = PVC.migrateState(JSON.parse(JSON.stringify(PVC.buildExport(z.state))));
    assert.strictEqual(JSON.stringify(wieder), JSON.stringify(PVC.migrateState(z.state)));
});
