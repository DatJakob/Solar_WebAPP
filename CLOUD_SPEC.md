# Solar-Tracker Cloud-Spezifikation (Vercel + Private Blob)

Diese Spezifikation beschreibt die Architektur auf dem Branch **`vercel-cloud`**. Der Branch `main` bleibt als lokale, serverlose HTML-Version unberührt.

## Ziel

Die Solar-Tracker Web-App soll von überall und von jedem Gerät über Vercel erreichbar sein, ohne Build-Schritt, mit persistenter Datenspeicherung in einem **privaten Vercel Blob Store** (`fra1`) und optionalem Passwortschutz über `APP_PASSWORD`.

Gleichzeitig soll die App im Offline-/Lokalmodus (`file://` oder falls keine Cloud erreichbar ist) weiterhin funktionieren.

## Dateistruktur & Zuständigkeiten

- **`backend` besitzt:**
  - `package.json`
  - `vercel.json`
  - `api/_auth.js`
  - `api/auth.js`
  - `api/data.js`
  - `tools/import_excel.py` (Ausgabepfad auf `public/js/seed-data.js` anpassen)
- **`frontend` besitzt:**
  - `public/js/store.js`
  - `public/js/app.js`
  - `public/index.html`
  - `public/css/style.css`
  - `public/manifest.webmanifest`
  - `public/sw.js`
  - `public/tests.html` (prüfen, ob Tests unverändert laufen)
  - `README.md`
  - `SPEC.md`
- **Nicht anfassen (unverändert übernehmen):**
  - `public/js/calc.js`
  - `public/js/charts.js`
  - `public/js/seed-data.js`
  - `public/icons/*`
  - Keine `*.lnk`-Dateien oder lokale JSON-Exporte committen!

## Backend-Vertrag

### 1. `package.json`
```json
{
  "name": "solar-tracker",
  "private": true,
  "type": "module",
  "dependencies": {
    "@vercel/blob": "latest"
  }
}
```
Kein Build-Skript nötig (statisches Frontend in `public/`, Node.js ESM Functions in `api/`).

