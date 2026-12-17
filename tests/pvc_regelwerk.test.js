'use strict';
/* #34 – Einordnung Netzanschluss: NELEV, VDE-AR-N 4110, Nachweise, Schwellen und Hebel */
const fs = require('fs');
const { loadPVC, near, assert } = require('./helpers');

const warte = ms => new Promise(r => setTimeout(r, ms));

/** Zustand mit einer Teilanlage je [kWp, DC/AC, ibnJahr] und Parametern. */
function zustand(ctx, anlagen, werte) {
    const { PVC, PVCParams: P, PVCPV: A } = ctx;
    const s = PVC.createDefaultState();
    s.anlagen = anlagen.map(([kWp, dcac, ibnJahr], i) => {
        const a = A.createAnlage('flachdach_sued', { kWp });
        a.id = 'a' + i;
        assert.ok(A.setFeld(a, 'dcac', dcac).ok);
        if (ibnJahr) assert.ok(A.setFeld(a, 'ibnJahr', ibnJahr).ok);
        return a;
    });
    for (const [k, x] of Object.entries(werte || {})) P.setValue(s, k, x);
    return s;
}
function einordnung(ctx, anlagen, werte) {
    const s = zustand(ctx, anlagen, werte);
    return ctx.PVCRegelwerk.einordnungNetzanschluss(s, ctx.PVCParams.getValues(s));
}
const ids = l => Array.from(l, x => x.id);

test('#34 Regelwerksdaten: Spiegel aktuell, jede Schwelle mit Quelle und Stand, Ausgaben lückenlos', () => {
    const ctx = loadPVC();
    const D = JSON.parse(fs.readFileSync('data/regelwerk/netzanschluss.json', 'utf8'));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.PVCRegelwerk.daten())), D);
    assert.strictEqual(D.kategorie, 'gesetzlich');
    assert.ok(D.hinweis.includes('keine Rechtsberatung'));
    for (const r of D.nelev.ohneZertifikat) assert.ok(r.quelle && r.maxInstalliertKW > 0 && r.maxEinspeisungKW > 0 && r.nachweise.length);
    for (const t of D.tar4110) assert.ok(t.quelle && t.stand && t.gueltigAb && t.anforderungen.every(x => x.id && x.label && x.wenn));
    for (let i = 1; i < D.tar4110.length; i++) {
        const tag = new Date(D.tar4110[i - 1].gueltigBis + 'T00:00:00Z');
        tag.setUTCDate(tag.getUTCDate() + 1);
        assert.strictEqual(tag.toISOString().slice(0, 10), D.tar4110[i].gueltigAb, 'Ausgaben schließen lückenlos an');
    }
    for (const e of D.eeg.schwellen) assert.ok(e.quelle && e.kWp > 0 && typeof e.geprueft === 'boolean');
    // Kosten der Nachweise: Spannen und Bedingungen
    const K = JSON.parse(fs.readFileSync('data/kosten/nachweise.json', 'utf8'));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.PVCKosten.daten('nachweise'))), K);
    for (const p of K.positionen) assert.ok(p.wenn && p.quelle && p.stand && p.preis.min <= p.preis.typ && p.preis.typ <= p.preis.max, p.id);
});

test('#34 400 kWp, DC/AC 1,1, Einspeisegrenze 250 kW → ohne Anlagenzertifikat, P_AV,E-Überwachung und Prüfprotokoll', () => {
    const E = einordnung(loadPVC(), [[400, 1.1]], { lg_einspeisegrenze: 250 });
    near(E.groessen.summePEmax, 400 / 1.1, 1e-9);
    assert.strictEqual(E.groessen.pAVE, 250);
    assert.strictEqual(E.groessen.kWp, 400);
    assert.strictEqual(E.klasse.zertifikat, false);
    assert.strictEqual(E.klasse.id, 'bis500');
    assert.ok(E.flags.pave && E.flags.pruefprotokoll && !E.flags.eza_regler);
    assert.ok(ids(E.nachweise).includes('pave'));
    assert.ok(E.nachweise.some(n => /Prüfprotokoll/.test(n.label)));
    // nächste Schwelle: 20 kW Einspeisung bis 270 kW
    assert.strictEqual(E.naechste.id, 'nelev_einspeisung');
    near(E.naechste.abstand, 20, 1e-9);
    assert.match(E.satz, /Noch 20 kW Einspeisung bis 270 kW/);
    near(E.abstaende.kWac.abstand, 500 - 400 / 1.1, 1e-9);
    assert.deepStrictEqual(E.hebel, undefined, 'Hebel nur über computeAll');
});

