#!/usr/bin/env python3
"""Importiert Solar_V3.xlsx (Read-only) und erzeugt public/js/seed-data.js."""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

import openpyxl


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_XLSX = ROOT / "Solar_V3.xlsx"
DEFAULT_OUT = ROOT / "public" / "js" / "seed-data.js"


def normalize_system_name(raw: str) -> str:
    text = re.sub(r"\s+", " ", raw.strip())
    # Excel verwendet teilweise "Wechsel" als Kurzform für "Wechselrichter"
    text = re.sub(r"\bWechsel\b", "Wechselrichter", text)
    return text


def format_reading_datetime(val: object) -> str:
    if isinstance(val, dt.datetime):
        if val.hour == 0 and val.minute == 0 and val.second == 0:
            return val.strftime("%Y-%m-%dT12:00")
        return val.strftime("%Y-%m-%dT%H:%M")
    if isinstance(val, dt.date):
        return f"{val.isoformat()}T12:00"
    raise ValueError(f"Unerwartetes Datum in Excel: {val!r}")


def extract_tariff_from_formulas(ws_f: openpyxl.worksheet.worksheet.Worksheet) -> float:
    for r in range(3, ws_f.max_row + 1):
        formula = ws_f.cell(r, 13).value
        if isinstance(formula, str):
            m = re.search(r"\*\s*([0-9]+(?:\.[0-9]+)?)", formula)
            if m:
                return float(m.group(1))
    return 0.294


def build_seed(xlsx_path: Path) -> dict:
    wb_v = openpyxl.load_workbook(xlsx_path, data_only=True)
    wb_f = openpyxl.load_workbook(xlsx_path, data_only=False)

    ws_solar = wb_v["Solar"]
    ws_solar_f = wb_f["Solar"]
    ws_consumption = wb_v["Stromverbrauch"]

    tariff_price = extract_tariff_from_formulas(ws_solar_f)

    readings: list[dict] = []
    systems: list[dict] = []

    # Ab Zeile 4 stehen Ablesungen in geraden Zeilen (4, 6, 8, ...),
    # Intervalldaten und Anlagenwechsel in den ungeraden Zeilen dazwischen (5, 7, 9, ...).
    row = 4
    while row <= ws_solar.max_row:
        date_val = ws_solar.cell(row, 2).value
        if date_val is None:
            row += 2
            continue

        dt_str = format_reading_datetime(date_val)
        grid_import = ws_solar.cell(row, 4).value
        grid_export = ws_solar.cell(row, 5).value

        shelly_val = None
        if len(readings) > 0:
            raw_shelly = ws_solar.cell(row - 1, 10).value
            if isinstance(raw_shelly, (int, float)):
                shelly_val = raw_shelly

        readings.append(
            {
                "id": f"r{len(readings) + 1}",
                "datetime": dt_str,
                "gridImportKwh": grid_import,
                "gridExportKwh": grid_export,
                "shellyKwh": shelly_val,
                "note": "",
            }
        )

        # Anlage für das ab dieser Ablesung beginnende Intervall (steht in row + 1, Spalte A)
        if row + 1 <= ws_solar.max_row:
            raw_sys = ws_solar.cell(row + 1, 1).value
            if isinstance(raw_sys, str) and raw_sys.strip():
                systems.append(
                    {
                        "id": f"s{len(systems) + 1}",
                        "from": dt_str[:10],
                        "name": normalize_system_name(raw_sys),
                        "costEur": None,
                    }
                )

        row += 2

    yearly_consumption: list[dict] = []
    for r in range(3, ws_consumption.max_row + 1):
        year_val = ws_consumption.cell(r, 2).value
        kwh_val = ws_consumption.cell(r, 3).value
        if isinstance(year_val, (int, float)) and isinstance(kwh_val, (int, float)):
            yearly_consumption.append(
                {
                    "year": int(year_val),
                    "kwh": kwh_val,
                }
            )

    return {
        "version": 1,
        "settings": {
            "shellyMode": "period",
            "tariffs": [{"from": "2024-01-01", "pricePerKwh": tariff_price}],
            "feedInTariff": 0,
        },
        "systems": systems,
        "readings": readings,
        "yearlyConsumption": yearly_consumption,
    }


def write_seed_js(seed: dict, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    json_str = json.dumps(seed, indent=2, ensure_ascii=False)
    content = (
        "// Automatisch erzeugt aus Solar_V3.xlsx durch tools/import_excel.py\n"
        f"window.SOLAR_SEED = {json_str};\n"
    )
    out_path.write_text(content, encoding="utf-8")


def main() -> None:
    seed = build_seed(DEFAULT_XLSX)
    write_seed_js(seed, DEFAULT_OUT)
    print(
        f"Erzeugt: {DEFAULT_OUT} "
        f"({len(seed['readings'])} Readings, {len(seed['systems'])} Systeme, "
        f"{len(seed['yearlyConsumption'])} Jahresverbrauchswerte)"
    )


if __name__ == "__main__":
    main()
