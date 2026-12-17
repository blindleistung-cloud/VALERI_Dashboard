# VALERI Dashboard

**Valuation of Energy Related Investments (VALERI)**

The VALERI Dashboard is a web-based tool designed to calculate the economic valuation of energy-related investments based on the **DIN EN 17463** standard. It provides a comprehensive analysis of Net Present Value (NPV), Payback Periods, and Weighted Average Cost of Capital (WACC) across multiple scenarios.

## Features

- **Scenario Analysis**: Compare **Likely**, **Worst Case**, and **Best Case** scenarios side-by-side.
- **WACC Calculation**: Built-in calculator for Weighted Average Cost of Capital (WACC) using Cost of Equity ($r_{eq}$) and Cost of Debt ($r_{debt}$).
- **Dynamic Cash Flow**: detailed annual cash flow projections including energy price increases ($i_{energy}$) and service price adjustments.
- **Interactive UI**: Modern, glassmorphism-inspired design with real-time updates and responsive grids.
- **Standards Compliance**: Aligned with the methodology of DIN EN 17463.

## Usage

1.  **Open the Application**: Open `index.html` in any modern web browser.
2.  **Define Capital Structure**:
    *   Enter the **Equity Ratio** (Debt Ratio is calculated automatically).
    *   Input the Cost of Equity and Cost of Debt for all three scenarios (Likely/Worst/Best).
    *   View the calculated WACC for each scenario.
3.  **Input Project Parameters**:
    *   Enter details for Investment ($I_0$), Energy Savings ($E_{save}$), Price ($P_0$), Price Increase ($i_{energy}$), and Lifetime ($T$).
    *   Values can be customized for each scenario.
4.  **Analyze Results**:
    *   Review the **Scenario Comparison Table** for NPV and Payback Period.
    *   Check the detailed year-by-year cash flow table for the Likely Case.

## Rechenkern und Konventionen (`valeri_core.js`)

Alle Seiten binden den gemeinsamen Barwert-Kern `valeri_core.js` als klassisches Script ein (globales Objekt `ValeriCore`, kein Build). Er enthält `npvStream()`, `discountFactor()`, `presentValueFactor()`, `annuity()`, `npv()`, `irr()`, `dynamicPayback()` sowie `formatEUR()`/`formatNumber()` (de-DE).

- **Laufzeit:** Der Betrachtungszeitraum wird ausschließlich durch die Laufzeit *T* begrenzt (früher fest 20 Jahre). Diagrammachsen richten sich nach der längsten Szenario-Laufzeit.
- **Abzinsung:** nachschüssig, Zahlungen des Jahres *t* werden mit (1 + r)<sup>t</sup> abgezinst; Investition und Förderung fallen in *t* = 0 an.
- **Eskalations-Exponent (Preissteigerung):** wählbar auf der Startseite unter „Gemeinsame Parameter“.
  - `t` – *Jahr 1 bereits gesteigert*: Preis<sub>t</sub> = P<sub>0</sub> · (1 + i)<sup>t</sup>. Bisheriges Verfahren des Dashboards und Standard, damit bestehende Ergebnisse unverändert bleiben.
  - `t-1` – *Jahr 1 zum Basispreis*: Preis<sub>t</sub> = P<sub>0</sub> · (1 + i)<sup>t−1</sup>. Entspricht den gängigen Vorlagen für Wirtschaftlichkeitsuntersuchungen (WU nach § 7 BHO); der PV-Campus Analysator verwendet diese Konvention.
  
  Die Konvention gilt für Energiepreis, Betriebskosten und sonstige Erträge gleichermaßen und wird in den gespeicherten Eingaben (`escalationMode`) mitgeführt, auch für die Monte-Carlo-Simulation.
