# Netzentgelt-Katalog pflegen

Der PV-Campus Analysator schlägt für jede Regelzone **regionale Durchschnittswerte der Mittelspannungs-Netzentgelte** vor. Die Werte stehen in einem kleinen Katalog im Repository. Die Preisblätter von Hunderten Netzbetreibern werden bewusst nicht erfasst.

| Datei | Inhalt |
|---|---|
| `data/netzentgelte/<jahr>.json` | **Quelle**: Stichprobe je Regelzone mit Arbeits- und Leistungspreis unter/ab 2.500 h, Messstellenbetrieb, Metadaten |
| `data/netzentgelte/<jahr>.js` | automatisch erzeugter Spiegel für das Öffnen per Doppelklick (`file://`) – **nicht von Hand ändern** |
| `pv_campus_netz.js` | Mittelwert, Bandbreite, Fortschreibung, Knick-Probe |
| `tests/pvc_netzkatalog.test.js` | Prüfungen, die nach jeder Änderung grün sein müssen |

## Termine

- **Mitte Oktober** (bis 15.10.) veröffentlichen die Verteilnetzbetreiber **vorläufige** Preisblätter für das Folgejahr. Daraus entsteht der Katalog des Folgejahres mit `"status": "vorlaeufig"`.
- **Zum 1. Januar** stehen die **endgültigen** Preisblätter fest, meist veröffentlicht zwischen Anfang Dezember und Anfang Januar. Dann den Katalog auf die endgültigen Werte umstellen und `"status": "endgueltig"` setzen.

## Methode

- **Nur Mittelspannung**, Jahresleistungspreissystem, Entnahme mit registrierender Leistungsmessung (RLM). Das Werkzeug nimmt an, dass jede Liegenschaft einen eigenen Anschluss an die örtliche Mittelspannung hat. Das Feld `spannungsebene` ist vorhanden, damit sich später weitere Ebenen ohne Umbau ergänzen lassen.
- **Stichprobe je Regelzone:** die flächenmäßig größten Verteilnetzbetreiber. Das Übertragungsnetzentgelt ist bundeseinheitlich und steckt bereits in den Entgelten der Verteilnetzbetreiber. Die Regelzone dient nur als Regionsschlüssel.
- **Ungewichteter Mittelwert**, für jeden Tarif (unter/ab 2.500 h) getrennt. Weil jedes Preisblatt an der Grenze knickfrei ist, bleibt auch der Mittelwert knickfrei. Arbeitspreis auf 3, Leistungspreis auf 2 Nachkommastellen gerundet.
- **Bandbreite** = Minimum/Maximum der Stichprobe (speist das Worst-/Best-Szenario).
- **Messstellenbetrieb** (RLM mit Wandlern, MS): bundesweiter Mittelwert. Die Preise streuen je Messstellenbetreiber stärker als zwischen den Regelzonen.
- Alle Preise **netto**, ohne Umlagen, Steuern und Konzessionsabgabe. Diese stehen in `pv_campus_params.js` (Tabelle `UMLAGEN`).

## Aktuelle Stichprobe (Stand 04.12.2026)

| Regelzone | Verteilnetzbetreiber 2026 | 2027 |
|---|---|---|
| 50Hertz | E.DIS Netz, Stromnetz Berlin¹ | noch Werte 2026 |
| Amprion | Westnetz, Syna | Westnetz vorläufig¹, Syna noch 2026 |
| TenneT | Avacon Netz, Bayernwerk Netz, Schleswig-Holstein Netz | noch Werte 2026 |
| TransnetBW | Netze BW | Netze BW vorläufig (Stand 26.10.2026) |

¹ Werte aus einer Sekundärquelle. Bei der nächsten Pflege mit dem Original-Preisblatt abgleichen und `sekundaerquelle` entfernen.

**Offene Punkte für die nächste Pflege:**
- Vorläufige bzw. endgültige Preisblätter 2027 von E.DIS, Avacon, Bayernwerk, SH Netz und Syna erfassen. Sie sind veröffentlicht, aber noch nicht eingetragen.
- 50Hertz-Stichprobe um MITNETZ Strom und WEMAG Netz ergänzen.
- TransnetBW um einen zweiten Netzbetreiber ergänzen, z. B. Netze ODR oder ED Netze.

## Jährliches Update – Schritt für Schritt

1. **Katalog anlegen:** `data/netzentgelte/<vorjahr>.json` nach `<jahr>.json` kopieren. `jahr`, `status` und `stand` setzen. In `hinweisJahr` kurz beschreiben, worauf die Werte beruhen.
2. **Preisblätter eintragen:** Für jeden Netzbetreiber der Stichprobe im Preisblatt die Tabelle „Jahresleistungspreissystem“ und dort die Zeile **„Mittelspannung“** (nicht „Umspannung MS/NS“) suchen. Dann eintragen:
   - `unter.ap` / `unter.lp`: Benutzungsdauer < 2.500 h, Arbeitspreis in ct/kWh, Leistungspreis in €/(kW·a)
   - `ab.ap` / `ab.lp`: Benutzungsdauer ≥ 2.500 h
   - `stand`: Datum auf dem Preisblatt (`JJJJ-MM-TT`, notfalls `JJJJ-MM`)
   - `quelle`, `url`: Titel und direkter Link zum PDF
   - `status`: `endgueltig`, `vorlaeufig` oder `vorjahr`. `vorjahr` heißt: Preisblatt noch nicht erfasst, Werte des Vorjahres übernommen, mit `hinweis`.
   - `sekundaerquelle: true`, wenn die Zahlen nicht aus dem Original-PDF stammen
   - Achtung: Manche Preisblätter nennen den Leistungspreis zusätzlich je Monat (Monatsleistungspreissystem). Für den Katalog gilt nur der **Jahres**-Leistungspreis.
3. **Messstellenbetrieb** prüfen und bei neuen Preisblättern aktualisieren.
4. **Spiegel erzeugen:** `node tools/build_data_js.js`
5. **Prüfen:** `node tests/run.js` – insbesondere die **Knick-Probe**. An der 2.500-h-Grenze müssen beide Tarife je kW fast gleich viel kosten: LP_unter + AP_unter · 25 ≈ LP_ab + AP_ab · 25, Abweichung höchstens 1 %. Schlägt sie fehl, sind fast immer Spalten vertauscht oder ein Wert ist vertippt.
6. **Neues Preisjahr anbieten:** in `pv_campus_params.js` die Tabelle `UMLAGEN` um das Jahr ergänzen (das Dropdown „Preisjahr“ folgt daraus). In `pv_campus.js` den Datensatz `netzentgelte/<jahr>` in `DATENSAETZE` aufnehmen.
7. Seite mit `python3 -m http.server` öffnen und Tab 2 prüfen: Stichprobentabelle, Hinweis und Konsole ohne Fehler. Zusätzlich die Seite einmal per Doppelklick öffnen, um den Spiegel zu prüfen.

## Weitere Netzbetreiber aufnehmen

Einfach einen weiteren Eintrag in `stichprobe` der passenden Regelzone ergänzen. Mittelwert und Bandbreite rechnet das Werkzeug selbst. Eine spätere Gewichtung, etwa nach Netzfläche oder Zahl der Entnahmestellen, wäre in `PVCNetz.durchschnitt` umzusetzen und in `methode` zu dokumentieren.
