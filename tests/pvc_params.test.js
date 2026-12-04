'use strict';
/* #4 – Parameter-Modell mit Kategorien, Überschreiben, Umlagen je Jahr */
const { loadScripts, near, assert } = require('./helpers');

function load() { return loadScripts(['valeri_core.js', 'pv_campus_params.js', 'pv_campus_math.js', 'pv_campus.js']); }

test('Jede Definition hat Label, Kategorie, Quelle und Stand', () => {
    const { PVCParams: P, PVC } = load();
    const s = PVC.createDefaultState();
    for (const p of P.PARAMS) {
        assert.ok(p.label, p.id + ' Label');
        assert.ok(P.CATEGORIES[p.category], p.id + ' Kategorie');
        assert.ok(P.resolve(p.source, s), p.id + ' Quelle');
        assert.ok(P.resolve(p.asOf, s), p.id + ' Stand');
        assert.ok(P.GROUPS[p.group], p.id + ' Gruppe ' + p.group + ' hat Überschrift');
        if (p.type === 'number') assert.ok(p.unit !== undefined, p.id + ' Einheit');
    }
});

test('Umlagen 2026 entsprechen den Festlegungen in CLAUDE.md', () => {
    const { PVCParams: P, PVC } = load();
    const s = PVC.createDefaultState();
    const v = P.getValues(s);
    assert.strictEqual(v.preisjahr, 2026);
    near(v.ul_stromsteuer, 2.05, 1e-12); near(v.ul_kwkg, 0.446, 1e-12); near(v.ul_offshore, 0.941, 1e-12);
    near(v.ul_aufschlag_a, 1.559, 1e-12); near(v.ul_aufschlag_b, 0.050, 1e-12); near(v.ul_ka_sonder, 0.11, 1e-12);
    assert.strictEqual(v.ul_staffelgrenze, 1000000);
});

test('Preisjahr 2027 wechselt die Umlagen-Vorgaben samt Quelle und Stand', () => {
    const { PVCParams: P, PVC } = load();
    const s = PVC.createDefaultState();
    P.setValue(s, 'preisjahr', '2027');
    near(P.getValue(s, 'ul_kwkg'), 0.451, 1e-12);
    near(P.getValue(s, 'ul_offshore'), 1.143, 1e-12);
    near(P.getValue(s, 'ul_aufschlag_a'), 2.027, 1e-12);
    assert.match(P.getSource(s, 'ul_kwkg').source, /2027/);
    assert.strictEqual(P.getSource(s, 'ul_kwkg').asOf, '2026-10');
    const u = P.umlagenFuerJahr(2031);
    assert.strictEqual(u.fortgeschrieben, true);
    assert.strictEqual(u.jahr, 2027);
});

test('Gesetzliche Werte sind gesperrt und nur per Überschreiben änderbar', () => {
    const { PVCParams: P, PVC } = load();
    const s = PVC.createDefaultState();
    const r = P.setValue(s, 'ul_stromsteuer', 0.05);
    assert.strictEqual(r.ok, false);
    near(P.getValue(s, 'ul_stromsteuer'), 2.05, 1e-12);
    P.startOverride(s, 'ul_stromsteuer', 'Erlaubnis nach § 9b StromStG', '2026-11-30');
    assert.ok(P.setValue(s, 'ul_stromsteuer', '0,05').ok);
    near(P.getValue(s, 'ul_stromsteuer'), 0.05, 1e-12);
    assert.strictEqual(P.getStatus(s, 'ul_stromsteuer'), 'ueberschrieben');
    const src = P.getSource(s, 'ul_stromsteuer');
    assert.strictEqual(src.source, 'Erlaubnis nach § 9b StromStG');
    // Überschreibung bleibt beim Jahreswechsel bestehen
    P.setValue(s, 'preisjahr', 2027);
    near(P.getValue(s, 'ul_stromsteuer'), 0.05, 1e-12);
    P.resetValue(s, 'ul_stromsteuer');
    near(P.getValue(s, 'ul_stromsteuer'), 2.05, 1e-12);
    assert.strictEqual(P.getStatus(s, 'ul_stromsteuer'), 'vorgabe');
});

test('Report-Zeilen: jeder Wert mit Kategorie, Quelle, Stand und Status', () => {
    const { PVCParams: P, PVC } = load();
    const s = PVC.createDefaultState();
    P.startOverride(s, 'ul_ka_sonder');
    P.setValue(s, 'ul_ka_sonder', 0.2);
    const rows = P.reportRows(s);
    assert.strictEqual(rows.length, P.PARAMS.filter(p => p.report !== false && P.isRelevant(s, p.id)).length);
    for (const r of rows) {
        assert.ok(r.categoryLabel && r.source && r.asOf, r.id);
    }
    const ka = rows.find(r => r.id === 'ul_ka_sonder');
    assert.strictEqual(ka.statusLabel, 'überschrieben');
    assert.strictEqual(ka.defaultDisplay, '0,11');
    assert.strictEqual(ka.display, '0,2');
});

test('Validierung und Zahlen mit Dezimalkomma', () => {
    const { PVCParams: P } = load();
    const p = P.def('ul_kwkg');
    assert.strictEqual(P.parseValue(p, '0,451'), 0.451);
    assert.strictEqual(P.parseValue(p, 'abc'), null);
    assert.ok(P.validate(p, -1));
    assert.strictEqual(P.validate(p, 1), null);
    assert.throws(() => P.def('gibtsnicht'), /Unbekannter Parameter/);
    assert.throws(() => P.register([{ id: 'preisjahr', category: 'annahme' }]), /doppelt/);
});

test('Überschreibungen überleben Export → Import', () => {
    const { PVCParams: P, PVC } = load();
    const s = PVC.createDefaultState();
    P.startOverride(s, 'ul_offshore', 'Test', '2026-12-01');
    P.setValue(s, 'ul_offshore', 1.0);
    P.setSource(s, 'preisjahr', 'Abstimmung mit Auftraggeber', '2026-12-04');
    const t = PVC.deserializeState(JSON.stringify(PVC.buildExport(s)));
    near(P.getValue(t, 'ul_offshore'), 1.0, 1e-12);
    assert.strictEqual(P.getSource(t, 'preisjahr').source, 'Abstimmung mit Auftraggeber');
});
