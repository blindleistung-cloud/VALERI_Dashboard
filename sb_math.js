/*
 * sb_math.js – Rechenkern der Seite „Zukünftiger Strombedarf“ (#36)
 *
 * Reine Funktionen ohne DOM (global `SBMath`, in Node testbar).
 * Zeitbasis wie im PV-Campus: 365 Tage (29. Februar entfällt), MEZ ohne
 * Sommerzeit, Rechenschritt ¼ h (35.040 Werte, kW je Viertelstunde).
 * Wärmepumpe und Gebäude werden stündlich gerechnet und gleichmäßig auf
 * die vier Viertelstunden einer Stunde verteilt.
 */
(function (root) {
    'use strict';

    var SLOTS_TAG = 96;
    var SLOTS = 365 * SLOTS_TAG;      // 35.040
    var STUNDEN = 8760;

    function M() { return root.PVCMath; }

    /* ------------------------------------------------------------------ */
    /* Kalender                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Kalender eines Jahres (365 Tage) mit Tagtyp werktag/samstag/sonntag.
     * Grundlage: PVCMath.kalender (bundesweite Feiertage, 24.–31.12. wie
     * Sonntag). Für Niedersachsen ('ni') zusätzlich der Reformationstag
     * (31.10., gesetzlicher Feiertag seit 2018).
     */
    function kalender(jahr, land) {
        var tage = M().kalender(jahr).map(function (t) { return Object.assign({}, t); });
        if (land === 'ni' && jahr >= 2018) {
            tage.forEach(function (t) {
                if (t.monat === 10 && t.tag === 31) { t.typ = 'sonntag'; t.feiertag = true; }
            });
        }
        return tage;
    }

    /** Stundenwerte (8.760) gleichmäßig auf Viertelstunden (35.040) verteilen. */
    function stundenZuViertel(stunden) {
        var out = new Float64Array(SLOTS);
        for (var h = 0; h < STUNDEN; h++) {
            var v = stunden[h];
            var i = h * 4;
            out[i] = v; out[i + 1] = v; out[i + 2] = v; out[i + 3] = v;
        }
        return out;
    }

    /** Kennzahlen einer ¼-h-Lastreihe (kW). */
    function statistik(werte) {
        var n = werte.length, sum = 0, max = -Infinity, maxIdx = 0, min = Infinity;
        for (var i = 0; i < n; i++) {
            var v = werte[i];
            sum += v;
            if (v > max) { max = v; maxIdx = i; }
            if (v < min) min = v;
        }
        var energie = sum * 0.25;
        return { energieKWh: energie, peakKW: max, peakIndex: maxIdx, minKW: min, mittelKW: sum / n, benutzungsdauerH: max > 0 ? energie / max : 0 };
    }

    /* ------------------------------------------------------------------ */
    /* Basislastgang (#51)                                                 */
    /* ------------------------------------------------------------------ */

    var QUELL_LABEL = { pvc: 'gemessener Lastgang aus dem PV-Campus', 'import': 'eigener Lastgang', synthetisch: 'synthetisches Profil' };

    /**
     * Basislastgang in kW je ¼ h (35.040 Werte).
     * context.zeitreihen.basis = { id, jahr, werte } – eigener Import (IndexedDB valeri_sb)
     * context.pvc = { lastgang: { id, jahr, werte, name } } – gemessener Lastgang des PV-Campus (nur gelesen)
     * Ist die gewählte Quelle nicht verfügbar, wird mit dem synthetischen Profil gerechnet (mit Hinweis).
     */
    function basisProfil(state, context) {
        var P = root.PVCParams, v = P.getValues(state);
        var cache = context && context.cache;
        var hinweise = [];
        var quelle = v.sb_basis_quelle;
        var z = null, name = '';
        if (quelle === 'import') {
            z = context && context.zeitreihen && context.zeitreihen.basis;
            if (z && state.basis && z.id === state.basis.id) name = state.basis.name;
            else { z = null; hinweise.push(state.basis ? 'Der eigene Lastgang „' + state.basis.name + '“ ist in diesem Browser nicht vorhanden – bitte erneut einlesen. Es wird mit dem synthetischen Profil gerechnet.' : 'Noch kein eigener Lastgang eingelesen – es wird mit dem synthetischen Profil gerechnet.'); }
        } else if (quelle === 'pvc') {
            z = context && context.pvc && context.pvc.lastgang;
            if (z) name = z.name;
            else hinweise.push('Im PV-Campus ist in diesem Browser kein gemessener Lastgang gespeichert – es wird mit dem synthetischen Profil gerechnet.');
        }
        if (z && z.werte && z.werte.length === SLOTS) {
            var key = quelle + '|' + z.id;
            if (cache && cache.basisKey === key) return cache.basis;
            var res = { ok: true, quelle: quelle, label: QUELL_LABEL[quelle], name: name, jahr: z.jahr, werte: z.werte, hinweise: hinweise, stat: statistik(z.werte) };
            if (cache) { cache.basisKey = key; cache.basis = res; }
            return res;
        }
        var jahr = Number(v.preisjahr) || 2026;
        var skey = ['syn', v.lg_verbrauch, v.lg_peak, v.lg_grundlast, v.lg_profiltyp, jahr, hinweise.join('|')].join('|');
        if (cache && cache.basisKey === skey) return cache.basis;
        var syn = M().synthLastprofil({ verbrauchKWh: v.lg_verbrauch, peakKW: v.lg_peak, grundlastKW: v.lg_grundlast, typ: v.lg_profiltyp, jahr: jahr });
        var out = { ok: syn.ok, quelle: 'synthetisch', gewaehlt: quelle, label: QUELL_LABEL.synthetisch, name: 'Profiltyp ' + v.lg_profiltyp, jahr: jahr, werte: null, hinweise: hinweise.concat(syn.hinweise), stat: null };
        if (syn.ok) { out.werte = stundenZuViertel(syn.werte); out.stat = statistik(out.werte); }
        if (cache) { cache.basisKey = skey; cache.basis = out; }
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Außentemperatur Hannover (#53)                                      */
    /* ------------------------------------------------------------------ */

    var WETTER = 'wetter/hannover/temperatur';
    function standardGetter(n) { return root.PVCData ? root.PVCData.get(n) : null; }

    /**
     * Stündliche Außentemperatur (8.760 Werte, °C) aus demselben PVGIS-Wetterjahr
     * wie die PV-Profile, optional verschoben (kaltes Jahr / Auslegungsfall).
     * Prüft, ob die TMY-Monate mit denen der PV-Profile übereinstimmen.
     */
    function temperatur(verschiebungK, getter) {
        getter = getter || standardGetter;
        var d = getter(WETTER);
        if (!d || !Array.isArray(d.werte) || d.werte.length !== STUNDEN) return { ok: false, hinweise: ['Temperaturdaten (data/wetter/hannover) nicht geladen – tools/build_wetter.py ausführen.'] };
        var dK = Number(verschiebungK) || 0;
        var werte = new Float64Array(STUNDEN);
        for (var h = 0; h < STUNDEN; h++) werte[h] = d.werte[h] + dK;
        var hinweise = [];
        var pvIdx = getter('pv/hannover/index');
        var tmyGleich = null;
        if (pvIdx && pvIdx.pvgis && pvIdx.pvgis.tmy_monate && d.pvgis && d.pvgis.tmy_monate) {
            tmyGleich = JSON.stringify(pvIdx.pvgis.tmy_monate) === JSON.stringify(d.pvgis.tmy_monate);
            if (!tmyGleich) hinweise.push('Die TMY-Monate der Temperaturdaten weichen von denen der PV-Profile ab – Wetterjahr nicht deckungsgleich. tools/build_wetter.py erneut ausführen.');
        }
        return { ok: true, werte: werte, verschiebungK: dK, meta: d, kennwerte: d.kennwerte, tmyGleich: tmyGleich, hinweise: hinweise };
    }

    /** Heizgradstunden (Kh) unterhalb einer Heizgrenze. */
    function heizgradstunden(temp, heizgrenze) {
        var s = 0;
        for (var h = 0; h < temp.length; h++) if (temp[h] < heizgrenze) s += heizgrenze - temp[h];
        return s;
    }

    /* ------------------------------------------------------------------ */
    /* Netzanschluss und Netzkosten                                        */
    /* ------------------------------------------------------------------ */

    /** Grenzen des Netzanschlusses in kW: vereinbarte Anschlussleistung und Trafo-Wirkleistung. */
    function netzgrenze(v) {
        var anschluss = Number(v.lg_anschlussleistung) || 0;
        var trafo = Number(v.sb_trafo_kva) > 0 ? v.sb_trafo_kva * (Number(v.sb_cosphi) || 1) : Infinity;
        var grenze = Math.min(anschluss > 0 ? anschluss : Infinity, trafo);
        return {
            anschlussKW: anschluss, trafoKW: trafo, grenzeKW: grenze,
            massgeblich: trafo < anschluss ? 'trafo' : 'anschluss',
            gelbAnteil: (Number(v.sb_ampel_gelb) || 90) / 100
        };
    }

    /** Ampel einer Höchstlast gegenüber der maßgeblichen Grenze. */
    function ampel(peakKW, g) {
        if (!(g.grenzeKW > 0) || !isFinite(g.grenzeKW)) return 'gruen';
        var a = peakKW / g.grenzeKW;
        return a > 1 + 1e-9 ? 'rot' : a >= g.gelbAnteil ? 'gelb' : 'gruen';
    }

    /** Netzentgelte, Umlagen und Messstellenbetrieb mit dem Rechenkern des PV-Campus. */
    function netzkosten(energieKWh, peakKW, v) {
        var N = root.PVCNetz;
        if (!N) return null;
        var tarif = N.tarifAusParametern(v);
        if (!tarif) return null;
        return N.netzkosten(energieKWh, peakKW, tarif, N.umlagenAusParametern(v), v.netz_msb);
    }

    /** Anzahl Viertelstunden über einer Grenze. */
    function viertelUeber(werte, grenze) {
        if (!isFinite(grenze)) return 0;
        var n = 0;
        for (var i = 0; i < werte.length; i++) if (werte[i] > grenze + 1e-9) n++;
        return n;
    }

    /* ------------------------------------------------------------------ */
    /* Gesamtrechnung                                                      */
    /* ------------------------------------------------------------------ */

    function computeAll(state, context) {
        var P = root.PVCParams, v = P.getValues(state);
        var out = { ok: false, hinweise: [] };
        var basis = basisProfil(state, context);
        out.basis = basis;
        out.hinweise = out.hinweise.concat(basis.hinweise);
        out.netzgrenze = netzgrenze(v);
        if (!basis.ok) { out.fehler = 'Basislastgang ungültig' + (basis.hinweise.length ? ' – ' + basis.hinweise[basis.hinweise.length - 1] : ''); return out; }
        out.wetter = temperatur(v.sb_temp_verschiebung);
        out.hinweise = out.hinweise.concat(out.wetter.hinweise);
        out.basisNetz = netzkosten(basis.stat.energieKWh, basis.stat.peakKW, v);
        out.basisAmpel = ampel(basis.stat.peakKW, out.netzgrenze);
        out.basisViertelUeber = viertelUeber(basis.werte, out.netzgrenze.grenzeKW);
        out.ok = true;
        return out;
    }

    var api = {
        SLOTS_TAG: SLOTS_TAG,
        SLOTS: SLOTS,
        STUNDEN: STUNDEN,
        kalender: kalender,
        stundenZuViertel: stundenZuViertel,
        statistik: statistik,
        basisProfil: basisProfil,
        WETTER: WETTER,
        temperatur: temperatur,
        heizgradstunden: heizgradstunden,
        netzgrenze: netzgrenze,
        ampel: ampel,
        netzkosten: netzkosten,
        viertelUeber: viertelUeber,
        computeAll: computeAll
    };

    root.SBMath = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
