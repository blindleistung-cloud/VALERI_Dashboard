'use strict';
/* Einfacher Modus / Expertenmodus (#32): Einstufung, Modus nur in state.ui, kein Einfluss auf das Ergebnis */
const fs = require('fs');
const { loadPVC, assert } = require('./helpers');

const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));

/** Vergleichbare Fassung eines Rechenergebnisses: Zahlenreihen als Summe und Länge. */
function fingerabdruck(r) {
    return JSON.stringify(r, (k, v) => {
        if (ArrayBuffer.isView(v)) { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]; return ['reihe', v.length, s]; }
        if (typeof v === 'function') return undefined;
        if (k === 'erstellt') return undefined;                                        // Zeitstempel der Monte-Carlo-Übergabe
        return v;
    });
}

test('Einstufung: jeder Parameter und jedes Teilanlagenfeld hat eine Stufe; die Liste „einfach“ nennt nur vorhandene Parameter', () => {
    const { PVCParams: P, PVCPV: A } = loadPVC();
    for (const p of P.PARAMS) assert.ok(P.STUFEN.includes(p.stufe), p.id + ': ' + p.stufe);
    for (const id of P.EINFACH) assert.strictEqual(P.stufeOf(id), 'einfach', id);
    for (const f of A.FELDER) assert.ok(P.STUFEN.includes(f.stufe), 'Feld ' + f.key);
    // Vorschlag aus dem Issue
    for (const id of ['lg_verbrauch', 'lg_peak', 'lg_grundlast', 'netz_regelzone', 'netz_vnb_werte', 'sp_aktiv', 'sp_kapazitaet',
        'sp_ladeleistung', 'sp_entladeleistung', 'pr_energie', 'pr_einspeise_art', 'wi_zinsmodell', 'wi_laufzeit']) {
        assert.strictEqual(P.stufeOf(id), 'einfach', id);
    }
    for (const id of ['ul_stromsteuer', 'pr_st_energie', 'sp_wirkungsgrad', 'sp_peak_sicherheit', 'wi_sz_energie_w', 'lg_profiltyp']) {
        assert.ok(P.istExperte(id), id);
    }
    assert.deepStrictEqual(Array.from(A.FELDER.filter(f => f.stufe === 'einfach'), f => f.key),
        ['name', 'typ', 'leistungModus', 'kWp', 'flaeche', 'flaecheBezug', 'neigung', 'azimut', 'investModus', 'investEURkWp', 'investGesamt']);
    // ganze Abschnitte
    for (const g of ['lg.stamm', 'lg.anschluss', 'preise.umlagen', 'preise.steigerung', 'preise.steuer', 'wi.kosten', 'wi.szenarien']) {
        assert.ok(P.gruppeNurExperte(g), g);
    }
    for (const g of ['lg.last', 'netz.gebiet', 'sp.grund', 'sp.strategie', 'preise.energie', 'wi.grund']) assert.ok(!P.gruppeNurExperte(g), g);
});

test('Im einfachen Modus sind höchstens ein Drittel der Eingabefelder sichtbar (Ausgangszustand mit und ohne Speicher)', () => {
    const { PVC, PVCParams: P, PVCPV: A } = loadPVC();
    for (const sp of [false, true]) {
        const s = PVC.createDefaultState();
        P.setValue(s, 'sp_aktiv', sp);
        const alle = P.PARAMS.filter(p => !p.hidden && P.isRelevant(s, p.id));
        const felder = A.FELDER.filter(f => f.key !== 'investGesamt');                 // je nach Investitionsart eines der beiden Felder
        const gesamt = alle.length + s.anlagen.length * felder.length;
        const einfach = alle.filter(p => p.stufe === 'einfach').length + s.anlagen.length * felder.filter(f => f.stufe === 'einfach').length;
        assert.ok(einfach / gesamt <= 1 / 3 + 1e-9, `Speicher ${sp}: ${einfach} von ${gesamt} sichtbar`);
    }
});

test('Modus liegt nur in state.ui: Vorgabe „einfach“, ungültige Werte werden ersetzt, Export trägt ihn nur unter ui', () => {
    const { PVC } = loadPVC();
    const d = PVC.createDefaultState();
    assert.strictEqual(d.ui.modus, 'einfach');
    assert.strictEqual(PVC.normalizeState({ ui: {} }).ui.modus, 'einfach', 'erster Aufruf ohne gespeicherten Modus');
    assert.strictEqual(PVC.normalizeState({ ui: { modus: 'xyz' } }).ui.modus, 'einfach');
    assert.strictEqual(PVC.normalizeState({ ui: { modus: 'experte' } }).ui.modus, 'experte');
    const s = PVC.normalizeState({ ui: { modus: 'experte' } });
    const ex = PVC.buildExport(s);
    assert.strictEqual(ex.inputs.ui.modus, 'experte');
    assert.ok(!('modus' in ex.inputs.values));
    // gespeicherte Eingaben aus der Zeit vor #32 (ohne Modus) lassen sich laden
    assert.strictEqual(PVC.deserializeState(JSON.stringify({ schemaVersion: 1, values: {}, ui: { activeTab: 'tab-netz' } })).ui.modus, 'einfach');
});

