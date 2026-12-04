/*
 * pv_campus_lastgang.js – Einlesen und Aufbereiten von RLM-Lastgängen (#6)
 *
 * Reine Funktionen ohne DOM (global `PVCLastgang`, in Node testbar):
 *   - CSV: Trennzeichen, Dezimalkomma, Kopfzeilen, Datum/Uhrzeit in einer
 *     oder zwei Spalten, von/bis-Spalten, kW oder kWh je ¼ h (oder je h)
 *   - XLSX: minimaler Leser (ZIP + XML); das Entpacken übernimmt eine
 *     übergebene inflate-Funktion (Browser: DecompressionStream, Node: zlib)
 *   - Zeitumstellung (23/25-h-Tage), Duplikate, Lücken (Interpolation bzw.
 *     Ersatz aus der Vor-/Folgewoche)
 * Ergebnis: 35.040 Viertelstundenwerte in kW, Zeitbasis MEZ ohne Sommerzeit,
 * 365 Tage (ein 29. Februar wird verworfen).
 */
(function (root) {
    'use strict';

    var SLOTS_TAG = 96;
    var SLOTS_JAHR = 365 * SLOTS_TAG;   // 35.040
    var MIN = 60000;

    /* ------------------------------------------------------------------ */
    /* CSV                                                                 */
    /* ------------------------------------------------------------------ */

    function detectDelimiter(lines) {
        var cands = [';', '\t', ',', '|'];
        var best = ';', bestScore = -1;
        cands.forEach(function (d) {
            var counts = lines.map(function (l) { return splitLine(l, d).length - 1; }).filter(function (c) { return c > 0; });
            if (!counts.length) return;
            // häufigste Spaltenzahl und wie viele Zeilen sie haben
            var freq = {};
            counts.forEach(function (c) { freq[c] = (freq[c] || 0) + 1; });
            var mode = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; })[0];
            var score = freq[mode] * 10 + Number(mode);
            if (d === ';') score += 5;           // im deutschsprachigen Raum üblich
            if (score > bestScore) { bestScore = score; best = d; }
        });
        return best;
    }

    function splitLine(line, d) {
        if (line.indexOf('"') < 0) return line.split(d);
        var out = [], cur = '', q = false;
        for (var i = 0; i < line.length; i++) {
            var ch = line[i];
            if (q) {
                if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
                else cur += ch;
            } else if (ch === '"') q = true;
            else if (ch === d) { out.push(cur); cur = ''; }
            else cur += ch;
        }
        out.push(cur);
        return out;
    }

    /** CSV-Text in Zeilen (Arrays von Zellen). */
    function parseCSV(text) {
        if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
        var lines = text.split(/\r\n|\n|\r/);
        var sample = lines.filter(function (l) { return l.trim() !== ''; }).slice(0, 60);
        var d = detectDelimiter(sample);
        var rows = [];
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].trim() === '') continue;
            rows.push(splitLine(lines[i], d).map(function (c) { return c.trim(); }));
        }
        return { rows: rows, delimiter: d };
    }

    /* ------------------------------------------------------------------ */
    /* Zahlen und Zeitstempel                                              */
    /* ------------------------------------------------------------------ */

    /** Zahl aus deutschem oder englischem Format („1.234,5“, „1,234.5“, „1234,5“). */
    function parseNumber(s) {
        if (typeof s === 'number') return isFinite(s) ? s : null;
        if (s === null || s === undefined) return null;
        s = String(s).trim().replace(/\s| /g, '');
        if (s === '' || !/^[-+]?[\d.,]+(e[-+]?\d+)?$/i.test(s)) return null;
        var hasC = s.indexOf(',') >= 0, hasP = s.indexOf('.') >= 0;
        if (hasC && hasP) {
            if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
            else s = s.replace(/,/g, '');
        } else if (hasC) {
            s = s.replace(',', '.');
        } else if (hasP && s.indexOf('.') !== s.lastIndexOf('.')) {
            s = s.replace(/\./g, '');            // 1.234.567 → Tausenderpunkte; ein einzelner Punkt ist Dezimaltrenner
        }
        var n = Number(s);
        return isFinite(n) ? n : null;
    }

    var RE_DE = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
    var RE_ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/;
    var RE_SLASH = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
    var RE_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

    /**
     * Zeitstempel zerlegen → { wall: ms (Wandzeit als UTC gerechnet), offsetMin|null, hasTime }.
     * „24:00“ wird als 0:00 des Folgetags gelesen.
     */
    function parseTimestamp(s) {
        if (s === null || s === undefined) return null;
        s = String(s).trim();
        var m, y, mo, d, h = 0, mi = 0, se = 0, off = null, hasTime = false;
        if ((m = RE_DE.exec(s))) {
            d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000;
            if (m[4] !== undefined) { h = +m[4]; mi = +m[5]; se = +(m[6] || 0); hasTime = true; }
        } else if ((m = RE_ISO.exec(s))) {
            y = +m[1]; mo = +m[2]; d = +m[3];
            if (m[4] !== undefined) { h = +m[4]; mi = +m[5]; se = +(m[6] || 0); hasTime = true; }
            if (m[7]) {
                if (m[7] === 'Z') off = 0;
                else { var sg = m[7][0] === '-' ? -1 : 1, z = m[7].slice(1).replace(':', ''); off = sg * (+z.slice(0, 2) * 60 + +z.slice(2, 4)); }
            }
        } else if ((m = RE_SLASH.exec(s))) {
            d = +m[1]; mo = +m[2]; y = +m[3];
            if (m[4] !== undefined) { h = +m[4]; mi = +m[5]; se = +(m[6] || 0); hasTime = true; }
        } else return null;
        if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59) return null;
        var wall = Date.UTC(y, mo - 1, d, h, mi, se);
        return { wall: wall, offsetMin: off, hasTime: hasTime };
    }

    function parseTime(s) {
        var m = RE_TIME.exec(String(s).trim());
        if (!m) return null;
        var h = +m[1], mi = +m[2];
        if (h > 24 || mi > 59) return null;
        return (h * 60 + mi) * MIN + (+(m[3] || 0)) * 1000;
    }

    /* ------------------------------------------------------------------ */
    /* Spaltenerkennung                                                    */
    /* ------------------------------------------------------------------ */

    /**
     * Ermittelt Kopfzeile, Zeitstempel- und Wertspalte.
     * @returns {{start:number, tsCol:number, timeCol:number, tsEndCol:number, valCol:number, header:string[], unit:string, stamp:string}}
     */
    function detectLayout(rows) {
        var n = Math.min(rows.length, 200);
        for (var r = 0; r < n; r++) {
            var lay = layoutOfRow(rows[r]);
            if (!lay) continue;
            // mindestens 3 Folgezeilen gleichen Aufbaus
            var ok = 0;
            for (var k = r + 1; k < Math.min(rows.length, r + 6); k++) if (layoutOfRow(rows[k], lay)) ok++;
            if (ok < Math.min(3, rows.length - r - 1)) continue;
            // Kopfzeile = letzte Nicht-Datenzeile davor
            var header = [];
            for (var hIdx = r - 1; hIdx >= 0; hIdx--) {
                if (rows[hIdx].some(function (c) { return /[A-Za-zÄÖÜäöü]/.test(c); })) { header = rows[hIdx]; break; }
            }
            var headText = (header[lay.valCol] || '') + ' ' + header.join(' ');
            var valHead = (header[lay.valCol] || '').toLowerCase();
            var unit = /kwh/.test(valHead) ? 'kWh' : /\bkw\b|kw\]|\(kw\)|leistung/.test(valHead) ? 'kW'
                : /kwh/i.test(headText) ? 'kWh' : /\bkw\b/i.test(headText) ? 'kW' : '';
            var tsHead = (header[lay.tsCol] || '').toLowerCase();
            var stamp = lay.tsEndCol >= 0 ? 'start' : /bis|ende|end/.test(tsHead) ? 'end' : /von|beginn|start|ab\b/.test(tsHead) ? 'start' : '';
            lay.start = r; lay.header = header; lay.unit = unit; lay.stamp = stamp;
            return lay;
        }
        return null;
    }

    function layoutOfRow(row, expect) {
        if (!row || row.length < 2) return null;
        if (expect) {
            var t = parseTimestamp(row[expect.tsCol]);
            if (!t) return null;
            if (expect.timeCol >= 0 && parseTime(row[expect.timeCol]) === null) return null;
            return parseNumber(row[expect.valCol]) !== null ? expect : null;
        }
        for (var c = 0; c < row.length; c++) {
            var ts = parseTimestamp(row[c]);
            if (!ts) continue;
            var timeCol = -1, next = c + 1;
            if (!ts.hasTime && row[c + 1] !== undefined && parseTime(row[c + 1]) !== null) { timeCol = c + 1; next = c + 2; }
            // zweiter Zeitstempel (bis-Spalte)?
            var tsEndCol = -1;
            if (timeCol < 0 && row[next] !== undefined && parseTimestamp(row[next]) && parseTimestamp(row[next]).hasTime) { tsEndCol = next; next++; }
            else if (timeCol >= 0 && row[next] !== undefined && parseTimestamp(row[next]) && row[next + 1] !== undefined && parseTime(row[next + 1]) !== null) { next += 2; }
            else if (timeCol >= 0 && row[next] !== undefined && parseTime(row[next]) !== null) { next++; }  // Uhrzeit bis
            for (var v = next; v < row.length; v++) {
                if (parseNumber(row[v]) !== null) return { tsCol: c, timeCol: timeCol, tsEndCol: tsEndCol, valCol: v };
            }
        }
        return null;
    }

    /* ------------------------------------------------------------------ */
    /* Zeitumstellung                                                      */
    /* ------------------------------------------------------------------ */

    function letzterSonntag(jahr, monat) {     // monat 1–12
        var d = new Date(Date.UTC(jahr, monat, 0));
        return d.getUTCDate() - d.getUTCDay();
    }

    /** Wandzeiten (als UTC gerechnet) der Umstellungen eines Jahres. */
    function umstellung(jahr) {
        return {
            fruehling: Date.UTC(jahr, 2, letzterSonntag(jahr, 3), 2, 0),   // 02:00 → 03:00
            herbst: Date.UTC(jahr, 9, letzterSonntag(jahr, 10), 2, 0)       // 03:00 → 02:00 (02:00–02:59 doppelt)
        };
    }

    /* ------------------------------------------------------------------ */
    /* Aufbereitung                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * Zeilen → Viertelstundenreihe.
     * @param {Array<Array<string>>} rows
     * @param {Object} opt  unit: 'auto'|'kW'|'kWh' · stamp: 'auto'|'start'|'end' · zone: 'auto'|'lokal'|'mez'|'utc'
     */
    function processRows(rows, opt) {
        opt = opt || {};
        var t0 = Date.now();
        var lay = detectLayout(rows);
        if (!lay) throw new Error('Keine Zeitstempel-/Wertspalten erkannt. Erwartet: Datum (und Uhrzeit) sowie eine Spalte mit kW oder kWh je Viertelstunde.');
        var hinweise = [];

        // 1) Rohdaten lesen
        var recs = [], verworfen = 0;
        for (var r = lay.start; r < rows.length; r++) {
            var row = rows[r];
            var ts = parseTimestamp(row[lay.tsCol]);
            var val = parseNumber(row[lay.valCol]);
            if (!ts || val === null) { verworfen++; continue; }
            var wall = ts.wall;
            if (lay.timeCol >= 0) { var tt = parseTime(row[lay.timeCol]); if (tt === null) { verworfen++; continue; } wall += tt; }
            recs.push({ wall: wall, off: ts.offsetMin, v: val });
        }
        if (recs.length < 100) throw new Error('Zu wenige Messwerte erkannt (' + recs.length + ').');

        // 2) Raster (¼ h oder 1 h) aus dem Median der Zeitabstände
        var diffs = [];
        for (var i = 1; i < Math.min(recs.length, 2000); i++) { var df = recs[i].wall - recs[i - 1].wall; if (df > 0) diffs.push(df); }
        diffs.sort(function (a, b) { return a - b; });
        var stepMin = Math.round((diffs[Math.floor(diffs.length / 2)] || 15 * MIN) / MIN);
        if (stepMin !== 15 && stepMin !== 60) throw new Error('Zeitraster von ' + stepMin + ' min wird nicht unterstützt (erwartet 15 oder 60 min).');
        var step = stepMin * MIN;

        // 3) Einheit
        var unit = opt.unit && opt.unit !== 'auto' ? opt.unit : (lay.unit || 'kW');
        if (!lay.unit && (!opt.unit || opt.unit === 'auto')) hinweise.push('Einheit nicht in der Kopfzeile erkennbar – als kW (Leistungsmittelwert) gelesen. Falls kWh je Intervall: Einheit beim Import wählen.');
        var faktor = unit === 'kWh' ? 60 / stepMin : 1;    // → kW

        // 4) Beginn oder Ende des Intervalls
        var stamp = opt.stamp && opt.stamp !== 'auto' ? opt.stamp : lay.stamp;
        if (!stamp) {
            var first = new Date(recs[0].wall);
            stamp = (first.getUTCHours() === 0 && first.getUTCMinutes() === stepMin % 60 && stepMin === 15) ||
                (stepMin === 60 && first.getUTCHours() === 1 && first.getUTCMinutes() === 0) ? 'end' : 'start';
        }
        if (stamp === 'end') recs.forEach(function (x) { x.wall -= step; });

        // 5) Jahr (häufigstes)
        var yc = {};
        recs.forEach(function (x) { var y = new Date(x.wall).getUTCFullYear(); yc[y] = (yc[y] || 0) + 1; });
        var jahr = +Object.keys(yc).sort(function (a, b) { return yc[b] - yc[a]; })[0];

        // 6) Zeitzone: Sommerzeit in den Wandzeiten?
        var u = umstellung(jahr);
        var hatOffset = recs.some(function (x) { return x.off !== null; });
        var zone = opt.zone && opt.zone !== 'auto' ? opt.zone : null;
        if (!zone) {
            if (hatOffset) zone = 'offset';
            else {
                var imLoch = 0, imDoppel = 0, seen = {};
                recs.forEach(function (x) {
                    if (x.wall >= u.fruehling && x.wall < u.fruehling + 60 * MIN) imLoch++;
                    if (x.wall >= u.herbst && x.wall < u.herbst + 60 * MIN) { if (seen[x.wall]) imDoppel++; seen[x.wall] = true; }
                });
                zone = imLoch > 0 && imDoppel === 0 ? 'mez' : 'lokal';
            }
        }
        var zoneText = { lokal: 'Ortszeit mit Sommerzeit (MEZ/MESZ)', mez: 'MEZ ohne Umstellung', utc: 'UTC', offset: 'Zeitstempel mit UTC-Versatz' }[zone];

        // 7) Wandzeit → MEZ (UTC+1)
        var ambig = {}, dstKorr = 0;
        recs.forEach(function (x) {
            var t = x.wall;
            if (x.off !== null && (zone === 'offset' || hatOffset)) {
                x.mez = t - x.off * MIN + 60 * MIN;
            } else if (zone === 'utc') {
                x.mez = t + 60 * MIN;
            } else if (zone === 'lokal') {
                var y = new Date(t).getUTCFullYear(), uu = y === jahr ? u : umstellung(y);
                if (t >= uu.fruehling + 60 * MIN && t < uu.herbst) { x.mez = t - 60 * MIN; dstKorr++; }
                else if (t >= uu.herbst && t < uu.herbst + 60 * MIN) {
                    // doppelte Stunde: erstes Auftreten = Sommerzeit
                    if (!ambig[t]) { ambig[t] = 1; x.mez = t - 60 * MIN; dstKorr++; } else x.mez = t;
                } else x.mez = t;
            } else x.mez = t;
        });
        if (zone === 'lokal' && dstKorr > 0) hinweise.push('Zeitumstellung berücksichtigt: Sommerzeit-Werte auf MEZ zurückgerechnet (23-h-Tag im März, 25-h-Tag im Oktober).');

        // 8) Auf 35.040 Viertelstunden verteilen
        var start = Date.UTC(jahr, 0, 1);
        var schalt = (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;
        var feb29 = schalt ? Date.UTC(jahr, 1, 29) : null;
        var werte = new Float64Array(SLOTS_JAHR);
        var belegt = new Uint8Array(SLOTS_JAHR);
        var dupl = 0, ausserhalb = 0, schaltWerte = 0;
        var perRec = stepMin / 15;
        recs.forEach(function (x) {
            var t = x.mez;
            if (feb29 !== null && t >= feb29 && t < feb29 + 86400000) { schaltWerte++; return; }
            var idx = Math.round((t - start) / (15 * MIN));
            if (feb29 !== null && t >= feb29 + 86400000) idx -= SLOTS_TAG;
            for (var q = 0; q < perRec; q++) {
                var k = idx + q;
                if (k < 0 || k >= SLOTS_JAHR) { ausserhalb++; continue; }
                if (belegt[k]) { if (q === 0) dupl++; continue; }
                werte[k] = x.v * faktor;
                belegt[k] = 1;
            }
        });
        if (schaltWerte) hinweise.push('Schaltjahr: Werte des 29. Februar (' + schaltWerte + ') nicht berücksichtigt, damit das Jahr zu den PV-Profilen (365 Tage) passt.');
        if (dupl) hinweise.push(dupl + ' doppelte Zeitstempel erkannt – jeweils der erste Wert wurde übernommen.');
        if (ausserhalb) hinweise.push(Math.round(ausserhalb / perRec) + ' Werte außerhalb des Jahres ' + jahr + ' ignoriert.');
        if (stepMin === 60) hinweise.push('Stundenwerte: jede Stunde gleichmäßig auf vier Viertelstunden verteilt – die Viertelstunden-Spitze wird dadurch unterschätzt.');
        if (verworfen) hinweise.push(verworfen + ' Zeilen ohne lesbaren Zeitstempel oder Wert übersprungen.');

        // 9) Lücken füllen
        var fill = luekenFuellen(werte, belegt);
        if (fill.fehlend) {
            hinweise.push(fill.fehlend + ' fehlende Viertelstunden aufgefüllt (' + fill.interpoliert + ' linear interpoliert, ' + fill.ersetzt +
                ' aus Vor-/Folgewoche ersetzt' + (fill.mittel ? ', ' + fill.mittel + ' mit Tagesgang-Mittelwert' : '') + ').');
        }
        var abdeckung = 1 - fill.fehlend / SLOTS_JAHR;
        if (abdeckung < 0.9) hinweise.push('Achtung: Nur ' + Math.round(abdeckung * 100) + ' % des Jahres sind gemessen – Kennzahlen sind entsprechend unsicher.');

        var negativ = 0;
        for (var n = 0; n < SLOTS_JAHR; n++) if (werte[n] < 0) negativ++;
        if (negativ) hinweise.push(negativ + ' negative Werte (Rückspeisung?) enthalten – bitte Messrichtung prüfen.');

        return {
            werte: werte, jahr: jahr, schrittH: 0.25,
            info: {
                zeilen: rows.length, messwerte: recs.length, rasterMin: stepMin, einheit: unit, stempel: stamp,
                zone: zone, zoneText: zoneText, abdeckung: abdeckung, fehlend: fill.fehlend, duplikate: dupl,
                spalten: { zeit: lay.header[lay.tsCol] || 'Spalte ' + (lay.tsCol + 1), wert: lay.header[lay.valCol] || 'Spalte ' + (lay.valCol + 1) },
                dauerMs: Date.now() - t0
            },
            hinweise: hinweise
        };
    }

    /** Füllt Lücken: ≤ 2 h linear, sonst gleiche Viertelstunde der Vor-/Folgewoche, sonst Tagesgangmittel. */
    function luekenFuellen(werte, belegt) {
        var n = werte.length, res = { fehlend: 0, interpoliert: 0, ersetzt: 0, mittel: 0 };
        var orig = Uint8Array.from(belegt);
        var i = 0;
        while (i < n) {
            if (orig[i]) { i++; continue; }
            var j = i;
            while (j < n && !orig[j]) j++;
            var len = j - i;
            res.fehlend += len;
            var links = i > 0 ? werte[i - 1] : null, rechts = j < n ? werte[j] : null;
            if (len <= 8 && links !== null && rechts !== null) {
                for (var k = i; k < j; k++) werte[k] = links + (rechts - links) * (k - i + 1) / (len + 1);
                res.interpoliert += len;
            } else {
                for (var m = i; m < j; m++) {
                    var w = 7 * SLOTS_TAG, v = null;
                    for (var off = 1; off <= 8 && v === null; off++) {
                        if (m - off * w >= 0 && orig[m - off * w]) v = werte[m - off * w];
                        else if (m + off * w < n && orig[m + off * w]) v = werte[m + off * w];
                    }
                    if (v !== null) { werte[m] = v; res.ersetzt++; }
                    else {
                        var s = 0, c = 0, slot = m % SLOTS_TAG;
                        for (var d = slot; d < n; d += SLOTS_TAG) if (orig[d]) { s += werte[d]; c++; }
                        werte[m] = c ? s / c : 0;
                        res.mittel++;
                    }
                }
            }
            for (var z = i; z < j; z++) belegt[z] = 1;
            i = j;
        }
        return res;
    }

    /* ------------------------------------------------------------------ */
    /* Kennzahlen                                                          */
    /* ------------------------------------------------------------------ */

    /** Zeitpunkt (MEZ) einer Viertelstunde des Jahres als Date (UTC-Felder = MEZ-Wandzeit). */
    function slotDatum(jahr, idx) {
        var tag = Math.floor(idx / SLOTS_TAG);
        var t = Date.UTC(jahr, 0, 1) + tag * 86400000;
        var schalt = (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;
        if (schalt && t >= Date.UTC(jahr, 1, 29)) t += 86400000;
        return new Date(t + (idx % SLOTS_TAG) * 15 * MIN);
    }

    function formatSlot(jahr, idx) {
        var d = slotDatum(jahr, idx);
        var p = function (x) { return (x < 10 ? '0' : '') + x; };
        var wt = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getUTCDay()];
        return wt + ' ' + p(d.getUTCDate()) + '.' + p(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
    }

    /** Kennzahlen eines Viertelstunden-Lastgangs (kW). */
    function kennzahlen(werte, jahr) {
        var n = werte.length, sum = 0, max = -Infinity, maxIdx = 0, min = Infinity;
        for (var i = 0; i < n; i++) {
            var v = werte[i];
            sum += v;
            if (v > max) { max = v; maxIdx = i; }
            if (v < min) min = v;
        }
        var sorted = Float64Array.from(werte).sort();
        var energie = sum * 0.25;
        return {
            energieKWh: energie,
            peakKW: max,
            peakIndex: maxIdx,
            peakZeit: formatSlot(jahr, maxIdx),
            grundlastKW: sorted[Math.floor(0.05 * (n - 1))],
            minKW: min,
            mittelKW: sum / n,
            benutzungsdauerH: max > 0 ? energie / max : 0
        };
    }

    /** Höchste Viertelstunde je Tag, die zehn höchsten Tage absteigend. */
    function topSpitzen(werte, jahr, anzahl) {
        var tage = [];
        for (var d = 0; d * SLOTS_TAG < werte.length; d++) {
            var best = -Infinity, bi = 0;
            for (var q = 0; q < SLOTS_TAG; q++) { var v = werte[d * SLOTS_TAG + q]; if (v > best) { best = v; bi = d * SLOTS_TAG + q; } }
            tage.push({ index: bi, kw: best });
        }
        tage.sort(function (a, b) { return b.kw - a.kw; });
        return tage.slice(0, anzahl || 10).map(function (t) { return { index: t.index, kw: t.kw, zeit: formatSlot(jahr, t.index) }; });
    }

    /** Jahresdauerlinie (absteigend sortiert), auf `punkte` Stützstellen verdichtet. */
    function dauerlinie(werte, punkte) {
        var s = Float64Array.from(werte).sort().reverse();
        punkte = punkte || 400;
        var out = [];
        for (var i = 0; i < punkte; i++) {
            var idx = Math.min(s.length - 1, Math.round(i * (s.length - 1) / (punkte - 1)));
            out.push({ h: idx * 0.25, kw: s[idx] });
        }
        return out;
    }

    /** Skaliert einen Lastgang: Faktor (z. B. 1,1) und konstante Zusatzlast (kW). */
    function skalieren(werte, faktor, zusatzKW) {
        var out = new Float64Array(werte.length);
        for (var i = 0; i < werte.length; i++) out[i] = werte[i] * faktor + zusatzKW;
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* XLSX (ZIP + SpreadsheetML)                                          */
    /* ------------------------------------------------------------------ */

    function u16(b, o) { return b[o] | (b[o + 1] << 8); }
    function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

    /** Einträge des ZIP-Inhaltsverzeichnisses. */
    function zipEntries(bytes) {
        var eocd = -1;
        for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
            if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) throw new Error('Keine gültige XLSX-Datei (ZIP-Verzeichnis fehlt).');
        var count = u16(bytes, eocd + 10), off = u32(bytes, eocd + 16);
        var out = {};
        var dec = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
        for (var e = 0; e < count; e++) {
            if (u32(bytes, off) !== 0x02014b50) throw new Error('Beschädigtes ZIP-Verzeichnis.');
            var method = u16(bytes, off + 10), csize = u32(bytes, off + 20);
            var nlen = u16(bytes, off + 28), xlen = u16(bytes, off + 30), clen = u16(bytes, off + 32), loff = u32(bytes, off + 42);
            var nameBytes = bytes.subarray(off + 46, off + 46 + nlen);
            var name = dec ? dec.decode(nameBytes) : String.fromCharCode.apply(null, nameBytes);
            var dataStart = loff + 30 + u16(bytes, loff + 26) + u16(bytes, loff + 28);
            out[name] = { method: method, data: bytes.subarray(dataStart, dataStart + csize) };
            off += 46 + nlen + xlen + clen;
        }
        return out;
    }

    function decodeXml(s) {
        return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
            .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); }).replace(/&amp;/g, '&');
    }

    function colIndex(ref) {
        var m = /^([A-Z]+)/.exec(ref), n = 0;
        for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64);
        return n - 1;
    }

    function excelSerialToString(v) {
        var ms = Math.round((v - 25569) * 86400) * 1000;     // 1900-System, ab 1899-12-30
        ms = Math.round(ms / MIN) * MIN;                       // auf Minuten runden
        var d = new Date(ms), p = function (x) { return (x < 10 ? '0' : '') + x; };
        return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
    }

    function excelTimeToString(v) {
        var mins = Math.round(v * 1440), p = function (x) { return (x < 10 ? '0' : '') + x; };
        return p(Math.floor(mins / 60)) + ':' + p(mins % 60);
    }

    /** Stil-Indizes (cellXfs), die Datums-/Zeitformate tragen → 'datum' | 'zeit'. */
    function dateStyles(stylesXml) {
        var res = {};
        if (!stylesXml) return res;
        var custom = {};
        stylesXml.replace(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g, function (_, id, code) { custom[id] = decodeXml(code); });
        var xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
        if (!xfs) return res;
        var i = 0;
        xfs[1].replace(/<xf\b([^>]*?)\/?>/g, function (_, attrs) {
            var m = /numFmtId="(\d+)"/.exec(attrs), id = m ? +m[1] : 0, kind = null;
            if ((id >= 14 && id <= 17) || id === 22) kind = 'datum';
            else if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) kind = 'zeit';
            else if (custom[id]) {
                var c = custom[id].replace(/"[^"]*"|\[[^\]]*\]/g, '');
                if (/[dy]/i.test(c)) kind = 'datum'; else if (/h|s/i.test(c)) kind = 'zeit';
            }
            if (kind) res[i] = kind;
            i++;
        });
        return res;
    }

    /**
     * Liest das erste Tabellenblatt einer XLSX-Datei.
     * @param {Uint8Array} bytes
     * @param {function(Uint8Array): (Uint8Array|Promise<Uint8Array>)} inflateRaw
     * @returns {Promise<Array<Array<string>>>}
     */
    function readXlsx(bytes, inflateRaw) {
        var entries = zipEntries(bytes);
        var dec = new TextDecoder('utf-8');
        function text(name) {
            var e = entries[name];
            if (!e) return Promise.resolve(null);
            if (e.method === 0) return Promise.resolve(dec.decode(e.data));
            if (e.method !== 8) return Promise.reject(new Error('Nicht unterstützte ZIP-Kompression (' + e.method + ').'));
            return Promise.resolve(inflateRaw(e.data)).then(function (d) { return dec.decode(d); });
        }
        return Promise.all([text('xl/workbook.xml'), text('xl/_rels/workbook.xml.rels'), text('xl/sharedStrings.xml'), text('xl/styles.xml')])
            .then(function (r) {
                var wb = r[0], rels = r[1];
                var sheetPath = 'xl/worksheets/sheet1.xml';
                if (wb && rels) {
                    var first = /<sheet\b[^>]*r:id="([^"]+)"/.exec(wb);
                    if (first) {
                        var re = new RegExp('<Relationship\\b[^>]*Id="' + first[1] + '"[^>]*Target="([^"]+)"');
                        var re2 = new RegExp('<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="' + first[1] + '"');
                        var t = re.exec(rels) || re2.exec(rels);
                        if (t) sheetPath = t[1].charAt(0) === '/' ? t[1].slice(1) : 'xl/' + t[1].replace(/^\.\//, '');
                    }
                }
                var shared = [];
                if (r[2]) {
                    r[2].replace(/<si>([\s\S]*?)<\/si>/g, function (_, si) {
                        var s = '';
                        si.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, function (__, t) { s += t; });
                        shared.push(decodeXml(s));
                    });
                }
                var styles = dateStyles(r[3]);
                return text(sheetPath).then(function (xml) {
                    if (!xml) throw new Error('Tabellenblatt nicht gefunden (' + sheetPath + ').');
                    var rows = [];
                    xml.replace(/<row\b[^>]*>([\s\S]*?)<\/row>/g, function (_, rowXml) {
                        var row = [];
                        rowXml.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, function (__, attrs, inner) {
                            var ref = /r="([A-Z]+\d+)"/.exec(attrs);
                            var col = ref ? colIndex(ref[1]) : row.length;
                            var t = (/t="(\w+)"/.exec(attrs) || [])[1];
                            var s = (/s="(\d+)"/.exec(attrs) || [])[1];
                            var vm = inner ? /<v>([\s\S]*?)<\/v>/.exec(inner) : null;
                            var val = '';
                            if (t === 's' && vm) val = shared[+vm[1]] || '';
                            else if (t === 'inlineStr' && inner) { var tm = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(inner); val = tm ? decodeXml(tm[1]) : ''; }
                            else if (vm) {
                                val = decodeXml(vm[1]);
                                if ((t === undefined || t === 'n') && s !== undefined && styles[+s]) {
                                    var num = +val;
                                    val = styles[+s] === 'zeit' && num < 1 ? excelTimeToString(num) : excelSerialToString(num);
                                }
                            }
                            while (row.length < col) row.push('');
                            row[col] = val;
                        });
                        rows.push(row);
                    });
                    return rows;
                });
            });
    }

    /* ------------------------------------------------------------------ */
    /* Kompakte Speicherung (IndexedDB)                                    */
    /* ------------------------------------------------------------------ */

    /** kW-Werte → Int32 in Watt (verlustarm, gut komprimierbar über Differenzen). */
    function encode(werte) {
        var out = new Int32Array(werte.length), prev = 0;
        for (var i = 0; i < werte.length; i++) { var w = Math.round(werte[i] * 1000); out[i] = w - prev; prev = w; }
        return out;
    }

    function decode(diffs) {
        var out = new Float64Array(diffs.length), acc = 0;
        for (var i = 0; i < diffs.length; i++) { acc += diffs[i]; out[i] = acc / 1000; }
        return out;
    }

    var api = {
        SLOTS_TAG: SLOTS_TAG, SLOTS_JAHR: SLOTS_JAHR,
        parseCSV: parseCSV, parseNumber: parseNumber, parseTimestamp: parseTimestamp, parseTime: parseTime,
        detectLayout: detectLayout, umstellung: umstellung, processRows: processRows, luekenFuellen: luekenFuellen,
        kennzahlen: kennzahlen, topSpitzen: topSpitzen, dauerlinie: dauerlinie, skalieren: skalieren,
        slotDatum: slotDatum, formatSlot: formatSlot,
        zipEntries: zipEntries, readXlsx: readXlsx, dateStyles: dateStyles, excelSerialToString: excelSerialToString,
        encode: encode, decode: decode
    };
    root.PVCLastgang = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
