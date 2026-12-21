'use strict';
/* #53 – Temperaturdaten Hannover aus PVGIS, gleiches Wetterjahr wie die PV-Profile */
const { loadSB, readJSON, near, assert } = require('./helpers');

test('8.760 Stundenwerte, Jahresmittel in Hannover plausibel, kälteste Stunde im Winter', () => {
    const d = readJSON('data/wetter/hannover/temperatur.json');
    assert.strictEqual(d.werte.length, 8760);
    const mittel = d.werte.reduce((a, b) => a + b, 0) / 8760;
    assert.ok(mittel > 9 && mittel < 11, 'Jahresmittel ' + mittel);
    near(d.kennwerte.mittelC, mittel, 0.01);
    const imin = d.werte.indexOf(Math.min.apply(null, d.werte));
    const monat = new Date(Date.UTC(2027, 0, 1) + Math.floor(imin / 24) * 86400000).getUTCMonth() + 1;
    assert.ok([12, 1, 2].includes(monat), 'kälteste Stunde im Monat ' + monat);
    assert.strictEqual(d.kennwerte.minStunde, imin);
});

test('TMY-Monate der Temperatur = TMY-Monate der PV-Profile', () => {
    const t = readJSON('data/wetter/hannover/temperatur.json'), p = readJSON('data/pv/hannover/index.json');
    assert.deepStrictEqual(t.pvgis.tmy_monate, p.pvgis.tmy_monate);
    const ctx = loadSB();
    const w = ctx.SBMath.temperatur(0);
    assert.ok(w.ok);
    assert.strictEqual(w.tmyGleich, true);
    assert.strictEqual(w.hinweise.length, 0);
});

test('Temperaturverschiebung verschiebt jede Stunde, Heizgradstunden steigen', () => {
    const ctx = loadSB();
    const a = ctx.SBMath.temperatur(0), b = ctx.SBMath.temperatur(-3);
    for (let h = 0; h < 8760; h += 997) near(b.werte[h], a.werte[h] - 3, 1e-9);
    near(ctx.SBMath.heizgradstunden(a.werte, 15), a.kennwerte.heizgradstundenKh, 1);
    assert.ok(ctx.SBMath.heizgradstunden(b.werte, 15) > ctx.SBMath.heizgradstunden(a.werte, 15));
});

test('Ohne Temperaturdaten: verständlicher Hinweis statt Fehler', () => {
    const ctx = loadSB();
    const w = ctx.SBMath.temperatur(0, () => null);
    assert.strictEqual(w.ok, false);
    assert.ok(/build_wetter/.test(w.hinweise[0]));
});
