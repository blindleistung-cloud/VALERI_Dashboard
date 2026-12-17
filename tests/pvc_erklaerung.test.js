'use strict';
/* #37 – Speicher-Tab verständlich machen: Begriffe, Kapazität, Bemessungshilfe, Beispieltag, Tooltip-Einheiten */
const fs = require('fs');
const path = require('path');
const { loadPVC, near, assert, readJSON } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const ctx = loadPVC();
const Gl = ctx.PVCGlossar, S = ctx.PVCSpeicher, P = ctx.PVCParams, PVC = ctx.PVC, N = ctx.PVCNetz, M = ctx.PVCMath;

/* Folienwerte MS (CLAUDE.md): 0,82 ct + 139,46 €/kW·a ab 2.500 h; 5,64 ct + 19,02 €/kW·a darunter */
const TARIF = { grenzeH: 2500, ab: { ap: 0.82, lp: 139.46 }, unter: { ap: 5.64, lp: 19.02 } };
const UML = { stromsteuer: 2.05, kwkg: 0.446, offshore: 0.941, aufschlagA: 1.559, aufschlagB: 0.05, konzession: 0.11, grenzeKWh: 1000000 };

function wFuer(E, Pk) { return { netzbezugKWh: E, hoechstleistungKW: Pk, grenzwerte: N.grenzwerte(E, Pk, TARIF, UML), tarif: TARIF }; }

test('#37 Glossar: jeder Begriff hat Formel und Bedeutung; Gruppen grenze, speicher, bemessung', () => {
    assert.ok(Gl.BEGRIFFE.length >= 12);
    for (const b of Gl.BEGRIFFE) {
        assert.ok(b.id && b.begriff && b.formel && b.bedeutung, b.id);
        assert.ok(['grenze', 'speicher', 'bemessung'].includes(b.gruppe), b.id);
    }
    for (const id of ['benutzungsdauer', 'grenzleistung', 'abstandLeistung', 'abstandNetzbezug', 'naechsteKW', 'naechsteKWh', 'knick', 'vorladeSoc', 'vollzyklen', 'nennkapazitaet']) {
        assert.ok(Gl.begriff(id), id);
    }
    assert.ok(Gl.begriff('abstandLeistung').vorzeichen && Gl.begriff('abstandNetzbezug').vorzeichen, 'Vorzeichen erklärt');
    assert.deepStrictEqual(Array.from(Gl.glossar(['grenze']).map(b => b.gruppe).filter((g, i, a) => a.indexOf(g) === i)), ['grenze']);
    assert.strictEqual(Gl.erklaerung('gibtsnicht', {}), null);
});

