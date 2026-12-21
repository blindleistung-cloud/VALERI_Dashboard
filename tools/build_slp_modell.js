#!/usr/bin/env node
/*
 * tools/build_slp_modell.js – Modell-Lastprofile neuer Gebäude (#57)
 *
 * Erzeugt data/slp/gebaeude.json im Aufbau der BDEW-Standardlastprofile:
 * Winter/Übergang/Sommer × Werktag/Samstag/Sonntag × 96 Viertelstunden,
 * normiert auf 1.000 kWh/a (Werte in W).
 *
 * Die Profile sind MODELLPROFILE (parametrische Tagesgänge je Gebäudetyp),
 * keine amtlichen BDEW-Werte. Die amtlichen Tabellen lassen sich ohne
 * Codeänderung einsetzen: gleiche Struktur unter profile.<typ>.werte eintragen
 * (die Seite skaliert ohnehin auf den eingegebenen Jahresverbrauch).
 *
 * Aufruf: node tools/build_slp_modell.js   (schreibt JSON und .js-Spiegel)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ZIEL = path.join(ROOT, 'data', 'slp', 'gebaeude.json');
const STAND = '2026-12-21';

/* Tage je Jahreszeit und Tagtyp in einem typischen Jahr (für die Normierung auf 1.000 kWh/a). */
const TAGE = {
    winter: { werktag: 100, samstag: 20, sonntag: 20 },      // 01.11.–20.03.
    uebergang: { werktag: 73, samstag: 14, sonntag: 15 },    // 21.03.–14.05., 15.09.–31.10.
    sommer: { werktag: 88, samstag: 17, sonntag: 18 }        // 15.05.–14.09.
};
const ZEITEN = Object.keys(TAGE), TAGTYPEN = ['werktag', 'samstag', 'sonntag'];

/** Weiches Fenster: 0 außerhalb, 1 innerhalb von [von, bis], lineare Rampe der Breite r (h). */
function fenster(h, von, bis, r) {
    r = r || 1;
    if (h <= von - r / 2 || h >= bis + r / 2) return 0;
    if (h >= von + r / 2 && h <= bis - r / 2) return 1;
    return h < von + r / 2 ? (h - (von - r / 2)) / r : ((bis + r / 2) - h) / r;
}
/** Tagesgang aus Grundlast und Blöcken [von, bis, Höhe über Grundlast, Rampe]. */
function gang(grund, bloecke) {
    const out = [];
    for (let q = 0; q < 96; q++) {
        const h = q / 4 + 0.125;   // Viertelstundenmitte
        let p = grund;
        (bloecke || []).forEach(b => { p += b[2] * fenster(h, b[0], b[1], b[3]); });
        out.push(p);
    }
    return out;
}

