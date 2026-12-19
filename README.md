# Solar-App – Balkonkraftwerk & Stromzähler-Auswertung

Eine kompakte, mobilfreundliche Web-App zur Erfassung und Auswertung von Stromzählerständen (Netzbezug, Einspeisung) und Shelly-Solarerträgen – ohne Server, ohne Build-Schritt, ohne externe Abhängigkeiten und komplett auf Deutsch.

## Funktionen

- **Übersicht & Diagramme (`Übersicht`, Startseite)**: Umschaltbare **Vor-Shelly-Schätzung** (inkl. Rückwärtszähler-Phase mit 100 % Eigenverbrauch ab 23.08.2023 zum direkten Vergleich), Kennzahlen-Karten (Ersparnis gesamt, Eigenverbrauchsquote, Autarkie, Solarertrag, Ø Verbrauch/Tag, Tage seit letzter Ablesung), zeitliches Amortisations-Diagramm mit 0-€-Prognose, interaktive SVG-Diagramme (Monatswerte, kumulierte Ersparnis, historischer Jahresverbrauch), der Vergleich der Anlagen-Phasen sowie ganz unten die Tabelle der **berechneten Intervalle**.
- **Verlauf & Bearbeitung (`Verlauf`)**: Alles zum Eintragen und Ändern an einem Ort – **Neue Ablesung erfassen** (Ablesedatum ohne Uhrzeit, gültiger Zeitraum seit der letzten Ablesung, 3 Eingabefelder), **Erfasste Zählerstände** (Bearbeiten/Löschen), **Anlagen-Phasen & Kostenpunkte** (inkl. negativer Beträge z. B. für Förderung), **Stromtarife**, **Jahresverbrauch** sowie **Daten & Sicherung** (JSON-Export/Import, CSV-Export, Reset).

## Schnellstart (ohne Server, direkt am PC)

1. Doppelklick auf `app/index.html` – die App startet direkt auf der **Übersicht** (`file://`).
2. Zum Eintragen oder Bearbeiten auf den Tab **Verlauf** wechseln (dort findest du Erfassung, Ablesungen, Anlagen-Phasen/Kosten, Stromtarife, Jahresverbrauch und Datensicherung).

## Datenspeicherung & Sicherung in Git

- Die App lädt beim ersten Start die Startdaten aus `app/js/seed-data.js` und speichert alle weiteren Änderungen lokal im `localStorage` des Browsers (`solar-data-v1`).
- **Wichtig:** Verwende immer denselben Browser und lösche keine Website-/Browserdaten, damit deine Einträge erhalten bleiben.
- **Regelmäßig sichern & mit Git versionieren:**
  1. In der App unter **Verlauf → Daten & Sicherung → JSON exportieren** eine Sicherungsdatei in diesen Projektordner speichern.
  2. Die Sicherung im Terminal mit Git committen:
     ```powershell
     git add -A
     git commit -m "Neue Solar-Ablesung"
     ```
- Über **Verlauf → Daten & Sicherung → JSON importieren** lässt sich jede gespeicherte JSON-Datei jederzeit wieder einlesen.

## Excel-Daten neu importieren

Die ursprünglichen Excel-Daten aus `Solar_V3.xlsx` können bei Bedarf mit Python und `openpyxl` neu in `app/js/seed-data.js` exportiert werden (`Solar_V3.xlsx` wird dabei nur lesend geöffnet):

```powershell
python tools/import_excel.py
```

## Automatisierte Tests

Die Rechenlogik (`app/js/calc.js`) wird in `app/tests.html` gegen alle Kontrollwerte aus `Solar_V3.xlsx` sowie Randfälle (kumulativer Shelly-Modus, Zahlenformate in `parseNumber`, Validierung in `validateReading`, Proration, Amortisation) getestet:

- Direkt im Browser öffnen: `app/tests.html`

## Projektstruktur

```text
├── .gitignore
├── README.md
├── SPEC.md
├── Solar.xlsx / Solar_V2.xlsx / Solar_V3.xlsx
├── tools/
│   └── import_excel.py       # Exportiert Solar_V3.xlsx -> app/js/seed-data.js
└── app/
    ├── index.html            # Hauptanwendung (Doppelklick zum Starten)
    ├── tests.html            # Browser-Testsuite (PASS/FAIL)
    ├── css/style.css         # Styling (Light/Dark, mobile-first)
    ├── icons/                # App-Icons / Favicon
    └── js/
        ├── seed-data.js      # Startdaten (window.SOLAR_SEED)
        ├── calc.js           # Berechnungs- und Validierungskern (Solar.calc)
        ├── store.js          # Lokaler Speicher + JSON/CSV-Import/Export (Solar.store)
        ├── charts.js         # Handgeschriebene SVG-Diagramme (Solar.charts)
        └── app.js            # UI-Logik & Event-Handling
```