test('#37 Erklärungen mit Ihren Zahlen: Referenzfall 2.200.000 kWh / 690 kW (3.188 h, Tarif ab 2.500 h)', () => {
    const w = wFuer(2200000, 690);
    assert.ok(/2\.200\.000 kWh ÷ 690,0 kW = 3\.188 h → Tarif ab 2\.500 h/.test(Gl.erklaerung('benutzungsdauer', w).beispiel), Gl.erklaerung('benutzungsdauer', w).beispiel);
    assert.ok(/= 880,0 kW/.test(Gl.erklaerung('grenzleistung', w).beispiel) && /darunter/.test(Gl.erklaerung('grenzleistung', w).beispiel));
    const al = Gl.erklaerung('abstandLeistung', w).beispiel;
    assert.ok(/= −190,0 kW/.test(al) && /bereits unter P\*/.test(al), al);
    const an = Gl.erklaerung('abstandNetzbezug', w).beispiel;
    assert.ok(/= \+475\.000 kWh\/a/.test(an), an);
    assert.ok(/139,46 €\/\(kW·a\)/.test(Gl.erklaerung('naechsteKW', w).beispiel));
    // Knick, kein Sprung: bei 2.500 h kosten beide Tarife je kWh fast gleich viel
    const k = Gl.erklaerung('knick', w).beispiel;
    assert.ok(/unter 6,40 ct\/kWh, ab 6,40 ct\/kWh/.test(k), k);
    // Spitze über P*: Vorzeichen umgekehrt
    const w2 = wFuer(1200000, 690);
    assert.ok(/= \+210,0 kW/.test(Gl.erklaerung('abstandLeistung', w2).beispiel));
    assert.ok(/−525\.000 kWh\/a/.test(Gl.erklaerung('abstandNetzbezug', w2).beispiel));
    assert.ok(/Tarif unter 2\.500 h/.test(Gl.erklaerung('benutzungsdauer', w2).beispiel));
    // Spalte der Variantentabelle wird genannt; Klartext für title-Attribute
    const mitTitel = Gl.erklaerung('grenzleistung', Object.assign({ titel: 'mit PV' }, w));
    assert.ok(/^Spalte „mit PV“: /.test(mitTitel.beispiel));
    assert.ok(/Grenzleistung P\*: P\* = Netzbezug/.test(Gl.alsText(mitTitel)));
    // Ohne Zahlen: Erklärung ohne Beispiel, kein Fehler
    assert.strictEqual(Gl.erklaerung('benutzungsdauer', null).beispiel, '');
    assert.strictEqual(Gl.erklaerung('bhNetto', {}).beispiel, '');
});

test('#37 Leseanleitung: links von P* hoher, rechts niedriger Leistungspreis; Knick, kein Sprung; Lage heute', () => {
    const t = Gl.leseanleitung(wFuer(1200000, 690));
    assert.ok(/Links von P\*/.test(t[0]) && /139,46/.test(t[0]));
    assert.ok(/Rechts von P\*/.test(t[1]) && /19,02/.test(t[1]));
    assert.ok(/knickt/.test(t[2]) && /springt nicht/.test(t[2]));
    assert.ok(/rechts von P\* \(Tarif unter 2\.500 h\)/.test(t[3]), t[3]);
    assert.ok(/links von P\*/.test(Gl.leseanleitung(wFuer(2200000, 690))[3]));
});

test('#37 Kapazität: Feld heißt Nennkapazität, nutzbare Kapazität = Nenn × SoC-Spanne als abgeleiteter Wert', () => {
    const p = P.def('sp_kapazitaet');
    assert.strictEqual(p.label, 'Nennkapazität (neu)');
    assert.ok(typeof p.abgeleitet === 'function');
    near(S.nutzbareKapazitaet(500, 5, 95), 450, 1e-9);
    near(Gl.nutzbareKapazitaet(500, 5, 95), 450, 1e-9);
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    assert.strictEqual(P.resolve(p.abgeleitet, s), 'nutzbar 450 kWh (Ladezustand 5–95 %)');
    P.setValue(s, 'sp_soc_min', 10);
    assert.strictEqual(S.kapazitaetText(s), 'nutzbar 425 kWh (Ladezustand 10–95 %)');
    assert.ok(/× \(95 % − 10 %\) = 425 kWh nutzbar/.test(Gl.erklaerung('nennkapazitaet', { nennKWh: 500, socMinPct: 10, socMaxPct: 95 }).beispiel));
    // Rechnung und Bezeichnung stimmen überein: Simulation nutzt die gleiche Spanne, Vollzyklen auf die nutzbare Kapazität
    const r = M.computeAll(s, { cache: {} });
    const x = r.speicher.sim;
    near(x.kapazitaetKWh, 500, 1e-6, 'Jahr 1 = Nennkapazität neu');
    near(x.nutzbarKWh, S.nutzbareKapazitaet(500, 10, 95), 1e-6);
    near(x.vollzyklen, x.entladungKWh / x.nutzbarKWh, 1e-9);
    // Beispielprojekte und Import unverändert: gleicher Wert, gleiche Bedeutung
    const t = PVC.deserializeState(JSON.stringify(PVC.buildExport(s)));
    assert.strictEqual(P.getValue(t, 'sp_kapazitaet'), 500);
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    assert.ok(!/Nutzbare Kapazität \(neu\)/.test(ui + fs.readFileSync(path.join(ROOT, 'pv_campus_speicher.js'), 'utf8')));
    assert.ok(/kWh Nennkapazität \(davon ' \+ fmt\(x\.nutzbarKWh\) \+ ' kWh nutzbar\)/.test(ui), 'Narrativ einheitlich');
});

