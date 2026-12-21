'use strict';
/* #54 Wärmepumpe (Heizkennlinie, COP(T), Heizstab, Warmwasser, JAZ) und #55 Bestand/bivalente Betriebsweisen */
const { loadSB, near, nearRel, assert } = require('./helpers');

const OPT = { strompreis: 22, co2preis: 65, co2strom: 0.363, heute: 2026, jahrEnde: 2040 };
function setup() {
    const ctx = loadSB();
    const t = ctx.SBMath.temperatur(0).werte;
    const wp = (w) => ctx.SBVerbraucher.createVerbraucher('waermepumpe', w);
    const rechne = (v, temp) => ctx.SBMath.waermepumpe(v, t, temp || t, OPT);
    return { ctx, t, wp, rechne };
}

test('Jahreswärme trifft den eingegebenen Jahreswärmebedarf (± 1 %)', () => {
    const { wp, rechne } = setup();
    for (const ww of [0, 10, 30]) {
        const r = rechne(wp({ waerme_jahr: 400000, ww_anteil: ww }));
        nearRel(r.summen.waermeKWh, 400000, 0.01, 'Wärme bei WW ' + ww + ' %');
        nearRel(r.waermeWWKWh, 400000 * ww / 100, 0.001, 'Warmwasser');
    }
});

test('Elektrische Last steigt bei sinkender Außentemperatur monoton (gleiche Tagesstunde)', () => {
    const { wp, rechne, t } = setup();
    const r = rechne(wp({ ww_anteil: 10 }));
    for (let std = 0; std < 24; std++) {
        const pkte = [];
        for (let h = std; h < 8760; h += 24) pkte.push([t[h], r.el[h]]);
        pkte.sort((a, b) => b[0] - a[0]);
        for (let i = 1; i < pkte.length; i++) assert.ok(pkte[i][1] >= pkte[i - 1][1] - 1e-9, 'Stunde ' + std + ': ' + JSON.stringify(pkte[i - 1]) + ' → ' + JSON.stringify(pkte[i]));
    }
});

test('Jahreshöchstlast in der kältesten Stunde des Wetterjahres (monovalent mit Heizstab)', () => {
    const { wp, rechne } = setup();
    const r = rechne(wp({}));
    assert.strictEqual(r.summen.peakStunde, r.summen.kaeltesteStunde);
    assert.ok(r.summen.peakHeizstabKW > 0, 'Heizstab deckt die Spitze');
});

test('JAZ Luft/Wasser bei 35 °C Vorlauf liegt zwischen 3,5 und 4,5; höherer Vorlauf senkt die JAZ', () => {
    const { wp, rechne } = setup();
    const r35 = rechne(wp({ vl_norm: 35, vl_hg: 35, ww_anteil: 0 }));
    assert.ok(r35.summen.jaz >= 3.5 && r35.summen.jaz <= 4.5, 'JAZ ' + r35.summen.jaz);
    const r55 = rechne(wp({ vl_norm: 55, vl_hg: 35, ww_anteil: 0 }));
    assert.ok(r55.summen.jaz < r35.summen.jaz);
    const sole = rechne(wp({ vl_norm: 35, vl_hg: 35, ww_anteil: 0, art: 'sole' }));
    assert.ok(sole.summen.jaz > r35.summen.jaz, 'Sole effizienter als Luft');
});

test('Norm-Heizlast-Modus: Heizlast bei Norm-Außentemperatur wird getroffen', () => {
    const { ctx, wp } = setup();
    const v = wp({ bedarf_modus: 'heizlast', heizlast_kw: 250, absenkung: 0, ww_anteil: 0 });
    const tKonst = new Float64Array(8760).fill(v.t_norm);
    const r = ctx.SBMath.waermepumpe(v, tKonst, tKonst, OPT);
    near(r.q[100], 250, 1e-9);
});

test('Kälteres Jahr (Temperaturverschiebung) erhöht Wärme und Spitze', () => {
    const { ctx, wp, rechne } = setup();
    const v = wp({});
    const kalt = ctx.SBMath.temperatur(-3).werte;
    const a = rechne(v), b = rechne(v, kalt);
    assert.ok(b.summen.waermeKWh > a.summen.waermeKWh * 1.05);
    assert.ok(b.summen.peakElKW > a.summen.peakElKW);
});

