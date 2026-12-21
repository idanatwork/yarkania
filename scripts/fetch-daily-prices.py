#!/usr/bin/env python3
"""Fetch daily wholesale produce prices into data/daily-prices.json.

Sources:
  - plants: Plant Production and Marketing Board (מועצת הצמחים / plants.moonsite.co.il)
  - moag:   Ministry of Agriculture daily survey (מחירי תוצרת הארץ / prices.moag.gov.il)

Uses Python stdlib only. If a source is unreachable (e.g. geo-restricted ELB),
existing entries for that source in data/daily-prices.json are preserved.
"""
from __future__ import annotations

import datetime as dt
import html as htmllib
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "data", "daily-prices.json")
PLANTS_URL = "https://plants.moonsite.co.il/"
MOAG_URL = "https://prices.moag.gov.il/"


def parse_price(raw: str) -> float | None:
    s = (raw or "").strip().replace(",", "")
    m = re.search(r"\d+(?:\.\d+)?", s)
    if not m:
        return None
    val = float(m.group(0))
    return round(val, 2) if val > 0 else None


def normalize_date(raw: str) -> str:
    raw = (raw or "").strip()
    m = re.match(r"^(\d{2})/(\d{2})/(\d{2})$", raw)
    if m:
        d, mo, y = m.groups()
        return f"20{y}-{mo}-{d}"
    m = re.match(r"^(\d{2})[./](\d{2})[./](\d{4})$", raw)
    if m:
        d, mo, y = m.groups()
        return f"{y}-{mo}-{d}"
    if re.match(r"^\d{4}-\d{2}-\d{2}$", raw):
        return raw
    return raw


def fetch_html(url: str, timeout: int = 20) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; YarkaniaPriceSync/1.0)",
            "Accept-Language": "he-IL,he;q=0.9,en;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def extract_table_rows(raw_html: str) -> list[list[str]]:
    out = []
    for row_html in re.findall(r"<tr[^>]*>(.*?)</tr>", raw_html, re.S | re.I):
        cells = []
        for cell_html in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row_html, re.S | re.I):
            txt = re.sub(r"<[^>]+>", " ", htmllib.unescape(cell_html))
            txt = re.sub(r"\s+", " ", txt).strip()
            cells.append(txt)
        if cells:
            out.append(cells)
    return out


def fetch_plants() -> dict | None:
    try:
        raw = fetch_html(PLANTS_URL)
    except Exception as exc:
        print(f"[plants] fetch failed: {exc}", file=sys.stderr)
        return None

    items = []
    latest_date = ""
    for cells in extract_table_rows(raw):
        if len(cells) >= 4 and re.match(r"^\d{2}/\d{2}/\d{2}$", cells[0]):
            iso = normalize_date(cells[0])
            name = cells[1]
            grade_a = parse_price(cells[2])
            premium = parse_price(cells[3])
            if not name or (grade_a is None and premium is None):
                continue
            # Council lists lettuce as a crate of 8 units ("חסה 8 יחידות")
            unit = "kg"
            divisor = 1
            if "8 יחידות" in name:
                unit = "unit"
                divisor = 8
            elif "יחידה" in name or "יח'" in name:
                unit = "unit"
            if divisor > 1:
                grade_a = round(grade_a / divisor, 2) if grade_a is not None else None
                premium = round(premium / divisor, 2) if premium is not None else None
            if iso > latest_date:
                latest_date = iso
            items.append({
                "name": name,
                "gradeA": grade_a,
                "premium": premium,
                "unit": unit,
                **({"packNote": f"מחושב מתוך אריזה של {divisor} יח׳"} if divisor > 1 else {}),
            })
    if not items:
        print("[plants] no price rows parsed", file=sys.stderr)
        return None
    return {
        "label": "מועצת הצמחים (תקליט ירקות)",
        "url": PLANTS_URL,
        "date": latest_date,
        "scope": "ירקות ארצי",
        "items": items,
    }


def fetch_moag() -> dict | None:
    try:
        raw = fetch_html(MOAG_URL)
    except Exception as exc:
        print(f"[moag] fetch failed: {exc}", file=sys.stderr)
        return None

    date_m = re.search(r"(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})", raw)
    latest_date = normalize_date(date_m.group(1)) if date_m else ""
    items = []
    for cells in extract_table_rows(raw):
        if len(cells) >= 3:
            name = cells[0]
            if not name or name in ("תוצרת",):
                continue
            grade_a = parse_price(cells[1])
            premium = parse_price(cells[2])
            if grade_a is None and premium is None:
                continue
            unit = "unit" if ("יחידה" in name or "יח'" in name) else "kg"
            items.append({
                "name": name,
                "gradeA": grade_a,
                "premium": premium,
                "unit": unit,
            })
    if not items:
        print("[moag] no price rows parsed (may require JS rendering or IL IP)", file=sys.stderr)
        return None
    return {
        "label": "משרד החקלאות (תוצרת הארץ)",
        "url": MOAG_URL,
        "date": latest_date,
        "scope": "שוק צריפין · פירות וירקות",
        "items": items,
    }


def load_existing() -> dict:
    if os.path.exists(OUT_PATH):
        with open(OUT_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)
    return {"updatedAt": "", "sources": {}}


def main() -> int:
    data = load_existing()
    sources = data.setdefault("sources", {})
    changed = False

    plants = fetch_plants()
    if plants:
        sources["plants"] = plants
        print(f"[plants] updated {len(plants['items'])} items ({plants['date']})")
        changed = True

    moag = fetch_moag()
    if moag:
        sources["moag"] = moag
        print(f"[moag] updated {len(moag['items'])} items ({moag['date']})")
        changed = True

    if changed:
        data["updatedAt"] = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
        with open(OUT_PATH, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
        print(f"Wrote {OUT_PATH}")
    else:
        print("No sources updated.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
