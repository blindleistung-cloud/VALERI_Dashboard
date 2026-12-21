'use strict';
/* #52 – Verbraucher-Verwaltung: Typen, Startjahr, Aktiv-Schalter, Duplizieren, Bezugsjahr */
const { loadSB, assert } = require('./helpers');

test('Jeder Typ lässt sich anlegen und hat Bezeichnung, Startjahr, Aktiv-Schalter', () => {
    const { SBVerbraucher: V } = loadSB();
    assert.deepStrictEqual(Array.from(V.TYP_ORDER), ['waermepumpe', 'emob', 'gebaeude', 'sonstige']);
    for (const typ of V.TYP_ORDER) {
        const v = V.createVerbraucher(typ);
        assert.strictEqual(v.typ, typ);
        assert.ok(v.id && v.name);
        assert.strictEqual(v.aktiv, true);
        assert.strictEqual(v.startjahr, V.JAHR_START);
    }
    assert.throws(() => V.createVerbraucher('atomkraftwerk'), /Unbekannter/);
});

test('Duplizieren erzeugt einen unabhängigen Verbraucher mit neuer ID', () => {
    const { SBVerbraucher: V } = loadSB();
    const a = V.createVerbraucher('emob', { name: 'Dienstfahrzeuge', startjahr: 2029 });
    const b = V.duplicate(a);
    assert.notStrictEqual(a.id, b.id);
    assert.strictEqual(b.name, 'Dienstfahrzeuge (Kopie)');
    assert.strictEqual(b.startjahr, 2029);
    V.setFeld(b, 'startjahr', '2031');
    assert.strictEqual(a.startjahr, 2029);
    assert.strictEqual(b.startjahr, 2031);
});

test('Normalisieren: unbekannte Typen fallen weg, ungültige Werte werden Vorgabe', () => {
    const { SBVerbraucher: V } = loadSB();
    assert.strictEqual(V.normalize({ typ: 'xyz' }), null);
    const v = V.normalize({ typ: 'gebaeude', startjahr: 'abc', aktiv: 0 });
    assert.strictEqual(v.startjahr, V.JAHR_START);
    assert.strictEqual(v.aktiv, false);
    assert.ok(v.id);
    const r = V.setFeld(v, 'startjahr', '1800');
    assert.ok(!r.ok && /Mindestens/.test(r.error));
    assert.strictEqual(v.startjahr, V.JAHR_START, 'ungültiges Startjahr wird nicht übernommen');
});

test('Werte außerhalb von min/max werden nicht übernommen, Rechnung bleibt beim letzten gültigen Wert', () => {
    const { SBVerbraucher: V } = loadSB();
    const v = V.createVerbraucher('sonstige', { startjahr: 2030 });
    const r = V.setFeld(v, 'startjahr', '2300');
    assert.ok(!r.ok && /Höchstens/.test(r.error));
    assert.strictEqual(v.startjahr, 2030);
    assert.strictEqual(r.value, 2030);
    const ok = V.setFeld(v, 'startjahr', '2031,4');
    assert.ok(ok.ok && ok.error === null);
    assert.strictEqual(v.startjahr, 2031);
    assert.deepStrictEqual(V.normalize(JSON.parse(JSON.stringify(v))).startjahr, 2031);
});

test('Inaktive Verbraucher zählen in keinem Ausbaujahr; Startjahr mit Szenario-Verschiebung', () => {
    const { SBVerbraucher: V } = loadSB();
    const v = V.createVerbraucher('sonstige', { startjahr: 2030 });
    assert.strictEqual(V.aktivImJahr(v, 2029), false);
    assert.strictEqual(V.aktivImJahr(v, 2030), true);
    assert.strictEqual(V.aktivImJahr(v, 2029, -1), true);
    v.aktiv = false;
    for (let j = 2027; j <= 2040; j++) assert.strictEqual(V.aktivImJahr(v, j), false);
});

test('Bezugsjahr: erstes Jahr, in dem alle aktiven Verbraucher in Betrieb sind (überschreibbar)', () => {
    const ctx = loadSB();
    const V = ctx.SBVerbraucher, P = ctx.PVCParams, SB = ctx.SB;
    const s = SB.createDefaultState();
    assert.strictEqual(P.getValue(s, 'sb_bezugsjahr'), 2027);
    s.verbraucher = [V.createVerbraucher('emob', { startjahr: 2029 }), V.createVerbraucher('waermepumpe', { startjahr: 2033 }), V.createVerbraucher('gebaeude', { startjahr: 2036, aktiv: false })];
    assert.strictEqual(P.getValue(s, 'sb_bezugsjahr'), 2033);
    P.setValue(s, 'sb_bezugsjahr', 2035);
    assert.strictEqual(P.getValue(s, 'sb_bezugsjahr'), 2035);
});

test('Verbraucher überstehen Export und Import', () => {
    const ctx = loadSB();
    const s = ctx.SB.createDefaultState();
    s.verbraucher = [ctx.SBVerbraucher.createVerbraucher('emob', { name: 'Ladepark Nord' })];
    const back = ctx.SB.migrateState(JSON.parse(JSON.stringify(ctx.SB.buildExport(s))));
    assert.strictEqual(back.verbraucher.length, 1);
    assert.strictEqual(back.verbraucher[0].name, 'Ladepark Nord');
    assert.strictEqual(back.verbraucher[0].id, s.verbraucher[0].id);
});