test('#34 Randfall 600 kWp, DC/AC 1,2 = 500 kW AC, Nulleinspeisung → ohne Anlagenzertifikat (≤ 500 kW)', () => {
    const E = einordnung(loadPVC(), [[600, 1.2]], { lg_einspeisegrenze: 0 });
    near(E.groessen.summePEmax, 500, 1e-9);
    assert.strictEqual(E.groessen.pAVE, 0);
    assert.ok(E.groessen.nulleinspeisung);
    assert.strictEqual(E.klasse.zertifikat, false);
    assert.ok(E.flags.pave);
    assert.ok(!E.hinweise.some(h => /ersetzt das Anlagenzertifikat nicht/.test(h.text)));
    // EEG bei Nulleinspeisung nicht relevant
    assert.ok(E.eeg.nichtRelevant && E.eeg.schwellen.every(x => x.nichtRelevant && x.ampel === 'grau'));
});

test('#34 600 kWp, DC/AC 1,1 ≈ 545 kW AC, Nulleinspeisung → Anlagenzertifikat B, Hinweis Nulleinspeisung, Hebel mit Wirkung', () => {
    const ctx = loadPVC();
    const s = zustand(ctx, [[600, 1.1]], { lg_einspeisegrenze: 0 });
    const r = ctx.PVCMath.computeAll(s, { cache: {} });
    const E = r.einordnung;
    assert.ok(E.klasse.zertifikat);
    assert.strictEqual(E.klasse.typ, 'B');
    assert.match(E.klasse.grund, /ΣP_E,max = 545 kW > 500 kW/);
    assert.ok(E.hinweise.some(h => /Nulleinspeisung ersetzt das Anlagenzertifikat nicht/.test(h.text)));
    assert.deepStrictEqual(ids(E.einrichtungen).slice(0, 1), ['eza_regler']);
    assert.ok(ids(E.nachweise).includes('anlagenzertifikat') && ids(E.nachweise).includes('konformitaet'));
    near(E.bisOhne.installiertKW, 600 / 1.1 - 500, 1e-9);
    // Hebel: DC/AC erhöhen, Teilanlage verkleinern – jeweils unter 500 kW AC, mit Wirkung aus der Energiebilanz
    const h = Object.fromEntries(E.hebel.map(x => [x.id, x]));
    assert.ok(h.dcac && h.kleiner && !h.einspeisegrenze);
    assert.match(h.dcac.text, /1,20/);
    assert.match(h.kleiner.text, /600 auf 550 kWp/);
    assert.ok(h.kleiner.wirkung.ertragKWh < 0, 'kleinere Anlage, weniger Ertrag');
    assert.ok(h.kleiner.wirkung.abregelungKWh <= 0);
    // Gegenprobe: mit dem Hebel ist kein Zertifikat mehr nötig
    const E2 = ctx.PVCRegelwerk.einordnung([Object.assign({}, s.anlagen[0], { kWp: 550 })], ctx.PVCParams.getValues(s));
    assert.strictEqual(E2.klasse.zertifikat, false);
    // Eckwert in der Rechenstand-Leiste
    const eck = ctx.PVCMath.eckwerte(r).find(x => x.id === 'nelev');
    assert.strictEqual(eck.text, 'Zertifikat B');
    assert.strictEqual(eck.ampel, 'rot');
});

test('#34 Kumulation: 300 kW AC PV + 250 kW Speicher-Entladeleistung = 550 kW → Anlagenzertifikat; Bestand zählt mit', () => {
    const ctx = loadPVC();
    const E = einordnung(ctx, [[330, 1.1]], { sp_aktiv: true, sp_entladeleistung: 250 });
    near(E.groessen.summePEmax, 550, 1e-9);
    assert.ok(E.klasse.zertifikat && E.klasse.typ === 'B');
    assert.ok(ids(E.einrichtungen).includes('speicher_laden'), 'Speicher: Netzstützung auch im Ladebetrieb');
    // ohne Speicher: 300 kW AC, ohne Grenze → Einspeisung > 270 kW → Zertifikat, Hebel Einspeisegrenze
    const E0 = einordnung(ctx, [[330, 1.1]], {});
    assert.ok(E0.klasse.zertifikat);
    assert.match(E0.satz, /Einspeisegrenze von höchstens 270 kW entfiele es/);
    const E1 = einordnung(ctx, [[330, 1.1]], { lg_einspeisegrenze: 270 });
    assert.strictEqual(E1.klasse.id, 'bis500');
    // bestehende Erzeugung am Verknüpfungspunkt
    const E3 = einordnung(ctx, [[110, 1.1]], { ne_bestand_kw: 50 });
    near(E3.groessen.summePEmax, 150, 1e-9);
    assert.strictEqual(E3.klasse.id, 'bis270');
    const E4 = einordnung(ctx, [[110, 1.1]], {});
    assert.strictEqual(E4.klasse.id, 'unter', '100 kW AC: VDE-AR-N 4105');
    assert.strictEqual(E4.rfg, 'A');
    assert.strictEqual(E3.rfg, 'B');
});

