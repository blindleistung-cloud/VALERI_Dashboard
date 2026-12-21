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
    /* Wärmepumpe (#54)                                                    */
    /* ------------------------------------------------------------------ */

    var T0K = 273.15;
    /** Tagesgang Warmwasser (relative Stundengewichte, Summe wird normiert): Morgen-, Mittags- und Abendspitze. */
    var WW_GANG = [0.2, 0.15, 0.15, 0.15, 0.2, 0.6, 1.6, 1.8, 1.3, 0.9, 0.8, 0.9, 1.2, 1.0, 0.8, 0.8, 0.9, 1.2, 1.5, 1.4, 1.1, 0.8, 0.5, 0.3];
    var WW_SUMME = WW_GANG.reduce(function (a, b) { return a + b; }, 0);

    /** Betriebszeit (keine Nachtabsenkung) in Stunde h des Tages; von > bis = über Mitternacht. */
    function inZeitfenster(h, von, bis) {
        if (von === bis) return true;
        return von < bis ? h >= von && h < bis : h >= von || h < bis;
    }

    /** Vorlauftemperatur nach Heizkurve: linear zwischen Heizgrenze (vl_hg) und Norm-Außentemperatur (vl_norm). */
    function vorlauf(v, T) {
        var x = (v.t_hg - T) / (v.t_hg - v.t_norm);
        x = Math.max(0, Math.min(1, x));
        return v.vl_hg + (v.vl_norm - v.vl_hg) * x;
    }

    /**
     * COP nach Carnot mit Gütegrad: COP = η · T_VL / (T_VL − T_Quelle), Temperaturen in K.
     * Luft/Wasser: Quelle = Außenluft, Abtauzuschlag unter 7 °C; Sole/Wasser: konstante Quellentemperatur.
     * Hub mindestens 10 K, COP höchstens 8.
     */
    function cop(v, T, tVL) {
        var tq = v.art === 'sole' ? v.t_quelle : T;
        var hub = Math.max(10, tVL - tq);
        var c = (v.guetegrad / 100) * (tVL + T0K) / hub;
        if (v.art !== 'sole' && T < 7) c *= 1 - v.abtau / 100;
        return Math.max(1, Math.min(8, c));
    }

    /** Thermische Höchstleistung der WP bei Außentemperatur T (Luft/Wasser: Leistung sinkt bei Kälte). */
    function wpLeistung(v, T, qN) {
        var nenn = v.leistung_kw > 0 ? v.leistung_kw : qN;
        if (v.art === 'sole') return nenn;
        return nenn * Math.max(0.6, Math.min(1.25, 1 + 0.02 * (T - 2)));
    }

    /** Raumwärme-Formfaktor je Stunde: (T_HG − T)/(T_HG − T_N) unterhalb der Heizgrenze, mit Nachtabsenkung. */
    function raumFaktor(v, T, stunde) {
        if (T >= v.t_hg) return 0;
        var f = (v.t_hg - T) / (v.t_hg - v.t_norm);
        if (!inZeitfenster(stunde, v.betrieb_von, v.betrieb_bis)) f *= 1 - v.absenkung / 100;
        return f;
    }

    /**
     * Wärmebedarf und Lastprofil einer Wärmepumpe, stündlich (8.760 h).
     * @param v      Verbraucher (Typ waermepumpe)
     * @param temp0  Außentemperatur des Referenzjahres (unverschoben) – Kalibrierung des Jahreswärmebedarfs
     * @param temp   Außentemperatur der Rechnung (ggf. verschoben)
     * @param opt    { energieFaktor, strompreis (ct/kWh), co2preis (€/t), co2strom (kg/kWh) }
     */
    function waermepumpe(v, temp0, temp, opt) {
        opt = opt || {};
        var fE = opt.energieFaktor || 1;
        var hinweise = [];
        // Heizkennlinie und Heizkurve teilen durch (T_HG − T_N): mindestens 1 K Abstand, sonst Division durch null
        if (!(v.t_hg - v.t_norm >= 1)) {
            hinweise.push('Die Heizgrenztemperatur (' + fmtDe(v.t_hg, 1) + ' °C) muss mindestens 1 K über der Norm-Außentemperatur (' + fmtDe(v.t_norm, 1) +
                ' °C) liegen – gerechnet wird mit einer Norm-Außentemperatur von ' + fmtDe(v.t_hg - 1, 1) + ' °C.');
            v = Object.assign({}, v, { t_norm: v.t_hg - 1 });
        }
        var ww = Math.max(0, Math.min(0.9, v.ww_anteil / 100));
        // Jahreswärme am Erzeuger (Raumwärme + Warmwasser)
        var S = 0;
        for (var h = 0; h < STUNDEN; h++) S += raumFaktor(v, temp0[h], h % 24);
        var bedarf = waermebedarf(v);
        var qN, eRW, eWW;
        if (bedarf.modus === 'heizlast') {
            qN = v.heizlast_kw;
            eRW = qN * S;
            eWW = ww > 0 ? eRW * ww / (1 - ww) : 0;
        } else {
            eRW = bedarf.waermeKWh * (1 - ww);
            eWW = bedarf.waermeKWh * ww;
            qN = S > 0 ? eRW / S : 0;
        }
        hinweise = hinweise.concat(bedarf.hinweise);
        qN *= fE * (bedarf.faktor || 1); eWW *= fE * (bedarf.faktor || 1);
        opt = Object.assign({}, opt, { bestand: bestandDaten(v, opt) });
        var wwStunde = eWW / 365 / WW_SUMME;

        var n = STUNDEN;
        var r = {
            qN: qN, waermeRaumKWh: 0, waermeWWKWh: 0,
            q: new Float64Array(n), wpTh: new Float64Array(n), wpEl: new Float64Array(n), hsTh: new Float64Array(n),
            bestTh: new Float64Array(n), bestVorTh: new Float64Array(n), bhkwVorEl: new Float64Array(n), bhkwNachEl: new Float64Array(n),
            bhkwVorTh: new Float64Array(n), bhkwNachTh: new Float64Array(n), ungedeckt: 0, el: new Float64Array(n), cop: new Float64Array(n),
            hinweise: hinweise
        };
        var bivT = null;
        for (h = 0; h < n; h++) {
            var T = temp[h], std = h % 24;
            var qRW = qN * raumFaktor(v, T, std);
            var qWW = wwStunde * WW_GANG[std];
            var q = qRW + qWW;
            r.q[h] = q; r.waermeRaumKWh += qRW; r.waermeWWKWh += qWW;
            var tVL = vorlauf(v, T);
            var copRW = cop(v, T, tVL), copWW = cop(v, T, Math.max(tVL, v.ww_vl));
            var copMix = q > 0 ? q / (qRW / copRW + qWW / copWW) : copRW;
            r.cop[h] = copMix;
            var pMax = wpLeistung(v, T, qN / fE);
            if (bivT === null && qRW > pMax) bivT = T;
            var d = verteilen(v, q, T, pMax, copMix, opt);
            r.wpTh[h] = d.wp; r.wpEl[h] = d.wp / copMix; r.hsTh[h] = d.hs; r.bestTh[h] = d.best;
            r.bestVorTh[h] = d.bestVor; r.bhkwVorTh[h] = d.bhkwVorTh; r.bhkwNachTh[h] = d.bhkwNachTh;
            r.bhkwVorEl[h] = d.bhkwVorEl; r.bhkwNachEl[h] = d.bhkwNachEl; r.ungedeckt += d.ungedeckt;
            // Änderung des Netzbezugs gegenüber heute: WP + Heizstab, entfallende BHKW-Erzeugung, entfallende Direktheizung
            r.el[h] = r.wpEl[h] + d.hs + (d.bhkwVorEl - d.bhkwNachEl) + (d.bestElNach - d.bestElVor);
        }
        return auswertungWP(v, r, temp, opt);
    }

    /* ---------- Bestehende Wärmeerzeugung (#55) ---------- */

    /**
     * Kennwerte der Bestandserzeuger. Preise je Abrechnungseinheit (ctJeEinheit rechnet in ct um),
     * Energie je Einheit in kWh (Heizwert Hi), Jahresnutzungsgrad bezogen auf Hi.
     * co2: kg CO₂ je kWh Endenergie (GEG Anlage 9), behg: Brennstoffemissionsfaktor für den CO₂-Preis (BEHG/EBeV).
     */
    var BESTAND = {
        keiner: { label: 'kein Bestandserzeuger', einheit: 'kWh', kwhJeEinheit: 1, eta: 100, preis: 0, ctJeEinheit: 1, preisEinheit: 'ct/kWh', co2: 0, behg: 0 },
        gas: { label: 'Erdgaskessel (Heizzentrale/Nahwärme)', einheit: 'kWh Hs', kwhJeEinheit: 0.901, eta: 92, preis: 7.0, ctJeEinheit: 1, preisEinheit: 'ct/kWh Hs', co2: 0.240, behg: 0.201 },
        oel: { label: 'Heizölkessel', einheit: 'l', kwhJeEinheit: 9.8, eta: 88, preis: 95, ctJeEinheit: 1, preisEinheit: 'ct/l', co2: 0.310, behg: 0.266 },
        fernwaerme: { label: 'Fernwärme', einheit: 'kWh Wärme', kwhJeEinheit: 1, eta: 100, preis: 12, ctJeEinheit: 1, preisEinheit: 'ct/kWh', co2: 0.180, behg: 0 },
        pellets: { label: 'Holzpellets', einheit: 't', kwhJeEinheit: 4800, eta: 85, preis: 320, ctJeEinheit: 100, preisEinheit: '€/t', co2: 0.020, behg: 0 },
        hackschnitzel: { label: 'Hackschnitzel', einheit: 't', kwhJeEinheit: 3500, eta: 80, preis: 130, ctJeEinheit: 100, preisEinheit: '€/t', co2: 0.020, behg: 0 },
        direkt: { label: 'Elektrische Direktheizung / Nachtspeicher', einheit: 'kWh Strom', kwhJeEinheit: 1, eta: 100, preis: null, ctJeEinheit: 1, preisEinheit: 'ct/kWh', co2: null, behg: 0 }
    };
    var BESTAND_QUELLE = 'Typische Werte: Nutzungsgrade nach Herstellerangaben/Praxis, Heizwerte nach DIN 51603-1 (Heizöl), DIN EN ISO 17225-2 (Pellets), Hi/Hs Erdgas 0,901 (DVGW G 685); CO₂-Faktoren GEG Anlage 9; Brennstoffemissionsfaktoren BEHG/EBeV 2030 – Annahmen, bitte prüfen';

    /** Wirksame Kennwerte eines Bestandserzeugers (Eingabe oder typischer Wert). */
    function bestandDaten(v, opt) {
        var t = BESTAND[v.bestand_typ] || BESTAND.keiner;
        opt = opt || {};
        var eta = (v.bestand_eta > 0 ? v.bestand_eta : t.eta) / 100;
        var preis = v.bestand_preis > 0 ? v.bestand_preis : t.preis === null ? (opt.strompreis || 0) : t.preis;
        var co2 = v.bestand_co2 > 0 ? v.bestand_co2 : t.co2 === null ? (opt.co2strom || 0) : t.co2;
        var ctJeKWhHi = preis * t.ctJeEinheit / t.kwhJeEinheit;                 // ct je kWh Endenergie (Hi)
        var co2ct = t.behg * (opt.co2preis || 0) / 10;                          // ct je kWh Hi (CO₂-Preis)
        return {
            typ: v.bestand_typ, label: t.label, einheit: t.einheit, kwhJeEinheit: t.kwhJeEinheit, preisEinheit: t.preisEinheit,
            eta: eta, preis: preis, co2: co2, behg: t.behg,
            ctJeKWhWaerme: (ctJeKWhHi + co2ct) / eta,
            ctBrennstoffJeKWhWaerme: ctJeKWhHi / eta, ctCO2JeKWhWaerme: co2ct / eta,
            kgJeKWhWaerme: co2 / eta,
            leistung: v.bestand_kw > 0 ? v.bestand_kw : Infinity
        };
    }

    /** Jahreswärme aus den Eingaben: Jahreswärmebedarf, Norm-Heizlast oder kalibriert aus dem gemessenen Verbrauch. */
    function waermebedarf(v) {
        var verlust = Math.max(0, Math.min(0.5, (v.netzverlust || 0) / 100));
        if (v.bedarf_modus === 'heizlast') return { modus: 'heizlast', faktor: 1 / (1 - verlust), hinweise: [] };
        if (v.bedarf_modus === 'kalibrierung') {
            var t = BESTAND[v.bestand_typ];
            if (!t || v.bestand_typ === 'keiner') return { modus: 'jahr', waermeKWh: 0, faktor: 1, hinweise: ['Kalibrierung aus dem Verbrauch braucht einen Bestandserzeuger.'] };
            var eta = (v.bestand_eta > 0 ? v.bestand_eta : t.eta) / 100;
            // Gas: kWh Hs × Hi/Hs × Nutzungsgrad · Öl: l × kWh/l × Nutzungsgrad · Pellets: t × kWh/t × Nutzungsgrad · Fernwärme: gemessene Wärme
            return { modus: 'jahr', waermeKWh: v.verbrauch * t.kwhJeEinheit * eta, faktor: 1, kalibriert: true, hinweise: [] };
        }
        return { modus: 'jahr', waermeKWh: v.waerme_jahr / (1 - verlust), faktor: 1, hinweise: [] };
    }

    /** Wärmegeführtes BHKW: läuft, sobald der Wärmebedarf die Mindestlast erreicht, höchstens mit Nennleistung. */
    function bhkwWaerme(v, q) {
        if (!v.bhkw || !(v.bhkw_th > 0)) return 0;
        return q >= v.bhkw_th * v.bhkw_min / 100 ? Math.min(q, v.bhkw_th) : 0;
    }

    /**
     * Wärme einer Stunde verteilen. Vorher: BHKW (wärmegeführt) + Bestandserzeuger.
     * Nachher, je Betriebsweise:
     *   monovalent        – WP bis zur Leistungsgrenze, Rest Heizstab (Bestand außer Betrieb)
     *   parallel          – WP zuerst, Rest Bestand (unterhalb des Bivalenzpunkts laufen beide)
     *   alternativ        – unter T_biv nur der Bestand, darüber WP (Rest Bestand)
     *   teilparallel      – unter T_aus nur der Bestand, darüber WP zuerst, Rest Bestand
     *   kosten            – je Stunde zuerst der Erzeuger mit den geringeren Grenzkosten
     * Was WP und Bestand nicht decken, übernimmt der Heizstab (COP 1). Bleibt ein BHKW in Betrieb, hat es Vorrang.
     */
    function verteilen(v, q, T, pMax, copWP, opt) {
        var B = opt.bestand || bestandDaten(v, opt);
        var bhkwVorTh = bhkwWaerme(v, q);
        var bhkwNachTh = v.bhkw && v.bhkw_bleibt ? bhkwVorTh : 0;
        var bestVor = q - bhkwVorTh;
        var rest = q - bhkwNachTh;
        var modus = B.typ === 'keiner' ? 'monovalent' : v.betriebsweise;
        var cap = B.leistung, wp = 0, best = 0;
        if (modus === 'monovalent') {
            wp = Math.min(rest, pMax);
        } else if (modus === 'alternativ' && T < v.t_biv || modus === 'teilparallel' && T < v.t_aus) {
            best = Math.min(rest, cap);
        } else if (modus === 'kosten') {
            var wpZuerst = opt.strompreis / copWP <= B.ctJeKWhWaerme;
            if (wpZuerst) { wp = Math.min(rest, pMax); best = Math.min(rest - wp, cap); }
            else { best = Math.min(rest, cap); wp = Math.min(rest - best, pMax); }
        } else {
            wp = Math.min(rest, pMax);
            best = Math.min(rest - wp, cap);
        }
        var hs = Math.max(0, rest - wp - best), ungedeckt = 0;
        if (v.heizstab_kw > 0 && hs > v.heizstab_kw) { ungedeckt = hs - v.heizstab_kw; hs = v.heizstab_kw; }
        var elJeTh = v.bhkw && v.bhkw_th > 0 ? v.bhkw_el / v.bhkw_th : 0;
        var direkt = B.typ === 'direkt';
        return {
            wp: wp, hs: hs, best: best, bestVor: bestVor, ungedeckt: ungedeckt,
            bestElVor: direkt ? bestVor : 0, bestElNach: direkt ? best : 0,
            bhkwVorTh: bhkwVorTh, bhkwNachTh: bhkwNachTh, bhkwVorEl: bhkwVorTh * elJeTh, bhkwNachEl: bhkwNachTh * elJeTh
        };
    }

    /** Wärmekosten und CO₂ vorher/nachher, Fernwärme-Anschlusswert, Restnutzungsdauer (#55). */
    function waermeBilanz(v, r, opt) {
        var B = opt.bestand || bestandDaten(v, opt);
        var s = r.summen;
        var sBestVor = 0, maxBest = 0, maxBestVor = 0, sBhkwVor = 0, sBhkwNach = 0, sBhkwElVor = 0, sBhkwElNach = 0;
        for (var h = 0; h < STUNDEN; h++) {
            sBestVor += r.bestVorTh[h];
            if (r.bestTh[h] > maxBest) maxBest = r.bestTh[h];
            if (r.bestVorTh[h] > maxBestVor) maxBestVor = r.bestVorTh[h];
            sBhkwVor += r.bhkwVorTh[h]; sBhkwNach += r.bhkwNachTh[h]; sBhkwElVor += r.bhkwVorEl[h]; sBhkwElNach += r.bhkwNachEl[h];
        }
        var strom = (opt.strompreis || 0) / 100, co2s = opt.co2strom || 0;
        var keiner = B.typ === 'keiner';
        // BHKW: Brennstoff (Hi) je kWh Wärme = (Wärme + Strom) / Gesamtnutzungsgrad; gleicher Brennstoff wie der Bestandserzeuger.
        // Entfällt seine Stromerzeugung, wird sie nachher aus dem Netz bezogen.
        var bhkwHiJeTh = v.bhkw && v.bhkw_th > 0 ? (1 + v.bhkw_el / v.bhkw_th) / (Math.max(1, Number(v.bhkw_eta) || 88) / 100) : 0;
        var hiCt = B.ctBrennstoffJeKWhWaerme * B.eta, hiCO2ct = B.ctCO2JeKWhWaerme * B.eta, hiKg = B.kgJeKWhWaerme * B.eta;
        var bhkwHiVor = sBhkwVor * bhkwHiJeTh, bhkwHiNach = sBhkwNach * bhkwHiJeTh, bhkwStromWeg = Math.max(0, sBhkwElVor - sBhkwElNach);
        var fw = B.typ === 'fernwaerme';
        var fwAnschlussVor = fw ? (v.fw_anschluss > 0 ? v.fw_anschluss : Math.ceil(maxBestVor / 10) * 10) : 0;
        var fwAnschlussNach = fw && maxBest > 0 ? Math.min(fwAnschlussVor, Math.ceil(maxBest / 10) * 10) : 0;
        var bestandWeiter = !keiner && s.bestandKWh > 0.5;
        var vor = {
            brennstoffEUR: keiner ? 0 : (sBestVor * B.ctBrennstoffJeKWhWaerme + bhkwHiVor * hiCt) / 100,
            co2PreisEUR: keiner ? 0 : (sBestVor * B.ctCO2JeKWhWaerme + bhkwHiVor * hiCO2ct) / 100,
            fixEUR: keiner ? 0 : v.bestand_wartung + (fw ? fwAnschlussVor * v.fw_lp + v.fw_mess : 0),
            stromEUR: 0,
            co2t: keiner ? 0 : (sBestVor * B.kgJeKWhWaerme + bhkwHiVor * hiKg) / 1000
        };
        var nach = {
            brennstoffEUR: (s.bestandKWh * B.ctBrennstoffJeKWhWaerme + bhkwHiNach * hiCt) / 100,
            co2PreisEUR: (s.bestandKWh * B.ctCO2JeKWhWaerme + bhkwHiNach * hiCO2ct) / 100,
            fixEUR: bestandWeiter ? v.bestand_wartung + (fw ? fwAnschlussNach * v.fw_lp + v.fw_mess : 0) : 0,
            stromEUR: (s.wpElKWh + s.heizstabKWh + bhkwStromWeg) * strom,
            co2t: (s.bestandKWh * B.kgJeKWhWaerme + bhkwHiNach * hiKg + (s.wpElKWh + s.heizstabKWh + bhkwStromWeg) * co2s) / 1000
        };
        // Direktheizung: der Bestand ist selbst Strom (bereits im Basislastgang)
        if (B.typ === 'direkt') { vor.stromEUR = vor.brennstoffEUR; vor.brennstoffEUR = 0; nach.stromEUR += nach.brennstoffEUR; nach.brennstoffEUR = 0; }
        [vor, nach].forEach(function (x) { x.summeEUR = x.brennstoffEUR + x.co2PreisEUR + x.fixEUR + x.stromEUR; });
        var hinweise = [];
        var biv = !keiner && v.betriebsweise !== 'monovalent';
        if (!keiner && v.betriebsweise !== 'monovalent' && v.bestand_rnd >= 0) {
            var ende = (opt.heute || 2026) + v.bestand_rnd;
            if (opt.jahrEnde && ende < opt.jahrEnde) hinweise.push('Der Bestandserzeuger erreicht etwa ' + ende + ' das Ende seiner Nutzungsdauer – danach muss die Spitzenlast anders gedeckt werden (Ersatz oder Heizstab).');
        }
        if (keiner && v.betriebsweise !== 'monovalent') hinweise.push('Bivalenter Betrieb gewählt, aber kein Bestandserzeuger – gerechnet wird monovalent mit Heizstab.');
        if (v.bhkw && !v.bhkw_bleibt) hinweise.push('Das BHKW entfällt: der Netzbezug steigt zusätzlich um seine bisherige Stromerzeugung (' + Math.round(sBhkwElVor).toLocaleString('de-DE') + ' kWh/a).');
        return {
            bestand: B, bivalent: biv, bestandWeiter: bestandWeiter,
            vorher: vor, nachher: nach,
            brennstoffVorEinheiten: keiner ? 0 : sBestVor / B.eta / B.kwhJeEinheit, brennstoffNachEinheiten: keiner ? 0 : s.bestandKWh / B.eta / B.kwhJeEinheit,
            maxBestandKW: maxBest, maxBestandVorKW: maxBestVor,
            fwAnschlussVorKW: fwAnschlussVor, fwAnschlussNachKW: fwAnschlussNach,
            bhkw: v.bhkw ? { waermeVorKWh: sBhkwVor, waermeNachKWh: sBhkwNach, stromVorKWh: sBhkwElVor, stromNachKWh: sBhkwElNach, erzeugungsleistungKW: v.bhkw_bleibt ? v.bhkw_el : 0,
                brennstoffVorKWhHi: bhkwHiVor, brennstoffNachKWhHi: bhkwHiNach, stromZukaufKWh: bhkwStromWeg } : null,
            hinweise: hinweise
        };
    }

    function auswertungWP(v, r, temp, opt) {
        var sWPth = 0, sWPel = 0, sHS = 0, sQ = 0, sEl = 0, peakEl = 0, peakIdx = 0, sBest = 0, peakHS = 0, peakWPth = 0;
        for (var h = 0; h < STUNDEN; h++) {
            sWPth += r.wpTh[h]; sWPel += r.wpEl[h]; sHS += r.hsTh[h]; sQ += r.q[h]; sEl += r.el[h]; sBest += r.bestTh[h];
            if (r.el[h] > peakEl) { peakEl = r.el[h]; peakIdx = h; }
            if (r.hsTh[h] > peakHS) peakHS = r.hsTh[h];
            if (r.wpTh[h] > peakWPth) peakWPth = r.wpTh[h];
        }
        var tmin = 0;
        for (h = 1; h < STUNDEN; h++) if (temp[h] < temp[tmin]) tmin = h;
        r.summen = {
            waermeKWh: sQ, wpThKWh: sWPth, wpElKWh: sWPel, heizstabKWh: sHS, bestandKWh: sBest, elKWh: sEl,
            jaz: sWPel > 0 ? sWPth / sWPel : null,
            jazGesamt: sWPel + sHS > 0 ? (sWPth + sHS) / (sWPel + sHS) : null,
            anteilWP: sQ > 0 ? sWPth / sQ : 0, anteilHeizstab: sQ > 0 ? sHS / sQ : 0, anteilBestand: sQ > 0 ? sBest / sQ : 0,
            peakElKW: peakEl, peakStunde: peakIdx, peakTempC: temp[peakIdx], kaeltesteStunde: tmin, elKaeltesteKW: r.el[tmin],
            peakHeizstabKW: peakHS, peakWPthKW: peakWPth
        };
        if (r.ungedeckt > 0.5) r.hinweise.push('Heizstab zu klein: ' + Math.round(r.ungedeckt).toLocaleString('de-DE') + ' kWh/a Wärme ungedeckt.');
        r.waerme = waermeBilanz(v, r, opt);
        r.hinweise = r.hinweise.concat(r.waerme.hinweise);
        return r;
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
    /* E-Mobilität (#56): ¼-h-Ladesimulation mit festem Seed               */
    /* ------------------------------------------------------------------ */

    function fmtDe(x, d) { return Number(x).toLocaleString('de-DE', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }

    /** Mulberry32 – kleiner, reproduzierbarer Zufallsgenerator (0 ≤ x < 1). */
    function mulberry32(seed) {
        var a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    /** Normalverteilte Zufallszahl (Box-Muller). */
    function normal(rng, mittel, sd) {
        if (!(sd > 0)) return mittel;
        var u = 1 - rng(), w = rng();
        return mittel + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
    }

    function einsatztag(t, art) {
        if (art === 'taeglich') return true;
        if (t.typ === 'sonntag') return false;           // Sonntage und Feiertage
        return art === 'mo_sa' || t.typ === 'werktag';
    }

    /**
     * Ladevorgänge einer Fahrzeuggruppe: je Fahrzeug und Einsatztag mit Wahrscheinlichkeit „Anwesenheit“
     * eine Standzeit (Ankunft/Abfahrt normalverteilt, auf ¼ h gerundet) mit Energiebedarf km × Verbrauch.
     */
    function ladevorgaenge(v, g, tage, rng, energieFaktor) {
        var p = 'g' + g + '_', out = [];
        var n = Math.round(v[p + 'anzahl']), kwh = v[p + 'km'] * v[p + 'verbrauch'] / 100 * (energieFaktor || 1);
        if (!(n > 0) || !(kwh > 0)) return out;
        var ueberNacht = v[p + 'abfahrt'] <= v[p + 'ankunft'];
        var pKw = v[p + 'kw'], quote = v[p + 'quote'] / 100;
        for (var d = 0; d < tage.length; d++) {
            if (!einsatztag(tage[d], v[p + 'tage'])) continue;
            for (var f = 0; f < n; f++) {
                var da = rng() < quote;
                var an = normal(rng, v[p + 'ankunft'], v[p + 'ankunft_s']);
                var ab = normal(rng, v[p + 'abfahrt'], v[p + 'abfahrt_s']) + (ueberNacht ? 24 : 0);
                if (!da) continue;
                an = Math.min(Math.max(an, 0), 23.75);
                if (ab < an + 0.25) ab = an + 0.25;
                var sAn = d * SLOTS_TAG + Math.round(an * 4), sAb = d * SLOTS_TAG + Math.round(ab * 4);
                if (sAb <= sAn) sAb = sAn + 1;
                out.push({ an: sAn, ab: sAb, rest: kwh, soll: kwh, pMax: pKw, gruppe: g });
            }
        }
        return out;
    }

    /** Alle Ladevorgänge eines Ladeparks (beide Gruppen, nach Ankunft sortiert) – hängt nur vom Seed ab, nicht von der Strategie. */
    function emobVorgaenge(v, tage, energieFaktor) {
        var rng = mulberry32(Math.round(v.seed) || 1);
        var ses = ladevorgaenge(v, 1, tage, rng, energieFaktor);
        if (v.g2) ses = ses.concat(ladevorgaenge(v, 2, tage, rng, energieFaktor));
        ses.sort(function (a, b) { return a.an - b.an || a.ab - b.ab; });
        return ses;
    }

    /**
     * Simulation des Ladeparks. opt: { tage, pvUeberschuss (kW je ¼ h, optional), energieFaktor, vorgaenge (optional, aus emobVorgaenge) }.
     * Liefert { el, summen, hinweise, zusatz }.
     */
    function emobilitaet(v, opt) {
        opt = opt || {};
        var tage = opt.tage, dt = 0.25;
        var ses = (opt.vorgaenge || emobVorgaenge(v, tage, opt.energieFaktor)).map(function (x) {
            return { an: x.an, ab: x.ab, soll: x.soll, rest: x.soll, pMax: x.pMax, gruppe: x.gruppe };
        });
        var lpKw = v.lp_kw, nLp = Math.max(1, Math.round(v.lp_anzahl));
        var strategie = v.strategie, deckel = v.lm_deckel_kw > 0 ? v.lm_deckel_kw : Infinity;
        var pv = strategie === 'pv' ? opt.pvUeberschuss : null;
        var hinweise = [];
        if (strategie === 'pv' && !pv) {
            hinweise.push('Kein PV-Überschuss aus dem PV-Campus verfügbar – PV-geführt wird wie Lastmanagement gerechnet.');
            strategie = 'lastmanagement';
        }
        if (strategie === 'lastmanagement' && !isFinite(deckel)) deckel = nLp * lpKw;

        var el = new Float64Array(SLOTS), pvKWh = 0;
        var wartend = [], steckt = [], next = 0, wKopf = 0;
        var s = { sollKWh: 0, geladenKWh: 0, unerfuelltKWh: 0, offenKWh: 0, vorgaenge: ses.length, ohneLadepunkt: 0, wartezeitH: 0, unvollstaendig: 0 };
        ses.forEach(function (x) { if (x.an < SLOTS) s.sollKWh += x.soll; });
        var pMax = new Float64Array(nLp), p = new Float64Array(nLp);
        var i, k, x;
        // steckt bleibt nach Abfahrt (dann Ankunft) sortiert – Lastmanagement bedient so die früheste Abfahrt zuerst
        function einstecken(y) {
            var j = steckt.length;
            while (j > 0 && (steckt[j - 1].ab > y.ab || (steckt[j - 1].ab === y.ab && steckt[j - 1].an > y.an))) j--;
            steckt.splice(j, 0, y);
        }

        for (var t = 0; t < SLOTS; t++) {
            while (next < ses.length && ses[next].an <= t) wartend.push(ses[next++]);
            // Abfahrten
            for (i = steckt.length - 1; i >= 0; i--) {
                x = steckt[i];
                if (x.ab <= t) { if (x.rest > 1e-6) { s.unerfuelltKWh += x.rest; s.unvollstaendig++; } steckt.splice(i, 1); }
            }
            if (wartend.length > wKopf) {
                for (i = wartend.length - 1; i >= wKopf; i--) {
                    x = wartend[i];
                    if (x.ab <= t) { s.unerfuelltKWh += x.rest; s.ohneLadepunkt++; s.unvollstaendig++; wartend.splice(i, 1); }
                }
                // freie Ladepunkte in Ankunftsreihenfolge belegen
                while (steckt.length < nLp && wartend.length > wKopf) einstecken(wartend[wKopf++]);
                if (wKopf > 256) { wartend = wartend.slice(wKopf); wKopf = 0; }
                s.wartezeitH += (wartend.length - wKopf) * dt;
            }
            var n = steckt.length;
            if (!n) continue;

            var summe = 0;
            for (k = 0; k < n; k++) { var y = steckt[k]; pMax[k] = Math.min(y.pMax, lpKw, y.rest / dt); p[k] = 0; }
            if (strategie === 'ungesteuert') {
                for (k = 0; k < n; k++) { p[k] = pMax[k]; summe += p[k]; }
            } else if (strategie === 'pv') {
                // Pflichtladung: was nach diesem Viertel nicht mehr bis zur Abfahrt passt.
                // Mit Deckel steht jedem Fahrzeug später im Mittel nur sein Anteil am Deckel zur Verfügung.
                var pflicht = 0, anteil = deckel / n;
                for (k = 0; k < n; k++) {
                    var rest = steckt[k].rest - Math.min(steckt[k].pMax, lpKw, anteil) * Math.max(0, steckt[k].ab - t - 1) * dt;
                    p[k] = Math.min(pMax[k], Math.max(0, rest / dt));
                    pflicht += p[k];
                }
                if (pflicht > deckel) {             // Deckel gilt auch für die Pflichtladung: nach frühester Abfahrt kürzen
                    var bud = deckel;
                    for (k = 0; k < n; k++) { p[k] = Math.min(p[k], bud); bud -= p[k]; }
                    pflicht = deckel;
                }
                summe = pflicht;
                var frei = Math.min(deckel, Math.max(pflicht, Math.max(0, pv[t]))) - pflicht;
                for (k = 0; k < n && frei > 1e-12; k++) { var z = Math.min(pMax[k] - p[k], frei); p[k] += z; frei -= z; summe += z; }
                pvKWh += Math.min(summe, Math.max(0, pv[t])) * dt;
            } else {
                var budget = deckel;
                for (k = 0; k < n; k++) { var zz = Math.min(pMax[k], budget); p[k] = zz; budget -= zz; summe += zz; }
            }
            el[t] = summe;
            for (k = n - 1; k >= 0; k--) {
                steckt[k].rest -= p[k] * dt;
                s.geladenKWh += p[k] * dt;
                if (steckt[k].rest <= 1e-6) { steckt[k].rest = 0; if (v.lp_freigabe === 'voll') steckt.splice(k, 1); }
            }
        }
        steckt.concat(wartend.slice(wKopf)).forEach(function (y) { s.offenKWh += y.rest; });

        var st = statistik(el);
        s.peakKW = st.peakKW;
        s.anschlussKW = nLp * lpKw;
        s.gleichzeitigkeit = s.anschlussKW > 0 ? st.peakKW / s.anschlussKW : 0;
        s.anteilUnerfuellt = s.sollKWh > 0 ? s.unerfuelltKWh / s.sollKWh : 0;
        s.pvKWh = pvKWh;
        s.pvAnteil = s.geladenKWh > 0 ? pvKWh / s.geladenKWh : 0;
        if (s.anteilUnerfuellt > 0.005) {
            hinweise.push(fmtDe(s.anteilUnerfuellt * 100, 1) + ' % der Ladeenergie (' + fmtDe(s.unerfuelltKWh / 1000, 1) + ' MWh/a, ' + fmtDe(s.unvollstaendig) +
                ' Ladevorgänge) bis zur Abfahrt nicht geladen' + (s.ohneLadepunkt ? ', davon ' + fmtDe(s.ohneLadepunkt) + ' ohne freien Ladepunkt' : '') +
                ' – mehr Ladepunkte, höhere Leistung oder ein höherer Leistungsdeckel nötig.');
        }
        var zusatz = 'Gleichzeitigkeit ' + fmtDe(s.gleichzeitigkeit * 100) + ' % von ' + fmtDe(s.anschlussKW) + ' kW' +
            (s.anteilUnerfuellt > 0.0005 ? ' · ' + fmtDe(s.anteilUnerfuellt * 100, 1) + ' % nicht geladen' : '') +
            (pv ? ' · PV-Anteil ' + fmtDe(s.pvAnteil * 100) + ' %' : '');
        return { el: el, summen: s, hinweise: hinweise, zusatz: zusatz };
    }

    /* ------------------------------------------------------------------ */
    /* Neues Gebäude (#57): Modell-SLP im BDEW-Aufbau, exakt skaliert      */
    /* ------------------------------------------------------------------ */

    var SLP = 'slp/gebaeude';

    function mmtt(t) { return (t.monat < 10 ? '0' : '') + t.monat + '-' + (t.tag < 10 ? '0' : '') + t.tag; }
    /** Jahreszeit eines Kalendertags nach den Grenzen der Profildatei (Winter über den Jahreswechsel). */
    function jahreszeit(t, jz) {
        var md = mmtt(t);
        var w = jz && jz.winter || { von: '11-01', bis: '03-20' }, s = jz && jz.sommer || { von: '05-15', bis: '09-14' };
        if (md >= w.von || md <= w.bis) return 'winter';
        if (md >= s.von && md <= s.bis) return 'sommer';
        return 'uebergang';
    }

    /** Lastprofil eines neuen Gebäudes. opt: { tage, energieFaktor, getter }. */
    function gebaeude(v, opt) {
        opt = opt || {};
        var d = (opt.getter || standardGetter)(SLP);
        var el = new Float64Array(SLOTS);
        if (!d || !d.profile) return { el: el, hinweise: ['Gebäudeprofile (data/slp/gebaeude) nicht geladen.'], fehlt: true };
        var p = d.profile[v.gebaeudetyp];
        if (!p) return { el: el, hinweise: ['Kein Profil für Gebäudetyp „' + v.gebaeudetyp + '“.'], fehlt: true };
        var ziel = (v.verbrauch_modus === 'jahr' ? v.jahresverbrauch : (v.kennwert > 0 ? v.kennwert : p.kennwertKWhM2a) * v.bgf) * (opt.energieFaktor || 1);
        var sonder = {};
        (d.wieSonntag || []).forEach(function (x) { sonder[x] = true; });
        var tage = opt.tage, roh = 0, i = 0, zaehler = { winter: 0, uebergang: 0, sommer: 0 };
        for (var dd = 0; dd < tage.length; dd++) {
            var t = tage[dd], jz = jahreszeit(t, d.jahreszeiten);
            var typ = sonder[mmtt(t)] ? 'sonntag' : t.typ;
            var kurve = p.werte[jz][typ];
            zaehler[jz]++;
            for (var q = 0; q < SLOTS_TAG; q++, i++) { el[i] = kurve[q]; roh += kurve[q]; }
        }
        roh *= 0.25;
        var f = roh > 0 ? ziel / roh : 0;
        for (i = 0; i < SLOTS; i++) el[i] *= f;
        return {
            el: el, hinweise: [],
            summen: { jahresverbrauchKWh: ziel, kennwert: v.verbrauch_modus === 'jahr' ? null : (v.kennwert > 0 ? v.kennwert : p.kennwertKWhM2a), tageJeJahreszeit: zaehler, bdew: p.bdew },
            profil: { label: p.label, bdew: p.bdew, bdewHinweis: p.bdewHinweis, quelle: p.quelle, stand: p.stand, datei: d.quelle },
            zusatz: 'Profil ' + p.label + ' (≈ BDEW ' + p.bdew + ')'
        };
    }

    /* ------------------------------------------------------------------ */
    /* Sonstige Verbraucher (#58): konstante Last oder eigenes Profil      */
    /* ------------------------------------------------------------------ */

    /** Konstante Last an Betriebstagen von–bis (über Mitternacht bis zum Folgetag). */
    function konstanteLast(v, tage) {
        var el = new Float64Array(SLOTS), p = v.leistung_kw;
        if (v.ganzjaehrig) { el.fill(p); return el; }
        var a = Math.round(v.von * 4), b = Math.round(v.bis * 4);
        for (var d = 0; d < tage.length; d++) {
            if (!einsatztag(tage[d], v.tage)) continue;
            var start = d * SLOTS_TAG + a, ende = d * SLOTS_TAG + (b > a ? b : b + SLOTS_TAG);
            for (var i = start; i < ende && i < SLOTS; i++) el[i] = p;
        }
        return el;
    }

    function wochentagJan1(jahr) { return new Date(Date.UTC(jahr, 0, 1)).getUTCDay(); }
    /**
     * Profil eines anderen Jahres auf die Wochentage des Bezugsjahres ausrichten:
     * Verschiebung um höchstens ± 3 Tage, am Jahresrand zyklisch.
     */
    function wochentageAusrichten(werte, vonJahr, nachJahr) {
        var delta = ((wochentagJan1(nachJahr) - wochentagJan1(vonJahr)) % 7 + 7) % 7;
        if (delta > 3) delta -= 7;
        if (!delta) return { werte: werte, tage: 0 };
        var out = new Float64Array(SLOTS), off = delta * SLOTS_TAG;
        for (var i = 0; i < SLOTS; i++) out[i] = werte[((i + off) % SLOTS + SLOTS) % SLOTS];
        return { werte: out, tage: delta };
    }

    /** Lastprofil eines sonstigen Verbrauchers. opt: { tage, jahr, zeitreihen, energieFaktor }. */
    function sonstige(v, opt) {
        opt = opt || {};
        var f = opt.energieFaktor || 1, hinweise = [], el;
        if (v.art_sonstige === 'konstant') {
            el = konstanteLast(v, opt.tage);
            if (f !== 1) for (var i = 0; i < SLOTS; i++) el[i] *= f;
            return { el: el, hinweise: hinweise, zusatz: v.ganzjaehrig ? '' : fmtDe(statistik(el).energieKWh / Math.max(v.leistung_kw, 1e-9)) + ' Betriebsstunden' };
        }
        var z = opt.zeitreihen && opt.zeitreihen['profil:' + v.id];
        if (!v.profil) return { el: new Float64Array(SLOTS), hinweise: ['Noch kein Profil eingelesen.'], fehlt: true };
        if (!z || z.id !== v.profil.id || !z.werte || z.werte.length !== SLOTS) {
            return { el: new Float64Array(SLOTS), hinweise: ['Das Profil „' + v.profil.name + '“ ist in diesem Browser nicht vorhanden – bitte erneut einlesen.'], fehlt: true };
        }
        var a = opt.jahr && z.jahr && z.jahr !== opt.jahr ? wochentageAusrichten(z.werte, z.jahr, opt.jahr) : { werte: z.werte, tage: 0 };
        if (a.tage) hinweise.push('Profil aus ' + z.jahr + ' um ' + fmtDe(Math.abs(a.tage)) + (Math.abs(a.tage) === 1 ? ' Tag' : ' Tage') + ' verschoben, damit die Wochentage zum Bezugskalender ' + opt.jahr + ' passen.');
        el = Float64Array.from(a.werte);
        var e = statistik(el).energieKWh;
        var k = (v.skalieren ? (e > 0 ? v.jahresenergie / e : 0) : 1) * f;
        if (v.skalieren && !(e > 0)) hinweise.push('Das Profil enthält keine Energie – Skalierung nicht möglich.');
        if (k !== 1) for (var j = 0; j < SLOTS; j++) el[j] *= k;
        return { el: el, hinweise: hinweise, zusatz: 'Profil „' + v.profil.name + '“' + (v.skalieren ? ' × ' + fmtDe(k, 3) : '') };
    }

    /* ------------------------------------------------------------------ */
    /* Lastprofile der Verbraucher                                         */
    /* ------------------------------------------------------------------ */

    /**
     * Szenario-Faktoren (#62): Likely = Eingaben; Worst/Best skalieren Energie bzw. Fahrleistung,
     * verschieben die Außentemperatur und die Startjahre aller Verbraucher.
     */
    function szenarioFaktoren(state, sz) {
        if (sz !== 'worst' && sz !== 'best') return { energie: 1, tempK: 0, startVerschiebung: 0 };
        var v = root.PVCParams.getValues(state), p = 'sb_sz_' + sz + '_';
        var e = Number(v[p + 'energie']), t = Number(v[p + 'temp']), s = Number(v[p + 'start']);
        return { energie: isFinite(e) && e > 0 ? e / 100 : 1, tempK: isFinite(t) ? t : 0, startVerschiebung: isFinite(s) ? Math.round(s) : 0 };
    }

    /**
     * Modelle je Verbrauchertyp. Jedes liefert { el: Float64Array(35.040) kW je ¼ h, hinweise, … }.
     * ctx: { tage (Kalender des Bezugsjahres), temp0, temp, opt, basis, pvUeberschuss, zeitreihen, getter }
     */
    var MODELLE = {
        waermepumpe: function (v, ctx) {
            var r = waermepumpe(v, ctx.temp0, ctx.temp, ctx.opt);
            r.elStunden = r.el;
            r.el = stundenZuViertel(r.elStunden);
            return r;
        },
        emob: function (v, ctx) {
            return emobilitaet(v, { tage: ctx.tage, pvUeberschuss: ctx.pvUeberschuss, energieFaktor: ctx.opt.energieFaktor });
        },
        gebaeude: function (v, ctx) {
            return gebaeude(v, { tage: ctx.tage, energieFaktor: ctx.opt.energieFaktor });
        },
        sonstige: function (v, ctx) {
            return sonstige(v, { tage: ctx.tage, jahr: ctx.jahr, zeitreihen: ctx.zeitreihen, energieFaktor: ctx.opt.energieFaktor });
        }
    };

    /** Lastprofil eines Verbrauchers (mit Cache je Eingaben und Szenario). */
    function verbraucherProfil(v, ctx, cache) {
        var modell = MODELLE[v.typ];
        if (!modell) return { el: new Float64Array(SLOTS), hinweise: ['Modell für „' + v.typ + '“ fehlt.'], fehlt: true };
        var key = JSON.stringify([v, ctx.key]);
        if (cache && cache.used) cache.used[key] = true;
        if (cache && cache.vb && cache.vb[key]) return cache.vb[key];
        var r = modell(v, ctx);
        var st = statistik(r.el);
        r.energieKWh = st.energieKWh; r.peakKW = st.peakKW; r.peakIndex = st.peakIndex;
        if (cache && !r.fehlt) { cache.vb = cache.vb || {}; cache.vb[key] = r; }   // fehlende Zeitreihe: nach dem Laden neu rechnen
        return r;
    }

    /** Rechenkontext eines Szenarios: Kalender, Temperatur (mit Verschiebung), Preise. */
    function rechenKontext(state, context, basis, sz, faktoren, pv) {
        var v = root.PVCParams.getValues(state);
        var w0 = temperatur(0), wSz = temperatur((Number(v.sb_temp_verschiebung) || 0) + (faktoren ? faktoren.tempK : 0));
        var pvUe = pv && pv.ok && basis.werte ? ueberschuss(pv.viertel, basis.werte) : (context && context.pvUeberschuss || null);
        return {
            key: [basis.jahr, v.sb_feiertage, v.sb_temp_verschiebung, sz, faktoren ? faktoren.tempK : 0, faktoren ? faktoren.energie : 1, v.sb_strompreis_wp, v.sb_co2_preis, v.sb_co2_strom, v.sb_jahr_ende, pv && pv.ok ? pv.fingerabdruck + '/' + basis.quelle + '/' + basis.name : ''].join('|'),
            jahr: basis.jahr,
            tage: kalender(basis.jahr, v.sb_feiertage),
            temp0: w0.ok ? w0.werte : null, temp: wSz.ok ? wSz.werte : null, wetterOk: w0.ok,
            basis: basis, zeitreihen: context && context.zeitreihen || {},
            pvUeberschuss: pvUe,
            opt: { energieFaktor: faktoren ? faktoren.energie : 1, strompreis: v.sb_strompreis_wp, co2preis: v.sb_co2_preis, co2strom: v.sb_co2_strom, heute: 2026, jahrEnde: v.sb_jahr_ende }
        };
    }

    /** Profile aller Verbraucher eines Szenarios. */
    function alleProfile(state, context, basis, sz, pv) {
        var faktoren = szenarioFaktoren(state, sz);
        var ctx = rechenKontext(state, context, basis, sz, faktoren, pv);
        var cache = context && context.cache;
        var liste = (state.verbraucher || []).map(function (v) {
            if (v.typ === 'waermepumpe' && !ctx.wetterOk) return { v: v, r: { el: new Float64Array(SLOTS), hinweise: ['Ohne Temperaturdaten keine Wärmepumpe.'], energieKWh: 0, peakKW: 0, peakIndex: 0 } };
            return { v: v, r: verbraucherProfil(v, ctx, cache) };
        });
        return { faktoren: faktoren, ctx: ctx, liste: liste };
    }

    /* ------------------------------------------------------------------ */
    /* Überlagerung je Ausbaujahr, Ampel, Hebel (#59)                      */
    /* ------------------------------------------------------------------ */

    /** Lastgang eines Ausbaujahres: Basis + alle in diesem Jahr aktiven Verbraucher (kW je ¼ h). */
    function jahresreihe(basis, liste, jahr, verschiebung) {
        var V = root.SBVerbraucher;
        var werte = Float64Array.from(basis.werte), aktiv = [], rueck = 0, i;
        liste.forEach(function (x) {
            if (!V.aktivImJahr(x.v, jahr, verschiebung)) return;
            aktiv.push(x);
            var e = x.r.el;
            for (i = 0; i < SLOTS; i++) werte[i] += e[i];
        });
        // Entfällt Last (z. B. Elektro-Direktheizung), kann die Summe rechnerisch < 0 werden – Netzbezug ist nie negativ.
        for (i = 0; i < SLOTS; i++) if (werte[i] < 0) { rueck -= werte[i] * 0.25; werte[i] = 0; }
        return { jahr: jahr, werte: werte, aktiv: aktiv, gekapptKWh: rueck };
    }

    /** Eckwerte eines Ausbaujahres. */
    function jahresEckwerte(reihe, basis, ng, v) {
        var st = statistik(reihe.werte), p = st.peakIndex;
        var anteile = [{ id: 'basis', name: 'Basislast', energieKWh: basis.stat.energieKWh, spitzeKW: basis.werte[p] }];
        reihe.aktiv.forEach(function (x) {
            anteile.push({ id: x.v.id, name: x.v.name, typ: x.v.typ, energieKWh: x.r.energieKWh, spitzeKW: x.r.el[p] });
        });
        anteile.forEach(function (a) {
            a.anteilEnergie = st.energieKWh > 0 ? a.energieKWh / st.energieKWh : 0;
            a.anteilSpitze = st.peakKW > 0 ? a.spitzeKW / st.peakKW : 0;
        });
        return {
            jahr: reihe.jahr,
            aktivIds: reihe.aktiv.map(function (x) { return x.v.id; }),
            energieKWh: st.energieKWh, peakKW: st.peakKW, peakIndex: p, benutzungsdauerH: st.benutzungsdauerH,
            unter2500: st.benutzungsdauerH < 2500,
            netz: netzkosten(st.energieKWh, st.peakKW, v),
            ampel: ampel(st.peakKW, ng),
            auslastung: isFinite(ng.grenzeKW) && ng.grenzeKW > 0 ? st.peakKW / ng.grenzeKW : 0,
            viertelUeber: viertelUeber(reihe.werte, ng.grenzeKW),
            viertelGelb: isFinite(ng.grenzeKW) ? viertelUeber(reihe.werte, ng.grenzeKW * ng.gelbAnteil) : 0,
            gekapptKWh: reihe.gekapptKWh,
            anteile: anteile
        };
    }

    /**
     * Bezugsjahr im Szenario: Verschiebt ein Szenario die Startjahre aller Verbraucher, wandert das Bezugsjahr mit,
     * damit es denselben Ausbaustand beschreibt (sonst fiele z. B. im Best-Szenario der zuletzt startende Verbraucher heraus).
     */
    function bezugsjahrSzenario(v, verschiebung) {
        return Math.round(Number(v.sb_bezugsjahr) || Number(v.sb_jahr_start) || 2027) + Math.round(verschiebung || 0);
    }

    function jahresbereich(v) {
        var von = Math.round(Number(v.sb_jahr_start) || 2027), bis = Math.round(Number(v.sb_jahr_ende) || von);
        if (bis < von) bis = von;
        if (bis - von > 60) bis = von + 60;
        return { von: von, bis: bis };
    }

    /**
     * Auswertung des Ausbaupfads: Eckwerte je Jahr (gleicher Verbraucherbestand → einmal gerechnet),
     * erstes Jahr mit Überschreitung, späteste Anschlussanfrage, benötigte Anschlussleistung.
     * opt: { mitReihe: Jahr, dessen Lastgang mitgeliefert wird }
     */
    function ausbau(basis, liste, v, ng, verschiebung, opt) {
        opt = opt || {};
        var b = jahresbereich(v), memo = {}, jahre = [], reihen = {};
        function rechne(j) {
            var V = root.SBVerbraucher;
            var sig = liste.filter(function (x) { return V.aktivImJahr(x.v, j, verschiebung); }).map(function (x) { return x.v.id; }).join(',');
            var brauchtReihe = opt.mitReihe && opt.mitReihe.indexOf(j) >= 0;
            if (memo[sig] && !(brauchtReihe && !memo[sig].reihe)) return Object.assign({}, memo[sig].e, { jahr: j });
            var r = jahresreihe(basis, liste, j, verschiebung);
            var e = jahresEckwerte(r, basis, ng, v);
            memo[sig] = { e: e, reihe: brauchtReihe ? r.werte : null };
            return Object.assign({}, e, { jahr: j });
        }
        for (var j = b.von; j <= b.bis; j++) jahre.push(rechne(j));
        var bezugJahr = bezugsjahrSzenario(v, verschiebung);
        var bezug = rechne(bezugJahr);
        (opt.mitReihe || []).forEach(function (jr) {
            var V = root.SBVerbraucher;
            var sig = liste.filter(function (x) { return V.aktivImJahr(x.v, jr, verschiebung); }).map(function (x) { return x.v.id; }).join(',');
            if (!memo[sig] || !memo[sig].reihe) rechne(jr);
            reihen[jr] = memo[sig].reihe || jahresreihe(basis, liste, jr, verschiebung).werte;
        });
        var erstesRot = null, erstesGelb = null, max = jahre[0];
        jahre.forEach(function (x) {
            if (erstesRot === null && x.ampel === 'rot') erstesRot = x.jahr;
            if (erstesGelb === null && x.ampel !== 'gruen') erstesGelb = x.jahr;
            if (x.peakKW > max.peakKW) max = x;
        });
        var reserve = (Number(v.sb_reserve) || 0) / 100, vorlauf = Math.round(Number(v.sb_vorlauf) || 0);
        var benoetigt = Math.max(max.peakKW, bezug.peakKW) * (1 + reserve);
        return {
            von: b.von, bis: b.bis, jahre: jahre, bezug: bezug, reihen: reihen,
            erstesRot: erstesRot, erstesGelb: erstesGelb,
            spaetesteAnfrage: erstesRot === null ? null : erstesRot - vorlauf,
            vorlauf: vorlauf, reserve: reserve,
            maxPeakKW: max.peakKW, maxJahr: max.jahr,
            benoetigtKW: benoetigt,
            fehlendKW: isFinite(ng.grenzeKW) ? Math.max(0, benoetigt - ng.grenzeKW) : 0,
            netzgrenze: ng
        };
    }

    /** Kleinster Leistungsdeckel, mit dem höchstens 0,5 % der Ladeenergie offen bleiben (Bisektion). */
    function emobMindestDeckel(v, ctx, cache) {
        var key = JSON.stringify(['deckel', v, ctx.key]);
        if (cache && cache.vb && cache.vb[key]) { if (cache.used) cache.used[key] = true; return cache.vb[key].deckel; }
        var opt = { tage: ctx.tage, energieFaktor: ctx.opt.energieFaktor };
        opt.vorgaenge = emobVorgaenge(v, opt.tage, opt.energieFaktor);
        var frei = emobilitaet(Object.assign({}, v, { strategie: 'ungesteuert' }), opt);
        var hi = Math.max(1, Math.ceil(frei.summen.peakKW)), lo = 0;
        var grenze = Math.max(0.005, frei.summen.anteilUnerfuellt + 0.001);
        for (var n = 0; n < 7 && hi - lo > Math.max(1, hi * 0.02); n++) {
            var mitte = (lo + hi) / 2;
            var r = emobilitaet(Object.assign({}, v, { strategie: 'lastmanagement', lm_deckel_kw: mitte }), opt);
            if (r.summen.anteilUnerfuellt <= grenze) hi = mitte; else lo = mitte;
        }
        var deckel = Math.ceil(hi);
        if (cache) { cache.vb = cache.vb || {}; cache.vb[key] = { deckel: deckel }; if (cache.used) cache.used[key] = true; }
        return deckel;
    }

    /** Hebel: Varianten der Verbraucherliste mit Lastmanagement E-Mobilität bzw. bivalenter Wärmepumpe. */
    var HEBEL = [
        { key: 'emob_lm', label: 'Lastmanagement E-Mobilität',
            text: 'Ungesteuerte Ladeparks mit dem kleinsten Leistungsdeckel, bei dem die Fahrzeuge bis zur Abfahrt geladen sind.',
            passt: function (v) { return v.typ === 'emob' && v.strategie === 'ungesteuert'; },
            aendern: function (v, ctx, cache) { return Object.assign({}, v, { strategie: 'lastmanagement', lm_deckel_kw: emobMindestDeckel(v, ctx, cache) }); } },
        { key: 'wp_biv', label: 'Wärmepumpe bivalent-alternativ',
            text: 'Monovalente Wärmepumpen mit Bestandserzeuger: Unterhalb des Bivalenzpunkts übernimmt der Bestand die Wärme.',
            passt: function (v) { return v.typ === 'waermepumpe' && v.betriebsweise === 'monovalent' && v.bestand_typ !== 'keiner'; },
            aendern: function (v) { return Object.assign({}, v, { betriebsweise: 'alternativ' }); } }
    ];
    HEBEL.push({ key: 'beide', label: 'Beide Hebel', text: 'Lastmanagement E-Mobilität und bivalente Wärmepumpe zusammen.', kombi: ['emob_lm', 'wp_biv'] });

    function hebelVergleich(basis, liste, v, ng, verschiebung, ctx, cache, ohne) {
        var nachKey = {};
        HEBEL.forEach(function (h) { nachKey[h.key] = h; });
        return HEBEL.map(function (h) {
            var teile = h.kombi ? h.kombi.map(function (k) { return nachKey[k]; }) : [h];
            var betroffen = [];
            var neu = liste.map(function (x) {
                var vv = x.v, geaendert = false;
                teile.forEach(function (t) { if (t.passt(vv)) { vv = t.aendern(vv, ctx, cache); geaendert = true; } });
                if (!geaendert) return x;
                betroffen.push({ id: x.v.id, name: x.v.name, deckelKW: vv.typ === 'emob' ? vv.lm_deckel_kw : null, tBiv: vv.typ === 'waermepumpe' ? vv.t_biv : null });
                return { v: vv, r: verbraucherProfil(vv, ctx, cache) };
            });
            var out = { key: h.key, label: h.label, text: h.text, betroffen: betroffen, anwendbar: betroffen.length > 0 };
            if (!out.anwendbar) return out;
            var a = ausbau(basis, neu, v, ng, verschiebung);
            out.ausbau = a;
            out.bezugPeakKW = a.bezug.peakKW;
            out.einsparungBezugKW = ohne.bezug.peakKW - a.bezug.peakKW;
            out.maxPeakKW = a.maxPeakKW;
            out.einsparungMaxKW = ohne.maxPeakKW - a.maxPeakKW;
            out.erstesRot = a.erstesRot;
            out.gewinnJahre = ohne.erstesRot === null ? 0 : (a.erstesRot === null ? null : a.erstesRot - ohne.erstesRot);   // null = keine Überschreitung mehr im Zeitraum
            out.benoetigtKW = a.benoetigtKW;
            out.netzBezugEUR = a.bezug.netz ? a.bezug.netz.summeEUR : null;
            return out;
        });
    }

    /* ------------------------------------------------------------------ */
    /* Daten für die Diagramme (#60)                                       */
    /* ------------------------------------------------------------------ */

    /** Mittlerer Tagesgang (96 Werte) über eine Liste von Tagen. */
    function tagesmittel(werte, tage) {
        var out = new Float64Array(SLOTS_TAG);
        if (!tage.length) return out;
        tage.forEach(function (d) { for (var q = 0; q < SLOTS_TAG; q++) out[q] += werte[d * SLOTS_TAG + q]; });
        for (var q = 0; q < SLOTS_TAG; q++) out[q] /= tage.length;
        return out;
    }

    /** Typtage: kältester Tag, Tag der Höchstlast, Winter- und Sommerwerktag, Wochenende (Mittel). */
    function typtagAuswahl(tage, temp, peakIndex) {
        var out = [], d, i;
        var datum = function (t) { return (t.tag < 10 ? '0' : '') + t.tag + '.' + (t.monat < 10 ? '0' : '') + t.monat + '.'; };
        if (temp && temp.length === STUNDEN) {
            var kalt = 0, tMin = Infinity;
            for (d = 0; d < tage.length; d++) {
                var s = 0;
                for (i = 0; i < 24; i++) s += temp[d * 24 + i];
                if (s / 24 < tMin) { tMin = s / 24; kalt = d; }
            }
            out.push({ key: 'kalt', label: 'Kältester Tag', info: datum(tage[kalt]) + ', Tagesmittel ' + fmtDe(tMin, 1) + ' °C', tage: [kalt] });
        }
        var pd = Math.floor(peakIndex / SLOTS_TAG);
        out.push({ key: 'spitze', label: 'Tag der Jahreshöchstleistung', info: datum(tage[pd]), tage: [pd] });
        var wahl = function (f) { var l = []; tage.forEach(function (t, k) { if (f(t)) l.push(k); }); return l; };
        var winter = wahl(function (t) { return t.typ === 'werktag' && (t.monat === 12 || t.monat <= 2); });
        var sommer = wahl(function (t) { return t.typ === 'werktag' && t.monat >= 6 && t.monat <= 8; });
        var we = wahl(function (t) { return t.wochentag === 0 || t.wochentag === 6; });
        out.push({ key: 'winter', label: 'Winterwerktag', info: 'Mittel aus ' + winter.length + ' Werktagen Dez–Feb', tage: winter });
        out.push({ key: 'sommer', label: 'Sommerwerktag', info: 'Mittel aus ' + sommer.length + ' Werktagen Jun–Aug', tage: sommer });
        out.push({ key: 'wochenende', label: 'Wochenende', info: 'Mittel aus ' + we.length + ' Samstagen und Sonntagen', tage: we });
        return out;
    }

    /** Absteigend sortierte Dauerlinie, ausgedünnt auf Punkte { h, kW } (erster und letzter Wert exakt). */
    function dauerlinie(werte, schritt) {
        var s = Float64Array.from(werte).sort().reverse(), out = [];
        schritt = schritt || 24;
        for (var i = 0; i < s.length; i += schritt) out.push({ h: i / 4, kW: s[i] });
        out.push({ h: s.length / 4, kW: s[s.length - 1] });
        return out;
    }

    /** Alles, was die Diagramme für ein Ausbaujahr brauchen (aus dem Ergebnis von computeAll). */
    function diagrammDaten(r, jahr) {
        var V = root.SBVerbraucher, liste = r.profile.liste, ctx = r.profile.ctx;
        var versch = r.profile.faktoren.startVerschiebung || 0;
        var reihe = r.ausbau.reihen[jahr] || jahresreihe(r.basis, liste, jahr, versch).werte;
        var st = statistik(reihe);
        var komp = [{ id: 'basis', name: 'Basislast', typ: 'basis', index: -1, werte: r.basis.werte }];
        liste.forEach(function (x, k) {
            if (V.aktivImJahr(x.v, jahr, versch)) komp.push({ id: x.v.id, name: x.v.name, typ: x.v.typ, index: k, werte: x.r.el });
        });
        var typtage = typtagAuswahl(ctx.tage, ctx.temp, st.peakIndex).map(function (t) {
            return Object.assign({}, t, {
                serien: komp.map(function (k) { return { id: k.id, name: k.name, index: k.index, werte: tagesmittel(k.werte, t.tage) }; }),
                summe: tagesmittel(reihe, t.tage)
            });
        });
        return { jahr: jahr, reihe: reihe, stat: st, komponenten: komp, typtage: typtage,
            dauer: { vorher: dauerlinie(r.basis.werte), nachher: dauerlinie(reihe) }, netzgrenze: r.netzgrenze, temp: ctx.temp };
    }

    /* ------------------------------------------------------------------ */
    /* PV aus dem PV-Campus, Übergabe (#61)                                */
    /* ------------------------------------------------------------------ */

    /**
     * PV-Erzeugung der Teilanlagen des PV-Campus (Zustand aus valeri_pvc_inputs, nur gelesen), Betriebsjahr 1,
     * als Viertelstundenwerte (kW). Ohne Teilanlagen: { ok: false }.
     */
    function pvProfil(pvcZustand, getter) {
        var PV = root.PVCPV;
        if (!PV || !pvcZustand || !Array.isArray(pvcZustand.anlagen)) return { ok: false, grund: 'Kein PV-Campus-Zustand in diesem Browser.' };
        var anlagen = pvcZustand.anlagen.filter(function (a) { return a && typeof a === 'object'; }).map(PV.normalizeAnlage).filter(function (a) { return a.aktiv && a.kWp > 0; });
        if (!anlagen.length) return { ok: false, grund: 'Im PV-Campus ist keine aktive PV-Teilanlage angelegt.' };
        var sf = root.PVCParams.getValue({ values: pvcZustand.values || {}, overrides: pvcZustand.overrides || {}, sources: {} }, 'erz_standortfaktor');
        var erz = PV.erzeugung(anlagen, { standortfaktor: Number(sf) || 1, getter: getter });
        return {
            ok: true, viertel: stundenZuViertel(erz.stunden), ertragKWh: erz.ertragKWh, kWp: erz.kWp, spitzeKW: erz.spitzeKW,
            anzahl: anlagen.length, quelle: PV.quelltext(erz), fingerabdruck: PV.fingerabdruck(anlagen, Number(sf) || 1)
        };
    }

    /** Überschuss der PV über einer Last (kW je ¼ h). */
    function ueberschuss(pv, last) {
        var out = new Float64Array(SLOTS);
        for (var i = 0; i < SLOTS; i++) out[i] = Math.max(0, pv[i] - last[i]);
        return out;
    }

    /** Bilanz Last × PV je ¼ h: Eigenverbrauch, Überschuss, Netzbezug, Höchstleistung des Netzbezugs. */
    function pvBilanz(last, pv) {
        var ev = 0, ue = 0, nb = 0, peak = 0, peakIdx = 0, eL = 0, eP = 0;
        for (var i = 0; i < SLOTS; i++) {
            var l = last[i], p = pv[i], e = Math.min(l, p), n = l - e;
            ev += e; ue += p - e; nb += n; eL += l; eP += p;
            if (n > peak) { peak = n; peakIdx = i; }
        }
        ev *= 0.25; ue *= 0.25; nb *= 0.25; eL *= 0.25; eP *= 0.25;
        return { lastKWh: eL, pvKWh: eP, eigenverbrauchKWh: ev, ueberschussKWh: ue, netzbezugKWh: nb,
            evQuote: eP > 0 ? ev / eP : 0, autarkie: eL > 0 ? ev / eL : 0, netzPeakKW: peak, netzPeakIndex: peakIdx };
    }

    /** Hängt ein Verbraucher im Jahr vom PV-Profil ab (PV-geführtes Laden)? */
    function pvAbhaengig(liste, jahr, verschiebung) {
        return liste.some(function (x) { return x.v.typ === 'emob' && x.v.strategie === 'pv' && root.SBVerbraucher.aktivImJahr(x.v, jahr, verschiebung); });
    }

    var SZ_LABEL = { likely: 'Likely', worst: 'Worst', best: 'Best' };
    var SZENARIEN = ['likely', 'worst', 'best'];

    /**
     * Lastgang zur Übergabe an den PV-Campus: Bezugsjahr im gewählten Szenario, ohne PV.
     * jahr = Kalenderjahr der Zeitbasis (Basislastgang), meta = Herkunft für UI und Report des PV-Campus.
     */
    function uebergabeDaten(state, out) {
        var a = out.ausbau, j = a.bezug.jahr, versch = out.profile.faktoren.startVerschiebung || 0;
        var reihe = a.reihen[j];
        var aktiv = out.profile.liste.filter(function (x) { return root.SBVerbraucher.aktivImJahr(x.v, j, versch); });
        var abh = pvAbhaengig(out.profile.liste, j, versch);
        var meta = {
            quelle: 'Zukünftiger Strombedarf', bezugsjahr: j, szenario: out.szenario, szenarioLabel: SZ_LABEL[out.szenario] || out.szenario,
            basisLabel: out.basis.label + (out.basis.name ? ' „' + out.basis.name + '“' : ''), basisJahr: out.basis.jahr,
            verbraucher: aktiv.map(function (x) { return { id: x.v.id, name: x.v.name, typ: x.v.typ, startjahr: x.v.startjahr }; }),
            energieKWh: a.bezug.energieKWh, peakKW: a.bezug.peakKW, peakIndex: a.bezug.peakIndex,
            pvAbhaengig: abh, pvFingerabdruck: abh && out.pv && out.pv.ok ? out.pv.fingerabdruck : null
        };
        meta.signatur = [j, out.szenario, Math.round(meta.energieKWh), Math.round(meta.peakKW * 10), out.basis.jahr, meta.pvFingerabdruck || ''].join('|');
        return { jahr: out.basis.jahr, werte: reihe, meta: meta };
    }

    /** CSV des Lastgangs (¼ h, kW, MEZ ohne Sommerzeit, Intervallbeginn) – liest der Lastgang-Import (#6) wieder ein. */
    function lastgangCSV(jahr, werte, meta) {
        var L = root.PVCLastgang, p = function (x) { return (x < 10 ? '0' : '') + x; };
        var zeilen = [];
        if (meta) zeilen.push('Zukünftiger Strombedarf – Bezugsjahr ' + meta.bezugsjahr + ', Szenario ' + (meta.szenarioLabel || meta.szenario) + '; Zeitbasis ' + jahr + ', MEZ ohne Sommerzeit, Intervallbeginn', '');
        zeilen.push('Datum;Uhrzeit von;Leistung [kW]');
        for (var i = 0; i < werte.length; i++) {
            var d = L.slotDatum(jahr, i);
            zeilen.push(p(d.getUTCDate()) + '.' + p(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear() + ';' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ';' + werte[i].toFixed(3).replace('.', ','));
        }
        return zeilen.join('\r\n') + '\r\n';
    }

    /* ------------------------------------------------------------------ */
    /* Gesamtrechnung                                                      */
    /* ------------------------------------------------------------------ */

    /** Kurzfassung eines Szenarios für den Vergleich. */
    function szenarioKurz(sz, faktoren, a) {
        var b = a.bezug;
        return {
            szenario: sz, label: SZ_LABEL[sz], faktoren: faktoren,
            erstesRot: a.erstesRot, erstesGelb: a.erstesGelb, spaetesteAnfrage: a.spaetesteAnfrage,
            maxPeakKW: a.maxPeakKW, maxJahr: a.maxJahr, benoetigtKW: a.benoetigtKW, fehlendKW: a.fehlendKW,
            bezug: { jahr: b.jahr, energieKWh: b.energieKWh, peakKW: b.peakKW, benutzungsdauerH: b.benutzungsdauerH, ampel: b.ampel,
                netzKostenEUR: b.netz ? b.netz.summeEUR : null, viertelUeber: b.viertelUeber }
        };
    }

    /** Likely, Worst und Best nebeneinander (#62); das gewählte Szenario wird nicht doppelt gerechnet. */
    function szenarioVergleich(state, context, basis, v, out) {
        return SZENARIEN.map(function (sz) {
            if (sz === out.szenario) return szenarioKurz(sz, out.profile.faktoren, out.ausbau);
            var pr = alleProfile(state, context, basis, sz, out.pv);
            var a = ausbau(basis, pr.liste, v, out.netzgrenze, pr.faktoren.startVerschiebung || 0, {});
            return szenarioKurz(sz, pr.faktoren, a);
        });
    }

    function computeAll(state, context) {
        var P = root.PVCParams, v = P.getValues(state);
        var out = { ok: false, hinweise: [] };
        var cache = context && context.cache;
        if (cache) cache.used = {};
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
        out.szenario = state.ui && state.ui.szenario || 'likely';
        out.pv = pvProfil(context && context.pvc && context.pvc.zustand);
        out.profile = alleProfile(state, context, basis, out.szenario, out.pv);
        out.profile.liste.forEach(function (x) {
            (x.r.hinweise || []).forEach(function (h) { out.hinweise.push(x.v.name + ': ' + h); });
        });
        var versch = out.profile.faktoren.startVerschiebung || 0;
        var jahrWahl = state.ui && state.ui.jahr ? Number(state.ui.jahr) : null;
        var bezugJahr = bezugsjahrSzenario(v, versch);
        if (versch) out.hinweise.push('Das Szenario verschiebt alle Startjahre um ' + (versch > 0 ? '+' : '−') + Math.abs(versch) + (Math.abs(versch) === 1 ? ' Jahr' : ' Jahre') +
            ' – das Bezugsjahr wandert mit (' + bezugJahr + ' statt ' + (bezugJahr - versch) + '), damit derselbe Ausbaustand übergeben wird.');
        out.ausbau = ausbau(basis, out.profile.liste, v, out.netzgrenze, versch, { mitReihe: [bezugJahr].concat(jahrWahl && jahrWahl !== bezugJahr ? [jahrWahl] : []) });
        out.hebel = hebelVergleich(basis, out.profile.liste, v, out.netzgrenze, versch, out.profile.ctx, cache, out.ausbau);
        out.uebergabe = uebergabeDaten(state, out);
        out.szenarien = szenarioVergleich(state, context, basis, v, out);
        if (out.pv.ok && v.sb_pv_ueberlagern) out.pvBilanz = { basis: pvBilanz(basis.werte, out.pv.viertel), bezug: pvBilanz(out.ausbau.reihen[out.ausbau.bezug.jahr], out.pv.viertel) };
        if (out.ausbau.jahre.some(function (x) { return x.gekapptKWh > 1; })) out.hinweise.push('In einzelnen Viertelstunden ist die Summe rechnerisch negativ (wegfallende Last) – dort mit 0 kW Netzbezug gerechnet.');
        if (cache && cache.used && cache.vb) {      // Cache auf die in dieser Rechnung genutzten Profile begrenzen
            Object.keys(cache.vb).forEach(function (k) { if (!cache.used[k]) delete cache.vb[k]; });
        }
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
        WW_GANG: WW_GANG,
        vorlauf: vorlauf,
        cop: cop,
        wpLeistung: wpLeistung,
        waermepumpe: waermepumpe,
        BESTAND: BESTAND,
        BESTAND_QUELLE: BESTAND_QUELLE,
        bestandDaten: bestandDaten,
        waermebedarf: waermebedarf,
        verteilen: verteilen,
        temperatur: temperatur,
        heizgradstunden: heizgradstunden,
        netzgrenze: netzgrenze,
        ampel: ampel,
        netzkosten: netzkosten,
        viertelUeber: viertelUeber,
        mulberry32: mulberry32,
        ladevorgaenge: ladevorgaenge,
        emobVorgaenge: emobVorgaenge,
        emobilitaet: emobilitaet,
        jahreszeit: jahreszeit,
        gebaeude: gebaeude,
        konstanteLast: konstanteLast,
        wochentageAusrichten: wochentageAusrichten,
        sonstige: sonstige,
        jahresreihe: jahresreihe,
        jahresEckwerte: jahresEckwerte,
        ausbau: ausbau,
        bezugsjahrSzenario: bezugsjahrSzenario,
        emobMindestDeckel: emobMindestDeckel,
        HEBEL: HEBEL,
        hebelVergleich: hebelVergleich,
        tagesmittel: tagesmittel,
        typtagAuswahl: typtagAuswahl,
        dauerlinie: dauerlinie,
        diagrammDaten: diagrammDaten,
        pvProfil: pvProfil,
        ueberschuss: ueberschuss,
        pvBilanz: pvBilanz,
        pvAbhaengig: pvAbhaengig,
        uebergabeDaten: uebergabeDaten,
        lastgangCSV: lastgangCSV,
        szenarioFaktoren: szenarioFaktoren,
        szenarioVergleich: szenarioVergleich,
        SZENARIEN: SZENARIEN,
        MODELLE: MODELLE,
        verbraucherProfil: verbraucherProfil,
        rechenKontext: rechenKontext,
        alleProfile: alleProfile,
        computeAll: computeAll
    };

    root.SBMath = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
