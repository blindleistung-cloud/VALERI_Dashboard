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
    assert.deepStrictEqual(Array.from(leer, x => x.id), ['variante', 'kwp', 'nelev', 'ertrag', 'ev', 'bd', 'ne', 'kw', 'grenze', 'amort']);
    assert.ok(leer.every(x => x.wert === null && !x.text));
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
    for (const k of ['ev', 'bd', 'ne', 'kw', 'grenze', 'amort']) assert.strictEqual(e.find(x => x.id === k).wert, null, k);
    assert.ok(!e.find(x => x.id === 'variante').text && !e.find(x => x.id === 'amort').text);
    // Sprungziele: jede Lücke nennt den Tab, in dem sie sich beheben lässt; Lastprofil führt zu Tab 1
    const d = M.rechenlueckenDetails(r);
    assert.deepStrictEqual(Array.from(d, x => x.text), Array.from(l));
    assert.strictEqual(d[0].tab, 'tab-liegenschaft');
    assert.ok(d.every(x => x.tab === 'tab-liegenschaft'), 'Folgelücken zeigen auf die Ursache');
});

test('Rechenlücken ohne aktive Teilanlage führen zu Tab 3', () => {
    const { PVC, PVCMath: M } = loadPVC({}, PVF);
    const s = PVC.createDefaultState();
    s.anlagen.forEach(a => { a.aktiv = false; });
    const d = M.rechenlueckenDetails(M.computeAll(s, { cache: {} }));
    assert.ok(d.length > 0);
    assert.strictEqual(d[0].text, 'keine aktive PV-Teilanlage (Tab 3)');
    assert.strictEqual(d[0].tab, 'tab-erzeugung');
});

const eck = (liste, id) => liste.find(x => x.id === id);

test('Neue Eckwerte (#31): Benutzungsdauer mit 2.500-h-Bezug, Netzentgelt nachher mit Ersparnis, Amortisation, Hauptvariante', () => {
    const { PVC, PVCParams: P, PVCMath: M } = loadPVC({}, PVF);
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', false);
    P.setValue(s, 'pr_einspeise_art', 'ueberschuss');
    const r = M.computeAll(s, { cache: {} });
    const e = M.eckwerte(r);
    const pv = r.netz.varianten.find(x => x.key === 'pv'), ohne = r.netz.varianten.find(x => x.key === 'ohne');

    assert.strictEqual(eck(e, 'variante').text, 'PV');
    assert.strictEqual(eck(e, 'bd').wert, pv.grenzwerte.benutzungsdauerH);
    assert.strictEqual(eck(e, 'bd').zusatz, (pv.grenzwerte.benutzungsdauerH >= 2500 ? 'ab' : 'unter') + ' 2.500 h');
    assert.strictEqual(eck(e, 'ne').wert, pv.netzentgeltEUR);
    const ersp = Math.round(ohne.netzentgeltEUR - pv.netzentgeltEUR);
    assert.ok(ersp > 0, 'PV senkt das Netzentgelt');
    assert.strictEqual(eck(e, 'ne').zusatz, 'Ersparnis ' + ersp.toLocaleString('de-DE') + ' €/a ggü. ohne PV');
    const lik = r.wirtschaft.haupt.szenarien.likely;
    if (lik.amortisation === null) {
        assert.strictEqual(eck(e, 'amort').text, 'keine');
        assert.match(eck(e, 'amort').zusatz, /^nicht innerhalb von \d+ Jahren$/);
    } else {
        assert.strictEqual(eck(e, 'amort').wert, lik.amortisation);
        assert.ok(lik.amortisation > 0 && lik.amortisation <= r.wirtschaft.laufzeit);
    }
    assert.strictEqual(eck(e, 'kw').vorzeichen, true);

    // Speicher: Netzseite und Kennzahlen der Variante „PV + Speicher“
    P.setValue(s, 'sp_aktiv', true);
    const rs = M.computeAll(s, { cache: {} });
    const es = M.eckwerte(rs);
    const sp = rs.netz.varianten.find(x => x.key === 'speicher');
    assert.strictEqual(eck(es, 'variante').text, 'PV + Speicher');
    assert.strictEqual(eck(es, 'ne').wert, sp.netzentgeltEUR);
    assert.strictEqual(eck(es, 'bd').wert, sp.grenzwerte.benutzungsdauerH);
    assert.strictEqual(eck(es, 'kw').wert, rs.wirtschaft.haupt.szenarien.likely.kapitalwert);

    // Volleinspeisung: kein Eigenverbrauch → Netzseite wie ohne PV, keine Ersparnis
    P.setValue(s, 'sp_aktiv', false);
    P.setValue(s, 'pr_einspeise_art', 'voll');
    const ev = M.eckwerte(M.computeAll(s, { cache: {} }));
    assert.strictEqual(eck(ev, 'variante').text, 'Volleinspeisung');
    assert.strictEqual(eck(ev, 'ne').wert, ohne.netzentgeltEUR);
    assert.strictEqual(eck(ev, 'ne').zusatz, 'Ersparnis 0 €/a ggü. ohne PV');

    // Wechsel der Hauptvariante zählt als Änderung (Text, ohne Differenz)
    const v = M.eckwerteVergleich(e, ev);
    assert.deepStrictEqual({ ...v.variante }, { delta: null, geaendert: true });
});

