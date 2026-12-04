'use strict';
/* #8 – Netzgebiet per Regelzone, Vorbelegung der MS-Netzentgelte, Umschalter VNB-Werte */
const fs = require('fs');
const path = require('path');
const { loadPVC, near, assert, ROOT } = require('./helpers');

const ZONEN = ['50hertz', 'amprion', 'tennet', 'transnetbw'];
const NETZ = ['netz_lp_unter', 'netz_ap_unter', 'netz_lp_ab', 'netz_ap_ab', 'netz_msb'];

test('Jede Regelzone liefert ohne weitere Eingaben einen vollständigen MS-Satz (2026 und 2027)', () => {
    const { PVC, PVCParams: P } = loadPVC();
    for (const jahr of [2026, 2027]) {
        for (const z of ZONEN) {
            const s = PVC.createDefaultState();
            s.values.preisjahr = jahr;
            s.values.netz_regelzone = z;
            for (const id of NETZ) {
                const v = P.getValue(s, id);
                assert.ok(typeof v === 'number' && v > 0, `${jahr}/${z}/${id} = ${v}`);
                assert.ok(P.getSource(s, id).asOf, `${jahr}/${z}/${id} Stand`);
            }
            // Struktur des Jahresleistungspreissystems: unter 2.500 h hoher AP / niedriger LP
            assert.ok(P.getValue(s, 'netz_ap_unter') > P.getValue(s, 'netz_ap_ab'), z + ' AP');
            assert.ok(P.getValue(s, 'netz_lp_unter') < P.getValue(s, 'netz_lp_ab'), z + ' LP');
        }
    }
});

