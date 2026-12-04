'use strict';
/* #6 – Import 15-Minuten-Lastgang (CSV/XLSX), Zeitumstellung, Lücken, Kennzahlen */
const zlib = require('zlib');
const { near, nearRel, assert } = require('./helpers');
const L = require('../pv_campus_lastgang.js');

const MIN = 60000, JAHR = 2026;
const U = L.umstellung(JAHR);

/** Referenzwert (kW) je MEZ-Viertelstunde des Jahres. */
function ref(slot) {
    const h = (slot % 96) / 4, d = Math.floor(slot / 96);
    return 200 + 150 * Math.max(0, Math.sin((h - 6) / 12 * Math.PI)) + 30 * Math.cos(2 * Math.PI * d / 365) + (slot === 1234 ? 400 : 0);
}
const p2 = x => (x < 10 ? '0' : '') + x;
const de = t => { const d = new Date(t); return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; };
const hm = t => { const d = new Date(t); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
const deNum = v => v.toFixed(3).replace('.', ',');

/** MEZ-Slotbeginn → lokale Wandzeit (mit Sommerzeit). */
function mezToLocal(mez) {
    const dst = mez >= U.fruehling && mez < U.herbst;   // MEZ 02:00 im März bis MEZ 02:00 (= MESZ 03:00) im Oktober
    return mez + (dst ? 60 * MIN : 0);
}

function deutscherExport({ ende = true, einheit = 'kW', luecken = [], duplikat = false } = {}) {
    const lines = ['Lastgang Marktlokation DE0001234567890000000000000001', 'Zeitraum: 01.01.2026 - 31.12.2026', '',
        `Datum;Uhrzeit ${ende ? 'bis' : 'von'};Wirkleistung [${einheit}];Status`];
    const start = Date.UTC(JAHR, 0, 1);
    for (let s = 0; s < 35040; s++) {
        if (luecken.some(([a, b]) => s >= a && s < b)) continue;
        const mez = start + s * 15 * MIN;
        const loc = mezToLocal(mez) + (ende ? 15 * MIN : 0);
        const v = einheit === 'kWh' ? ref(s) / 4 : ref(s);
        let t = hm(loc), d = de(loc);
        if (ende && t === '00:00') { t = '24:00'; d = de(loc - 1); }
        lines.push(`${d};${t};${deNum(v)};W`);
        if (duplikat && s === 5000) lines.push(`${d};${t};${deNum(v + 99)};W`);
    }
    return lines.join('\r\n');
}

function vergleiche(res, toleranz, luecken = []) {
    let maxAbw = 0;
    for (let s = 0; s < 35040; s++) {
        if (luecken.some(([a, b]) => s >= a && s < b)) continue;
        maxAbw = Math.max(maxAbw, Math.abs(res.werte[s] - ref(s)));
    }
    assert.ok(maxAbw <= toleranz, 'max. Abweichung ' + maxAbw);
}

test('Zahlen und Zeitstempel in gängigen Formaten', () => {
    assert.strictEqual(L.parseNumber('1.234,5'), 1234.5);
    assert.strictEqual(L.parseNumber('1,234.5'), 1234.5);
    assert.strictEqual(L.parseNumber('12,75'), 12.75);
    assert.strictEqual(L.parseNumber('1.234.567'), 1234567);
    assert.strictEqual(L.parseNumber('200.123'), 200.123, 'einzelner Punkt = Dezimaltrenner');
    assert.strictEqual(L.parseNumber('W'), null);
    assert.strictEqual(L.parseTimestamp('01.03.2026 14:15').wall, Date.UTC(2026, 2, 1, 14, 15));
    assert.strictEqual(L.parseTimestamp('2026-03-01T14:15:00+01:00').offsetMin, 60);
    assert.strictEqual(L.parseTimestamp('31.12.2026 24:00').wall, Date.UTC(2027, 0, 1));
    assert.strictEqual(L.parseTimestamp('kein Datum'), null);
    assert.strictEqual(U.fruehling, Date.UTC(2026, 2, 29, 2), 'Umstellung 29.03.2026');
    assert.strictEqual(U.herbst, Date.UTC(2026, 9, 25, 2), 'Rückstellung 25.10.2026');
});

test('Deutscher Export: Datum/Uhrzeit getrennt, „bis“-Zeitstempel, Sommerzeit, Dezimalkomma', () => {
    const csv = deutscherExport();
    const t0 = Date.now();
    const { rows, delimiter } = L.parseCSV(csv);
    const res = L.processRows(rows, {});
    const dauer = Date.now() - t0;
    assert.strictEqual(delimiter, ';');
    assert.strictEqual(res.jahr, 2026);
    assert.strictEqual(res.info.zone, 'lokal');
    assert.strictEqual(res.info.stempel, 'end');
    assert.strictEqual(res.info.einheit, 'kW');
    assert.strictEqual(res.info.fehlend, 0, 'keine Lücken trotz 23/25-h-Tag');
    assert.strictEqual(res.info.duplikate, 0);
    vergleiche(res, 0.001);
    assert.ok(dauer < 2000, 'Import in < 2 s (' + dauer + ' ms)');
});

test('kWh je Viertelstunde, Zeitstempel „von“', () => {
    const res = L.processRows(L.parseCSV(deutscherExport({ ende: false, einheit: 'kWh' })).rows, {});
    assert.strictEqual(res.info.einheit, 'kWh');
    assert.strictEqual(res.info.stempel, 'start');
    vergleiche(res, 0.005);
});

test('ISO-Zeitstempel mit UTC-Versatz, Komma-getrennt, Punkt als Dezimaltrenner', () => {
    const lines = ['timestamp,power_kW'];
    const start = Date.UTC(JAHR, 0, 1) - 60 * MIN;     // MEZ 00:00 = UTC 23:00 Vortag
    for (let s = 0; s < 35040; s++) {
        const d = new Date(start + s * 15 * MIN);
        lines.push(d.toISOString().replace('.000Z', 'Z') + ',' + ref(s).toFixed(3));
    }
    const res = L.processRows(L.parseCSV(lines.join('\n')).rows, {});
    assert.strictEqual(res.info.zone, 'offset');
    assert.strictEqual(res.info.fehlend, 0);
    vergleiche(res, 0.001);
});

test('Lücken werden aufgefüllt (kurz: Interpolation, lang: Vorwoche), Duplikate erkannt', () => {
    const luecken = [[1000, 1004], [20000, 20300]];
    const res = L.processRows(L.parseCSV(deutscherExport({ luecken, duplikat: true })).rows, {});
    assert.strictEqual(res.info.fehlend, 304);
    assert.strictEqual(res.info.duplikate, 1);
    vergleiche(res, 0.001, luecken);
    assert.ok(res.hinweise.some(h => /aufgefüllt/.test(h)));
    assert.ok(res.hinweise.some(h => /doppelte/.test(h)));
    // Interpolierte Werte liegen zwischen den Nachbarn
    for (let s = 1000; s < 1004; s++) assert.ok(Math.abs(res.werte[s] - ref(s)) < 15, 'interpoliert ' + s);
    // Ersatz aus der Vorwoche
    near(res.werte[20100], res.werte[20100 - 672], 1e-9, 'Vorwoche');
});

test('Stundenwerte werden auf Viertelstunden verteilt (mit Hinweis)', () => {
    const lines = ['Zeit;Verbrauch kWh'];
    const start = Date.UTC(JAHR, 0, 1);
    for (let h = 0; h < 8760; h++) {
        let e = 0; for (let q = 0; q < 4; q++) e += ref(h * 4 + q) / 4;
        lines.push(`${de(start + h * 3600000)} ${hm(start + h * 3600000)};${deNum(e)}`);
    }
    const res = L.processRows(L.parseCSV(lines.join('\n')).rows, { zone: 'mez' });
    assert.strictEqual(res.info.rasterMin, 60);
    const k = L.kennzahlen(res.werte, res.jahr);
    let soll = 0; for (let s = 0; s < 35040; s++) soll += ref(s) / 4;
    nearRel(k.energieKWh, soll, 1e-6, 'Jahresenergie');
    assert.ok(res.hinweise.some(h => /Stundenwerte/.test(h)));
});

test('Kennzahlen: Energie, Spitze mit Zeitpunkt, Grundlast (5-%-Quantil), Benutzungsdauer', () => {
    const res = L.processRows(L.parseCSV(deutscherExport()).rows, {});
    const k = L.kennzahlen(res.werte, res.jahr);
    let soll = 0, max = 0; for (let s = 0; s < 35040; s++) { soll += ref(s) / 4; max = Math.max(max, ref(s)); }
    nearRel(k.energieKWh, soll, 1e-6);
    near(k.peakKW, max, 0.001);
    assert.strictEqual(k.peakIndex, 1234);
    assert.strictEqual(k.peakZeit, 'Di 13.01.2026 20:30', 'Slot 1234 = 13.01. 20:30 MEZ');
    near(k.benutzungsdauerH, k.energieKWh / k.peakKW, 1e-9);
    assert.ok(k.grundlastKW >= k.minKW && k.grundlastKW < k.mittelKW);
    const top = L.topSpitzen(res.werte, res.jahr, 10);
    assert.strictEqual(top.length, 10);
    assert.strictEqual(top[0].index, 1234);
    assert.ok(top.every((t, i) => i === 0 || t.kw <= top[i - 1].kw));
    assert.strictEqual(new Set(top.map(t => t.zeit.slice(3, 13))).size, 10, 'je Tag höchstens eine Spitze');
    const dl = L.dauerlinie(res.werte, 200);
    assert.strictEqual(dl.length, 200);
    near(dl[0].kw, max, 0.001);
});

test('Skalierung und verlustarme Kodierung für IndexedDB', () => {
    const w = Float64Array.from([100, 200.1234, 0, 55.5]);
    const s = L.skalieren(w, 1.1, 20);
    near(s[1], 200.1234 * 1.1 + 20, 1e-9);
    const back = L.decode(L.encode(w));
    for (let i = 0; i < w.length; i++) near(back[i], w[i], 0.0005);
});

test('Schaltjahr: 29. Februar wird verworfen, 35.040 Werte', () => {
    const lines = ['Datum;Wert kW'];
    const start = Date.UTC(2028, 0, 1);
    for (let s = 0; s < 35136; s++) {
        const t = start + s * 15 * MIN;
        lines.push(`${de(t)} ${hm(t)};${deNum(s >= 59 * 96 && s < 60 * 96 ? 9999 : 100)}`);
    }
    const res = L.processRows(L.parseCSV(lines.join('\n')).rows, { zone: 'mez' });
    assert.strictEqual(res.werte.length, 35040);
    assert.ok(!res.werte.some(v => v > 1000), 'Werte des 29.02. nicht übernommen');
    assert.ok(res.hinweise.some(h => /Schaltjahr/.test(h)));
    assert.strictEqual(L.formatSlot(2028, 59 * 96), 'Mi 01.03.2028 00:00');
});

test('Unbrauchbare Dateien werden mit Meldung abgelehnt', () => {
    assert.throws(() => L.processRows(L.parseCSV('a;b\nc;d\n').rows, {}), /Keine Zeitstempel/);
});

/* --- XLSX: minimale Datei im Test erzeugen --- */
function zip(files) {
    const locals = [], centrals = []; let off = 0;
    for (const [name, content] of Object.entries(files)) {
        const raw = Buffer.from(content, 'utf8'), comp = zlib.deflateRawSync(raw), nb = Buffer.from(name);
        const crc = zlib.crc32(raw);
        const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
        lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
        const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
        ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
        locals.push(lh, nb, comp); centrals.push(ch, nb); off += 30 + nb.length + comp.length;
    }
    const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
    end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
    return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

test('XLSX: Datumszellen (Seriennummern mit Datumsformat), Shared Strings, Leistung in kW', async () => {
    const rowsXml = ['<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'];
    const start = Date.UTC(JAHR, 0, 1);
    for (let s = 0; s < 35040; s++) {
        const serial = (start + s * 15 * MIN) / 86400000 + 25569;
        rowsXml.push(`<row r="${s + 2}"><c r="A${s + 2}" s="1"><v>${serial}</v></c><c r="B${s + 2}"><v>${ref(s)}</v></c></row>`);
    }
    const files = {
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Lastgang" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/sharedStrings.xml': '<sst><si><t>Zeitstempel (von)</t></si><si><t>Leistung [kW]</t></si></sst>',
        'xl/styles.xml': '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' + rowsXml.join('') + '</sheetData></worksheet>'
    };
    const rows = await L.readXlsx(zip(files), d => zlib.inflateRawSync(d));
    assert.strictEqual(rows[0][0], 'Zeitstempel (von)');
    assert.strictEqual(rows[1][0], '2026-01-01 00:00');
    const res = L.processRows(rows, { zone: 'mez' });
    assert.strictEqual(res.info.fehlend, 0);
    vergleiche(res, 1e-6);
});

test('Rechenkern nutzt den skalierten Lastgang, wenn vorhanden und gewählt', () => {
    const { loadScripts } = require('./helpers');
    const ctx = loadScripts(['valeri_core.js', 'pv_campus_params.js', 'pv_campus_math.js', 'pv_campus_lastgang.js', 'pv_campus.js']);
    const s = ctx.PVC.createDefaultState();
    const werte = new Float64Array(35040).fill(100); werte[500] = 400;
    s.lastgang = { id: 'x', name: 'test.csv', jahr: 2026 };
    const context = { cache: {}, lastgang: { id: 'x', jahr: 2026, werte } };
    let r = ctx.PVCMath.computeAll(s, context);
    assert.strictEqual(r.lastprofil.quelle, 'lastgang');
    near(r.liegenschaft.benutzungsdauerH, (100 * 35039 + 400) * 0.25 / 400, 1e-6);
    ctx.PVCParams.setValue(s, 'lg_lastgang_faktor', 110);
    ctx.PVCParams.setValue(s, 'lg_lastgang_zusatz', 10);
    r = ctx.PVCMath.computeAll(s, context);
    near(r.lastprofilStat.peakKW, 400 * 1.1 + 10, 1e-9);
    ctx.PVCParams.setValue(s, 'lg_lastquelle', 'synthetisch');
    r = ctx.PVCMath.computeAll(s, context);
    assert.strictEqual(r.lastprofil.quelle, 'synthetisch');
    // Lastgang gewählt, aber Messwerte fehlen → synthetisch mit Hinweis
    ctx.PVCParams.setValue(s, 'lg_lastquelle', 'lastgang');
    r = ctx.PVCMath.computeAll(s, { cache: {} });
    assert.strictEqual(r.lastprofil.quelle, 'synthetisch');
    assert.ok(r.lastprofil.hinweise.some(h => /nicht verfügbar/.test(h)));
});
