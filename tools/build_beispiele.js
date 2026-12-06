#!/usr/bin/env node
/*
 * tools/build_beispiele.js – erzeugt die drei Beispielprojekte des
 * PV-Campus Analysators (#28) unter data/beispiele/.
 *
 * Jedes Beispiel ist eine fiktive Liegenschaft. Die Eingaben werden hier mit
 * dem Rechenkern selbst aufgebaut (createDefaultState, setValue, createAnlage),
 * damit sie zum aktuellen Datenschema passen; der ¼-h-Lastgang wird beim
 * Laden aus der Beschreibung `lastgang` mit festem Seed erzeugt
 * (PVCBeispiele.lastgang). Das Skript rechnet jedes Beispiel durch und bricht
 * ab, wenn die Aussage des Beispiels im Szenario Likely nicht gilt.
 *
 * Aufruf:  node tools/build_beispiele.js   danach:  node tools/build_data_js.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
process.chdir(ROOT);
const { loadPVC } = require('../tests/helpers');

const SPOT = ['data/spot/index.js', 'data/spot/2023.js', 'data/spot/2024.js', 'data/spot/2025.js'];
const PVF = ['data/pv/hannover/index.js'].concat(fs.readdirSync('data/pv/hannover').filter(f => /^neigung.*\.js$/.test(f)).map(f => 'data/pv/hannover/' + f));
const ctx = loadPVC({}, PVF.concat(SPOT));
const { PVC, PVCParams: P, PVCMath: M, PVCPV, PVCBeispiele: B } = ctx;

const STAND = '2026-12-06';
const FOLIE_VNB = 'Fiktiver Verteilnetzbetreiber – Folienwerte MS (Tagung Energiemanagement 2026)';

/** Gemeinsame Vorgaben: Folienwerte als VNB-Preisblatt, damit die Beispiele nicht von Regionaldurchschnitten abhängen. */
function basis(s, name, nr) {
    P.setValue(s, 'lg_name', name);
    P.setValue(s, 'lg_nummer', 'BSP-' + nr);
    P.setValue(s, 'netz_vnb', 'Netz Musterstadt GmbH (fiktiv)');
    P.setValue(s, 'netz_vnb_werte', true);
    P.setValue(s, 'netz_vnb_quelle', FOLIE_VNB);
    P.setValue(s, 'netz_vnb_stand', STAND);
    P.setValue(s, 'netz_ap_unter', 5.64); P.setValue(s, 'netz_lp_unter', 19.02);
    P.setValue(s, 'netz_ap_ab', 0.82); P.setValue(s, 'netz_lp_ab', 139.46);
    s.anlagen = [];
}