test('Vorgabe TenneT 2026 = ungewichteter Mittelwert Avacon, Bayernwerk, SH Netz', () => {
    const { PVC, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    assert.strictEqual(P.getValue(s, 'netz_regelzone'), 'tennet');
    near(P.getValue(s, 'netz_lp_unter'), (14.87 + 15.86 + 17.21) / 3, 0.005);
    near(P.getValue(s, 'netz_ap_unter'), (4.94 + 4.01 + 2.64) / 3, 0.0005);
    near(P.getValue(s, 'netz_lp_ab'), (118.41 + 99.17 + 53.34) / 3, 0.005);
    near(P.getValue(s, 'netz_ap_ab'), (0.80 + 0.68 + 1.19) / 3, 0.0005);
    assert.match(P.getSource(s, 'netz_lp_ab').source, /Regionaler Durchschnitt Regelzone TenneT 2026.*Avacon.*Bayernwerk.*Schleswig-Holstein/);
});

test('Regelzone wechselt die Vorgabewerte, Übertragungsnetz bleibt außen vor', () => {
    const { PVC, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    const tennet = P.getValue(s, 'netz_lp_ab');
    s.values.netz_regelzone = 'transnetbw';
    near(P.getValue(s, 'netz_lp_ab'), 148.05, 1e-9);
    near(P.getValue(s, 'netz_ap_unter'), 6.32, 1e-9);
    assert.notStrictEqual(P.getValue(s, 'netz_lp_ab'), tennet);
    s.values.preisjahr = 2027;
    near(P.getValue(s, 'netz_lp_ab'), 147.45, 1e-9);
    assert.match(P.getSource(s, 'netz_lp_ab').source, /vorläufig/);
});

test('Solange Durchschnittswerte aktiv sind: gesperrt, Kategorie Annahme (regionaler Durchschnitt)', () => {
    const { PVC, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    const vorher = P.getValue(s, 'netz_lp_ab');
    const r = P.setValue(s, 'netz_lp_ab', 139.46);
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /Eigene Werte vom VNB/);
    assert.strictEqual(P.getValue(s, 'netz_lp_ab'), vorher);
    assert.ok(P.isReadonly(s, 'netz_lp_ab'));
    assert.strictEqual(P.categoryOf(s, 'netz_lp_ab'), 'annahme');
    assert.strictEqual(P.categoryLabel(s, 'netz_lp_ab'), 'Annahme (regionaler Durchschnitt)');
    // Quelle/Stand-Felder des VNB erst nach Umschalten relevant
    assert.ok(!P.isRelevant(s, 'netz_vnb_quelle'));
});

test('Umschalter „Eigene Werte vom VNB“: frei editierbar, Kennzeichnung standortgegeben (VNB-Preisblatt)', () => {
    const { PVC, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    const durchschnitt = P.getValue(s, 'netz_lp_ab');
    assert.ok(P.setValue(s, 'netz_vnb_werte', true).ok);
    assert.ok(!P.isReadonly(s, 'netz_lp_ab'));
    assert.strictEqual(P.categoryLabel(s, 'netz_lp_ab'), 'Standortgegeben (VNB-Preisblatt)');
    assert.strictEqual(P.getValue(s, 'netz_lp_ab'), durchschnitt, 'Startwert = Durchschnitt');
    // Folienwerte (fiktiv) eintragen
    for (const [id, v] of [['netz_lp_unter', 19.02], ['netz_ap_unter', 5.64], ['netz_lp_ab', 139.46], ['netz_ap_ab', 0.82]]) {
        assert.ok(P.setValue(s, id, v).ok, id);
    }
    P.setValue(s, 'netz_vnb_quelle', 'Preisblatt Muster-VNB 2026');
    P.setValue(s, 'netz_vnb_stand', '2026-01-01');
    assert.ok(P.isRelevant(s, 'netz_vnb_quelle'));
    const src = P.getSource(s, 'netz_ap_unter');
    assert.strictEqual(src.source, 'Preisblatt Muster-VNB 2026');
    assert.strictEqual(src.asOf, '2026-01-01');
    assert.strictEqual(P.getValue(s, 'netz_lp_ab'), 139.46);
    // Report weist die VNB-Werte aus
    const row = P.reportRows(s).find(r => r.id === 'netz_lp_ab');
    assert.strictEqual(row.categoryLabel, 'Standortgegeben (VNB-Preisblatt)');
    assert.strictEqual(row.status, 'geaendert');
    // Zurückschalten: wieder Durchschnitt, eigene Werte bleiben im Zustand erhalten
    P.setValue(s, 'netz_vnb_werte', false);
    assert.strictEqual(P.getValue(s, 'netz_lp_ab'), durchschnitt);
    assert.strictEqual(s.values.netz_lp_ab, 139.46);
    const row2 = P.reportRows(s).find(r => r.id === 'netz_lp_ab');
    assert.strictEqual(row2.categoryLabel, 'Annahme (regionaler Durchschnitt)');
    assert.strictEqual(row2.status, 'vorgabe');
});

test('VNB-Werte überleben Export → Import', () => {
    const { PVC, PVCParams: P } = loadPVC();
    const s = PVC.createDefaultState();
    P.setValue(s, 'netz_regelzone', 'amprion');
    P.setValue(s, 'netz_vnb', 'Westnetz GmbH');
    P.setValue(s, 'netz_vnb_werte', true);
    P.setValue(s, 'netz_lp_ab', 134.32);
    const t = PVC.deserializeState(JSON.stringify(PVC.buildExport(s)));
    assert.strictEqual(P.getValue(t, 'netz_lp_ab'), 134.32);
    assert.strictEqual(P.getValue(t, 'netz_vnb'), 'Westnetz GmbH');
    assert.strictEqual(P.getValue(t, 'netz_regelzone'), 'amprion');
});

test('Spannungsebene fest Mittelspannung; Hinweistext und Seitenelemente vorhanden', () => {
    const { PVC, PVCParams: P } = loadPVC();
    assert.strictEqual(P.getValue(PVC.createDefaultState(), 'lg_spannungsebene'), 'Mittelspannung');
    assert.strictEqual(P.setValue(PVC.createDefaultState(), 'lg_spannungsebene', 'Niederspannung').ok, false);
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    assert.ok(ui.includes('Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.'));
    const html = fs.readFileSync(path.join(ROOT, 'pv-campus.html'), 'utf8');
    for (const id of ['data-param-group="netz.gebiet"', 'data-param-group="netz.entgelte"', 'data-param-ids="preisjahr,lg_spannungsebene"',
        'id="pvc-netz-karte"', 'id="pvc-netz-hinweis"', 'id="pvc-report-netz"', 'pv_campus_data.js', 'pv_campus_netz.js']) {
        assert.ok(html.includes(id), id);
    }
    assert.ok(html.indexOf('pv_campus_data.js') < html.indexOf('pv_campus_params.js'), 'Datenlader vor Parametern');
});

test('Kachelkarte: jede Regelzone hat mindestens ein Land, alle 16 Länder vorhanden', () => {
    const { PVCNetz: N } = loadPVC();
    assert.strictEqual(N.LAENDER.length, 16);
    for (const z of ZONEN) assert.ok(N.LAENDER.some(l => l.zone === z), z);
    const pos = new Set(N.LAENDER.map(l => l.x + ',' + l.y));
    assert.strictEqual(pos.size, 16, 'keine überlappenden Kacheln');
});

test('Ohne Katalog: keine Ausnahme, Werte leer und klar gekennzeichnet', () => {
    const { loadScripts } = require('./helpers');
    const ctx = loadScripts(['valeri_core.js', 'pv_campus_data.js', 'pv_campus_params.js', 'pv_campus_netz.js', 'pv_campus_math.js', 'pv_campus.js']);
    const s = ctx.PVC.createDefaultState();
    assert.strictEqual(ctx.PVCParams.getValue(s, 'netz_lp_ab'), null);
    assert.match(ctx.PVCParams.getSource(s, 'netz_lp_ab').source, /nicht geladen/);
    assert.strictEqual(ctx.PVCParams.displayValue(s, 'netz_lp_ab'), '–');
});