test('#37 Bemessungshilfe: Knöpfe nennen vorher die geänderten Felder; nur vergrößern', () => {
    const v = { sp_strat_peak: false, sp_peak_modus: 'reduktion_kw', sp_peak_grenze: 700, sp_peak_sicherheit: 10, sp_kapazitaet: 500, sp_entladeleistung: 600, sp_ladeleistung: 100 };
    const beste = { grenzeKW: 625.8, kapazitaetKWh: 79, leistungKW: 97.7 };
    const nur = S.uebernahme(v, beste, false);
    assert.deepStrictEqual(Array.from(nur.map(a => a.id)), ['sp_strat_peak', 'sp_peak_modus', 'sp_peak_grenze']);
    assert.deepStrictEqual(Array.from(nur.map(a => a.neu)), [true, 'grenze', 636]);
    assert.ok(nur.every(a => a.aendert));
    const mit = S.uebernahme(v, beste, true);
    const kap = mit.find(a => a.id === 'sp_kapazitaet'), le = mit.find(a => a.id === 'sp_entladeleistung'), la = mit.find(a => a.id === 'sp_ladeleistung');
    assert.strictEqual(kap.neu, 500); assert.strictEqual(kap.aendert, false, 'nie verkleinern');
    assert.strictEqual(le.neu, 600); assert.strictEqual(la.neu, 100); assert.strictEqual(la.aendert, false);
    const klein = S.uebernahme(Object.assign({}, v, { sp_kapazitaet: 50, sp_ladeleistung: 50, sp_strat_peak: true, sp_peak_modus: 'grenze', sp_peak_grenze: 636 }), beste, true);
    assert.deepStrictEqual(Array.from(klein.filter(a => a.aendert).map(a => a.id + '=' + a.neu)), ['sp_kapazitaet=80', 'sp_ladeleistung=100']);
});

test('#37 Bemessungshilfe im Rechenkern: ignoriert eingestellte Größe, Beispiele zu Grenze, Speicher und Netto', () => {
    const s = PVC.createDefaultState();
    P.setValue(s, 'sp_aktiv', true);
    s.anlagen = [ctx.PVCPV.createAnlage('schraegdach', { kWp: 500 })];
    const r1 = M.computeAll(s, { cache: {} });
    P.setValue(s, 'sp_kapazitaet', 2000);
    P.setValue(s, 'sp_entladeleistung', 900);
    const r2 = M.computeAll(s, { cache: {} });
    const d1 = r1.speicher.dimensionierung, d2 = r2.speicher.dimensionierung;
    near(d1.beste.grenzeKW, d2.beste.grenzeKW, 1e-9, 'unabhängig von Kapazität und Leistung');
    near(d1.beste.nettoEURa, d2.beste.nettoEURa, 1e-9);
    const w = { dm: d1 };
    if (d1.beste.reduktionKW > 0) {
        assert.ok(/= [\d.]+,\d kW\.$/.test(Gl.erklaerung('bhGrenze', w).beispiel));
        assert.ok(/kWh Nennkapazität/.test(Gl.erklaerung('bhSpeicher', w).beispiel));
    }
    assert.ok(/ € − [\d.]+ € = −?[\d.]+ €\/a\./.test(Gl.erklaerung('bhNetto', w).beispiel), Gl.erklaerung('bhNetto', w).beispiel);
});

