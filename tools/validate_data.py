# -*- coding: utf-8 -*-
"""Validate the merged platform data (original 45 + new 104).

Run: python tools/validate_data.py
Also checks the new rows cell-by-cell against source/museums104.xlsx.
"""
import json
import os
import sys

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
BASE = os.path.join(DATA, "base45")
XLSX = os.path.join(ROOT, "source", "museums104.xlsx")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parse_open_rules import parse_open_text  # noqa: E402

errors = []


def chk(cond, msg):
    if not cond:
        errors.append(msg)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def s(v):
    return "" if v is None else str(v).strip()


def n(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    x = float(v)
    return int(x) if x.is_integer() else x


def main():
    museums = load(os.path.join(DATA, "museums.json"))
    panel = load(os.path.join(DATA, "panel.json"))
    sources = load(os.path.join(DATA, "sources.json"))
    fields = load(os.path.join(DATA, "field_dictionary.json"))
    meta = load(os.path.join(DATA, "meta.json"))
    geo = load(os.path.join(DATA, "provinces.geojson"))
    bm = load(os.path.join(BASE, "museums.json"))
    bp = load(os.path.join(BASE, "panel.json"))
    bs = load(os.path.join(BASE, "sources.json"))

    chk(len(museums) == 149, "museum count != 149: %d" % len(museums))
    chk(len({m["id"] for m in museums}) == 149, "museum ids not unique")
    chk(len({m["museumId"] for m in museums}) == 149, "museumId not unique")
    chk([m["id"] for m in museums] == list(range(1, 150)), "ids are not 1..149")
    chk(len({m["province"] for m in museums}) == 9, "province count != 9")
    chk(len(panel) == 1043, "panel rows != 1043: %d" % len(panel))
    chk(len(sources) == 4533, "sources != 4533: %d" % len(sources))
    chk(len(fields) == 50, "field dictionary != 50: %d" % len(fields))
    chk(meta["museumCount"] == 149 and meta["panelRows"] == 1043
        and meta["sourceRows"] == 4533, "meta counts mismatch")

    # Original 45 records must be untouched.
    chk(museums[:45] == bm, "original 45 museum records changed")
    chk(panel[:len(bp)] == bp, "original panel records changed")
    chk(sources[:len(bs)] == bs, "original source records changed")

    # Panel completeness and references.
    ids = {m["museumId"] for m in museums}
    names = {m["name"] for m in museums}
    by_museum = {}
    for p in panel:
        by_museum.setdefault(p["museumId"], []).append(p)
        chk(p["museumId"] in ids, "panel references unknown museumId %s" % p["museumId"])
    for m in museums:
        years = sorted(p["year"] for p in by_museum.get(m["museumId"], []))
        chk(years == list(range(2019, 2026)), "%s panel years incomplete" % m["name"])
    chk(all(x["museum"] in names for x in sources), "source references unknown museum")

    # Tiers and ranking values.
    tiers = {"宽松": 0, "适中": 0, "偏挤": 0, "未公示": 0}
    for m in museums:
        tiers[m["tier"]] += 1
        if m["saturation"] is None:
            chk(m["tier"] == "未公示", "%s null saturation has tier" % m["name"])
        else:
            exp = "宽松" if m["saturation"] < 0.5 else ("适中" if m["saturation"] < 0.9 else "偏挤")
            chk(m["tier"] == exp, "%s tier mismatch" % m["name"])
        chk(isinstance(m.get("zones"), list) and m["zones"], "%s zones empty" % m["name"])
    chk(tiers == {"宽松": 39, "适中": 23, "偏挤": 13, "未公示": 74},
        "tier counts mismatch: %s" % tiers)
    chk(meta["tiers"] == tiers, "meta tiers mismatch")
    chk(meta["rankableCount"] == 75, "rankable count != 75")
    chk(meta["notRankableCount"] == 74, "not rankable count != 74")

    # Cell-by-cell check of the 104 new rows.
    wb = openpyxl.load_workbook(XLSX, read_only=True, data_only=True)
    rows = list(wb["104家馆核查表"].iter_rows(min_row=4, max_row=107, values_only=True))
    chk(len(rows) == 104, "workbook rows != 104")
    given_sat = 0
    numeric_cap = 0
    for i, row in enumerate(rows):
        m = museums[45 + i]
        mid = 46 + i
        tag = "%d %s" % (mid, s(row[1]))
        chk(m["id"] == mid and m["museumId"] == "m%03d" % mid, tag + " id wrong")
        chk(m["name"] == s(row[1]), tag + " name")
        chk(m["systemName"] == s(row[2]), tag + " systemName")
        chk(m["province"] == s(row[3]) and m["city"] == s(row[4]), tag + " province/city")
        chk(m["level"] == s(row[7]), tag + " level")
        chk(m["free"] == (s(row[8]) == "是"), tag + " free")
        chk(m["included"] == s(row[6]) and m["geocodeStatus"] == s(row[23]), tag + " extra fields")
        for j, y in enumerate(range(2019, 2026)):
            exp = n(row[9 + j])
            chk(m["visitors"][str(y)] == exp, tag + " visitors %d" % y)
            chk(m["visitors2025"] == n(row[15]), tag + " visitors2025")
            p = [x for x in by_museum[m["museumId"]] if x["year"] == y][0]
            chk(p["visitorsWan"] == exp, tag + " panel %d" % y)
        chk(m["visitors2025Exact"] == n(row[16]), tag + " exact visitors")
        chk(m["collectionCount"] == n(row[17]) and m["preciousRelics"] == n(row[18]), tag + " collections")
        chk(m["exhibitions2025"] == n(row[19]), tag + " exhibitions")
        chk(m["address"] == s(row[20]), tag + " address")
        chk(m["lon"] == n(row[21]) and m["lat"] == n(row[22]), tag + " coords")
        chk(m["openText"] == s(row[24]) and m["closedText"] == s(row[25]), tag + " open/closed text")
        chk(m["openDays"] == n(row[26]), tag + " openDays")
        chk(m["capacityValue"] == n(row[27]), tag + " capacity")
        chk(m["capacityBasis"] == s(row[28]) and m["capacityDate"] == s(row[29]), tag + " capacity basis/date")
        chk(m["capacitySource"] == s(row[30]) and m["capacityUsability"] == s(row[31]), tag + " capacity source/usability")
        chk(m["officialTip"] == s(row[32]) and m["highlights"] == s(row[33]), tag + " tip/highlights")
        sat = n(row[34])
        chk(m["saturation"] == sat, tag + " saturation must use AI column as-is")
        if sat is None:
            chk(m["saturation"] is None, tag + " saturation filled when source blank")
        else:
            given_sat += 1
        if n(row[27]) is None:
            chk(m["capacityStatus"] == "empty", tag + " capacity status")
        else:
            numeric_cap += 1
            chk(m["capacityStatus"] == "numeric", tag + " capacity status")
        chk(m["dataNote"] == s(row[35]) and m["auditStatus"] == s(row[36]), tag + " note/audit")
        exp_z = parse_open_text(row[24], row[25])
        chk(m["zones"] == exp_z["zones"] and m["parseStatus"] == exp_z["parseStatus"],
            tag + " parsed zones do not match conservative parser")
        for z in m["zones"]:
            for r in z["rules"]:
                if not r["segments"]:
                    chk(m["parseStatus"] in ("未解析", "部分解析"), tag + " unresolved rule claims complete")
    chk(given_sat == 43, "new rows with source saturation != 43: %d" % given_sat)
    chk(numeric_cap == 57, "new rows with numeric capacity != 57: %d" % numeric_cap)

    # New source rows match the source sheet length.
    src_rows = sum(1 for r in wb["来源表"].iter_rows(min_row=2, values_only=True)
                   if r and any(s(v) for v in r))
    chk(len(sources) - len(bs) == src_rows == 2913,
        "new source rows mismatch: %d / %d" % (len(sources) - len(bs), src_rows))

    # Bundle must equal the JSON files.
    with open(os.path.join(DATA, "bundle.js"), encoding="utf-8") as f:
        bundle = f.read()
    marker = ";\nwindow.PROVINCES_GEOJSON="
    chk(bundle.startswith("window.PLATFORM_DATA="), "bundle prefix")
    a, b = bundle[len("window.PLATFORM_DATA="):].split(marker, 1)
    platform = json.loads(a)
    chk(platform["museums"] == museums and platform["panel"] == panel
        and platform["sources"] == sources and platform["fieldDictionary"] == fields
        and platform["meta"] == meta, "bundle PLATFORM_DATA differs from JSON")
    chk(json.loads(b.rstrip().rstrip(";")) == geo, "bundle geojson differs from file")

    if errors:
        print("FAILED: %d error(s)" % len(errors))
        for e in errors[:60]:
            print(" -", e)
        sys.exit(1)
    print("OK: 149 museums, 1043 panel rows, 4533 sources, 75 rankable, 74 not rankable")
    print("Tiers:", tiers, "| zones parse:", meta["parseCounts"])


if __name__ == "__main__":
    main()
