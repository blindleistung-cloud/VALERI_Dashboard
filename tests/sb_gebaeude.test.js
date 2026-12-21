'use strict';
/* #57 Neues Gebäude – Modell-SLP im BDEW-Aufbau, Jahresverbrauch, Feiertage, Jahreszeiten */
const fs = require('fs');
const path = require('path');
const { ROOT, loadSB, near, nearRel, assert } = require('./helpers');

function setup(jahr) {
    const ctx = loadSB();
    const tage = ctx.SBMath.kalender(jahr || 2027, 'ni');
    const vb = (w) => ctx.SBVerbraucher.createVerbraucher('gebaeude', w);
    const rechne = (v, opt) => ctx.SBMath.gebaeude(v, Object.assign({ tage }, opt || {}));
    return { ctx, tage, vb, rechne };
}
const tagesSumme = (el, d) => { let s = 0; for (let q = 0; q < 96; q++) s += el[d * 96 + q]; return s; };
const tagesMax = (el, d) => { let m = 0; for (let q = 0; q < 96; q++) m = Math.max(m, el[d * 96 + q]); return m; };

test('Profildatei im BDEW-Aufbau: 3 Jahreszeiten × 3 Tagtypen × 96 Werte, Quelle und Stand je Profil', () => {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/slp/gebaeude.json'), 'utf8'));
    assert.ok(/keine amtlichen BDEW-Werte/.test(d.quelle));
    const typen = ['buero', 'werkstatt', 'unterkunft', 'kantine', 'rechenzentrum', 'lager'];
    assert.deepStrictEqual(Object.keys(d.profile).sort(), typen.slice().sort());
    typen.forEach(k => {
        const p = d.profile[k];
        assert.ok(p.quelle && p.stand && /^G\d|^H0/.test(p.bdew) && p.bdewHinweis && p.kennwertKWhM2a > 0, k);
        ['winter', 'uebergang', 'sommer'].forEach(z => ['werktag', 'samstag', 'sonntag'].forEach(t => {
            assert.strictEqual(p.werte[z][t].length, 96, k + ' ' + z + ' ' + t);
            assert.ok(p.werte[z][t].every(x => x >= 0));
        }));
    });
});

test('Jahressumme = Jahresverbrauch exakt (Rundung < 0,01 %), direkt und als Kennwert × Fläche', () => {
    const { vb, rechne, ctx } = setup();
    ['buero', 'werkstatt', 'unterkunft', 'kantine', 'rechenzentrum', 'lager'].forEach(typ => {
        const a = ctx.SBMath.statistik(rechne(vb({ gebaeudetyp: typ, verbrauch_modus: 'jahr', jahresverbrauch: 123456 })).el);
        nearRel(a.energieKWh, 123456, 1e-4, typ);
    });
    const b = rechne(vb({ gebaeudetyp: 'buero', verbrauch_modus: 'kennwert', bgf: 2500, kennwert: 42 }));
    nearRel(ctx.SBMath.statistik(b.el).energieKWh, 105000, 1e-4);
    // Kennwert 0 → Orientierungswert des Typs
    const c = rechne(vb({ gebaeudetyp: 'lager', verbrauch_modus: 'kennwert', bgf: 1000, kennwert: 0 }));
    nearRel(ctx.SBMath.statistik(c.el).energieKWh, 1000 * ctx.PVCData.get('slp/gebaeude').profile.lager.kennwertKWhM2a, 1e-4);
    // Szenario-Energiefaktor
    const e = rechne(vb({ verbrauch_modus: 'jahr', jahresverbrauch: 100000 }), { energieFaktor: 1.1 });
    nearRel(ctx.SBMath.statistik(e.el).energieKWh, 110000, 1e-4);
});

test('Werktag-Profil Büro hat höhere Tagesspitze als Sonntag', () => {
    const { vb, rechne, tage } = setup();
    const r = rechne(vb({ gebaeudetyp: 'buero' }));
    const mo = tage.findIndex(t => t.iso === '2027-03-01');   // Montag, Winter
    const so = tage.findIndex(t => t.iso === '2027-02-28');   // Sonntag, Winter
    assert.ok(tagesMax(r.el, mo) > tagesMax(r.el, so) * 2);
});

