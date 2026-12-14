# -*- coding: utf-8 -*-
"""Check the calendar rules for all 45 museums / 12 months.
Run: python -I project/tools/check_calendar_rules.py
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = json.load(open(os.path.join(ROOT, "data", "museums.json"), encoding="utf-8"))


def seasonal_rules(m):
    z = (m.get("zones") or [{}])[0]
    return [r for r in z.get("rules", []) if not r.get("months") and not r.get("weekdays")]


def default_choice(m, month):
    rules = seasonal_rules(m)
    for i, r in enumerate(rules):
        c = r.get("condition", "")
        if "夏" in c and 5 <= month <= 10:
            return i
        if "冬" in c and (month >= 11 or month <= 4):
            return i
        if "旺" in c and 3 <= month <= 11:
            return i
        if "淡" in c and (month == 12 or month <= 2):
            return i
    return 0


def choose(zone, month, wd, choice):
    rules = zone.get("rules", [])
    specific = next((r for r in rules if r.get("weekdays") and wd in r["weekdays"] and
                     (not r.get("months") or month in r["months"])), None)
    if specific:
        return specific
    monthly = next((r for r in rules if r.get("months") and month in r["months"] and not r.get("weekdays")), None)
    if monthly:
        return monthly
    seasonal = [r for r in rules if not r.get("months") and not r.get("weekdays")]
    if seasonal:
        return seasonal[min(choice, len(seasonal) - 1)]
    return rules[0] if rules else None


def zone_by_name(m, name):
    for z in m.get("zones", []):
        if (z.get("zone") or "本馆") == name:
            return z
    return None


def segs(rule):
    return [tuple(s) for s in (rule.get("segments") or [])]


def main():
    errors = []
    provinces = {}
    for m in DATA:
        provinces.setdefault(m["province"], []).append(m["name"])
        for z in m.get("zones", []):
            for r in z.get("rules", []):
                for s in r.get("segments", []):
                    if not (re.match(r"^\d{2}:\d{2}$", s[0]) and re.match(r"^\d{2}:\d{2}$", s[1])):
                        errors.append("%s 时间段格式错误 %s" % (m["name"], s))
                for wd in r.get("closedWeekdays", []) + r.get("weekdays", []):
                    if not 1 <= wd <= 7:
                        errors.append("%s 星期越界 %s" % (m["name"], wd))
                for mo in r.get("months", []):
                    if not 1 <= mo <= 12:
                        errors.append("%s 月份越界 %s" % (m["name"], mo))

    expected_provinces = ["青海", "四川", "甘肃", "宁夏", "内蒙古", "陕西", "山西", "河南", "山东"]
    if sorted(provinces) != sorted(expected_provinces):
        errors.append("省区集合不符: %s" % sorted(provinces))
    for p in expected_provinces:
        if len(provinces.get(p, [])) != 5:
            errors.append("%s 不是 5 家: %d" % (p, len(provinces.get(p, []))))

    # every museum / every month must resolve to a rule for every zone
    for m in DATA:
        for month in range(1, 13):
            choice = default_choice(m, month)
            for z in m.get("zones", []):
                for wd in range(1, 8):
                    rule = choose(z, month, wd, choice)
                    if not rule:
                        errors.append("%s %d月 周%d 无规则" % (m["name"], month, wd))

    # task book / source sample checks: (museum, month, weekday, zone, expected segments, expected closed)
    checks = [
        ("陕西历史博物馆", 5, 1, "本馆", [("08:30", "19:00")], []),
        ("陕西历史博物馆", 5, 2, "秦汉馆", [("08:30", "19:00")], []),
        ("陕西历史博物馆", 1, 1, "本馆", [("09:00", "17:30")], [1]),
        ("陕西历史博物馆", 1, 2, "秦汉馆", [("09:00", "17:30")], [2]),
        ("西安碑林博物馆", 7, 1, "", [("08:30", "19:00")], []),
        ("西安碑林博物馆", 9, 1, "", [("08:30", "18:30")], []),
        ("西安碑林博物馆", 11, 1, "", [("09:00", "18:30")], []),
        ("临夏回族自治州彩陶馆（州博物馆）", 5, 1, "", [("08:30", "18:00")], [1]),
        ("临夏回族自治州彩陶馆（州博物馆）", 12, 1, "", [("09:00", "17:00")], [1]),
        ("济宁市博物馆", 5, 1, "文化中心馆", [("08:30", "18:00")], [1]),
        ("济宁市博物馆", 12, 1, "文化中心馆", [("08:30", "17:30")], [1]),
        ("阿坝州博物馆", 7, 1, "", [("08:30", "12:00"), ("15:00", "18:00")], []),
        ("阿坝州博物馆", 12, 1, "", [("09:00", "12:00"), ("14:30", "17:30")], []),
        ("菏泽市博物馆", 7, 1, "", [("09:00", "12:00"), ("14:30", "18:00")], [1]),
        ("菏泽市博物馆", 12, 1, "", [("09:00", "12:00"), ("14:00", "17:30")], [1]),
        ("成都博物馆", 5, 5, "", [("09:00", "20:30")], []),
        ("成都博物馆", 5, 6, "", [("09:00", "20:30")], []),
        ("成都博物馆", 5, 1, "", [("09:00", "17:00")], [1]),
        ("秦始皇帝陵博物院", 12, 1, "", [("08:30", "16:30")], []),
        ("秦始皇帝陵博物院", 5, 1, "", [("08:30", "17:00")], []),
        ("呼和浩特博物馆", 5, 1, "呼和浩特博物馆", [("09:00", "17:00")], [2]),
        ("呼和浩特博物馆", 5, 1, "将军衙署", [("09:00", "17:00")], [1]),
        ("鄂尔多斯市博物院", 5, 1, "鄂尔多斯博物馆", [("09:00", "17:30")], [1]),
        ("包头博物馆", 5, 6, "", [("08:30", "17:30")], [1]),
        ("包头博物馆", 5, 3, "", [("09:00", "17:00")], [1]),
        ("山西省民俗博物馆", 5, 2, "", [("09:00", "17:00")], [2]),
        ("黄河博物馆", 5, 1, "", [("09:00", "17:00")], [1]),
    ]
    for name, month, wd, zname, exp_seg, exp_closed in checks:
        m = next((x for x in DATA if x["name"] == name), None)
        if not m:
            errors.append("找不到馆: %s" % name)
            continue
        z = zone_by_name(m, zname) if zname else (m.get("zones") or [{}])[0]
        if not z:
            errors.append("%s 找不到馆区 %s" % (name, zname))
            continue
        rule = choose(z, month, wd, default_choice(m, month))
        got_seg = segs(rule)
        got_closed = rule.get("closedWeekdays", [])
        if got_seg != [tuple(x) for x in exp_seg] or sorted(got_closed) != sorted(exp_closed):
            errors.append("%s %d月 周%d %s: 期望 %s/%s，实际 %s/%s" % (
                name, month, wd, zname, exp_seg, exp_closed, got_seg, got_closed))

    # print province mapping
    print("省份 / 博物馆：")
    for p in expected_provinces:
        print("  %s（%d）：%s" % (p, len(provinces.get(p, [])), "、".join(provinces.get(p, []))))

    if errors:
        print("FAILED: %d" % len(errors))
        for e in errors[:60]:
            print("  -", e)
        return 1
    print("PASS: 45 馆 × 12 月规则检查通过；%d 个抽样规则断言通过" % len(checks))
    print("  9 省各 5 家；时间段、闭馆星期、月份枚举、每月每馆区规则齐全")
    return 0


if __name__ == "__main__":
    sys.exit(main())
