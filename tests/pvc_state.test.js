'use strict';
/* #2 – Grundgerüst: Zustand, Persistenz, Export/Import mit schemaVersion */
const { loadScripts, assert } = require('./helpers');

function load() { return loadScripts(['valeri_core.js', 'pv_campus_params.js', 'pv_campus_math.js', 'pv_campus.js']); }

test('Ausgangszustand hat schemaVersion und alle Bereiche', () => {
    const { PVC } = load();
    const s = PVC.createDefaultState();
    assert.strictEqual(s.schemaVersion, PVC.SCHEMA_VERSION);
    for (const k of ['values', 'overrides', 'anlagen', 'szenarien', 'ui']) assert.ok(k in s, k);
    assert.strictEqual(PVC.STORAGE_KEY, 'valeri_pvc_inputs');
});

test('Export → Import ergibt identischen Zustand', () => {
    const { PVC } = load();
    const s = PVC.createDefaultState();
    s.values = { lg_verbrauch: 2200000, lg_peak: 690, lg_name: 'Kaserne „Süd“ & Co.' };
    s.overrides = { ul_stromsteuer: { value: 1.5, source: 'Test', asOf: '2026-12-01' } };
    s.anlagen = [{ id: 'a1', name: 'Dach A', kWp: 250, neigung: 30, azimut: 0 }];
    s.ui.activeTab = 'tab-netz';
    const exported = JSON.stringify(PVC.buildExport(s, new Date('2026-12-04T10:00:00Z')));
    const imported = PVC.deserializeState(exported);
    assert.strictEqual(JSON.stringify(imported), JSON.stringify(PVC.normalizeState(s)));
    // auch ohne Export-Hülle (localStorage-Format)
    assert.strictEqual(JSON.stringify(PVC.deserializeState(PVC.serializeState(s))), JSON.stringify(PVC.normalizeState(s)));
});

test('Import lehnt neuere schemaVersion und Unsinn ab', () => {
    const { PVC } = load();
    assert.throws(() => PVC.migrateState({ schemaVersion: 99 }), /neueren Version/);
    assert.throws(() => PVC.migrateState([1, 2]), /Ungültiges Format/);
    assert.throws(() => PVC.deserializeState('{kein json'));
});

test('Fehlende Felder werden ergänzt, unbekannter Tab korrigiert', () => {
    const { PVC } = load();
    const s = PVC.migrateState({ values: { lg_peak: 500 }, ui: { activeTab: 'gibtsnicht' } });
    assert.strictEqual(s.values.lg_peak, 500);
    assert.strictEqual(s.ui.activeTab, 'tab-liegenschaft');
    assert.ok(Array.isArray(s.anlagen));
    assert.strictEqual(s.schemaVersion, PVC.SCHEMA_VERSION);
});

test('Persistenz: Speichern und Laden über localStorage-Key valeri_pvc_inputs', () => {
    const store = {};
    const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    const ctx = loadScripts(['valeri_core.js', 'pv_campus_params.js', 'pv_campus_math.js', 'pv_campus.js'], { localStorage: ls });
    const s = ctx.PVC.createDefaultState();
    s.values.lg_peak = 777;
    ctx.PVC.setState(s);
    assert.ok(store.valeri_pvc_inputs, 'gespeichert');
    assert.ok(!('valeri_inputs' in store), 'Startseiten-Key unberührt');
    assert.strictEqual(ctx.PVC.deserializeState(store.valeri_pvc_inputs).values.lg_peak, 777);
});

test('Seite bindet alle Moduldateien ein', () => {
    const fs = require('fs'), path = require('path');
    const html = fs.readFileSync(path.join(__dirname, '..', 'pv-campus.html'), 'utf8');
    for (const f of ['valeri_core.js', 'pv_campus_params.js', 'pv_campus_math.js', 'pv_campus_lastgang.js', 'pv_campus.js', 'pv_campus_ui.js', 'pv_campus.css', 'style.css']) assert.ok(html.includes(f), f);
    for (const t of ['1. Liegenschaft', '2. Standort &amp; Netz', '3. Erzeugung', '4. Speicher', '5. Preise &amp; Abgaben', '6. Ergebnisse', '7. Sensitivität']) assert.ok(html.includes(t), t);
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(index.includes("pv-campus.html"), 'Button auf der Startseite');
});