const BEISPIELE = [
    {
        id: 'beispiel1', nr: 1, titel: 'Beispiel 1 – Depot: PV lohnt sich nicht',
        kurz: 'Lager mit geringer Tageslast, teure Fassaden- und Carportflächen, kurze Restnutzungsdauer',
        lastgang: {
            seed: 1101, jahr: 2025, grundlastKW: 22, winter: 0.5, tagKW: 15, tagVon: 7, tagBis: 15, tagWinter: 0.3, wochenende: 0.1,
            abendKW: 35, abendVon: 16, abendBis: 23, rauschen: 0.05,
            spitzen: [{ kw: 40, dauerQh: 4, jeWoche: 2, von: 5, bis: 8 }]
        },
        aufbau(s) {
            basis(s, 'Depot Nord (Beispiel, fiktiv)', 1);
            P.setValue(s, 'lg_profiltyp', 'kaserne');
            P.setValue(s, 'lg_einspeisegrenze', 300);
            s.anlagen.push(PVCPV.createAnlage('fassade', { name: 'Fassade Halle West', kWp: 120, azimut: 90, investEURkWp: 1650 }));
            s.anlagen.push(PVCPV.createAnlage('carport', { name: 'Carport Fuhrpark', kWp: 80, investEURkWp: 1700 }));
            P.setValue(s, 'pr_energie', 7.5);
            P.setValue(s, 'wi_laufzeit', 15);
            P.setValue(s, 'sp_aktiv', true);
            P.setValue(s, 'sp_kapazitaet', 200); P.setValue(s, 'sp_ladeleistung', 100); P.setValue(s, 'sp_entladeleistung', 100);
        },
        pruefe(r) {
            const pv = r.wirtschaft.varianten.find(x => x.id === 'pv'), sp = r.wirtschaft.varianten.find(x => x.id === 'speicher');
            return [['Kapitalwert PV < 0', pv.szenarien.likely.kapitalwert < 0], ['Kapitalwert PV + Speicher < 0', sp.szenarien.likely.kapitalwert < 0]];
        },
        steckbrief: {
            ausgangslage: 'Depot mit Lagerhallen und Werkstatt: wenig Verbrauch am Tag, Beleuchtung und Heizung abends, nachts und im Winter. Geeignete Flächen sind nur eine nach Westen gerichtete Hallenfassade und ein Carport. Die Liegenschaft soll in 15 Jahren aufgegeben werden; der Strom ist günstig eingekauft.',
            ergebnis: 'Die PV erzeugt vor allem dann, wenn das Depot wenig braucht – gut ein Drittel geht für rund 4,5 ct/kWh ins Netz. Die teuren Bauformen und die kurze Nutzungsdauer lassen den Kapitalwert negativ werden. Ein Speicher hilft nicht: Er hat wenig Überschuss zu verschieben und keine nutzbare Spitze.',
            stellschrauben: ['Investition je kWp (Fassade, Carport)', 'Betrachtungszeitraum (Restnutzungsdauer der Liegenschaft)', 'Eigenverbrauch (Lastprofil passt nicht zur Erzeugung)'],
            kippt: 'Das Ergebnis kippt, wenn eine günstige Dachfläche (≤ 1.000 €/kWp, Süd) genutzt werden kann und die Liegenschaft mindestens 25 Jahre weiterbetrieben wird – dann wird die PV trotz hoher Einspeisung wirtschaftlich.'
        }
    },
    {
        id: 'beispiel2', nr: 2, titel: 'Beispiel 2 – Werkstätten: nur PV lohnt sich besonders',
        kurz: 'Hohe, gleichmäßige Last, günstige Freifläche, PV-Leistung unter der Tageslast',
        lastgang: {
            seed: 2202, jahr: 2025, grundlastKW: 520, winter: 0.12, tagKW: 330, tagVon: 6, tagBis: 18, tagWinter: 0.1, wochenende: 0.35,
            abendKW: 60, abendVon: 18, abendBis: 22, rauschen: 0.04,
            spitzen: [{ kw: 120, dauerQh: 6, jeWoche: 3, von: 7, bis: 15 }]
        },
        aufbau(s) {
            basis(s, 'Instandsetzungswerk Süd (Beispiel, fiktiv)', 2);
            P.setValue(s, 'lg_profiltyp', 'werkstatt');
            P.setValue(s, 'lg_einspeisegrenze', 500);
            s.anlagen.push(PVCPV.createAnlage('freiflaeche', { name: 'Freifläche Übungsgelände', kWp: 450, investEURkWp: 720 }));
            s.anlagen.push(PVCPV.createAnlage('flachdach_sued', { name: 'Flachdach Werkhalle 3', kWp: 150, investEURkWp: 950 }));
            P.setValue(s, 'pr_energie', 11);
            P.setValue(s, 'wi_laufzeit', 25);
            P.setValue(s, 'sp_aktiv', true);
            P.setValue(s, 'sp_kapazitaet', 400); P.setValue(s, 'sp_ladeleistung', 200); P.setValue(s, 'sp_entladeleistung', 200);
        },
        pruefe(r) {
            const pv = r.wirtschaft.varianten.find(x => x.id === 'pv');
            return [['Kapitalwert PV deutlich > 0', pv.szenarien.likely.kapitalwert > 0.5 * pv.modell.investEUR],
                ['Mehrwert Speicher ≤ 0', r.wirtschaft.speicherMehrwert.kapitalwertEUR <= 0]];
        },
        steckbrief: {
            ausgangslage: 'Instandsetzungswerk mit Werkhallen, Lackiererei und Druckluft: hohe Grundlast rund um die Uhr, werktags tagsüber deutlich mehr. Eine ehemalige Übungsfläche und ein Flachdach erlauben günstige PV, deren Leistung unter der Tageslast bleibt.',
            ergebnis: 'Fast jede erzeugte Kilowattstunde wird selbst verbraucht und ersetzt teuren Bezug einschließlich Netzentgelt, Umlagen und Stromsteuer. Die PV rechnet sich deutlich. Ein Speicher findet keinen Überschuss und senkt die Spitze nicht nennenswert – er kostet nur.',
            stellschrauben: ['Energiepreis (jede kWh Eigenverbrauch ersetzt den vollen Bezugspreis)', 'Investition je kWp (Freifläche, Flachdach)', 'Betrachtungszeitraum'],
            kippt: 'Der Speicher würde erst interessant, wenn die PV deutlich größer als die Grundlast wird (Mittagsüberschuss) oder kurze Lastspitzen den Leistungspreis treiben. Die PV bliebe auch bei 20 % niedrigerem Energiepreis wirtschaftlich.'
        }
    },
    {
        id: 'beispiel3', nr: 3, titel: 'Beispiel 3 – Prüfzentrum: PV + Batterie rechnen sich besonders',
        kurz: 'Benutzungsdauer deutlich über 2.500 h, kurze hohe Spitzen der Prüfstände, große Freiflächen-PV',
        lastgang: {
            seed: 3303, jahr: 2025, grundlastKW: 380, winter: 0.1, tagKW: 250, tagVon: 6, tagBis: 17, tagWinter: 0.05, wochenende: 0.3,
            abendKW: 0, rauschen: 0.03,
            spitzen: [{ kw: 380, dauerQh: 3, jeWoche: 4, von: 7, bis: 16 }]
        },
        aufbau(s) {
            basis(s, 'Prüf- und Erprobungszentrum (Beispiel, fiktiv)', 3);
            P.setValue(s, 'lg_profiltyp', 'werkstatt');
            P.setValue(s, 'lg_einspeisegrenze', 150);
            s.anlagen.push(PVCPV.createAnlage('freiflaeche', { name: 'Freifläche Prüfgelände', kWp: 800, investEURkWp: 700 }));
            P.setValue(s, 'pr_energie', 10);
            P.setValue(s, 'wi_laufzeit', 25);
            P.setValue(s, 'sp_aktiv', true);
            P.setValue(s, 'sp_kapazitaet', 500); P.setValue(s, 'sp_ladeleistung', 350); P.setValue(s, 'sp_entladeleistung', 350);
            P.setValue(s, 'sp_strat_peak', true);
            P.setValue(s, 'sp_peak_modus', 'grenze'); P.setValue(s, 'sp_peak_grenze', 820);
            P.setValue(s, 'sp_strat_ev', true);
        },
        pruefe(r) {
            const w = r.wirtschaft, pv = w.varianten.find(x => x.id === 'pv'), sp = w.varianten.find(x => x.id === 'speicher');
            const h = sp.szenarien.likely.zeilen[0].benutzungsdauerH;
            return [['KW PV + Speicher > KW PV', sp.szenarien.likely.kapitalwert > pv.szenarien.likely.kapitalwert],
                ['KW PV > 0', pv.szenarien.likely.kapitalwert > 0], ['h mit Speicher ≥ 2.500 h', h >= 2500]];
        },
        steckbrief: {
            ausgangslage: 'Prüf- und Erprobungszentrum: hohe Grundlast, werktags mehrmals pro Woche Prüfläufe mit Spitzen von rund 45 Minuten, die etwa 400 kW über der übrigen Last liegen. Die Benutzungsdauer liegt deutlich über 2.500 h; der Leistungspreis von 139,46 €/(kW·a) prägt die Netzkosten. Das Prüfgelände bietet eine große Freifläche.',
            ergebnis: 'Die PV allein rechnet sich über den Eigenverbrauch, senkt aber die Jahreshöchstleistung kaum – die Prüfläufe finden auch bei Bewölkung und im Winter statt. Der Speicher kappt die kurzen Spitzen (Peak Shaving mit Grenze 820 kW): Jedes eingesparte kW spart den hohen Leistungspreis, die Benutzungsdauer bleibt über 2.500 h. Mit Speicher steigt der Kapitalwert deutlich.',
            stellschrauben: ['Leistungspreis ab 2.500 h und Höhe der kurzen Lastspitzen', 'Speichergröße und Entladeleistung (Peak-Shaving-Grenze)', 'Zuverlässigkeit des Peak Shavings (eine verfehlte Spitze kostet den Jahresvorteil)'],
            kippt: 'Ohne Peak Shaving oder bei breiten, mehrstündigen Spitzen verliert der Speicher seinen Vorteil. Verfehlt er die Spitze in einem einzigen Viertelstundenwert, entfällt der Leistungspreisvorteil des Jahres – daher der Worst Case.'
        }
    }
];

