'use strict';
/* #58 Sonstige Verbraucher – konstante Last mit Betriebszeiten, eigenes Profil per CSV */
const { loadSB, near, nearRel, assert } = require('./helpers');

function setup(jahr) {
    const ctx = loadSB();
    const tage = ctx.SBMath.kalender(jahr || 2027, 'ni');
    const vb = (w) => ctx.SBVerbraucher.createVerbraucher('sonstige', w);
    return { ctx, tage, vb };
}
const p2 = x => (x < 10 ? '0' : '') + x;
/** CSV „Datum;Uhrzeit von;Leistung [kW]“ in MEZ ohne Umstellung. */
function csv(jahr, f) {
    const lines = ['Datum;Uhrzeit von;Leistung [kW]'];
    const start = Date.UTC(jahr, 0, 1);
    for (let s = 0; s < 35040; s++) {
        const d = new Date(start + s * 900000);
        lines.push(`${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()};${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())};${f(s).toFixed(3).replace('.', ',')}`);
    }
    return lines.join('\n');
}
function einlesen(ctx, text) {
    const L = ctx.PVCLastgang;
    const res = L.processRows(L.parseCSV(text).rows, { unit: 'kW', stamp: 'start', zone: 'mez' });
    res.stats = L.kennzahlen(res.werte, res.jahr);
    return res;
}

test('Konstante Last 100 kW werktags 7–16 Uhr → 100 kW × 9 h × Anzahl Werktage', () => {
    const { ctx, tage, vb } = setup();
    const v = vb({ art_sonstige: 'konstant', leistung_kw: 100, von: 7, bis: 16, tage: 'werktage' });
    const r = ctx.SBMath.sonstige(v, { tage });
    const werktage = tage.filter(t => t.typ === 'werktag').length;
    assert.ok(werktage > 245 && werktage < 255, 'Werktage ' + werktage);
    near(ctx.SBMath.statistik(r.el).energieKWh, 100 * 9 * werktage, 1e-6);
    // Betrieb exakt 07:00–16:00
    const d = tage.findIndex(t => t.typ === 'werktag');
    assert.strictEqual(r.el[d * 96 + 27], 0);
    assert.strictEqual(r.el[d * 96 + 28], 100);
    assert.strictEqual(r.el[d * 96 + 63], 100);
    assert.strictEqual(r.el[d * 96 + 64], 0);
});

test('Ganzjährig: 8.760 Volllaststunden; über Mitternacht bis zum Folgetag', () => {
    const { ctx, tage, vb } = setup();
    near(ctx.SBMath.statistik(ctx.SBMath.sonstige(vb({ leistung_kw: 50, ganzjaehrig: true }), { tage }).el).energieKWh, 50 * 8760, 1e-6);
    const nacht = ctx.SBMath.sonstige(vb({ leistung_kw: 10, von: 22, bis: 6, tage: 'taeglich' }), { tage });
    near(ctx.SBMath.statistik(nacht.el).energieKWh, 10 * 8 * 365 - 10 * 6, 1e-6, 'letzte Nacht endet am Jahresende');
    assert.strictEqual(nacht.el[96 + 4], 10, '01:00 am 2. Tag aus der Schicht des 1. Tages');
});

test('Szenario-Energiefaktor skaliert die konstante Last', () => {
    const { ctx, tage, vb } = setup();
    const r = ctx.SBMath.MODELLE.sonstige(vb({ leistung_kw: 100, ganzjaehrig: true }), { tage, jahr: 2027, zeitreihen: {}, opt: { energieFaktor: 1.2 } });
    near(r.el[0], 120, 1e-9);
});

test('CSV-Profil ergibt dieselbe Jahresenergie wie im Lastgang-Import', () => {
    const { ctx, tage, vb } = setup(2027);
    const res = einlesen(ctx, csv(2027, s => 20 + 10 * Math.sin(s / 96 * 2 * Math.PI) + (s % 96 > 32 && s % 96 < 68 ? 15 : 0)));
    assert.strictEqual(res.jahr, 2027);
    const v = vb({ art_sonstige: 'profil' });
    v.profil = { id: 'p1', name: 'test.csv', jahr: res.jahr, energieKWh: res.stats.energieKWh, peakKW: res.stats.peakKW };
    const r = ctx.SBMath.sonstige(v, { tage, jahr: 2027, zeitreihen: { ['profil:' + v.id]: { id: 'p1', jahr: res.jahr, werte: res.werte } } });
    nearRel(ctx.SBMath.statistik(r.el).energieKWh, res.stats.energieKWh, 1e-12);
    assert.ok(r.el.every((x, i) => x === res.werte[i]), 'gleiches Jahr: unverändert');
    // Skalierung auf eine Jahresenergie
    v.skalieren = true; v.jahresenergie = 250000;
    const s = ctx.SBMath.sonstige(v, { tage, jahr: 2027, zeitreihen: { ['profil:' + v.id]: { id: 'p1', jahr: res.jahr, werte: res.werte } } });
    nearRel(ctx.SBMath.statistik(s.el).energieKWh, 250000, 1e-9);
});

test('Profil aus anderem Jahr: Wochentage auf den Bezugskalender ausgerichtet, Energie unverändert', () => {
    const { ctx, tage, vb } = setup(2027);
    // 2025: Werktage 1, Wochenende 0
    const tage25 = ctx.SBMath.kalender(2025, 'bund');
    const werte = new Float64Array(35040);
    tage25.forEach((t, d) => { if (t.wochentag >= 1 && t.wochentag <= 5) for (let q = 0; q < 96; q++) werte[d * 96 + q] = 1; });
    const v = vb({ art_sonstige: 'profil' });
    v.profil = { id: 'p2', name: 'x', jahr: 2025 };
    const r = ctx.SBMath.sonstige(v, { tage, jahr: 2027, zeitreihen: { ['profil:' + v.id]: { id: 'p2', jahr: 2025, werte } } });
    nearRel(ctx.SBMath.statistik(r.el).energieKWh, ctx.SBMath.statistik(werte).energieKWh, 1e-12);
    // Mitte des Jahres: Wochenenden 2027 ohne Last
    tage.slice(30, 330).forEach((t, i) => {
        const d = i + 30;
        assert.strictEqual(r.el[d * 96 + 40] > 0, t.wochentag >= 1 && t.wochentag <= 5, t.iso);
    });
    assert.ok(r.hinweise.some(h => /verschoben/.test(h)));
});

test('Fehlendes Profil: Hinweis, Nulllast, kein Absturz', () => {
    const { ctx, tage, vb } = setup();
    const v = vb({ art_sonstige: 'profil' });
    assert.ok(/kein Profil/.test(ctx.SBMath.sonstige(v, { tage }).hinweise[0]));
    v.profil = { id: 'weg', name: 'alt.csv', jahr: 2027 };
    const r = ctx.SBMath.sonstige(v, { tage, zeitreihen: {} });
    assert.ok(r.fehlt && /nicht vorhanden/.test(r.hinweise[0]));
    assert.strictEqual(ctx.SBMath.statistik(r.el).energieKWh, 0);
});

test('Kurzbeschreibung: Betriebszeit und Profilname', () => {
    const { ctx, vb } = setup();
    assert.strictEqual(ctx.SBVerbraucher.kurz(vb({ leistung_kw: 100, von: 7, bis: 16.5 })), '100 kW · 07:00–16:30 Uhr · Mo–Fr (ohne Feiertage)');
    const v = vb({ art_sonstige: 'profil' });
    assert.ok(/noch nicht eingelesen/.test(ctx.SBVerbraucher.kurz(v)));
});
