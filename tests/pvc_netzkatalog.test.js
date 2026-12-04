'use strict';
/* #9 – Netzentgelt-Katalog: Struktur, Metadaten, Bandbreite, Knick-Probe, JSON/.js-Spiegel, fetch */
const fs = require('fs');
const path = require('path');
const { loadPVC, loadScripts, readJSON, near, assert, ROOT } = require('./helpers');

const JAHRE = [2026, 2027];
const ZONEN = ['50hertz', 'amprion', 'tennet', 'transnetbw'];
const STATUS = ['endgueltig', 'vorlaeufig', 'vorjahr'];

function eintraege(k) { return [].concat(...k.regelzonen.map(z => z.stichprobe.map(e => Object.assign({ zone: z.id }, e)))); }

test('Katalogdateien: Schema, Spannungsebene, alle Regelzonen, Methode und Stand', () => {
    for (const j of JAHRE) {
        const k = readJSON(`data/netzentgelte/${j}.json`);
        assert.strictEqual(k.schemaVersion, 1);
        assert.strictEqual(k.art, 'netzentgelte');
        assert.strictEqual(k.jahr, j);
        assert.strictEqual(k.spannungsebene, 'Mittelspannung');
        assert.strictEqual(k.grenzeBenutzungsdauerH, 2500);
        assert.ok(/Ungewichteter Mittelwert/.test(k.methode), 'Methode dokumentiert');
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(k.stand), 'Stand');
        assert.deepStrictEqual(k.regelzonen.map(z => z.id).sort(), ZONEN.slice().sort());
        for (const z of k.regelzonen) {
            assert.ok(z.name && z.bundeslaender, z.id);
            assert.ok(z.stichprobe.length >= 1, z.id + ' Stichprobe');
        }
    }
});

test('Jeder Stichprobenwert hat VNB, Status, Stand, Quelle und URL; Werte plausibel', () => {
    for (const j of JAHRE) {
        for (const e of eintraege(readJSON(`data/netzentgelte/${j}.json`))) {
            const id = `${j}/${e.zone}/${e.vnb}`;
            assert.ok(e.vnb && e.quelle, id);
            assert.ok(/^https:\/\//.test(e.url), id + ' URL');
            assert.ok(/^\d{4}-\d{2}(-\d{2})?$/.test(e.stand), id + ' Stand');
            assert.ok(STATUS.includes(e.status), id + ' Status ' + e.status);
            for (const t of ['unter', 'ab']) {
                assert.ok(e[t].ap > 0 && e[t].ap < 20, id + ' AP ' + t);
                assert.ok(e[t].lp > 0 && e[t].lp < 400, id + ' LP ' + t);
            }
            assert.ok(e.unter.ap > e.ab.ap && e.unter.lp < e.ab.lp, id + ': unter 2.500 h hoher AP, niedriger LP');
        }
    }
});

test('Knick-Probe: an der 2.500-h-Grenze kosten beide Tarife je kW fast gleich viel (≤ 1 %)', () => {
    const { PVCNetz: N } = loadPVC();
    for (const j of JAHRE) {
        for (const e of eintraege(readJSON(`data/netzentgelte/${j}.json`))) {
            const d = N.knickProbe(e.unter, e.ab, 2500);
            assert.ok(d <= 0.01, `${j} ${e.vnb}: Abweichung ${(d * 100).toFixed(2)} % – Spalten vertauscht oder Tippfehler?`);
        }
    }
    // Folienwerte (fiktiv) erfüllen die Probe ebenfalls
    assert.ok(N.knickProbe({ ap: 5.64, lp: 19.02 }, { ap: 0.82, lp: 139.46 }) < 0.001);
    // Gegenprobe: vertauschte Spalten werden erkannt
    assert.ok(N.knickProbe({ ap: 0.80, lp: 14.87 }, { ap: 4.94, lp: 118.41 }) > 0.2);
});

test('Durchschnitt: Mittelwert, Bandbreite enthält Mittelwert, Stichprobe und Stand ausgewiesen', () => {
    const { PVCNetz: N } = loadPVC();
    for (const j of JAHRE) {
        for (const z of ZONEN) {
            const d = N.regionalwerte(j, z);
            assert.ok(d, `${j}/${z}`);
            assert.strictEqual(d.spannungsebene, 'Mittelspannung');
            assert.strictEqual(d.n, d.stichprobe.length);
            assert.ok(d.standVon && d.standBis);
            for (const t of ['unter', 'ab']) for (const k of ['ap', 'lp']) {
                const [lo, hi] = d.bandbreite[t][k];
                assert.ok(lo <= d[t][k] + 1e-9 && d[t][k] <= hi + 1e-9, `${j}/${z} ${t}.${k} in Bandbreite`);
            }
            assert.ok(d.msb > 0 && d.msbBandbreite[0] <= d.msb && d.msb <= d.msbBandbreite[1]);
            // Mittel der knickfreien Einzelwerte ist ebenfalls knickfrei
            assert.ok(N.knickProbe(d.unter, d.ab) < 0.01, `${j}/${z} Durchschnitt Knick-Probe`);
        }
    }
    const tennet = N.regionalwerte(2026, 'tennet');
    near(tennet.unter.ap, 3.863, 1e-9);
    near(tennet.ab.lp, 90.31, 1e-9);
    assert.deepStrictEqual(Array.from(tennet.bandbreite.ab.lp), [53.34, 118.41]);
});

test('2027: vorläufige Werte gekennzeichnet, fehlende Preisblätter mit Vorjahr und Hinweis', () => {
    const { PVCNetz: N } = loadPVC();
    const k = readJSON('data/netzentgelte/2027.json');
    assert.strictEqual(k.status, 'vorlaeufig');
    for (const e of eintraege(k)) {
        if (e.status === 'vorjahr') assert.match(e.hinweis, /Werte 2026 übernommen/, e.vnb);
    }
    const bw = N.regionalwerte(2027, 'transnetbw');
    assert.strictEqual(bw.vorjahr.length, 0);
    near(bw.ab.lp, 147.45, 1e-9);
    const tennet = N.regionalwerte(2027, 'tennet');
    assert.strictEqual(tennet.vorjahr.length, 3);
    assert.match(N.quelltext(tennet), /vorläufig.*Werte 2026 für/);
    // Jahr ohne Katalog: jüngster älterer Katalog, gekennzeichnet
    const f = N.regionalwerte(2030, 'tennet');
    assert.strictEqual(f.katalogJahr, 2027);
    assert.ok(f.fortgeschrieben);
});

test('Plausibilität: Größenordnung wie Folie 30/31 (fiktiv) und Avacon-Preisblatt 2026', () => {
    const { PVCNetz: N } = loadPVC();
    for (const z of ZONEN) {
        const d = N.regionalwerte(2026, z);
        // Kosten je kW an der Grenze: Folie 160 €/kW·a; reale MS-Preisblätter 2026 liegen bei rund 80–190 €/kW·a
        const kGrenze = d.ab.lp + d.ab.ap * 25;
        assert.ok(kGrenze > 60 && kGrenze < 250, z + ': ' + kGrenze.toFixed(1) + ' €/kW·a an der Grenze');
    }
});

test('.js-Spiegel sind aktuell und inhaltsgleich zu den JSON-Dateien', () => {
    const B = require(path.join(ROOT, 'tools', 'build_data_js.js'));
    const files = B.jsonFiles(B.DATA);
    assert.ok(files.length >= 2);
    for (const f of files) {
        const js = f.replace(/\.json$/, '.js');
        assert.ok(fs.existsSync(js), path.relative(ROOT, js) + ' fehlt – node tools/build_data_js.js ausführen');
        assert.strictEqual(fs.readFileSync(js, 'utf8'), B.mirrorText(f), path.relative(ROOT, js) + ' veraltet – node tools/build_data_js.js ausführen');
        const ctx = loadScripts([path.relative(ROOT, js)]);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.PVC_DATA[B.keyOf(f)])), JSON.parse(fs.readFileSync(f, 'utf8')));
    }
});