- **Monte-Carlo-Simulation aus dem PV-Campus Analysator:** Tab 7 legt die Szenarien Worst/Likely/Best der Hauptvariante unter dem `localStorage`-Key `valeri_mc_pvc` ab und öffnet `monte-carlo.html?quelle=pv-campus`. Ohne diesen Parameter rechnet die Seite wie bisher mit den Eingaben der Startseite (`valeri_inputs`). Übergeben wird ein Jahresvorteil in €/a mit konstanter Steigerung (`basePrice` 1, Konvention `t-1`); sein Niveau ist je Szenario so kalibriert, dass `npvStream` den Kapitalwert des Analysators exakt trifft.
- **Dynamische Amortisation:** erstes Jahr, in dem der kumulierte Barwert ≥ 0 ist, linear innerhalb des Jahres interpoliert.

## Rechenstand-Leiste im PV-Campus Analysator

Über den Tabs von `pv-campus.html` läuft die **Rechenstand-Leiste** mit, das Ergebnis-Cockpit der Seite:

- **Status:** „rechnet …“ (gelb) direkt nach einer Eingabe, „berechnet hh:mm:ss“ (grün) rund 0,1 s nach der letzten Änderung, „unvollständig“ (rot) mit Sprung in den Tab, der die Lücke verursacht (z. B. Tab 1 bei ungültigem Lastprofil).
- **Kacheln:** Hauptvariante, PV-Leistung, PV-Ertrag, Eigenverbrauch, Benutzungsdauer mit Bezug zur 2.500-h-Grenze, Netzentgelt nachher mit Ersparnis gegenüber ohne PV, Kapitalwert (farbig nach Vorzeichen), Investgrenze und dynamische Amortisation – jeweils mit Änderung (▲/▼, bei Prozentwerten in %-Punkten). Kacheln, die sich bei der letzten Berechnung geändert haben, leuchten einige Sekunden auf.
- **Vergleichsstand:** „📌 Als Vergleich merken“ hält den aktuellen Stand fest; die Änderungen beziehen sich dann auf ihn und summieren sich über mehrere Eingaben. „Vergleich lösen“ kehrt zum Bezug „vorherige Berechnung“ zurück. Der Stand gilt bis zum Neuladen und wird nicht gespeichert oder exportiert.
- Die Leiste klebt beim Scrollen oben und behält dabei ihre Größe. Auf schmalen Bildschirmen stehen die Kacheln in einer waagerecht scrollbaren Zeile. In Report-Ansicht und Druck ist sie ausgeblendet. Die Diagramme skalieren ihre Achsen automatisch – bei gleichmäßigen Änderungen ändern sich vor allem die Achsenwerte, die Leiste zeigt die Wirkung als Zahl.
- Kennzahlen: reine Funktionen `eckwerte`, `eckwerteVergleich`, `eckwerteBezug`, `rechenlueckenDetails` in `pv_campus_math.js`; Tests in `tests/pvc_rechenstand.test.js`.

## Einfacher Modus und Expertenmodus im PV-Campus Analysator

Der Umschalter **„Eingaben: Einfach / Experte“** im Kopf von `pv-campus.html` gilt für alle Tabs gemeinsam.

- **Einfach** (Vorgabe beim ersten Öffnen): nur die Eingaben für ein belastbares erstes Ergebnis – Verbrauch, Höchstleistung, Grundlast und Lastgang (Tab 1), Regelzone bzw. eigene VNB-Werte (Tab 2), je Teilanlage Bezeichnung, Typ, Leistung bzw. Fläche, Neigung, Azimut und Investition (Tab 3), Speicher ja/nein, Kapazität, Leistung, Strategien und Investition (Tab 4), Energiepreis und Betriebsweise (Tab 5), Zinssatz und Betrachtungszeitraum (Tab 6). Das Panel „Ihre Stellschrauben“ zeigt nur diese Stellschrauben.
- **Experte:** alle Eingaben.
- **Gerechnet wird in beiden Modi mit allen Werten.** Der Modus ändert nur die Anzeige, nie das Ergebnis, und löst keine Neuberechnung aus.
- Weicht ein ausgeblendeter Expertenwert von seiner Vorgabe ab, zeigt der Tab „N Expertenwerte geändert“ mit den Namen und einem Knopf „anzeigen“, der in den Expertenmodus wechselt. Fehlerhafte Felder bleiben immer sichtbar.
- Report-Ansicht und Druck zeigen immer alle Parameter.
- Der Modus steht nur in `state.ui.modus` (`einfach` | `experte`), nicht in den fachlichen Eingaben. Import, Beispielprojekte und „Zurücksetzen“ behalten den gewählten Modus.
- Die Einstufung steht im Parameter-Modell: Attribut `stufe` je Parameter (`pv_campus_params.js`, Liste `EINFACH`) und je Feld der Teilanlagen (`PVCPV.FELDER`). Abschnitte mit ausschließlich Expertenparametern werden ganz ausgeblendet. Tests in `tests/pvc_modus.test.js`.

