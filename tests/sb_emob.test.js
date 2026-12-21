'use strict';
/* #56 E-Mobilität – Ladesimulation mit Seed, Strategien, Ladepunkte */
const { loadSB, near, nearRel, assert } = require('./helpers');

function setup() {
    const ctx = loadSB();
    const tage = ctx.SBMath.kalender(2027, 'ni');
    const vb = (w) => ctx.SBVerbraucher.createVerbraucher('emob', w);
    const sim = (v, opt) => ctx.SBMath.emobilitaet(v, Object.assign({ tage }, opt || {}));
    return { ctx, tage, vb, sim };
}
function mittagsPV(kw) {
    const pv = new Float64Array(35040);
    for (let t = 0; t < pv.length; t++) { const q = t % 96; if (q >= 40 && q < 60) pv[t] = kw; }
    return pv;
}

test('Mulberry32: reproduzierbar, gleichverteilt in [0, 1)', () => {
    const { ctx } = setup();
    const a = ctx.SBMath.mulberry32(42), b = ctx.SBMath.mulberry32(42);
    let sum = 0;
    for (let i = 0; i < 10000; i++) { const x = a(); assert.strictEqual(x, b()); assert.ok(x >= 0 && x < 1); sum += x; }
    near(sum / 10000, 0.5, 0.02);
});

test('Gleicher Seed ergibt ein identisches Profil, anderer Seed ein anderes', () => {
    const { vb, sim } = setup();
    const a = sim(vb({ seed: 7, g2: true })).el, b = sim(vb({ seed: 7, g2: true })).el, c = sim(vb({ seed: 8, g2: true })).el;
    assert.ok(a.every((x, i) => x === b[i]));
    assert.ok(a.some((x, i) => x !== c[i]));
});

test('Geladene Energie = Fahrleistung × Verbrauch (± 1 %) bei ausreichender Standzeit', () => {
    const { vb, sim, tage } = setup();
    for (const strategie of ['ungesteuert', 'lastmanagement']) {
        const v = vb({ strategie, lm_deckel_kw: 100, g1_quote: 100, g1_ankunft_s: 0.5, g1_abfahrt_s: 0.5 });
        const r = sim(v);
        const werktage = tage.filter(t => t.typ === 'werktag').length;
        const soll = werktage * v.g1_anzahl * v.g1_km * v.g1_verbrauch / 100;
        nearRel(r.summen.sollKWh, soll, 1e-9, 'Soll');
        nearRel(r.summen.geladenKWh, soll, 0.01, strategie);
        nearRel(r.summen.energieKWh || r.el.reduce((a, x) => a + x, 0) * 0.25, r.summen.geladenKWh, 1e-9, 'Profil = geladene Energie');
        assert.strictEqual(r.summen.unvollstaendig, 0);
    }
});

test('Ungesteuert erzeugt eine höhere Spitze als Lastmanagement; der Deckel wird eingehalten', () => {
    const { vb, sim } = setup();
    const u = sim(vb({ strategie: 'ungesteuert', g2: true, lp_anzahl: 50 }));
    const lm = sim(vb({ strategie: 'lastmanagement', lm_deckel_kw: 150, g2: true, lp_anzahl: 50 }));
    assert.ok(u.summen.peakKW > lm.summen.peakKW, u.summen.peakKW + ' > ' + lm.summen.peakKW);
    assert.ok(lm.summen.peakKW <= 150 + 1e-9);
    nearRel(lm.summen.geladenKWh, u.summen.geladenKWh, 0.01, 'gleiche Energie');
});

test('Zu kleiner Deckel: Restenergie als Hinweis, nicht stillschweigend', () => {
    const { vb, sim } = setup();
    const r = sim(vb({ strategie: 'lastmanagement', lm_deckel_kw: 15 }));
    assert.ok(r.summen.unerfuelltKWh > 0);
    near(r.summen.geladenKWh + r.summen.unerfuelltKWh + r.summen.offenKWh, r.summen.sollKWh, 1e-6, 'Energiebilanz');
    assert.ok(r.hinweise.some(h => /nicht geladen/.test(h)), r.hinweise.join(' | '));
});

