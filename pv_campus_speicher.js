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
    function pauschal(s) { return aktiv(s) && P.getValue(s, 'sp_invest_modus') !== 'aufstellung'; }

    /** Nutzbare Kapazität = Nennkapazität × Ladezustands-Spanne (#37). */
    function nutzbareKapazitaet(nennKWh, socMinPct, socMaxPct) {
        return Math.max(0, Number(nennKWh) * (Number(socMaxPct) - Number(socMinPct)) / 100);
    }
    /** Abgeleiteter Wert unter dem Kapazitätsfeld, z. B. „nutzbar 450 kWh (Ladezustand 5–95 %)“. */
    function kapazitaetText(s) {
        var k = Number(P.getValue(s, 'sp_kapazitaet')), lo = Number(P.getValue(s, 'sp_soc_min')), hi = Number(P.getValue(s, 'sp_soc_max'));
        if (!isFinite(k) || !isFinite(lo) || !isFinite(hi)) return '';
        var de = function (x) { return Number(x).toLocaleString('de-DE', { maximumFractionDigits: 0 }); };
        return 'nutzbar ' + de(nutzbareKapazitaet(k, lo, hi)) + ' kWh (Ladezustand ' + de(lo) + '–' + de(hi) + ' %)';
    }
    var api_erweitern = [];          // Strategie-Parameter → Konfiguration (#15–#17)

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
                id: 'sp_kapazitaet', group: 'sp.grund', label: 'Nennkapazität (neu)', unit: 'kWh', type: 'number', step: 10, min: 1, max: 100000,
                category: 'stellschraube', default: 500, relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND,
                abgeleitet: kapazitaetText,
                help: 'Nennkapazität des Speichers bei Inbetriebnahme (Datenblatt; Grundlage der Kosten in €/kWh). Nutzbar ist nur der Bereich zwischen minimalem und maximalem Ladezustand: ' +
                    'nutzbare Kapazität = Nennkapazität × (max. − min. Ladezustand). Die Alterung senkt die Nennkapazität Jahr für Jahr.'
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
                id: 'sp_invest_modus', group: 'sp.kosten', label: 'Investition angeben als', type: 'select', category: 'stellschraube', default: 'pauschal',
                options: [{ value: 'pauschal', label: '€/kWh und €/kW' }, { value: 'aufstellung', label: 'Kostenaufstellung' }],
                relevant: aktiv, source: 'Gestaltungsvariante', asOf: '2026-12-17',
                help: 'Kostenaufstellung (#33): Investition aus Positionen (Batterie, Umrichter, Gehäuse, Brandschutz, Energiemanagement, Anbindung, Montage, Planung) mit Größendegression; Werte in data/kosten/speicher.json.'
            },
            {
                id: 'sp_invest_kwh', group: 'sp.kosten', label: 'Investition je kWh', unit: '€/kWh', type: 'number', step: 10, min: 0, max: 5000,
                category: 'stellschraube', default: 400, relevant: pauschal, source: ANNAHME_SPEICHER, asOf: STAND,
                help: 'Kapazitätsabhängiger Anteil der Investition (Batteriemodule, Gehäuse), netto.'
            },
            {
                id: 'sp_invest_kw', group: 'sp.kosten', label: 'Investition je kW', unit: '€/kW', type: 'number', step: 10, min: 0, max: 5000,
                category: 'stellschraube', default: 150, relevant: pauschal, source: ANNAHME_SPEICHER, asOf: STAND,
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
                id: 'sp_strat_preis', group: 'sp.strategie', label: 'Preisoptimierung', type: 'bool', category: 'stellschraube', default: false,
                checkLabel: '3. Preisoptimierung (Spotmarkt): günstig laden, in teuren Stunden entladen', relevant: aktiv, source: 'Gestaltungsvariante', asOf: '2026-12-15', wide: true,
                abgeleitet: function (s) { return P.getValue(s, 'sp_strat_preis') && P.getValue(s, 'pr_modell') === 'fest' ? 'beim Festpreis ohne Wirkung – Energiepreis-Modell in Tab 5 auf Spotprofil oder strukturierte Beschaffung stellen' : ''; },
                help: 'Dritte Priorität (#38). Fahrplan je Tag aus den Day-Ahead-Preisen: Laden in günstigen Stunden (PV-Überschuss, auf Wunsch aus dem Netz), Entladen in teuren Stunden – nur in die eigene Last, nie ins Netz. ' +
                    'Gefahren wird nur, wenn der Preisabstand Verluste, Verschleiß und den Mindest-Preisspread deckt. Wirkt nur mit Börsenpreisen (Spotprofil oder strukturierte Beschaffung); beim Festpreis bringt zeitliches Verschieben nichts und die Strategie bleibt aus. ' +
                    'Allein oder zusammen mit dem Eigenverbrauch wählbar; im Variantenvergleich steht sie dem Betrieb ohne Preisoptimierung gegenüber.'
            },
            {
                id: 'sp_strat_ev', group: 'sp.strategie', label: 'Eigenverbrauch', type: 'bool', category: 'stellschraube', default: true,
                checkLabel: '4. Eigenverbrauch: PV-Überschuss laden, bei Netzbezug entladen', relevant: aktiv, source: 'Gestaltungsvariante', asOf: STAND, wide: true,
                help: 'Vierte Priorität. Nutzt nur den Energieinhalt, den Reserve und Peak Shaving nicht beanspruchen (#15). Zusammen mit der Preisoptimierung wird jeder PV-Überschuss eingespeichert (ohne Verschleißschwelle); wann entladen wird, bestimmt dann der Preis-Fahrplan.'
            },
            {
                id: 'sp_ev_prognose', group: 'sp.strategie', label: 'Prognosebasiertes Laden', type: 'bool', category: 'stellschraube', default: false,
                checkLabel: 'Mittagsspitze laden statt morgens voll werden (ideale Tagesprognose)', wide: true,
                relevant: function (s) { return aktiv(s) && !!P.getValue(s, 'sp_strat_ev') && !P.getValue(s, 'sp_strat_preis'); }, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Der Speicher lädt nur den Teil des PV-Überschusses oberhalb einer Tagesschwelle, sodass er erst zur Mittagsspitze voll wird. Das verringert die Abregelung bei einer Einspeisegrenze. Gerechnet mit idealer Prognose (Tagesverlauf von PV und Last bekannt) – reale Prognosen erreichen etwas weniger. Lohnt sich nur, wenn sonst abgeregelt würde; ohne Abregelung kann der Eigenverbrauch leicht sinken, weil der Speicher später voll wird.'
            }
        ]);
    }

    /* ------------------------------------------------------------------ */
    /* Konfiguration aus den Parametern                                     */
    /* ------------------------------------------------------------------ */

    /**
     * Investition eines Speichers mit Kapazität K und Leistung L: pauschal (€/kWh + €/kW)
     * oder aus der Kostenaufstellung (#33).
     * @returns {{investEUR, aufstellung: null|object}}
     */
    function investition(K, L, v, ov) {
        if (v.sp_invest_modus === 'aufstellung' && root.PVCKosten) {
            var r = root.PVCKosten.speicher(K, L, ov);
            if (r) return { investEUR: r.summe, aufstellung: r };
        }
        return { investEUR: K * Number(v.sp_invest_kwh) + L * Number(v.sp_invest_kw), aufstellung: null };
    }

    /** Investition, Betrieb und Ersatz des Speichers (netto, €). */
    function kosten(v, ov) {
        var i = investition(Number(v.sp_kapazitaet), Math.max(Number(v.sp_ladeleistung), Number(v.sp_entladeleistung)), v, ov), inv = i.investEUR;
        return { investEUR: inv, betriebEURa: inv * v.sp_betrieb / 100, ersatzEUR: inv * v.sp_ersatz / 100, lebensdauerA: v.sp_lebensdauer, aufstellung: i.aufstellung };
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
            peak: null,
            preis: null
        };
        api_erweitern.forEach(function (fn) { fn(cfg, v, o); });
        return cfg;
    }

    /* ------------------------------------------------------------------ */
    /* Zeitschrittsimulation                                                */
    /* ------------------------------------------------------------------ */

    /**
     * Ein Jahr mit Speicher. Je Schritt in dieser Reihenfolge:
     *   1. PV deckt die Last direkt (Eigenverbrauch direkt).
     *   2. Peak Shaving entlädt bis zur Untergrenze von Reserve/Herstellergrenze.
     *   3. Preisoptimierung entlädt in den laut Tagesfahrplan teuren Stunden (#38).
     *   4. Eigenverbrauch entlädt bis zur Untergrenze von Reserve und Peak-Vorhalt
     *      (mit Preisoptimierung bestimmt deren Fahrplan die Entladung).
     *   5. PV-Überschuss lädt (Eigenverbrauch; bei Prognose verzögert; Preisoptimierung bis zum Fahrplanziel).
     *   6. Netzladung für Reserve, Peak-Vorhalt bzw. Fahrplan, falls erlaubt.
     *   7. Rest des Überschusses wird bis zur Einspeisegrenze eingespeist, darüber abgeregelt.
     * Mit d.preisCt (ct/kWh je Stunde) wird die Verschiebung gegenüber „nur PV“ summiert:
     * r.verschiebung = { kWh: Σ ΔB, wertCt: Σ ΔB × Preis } mit ΔB = Netzbezug nur PV − Netzbezug mit Speicher.
     * Der Ladezustand zu Jahresbeginn wird so gewählt, dass er dem am Jahresende
     * entspricht (zweiter Durchlauf mit dem Endwert).
     *
     * @param {object} d   { last: kW je Schritt, schrittH, pv: kW je Stunde (8.760), grenzeKW, tage?, preisCt? (8.760) }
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
        var hooks = root.PVCSpeicher.strategien.filter(function (hk) { return !hk.aktiv || hk.aktiv(cfg); });
        var hU = hooks.filter(function (hk) { return hk.untergrenze; }), hN = hooks.filter(function (hk) { return hk.netzladung; });
        var hS = hooks.filter(function (hk) { return hk.nachSchritt; }), nU = hU.length, nN = hN.length, nS = hS.length, j;
        var ctx = { cfg: cfg, d: d, dt: dt, spD: spD, spH: spH, Emin: Emin, Emax: Emax, ec: ec, ed: ed, K: K, grenze: grenze };
        var preisCt = d.preisCt || null, nP = preisCt ? preisCt.length : 0;
        hooks.forEach(function (hk) { if (hk.start) hk.start(ctx); });

        var monatJeStunde = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
        var monate = [];
        for (var m = 0; m < 12; m++) monate.push({ verbrauch: 0, erzeugung: 0, eigenverbrauch: 0, einspeisung: 0, abregelung: 0, netzbezug: 0, ladung: 0, entladung: 0 });
        var s = { V: 0, G: 0, EVd: 0, ein: 0, ab: 0, B: 0, ladPV: 0, ladNetz: 0, entPeak: 0, entEV: 0, entPreis: 0, verl: 0, socSum: 0, dB: 0, dBc: 0 };
        var maxL = 0, maxLi = 0, maxB = 0, maxBi = 0, maxEin = 0;
        var R = opt.reihen ? { netzbezug: new Float64Array(n), einspeisung: new Float64Array(n), soc: new Float32Array(n), entladung: new Float32Array(n), ladung: new Float32Array(n) } : null;

        for (var i = 0; i < n; i++) {
            var h = Math.floor(i / spH);
            ctx.i = i; ctx.h = h; ctx.tag = Math.floor(i / spD); ctx.k = i % spD;
            var L = last[i] > 0 ? last[i] : 0;
            var G = h < pv.length ? pv[h] : 0;
            var ev = L < G ? L : G;
            var D = L - ev, U = G - ev, D0 = D;
            ctx.D = D; ctx.U = U; ctx.E = E;

            // Untergrenzen (am Ende des Schritts einzuhalten)
            var floorReserve = Emin, floorPeakVorhalt = Emin;
            for (j = 0; j < nU; j++) {
                var f = hU[j].untergrenze(ctx);
                if (f && f.reserve !== undefined && f.reserve > floorReserve) floorReserve = f.reserve;
                if (f && f.peak !== undefined && f.peak > floorPeakVorhalt) floorPeakVorhalt = f.peak;
            }
            floorReserve = Math.min(floorReserve, Emax);
            var floorEV = Math.min(Emax, Math.max(floorReserve, floorPeakVorhalt));

            var entMax = cfg.Pe, ladMax = cfg.Pl;
            var dis = 0, disPeak = 0, disEV = 0, disPreis = 0;
            // 2. Peak Shaving
            if (cfg.peak && D > cfg.peak.zielKW) {
                disPeak = Math.min(D - cfg.peak.zielKW, entMax, Math.max(0, (E - floorReserve) * ed / dt));
                D -= disPeak; E -= disPeak * dt / ed; entMax -= disPeak; dis += disPeak;
            }
            // 3. Preisoptimierung: nur in Stunden, für die der Fahrplan eine Entladung vorsieht, bis zum Fahrplanziel
            if (cfg.preis && ctx.preisEnt && D > 0) {
                var zielP = Math.max(ctx.preisZiel, floorEV);
                if (E > zielP + 1e-9) {
                    disPreis = Math.min(D, entMax, (E - zielP) * ed / dt);
                    D -= disPreis; E -= disPreis * dt / ed; entMax -= disPreis; dis += disPreis;
                }
            }
            // 4. Eigenverbrauch (mit Preisoptimierung entlädt nur deren Fahrplan)
            if (cfg.ev && !cfg.preis && D > 0) {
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
                if (cfg.preis && !cfg.ev) {
                    // Preisoptimierung allein: PV-Überschuss nur bis zum Fahrplanziel (bzw. den Untergrenzen)
                    wunsch = Math.min(U, Math.max(0, Math.max(floorEV, ctx.preisZiel === undefined ? floorEV : ctx.preisZiel) - E) / ec / dt);
                } else if (!cfg.ev) {
                    // ohne Eigenverbrauchsstrategie nur so weit laden, wie Reserve/Peak-Vorhalt es brauchen
                    wunsch = Math.min(U, Math.max(0, floorEV - E) / ec / dt);
                }
                ladPV = Math.max(0, Math.min(wunsch, ladMax, (Emax - E) / ec / dt));
                E += ladPV * dt * ec; U -= ladPV; ladMax -= ladPV;
            }
            // 5. Netzladung (Reserve / Peak-Vorhalt)
            var ladNetz = 0;
            if (dis === 0) {
                for (j = 0; j < nN; j++) {
                    var w = hN[j].netzladung(ctx, E, D);
                    if (w > 0) {
                        var l = Math.max(0, Math.min(w, ladMax, (Emax - E) / ec / dt));
                        E += l * dt * ec; ladMax -= l; ladNetz += l; D += l;
                        if (hN[j].gebucht) hN[j].gebucht(ctx, l);
                    }
                }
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
            s.ladPV += ladPV; s.ladNetz += ladNetz; s.entPeak += disPeak; s.entEV += disEV; s.entPreis += disPreis; s.verl += verl; s.socSum += E;
            if (nP) { s.dB += D0 - b; s.dBc += (D0 - b) * preisCt[h % nP]; }
            var mo = monatJeStunde ? monatJeStunde[h] : Math.min(11, Math.floor(h / 730));
            var M = monate[mo];
            M.verbrauch += L * dt; M.erzeugung += G * dt; M.eigenverbrauch += (ev + ladPV) * dt; M.einspeisung += ein * dt;
            M.abregelung += ab * dt; M.netzbezug += b * dt; M.ladung += lad * dt; M.entladung += dis * dt;
            if (R) { R.netzbezug[i] = b; R.einspeisung[i] = ein; R.soc[i] = K > 0 ? E / K : 0; R.entladung[i] = dis; R.ladung[i] = lad; }
            ctx.E = E; ctx.dis = dis; ctx.lad = lad; ctx.b = b; ctx.disPreis = disPreis; ctx.ladPV = ladPV; ctx.ladNetz = ladNetz;
            for (j = 0; j < nS; j++) hS[j].nachSchritt(ctx);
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
            entladungKWh: (s.entPeak + s.entEV + s.entPreis) * dt, entladungPeakKWh: s.entPeak * dt, entladungEVKWh: s.entEV * dt, entladungPreisKWh: s.entPreis * dt,
            verlusteKWh: s.verl * dt, startE: startE, endeE: E,
            spitzeVorherKW: maxL, spitzeVorherIndex: maxLi, spitzeNachherKW: maxB, spitzeNachherIndex: maxBi,
            pvBeiSpitzeVorherKW: pv[Math.floor(maxLi / spH)] || 0,
            hoechsteEinspeisungKW: maxEin,
            monate: monate
        };
        r.vollzyklen = r.entladungKWh / nutzbar;
        if (nP) r.verschiebung = { kWh: s.dB * dt, wertCt: s.dBc * dt };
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
        aktiv: function (cfg) { return !!(cfg.ev && cfg.ev.prognose && !cfg.preis); },
        start: function (ctx) { ctx.prognoseTag = -1; ctx.prognoseSchwelle = undefined; },
        untergrenze: function (ctx) {
            if (!ctx.cfg.ev || !ctx.cfg.ev.prognose || ctx.cfg.preis) return null;
            if (ctx.tag !== ctx.prognoseTag) { ctx.prognoseTag = ctx.tag; ctx.prognoseSchwelle = undefined; }
            if (ctx.prognoseSchwelle === undefined && ctx.U > 0) ctx.prognoseSchwelle = tagesSchwelle(ctx);
            return null;
        },
        nachSchritt: function (ctx) {
            // nach einer Entladung ist wieder Platz: Schwelle für den Rest des Tages neu bestimmen
            if (ctx.dis > 0 && ctx.prognoseSchwelle !== undefined) ctx.prognoseSchwelle = undefined;
        }
    };


    /* ---------- Reserve / Backup (#16) ---------- */
    var STUNDEN_OPT = [];
    for (var hh = 0; hh < 24; hh++) STUNDEN_OPT.push({ value: hh, label: (hh < 10 ? '0' : '') + hh + ':00 Uhr' });
    function reserveAn(s) { return aktiv(s) && !!P.getValue(s, 'sp_strat_reserve'); }
    if (P && P.register) {
        P.registerGroups({ 'sp.reserve': { label: 'Speicher – Reserve / Backup', tab: 'tab-speicher' } });
        P.register([
            {
                id: 'sp_res_uhrzeit', group: 'sp.reserve', label: 'Zieluhrzeit', type: 'select', category: 'stellschraube', default: 18,
                options: STUNDEN_OPT, relevant: reserveAn, source: 'Gestaltungsvariante (Versorgungssicherheit)', asOf: STAND,
                help: 'Zu dieser Uhrzeit (MEZ) soll der Speicher mindestens den Reserve-Ladezustand haben.'
            },
            {
                id: 'sp_res_bis', group: 'sp.reserve', label: 'Reserve vorhalten bis', type: 'select', category: 'stellschraube', default: 8,
                options: STUNDEN_OPT, relevant: reserveAn, source: 'Gestaltungsvariante (Versorgungssicherheit)', asOf: STAND,
                help: 'Von der Zieluhrzeit bis zu dieser Uhrzeit (ggf. am Folgetag) wird die Reserve nicht angetastet. Danach darf der Speicher sie nutzen, muss sie bis zur nächsten Zieluhrzeit aber wieder aufbauen. Gleiche Uhrzeit wie das Ziel = ganztägig vorhalten.'
            },
            {
                id: 'sp_res_einheit', group: 'sp.reserve', label: 'Mindest-Ladezustand angeben als', type: 'select', category: 'stellschraube', default: 'prozent',
                options: [{ value: 'prozent', label: '% der Kapazität' }, { value: 'kwh', label: 'kWh' }], relevant: reserveAn,
                source: 'Gestaltungsvariante', asOf: STAND, help: 'Reserve als Anteil der aktuellen Kapazität oder als fester Energieinhalt.'
            },
            {
                id: 'sp_res_soc', group: 'sp.reserve', label: 'Mindest-Ladezustand', unit: '%', type: 'number', step: 1, min: 0, max: 100,
                category: 'stellschraube', default: 60, source: 'Gestaltungsvariante (Versorgungssicherheit)', asOf: STAND,
                relevant: function (s) { return reserveAn(s) && P.getValue(s, 'sp_res_einheit') === 'prozent'; },
                help: 'Ladezustand, der zur Zieluhrzeit mindestens erreicht sein soll (z. B. 18:00 Uhr ≥ 60 %).'
            },
            {
                id: 'sp_res_kwh', group: 'sp.reserve', label: 'Mindest-Energieinhalt', unit: 'kWh', type: 'number', step: 10, min: 0, max: 100000,
                category: 'stellschraube', default: 300, source: 'Gestaltungsvariante (Versorgungssicherheit)', asOf: STAND,
                relevant: function (s) { return reserveAn(s) && P.getValue(s, 'sp_res_einheit') === 'kwh'; },
                help: 'Energieinhalt, der zur Zieluhrzeit mindestens gespeichert sein soll. Begrenzt auf den maximalen Ladezustand.'
            },
            {
                id: 'sp_res_monate', group: 'sp.reserve', label: 'Zeitraum', type: 'select', category: 'stellschraube', default: 'ganzjaehrig',
                options: [{ value: 'ganzjaehrig', label: 'ganzjährig' }, { value: 'winter', label: 'Oktober–März' }, { value: 'sommer', label: 'April–September' }],
                relevant: reserveAn, source: 'Gestaltungsvariante', asOf: STAND, help: 'In welchen Monaten die Reserve vorgehalten wird.'
            },
            {
                id: 'sp_res_netz', group: 'sp.reserve', label: 'Nachladen aus dem Netz', type: 'bool', category: 'stellschraube', default: false, wide: true,
                checkLabel: 'Reserve bei zu wenig PV aus dem Netz nachladen (so spät wie möglich)', relevant: reserveAn, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Ein: Das Ziel wird an jedem Tag erreicht; die Netzladung erhöht Netzbezug und Kosten. Aus: Reicht der PV-Überschuss nicht, wird das Ziel an manchen Tagen verfehlt.'
            },
            {
                id: 'sp_res_notlast', group: 'sp.reserve', label: 'Definierte Notlast', unit: 'kW', type: 'number', step: 5, min: 1, max: 100000,
                category: 'standort', default: 100, relevant: reserveAn, source: 'Annahme: Notlast der Liegenschaft (kritische Verbraucher) – bitte eintragen', asOf: STAND,
                help: 'Leistung der Verbraucher, die im Notfall aus der Reserve versorgt werden sollen. Ergibt die überbrückbare Zeit.'
            }
        ]);
    }

    function reserveMonatAktiv(modus, monat) {
        if (modus === 'winter') return monat >= 9 || monat <= 2;      // 0 = Januar
        if (modus === 'sommer') return monat >= 3 && monat <= 8;
        return true;
    }

    /** Hook Reserve: Untergrenze (Vorhaltefenster bzw. Rampe bis zur Zieluhrzeit), Netznachladung, Auswertung. */
    var STRATEGIE_RESERVE = {
        name: 'reserve',
        aktiv: function (cfg) { return !!cfg.reserve; },
        start: function (ctx) {
            var r = ctx.cfg.reserve;
            if (!r) return;
            ctx.res = {
                ziel: Math.min(ctx.Emax, Math.max(ctx.Emin, r.einheit === 'kwh' ? r.kwh : r.soc / 100 * ctx.K)),
                kT: Math.round(r.uhrzeit / ctx.dt), kBis: Math.round(r.bis / ctx.dt), tageAktiv: 0, verfehlt: []
            };
            {
                // Energie, die bis zur nächsten Zieluhrzeit noch aus PV-Überschuss geladen werden kann
                // (ideale Prognose) – nur so viel Reserve darf vorher genutzt werden. Netzladung ist nur
                // Rückfallebene und füllt so spät wie möglich auf (sonst Kreislauf Netz → Speicher → Last).
                var d = ctx.d, n = d.last.length, nach = new Float64Array(n), acc = 0;
                for (var i = n - 1; i >= 0; i--) {
                    nach[i] = acc;
                    if (i % ctx.spD === ctx.res.kT) { acc = 0; continue; }
                    var L = d.last[i] > 0 ? d.last[i] : 0, G = d.pv[Math.floor(i / ctx.spH)] || 0;
                    acc += Math.min(ctx.cfg.Pl, Math.max(0, G - L)) * ctx.dt * ctx.ec;
                }
                ctx.res.ladbarNach = nach;
            }
        },
        /** Untergrenze am Ende des Schritts außerhalb des Vorhaltefensters. */
        rampe: function (ctx) {
            return ctx.res.ziel - ctx.res.ladbarNach[ctx.i];
        },
        /** Spätester Netzlade-Pfad: was mit voller Ladeleistung bis zum Ziel noch nachgeladen werden kann. */
        netzRampe: function (ctx, l) {
            return ctx.res.ziel - ctx.cfg.Pl * ctx.ec * ctx.dt * (l.schritte - 1);
        },
        /** Stellung im Tageslauf: halten (Fenster) oder Schritte bis zur Zieluhrzeit. */
        lage: function (ctx) {
            var R = ctx.res, k = ctx.k, spD = ctx.spD;
            var imFenster = R.kBis === R.kT ? true : R.kBis > R.kT ? (k >= R.kT && k < R.kBis) : (k >= R.kT || k < R.kBis);
            var tagZiel = k < R.kT ? ctx.tag : ctx.tag + 1;
            var monat = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE[Math.min(8759, Math.floor(Math.min(tagZiel, 364) * 24))] : 0;
            var aktivM = reserveMonatAktiv(ctx.cfg.reserve.monate, monat);
            var bis = k < R.kT ? R.kT - k : spD - k + R.kT;        // Schritte bis zum Zielzeitpunkt (inkl. diesem)
            return { halten: imFenster, aktiv: aktivM, schritte: bis };
        },
        untergrenze: function (ctx) {
            if (!ctx.cfg.reserve) return null;
            var l = STRATEGIE_RESERVE.lage(ctx), R = ctx.res;
            ctx.resLage = l;
            if (!l.aktiv) return null;
            if (l.halten) return { reserve: R.ziel };
            return { reserve: STRATEGIE_RESERVE.rampe(ctx) };
        },
        netzladung: function (ctx, E, D) {
            var r = ctx.cfg.reserve;
            if (!r || !r.netz || !ctx.resLage || !ctx.resLage.aktiv) return 0;
            var l = ctx.resLage, R = ctx.res;
            var soll = l.halten ? R.ziel : STRATEGIE_RESERVE.netzRampe(ctx, l);
            var w = Math.max(0, soll - E) / ctx.ec / ctx.dt;
            if (ctx.cfg.peak) w = Math.min(w, Math.max(0, ctx.cfg.peak.zielKW - D));   // keine neue Spitze durch Reserveladung
            return w;
        },
        nachSchritt: function (ctx) {
            if (!ctx.cfg.reserve || !ctx.resLage || !ctx.resLage.aktiv) return;
            var R = ctx.res;
            if (ctx.resLage.schritte === 1) {                            // Ende des Schritts = Zielzeitpunkt
                R.tageAktiv++;
                if (ctx.E < R.ziel - 1e-6) R.verfehlt.push({ tag: ctx.k + 1 >= ctx.spD ? ctx.tag + 1 : ctx.tag, socKWh: ctx.E });
            }
        },
        ergebnis: function (ctx, r) {
            if (!ctx.cfg.reserve) return;
            var R = ctx.res, notlast = ctx.cfg.reserve.notlastKW;
            r.reserve = {
                zielKWh: R.ziel, zielSoc: ctx.K > 0 ? R.ziel / ctx.K : 0, tageAktiv: R.tageAktiv, tageVerfehlt: R.verfehlt.length,
                verfehlt: R.verfehlt.slice(0, 60),
                ueberbrueckungH: notlast > 0 ? Math.max(0, R.ziel - ctx.Emin) * ctx.ed / notlast : null
            };
        }
    };

    api_erweitern.push(function (cfg, v) {
        if (!v.sp_strat_reserve) return;
        cfg.reserve = {
            uhrzeit: Number(v.sp_res_uhrzeit), bis: Number(v.sp_res_bis), einheit: v.sp_res_einheit,
            soc: Number(v.sp_res_soc), kwh: Number(v.sp_res_kwh), monate: v.sp_res_monate, netz: !!v.sp_res_netz, notlastKW: Number(v.sp_res_notlast)
        };
    });


    /* ---------- Peak Shaving (#17) ---------- */
    function peakAn(s) { return aktiv(s) && !!P.getValue(s, 'sp_strat_peak'); }
    if (P && P.register) {
        P.registerGroups({ 'sp.peak': { label: 'Speicher – Peak Shaving', tab: 'tab-speicher' } });
        P.register([
            {
                id: 'sp_peak_modus', group: 'sp.peak', label: 'Vorgabe der Leistungsgrenze', type: 'select', category: 'stellschraube', default: 'grenze',
                options: [{ value: 'grenze', label: 'Grenze in kW' }, { value: 'reduktion_kw', label: 'Reduktion in kW' }, { value: 'reduktion_pct', label: 'Reduktion in %' }],
                relevant: peakAn, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Absolute Leistungsgrenze für den Netzbezug oder Reduktion gegenüber der Jahreshöchstleistung mit PV (ohne Speicher). „Kleinste haltbare Grenze suchen“ ermittelt die Grenze automatisch.'
            },
            {
                id: 'sp_peak_grenze', group: 'sp.peak', label: 'Leistungsgrenze Netzbezug', unit: 'kW', type: 'number', step: 1, min: 0, max: 500000,
                category: 'stellschraube', source: 'Gestaltungsvariante', asOf: STAND,
                default: function (s) { return Math.round(0.9 * (Number(P.getValue(s, 'lg_peak')) || 0)); },
                relevant: function (s) { return peakAn(s) && P.getValue(s, 'sp_peak_modus') === 'grenze'; },
                help: 'Höchster Netzbezug (¼-h-Mittel), den der Speicher übers Jahr halten soll. Vorgabe: 90 % der heutigen Jahreshöchstleistung.'
            },
            {
                id: 'sp_peak_reduktion_kw', group: 'sp.peak', label: 'Reduktion der Jahreshöchstleistung', unit: 'kW', type: 'number', step: 5, min: 0, max: 500000,
                category: 'stellschraube', default: 50, source: 'Gestaltungsvariante', asOf: STAND,
                relevant: function (s) { return peakAn(s) && P.getValue(s, 'sp_peak_modus') === 'reduktion_kw'; },
                help: 'Ziel: Jahreshöchstleistung mit PV (ohne Speicher) um diesen Betrag senken.'
            },
            {
                id: 'sp_peak_reduktion_pct', group: 'sp.peak', label: 'Reduktion der Jahreshöchstleistung', unit: '%', type: 'number', step: 1, min: 0, max: 90,
                category: 'stellschraube', default: 10, source: 'Gestaltungsvariante', asOf: STAND,
                relevant: function (s) { return peakAn(s) && P.getValue(s, 'sp_peak_modus') === 'reduktion_pct'; },
                help: 'Ziel: Jahreshöchstleistung mit PV (ohne Speicher) um diesen Anteil senken.'
            },
            {
                id: 'sp_peak_sicherheit', group: 'sp.peak', label: 'Sicherheitsabstand', unit: 'kW', type: 'number', step: 1, min: 0, max: 100000,
                category: 'annahme', default: 10, relevant: peakAn, source: 'Annahme: Puffer für Prognose- und Regelabweichungen', asOf: STAND,
                help: 'Der Speicher regelt auf Grenze minus Sicherheitsabstand. Eine einzige verfehlte Viertelstunde setzt die Jahresspitze für das ganze Jahr.'
            },
            {
                id: 'sp_peak_vorhalt', group: 'sp.peak', label: 'Vorlade-Ladezustand für Peak Shaving', unit: '%', type: 'number', step: 5, min: 0, max: 100,
                category: 'stellschraube', default: 50, relevant: peakAn, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Diesen Ladezustand nutzt die Eigenverbrauchsstrategie nicht; er bleibt für Spitzen reserviert.'
            },
            {
                id: 'sp_peak_netzladen', group: 'sp.peak', label: 'Nachladen aus dem Netz', type: 'bool', category: 'stellschraube', default: true, wide: true,
                checkLabel: 'Unterhalb der Grenze aus dem Netz auf den Vorlade-Ladezustand laden', relevant: peakAn, source: 'Gestaltungsvariante', asOf: STAND,
                help: 'Ein: Der Speicher lädt aus dem Netz nach, ohne die Grenze zu überschreiten. Aus: nur aus PV-Überschuss.'
            },
            {
                id: 'sp_peak_ausfall', group: 'sp.peak', label: 'Ausfallrisiko zur Jahresspitze', unit: '%/a', type: 'number', step: 1, min: 0, max: 100,
                category: 'annahme', default: 5, relevant: peakAn, source: 'Annahme: Speicher- oder Regelungsausfall in mindestens einer Spitzen-Viertelstunde', asOf: STAND,
                help: 'Wahrscheinlichkeit, dass der Speicher in einem Jahr mindestens eine Spitze verpasst (Störung, Wartung, Prognosefehler). Dann gilt die Jahreshöchstleistung ohne Speicher – der Vorteil des Peak Shavings entfällt für dieses Jahr (Worst Case).'
            }
        ]);
    }

    var STRATEGIE_PEAK = {
        name: 'peak',
        aktiv: function (cfg) { return !!cfg.peak; },
        start: function (ctx) { ctx.peakUeb = { n: 0, max: 0, maxIndex: -1, erst: -1 }; },
        untergrenze: function (ctx) { return { peak: ctx.cfg.peak.vorhalt * ctx.K }; },
        netzladung: function (ctx, E, D) {
            var pk = ctx.cfg.peak;
            if (!pk.netzladen) return 0;
            var soll = pk.vorhalt * ctx.K;
            if (E >= soll) return 0;
            return Math.min((soll - E) / ctx.ec / ctx.dt, Math.max(0, pk.zielKW - D));
        },
        nachSchritt: function (ctx) {
            var u = ctx.peakUeb, g = ctx.cfg.peak.grenzeKW;
            if (ctx.b > g + 1e-6) {
                u.n++;
                if (u.erst < 0) u.erst = ctx.i;
                if (ctx.b - g > u.max) { u.max = ctx.b - g; u.maxIndex = ctx.i; }
            }
        },
        ergebnis: function (ctx, r) {
            var u = ctx.peakUeb;
            r.peak = { grenzeKW: ctx.cfg.peak.grenzeKW, zielKW: ctx.cfg.peak.zielKW, gehalten: u.n === 0, ueberschreitungen: u.n,
                maxUeberschreitungKW: u.max, maxIndex: u.maxIndex, ersteIndex: u.erst };
        }
    };

    /** Grenze in Liegenschafts-kW aus den Parametern. */
    function peakGrenzeKW(v, peakKW) {
        if (v.sp_peak_modus === 'reduktion_kw') return Math.max(0, peakKW - Number(v.sp_peak_reduktion_kw));
        if (v.sp_peak_modus === 'reduktion_pct') return Math.max(0, peakKW * (1 - Number(v.sp_peak_reduktion_pct) / 100));
        return Number(v.sp_peak_grenze);
    }

    api_erweitern.push(function (cfg, v, o) {
        if (!v.sp_strat_peak) return;
        var skala = o.skala || 1;                          // Liegenschafts-kW → Profil-kW
        var peakKW = o.peakKW !== undefined ? o.peakKW : Number(v.lg_peak);
        var g = o.peakGrenzeKW !== undefined ? o.peakGrenzeKW : peakGrenzeKW(v, peakKW);
        cfg.peak = {
            grenzeKW: g * skala, zielKW: Math.max(0, g - Number(v.sp_peak_sicherheit)) * skala, grenzeLiegenschaftKW: g,
            vorhalt: Math.min(cfg.socMax, Math.max(cfg.socMin, Number(v.sp_peak_vorhalt) / 100)), netzladen: !!v.sp_peak_netzladen
        };
    });

    /* ---------- Preisoptimierung am Spotmarkt (#38) ---------- */
    var STAND_PREIS = '2026-12-15';
    function preisAn(s) { return aktiv(s) && !!P.getValue(s, 'sp_strat_preis'); }

    /** Zyklenfestigkeit: Vollzyklen bis 80 % Restkapazität allein durch Zyklen (aus der zyklischen Alterung). */
    function zyklenfestigkeit(alterungZyk) {
        var a = Number(alterungZyk);
        return a > 0 ? 20 / a * 100 : Infinity;
    }
    /** Verschleißkosten je entladener kWh (ct/kWh) = Investition je kWh ÷ (Zyklenfestigkeit × Ladezustands-Spanne). */
    function verschleissCt(v) {
        var Z = zyklenfestigkeit(v.sp_alterung_zyk), sp = (Number(v.sp_soc_max) - Number(v.sp_soc_min)) / 100;
        if (!isFinite(Z) || !(sp > 0)) return 0;
        return Number(v.sp_invest_kwh) / (Z * sp) * 100;
    }
    function verschleissWerte(s) {
        var o = {};
        ['sp_alterung_zyk', 'sp_soc_max', 'sp_soc_min', 'sp_invest_kwh'].forEach(function (id) { o[id] = P.getValue(s, id); });
        // Kostenaufstellung (#33): kapazitätsabhängige Positionen (Batterie, Gehäuse) je kWh
        if (P.getValue(s, 'sp_invest_modus') === 'aufstellung' && root.PVCKosten) {
            var r = root.PVCKosten.speicher(Number(P.getValue(s, 'sp_kapazitaet')), Math.max(Number(P.getValue(s, 'sp_ladeleistung')), Number(P.getValue(s, 'sp_entladeleistung'))), s.kostenSpeicher);
            if (r) o.sp_invest_kwh = Math.round(r.kapazitaetEURkWh);
        }
        return o;
    }
    if (P && P.register) {
        P.registerGroups({ 'sp.preis': { label: 'Speicher – Preisoptimierung', tab: 'tab-speicher' } });
        P.register([
            {
                id: 'sp_preis_netzladen', group: 'sp.preis', label: 'Netzladung erlaubt', type: 'bool', category: 'stellschraube', default: true, wide: true,
                checkLabel: 'In günstigen Stunden aus dem Netz laden (ohne neue Jahreshöchstleistung)', relevant: preisAn, source: 'Gestaltungsvariante (entschieden am 15.12.2026)', asOf: STAND_PREIS,
                help: 'Ein: Der Speicher lädt in günstigen Stunden zusätzlich aus dem Netz, wenn der Abstand zur teuren Stunde die Schwelle übersteigt. Die Ladeleistung bleibt so begrenzt, dass keine neue Jahreshöchstleistung entsteht ' +
                    '(mit Peak Shaving: unter dessen Grenze). Aus dem Netz geladener Strom geht nie zurück ins Netz. Aus: nur PV-Überschuss.'
            },
            {
                id: 'sp_preis_min_spread', group: 'sp.preis', label: 'Mindest-Preisspread', unit: 'ct/kWh', type: 'number', step: 0.1, min: 0, max: 50,
                category: 'annahme', default: 1.0, relevant: preisAn, source: 'Annahme: Sicherheitsabschlag für Abweichungen vom Fahrplan (Ausgleichsenergie)', asOf: STAND_PREIS,
                help: 'Abstand je kWh, den eine Verschiebung über Verluste und Verschleiß hinaus mindestens bringen muss, bevor der Speicher sie fährt.'
            },
            {
                id: 'sp_preis_verschleiss', group: 'sp.preis', label: 'Verschleißkosten je kWh Durchsatz', unit: 'ct/kWh', type: 'number', step: 0.1, min: 0, max: 100,
                category: 'annahme', relevant: preisAn, asOf: STAND_PREIS,
                default: function (s) { return Math.round(verschleissCt(verschleissWerte(s)) * 10) / 10; },
                source: 'abgeleitet: Investition je kWh ÷ (Zyklenfestigkeit × Ladezustands-Spanne); Zyklenfestigkeit aus der zyklischen Alterung (Vollzyklen bis 80 % Restkapazität)',
                abgeleitet: function (s) {
                    var w = verschleissWerte(s), Z = zyklenfestigkeit(w.sp_alterung_zyk);
                    var de = function (x, n) { return Number(x).toLocaleString('de-DE', { maximumFractionDigits: n || 0 }); };
                    return isFinite(Z) ? 'Vorgabe: ' + de(w.sp_invest_kwh) + ' €/kWh ÷ (' + de(Z) + ' Vollzyklen × ' + de(Number(w.sp_soc_max) - Number(w.sp_soc_min)) + ' %) = ' +
                        de(verschleissCt(w), 1) + ' ct/kWh' : 'ohne zyklische Alterung kein Verschleiß';
                },
                help: 'Jede entladene kWh verbraucht einen Teil der Zyklenfestigkeit. Gilt für Verschiebungen aus dem Netz und – bei Preisoptimierung ohne Eigenverbrauch – auch für PV-Strom. ' +
                    'Die Vorgabe folgt Investition, zyklischer Alterung und Ladezustands-Spanne, solange kein eigener Wert eingetragen ist.'
            }
        ]);
    }

    /** Untergrenze des Ladezustands am Ende von Schritt i aus Reserve und Peak-Vorhalt (für den Fahrplan). */
    function preisUntergrenze(ctx, i) {
        var cfg = ctx.cfg, f = ctx.Emin;
        if (cfg.peak) f = Math.max(f, cfg.peak.vorhalt * ctx.K);
        if (cfg.reserve && ctx.res) {
            var x = ctx.pr.fake;          // eigenes Objekt (kein Prototyp von ctx – das bremst die Schrittschleife)
            x.res = ctx.res; x.i = i; x.k = i % ctx.spD; x.tag = Math.floor(i / ctx.spD);
            var l = STRATEGIE_RESERVE.lage(x);
            if (l.aktiv) f = Math.max(f, l.halten ? ctx.res.ziel : STRATEGIE_RESERVE.rampe(x));
        }
        return Math.min(f, ctx.Emax);
    }

    /**
     * Fahrplan der Preisoptimierung (dynamische Programmierung über den Ladezustand in
     * Stufen). Aufgestellt zu Jahresbeginn bis Tagesende und dann täglich um 12 Uhr bis
     * zum Ende des Folgetags – dann sind dessen Day-Ahead-Preise bekannt (ideale Vorschau
     * innerhalb dieses Horizonts). Je Stunde: Entladen in die eigene Last (Wert c_h + k),
     * Laden aus PV (entgangener Einspeiseerlös) oder Netz (c_h + k), jeweils mit Verschleiß
     * und Mindest-Preisspread als Schwelle; mit Eigenverbrauch ist PV-Laden frei.
     * k = Netzentgelt-Arbeitspreis + Steuern/Umlagen je kWh (fallen bei Netzladung an und
     * werden beim Entladen vermieden – netto zählen nur die Verluste).
     */
    function tagesFahrplan(ctx) {
        var cfg = ctx.cfg, pr = cfg.preis, d = ctx.d, X = ctx.pr, dt = ctx.dt, spH = ctx.spH, spD = ctx.spD;
        var n = d.last.length, i0 = ctx.i;
        var ende = Math.min(n, (ctx.tag + (ctx.k >= 12 * spH ? 2 : 1)) * spD);
        var H = Math.min(X.ziel.length, Math.ceil((ende - i0) / spH));
        var N = X.N, lv = X.lv, ec = ctx.ec, ed = ctx.ed, Emin = ctx.Emin, k = pr.nebenkostenCt || 0;
        var wAC = (pr.verschleissCt || 0) * ec + (pr.minSpreadCt || 0);    // Schwelle je geladener kWh (AC)
        var cFrei = pr.ev ? 0 : wAC;
        var nc = pr.wertCt.length, ne = pr.erloesCt ? pr.erloesCt.length : 0;
        var h, a, j;
        X.start = i0; X.H = H; X.plaene++;
        for (h = 0; h < H; h++) {
            var dR = 0, pR = 0, pF = 0, gR = 0, fl = Emin, hG = -1;
            for (var q = 0; q < spH; q++) {
                var i = i0 + h * spH + q;
                if (i >= ende) break;
                hG = Math.floor(i / spH);
                var L = d.last[i] > 0 ? d.last[i] : 0, G = d.pv[hG] || 0;
                if (L >= G) {
                    var D0 = L - G;
                    dR += Math.min(D0, cfg.Pe) * dt;
                    if (pr.netzladen) gR += Math.max(0, Math.min(cfg.Pl, X.cap - D0)) * dt;
                } else {
                    var U0 = G - L, lp = Math.min(U0, cfg.Pl);
                    pR += lp * dt; pF += Math.min(lp, Math.max(0, U0 - ctx.grenze)) * dt;   // über der Einspeisegrenze: ohnehin abgeregelt
                }
                var f = preisUntergrenze(ctx, i);
                if (f > fl) fl = f;
            }
            X.dR[h] = dR; X.pR[h] = pR; X.pF[h] = pF; X.gR[h] = gR; X.fl[h] = fl;
            X.c[h] = hG >= 0 ? pr.wertCt[hG % nc] : 0;
            X.e[h] = hG >= 0 && ne ? pr.erloesCt[hG % ne] : 0;
        }
        // rückwärts: Wert V[a] des Ladezustands a am Stundenbeginn bis zum Horizontende (Restwert 0)
        var V = X.V, Vn = X.Vn, rew = X.rew, wahl = X.wahl, NEG = -1e300;
        for (a = 0; a <= N; a++) V[a] = 0;
        var lvc = lv / ec, lvd = lv * ed;
        for (h = H - 1; h >= 0; h--) {
            var c = X.c[h], wertEnt = c + k, kostNetz = c + k + wAC, kostPV = X.e[h] + cFrei;
            var pF = X.pF[h], pR = X.pR[h], gR = X.gR[h], dR = X.dR[h];
            // Laden um j Stufen: erst abgeregelter PV-Überschuss, dann PV, dann Netz (je nach Leistungsgrenze der Stunde)
            var jAuf = 0, jAb = 0;
            rew[N] = 0;
            for (j = 1; j <= N; j++) {
                var ac = j * lvc;
                if (ac > pR + gR + 1e-9) break;
                var frei = ac < pF ? ac : pF, rest = ac - frei, pvl = rest < pR - pF ? rest : pR - pF, netz = rest - pvl;
                rew[N + j] = -(frei * cFrei + pvl * kostPV + netz * kostNetz) - 1e-6 * j;
                jAuf = j;
            }
            for (j = 1; j <= N; j++) {
                var ab = j * lvd;
                if (ab > dR + 1e-9) break;
                rew[N - j] = ab * wertEnt - 1e-6 * j;
                jAb = j;
            }
            var bmin = Math.max(0, Math.min(N, Math.ceil((X.fl[h] - Emin) / lv - 1e-9)));
            for (a = 0; a <= N; a++) {
                var best = a >= bmin ? V[a] : NEG, arg = a;
                var bLo = a - jAb > bmin ? a - jAb : bmin, bHi = a + jAuf < N ? a + jAuf : N;
                for (var b = bLo; b <= bHi; b++) {
                    var x = rew[b - a + N] + V[b];
                    if (x > best + 1e-9) { best = x; arg = b; }
                }
                if (best <= NEG) { best = V[a]; arg = a; }   // Untergrenze nicht erreichbar: halten (Reserve lädt selbst nach)
                Vn[a] = best; wahl[h * (N + 1) + a] = arg;
            }
            for (a = 0; a <= N; a++) V[a] = Vn[a];
        }
        // vorwärts ab dem aktuellen Ladezustand: Ziel je Stunde, Entladestunden, geplante Netzladung
        var E0 = ctx.E, a0 = Math.max(0, Math.min(N, Math.round((E0 - Emin) / lv)));
        a = a0;
        for (h = 0; h < H; h++) {
            var bb = wahl[h * (N + 1) + a], jj = bb - a;
            var z = bb === 0 ? Emin : bb === N ? ctx.Emax : E0 + (bb - a0) * lv;
            X.ziel[h] = Math.max(Emin, Math.min(ctx.Emax, z));
            X.ent[h] = jj < 0 ? 1 : 0;
            var np = 0;
            if (jj > 0) {
                var ac2 = jj * lv / ec, frei2 = Math.min(ac2, X.pF[h]), pv2 = Math.min(ac2 - frei2, X.pR[h] - X.pF[h]);
                np = Math.max(0, ac2 - frei2 - pv2);
            }
            X.netz[h] = np;
            a = bb;
        }
    }

    var STRATEGIE_PREIS = {
        name: 'preis',
        aktiv: function (cfg) { return !!cfg.preis; },
        start: function (ctx) {
            var cfg = ctx.cfg, pr = cfg.preis, d = ctx.d, n = d.last.length, spH = ctx.spH;
            var cap = cfg.peak ? cfg.peak.zielKW : pr.capKW;
            if (cap === undefined || cap === null) {
                cap = 0;           // Jahreshöchstleistung „nur PV“: Netzladung darf sie nicht überschreiten
                for (var i = 0; i < n; i++) { var r = (d.last[i] > 0 ? d.last[i] : 0) - (d.pv[Math.floor(i / spH)] || 0); if (r > cap) cap = r; }
            }
            var nutz = ctx.Emax - ctx.Emin, proH = Math.min(cfg.Pl * ctx.ec, cfg.Pe / ctx.ed);
            var N = nutz > 1e-9 && proH > 0 ? Math.max(12, Math.min(48, Math.ceil(2 * nutz / proH))) : 0;
            var HM = 36, mon = [];
            for (var m = 0; m < 12; m++) mon.push({ netzKWh: 0, ladKWh: 0, ladP: 0, entKWh: 0, entP: 0 });
            ctx.pr = {
                cap: cap, N: N, lv: N ? nutz / N : 0, start: -1, H: 0, plaene: 0, netzJetzt: 0,
                ziel: new Float64Array(HM), ent: new Uint8Array(HM), netz: new Float64Array(HM),
                dR: new Float64Array(HM), pR: new Float64Array(HM), pF: new Float64Array(HM), gR: new Float64Array(HM), fl: new Float64Array(HM),
                c: new Float64Array(HM), e: new Float64Array(HM),
                wahl: new Int16Array(HM * (N + 1)), V: new Float64Array(N + 1), Vn: new Float64Array(N + 1), rew: new Float64Array(2 * N + 1),
                fake: { cfg: cfg, d: d, dt: ctx.dt, spD: ctx.spD, spH: spH, K: ctx.K, Emin: ctx.Emin, Emax: ctx.Emax, ec: ctx.ec, ed: ctx.ed, res: null, i: 0, k: 0, tag: 0 }, monate: mon, tageNetz: 0, netzTag: -1
            };
            ctx.preisZiel = undefined; ctx.preisEnt = false; ctx.preisStunde = -1;
        },
        untergrenze: function (ctx) {
            var X = ctx.pr;
            if (!X.N) return null;
            if (X.start < 0 || ctx.k === 12 * ctx.spH) tagesFahrplan(ctx);
            var rel = Math.floor((ctx.i - X.start) / ctx.spH);
            if (rel >= 0 && rel < X.H) { ctx.preisStunde = rel; ctx.preisZiel = X.ziel[rel]; ctx.preisEnt = X.ent[rel] === 1; }
            else { ctx.preisStunde = -1; ctx.preisZiel = undefined; ctx.preisEnt = false; }
            return null;
        },
        netzladung: function (ctx, E, D) {
            var X = ctx.pr, rel = ctx.preisStunde;
            if (!ctx.cfg.preis.netzladen || rel < 0 || !(X.netz[rel] > 1e-9)) return 0;
            var ziel = X.ziel[rel];
            if (E >= ziel - 1e-9) return 0;
            return Math.min((ziel - E) / ctx.ec / ctx.dt, X.netz[rel] / ctx.dt, Math.max(0, X.cap - D));
        },
        gebucht: function (ctx, l) {
            var X = ctx.pr;
            if (ctx.preisStunde >= 0) X.netz[ctx.preisStunde] = Math.max(0, X.netz[ctx.preisStunde] - l * ctx.dt);
            X.netzJetzt += l;
        },
        nachSchritt: function (ctx) {
            var X = ctx.pr, dt = ctx.dt, sp = ctx.cfg.preis.spotCt, h = ctx.h;
            var p = sp ? sp[h % sp.length] : 0;
            var mj = root.PVCPV ? root.PVCPV.MONAT_JE_STUNDE : null;
            var M = X.monate[mj ? mj[h % mj.length] : Math.min(11, Math.floor(h / 730))];
            var ln = X.netzJetzt; X.netzJetzt = 0;
            if (ln > 0) { M.netzKWh += ln * dt; if (X.netzTag !== ctx.tag) { X.netzTag = ctx.tag; X.tageNetz++; } }
            var lad = (ctx.ladPV || 0) + (ctx.ladNetz || 0);
            if (lad > 0) { M.ladKWh += lad * dt; M.ladP += lad * dt * p; }
            if (ctx.disPreis > 0) { M.entKWh += ctx.disPreis * dt; M.entP += ctx.disPreis * dt * p; }
        },
        ergebnis: function (ctx, r) {
            var X = ctx.pr, pr = ctx.cfg.preis, s = { netzKWh: 0, ladKWh: 0, ladP: 0, entKWh: 0, entP: 0 };
            var monate = X.monate.map(function (m) {
                Object.keys(s).forEach(function (key) { s[key] += m[key]; });
                var lp = m.ladKWh > 0 ? m.ladP / m.ladKWh : null, ep = m.entKWh > 0 ? m.entP / m.entKWh : null;
                return { netzladungKWh: m.netzKWh, ladungKWh: m.ladKWh, entladungKWh: m.entKWh, ladepreisCt: lp, entladepreisCt: ep, spreadCt: lp !== null && ep !== null ? ep - lp : null };
            });
            var lp0 = s.ladKWh > 0 ? s.ladP / s.ladKWh : null, ep0 = s.entKWh > 0 ? s.entP / s.entKWh : null;
            r.preis = {
                netzladungKWh: s.netzKWh, ladungKWh: s.ladKWh, entladungKWh: s.entKWh, tageMitNetzladung: X.tageNetz,
                ladepreisCt: lp0, entladepreisCt: ep0, spreadCt: lp0 !== null && ep0 !== null ? ep0 - lp0 : null, monate: monate,
                stufen: X.N, kappungKW: X.cap, fahrplaene: X.plaene,
                schwelle: { verschleissCt: pr.verschleissCt, minSpreadCt: pr.minSpreadCt, nebenkostenCt: pr.nebenkostenCt, wirkungsgrad: ctx.cfg.eta }
            };
        }
    };

    /**
     * Preis-Konfiguration aus den Parametern. o.preis kommt aus der Auswertung
     * (Stundenwerte, Einspeiseerlöse, Netz-Nebenkosten, Kappung); ohne o.preis werden
     * Stundenwerte aus dem Preismodell genommen. Beim Festpreis bleibt die Strategie aus.
     */
    api_erweitern.push(function (cfg, v, o) {
        if (!v.sp_strat_preis) return;
        var pi = o.preis;
        if (!pi) {
            var Pr = root.PVCPreise;
            if (!Pr) return;
            var b = Pr.energieBasis(v);
            if (b.modell === 'fest' || !b.spot) return;
            pi = { modell: b.modell, wertCt: b.stundenCt, spotCt: b.spot.werte, erloesCt: null, nebenkostenCt: 0 };
        }
        if (!pi.wertCt || pi.modell === 'fest') return;
        cfg.preis = {
            modell: pi.modell, wertCt: pi.wertCt, spotCt: pi.spotCt || null, erloesCt: pi.erloesCt || null, nebenkostenCt: Number(pi.nebenkostenCt) || 0, capKW: pi.capKW,
            netzladen: !!v.sp_preis_netzladen, minSpreadCt: Number(v.sp_preis_min_spread) || 0, verschleissCt: Number(v.sp_preis_verschleiss) || 0, ev: !!v.sp_strat_ev
        };
    });


    /**
     * Kleinste Grenze, die der Speicher übers Jahr sicher hält (Bisektion über die
     * Simulation; Ziel = Grenze, ohne Sicherheitsabstand). Profil-kW.
     */
    function kleinsteGrenze(d, cfg, opt) {
        opt = opt || {};
        var ohnePeak = simuliere(d, Object.assign({}, cfg, { peak: null }));
        var hi = ohnePeak.spitzeNachherKW, lo = 0;
        var n = d.last.length, spH = Math.round(1 / d.schrittH);
        for (var i = 0; i < n; i++) {                       // untere Schranke: Last − PV − Entladeleistung
            var r = (d.last[i] || 0) - (d.pv[Math.floor(i / spH)] || 0) - cfg.Pe;
            if (r > lo) lo = r;
        }
        function haelt(T) {
            var c = Object.assign({}, cfg, { peak: Object.assign({ vorhalt: cfg.socMax, netzladen: true }, cfg.peak || {}, { grenzeKW: T, zielKW: T }) });
            return simuliere(d, c).spitzeNachherKW <= T + 1e-6;
        }
        if (lo >= hi) return { grenzeKW: hi, ohneSpeicherKW: hi, iterationen: 0 };
        var it = 0, tol = opt.toleranzKW || Math.max(0.1, hi * 0.001);
        if (haelt(lo)) hi = lo;
        while (hi - lo > tol && it < 40) {
            var mid = (lo + hi) / 2;
            if (haelt(mid)) hi = mid; else lo = mid;
            it++;
        }
        return { grenzeKW: hi, ohneSpeicherKW: ohnePeak.spitzeNachherKW, iterationen: it };
    }

    /**
     * Spitzenstruktur für eine Zielreduktion (Ampel): Energie oberhalb der Schwelle,
     * Zahl und Dauer der Überschreitungsblöcke, größte Blockenergie (≈ nötige Kapazität).
     */
    function spitzenStruktur(werte, schrittH, reduktionKW, grundlastKW) {
        var n = werte.length, peak = 0;
        for (var i = 0; i < n; i++) if (werte[i] > peak) peak = werte[i];
        var schwelle = peak - reduktionKW;
        var energie = 0, bloecke = 0, maxDauer = 0, maxEnergie = 0, dauer = 0, eBlock = 0;
        for (var j = 0; j <= n; j++) {
            var x = j < n ? werte[j] - schwelle : -1;
            if (x > 0) { dauer += schrittH; eBlock += x * schrittH; energie += x * schrittH; }
            else if (dauer > 0) {
                bloecke++;
                if (dauer > maxDauer) maxDauer = dauer;
                if (eBlock > maxEnergie) maxEnergie = eBlock;
                dauer = 0; eBlock = 0;
            }
        }
        var aequivH = reduktionKW > 0 ? maxEnergie / reduktionKW : 0;     // volle Reduktionsleistung über … h
        var spread = peak > 0 ? (peak - (grundlastKW || 0)) / peak : 0;
        var ampel = aequivH <= 1 && spread >= 0.3 ? 'gruen' : aequivH <= 3 && spread >= 0.15 ? 'gelb' : 'rot';
        return { peakKW: peak, schwelleKW: schwelle, energieKWh: energie, bloecke: bloecke, maxDauerH: maxDauer, maxBlockKWh: maxEnergie,
            aequivalenteStunden: aequivH, spread: spread, ampel: ampel };
    }


    /* ---------- 2.500-h-Grenze und Peak-Dimensionierung (#23) ---------- */

    /**
     * Kapazität und Leistung, die nötig sind, um den Netzbezug auf T zu begrenzen
     * (ideale Prognose; unterhalb von T wird mit höchstens der Entladeleistung nachgeladen).
     * @param {Float64Array} netto  Netzbezug ohne Speicher [kW], Liegenschaftsmaßstab
     * @returns {{ inhaltKWh, leistungKW, energieUeberKWh }} inhaltKWh = nötiger Energieinhalt im Speicher
     */
    function bedarfFuerGrenze(netto, dt, T, eta) {
        var ec = Math.sqrt(eta), ed = Math.sqrt(eta), n = netto.length, i, P = 0, ueber = 0;
        for (i = 0; i < n; i++) { var x0 = netto[i] - T; if (x0 > P) P = x0; if (x0 > 0) ueber += x0 * dt; }
        var def = 0, maxDef = 0;
        for (i = 0; i < n; i++) {
            var x = netto[i] - T;
            if (x > 0) def += x * dt / ed;
            else if (def > 0) def = Math.max(0, def + Math.max(x, -P) * dt * ec);
            if (def > maxDef) maxDef = def;
        }
        return { inhaltKWh: maxDef, leistungKW: P, energieUeberKWh: ueber };
    }

    /**
     * Wirtschaftlich beste Peak-Grenze bei gleicher Arbeit (Netzbezug): Nutzen aus Netzkosten
     * (Knick bei P*) gegen Jahreskosten eines dafür bemessenen Speichers (vereinfacht ohne Zins).
     * @param {object} a { netto (kW, Liegenschaft), schrittH, netzbezugKWh, peakKW, v, tarif, umlagen }
     */
    function peakDimensionierung(a) {
        var N = root.PVCNetz, v = a.v, tarif = a.tarif;
        var eta = Number(v.sp_wirkungsgrad) / 100, spanne = Math.max(0.05, (Number(v.sp_soc_max) - Number(v.sp_soc_min)) / 100);
        var L = Math.max(1, Number(v.sp_lebensdauer)), betrieb = Number(v.sp_betrieb) / 100;
        var G = tarif.grenzeH || 2500, pStern = a.netzbezugKWh / G, peak = a.peakKW;
        var basis = N.netzkosten(a.netzbezugKWh, peak, tarif, a.umlagen, 0).summeEUR;
        var Tmin = peak * 0.4, schritte = 40, Ts = [];
        for (var k = 0; k <= schritte; k++) Ts.push(peak - (peak - Tmin) * k / schritte);
        if (pStern > Tmin && pStern < peak) Ts.push(pStern);
        Ts.sort(function (x, y) { return y - x; });
        var punkte = Ts.map(function (T) {
            var b = bedarfFuerGrenze(a.netto, a.schrittH, T, eta);
            var K = b.inhaltKWh / spanne;
            var invest = investition(K, b.leistungKW, v, a.kostenSpeicher).investEUR;
            var kostenA = invest / L + invest * betrieb;
            var verlust = b.energieUeberKWh * (1 / eta - 1);
            var nutzen = basis - N.netzkosten(a.netzbezugKWh + verlust, T, tarif, a.umlagen, 0).summeEUR;
            return { grenzeKW: T, reduktionKW: peak - T, kapazitaetKWh: K, leistungKW: b.leistungKW, investEUR: invest, kostenEURa: kostenA,
                nutzenEURa: nutzen, nettoEURa: nutzen - kostenA, benutzungsdauerH: (a.netzbezugKWh + verlust) / Math.max(1e-9, T) };
        });
        var best = punkte[0];
        punkte.forEach(function (q) { if (q.nettoEURa > best.nettoEURa + 1e-9) best = q; });
        var anP = null;
        punkte.forEach(function (q) { if (Math.abs(q.grenzeKW - pStern) < 1e-9) anP = q; });
        // Grenzkosten des Speichers je kW unterhalb von P* (nächster Rasterpunkt) gegen den Leistungspreis ab 2.500 h
        var grenzkostenUnterP = null, ix = anP ? punkte.indexOf(anP) : -1;
        if (ix >= 0 && ix + 1 < punkte.length) {
            var q1 = punkte[ix + 1];
            grenzkostenUnterP = (q1.kostenEURa - anP.kostenEURa) / Math.max(1e-9, anP.grenzeKW - q1.grenzeKW);
        }
        var empfehlung;
        if (best.reduktionKW < 1e-6) empfehlung = 'keins';
        else if (peak > pStern && best.grenzeKW < pStern - 1e-6) empfehlung = 'unter_grenze';
        else if (peak > pStern) empfehlung = 'bis_grenze';
        else empfehlung = 'oberhalb';
        return { grenzleistungKW: pStern, peakKW: peak, netzbezugKWh: a.netzbezugKWh, punkte: punkte, beste: best, anGrenze: anP, empfehlung: empfehlung, grenzkostenUnterPEURkW: grenzkostenUnterP,
            wertUnterEURkW: tarif.unter.lp, wertAbEURkW: tarif.ab.lp };
    }

    /**
     * Feldänderungen der Knöpfe „Beste Grenze übernehmen“ / „Grenze und Speichergröße übernehmen“ (#37),
     * damit die Oberfläche sie vorher anzeigen kann. Der Speicher regelt auf Grenze − Sicherheitsabstand,
     * deshalb wird die beste Grenze plus Sicherheitsabstand eingetragen. Größen werden nur vergrößert.
     * @param {object} v       P.getValues(state)
     * @param {object} beste   peakDimensionierung(...).beste
     * @param {boolean} groesse auch Kapazität und Leistung setzen
     * @returns {Array<{id,label,einheit,alt,neu,aendert}>}
     */
    function uebernahme(v, beste, groesse) {
        var sicherheit = Number(v.sp_peak_sicherheit) || 0;
        var liste = [
            { id: 'sp_strat_peak', label: 'Peak Shaving', einheit: '', alt: !!v.sp_strat_peak, neu: true },
            { id: 'sp_peak_modus', label: 'Vorgabe der Leistungsgrenze', einheit: '', alt: v.sp_peak_modus, neu: 'grenze' },
            { id: 'sp_peak_grenze', label: 'Leistungsgrenze Netzbezug', einheit: 'kW', alt: Number(v.sp_peak_grenze), neu: Math.ceil(beste.grenzeKW + sicherheit) }
        ];
        if (groesse) {
            liste.push(
                { id: 'sp_kapazitaet', label: 'Nennkapazität', einheit: 'kWh', alt: Number(v.sp_kapazitaet), neu: Math.max(Number(v.sp_kapazitaet), Math.ceil(beste.kapazitaetKWh / 10) * 10) },
                { id: 'sp_entladeleistung', label: 'Entladeleistung', einheit: 'kW', alt: Number(v.sp_entladeleistung), neu: Math.max(Number(v.sp_entladeleistung), Math.ceil(beste.leistungKW / 5) * 5) },
                { id: 'sp_ladeleistung', label: 'Ladeleistung', einheit: 'kW', alt: Number(v.sp_ladeleistung), neu: Math.max(Number(v.sp_ladeleistung), Math.ceil(beste.leistungKW / 5) * 5) });
        }
        liste.forEach(function (a) { a.aendert = a.alt !== a.neu; });
        return liste;
    }

    /**
     * Beispieltage für das Tagesdiagramm (#37): Tag mit der höchsten Entladung, sonnigster Tag
     * (höchster PV-Ertrag) und Tag der höchsten Netzbezugsspitze. Bei Gleichstand der erste Tag.
     * @param {object} a { schrittH, entladung (Reihe kW), netzbezug (Reihe kW), pv (8.760 h kW oder null) }
     * @returns {{entladung:number, sonnig:number, spitze:number, tage:number}} Tagesindex ab 0
     */
    function beispieltage(a) {
        var spD = Math.round(24 / a.schrittH), n = (a.entladung || a.netzbezug).length, tage = Math.floor(n / spD);
        var out = { entladung: 0, sonnig: 0, spitze: 0, tage: tage }, bE = -1, bS = -1, bP = -1;
        for (var d = 0; d < tage; d++) {
            var e = 0, p = 0, pv = 0, q;
            for (q = 0; q < spD; q++) {
                var i = d * spD + q;
                if (a.entladung) e += a.entladung[i];
                if (a.netzbezug && a.netzbezug[i] > p) p = a.netzbezug[i];
            }
            if (a.pv) for (q = 0; q < 24; q++) pv += a.pv[d * 24 + q] || 0;
            if (e > bE + 1e-9) { bE = e; out.entladung = d; }
            if (pv > bS + 1e-9) { bS = pv; out.sonnig = d; }
            if (p > bP + 1e-9) { bP = p; out.spitze = d; }
        }
        return out;
    }

    /** Meteorologische Quartale (#41): Winter = Dezember bis Februar (Dezember desselben Simulationsjahres). */
    var QUARTALE = {
        winter: { label: 'Winter (Dez–Feb)', monate: [12, 1, 2] },
        fruehling: { label: 'Frühling (Mär–Mai)', monate: [3, 4, 5] },
        sommer: { label: 'Sommer (Jun–Aug)', monate: [6, 7, 8] },
        herbst: { label: 'Herbst (Sep–Nov)', monate: [9, 10, 11] }
    };

    /**
     * Tagesindizes eines Quartals.
     * @param {string} key  winter | fruehling | sommer | herbst
     * @param {number} anzahl Tage im Jahr (Länge der Reihen)
     * @param {Array} [kalender] [{ monat (1–12) }] je Tag; ohne Kalender Monat aus dem Tag des Jahres (365 Tage)
     */
    function quartalsTage(key, anzahl, kalender) {
        var q = QUARTALE[key];
        if (!q) return [];
        var bis = [31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 366], out = [];
        for (var d = 0; d < anzahl; d++) {
            var m = kalender && kalender[d] ? kalender[d].monat : 1 + bis.filter(function (b) { return d >= b; }).length;
            if (q.monate.indexOf(m) >= 0) out.push(d);
        }
        return out;
    }

    /** Median einer Zahlenliste (bei gerader Anzahl Mittel der beiden mittleren Werte). */
    function median(werte) {
        var n = werte.length;
        if (!n) return null;
        var a = Array.prototype.slice.call(werte).sort(function (x, y) { return x - y; });
        return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
    }

    /**
     * Schwerpunkt eines Tagesgangs in Stunden (MEZ): Werte je Stunde gelten für [h, h+1),
     * gewichtet mit der Intervallmitte h + 0,5. null bei leerem Tagesgang.
     */
    function schwerpunktStunde(werte) {
        var s = 0, sw = 0, n = werte.length, dt = 24 / n;
        for (var i = 0; i < n; i++) { var x = werte[i] || 0; s += x; sw += x * (i + 0.5) * dt; }
        return s > 0 ? sw / s : null;
    }

    /** Quantil p (0–1) einer Zahlenliste, linear zwischen den Rangwerten (wie Excel QUANTIL.INKL). */
    function quantil(werte, p) {
        var n = werte.length;
        if (!n) return null;
        var a = Array.prototype.slice.call(werte).sort(function (x, y) { return x - y; });
        var r = p * (n - 1), i = Math.floor(r);
        return i + 1 < n ? a[i] + (a[i + 1] - a[i]) * (r - i) : a[i];
    }

    /**
     * Typischer Tag (#41): je Schritt des Tages der Median über die gewählten Tage,
     * für jede Reihe getrennt. Reihen unter `verteilung` (Ladezustand) bekommen statt
     * des Medians Mittelwert und Quartile: Der Ladezustand ist oft zweigeteilt (an vielen
     * Tagen leer, an anderen voll), sein Median klebt dann am Mindest-Ladezustand.
     * Reihen unter `mittelStunden` (PV) bekommen den Mittelwert je Stunde: Er ist glatt, enthält
     * keine zufälligen Wetterzacken einzelner Stunden und ergibt × Tage die Erzeugung des Quartals.
     * @param {object} a { tage: [Tagesindex], schritte: { name: Reihe je Schritt }, schrittH,
     *                     stunden: { name: Reihe je Stunde (8.760) }, verteilung: { name: Reihe je Schritt },
     *                     mittelStunden: { name: Reihe je Stunde (8.760) } }
     * @returns {{ tage: number, schritte: { name: number[] }, stunden: { name: number[24] },
     *             verteilung: { name: { mittel: number[], p25: number[], p75: number[] } }, mittelStunden: { name: number[24] } }}
     */
    function typischerTag(a) {
        var spD = Math.round(24 / a.schrittH), tage = a.tage, out = { tage: tage.length, schritte: {}, stunden: {}, verteilung: {}, mittelStunden: {} }, buf = new Array(tage.length);
        Object.keys(a.mittelStunden || {}).forEach(function (k) {
            var r = a.mittelStunden[k], z = [];
            for (var h = 0; h < 24; h++) {
                var sum = 0;
                for (var t = 0; t < tage.length; t++) sum += r[(tage[t] * 24 + h) % r.length] || 0;
                z.push(tage.length ? sum / tage.length : null);
            }
            out.mittelStunden[k] = z;
        });
        Object.keys(a.verteilung || {}).forEach(function (k) {
            var r = a.verteilung[k], z = { mittel: [], p25: [], p75: [] };
            for (var q = 0; q < spD; q++) {
                var sum = 0;
                for (var t = 0; t < tage.length; t++) { buf[t] = r[tage[t] * spD + q] || 0; sum += buf[t]; }
                z.mittel.push(tage.length ? sum / tage.length : null);
                z.p25.push(quantil(buf, 0.25));
                z.p75.push(quantil(buf, 0.75));
            }
            out.verteilung[k] = z;
        });
        Object.keys(a.schritte || {}).forEach(function (k) {
            var r = a.schritte[k], z = [];
            for (var q = 0; q < spD; q++) {
                for (var t = 0; t < tage.length; t++) buf[t] = r[tage[t] * spD + q] || 0;
                z.push(median(buf));
            }
            out.schritte[k] = z;
        });
        Object.keys(a.stunden || {}).forEach(function (k) {
            var r = a.stunden[k], z = [];
            for (var h = 0; h < 24; h++) {
                for (var t = 0; t < tage.length; t++) buf[t] = r[(tage[t] * 24 + h) % r.length] || 0;
                z.push(median(buf));
            }
            out.stunden[k] = z;
        });
        return out;
    }

    /** Netzbezug nach PV (ohne Speicher) im Liegenschaftsmaßstab. */
    function nettoReihe(prof, pv, faktorPV, skala) {
        var n = prof.werte.length, sph = Math.round(1 / prof.schrittH), r = new Float64Array(n);
        for (var i = 0; i < n; i++) r[i] = Math.max(0, prof.werte[i] - faktorPV * (pv[Math.floor(i / sph)] || 0)) / skala;
        return r;
    }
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
                r.wertJeKWhCt.toFixed(1).replace('.', ',') + ' ct. Die Differenz müsste der vermiedene Energiebezug abzüglich entgangener Einspeiseerlöse decken – die volle Bewertung mit Energiepreis und Einspeiseerlösen steht in Tab 6.');
        }
        return r;
    }

    var STRATEGIE_LABEL = { reserve: 'Reserve', peak: 'Peak Shaving', ev: 'Eigenverbrauch', preis: 'Preisoptimierung' };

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
     * Eingang der Preisoptimierung (#38): Stundenwerte c_h, Börsenpreise, entgangener
     * Einspeiseerlös je Stunde, Netz-Nebenkosten k je kWh (Arbeitspreis + Umlagen zum
     * Grenzsatz) und Kappung der Netzladung auf die Jahreshöchstleistung „nur PV“.
     */
    function preisEingang(v, basis, pv, a, nurPVmit, nurPV) {
        var Pr = root.PVCPreise, N = root.PVCNetz;
        var mw = Pr.marktwertSolar(basis.spot.werte, pv), erl = Pr.erloesFunktion(v, basis.spot, mw, false), e = new Float64Array(8760);
        for (var h = 0; h < 8760; h++) e[h] = erl(h);
        var k = a.netz ? N.grenzwerte(nurPVmit.netzbezugKWh, nurPVmit.hoechstleistungKW, a.netz.tarif, a.netz.umlagen).naechsteKWhCt : 0;
        return { modell: basis.modell, wertCt: basis.stundenCt, spotCt: basis.spot.werte, erloesCt: e, nebenkostenCt: k, capKW: nurPV.spitzeNachherKW };
    }

    /** Alterungsprüfung (#38): Zyklen bis zum Ersatz gegenüber der Zyklenfestigkeit. */
    function alterungsPruefung(v, vollzyklenA) {
        var Z = zyklenfestigkeit(v.sp_alterung_zyk), L = Math.max(1, Math.round(Number(v.sp_lebensdauer)));
        var bis = vollzyklenA * L;
        return {
            zyklenfestigkeit: Z, lebensdauerA: L, vollzyklenA: vollzyklenA, zyklenBisErsatz: bis,
            jahreBisZyklengrenze: vollzyklenA > 0 && isFinite(Z) ? Z / vollzyklenA : null,
            ueberschritten: isFinite(Z) && bis > Z
        };
    }

    /**
     * Speicher in der Energiebilanz: Jahr 1 mit Zeitreihen, Beitrag je Strategie
     * (kumulativ: Reserve → Peak → Eigenverbrauch → Preisoptimierung), Netzkosten ohne/mit,
     * Energiewert der Verschiebung, Stützjahre mit Alterung. Mit Preisoptimierung zusätzlich
     * der Betrieb ohne Preisoptimierung (Eigenverbrauch) als Vergleich und die Referenzjahre
     * der Börsenpreise.
     * @param {object} a { prof, v, erzeugung (oder null), liegenschaft, netz (oder null), grenzeKW, anlagen }
     */
    function auswertung(a) {
        var v = a.v, prof = a.prof, N = root.PVCNetz, M = root.PVCMath, Pr = root.PVCPreise;
        var pv = a.erzeugung ? a.erzeugung.stunden : new Float64Array(8760);
        var d = { last: prof.werte, schrittH: prof.schrittH, pv: pv, grenzeKW: a.grenzeKW, tage: prof.tage };
        var profMax = 0;
        for (var pi = 0; pi < prof.werte.length; pi++) if (prof.werte[pi] > profMax) profMax = prof.werte[pi];
        // Bezugsgröße „nur PV“ (ohne Speicher); Peak-Reduktion bezieht sich auf deren Jahreshöchstleistung
        var nurPV = M.energiebilanz(prof.werte, prof.schrittH, pv, a.grenzeKW);
        var nurPVmit = mitWerte(nurPV, a.liegenschaft);
        var ko = { skala: a.liegenschaft.peakKW > 0 ? profMax / a.liegenschaft.peakKW : 1, peakKW: nurPVmit.hoechstleistungKW };
        // Bewertung der Energie (#38): Stundenwert je kWh – Grundlage für Verschiebung und Fahrplan
        var basis = Pr ? Pr.energieBasis(v, { last: prof.werte, schrittH: prof.schrittH, pvStunden: pv }) : null;
        if (basis) d.preisCt = basis.stundenCt;
        if (v.sp_strat_preis && basis && basis.modell !== 'fest' && basis.spot) ko.preis = preisEingang(v, basis, pv, a, nurPVmit, nurPV);
        var cfg = konfiguration(v, ko);
        var sim = simuliere(d, cfg, { reihen: true });
        var ohne = { netzbezugKWh: a.liegenschaft.verbrauchKWh, hoechstleistungKW: a.liegenschaft.peakKW };
        var vorteilNetz = function (m) { return a.netz ? N.vergleich(ohne, m, a.netz.tarif, a.netz.umlagen, v.netz_msb).vorteilEUR : 0; };
        var energieEUR = function (x) { return x && x.verschiebung ? x.verschiebung.wertCt / 100 : 0; };      // gegenüber „nur PV“
        var zeitEUR = function (x) { return basis && x && x.verschiebung ? Pr.zeitwertCt(x.verschiebung, basis) / 100 : 0; };
        var out = { cfg: cfg, sim: sim, kosten: kosten(v, a.kostenSpeicher), mit: mitWerte(sim, a.liegenschaft) };
        out.nurPV = { sim: nurPV, mit: nurPVmit };
        out.basis = basis ? { modell: basis.modell, refCt: basis.refCt, mischCt: basis.mischCt, aufschlagCt: basis.aufschlagCt, spotJahr: basis.spot ? basis.spot.jahr : null } : null;
        if (a.netz) {
            out.vergleich = N.vergleich(ohne, out.mit, a.netz.tarif, a.netz.umlagen, v.netz_msb);
            out.nurPV.vergleich = N.vergleich(ohne, out.nurPV.mit, a.netz.tarif, a.netz.umlagen, v.netz_msb);
            out.speicherVorteilEUR = out.vergleich.vorteilEUR - out.nurPV.vergleich.vorteilEUR;
        }
        out.speicherEnergieEUR = energieEUR(sim);
        out.speicherZeitEUR = zeitEUR(sim);
        // Vergleich ohne Preisoptimierung: gleicher Speicher im Eigenverbrauch
        var cEV = null, simEV = null;
        if (cfg.preis) {
            cEV = Object.assign({}, cfg, { preis: null, ev: cfg.ev || { prognose: !!v.sp_ev_prognose } });
            simEV = simuliere(d, cEV);
        }
        // Beitrag je Strategie: kumulativ Reserve → Peak → Eigenverbrauch → Preisoptimierung
        var alle = ['reserve', 'peak', 'ev', 'preis'];
        var reihenfolge = alle.filter(function (k) { return cfg[k]; });
        var vorher = { sim: nurPV, vorteil: out.nurPV.vergleich ? out.nurPV.vergleich.vorteilEUR : 0, mit: out.nurPV.mit, energie: 0 };
        out.beitraege = reihenfolge.map(function (k, idx) {
            var c = Object.assign({}, cfg);
            alle.forEach(function (x) { if (reihenfolge.indexOf(x) > idx) c[x] = null; });
            var sk = idx === reihenfolge.length - 1 ? sim : (k === 'ev' && cfg.preis ? simEV : simuliere(d, c));
            var mk = mitWerte(sk, a.liegenschaft);
            var vk = vorteilNetz(mk), ek = energieEUR(sk);
            var b = {
                strategie: k, label: STRATEGIE_LABEL[k],
                eigenverbrauchPlusKWh: sk.eigenverbrauchKWh - vorher.sim.eigenverbrauchKWh,
                netzbezugMinusKWh: vorher.sim.netzbezugKWh - sk.netzbezugKWh,
                spitzeMinusKW: vorher.mit.hoechstleistungKW - mk.hoechstleistungKW,
                entladungKWh: k === 'peak' ? sk.entladungPeakKWh : k === 'ev' ? sk.entladungEVKWh : k === 'preis' ? sk.entladungPreisKWh : 0,
                vorteilEUR: vk - vorher.vorteil,
                energieEUR: ek - vorher.energie
            };
            b.gesamtEUR = b.vorteilEUR + b.energieEUR;
            vorher = { sim: sk, vorteil: vk, mit: mk, energie: ek };
            return b;
        });
        out.alterung = alterungsPruefung(v, sim.vollzyklen);
        out.kennzahlen = kennzahlenEV(out, v);
        if (out.alterung.ueberschritten) {
            var al = out.alterung, de = function (x) { return Math.round(x).toLocaleString('de-DE'); };
            out.kennzahlen.hinweise.push('Mit rund ' + de(al.vollzyklenA) + ' Vollzyklen im Jahr erreicht der Speicher die angenommene Zyklenfestigkeit (≈ ' + de(al.zyklenfestigkeit) +
                ' Vollzyklen bis 80 % Restkapazität) schon nach etwa ' + de(al.jahreBisZyklengrenze) + ' Jahren – vor dem Ersatz nach ' + de(al.lebensdauerA) +
                ' Jahren. Die Stützjahre rechnen mit der gealterten Kapazität; Garantiebedingungen (Zyklen, Durchsatz) und Lebensdauer prüfen.');
        }
        out.skala = ko.skala;
        out.daten = d;
        // Peak Shaving (#17): Spitzenstruktur (Ampel) und Wert der Spitzenreduktion
        if (cfg.peak) {
            var red = Math.max(1, nurPVmit.hoechstleistungKW - cfg.peak.grenzeLiegenschaftKW) * ko.skala;
            var netto = new Float64Array(prof.werte.length), sph = Math.round(1 / prof.schrittH);
            for (var ni = 0; ni < netto.length; ni++) netto[ni] = Math.max(0, prof.werte[ni] - (pv[Math.floor(ni / sph)] || 0));
            out.peakStruktur = spitzenStruktur(netto, prof.schrittH, red, Number(v.lg_grundlast) * ko.skala);
            out.peakStruktur.belastbar = prof.quelle === 'lastgang';
        }
        // 2.500-h-Grenze (#23): beste Peak-Grenze bei aktueller PV, Varianten mit mehr/weniger PV
        if (a.netz) {
            var lgK = a.liegenschaft, dimFuer = function (f, sk, mitPV) {
                return peakDimensionierung({ netto: nettoReihe(prof, pv, f, ko.skala), schrittH: prof.schrittH, netzbezugKWh: mitPV.netzbezugKWh,
                    peakKW: mitPV.hoechstleistungKW, v: v, tarif: a.netz.tarif, umlagen: a.netz.umlagen, kostenSpeicher: a.kostenSpeicher });
            };
            out.dimensionierung = dimFuer(1, ko.skala, nurPVmit);
            var kWp = a.erzeugung ? a.erzeugung.kWp : 0;
            if (kWp > 0) {
                out.variantenPV = [0, 0.5, 1, 1.5, 2].map(function (f) {
                    var pvF = pv.map(function (x) { return x * f; });
                    var bf = f === 1 ? nurPV : M.energiebilanz(prof.werte, prof.schrittH, pvF, a.grenzeKW);
                    var mf = mitWerte(bf, lgK);
                    var dm = dimFuer(f, ko.skala, mf);
                    return { faktor: f, kWp: kWp * f, netzbezugKWh: mf.netzbezugKWh, hoechstleistungKW: mf.hoechstleistungKW,
                        grenzwerte: N.grenzwerte(mf.netzbezugKWh, mf.hoechstleistungKW, a.netz.tarif, a.netz.umlagen),
                        netzkostenEUR: N.netzkosten(mf.netzbezugKWh, mf.hoechstleistungKW, a.netz.tarif, a.netz.umlagen, v.netz_msb).summeEUR,
                        dimensionierung: { beste: dm.beste, anGrenze: dm.anGrenze, empfehlung: dm.empfehlung, grenzleistungKW: dm.grenzleistungKW } };
                });
            }
        }
        // Ausfallrisiko Peak Shaving (#23): Worst Case = Jahresspitze ohne Speicher
        if (cfg.peak && a.netz) {
            var bp = out.beitraege.filter(function (x) { return x.strategie === 'peak'; })[0];
            var vp = bp ? bp.vorteilEUR : 0, pA = Math.min(1, Math.max(0, Number(v.sp_peak_ausfall) / 100));
            out.peakRisiko = { ausfallP: pA, vorteilPeakEUR: vp, erwartungEUR: (1 - pA) * vp, worstCaseEUR: 0,
                speicherVorteilWorstEUR: (out.speicherVorteilEUR || 0) - vp };
        }
        // Kosten der Reserve (#16): gleiche Konfiguration ohne Reserve
        if (cfg.reserve) {
            var ohneRes = simuliere(d, Object.assign({}, cfg, { reserve: null }));
            var mo = mitWerte(ohneRes, a.liegenschaft);
            var vo = vorteilNetz(mo);
            out.reserveKosten = {
                entgangenerEigenverbrauchKWh: ohneRes.eigenverbrauchKWh - sim.eigenverbrauchKWh,
                netzladungKWh: sim.ladungNetzKWh,
                mehrNetzbezugKWh: sim.netzbezugKWh - ohneRes.netzbezugKWh,
                mehrkostenEUR: out.vergleich ? vo - out.vergleich.vorteilEUR : 0
            };
        }
        // Stützjahre: PV-Degradation und Speicheralterung (Ersatz nach Lebensdauer)
        var pvJahr = {};
        function pvIm(j) {
            if (j === 1 || !a.anlagen) return pv;
            if (!pvJahr[j]) pvJahr[j] = root.PVCPV.erzeugung(a.anlagen, { standortfaktor: Number(v.erz_standortfaktor) || 1, betriebsjahr: j }).stunden;
            return pvJahr[j];
        }
        function verlaufFuer(vX, simX, cfgX) {
            return M.STUETZJAHRE.map(function (j) {
                var K = kapazitaetImJahr(v, j, simX.vollzyklen);
                var sj = j === 1 ? simX : simuliere(Object.assign({}, d, { pv: pvIm(j) }), konfiguration(vX, Object.assign({}, ko, { kapazitaetKWh: K })),
                    { startE: simX.startE * K / Math.max(1e-9, cfgX.K) });
                var mj = mitWerte(sj, a.liegenschaft);
                return {
                    jahr: j, kapazitaetKWh: K, erzeugungKWh: sj.erzeugungKWh, eigenverbrauchKWh: sj.eigenverbrauchKWh, einspeisungKWh: sj.einspeisungKWh,
                    abregelungKWh: sj.abregelungKWh, netzbezugKWh: sj.netzbezugKWh, spitzeNachherKW: mj.hoechstleistungKW, vollzyklen: sj.vollzyklen,
                    entladungKWh: sj.entladungKWh, netzladungKWh: sj.ladungNetzKWh,
                    vorteilEUR: vorteilNetz(mj), zeitEUR: zeitEUR(sj)
                };
            });
        }
        if (M.STUETZJAHRE) out.verlauf = verlaufFuer(v, sim, cfg);
        if (cfg.preis) {
            var vEV = Object.assign({}, v, { sp_strat_preis: false, sp_strat_ev: true });
            var mEV = mitWerte(simEV, a.liegenschaft);
            out.ohnePreis = {
                titel: 'Eigenverbrauch (ohne Preisoptimierung)', cfg: cEV, sim: simEV, mit: mEV, kosten: out.kosten,
                vergleich: a.netz ? N.vergleich(ohne, mEV, a.netz.tarif, a.netz.umlagen, v.netz_msb) : null,
                speicherEnergieEUR: energieEUR(simEV), speicherZeitEUR: zeitEUR(simEV)
            };
            if (out.nurPV.vergleich && out.ohnePreis.vergleich) out.ohnePreis.speicherVorteilEUR = out.ohnePreis.vergleich.vorteilEUR - out.nurPV.vergleich.vorteilEUR;
            if (M.STUETZJAHRE) out.ohnePreis.verlauf = verlaufFuer(vEV, simEV, cEV);
            out.preisMehrwertEUR = (out.speicherEnergieEUR - out.ohnePreis.speicherEnergieEUR) + ((out.speicherVorteilEUR || 0) - (out.ohnePreis.speicherVorteilEUR || 0));
            out.alterungOhnePreis = alterungsPruefung(v, simEV.vollzyklen);
            // Referenzjahre der Börsenpreise (gleiches Preisniveau, anderer Stundenverlauf)
            out.preisJahre = Pr.spotJahre().map(function (jahr) {
                var gleich = Number(jahr) === Number(basis.spot.jahr);
                var vJ = Object.assign({}, v, { pr_spot_jahr: jahr });
                var bJ = gleich ? basis : Pr.energieBasis(vJ, { last: prof.werte, schrittH: prof.schrittH, pvStunden: pv });
                if (!bJ.spot) return null;
                var dJ = Object.assign({}, d, { preisCt: bJ.stundenCt });
                // Anfangsladezustand aus Jahr 1 übernehmen (ein Durchlauf statt zwei)
                var sP = gleich ? sim : simuliere(dJ, konfiguration(vJ, Object.assign({}, ko, { preis: preisEingang(vJ, bJ, pv, a, nurPVmit, nurPV) })), { startE: sim.startE });
                var sE = gleich ? simEV : simuliere(dJ, cEV, { startE: simEV.startE });
                var st = Pr.spreadStatistik(bJ.spot.werte);
                return {
                    jahr: Number(jahr), aktuell: gleich, mittelCt: bJ.spot.mittelCt, spread4hCt: st.spread4hCt, tagesspreadCt: st.tagesspreadCt,
                    vollzyklen: sP.vollzyklen, netzladungKWh: sP.preis ? sP.preis.netzladungKWh : 0, entladungKWh: sP.entladungPreisKWh,
                    spreadCt: sP.preis ? sP.preis.spreadCt : null,
                    mehrwertEUR: (energieEUR(sP) - energieEUR(sE)) + (vorteilNetz(mitWerte(sP, a.liegenschaft)) - vorteilNetz(mitWerte(sE, a.liegenschaft)))
                };
            }).filter(function (x) { return x; });
        }
        return out;
    }

    var api = {
        STAND: STAND,
        STRATEGIE_LABEL: STRATEGIE_LABEL,
        mitWerte: mitWerte,
        auswertung: auswertung,
        konfiguration: konfiguration,
        konfigurationErweitern: api_erweitern,   // fn(cfg, v, o) – Strategie-Parameter (#15–#17)
        strategien: [STRATEGIE_RESERVE, STRATEGIE_PEAK, STRATEGIE_PROGNOSE, STRATEGIE_PREIS], // Hooks: start, untergrenze, netzladung, gebucht, nachSchritt, ergebnis
        peakGrenzeKW: peakGrenzeKW,
        kleinsteGrenze: kleinsteGrenze,
        spitzenStruktur: spitzenStruktur,
        bedarfFuerGrenze: bedarfFuerGrenze,
        peakDimensionierung: peakDimensionierung,
        tagesSchwelle: tagesSchwelle,
        kennzahlenEV: kennzahlenEV,
        simuliere: simuliere,
        kosten: kosten,
        investition: investition,
        kapazitaetImJahr: kapazitaetImJahr,
        nutzbareKapazitaet: nutzbareKapazitaet,
        uebernahme: uebernahme,
        beispieltage: beispieltage,
        QUARTALE: QUARTALE,
        quartalsTage: quartalsTage,
        median: median,
        schwerpunktStunde: schwerpunktStunde,
        quantil: quantil,
        typischerTag: typischerTag,
        kapazitaetText: kapazitaetText,
        tagesFahrplan: tagesFahrplan,
        zyklenfestigkeit: zyklenfestigkeit,
        verschleissCt: verschleissCt,
        alterungsPruefung: alterungsPruefung,
        preisEingang: preisEingang
    };
    root.PVCSpeicher = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
