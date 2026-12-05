'use strict';
/* #12 – PV-Ertragsprofile Referenzstandort Hannover (PVGIS bzw. Ersatzmodell) */
const fs = require('fs');
const path = require('path');
const { loadPVC, near, assert, readJSON } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const ctx = loadPVC();
const A = ctx.PVCPV;
const sum = a => { let s = 0; for (const x of a) s += x; return s; };

/** Anteil der Tagesenergie außerhalb 9–16 Uhr (Breite des Tagesprofils). */
function randAnteil(stunden) {
    let rand = 0, ges = 0;
    for (let i = 0; i < stunden.length; i++) { const h = i % 24; ges += stunden[i]; if (h < 9 || h >= 16) rand += stunden[i]; }
    return rand / ges;
}

const pvgisDa = readJSON('data/pv/hannover/index.json').quelle === 'pvgis';

/** Energieschwerpunkt im Tagesverlauf (Stunden MEZ, Intervallmitte h + 0,5). */
function schwerpunkt(werte) {
    let s = 0, w = 0;
    for (let i = 0; i < werte.length; i++) { s += werte[i]; w += werte[i] * ((i % 24) + 0.5); }
    return w / s;
}
/* Wahrer Mittag Hannover (9,74° O) im Jahresmittel ≈ 12:21 MEZ */
const MITTAG_MEZ = 12 + (15 - 9.738) * 4 / 60;

test('Ohne PVGIS-Dateien: Ersatzmodell, deutlich gekennzeichnet', () => {
    const q = A.profilQuelle();
    assert.strictEqual(q.quelle, 'ersatzmodell');
    const e = A.erzeugung([A.createAnlage('schraegdach', { kWp: 100 })]);
    assert.strictEqual(e.quelle, 'ersatzmodell');
    assert.ok(/Ersatzmodell/.test(A.quelltext(e)) && /tools\/build_pv_profiles\.py/.test(A.quelltext(e)));
    assert.strictEqual(e.standort.name, 'Hannover');
});

test('Süd 30°, 14 % Verluste: rund 950 kWh/kWp (930–1.000, Hannover)', () => {
    const r = A.anlagenErtrag(A.createAnlage('schraegdach', { kWp: 100 }));
    assert.ok(r.spezKWhkWp >= 930 && r.spezKWhkWp <= 1000, 'spez. Ertrag ' + r.spezKWhkWp.toFixed(0));
    assert.strictEqual(r.stunden.length, 8760);
    near(sum(r.monate), r.ertragKWh, 1e-6);
    near(sum(r.stunden), r.ertragKWh, 1e-6);
    // Sommerhalbjahr dominiert, Dezember klein
    assert.ok(r.monate[5] > 4 * r.monate[11]);
    // nachts kein Ertrag
    for (let d = 0; d < 365; d += 30) assert.strictEqual(r.stunden[d * 24 + 1], 0);
});

test('Ost-West 10°: geringerer spezifischer Ertrag, breiteres Tagesprofil', () => {
    const sued = A.anlagenErtrag(A.createAnlage('schraegdach', { kWp: 100 }));
    const ow = A.anlagenErtrag(A.createAnlage('flachdach_ow', { kWp: 100 }));
    assert.ok(ow.spezKWhkWp < sued.spezKWhkWp, ow.spezKWhkWp + ' < ' + sued.spezKWhkWp);
    assert.ok(ow.spezKWhkWp > 0.8 * sued.spezKWhkWp);
    assert.ok(randAnteil(ow.stunden) > randAnteil(sued.stunden), 'O/W hat mehr Ertrag am Morgen und Abend');
    // Ost- und Westhälfte sind (fast) spiegelbildlich
    const ost = A.basisProfil(10, -90).werte, west = A.basisProfil(10, 90).werte;
    assert.ok(Math.abs(sum(ost) - sum(west)) / sum(ost) < 0.03);
});

test('Fassade 90° liefert deutlich weniger als Schrägdach, Winteranteil höher', () => {
    const sued = A.anlagenErtrag(A.createAnlage('schraegdach', { kWp: 100 }));
    const fas = A.anlagenErtrag(A.createAnlage('fassade', { kWp: 100 }));
    assert.ok(fas.spezKWhkWp < 0.8 * sued.spezKWhkWp);
    assert.ok(fas.monate[11] / fas.ertragKWh > sued.monate[11] / sued.ertragKWh);
});

test('Zeitbezug: Südprofil um den wahren Mittag zentriert (±15 min), Ost vor West', () => {
    const sued = schwerpunkt(A.basisProfil(30, 0).werte);
    assert.ok(Math.abs(sued - MITTAG_MEZ) < 0.25, 'Schwerpunkt ' + sued.toFixed(2) + ' h statt ' + MITTAG_MEZ.toFixed(2) + ' h');
    assert.ok(schwerpunkt(A.basisProfil(10, -90).werte) < sued && schwerpunkt(A.basisProfil(10, 90).werte) > sued);
});