test('Datenlader: per fetch aus data/<name>.json, Rückfall auf .js-Spiegel', async () => {
    const angefragt = [];
    const fetchOk = url => { angefragt.push(url); return Promise.resolve({ ok: true, json: () => Promise.resolve(readJSON(url)) }); };
    const a = loadScripts(['pv_campus_data.js'], { fetch: fetchOk, location: { protocol: 'https:' } });
    const d = await a.PVCData.load('netzentgelte/2026');
    assert.deepStrictEqual(angefragt, ['data/netzentgelte/2026.json']);
    assert.strictEqual(d.jahr, 2026);
    assert.strictEqual(a.PVCData.herkunft('netzentgelte/2026'), 'json');

    // file:// → kein fetch, stattdessen <script src="data/….js">
    const geladen = [];
    const doc = {
        head: { appendChild(s) { geladen.push(s.src); setTimeout(() => { b.PVC_DATA['netzentgelte/2027'] = { jahr: 2027 }; s.onload(); }, 0); } },
        createElement() { return {}; }, addEventListener() {}
    };
    const b = loadScripts(['pv_campus_data.js'], { fetch: () => { throw new Error('darf nicht aufgerufen werden'); }, location: { protocol: 'file:' }, document: doc });
    const d2 = await b.PVCData.load('netzentgelte/2027');
    assert.deepStrictEqual(geladen, ['data/netzentgelte/2027.js']);
    assert.strictEqual(d2.jahr, 2027);
    assert.strictEqual(b.PVCData.herkunft('netzentgelte/2027'), 'js-spiegel');

    // Fehler werden gesammelt, nicht geworfen
    const c = loadScripts(['pv_campus_data.js'], { fetch: () => Promise.resolve({ ok: false, status: 404 }), location: { protocol: 'https:' },
        document: { head: { appendChild(s) { setTimeout(() => s.onerror(), 0); } }, createElement() { return {}; }, addEventListener() {} } });
    const r = await c.PVCData.loadAll(['netzentgelte/1999']);
    assert.strictEqual(r.fehler.length, 1);
    assert.match(r.fehler[0], /netzentgelte\/1999/);
});

test('Pflegeanleitung vorhanden und verweist auf Generator und Knick-Probe', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs', 'netzentgelte-pflegen.md'), 'utf8');
    for (const s of ['tools/build_data_js.js', 'Knick-Probe', 'vorläufig', '1. Januar', 'node tests/run.js']) assert.ok(doc.includes(s), s);
});
