/*
 * pv_campus_speicher.js – Batteriespeicher des PV-Campus Analysators (#14–#17, #23)
 *
 * Zeitschrittsimulation über ein Jahr (¼ h mit Lastgang, sonst 1 h) mit
 * Ladezustand je Schritt. Mehrere Strategien sind kombinierbar, mit fester
 * Priorität:  Reserve → Peak Shaving → Eigenverbrauch.
 *
 *   Reserve        – Mindest-Ladezustand zu einer Uhrzeit (#16)
 *   Peak Shaving   – Netzbezug über einer Leistungsgrenze kappen (#17)
 *   Eigenverbrauch – PV-Überschuss laden, bei Netzbezug entladen (#15)
 *
 * Wirkungsgrad: Rundlauf-Wirkungsgrad η, je Richtung √η. Ladezustand E in kWh
 * (Energieinhalt), Grenzen E_min = SoC_min·K, E_max = SoC_max·K.
 *
 * DOM-frei, im Browser global `PVCSpeicher`, in Node per `require`.
 */
(function (root) {
    'use strict';
    var P = root.PVCParams;
    var STAND = '2026-12-05';
    var ANNAHME_SPEICHER = 'Annahme: typische Nettopreise Lithium-Gewerbespeicher (LFP) 2026, 0,2–2 MWh; durch Angebot ersetzen';

    /* ------------------------------------------------------------------ */
    /* Parameter (Tab 4)                                                    */
    /* ------------------------------------------------------------------ */

    function aktiv(s) { return !!P.getValue(s, 'sp_aktiv'); }

    if (P && P.register) {
        P.registerGroups({
            'sp.grund': { label: 'Speicher – Auslegung', tab: 'tab-speicher' },
            'sp.technik': { label: 'Speicher – Technik und Alterung', tab: 'tab-speicher' },
            'sp.kosten': { label: 'Speicher – Kosten', tab: 'tab-speicher' },
            'sp.strategie': { label: 'Speicher – Strategien', tab: 'tab-speicher' }
        });
        P.register([
            {
                id: 'sp_aktiv', group: 'sp.grund', label: 'Batteriespeicher', type: 'bool', category: 'stellschraube', default: false, wide: true,
                checkLabel: 'Batteriespeicher in der Simulation berücksichtigen', source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Schaltet den Speicher in der Energiebilanz ein. Ohne Speicher bleiben alle Ergebnisse wie in Tab 3.'
            },
            {
                id: 'sp_kapazitaet', group: 'sp.grund', label: 'Nutzbare Kapazität (neu)', unit: 'kWh', type: 'number', step: 10, min: 1, max: 100000,
                category: 'stellschraube', default: 500, relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Nennkapazität des Speichers bei Inbetriebnahme. Davon nutzbar ist der Bereich zwischen minimalem und maximalem Ladezustand.'
            },
            {
                id: 'sp_ladeleistung', group: 'sp.grund', label: 'Ladeleistung', unit: 'kW', type: 'number', step: 10, min: 1, max: 100000,
                category: 'stellschraube', default: 250, relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Höchste Ladeleistung (AC-seitig, am Netzverknüpfungspunkt).'
            },
            {
                id: 'sp_entladeleistung', group: 'sp.grund', label: 'Entladeleistung', unit: 'kW', type: 'number', step: 10, min: 1, max: 100000,
                category: 'stellschraube', default: 250, relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Höchste Entladeleistung (AC-seitig). Für Peak Shaving maßgeblich.'
            },
            {
                id: 'sp_wirkungsgrad', group: 'sp.technik', label: 'Rundlauf-Wirkungsgrad', unit: '%', type: 'number', step: 0.5, min: 50, max: 100,
                category: 'annahme', default: 90, relevant: aktiv, source: 'Annahme: AC-AC-Wirkungsgrad LFP-Systeme inkl. Wechselrichter', asOf: STAND,
                help: 'Verhältnis entladene zu geladener Energie über einen vollen Zyklus. Je Richtung wird die Wurzel angesetzt.'
            },
            {
                id: 'sp_soc_min', group: 'sp.technik', label: 'Minimaler Ladezustand', unit: '%', type: 'number', step: 1, min: 0, max: 50,
                category: 'annahme', default: 5, relevant: aktiv, source: 'Annahme: Herstellergrenze', asOf: STAND,
                help: 'Unter diesen Ladezustand wird der Speicher nie entladen.'
            },
            {
                id: 'sp_soc_max', group: 'sp.technik', label: 'Maximaler Ladezustand', unit: '%', type: 'number', step: 1, min: 50, max: 100,
                category: 'annahme', default: 95, relevant: aktiv, source: 'Annahme: Herstellergrenze', asOf: STAND,
                help: 'Über diesen Ladezustand wird der Speicher nie geladen.'
            },
            {
                id: 'sp_alterung_kal', group: 'sp.technik', label: 'Kalendarische Alterung', unit: '%/a', type: 'number', step: 0.1, min: 0, max: 10,
                category: 'annahme', default: 1.0, relevant: aktiv, source: 'Annahme: Kapazitätsverlust LFP durch Lagerung', asOf: STAND,
                help: 'Kapazitätsverlust je Betriebsjahr unabhängig von der Nutzung.'
            },
            {
                id: 'sp_alterung_zyk', group: 'sp.technik', label: 'Zyklische Alterung', unit: '% je 100 Vollzyklen', type: 'number', step: 0.05, min: 0, max: 5,
                category: 'annahme', default: 0.35, relevant: aktiv, source: 'Annahme: LFP, rund 6.000 Vollzyklen bis 80 % Restkapazität', asOf: STAND,
                help: 'Kapazitätsverlust je 100 äquivalente Vollzyklen.'
            },
            {
                id: 'sp_lebensdauer', group: 'sp.technik', label: 'Lebensdauer bis Ersatz', unit: 'a', type: 'number', step: 1, min: 1, max: 40,
                category: 'annahme', default: 15, relevant: aktiv, source: 'Annahme: übliche Garantie-/Nutzungsdauer Gewerbespeicher', asOf: STAND,
                help: 'Nach dieser Zeit wird der Speicher ersetzt (Ersatzinvestition); die Kapazität ist danach wieder neu.'
            },
            {
                id: 'sp_invest_kwh', group: 'sp.kosten', label: 'Investition je kWh', unit: '€/kWh', type: 'number', step: 10, min: 0, max: 5000,
                category: 'stellschraube', default: 400, relevant: aktiv, source: ANNAHME_SPEICHER, asOf: STAND,
                help: 'Kapazitätsabhängiger Anteil der Investition (Batteriemodule, Gehäuse), netto.'
            },
            {
                id: 'sp_invest_kw', group: 'sp.kosten', label: 'Investition je kW', unit: '€/kW', type: 'number', step: 10, min: 0, max: 5000,
                category: 'stellschraube', default: 150, relevant: aktiv, source: ANNAHME_SPEICHER, asOf: STAND,
                help: 'Leistungsabhängiger Anteil (Wechselrichter, Netzanschluss, Schutztechnik), bezogen auf die größere von Lade- und Entladeleistung.'
            },
            {
                id: 'sp_betrieb', group: 'sp.kosten', label: 'Betriebskosten', unit: '% der Investition je Jahr', type: 'number', step: 0.1, min: 0, max: 10,
                category: 'annahme', default: 1.5, relevant: aktiv, source: 'Annahme: Wartung, Versicherung, Überwachung', asOf: STAND,
                help: 'Jährliche Betriebskosten in Prozent der Erstinvestition.'
            },
            {
                id: 'sp_ersatz', group: 'sp.kosten', label: 'Ersatzinvestition', unit: '% der Erstinvestition', type: 'number', step: 5, min: 0, max: 150,
                category: 'annahme', default: 60, relevant: aktiv, source: 'Annahme: Kostendegression bis zum Ersatzzeitpunkt', asOf: STAND,
                help: 'Kosten des Ersatzes nach Ablauf der Lebensdauer in Prozent der heutigen Investition (real).'
            },
            {
                id: 'sp_strat_reserve', group: 'sp.strategie', label: 'Reserve / Backup', type: 'bool', category: 'stellschraube', default: false,
                checkLabel: '1. Reserve: Mindest-Ladezustand zu einer Uhrzeit', relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND, wide: true,
                help: 'Höchste Priorität. Der Speicher hält zur Zieluhrzeit einen Mindest-Ladezustand vor (#16).'
            },
            {
                id: 'sp_strat_peak', group: 'sp.strategie', label: 'Peak Shaving', type: 'bool', category: 'stellschraube', default: false,
                checkLabel: '2. Peak Shaving: Netzbezug über einer Grenze kappen', relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND, wide: true,
                help: 'Zweite Priorität. Der Speicher entlädt, sobald der Netzbezug die Leistungsgrenze überschreiten würde (#17).'
            },
            {
                id: 'sp_strat_ev', group: 'sp.strategie', label: 'Eigenverbrauch', type: 'bool', category: 'stellschraube', default: true,
                checkLabel: '3. Eigenverbrauch: PV-Überschuss laden, bei Netzbezug entladen', relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND, wide: true,
                help: 'Dritte Priorität. Nutzt nur den Energieinhalt, den Reserve und Peak Shaving nicht beanspruchen (#15).'
            },
            {
                id: 'sp_ev_prognose', group: 'sp.strategie', label: 'Prognosebasiertes Laden', type: 'bool', category: 'stellschraube', default: false,
                checkLabel: 'Mittagsspitze laden statt morgens voll werden (ideale Tagesprognose)', wide: true,
                relevant: function (s) { return aktiv(s) && !!P.getValue(s, 'sp_strat_ev'); }, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Der Speicher lädt nur den Teil des PV-Überschusses oberhalb einer Tagesschwelle, sodass er erst zur Mittagsspitze voll wird. Das verringert die Abregelung bei einer Einspeisegrenze. Gerechnet mit idealer Prognose (Tagesverlauf von PV und Last bekannt) – reale Prognosen erreichen etwas weniger. Lohnt sich nur, wenn sonst abgeregelt würde; ohne Abregelung kann der Eigenverbrauch leicht sinken, weil der Speicher später voll wird.'
            }
        ]);
    }

    /* ------------------------------------------------------------------ */
    /* Konfiguration aus den Parametern                                     */
    /* ------------------------------------------------------------------ */

    /** Investition, Betrieb und Ersatz des Speichers (netto, €). */
    function kosten(v) {
        var inv = v.sp_kapazitaet * v.sp_invest_kwh + Math.max(v.sp_ladeleistung, v.sp_entladeleistung) * v.sp_invest_kw;
        return { investEUR: inv, betriebEURa: inv * v.sp_betrieb / 100, ersatzEUR: inv * v.sp_ersatz / 100, lebensdauerA: v.sp_lebensdauer };
    }

    /**
     * Simulationskonfiguration aus den Parameterwerten. Strategien, deren
     * Detailparameter (Reserve, Peak) noch fehlen, sind ausgeschaltet.
     * @param {object} v   P.getValues(state)
     * @param {object} [o] { kapazitaetKWh (z. B. gealtert) }
     */
    function konfiguration(v, o) {
        o = o || {};
        var K = o.kapazitaetKWh !== undefined ? o.kapazitaetKWh : Number(v.sp_kapazitaet);
        var cfg = {
            K: K, Pl: Number(v.sp_ladeleistung), Pe: Number(v.sp_entladeleistung),
            eta: Number(v.sp_wirkungsgrad) / 100,
            socMin: Number(v.sp_soc_min) / 100, socMax: Number(v.sp_soc_max) / 100,
            ev: v.sp_strat_ev ? { prognose: !!v.sp_ev_prognose } : null,
            reserve: null,
            peak: null
        };
        root.PVCSpeicher.konfigurationErweitern.forEach(function (fn) { fn(cfg, v, o); });
        return cfg;
    }

    /* ------------------------------------------------------------------ */
    /* Zeitschrittsimulation                                                */
    /* ------------------------------------------------------------------ */

    /**
     * Ein Jahr mit Speicher. Je Schritt in dieser Reihenfolge:
     *   1. PV deckt die Last direkt (Eigenverbrauch direkt).
     *   2. Peak Shaving entlädt bis zur Untergrenze von Reserve/Herstellergrenze.
     *   3. Eigenverbrauch entlädt bis zur Untergrenze von Reserve und Peak-Vorhalt.
     *   4. PV-Überschuss lädt (Eigenverbrauch; bei Prognose verzögert).
     *   5. Netzladung für Reserve bzw. Peak-Vorhalt, falls erlaubt.
     *   6. Rest des Überschusses wird bis zur Einspeisegrenze eingespeist, darüber abgeregelt.
     * Der Ladezustand zu Jahresbeginn wird so gewählt, dass er dem am Jahresende
     * entspricht (zweiter Durchlauf mit dem Endwert).
     *
     * @param {object} d   { last: kW je Schritt, schrittH, pv: kW je Stunde (8.760), grenzeKW, tage? }
     * @param {object} cfg konfiguration(…)
     * @param {object} [opt] { reihen: true → Zeitreihen; startE: Anfangsladezustand kWh }
     */
    function simuliere(d, cfg, opt) {
        opt = opt || {};
        var startE = opt.startE;
        if (startE === undefined) {
            var vor = lauf(d, cfg, { startE: cfg.K * (cfg.socMin + cfg.socMax) / 2 });
            startE = vor.endeE;
        }
        return lauf(d, cfg, { startE: startE, reihen: opt.reihen });
    }

    function lauf(d, cfg, opt) {
        var last = d.last, dt = d.schrittH, pv = d.pv;
        var n = last.length, spH = Math.round(1 / dt), spD = Math.round(24 / dt);
        var grenze = d.grenzeKW >= 0 ? d.grenzeKW : Infinity;
        var K = Math.max(0, cfg.K);
        var Emin = cfg.socMin * K, Emax = cfg.socMax * K;
        var ec = Math.sqrt(cfg.eta), ed = Math.sqrt(cfg.eta);
        var E = Math.min(Emax, Math.max(Emin, opt.startE));
        var startE = E;
        var hooks = root.PVCSpeicher.strategien;
        var ctx = { cfg: cfg, d: d, dt: dt, spD: spD, spH: spH, Emin: Emin, Emax: Emax, ec: ec, ed: ed, K: K };
        hooks.forEach(function (h) { if (h.start) h.start(ctx); });

        var monatJeStunde = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
        var monate = [];
        for (var m = 0; m < 12; m++) monate.push({ verbrauch: 0, erzeugung: 0, eigenverbrauch: 0, einspeisung: 0, abregelung: 0, netzbezug: 0, ladung: 0, entladung: 0 });
        var s = { V: 0, G: 0, EVd: 0, ein: 0, ab: 0, B: 0, ladPV: 0, ladNetz: 0, entPeak: 0, entEV: 0, verl: 0, socSum: 0 };
        var maxL = 0, maxLi = 0, maxB = 0, maxBi = 0, maxEin = 0;
        var R = opt.reihen ? { netzbezug: new Float64Array(n), einspeisung: new Float64Array(n), soc: new Float32Array(n), entladung: new Float32Array(n), ladung: new Float32Array(n) } : null;

        for (var i = 0; i < n; i++) {
            var h = Math.floor(i / spH);
            ctx.i = i; ctx.h = h; ctx.tag = Math.floor(i / spD); ctx.k = i % spD;
            var L = last[i] > 0 ? last[i] : 0;
            var G = h < pv.length ? pv[h] : 0;
            var ev = L < G ? L : G;
            var D = L - ev, U = G - ev;
            ctx.D = D; ctx.U = U; ctx.E = E;

            // Untergrenzen (am Ende des Schritts einzuhalten)
            var floorReserve = Emin, floorPeakVorhalt = Emin;
            hooks.forEach(function (hk) {
                if (hk.untergrenze) {
                    var f = hk.untergrenze(ctx);
                    if (f && f.reserve !== undefined) floorReserve = Math.max(floorReserve, f.reserve);
                    if (f && f.peak !== undefined) floorPeakVorhalt = Math.max(floorPeakVorhalt, f.peak);
                }
            });
            floorReserve = Math.min(floorReserve, Emax);
            var floorEV = Math.min(Emax, Math.max(floorReserve, floorPeakVorhalt));

            var entMax = cfg.Pe, ladMax = cfg.Pl;
            var dis = 0, disPeak = 0, disEV = 0;
            // 2. Peak Shaving
            if (cfg.peak && D > cfg.peak.zielKW) {
                disPeak = Math.min(D - cfg.peak.zielKW, entMax, Math.max(0, (E - floorReserve) * ed / dt));
                D -= disPeak; E -= disPeak * dt / ed; entMax -= disPeak; dis += disPeak;
            }
            // 3. Eigenverbrauch
            if (cfg.ev && D > 0) {
                disEV = Math.min(D, entMax, Math.max(0, (E - floorEV) * ed / dt));
                D -= disEV; E -= disEV * dt / ed; dis += disEV;
            }
            // 4. Laden aus PV-Überschuss
            var ladPV = 0;
            if (U > 0 && dis === 0) {
                var wunsch = U;
                if (cfg.ev && cfg.ev.prognose && ctx.prognoseSchwelle !== undefined) {
                    // verzögertes Laden: nur den Teil oberhalb der Tagesschwelle, mindestens den Bedarf der Untergrenzen
                    var bedarf = Math.max(0, floorEV - E) / ec / dt;
                    wunsch = Math.max(Math.min(U, bedarf), U - ctx.prognoseSchwelle);
                }
                if (!cfg.ev) {
                    // ohne Eigenverbrauchsstrategie nur so weit laden, wie Reserve/Peak-Vorhalt es brauchen
                    wunsch = Math.min(U, Math.max(0, floorEV - E) / ec / dt);
                }
                ladPV = Math.max(0, Math.min(wunsch, ladMax, (Emax - E) / ec / dt));
                E += ladPV * dt * ec; U -= ladPV; ladMax -= ladPV;
            }
            // 5. Netzladung (Reserve / Peak-Vorhalt)
            var ladNetz = 0;
            if (dis === 0) {
                hooks.forEach(function (hk) {
                    if (!hk.netzladung) return;
                    var w = hk.netzladung(ctx, E, D);
                    if (w > 0) {
                        var l = Math.max(0, Math.min(w, ladMax, (Emax - E) / ec / dt));
                        E += l * dt * ec; ladMax -= l; ladNetz += l; D += l;
                    }
                });
            }
            // 6. Einspeisung / Abregelung
            var ein = U < grenze ? U : grenze;
            var ab = U - ein;
            var b = D;

            if (L > maxL) { maxL = L; maxLi = i; }
            if (b > maxB) { maxB = b; maxBi = i; }
            if (ein > maxEin) maxEin = ein;
            var lad = ladPV + ladNetz;
            var verl = lad * (1 - ec) + dis * (1 / ed - 1);
            s.V += L; s.G += G; s.EVd += ev; s.ein += ein; s.ab += ab; s.B += b;
            s.ladPV += ladPV; s.ladNetz += ladNetz; s.entPeak += disPeak; s.entEV += disEV; s.verl += verl; s.socSum += E;
            var mo = monatJeStunde ? monatJeStunde[h] : Math.min(11, Math.floor(h / 730));
            var M = monate[mo];
            M.verbrauch += L * dt; M.erzeugung += G * dt; M.eigenverbrauch += (ev + ladPV) * dt; M.einspeisung += ein * dt;
            M.abregelung += ab * dt; M.netzbezug += b * dt; M.ladung += lad * dt; M.entladung += dis * dt;
            if (R) { R.netzbezug[i] = b; R.einspeisung[i] = ein; R.soc[i] = K > 0 ? E / K : 0; R.entladung[i] = dis; R.ladung[i] = lad; }
            ctx.E = E; ctx.dis = dis; ctx.lad = lad; ctx.b = b;
            hooks.forEach(function (hk) { if (hk.nachSchritt) hk.nachSchritt(ctx); });
        }

        var nutzbar = Math.max(1e-9, Emax - Emin);
        var r = {
            schrittH: dt, schritte: n, grenzeKW: grenze, mitSpeicher: true,
            kapazitaetKWh: K, nutzbarKWh: Emax - Emin,
            verbrauchKWh: s.V * dt, erzeugungKWh: s.G * dt,
            direktKWh: s.EVd * dt,
            eigenverbrauchKWh: (s.EVd + s.ladPV) * dt,          // PV-Strom, der nicht ins Netz geht
            einspeisungKWh: s.ein * dt, abregelungKWh: s.ab * dt, netzbezugKWh: s.B * dt,
            ladungPVKWh: s.ladPV * dt, ladungNetzKWh: s.ladNetz * dt,
            entladungKWh: (s.entPeak + s.entEV) * dt, entladungPeakKWh: s.entPeak * dt, entladungEVKWh: s.entEV * dt,
            verlusteKWh: s.verl * dt, startE: startE, endeE: E,
            spitzeVorherKW: maxL, spitzeVorherIndex: maxLi, spitzeNachherKW: maxB, spitzeNachherIndex: maxBi,
            pvBeiSpitzeVorherKW: pv[Math.floor(maxLi / spH)] || 0,
            hoechsteEinspeisungKW: maxEin,
            monate: monate
        };
        r.vollzyklen = r.entladungKWh / nutzbar;
        r.mittlererSoc = K > 0 ? s.socSum / n / K : 0;
        r.eigenverbrauchsquote = r.erzeugungKWh > 0 ? r.eigenverbrauchKWh / r.erzeugungKWh : 0;
        r.autarkiegrad = r.verbrauchKWh > 0 ? (r.direktKWh + r.entladungKWh * (r.ladungPVKWh + r.ladungNetzKWh > 0 ? r.ladungPVKWh / (r.ladungPVKWh + r.ladungNetzKWh) : 0)) / r.verbrauchKWh : 0;
        // Energiebilanz: Erzeugung + Netzbezug = Verbrauch + Einspeisung + Abregelung + Verluste + ΔSpeicher
        var zu = r.erzeugungKWh + r.netzbezugKWh, ab2 = r.verbrauchKWh + r.einspeisungKWh + r.abregelungKWh + r.verlusteKWh + (E - startE);
        r.bilanzfehler = zu > 0 ? Math.abs(zu - ab2) / zu : 0;
        if (R) { r.netzbezugReihe = R.netzbezug; r.einspeisungReihe = R.einspeisung; r.socReihe = R.soc; r.entladungReihe = R.entladung; r.ladungReihe = R.ladung; }
        hooks.forEach(function (hk) { if (hk.ergebnis) hk.ergebnis(ctx, r); });
        return r;
    }


    /* ------------------------------------------------------------------ */
    /* Strategie Eigenverbrauch: prognosebasiertes Laden (#15)              */
    /* ------------------------------------------------------------------ */

    /**
     * Schwelle θ des Tages: Der Speicher lädt nur max(0, Überschuss − θ). θ wird beim
     * ersten Überschuss des Tages so bestimmt, dass die geladene Energie gerade den
     * freien Platz füllt (Bisektion über den restlichen Tagesverlauf, ideale Prognose).
     */
    function tagesSchwelle(ctx) {
        var d = ctx.d, cfg = ctx.cfg, dt = ctx.dt, spH = ctx.spH;
        var ende = (ctx.tag + 1) * ctx.spD;
        var U = [];
        for (var i = ctx.i; i < ende; i++) {
            var L = d.last[i] > 0 ? d.last[i] : 0, G = d.pv[Math.floor(i / spH)] || 0;
            if (G > L) U.push(G - L);
        }
        var frei = (ctx.Emax - ctx.E) / ctx.ec;           // kWh Ladeenergie (AC), die noch passt
        function geladen(th) {
            var e = 0;
            for (var j = 0; j < U.length; j++) e += Math.min(cfg.Pl, Math.max(0, U[j] - th)) * dt;
            return e;
        }
        if (geladen(0) <= frei) return 0;
        var lo = 0, hi = Math.max.apply(null, U);
        for (var it = 0; it < 40; it++) {
            var mid = (lo + hi) / 2;
            if (geladen(mid) > frei) lo = mid; else hi = mid;
        }
        return hi;
    }

    var STRATEGIE_PROGNOSE = {
        name: 'ev-prognose',
        start: function (ctx) { ctx.prognoseTag = -1; ctx.prognoseSchwelle = undefined; },
        untergrenze: function (ctx) {
            if (!ctx.cfg.ev || !ctx.cfg.ev.prognose) return null;
            if (ctx.tag !== ctx.prognoseTag) { ctx.prognoseTag = ctx.tag; ctx.prognoseSchwelle = undefined; }
            if (ctx.prognoseSchwelle === undefined && ctx.U > 0) ctx.prognoseSchwelle = tagesSchwelle(ctx);
            return null;
        },
        nachSchritt: function (ctx) {
            // nach einer Entladung ist wieder Platz: Schwelle für den Rest des Tages neu bestimmen
            if (ctx.dis > 0 && ctx.prognoseSchwelle !== undefined) ctx.prognoseSchwelle = undefined;
        }
    };

    /* ------------------------------------------------------------------ */
    /* Alterung                                                             */
    /* ------------------------------------------------------------------ */

    /**
     * Kapazität im Betriebsjahr n (1 = erstes Jahr) aus kalendarischer und zyklischer
     * Alterung; nach Ablauf der Lebensdauer ersetzt (wieder neu).
     */
    function kapazitaetImJahr(v, n, vollzyklenA) {
        var L = Math.max(1, Math.round(v.sp_lebensdauer));
        var alter = (Math.max(1, n) - 1) % L;
        var verlust = alter * (v.sp_alterung_kal / 100 + (vollzyklenA || 0) / 100 * v.sp_alterung_zyk / 100);
        return v.sp_kapazitaet * Math.max(0.3, 1 - verlust);
    }


    /* ------------------------------------------------------------------ */
    /* Auswertung für den Rechenkern                                        */
    /* ------------------------------------------------------------------ */


    /**
     * Kennzahlen Eigenverbrauch (#15): zusätzlicher Eigenverbrauch, Wert je kWh
     * Speicherdurchsatz (nur Netzkosten-Anteil), vereinfachte Speicher-
     * Stromgestehungskosten (ohne Zins: Investition ÷ Lebensdauer + Betrieb, je kWh Entladung).
     */
    function kennzahlenEV(out, v) {
        var x = out.sim, k = out.kosten;
        var ev = out.beitraege.filter(function (b) { return b.strategie === 'ev'; })[0];
        var lcos = x.entladungKWh > 0 ? (k.investEUR / k.lebensdauerA + k.betriebEURa) / x.entladungKWh * 100 : null;
        var r = {
            zusatzEigenverbrauchKWh: x.eigenverbrauchKWh - out.nurPV.sim.eigenverbrauchKWh,
            zusatzEigenverbrauchsquote: x.eigenverbrauchsquote - out.nurPV.sim.eigenverbrauchsquote,
            wertJeKWhCt: ev && ev.entladungKWh > 0 ? ev.vorteilEUR / ev.entladungKWh * 100 : null,
            gestehungskostenCt: lcos,
            direktQuoteOhneSpeicher: out.nurPV.sim.eigenverbrauchsquote,
            hinweise: []
        };
        if (ev && out.nurPV.sim.erzeugungKWh > 0 && (out.nurPV.sim.eigenverbrauchsquote > 0.9 || x.vollzyklen < 100)) {
            r.hinweise.push('Hohe Tageslast: Ohne Speicher werden bereits ' + Math.round(out.nurPV.sim.eigenverbrauchsquote * 100) +
                ' % des PV-Stroms direkt verbraucht. Für den Speicher bleibt wenig Überschuss (' + Math.round(x.vollzyklen) +
                ' Vollzyklen/a) – über Eigenverbrauch allein rechnet er sich bei großen Liegenschaften meist nicht.');
        }
        if (r.wertJeKWhCt !== null && lcos !== null && r.wertJeKWhCt < lcos) {
            r.hinweise.push('Jede entladene kWh kostet rund ' + lcos.toFixed(1).replace('.', ',') + ' ct (vereinfacht, ohne Zins), bringt über die Netzkosten aber nur ' +
                r.wertJeKWhCt.toFixed(1).replace('.', ',') + ' ct. Die Differenz müsste der vermiedene Energiebezug abzüglich entgangener Einspeiseerlöse decken (Preise folgen mit #18).');
        }
        return r;
    }

    var STRATEGIE_LABEL = { reserve: 'Reserve', peak: 'Peak Shaving', ev: 'Eigenverbrauch' };

    /** Netzbezug und Spitze der Liegenschaft nach Simulation (Spitze im Verhältnis Profil skaliert). */
    function mitWerte(sim, lgK) {
        var f = sim.spitzeVorherKW > 0 ? sim.spitzeNachherKW / sim.spitzeVorherKW : 1;
        var m = {
            netzbezugKWh: Math.max(0, lgK.verbrauchKWh - (sim.verbrauchKWh - sim.netzbezugKWh)),
            hoechstleistungKW: lgK.peakKW * f
        };
        m.benutzungsdauerH = m.hoechstleistungKW > 0 ? m.netzbezugKWh / m.hoechstleistungKW : 0;
        return m;
    }

    /**
     * Speicher in der Energiebilanz: Jahr 1 mit Zeitreihen, Beitrag je Strategie
     * (kumulativ in Prioritätsreihenfolge), Netzkosten ohne/mit, Stützjahre mit Alterung.
     * @param {object} a { prof, v, erzeugung (oder null), liegenschaft, netz (oder null), grenzeKW }
     */
    function auswertung(a) {
        var v = a.v, prof = a.prof, N = root.PVCNetz, M = root.PVCMath;
        var pv = a.erzeugung ? a.erzeugung.stunden : new Float64Array(8760);
        var d = { last: prof.werte, schrittH: prof.schrittH, pv: pv, grenzeKW: a.grenzeKW, tage: prof.tage };
        var cfg = konfiguration(v);
        var sim = simuliere(d, cfg, { reihen: true });
        var out = { cfg: cfg, sim: sim, kosten: kosten(v), mit: mitWerte(sim, a.liegenschaft) };
        // Bezugsgröße „nur PV“ (ohne Speicher)
        var nurPV = M.energiebilanz(prof.werte, prof.schrittH, pv, a.grenzeKW);
        out.nurPV = { sim: nurPV, mit: mitWerte(nurPV, a.liegenschaft) };
        var ohne = { netzbezugKWh: a.liegenschaft.verbrauchKWh, hoechstleistungKW: a.liegenschaft.peakKW };
        if (a.netz) {
            out.vergleich = N.vergleich(ohne, out.mit, a.netz.tarif, a.netz.umlagen, v.netz_msb);
            out.nurPV.vergleich = N.vergleich(ohne, out.nurPV.mit, a.netz.tarif, a.netz.umlagen, v.netz_msb);
            out.speicherVorteilEUR = out.vergleich.vorteilEUR - out.nurPV.vergleich.vorteilEUR;
        }
        // Beitrag je Strategie: kumulativ Reserve → Peak → Eigenverbrauch
        var reihenfolge = ['reserve', 'peak', 'ev'].filter(function (k) { return cfg[k]; });
        var vorher = { sim: nurPV, vorteil: out.nurPV.vergleich ? out.nurPV.vergleich.vorteilEUR : 0, mit: out.nurPV.mit };
        out.beitraege = reihenfolge.map(function (k, idx) {
            var c = Object.assign({}, cfg);
            ['reserve', 'peak', 'ev'].forEach(function (x) { if (reihenfolge.indexOf(x) > idx) c[x] = null; });
            var sk = idx === reihenfolge.length - 1 ? sim : simuliere(d, c);
            var mk = mitWerte(sk, a.liegenschaft);
            var vk = a.netz ? N.vergleich(ohne, mk, a.netz.tarif, a.netz.umlagen, v.netz_msb).vorteilEUR : 0;
            var b = {
                strategie: k, label: STRATEGIE_LABEL[k],
                eigenverbrauchPlusKWh: sk.eigenverbrauchKWh - vorher.sim.eigenverbrauchKWh,
                netzbezugMinusKWh: vorher.sim.netzbezugKWh - sk.netzbezugKWh,
                spitzeMinusKW: vorher.mit.hoechstleistungKW - mk.hoechstleistungKW,
                entladungKWh: k === 'peak' ? sk.entladungPeakKWh : k === 'ev' ? sk.entladungEVKWh : 0,
                vorteilEUR: vk - vorher.vorteil
            };
            vorher = { sim: sk, vorteil: vk, mit: mk };
            return b;
        });
        out.kennzahlen = kennzahlenEV(out, v);
        // Stützjahre: PV-Degradation und Speicheralterung (Ersatz nach Lebensdauer)
        if (M.STUETZJAHRE) {
            out.verlauf = M.STUETZJAHRE.map(function (j) {
                var K = kapazitaetImJahr(v, j, sim.vollzyklen);
                var pvJ = j === 1 || !a.anlagen ? pv : root.PVCPV.erzeugung(a.anlagen, { standortfaktor: Number(v.erz_standortfaktor) || 1, betriebsjahr: j }).stunden;
                var sj = j === 1 ? sim : simuliere({ last: d.last, schrittH: d.schrittH, pv: pvJ, grenzeKW: d.grenzeKW, tage: d.tage }, konfiguration(v, { kapazitaetKWh: K }));
                var mj = mitWerte(sj, a.liegenschaft);
                return {
                    jahr: j, kapazitaetKWh: K, erzeugungKWh: sj.erzeugungKWh, eigenverbrauchKWh: sj.eigenverbrauchKWh, einspeisungKWh: sj.einspeisungKWh,
                    abregelungKWh: sj.abregelungKWh, netzbezugKWh: sj.netzbezugKWh, spitzeNachherKW: mj.hoechstleistungKW, vollzyklen: sj.vollzyklen,
                    vorteilEUR: a.netz ? N.vergleich(ohne, mj, a.netz.tarif, a.netz.umlagen, v.netz_msb).vorteilEUR : 0
                };
            });
        }
        return out;
    }

    var api = {
        STAND: STAND,
        STRATEGIE_LABEL: STRATEGIE_LABEL,
        mitWerte: mitWerte,
        auswertung: auswertung,
        konfiguration: konfiguration,
        konfigurationErweitern: [],      // fn(cfg, v, o) – Strategie-Parameter (#15–#17)
        strategien: [STRATEGIE_PROGNOSE], // Hooks: start, untergrenze, netzladung, nachSchritt, ergebnis
        tagesSchwelle: tagesSchwelle,
        kennzahlenEV: kennzahlenEV,
        simuliere: simuliere,
        kosten: kosten,
        kapazitaetImJahr: kapazitaetImJahr
    };
    root.PVCSpeicher = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
