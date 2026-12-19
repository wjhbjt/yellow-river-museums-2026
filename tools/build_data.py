# -*- coding: utf-8 -*-
"""Build the platform data: original 45 museums + 104 museums from the new workbook.

Inputs are stable snapshots, never the generated output:
  data/base45/*.json          original 45-museum data
  source/museums104.xlsx      new workbook (104家馆核查表 row 4-107, 来源表)
  data/provinces.geojson      unchanged map geometry

Run: python tools/build_data.py
"""
import json
import os
import re
import sys

import openpyxl

from parse_open_rules import parse_open_text

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
BASE = os.path.join(DATA, "base45")
XLSX = os.path.join(ROOT, "source", "museums104.xlsx")

PROVINCE_ORDER = ["青海", "四川", "甘肃", "宁夏", "内蒙古", "陕西", "山西", "河南", "山东"]


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, value):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(value, f, ensure_ascii=False, indent=1)
        f.write("\n")


def text(v):
    return "" if v is None else str(v).strip()


def number(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    n = float(v)
    return int(n) if n.is_integer() else n


def count(v):
    n = number(v)
    return None if n is None else int(n)


def tier_of(sat):
    if sat is None:
        return "未公示"
    if sat < 0.5:
        return "宽松"
    if sat < 0.9:
        return "适中"
    return "偏挤"


def read_new_sheet():
    wb = openpyxl.load_workbook(XLSX, read_only=True, data_only=True)
    ws = wb["104家馆核查表"]
    rows = list(ws.iter_rows(min_row=4, max_row=107, values_only=True))
    if len(rows) != 104 or any(r[1] is None for r in rows):
        raise ValueError("104家馆核查表 must contain 104 data rows in rows 4-107")
    return rows, wb["来源表"]


def new_museum(row, seq):
    sat = number(row[34])
    cap = number(row[27])
    mid = 45 + seq
    visitors = {}
    for i, year in enumerate(range(2019, 2026)):
        visitors[str(year)] = number(row[9 + i])
    rec = {
        "id": mid,
        "museumId": "m%03d" % mid,
        "name": text(row[1]),
        "systemName": text(row[2]),
        "province": text(row[3]),
        "city": text(row[4]),
        "status": text(row[5]),
        "level": text(row[7]),
        "free": text(row[8]) == "是",
        "freeText": text(row[8]),
        "visitors": visitors,
        "visitors2025": visitors["2025"],
        "visitors2025Exact": count(row[16]),
        "collectionCount": count(row[17]),
        "preciousRelics": count(row[18]),
        "exhibitions2025": count(row[19]),
        "address": text(row[20]),
        "lon": number(row[21]),
        "lat": number(row[22]),
        "openDays": count(row[26]),
        "openText": text(row[24]),
        "closedText": text(row[25]),
        "capacityRaw": text(row[27]),
        "capacityValue": cap,
        "capacityLabel": text(row[28]) or ("有数值" if cap is not None else "空白"),
        "capacityStatus": "numeric" if cap is not None else "empty",
        "capacityBasis": text(row[28]),
        "capacityDate": text(row[29]),
        "capacitySource": text(row[30]),
        "capacityUsability": text(row[31]),
        "officialTip": text(row[32]),
        "highlights": text(row[33]),
        "saturation": sat,
        "tier": tier_of(sat),
        "dataNote": text(row[35]),
        "auditStatus": text(row[36]),
        "included": text(row[6]),
        "geocodeStatus": text(row[23]),
        "batch": "104家新增",
        "sourceRow": seq + 3,
    }
    rec.update(parse_open_text(row[24], row[25]))
    return rec


def read_sources(ws, names):
    out = []
    for idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if row is None or all(v is None or text(v) == "" for v in row):
            continue
        raw_name = text(row[1])
        museum = raw_name
        m = re.search(r"(\d+)$", text(row[3]))
        if m:
            seq = int(m.group(1)) - 3
            if 1 <= seq <= len(names):
                museum = names[seq - 1]
        if museum not in names:
            if raw_name in names:
                museum = raw_name
            else:
                hits = [n for n in names if raw_name and (raw_name in n or n in raw_name)]
                if len(hits) == 1:
                    museum = hits[0]
        out.append({
            "row": idx,
            "museum": museum,
            "museumRaw": raw_name,
            "item": text(row[2]),
            "cell": text(row[3]),
            "value": text(row[4]),
            "url": text(row[5]),
            "accessDate": text(row[6]),
            "method": text(row[7]),
            "coverage": text(row[8]),
            "unit": text(row[9]),
            "caliber": text(row[10]),
            "copyright": text(row[11]) if len(row) > 11 else "",
        })
    return out


def main():
    old_museums = read_json(os.path.join(BASE, "museums.json"))
    old_panel = read_json(os.path.join(BASE, "panel.json"))
    old_sources = read_json(os.path.join(BASE, "sources.json"))
    fields = read_json(os.path.join(BASE, "field_dictionary.json"))
    old_meta = read_json(os.path.join(BASE, "meta.json"))
    geo = read_json(os.path.join(DATA, "provinces.geojson"))

    rows, source_ws = read_new_sheet()
    new_museums = [new_museum(row, i) for i, row in enumerate(rows, 1)]

    museums = old_museums + new_museums
    panel = list(old_panel)
    for m in new_museums:
        for year in range(2019, 2026):
            panel.append({
                "museumId": m["museumId"], "name": m["name"],
                "year": year, "visitorsWan": m["visitors"][str(year)],
            })
    sources = old_sources + read_sources(source_ws, [m["name"] for m in new_museums])

    # All 50 dictionary entries from the original workbook already cover the new fields.
    if len(fields) != 50:
        raise ValueError("base45 field dictionary is expected to have 50 entries")

    tiers = {"宽松": 0, "适中": 0, "偏挤": 0, "未公示": 0}
    cap_status = {"numeric": 0, "text": 0, "empty": 0}
    parse_counts = {}
    province_counts = {}
    for m in museums:
        tiers[m["tier"]] += 1
        cap_status[m.get("capacityStatus", "empty")] += 1
        parse_counts[m["parseStatus"]] = parse_counts.get(m["parseStatus"], 0) + 1
        province_counts[m["province"]] = province_counts.get(m["province"], 0) + 1

    miss_by_year = {}
    for y in range(2019, 2026):
        miss_by_year[str(y)] = sum(1 for m in museums if m["visitors"].get(str(y)) is None)

    newest = new_museums
    meta = {
        "version": "v1.1",
        "dataFile": "45家馆核查表 + 黄河流域104家博物馆数据（104家馆核查表）",
        "dataSheet": "45家馆核查表；104家馆核查表第4–107行",
        "dataCutoff": "2026-12-16（新增104家）/ 2026-12-13（原45家）",
        "museumCount": len(museums),
        "provinceCount": len(province_counts),
        "panelRows": len(panel),
        "sourceRows": len(sources),
        "fieldCount": len(fields),
        "capacity": cap_status,
        "tiers": tiers,
        "rankableCount": sum(1 for m in museums if m["saturation"] is not None),
        "notRankableCount": sum(1 for m in museums if m["saturation"] is None),
        "freeCount": sum(1 for m in museums if m["free"]),
        "paidCount": sum(1 for m in museums if not m["free"]),
        "parseCounts": parse_counts,
        "provinceCounts": {p: province_counts.get(p, 0) for p in PROVINCE_ORDER},
        "nameDiffCount": sum(1 for m in museums if m["name"] != m["systemName"]),
        "visitorsMissingByYear": miss_by_year,
        "preciousMissingCount": sum(1 for m in museums if m.get("preciousRelics") is None),
        "saturationMissingCount": sum(1 for m in museums if m["saturation"] is None),
        "batches": [
            {"name": "原45家", "count": len(old_museums), "cutoff": "2026-12-13", "source": "45家馆核查表"},
            {"name": "新增104家", "count": len(new_museums), "cutoff": "2026-12-16",
             "source": "黄河流域104家博物馆数据（104家馆核查表）"},
        ],
        "newBatch": {
            "capacityNumeric": sum(1 for m in newest if m["capacityStatus"] == "numeric"),
            "capacityBlank": sum(1 for m in newest if m["capacityStatus"] == "empty"),
            "saturationGiven": sum(1 for m in newest if m["saturation"] is not None),
            "usability": {
                u: sum(1 for m in newest if m["capacityUsability"] == u) for u in ("A", "B", "C")
            },
        },
        "boundaries": [
            "合并展示两批数据：原45家（截至2026-12-13）与新增104家（截至2026-12-16），来源与时点不同",
            "年度参观量 + 承载量的相对比较，不是实时客流",
            "承载饱和度按原表给定值展示；原表为空时不补算、不排名",
            "空值表示未报送或不适用，不补0",
            "月历只按原文可确定的固定周规则推算；分季节、分时段、特殊日期保留原文",
            "不采集个人信息，不做用户画像",
            "区域经济不进入排名",
        ],
    }
    meta["posterYearNote"] = old_meta.get("posterYearNote", "")

    write_json(os.path.join(DATA, "museums.json"), museums)
    write_json(os.path.join(DATA, "panel.json"), panel)
    write_json(os.path.join(DATA, "sources.json"), sources)
    write_json(os.path.join(DATA, "field_dictionary.json"), fields)
    write_json(os.path.join(DATA, "meta.json"), meta)

    platform = {
        "museums": museums, "panel": panel, "sources": sources,
        "fieldDictionary": fields, "meta": meta,
    }
    with open(os.path.join(DATA, "bundle.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write("window.PLATFORM_DATA=")
        json.dump(platform, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\nwindow.PROVINCES_GEOJSON=")
        json.dump(geo, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    print("museums=%d panel=%d sources=%d fields=%d rankable=%d tiers=%s" % (
        len(museums), len(panel), len(sources), len(fields),
        meta["rankableCount"], tiers))


if __name__ == "__main__":
    main()
