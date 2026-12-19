# Solar-Tracker – Balkonkraftwerk & Stromzähler-Auswertung

Eine kompakte, mobilfreundliche Web-App (PWA) zur Erfassung und Auswertung von Stromzählerständen (Netzbezug, Einspeisung) und Shelly-Solarerträgen – ohne Build-Schritt, komplett auf Deutsch und sowohl in der **Vercel Cloud** (mit privatem Blob-Speicher & optionalem Passwortschutz) als auch **lokal im Browser** (`file://`) nutzbar.

## Funktionen

- **Übersicht & Diagramme (`Übersicht`, Startseite)**: Umschaltbare **Vor-Shelly-Schätzung** (inkl. Rückwärtszähler-Phase mit 100 % Eigenverbrauch zum direkten Vergleich), Kennzahlen-Karten (Ersparnis gesamt, Eigenverbrauchsquote, Autarkie, Solarertrag, Ø Verbrauch/Tag, Tage seit letzter Ablesung), zeitliches Amortisations-Diagramm mit saisonaler 0-€-Prognose, interaktive SVG-Diagramme (Monatswerte, kumulierte Ersparnis mit proportionaler Zeitachse, historischer Jahresverbrauch), der Vergleich der Anlagen-Phasen sowie ganz unten die Tabelle der **berechneten Intervalle**.
- **Verlauf & Bearbeitung (`Verlauf`)**: Alles zum Eintragen und Ändern an einem Ort – **Neue Ablesung erfassen** (Ablesedatum ohne Uhrzeit, gültiger Zeitraum seit der letzten Ablesung, 3 Eingabefelder mit dynamischen Platzhaltern), **Erfasste Zählerstände** (Bearbeiten/Löschen), **Anlagen-Phasen & Kostenpunkte** (inkl. negativer Beträge z. B. für Förderung), **Stromtarife**, **Jahresverbrauch** sowie **Daten & Sicherung** (JSON-Export/Import, CSV-Export, Reset).
- **Cloud-Synchronisation & Offline-Fallback**: Das Status-Badge oben rechts zeigt **`Cloud`** (Vercel Blob) bzw. **`Lokal`** (`localStorage`). Jede Cloud-Speicherung wird zusätzlich lokal gecacht und auf Server-Seite automatisch einmal täglich als Backup unter `backups/solar-data-YYYY-MM-DD.json` im privaten Blob Store gesichert.

## Cloud-Betrieb (Vercel + Private Blob)

Live-URL: **https://solar-tracker-nu.vercel.app**

### Einrichtung auf Vercel

1. Repository mit Vercel verbinden (Branch `main`). Es ist **kein Build-Befehl** nötig (`public/` wird statisch ausgeliefert, `api/` läuft als Node.js Functions auf Fluid Compute in `fra1`).
2. Im Vercel-Projekt einen **privaten Vercel Blob Store** (`access: "private"`, Region `fra1`, z. B. `solar-tracker-data`) anlegen und mit dem Projekt verbinden. Dadurch wird `BLOB_READ_WRITE_TOKEN` automatisch gesetzt.
3. Passwortschutz aktivieren:
   - In den Vercel-Umgebungsvariablen **`APP_PASSWORD`** setzen (und bei Bedarf zusätzlich `SESSION_SECRET`; ohne `SESSION_SECRET` wird `APP_PASSWORD` für die HMAC-Signatur genutzt).
   - Danach ein **Redeploy** auslösen, damit die neue Variable aktiv wird.
   - Bei gesetztem `APP_PASSWORD` erscheint beim Öffnen ein dezentes Anmelde-Overlay und oben rechts der Button **Abmelden** (HttpOnly-Cookie, 90 Tage gültig).
   - Ist `APP_PASSWORD` nicht gesetzt, ist die App direkt ohne Anmeldung nutzbar.
