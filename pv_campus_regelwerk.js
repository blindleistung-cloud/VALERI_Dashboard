/*
 * pv_campus_regelwerk.js – Einordnung Netzanschluss und Nachweise (#34)
 *
 * Reine Rechenfunktionen ohne DOM (in Node testbar). Aus der Konfiguration
 * (Teilanlagen, Speicher, Einspeisegrenze, weitere Erzeugung am selben
 * Verknüpfungspunkt) leitet das Modul ab:
 *   - ΣP_E,max (AC), P_AV,E (AC) und kWp (DC)
 *   - Klasse nach NELEV (mit/ohne Anlagenzertifikat) und Typ des Zertifikats nach VDE-AR-N 4110
 *   - Ausgabe der VDE-AR-N 4110 nach Inbetriebnahmejahr
 *   - nötige Nachweise und Einrichtungen, RfG-Typ, EEG-Schwellen (Information)
 *   - Abstände zu den Schwellen und Hebel, um unter einer Schwelle zu bleiben
 *
 * Alle Grenzwerte stehen in data/regelwerk/netzanschluss.json; die Logik
 * enthält keine fest verdrahteten Schwellen. Orientierung, keine Rechtsberatung.
 */
(function (root) {
    'use strict';
    var P = root.PVCParams;
    var STAND = '2026-12-17';

    if (P && P.register) {
        P.registerGroups({
            'ne.einordnung': { label: 'Einordnung Netzanschluss – weitere Anlagen am Verknüpfungspunkt', tab: 'tab-erzeugung' }
        });
        P.register([{
            id: 'ne_bestand_kw', group: 'ne.einordnung', label: 'Bestehende Erzeugung und Speicher am selben Verknüpfungspunkt', unit: 'kW AC',
            type: 'number', step: 10, min: 0, max: 100000, category: 'standort', default: 0,
            source: 'Eingabe (z. B. BHKW, Bestands-PV, weitere Speicher)', asOf: STAND,
            help: 'Installierte Wirkleistung weiterer Erzeugungseinheiten und Speicher hinter demselben Netzverknüpfungspunkt. Sie zählt bei der Kumulation nach NELEV und VDE-AR-N 4110 mit (ΣP_E,max).'
        }, {
            id: 'ko_nachweise', group: 'ne.einordnung', label: 'Kosten der Nachweise und Einrichtungen', type: 'select', category: 'stellschraube', default: 'auto',
            options: [
                { value: 'auto', label: 'automatisch, wenn eine Kostenaufstellung genutzt wird' },
                { value: 'ja', label: 'immer ansetzen' },
                { value: 'nein', label: 'nicht ansetzen' }
            ],
            source: 'Gestaltungsvariante; Preise data/kosten/nachweise.json', asOf: STAND,
            help: 'Anlagenzertifikat, Konformitätserklärung, EZA-Regler, P_AV,E-Überwachung und Prüfprotokoll, soweit die Einordnung sie verlangt – einmal je Liegenschaft in den Gesamtvarianten. Die Pauschalwerte je kWp enthalten sie nicht; deshalb automatisch nur mit Kostenaufstellung.'
        }]);
    }

    function daten() {
        var k = 'regelwerk/netzanschluss';
        return (root.PVCData && root.PVCData.get && root.PVCData.get(k)) || (root.PVC_DATA && root.PVC_DATA[k]) || null;
    }

    function de(x, n) {
        n = n === undefined ? 0 : n;
        return Number(x).toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n });
    }

    /** Ausgabe der VDE-AR-N 4110 für ein Inbetriebnahmejahr (Stichtag 1. Januar). */
    function ausgabeFuer(D, jahr) {
        var liste = (D && D.tar4110) || [];
        if (!liste.length) return null;
        var tag = Math.round(Number(jahr) || 0) + '-01-01';
        for (var i = 0; i < liste.length; i++) {
            var e = liste[i];
            if (e.gueltigAb <= tag && (!e.gueltigBis || tag <= e.gueltigBis)) return Object.assign({ stichtag: tag }, e);
        }
        var frueh = liste.slice().sort(function (a, b) { return a.gueltigAb < b.gueltigAb ? -1 : 1; })[0];
        return Object.assign({ stichtag: tag, vorGueltigkeit: tag < frueh.gueltigAb }, tag < frueh.gueltigAb ? frueh : liste[liste.length - 1]);
    }

    /** RfG-Typ aus ΣP_E,max (kW). */
    function rfgTyp(D, kW) {
        var t = null;
        (D.rfg && D.rfg.typen || []).forEach(function (x) { if (kW >= x.abKW) t = x.typ; });
        return t;
    }

    function einspeisegrenze(v, kWp) {
        var M = root.PVCMath;
        if (M && M.einspeisegrenzeKW) return M.einspeisegrenzeKW(v, kWp);
        var g = Number(v.lg_einspeisegrenze);
        return g >= 0 ? g : Infinity;
    }

    /** Leistungsgrößen der Konfiguration. */
    function groessen(anlagen, v) {
        var A = root.PVCPV;
        var akt = (anlagen || []).filter(function (a) { return a.aktiv && a.kWp > 0; });
        var pvAC = akt.reduce(function (s, a) { return s + (A ? A.acLeistung(a) : a.kWp); }, 0);
        var kWp = akt.reduce(function (s, a) { return s + a.kWp; }, 0);
        var spKW = v.sp_aktiv ? Math.max(0, Number(v.sp_entladeleistung) || 0) : 0;
        var bestand = Math.max(0, Number(v.ne_bestand_kw) || 0);
        var summe = pvAC + spKW + bestand;
        var grenze = einspeisegrenze(v, kWp);
        var pave = Math.min(grenze, summe);
        var jahre = akt.map(function (a) { return Number(a.ibnJahr) || 0; }).filter(function (j) { return j > 0; });
        var ibn = jahre.length ? Math.max.apply(null, jahre) : Number(v.preisjahr) || new Date().getFullYear();
        var kWpFF = akt.filter(function (a) { return a.typ === 'freiflaeche'; }).reduce(function (s, a) { return s + a.kWp; }, 0);
        return {
            anlagen: akt, pvAC: pvAC, kWp: kWp, kWpFreiflaeche: kWpFF, kWpGebaeude: kWp - kWpFF, speicherKW: spKW, bestandKW: bestand,
            summePEmax: summe, einspeisegrenzeKW: grenze, pAVE: pave, begrenzt: pave < summe - 1e-9, nulleinspeisung: grenze <= 0, ibnJahr: ibn
        };
    }

    /**
     * Klasse nach NELEV und VDE-AR-N 4110.
     * @returns {{id, zertifikat:boolean, typ:'A'|'B'|null, label, grund, regel}}
     */
    function klasse(D, g, tar) {
        var N = D.nelev, S = g.summePEmax, E = g.pAVE;
        if (S < N.typBabKW) {
            return { id: 'unter', zertifikat: false, typ: null, label: 'unter ' + de(N.typBabKW) + ' kW: Einheitenzertifikate nach VDE-AR-N 4105',
                grund: 'ΣP_E,max = ' + de(S) + ' kW < ' + de(N.typBabKW) + ' kW', regel: null };
        }
        for (var i = 0; i < N.ohneZertifikat.length; i++) {
            var r = N.ohneZertifikat[i];
            var untenOk = r.minInstalliertKW === undefined || S > r.minInstalliertKW;
            if (untenOk && S <= r.maxInstalliertKW && E <= r.maxEinspeisungKW) {
                return { id: r.id, zertifikat: false, typ: null, label: 'ohne Anlagenzertifikat', regel: r,
                    grund: 'ΣP_E,max = ' + de(S) + ' kW ≤ ' + de(r.maxInstalliertKW) + ' kW und P_AV,E = ' + de(E) + ' kW ≤ ' + de(r.maxEinspeisungKW) + ' kW (' + r.quelle + ')' };
            }
        }
        var grenzeS = Math.max.apply(null, N.ohneZertifikat.map(function (r) { return r.maxInstalliertKW; }));
        var grenzeE = Math.max.apply(null, N.ohneZertifikat.map(function (r) { return r.maxEinspeisungKW; }));
        var gruende = [];
        if (S > grenzeS) gruende.push('ΣP_E,max = ' + de(S) + ' kW > ' + de(grenzeS) + ' kW');
        if (E > grenzeE) gruende.push('P_AV,E = ' + de(E) + ' kW > ' + de(grenzeE) + ' kW');
        var typ = S > tar.zertifikatAUeberKW ? 'A' : 'B';
        return { id: 'zertifikat', zertifikat: true, typ: typ, label: 'Anlagenzertifikat ' + typ + ' erforderlich', regel: null,
            grund: gruende.join(' und ') };
    }

    /**
     * Einordnung des Netzanschlusses.
     * @param {Array}  anlagen  Teilanlagen
     * @param {object} v        Parameterwerte
     * @returns {null|object}   null, wenn die Regelwerksdaten fehlen
     */
    function einordnung(anlagen, v) {
        var D = daten();
        if (!D) return null;
        var g = groessen(anlagen, v);
        var tar = ausgabeFuer(D, g.ibnJahr);
        var N = D.nelev;
        var k = klasse(D, g, tar);
        var voll = g.summePEmax >= tar.vollAbKW;

        // Nachweise
        var nachweise = [];
        if (k.id === 'unter') nachweise.push({ id: 'einheiten', label: 'Einheiten- und Komponentenzertifikate nach VDE-AR-N 4105', quelle: 'VDE-AR-N 4110, Abschnitt 1' });
        else if (!k.zertifikat) k.regel.nachweise.forEach(function (t, i) { nachweise.push({ id: k.regel.id + '_' + i, label: t, quelle: k.regel.quelle }); });
        else {
            nachweise.push({ id: 'anlagenzertifikat', label: tar.zertifikate[k.typ], quelle: tar.ausgabe + ', Abschnitt 11.4; ' + N.mitZertifikat.quelle });
            nachweise.push({ id: 'konformitaet', label: 'Konformitätserklärung nach Inbetriebsetzung', quelle: tar.ausgabe + ', Abschnitt 11.5.4' });
        }
        if (g.begrenzt) nachweise.push({ id: 'pave', label: 'P_AV,E-Überwachung (Einspeisung am Verknüpfungspunkt überwachen und begrenzen)', quelle: N.pAVEUeberwachung.quelle });

        // Technische Einrichtungen nach VDE-AR-N 4110
        var einrichtungen = tar.anforderungen.filter(function (x) {
            if (x.wenn === 'zertifikat') return k.zertifikat;
            if (x.wenn === 'voll') return voll;
            if (x.wenn === 'speicher') return voll && g.speicherKW > 0;
            return false;
        }).map(function (x) { return { id: x.id, label: x.label, quelle: tar.ausgabe + (x.quelle ? ', ' + x.quelle : '') }; });

        // Hinweise
        var hinweise = [];
        if (g.nulleinspeisung && k.zertifikat) hinweise.push({ art: 'warn', text: N.nulleinspeisungHinweis });
        if (!tar.geprueft) hinweise.push({ art: 'warn', text: tar.ausgabe + ': Normtext lag nicht vor – Schwellen aus der Vorausgabe übernommen, Anforderungen laut öffentlicher Ankündigung. Vor der Planung prüfen.' });
        if (tar.vorGueltigkeit) hinweise.push({ art: 'info', text: 'Inbetriebnahme vor ' + tar.gueltigAb + ' – angezeigt ist die früheste hinterlegte Ausgabe.' });
        if (k.zertifikat && k.typ === 'B' && tar.stichtag > N.auflage.gueltigBis) hinweise.push({ art: 'info', text: N.auflage.text + ' (' + N.auflage.quelle + ').' });
        if (g.begrenzt) hinweise.push({ art: 'info', text: N.pAVEUeberwachung.text });

        // Schwellen mit Abstand (kW): Leistungsachse und Ampel
        var schwellen = [];
        // ueber: Grenze überschritten (bei `ab` schon erreicht); abstand: Reserve bis dahin
        function sw(id, label, groesse, grenze, wert, folge, quelle, art, ab) {
            var ueber = ab ? wert >= grenze : wert > grenze;
            var abstand = grenze - wert;
            schwellen.push({ id: id, label: label, groesse: groesse, einheit: groesse === 'kWp' ? 'kWp' : groesse === 'pAVE' ? 'kW Einspeisung' : 'kW AC',
                grenze: grenze, wert: wert, abstand: abstand, ueber: ueber, folge: folge, quelle: quelle, art: art || 'netz',
                ampel: ueber ? 'rot' : abstand <= Math.max(0.1 * grenze, 10) ? 'gelb' : 'gruen' });
        }
        sw('typB', 'VDE-AR-N 4110 in vollem Umfang ab ' + de(N.typBabKW) + ' kW', 'summePEmax', N.typBabKW, g.summePEmax, 'ab ' + de(N.typBabKW) + ' kW gilt die VDE-AR-N 4110 in vollem Umfang (RfG-Typ B)', tar.ausgabe + ', Abschnitt 1', 'netz', true);
        N.ohneZertifikat.forEach(function (r) {
            sw('nelev_' + r.id, 'NELEV ohne Anlagenzertifikat bis ' + de(r.maxInstalliertKW) + ' kW', 'summePEmax', r.maxInstalliertKW, g.summePEmax,
                r.id === 'bis270' ? 'darüber zusätzlich Prüfprotokoll Entkupplungsschutz' : 'darüber ist ein Anlagenzertifikat nötig', r.quelle);
        });
        sw('nelev_einspeisung', 'NELEV Einspeisung höchstens ' + de(N.ohneZertifikat[0].maxEinspeisungKW) + ' kW', 'pAVE', N.ohneZertifikat[0].maxEinspeisungKW, g.pAVE,
            'darüber ist ein Anlagenzertifikat nötig', N.ohneZertifikat[0].quelle);
        sw('zertifikatA', 'Anlagenzertifikat A über ' + de(tar.zertifikatAUeberKW) + ' kW', 'summePEmax', tar.zertifikatAUeberKW, g.summePEmax, 'darüber Anlagenzertifikat A statt B', tar.ausgabe + ', Abschnitt 11.4 / 11.6');
        (D.eeg.schwellen || []).forEach(function (e) {
            var wert = e.segment === 'erstes' ? g.kWpFreiflaeche : e.segment === 'zweites' ? g.kWpGebaeude : g.kWp;
            if (e.segment && !(wert > 0)) return;
            sw('eeg_' + e.id, 'EEG: ' + e.label + ' über ' + de(e.kWp) + ' kWp', 'kWp', e.kWp, wert, e.text + (e.geprueft ? '' : ' (Stand prüfen)'), e.quelle, 'eeg');
            schwellen[schwellen.length - 1].geprueft = e.geprueft !== false;
            if (g.nulleinspeisung) { schwellen[schwellen.length - 1].nichtRelevant = true; schwellen[schwellen.length - 1].ampel = 'grau'; }
        });

        // Nächste Schwelle bzw. nötige Verringerung für „ohne Anlagenzertifikat“
        var bisOhne = null;
        if (k.zertifikat) {
            var r500 = N.ohneZertifikat[N.ohneZertifikat.length - 1];
            bisOhne = { installiertKW: Math.max(0, g.summePEmax - r500.maxInstalliertKW), einspeisungKW: Math.max(0, g.pAVE - r500.maxEinspeisungKW),
                grenzeInstalliertKW: r500.maxInstalliertKW, grenzeEinspeisungKW: r500.maxEinspeisungKW };
        }
        function kleinste(f) {
            var kand = schwellen.filter(function (s) { return !s.ueber && !s.nichtRelevant && f(s); });
            kand.sort(function (a, b) { return a.abstand - b.abstand; });
            return kand[0] || null;
        }
        // Abstände zur nächsten Schwelle je Größe (kW AC, kW Einspeisung, kWp)
        var abstaende = {
            kWac: kleinste(function (s) { return s.groesse === 'summePEmax'; }),
            einspeisung: kleinste(function (s) { return s.groesse === 'pAVE'; }),
            kWp: kleinste(function (s) { return s.groesse === 'kWp'; })
        };
        var naechste = k.zertifikat ? null : kleinste(function (s) { return s.art === 'netz' && s.id !== 'zertifikatA'; });

        var kurz = k.zertifikat ? k.label : k.id === 'unter' ? 'kein Anlagenzertifikat (VDE-AR-N 4105)' : 'ohne Anlagenzertifikat';
        // Erläuterung ohne die Klasse selbst (Karte: neben dem Badge), Satz = Klasse + Erläuterung
        var erl = '';
        if (k.zertifikat) {
            erl = 'Weil ' + k.grund + '.';
            if (bisOhne && !(bisOhne.installiertKW > 0) && bisOhne.einspeisungKW > 0) erl += ' Mit einer Einspeisegrenze von höchstens ' + de(bisOhne.grenzeEinspeisungKW) + ' kW entfiele es.';
            else if (bisOhne && bisOhne.installiertKW > 0) erl += ' Ohne Zertifikat ginge es mit ' + de(Math.ceil(bisOhne.installiertKW)) + ' kW AC weniger' +
                (Math.min(g.einspeisegrenzeKW, bisOhne.grenzeInstalliertKW) > bisOhne.grenzeEinspeisungKW ? ' und einer Einspeisegrenze von höchstens ' + de(bisOhne.grenzeEinspeisungKW) + ' kW' : '') + '.';
        } else if (naechste) {
            erl = 'Noch ' + de(Math.floor(naechste.abstand)) + ' ' + naechste.einheit + ' bis ' + de(naechste.grenze) + ' kW – ' + naechste.folge + '.';
        }
        var satz = k.zertifikat ? k.label + ', w' + erl.slice(1) : kurz + '.' + (erl ? ' ' + erl : '');

        return {
            stand: D.stand, hinweis: D.hinweis, groessen: g, ausgabe: tar, klasse: k, kurz: kurz, satz: satz, erlaeuterung: erl,
            nachweise: nachweise, einrichtungen: einrichtungen, hinweise: hinweise, schwellen: schwellen,
            naechste: naechste, abstaende: abstaende, bisOhne: bisOhne, rfg: rfgTyp(D, g.summePEmax),
            eeg: { schwellen: schwellen.filter(function (s) { return s.art === 'eeg'; }), nichtRelevant: g.nulleinspeisung ? D.eeg.nulleinspeisung : null, quelle: D.eeg.quelle },
            flags: {
                zertifikat: k.zertifikat, zertifikat_a: k.zertifikat && k.typ === 'A', zertifikat_b: k.zertifikat && k.typ === 'B',
                pave: g.begrenzt, pruefprotokoll: k.id === 'bis500', eza_regler: k.zertifikat, voll: voll
            }
        };
    }

    /** Einordnung aus dem Zustand (Teilanlagen und Parameterwerte). */
    function einordnungNetzanschluss(state, v) {
        v = v || (P ? P.getValues(state) : {});
        return einordnung(state.anlagen, v);
    }

    /**
     * Hebel, um ohne Anlagenzertifikat auszukommen, mit Wirkung auf Ertrag und
     * Abregelung im ersten Jahr (Energiebilanz wie #13).
     * @param {object} E    Ergebnis von einordnung()
     * @param {object} ctx  { anlagen, v, prof: {werte, schrittH}, erzeugung, basis? (Energiebilanz der Konfiguration) }
     * @returns {Array<{id, text, machbar, wirkung:{ertragKWh, abregelungKWh, einspeisungKWh, eigenverbrauchKWh}|null}>}
     */
    function hebel(E, ctx) {
        if (!E || !E.bisOhne) return [];
        var A = root.PVCPV, M = root.PVCMath, g = E.groessen, b = E.bisOhne, v = ctx.v;
        var out = [];
        var basis = null;
        function bilanz(anlagen, grenze, erz) {
            if (!M || !ctx.prof || !ctx.prof.werte) return null;
            var e = erz || A.erzeugung(anlagen, { standortfaktor: Number(v.erz_standortfaktor) || 1 });
            var r = M.energiebilanz(ctx.prof.werte, ctx.prof.schrittH, e.stunden, grenze);
            return { ertragKWh: e.ertragKWh, abregelungKWh: r.abregelungKWh, einspeisungKWh: r.einspeisungKWh, eigenverbrauchKWh: r.eigenverbrauchKWh };
        }
        function wirkung(neu) {
            if (!neu) return null;
            if (!basis) basis = ctx.basis ? { ertragKWh: ctx.basis.erzeugungKWh, abregelungKWh: ctx.basis.abregelungKWh, einspeisungKWh: ctx.basis.einspeisungKWh, eigenverbrauchKWh: ctx.basis.eigenverbrauchKWh }
                : bilanz(ctx.anlagen, g.einspeisegrenzeKW, ctx.erzeugung);
            if (!basis) return null;
            return { ertragKWh: neu.ertragKWh - basis.ertragKWh, abregelungKWh: neu.abregelungKWh - basis.abregelungKWh,
                einspeisungKWh: neu.einspeisungKWh - basis.einspeisungKWh, eigenverbrauchKWh: neu.eigenverbrauchKWh - basis.eigenverbrauchKWh };
        }
        var grenzeE = b.grenzeEinspeisungKW;
        var mitGrenze = function (sNeu) { return Math.min(g.einspeisegrenzeKW, sNeu) > grenzeE; };

        // 1. Einspeisegrenze setzen (reicht, wenn die installierte Leistung unter der Schwelle liegt)
        if (!(b.installiertKW > 0) && b.einspeisungKW > 0) {
            out.push({ id: 'einspeisegrenze', machbar: true, text: 'Einspeisegrenze auf höchstens ' + de(grenzeE) + ' kW setzen (P_AV,E-Überwachung nötig)',
                wirkung: wirkung(bilanz(ctx.anlagen, Math.min(g.einspeisegrenzeKW, grenzeE))) });
            return out;
        }
        var dAC = b.installiertKW;
        // 2. DC/AC-Verhältnis erhöhen (gleiche Modulleistung, kleinere Wechselrichter)
        if (g.pvAC > dAC) {
            var f = (g.pvAC - dAC) / g.pvAC;
            var neu = g.anlagen.map(function (a) { return Object.assign({}, a, { dcac: Math.ceil(a.dcac / f * 100) / 100 }); });
            var maxDcac = Math.max.apply(null, neu.map(function (a) { return a.dcac; }));
            var acNeu = neu.reduce(function (s, a) { return s + A.acLeistung(a); }, 0);
            var sNeu = acNeu + g.speicherKW + g.bestandKW;
            var gr = mitGrenze(sNeu) ? grenzeE : g.einspeisegrenzeKW;
            out.push({ id: 'dcac', machbar: maxDcac <= 1.6, text: 'DC/AC-Verhältnis auf ' + de(maxDcac, 2) + ' erhöhen (Wechselrichter ' + de(g.pvAC) + ' → ' + de(acNeu) + ' kW AC)' +
                (gr !== g.einspeisegrenzeKW ? ', zusätzlich Einspeisegrenze ' + de(grenzeE) + ' kW' : '') + (maxDcac > 1.6 ? ' – über 1,6 kaum üblich' : ''),
                wirkung: wirkung(bilanz(neu, gr)) });
        }
        // 3. größte Teilanlage verkleinern
        var gross = g.anlagen.slice().sort(function (x, y) { return A.acLeistung(y) - A.acLeistung(x); })[0];
        if (gross && A.acLeistung(gross) > dAC) {
            var kWpNeu = Math.floor((A.acLeistung(gross) - dAC) * gross.dcac);
            var neu2 = g.anlagen.map(function (a) { return a === gross ? Object.assign({}, a, { kWp: kWpNeu }) : a; });
            var sNeu2 = neu2.reduce(function (s, a) { return s + A.acLeistung(a); }, 0) + g.speicherKW + g.bestandKW;
            var gr2 = mitGrenze(sNeu2) ? grenzeE : g.einspeisegrenzeKW;
            out.push({ id: 'kleiner', machbar: kWpNeu > 0, text: '„' + gross.name + '“ von ' + de(gross.kWp) + ' auf ' + de(kWpNeu) + ' kWp verkleinern' + (gr2 !== g.einspeisegrenzeKW ? ', zusätzlich Einspeisegrenze ' + de(grenzeE) + ' kW' : ''),
                wirkung: wirkung(bilanz(neu2, gr2)) });
        }
        // 4. Entladeleistung des Speichers begrenzen
        if (g.speicherKW > dAC) {
            out.push({ id: 'speicher', machbar: true, text: 'Entladeleistung des Speichers auf ' + de(Math.floor(g.speicherKW - dAC)) + ' kW begrenzen (installierte Leistung des Umrichters)', wirkung: null });
        }
        return out;
    }

    var api = {
        STAND: STAND,
        daten: daten,
        ausgabeFuer: ausgabeFuer,
        rfgTyp: rfgTyp,
        groessen: groessen,
        einordnung: einordnung,
        einordnungNetzanschluss: einordnungNetzanschluss,
        hebel: hebel
    };
    root.PVCRegelwerk = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