test('#37 Beispieltage: höchste Entladung, sonnigster Tag, höchste Netzspitze', () => {
    const dt = 0.25, spD = 96, tage = 10, n = spD * tage;
    const ent = new Float64Array(n), bez = new Float64Array(n), pv = new Float64Array(8760);
    for (let i = 0; i < n; i++) { bez[i] = 100; }
    ent[2 * spD + 40] = 50; ent[2 * spD + 41] = 50;          // Tag 3: 25 kWh Entladung
    ent[6 * spD + 10] = 80;                                  // Tag 7: 20 kWh
    for (let h = 0; h < 24; h++) pv[5 * 24 + h] = h > 8 && h < 16 ? 300 : 0;   // Tag 6 sonnig
    pv[1 * 24 + 12] = 900;                                   // Tag 2: kurz hoch, wenig Energie
    bez[8 * spD + 70] = 450;                                 // Tag 9: Jahresspitze
    const b = S.beispieltage({ schrittH: dt, entladung: ent, netzbezug: bez, pv: pv });
    assert.deepStrictEqual({ e: b.entladung, s: b.sonnig, p: b.spitze, t: b.tage }, { e: 2, s: 5, p: 8, t: 10 });
    // ohne PV und ohne Entladung: erster Tag
    const b0 = S.beispieltage({ schrittH: 1, entladung: new Float64Array(48), netzbezug: new Float64Array(48), pv: null });
    assert.deepStrictEqual([b0.entladung, b0.sonnig, b0.spitze, b0.tage], [0, 0, 0, 2]);
});

const idx = readJSON('data/pv/hannover/index.json');
test('#37 Tagesgang −30° / +30° spiegelbildlich um den wahren Mittag; Summe nie über AC-Leistung', () => {
    const files = idx.quelle === 'pvgis' ? ['data/pv/hannover/index.js'].concat(idx.dateien.map(f => 'data/' + f + '.js')) : [];
    const c = loadPVC({}, files);
    const A = c.PVCPV, MJ = A.MONAT_JE_STUNDE;
    const ost = A.createAnlage('schraegdach', { kWp: 500, neigung: 30, azimut: -30 }), west = A.createAnlage('schraegdach', { kWp: 500, neigung: 30, azimut: 30 });
    const e = A.erzeugung([ost, west]);
    const MITTAG = 12 + (15 - 9.738) * 4 / 60;             // wahrer Mittag Hannover im Jahresmittel ≈ 12:21 MEZ
    function mittel(st, monate) {
        const s0 = new Array(24).fill(0), n0 = new Array(24).fill(0);
        for (let h = 0; h < 8760; h++) if (!monate || monate.includes(MJ[h])) { s0[h % 24] += st[h]; n0[h % 24]++; }
        return s0.map((x, k) => x / n0[k]);
    }
    const sp = p => { let s = 0, w = 0; p.forEach((x, k) => { s += x; w += x * (k + 0.5); }); return w / s; };
    const po = mittel(e.anlagen[0].stunden), pw = mittel(e.anlagen[1].stunden);
    assert.ok(sp(po) < MITTAG && sp(pw) > MITTAG, '−30° vormittags, +30° nachmittags');
    assert.ok(Math.abs((sp(po) + sp(pw)) / 2 - MITTAG) < 0.15, 'Jahresmittel symmetrisch: ' + ((sp(po) + sp(pw)) / 2).toFixed(2) + ' h');
    // gespiegelter Verlauf: P_ost(t) ≈ P_west(2·Mittag − t), linear interpoliert
    const bei = (p, t) => { const x = t - 0.5, i = Math.floor(x), f = x - i; return (p[i] || 0) * (1 - f) + (p[i + 1] || 0) * f; };
    let diff = 0, sum = 0;
    for (let k = 0; k < 24; k++) { diff += Math.abs(po[k] - bei(pw, 2 * MITTAG - (k + 0.5))); sum += po[k]; }
    assert.ok(diff / sum < 0.12, 'Spiegelabweichung ' + (diff / sum * 100).toFixed(1) + ' %');
    // Sommermonate (Apr–Sep) einzeln: Mitte innerhalb ±0,35 h (Zeitgleichung, Wetter)
    for (let m = 3; m <= 8; m++) {
        const mo = sp(mittel(e.anlagen[0].stunden, [m])), mw = sp(mittel(e.anlagen[1].stunden, [m]));
        assert.ok(Math.abs((mo + mw) / 2 - MITTAG) < 0.35, 'Monat ' + (m + 1) + ': ' + ((mo + mw) / 2).toFixed(2));
    }
    // Summe nie über der AC-Leistung (kWp ÷ DC/AC je Teilanlage)
    const ac = A.acLeistung(ost) + A.acLeistung(west);
    let max = 0; for (const x of e.stunden) if (x > max) max = x;
    assert.ok(max <= ac + 1e-9, 'max ' + max.toFixed(1) + ' kW ≤ ' + ac.toFixed(1) + ' kW');
    for (let h = 0; h < 8760; h++) near(e.stunden[h], e.anlagen[0].stunden[h] + e.anlagen[1].stunden[h], 1e-9);
});