test('Feiertage Niedersachsen und 24.–31.12. wie Sonntag', () => {
    const { vb, rechne, tage } = setup(2027);
    const r = rechne(vb({ gebaeudetyp: 'buero' }));
    const idx = iso => tage.findIndex(t => t.iso === iso);
    const sonntag = tagesSumme(r.el, idx('2027-01-10'));                  // Sonntag im Winter
    near(tagesSumme(r.el, idx('2027-12-01')), tagesSumme(r.el, idx('2027-12-02')), 1e-9, 'zwei Winter-Werktage gleich');
    ['2027-01-01', '2027-12-24', '2027-12-27', '2027-12-31'].forEach(iso => near(tagesSumme(r.el, idx(iso)), sonntag, 1e-9, iso));
    // Reformationstag: 31.10.2028 ist ein Dienstag – in Niedersachsen Feiertag, bundesweit nicht
    const k = setup(2028);
    const i31 = k.tage.findIndex(t => t.iso === '2028-10-31'), iSo = k.tage.findIndex(t => t.iso === '2028-10-29');
    const ni = k.rechne(k.vb({ gebaeudetyp: 'buero' }));
    near(tagesSumme(ni.el, i31), tagesSumme(ni.el, iSo), 1e-9, 'NI: wie Sonntag');
    const bund = k.rechne(k.vb({ gebaeudetyp: 'buero' }), { tage: k.ctx.SBMath.kalender(2028, 'bund') });
    assert.ok(tagesSumme(bund.el, i31) > tagesSumme(bund.el, iSo) * 1.5, 'bundesweit: Werktag');
});

test('Jahreszeiten nach BDEW: Winter 01.11.–20.03., Sommer 15.05.–14.09., sonst Übergang', () => {
    const { ctx } = setup();
    const J = ctx.SBMath.jahreszeit;
    const t = (monat, tag) => ({ monat, tag });
    assert.strictEqual(J(t(1, 15)), 'winter');
    assert.strictEqual(J(t(3, 20)), 'winter');
    assert.strictEqual(J(t(3, 21)), 'uebergang');
    assert.strictEqual(J(t(5, 14)), 'uebergang');
    assert.strictEqual(J(t(5, 15)), 'sommer');
    assert.strictEqual(J(t(9, 14)), 'sommer');
    assert.strictEqual(J(t(9, 15)), 'uebergang');
    assert.strictEqual(J(t(10, 31)), 'uebergang');
    assert.strictEqual(J(t(11, 1)), 'winter');
    const r = setup().rechne(setup().vb({}));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r.summen.tageJeJahreszeit)), { winter: 140, uebergang: 102, sommer: 123 });
});

test('Amtliche BDEW-Tabellen ohne Codeänderung: eigenes Profil in derselben Struktur wird exakt skaliert', () => {
    const { ctx, vb, tage } = setup();
    const flach = { winter: {}, uebergang: {}, sommer: {} };
    Object.keys(flach).forEach(z => ['werktag', 'samstag', 'sonntag'].forEach(t => { flach[z][t] = new Array(96).fill(t === 'werktag' ? 200 : 100); }));
    const daten = { jahreszeiten: { winter: { von: '11-01', bis: '03-20' }, sommer: { von: '05-15', bis: '09-14' } }, wieSonntag: [],
        profile: { buero: { label: 'G1 amtlich', bdew: 'G1', kennwertKWhM2a: 30, quelle: 'BDEW', stand: '1999', werte: flach } } };
    const r = ctx.SBMath.gebaeude(vb({ verbrauch_modus: 'jahr', jahresverbrauch: 50000 }), { tage, getter: n => n === 'slp/gebaeude' ? daten : null });
    nearRel(ctx.SBMath.statistik(r.el).energieKWh, 50000, 1e-9);
    assert.strictEqual(r.profil.label, 'G1 amtlich');
    const ohne = ctx.SBMath.gebaeude(vb({}), { tage, getter: () => null });
    assert.ok(ohne.fehlt && /nicht geladen/.test(ohne.hinweise[0]));
});

test('Wärmepumpe für das Gebäude: Vorgaben verknüpft, ohne Bestand, Startjahr des Gebäudes', () => {
    const { ctx, vb } = setup();
    const g = vb({ startjahr: 2031, bgf: 4000, name: 'Neubau Nord' });
    const w = ctx.SBVerbraucher.TYPEN.gebaeude.wpVorgabe(g);
    const wp = ctx.SBVerbraucher.createVerbraucher('waermepumpe', w);
    assert.strictEqual(wp.gebaeudeId, g.id);
    assert.strictEqual(wp.startjahr, 2031);
    assert.strictEqual(wp.bestand_typ, 'keiner');
    assert.strictEqual(wp.waerme_jahr, 180000);
    assert.ok(/Neubau Nord/.test(wp.name));
});
