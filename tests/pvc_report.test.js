'use strict';
/* #21 – Report und Exporte: CSV (Zahlungsreihe, Zeitreihen), Textbausteine nach WU § 7 BHO */
const fs = require('fs');
const { loadPVC, near, assert } = require('./helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCReport: R } = ctx;

const s = PVC.createDefaultState();
P.setValue(s, 'sp_aktiv', true);
P.setValue(s, 'lg_name', 'Kaserne; Nord "Test"');
const r = M.computeAll(s, { cache: {} });
const v = P.getValues(s);

/** Einfacher CSV-Parser für ; und "…" (genügt für die Prüfung). */
function zeile(t) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
        else if (c === '"') q = true; else if (c === ';') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out;
}
const zahl = t => Number(String(t).replace(',', '.'));

test('#21 CSV-Zahlen: Dezimalkomma, keine Tausenderpunkte, leere Zelle für fehlende Werte', () => {
    assert.strictEqual(R.csvZahl(1234567.891), '1234567,89');
    assert.strictEqual(R.csvZahl(-0.5, 3), '-0,500');
    assert.strictEqual(R.csvZahl(null), '');
    assert.strictEqual(R.csvZahl(NaN), '');
});

test('#21 CSV Zahlungsreihe: drei Szenarien, Summe der Barwerte = Kapitalwert, Text maskiert', () => {
    const csv = R.csvZahlungsreihe(r.wirtschaft, { titel: v.lg_name, datum: '2026-12-06' });
    assert.ok(csv.charCodeAt(0) === 0xFEFF, 'BOM für Excel');
    const z = csv.slice(1).split('\r\n');
    assert.deepStrictEqual(zeile(z[1]), ['Liegenschaft', 'Kaserne; Nord "Test"']);
    const h = r.wirtschaft.haupt;
    for (const n of ['Worst', 'Likely', 'Best']) {
        const i = z.indexOf('Zahlungsreihe Szenario ' + n);
        assert.ok(i > 0, n);
        const kopf = zeile(z[i + 1]), iBW = kopf.indexOf('Barwert [€]'), iKum = kopf.indexOf('Kapitalwert kumuliert [€]');
        assert.ok(iBW > 0 && kopf.every(k => k === 'Jahr' || k === 'Tarifstufe (unter/ab 2.500 h)' || /\[/.test(k)), 'Einheiten in jeder Spalte');
        let sum = 0;
        for (let j = 0; j <= h.modell.T; j++) sum += zahl(zeile(z[i + 2 + j])[iBW]);
        const kw = h.szenarien[n.toLowerCase()].kapitalwert;
        near(sum, kw, 0.01 * (h.modell.T + 1));
        near(zahl(zeile(z[i + 2 + h.modell.T])[iKum]), kw, 0.01);
    }
    assert.ok(z.some(l => l.startsWith('Variantenvergleich')));
});

test('#21 CSV Zeitreihen: ein Wert je Schritt, Zeitstempel MEZ, Last und Einspeisung konsistent', () => {
    assert.strictEqual(R.zeitstempel(0, 0.25), '01.01. 00:00');
    assert.strictEqual(R.zeitstempel(59 * 96 + 5, 0.25), '01.03. 01:15');
    assert.strictEqual(R.zeitstempel(8759, 1), '31.12. 23:00');
    const csv = R.csvZeitreihen(r).slice(1).split('\r\n').filter(Boolean);
    assert.strictEqual(csv.length, 2 + r.lastprofil.werte.length);
    const kopf = zeile(csv[1]);
    assert.ok(kopf.includes('Ladezustand Speicher [%]') && kopf.includes('Börsenpreis Day-Ahead [ct/kWh]'));
    // Netzbezug mit PV: Summe × Schritt = Jahreswert der Bilanz
    const iB = kopf.indexOf('Netzbezug mit PV [kW]');
    let e = 0;
    for (let i = 2; i < csv.length; i++) e += zahl(zeile(csv[i])[iB]) * r.lastprofil.schrittH;
    near(e, r.bilanz.netzbezugKWh, r.bilanz.netzbezugKWh * 1e-4);
});

test('#21 Textbausteine: Ausgangslage, Zusammenfassung, Risiken, Empfehlung, Grenzen des Modells', () => {
    const t = R.texte(r, v, s.anlagen);
    assert.ok(/Mittelspannungsanschluss/.test(t.ausgangslage));
    assert.ok(/synthetisches Lastprofil/.test(t.ausgangslage) && /regionalen Durchschnittswerten/.test(t.ausgangslage));
    assert.ok(/Kapitalwert von/.test(t.zusammenfassung));
    assert.ok(t.risiken.some(x => /regionaler Durchschnitt/.test(x)), 'Risiko Durchschnittswerte');
    assert.ok(t.empfehlung.length >= 2 && t.empfehlung.some(x => /Preisblatt/.test(x)));
    assert.ok(t.grenzen.some(x => /Lastprofil/.test(x)) && t.grenzen.some(x => /Wetterjahr|meteorologisch/.test(x)) && t.grenzen.some(x => /Tarif/.test(x)));
    // ohne PV: keine Zusammenfassung, aber Ausgangslage und Grenzen
    const s0 = PVC.createDefaultState(); s0.anlagen = [];
    const t0 = R.texte(M.computeAll(s0, { cache: {} }), P.getValues(s0), []);
    assert.strictEqual(t0.zusammenfassung, '');
    assert.ok(t0.ausgangslage && t0.grenzen.length > 3);
});
