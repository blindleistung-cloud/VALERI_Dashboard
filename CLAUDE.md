# VALERI Dashboard – Arbeitsregeln für Claude

Statisches Web-Dashboard zur Wirtschaftlichkeitsbewertung energiebezogener Investitionen (DIN EN 17463), gehostet auf GitHub Pages: https://blindleistung-cloud.github.io/VALERI_Dashboard/

Aktuelles Vorhaben: Unterseite **PV-Campus Analysator** – Übersicht und Reihenfolge in Issue #1.

## Technische Leitplanken

- **Kein Build, keine Frameworks, kein npm.** Reines HTML/CSS/JavaScript, klassische `<script>`-Dateien (keine ES-Module), damit alles direkt auf GitHub Pages und per Doppelklick läuft.
- Bibliotheken nur per CDN, wie bestehend (Chart.js). Keine neuen Abhängigkeiten ohne Rückfrage.
- **Aufbau je Modul** wie beim Wärmepumpen-Modul (`heat-substitution.html`):
  - `*_math.js` – reine Rechenfunktionen, kein DOM-Zugriff, in Node testbar
  - Controller-Datei – Eingaben lesen, speichern, Berechnung anstoßen
  - `*_ui.js` – Rendering, Diagramme, Narrative
  - Tabs, Report-Ansicht, JSON-Export/-Import, Szenarien Likely/Worst/Best
- Persistenz je Modul unter eigenem `localStorage`-Key (PV-Campus: `valeri_pvc_inputs`, große Lastgänge in IndexedDB). Eingaben-JSON mit `schemaVersion`.
- Oberfläche und Texte **auf Deutsch**, Zahlen mit `de-DE` formatieren, Einheiten immer mit angeben.
- Statische Daten (Netzentgelte, PV-Profile) als JSON unter `data/`, per `fetch` geladen. Zu jeder JSON-Datei gibt es einen generierten `.js`-Spiegel (`node tools/build_data_js.js`), den `pv_campus_data.js` beim Öffnen per Doppelklick (`file://`) stattdessen lädt. JSON ist die Quelle, Spiegel nie von Hand ändern. Zur Laufzeit keine externen APIs außer optional der Energy-Charts-API (Börsenpreise).
- Bestehende Module (Startseite, Monte Carlo, Wärmepumpe) nur anfassen, wenn ein Issue es verlangt (v. a. #3).

## Fachliche Festlegungen PV-Campus

- **Netzanschluss immer Mittelspannung** (eigener Anschluss der Liegenschaft an die örtliche MS). Keine Auswahl der Spannungsebene; Datenschema hat trotzdem ein Feld `spannungsebene`.
- **Netzgebiet per Dropdown Regelzone** (50Hertz, Amprion, TenneT, TransnetBW) → belegt regionale **Durchschnittswerte der Verteilnetzbetreiber** vor. Solange Durchschnittswerte aktiv sind, deutlicher Hinweis in UI und Report: „Regionaler Durchschnitt – für ein belastbares Ergebnis das Preisblatt des zuständigen Verteilnetzbetreibers eintragen.“ Eigene VNB-Werte jederzeit möglich. Keine Postleitzahl-Logik.
- **Jahresleistungspreissystem:** Pro Netzbetreiber, Ebene und Jahr zwei Tarife mit je Arbeitspreis (ct/kWh) und Leistungspreis (€/kW·a).
  - Benutzungsdauer h = **Netzbezug** (ohne PV-Eigenverbrauch) / **Jahreshöchstleistung** (höchste ¼-Stunde)
  - h < 2.500 → Tarif mit hohem Arbeits-, niedrigem Leistungspreis; h ≥ 2.500 → umgekehrt
  - Die Kostenkurve hat bei 2.500 h einen **Knick, keinen Sprung** (beide Tarife dort ≈ gleich). So auch in UI-Texten darstellen.
- **Umlagen mit Staffel:** Aufschlag für besondere Netznutzung Kategorie A bis 1 GWh, Kategorie B darüber – eingesparte kWh zum Grenzsatz bewerten. Werte je Jahr versioniert, mit Quelle und Stand (2026: Stromsteuer 2,05 · KWKG 0,446 · Offshore 0,941 · Aufschlag A 1,559 / B 0,050 · Konzessionsabgabe Sondervertrag 0,11 ct/kWh).
- **PV-Ertrag:** Referenzstandort **Hannover**, Profile offline aus PVGIS erzeugt (`tools/`), als JSON im Repo; Stellschraube „Standortfaktor“ (Standard 1,00).
- **Parameter-Kategorien:** gesetzlich/gegeben · standortgegeben · Annahme · Stellschraube – jeder Wert mit Quelle und Stand, im Report ausgewiesen.
- Zinssatz: Kalkulationszins für WU nach § 7 BHO **oder** WACC wie auf der Startseite. Option „ohne Vorsteuerabzug“ (Bund).

## Referenzwerte (müssen als Tests grün sein)

| Fall | Erwartung |
|---|---|
| Netzentgelt 2.200.000 kWh / 690 kW, MS-Folienwerte (0,82 ct + 139,46 €/kW·a ab 2.500 h; 5,64 ct + 19,02 €/kW·a darunter) | 114.267,40 € (3.188 h) |
| dto. 1.200.000 kWh / 690 kW | 80.803,80 € (1.739 h) |
| dto. 1.200.000 kWh / 480 kW | ≈ 76.800 € (Grenze 2.500 h) |
| dto. 1.200.000 kWh / 400 kW | 65.624,00 € |
| Investgrenze Folienszenario: 1.250 kWp, 1.000 kWh/kWp, 80 % EV, 9 ct Energie, 4,5 ct Einspeisung, 15 €/kWp·a, 25 J., 2 % Zins, 2 % Steigerung, 0,4 % Degradation | ≈ 276.000 € je 100 kWp gesamt; ≈ 60.500 € nur Netzentgelte |
| Bestehende Startseiten-Ergebnisse bei Laufzeit ≤ 20 Jahre | unverändert nach #3 |

## Arbeitsweise in der Sitzung

- Die Issues werden **in einer Sitzung nacheinander** abgearbeitet, Reihenfolge:
  **#3 → #2 → #4 → #5 → #6 → #8 → #9 → #10 → #11 → #12 → #13 → #14 → #15 → #16 → #17 → #23 → #18 → #19 → #20 → #21 → #28 → #22**
- Test-Grundgerüst (`tests/run.js`, ohne Abhängigkeiten, `node tests/run.js`) **schon mit #3 anlegen** und mit jedem Issue um dessen Testfälle erweitern; #22 rundet am Ende ab.
- Git:
  - Ein Branch je Meilenstein von `main` (`pvc/m1-grundgeruest`, `pvc/m2-netz-erzeugung`, `pvc/m3-speicher`, `pvc/m4-wirtschaftlichkeit`)
  - **Ein Commit je Issue**, Nachricht `feat(pvc): <Kurzbeschreibung> (#<nr>)` bzw. `fix(...)`
  - Am Ende jedes Meilensteins ein Pull Request nach `main` mit `Closes #…` für alle Issues des Meilensteins; nicht selbst mergen, sondern auf Freigabe warten
  - Der nächste Meilenstein-Branch zweigt vom vorherigen ab, falls dieser noch nicht gemergt ist
- Nach jedem Issue: `node tests/run.js` grün, betroffene Seiten mit `python3 -m http.server` öffnen und auf Konsolenfehler prüfen, Häkchen in der Checkliste von #1 setzen.
- Wenn ein Issue fachlich unklar ist oder einer Festlegung oben widerspricht: kurz nachfragen statt raten.