test('#37 Tooltip: Einheit und Nachkommastellen je Datenreihe (Ladezustand in %, sonst kW)', () => {
    const c = loadPVC({}, ['pv_campus_ui.js']);
    const U = c.PVCUI;
    assert.strictEqual(U.tooltipText({ label: 'Ladezustand', einheit: '%', nachkomma: 0 }, 95, { decimals: 1 }), 'Ladezustand: 95 %');
    assert.strictEqual(U.tooltipText({ label: 'Last' }, 412.34, { decimals: 1 }), 'Last: 412,3 kW');
    assert.strictEqual(U.tooltipText({ label: 'Ersparnis' }, 1234, { unit: '€/a' }), 'Ersparnis: 1.234 €/a');
    assert.strictEqual(U.tooltipText({ label: 'Faktor', einheit: '' }, 2, {}), 'Faktor: 2');
    // Gemischte Diagramme setzen die Einheit an der Datenreihe
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    assert.ok(/label: 'Ladezustand'[^,]*, data: dsoc,[^}]*yAxisID: 'y2', einheit: '%'/.test(ui), 'Beispieltag');
    assert.ok(/label: 'PV mittlerer Tag'[^}]*yAxisID: 'y2', einheit: 'kW'/.test(ui), 'Preise Tab 5');
    assert.ok(!/' kW' : ' ct\/kWh'/.test(ui), 'keine Sonderlösung mehr');
    // ⓘ-Erklärung und Glossar als HTML
    const html = U.info('grenzleistung', wFuer(2200000, 690));
    assert.ok(/class="pvc-info pvc-no-report"/.test(html) && /Mit Ihren Zahlen:/.test(html) && /880,0 kW/.test(html));
    assert.strictEqual(U.info('unbekannt', {}), '');
    assert.ok((U.glossarHTML().match(/<dt>/g) || []).length === Gl.BEGRIFFE.length);
});

test('#37 Seite: Glossar im Speicher-Tab und im Report-Anhang, Tagesauswahl, Skript eingebunden', () => {
    const html = fs.readFileSync(path.join(ROOT, 'pv-campus.html'), 'utf8');
    for (const id of ['id="pvc-sp-glossar"', 'id="pvc-report-glossar"', 'id="pvc-sp-tag-modus"', 'id="pvc-sp-tag-datum"', 'id="pvc-sp-tag-zurueck"', 'id="pvc-sp-tag-vor"',
        'value="sonnig"', 'value="spitze"', 'value="datum"', 'Begriffe der 2.500-h-Grenze']) assert.ok(html.includes(id), id);
    assert.ok(html.indexOf('pv_campus_glossar.js') > 0 && html.indexOf('pv_campus_glossar.js') < html.indexOf('pv_campus_ui.js'));
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    for (const t of ['Bemessungshilfe Peak Shaving – unabhängig vom eingestellten Speicher', 'Peak Shaving ist ausgeschaltet – Ihr Speicher senkt die Jahreshöchstleistung nicht',
        'Netzbezug begrenzen auf', 'Benötigter Speicher', 'Ihr Speicher (eingestellt)', 'Bemessener Speicher', 'Annahmen der Bemessungshilfe', 'PV je Teilanlage als eigene Linie',
        'Wetter des typischen Jahres (PVGIS, ', 'als Stufe darüber gezeichnet (z. B. 11:00–12:00)', 'der Ladezustand gilt für den Zeitpunkt']) assert.ok(ui.includes(t), t);
});

