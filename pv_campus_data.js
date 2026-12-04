/*
 * pv_campus_data.js – Laden statischer Datensätze aus data/
 *
 * Reihenfolge: 1. fetch der JSON-Datei (GitHub Pages, lokaler Webserver),
 * 2. Rückfall auf den gleichnamigen .js-Spiegel per <script> (Öffnen per
 * Doppelklick über file://, wo Browser fetch auf lokale Dateien sperren).
 * Die Spiegel erzeugt tools/build_data_js.js aus den JSON-Dateien.
 *
 * Geladene Datensätze liegen in root.PVC_DATA[name], z. B. „netzentgelte/2026“.
 * Im Browser global `PVCData`, in Node per `require`.
 */
(function (root) {
    'use strict';

    var REG = root.PVC_DATA = root.PVC_DATA || {};
    var herkunft = {};
    var pending = {};
    var BASIS = 'data/';

    function get(name) { return REG[name] || null; }

    function viaFetch(name) {
        if (typeof fetch !== 'function') return Promise.reject(new Error('fetch nicht verfügbar'));
        if (root.location && root.location.protocol === 'file:') return Promise.reject(new Error('file:// – fetch gesperrt'));
        return fetch(BASIS + name + '.json', { cache: 'no-cache' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    }

    function viaScript(name) {
        return new Promise(function (resolve, reject) {
            if (typeof document === 'undefined' || !document.createElement || !document.head) {
                reject(new Error('Kein DOM für den Script-Rückfall'));
                return;
            }
            var s = document.createElement('script');
            s.src = BASIS + name + '.js';
            s.onload = function () { REG[name] ? resolve(REG[name]) : reject(new Error('Spiegel ' + name + '.js enthält keine Daten')); };
            s.onerror = function () { reject(new Error('Spiegel ' + name + '.js nicht ladbar')); };
            document.head.appendChild(s);
        });
    }

    /** Lädt einen Datensatz (einmalig); liefert ein Promise auf die Daten. */
    function load(name) {
        if (REG[name]) return Promise.resolve(REG[name]);
        if (pending[name]) return pending[name];
        pending[name] = viaFetch(name).then(function (d) {
            REG[name] = d; herkunft[name] = 'json';
            return d;
        }).catch(function () {
            return viaScript(name).then(function (d) { herkunft[name] = 'js-spiegel'; return d; });
        }).catch(function (e) {
            delete pending[name];
            throw new Error('Datensatz „' + name + '“ konnte nicht geladen werden: ' + e.message);
        });
        return pending[name];
    }

    /** Lädt mehrere Datensätze; Fehler einzelner Sätze werden gesammelt statt abzubrechen. */
    function loadAll(names) {
        var fehler = [];
        return Promise.all(names.map(function (n) {
            return load(n).catch(function (e) { fehler.push(e.message); return null; });
        })).then(function () { return { fehler: fehler }; });
    }

    var api = {
        get: get,
        load: load,
        loadAll: loadAll,
        herkunft: function (name) { return herkunft[name] || (REG[name] ? 'vorgeladen' : null); },
        /** Nur für Tests: Datensatz direkt registrieren. */
        put: function (name, data) { REG[name] = data; herkunft[name] = 'vorgeladen'; }
    };

    root.PVCData = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
