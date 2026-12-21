'use strict';
/* #50 – Zukünftiger Strombedarf: Grundgerüst, Zustand, Export/Import mit schemaVersion */
const fs = require('fs');
const path = require('path');
const { loadSB, ROOT, assert } = require('./helpers');

test('Ausgangszustand: schemaVersion, eigener Speicher-Key, alle Bereiche', () => {
    const { SB } = loadSB();
    const s = SB.createDefaultState();
    assert.strictEqual(s.schemaVersion, SB.SCHEMA_VERSION);
    assert.strictEqual(SB.STORAGE_KEY, 'valeri_sb_inputs');
    for (const k of ['values', 'overrides', 'sources', 'basis', 'verbraucher', 'uebergabe', 'ui']) assert.ok(k in s, k);
    assert.strictEqual(s.ui.szenario, 'likely');
    assert.deepStrictEqual(Array.from(SB.TABS), ['tab-basis', 'tab-verbraucher', 'tab-waerme', 'tab-ausbau', 'tab-diagramme', 'tab-uebergabe']);
});

test('Export → Import ergibt denselben Zustand', () => {
    const { SB } = loadSB();
    const s = SB.createDefaultState();
    s.values = { lg_verbrauch: 1800000, lg_peak: 520 };
    s.sources = { lg_peak: { source: 'RLM 2025', asOf: '2026-01-31' } };
    s.ui.szenario = 'worst';
    s.ui.activeTab = 'tab-ausbau';
    const exp = SB.buildExport(s, new Date('2026-12-21T10:00:00Z'));
    assert.strictEqual(exp.app, SB.APP_ID);
    assert.strictEqual(exp.exportedAt, '2026-12-21T10:00:00.000Z');
    const back = SB.migrateState(JSON.parse(JSON.stringify(exp)));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(SB.normalizeState(s))));
    assert.deepStrictEqual(JSON.parse(SB.serializeState(back)), JSON.parse(SB.serializeState(SB.deserializeState(SB.serializeState(s)))));
});

test('Fremde und neuere Dateien werden mit Meldung abgewiesen', () => {
    const { SB } = loadSB();
    assert.throws(() => SB.migrateState({ app: 'VALERI PV-Campus Analysator', inputs: {} }), /PV-Campus/);
    assert.throws(() => SB.migrateState({ app: 'Etwas anderes', inputs: {} }), /nicht von dieser Seite/);
    assert.throws(() => SB.migrateState({ schemaVersion: SB.SCHEMA_VERSION + 1 }), /neueren Version/);
    assert.throws(() => SB.migrateState([1, 2]), /kein JSON-Objekt/);
});

test('Unvollständiger Zustand wird ergänzt, ungültige UI-Werte korrigiert', () => {
    const { SB } = loadSB();
    const s = SB.migrateState({ values: { lg_peak: 400 }, ui: { activeTab: 'gibt-es-nicht', szenario: 'mittel' }, verbraucher: 'kaputt' });
    assert.strictEqual(s.values.lg_peak, 400);
    assert.strictEqual(s.ui.activeTab, 'tab-basis');
    assert.strictEqual(s.ui.szenario, 'likely');
    assert.ok(Array.isArray(s.verbraucher));
    assert.strictEqual(s.basis, null);
});

test('Seite lädt alle Skripte, die die Tests laden, und ist auf der Startseite verlinkt', () => {
    const html = fs.readFileSync(path.join(ROOT, 'strombedarf.html'), 'utf8');
    for (const f of ['pv_campus_params.js', 'pv_campus_netz.js', 'pv_campus_lastgang.js', 'sb_params.js', 'sb_math.js', 'strombedarf.js', 'sb_ui.js']) {
        assert.ok(html.includes('<script src="' + f + '"></script>'), f);
    }
    const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.ok(index.includes("strombedarf.html"), 'Startseite verlinkt die Seite');
});