/* #41 – volle Breite, typischer Tag je Quartal (Median) */
test('#41 Quartale: Winter = Dez–Feb desselben Jahres, Frühling, Sommer, Herbst; 365 Tage vollständig', () => {
    const k = M.kalender(2026);
    const q = ['winter', 'fruehling', 'sommer', 'herbst'].map(key => S.quartalsTage(key, 365, k));
    assert.deepStrictEqual(q.map(t => t.length), [90, 92, 92, 91]);
    assert.strictEqual(new Set([].concat(...q)).size, 365);
    const monate = t => Array.from(new Set(t.map(d => k[d].monat))).sort((a, b) => a - b);
    assert.deepStrictEqual(monate(q[0]), [1, 2, 12]);
    assert.deepStrictEqual(monate(q[1]), [3, 4, 5]);
    assert.deepStrictEqual(monate(q[2]), [6, 7, 8]);
    assert.deepStrictEqual(monate(q[3]), [9, 10, 11]);
    assert.strictEqual(q[0][0], 0);                       // 1. Januar
    assert.strictEqual(k[q[0][q[0].length - 1]].iso, '2026-12-31');
    // ohne Kalender gleiche Einteilung (365 Tage)
    assert.deepStrictEqual(Array.from(S.quartalsTage('winter', 365)), Array.from(q[0]));
    assert.deepStrictEqual(Array.from(S.quartalsTage('gibtsnicht', 365, k)), []);
});

test('#41 Typischer Tag: Median je Schritt über die Tage des Quartals, getrennt je Reihe', () => {
    assert.strictEqual(S.median([5, 1, 3]), 3);
    assert.strictEqual(S.median([4, 1, 3, 2]), 2.5);
    assert.strictEqual(S.median([]), null);
    // drei Tage ¼-h: Tag 0 = 1, Tag 1 = 10, Tag 2 = 100 kW; Median = 10, Ausreißer ohne Einfluss
    const schrittH = 0.25, spD = 96, last = new Float64Array(3 * spD);
    for (let d = 0; d < 3; d++) for (let q = 0; q < spD; q++) last[d * spD + q] = [1, 10, 100][d] + q / 100;
    const pv = new Float64Array(8760); for (let h = 0; h < 72; h++) pv[h] = h % 24 === 12 ? [0, 50, 60][Math.floor(h / 24)] : 0;
    const t = S.typischerTag({ tage: [0, 1, 2], schrittH, schritte: { last }, stunden: { pv } });
    assert.strictEqual(t.tage, 3);
    assert.strictEqual(t.schritte.last.length, 96);
    near(t.schritte.last[0], 10, 1e-12);
    near(t.schritte.last[95], 10.95, 1e-12);
    assert.strictEqual(t.stunden.pv.length, 24);
    assert.strictEqual(t.stunden.pv[12], 50);
    assert.strictEqual(t.stunden.pv[11], 0);
    // gerade Anzahl Tage: Mittel der beiden mittleren
    near(S.typischerTag({ tage: [0, 1], schrittH, schritte: { last } }).schritte.last[0], 5.5, 1e-12);
    // konstante Tage → Median = Wert
    const k = new Float64Array(10 * 24).fill(7);
    assert.ok(S.typischerTag({ tage: [0, 3, 9], schrittH: 1, schritte: { k } }).schritte.k.every(x => x === 7));
});

