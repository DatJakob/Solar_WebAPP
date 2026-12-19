# Solar-App – gemeinsame Spezifikation
Layout: public/index.html, public/css/style.css, public/js/{calc.js,store.js,seed-data.js,charts.js,app.js}, public/manifest.webmanifest, public/sw.js, public/tests.html, public/icons/*, api/{_auth.js,auth.js,data.js}, tools/import_excel.py, package.json, vercel.json, README.md.
Classic <script> tags only, global namespace: window.Solar = { calc, store, charts }. Seed: public/js/seed-data.js sets window.SOLAR_SEED. Runs on Vercel (cloud) and directly via file:// (local).

## Datenmodell (JSON, version 1)
{ "version":1,
  "settings": { "shellyMode":"period"|"cumulative", "tariffs":[{"from":"2024-01-01","pricePerKwh":0.294}], "feedInTariff":0 },
  "systems": [ {"id":"s1","from":"2024-08-08","name":"800W Solar + 600W Wechselrichter","costEur":null,"costItems":[]}, ... ],
  "readings": [ {"id":"r1","datetime":"2025-04-10T12:00","gridImportKwh":1559,"gridExportKwh":64,"shellyKwh":null,"note":""}, ... ],
  "yearlyConsumption": [ {"year":2013,"kwh":4206}, ... ] }
datetime = date "YYYY-MM-DD" (legacy/seed values may carry "T12:00", normalized to 12:00 UTC internally).
Shelly in "period" mode belongs to the LATER reading of the interval (production since previous reading).

## Seed (from Solar_V3.xlsx)
readings (date, import, export, shelly): 2024-08-08 0/0/null; 2025-04-10 1559/64/null; 2025-06-15 1843/297/448; 2025-07-13 1908/351/182; 2025-08-24 2021/408/219; 2025-10-08 2208/436/168; 2025-11-29 2505/443/61; 2026-03-24 3151/466/146; 2026-04-18 3231/470/111; 2026-05-07 3254/478/113; 2026-06-28 3309/500/340; 2026-12-18 3487/531/null.
systems (from, name): 2024-08-08 "800W Solar + 600W Wechselrichter"; 2025-04-10 "1600W Solar + 1400W Wechselrichter"; 2025-06-15 "1600W Solar + 800W Wechselrichter + 2kWh Akku"; 2026-03-24 "1600W Solar + 1500W Wechselrichter + 4kWh Akku"; 2026-04-18 "2610W Solar + 1500W Wechselrichter + 4kWh Akku".
yearlyConsumption: 2013 4206, 2014 3999, 2015 3884, 2016 3947, 2017 3968, 2018 3387, 2019 3163.4, 2020 3035.7, 2021 3382.9, 2022 3780, 2023 2631.1, 2024 2037.4, 2025 2117.2, 2026 1693.

## Berechnung (Solar.calc) – pro Intervall prev→cur (Readings nach datetime sortiert)
days = fractional days; gridImport = Δimport; gridExport = Δexport;
solar = period: cur.shellyKwh | cumulative: cur.shelly − prev.shelly (null if unknown);
selfConsumption = solar − gridExport; selfRate = self/solar; houseConsumption = gridImport + self; autarky = self/houseConsumption;
savings = self × tariffAt(interval start) + gridExport × feedInTariff; perDay.* = value/days;
system = system active at interval start. Solar-derived fields null when solar unknown; warnings[] (negative deltas, self<0, >50 kWh/Tag etc.).
API:
 computeIntervals(data) -> Interval[] {fromId,toId,from,to,days,systemId,systemName,gridImport,gridExport,solar,selfConsumption,selfRate,houseConsumption,autarky,savings,perDay:{gridImport,gridExport,solar,selfConsumption,houseConsumption,savings},warnings}
 computeTotals(intervals) -> {days,gridImport,gridExport,solar,selfConsumption,selfRate,houseConsumption,autarky,savings,solarKnownDays}  (solar-derived sums only over solar-known intervals; autarky = self/(gridImport_solarKnown + self))
 aggregateBySystem(data, intervals) -> [{systemId,name,from,days,solarPerDay,selfRate,autarky,savingsPerDay,savings,...}]
 aggregateByMonth(intervals) / aggregateByYear(intervals) -> prorated linearly by day share: [{key:"2025-06",days,gridImport,gridExport,solar,selfConsumption,houseConsumption,savings}]
 validateReading(data, reading) -> {errors[],warnings[]} (meter values must be ≥ neighbours, datetime unique, plausibility)
 previewInterval(data, draft) -> {interval, warnings}
 tariffAt(settings, isoDate) -> number; parseNumber(str) -> number|null (accepts "1.234,5", "1234,5", "1234.5")
 systemTotalCost(sys) -> number|null (sum of costItems[].amountEur if present, else costEur)
 amortization(data, totals) -> {invest, savings, percent} (sum of systemTotalCost, null if none)

## Excel-Kontrollwerte (must match)
Interval →2025-06-15: days 66, import 284, export 233, solar 448, self 215, selfRate 0.4799, savings 63.21.
Interval →2026-06-28: days 52, import 55, export 22, solar 340, self 318, savings 93.49.
Totals up to 2026-06-28 (last interval 2026-06-28→2026-12-18 has solar null): gridImport 3309 (all intervals up to 06-28; with last interval 3487), gridExport 500, solar 1788, self 1352, selfRate 0.7562, savings 397.49.
(Excel column "Einspeisung pro Tag" had a #NAME? bug – app fixes it.)

## Backend & Auth (Vercel)
- `vercel.json`: Node.js Fluid Compute (`fluid: true`), Region `fra1`, `excludeFiles: "{public,tools}/**"` for `api/**`, `Cache-Control: no-store` on `/api/*`.
- `api/_auth.js`: HMAC-SHA256 session cookie `solar_auth` (90 days / `Max-Age=7776000`, `HttpOnly; SameSite=Lax; Path=/`, `+ Secure` on Vercel/HTTPS), timing-safe password and signature checks via `APP_PASSWORD` (optional `SESSION_SECRET`).
- `api/auth.js`: `GET` → `{ authRequired, authenticated }`, `POST` `{ password }` → sets cookie (or `401`), `DELETE` → clears cookie.
- `api/data.js`: Auth-gated (`401 AUTH_REQUIRED`) `GET`/`PUT` against Private Vercel Blob (`solar-data.json`, `access: 'private'`, `useCache: false`, `allowOverwrite: true`) plus best-effort daily backup `backups/solar-data-YYYY-MM-DD.json`. Returns `503` if `BLOB_READ_WRITE_TOKEN` is missing, `400` on invalid payload.

## Storage (Solar.store)
Dual mode ("cloud" | "local"):
- On http:/https:: checkAuth() (GET /api/auth), login(password) (POST /api/auth), logout() (DELETE /api/auth), loadData() (GET /api/data with credentials:'same-origin', cache:'no-store'; initializes empty cloud via PUT /api/data using localStorage or SOLAR_SEED; falls back to local on 503/network error; throws err.code='AUTH_REQUIRED' on 401), saveData(data) (always mirrors to localStorage + PUT /api/data in cloud mode; throws AUTH_REQUIRED on 401).
- On file://: immediate localStorage "solar-data-v1" → else SOLAR_SEED without any /api/ requests.
Exports: load/loadData, save/saveData, reset/resetToSeed, getSeed, checkAuth, login, logout, storageMode(), authRequired()/isAuthRequired(), isAuthenticated(), exportJson(data), importJson(file), exportCsv(intervals), validateData(raw).

## UI (German, mobile-first, light/dark)
Tabs (2-tab layout):
- "Übersicht" (default first tab, read-only analytics): toggleable Vor-Shelly-Schätzung bar (reverse-meter 100% self-consumption phase + pre-Shelly seasonal PVGIS estimate, editable parameters), KPI cards (Ersparnis gesamt €, Eigenverbrauchsquote, Autarkie, Solarertrag, Ø Verbrauch/Tag, seit letzter Ablesung), Amortisation progress + time-based balance chart with break-even forecast, 3 SVG charts (monthly prorated chart full width, cumulative savings line, yearly consumption bars), Anlagen-Phasen comparison table, computed intervals table at the bottom.
- "Verlauf" (all editable data entry & backup on one page with quick-jump bar): Erfassen (date-only default=today, 3 inputmode=decimal fields, valid period hint, no live preview card), Erfasste Zählerstände (with Zeitraum column, edit/delete), Anlagen-Phasen & Investitionskosten (multiple costItems incl. negative subsidies), Stromtarife, Jahresverbrauch (Historie), Daten & Sicherung (Export JSON/CSV, Import JSON, Reset auf Seed, storage mode indicator).
UI fixes shellyMode="period" and feedInTariff=0 (no Shelly-Modus or Einspeisevergütung controls in the UI).