test('Wärmebilanz: WP + Bestand + Heizstab = Wärmebedarf in jeder Betriebsweise', () => {
    const { wp, rechne } = setup();
    for (const bw of ['monovalent', 'parallel', 'alternativ', 'teilparallel', 'kosten']) {
        const r = rechne(wp({ betriebsweise: bw, leistung_kw: 120 }));
        const s = r.summen;
        near(s.wpThKWh + s.bestandKWh + s.heizstabKWh, s.waermeKWh, 1e-3, bw);
        for (let h = 0; h < 8760; h += 37) near(r.wpTh[h] + r.bestTh[h] + r.hsTh[h], r.q[h], 1e-9, bw + ' Stunde ' + h);
    }
});

test('Bivalent-alternativ: unterhalb des Bivalenzpunkts keine WP-Last', () => {
    const { wp, rechne, t } = setup();
    const r = rechne(wp({ betriebsweise: 'alternativ', t_biv: -2 }));
    let n = 0;
    for (let h = 0; h < 8760; h++) if (t[h] < -2) { n++; assert.strictEqual(r.wpEl[h], 0); assert.strictEqual(r.hsTh[h], 0); }
    assert.ok(n > 50, 'genügend Stunden unter −2 °C: ' + n);
});

test('Bivalent-parallel: geringere Spitze als monovalent mit Heizstab', () => {
    const { wp, rechne } = setup();
    const mono = rechne(wp({ betriebsweise: 'monovalent', leistung_kw: 120 }));
    const par = rechne(wp({ betriebsweise: 'parallel', leistung_kw: 120 }));
    assert.ok(par.summen.peakElKW < mono.summen.peakElKW * 0.5, par.summen.peakElKW + ' vs ' + mono.summen.peakElKW);
    assert.strictEqual(par.summen.heizstabKWh, 0);
});

test('Kalibrierung aus dem Verbrauch: Gas kWh Hs × Hi/Hs × Nutzungsgrad', () => {
    const { wp, rechne } = setup();
    const r = rechne(wp({ bedarf_modus: 'kalibrierung', bestand_typ: 'gas', verbrauch: 500000, bestand_eta: 90 }));
    nearRel(r.summen.waermeKWh, 500000 * 0.901 * 0.9, 0.01);
    // Pellets: t × 4.800 kWh/t × Nutzungsgrad
    const p = rechne(wp({ bedarf_modus: 'kalibrierung', bestand_typ: 'pellets', verbrauch: 80 }));
    nearRel(p.summen.waermeKWh, 80 * 4800 * 0.85, 0.01);
    // Vorher-Brennstoff entspricht wieder dem gemessenen Verbrauch
    nearRel(r.waerme.brennstoffVorEinheiten, 500000, 0.01);
});

test('Kostengeführt: teurer Strom → Bestand zuerst, billiger Strom → WP zuerst', () => {
    const { ctx, wp, t } = setup();
    const v = wp({ betriebsweise: 'kosten', leistung_kw: 150 });
    const teuer = ctx.SBMath.waermepumpe(v, t, t, Object.assign({}, OPT, { strompreis: 60 }));
    const billig = ctx.SBMath.waermepumpe(v, t, t, Object.assign({}, OPT, { strompreis: 10 }));
    assert.ok(teuer.summen.anteilBestand > 0.5, 'teuer: Bestand ' + teuer.summen.anteilBestand);
    assert.ok(billig.summen.anteilWP > 0.9, 'billig: WP ' + billig.summen.anteilWP);
});

test('BHKW: bleibt es, ändert sich seine Erzeugung nicht; fällt es weg, steigt der Netzbezug zusätzlich', () => {
    const { wp, rechne } = setup();
    const bleibt = rechne(wp({ bhkw: true, bhkw_el: 50, bhkw_th: 100, bhkw_bleibt: true }));
    const weg = rechne(wp({ bhkw: true, bhkw_el: 50, bhkw_th: 100, bhkw_bleibt: false }));
    near(bleibt.waerme.bhkw.stromVorKWh, bleibt.waerme.bhkw.stromNachKWh, 1e-6);
    assert.ok(bleibt.waerme.bhkw.stromVorKWh > 100000);
    const diff = weg.summen.elKWh - weg.summen.wpElKWh - weg.summen.heizstabKWh;
    nearRel(diff, weg.waerme.bhkw.stromVorKWh, 1e-9, 'Netzbezug + entfallene BHKW-Erzeugung');
});