test('Verluste, Verschattung, Standortfaktor, Degradation wirken multiplikativ', () => {
    const a = A.createAnlage('schraegdach', { kWp: 100 });
    a.dcac = 0.8;   // keine Kappung
    const basis = A.anlagenErtrag(a).ertragKWh;
    const b = Object.assign({}, a, { verluste: 24 });
    near(A.anlagenErtrag(b).ertragKWh, basis * 0.76 / 0.86, 1e-6);
    const c = Object.assign({}, a, { verschattung: 10 });
    near(A.anlagenErtrag(c).ertragKWh, basis * 0.9, 1e-6);
    near(A.anlagenErtrag(a, { standortfaktor: 1.1 }).ertragKWh, basis * 1.1, 1e-6);
    near(A.anlagenErtrag(a, { betriebsjahr: 11 }).ertragKWh, basis * Math.pow(0.996, 10), 1e-6);
});

test('Wechselrichter-Kappung: AC-Leistung nie über kWp ÷ DC/AC', () => {
    const a = A.createAnlage('schraegdach', { kWp: 100 });
    a.dcac = 1.6;
    const r = A.anlagenErtrag(a);
    const pac = 100 / 1.6;
    assert.ok(Math.max(...r.stunden) <= pac + 1e-9);
    assert.ok(r.kappungKWh > 0);
    near(r.dcKWh - r.ertragKWh, r.kappungKWh, 1e-6);
});

test('Azimut außerhalb ±90° wird begrenzt und mit Hinweis versehen', () => {
    const r = A.basisProfil(30, 150);
    assert.ok(r.hinweise.length === 1 && /außerhalb/.test(r.hinweise[0]));
    near(sum(r.werte), sum(A.basisProfil(30, 90).werte), 1e-6);
});

test('Erzeugung aller Teilanlagen: nur aktive, Summen konsistent', () => {
    const a1 = A.createAnlage('schraegdach', { kWp: 100 }), a2 = A.createAnlage('flachdach_ow', { kWp: 50 }), a3 = A.createAnlage('carport', { kWp: 30 });
    a3.aktiv = false;
    const e = A.erzeugung([a1, a2, a3]);
    assert.strictEqual(e.anlagen.length, 2);
    near(e.kWp, 150, 0);
    near(e.ertragKWh, e.anlagen[0].ertragKWh + e.anlagen[1].ertragKWh, 1e-6);
    near(sum(e.stunden), e.ertragKWh, 1e-6);
    near(sum(e.monate), e.ertragKWh, 1e-6);
    assert.ok(e.spitzeKW > 0 && e.spitzeKW <= 100 / 1.1 + 50 / 1.1 + 1e-9);
});

test('PVGIS-Raster: Profile aus data/pv, bilineare Interpolation zwischen Neigung und Azimut', () => {
    const c = loadPVC();
    const N = [0, 10, 15, 20, 30, 40, 90], AZ = [-90, -60, -30, 0, 30, 60, 90];
    const wert = (n, a) => 100 + n * 2 + a;          // konstantes Profil je Rasterpunkt
    const dateien = [];
    for (const n of N) {
        const prof = {};
        for (const a of (n === 0 ? [0] : AZ)) prof[String(a)] = new Array(8760).fill(n === 0 ? 100 : wert(n, a));
        c.PVCData.put('pv/hannover/neigung_' + n, { schemaVersion: 1, art: 'pv-profil', neigung: n, azimute: n === 0 ? [0] : AZ, profile: prof });
        dateien.push('pv/hannover/neigung_' + n);
    }
    // Index zuletzt: vorher ist die Quelle noch unvollständig
    c.PVCData.put('pv/hannover/index', { schemaVersion: 1, art: 'pv-profile-index', quelle: 'pvgis', neigungen: N, azimute: AZ, dateien: dateien.concat(['pv/hannover/fehlt']), pvgis: { version: 'Test', raddatabase: 'X' }, erzeugt: '2026-12-04' });
    assert.strictEqual(c.PVCPV.profilQuelle().quelle, 'ersatzmodell');
    assert.ok(c.PVCPV.profilQuelle().unvollstaendig);
    c.PVCData.get('pv/hannover/index').dateien = dateien;
    assert.strictEqual(c.PVCPV.profilQuelle().quelle, 'pvgis');
    // Rasterpunkt exakt
    near(c.PVCPV.basisProfil(30, 0).werte[100], wert(30, 0), 1e-9);
    // Zwischen 20/30° und 0/30° Azimut: linear in beiden Richtungen
    near(c.PVCPV.basisProfil(25, 15).werte[100], wert(25, 15), 1e-9);
    // Zwischen 0° (nur ein Profil) und 10°: Gewichtung 50/50
    near(c.PVCPV.basisProfil(5, 30).werte[100], 0.5 * 100 + 0.5 * wert(10, 30), 1e-9);
    const e = c.PVCPV.erzeugung([c.PVCPV.createAnlage('schraegdach', { kWp: 10 })]);
    assert.strictEqual(e.quelle, 'pvgis');
    assert.ok(/PVGIS/.test(c.PVCPV.quelltext(e)));
});