function aufbauen(b) {
    const s = PVC.createDefaultState();
    b.aufbau(s);
    return s;
}

const index = { schemaVersion: 1, kennzeichnung: B.KENNZEICHNUNG, erzeugtMit: 'node tools/build_beispiele.js', stand: STAND, beispiele: [] };
let ok = true;
for (const b of BEISPIELE) {
    const s = aufbauen(b);
    const datensatz = {
        schemaVersion: 1, id: b.id, nr: b.nr, titel: b.titel, kurz: b.kurz, kennzeichnung: B.KENNZEICHNUNG, stand: STAND,
        steckbrief: b.steckbrief, lastgang: b.lastgang,
        eingaben: PVC.buildExport(s, new Date(STAND + 'T00:00:00Z'))
    };
    // durchrechnen wie in der Anwendung
    const z = B.zustand(datensatz, PVC);
    const r = M.computeAll(z.state, { cache: {}, lastgang: z.lastgang });
    const w = r.wirtschaft;
    const pv = w.varianten.find(x => x.id === 'pv'), sp = w.varianten.find(x => x.id === 'speicher');
    const st = z.state.lastgang.stats;
    console.log('\n' + b.titel);
    console.log('  Lastgang: ' + Math.round(st.energieKWh / 1000) + ' MWh, Spitze ' + Math.round(st.peakKW) + ' kW, h ' + Math.round(st.benutzungsdauerH) + ', Grundlast ' + Math.round(st.grundlastKW) + ' kW');
    console.log('  PV ' + Math.round(r.erzeugung.kWp) + ' kWp, EV-Quote ' + (r.bilanz.eigenverbrauchsquote * 100).toFixed(1) + ' %, Abregelung ' + Math.round(r.bilanz.abregelungKWh / 1000) + ' MWh');
    const zl = x => x.szenarien.likely.zeilen[0];
    console.log('  KW PV ' + Math.round(pv.szenarien.likely.kapitalwert) + ' € (Worst ' + Math.round(pv.szenarien.worst.kapitalwert) + ', Best ' + Math.round(pv.szenarien.best.kapitalwert) + '), h ' + Math.round(zl(pv).benutzungsdauerH) + ', Peak ' + Math.round(zl(pv).hoechstleistungKW));
    if (sp) console.log('  KW PV+Sp ' + Math.round(sp.szenarien.likely.kapitalwert) + ' € (Worst ' + Math.round(sp.szenarien.worst.kapitalwert) + ', Best ' + Math.round(sp.szenarien.best.kapitalwert) + '), h ' + Math.round(zl(sp).benutzungsdauerH) + ', Peak ' + Math.round(zl(sp).hoechstleistungKW) + ', Mehrwert ' + Math.round(w.speicherMehrwert.kapitalwertEUR));
    for (const [t, erfuellt] of b.pruefe(r)) { console.log('  ' + (erfuellt ? '✓ ' : '✗ ') + t); if (!erfuellt) ok = false; }
    fs.writeFileSync(path.join(ROOT, 'data', 'beispiele', b.id + '.json'), JSON.stringify(datensatz, null, 1) + '\n');
    index.beispiele.push({ id: b.id, nr: b.nr, titel: b.titel, kurz: b.kurz, datei: 'beispiele/' + b.id });
}
fs.writeFileSync(path.join(ROOT, 'data', 'beispiele', 'index.json'), JSON.stringify(index, null, 2) + '\n');
if (!ok) { console.error('\nMindestens ein Beispiel erfüllt seine Aussage nicht.'); process.exit(1); }
console.log('\nFertig. Jetzt: node tools/build_data_js.js');