test('Elektro-Direktheizung im Bestand wird vom Mehrverbrauch abgezogen', () => {
    const { wp, rechne } = setup();
    const r = rechne(wp({ bestand_typ: 'direkt' }));
    assert.ok(r.summen.elKWh < 0, 'Netzbezug sinkt: ' + r.summen.elKWh);
    nearRel(r.summen.elKWh, r.summen.wpElKWh + r.summen.heizstabKWh - r.summen.waermeKWh, 1e-9);
});

test('Fernwärme: reduzierter Anschlusswert bei bivalentem Betrieb', () => {
    const { wp, rechne } = setup();
    const r = rechne(wp({ bestand_typ: 'fernwaerme', betriebsweise: 'parallel', leistung_kw: 120 }));
    assert.ok(r.waerme.fwAnschlussNachKW > 0 && r.waerme.fwAnschlussNachKW < r.waerme.fwAnschlussVorKW);
    assert.ok(r.waerme.nachher.co2t < r.waerme.vorher.co2t);
});

test('BHKW in der Wärmekostenbilanz: Brennstoff vorher/nachher, entfallener Strom wird nachher zugekauft', () => {
    const { ctx, wp, rechne } = setup();
    const ohne = rechne(wp({ bhkw: false }));
    const bleibt = rechne(wp({ bhkw: true, bhkw_el: 50, bhkw_th: 100, bhkw_eta: 90, bhkw_bleibt: true }));
    const weg = rechne(wp({ bhkw: true, bhkw_el: 50, bhkw_th: 100, bhkw_eta: 90, bhkw_bleibt: false }));
    const B = ctx.SBMath.bestandDaten(wp({}), OPT);
    const hiCt = B.ctBrennstoffJeKWhWaerme * B.eta;           // ct je kWh Hi
    // Brennstoff des BHKW: (Wärme + Strom) / 90 %
    const bhkwHi = bleibt.waerme.bhkw.waermeVorKWh * 1.5 / 0.9;
    nearRel(bleibt.waerme.bhkw.brennstoffVorKWhHi, bhkwHi, 1e-9);
    const bestVor = bleibt.waerme.vorher.brennstoffEUR - bhkwHi * hiCt / 100;
    assert.ok(bestVor > 0 && bestVor < ohne.waerme.vorher.brennstoffEUR, 'Kessel liefert weniger, wenn das BHKW mitläuft');
    // Vorher kostet das BHKW mehr Brennstoff als der Kessel für dieselbe Wärme (es erzeugt zusätzlich Strom)
    assert.ok(bleibt.waerme.vorher.brennstoffEUR > ohne.waerme.vorher.brennstoffEUR);
    // Fällt das BHKW weg: kein BHKW-Brennstoff mehr, dafür Strom für die entfallene Eigenerzeugung
    near(weg.waerme.bhkw.brennstoffNachKWhHi, 0, 1e-9);
    nearRel(weg.waerme.bhkw.stromZukaufKWh, weg.waerme.bhkw.stromVorKWh, 1e-12);
    nearRel(weg.waerme.nachher.stromEUR, (weg.summen.wpElKWh + weg.summen.heizstabKWh + weg.waerme.bhkw.stromVorKWh) * OPT.strompreis / 100, 1e-9);
    near(bleibt.waerme.bhkw.stromZukaufKWh, 0, 1e-6);
});

test('Heizgrenze nicht über der Norm-Außentemperatur: kein NaN, sondern Hinweis und 1 K Abstand', () => {
    const { wp, rechne } = setup();
    const r = rechne(wp({ t_hg: 5, t_norm: 5 }));
    assert.ok(isFinite(r.summen.elKWh) && r.summen.elKWh > 0, 'Strom: ' + r.summen.elKWh);
    assert.ok(isFinite(r.summen.peakElKW));
    assert.ok(r.hinweise.some(h => /Heizgrenztemperatur/.test(h)), JSON.stringify(r.hinweise));
    const ref = rechne(wp({ t_hg: 5, t_norm: 4 }));
    nearRel(r.summen.elKWh, ref.summen.elKWh, 1e-12);
});