const TYPEN = {
    buero: {
        label: 'Büro/Verwaltung', bdew: 'G1', kennwert: 30,
        bdewHinweis: 'G1 (Gewerbe werktags 8–18 Uhr) kommt am nächsten.',
        saison: { winter: 1.10, uebergang: 1.0, sommer: 0.92 },
        tage: {
            werktag: gang(0.30, [[7, 18, 0.70, 1.5], [11.5, 13.5, 0.05, 1]]),
            samstag: gang(0.30, [[8, 13, 0.15, 1]]),
            sonntag: gang(0.28)
        }
    },
    werkstatt: {
        label: 'Werkstatt', bdew: 'G1', kennwert: 40,
        bdewHinweis: 'G1 (Gewerbe werktags) bzw. G4 (Laden/Friseur) – Schichtbeginn früher.',
        saison: { winter: 1.08, uebergang: 1.0, sommer: 0.94 },
        tage: {
            werktag: gang(0.15, [[6, 15.5, 0.85, 1], [12, 12.75, -0.30, 0.5]]),
            samstag: gang(0.15, [[7, 12, 0.25, 1]]),
            sonntag: gang(0.13)
        }
    },
    unterkunft: {
        label: 'Unterkunft/Wohnheim', bdew: 'H0', kennwert: 25,
        bdewHinweis: 'H0 (Haushalt) kommt am nächsten; bei gemischter Nutzung G0.',
        saison: { winter: 1.15, uebergang: 1.0, sommer: 0.85 },
        tage: {
            werktag: gang(0.35, [[5.5, 8.5, 0.55, 1], [8.5, 16.5, 0.15, 1], [16.5, 22.5, 0.60, 1.5]]),
            samstag: gang(0.35, [[7, 10.5, 0.50, 1.5], [10.5, 17, 0.30, 1], [17, 23, 0.60, 1.5]]),
            sonntag: gang(0.35, [[7.5, 11, 0.50, 1.5], [11, 17, 0.35, 1], [17, 22.5, 0.60, 1.5]])
        }
    },
    kantine: {
        label: 'Kantine/Küche', bdew: 'G1', kennwert: 150,
        bdewHinweis: 'G1 (Gewerbe werktags); mit früher Zubereitung ähnlich G5 (Bäckerei mit Backstube).',
        saison: { winter: 1.05, uebergang: 1.0, sommer: 0.95 },
        tage: {
            werktag: gang(0.12, [[6, 10.5, 0.55, 1], [10.5, 14, 0.88, 0.5], [14, 15.5, 0.35, 0.5]]),
            samstag: gang(0.14),
            sonntag: gang(0.12)
        }
    },
    rechenzentrum: {
        label: 'Rechenzentrum/Serverraum', bdew: 'G3', kennwert: 1000,
        bdewHinweis: 'G3 (Gewerbe durchlaufend) kommt am nächsten.',
        saison: { winter: 0.97, uebergang: 1.0, sommer: 1.06 },
        tage: {
            werktag: gang(0.95, [[8, 18, 0.05, 2]]),
            samstag: gang(0.95),
            sonntag: gang(0.95)
        }
    },
    lager: {
        label: 'Lager/Halle', bdew: 'G1', kennwert: 10,
        bdewHinweis: 'G1 (Gewerbe werktags) kommt am nächsten.',
        saison: { winter: 1.20, uebergang: 1.0, sommer: 0.80 },
        tage: {
            werktag: gang(0.20, [[6, 18, 0.80, 1]]),
            samstag: gang(0.20, [[7, 12, 0.30, 1]]),
            sonntag: gang(0.20)
        }
    }
};

function profil(t) {
    const werte = {};
    let kwh = 0;
    ZEITEN.forEach(z => {
        werte[z] = {};
        TAGTYPEN.forEach(d => {
            werte[z][d] = t.tage[d].map(x => x * t.saison[z]);
            kwh += werte[z][d].reduce((a, x) => a + x, 0) * 0.25 * TAGE[z][d];
        });
    });
    const f = 1000 / kwh * 1000;   // W je 1.000 kWh/a
    ZEITEN.forEach(z => TAGTYPEN.forEach(d => { werte[z][d] = werte[z][d].map(x => Math.round(x * f * 10) / 10); }));
    return werte;
}

const out = {
    art: 'slp-gebaeude',
    einheit: 'W je 1.000 kWh/a (Viertelstundenmittel)',
    stand: STAND,
    quelle: 'Modellprofile (tools/build_slp_modell.js) im Aufbau der BDEW-Standardlastprofile – keine amtlichen BDEW-Werte',
    hinweis: 'Parametrische Tagesgänge je Gebäudetyp. Amtliche BDEW-Profile (z. B. G1, G3, H0) können in derselben Struktur eingesetzt werden; die Seite skaliert jedes Profil exakt auf den eingegebenen Jahresverbrauch.',
    jahreszeiten: {
        winter: { von: '11-01', bis: '03-20' },
        sommer: { von: '05-15', bis: '09-14' },
        uebergang: 'übrige Tage'
    },
    wieSonntag: ['12-24', '12-25', '12-26', '12-27', '12-28', '12-29', '12-30', '12-31'],
    wieSonntagHinweis: 'Gesetzliche Feiertage (Einstellung „Feiertage“) und die Tage 24.–31.12. gelten wie Sonntag.',
    profile: {}
};
Object.keys(TYPEN).forEach(k => {
    const t = TYPEN[k];
    out.profile[k] = {
        label: t.label,
        bdew: t.bdew,
        bdewHinweis: t.bdewHinweis,
        kennwertKWhM2a: t.kennwert,
        kennwertQuelle: 'Annahme – Orientierungswert je m² BGF, durch Planungswert ersetzen',
        quelle: 'Modellprofil ' + t.label,
        stand: STAND,
        werte: profil(t)
    };
});

fs.mkdirSync(path.dirname(ZIEL), { recursive: true });
fs.writeFileSync(ZIEL, JSON.stringify(out, null, 1) + '\n');
console.log('geschrieben: ' + path.relative(ROOT, ZIEL));
execFileSync(process.execPath, [path.join(__dirname, 'build_data_js.js')], { stdio: 'inherit' });
