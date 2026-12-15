/*
 * pv_campus_glossar.js – Begriffe der 2.500-h-Grenze und des Speichers (#37)
 *
 * Ein Glossar mit Formel, Bedeutung und Vorzeichen je Begriff sowie
 * Erklärungen mit Beispielen aus den aktuellen Zahlen. Die Oberfläche zeigt
 * sie als ⓘ-Hinweis an Kacheln und Tabellenzeilen (Tab 2 und Tab 4), als
 * ausklappbares Glossar im Speicher-Tab und im Report-Anhang.
 *
 * Reine Funktionen ohne DOM-Zugriff. Globales Objekt `PVCGlossar`.
 * Texte sind Klartext; die Oberfläche maskiert sie vor der Ausgabe.
 */
(function (root) {
    'use strict';

    var GRENZE_H = 2500;

    function nf(x, d) {
        if (x === null || x === undefined || !isFinite(x)) return '–';
        d = d || 0;
        return Number(x).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
    }
    /** Mit Vorzeichen (+/−), wie in der Tabelle der 2.500-h-Grenze. */
    function vz(x, d) {
        if (x === null || x === undefined || !isFinite(x)) return '–';
        return (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);
    }

    /* ------------------------------------------------------------------ */
    /* Begriffe                                                             */
    /* ------------------------------------------------------------------ */

    var BEGRIFFE = [
        {
            id: 'benutzungsdauer', gruppe: 'grenze', begriff: 'Benutzungsdauer h',
            formel: 'h = Netzbezug [kWh/a] ÷ Jahreshöchstleistung [kW]',
            bedeutung: 'So viele Stunden müsste die Liegenschaft mit ihrer höchsten Viertelstunde laufen, um den Jahresnetzbezug zu beziehen. ' +
                'Sie entscheidet über den Tarif: unter 2.500 h hoher Arbeits- und niedriger Leistungspreis, ab 2.500 h umgekehrt. PV-Eigenverbrauch zählt nicht zum Netzbezug.'
        },
        {
            id: 'grenzleistung', gruppe: 'grenze', begriff: 'Grenzleistung P*',
            formel: 'P* = Netzbezug [kWh/a] ÷ 2.500 h',
            bedeutung: 'Die Jahreshöchstleistung, bei der die Benutzungsdauer genau 2.500 h betrüge. ' +
                'Liegt die Spitze unter P*, ist h größer als 2.500 h: Es gilt der Tarif mit hohem Leistungspreis, jede kW Spitzenreduktion ist viel wert. ' +
                'Liegt die Spitze über P*, gilt der Tarif unter 2.500 h: Eine kW Spitzenreduktion bringt nur den niedrigen Leistungspreis.'
        },
        {
            id: 'abstandLeistung', gruppe: 'grenze', begriff: 'Abstand Spitze − P*',
            formel: 'Jahreshöchstleistung − P* [kW]',
            bedeutung: 'Wie weit die Spitze von der Grenzleistung entfernt ist.',
            vorzeichen: 'Positiv: Die Spitze liegt über P* (Tarif unter 2.500 h) – so viele kW Spitzenreduktion, bis die Grenze erreicht ist. ' +
                'Negativ: Die Spitze liegt bereits unter P* (Tarif ab 2.500 h).'
        },
        {
            id: 'abstandNetzbezug', gruppe: 'grenze', begriff: 'Abstand Netzbezug − Grenze',
            formel: 'Netzbezug − 2.500 h × Jahreshöchstleistung [kWh/a]',
            bedeutung: 'Wie viel Netzbezug noch entfallen kann, bevor die Benutzungsdauer die Grenze von 2.500 h erreicht.',
            vorzeichen: 'Positiv: Tarif ab 2.500 h – so viele kWh/a können noch entfallen (z. B. durch PV-Eigenverbrauch), bevor h unter 2.500 h fällt. ' +
                'Negativ: h liegt bereits unter 2.500 h.'
        },
        {
            id: 'naechsteKW', gruppe: 'grenze', begriff: 'Wert der nächsten kW Spitzenreduktion',
            formel: '= Leistungspreis des geltenden Tarifs [€/(kW·a)]',
            bedeutung: 'So viel Netzentgelt spart jede weitere kW, um die die Jahreshöchstleistung sinkt, solange der Tarif gleich bleibt. Umlagen und Steuern hängen nicht an der Leistung.'
        },
        {
            id: 'naechsteKWh', gruppe: 'grenze', begriff: 'Wert der nächsten kWh',
            formel: '= Arbeitspreis des geltenden Tarifs + Umlagen und Steuern zum Grenzsatz [ct/kWh]',
            bedeutung: 'So viel Netzentgelt, Umlagen und Steuern entfallen für jede weitere kWh, die nicht aus dem Netz bezogen wird. ' +
                'Grenzsatz: Beim Aufschlag für besondere Netznutzung zählt der Satz der Kategorie, in der die letzte kWh liegt (über 1 GWh Kategorie B). Der Energiepreis kommt in Tab 5 hinzu.'
        },
        {
            id: 'knick', gruppe: 'grenze', begriff: 'Knick, kein Sprung',
            formel: 'bei h = 2.500 h: Arbeitspreis + Leistungspreis ÷ 2.500 h ist in beiden Tarifen etwa gleich',
            bedeutung: 'An der Grenze kosten beide Tarife etwa gleich viel. Die Kostenkurve über der Jahreshöchstleistung knickt dort ab, sie springt nicht. ' +
                'Beim Überschreiten der Grenze ändert sich deshalb nicht der Betrag, sondern der Wert jeder weiteren kW und kWh.'
        },
        {
            id: 'peakGrenze', gruppe: 'speicher', begriff: 'Peak-Grenze',
            formel: 'Netzbezug ≤ Grenze [kW]; darüber entlädt der Speicher',
            bedeutung: 'Leistung, auf die Peak Shaving den Netzbezug begrenzt. Die Jahreshöchstleistung sinkt höchstens auf diesen Wert – und nur, wenn Inhalt und Entladeleistung des Speichers reichen.'
        },
        {
            id: 'nennkapazitaet', gruppe: 'speicher', begriff: 'Nennkapazität und nutzbare Kapazität',
            formel: 'nutzbar = Nennkapazität × (max. − min. Ladezustand)',
            bedeutung: 'Die Nennkapazität steht im Datenblatt und bestimmt den Preis (€/kWh). Genutzt wird nur der Bereich zwischen minimalem und maximalem Ladezustand. ' +
                'Die Alterung senkt die Nennkapazität Jahr für Jahr.'
        },
        {
            id: 'vorladeSoc', gruppe: 'speicher', begriff: 'Vorlade-Ladezustand',
            formel: 'Eigenverbrauch entlädt nicht unter diesen Ladezustand',
            bedeutung: 'Für Peak Shaving reservierte Energie: Der Speicher hält sie für die nächste Spitze bereit. Mit „Nachladen aus dem Netz“ wird sie unterhalb der Peak-Grenze aus dem Netz wiederhergestellt.'
        },
        {
            id: 'vollzyklen', gruppe: 'speicher', begriff: 'Vollzyklen',
            formel: 'Entladung [kWh/a] ÷ nutzbare Kapazität [kWh]',
            bedeutung: 'Wie oft der nutzbare Inhalt im Jahr rechnerisch einmal ganz entladen wird. Maß für die Auslastung und für die zyklische Alterung.'
        },
        {
            id: 'preisabstand', gruppe: 'speicher', begriff: 'Preisabstand (Spread)',
            formel: 'Börsenpreis beim Entladen − Börsenpreis beim Laden [ct/kWh], gewichtet mit der Energie',
            bedeutung: 'Was die Preisoptimierung je verschobener kWh am Spotmarkt gewinnt, bevor Verluste und Verschleiß abgehen. Er schwankt von Jahr zu Jahr – deshalb der Vergleich der Referenzjahre und das Szenario „Preisspread“.'
        },
        {
            id: 'fahrschwelle', gruppe: 'speicher', begriff: 'Fahrschwelle der Preisoptimierung',
            formel: 'Entladepreis × Wirkungsgrad > Ladepreis + Schwelle (Verschleiß + Mindest-Spread je geladener kWh) + Netzentgelt und Umlagen auf die Verluste',
            bedeutung: 'Der Speicher verschiebt nur, wenn der Preisabstand die Verluste, den Verschleiß und den eingestellten Mindest-Spread deckt. Darunter bleibt er für den Eigenverbrauch frei – zusätzliche Zyklen ohne Nutzen gibt es nicht.'
        },
        {
            id: 'netzladung', gruppe: 'speicher', begriff: 'Netzladung',
            formel: 'Laden aus dem Netz in günstigen Stunden, höchstens bis zur bisherigen Jahreshöchstleistung (bzw. Peak-Grenze)',
            bedeutung: 'Die geladene Energie trägt Netzentgelt-Arbeitspreis, Steuern und Umlagen – beim Entladen in die eigene Last werden sie wieder vermieden, netto zählen nur die Verluste. Eine Rückspeisung ins Netz gibt es nicht.'
        },
        {
            id: 'bhGrenze', gruppe: 'bemessung', begriff: 'Netzbezug begrenzen auf (Bemessungshilfe)',
            formel: 'Grenze mit dem höchsten Netto unter rund 40 geprüften Grenzen zwischen heutiger Spitze nach PV und 40 % davon',
            bedeutung: 'Ergebnis der Bemessungshilfe: Auf diese Leistung lohnt es sich am meisten, den Netzbezug zu begrenzen. Sie ist unabhängig vom eingestellten Speicher.'
        },
        {
            id: 'bhSpeicher', gruppe: 'bemessung', begriff: 'Benötigter Speicher (Bemessungshilfe)',
            formel: 'Leistung = Spitze − Grenze; Kapazität = größte Energie über der Grenze bis zum Nachladen ÷ √Wirkungsgrad ÷ Ladezustands-Spanne',
            bedeutung: 'Kleinster Speicher, der alle Spitzen über der Grenze abdeckt – mit idealer Lastkenntnis und Nachladen aus dem Netz unterhalb der Grenze. Ein realer Speicher braucht einen Sicherheitsabstand.'
        },
        {
            id: 'bhNetto', gruppe: 'bemessung', begriff: 'Netto (Bemessungshilfe)',
            formel: 'Netzkosten-Ersparnis − (Investition ÷ Lebensdauer + Investition × Betrieb %/a) [€/a]',
            bedeutung: 'Vereinfachter Jahresvorteil ohne Zins und ohne Eigenverbrauchsnutzen. Investition = Kapazität × €/kWh + Leistung × €/kW. Die volle Rechnung mit Zins und Energiepreisen steht in Tab 6.'
        },
        {
            id: 'bhGrenzkosten', gruppe: 'bemessung', begriff: 'Grenzkosten je kW unter P*',
            formel: 'zusätzliche Speicherkosten [€/a] ÷ zusätzliche kW Spitzenreduktion unterhalb von P*',
            bedeutung: 'Was die nächste kW unter P* an Speicher kostet. Lohnt sich, solange sie unter dem Leistungspreis ab 2.500 h liegt.'
        }
    ];
    var BY_ID = {};
    BEGRIFFE.forEach(function (b) { BY_ID[b.id] = b; });

    /* ------------------------------------------------------------------ */
    /* Beispiele mit aktuellen Zahlen                                       */
    /* ------------------------------------------------------------------ */

    /**
     * Beispiel zu einem Begriff aus den aktuellen Zahlen.
     * @param {string} id
     * @param {object} w { netzbezugKWh, hoechstleistungKW, grenzwerte (PVCNetz.grenzwerte), tarif, grenzeH,
     *                     nennKWh, socMinPct, socMaxPct, entladungKWh, nutzbarKWh, dm (peakDimensionierung) }
     * @returns {string} Beispieltext oder ''
     */
    function beispiel(id, w) {
        if (!w) return '';
        var G = w.grenzeH || (w.tarif && w.tarif.grenzeH) || GRENZE_H;
        var g = w.grenzwerte, E = w.netzbezugKWh, P = w.hoechstleistungKW, dm = w.dm;
        var hatNetz = g && isFinite(E) && isFinite(P) && P > 0;
        var tarifText = g ? (g.stufe === 'ab' ? 'Tarif ab 2.500 h' : 'Tarif unter 2.500 h') : '';
        var text = beispielText(id, w, G, g, E, P, dm, hatNetz, tarifText);
        return text && w.titel ? 'Spalte „' + w.titel + '“: ' + text : text;
    }

    function beispielText(id, w, G, g, E, P, dm, hatNetz, tarifText) {
        switch (id) {
            case 'benutzungsdauer':
                return hatNetz ? nf(E) + ' kWh ÷ ' + nf(P, 1) + ' kW = ' + nf(E / P) + ' h → ' + tarifText + '.' : '';
            case 'grenzleistung':
                return hatNetz ? nf(E) + ' kWh ÷ ' + nf(G) + ' h = ' + nf(E / G, 1) + ' kW. Die Spitze von ' + nf(P, 1) + ' kW liegt ' +
                    (P > E / G ? 'darüber → ' : 'darunter → ') + tarifText + '.' : '';
            case 'abstandLeistung':
                if (!hatNetz) return '';
                return nf(P, 1) + ' kW − ' + nf(E / G, 1) + ' kW = ' + vz(P - E / G, 1) + ' kW: ' +
                    (P - E / G > 0 ? 'So viel Spitzenreduktion bis zur Grenze.' : 'Die Spitze liegt bereits unter P*.');
            case 'abstandNetzbezug':
                if (!hatNetz) return '';
                var d = E - G * P;
                return nf(E) + ' kWh − ' + nf(G) + ' h × ' + nf(P, 1) + ' kW = ' + vz(d) + ' kWh/a: ' +
                    (d > 0 ? 'So viel Netzbezug kann noch entfallen, bevor der Tarif wechselt.' : 'Die Benutzungsdauer liegt bereits unter 2.500 h.');
            case 'naechsteKW':
                return g ? tarifText + ': Leistungspreis ' + nf(g.naechsteKWEURa, 2) + ' €/(kW·a) → 10 kW weniger Spitze sparen ' + nf(10 * g.naechsteKWEURa) + ' €/a.' : '';
            case 'naechsteKWh':
                return g ? 'Arbeitspreis ' + nf(g.naechsteKWhNetzentgeltCt, 2) + ' ct + Umlagen und Steuern ' + nf(g.naechsteKWhUmlagenCt, 2) + ' ct = ' + nf(g.naechsteKWhCt, 2) +
                    ' ct/kWh → 10.000 kWh weniger Netzbezug sparen ' + nf(g.naechsteKWhCt * 100) + ' €/a.' : '';
            case 'knick':
                if (!w.tarif || !w.tarif.ab || !w.tarif.unter) return '';
                var t = w.tarif;
                return 'Bei 2.500 h: unter ' + nf(t.unter.ap + t.unter.lp / G * 100, 2) + ' ct/kWh, ab ' + nf(t.ab.ap + t.ab.lp / G * 100, 2) +
                    ' ct/kWh (Arbeitspreis + Leistungspreis ÷ 2.500 h) – fast gleich.';
            case 'nennkapazitaet':
                if (!isFinite(w.nennKWh) || !isFinite(w.socMinPct) || !isFinite(w.socMaxPct)) return '';
                return nf(w.nennKWh) + ' kWh × (' + nf(w.socMaxPct) + ' % − ' + nf(w.socMinPct) + ' %) = ' + nf(nutzbareKapazitaet(w.nennKWh, w.socMinPct, w.socMaxPct)) + ' kWh nutzbar.';
            case 'vollzyklen':
                if (!isFinite(w.entladungKWh) || !(w.nutzbarKWh > 0)) return '';
                return nf(w.entladungKWh) + ' kWh ÷ ' + nf(w.nutzbarKWh) + ' kWh = ' + nf(w.entladungKWh / w.nutzbarKWh) + ' Vollzyklen im Jahr.';
            case 'preisabstand':
                if (!isFinite(w.entladepreisCt) || !isFinite(w.ladepreisCt) || w.entladepreisCt === null || w.ladepreisCt === null) return '';
                return nf(w.entladepreisCt, 2) + ' ct − ' + nf(w.ladepreisCt, 2) + ' ct = ' + nf(w.entladepreisCt - w.ladepreisCt, 2) + ' ct/kWh im Mittel des Jahres.';
            case 'fahrschwelle':
                if (!isFinite(w.schwelleCt) || !(w.eta > 0)) return '';
                return 'Bei 5 ct Ladepreis lohnt das Entladen ab (5 + ' + nf(w.schwelleCt, 2) + ') ct ÷ ' + nf(w.eta * 100) + ' % = ' +
                    nf((5 + w.schwelleCt) / w.eta, 1) + ' ct/kWh Börsenpreis (ohne Netzentgelt und Umlagen auf die Verluste).';
            case 'bhGrenze':
                if (!dm || !dm.beste) return '';
                return dm.beste.reduktionKW > 0 ? 'Heutige Spitze nach PV ' + nf(dm.peakKW, 1) + ' kW − ' + nf(dm.beste.reduktionKW, 1) + ' kW = ' + nf(dm.beste.grenzeKW, 1) + ' kW.'
                    : 'Bei diesen Kosten bringt keine Grenze unter der heutigen Spitze (' + nf(dm.peakKW, 1) + ' kW) ein positives Netto.';
            case 'bhSpeicher':
                if (!dm || !dm.beste || !(dm.beste.reduktionKW > 0)) return '';
                return 'Für die Grenze ' + nf(dm.beste.grenzeKW, 1) + ' kW: ' + nf(dm.beste.kapazitaetKWh) + ' kWh Nennkapazität und ' + nf(dm.beste.leistungKW) + ' kW Entladeleistung.';
            case 'bhNetto':
                if (!dm || !dm.beste) return '';
                return nf(dm.beste.nutzenEURa) + ' € − ' + nf(dm.beste.kostenEURa) + ' € = ' + nf(dm.beste.nettoEURa) + ' €/a.';
            case 'bhGrenzkosten':
                if (!dm || dm.grenzkostenUnterPEURkW === null || dm.grenzkostenUnterPEURkW === undefined) return '';
                return nf(dm.grenzkostenUnterPEURkW, 2) + ' €/(kW·a) gegen ' + nf(dm.wertAbEURkW, 2) + ' €/(kW·a) Leistungspreis ab 2.500 h → ' +
                    (dm.grenzkostenUnterPEURkW < dm.wertAbEURkW ? 'lohnt sich.' : 'lohnt sich nicht.');
            default:
                return '';
        }
    }

    /**
     * Erklärung eines Begriffs: Glossartext plus Beispiel aus den aktuellen Zahlen.
     * @returns {{id,begriff,formel,bedeutung,vorzeichen,beispiel}|null}
     */
    function erklaerung(id, w) {
        var b = BY_ID[id];
        if (!b) return null;
        return { id: b.id, begriff: b.begriff, formel: b.formel, bedeutung: b.bedeutung, vorzeichen: b.vorzeichen || '', beispiel: beispiel(id, w) };
    }

    /** Einzeiliger Klartext (z. B. für ein title-Attribut). */
    function alsText(e) {
        if (!e) return '';
        return [e.begriff + ': ' + e.formel, e.vorzeichen, e.beispiel ? 'Beispiel: ' + e.beispiel : ''].filter(Boolean).join(' · ');
    }

    /** Nutzbare Kapazität aus Nennkapazität und Ladezustands-Spanne (in %). */
    function nutzbareKapazitaet(nennKWh, socMinPct, socMaxPct) {
        return Math.max(0, Number(nennKWh) * (Number(socMaxPct) - Number(socMinPct)) / 100);
    }

    /** Begriffe einer oder mehrerer Gruppen ('grenze', 'speicher', 'bemessung'); ohne Angabe alle. */
    function glossar(gruppen) {
        if (!gruppen) return BEGRIFFE.slice();
        return BEGRIFFE.filter(function (b) { return gruppen.indexOf(b.gruppe) >= 0; });
    }

    /**
     * Leseanleitung zur Kostenkurve über der Jahreshöchstleistung (Tab 2 / Tab 4).
     * @param {object} w wie bei beispiel()
     * @returns {string[]} Sätze
     */
    function leseanleitung(w) {
        var g = w && w.grenzwerte, t = w && w.tarif;
        var out = [
            'Links von P* (Spitze kleiner als P*) ist die Benutzungsdauer größer als 2.500 h: hoher Leistungspreis' +
                (t ? ' (' + nf(t.ab.lp, 2) + ' €/(kW·a))' : '') + ' – jede kW weniger Spitze spart viel.',
            'Rechts von P* (Spitze größer als P*) ist sie kleiner als 2.500 h: niedriger Leistungspreis' +
                (t ? ' (' + nf(t.unter.lp, 2) + ' €/(kW·a))' : '') + ', dafür hoher Arbeitspreis – eine kW weniger Spitze spart wenig.',
            'Bei P* knickt die Kurve; sie springt nicht. Beide Tarife kosten dort etwa gleich viel.'
        ];
        if (g && isFinite(w.hoechstleistungKW)) {
            out.push('Heute: Spitze ' + nf(w.hoechstleistungKW, 1) + ' kW, P* = ' + nf(g.grenzleistungKW, 1) + ' kW → ' +
                (g.abstandLeistungKW > 0 ? 'rechts von P* (Tarif unter 2.500 h).' : 'links von P* (Tarif ab 2.500 h).'));
        }
        return out;
    }

    var api = {
        GRENZE_H: GRENZE_H,
        BEGRIFFE: BEGRIFFE,
        begriff: function (id) { return BY_ID[id] || null; },
        erklaerung: erklaerung,
        beispiel: beispiel,
        alsText: alsText,
        glossar: glossar,
        leseanleitung: leseanleitung,
        nutzbareKapazitaet: nutzbareKapazitaet
    };
    root.PVCGlossar = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
