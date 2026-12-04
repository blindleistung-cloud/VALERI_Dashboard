'use strict';
/* #11 – Teilanlagen: anlegen, duplizieren, löschen, aktiv/inaktiv, Ost-West, Export/Import */
const { loadPVC, near, assert } = require('./helpers');

test('Fünf Teilanlagen mit unterschiedlicher Ausrichtung: anlegen, speichern, exportieren, re-importieren', () => {
    const store = {};
    const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    const { PVC, PVCPV: A } = loadPVC({ localStorage: ls });
    const s = PVC.createDefaultState();
    s.anlagen = [];
    PVC.setState(s);
    const def = [
        ['schraegdach', { name: 'Stabsgebäude', kWp: 180, neigung: 35, azimut: -20 }],
        ['flachdach_sued', { name: 'Werkstatt', kWp: 320 }],
        ['flachdach_ow', { name: 'Unterkunft 3', kWp: 400 }],
        ['carport', { name: 'Carport Parkplatz Nord', kWp: 150, azimut: 15 }],
        ['fassade', { name: 'Fassade Halle 7', kWp: 60, azimut: 45 }]
    ];
    for (const [typ, o] of def) {
        const a = PVC.addAnlage(typ);
        for (const [k, v] of Object.entries(o)) assert.ok(PVC.updateAnlage(a.id, k, v).ok, k);
    }
    const st = PVC.getState();
    assert.strictEqual(st.anlagen.length, 5);
    assert.deepStrictEqual(Array.from(st.anlagen, a => a.azimut), [-20, 0, -90, 15, 45]);
    assert.deepStrictEqual(Array.from(st.anlagen, a => a.neigung), [35, 15, 10, 10, 90]);
    // gespeichert unter valeri_pvc_inputs
    assert.strictEqual(PVC.deserializeState(store.valeri_pvc_inputs).anlagen.length, 5);
    // Export → Import identisch
    const t = PVC.deserializeState(JSON.stringify(PVC.buildExport(st)));
    assert.strictEqual(JSON.stringify(t.anlagen), JSON.stringify(st.anlagen));
    near(A.summen(t.anlagen).kWp, 1110, 1e-9);
});

test('Duplizieren, Verschieben, Löschen, aktiv/inaktiv', () => {
    const { PVC, PVCPV: A } = loadPVC();
    const s = PVC.createDefaultState();
    PVC.setState(s, { save: false });
    const erste = PVC.getState().anlagen[0];
    assert.match(erste.name, /Beispiel/);
    const kopie = PVC.duplicateAnlage(erste.id);
    assert.notStrictEqual(kopie.id, erste.id);
    assert.strictEqual(kopie.kWp, erste.kWp);
    assert.match(kopie.name, /Kopie/);
    assert.strictEqual(PVC.getState().anlagen[1].id, kopie.id);
    PVC.moveAnlage(kopie.id, -1);
    assert.strictEqual(PVC.getState().anlagen[0].id, kopie.id);
    PVC.updateAnlage(kopie.id, 'aktiv', false);
    const sum = A.summen(PVC.getState().anlagen);
    assert.strictEqual(sum.anzahl, 2);
    assert.strictEqual(sum.aktiv, 1);
    near(sum.kWp, erste.kWp, 1e-9);
    PVC.deleteAnlage(kopie.id);
    assert.strictEqual(PVC.getState().anlagen.length, 1);
});

test('Ost-West als zwei Teilflächen mit halber Leistung', () => {
    const { PVCPV: A } = loadPVC();
    const a = A.createAnlage('flachdach_ow', { kWp: 400 });
    const tf = A.teilflaechen(a);
    assert.strictEqual(tf.length, 2);
    assert.deepStrictEqual(Array.from(tf, f => f.kWp), [200, 200]);
    assert.deepStrictEqual(Array.from(tf, f => f.azimut), [-90, 90]);
    a.azimut = -80;
    assert.deepStrictEqual(Array.from(A.teilflaechen(a), f => f.azimut), [-80, 100]);
    a.azimut = 120;
    assert.deepStrictEqual(Array.from(A.teilflaechen(a), f => f.azimut), [120, -60]);
    assert.strictEqual(A.teilflaechen(A.createAnlage('schraegdach')).length, 1);
});

test('Typwechsel setzt Ausrichtung und Kosten; Investition €/kWp ↔ gesamt; DC/AC', () => {
    const { PVCPV: A } = loadPVC();
    const a = A.createAnlage('schraegdach', { kWp: 200 });
    near(A.investition(a), 200 * 1000, 1e-9);
    A.setFeld(a, 'typ', 'freiflaeche');
    assert.strictEqual(a.neigung, 20);
    assert.strictEqual(a.investEURkWp, 700);
    near(A.investition(a), 140000, 1e-9);
    A.setFeld(a, 'investModus', 'gesamt');
    A.setFeld(a, 'investGesamt', 150000);
    near(A.investition(a), 150000, 1e-9);
    near(a.investEURkWp, 750, 1e-9);
    A.setFeld(a, 'kWp', 300);              // Gesamtbetrag bleibt, spezifisch sinkt
    near(A.investition(a), 150000, 1e-9);
    near(a.investEURkWp, 500, 1e-9);
    A.setFeld(a, 'dcac', 1.25);
    near(A.acLeistung(a), 240, 1e-9);
});

test('Ungültige Eingaben werden abgelehnt, Import normalisiert fehlerhafte Anlagen', () => {
    const { PVC, PVCPV: A } = loadPVC();
    const a = A.createAnlage('schraegdach');
    assert.strictEqual(A.setFeld(a, 'neigung', 120).ok, false);
    assert.strictEqual(A.setFeld(a, 'kWp', 'abc').ok, false);
    assert.strictEqual(A.setFeld(a, 'azimut', '-45,5').ok, true);
    near(a.azimut, -45.5, 1e-12);
    const s = PVC.migrateState({ anlagen: [{ typ: 'gibtsnicht', kWp: '50', neigung: 200 }, 'kaputt', null] });
    assert.strictEqual(s.anlagen.length, 1);
    assert.strictEqual(s.anlagen[0].typ, 'schraegdach');
    assert.strictEqual(s.anlagen[0].kWp, 50);
    assert.strictEqual(s.anlagen[0].neigung, 90);
    assert.ok(s.anlagen[0].id);
});

test('Erzeugertyp erweiterbar: jeder Typ verweist auf eine Erzeugerart mit Profilquelle', () => {
    const { PVCPV: A } = loadPVC();
    for (const k of A.TYP_ORDER) {
        assert.ok(A.TYPEN[k].art in A.ERZEUGER_ARTEN, k);
        assert.ok(A.TYPEN[k].investEURkWp > 0 && A.TYPEN[k].betriebEURkWpa > 0, k);
    }
});
