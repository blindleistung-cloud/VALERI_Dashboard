/* Automatisch erzeugt aus data/netzentgelte/2026.json mit tools/build_data_js.js – nicht von Hand bearbeiten. */
(function (root) { (root.PVC_DATA = root.PVC_DATA || {})["netzentgelte/2026"] = {
 "schemaVersion": 1,
 "art": "netzentgelte",
 "jahr": 2026,
 "status": "endgueltig",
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
     "status": "endgueltig",
     "stand": "2026-01-01",
     "quelle": "Preisblatt Netzentgelte Strom, gültig ab 01.01.2026",
     "url": "https://www.e-dis-netz.de/content/dam/revu-global/e-dis-netz/dokumente/Preisblaetter_Netzentgelte_Strom_20260101.pdf",
     "hinweis": "Spaltenzuordnung (unter/ab 2.500 h) über die Knick-Probe bestätigt.",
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
     "status": "endgueltig",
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
     }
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
     "status": "endgueltig",
     "stand": "2026-01-01",
     "quelle": "Preisblätter Westnetz Strom, gültig ab 01.01.2026",
     "url": "https://www.westnetz.de/content/dam/revu-global/westnetz/documents/ueber-westnetz/unser-netz/netzentgelte-strom/preisblaetter-westnetz-strom-01-01-2026.pdf",
     "unter": {
      "ap": 5.71,
      "lp": 16.82
     },
     "ab": {
      "ap": 1.01,
      "lp": 134.32
     }
    },
    {
     "vnb": "Syna GmbH",
     "status": "endgueltig",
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
     }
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
     "status": "endgueltig",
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
     }
    },
    {
     "vnb": "Bayernwerk Netz GmbH",
     "status": "endgueltig",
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
     }
    },
    {
     "vnb": "Schleswig-Holstein Netz GmbH",
     "status": "endgueltig",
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
     }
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
     "status": "endgueltig",
     "stand": "2025-12-12",
     "quelle": "Endgültige Preise für die Nutzung des Stromverteilnetzes der Netze BW GmbH 2026",
     "url": "https://assets.ctfassets.net/xytfb1vrn7of/7eQvxehZzn3ECbR9rALmyD/ecc795b9dcd666ce1f53d9d04362a321/netzentgelte-strom-netze-bw-gmbh-2026.pdf",
     "hinweis": "Werte ab 2.500 h im endgültigen Preisblatt bestätigt; Werte unter 2.500 h aus dem vorläufigen Preisblatt (Okt. 2025), über die Knick-Probe plausibilisiert.",
     "unter": {
      "ap": 6.32,
      "lp": 16.61
     },
     "ab": {
      "ap": 1.06,
      "lp": 148.05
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
  ]
 }
}; })(typeof globalThis !== 'undefined' ? globalThis : this);
