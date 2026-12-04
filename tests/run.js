#!/usr/bin/env node
/*
 * Test-Runner ohne Abhängigkeiten: `node tests/run.js [filter]`
 * Lädt alle tests/*.test.js, führt die registrierten Tests aus und
 * beendet sich mit Code 1, sobald ein Test fehlschlägt.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const registry = [];
let currentFile = '';
global.test = function (name, fn) { registry.push({ file: currentFile, name, fn }); };

const filter = process.argv[2] || '';
const dir = __dirname;
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort();
for (const f of files) {
    currentFile = f;
    require(path.join(dir, f));
}

(async () => {
    let passed = 0, failed = 0, lastFile = '';
    const t0 = Date.now();
    for (const t of registry) {
        if (filter && !(t.file + ' ' + t.name).includes(filter)) continue;
        if (t.file !== lastFile) { console.log('\n' + t.file); lastFile = t.file; }
        try {
            await t.fn();
            passed++;
            console.log('  ✓ ' + t.name);
        } catch (err) {
            failed++;
            console.log('  ✗ ' + t.name);
            console.log('      ' + String(err && err.stack || err).split('\n').slice(0, 6).join('\n      '));
        }
    }
    console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen (${Date.now() - t0} ms)`);
    process.exit(failed ? 1 : 0);
})();
