# -*- coding: utf-8 -*-
"""Turn the 104-museum open-time / closed-day text into the platform's zone rules.

Conservative on purpose: only a single, explicit weekly schedule is converted.
Seasonal, weekday-dependent, monthly and exceptional schedules are left unresolved
and the original text remains the source of truth in the UI.
"""
import re

WEEKDAYS = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7, "天": 7}

MULTI_SCHEDULE_WORDS = (
    "夏季", "冬季", "旺季", "淡季", "平季", "春冬季", "夏秋季", "春、夏、秋",
    "冬时令", "夏时令", "节假日开放时间", "节假日开闭馆时间", "延时开放",
    "延长开放", "每月", "学期", "特殊情况", "周末开放时间",
)

EXCEPTION_WORDS = (
    "节假日", "法定假日", "国务院", "除夕", "初一", "初二", "初三", "腊月",
    "春节", "国庆", "五一", "元旦", "延长", "延时", "另行", "特殊情况",
    "寒暑假", "暑假", "寒假", "设备维护", "闭馆整修", "预约", "每月", "学期",
)

TIME_RE = re.compile(
    r"(?P<prefix>上午|下午|早上|早|晚上|晚|中午)?\s*"
    r"(?P<h>[0-2]?\d)\s*"
    r"(?:(?P<colon>[:：])\s*(?P<m>\d{2})|点\s*(?:(?P<m2>\d{1,2})\s*分?)?)"
)
CONNECTOR_RE = re.compile(
    r"^[\s,，、]*(?:-+|—+|–|－|~|～|至|到)+[\s]*"
    r"(?:上午|下午|早上|早|晚上|晚|中午)?[\s]*$"
)
MONTH_RANGE_RE = re.compile(
    r"(?:\d{1,2}|[一二三四五六七八九十]+)\s*月[^。；;]{0,10}?"
    r"(?:至|到|—|–|－|-|~|～|一)[^。；;]{0,10}?"
    r"(?:\d{1,2}|[一二三四五六七八九十]+)\s*月"
)


def _normalise(text):
    table = str.maketrans("０１２３４５６７８９：；，－～", "0123456789:;,~-")
    return str(text or "").translate(table).strip()


def _tokens(text):
    out = []
    for m in TIME_RE.finditer(text):
        h = int(m.group("h"))
        minute = m.group("m") if m.group("m") is not None else (m.group("m2") or "0")
        minute = int(minute)
        if h > 23 or minute > 59:
            continue
        prefix = m.group("prefix") or ""
        if prefix in ("下午", "晚上", "晚") and 1 <= h < 12:
            h += 12
        elif prefix in ("上午", "早上", "早") and h == 12:
            h = 0
        out.append({
            "start": m.start(), "end": m.end(), "h": h, "m": minute, "prefix": prefix,
        })
    return out


def _segments(text):
    toks = _tokens(text)
    segs = []
    i = 0
    while i + 1 < len(toks):
        a, b = toks[i], toks[i + 1]
        between = text[a["end"]:b["start"]]
        if CONNECTOR_RE.match(between):
            bh = b["h"]
            if a["prefix"] in ("下午", "晚上", "晚") and not b["prefix"] and bh < 12:
                bh += 12
            start = a["h"] * 60 + a["m"]
            end = bh * 60 + b["m"]
            if 0 < end - start <= 16 * 60:
                segs.append(("%02d:%02d" % divmod(start, 60), "%02d:%02d" % divmod(end, 60)))
            i += 2
        else:
            i += 1
    uniq = []
    for s in sorted(segs):
        if s not in uniq:
            uniq.append(s)
    return [[a, b] for a, b in uniq]


def _closed_weekdays(closed_text):
    days = []
    for ch in re.findall(r"周([一二三四五六日天])", closed_text):
        n = WEEKDAYS[ch]
        if n not in days:
            days.append(n)
    return sorted(days)


def _fallback(reason, status="未解析"):
    return {
        "zones": [{
            "zone": "",
            "rules": [{
                "condition": "未解析", "months": [], "weekdays": [],
                "segments": [], "closedWeekdays": [], "notes": [reason],
            }],
        }],
        "parseStatus": status,
    }


def parse_open_text(open_text, closed_text):
    """Return {'zones': [...], 'parseStatus': ...} without inventing hours."""
    raw_open = str(open_text or "").strip()
    raw_closed = str(closed_text or "").strip()
    text = _normalise(raw_open)
    closed_norm = _normalise(raw_closed)

    if not text:
        return _fallback("开放时间原文为空")
    if closed_norm in ("", "未注明"):
        return _fallback("闭馆日未注明，未生成周历规则")
    if "每月" in closed_norm or "每月" in text:
        return _fallback("闭馆安排为每月规则或特殊日期，不是固定周规则")

    multi = [w for w in MULTI_SCHEDULE_WORDS if w in text]
    if MONTH_RANGE_RE.search(text):
        multi.append("月份区间")
    weekday_ranges = re.findall(r"周[一二三四五六日天]\s*(?:至|到|-|—)\s*周[一二三四五六日天]", text)
    if len(weekday_ranges) > 1:
        multi.append("多段星期安排")
    if multi:
        return _fallback("原文含分季节、分时段或特殊日期安排，未拆分规则", "部分解析")

    segs = _segments(text)
    if not segs:
        return _fallback("原文未给出可解析的开馆时段")

    closed = _closed_weekdays(closed_norm)
    if re.search(r"周[一二三四五六日天]", closed_norm) and not closed:
        return _fallback("闭馆日无法转换为固定周规则")

    notes = []
    if re.search(r"除夕|腊月|正月|初一|初二|初三", closed_norm):
        notes.append("闭馆日原文另含除夕/春节期间例外，未转换为日历规则")
    if any(w in text for w in EXCEPTION_WORDS) or any(w in closed_norm for w in EXCEPTION_WORDS):
        notes.append("原文另含节假日或临时调整说明，以原文为准")

    status = "部分解析" if notes else "完全解析"
    return {
        "zones": [{
            "zone": "",
            "rules": [{
                "condition": "全年", "months": [], "weekdays": [],
                "segments": segs, "closedWeekdays": closed, "notes": notes,
            }],
        }],
        "parseStatus": status,
    }


if __name__ == "__main__":
    import json
    import sys
    import openpyxl
    wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
    ws = wb["104家馆核查表"]
    for i, row in enumerate(ws.iter_rows(min_row=4, max_row=107, values_only=True), 1):
        r = parse_open_text(row[24], row[25])
        rule = r["zones"][0]["rules"][0]
        print(json.dumps({
            "seq": i, "name": row[1], "open": row[24], "closed": row[25],
            "status": r["parseStatus"], "segments": rule["segments"],
            "closedWeekdays": rule["closedWeekdays"], "notes": rule["notes"],
        }, ensure_ascii=False))