test('Parameter Standortfaktor (Stellschraube, 1,00) und Ergebnisblock im Rechenkern', () => {
    const { PVC, PVCParams: P, PVCMath: M } = ctx;
    const d = P.def('erz_standortfaktor');
    assert.strictEqual(d.category, 'stellschraube');
    assert.strictEqual(P.getDefault(PVC.createDefaultState(), 'erz_standortfaktor'), 1);
    assert.ok(d.source && d.asOf);
    const s = PVC.createDefaultState();
    const r = M.computeAll(s, { cache: {} });
    assert.ok(r.erzeugung && r.erzeugung.anlagen.length === 1);
    P.setValue(s, 'erz_standortfaktor', 1.1);
    s.anlagen[0].dcac = 0.8;
    const r2 = M.computeAll(s, { cache: {} });
    s.anlagen[0].dcac = 0.8;
    P.setValue(s, 'erz_standortfaktor', 1);
    const r1 = M.computeAll(s, { cache: {} });
    near(r2.erzeugung.ertragKWh, r1.erzeugung.ertragKWh * 1.1, 1e-6);
    assert.strictEqual(PVC.PV_PROFIL_INDEX, 'pv/hannover/index');
});

test('Profilerzeugung: Werkzeug vorhanden; erzeugte Dateien (falls vorhanden) schemagerecht', () => {
    const py = fs.readFileSync(path.join(ROOT, 'tools/build_pv_profiles.py'), 'utf8');
    assert.ok(/'loss': 0/.test(py) && /52\.374/.test(py) && /seriescalc/.test(py) && /tmy/.test(py));
    assert.ok(/def stundenmittel/.test(py), 'Momentanwerte werden auf Stundenmittel umgerechnet');
    const idx = readJSON('data/pv/hannover/index.json');
    assert.strictEqual(idx.art, 'pv-profile-index');
    assert.ok(fs.existsSync(path.join(ROOT, 'data/pv/hannover/index.js')), 'Spiegel index.js fehlt');
    if (!pvgisDa) {   // Platzhalter: noch nicht erzeugt → Ersatzmodell (siehe oben)
        assert.strictEqual(idx.quelle, 'ersatzmodell');
        assert.deepStrictEqual(idx.dateien, []);
        const c = loadPVC({}, ['data/pv/hannover/index.js']);
        assert.strictEqual(c.PVCPV.profilQuelle().quelle, 'ersatzmodell');
        return;
    }
    assert.strictEqual(idx.art, 'pv-profile-index');
    assert.ok(idx.pvgis && idx.pvgis.raddatabase && idx.erzeugt);
    for (const f of idx.dateien) {
        const d = readJSON('data/' + f + '.json');
        assert.strictEqual(d.art, 'pv-profil');
        for (const a of d.azimute) assert.strictEqual(d.profile[String(a)].length, 8760);
        assert.ok(fs.existsSync(path.join(ROOT, 'data', f + '.js')), 'Spiegel ' + f + '.js fehlt');
    }
    // mit den echten Profilen: Süd 30° nach 14 % Verlusten im erwarteten Bereich
    const c = loadPVC({}, ['data/pv/hannover/index.js'].concat(idx.dateien.map(f => 'data/' + f + '.js')));
    assert.strictEqual(c.PVCPV.profilQuelle().quelle, 'pvgis');
    const r = c.PVCPV.anlagenErtrag(c.PVCPV.createAnlage('schraegdach', { kWp: 100 }));
    assert.ok(r.spezKWhkWp >= 900 && r.spezKWhkWp <= 1050, 'PVGIS Süd 30°: ' + r.spezKWhkWp.toFixed(0));
    // PVGIS-SARAH liefert Momentanwerte (hh:10): Stundenwerte müssen auf die Intervallmitte bezogen sein
    assert.ok(idx.zeitbezug && idx.zeitstempelMinuteMEZ !== undefined, 'Zeitbezug im Index dokumentiert');
    const sp = schwerpunkt(c.PVCPV.basisProfil(30, 0).werte);
    assert.ok(Math.abs(sp - MITTAG_MEZ) < 0.25, 'PVGIS-Schwerpunkt ' + sp.toFixed(2) + ' h statt ' + MITTAG_MEZ.toFixed(2) + ' h');
    const ost = c.PVCPV.anlagenErtrag(c.PVCPV.createAnlage('flachdach_ow', { kWp: 100 }));
    assert.ok(ost.spezKWhkWp < r.spezKWhkWp);
});