test('Umschalten ändert kein Ergebnis und löst keine Neuberechnung aus', () => {
    const { PVC, PVCParams: P, PVCMath: M } = loadPVC({}, PVF);
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    P.setValue(s, 'pr_st_energie', 3);                                              // ein Expertenwert weicht ab
    const e = JSON.parse(JSON.stringify(s)); e.ui.modus = 'experte';
    const rE = M.computeAll(s, { cache: {} }), rX = M.computeAll(e, { cache: {} });
    assert.strictEqual(fingerabdruck(rE), fingerabdruck(rX), 'computeAll identisch');

    PVC.setState(s, { save: false, modusUebernehmen: true });
    const nr = PVC.getRechenstand().nr, vorher = PVC.getResults();
    let rufe = 0;
    PVC.onModus(() => { rufe++; });
    assert.strictEqual(PVC.setModus('experte'), true);
    assert.strictEqual(PVC.getModus(), 'experte');
    assert.strictEqual(PVC.setModus('einfach'), true);
    assert.strictEqual(PVC.setModus('unbekannt'), false);
    assert.strictEqual(PVC.getModus(), 'einfach');
    assert.strictEqual(rufe, 2);
    assert.strictEqual(PVC.getRechenstand().nr, nr, 'keine Neuberechnung');
    assert.strictEqual(PVC.getResults(), vorher, 'Ergebnis unverändert');
    assert.strictEqual(P.getValue(PVC.getState(), 'pr_st_energie'), 3, 'Expertenwert bleibt erhalten');
});

test('Import, Beispielprojekt und Zurücksetzen behalten den gewählten Modus', () => {
    const { PVC } = loadPVC();
    PVC.setState(PVC.createDefaultState(), { save: false });
    PVC.setModus('experte');
    const fremd = PVC.createDefaultState();                                          // Datei aus dem einfachen Modus
    PVC.setState(fremd, { save: false });
    assert.strictEqual(PVC.getModus(), 'experte');
    PVC.setState(fremd, { save: false, modusUebernehmen: true });
    assert.strictEqual(PVC.getModus(), 'einfach');
    PVC.setModus('experte');
    PVC.resetAll();
    assert.strictEqual(PVC.getModus(), 'experte');
});

test('Geänderte Expertenwerte werden erkannt – mit Tab, ohne einfache und ohne nicht wirksame Werte', () => {
    const { PVC, PVCParams: P, PVCPV: A } = loadPVC();
    const s = PVC.createDefaultState();
    assert.deepStrictEqual(Array.from(P.expertenAbweichungen(s)), []);
    P.setValue(s, 'lg_verbrauch', 1800000);                                         // einfach → kein Hinweis
    P.setValue(s, 'pr_st_energie', 3);
    P.setValue(s, 'lg_name', 'Liegenschaft Nord');
    P.startOverride(s, 'ul_stromsteuer', 'Test', '2026-12-01');
    P.setValue(s, 'sp_wirkungsgrad', 85);                                           // Speicher aus → wirkt nicht
    const l = P.expertenAbweichungen(s);
    assert.deepStrictEqual(Array.from(l, x => x.id).sort(), ['lg_name', 'pr_st_energie', 'ul_stromsteuer']);
    assert.strictEqual(l.find(x => x.id === 'pr_st_energie').tab, 'tab-preise');
    assert.strictEqual(l.find(x => x.id === 'lg_name').tab, 'tab-liegenschaft');
    assert.strictEqual(l.find(x => x.id === 'ul_stromsteuer').status, 'ueberschrieben');
    P.setValue(s, 'sp_aktiv', true);
    assert.ok(P.expertenAbweichungen(s).some(x => x.id === 'sp_wirkungsgrad' && x.tab === 'tab-speicher'));

    // Teilanlagen: Abweichung von der Vorgabe des Typs
    const a = A.createAnlage('flachdach_ow', { kWp: 300 });
    assert.deepStrictEqual(Array.from(A.expertenAbweichungen(a)), []);
    a.dcac = 1.25; a.verluste = 12; a.neigung = 12;                                  // Neigung ist einfach
    assert.deepStrictEqual(Array.from(A.expertenAbweichungen(a), f => f.key), ['dcac', 'verluste']);
    const b = A.createAnlage('carport');
    assert.strictEqual(A.expertenAbweichungen(Object.assign({}, b, { betriebEURkWpa: 15 })).length, 1, 'Betriebskosten-Vorgabe je Typ');
});

test('Report enthält in beiden Modi alle Parameter', () => {
    const { PVC, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    const e = JSON.parse(JSON.stringify(s)); e.ui.modus = 'experte';
    const a = P.reportRows(s), b = P.reportRows(e);
    assert.strictEqual(a.length, b.length);
    assert.ok(a.some(r => r.id === 'ul_stromsteuer') && a.some(r => r.id === 'wi_sz_energie_w'), 'Expertenparameter im Report');
});
