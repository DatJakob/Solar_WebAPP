# Solar-App – Balkonkraftwerk & Stromzähler-Auswertung

Eine kompakte, mobilfreundliche Web-App zur Erfassung und Auswertung von Stromzählerständen (Netzbezug, Einspeisung) und Shelly-Solarerträgen – ohne Server, ohne Build-Schritt, ohne externe Abhängigkeiten und komplett auf Deutsch.

## Funktionen

- **Schnelle Erfassung (`Erfassen`)**: Aktuelles Ablesedatum vorbelegt (ohne Uhrzeit), direkte Anzeige des gültigen Zeitraums seit der letzten Ablesung, große Eingabefelder (kompatibel mit Punkt und Komma) sowie Live-Vorschau des neuen Intervalls inkl. Plausibilitäts-Warnungen.
- **Übersicht & Diagramme (`Übersicht`)**: Kennzahlen-Karten (Ersparnis gesamt, Eigenverbrauchsquote, Autarkie, Solarertrag, Ø Verbrauch/Tag, Tage seit letzter Ablesung), Amortisationsfortschritt, interaktive SVG-Diagramme (kWh/Tag pro Intervall, Monatswerte, kumulierte Ersparnis, historischer Jahresverbrauch) sowie ein Vergleich der Anlagen-Phasen.
- **Verlauf (`Verlauf`)**: Chronologische Tabellen der Ablesungen und berechneten Intervalle mit Bearbeiten- und Löschen-Funktion.
- **Einstellungen (`Einstellungen`)**: Stromtarife mit Gültigkeitsdatum, Einspeisevergütung, Umschaltung zwischen Shelly-Modus (`period` = Ertrag seit letzter Ablesung, `cumulative` = fortlaufender Zählerstand), Anlagen-Phasen inkl. einzelner Kostenpunkte (z. B. Solarpanel, Kabel), historischer Jahresverbrauch, JSON-Export/Import, CSV-Export und Zurücksetzen auf den Seed-Stand.

## Schnellstart (ohne Server, direkt am PC)

1. Doppelklick auf `app/index.html` – die App öffnet sich direkt im Browser (`file://`).
2. Im Tab **Erfassen** das Ablesedatum prüfen sowie die 3 abgelesenen Werte (Zählerstand Bezug, Zählerstand Einspeisung, Shelly-Ertrag) eintragen und speichern.

## Datenspeicherung & Sicherung in Git

- Die App lädt beim ersten Start die Startdaten aus `app/js/seed-data.js` und speichert alle weiteren Änderungen lokal im `localStorage` des Browsers (`solar-data-v1`).
- **Wichtig:** Verwende immer denselben Browser und lösche keine Website-/Browserdaten, damit deine Einträge erhalten bleiben.
- **Regelmäßig sichern & mit Git versionieren:**
  1. In der App unter **Einstellungen → JSON exportieren** eine Sicherungsdatei in diesen Projektordner speichern.
  2. Die Sicherung im Terminal mit Git committen:
     ```powershell
     git add -A
     git commit -m "Neue Solar-Ablesung"
     ```
- Über **Einstellungen → JSON importieren** lässt sich jede gespeicherte JSON-Datei jederzeit wieder einlesen.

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
