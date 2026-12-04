#!/usr/bin/env node
/*
 * tools/build_data_js.js – erzeugt zu jeder JSON-Datei unter data/ einen
 * gleichnamigen .js-Spiegel.
 *
 * Hintergrund: Auf GitHub Pages bzw. über einen Webserver lädt der
 * PV-Campus Analysator die Daten per fetch aus der JSON-Datei. Beim Öffnen
 * per Doppelklick (file://) verweigern Browser fetch auf lokale Dateien;
 * dann lädt pv_campus_data.js stattdessen den .js-Spiegel per <script>.
 *
 * Aufruf (ohne Abhängigkeiten):   node tools/build_data_js.js
 * Prüfung, ob alle Spiegel aktuell sind:   node tools/build_data_js.js --check
 *
 * Die JSON-Datei ist die Quelle; den .js-Spiegel nie von Hand bearbeiten.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');

function jsonFiles(dir) {
    let out = [];
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out = out.concat(jsonFiles(p));
        else if (e.name.endsWith('.json')) out.push(p);
    }
    return out.sort();
}

/** Schlüssel eines Datensatzes: Pfad relativ zu data/ ohne Endung, z. B. „netzentgelte/2026“. */
function keyOf(file) {
    return path.relative(DATA, file).replace(/\\/g, '/').replace(/\.json$/, '');
}

function mirrorText(file) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const key = keyOf(file);
    return '/* Automatisch erzeugt aus data/' + key + '.json mit tools/build_data_js.js – nicht von Hand bearbeiten. */\n' +
        '(function (root) { (root.PVC_DATA = root.PVC_DATA || {})[' + JSON.stringify(key) + '] = ' +
        JSON.stringify(data, null, 1) + '; })(typeof globalThis !== \'undefined\' ? globalThis : this);\n';
}

function main() {
    const check = process.argv.includes('--check');
    let stale = 0;
    for (const f of jsonFiles(DATA)) {
        const target = f.replace(/\.json$/, '.js');
        const text = mirrorText(f);
        const old = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
        if (old === text) continue;
        if (check) { console.log('veraltet: ' + path.relative(ROOT, target)); stale++; continue; }
        fs.writeFileSync(target, text);
        console.log('geschrieben: ' + path.relative(ROOT, target));
    }
    if (check && stale) process.exit(1);
}

if (require.main === module) main();
module.exports = { jsonFiles, keyOf, mirrorText, DATA };