## Leistung aus Fläche im PV-Campus Analysator

Früh in der Planung ist meist nur die Fläche bekannt. Je Teilanlage (Tab 3) gibt es deshalb neben **„Leistung: eingeben (kWp)“** den Modus **„aus Fläche ermitteln“**. Das Tool schätzt die installierbare Leistung dann aus Fläche, Neigung und Bauform. Der Rechenweg steht ausklappbar unter der Teilanlage: **Fläche → nutzbare Fläche → Modulfläche → kWp**.

| Bauform | Rechenweg |
|---|---|
| Schrägdach, Carport | Module parallel zur Fläche. Bei „Grundfläche / Draufsicht“ gilt: geneigte Fläche = Grundfläche ÷ cos(Neigung). kWp = Fläche × nutzbarer Anteil × Leistungsdichte |
| Flachdach Süd, Freifläche | aufgeständerte Reihen: Reihenabstand = L·(cos β + sin β / tan α), Belegungsgrad = L ÷ Reihenabstand. kWp = Fläche × nutzbarer Anteil × Belegungsgrad × Leistungsdichte |
| Flachdach Ost-West | dicht gestellte Doppelreihen mit festem Belegungsgrad (≈ 0,88) |
| Fassade | Fläche × opaker Anteil × Leistungsdichte |

- Die Vorgaben stehen in `data/pv/flaechen.json`, je Bauform mit Spanne min/typisch/max, Quelle und Stand. Dazu gehören nutzbarer Anteil, Belegungsgrad, Verschattungswinkel, Modultiefe und eine Leistungsdichte von 0,22 kWp/m² Modulfläche.
- Im einfachen Modus reichen Fläche und Neigung. Nutzbarer Anteil, Leistungsdichte, Verschattungswinkel und Modultiefe sind Expertenfelder: leer bedeutet Vorgabe der Bauform.
- Im Flächenmodus wird kWp berechnet und nur angezeigt. Investition und Betrieb je kWp folgen der ermittelten Leistung. Ein Wechsel des Modus verliert keine Eingaben: Die zuletzt eingegebene Leistung bleibt erhalten.
- Im kWp-Modus mit hinterlegter Fläche zeigt das Tool die Belegung in kWp/m². Liegt die Leistung über dem, was nach den Vorgaben auf die Fläche passt, warnt es.
- Szenarien: Ist „Spanne der Flächenschätzung“ aktiv (Vorgabe), rechnet Worst mit der kleinsten und Best mit der größten Leistung aus den Spannen von nutzbarem Anteil und Leistungsdichte. Ertrag und Rückbau ändern sich mit, Investition und Betrieb ebenfalls, soweit sie je kWp angegeben sind.
- Übersichtstabelle mit den Spalten Fläche und kWp/m². Der Report zeigt den Rechenweg je Teilanlage und den Hinweis „Leistung aus Fläche geschätzt – vor der Ausschreibung durch Belegungsplan ersetzen.“
- Das Feld `leistungModus` (`kwp` | `flaeche`) kam mit `schemaVersion` 2. Ältere Eingaben werden beim Laden migriert und bleiben im Modus `kwp`. Tests in `tests/pvc_flaeche.test.js`.

## Kostenaufstellung im PV-Campus Analysator

Statt eines Pauschalwerts je kWp lässt sich die Investition je Teilanlage (Tab 3, „Investition angeben als: Kostenaufstellung“) und für den Speicher (Tab 4, Expertenfeld „Investition angeben als: Kostenaufstellung“) nach Positionen aufstellen.