### 2. `vercel.json`
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "fluid": true,
  "regions": ["fra1"],
  "functions": {
    "api/**": {
      "excludeFiles": "{public,tools}/**"
    }
  },
  "headers": [
    {
      "source": "/api/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "no-store" }
      ]
    }
  ]
}
```
Hinweis: Keine `runtime: 'edge'` setzen — Standard Node.js Runtime auf Fluid Compute nutzen.

### 3. `api/_auth.js`
ESM-Hilfsmodul mit `node:crypto` (`createHmac`, `timingSafeEqual`):
- Liest `process.env.APP_PASSWORD` (`.trim()`).
- Secret für HMAC: `(process.env.SESSION_SECRET || process.env.APP_PASSWORD || '').trim()`.
- Cookie-Name: `solar_auth`.
- Token-Format: `v1.<expiresMs>.<hmacHex>` (SHA-256 HMAC über `v1.<expiresMs>` mit Secret).
- Gültigkeit: 90 Tage (`Max-Age=7776000`).
- Cookie-Attribute: `HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000` + `; Secure`, sobald `process.env.VERCEL === '1'` oder Request-URL mit `https:` beginnt (bzw. `x-forwarded-proto === 'https'`).
- Timing-safe Vergleich für Passwort und Signatur (`timingSafeEqual` nach Längenprüfung).
- Exportiert:
  - `isAuthRequired()` → `Boolean(getPassword())`
  - `verifyPassword(input)` → `boolean`
  - `isAuthenticated(request)` → `true`, wenn `!isAuthRequired()`, sonst Cookie parsen, Ablaufdatum & HMAC prüfen
  - `createSessionCookie(request)` → `Set-Cookie`-String
  - `clearSessionCookie(request)` → `Set-Cookie`-String mit `Max-Age=0`

### 4. `api/auth.js`
Named exports (Web `Request`/`Response` API für Vercel Functions Node.js):
- Alle Antworten mit `Cache-Control: no-store` und `Content-Type: application/json; charset=utf-8`.
- `GET`: `{ authRequired, authenticated }` (200).
- `POST`: liest JSON `{ password }`.
  - Falls `!isAuthRequired()`: 200 `{ authRequired: false, authenticated: true }`.
  - Bei korrektem Passwort: 200 `{ authRequired: true, authenticated: true }` + `Set-Cookie: createSessionCookie(request)`.
  - Bei falschem Passwort oder fehlendem Passwort: 401 `{ error: 'Falsches Passwort.' }`.
- `DELETE`: 200 `{ authRequired, authenticated: !authRequired }` + `Set-Cookie: clearSessionCookie(request)`.
- Fehler in `catch` mit `console.error` loggen (niemals Passwörter/Tokens loggen!).

### 5. `api/data.js`
Named exports (`GET`, `PUT`):
- Alle Antworten mit `Cache-Control: no-store`.
- Auth-Gate: wenn `!isAuthenticated(request)` → 401 `{ error: 'Anmeldung erforderlich.', code: 'AUTH_REQUIRED' }`.
- Prüft `process.env.BLOB_READ_WRITE_TOKEN`: falls fehlt → 503 `{ error: 'Cloud-Speicher ist nicht konfiguriert.' }`.
- Blob-Dateiname: `solar-data.json`.
- Tägliches Backup (best-effort, schlägt Hauptspeicherung nicht fehl): `backups/solar-data-YYYY-MM-DD.json`.
- **`GET`**:
  - Ruft `get('solar-data.json', { access: 'private', useCache: false })` aus `@vercel/blob` auf.
  - Wenn `result === null` oder `result.statusCode === 404` (bzw. `BlobNotFoundError`) → 200 `{ initialized: false }`.
  - Sonst Stream mit `await new Response(result.stream).text()` lesen und JSON parsen → 200 `{ initialized: true, data }`.
- **`PUT`**:
  - Validiert JSON-Payload: Objekt mit `version === 1`, Objekt `settings`, Arrays `systems` und `readings`. Ungültig → 400 `{ error: 'Ungültiges Datenformat.' }`.
  - Schreibt `solar-data.json` mit:
    `put('solar-data.json', body, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' })`
  - Best-effort Tages-Backup `backups/solar-data-YYYY-MM-DD.json` (gleiche `put`-Optionen, Fehler nur per `console.error` protokollieren).
  - Antwort: 200 `{ ok: true, updatedAt: new Date().toISOString() }`.
- Fehler in `catch` mit `console.error` loggen.

### 6. `tools/import_excel.py`
Ausgabepfad von `app/js/seed-data.js` auf `public/js/seed-data.js` aktualisieren.

## Frontend-Vertrag

### 1. `public/js/store.js`
Dual-Modus (`'cloud' | 'local'`), kompatibel mit dem bestehenden globalen `Solar.store`-API:
- Auf `http:` / `https:` versucht `store.js`:
  - `checkAuth()` → `GET /api/auth` (`credentials: 'same-origin'`, `cache: 'no-store'`) → `{ authRequired, authenticated }`.
  - `login(password)` → `POST /api/auth` (`JSON.stringify({ password })`).
  - `logout()` → `DELETE /api/auth`.
  - `load()` → `GET /api/data` (`credentials: 'same-origin'`, `cache: 'no-store'`).
    - Bei HTTP `401`: wirft Fehler mit `err.code = 'AUTH_REQUIRED'`.
    - Bei HTTP `200` und `initialized === false`: initialisiert Cloud-Speicher per `PUT /api/data` mit `readLocalStorage() || getSeed()`, setzt `storageMode = 'cloud'`, gibt Daten zurück.
    - Bei HTTP `200` und `initialized === true`: spiegelt lokal als Cache in `localStorage`, setzt `storageMode = 'cloud'`, gibt `data` zurück.
    - Bei HTTP `503` oder Netzwerkfehler: fällt sauber auf `storageMode = 'local'` (`localStorage` → `getSeed()`) zurück.
  - `save(data)` → schreibt immer lokal in `localStorage` (Cache/Fallback). Im `'cloud'`-Modus zusätzlich `PUT /api/data`. Bei `401` Fehler mit `err.code = 'AUTH_REQUIRED'` werfen.
- Auf `file://`: sofort `storageMode = 'local'`, keine `fetch`-Aufrufe auf `/api/`.
- Bestehende Methoden (`load`, `save`, `reset`, `exportJson`, `importJson`, `getSeed`, etc.) beibehalten und zusätzlich `checkAuth`, `login`, `logout`, `storageMode`, `authRequired` (bzw. Getter) exportieren.

### 2. UI (`public/index.html`, `public/css/style.css`, `public/js/app.js`)
Alle bestehenden Funktionen und das schlanke Design **strikt beibehalten**:
- Titel **`Solar-Tracker`**
- **Keine** redundanten Unterzeilen unter Überschriften
- **2 Tabs**: `Übersicht` (Standard/zuerst) und `Verlauf` (enthält Erfassen, Ablesungen, Anlagen & Kosten, Stromtarife, Jahresverbrauch, Daten & Sicherung)
- Kein Shelly-Modus / keine Einspeisevergütung-UI, keine Live-Vorschau-Karte, keine Notiz-Spalte/-Eingabe
- `Vor-Shelly-Schätzung`-Umschalter, Amortisations-Zeitverlauf mit saisonaler Prognose, proportionale X-Achse bei Kumulativer Ersparnis, `Anlagen-Phasen im Vergleich` neueste zuerst mit `von → bis`, `Berechnete Intervalle` unten auf Übersicht mit `Ersparnis / Tag`, ausgerichtete `td.row-actions`, Datum-only-Inputs, dynamische Platzhalter mit letztem Wert.

Neu für Cloud:
- Dezentes deutsches Login-Overlay (`#auth-overlay`) mit Passwort-Eingabe und Fehleranzeige (nur sichtbar, wenn `authRequired && !authenticated` bzw. `AUTH_REQUIRED` auftritt).
- Abmelde-Button `#btn-logout` im Header (nur sichtbar, wenn `authRequired` true ist).
- `#storage-badge` zeigt **`Cloud`** (bei `storageMode === 'cloud'`) bzw. **`Lokal`** (bei `storageMode === 'local'`).
- Beim `save()`-Fehler mit `AUTH_REQUIRED` das Login-Overlay wieder einblenden.
- Optional kurzes Speicher-Status-Feedback (Fehler bei fehlgeschlagener Cloud-Speicherung klar anzeigen, keine nervigen Popups bei Erfolg).
- `public/manifest.webmanifest`:
  - `name`: `"Solar-Tracker"`, `short_name`: `"Solar-Tracker"`, `start_url`: `"/"`, `display`: `"standalone"`, `theme_color`: `"#f59e0b"`, `background_color`: `"#0f172a"` (bzw. passend zum App-Theme), Icons `icons/icon-192.png` und `icons/icon-512.png`.
- `public/sw.js`:
  - Network-first Caching für statische Dateien (`/`, `/index.html`, `/css/*`, `/js/*`, `/icons/*`, `/manifest.webmanifest`).
  - **Niemals** `/api/*`-Anfragen abfangen oder cachen!
  - In `public/index.html` / `public/js/app.js` nur unter `http:`/`https:` registrieren (nicht auf `file://`).

## Vercel-Zielkonfiguration

- Team: `datjakobs-projects` (`team_WfqodPiRvAgN6ijcVS2yKC7A`)
- GitHub-Repo: `DatJakob/Solar_WebAPP`
- Branch: `vercel-cloud` (`main` bleibt unberührt!)
- Vercel-Projektname: `solar-tracker`
- Private Blob Store: `solar-tracker-data` (`access: "private"`, `region: "fra1"`)
- Optionale Env-Var: `APP_PASSWORD` (setzt der Nutzer oder wir auf Wunsch)

## Sicherheit & Git-Regeln

- Alle Commit-Messages auf Deutsch mit Präfix (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`).
- Niemals Tokens, Passwörter oder die persönliche JSON-Exportdatei (`solar-data-2026-12-19.json`) ins Repo committen.
- Niemals `*.lnk` committen.
- Keine unangeforderten Browser-Subagent-Checks — Verifikation über Code-Review, `public/tests.html` / JS-Syntax-Check (Python/Regex falls kein Node vorhanden), Vercel Build-/Runtime-Logs und HTTP-Checks der `/api/*`-Endpunkte.