test('#41 Typischer Tag: Ladezustand als Mittelwert mit Quartilen (zweigeteilte Verteilung, Median läge am Minimum)', () => {
    near(S.quantil([1, 2, 3, 4], 0.25), 1.75, 1e-12);
    near(S.quantil([1, 2, 3, 4], 0.75), 3.25, 1e-12);
    assert.strictEqual(S.quantil([7], 0.25), 7);
    assert.strictEqual(S.quantil([], 0.5), null);
    // 5 Tage stündlich: drei Tage leer (5 %), zwei Tage mittags voll (95 %)
    const soc = new Float64Array(5 * 24).fill(0.05);
    for (const d of [1, 3]) for (let h = 10; h < 18; h++) soc[d * 24 + h] = 0.95;
    const t = S.typischerTag({ tage: [0, 1, 2, 3, 4], schrittH: 1, schritte: { soc }, verteilung: { soc } });
    near(t.schritte.soc[12], 0.05, 1e-12, 'Median klebt am Minimum');
    const v = t.verteilung.soc;
    near(v.mittel[12], (3 * 0.05 + 2 * 0.95) / 5, 1e-12, 'Mittelwert zeigt die Ladung');
    near(v.p25[12], 0.05, 1e-12);
    near(v.p75[12], 0.95, 1e-12);
    near(v.mittel[3], 0.05, 1e-12);
    assert.strictEqual(v.mittel.length, 24);
    // Seite: Ladezustand im typischen Tag als Mittelwert mit Band
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    assert.ok(ui.includes('verteilung: { soc: soc }') && ui.includes('Ladezustand mittlere Hälfte der Tage'));
});

test('#37 Beispieltag: Ausrichtung sichtbar – Ost-Anlage vormittags, West-Anlage nachmittags; Teilanlagen nicht gestapelt', () => {
    const c = loadPVC({}, idx.quelle === 'pvgis' ? ['data/pv/hannover/index.js'].concat(idx.dateien.map(f => 'data/' + f + '.js')) : []);
    const A = c.PVCPV, S2 = c.PVCSpeicher;
    const tage = S2.quartalsTage('fruehling', 365);
    const spitze = az => {
        const a = A.createAnlage('schraegdach', { kWp: 100 });
        A.setFeld(a, 'neigung', 40); A.setFeld(a, 'azimut', az);
        const p = S2.typischerTag({ tage, schrittH: 1, stunden: { pv: A.erzeugung([a], {}).stunden } }).stunden.pv;
        // Schwerpunkt des Tagesgangs (Stundenmitte), robuster als die Stunde des Maximums
        return p.reduce((s, x, h) => s + x * (h + 0.5), 0) / p.reduce((s, x) => s + x, 0);
    };
    const ost = spitze(-90), sued = spitze(0), west = spitze(90);
    assert.ok(ost < sued && sued < west, 'Schwerpunkt Ost ' + ost.toFixed(1) + ' h < Süd ' + sued.toFixed(1) + ' h < West ' + west.toFixed(1) + ' h (MEZ)');
    assert.ok(west - ost >= 2, 'Ost und West mindestens 2 h auseinander (' + (west - ost).toFixed(1) + ' h)');
    assert.ok(Math.abs(sued - 12.3) < 0.7, 'Süd um den wahren Mittag (≈ 12:20 MEZ in Hannover): ' + sued.toFixed(1) + ' h');
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    const tag = ui.slice(ui.indexOf('function tagChart('), ui.indexOf('function tagChart(') + 9000);
    assert.ok(!/ot\.scales\.y\.stacked = true/.test(tag) && !/stack: 'pv'/.test(tag), 'PV im Beispieltag nicht gestapelt');
    assert.ok(tag.includes("label: 'PV gesamt'"), 'Summe als eigene Fläche');
});