4. Beim allerersten Start mit noch leerem Blob Store initialisiert die App die Cloud automatisch mit den lokalen Browser-Daten (falls vorhanden) oder den Excel-Startdaten (`public/js/seed-data.js`).

> Hinweis: Die letzte rein lokale HTML-Version vor der Vercel-Cloud-Migration ist als Git-Tag `v0.9.0-local` archiviert.

### Vorhandene lokale Daten übernehmen (2-Klick-JSON-Import)

1. In der lokalen Version unter **Verlauf → Daten & Sicherung → JSON exportieren** deine Sicherungsdatei herunterladen.
2. In der Cloud-Version unter **Verlauf → Daten & Sicherung → JSON importieren** diese Datei auswählen – alle Ablesungen, Anlagen-Phasen, Kostenpunkte, Tarife und Jahresverbräuche werden direkt in den privaten Blob Store übernommen.

## Lokaler Betrieb (ohne Server / `file://`)

1. Doppelklick auf `public/index.html` – die App startet direkt im Modus **`Lokal`** (`localStorage`) ohne API-Aufrufe.
2. Falls die Cloud unter `http:`/`https:` einmal nicht konfiguriert (`503`) oder nicht erreichbar ist, fällt die App automatisch auf den lokalen Browser-Speicher zurück.

## PWA & Service Worker

- Die App liefert `public/manifest.webmanifest` und `public/sw.js` aus (nur unter `http:`/`https:` registriert, nicht unter `file://`).
- Statische Dateien werden per *Network-first*-Strategie gecacht. API-Aufrufe unter `/api/*` werden vom Service Worker **niemals** abgefangen oder gecacht.

## Excel-Daten neu importieren

Die ursprünglichen Excel-Daten aus `Solar_V3.xlsx` können bei Bedarf mit Python und `openpyxl` neu in `public/js/seed-data.js` exportiert werden (`Solar_V3.xlsx` wird dabei nur lesend geöffnet):

```powershell
python tools/import_excel.py
```

## Automatisierte Tests

Die Rechenlogik (`public/js/calc.js`) wird in `public/tests.html` gegen alle Kontrollwerte aus `Solar_V3.xlsx` sowie Randfälle (kumulativer Shelly-Modus, Zahlenformate, Validierung, Proration, Amortisation, Vor-Shelly-Schätzung) getestet:

- Direkt im Browser öffnen: `public/tests.html` (oder `/tests.html` auf der deployed URL)

## Projektstruktur

```text
├── .gitignore
├── package.json              # @vercel/blob (ESM, kein Build-Schritt)
├── vercel.json               # Fluid Compute, Region fra1, no-store für /api/*
├── README.md
├── SPEC.md
├── api/
│   ├── _auth.js              # HMAC-Session-Cookie & timing-safe Passwortprüfung
│   ├── auth.js               # GET/POST/DELETE /api/auth
│   └── data.js               # GET/PUT /api/data (Private Vercel Blob + Tages-Backup)
├── tools/
│   └── import_excel.py       # Exportiert Solar_V3.xlsx -> public/js/seed-data.js
└── public/
    ├── index.html            # Hauptanwendung (Übersicht, Verlauf, Auth-Overlay)
    ├── tests.html            # Browser-Testsuite (PASS/FAIL)
    ├── manifest.webmanifest  # PWA-Manifest
    ├── sw.js                 # Service Worker (Network-first, kein /api/*-Cache)
    ├── css/style.css         # Styling (Light/Dark, mobile-first)
    ├── icons/                # App-Icons / Favicon
    └── js/
        ├── seed-data.js      # Startdaten (window.SOLAR_SEED)
        ├── calc.js           # Berechnungs- und Validierungskern (Solar.calc)
        ├── store.js          # Dual-Modus Cloud/Lokal + JSON/CSV-Export (Solar.store)
        ├── charts.js         # Handgeschriebene SVG-Diagramme (Solar.charts)
        └── app.js            # UI-Logik, Auth-Overlay & PWA-Registrierung
```
