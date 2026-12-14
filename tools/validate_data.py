# -*- coding: utf-8 -*-
"""Validate the platform data bundle. Run: python -I project/tools/validate_data.py"""
import json
import os
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")


def load(name):
    with open(os.path.join(DATA, name), encoding="utf-8") as f:
        return json.load(f)


def main():
    museums = load("museums.json")
    panel = load("panel.json")
    sources = load("sources.json")
    fields = load("field_dictionary.json")
    meta = load("meta.json")

    errors = []
    warnings = []

    def chk(cond, msg):
        if not cond:
            errors.append(msg)

    chk(len(museums) == 45, "museums != 45: %d" % len(museums))
    chk(len(set(m["province"] for m in museums)) == 9, "province count != 9")
    chk(len(panel) == 315, "panel rows != 315: %d" % len(panel))
    chk(len(sources) == 1620, "sources != 1620: %d" % len(sources))
    chk(len(fields) == 50, "field dictionary != 50: %d" % len(fields))

    numeric = [m for m in museums if m["capacityStatus"] == "numeric"]
    text = [m for m in museums if m["capacityStatus"] == "text"]
    empty = [m for m in museums if m["capacityStatus"] == "empty"]
    chk(len(numeric) == 32, "capacity numeric != 32: %d" % len(numeric))
    chk(len(text) == 11, "capacity text != 11: %d" % len(text))
    chk(len(empty) == 2, "capacity empty != 2: %d" % len(empty))

    tiers = {"宽松": 0, "适中": 0, "偏挤": 0, "未公示": 0}
    for m in museums:
        tiers[m["tier"]] += 1
    chk(tiers == {"宽松": 18, "适中": 8, "偏挤": 6, "未公示": 13},
        "tier counts mismatch: %s" % tiers)

    for m in museums:
        for key in ["id", "name", "province", "city", "level", "openText", "closedText",
                    "zones", "parseStatus", "sourceRow"]:
            chk(key in m, "%s missing %s" % (m.get("name"), key))
        chk(isinstance(m.get("free"), bool), "%s free not bool" % m.get("name"))
        chk(m.get("zones") and isinstance(m["zones"], list), "%s zones empty" % m.get("name"))
        for z in m.get("zones", []):
            chk("zone" in z and "rules" in z and z["rules"], "%s zone/rules invalid" % m.get("name"))
            for r in z.get("rules", []):
                for key in ["condition", "months", "weekdays", "segments", "closedWeekdays", "notes"]:
                    chk(key in r, "%s rule missing %s" % (m.get("name"), key))
        if m["capacityStatus"] == "numeric":
            expected = None
            if m.get("visitors2025Exact") is not None and m.get("openDays") and m.get("capacityValue"):
                expected = m["visitors2025Exact"] / (m["openDays"] * m["capacityValue"])
            chk(m.get("saturation") is not None, "%s numeric capacity but saturation null" % m.get("name"))
            if expected is not None and m.get("saturation") is not None:
                chk(abs(expected - m["saturation"]) < 0.01,
                    "%s saturation mismatch %.4f vs %.4f" % (m.get("name"), expected, m["saturation"]))
        else:
            chk(m.get("saturation") is None, "%s non-numeric capacity but saturation set" % m.get("name"))

    # panel completeness
    by_museum = {}
    for p in panel:
        by_museum.setdefault(p["museumId"], set()).add(p["year"])
    for m in museums:
        chk(by_museum.get(m["museumId"]) == set(range(2019, 2026)),
            "%s panel years incomplete" % m.get("name"))
    nulls = [(p["name"], p["year"]) for p in panel if p["visitorsWan"] is None]
    chk(sorted(nulls) == sorted([("喇家遗址博物馆", 2020), ("韩城市博物馆", 2022)]),
        "unexpected null visitor rows: %s" % nulls)

    # sources
    chk(len(sources) == meta.get("sourceRows"), "meta.sourceRows mismatch")
    http_urls = sum(1 for s in sources if str(s.get("url", "")).startswith("http"))
    for s in sources:
        chk(s.get("museum") and s.get("item"), "source missing museum/item")
    if http_urls < 100:
        warnings.append("only %d source rows have http URLs" % http_urls)

    # name differences
    diff = [m for m in museums if m["name"] != m["systemName"]]
    chk(len(diff) == 12, "name difference != 12: %d" % len(diff))

    parse_counts = Counter(m["parseStatus"] for m in museums)
    chk(parse_counts.get("未解析", 0) == 0, "unexpected 未解析 museums: %d" % parse_counts.get("未解析", 0))

    # meta
    chk(meta.get("museumCount") == 45, "meta museumCount")
    chk(meta.get("panelRows") == 315, "meta panelRows")
    chk(meta.get("capacity", {}).get("numeric") == 32, "meta capacity numeric")
    chk(meta.get("tiers", {}).get("未公示") == 13, "meta tier unknown")

    if warnings:
        print("WARNINGS")
        for w in warnings:
            print("  -", w)
    if errors:
        print("FAILED: %d error(s)" % len(errors))
        for e in errors[:80]:
            print("  -", e)
        return 1
    print("PASS")
    print("  museums=45 provinces=9 panel=315 sources=1620 fields=50")
    print("  capacity numeric/text/empty = 32/11/2")
    print("  tiers 宽松/适中/偏挤/未公示 = 18/8/6/13")
    print("  name differences = 12")
    print("  source rows with http URL = %d" % http_urls)
    print("  parse: 完全解析 %d / 部分解析 %d / 未解析 %d / 多馆区未拆分 %d" % (
        parse_counts.get("完全解析", 0), parse_counts.get("部分解析", 0),
        parse_counts.get("未解析", 0), parse_counts.get("多馆区未拆分", 0)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