test('#37 Typischer Tag: PV als Mittelwert je Stunde mit Schwerpunkt, Werte als Stufe über ihr Intervall', () => {
    const tag24 = f => Array.from({ length: 24 }, (_, h) => f(h));
    near(S.schwerpunktStunde(tag24(h => h === 11 ? 4 : 0)), 11.5, 1e-12, 'Stunde 11 = 11:00–12:00, Mitte 11:30');
    near(S.schwerpunktStunde(tag24(h => h === 10 || h === 11 ? 2 : 0)), 11, 1e-12);
    near(S.schwerpunktStunde(Array.from({ length: 96 }, (_, q) => q === 44 ? 1 : 0)), 11.125, 1e-12, 'Viertelstunden: 11:00–11:15');
    assert.strictEqual(S.schwerpunktStunde(tag24(() => 0)), null);
    // Mittelwert statt Median: eine einzelne Wetterspitze verschiebt den Median-Tag, den Mittelwert nur anteilig
    const pv = new Float64Array(8760);
    for (let d = 0; d < 5; d++) for (let h = 9; h < 16; h++) pv[d * 24 + h] = 10 - Math.abs(h - 12);
    pv[1 * 24 + 10] = 30; pv[2 * 24 + 10] = 30; pv[3 * 24 + 10] = 30;   // drei sonnige Vormittage
    const t = S.typischerTag({ tage: [0, 1, 2, 3, 4], schrittH: 1, stunden: { pv }, mittelStunden: { pv } });
    near(t.stunden.pv[10], 30, 1e-12, 'Median übernimmt die Spitze');
    near(t.mittelStunden.pv[10], (2 * 8 + 3 * 30) / 5, 1e-12, 'Mittelwert gewichtet');
    near(t.mittelStunden.pv[12], 10, 1e-12);
    assert.strictEqual(t.mittelStunden.pv.length, 24);
    // Seite: Stufe „before“ (Wert i gilt von Punkt i bis i+1), Achse bis 24:00, PV-Mittel, Schwerpunkt im Label, Tooltip mit Zeitspanne
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    const tag = ui.slice(ui.indexOf('function tagChart('), ui.indexOf('function tagChart(') + 12000);
    for (const t2 of ["var stufe = 'before'", "lab.push('24:00')", 'mittelStunden: pvM', "'Schwerpunkt ' + uhrDez(spk)", "lab[i] + '–' + lab[i + 1]", 'zeitpunkt: true']) assert.ok(tag.includes(t2), t2);
    assert.ok(!/stepped: true/.test(tag), 'alle Intervallreihen mit derselben Stufe');
});

test('#41 Seite: volle Breite, Beispieltag eigenständig mit Quartalsauswahl, Tabellen im Scroll-Rahmen', () => {
    const html = fs.readFileSync(path.join(ROOT, 'pv-campus.html'), 'utf8');
    for (const v of ['q:winter', 'q:fruehling', 'q:sommer', 'q:herbst']) assert.ok(html.includes('value="' + v + '"'), v);
    assert.ok(/Typischer Tag \(Median im Quartal\)/.test(html));
    assert.ok(html.indexOf('id="pvc-sp-tag"') < html.indexOf('id="pvc-sp-soc"'), 'Beispieltag vor dem Jahresverlauf');
    assert.ok(!/pvc-two-col">\s*<div>\s*<div class="pvc-chart-box"><canvas id="pvc-sp-soc"/.test(html), 'nicht mehr nebeneinander');
    const css = fs.readFileSync(path.join(ROOT, 'pv_campus.css'), 'utf8');
    assert.ok(/\.pvc-container \{ max-width: none; \}/.test(css));
    assert.ok(/\.pvc-chart-box\.pvc-tag-chart \{ height: 460px; \}/.test(css));
    const ui = fs.readFileSync(path.join(ROOT, 'pv_campus_ui.js'), 'utf8');
    assert.ok(ui.includes('function tabellenEinfassen()') && ui.includes('Typischer Tag im '));
});