| Bereich | Positionen | Menge aus |
|---|---|---|
| PV-Teilanlage | Module, Wechselrichter, Unterkonstruktion (je Bauform), DC- und AC-Installation, Kabeltrasse, Abgang NSHV, Montage, Gerüst, Kran, Planung, Statik, Brandschutz, Blitzschutz, Genehmigung, Fernwirktechnik/Monitoring, Unvorhergesehenes | kWp, kW AC (kWp ÷ DC/AC-Verhältnis), Fläche (eingegeben oder aus der Leistung geschätzt), Trassenlänge je Bauform, Stück |
| Speicher | Batterie, Umrichter, Gehäuse, Brandschutz, EMS, Netzanbindung, Montage, Planung, Unvorhergesehenes | kWh, kW |
| Netzanschluss MS (einmal je Liegenschaft) | Übergabe-/Trafostation, Transformator, Messung, Planung | kVA = AC-Leistung aller aktiven Teilanlagen |

- Werte min/typ/max, Größendegression (log-linear zwischen Stützstellen), Quelle und Stand stehen in `data/kosten/{pv,speicher,netzanschluss}.json`. Grundlage sind öffentliche Richtwerte (Stromgestehungskosten-Studie, Modulpreisindex, Marktübersichten, HOAI); die Summe liegt je Bauform bei der Referenzgröße innerhalb von ± 15 % des bisherigen Pauschalwerts (Test).
- Kalibrierung (Standardwerte, typische Preise, Referenzgröße):

  | Bauform | Referenz | Aufstellung | Pauschalwert | Abweichung |
  |---|---|---|---|---|
  | Schrägdach | 250 kWp | 949 €/kWp | 1.000 €/kWp | −5,1 % |
  | Flachdach Süd | 250 kWp | 893 €/kWp | 950 €/kWp | −6,0 % |
  | Flachdach Ost-West | 250 kWp | 841 €/kWp | 900 €/kWp | −6,5 % |
  | Fassade | 150 kWp | 1.522 €/kWp | 1.500 €/kWp | +1,5 % |
  | Carport | 150 kWp | 1.504 €/kWp | 1.600 €/kWp | −6,0 % |
  | Freifläche | 1.000 kWp | 656 €/kWp | 700 €/kWp | −6,3 % |

  Die Aufstellung liegt meist 5–7 % unter dem Pauschalwert. Die Pauschalwerte sind gerundete Richtwerte und decken pauschal auch Leistungen ab, die die Aufstellung nicht oder getrennt führt: Netzanschluss Mittelspannung (eigene Position je Liegenschaft), bei der Freifläche Zaun, Wege und Grundstücksvorbereitung. Diese lassen sich über eigene Mengen und Preise (z. B. Unvorhergesehenes) ergänzen.
