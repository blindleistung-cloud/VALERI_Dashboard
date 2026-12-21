'use strict';
/* Hilfsfunktionen für die Tests: Browser-Scripte in einer VM laden, Toleranzvergleiche. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');

/** Minimaler DOM-Ersatz, damit Seiten-Scripte beim Laden nicht abbrechen. */
function stubDocument() {
    return {
        addEventListener() {},
        getElementById() { return null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        createElement() { return { style: {}, setAttribute() {}, click() {}, appendChild() {} }; },
        body: { appendChild() {}, removeChild() {}, classList: { add() {}, remove() {}, contains() { return false; } } }
    };
}

/**
 * Lädt klassische Browser-Scripte (relativ zum Repo) in einen gemeinsamen
 * VM-Kontext und gibt diesen zurück. Globale Funktionen sind danach als
 * Eigenschaften des Kontexts erreichbar.
 */
function loadScripts(files, extraGlobals) {
    const ctx = Object.assign({
        console, setTimeout, clearTimeout,
        document: stubDocument(),
        window: {},
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }
    }, extraGlobals || {});
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of files) {
        const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
        vm.runInContext(code, ctx, { filename: f });
    }
    return ctx;
}

/** Dateien des PV-Campus Analysators in Seitenreihenfolge (ohne UI), inkl. Daten-Spiegel. */
const PVC_FILES = ['valeri_core.js', 'pv_campus_data.js', 'data/netzentgelte/2026.js', 'data/netzentgelte/2027.js', 'data/pv/flaechen.js', 'data/kosten/pv.js', 'data/kosten/speicher.js', 'data/kosten/netzanschluss.js', 'data/kosten/nachweise.js', 'data/regelwerk/netzanschluss.js',
    'pv_campus_params.js', 'pv_campus_netz.js', 'pv_campus_pv.js', 'pv_campus_kosten.js', 'pv_campus_regelwerk.js', 'pv_campus_speicher.js', 'pv_campus_preise.js', 'pv_campus_wirtschaft.js', 'pv_campus_sensitivitaet.js', 'pv_campus_report.js', 'pv_campus_glossar.js', 'pv_campus_math.js', 'pv_campus_beispiele.js', 'pv_campus_lastgang.js', 'pv_campus.js'];

/** Lädt den PV-Campus Analysator (Rechenteil) in eine VM. */
function loadPVC(extraGlobals, extraFiles) {
    return loadScripts(PVC_FILES.concat(extraFiles || []), extraGlobals);
}

function readJSON(rel) {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

/** Absolute Toleranz. */
function near(actual, expected, tol, msg) {
    if (!(Math.abs(actual - expected) <= tol)) {
        assert.fail(`${msg || 'Wert'}: erwartet ${expected} ± ${tol}, erhalten ${actual}`);
    }
}

/** Relative Toleranz (Anteil, z. B. 0.01 = 1 %). */
function nearRel(actual, expected, rel, msg) {
    const tol = Math.abs(expected) * rel;
    near(actual, expected, tol, msg);
}

/** Deterministischer Zufallsgenerator (Mulberry32). */
function prng(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Dateien der Seite „Zukünftiger Strombedarf“ in Seitenreihenfolge (ohne UI), inkl. Daten-Spiegel. */
const SB_FILES = ['valeri_core.js', 'pv_campus_data.js', 'data/netzentgelte/2026.js', 'data/netzentgelte/2027.js', 'data/pv/flaechen.js', 'data/pv/hannover/index.js', 'data/wetter/hannover/temperatur.js', 'data/slp/gebaeude.js',
    'pv_campus_params.js', 'pv_campus_netz.js', 'pv_campus_pv.js', 'pv_campus_math.js', 'pv_campus_lastgang.js',
    'sb_params.js', 'sb_verbraucher.js', 'sb_math.js', 'strombedarf.js'];

/** Lädt die Seite „Zukünftiger Strombedarf“ (Rechenteil) in eine VM. */
function loadSB(extraGlobals, extraFiles) {
    return loadScripts(SB_FILES.concat(extraFiles || []), extraGlobals);
}

module.exports = { ROOT, PVC_FILES, SB_FILES, loadPVC, loadSB, loadScripts, readJSON, near, nearRel, prng, assert };
