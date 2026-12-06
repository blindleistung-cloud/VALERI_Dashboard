'use strict';
/* Rechenstand-Leiste: Eingabe → Neuberechnung nachweisen; Eckwerte und ihre Änderung */
const fs = require('fs');
const { loadPVC, assert } = require('./helpers');

const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const warte = ms => new Promise(r => setTimeout(r, ms));

test('Eingabe an einer Teilanlage: sofort „ausstehend“, nach der Verzögerung neu gerechnet, Eckwerte geändert', async () => {
    const { PVC, PVCMath: M } = loadPVC({}, PVF);
    PVC.setState(PVC.createDefaultState(), { save: false });
    PVC.recalculate();
    const nr0 = PVC.getRechenstand().nr;
    const alt = M.eckwerte(PVC.getResults());
    const kwp0 = alt.find(x => x.id === 'kwp').wert;
    assert.ok(kwp0 > 0, 'Ausgangszustand hat PV');

    let gemeldet = 0;
    PVC.onPending(() => { gemeldet++; });
    const id = PVC.getState().anlagen[0].id;
    assert.ok(PVC.updateAnlage(id, 'kWp', kwp0 + 150).ok);
    assert.strictEqual(gemeldet, 1, 'Eingabe sofort gemeldet');
    assert.strictEqual(PVC.getRechenstand().ausstehend, true);
    assert.strictEqual(PVC.getRechenstand().nr, nr0, 'noch nicht gerechnet (Verzögerung)');

    await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    const rs = PVC.getRechenstand();
    assert.strictEqual(rs.nr, nr0 + 1, 'genau eine Neuberechnung');
    assert.strictEqual(rs.ausstehend, false);
    assert.ok(rs.zeit && rs.dauerMs >= 0);

    const neu = M.eckwerte(PVC.getResults());
    const vgl = M.eckwerteVergleich(alt, neu);
    assert.strictEqual(neu.find(x => x.id === 'kwp').wert, kwp0 + 150);
    assert.ok(Math.abs(vgl.kwp.delta - 150) < 1e-9);
    for (const k of ['kwp', 'ertrag', 'kw']) assert.ok(vgl[k].geaendert, k + ' geändert');
    assert.ok(vgl.ertrag.delta > 0 && vgl.kw.delta !== 0);
});

test('Mehrere schnelle Eingaben werden zu einer Neuberechnung zusammengefasst', async () => {
    const { PVC } = loadPVC({}, PVF);
    PVC.setState(PVC.createDefaultState(), { save: false });
    PVC.recalculate();
    const nr0 = PVC.getRechenstand().nr;
    const id = PVC.getState().anlagen[0].id;
    for (const v of [3, 30, 300]) PVC.updateAnlage(id, 'kWp', v);         // „3“, „30“, „300“ getippt
    await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    assert.strictEqual(PVC.getRechenstand().nr, nr0 + 1);
    assert.strictEqual(PVC.getResults().erzeugung.kWp, 300);
});

test('Eckwerte: Änderung zählt erst in der angezeigten Genauigkeit; fehlende Werte sind null', () => {
    const { PVCMath: M } = loadPVC();
    const a = [{ id: 'kw', wert: 1000.2, nachkomma: 0 }, { id: 'ev', wert: 50.04, nachkomma: 1 }];
    const b = [{ id: 'kw', wert: 1000.4, nachkomma: 0 }, { id: 'ev', wert: 50.06, nachkomma: 1 }];
    const v = M.eckwerteVergleich(a, b);
    assert.strictEqual(v.kw.geaendert, false);
    assert.strictEqual(v.ev.geaendert, true);
    const leer = M.eckwerte({});
    assert.deepStrictEqual(Array.from(leer, x => x.id), ['kwp', 'ertrag', 'ev', 'kw', 'grenze']);
    assert.ok(leer.every(x => x.wert === null));
});

test('Ungültiges Lastprofil: Bilanz und Wirtschaftlichkeit fehlen, Rechenlücken nennen den Grund', () => {
    const { PVC, PVCParams: P, PVCMath: M } = loadPVC({}, PVF);
    const s = PVC.createDefaultState();
    assert.deepStrictEqual(Array.from(M.rechenluecken(M.computeAll(s, { cache: {} }))), [], 'Ausgangszustand vollständig');
    P.setValue(s, 'lg_verbrauch', 100000);                                   // < Grundlast 140 kW × 8.760 h
    const r = M.computeAll(s, { cache: {} });
    assert.strictEqual(r.lastprofil.ok, false);
    assert.ok(!r.bilanz && !r.wirtschaft);
    const l = M.rechenluecken(r);
    assert.match(l[0], /Lastprofil \(Tab 1\) ungültig – Der Jahresverbrauch ist kleiner als Grundlast/);
    assert.ok(l.includes('Energiebilanz fehlt') && l.includes('Wirtschaftlichkeit fehlt'));
    // Eckwerte: PV-Werte bleiben, Bilanz- und Wirtschaftswerte sind null (werden nicht als alter Stand gezeigt)
    const e = M.eckwerte(r);
    assert.ok(e.find(x => x.id === 'kwp').wert > 0);
    for (const k of ['ev', 'kw', 'grenze']) assert.strictEqual(e.find(x => x.id === k).wert, null, k);
});