test('Benutzungsdauer am Folienfall: 2,2 GWh / 690 kW ohne PV → 3.188 h · ab 2.500 h', () => {
    const { PVCMath: M } = loadPVC();
    const r = {
        bilanz: {}, netz: { tarif: { grenzeH: 2500 }, varianten: [
            { key: 'ohne', netzentgeltEUR: 114267.4, grenzwerte: { benutzungsdauerH: 2200000 / 690 } },
            { key: 'pv', netzentgeltEUR: 80803.8, grenzwerte: { benutzungsdauerH: 1200000 / 690 } }] }
    };
    const e = M.eckwerte(r);
    assert.strictEqual(Math.round(eck(e, 'bd').wert), 1739);
    assert.strictEqual(eck(e, 'bd').zusatz, 'unter 2.500 h');
    assert.strictEqual(eck(e, 'ne').zusatz, 'Ersparnis 33.464 €/a ggü. ohne PV');
    r.netz.varianten[1] = Object.assign({}, r.netz.varianten[0], { key: 'pv' });
    const e2 = M.eckwerte(r);
    assert.strictEqual(Math.round(eck(e2, 'bd').wert), 3188);
    assert.strictEqual(eck(e2, 'bd').zusatz, 'ab 2.500 h');
});

test('Vergleichsstand: Änderungen summieren sich über mehrere Eingaben; „Vergleich lösen“ bezieht wieder auf die vorherige Berechnung', async () => {
    const { PVC, PVCMath: M } = loadPVC({}, PVF);
    PVC.setState(PVC.createDefaultState(), { save: false });
    PVC.recalculate();
    const kwp0 = eck(PVC.getRechenstand().eckwerte, 'kwp').wert;
    const vs = PVC.merkeVergleich();
    assert.ok(vs && vs.eckwerte === PVC.getRechenstand().eckwerte && vs.nr === PVC.getRechenstand().nr);

    const id = PVC.getState().anlagen[0].id;
    for (const plus of [100, 250]) {                                          // zwei Stellschrauben nacheinander
        PVC.updateAnlage(id, 'kWp', kwp0 + plus);
        await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    }
    const rs = PVC.getRechenstand();
    const mitVgl = M.eckwerteBezug(rs.eckwerte, rs.vorher, PVC.getVergleichsstand().eckwerte);
    assert.strictEqual(mitVgl.bezug, 'vergleich');
    assert.ok(Math.abs(mitVgl.vergleich.kwp.delta - 250) < 1e-9, 'Summe gegenüber dem gemerkten Stand');
    assert.ok(mitVgl.anzahl >= 3);
    const ohneVgl = M.eckwerteBezug(rs.eckwerte, rs.vorher, null);
    assert.strictEqual(ohneVgl.bezug, 'vorher');
    assert.ok(Math.abs(ohneVgl.vergleich.kwp.delta - 150) < 1e-9, 'nur der letzte Schritt');

    PVC.loeseVergleich();
    assert.strictEqual(PVC.getVergleichsstand(), null);
    PVC.updateAnlage(id, 'kWp', kwp0 + 260);
    await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    const rs2 = PVC.getRechenstand();
    const b = M.eckwerteBezug(rs2.eckwerte, rs2.vorher, PVC.getVergleichsstand() && PVC.getVergleichsstand().eckwerte);
    assert.strictEqual(b.bezug, 'vorher');
    assert.ok(Math.abs(b.vergleich.kwp.delta - 10) < 1e-9);

    // nicht im Projekt gespeichert
    assert.ok(!/vergleich/i.test(JSON.stringify(PVC.getState().ui || {})));
    // gemerkter Stand gleich dem aktuellen → keine Abweichung
    PVC.merkeVergleich();
    assert.strictEqual(M.eckwerteBezug(rs2.eckwerte, rs2.vorher, PVC.getVergleichsstand().eckwerte).anzahl, 0);
});
