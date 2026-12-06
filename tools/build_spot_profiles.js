#!/usr/bin/env node
/*
 * tools/build_spot_profiles.js – Day-Ahead-Börsenpreise (Gebotszone DE-LU)
 * als Stundenprofile für den PV-Campus Analysator (#18).
 *
 * Quelle: Energy-Charts-API des Fraunhofer ISE (https://api.energy-charts.info),
 * Daten der Bundesnetzagentur | SMARD.de, Lizenz CC BY 4.0.
 *
 * Aufruf (Node ≥ 18, ohne Abhängigkeiten; hinter einem Proxy mit NODE_USE_ENV_PROXY=1):
 *     node tools/build_spot_profiles.js              # Standardjahre
 *     node tools/build_spot_profiles.js 2023 2024    # bestimmte Jahre
 * Danach:  node tools/build_data_js.js   (erzeugt die .js-Spiegel)
 *
 * Ausgabe data/spot/<jahr>.json mit 8.760 Stundenwerten in ct/kWh (netto),
 * Zeitbezug MEZ ohne Sommerzeit (wie Last- und PV-Profile): Wert h gilt für
 * [h, h+1) ab 1. Januar 00:00 MEZ. Im Schaltjahr entfällt der 29. Februar.
 * Seit dem 1.10.2025 handelt der Day-Ahead-Markt in Viertelstunden; diese
 * Werte werden zu Stundenmitteln zusammengefasst.
 * data/spot/index.json listet die vorhandenen Jahre.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ZIEL = path.join(ROOT, 'data', 'spot');
const API = 'https://api.energy-charts.info/price';
const JAHRE_STANDARD = [2023, 2024, 2025];
const MEZ_S = 3600;

function istSchaltjahr(j) { return (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0; }

async function holeJahr(jahr) {
    // etwas Rand an beiden Enden, damit die MEZ-Stunden vollständig sind
    const url = API + '?bzn=DE-LU&start=' + (jahr - 1) + '-12-31T22:00Z&end=' + (jahr + 1) + '-01-01T02:00Z';
    const r = await fetch(url, { headers: { 'User-Agent': 'valeri-dashboard-tools' } });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' für ' + url);
    const d = await r.json();
    if (!d.unix_seconds || !d.price) throw new Error('Unerwartete Antwort für ' + jahr);
    return d;
}

function stundenprofil(jahr, d) {
    const start = Date.UTC(jahr, 0, 1) / 1000 - MEZ_S;           // 1.1. 00:00 MEZ in Unix-Sekunden
    const stunden = (istSchaltjahr(jahr) ? 366 : 365) * 24;
    const summe = new Float64Array(stunden), anzahl = new Uint16Array(stunden);
    for (let i = 0; i < d.unix_seconds.length; i++) {
        const p = d.price[i];
        if (p === null || p === undefined) continue;
        const h = Math.floor((d.unix_seconds[i] - start) / 3600);
        if (h < 0 || h >= stunden) continue;
        summe[h] += p; anzahl[h]++;
    }
    const werte = [];
    let fehlend = 0;
    for (let h = 0; h < stunden; h++) {
        let w;
        if (anzahl[h]) w = summe[h] / anzahl[h];
        else { fehlend++; w = werte.length ? werte[werte.length - 1] * 10 : 0; }   // Lücke: Vorstunde (€/MWh)
        werte.push(w / 10);                                                       // €/MWh → ct/kWh
    }
    if (istSchaltjahr(jahr)) werte.splice(59 * 24, 24);                           // 29. Februar entfernen
    return { werte: werte.map(x => Math.round(x * 1000) / 1000), fehlend };
}

function statistik(werte) {
    const n = werte.length;
    const mittel = werte.reduce((a, b) => a + b, 0) / n;
    const negativ = werte.filter(x => x < 0).length;
    return { mittelCtKWh: Math.round(mittel * 1000) / 1000, minCtKWh: Math.min(...werte), maxCtKWh: Math.max(...werte), stundenNegativ: negativ };
}

(async () => {
    const jahre = process.argv.slice(2).map(Number).filter(Boolean);
    const liste = jahre.length ? jahre : JAHRE_STANDARD;
    fs.mkdirSync(ZIEL, { recursive: true });
    const heute = new Date().toISOString().slice(0, 10);
    for (const jahr of liste) {
        process.stdout.write('Jahr ' + jahr + ' … ');
        const d = await holeJahr(jahr);
        const { werte, fehlend } = stundenprofil(jahr, d);
        if (werte.length !== 8760) throw new Error('Jahr ' + jahr + ': ' + werte.length + ' Stunden');
        if (fehlend > 48) throw new Error('Jahr ' + jahr + ': ' + fehlend + ' Stunden fehlen – Jahr unvollständig?');
        const st = statistik(werte);
        const out = {
            jahr, gebotszone: 'DE-LU', einheit: 'ct/kWh', zeitbezug: 'MEZ ohne Sommerzeit, Stundenmittel [h, h+1)',
            quelle: 'Energy-Charts (Fraunhofer ISE), Day-Ahead-Auktion; Daten: Bundesnetzagentur | SMARD.de',
            lizenz: d.license_info || 'CC BY 4.0', stand: heute, fehlendeStunden: fehlend, statistik: st, werte
        };
        fs.writeFileSync(path.join(ZIEL, jahr + '.json'), JSON.stringify(out) + '\n');
        console.log('Mittel ' + st.mittelCtKWh.toFixed(2) + ' ct/kWh, ' + st.stundenNegativ + ' Stunden negativ' + (fehlend ? ', ' + fehlend + ' Stunden ergänzt' : ''));
    }
    const vorhanden = fs.readdirSync(ZIEL).filter(f => /^\d{4}\.json$/.test(f)).map(f => Number(f.slice(0, 4))).sort();
    const index = {
        quelle: 'Energy-Charts (Fraunhofer ISE), Day-Ahead DE-LU; Daten: Bundesnetzagentur | SMARD.de, CC BY 4.0',
        erzeugtMit: 'node tools/build_spot_profiles.js', stand: heute,
        jahre: vorhanden.map(j => ({ jahr: j, datei: 'spot/' + j, statistik: JSON.parse(fs.readFileSync(path.join(ZIEL, j + '.json'), 'utf8')).statistik }))
    };
    fs.writeFileSync(path.join(ZIEL, 'index.json'), JSON.stringify(index, null, 2) + '\n');
    console.log('Fertig. Jetzt: node tools/build_data_js.js');
})().catch(e => { console.error('Fehler: ' + e.message); process.exit(1); });
