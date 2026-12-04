/* Automatisch erzeugt aus data/netzentgelte/2027.json mit tools/build_data_js.js – nicht von Hand bearbeiten. */
(function (root) { (root.PVC_DATA = root.PVC_DATA || {})["netzentgelte/2027"] = {
 "schemaVersion": 1,
 "art": "netzentgelte",
 "jahr": 2027,
 "status": "vorlaeufig",
 "spannungsebene": "Mittelspannung",
 "netzsystem": "Jahresleistungspreissystem, Entnahme mit registrierender Leistungsmessung (RLM)",
 "grenzeBenutzungsdauerH": 2500,
 "einheiten": {
  "ap": "ct/kWh",
  "lp": "€/(kW·a)",
  "msb": "€/a"
 },
 "preisbasis": "netto (zzgl. Umsatzsteuer), ohne Umlagen, Steuern und Konzessionsabgabe",
 "methode": "Ungewichteter Mittelwert der Mittelspannungs-Preisblätter einer Stichprobe flächenmäßig großer Verteilnetzbetreiber je Regelzone; Bandbreite = Minimum/Maximum der Stichprobe. Arbeits- und Leistungspreis werden je Tarif (unter/ab 2.500 h) getrennt gemittelt, so bleibt der Knick an der 2.500-h-Grenze erhalten.",
 "stand": "2026-12-04",
 "bearbeitung": "Recherche der Preisblätter für den PV-Campus Analysator (Issue #9). Werte nach jedem Update mit „node tests/run.js netz“ prüfen (Knick-Probe).",
 "regelzonen": [
  {
   "id": "50hertz",
   "name": "50Hertz",
   "bundeslaender": "Berlin, Brandenburg, Hamburg, Mecklenburg-Vorpommern, Sachsen, Sachsen-Anhalt, Thüringen",
   "stichprobe": [
    {
     "vnb": "E.DIS Netz GmbH",
     "status": "vorjahr",
     "stand": "2026-01-01",
     "quelle": "Preisblatt Netzentgelte Strom, gültig ab 01.01.2026",
     "url": "https://www.e-dis-netz.de/content/dam/revu-global/e-dis-netz/dokumente/Preisblaetter_Netzentgelte_Strom_20260101.pdf",
     "hinweis": "Vorläufiges Preisblatt 2027 noch nicht erfasst – Werte 2026 übernommen (Preisblatt Netzentgelte Strom, gültig ab 01.01.2026).",
     "unter": {
      "ap": 2.51,
      "lp": 23.54
     },
     "ab": {
      "ap": 1.13,
      "lp": 58.11
     }
    },
    {
     "vnb": "Stromnetz Berlin GmbH",
     "status": "vorjahr",
     "stand": "2026-01-01",
     "quelle": "Preisblatt Stromnetz Berlin 2026, wiedergegeben von RWB Consulting (Sekundärquelle)",
     "url": "https://www.rwb-consulting.de/standorte/berlin/",
     "sekundaerquelle": true,
     "unter": {
      "ap": 4.19,
      "lp": 5.14
     },
     "ab": {
      "ap": 2.35,
      "lp": 51.13
     },
     "hinweis": "Vorläufiges Preisblatt 2027 noch nicht erfasst – Werte 2026 übernommen (Preisblatt Stromnetz Berlin 2026, wiedergegeben von RWB Consulting (Sekundärquelle))."
    }
   ]
  },
  {
   "id": "amprion",
   "name": "Amprion",
   "bundeslaender": "Nordrhein-Westfalen, Rheinland-Pfalz, Saarland sowie Teile von Hessen, Niedersachsen, Bayern und Baden-Württemberg",
   "stichprobe": [
    {
     "vnb": "Westnetz GmbH",
     "status": "vorlaeufig",
     "stand": "2026-10",
     "quelle": "Vorläufige Preisblätter Westnetz 2027, wiedergegeben von apollo-gs.com (Sekundärquelle)",
     "url": "https://apollo-gs.com/netzentgelte/westnetz/",
     "unter": {
      "ap": 5.57,
      "lp": 16.42
     },
     "ab": {
      "ap": 0.99,
      "lp": 130.92
     },
     "hinweis": "Vorläufig; Werte aus Sekundärquelle, mit dem Preisblatt auf westnetz.de abgleichen.",
     "sekundaerquelle": true
    },
    {
     "vnb": "Syna GmbH",
     "status": "vorjahr",
     "stand": "2026-01-01",
     "quelle": "Entgelte für den Zugang zum Stromverteilnetz der Syna GmbH 2026",
     "url": "https://www.syna.de/content/dam/syna-de/dokumente/netz/netzentgelte-strom/preisblaetter-strom-2026-syna-gmbh.pdf",
     "unter": {
      "ap": 7.05,
      "lp": 13.17
     },
     "ab": {
      "ap": 1.18,
      "lp": 159.73
     },
     "hinweis": "Vorläufiges Preisblatt 2027 noch nicht erfasst – Werte 2026 übernommen (Entgelte für den Zugang zum Stromverteilnetz der Syna GmbH 2026)."
    }
   ]
  },
  {
   "id": "tennet",
   "name": "TenneT",
   "bundeslaender": "Schleswig-Holstein, Niedersachsen, Bremen sowie große Teile von Hessen und Bayern",
   "stichprobe": [
    {
     "vnb": "Avacon Netz GmbH",
     "status": "vorjahr",
     "stand": "2025-10-07",
     "quelle": "Netzentgelte Strom – Preisblatt, gültig ab 01.01.2026",
     "url": "https://www.avacon-netz.de/content/dam/revu-global/avacon-netz/documents/netzentgelte-strom/2026/Preisbl%C3%A4tter_AVANG_Strom_01.01.2026.pdf",
     "unter": {
      "ap": 4.94,
      "lp": 14.87
     },
     "ab": {
      "ap": 0.8,
      "lp": 118.41
     },
     "hinweis": "Vorläufiges Preisblatt 2027 noch nicht erfasst – Werte 2026 übernommen (Netzentgelte Strom – Preisblatt, gültig ab 01.01.2026)."
    },
    {
     "vnb": "Bayernwerk Netz GmbH",
     "status": "vorjahr",
     "stand": "2026-01-01",
     "quelle": "Preisblatt Netzentgelte Strom 2026",
     "url": "https://www.bayernwerk-netz.de/content/dam/revu-global/bayernwerk-netz/files/netz/netzzugang/netzentgeltestrom/bayernwerk-preisblatt-netzentgelte-2026.pdf",
     "unter": {
      "ap": 4.01,
      "lp": 15.86
     },
     "ab": {
      "ap": 0.68,
      "lp": 99.17
     },
     "hinweis": "Vorläufiges Preisblatt 2027 noch nicht erfasst – Werte 2026 übernommen (Preisblatt Netzentgelte Strom 2026)."
    },
    {
     "vnb": "Schleswig-Holstein Netz GmbH",
     "status": "vorjahr",
     "stand": "2026-01-01",
     "quelle": "Preisblatt Netzentgelte Strom ab 01.01.2026 (final)",
     "url": "https://www.sh-netz.com/content/dam/revu-global/sh-netz/Documents/Schleswig-Holstein-Netz/Netzentgelte/Strom/Allgemeine-Netzentgelte/2026_netzentgelte/finale_netzentgelte_strom_ab_20260101.pdf",
     "unter": {
      "ap": 2.64,
      "lp": 17.21
     },
     "ab": {
      "ap": 1.19,
      "lp": 53.34
     },
     "hinweis": "Vorläufiges Preisblatt 2027 noch nicht erfasst – Werte 2026 übernommen (Preisblatt Netzentgelte Strom ab 01.01.2026 (final))."
    }
   ]
  },
  {
   "id": "transnetbw",
   "name": "TransnetBW",
   "bundeslaender": "Baden-Württemberg (überwiegend)",
   "stichprobe": [
    {
     "vnb": "Netze BW GmbH",
     "status": "vorlaeufig",
     "stand": "2026-10-26",
     "quelle": "Vorläufige Netzentgelte 2027 Strom Netze BW GmbH (Version 1.1)",
     "url": "https://assets.cdn.netze-bw.de/xytfb1vrn7of/7n2uyuVHCiQYxVweEU4nhE/a8227175b44afc1384beb9c3a535483b/vorlaeufige-netzentgelte-strom-2027-stand-20261026.pdf",
     "hinweis": "Vorläufig; unter Berücksichtigung des Bundeszuschusses zu den Übertragungsnetzkosten ermittelt.",
     "unter": {
      "ap": 6.29,
      "lp": 16.52
     },
     "ab": {
      "ap": 1.05,
      "lp": 147.45
     }
    }
   ]
  }
 ],
 "messstellenbetrieb": {
  "geltung": "bundesweit",
  "beschreibung": "Messstellenbetrieb einer RLM-Messung (Lastgangzähler mit Wandlern) in der Mittelspannung, je Messstelle und Jahr",
  "methode": "Ungewichteter Mittelwert veröffentlichter Preisblätter; regional nicht unterschieden, weil die Preise je Messstellenbetreiber stärker streuen als zwischen den Regelzonen.",
  "stichprobe": [
   {
    "msb": "Syna GmbH",
    "wert": 598.6,
    "stand": "2026-01-01",
    "quelle": "Preisblätter Strom 2026 Syna GmbH (Wandler und Kommunikationseinrichtung)",
    "url": "https://www.syna.de/content/dam/syna-de/dokumente/netz/netzentgelte-strom/preisblaetter-strom-2026-syna-gmbh.pdf"
   },
   {
    "msb": "SWM Infrastruktur GmbH & Co. KG",
    "wert": 491.6,
    "stand": "2026-01-01",
    "quelle": "Netzentgelte Strom 2026 – Netznutzung (MS, registrierende Messung)",
    "url": "https://www.swm-infrastruktur.de/dam/swm-infrastruktur/dokumente/strom/netzzugang-netznutzungsentgelte/preisblaetter-2026/strom-preisblatt-2026.pdf"
   },
   {
    "msb": "Stadtwerke Mengen",
    "wert": 561.69,
    "stand": "2026-01-01",
    "quelle": "Preisblatt Netznutzung Strom 2026 (RLM, Lastgangzähler MS)",
    "url": "https://www.mengen.de/sw-wAssets/docs/netznutzung/netzzugang/preisblaetter/02_preisblatt_nne_2026.pdf"
   },
   {
    "msb": "ESM Energie- und Wasserversorgung Selb-Marktredwitz",
    "wert": 610,
    "stand": "2025-10",
    "quelle": "Preisblatt Netznutzung Strom 2026 (vorläufig), Lastgangzählung MS",
    "url": "https://www.esm-selb.de/fileadmin/user_upload/Netz/Strom/ESM_Preisblatt_Netznutzung_Strom_2026_-_vorlaeufig.pdf"
   },
   {
    "msb": "eneREGIO GmbH",
    "wert": 745,
    "stand": "2025-12",
    "quelle": "Netzentgelte Strom eneREGIO GmbH Preisblatt 2026 V1.2 (Messstellenbetrieb MS)",
    "url": "https://www.eneregio.com/wp-content/uploads/2025/12/Netzentgelte-Strom-eneREGIO-GmbH-Preisblatt-2026-V1.2.pdf"
   }
  ],
  "hinweis": "Preise 2026 fortgeschrieben, bis die Preisblätter 2027 erfasst sind."
 },
 "hinweisJahr": "Vorläufige Preisblätter 2027 (Veröffentlichung um den 15.10.2026, Bundeszuschuss zu den Übertragungsnetzkosten noch unter Vorbehalt). Endgültige Werte erscheinen bis 01.01.2027 und können abweichen. Netzbetreiber ohne erfasstes Preisblatt 2027 gehen mit ihren Werten 2026 ein (Kennzeichen „vorjahr“)."
}; })(typeof globalThis !== 'undefined' ? globalThis : this);