- Planung und Unvorhergesehenes sind Prozentpositionen: Planung auf die Baukosten, Unvorhergesehenes auf alles Übrige.
- Wechselrichter: Menge in kW AC (kWp ÷ DC/AC-Verhältnis); der Übergang von String- zu Zentralwechselrichtern bei großen Anlagen steckt in der Größendegression.
- Menge und Preis jeder Position sind überschreibbar (leer = abgeleitet bzw. Vorgabe). Im einfachen Modus zeigt das Tool nur Summe und €/kWp; die Tabelle gehört zum Expertenmodus. Ein Wechsel des Investitionsmodus verliert keine Eingaben.
- Wirtschaftlichkeit: Die Summe ersetzt die Investition. Der Wechselrichter wird mit dem Gerätepreis der Position alle `wi_wr_jahr` Jahre ersetzt, ein am Ende nicht abgeschriebener Ersatz zählt als Restwert. Teilanlagen ohne Aufstellung behalten den einmaligen Ersatz in Prozent.
- Netzanschluss: „automatisch“ setzt ihn nur an, wenn eine Kostenaufstellung genutzt wird und die AC-Leistung die vereinbarte Anschlussleistung (Tab 1) übersteigt; „immer“ bzw. „nie“ über das Expertenfeld. Er zählt in den Varianten aller Teilanlagen (mit und ohne Speicher), nicht in den Einzelvarianten; die Investgrenze PV versteht sich ohne ihn.
- Szenarien: Mit „Spannen der Kostenaufstellung“ (Vorgabe an) rechnen Worst und Best die Aufstellungen mit der Spanne ihrer Positionen statt der pauschalen Abweichung der Investition. Die Positionen weichen unabhängig voneinander ab (Wurzel aus der Summe der Quadrate); alle gleichzeitig auf max wäre unrealistisch.
- Sensitivität: Positionen mit mindestens 10 % der Baukosten (höchstens drei) erscheinen als eigene Balken im Tornado.
- Diagramm „Kosten je kWp nach Positionen“ je Teilanlage mit der Investgrenze als Strich, Tabelle mit Abstand zur Investgrenze; CSV-Export „Kostenaufstellung“ (Tab 6); Quellen im Anhang A des Reports.
- `schemaVersion` 3 ergänzt `anlagen[].kosten` und `kostenSpeicher` (Überschreibungen); ältere Eingaben werden migriert. Tests in `tests/pvc_kosten.test.js`.

## Einordnung Netzanschluss im PV-Campus Analysator

Tab 3 zeigt unter „Einordnung Netzanschluss und Nachweise“, unter welche Regelung das Vorhaben beim Netzanschluss fällt. Die Leiste oben zeigt dazu den Eckwert „Netzanschluss (NELEV)“. Im einfachen Modus erscheinen nur das Badge und ein Satz. Größen, Leistungsachse, Schwellen mit Ampel, Hebel, Nachweise, Kosten und EEG-Schwellen gehören zum Expertenmodus.

| Größe | Bedeutung | Berechnung |
|---|---|---|
| ΣP_E,max (AC) | installierte Wirkleistung aller Einheiten und Speicher am Verknüpfungspunkt | Σ kWp ÷ DC/AC der aktiven Teilanlagen + Entladeleistung des Speichers + „bestehende Erzeugung und Speicher“ (Expertenfeld) |
| P_AV,E (AC) | vereinbarte Einspeiseleistung | Einspeisegrenze (Tab 1/3), ohne Grenze = ΣP_E,max |
| kWp (DC) | Modulleistung | maßgeblich nur für die EEG-Schwellen |

- **NELEV:** Ohne Anlagenzertifikat geht es bis ΣP_E,max ≤ 270 kW und Einspeisung ≤ 270 kW (§ 2 Abs. 4 Satz 1). Bei 270 bis 500 kW mit Einspeisung ≤ 270 kW geht es ebenfalls ohne Zertifikat, dann zusätzlich mit Prüfprotokoll für den Entkupplungsschutz (Satz 2). Darüber ist ein Anlagenzertifikat nötig: Typ B bis 950 kW, Typ A darüber. Liegt die Einspeisung unter ΣP_E,max, ist eine P_AV,E-Überwachung erforderlich. Eine Nulleinspeisung ersetzt das Zertifikat oberhalb von 500 kW nicht. Ein Anlagenzertifikat unter Auflage konnte nur bis 31.12.2025 ausgestellt werden.
- **VDE-AR-N 4110:** Maßgeblich ist das späteste Inbetriebnahmejahr der aktiven Teilanlagen. Bis 2026 gilt die Ausgabe 2023-09, ab 2027 die Ausgabe 2027-01. Der Normtext 2027-01 lag nicht vor: Ihre Schwellen sind aus 2023-09 übernommen, ihre Anforderungen stammen aus der öffentlichen Ankündigung von VDE FNN. Das Tool kennzeichnet diese Ausgabe als ungeprüft. Unter 135 kW gilt die VDE-AR-N 4105.
- **Hebel:** Das Tool rechnet aus, welche Änderung ohne Anlagenzertifikat auskommt, und zeigt die Wirkung auf Ertrag, Eigenverbrauch, Einspeisung und Abregelung im ersten Jahr (Energiebilanz). Möglich sind:
  - die Einspeisegrenze auf höchstens 270 kW setzen
  - das DC/AC-Verhältnis erhöhen
  - die größte Teilanlage verkleinern
  - die Entladeleistung des Speichers begrenzen