test('Weniger Ladepunkte als Fahrzeuge: Wartezeit, Ladepunkt wird nach Vollladung frei', () => {
    const { vb, sim } = setup();
    const blockiert = sim(vb({ lp_anzahl: 5, lp_freigabe: 'abfahrt' }));
    const umparken = sim(vb({ lp_anzahl: 5, lp_freigabe: 'voll' }));
    assert.ok(blockiert.summen.ohneLadepunkt > 0);
    assert.ok(umparken.summen.geladenKWh > blockiert.summen.geladenKWh);
    assert.ok(blockiert.summen.peakKW <= 5 * 11 + 1e-9, 'höchstens Ladepunkte × Leistung');
});

test('Fahrzeugleistung begrenzt zusätzlich zur Ladepunktleistung', () => {
    const { vb, sim } = setup();
    const r = sim(vb({ lp_kw: 150, g1_kw: 7, g1_anzahl: 3, lp_anzahl: 3 }));
    assert.ok(r.summen.peakKW <= 21 + 1e-9);
});

test('Über-Nacht-Standzeit: Abfahrt vor Ankunft bedeutet nächster Morgen', () => {
    const { vb, sim } = setup();
    const r = sim(vb({ g1_ankunft: 18, g1_abfahrt: 6, g1_ankunft_s: 0, g1_abfahrt_s: 0, g1_quote: 100, lp_kw: 11 }));
    // geladen wird ab 18 Uhr, nicht tagsüber
    let tags = 0;
    for (let t = 0; t < 35040; t++) { const q = t % 96; if (q >= 40 && q < 64) tags += r.el[t]; }
    assert.strictEqual(tags, 0);
    assert.strictEqual(r.summen.unvollstaendig, 0);
    assert.ok(r.summen.geladenKWh > 0);
});

test('PV-geführt: lädt in den Überschuss, ohne Überschuss wie Lastmanagement', () => {
    const { vb, sim } = setup();
    const r = sim(vb({ strategie: 'pv', lm_deckel_kw: 0 }), { pvUeberschuss: mittagsPV(80) });
    assert.ok(r.summen.pvAnteil > 0.9, 'PV-Anteil ' + r.summen.pvAnteil);
    nearRel(r.summen.geladenKWh, r.summen.sollKWh, 0.01);
    const ohne = sim(vb({ strategie: 'pv', lm_deckel_kw: 60 }));
    const lm = sim(vb({ strategie: 'lastmanagement', lm_deckel_kw: 60 }));
    assert.ok(ohne.el.every((x, i) => x === lm.el[i]));
    assert.ok(ohne.hinweise.some(h => /Kein PV-Überschuss/.test(h)));
    // wenig PV: Pflichtladung sorgt trotzdem für volle Fahrzeuge
    const wenig = sim(vb({ strategie: 'pv', lm_deckel_kw: 0 }), { pvUeberschuss: mittagsPV(5) });
    nearRel(wenig.summen.geladenKWh, wenig.summen.sollKWh, 0.01);
    assert.ok(wenig.summen.pvAnteil < 0.5);
});

test('Einsatztage: Sonn- und Feiertage ohne Ladung bei Mo–Fr, täglich mit', () => {
    const { vb, sim, tage } = setup();
    const r = sim(vb({ g1_tage: 'werktage', g1_ankunft_s: 0, g1_abfahrt_s: 0 }));
    tage.forEach((t, d) => {
        if (t.typ !== 'werktag') { let e = 0; for (let q = 0; q < 96; q++) e += r.el[d * 96 + q]; assert.strictEqual(e, 0, t.iso); }
    });
    const tgl = sim(vb({ g1_tage: 'taeglich' }));
    assert.ok(tgl.summen.vorgaenge > r.summen.vorgaenge * 1.3);
});

test('Profil über das Modellregister mit Szenario-Energiefaktor', () => {
    const { ctx, vb, tage } = setup();
    const v = vb({});
    const r1 = ctx.SBMath.MODELLE.emob(v, { tage, opt: { energieFaktor: 1 } });
    const r2 = ctx.SBMath.MODELLE.emob(v, { tage, opt: { energieFaktor: 1.2 } });
    nearRel(r2.summen.sollKWh, r1.summen.sollKWh * 1.2, 1e-9);
    assert.ok(/Gleichzeitigkeit/.test(r1.zusatz));
});