test('#34 1.200 kW AC → Anlagenzertifikat Typ A; Nachweiskosten in den Gesamtvarianten', () => {
    const ctx = loadPVC();
    const E = einordnung(ctx, [[1320, 1.1]], {});
    near(E.groessen.summePEmax, 1200, 1e-9);
    assert.strictEqual(E.klasse.typ, 'A');
    assert.ok(E.flags.zertifikat_a && !E.flags.zertifikat_b);
    // Kostenpositionen nach Einordnung (Modus „ja“, auch ohne Kostenaufstellung)
    const s = zustand(ctx, [[1320, 1.1]], { ko_nachweise: 'ja', lg_einspeisegrenze: 800 });
    const v = ctx.PVCParams.getValues(s);
    const nw = ctx.PVCKosten.nachweise(s.anlagen, v);
    assert.ok(nw.noetig);
    assert.deepStrictEqual(ids(nw.aufstellung.positionen).sort(), ['anlagenzertifikat_a', 'eza_regler', 'konformitaet', 'pave']);
    assert.strictEqual(nw.summe, 18000 + 3500 + 9000 + 4000);
    // auto ohne Kostenaufstellung: nicht angesetzt; nein: nie
    assert.strictEqual(ctx.PVCKosten.nachweise(s.anlagen, Object.assign({}, v, { ko_nachweise: 'auto' })).noetig, false);
    assert.strictEqual(ctx.PVCKosten.nachweise(s.anlagen, Object.assign({}, v, { ko_nachweise: 'nein' })).noetig, false);
    // ohne Anlagenzertifikat nur das Prüfprotokoll und die Überwachung
    const s2 = zustand(ctx, [[400, 1.1]], { ko_nachweise: 'ja', lg_einspeisegrenze: 250 });
    const nw2 = ctx.PVCKosten.nachweise(s2.anlagen, ctx.PVCParams.getValues(s2));
    assert.deepStrictEqual(ids(nw2.aufstellung.positionen).sort(), ['pave', 'pruefprotokoll']);
});

test('#34 Ausgabe der VDE-AR-N 4110 nach Inbetriebnahmejahr: 2026 → 2023-09, 2027 → 2027-01 (ungeprüft gekennzeichnet)', () => {
    const ctx = loadPVC();
    const E26 = einordnung(ctx, [[300, 1.1, 2026]], {});
    assert.strictEqual(E26.ausgabe.ausgabe, 'VDE-AR-N 4110:2023-09');
    assert.ok(E26.ausgabe.geprueft);
    const E27 = einordnung(ctx, [[300, 1.1, 2027]], {});
    assert.strictEqual(E27.ausgabe.ausgabe, 'VDE-AR-N 4110:2027-01');
    assert.ok(!E27.ausgabe.geprueft && E27.hinweise.some(h => /Normtext lag nicht vor/.test(h.text)));
    // maßgeblich ist das späteste Inbetriebnahmejahr der aktiven Teilanlagen
    assert.strictEqual(einordnung(ctx, [[200, 1.1, 2026], [100, 1.1, 2027]], {}).ausgabe.ausgabe, 'VDE-AR-N 4110:2027-01');
    const R = ctx.PVCRegelwerk, D = R.daten();
    assert.strictEqual(R.ausgabeFuer(D, 2020).ausgabe, 'VDE-AR-N 4110:2023-09');
    assert.ok(R.ausgabeFuer(D, 2020).vorGueltigkeit);
});

test('#34 Änderungen an Teilanlage, DC/AC, Speicher und Einspeisegrenze aktualisieren die Einordnung; Export → Import identisch', async () => {
    const { PVC, PVCPV: A } = loadPVC();
    const s = PVC.createDefaultState();
    const a = A.createAnlage('flachdach_sued', { kWp: 400 });
    s.anlagen = [a];
    PVC.setState(s, { save: false });
    PVC.recalculate();
    const kurz = () => PVC.getResults().einordnung.klasse.id;
    assert.strictEqual(kurz(), 'zertifikat', '364 kW Einspeisung ohne Grenze');
    PVC.updateValue('lg_einspeisegrenze', 250);
    await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    assert.strictEqual(kurz(), 'bis500');
    const id = PVC.getState().anlagen[0].id;
    PVC.updateAnlage(id, 'dcac', 0.7);
    await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    assert.strictEqual(kurz(), 'zertifikat', '571 kW AC > 500 kW');
    PVC.updateAnlage(id, 'dcac', 1.1);
    PVC.updateValue('sp_aktiv', true);
    PVC.updateValue('sp_entladeleistung', 200);
    await warte(PVC.RECALC_VERZOEGERUNG_MS + 80);
    assert.strictEqual(kurz(), 'zertifikat', '364 + 200 kW > 500 kW');
    PVC.updateValue('ne_bestand_kw', 30);
    const st = PVC.getState();
    const t = PVC.deserializeState(JSON.stringify(PVC.buildExport(st)));
    assert.strictEqual(JSON.stringify(t.inputs), JSON.stringify(st.inputs));
    assert.strictEqual(JSON.stringify(t.anlagen), JSON.stringify(st.anlagen));
});