- **EEG** (nur zur Information): Steuerbarkeit ab 25 kWp (§ 9, Text beim Abruf nicht erreichbar, als ungeprüft gekennzeichnet), Direktvermarktung ab 100 kWp, Ausschreibung ab 750 kWp (Gebäude) bzw. ab 1 MWp (Freifläche). Bei Nulleinspeisung sind diese Schwellen nicht relevant. Zusätzlich zeigt das Tool den RfG-Typ (A/B/C/D).
- **Kosten:** `data/kosten/nachweise.json` enthält Annahmen mit min/typ/max: Anlagenzertifikat B bzw. A, Konformitätserklärung, EZA-Regler, P_AV,E-Überwachung und Prüfprotokoll. Je Position steht in `wenn`, welche Einordnung sie verlangt. Die Kosten zählen einmal je Liegenschaft in den Gesamtvarianten, mit und ohne Speicher getrennt eingeordnet. „Automatisch“ setzt sie nur an, wenn eine Kostenaufstellung genutzt wird. Die Investgrenze PV versteht sich ohne sie.
- **Daten:** Schwellen, Quellen, Stand und Gültigkeitszeiträume stehen in `data/regelwerk/netzanschluss.json`; die Logik in `pv_campus_regelwerk.js` enthält keine fest verdrahteten Grenzwerte. Der Report enthält die Karte, einen Satz zur Einordnung und den Hinweis „Orientierung, keine Rechtsberatung – maßgeblich sind die TAB des Netzbetreibers und die Netzanschlusszusage.“ Die Tests liegen in `tests/pvc_regelwerk.test.js`.

## Tests

Rechentests laufen ohne Abhängigkeiten mit Node.js:

```bash
node tests/run.js
```

Der Regressionstest vergleicht den neuen Kern mit einer eingefrorenen Kopie des alten Startseiten-Kerns (`tests/fixtures/legacy_npv.js`): Bei Laufzeiten ≤ 20 Jahre müssen Kapitalwert, Amortisation und Zahlungsreihe identisch bleiben.

Mit einem Filter laufen nur passende Tests, z. B. `node tests/run.js referenz`. Die GitHub Action `.github/workflows/tests.yml` führt die Tests und `node tools/build_data_js.js --check` bei jedem Push und Pull Request aus.

Referenzfälle des PV-Campus Analysators (`tests/pvc_referenz.test.js`, Einzelheiten in den Testdateien je Issue):

| Fall | Erwartung |
|---|---|
| Netzentgelt 2.200.000 kWh / 690 kW, MS-Folienwerte | 114.267,40 € (3.188 h, Tarif ab 2.500 h) |
| dto. 1.200.000 kWh / 690 kW | 80.803,80 € (1.739 h) – Δ 33.463,60 € |
| dto. 1.200.000 kWh / 480 kW bzw. 400 kW | ≈ 76.800 € (Grenze 2.500 h, Knick statt Sprung) bzw. 65.624,00 € |
| Umlagen-Staffel 2,2 → 0,8 GWh | 1,2 GWh zum Satz der Kategorie B, 0,2 GWh zum Satz der Kategorie A |
| Investgrenze Folienszenario (1.250 kWp, 80 % EV, 9 ct, 25 a, 2 %) | ≈ 276.000 € je 100 kWp gesamt, ≈ 60.500 € nur Netzentgelte |
| Energieerhaltung | Bilanz und Speichersimulation schließen (synthetisch und ¼ h) |
| Beispielprojekte 1–3 | Aussage im Szenario Likely gilt (siehe unten) |
| Startseite bei Laufzeit ≤ 20 Jahre | unverändert gegenüber dem alten Kern |

## Statische Daten (`data/`)

Datensätze wie der Netzentgelt-Katalog liegen als JSON unter `data/` und werden per `fetch` geladen. Zu jeder JSON-Datei erzeugt `node tools/build_data_js.js` einen `.js`-Spiegel. Den lädt die Seite beim Öffnen per Doppelklick (`file://`), weil Browser dort `fetch` auf lokale Dateien sperren. Mit `node tools/build_data_js.js --check` lässt sich prüfen, ob alle Spiegel aktuell sind.

Pflege der Mittelspannungs-Netzentgelte je Regelzone: [docs/netzentgelte-pflegen.md](docs/netzentgelte-pflegen.md).

PV-Ertragsprofile für den Referenzstandort Hannover (PVGIS, typisches Jahr, Raster Neigung × Azimut) erzeugt `python3 tools/build_pv_profiles.py` (Python 3.8+ ohne Zusatzpakete, braucht Internetzugang zu re.jrc.ec.europa.eu) nach `data/pv/hannover/`. Solange dort nur der Platzhalter `index.json` liegt, rechnet der Analysator mit einem eingebauten, deutlich gekennzeichneten Ersatzmodell.

Day-Ahead-Börsenpreise (Gebotszone DE-LU, Stundenmittel MEZ) für das Spotprofil und die Einspeiseerlöse holt `node tools/build_spot_profiles.js [Jahre]` von der Energy-Charts-API (Fraunhofer ISE; Daten Bundesnetzagentur | SMARD.de, CC BY 4.0) nach `data/spot/`. Hinter einem Proxy: `NODE_USE_ENV_PROXY=1 node tools/build_spot_profiles.js`. Danach `node tools/build_data_js.js` ausführen.

### Beispielprojekte des PV-Campus Analysators

Über „📂 Beispielprojekt laden …“ lassen sich drei **fiktive Liegenschaften** laden (Kennzeichnung in Oberfläche und Report: „Beispielprojekt – fiktive Liegenschaft, keine reale Planung“). Sie dienen zum Kennenlernen, für Schulungen und als Plausibilitätsprüfung; jedes hat einen Steckbrief mit Ausgangslage, Ergebnis, den drei wichtigsten Stellschrauben und dem, was das Ergebnis kippen würde.

| Beispiel | Liegenschaft | Aussage (Szenario Likely) |
|---|---|---|
| 1 – Depot | wenig Tageslast, Last abends/nachts/im Winter, Fassade West und Carport (1.650–1.700 €/kWp), 15 Jahre Restnutzung, 7,5 ct/kWh | PV lohnt sich nicht, mit Speicher noch weniger |
| 2 – Werkstätten | hohe, gleichmäßige Last (≈ 6 GWh/a), günstige Freifläche und Flachdach, PV-Leistung unter der Tageslast, 11 ct/kWh | PV lohnt sich deutlich, ein Speicher bringt keinen Mehrwert |
| 3 – Prüfzentrum | Benutzungsdauer deutlich über 2.500 h, kurze Spitzen der Prüfstände (≈ 45 min), große Freiflächen-PV, Speicher mit Peak Shaving | PV lohnt sich, mit Speicher deutlich mehr; Benutzungsdauer bleibt ≥ 2.500 h |

Alle drei rechnen mit den Folienwerten als Preisblatt eines fiktiven Verteilnetzbetreibers (MS: 0,82 ct + 139,46 €/(kW·a) ab 2.500 h; 5,64 ct + 19,02 €/(kW·a) darunter). Die Eingaben erzeugt `node tools/build_beispiele.js` nach `data/beispiele/` (danach `node tools/build_data_js.js`); das Skript rechnet jedes Beispiel durch und bricht ab, wenn dessen Aussage nicht gilt. Der ¼-h-Lastgang wird beim Laden aus der Beschreibung im Datensatz mit festem Seed erzeugt (`pv_campus_beispiele.js`) und wie ein importierter Lastgang in IndexedDB abgelegt.

## Technologies

- **HTML5**: Semantic structure.
- **CSS3**: Modern styling with CSS Grid, Flexbox, and Variables.
- **JavaScript (ES6+)**: Calculation logic and DOM manipulation.

## License

[MIT License](LICENSE)
