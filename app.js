/* 黄河流域博物馆参观参考平台 · 原生 JS / SVG / Canvas，无框架、无构建、无外部依赖 */
(function () {
  'use strict';

  var DATA = window.PLATFORM_DATA;
  var GEO = window.PROVINCES_GEOJSON;
  var app = document.getElementById('app');
  if (!DATA) {
    app.innerHTML = '<div class="empty">数据未加载：请确认 data/bundle.js 存在。</div>';
    return;
  }

  var MUSEUMS = DATA.museums.slice().sort(function (a, b) { return a.id - b.id; });
  var PANEL = DATA.panel;
  var SOURCES = DATA.sources;
  var FIELDS = DATA.fieldDictionary;
  var META = DATA.meta;
  var PROVINCES = ['青海', '四川', '甘肃', '宁夏', '内蒙古', '陕西', '山西', '河南', '山东'];
  var PROVINCE_OPTIONS = ['陕西', '山东', '河南'].concat(PROVINCES.filter(function (p) { return ['陕西', '山东', '河南'].indexOf(p) === -1; }));
  var WEEK = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  var TIERS = ['宽松', '适中', '偏挤', '未公示'];
  var TOTAL = MUSEUMS.length;
  var RANKABLE = MUSEUMS.filter(function (m) { return m.saturation !== null; }).length;
  var PROV_TEXT = PROVINCES.map(function (p) { return p + ' ' + (META.provinceCounts[p] || 0); }).join('、');

  var state = {
    province: '全部',
    level: '全部',
    free: '全部',
    tier: '全部',
    search: '',
    month: (new Date().getMonth() + 1),
    selectedDay: new Date().getDate(),
    selectedId: MUSEUMS.length ? MUSEUMS[0].id : 1,
    ruleChoice: {},
    todayExpanded: false,
    crowdingMode: 'same',
    crowdingProvince: '陕西',
    crowdingLevel: '全部',
    aboutMuseum: MUSEUMS.length ? MUSEUMS[0].name : '',
    fieldSearch: '',
    folds: {}
  };

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(v, d) {
    d = d == null ? 2 : d;
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return Number.isInteger(n) ? n.toLocaleString('zh-CN') : n.toFixed(d);
  }
  function fmtWan(v) {
    if (v === null || v === undefined || v === '') return '—';
    return Number(v).toFixed(2) + ' 万';
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    return Number(v).toFixed(3);
  }
  function byId(id) { return MUSEUMS.find(function (m) { return m.id === Number(id); }); }
  function tierClass(t) {
    return t === '宽松' ? 'loose' : t === '适中' ? 'mid' : t === '偏挤' ? 'tight' : 'unknown';
  }
  function tierName(t) { return t === '未公示' ? '暂不可比' : t; }
  function tierTag(t) { return '<span class="tag ' + tierClass(t) + '">' + esc(tierName(t)) + '</span>'; }
  function freeTag(m) { return '<span class="tag ' + (m.free ? 'free' : 'paid') + '">' + (m.free ? '免费' : '收费') + '</span>'; }
  function levelTag(m) { return '<span class="tag level">' + esc(m.level) + '</span>'; }
  function normProvince(n) { return String(n || '').replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|省|市)$/, ''); }
  function provinceMuseums(p) { return MUSEUMS.filter(function (m) { return m.province === p; }); }
  function avgSat(ms) {
    var a = ms.map(function (m) { return m.saturation; }).filter(function (v) { return v !== null; });
    return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null;
  }
  function distanceKm(a, b) {
    if (![a.lon, a.lat, b.lon, b.lat].every(Number.isFinite)) return null;
    var rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad;
    var dLon = (b.lon - a.lon) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 6371 * 2 * Math.asin(Math.sqrt(s));
  }
  function levelOrder(level) {
    return level === '一级' ? 0 : level === '二级' ? 1 : level === '三级' ? 2 : 3;
  }
  function filteredMuseums() {
    var q = state.search.trim();
    return MUSEUMS.filter(function (m) {
      if (state.province !== '全部' && m.province !== state.province) return false;
      if (state.level !== '全部' && m.level !== state.level) return false;
      if (state.free !== '全部' && ((state.free === '免费') !== m.free)) return false;
      if (state.tier !== '全部' && m.tier !== state.tier) return false;
      if (q) {
        var s = [m.name, m.systemName, m.province, m.city].join(' ');
        if (s.indexOf(q) === -1) return false;
      }
      return true;
    });
  }
  function weekdayToday() { return ((new Date().getDay() + 6) % 7) + 1; }
  function axisNum(v) {
    if (v >= 100) return String(Math.round(v));
    if (v >= 10) return v.toFixed(1);
    return v.toFixed(2);
  }
  /* 可折叠 + 内部可滚动的名单面板（宽屏默认展开，窄屏默认收起；展开状态记在 state.folds） */
  function foldDefaultOpen() {
    return !(window.matchMedia && window.matchMedia('(max-width: 760px)').matches);
  }
  function foldPanel(key, title, count, sub, bodyHtml, boxCls) {
    var open = state.folds[key] === undefined ? foldDefaultOpen() : state.folds[key];
    return '<details class="fold-panel" data-fold="' + key + '"' + (open ? ' open' : '') + '>' +
      '<summary>' +
        '<span class="fold-meta"><span class="fold-title">' + title + (count ? '<span class="fold-count">' + count + '</span>' : '') + '</span>' +
        (sub ? '<span class="fold-sub">' + sub + '</span>' : '') + '</span>' +
        '<span class="fold-toggle"><span class="fold-open">收起</span><span class="fold-close">展开</span><i aria-hidden="true">▾</i></span>' +
      '</summary>' +
      '<div class="fold-body"><div class="scroll-box ' + (boxCls || '') + '" tabindex="0" role="region" aria-label="' + esc(title + (count ? ' ' + count : '')) + '">' + bodyHtml + '</div></div>' +
    '</details>';
  }

  /* ---------- rule parsing / selection ---------- */
  function seasonalRules(m) {
    var z = (m.zones || [])[0];
    if (!z) return [];
    return z.rules.filter(function (r) { return !r.months.length && !r.weekdays.length; });
  }
  function chooseRule(zone, month, weekday, choice) {
    var rules = zone.rules || [];
    var specific = rules.find(function (r) {
      return r.weekdays.length && r.weekdays.indexOf(weekday) !== -1 &&
        (!r.months.length || r.months.indexOf(month) !== -1);
    });
    if (specific) return specific;
    var monthly = rules.find(function (r) {
      return r.months.length && r.months.indexOf(month) !== -1 && !r.weekdays.length;
    });
    if (monthly) return monthly;
    var seasonal = rules.filter(function (r) { return !r.months.length && !r.weekdays.length; });
    if (seasonal.length) return seasonal[Math.min(choice || 0, seasonal.length - 1)];
    return rules[0] || null;
  }
  function ruleSegments(r) { return ((r && r.segments) || []).map(function (s) { return s[0] + '–' + s[1]; }); }
  function ruleNote(r) { return ((r && r.notes) || []).join('；'); }
  function defaultSeasonalChoice(m, month) {
    var rules = seasonalRules(m);
    if (!rules.length) return 0;
    var idx = rules.findIndex(function (r) {
      var c = r.condition || '';
      if (c.indexOf('夏') !== -1 && month >= 5 && month <= 10) return true;
      if (c.indexOf('冬') !== -1 && (month >= 11 || month <= 4)) return true;
      if (c.indexOf('旺') !== -1 && month >= 3 && month <= 11) return true;
      if (c.indexOf('淡') !== -1 && (month === 12 || month <= 2)) return true;
      return false;
    });
    return idx === -1 ? 0 : idx;
  }
  function openTodayInfo(m) {
    var wd = weekdayToday();
    var month = new Date().getMonth() + 1;
    var choice = defaultSeasonalChoice(m, month);
    var openZones = [];
    (m.zones || []).forEach(function (z) {
      var rule = chooseRule(z, month, wd, choice);
      if (!rule) return;
      if ((rule.closedWeekdays || []).indexOf(wd) !== -1) return;
      if (!(rule.segments || []).length) return;
      openZones.push({ zone: z.zone || '', segments: rule.segments, note: ruleNote(rule) });
    });
    return { open: openZones.length > 0, zones: openZones };
  }
  function formatOpenZones(info) {
    var groups = {};
    info.zones.forEach(function (z) {
      var seg = z.segments.map(function (s) { return s[0] + '–' + s[1]; }).join(' / ');
      if (!groups[seg]) groups[seg] = { seg: seg, names: [] };
      if (z.zone) groups[seg].names.push(z.zone);
    });
    return Object.keys(groups).map(function (k) {
      var g = groups[k];
      return (g.names.length ? g.names.join('、') + ' ' : '') + g.seg;
    }).join('；');
  }

  /* ---------- calendar ---------- */
  function shortSegs(segs) {
    return (segs || []).map(function (s) { return s[0].replace(':00', '') + '–' + s[1].replace(':00', ''); }).join('/');
  }
  function statusLabel(s) {
    return s === 'open' ? '开馆' : s === 'closed' ? '闭馆' : s === 'partial' ? '部分馆区开放' : '未注明';
  }
  function dayDetail(m, month, day, choice) {
    var year = new Date().getFullYear();
    var date = new Date(year, month - 1, day);
    var wd = ((date.getDay() + 6) % 7) + 1;
    var zones = (m.zones || []).map(function (z) {
      var rule = chooseRule(z, month, wd, choice);
      var closed = rule ? (rule.closedWeekdays || []).indexOf(wd) !== -1 : false;
      var segs = rule ? (rule.segments || []) : [];
      var status = !rule ? 'unknown' : (closed ? 'closed' : (segs.length ? 'open' : 'unknown'));
      return { zone: z.zone || '', status: status, segments: segs, rule: rule, note: ruleNote(rule) };
    });
    var openCount = zones.filter(function (z) { return z.status === 'open'; }).length;
    var closedCount = zones.filter(function (z) { return z.status === 'closed'; }).length;
    var unknownCount = zones.filter(function (z) { return z.status === 'unknown'; }).length;
    var status;
    if (!zones.length) status = 'unknown';
    else if (openCount === zones.length) status = 'open';
    else if (openCount > 0) status = 'partial';
    else if (closedCount === zones.length) status = 'closed';
    else if (closedCount > 0) status = 'partial';
    else status = 'unknown';
    return { date: date, wd: wd, zones: zones, status: status, openCount: openCount, closedCount: closedCount, unknownCount: unknownCount };
  }
  function monthCalendarHtml(m, year, month, choice, selectedDay) {
    var first = new Date(year, month - 1, 1);
    var start = (first.getDay() + 6) % 7;
    var days = new Date(year, month, 0).getDate();
    var today = new Date();
    var isCurrent = today.getFullYear() === year && today.getMonth() + 1 === month;
    var h = '<div class="month-grid">';
    WEEK.forEach(function (d) { h += '<div class="month-weekday">' + d + '</div>'; });
    for (var i = 0; i < start; i++) h += '<div class="month-cell blank"></div>';
    for (var d = 1; d <= days; d++) {
      var info = dayDetail(m, month, d, choice);
      var cls = 'status-' + info.status;
      if (isCurrent && today.getDate() === d) cls += ' today';
      if (d === selectedDay) cls += ' selected';
      var hours = '';
      if (info.status === 'open' && info.zones.length === 1) {
        hours = info.zones[0].segments.length > 1 ? '多时段' : shortSegs(info.zones[0].segments);
      } else if (info.zones.length > 1) {
        hours = info.openCount + '/' + info.zones.length + ' 区';
      } else if (info.status === 'unknown') {
        hours = '未注明';
      }
      var title = month + '月' + d + '日 · ' + statusLabel(info.status);
      h += '<button type="button" class="month-cell ' + cls + '" data-day="' + d + '" title="' + esc(title) + '" aria-pressed="' + (d === selectedDay ? 'true' : 'false') + '">' +
        '<span class="month-date">' + d + '</span><span class="month-dot"></span>' +
        (hours ? '<span class="month-hours">' + esc(hours) + '</span>' : '') + '</button>';
    }
    var total = start + days;
    while (total % 7 !== 0) { h += '<div class="month-cell blank"></div>'; total++; }
    h += '</div>';
    return h;
  }
  function monthSummaryHtml(m, year, month, choice) {
    var days = new Date(year, month, 0).getDate();
    var c = { open: 0, closed: 0, partial: 0, unknown: 0 };
    for (var d = 1; d <= days; d++) c[dayDetail(m, month, d, choice).status]++;
    var parts = [];
    if (c.open) parts.push('<span class="pill"><i class="dot loose"></i> 开馆 ' + c.open + ' 天</span>');
    if (c.closed) parts.push('<span class="pill"><i class="dot tight"></i> 闭馆 ' + c.closed + ' 天</span>');
    if (c.partial) parts.push('<span class="pill"><i class="dot mid"></i> 部分 ' + c.partial + ' 天</span>');
    if (c.unknown) parts.push('<span class="pill"><i class="dot unknown"></i> 未注明 ' + c.unknown + ' 天</span>');
    return '<div class="month-summary"><span class="small muted">本月 ' + days + ' 天：</span>' + parts.join('') + '</div>';
  }
  function dayDetailHtml(m, month, day, choice) {
    var info = dayDetail(m, month, day, choice);
    var tagCls = info.status === 'open' ? 'loose' : info.status === 'closed' ? 'tight' : info.status === 'partial' ? 'mid' : 'unknown';
    var h = '<div class="day-detail"><div class="day-detail-head"><strong>' + month + '月' + day + '日 · ' + WEEK[info.wd - 1] + '</strong><span class="tag ' + tagCls + '">' + statusLabel(info.status) + '</span></div><div class="day-zone-list">';
    info.zones.forEach(function (z) {
      var zlabel = z.status === 'open' ? '开馆' : z.status === 'closed' ? '闭馆' : '未注明';
      var zcls = z.status === 'open' ? 'loose' : z.status === 'closed' ? 'tight' : 'unknown';
      var time = z.status === 'open' ? z.segments.map(function (s) { return s[0] + '–' + s[1]; }).join(' / ') : '';
      h += '<div class="day-zone"><span class="day-zone-name">' + esc(z.zone || '本馆') + '</span>' +
        '<span class="tag ' + zcls + '">' + zlabel + '</span>' +
        (time ? '<span class="day-zone-time">' + esc(time) + '</span>' : '') +
        (z.note ? '<span class="day-zone-note">' + esc(z.note) + '</span>' : '') + '</div>';
    });
    h += '</div></div>';
    return h;
  }

  function hoursSvg(m, month, choice) {
    var rows = [];
    (m.zones || []).forEach(function (z) {
      var all = z.rules || [];
      var monthly = all.filter(function (r) { return r.months.length && r.months.indexOf(month) !== -1; });
      if (monthly.length) {
        monthly.forEach(function (r) { rows.push({ z: z, r: r }); });
        return;
      }
      var seasonal = all.filter(function (r) { return !r.months.length && !r.weekdays.length; });
      if (seasonal.length) rows.push({ z: z, r: seasonal[Math.min(choice || 0, seasonal.length - 1)] });
      all.filter(function (r) { return r.weekdays.length; }).forEach(function (r) { rows.push({ z: z, r: r }); });
    });
    var seen = {}, uniq = [];
    rows.forEach(function (x) {
      var k = (x.z.zone || '') + '|' + x.r.condition + '|' + JSON.stringify(x.r.segments);
      if (!seen[k]) { seen[k] = 1; uniq.push(x); }
    });
    if (!uniq.length) return '<div class="empty">原文未给出可解析时段</div>';
    if (!uniq.some(function (x) { return (x.r.segments || []).length; })) return '<div class="empty">原文未给出可解析时段</div>';
    var W = 760, rowH = 36, padL = 160, padR = 16, padT = 20, padB = 32;
    var H = padT + padB + uniq.length * rowH;
    var start = 7 * 60, end = 22 * 60;
    function x(t) {
      var p = t.split(':');
      return padL + (Number(p[0]) * 60 + Number(p[1]) - start) / (end - start) * (W - padL - padR);
    }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg chart-svg--hours" role="img" aria-label="开放时段图">';
    s += '<defs><linearGradient id="hoursGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2f8f6b"/><stop offset="1" stop-color="#163c33"/></linearGradient></defs>';
    for (var hr = 7; hr <= 22; hr += 2) {
      var px = x((hr < 10 ? '0' : '') + hr + ':00');
      s += '<line class="grid-line" x1="' + px.toFixed(1) + '" y1="' + (padT - 6) + '" x2="' + px.toFixed(1) + '" y2="' + (H - padB + 4) + '"/>';
      s += '<text x="' + px.toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="10" fill="#8b8f84">' + hr + ':00</text>';
    }
    uniq.forEach(function (row, i) {
      var y = padT + i * rowH;
      var label = (row.z.zone ? row.z.zone + ' · ' : '') + row.r.condition;
      s += '<text x="' + (padL - 12) + '" y="' + (y + 14) + '" text-anchor="end" font-size="11" fill="#4d5a52">' + esc(label) + '</text>';
      (row.r.segments || []).forEach(function (seg) {
        var x1 = x(seg[0]), x2 = x(seg[1]);
        var bw = Math.max(3, x2 - x1);
        s += '<rect class="h-bar" x="' + x1.toFixed(1) + '" y="' + (y + 2) + '" width="' + bw.toFixed(1) + '" height="18" rx="4" fill="url(#hoursGrad)" style="--i:' + i + '"><title>' + esc(label) + ' ' + seg[0] + '–' + seg[1] + '</title></rect>';
        if (bw > 52) {
          s += '<text x="' + (x1 + 7).toFixed(1) + '" y="' + (y + 15) + '" font-size="9.5" fill="#fff" style="pointer-events:none">' + seg[0] + '–' + seg[1] + '</text>';
        } else if (x2 + 84 < W) {
          s += '<text x="' + (x2 + 7).toFixed(1) + '" y="' + (y + 15) + '" font-size="9.5" fill="#5f6b62" style="pointer-events:none">' + seg[0] + '–' + seg[1] + '</text>';
        }
      });
    });
    s += '</svg>';
    return s;
  }

  /* ---------- map ---------- */
  function featurePath(f, px, py) {
    var g = f.geometry;
    var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    return polys.map(function (poly) {
      return poly.map(function (ring) {
        return ring.map(function (p, i) {
          return (i ? 'L' : 'M') + px(p[0]).toFixed(1) + ' ' + py(p[1]).toFixed(1);
        }).join(' ') + 'Z';
      }).join(' ');
    }).join(' ');
  }

  var MAP_W = 900, MAP_H = 520, MAP_PAD = 18;
  var MAP_PROJ = null, PROVINCE_FIT = null, MAP_STATE = null, MAP_CTRL = null;
  var MAP_VIEW = { x0: 30, x1: 870, y0: 62, y1: 452 };
  var MAP_PT_GAP = 10, MAP_PT_MAX_SHIFT = 88, MAP_PT_TETHER_MIN = 2.5;

  function mapProjection() {
    if (MAP_PROJ !== null) return MAP_PROJ;
    if (!GEO || !GEO.features) { MAP_PROJ = false; return MAP_PROJ; }
    var minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    GEO.features.forEach(function (f) {
      var g = f.geometry;
      var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      polys.forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(function (p) {
        if (p[0] < minLon) minLon = p[0];
        if (p[0] > maxLon) maxLon = p[0];
        if (p[1] < minLat) minLat = p[1];
        if (p[1] > maxLat) maxLat = p[1];
      }); }); });
    });
    var sx = (MAP_W - 2 * MAP_PAD) / (maxLon - minLon);
    var sy = (MAP_H - 2 * MAP_PAD) / (maxLat - minLat);
    MAP_PROJ = {
      W: MAP_W,
      H: MAP_H,
      px: function (lon) { return MAP_PAD + (lon - minLon) * sx; },
      py: function (lat) { return MAP_PAD + (maxLat - lat) * sy; }
    };
    return MAP_PROJ;
  }

  /* 每个省放大到视口后的缩放倍率、平移量、质心与全称 */
  function provinceFit() {
    if (PROVINCE_FIT) return PROVINCE_FIT;
    PROVINCE_FIT = {};
    var proj = mapProjection();
    if (!proj) return PROVINCE_FIT;
    GEO.features.forEach(function (f) {
      var p = f.properties || {};
      var short = normProvince(p.name || '');
      var g = f.geometry;
      var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      polys.forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(function (c) {
        var x = proj.px(c[0]), y = proj.py(c[1]);
        if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y;
      }); }); });
      var bw = Math.max(1, x2 - x1), bh = Math.max(1, y2 - y1);
      var k = Math.min((MAP_VIEW.x1 - MAP_VIEW.x0) / bw, (MAP_VIEW.y1 - MAP_VIEW.y0) / bh);
      k = Math.max(1.05, Math.min(4.8, k));
      var cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
      var tx = (MAP_VIEW.x0 + MAP_VIEW.x1) / 2 - k * cx;
      var ty = (MAP_VIEW.y0 + MAP_VIEW.y1) / 2 - k * cy;
      var c = p.centroid || p.center || null;
      var lx = c ? proj.px(c[0]) : cx, ly = c ? proj.py(c[1]) : cy;
      PROVINCE_FIT[short] = { short: short, name: p.name || short, k: k, tx: tx, ty: ty, cx: lx, cy: ly };
    });
    return PROVINCE_FIT;
  }

  /* 放大后的圆点半径（屏幕单位，不随放大倍率变化） */
  function pointRadius(m) {
    return 4.6 + Math.min(8.2, Math.sqrt(Math.max(0, m.visitors2025 || 0) / 42));
  }

  /* 单省点位布局：先按放大后的真实经纬落点，再在屏幕空间推开到互不重叠 */
  function layoutProvincePoints(ms, zone) {
    var proj = mapProjection();
    var k = zone.k, tx = zone.tx, ty = zone.ty;
    var minX = 20, maxX = MAP_W - 20, minY = MAP_VIEW.y0 + 4, maxY = MAP_VIEW.y1 + 6;
    var pts = [];
    ms.forEach(function (m) {
      if (m.lon === null || m.lat === null || m.lon === undefined || m.lat === undefined) return;
      var ax = k * proj.px(m.lon) + tx;
      var ay = k * proj.py(m.lat) + ty;
      pts.push({ m: m, ax: ax, ay: ay, x: ax, y: ay, r: pointRadius(m) });
    });
    function settle(pt) {
      if (pt.x < minX) pt.x = minX; else if (pt.x > maxX) pt.x = maxX;
      if (pt.y < minY) pt.y = minY; else if (pt.y > maxY) pt.y = maxY;
      var dx = pt.x - pt.ax, dy = pt.y - pt.ay;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d > MAP_PT_MAX_SHIFT) {
        var s = MAP_PT_MAX_SHIFT / d;
        pt.x = pt.ax + dx * s; pt.y = pt.ay + dy * s;
        if (pt.x < minX) pt.x = minX; else if (pt.x > maxX) pt.x = maxX;
        if (pt.y < minY) pt.y = minY; else if (pt.y > maxY) pt.y = maxY;
      }
    }
    for (var it = 0; it < 900; it++) {
      var worst = 0;
      for (var i = 0; i < pts.length; i++) {
        var a = pts[i];
        for (var j = i + 1; j < pts.length; j++) {
          var b = pts[j];
          var need = a.r + b.r + MAP_PT_GAP;
          var dx = b.x - a.x, dy = b.y - a.y;
          var d2 = dx * dx + dy * dy;
          if (d2 >= need * need) continue;
          var d = Math.sqrt(d2), overlap = need - d, ux, uy;
          if (d < 0.001) {
            var ang = ((a.m.id * 137 + b.m.id * 61) % 360) * Math.PI / 180;
            ux = Math.cos(ang); uy = Math.sin(ang);
          } else {
            ux = dx / d; uy = dy / d;
          }
          /* 大点移得少，小点也不独自承担全部位移 */
          var wa = 1 / (a.r + 2), wb = 1 / (b.r + 2);
          var sa = overlap * wa / (wa + wb), sb = overlap * wb / (wa + wb);
          a.x -= ux * sa; a.y -= uy * sa;
          b.x += ux * sb; b.y += uy * sb;
          settle(a); settle(b);
          if (overlap > worst) worst = overlap;
        }
      }
      if (worst < 0.02) break;
    }
    pts.forEach(function (pt) {
      var dx = pt.x - pt.ax, dy = pt.y - pt.ay;
      pt.moved = Math.sqrt(dx * dx + dy * dy);
    });
    return pts;
  }

  var MAP_LEGEND =
    '<span class="legend-set lg-overview">' +
      '<span class="legend-item"><i class="dot loose"></i>宽松</span><span class="legend-item"><i class="dot mid"></i>适中</span><span class="legend-item"><i class="dot tight"></i>偏挤</span><span class="legend-item"><i class="dot unknown"></i>暂不可比</span>' +
      '<span class="legend-item">省标数字 = 该省馆数（颜色 = 均值档位）· 悬停省份放大</span>' +
    '</span>' +
    '<span class="legend-set lg-zoom">' +
      '<span class="legend-item"><i class="dot loose"></i>宽松</span><span class="legend-item"><i class="dot mid"></i>适中</span><span class="legend-item"><i class="dot tight"></i>偏挤</span><span class="legend-item"><i class="dot unknown"></i>暂不可比</span>' +
      '<span class="legend-item">圆点越大 = 2025 参观量 · 点击圆点进入单馆详情</span>' +
    '</span>';

  function mapSvg(museums, opts) {
    opts = opts || {};
    var proj = mapProjection();
    if (!proj) return '<div class="empty">地图数据未加载</div>';
    var W = proj.W, H = proj.H, px = proj.px, py = proj.py;
    var fit = provinceFit();
    var state = { zones: fit, counts: {}, tiers: {}, byId: {} };
    museums.forEach(function (m) { state.byId[m.id] = m; });

    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg map-svg" role="group" aria-label="九省地图：悬停或聚焦省份放大查看各馆点位，点击圆点进入单馆详情">';
    s += '<defs>' +
      '<radialGradient id="mapGlow" cx="52%" cy="46%" r="62%"><stop offset="0%" stop-color="#e0b36a" stop-opacity=".2"/><stop offset="100%" stop-color="#e0b36a" stop-opacity="0"/></radialGradient>' +
      '<pattern id="mapGrid" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0V36" fill="none" stroke="rgba(231,203,142,.07)" stroke-width="1"/></pattern>' +
      '</defs>';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#mapGrid)"/>';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#mapGlow)"/>';

    /* 省界层：悬停省份时整体缩放 */
    s += '<g class="map-zoom">';
    GEO.features.forEach(function (f) {
      var p = f.properties || {};
      var name = p.name || '';
      var short = normProvince(name);
      var fill = opts.provinceFill ? opts.provinceFill(short) : '#16413a';
      var selCls = (opts.selectedProvince && short === opts.selectedProvince) ? ' selected-province' : '';
      s += '<path class="province' + selCls + '" d="' + featurePath(f, px, py) + '" fill="' + fill + '" data-province="' + esc(short) + '" tabindex="0" role="button" aria-label="' + esc(name) + '，聚焦放大查看各馆点位"></path>';
    });
    s += '</g>';

    /* 全景省标 + 各省放大后的馆点与引线 */
    var perProv = {};
    PROVINCES.forEach(function (p) { perProv[p] = []; });
    museums.forEach(function (m) { if (perProv[m.province]) perProv[m.province].push(m); });
    var clusters = [], tetherGroups = [], pointGroups = [];
    PROVINCES.forEach(function (p) {
      var z = fit[p];
      if (!z) return;
      var ms = perProv[p].slice().sort(function (a, b) { return a.id - b.id; });
      state.counts[p] = ms.length;
      var avg = avgSat(ms);
      var tCls = avg === null ? 'unknown' : (avg < 0.5 ? 'loose' : (avg < 0.9 ? 'mid' : 'tight'));
      state.tiers[p] = tCls;
      if (ms.length) {
        var cr = 15.5 + Math.min(3.6, Math.sqrt(ms.length) * 0.55);
        clusters.push('<g class="cluster cl-' + tCls + '" data-cluster="' + esc(p) + '" style="transform:translate(' + z.cx.toFixed(1) + 'px,' + z.cy.toFixed(1) + 'px)" aria-hidden="true">' +
          '<circle class="cl-halo" r="' + (cr + 8).toFixed(1) + '"/>' +
          '<circle class="cl-ring" r="' + cr.toFixed(1) + '"/>' +
          '<circle class="cl-core" r="' + (cr - 3.8).toFixed(1) + '"/>' +
          '<text class="cl-num" y="4.5">' + ms.length + '</text>' +
          '<text class="cl-name" y="' + (cr + 19.5).toFixed(1) + '">' + esc(z.short) + '</text>' +
          '</g>');
      }
      var pts = layoutProvincePoints(ms, z);
      var tg = [], pg = [];
      pts.forEach(function (pt, i) {
        var m = pt.m, r = pt.r;
        var cls = 'p-' + tierClass(m.tier);
        var label = m.name + ' · ' + m.province + ' · ' + fmtWan(m.visitors2025) + ' · ' + tierName(m.tier);
        pg.push('<g class="mp" data-museum="' + m.id + '" data-p="' + p + '" style="--i:' + Math.min(i, 14) + ';transform:translate(' + pt.x.toFixed(1) + 'px,' + pt.y.toFixed(1) + 'px)" role="button" tabindex="-1" aria-label="' + esc(label) + '">' +
          '<g class="mp-in"><circle class="mp-glow ' + cls + '" r="' + (r + 7.5).toFixed(1) + '"/><circle class="mp-core ' + cls + '" r="' + r.toFixed(1) + '"/></g>' +
          '<circle class="mp-hit" r="' + (r + 5.5).toFixed(1) + '"/>' +
          '</g>');
        if (pt.moved > MAP_PT_TETHER_MIN) {
          tg.push('<line x1="' + pt.ax.toFixed(1) + '" y1="' + pt.ay.toFixed(1) + '" x2="' + pt.x.toFixed(1) + '" y2="' + pt.y.toFixed(1) + '"/>');
          tg.push('<circle class="tether-anchor" cx="' + pt.ax.toFixed(1) + '" cy="' + pt.ay.toFixed(1) + '" r="1.7"/>');
        }
      });
      if (tg.length) tetherGroups.push('<g class="tether-g" data-p="' + p + '" aria-hidden="true">' + tg.join('') + '</g>');
      if (pg.length) pointGroups.push('<g class="mp-g" data-p="' + p + '">' + pg.join('') + '</g>');
    });
    s += clusters.join('') + tetherGroups.join('') + pointGroups.join('');
    s += '</svg>';
    MAP_STATE = state;
    return s;
  }

  function mapBlock(museums, opts) {
    return '<div class="map-wrap map-large" data-map-wrap>' +
      '<div class="map-scroll">' + mapSvg(museums, opts) + '</div>' +
      '<div class="legend legend--ink">' + MAP_LEGEND + '</div>' +
      '<div class="map-ui">' +
        '<div class="map-cap"><b class="map-cap-title"></b><span class="map-cap-hint"></span></div>' +
        '<button type="button" class="map-back" data-map-reset><i aria-hidden="true">←</i><span>返回全景</span></button>' +
        '<div class="map-tip" role="status" aria-live="polite"></div>' +
      '</div>' +
    '</div>';
  }

  /* ---------- bars ---------- */
  function barVertical(items, opts) {
    opts = opts || {};
    var W = 760, H = 290, padL = 48, padR = 16, padT = 30, padB = 54;
    var max = Math.max.apply(null, items.map(function (d) { return d.value || 0; }).concat([1])) * 1.16;
    var bw = (W - padL - padR) / items.length * 0.5;
    function x(i) { return padL + (i + 0.5) * (W - padL - padR) / items.length; }
    function y(v) { return H - padB - (v / max) * (H - padT - padB); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg chart-svg--vbar" role="img" aria-label="' + esc(opts.aria || '柱状图') + '">';
    s += '<defs><linearGradient id="barGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9c886"/><stop offset=".55" stop-color="#c99c50"/><stop offset="1" stop-color="#9c7430"/></linearGradient></defs>';
    for (var i = 0; i <= 4; i++) {
      var v = max * i / 4, yy = y(v);
      s += '<line class="grid-line" x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '"/>';
      s += '<text x="' + (padL - 8) + '" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="#8b8f84">' + axisNum(v) + '</text>';
    }
    items.forEach(function (d, i) {
      var val = d.value, h = val === null ? 6 : Math.max(3, (val / max) * (H - padT - padB));
      var yy = H - padB - h;
      var cls = val === null ? 'unknown' : (d.cls || tierClass(d.tier));
      s += '<rect class="bar ' + cls + '" x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + yy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="4" style="--i:' + i + '"' +
        (d.id ? ' data-museum="' + d.id + '"' : '') + '><title>' + esc(d.label) + ' · ' + (val === null ? '暂不可比' : pct(val)) + '</title></rect>';
      s += '<text class="bar-value" x="' + x(i).toFixed(1) + '" y="' + (yy - 8).toFixed(1) + '" text-anchor="middle">' + (val === null ? '暂不可比' : pct(val)) + '</text>';
      var label = d.short || d.label;
      if (label.length <= 6) {
        s += '<text class="bar-label" x="' + x(i).toFixed(1) + '" y="' + (H - padB + 22) + '" text-anchor="middle">' + esc(label) + '</text>';
      } else {
        var mid = Math.ceil(label.length / 2);
        s += '<text class="bar-label" x="' + x(i).toFixed(1) + '" y="' + (H - padB + 17) + '" text-anchor="middle">' + esc(label.slice(0, mid)) + '</text>';
        s += '<text class="bar-label" x="' + x(i).toFixed(1) + '" y="' + (H - padB + 30) + '" text-anchor="middle">' + esc(label.slice(mid)) + '</text>';
      }
    });
    s += '</svg>';
    return s;
  }

  /* ============================================================
     分析图：FIG.01 参观量 × 饱和度四象限 / FIG.02 容量 × 日均客流分解
     内联 SVG；点圆点/聚焦看信息卡，点击或回车进入单馆详情
     ============================================================ */
  var CH_W = 880, CH_H = 460, CH_L = 58, CH_R = 24, CH_T = 24, CH_B = 52;
  var CH_X0 = CH_L, CH_X1 = CH_W - CH_R, CH_Y0 = CH_T, CH_Y1 = CH_H - CH_B;
  var CH_PW = CH_X1 - CH_X0, CH_PH = CH_Y1 - CH_Y0;
  var PT_R = 4.5, PT_GAP = 14.2, PT_HIT = 7.1, PT_SHIFT = 18;

  function medNum(arr) {
    if (!arr.length) return null;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function log10(v) { return Math.log(v) / Math.LN10; }
  function logScale(d0, d1, a, b) {
    var l0 = log10(d0), l1 = log10(d1), span = (l1 - l0) || 1;
    return function (v) { return a + (log10(v) - l0) / span * (b - a); };
  }
  function logTicks(d0, d1) {
    var out = [];
    for (var e = -1; e <= 7; e++) {
      [1, 2, 5].forEach(function (b) {
        var v = b * Math.pow(10, e);
        if (v >= d0 && v <= d1) out.push(v);
      });
    }
    return out;
  }
  function tickText(v) {
    if (v >= 10000) return (Math.round(v / 1000) / 10) + '万';
    return v >= 1000 ? v.toLocaleString('zh-CN') : String(Math.round(v * 100) / 100);
  }
  function pearson(xs, ys) {
    var n = xs.length, i;
    if (n < 3) return null;
    var mx = 0, my = 0;
    for (i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    var sx = 0, sy = 0, sxy = 0;
    for (i = 0; i < n; i++) { var dx = xs[i] - mx, dy = ys[i] - my; sx += dx * dx; sy += dy * dy; sxy += dx * dy; }
    if (sx <= 0 || sy <= 0) return null;
    return sxy / Math.sqrt(sx * sy);
  }
  function dailyVisitors(m) { return m.openDays > 0 ? m.visitors2025 * 10000 / m.openDays : null; }
  /* 屏幕坐标内排斥避让：密集处圆点轻微错开（限制最大位移），每个点都能被悬停/点中 */
  function dispersePts(pts, b) {
    var n = pts.length, i, j, it;
    for (i = 0; i < n; i++) { pts[i].ox = pts[i].x; pts[i].oy = pts[i].y; }
    for (it = 0; it < 110; it++) {
      var moved = false;
      for (i = 0; i < n; i++) {
        for (j = i + 1; j < n; j++) {
          var a = pts[i], c = pts[j];
          var dx = c.x - a.x, dy = c.y - a.y, d = Math.sqrt(dx * dx + dy * dy);
          if (d >= PT_GAP) continue;
          moved = true;
          if (d < 0.01) { var ang = i * 2.399 + j * 1.1; dx = Math.cos(ang); dy = Math.sin(ang); d = 1; }
          var push = (PT_GAP - d) / 2 + 0.02, ux = dx / d, uy = dy / d;
          a.x -= ux * push; a.y -= uy * push;
          c.x += ux * push; c.y += uy * push;
        }
      }
      for (i = 0; i < n; i++) {
        var p = pts[i];
        p.x = Math.max(b.x0, Math.min(b.x1, p.x));
        p.y = Math.max(b.y0, Math.min(b.y1, p.y));
        var sdx = p.x - p.ox, sdy = p.y - p.oy, sd = Math.sqrt(sdx * sdx + sdy * sdy);
        if (sd > PT_SHIFT) { p.x = p.ox + sdx / sd * PT_SHIFT; p.y = p.oy + sdy / sd * PT_SHIFT; }
      }
      if (!moved) break;
    }
    return pts;
  }
  function ptMarkup(m, x, y, i, hollow) {
    var cls = hollow ? 'pt is-hollow' : 'pt p-' + tierClass(m.tier);
    var label = m.name + ' · ' + m.province + m.city + ' · ' + m.level + ' · 2025 参观量 ' + fmtWan(m.visitors2025) +
      (hollow ? ' · 饱和度未公示' : ' · 饱和度 ' + pct(m.saturation) + ' · ' + tierName(m.tier)) + ' · 回车进入单馆详情';
    return '<g class="' + cls + '" data-museum="' + m.id + '" style="--i:' + Math.min(i, 24) + '" tabindex="0" role="link" aria-label="' + esc(label) + '">' +
      '<circle class="pt-ring" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="9.5"/>' +
      '<circle class="pt-hit" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + PT_HIT + '"/>' +
      '<circle class="pt-core" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + PT_R + '"/>' +
      '</g>';
  }

  /* FIG.01 数据：可比较饱和度馆；中位数仅在同一筛选内计算（不足 4 家不划分象限） */
  function crowdQuadData(filtered) {
    var rows = filtered.filter(function (m) { return m.saturation !== null; });
    var vmed = rows.length >= 4 ? medNum(rows.map(function (m) { return m.visitors2025; })) : null;
    var c = { tl: 0, tr: 0, bl: 0, br: 0 };
    rows.forEach(function (m) {
      var hiV = vmed !== null && m.visitors2025 > vmed;
      var hiS = m.saturation >= 0.9;
      if (hiS) { if (hiV) c.tr++; else c.tl++; }
      else { if (hiV) c.br++; else c.bl++; }
    });
    var r = pearson(
      rows.map(function (m) { return log10(Math.max(m.visitors2025, 0.01)); }),
      rows.map(function (m) { return m.saturation; })
    );
    var tight = rows.filter(function (m) { return m.saturation >= 0.9; });
    return { rows: rows, vmed: vmed, c: c, r: r, tight: tight };
  }
  function quadLabel(count, name, x, y, anchor, tone) {
    return '<text class="q-label q-' + tone + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '">' +
      '<tspan class="q-name">' + name + '</tspan><tspan class="q-num" dx="6">' + count + ' 家</tspan></text>';
  }
  function quadChartSvg(d) {
    var rows = d.rows;
    var xs = rows.map(function (m) { return m.visitors2025; });
    var vmin = Math.min.apply(null, xs), vmax = Math.max.apply(null, xs);
    var pad = rows.length === 1 ? 2.1 : 1.7;
    var d0 = Math.max(0.05, vmin / pad), d1 = vmax * pad;
    var X = logScale(d0, d1, CH_X0, CH_X1);
    var smax = Math.max.apply(null, rows.map(function (m) { return m.saturation; }));
    var sTop = Math.max(1.05, Math.ceil(smax * 1.08 * 20) / 20);
    function Y(v) { return CH_Y1 - (v / sTop) * CH_PH; }
    var xm = d.vmed !== null ? X(d.vmed) : null, ym = Y(0.9);
    var s = '<svg viewBox="0 0 ' + CH_W + ' ' + CH_H + '" class="chart-svg chart-svg--quad" role="group" aria-label="' +
      esc('四象限散点图：横轴 2025 参观量（对数），纵轴承载饱和度；当前筛选 ' + rows.length + ' 家可比较馆' +
        (d.vmed !== null ? '，参观量中位 ' + Number(d.vmed).toFixed(2) + ' 万' : '') + '，偏挤线 0.9') + '">';

    /* 象限底色 */
    if (xm !== null && xm > CH_X0 + 1 && xm < CH_X1 - 1) {
      s += '<rect class="q-fill q-tl" x="' + CH_X0 + '" y="' + CH_Y0 + '" width="' + (xm - CH_X0).toFixed(1) + '" height="' + (ym - CH_Y0).toFixed(1) + '"/>';
      s += '<rect class="q-fill q-tr" x="' + xm.toFixed(1) + '" y="' + CH_Y0 + '" width="' + (CH_X1 - xm).toFixed(1) + '" height="' + (ym - CH_Y0).toFixed(1) + '"/>';
      s += '<rect class="q-fill q-bl" x="' + CH_X0 + '" y="' + ym.toFixed(1) + '" width="' + (xm - CH_X0).toFixed(1) + '" height="' + (CH_Y1 - ym).toFixed(1) + '"/>';
      s += '<rect class="q-fill q-br" x="' + xm.toFixed(1) + '" y="' + ym.toFixed(1) + '" width="' + (CH_X1 - xm).toFixed(1) + '" height="' + (CH_Y1 - ym).toFixed(1) + '"/>';
    }

    /* 网格与刻度 */
    var xt = logTicks(d0, d1), yt = [], yv;
    for (yv = 0; yv <= sTop + 1e-9; yv += 0.5) yt.push(Math.round(yv * 10) / 10);
    xt.forEach(function (v) {
      var px = X(v);
      s += '<line class="grid-line" x1="' + px.toFixed(1) + '" y1="' + CH_Y0 + '" x2="' + px.toFixed(1) + '" y2="' + CH_Y1 + '"/>';
      s += '<line class="axis" x1="' + px.toFixed(1) + '" y1="' + CH_Y1 + '" x2="' + px.toFixed(1) + '" y2="' + (CH_Y1 + 5) + '"/>';
      s += '<text class="tick" x="' + px.toFixed(1) + '" y="' + (CH_Y1 + 19) + '" text-anchor="middle">' + tickText(v) + '</text>';
    });
    yt.forEach(function (v) {
      var py = Y(v);
      if (v > 0) s += '<line class="grid-line" x1="' + CH_X0 + '" y1="' + py.toFixed(1) + '" x2="' + CH_X1 + '" y2="' + py.toFixed(1) + '"/>';
      s += '<text class="tick" x="' + (CH_X0 - 10) + '" y="' + (py + 4).toFixed(1) + '" text-anchor="end">' + (v === 0 ? '0' : v.toFixed(1)) + '</text>';
    });
    s += '<line class="axis" x1="' + CH_X0 + '" y1="' + CH_Y0 + '" x2="' + CH_X0 + '" y2="' + CH_Y1 + '"/>';
    s += '<line class="axis" x1="' + CH_X0 + '" y1="' + CH_Y1 + '" x2="' + CH_X1 + '" y2="' + CH_Y1 + '"/>';
    s += '<text class="axis-title" x="' + ((CH_X0 + CH_X1) / 2).toFixed(1) + '" y="' + (CH_H - 10) + '" text-anchor="middle">2025 年参观量（万 · 对数刻度）</text>';
    s += '<text class="axis-title" text-anchor="middle" transform="translate(16 ' + ((CH_Y0 + CH_Y1) / 2).toFixed(1) + ') rotate(-90)">承载饱和度</text>';

    /* 参照线：0.9 偏挤线 + 参观量中位线 */
    s += '<line class="ref-tight" x1="' + CH_X0 + '" y1="' + ym.toFixed(1) + '" x2="' + CH_X1 + '" y2="' + ym.toFixed(1) + '"/>';
    s += '<text class="ref-label ref-tight-label" x="' + (CH_X0 + 8) + '" y="' + (ym - 7).toFixed(1) + '">偏挤线 0.9</text>';
    if (xm !== null && xm > CH_X0 + 1 && xm < CH_X1 - 1) {
      s += '<line class="ref-med" x1="' + xm.toFixed(1) + '" y1="' + CH_Y0 + '" x2="' + xm.toFixed(1) + '" y2="' + CH_Y1 + '"/>';
      var mlab = '参观量中位 ' + Number(d.vmed).toFixed(2) + ' 万';
      var mlLeft = xm - 128 > CH_X0 + 6;
      s += '<text class="ref-label ref-med-label" x="' + (xm + (mlLeft ? -6 : 6)).toFixed(1) + '" y="' + (CH_Y0 + 18) + '"' + (mlLeft ? ' text-anchor="end"' : '') + '>' + mlab + '</text>';
    }

    /* 圆点（密集处避让） */
    var pts = rows.map(function (m) { return { m: m, x: X(m.visitors2025), y: Y(m.saturation) }; });
    dispersePts(pts, { x0: CH_X0 + 7, x1: CH_X1 - 7, y0: CH_Y0 + 7, y1: CH_Y1 - 7 });
    s += '<g class="pt-layer">' + pts.map(function (p, i) { return ptMarkup(p.m, p.x, p.y, i, false); }).join('') + '</g>';

    /* 象限名与家数（后画并带纸底描边，保证可读） */
    if (xm !== null && xm > CH_X0 + 1 && xm < CH_X1 - 1) {
      s += quadLabel(d.c.tl, '人少也挤', CH_X0 + 14, CH_Y0 + 25, 'start', 'tight');
      s += quadLabel(d.c.tr, '人多也挤', CH_X1 - 14, CH_Y0 + 25, 'end', 'tight');
      s += quadLabel(d.c.bl, '人少宽松', CH_X0 + 14, ym + 25, 'start', 'loose');
      s += quadLabel(d.c.br, '人多从容', CH_X1 - 14, CH_Y1 - 14, 'end', 'loose');
    }
    s += '</svg>';
    return s;
  }

  /* FIG.02 数据：有承载量、开放天数与参观量的馆；饱和度为空 → 空心圈（不补算） */
  function crowdCapData(filtered) {
    var all = filtered.filter(function (m) {
      return m.capacityValue > 0 && m.openDays > 0 && m.visitors2025 > 0;
    }).map(function (m) { return { m: m, daily: dailyVisitors(m) }; });
    return {
      all: all,
      filled: all.filter(function (r) { return r.m.saturation !== null; }),
      hollow: all.filter(function (r) { return r.m.saturation === null; })
    };
  }
  function decompChartSvg(d) {
    var all = d.all;
    var caps = all.map(function (r) { return r.m.capacityValue; });
    var dailies = all.map(function (r) { return r.daily; });
    var pad = all.length === 1 ? 2.1 : 1.7;
    var xd0 = Math.max(1, Math.min.apply(null, caps) / pad), xd1 = Math.max.apply(null, caps) * pad;
    var yd0 = Math.max(1, Math.min.apply(null, dailies) / pad), yd1 = Math.max.apply(null, dailies) * pad;
    var X = logScale(xd0, xd1, CH_X0, CH_X1);
    var Y = logScale(yd0, yd1, CH_Y1, CH_Y0);
    var s = '<svg viewBox="0 0 ' + CH_W + ' ' + CH_H + '" class="chart-svg chart-svg--decomp" role="group" aria-label="' +
      esc('承载容量 × 日均客流分解图：横轴日最大承载量（座，对数），纵轴日均参观量（人次/日，对数）；当前筛选 ' + all.length + ' 家，其中 ' + d.filled.length + ' 家有可比较饱和度、' + d.hollow.length + ' 家饱和度未公示（空心圈）；三条斜线为按分档绘制的等饱和度线：0.5 适中线、0.9 偏挤线、1.0 满载线') + '">';

    function isoSeg(sv) {
      var xa = Math.max(xd0, yd0 / sv), xb = Math.min(xd1, yd1 / sv);
      if (xb <= xa) return null;
      return { xa: X(xa), ya: Y(sv * xa), xb: X(xb), yb: Y(sv * xb) };
    }
    var seg1 = isoSeg(1);
    if (seg1) {
      s += '<path class="iso-above" d="M' + seg1.xa.toFixed(1) + ' ' + seg1.ya.toFixed(1) + ' L' + seg1.xb.toFixed(1) + ' ' + seg1.yb.toFixed(1) +
        ' L' + CH_X1 + ' ' + CH_Y0 + ' L' + CH_X0 + ' ' + CH_Y0 + ' Z"/>';
      s += '<text class="iso-above-label" x="' + (CH_X0 + 12) + '" y="' + (CH_Y0 + 20) + '">饱和度 &gt; 1.0 · 限额顶满</text>';
    }

    /* 网格与刻度 */
    var xt = logTicks(xd0, xd1), yt = logTicks(yd0, yd1);
    xt.forEach(function (v) {
      var px = X(v);
      s += '<line class="grid-line" x1="' + px.toFixed(1) + '" y1="' + CH_Y0 + '" x2="' + px.toFixed(1) + '" y2="' + CH_Y1 + '"/>';
      s += '<line class="axis" x1="' + px.toFixed(1) + '" y1="' + CH_Y1 + '" x2="' + px.toFixed(1) + '" y2="' + (CH_Y1 + 5) + '"/>';
      s += '<text class="tick" x="' + px.toFixed(1) + '" y="' + (CH_Y1 + 19) + '" text-anchor="middle">' + tickText(v) + '</text>';
    });
    yt.forEach(function (v) {
      var py = Y(v);
      s += '<line class="grid-line" x1="' + CH_X0 + '" y1="' + py.toFixed(1) + '" x2="' + CH_X1 + '" y2="' + py.toFixed(1) + '"/>';
      s += '<text class="tick" x="' + (CH_X0 - 10) + '" y="' + (py + 4).toFixed(1) + '" text-anchor="end">' + tickText(v) + '</text>';
    });
    s += '<line class="axis" x1="' + CH_X0 + '" y1="' + CH_Y0 + '" x2="' + CH_X0 + '" y2="' + CH_Y1 + '"/>';
    s += '<line class="axis" x1="' + CH_X0 + '" y1="' + CH_Y1 + '" x2="' + CH_X1 + '" y2="' + CH_Y1 + '"/>';
    s += '<text class="axis-title" x="' + ((CH_X0 + CH_X1) / 2).toFixed(1) + '" y="' + (CH_H - 10) + '" text-anchor="middle">日最大承载量（座 · 对数刻度）</text>';
    s += '<text class="axis-title" text-anchor="middle" transform="translate(16 ' + ((CH_Y0 + CH_Y1) / 2).toFixed(1) + ') rotate(-90)">日均参观量（人次/日 · 对数）</text>';

    /* 等饱和度斜线（对数坐标下为直线）：与口径图三档对齐——0.5 适中线 / 0.9 偏挤线 / 1.0 满载线 */
    [0.5, 0.9, 1.0].forEach(function (sv) {
      var sg = isoSeg(sv);
      if (!sg) return;
      var cls = sv.toFixed(1).replace('.', '');
      s += '<line class="iso-line iso-' + cls + '" x1="' + sg.xa.toFixed(1) + '" y1="' + sg.ya.toFixed(1) + '" x2="' + sg.xb.toFixed(1) + '" y2="' + sg.yb.toFixed(1) + '"/>';
    });
    /* 圆点：先画空心（未公示），再画实心；密集处避让 */
    var pts = all.map(function (r) { return { m: r.m, hollow: r.m.saturation === null, x: X(r.m.capacityValue), y: Y(r.daily) }; });
    pts = pts.filter(function (p) { return p.hollow; }).concat(pts.filter(function (p) { return !p.hollow; }));
    dispersePts(pts, { x0: CH_X0 + 7, x1: CH_X1 - 7, y0: CH_Y0 + 7, y1: CH_Y1 - 7 });
    s += '<g class="pt-layer">' + pts.map(function (p, i) { return ptMarkup(p.m, p.x, p.y, i, p.hollow); }).join('') + '</g>';

    /* 斜线标签：沿线采样取离圆点与其他标签最远的位置，避免压住数据点 */
    var lbls = [{ s: 1, txt: '1.0 · 满载线', half: 34, side: 1 }, { s: 0.9, txt: '0.9 · 偏挤线', half: 34, side: -1 }, { s: 0.5, txt: '0.5 · 适中线', half: 34, side: 1 }];
    var chosen = [];
    lbls.forEach(function (lb) {
      var sg = isoSeg(lb.s);
      if (!sg) return;
      var dx = sg.xb - sg.xa, dy = sg.yb - sg.ya, len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = dy / len * (lb.side || 1), ny = -dx / len * (lb.side || 1), ang = Math.atan2(dy, dx) * 180 / Math.PI;
      var best = null;
      for (var t = 0.14; t <= 0.92; t += 0.02) {
        var px = sg.xa + dx * t + nx * 8, py = sg.ya + dy * t + ny * 8;
        if (px < CH_X0 + lb.half + 8 || px > CH_X1 - lb.half - 8 || py < CH_Y0 + 14 || py > CH_Y1 - 22) continue;
        var score = 999;
        for (var pi = 0; pi < pts.length; pi++) {
          var qd = Math.sqrt(Math.pow(pts[pi].x - px, 2) + Math.pow(pts[pi].y - py, 2)) - PT_R - lb.half * 0.75;
          if (qd < score) score = qd;
        }
        for (var ci = 0; ci < chosen.length; ci++) {
          var cd = Math.sqrt(Math.pow(chosen[ci].x - px, 2) + Math.pow(chosen[ci].y - py, 2)) - 52;
          if (cd < score) score = cd;
        }
        if (!best || score > best.score) best = { x: px, y: py, score: score };
      }
      if (!best) return;
      chosen.push(best);
      s += '<text class="iso-label l-' + lb.s.toFixed(1).replace('.', '') + '" transform="translate(' + best.x.toFixed(1) + ' ' + best.y.toFixed(1) + ') rotate(' + ang.toFixed(1) + ')" text-anchor="middle">' + lb.txt + '</text>';
    });
    s += '<text class="diag-note" x="' + (CH_X1 - 12) + '" y="' + (CH_Y1 - 12) + '" text-anchor="end">↖ 越靠左上越挤</text>';
    s += '</svg>';
    return s;
  }

  function chartLegend(kind) {
    var base = '<span class="legend-item"><i class="dot loose"></i>宽松</span>' +
      '<span class="legend-item"><i class="dot mid"></i>适中</span>' +
      '<span class="legend-item"><i class="dot tight"></i>偏挤</span>';
    if (kind === 'quad') {
      return '<div class="chart-legend" aria-label="图例">' + base +
        '<span class="legend-item"><i class="lg-line lg-tight"></i>0.9 偏挤线</span>' +
        '<span class="legend-item"><i class="lg-line lg-med"></i>参观量中位</span></div>';
    }
    return '<div class="chart-legend" aria-label="图例">' + base +
      '<span class="legend-item"><i class="dot hollow"></i>饱和度未公示</span>' +
      '<span class="legend-item"><i class="lg-line lg-iso"></i>等饱和度线 0.5 / 0.9 / 1.0</span></div>';
  }
  function insightsHtml(items) {
    return '<div class="fig-insights" aria-label="读图要点">' + items.map(function (it) {
      return '<div class="ins-item"><span class="ins-k">' + it.k + '</span><b class="ins-v' + (it.cls ? ' ins-' + it.cls : '') + '">' + it.v + '</b><span class="ins-t">' + it.t + '</span></div>';
    }).join('') + '</div>';
  }
  function quadInsightsHtml(d) {
    var n = d.rows.length, tight = d.tight.length;
    var rV = '—', rT = '样本不足 3 家，暂不计算相关';
    if (d.r !== null) {
      var ar = Math.abs(d.r);
      var strength = ar < 0.15 ? '几乎不相关' : ar < 0.35 ? '弱相关' : ar < 0.55 ? '中等相关' : '强相关';
      rV = d.r.toFixed(2);
      rT = strength + '：' + (ar < 0.35 ? '人气高不等于更挤' : (d.r > 0 ? '参观量越高，饱和度倾向越高' : '参观量越高，饱和度倾向越低'));
    }
    var items = [{ k: '相关系数 r（对数参观量 × 饱和度）', v: rV, t: rT, cls: '' }];
    items.push({
      k: '偏挤馆（饱和度 ≥ 0.9）', v: tight + ' 家',
      t: d.vmed !== null ? ('占可比较馆 ' + (n ? Math.round(tight / n * 100) : 0) + '%；其中 ' + d.c.tl + ' 家客流低于中位') : '当前筛选饱和度 ≥ 0.9 的馆数',
      cls: tight ? 'tight' : ''
    });
    if (d.vmed !== null) {
      items.push({ k: '人多也挤', v: d.c.tr + ' 家', t: '客流前 50% 且饱和度 ≥ 0.9', cls: d.c.tr ? 'tight' : '' });
      items.push({ k: '人多从容', v: d.c.br + ' 家', t: '客流前 50% 但饱和度 < 0.9', cls: 'loose' });
    } else {
      items.push({ k: '人多也挤', v: '—', t: '可比较馆不足 4 家，不划分象限', cls: '' });
      items.push({ k: '人多从容', v: '—', t: '可比较馆不足 4 家，不划分象限', cls: '' });
    }
    return insightsHtml(items);
  }
  function capInsightsHtml(d) {
    var filled = d.filled, hollow = d.hollow;
    var medCap = medNum(filled.map(function (r) { return r.m.capacityValue; }));
    var tight = filled.filter(function (r) { return r.m.saturation >= 0.9; });
    var lowCap = medCap !== null ? tight.filter(function (r) { return r.m.capacityValue <= medCap; }).length : 0;
    var over1 = filled.filter(function (r) { return r.m.saturation > 1; }).length;
    var i1;
    if (!tight.length) i1 = { k: '偏挤馆的容量（≤ 中位）', v: '0 家', t: '当前筛选下没有饱和度 ≥ 0.9 的偏挤馆', cls: '' };
    else {
      var why = lowCap * 2 > tight.length ? '偏挤多因容量偏小' : '偏挤并非只因容量小，也与客流、开放天数有关';
      i1 = { k: '偏挤馆的容量（≤ 中位）', v: lowCap + ' / ' + tight.length, t: '偏挤馆中 ' + lowCap + ' 家日承载量不高于可比较馆中位，' + why, cls: 'tight' };
    }
    var items = [
      i1,
      medCap !== null
        ? { k: '可比较馆容量中位', v: Math.round(medCap).toLocaleString('zh-CN') + ' 座', t: '当前筛选 ' + filled.length + ' 家有饱和度馆的日最大承载量中位数', cls: '' }
        : { k: '可比较馆容量中位', v: '—', t: '当前筛选没有可比较馆', cls: '' },
      { k: '满载线以上（> 1.0）', v: over1 + ' 家', t: '相对该分母已「限额顶满」，不写物理超载', cls: over1 ? 'tight' : '' },
      { k: '饱和度未公示（空心圈）', v: hollow.length + ' 家', t: '有容量与开放天数，原表未给饱和度；不补算、不排名', cls: '' }
    ];
    return insightsHtml(items);
  }
  function quadChartCard(d) {
    var body = d.rows.length
      ? '<div class="chart-shell" data-chart="quad">' +
          '<div class="chart-swipe" aria-hidden="true"><span>←</span> 左右滑动查看完整图表 <span>→</span></div>' +
          '<div class="chart-scroll">' + quadChartSvg(d) + '</div>' +
          '<div class="chart-tip" role="status" aria-live="polite"></div>' +
        '</div>' + quadInsightsHtml(d) +
        '<div class="chart-note">注：密集处圆点有轻微避让（最多约 18 像素，不改变数值），悬停或用 Tab 聚焦可看原值；暂不可比（无饱和度）不画入此图。</div>'
      : '<div class="empty">当前筛选下没有可计算承载饱和度的馆。</div>';
    return '<div class="section card fig-card" id="crowd-quadrant" data-reveal>' +
      '<div class="card-head fig-head"><div>' +
        '<div class="card-title">参观量 × 承载饱和度四象限图</div>' +
        '<div class="card-sub">横轴为 2025 年参观量（对数刻度），纵轴为承载饱和度；金线为当前筛选的参观量中位数，红线为 0.9 偏挤线，两线划分四个象限，用来看各馆人气与拥挤程度是否一致（r 为相关系数，越接近 0 越无关）。圆点颜色为承载档位；悬停看数值，点击进入单馆详情。</div>' +
      '</div>' + chartLegend('quad') + '</div>' + body + '</div>';
  }
  function decompChartCard(d) {
    var body = d.all.length
      ? '<div class="chart-shell" data-chart="decomp">' +
          '<div class="chart-swipe" aria-hidden="true"><span>←</span> 左右滑动查看完整图表 <span>→</span></div>' +
          '<div class="chart-scroll">' + decompChartSvg(d) + '</div>' +
          '<div class="chart-tip" role="status" aria-live="polite"></div>' +
        '</div>' + capInsightsHtml(d) +
        '<div class="chart-note">注：日均参观量 = 2025 参观量（人次）÷ 全年开放天数；空心虚线圈 = 有承载量与开放天数、但原表饱和度未公示（暂不可比，不补算、不排名）；密集处圆点有轻微避让。</div>'
      : '<div class="empty">当前筛选下没有同时具备承载量、开放天数与参观量的馆。</div>';
    return '<div class="section card fig-card" id="crowd-decomp" data-reveal>' +
      '<div class="card-head fig-head"><div>' +
        '<div class="card-title">承载容量 × 日均客流分解图</div>' +
        '<div class="card-sub">横轴为日最大承载量（座），纵轴为日均参观量（人次/日，即 2025 年参观量 ÷ 全年开放天数），均为对数刻度。三条斜线按上方计算口径的三档划分绘制：0.5 为宽松与适中的分界（适中线），0.9 为偏挤线，1.0 为满载线；同一条线上饱和度相同，越靠左上越挤，1.0 线以上表示相对该分母「限额顶满」。用来看偏挤是容量偏小，还是客流与开放天数推高了日均参观量。</div>' +
      '</div>' + chartLegend('decomp') + '</div>' + body + '</div>';
  }

  function chartTipHtml(kind, m) {
    var rows = '', daily = dailyVisitors(m);
    if (kind === 'decomp') {
      rows += '<div class="ct-row"><span>2025 参观量</span><b>' + fmtWan(m.visitors2025) + '</b></div>';
      rows += '<div class="ct-row"><span>全年开放天数</span><b>' + fmt(m.openDays) + ' 天</b></div>';
      rows += '<div class="ct-row"><span>日最大承载量</span><b>' + Math.round(m.capacityValue).toLocaleString('zh-CN') + ' 座</b></div>';
      rows += '<div class="ct-row"><span>日均参观量</span><b>' + (daily !== null ? Math.round(daily).toLocaleString('zh-CN') + ' 人次/日' : '—') + '</b></div>';
      rows += '<div class="ct-row"><span>承载饱和度</span>' + (m.saturation === null ? '<b class="ct-muted">未公示</b>' + tierTag(m.tier) : '<b>' + pct(m.saturation) + '</b>' + tierTag(m.tier)) + '</div>';
    } else {
      rows += '<div class="ct-row"><span>2025 参观量</span><b>' + fmtWan(m.visitors2025) + '</b></div>';
      rows += '<div class="ct-row"><span>承载饱和度</span><b>' + pct(m.saturation) + '</b>' + tierTag(m.tier) + '</div>';
    }
    return '<div class="ct-name">' + esc(m.name) + '</div>' +
      '<div class="ct-meta">' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.level) + '</div>' +
      rows + '<div class="ct-cta">点击进入单馆详情 →</div>';
  }
  function initCrowdCharts() {
    var shells = document.querySelectorAll('.chart-shell[data-chart]');
    Array.prototype.forEach.call(shells, function (shell) {
      var kind = shell.getAttribute('data-chart');
      var tip = shell.querySelector('.chart-tip');
      if (!tip) return;
      var current = null;
      function hide() {
        tip.classList.remove('on');
        if (current) { current.classList.remove('on'); current = null; }
      }
      function show(pt) {
        var m = byId(pt.getAttribute('data-museum'));
        if (!m) return;
        if (current && current !== pt) current.classList.remove('on');
        current = pt;
        pt.classList.add('on');
        tip.innerHTML = chartTipHtml(kind, m);
        var core = pt.querySelector('.pt-core');
        var sr = shell.getBoundingClientRect();
        var cr = (core || pt).getBoundingClientRect();
        var tw = tip.offsetWidth, th = tip.offsetHeight;
        var cx = cr.left + cr.width / 2 - sr.left;
        var left = Math.max(8, Math.min(sr.width - tw - 8, cx - tw / 2));
        var top = cr.top - sr.top - th - 10;
        if (top < 6) top = cr.bottom - sr.top + 10;
        tip.style.left = left.toFixed(1) + 'px';
        tip.style.top = top.toFixed(1) + 'px';
        tip.classList.add('on');
      }
      function ptOf(e) {
        var el = e.target && e.target.closest ? e.target.closest('.pt') : null;
        return el && shell.contains(el) ? el : null;
      }
      function onOver(e) {
        if (e.pointerType === 'touch') return;
        /* 键盘聚焦某圆点时，页面滚动可能让静止鼠标落到别的点上；不让悬停覆盖键盘焦点对应的信息卡 */
        var ae = document.activeElement;
        if (ae && ae !== shell && ae.classList && ae.classList.contains('pt') && ae.matches && ae.matches(':focus-visible') && shell.contains(ae)) return;
        var pt = ptOf(e);
        if (pt) show(pt);
      }
      function onOut(e) {
        var pt = ptOf(e);
        if (!pt) return;
        var to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.pt') : null;
        if (to && shell.contains(to)) return;
        hide();
      }
      function onFocusIn(e) {
        var pt = ptOf(e);
        if (pt && (!pt.matches || pt.matches(':focus-visible'))) show(pt);
      }
      function onFocusOut(e) {
        var to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.pt') : null;
        if (!to || !shell.contains(to)) hide();
      }
      shell.addEventListener('pointerover', onOver);
      shell.addEventListener('pointerout', onOut);
      shell.addEventListener('focusin', onFocusIn);
      shell.addEventListener('focusout', onFocusOut);
      onCleanup(function () {
        shell.removeEventListener('pointerover', onOver);
        shell.removeEventListener('pointerout', onOut);
        shell.removeEventListener('focusin', onFocusIn);
        shell.removeEventListener('focusout', onFocusOut);
      });
    });
  }

  /* ---------- line ---------- */
  function lineSvg(rows) {
    var W = 760, H = 270, padL = 46, padR = 18, padT = 28, padB = 36;
    var years = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
    var vals = years.map(function (yr) {
      var r = rows.find(function (x) { return x.year === yr; });
      return r ? r.visitorsWan : null;
    });
    var max = Math.max.apply(null, vals.filter(function (v) { return v !== null; }).concat([1])) * 1.18;
    function x(i) { return padL + i * (W - padL - padR) / (years.length - 1); }
    function y(v) { return H - padB - (v / max) * (H - padT - padB); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg chart-svg--line" role="img" aria-label="2019—2025 年参观量折线">';
    s += '<defs><linearGradient id="lineArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b4863f" stop-opacity=".34"/><stop offset="1" stop-color="#b4863f" stop-opacity="0"/></linearGradient></defs>';
    s += '<rect class="band" x="' + x(1).toFixed(1) + '" y="' + padT + '" width="' + (x(3) - x(1)).toFixed(1) + '" height="' + (H - padT - padB) + '" rx="3"><title>2020—2022 疫情期</title></rect>';
    s += '<text x="' + x(2).toFixed(1) + '" y="' + (padT + 15) + '" text-anchor="middle" font-size="10" letter-spacing="3" fill="#7c8479">疫情期</text>';
    for (var i = 0; i <= 3; i++) {
      var v = max * i / 3, yy = y(v);
      s += '<line class="grid-line" x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '"/>';
      s += '<text x="' + (padL - 8) + '" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="#8b8f84">' + axisNum(v) + '</text>';
    }
    var runs = [], cur = [];
    vals.forEach(function (v, i) {
      if (v === null) { if (cur.length) runs.push(cur); cur = []; }
      else cur.push({ i: i, v: v });
    });
    if (cur.length) runs.push(cur);
    var base = H - padB;
    runs.forEach(function (run) {
      if (run.length < 2) return;
      var lp = run.map(function (p, k) { return (k ? 'L' : 'M') + x(p.i).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join(' ');
      s += '<path class="line-area" d="' + lp + ' L' + x(run[run.length - 1].i).toFixed(1) + ' ' + base + ' L' + x(run[0].i).toFixed(1) + ' ' + base + ' Z"/>';
      s += '<path class="line-path" d="' + lp + '"/>';
    });
    vals.forEach(function (v, i) {
      if (v === null) return;
      s += '<circle class="line-dot" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="3.8"><title>' + years[i] + ' · ' + fmtWan(v) + '</title></circle>';
      s += '<text x="' + x(i).toFixed(1) + '" y="' + (y(v) - 11).toFixed(1) + '" text-anchor="middle" font-size="10" font-weight="600" fill="#173f38">' + v.toFixed(1) + '</text>';
    });
    years.forEach(function (yr, i) {
      s += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="10" fill="#7c8479">' + yr + '</text>';
    });
    s += '</svg>';
    return s;
  }

  /* ============================================================
     FX 层：揭示动效 / 数字滚动 / 卡片倾斜 / 磁吸 / 黄河粒子流
     ============================================================ */
  var FX = [];
  var prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var finePointer = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  var HAS_VT = typeof document.startViewTransition === 'function';
  var enterQueue = 'instant';
  var firstPaint = true;

  function onCleanup(fn) { FX.push(fn); }
  function cleanupFX() {
    FX.forEach(function (fn) { try { fn(); } catch (e) {} });
    FX = [];
  }

  function heroHtml(o) {
    o = o || {};
    return '<section class="hero' + (o.cls ? ' ' + o.cls : '') + '" data-hero' +
        (o.fx ? ' data-fx="' + o.fx + '"' : '') + (o.river ? ' data-river="' + o.river + '"' : '') + '>' +
      '<canvas class="hero-canvas" aria-hidden="true"></canvas>' +
      '<div class="hero-veil" aria-hidden="true"></div>' +
      '<div class="hero-grid" aria-hidden="true"></div>' +
      '<div class="hero-inner">' +
        '<div class="hero-copy">' +
          '<div class="hero-kicker" data-reveal="now" style="--d:80"><span class="kicker-line"></span><span>' + o.kicker + '</span></div>' +
          '<h1 class="hero-title" data-reveal="now" style="--d:170">' + o.title + '</h1>' +
          (o.sub ? '<p class="hero-sub" data-reveal="now" style="--d:270">' + o.sub + '</p>' : '') +
          (o.note ? '<p class="hero-note" data-reveal="now" style="--d:340">' + o.note + '</p>' : '') +
          (o.actions ? '<div class="hero-actions" data-reveal="now" style="--d:410">' + o.actions + '</div>' : '') +
          (o.extra || '') +
        '</div>' +
        (o.art || '') +
        (o.seal === false ? '' : '<div class="hero-seal" aria-hidden="true">黄河</div>') +
      '</div>' +
      (o.scroll ? '<div class="hero-scroll" aria-hidden="true"><i></i><span>向下浏览</span></div>' : '') +
    '</section>';
  }

  /* ---------- 各页首屏专属图形 ---------- */
  var MONTH_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
  var MONTH_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  /* 可参观时段：十二月令表盘（可点击切换月份） */
  function monthDialHtml(month) {
    var C = 160, R = 150, LR = 105;
    function pt(deg, r) {
      var a = (deg - 90) * Math.PI / 180;
      return [C + r * Math.cos(a), C + r * Math.sin(a)];
    }
    var s = '<div class="cal-dial">';
    s += '<svg viewBox="0 0 320 320" aria-hidden="true">';
    s += '<circle class="dial-halo" cx="160" cy="160" r="154"/>';
    s += '<circle class="dial-ring" cx="160" cy="160" r="' + R + '"/>';
    s += '<g class="dial-spin">';
    for (var i = 0; i < 60; i++) {
      var major = i % 5 === 0;
      var a1 = pt(i * 6, R - (major ? 14 : 7)), a2 = pt(i * 6, R);
      s += '<line class="dial-tick' + (major ? ' major' : '') + '" x1="' + a1[0].toFixed(1) + '" y1="' + a1[1].toFixed(1) + '" x2="' + a2[0].toFixed(1) + '" y2="' + a2[1].toFixed(1) + '"/>';
    }
    s += '</g>';
    s += '<g class="dial-spin-rev"><circle class="dial-dash" cx="160" cy="160" r="124"/></g>';
    s += '<circle class="dial-inner" cx="160" cy="160" r="132"/>';
    s += '<circle class="dial-core" cx="160" cy="160" r="68"/>';
    var am = (month - 1) * 30;
    var p1 = pt(am - 11, 128), p2 = pt(am + 11, 128), pm = pt(am, 128);
    s += '<path class="dial-arc" d="M' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) + ' A128 128 0 0 1 ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1) + '"/>';
    s += '<circle class="dial-marker" cx="' + pm[0].toFixed(1) + '" cy="' + pm[1].toFixed(1) + '" r="4.4"/>';
    s += '</svg>';
    s += '<div class="dial-center" aria-hidden="true">' +
      '<span class="dial-cap">浏览月份</span>' +
      '<div class="dial-num"><b>' + month + '</b><i>月</i></div>' +
      '<span class="dial-en">' + MONTH_EN[month - 1] + ' · ' + new Date(new Date().getFullYear(), month, 0).getDate() + ' 天</span>' +
    '</div>';
    for (var m = 1; m <= 12; m++) {
      var pos = pt((m - 1) * 30, LR);
      s += '<button type="button" class="dial-m' + (m === month ? ' on' : '') + '" data-dial-month="' + m + '" aria-label="切换到 ' + m + ' 月" aria-pressed="' + (m === month ? 'true' : 'false') + '"' +
        ' style="--x:' + (pos[0] / 320 * 100).toFixed(2) + '%;--y:' + (pos[1] / 320 * 100).toFixed(2) + '%">' + MONTH_CN[m - 1] + '</button>';
    }
    s += '</div>';
    return s;
  }
  function calStripHtml(month) {
    return '<div class="cal-strip" role="group" aria-label="切换月份">' + MONTH_CN.map(function (n, i) {
      return '<button type="button" class="' + (i + 1 === month ? 'on' : '') + '" data-dial-month="' + (i + 1) + '" aria-label="切换到 ' + (i + 1) + ' 月" aria-pressed="' + (i + 1 === month ? 'true' : 'false') + '">' + n + '</button>';
    }).join('') + '</div>';
  }

  /* 拥挤度对比：三档承载饱和度仪表盘 */
  function gaugeHtml(avg, n) {
    var CX = 160, CY = 170, R = 116, MAXV = 2;
    function ang(v) { return 180 - Math.max(0, Math.min(1, v / MAXV)) * 180; }
    function pt(v, r) { var a = ang(v) * Math.PI / 180; return [(CX + r * Math.cos(a)).toFixed(1), (CY - r * Math.sin(a)).toFixed(1)]; }
    function arc(v1, v2, r) {
      var a = pt(v1, r), b = pt(v2, r);
      var span = ang(v1) - ang(v2);
      return 'M' + a[0] + ' ' + a[1] + ' A' + r + ' ' + r + ' 0 ' + (span > 180 ? 1 : 0) + ' 1 ' + b[0] + ' ' + b[1];
    }
    var s = '';
    s += '<path class="gauge-track" d="' + arc(0, MAXV, R) + '"/>';
    s += '<path class="gauge-zone loose" d="' + arc(0.015, 0.485, R) + '"/>';
    s += '<path class="gauge-zone mid" d="' + arc(0.515, 0.885, R) + '"/>';
    s += '<path class="gauge-zone tight" d="' + arc(0.915, 1.985, R) + '"/>';
    var ticks = [0, 0.5, 0.9, 1.5, 2];
    for (var ti = 0; ti <= 20; ti++) {
      var v = ti / 10;
      var major = ti % 5 === 0 || ti === 9;
      var t1 = pt(v, major ? R + 12 : R + 8), t2 = pt(v, R + 17);
      s += '<line class="gauge-tick' + (major ? ' major' : '') + '" x1="' + t1[0] + '" y1="' + t1[1] + '" x2="' + t2[0] + '" y2="' + t2[1] + '"/>';
    }
    ticks.forEach(function (tv) {
      var p = pt(tv, R + 30);
      s += '<text class="gauge-num-t" x="' + p[0] + '" y="' + (+p[1] + 3.5).toFixed(1) + '" text-anchor="middle">' + (tv === 0 || tv === 2 ? String(tv) : tv.toFixed(1)) + '</text>';
    });
    var val = avg === null ? 0 : Math.max(0, Math.min(MAXV, avg));
    var rot = -(val / MAXV * 180);
    s += '<g class="gauge-needle' + (avg === null ? ' is-null' : '') + '" style="--rot:' + rot.toFixed(1) + 'deg">' +
      '<line x1="' + (CX - 16) + '" y1="' + CY + '" x2="' + (CX - R + 16) + '" y2="' + CY + '"/>' +
      '</g>';
    s += '<circle class="gauge-hub" cx="' + CX + '" cy="' + CY + '" r="7"/><circle class="gauge-hub-dot" cx="' + CX + '" cy="' + CY + '" r="2.6"/>';
    var tier = avg === null ? '暂不可比' : (avg < 0.5 ? '宽松' : (avg < 0.9 ? '适中' : '偏挤'));
    var out = '<div class="hero-gauge" role="img" aria-label="当前筛选平均承载饱和度：' + (avg === null ? '无可计算数据' : pct(avg) + '，' + tier) + '">' +
      '<svg viewBox="0 0 320 192" aria-hidden="true">' + s + '</svg>' +
      '<div class="gauge-read" aria-hidden="true">' +
        '<div class="gauge-num">' + (avg === null ? '<span class="gauge-na">暂不可比</span>' : pct(avg)) + '</div>' +
        '<div class="gauge-cap">当前筛选 · 平均承载饱和度</div>' +
        '<div class="gauge-tier">' + tierTag(tier) + '<span class="gauge-count">' + n + ' 家有可比较饱和度</span></div>' +
      '</div>' +
    '</div>';
    return out;
  }

  function waveLines() {
    function line(y) {
      var d = 'M-200 ' + y;
      for (var x = -200; x < 1800; x += 100) { d += ' Q ' + (x + 50) + ' ' + (y - 22) + ' ' + (x + 100) + ' ' + y; }
      return d;
    }
    return '<svg viewBox="0 0 1600 240" preserveAspectRatio="none" aria-hidden="true">' +
      '<g class="wl wl-1"><path d="' + line(74) + '"/></g>' +
      '<g class="wl wl-2"><path d="' + line(124) + '"/></g>' +
      '<g class="wl wl-3"><path d="' + line(176) + '"/></g></svg>';
  }

  function interludeHtml() {
    return '<section class="interlude" data-reveal>' +
      '<div class="interlude-waves" aria-hidden="true">' + waveLines() + '</div>' +
      '<div class="interlude-inner">' +
        '<div class="interlude-kicker">承载压力 · 计算口径</div>' +
        '<p class="interlude-formula"><span class="fx-t">承载饱和度</span><i>=</i><span class="fx-t">2025 参观量（人次）</span><i>÷</i><span class="fx-t">（全年开放天数 × 日最大承载量）</span></p>' +
        '<div class="interlude-tiers">' +
          '<span class="tier-chip loose"><b>宽松</b> &lt; 0.5</span>' +
          '<span class="tier-chip mid"><b>适中</b> 0.5—0.9</span>' +
          '<span class="tier-chip tight"><b>偏挤</b> ≥ 0.9</span>' +
          '<span class="tier-chip unknown"><b>暂不可比</b> 无饱和度或承载量不可用</span>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function initReveal(animate) {
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
    if (!els.length) return;
    if (!animate || prefersReduced || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -5% 0px', threshold: 0.04 });
    els.forEach(function (el) { io.observe(el); });
    onCleanup(function () { io.disconnect(); });
  }

  function initCounters(animate) {
    if (!animate || prefersReduced) return;
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-count]'));
    els.forEach(function (el) {
      var raw = (el.textContent || '').trim();
      var m = raw.match(/^([^\d]*)([\d,]+(?:\.\d+)?)(.*)$/);
      if (!m) return;
      var prefix = m[1], numStr = m[2], suffix = m[3];
      var target = parseFloat(numStr.replace(/,/g, ''));
      if (!isFinite(target)) return;
      var dec = (numStr.split('.')[1] || '').length;
      var useComma = numStr.indexOf(',') !== -1;
      function fmtNum(v) {
        var str = v.toFixed(dec);
        if (useComma) {
          var parts = str.split('.');
          parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          str = parts.join('.');
        }
        return str;
      }
      function run() {
        var start = 0, dur = 1350;
        function step(now) {
          if (!start) start = now;
          var p = Math.min(1, (now - start) / dur);
          var e = 1 - Math.pow(1 - p, 4);
          el.textContent = prefix + fmtNum(target * e) + suffix;
          if (p < 1) requestAnimationFrame(step);
          else el.textContent = prefix + fmtNum(target) + suffix;
        }
        requestAnimationFrame(step);
      }
      el.textContent = prefix + fmtNum(0) + suffix;
      if (!('IntersectionObserver' in window)) { run(); return; }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { io.disconnect(); run(); } });
      }, { threshold: 0.3 });
      io.observe(el);
      onCleanup(function () { io.disconnect(); });
    });
  }

  function initTilt() {
    if (!finePointer || prefersReduced) return;
    document.querySelectorAll('[data-tilt]').forEach(function (card) {
      function move(e) {
        var r = card.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width - 0.5;
        var py = (e.clientY - r.top) / r.height - 0.5;
        card.style.setProperty('--rx', (-py * 5).toFixed(2) + 'deg');
        card.style.setProperty('--ry', (px * 7).toFixed(2) + 'deg');
        card.style.setProperty('--mx', ((px + 0.5) * 100).toFixed(1) + '%');
        card.style.setProperty('--my', ((py + 0.5) * 100).toFixed(1) + '%');
      }
      function leave() {
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
      }
      card.addEventListener('pointermove', move);
      card.addEventListener('pointerleave', leave);
    });
  }

  function initMagnetic() {
    if (!finePointer || prefersReduced) return;
    document.querySelectorAll('[data-magnetic]').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left - r.width / 2) * 0.16;
        var y = (e.clientY - r.top - r.height / 2) * 0.3;
        el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  }

  /* 首屏画布：五种笔法，同一支黄河金屑
     river（总览 / 单馆）· horizon（可参观时段）· rings（拥挤度）· columns（数据说明） */
  var RIVERS = {
    home: [[-0.02, 0.95], [0.07, 0.82], [0.13, 0.58], [0.19, 0.36], [0.29, 0.2], [0.45, 0.13], [0.57, 0.2], [0.6, 0.44], [0.6, 0.63], [0.66, 0.76], [0.77, 0.74], [0.87, 0.62], [0.95, 0.6], [1.06, 0.5]],
    museum: [[-0.06, 0.96], [0.09, 0.88], [0.24, 0.72], [0.4, 0.54], [0.55, 0.5], [0.68, 0.44], [0.8, 0.3], [0.92, 0.16], [1.06, 0.12]]
  };

  function catmullPath(pts, perSeg) {
    var out = [], n = pts.length;
    for (var i = 0; i < n - 1; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
      for (var j = 0; j < perSeg; j++) {
        var t = j / perSeg, t2 = t * t, t3 = t2 * t;
        var x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        var y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        out.push([x, y]);
      }
    }
    out.push([pts[n - 1][0], pts[n - 1][1]]);
    return out;
  }

  function initRiver() {
    var hero = document.querySelector('[data-hero]');
    if (!hero) return;
    var canvas = hero.querySelector('.hero-canvas');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var mode = hero.getAttribute('data-fx') || 'river';
    var riverKey = hero.getAttribute('data-river') || (hero.classList.contains('hero--home') ? 'home' : 'museum');
    var norm = mode === 'river' ? catmullPath(RIVERS[riverKey] || RIVERS.museum, 22) : [];
    var N = norm.length;
    var W = 0, H = 0, dpr = 1;
    var PX = new Float32Array(N), PY = new Float32Array(N), NX = new Float32Array(N), NY = new Float32Array(N);
    var path = null, riverAmp = 10, colCount = 21;
    var particles = [], dusts = [], orbs = [], refl = [], dashes = [];
    var raf = 0, running = false, onScreen = true;
    var tAcc = 0, lastNow = 0, staticT = 3.6;
    var pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    var TAU = Math.PI * 2;
    var seed = 20261215;
    function rand() { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }

    function build() {
      W = Math.max(320, canvas.clientWidth || hero.clientWidth);
      H = Math.max(240, canvas.clientHeight || hero.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      riverAmp = Math.max(5, Math.min(15, H * 0.022));
      seed = 20261215;
      var i;
      if (mode === 'river') {
        for (i = 0; i < N; i++) { PX[i] = norm[i][0] * W; PY[i] = norm[i][1] * H; }
        for (i = 0; i < N; i++) {
          var a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
          var dx = PX[b] - PX[a], dy = PY[b] - PY[a];
          var len = Math.sqrt(dx * dx + dy * dy) || 1;
          NX[i] = -dy / len; NY[i] = dx / len;
        }
        path = new Path2D();
        path.moveTo(PX[0], PY[0]);
        for (i = 1; i < N; i++) path.lineTo(PX[i], PY[i]);
        var count = W < 760 ? 54 : (W < 1100 ? 84 : 118);
        particles = [];
        for (i = 0; i < count; i++) {
          particles.push({
            s: rand(), v: 0.016 + rand() * 0.034, off: (rand() - 0.5) * 2, amp: 0.2 + rand() * 1.05,
            freq: 5 + rand() * 9, ph: rand() * TAU, r: 0.7 + rand() * 1.7, a: 0.35 + rand() * 0.6, tw: 1.4 + rand() * 3
          });
        }
      }
      var dcount = W < 760 ? 22 : 40;
      dusts = [];
      for (i = 0; i < dcount; i++) {
        dusts.push({ x: rand(), y: rand(), r: 0.5 + rand() * 1.1, vx: 0.004 + rand() * 0.01, vy: -(0.002 + rand() * 0.006), ph: rand() * TAU, a: 0.14 + rand() * 0.32, tw: 0.5 + rand() * 1.3 });
      }
      if (mode === 'horizon') {
        refl = [];
        var rn = W < 760 ? 34 : 72;
        for (i = 0; i < rn; i++) {
          refl.push({ x: (i + 0.15 + rand() * 0.7) / rn, len: 7 + rand() * 26, tw: 0.5 + rand() * 1.1, ph: rand() * TAU, a: 0.1 + rand() * 0.3, w: 1 + rand() * 1.3 });
        }
      } else if (mode === 'rings') {
        orbs = [];
        var on = W < 760 ? 26 : 54;
        for (i = 0; i < on; i++) {
          orbs.push({ ang: rand() * TAU, r: 0.05 + rand() * 0.3, v: (rand() < 0.5 ? -1 : 1) * (0.05 + rand() * 0.16), s: 0.6 + rand() * 1.3, a: 0.25 + rand() * 0.5, tw: 1.5 + rand() * 2.5, ph: rand() * TAU });
        }
      } else if (mode === 'columns') {
        colCount = W < 760 ? 12 : 21;
        dashes = [];
        var dn = W < 760 ? 34 : 78;
        for (i = 0; i < dn; i++) {
          dashes.push({ c: (rand() * colCount) | 0, y: rand(), len: 5 + rand() * 16, v: 0.02 + rand() * 0.055, a: 0.16 + rand() * 0.34, ph: rand() * TAU });
        }
      }
    }

    function drawDust(t) {
      for (var i = 0; i < dusts.length; i++) {
        var q = dusts[i];
        var dx2 = ((q.x + t * q.vx) % 1.06 + 1.06) % 1.06 - 0.03;
        var dy2 = q.y + Math.sin(t * 0.3 + q.ph) * 0.012;
        var da = q.a * (0.5 + 0.5 * Math.sin(t * q.tw + q.ph));
        ctx.fillStyle = 'rgba(244,214,150,' + da.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(dx2 * W, dy2 * H, q.r, 0, TAU); ctx.fill();
      }
    }

    /* ① 河道：沿「几」字形流动的鎏金粒子（总览 / 单馆） */
    function drawRiver(t) {
      var w = W, h = H;
      ctx.clearRect(0, 0, w, h);
      var pox = pointer.x * 18, poy = pointer.y * 10;
      var k, x, y, i;

      /* 等高线（仅总览） */
      if (riverKey === 'home') {
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(226,190,120,0.055)';
        for (k = 0; k < 7; k++) {
          ctx.beginPath();
          var base = h * (0.1 + k * 0.135);
          for (x = -40; x <= w + 40; x += 26) {
            y = base + Math.sin(x * 0.0042 + k * 0.9 + t * 0.1) * 11 + Math.sin(x * 0.0016 - k * 1.3 + t * 0.06) * 20;
            if (x === -40) ctx.moveTo(x + pox * 0.35, y + poy * 0.3); else ctx.lineTo(x + pox * 0.35, y + poy * 0.3);
          }
          ctx.stroke();
        }
      } else {
        /* 单馆：行政档案式的细横线底纹 */
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(226,190,120,0.045)';
        for (k = 1; k < 9; k++) {
          y = h * k / 9 + poy * 0.25;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
      }

      /* 河道：多层辉光 + 亮芯 */
      ctx.save();
      ctx.translate(pox, poy);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      var layers = [[58, 'rgba(214,160,70,0.04)'], [32, 'rgba(222,170,80,0.07)'], [15, 'rgba(232,184,96,0.15)'], [5.5, 'rgba(240,198,120,0.4)'], [1.6, 'rgba(255,234,186,0.85)']];
      for (i = 0; i < layers.length; i++) { ctx.lineWidth = layers[i][0]; ctx.strokeStyle = layers[i][1]; ctx.stroke(path); }

      /* 流动金屑 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.setLineDash([2, 36]);
      ctx.lineDashOffset = -((t * 64) % 38);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(255,224,156,0.8)';
      ctx.stroke(path);
      ctx.restore();

      /* 沿河粒子 */
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < particles.length; i++) {
        var p = particles[i];
        var s = (p.s + t * p.v) % 1;
        if (s < 0) s += 1;
        var fi = s * (N - 1), i0 = fi | 0, i1 = i0 + 1 < N ? i0 + 1 : N - 1, f = fi - i0;
        var bx = PX[i0] + (PX[i1] - PX[i0]) * f;
        var by = PY[i0] + (PY[i1] - PY[i0]) * f;
        var nx = NX[i0] + (NX[i1] - NX[i0]) * f;
        var ny = NY[i0] + (NY[i1] - NY[i0]) * f;
        var lat = (Math.sin(s * p.freq * TAU + p.ph) * 0.55 + Math.sin(s * p.freq * 2.7 * TAU + p.ph * 1.7) * 0.22 + p.off * 0.35) * p.amp * riverAmp;
        var px = bx + nx * lat, py = by + ny * lat;
        var fade = Math.min(1, s / 0.06, (1 - s) / 0.06);
        var tw = 0.62 + 0.38 * Math.sin(t * p.tw + p.ph);
        var a = (fade < 0 ? 0 : fade) * tw * p.a;
        if (a <= 0.01) continue;
        ctx.fillStyle = 'rgba(255,206,110,' + (a * 0.16).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(px, py, p.r * 4.4, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,238,196,' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(px, py, p.r, 0, TAU); ctx.fill();
      }

      /* 浮尘 */
      drawDust(t);
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }

    /* ② 时序水线：一条鎏金地平线 + 倒影刻度（可参观时段） */
    function drawHorizon(t) {
      var w = W, h = H;
      ctx.clearRect(0, 0, w, h);
      var pox = pointer.x * 14, poy = pointer.y * 6;
      var hy = h * 0.8 + poy;
      var wash = ctx.createLinearGradient(0, 0, 0, h);
      wash.addColorStop(0, 'rgba(240,200,120,0.04)');
      wash.addColorStop(0.6, 'rgba(240,200,120,0)');
      wash.addColorStop(0.8, 'rgba(240,190,110,0.11)');
      wash.addColorStop(1, 'rgba(240,190,110,0.02)');
      ctx.fillStyle = wash; ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(pox * 0.6, 0);
      ctx.lineCap = 'round';
      var layers = [[30, 'rgba(214,160,70,0.045)'], [12, 'rgba(232,184,96,0.12)'], [3.4, 'rgba(240,198,120,0.4)'], [1.2, 'rgba(255,234,186,0.82)']];
      for (var i = 0; i < layers.length; i++) {
        ctx.lineWidth = layers[i][0]; ctx.strokeStyle = layers[i][1];
        ctx.beginPath(); ctx.moveTo(-30, hy); ctx.lineTo(w + 40, hy); ctx.stroke();
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 3; k++) {
        var s = ((t * 0.055 + k / 3) % 1);
        var gx = s * (w + 240) - 120;
        var g = ctx.createRadialGradient(gx, hy, 0, gx, hy, 120);
        g.addColorStop(0, 'rgba(255,222,150,0.3)');
        g.addColorStop(0.4, 'rgba(240,190,100,0.1)');
        g.addColorStop(1, 'rgba(240,190,100,0)');
        ctx.save(); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(gx, hy, 120, 14, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
      for (i = 0; i < refl.length; i++) {
        var q = refl[i];
        var x = q.x * w;
        var len = q.len * (0.55 + 0.45 * Math.sin(t * q.tw + q.ph));
        if (len < 1.5) continue;
        var g2 = ctx.createLinearGradient(0, hy + 2, 0, hy + 2 + len);
        g2.addColorStop(0, 'rgba(250,214,140,' + (q.a * 0.9).toFixed(3) + ')');
        g2.addColorStop(1, 'rgba(250,214,140,0)');
        ctx.strokeStyle = g2; ctx.lineWidth = q.w;
        ctx.beginPath(); ctx.moveTo(x, hy + 2);
        ctx.quadraticCurveTo(x + Math.sin(t * 0.9 + q.ph) * 3, hy + 2 + len * 0.5, x + Math.sin(t * 0.6 + q.ph * 2) * 2.5, hy + 2 + len);
        ctx.stroke();
      }
      drawDust(t);
      ctx.restore();
      ctx.restore();
    }

    /* ③ 承载涟漪：同心扩散的压力波纹 + 刻度环 + 环流金粒（拥挤度对比） */
    function drawRings(t) {
      var w = W, h = H;
      ctx.clearRect(0, 0, w, h);
      var cx = w * 0.8 + pointer.x * 16, cy = h * 0.48 + pointer.y * 10;
      var far = Math.max(w, h);
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, far * 0.8);
      g.addColorStop(0, 'rgba(244,196,110,0.2)');
      g.addColorStop(0.3, 'rgba(210,140,60,0.09)');
      g.addColorStop(0.62, 'rgba(160,90,50,0.035)');
      g.addColorStop(1, 'rgba(120,60,40,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 7; k++) {
        var p = ((t * 0.05 + k / 7) % 1);
        var r = 24 + p * far * 0.68;
        var a = Math.sin(Math.PI * p) * 0.3;
        if (a <= 0.005) continue;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
        ctx.strokeStyle = 'rgba(244,206,134,' + a.toFixed(3) + ')'; ctx.lineWidth = 1.1 + (1 - p) * 1.8; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, TAU);
        ctx.strokeStyle = 'rgba(244,206,134,' + (a * 0.38).toFixed(3) + ')'; ctx.lineWidth = 1; ctx.stroke();
      }
      var rot = t * 0.03;
      for (var i = 0; i < 72; i++) {
        var ang = i / 72 * TAU + rot;
        var major = i % 6 === 0;
        var r1 = far * 0.35, r2 = r1 + (major ? 13 : 6);
        ctx.strokeStyle = 'rgba(231,203,142,' + (major ? 0.22 : 0.09) + ')';
        ctx.lineWidth = major ? 1.3 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
        ctx.stroke();
      }
      for (i = 0; i < orbs.length; i++) {
        var o = orbs[i];
        var oa = o.ang + t * o.v;
        var orad = (o.r + 0.02 * Math.sin(t * 0.7 + o.ph)) * far;
        var ox = cx + Math.cos(oa) * orad, oy = cy + Math.sin(oa) * orad * 0.72;
        var al = o.a * (0.55 + 0.45 * Math.sin(t * o.tw + o.ph));
        ctx.fillStyle = 'rgba(255,206,110,' + (al * 0.18).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(ox, oy, o.s * 4.2, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,238,196,' + al.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(ox, oy, o.s, 0, TAU); ctx.fill();
      }
      drawDust(t);
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }

    /* ④ 账册数据流：竖线账格 + 基线刻度 + 下落金屑（数据说明） */
    function drawColumns(t) {
      var w = W, h = H;
      ctx.clearRect(0, 0, w, h);
      var pox = pointer.x * 10, poy = pointer.y * 6;
      var g = ctx.createRadialGradient(w * 0.5, h * 0.14, 0, w * 0.5, h * 0.14, Math.max(w * 0.62, h * 1.15));
      g.addColorStop(0, 'rgba(240,200,120,0.15)');
      g.addColorStop(0.5, 'rgba(226,180,90,0.05)');
      g.addColorStop(1, 'rgba(226,180,90,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(226,190,120,0.025)'; ctx.fillRect(0, 0, w, h);
      var cols = colCount;
      var gap = w / cols;
      var baseY = h * 0.86 + poy;
      ctx.save();
      ctx.translate(pox * 0.35, poy * 0.4);
      var c, x;
      for (c = 0; c < cols; c++) {
        x = (c + 0.5) * gap;
        ctx.strokeStyle = 'rgba(231,203,142,0.065)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, baseY); ctx.stroke();
        ctx.strokeStyle = 'rgba(231,203,142,0.2)';
        ctx.beginPath(); ctx.moveTo(x, baseY); ctx.lineTo(x, baseY + (c % 5 === 2 ? 9 : 4)); ctx.stroke();
      }
      var lg = ctx.createLinearGradient(0, 0, w, 0);
      lg.addColorStop(0, 'rgba(240,198,120,0)');
      lg.addColorStop(0.16, 'rgba(240,198,120,0.55)');
      lg.addColorStop(0.84, 'rgba(240,198,120,0.55)');
      lg.addColorStop(1, 'rgba(240,198,120,0)');
      ctx.strokeStyle = lg; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, baseY); ctx.lineTo(w, baseY); ctx.stroke();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(240,198,120,0.07)';
      ctx.beginPath(); ctx.moveTo(0, baseY); ctx.lineTo(w, baseY); ctx.stroke();
      for (var i = 0; i < dashes.length; i++) {
        var d = dashes[i];
        var p = ((d.y + t * d.v) % 1.08 + 1.08) % 1.08 - 0.04;
        var dx = (d.c + 0.5) * gap + Math.sin(t * 0.4 + d.ph) * 1.2;
        var dy = p * baseY;
        var edge = Math.min(1, p / 0.08, (1 - p) / 0.1);
        var a = d.a * Math.max(0, edge) * (0.6 + 0.4 * Math.sin(t * 1.3 + d.ph));
        if (a <= 0.008) continue;
        ctx.fillStyle = 'rgba(250,214,146,' + a.toFixed(3) + ')';
        ctx.fillRect(dx - 0.9, dy, 1.8, d.len);
      }
      drawDust(t);
      ctx.restore();
      ctx.restore();
    }

    function draw(t) {
      if (mode === 'horizon') return drawHorizon(t);
      if (mode === 'rings') return drawRings(t);
      if (mode === 'columns') return drawColumns(t);
      return drawRiver(t);
    }

    function tick(now) {
      if (!running) return;
      if (!lastNow) lastNow = now;
      tAcc += Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;
      draw(tAcc);
      raf = requestAnimationFrame(tick);
    }
    function start() {
      if (running || !onScreen || document.hidden) return;
      if (prefersReduced) { draw(staticT); return; }
      running = true;
      lastNow = 0;
      raf = requestAnimationFrame(tick);
    }
    function stop() { running = false; cancelAnimationFrame(raf); }

    function onPointer(e) {
      var r = hero.getBoundingClientRect();
      pointer.tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      pointer.ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    }
    function onResize() { build(); if (!running) draw(prefersReduced ? staticT : tAcc); }
    function onVis() { if (!document.hidden && onScreen) start(); else stop(); }

    build();
    pointer.tx = 0.35; pointer.ty = -0.1; pointer.x = 0.35; pointer.y = -0.1;
    if (finePointer && !prefersReduced) {
      hero.addEventListener('pointermove', onPointer, { passive: true });
      hero.addEventListener('pointerleave', function () { pointer.tx = 0; pointer.ty = 0; }, { passive: true });
    }
    var ro = null;
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { onResize(); });
      ro.observe(hero);
    }
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVis);
    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          onScreen = en.isIntersecting;
          if (onScreen) start(); else stop();
        });
      }, { threshold: 0.02 });
      io.observe(hero);
    } else {
      onScreen = true;
    }
    if (prefersReduced) draw(staticT); else start();

    onCleanup(function () {
      stop();
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
      hero.removeEventListener('pointermove', onPointer);
    });
  }

  /* 九省地图：全景显示省标；悬停（或聚焦/点按）省份 → 放大地图并展开该省馆点，点馆点进详情 */
  function initMapZoom() {
    var wrap = document.querySelector('[data-map-wrap]');
    if (!wrap || !MAP_STATE) return;
    var st = MAP_STATE;
    var zoomLayer = wrap.querySelector('.map-zoom');
    var capTitle = wrap.querySelector('.map-cap-title');
    var capHint = wrap.querySelector('.map-cap-hint');
    var tip = wrap.querySelector('.map-tip');
    var pathEls = Array.prototype.slice.call(wrap.querySelectorAll('.province'));
    var pointGroups = Array.prototype.slice.call(wrap.querySelectorAll('.mp-g'));
    var tetherGroups = Array.prototype.slice.call(wrap.querySelectorAll('.tether-g'));
    var allPoints = Array.prototype.slice.call(wrap.querySelectorAll('.mp'));
    var zoomed = '', suppressUntil = 0;

    function hideTip() { tip.classList.remove('on'); }
    function apply(p) {
      if (p === zoomed) return;
      if (p && !st.zones[p]) return;
      zoomed = p;
      hideTip();
      var i;
      for (i = 0; i < pathEls.length; i++) pathEls[i].classList.toggle('is-focus', !!p && pathEls[i].getAttribute('data-province') === p);
      for (i = 0; i < pointGroups.length; i++) pointGroups[i].classList.toggle('on', !!p && pointGroups[i].getAttribute('data-p') === p);
      for (i = 0; i < tetherGroups.length; i++) tetherGroups[i].classList.toggle('on', !!p && tetherGroups[i].getAttribute('data-p') === p);
      if (p) {
        var z = st.zones[p];
        zoomLayer.style.transform = 'translate(' + z.tx.toFixed(2) + 'px,' + z.ty.toFixed(2) + 'px) scale(' + z.k.toFixed(4) + ')';
        capTitle.textContent = z.name + ' · ' + (st.counts[p] || 0) + ' 家博物馆';
        capHint.textContent = '圆点颜色 = 承载档位 · 圆点越大 = 2025 参观量越大 · 移出地图或按 Esc 返回全景';
        wrap.classList.add('is-zoomed');
        wrap.setAttribute('data-zoom', p);
        for (i = 0; i < allPoints.length; i++) allPoints[i].setAttribute('tabindex', allPoints[i].getAttribute('data-p') === p ? '0' : '-1');
      } else {
        zoomLayer.style.transform = 'translate(0px,0px) scale(1)';
        wrap.classList.remove('is-zoomed');
        wrap.removeAttribute('data-zoom');
        for (i = 0; i < allPoints.length; i++) allPoints[i].setAttribute('tabindex', '-1');
      }
    }

    function showTip(g) {
      var m = st.byId[g.getAttribute('data-museum')];
      if (!m) return;
      tip.innerHTML = '<div class="tip-name">' + esc(m.name) + '</div>' +
        '<div class="tip-meta">' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.level) + '</div>' +
        '<div class="tip-row"><b>' + fmtWan(m.visitors2025) + '</b><span>2025 参观量</span>' + tierTag(m.tier) + '</div>' +
        '<div class="tip-cta">点击进入单馆详情 →</div>';
      var wr = wrap.getBoundingClientRect();
      var gr = g.getBoundingClientRect();
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var cx = gr.left + gr.width / 2 - wr.left;
      var top = gr.top - wr.top - th - 12;
      if (top < 8) top = gr.bottom - wr.top + 12;
      var left = Math.max(8, Math.min(wr.width - tw - 8, cx - tw / 2));
      tip.style.left = left.toFixed(1) + 'px';
      tip.style.top = top.toFixed(1) + 'px';
      tip.classList.add('on');
    }

    function findProv(e) {
      var el = e.target && e.target.closest ? e.target.closest('.province') : null;
      return el && wrap.contains(el) ? el : null;
    }
    function findPoint(e) {
      var el = e.target && e.target.closest ? e.target.closest('.mp') : null;
      return el && wrap.contains(el) ? el : null;
    }
    function pointOn(g) {
      var grp = g.parentNode;
      return !!(grp && grp.classList && grp.classList.contains('on'));
    }
    function onOver(e) {
      var mp = findPoint(e);
      if (mp) { if (pointOn(mp)) showTip(mp); return; }
      var prov = findProv(e);
      if (prov && finePointer && performance.now() >= suppressUntil) apply(prov.getAttribute('data-province'));
    }
    function onMove(e) { if (e.movementX || e.movementY) suppressUntil = 0; }
    function onOut(e) { if (findPoint(e)) hideTip(); }
    function onLeave(e) {
      /* 触屏抬手后浏览器也会派发 pointerleave，不能据此复位，否则点「返回全景」/点圆点会落空 */
      if (e && e.pointerType === 'touch') return;
      hideTip(); apply('');
    }
    function onReset() { suppressUntil = performance.now() + 650; apply(''); }
    function onClick(e) {
      /* 触屏没有悬停：第一次点省份放大，不触发跳转/筛选；再点一次返回全景 */
      if (finePointer) return;
      if (findPoint(e)) return;
      var prov = findProv(e);
      if (!prov) return;
      if (performance.now() < suppressUntil) { e.preventDefault(); e.stopPropagation(); return; }
      var p = prov.getAttribute('data-province');
      apply(zoomed === p ? '' : p);
      e.preventDefault();
      e.stopPropagation();
    }
    function onFocusIn(e) {
      /* 只在键盘聚焦（:focus-visible）时放大/提示；鼠标点按与触屏不触发，避免与点按逻辑冲突 */
      var prov = findProv(e);
      if (prov) { if (prov.matches && prov.matches(':focus-visible')) apply(prov.getAttribute('data-province')); return; }
      var mp = findPoint(e);
      if (mp && pointOn(mp) && mp.matches && mp.matches(':focus-visible')) showTip(mp);
    }
    function onFocusOut(e) {
      if (findPoint(e)) hideTip();
      var next = e.relatedTarget;
      if (!next || !wrap.contains(next)) apply('');
    }

    wrap.addEventListener('pointerover', onOver);
    wrap.addEventListener('pointermove', onMove);
    wrap.addEventListener('pointerout', onOut);
    wrap.addEventListener('pointerleave', onLeave);
    wrap.addEventListener('click', onClick);
    wrap.addEventListener('focusin', onFocusIn);
    wrap.addEventListener('focusout', onFocusOut);
    var rbtn = wrap.querySelector('[data-map-reset]');
    if (rbtn) rbtn.addEventListener('click', onReset);
    MAP_CTRL = { reset: onReset, zoom: apply };
    onCleanup(function () {
      wrap.removeEventListener('pointerover', onOver);
      wrap.removeEventListener('pointermove', onMove);
      wrap.removeEventListener('pointerout', onOut);
      wrap.removeEventListener('pointerleave', onLeave);
      wrap.removeEventListener('click', onClick);
      wrap.removeEventListener('focusin', onFocusIn);
      wrap.removeEventListener('focusout', onFocusOut);
      if (rbtn) rbtn.removeEventListener('click', onReset);
      if (MAP_CTRL && MAP_CTRL.zoom === apply) MAP_CTRL = null;
    });
  }

  function enhance() {
    var mode = enterQueue;
    enterQueue = 'instant';
    var animate = mode === 'anim' && !prefersReduced;
    initReveal(animate);
    initCounters(animate);
    initTilt();
    initMagnetic();
    initRiver();
    initMapZoom();
    initCrowdCharts();
  }

  /* ---------- page: overview ---------- */
  function todayOpen() {
    return MUSEUMS.filter(function (m) {
      return openTodayInfo(m).open;
    }).sort(function (a, b) { return (b.visitors2025 || 0) - (a.visitors2025 || 0); });
  }

  function renderOverview() {
    var kpi = [
      [String(TOTAL), '博物馆', ''],
      [String(META.provinceCount), '黄河流域省区', '青海—山东'],
      [String(RANKABLE), '有可比较饱和度', RANKABLE + ' / ' + TOTAL],
      [String(META.freeCount), '免费开放', '收费 ' + META.paidCount + ' 家']
    ];
    var today = todayOpen();
    var showToday = state.todayExpanded ? today : today.slice(0, 4);
    var featureArt = {
      calendar: '<svg viewBox="0 0 120 120"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="18" y="24" width="84" height="76" rx="4"/><path d="M18 44 H102 M36 16 V32 M84 16 V32"/><circle cx="60" cy="72" r="16"/><path d="M60 62 V72 L68 78"/></g></svg>',
      river: '<svg viewBox="0 0 120 120"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 54 C24 40 40 68 58 54 S92 40 114 54"/><path d="M6 74 C24 60 40 88 58 74 S92 60 114 74"/><path d="M6 94 C24 80 40 108 58 94 S92 80 114 94"/><circle cx="36" cy="30" r="5"/><circle cx="60" cy="24" r="5"/><circle cx="84" cy="30" r="5"/></g></svg>',
      museum: '<svg viewBox="0 0 120 120"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 48 L60 22 L108 48"/><path d="M22 48 H98 V96 H22 Z"/><path d="M34 48 V96 M50 48 V96 M70 48 V96 M86 48 V96"/><path d="M12 100 H108"/></g></svg>',
      book: '<svg viewBox="0 0 120 120"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M24 24 H80 A12 12 0 0 1 92 36 V96 H36 A12 12 0 0 1 24 84 Z"/><path d="M36 24 V96"/><path d="M48 46 H80 M48 60 H80 M48 74 H72"/></g></svg>'
    };
    var features = [
      { n: '01', title: '可参观时段', desc: '按馆区与季节查看每周开放日历、闭馆日与全年开放天数，区分固定闭馆、节假日例外与未注明状态。', href: '#/calendar', cta: '查看开放日历', art: featureArt.calendar },
      { n: '02', title: '拥挤度对比', desc: '比较 2025 年承载饱和度，支持同省与同类馆对比，并单列暂不可比的馆。', href: '#/crowding', cta: '比较承载压力', art: featureArt.river },
      { n: '03', title: '单馆详情', desc: '汇总单馆开放信息、承载量、2019—2025 年参观量、馆藏规模与代表性馆藏，附年报与来源。', href: '#/museum/1', cta: '查看单馆详情', art: featureArt.museum },
      { n: '04', title: '数据说明', desc: '列明 149 家馆的数据来源、字段口径、缺失与断点，提供字段字典、质量标志与可下载数据。', href: '#/about', cta: '阅读数据说明', art: featureArt.book }
    ];
    var provItems = PROVINCES.map(function (p) {
      return { label: p, value: provinceMuseums(p).reduce(function (s, m) { return s + (m.visitors2025 || 0); }, 0), tier: '', id: '', cls: 'province' };
    });
    var provStrip = PROVINCES.map(function (p) {
      var ms = provinceMuseums(p);
      var a = avgSat(ms);
      var t = a === null ? '暂不可比' : (a < 0.5 ? '宽松' : (a < 0.9 ? '适中' : '偏挤'));
      return '<button type="button" class="province-chip" data-province="' + p + '"><strong>' + p + '</strong><span>' + ms.length + ' 家 · ' + (a === null ? '暂不可比' : pct(a)) + ' · ' + t + '</span></button>';
    }).join('');
    var todayHtml = showToday.length ? showToday.map(function (m) {
      var info = openTodayInfo(m);
      return '<a class="today-item" href="#/museum/' + m.id + '">' +
        '<div class="today-main"><div class="today-name">' + esc(m.name) + '</div>' +
        '<div class="today-meta">' + esc(m.province) + ' · ' + esc(m.city) + ' ' + freeTag(m) + levelTag(m) + tierTag(m.tier) + '</div></div>' +
        '<div class="today-time">' + esc(formatOpenZones(info)) + '</div>' +
      '</a>';
    }).join('') : '<div class="empty">按当前规则没有可确认开馆的馆，请查看开放日历或馆方公告。</div>';
    var todayMore = today.length > 4 ? '<div class="today-actions"><button class="btn btn-outline" type="button" data-today-toggle>' +
      (state.todayExpanded ? '收起列表 ▴' : '展开全部（' + today.length + ' 家） ▾') + '</button></div>' : '';

    app.innerHTML =
      heroHtml({
        cls: 'hero--home',
        fx: 'river',
        river: 'home',
        kicker: '公众参观决策支持 · ' + TOTAL + ' 家馆 · ' + META.provinceCount + ' 省 · 2019—2025',
        title: '黄河流域博物馆<br>参观参考平台',
        sub: '本平台面向公众参观决策，整合黄河流域九省区 149 家博物馆的年度参观量、开放时间、闭馆日、日最大承载量、门票政策与代表性馆藏信息，提供省域分布、开放日历、承载压力对比与单馆详情查询，辅助用户在出行前完成相对拥挤程度、可参观时段与门票信息的比较。',
        note: '平台以年度数据为基础，不提供实时客流或分时预约预测；承载压力为相对指标，具体开放安排以馆方公告为准。',
        actions:
          '<a class="btn btn-gold" href="#/calendar" data-magnetic><span>查看开放日历</span><i class="btn-ico" aria-hidden="true">→</i></a>' +
          '<a class="btn btn-ghost" href="#/crowding" data-magnetic><span>比较承载压力</span><i class="btn-ico" aria-hidden="true">→</i></a>' +
          '<a class="btn btn-ghost" href="#/about" data-magnetic><span>阅读数据说明</span><i class="btn-ico" aria-hidden="true">→</i></a>',
        scroll: true
      }) +
      '<div class="kpis kpis--overlap">' + kpi.map(function (k, i) {
        return '<div class="kpi" data-reveal style="--d:' + (i * 90) + '"><div class="kpi-index">0' + (i + 1) + '</div>' +
          '<div class="kpi-value" data-count>' + k[0] + '</div><div class="kpi-label">' + k[1] + '</div><div class="kpi-note">' + k[2] + '</div></div>';
      }).join('') + '</div>' +
      '<div class="section">' +
        '<div class="section-title-row" data-reveal><div class="st-left"><span class="sec-num">01</span><h2>平台功能</h2></div><span class="sec-note">从四个入口进入分析视图</span></div>' +
        '<div class="feature-grid">' + features.map(function (f, i) {
          return '<a class="feature-card" href="' + f.href + '" data-reveal data-tilt style="--d:' + (i * 90) + '">' +
            '<div class="feature-num">' + f.n + '</div><h3>' + f.title + '</h3><p>' + f.desc + '</p>' +
            '<div class="cta"><span>' + f.cta + '</span><i aria-hidden="true">→</i></div>' +
            '<div class="feature-art" aria-hidden="true">' + f.art + '</div></a>';
        }).join('') + '</div>' +
      '</div>' +
      '<section class="section card map-section" data-reveal>' +
        '<div class="card-head"><div><div class="card-title">省域分布 · ' + TOTAL + ' 家博物馆</div><div class="card-sub">省标数字为该省馆数，颜色为该省均值档位；悬停（或聚焦）省份放大，馆点分散显示，点击圆点进入单馆详情，点击省份进入同省对比</div></div></div>' +
        mapBlock(MUSEUMS, {}) +
        '<div class="province-strip">' + provStrip + '</div>' +
      '</section>' +
      interludeHtml() +
      '<section class="section card" data-reveal>' +
        '<div class="card-head"><div><div class="card-title">今日可参观博物馆</div><div class="card-sub">按馆方 2025 年开放规则与当前日期推算；法定节假日、临时闭馆以馆方公告为准</div></div><a class="btn btn-outline btn-sm" href="#/calendar">全部日历</a></div>' +
        '<div class="today-grid">' + todayHtml + '</div>' + todayMore +
      '</section>' +
      '<section class="section card" data-reveal>' +
        '<div class="card-head"><div><div class="card-title">九省 2025 年参观量合计</div><div class="card-sub">单位：万人次；点条形进入该省同省对比</div></div></div>' +
        barVertical(provItems, { aria: '九省2025参观量合计' }) +
      '</section>';
    enhance();
  }

  /* ---------- page: calendar ---------- */
  function renderCalendar() {
    var list = filteredMuseums();
    if (list.length && !list.some(function (m) { return m.id === state.selectedId; })) state.selectedId = list[0].id;
    var m = byId(state.selectedId) || list[0] || MUSEUMS[0];
    var choice = state.ruleChoice[m.id];
    if (choice === undefined) choice = defaultSeasonalChoice(m, state.month);
    var seasonal = seasonalRules(m);
    var ruleSwitch = seasonal.length > 1 ?
      '<div class="field"><label for="rule">规则切换</label><select id="rule" class="select" data-rule="' + m.id + '">' +
        seasonal.map(function (r, i) { return '<option value="' + i + '"' + (i === choice ? ' selected' : '') + '>' + esc(r.condition) + '</option>'; }).join('') +
      '</select></div>' : '';

    var listHtml = list.length ? list.map(function (x) {
      return '<button type="button" class="museum-item' + (x.id === m.id ? ' active' : '') + '" data-select="' + x.id + '">' +
        '<div class="mi-name">' + esc(x.name) + '</div>' +
        '<div class="mi-meta"><span>' + esc(x.province) + ' · ' + esc(x.city) + '</span>' + freeTag(x) + levelTag(x) + '</div>' +
      '</button>';
    }).join('') : '<div class="mi-empty">没有符合条件的馆。</div>';

    var year = new Date().getFullYear();
    var month = state.month;
    var daysInMonth = new Date(year, month, 0).getDate();
    var selectedDay = Math.min(Math.max(state.selectedDay || 1, 1), daysInMonth);
    var ruleConds = {};
    (m.zones || []).forEach(function (z) {
      var rules = z.rules || [];
      var monthly = rules.filter(function (r) { return r.months.length && r.months.indexOf(month) !== -1; });
      if (monthly.length) {
        monthly.forEach(function (r) { ruleConds[(z.zone ? z.zone + '：' : '') + r.condition] = 1; });
      } else {
        var seasonal2 = rules.filter(function (r) { return !r.months.length && !r.weekdays.length; });
        if (seasonal2.length) {
          var sr = seasonal2[Math.min(choice || 0, seasonal2.length - 1)];
          ruleConds[(z.zone ? z.zone + '：' : '') + sr.condition] = 1;
        }
        rules.filter(function (r) { return r.weekdays.length; }).forEach(function (r) {
          ruleConds[(z.zone ? z.zone + '：' : '') + r.condition] = 1;
        });
      }
    });
    var ruleCondText = Object.keys(ruleConds).join('；') || '—';

    var detail =
      '<div class="detail-head" data-reveal>' +
        '<div><div class="detail-title">' + esc(m.name) + '</div>' +
        '<div class="detail-sub">' + esc(m.province) + ' · ' + esc(m.city) + ' · 年报系统馆名：' + esc(m.systemName) + '</div>' +
        '<div class="tags">' + freeTag(m) + levelTag(m) + '<span class="tag">全年开放 ' + fmt(m.openDays) + ' 天</span>' +
          (m.parseStatus !== '完全解析' ? '<span class="tag unknown">' + esc(m.parseStatus) + '</span>' : '') + '</div></div>' +
      '</div>' +
      (m.parseStatus !== '完全解析' ? '<div class="sticky-note" data-reveal>解析状态：' + esc(m.parseStatus) + '。未解析的部分保留原文，日历显示「—」或「未注明」，不臆造时段。</div>' : '') +
      '<div class="detail-grid">' +
        '<section class="card cal-card" data-reveal>' +
          '<div class="card-head"><div><div class="card-title">' + year + ' 年 ' + month + ' 月 · 每周开放日历</div><div class="card-sub">按 2025 年开放规则与当前年份日历推算；点日期查看当日详情</div></div></div>' +
          monthCalendarHtml(m, year, month, choice, selectedDay) +
          '<div class="legend"><span class="legend-item"><i class="dot loose"></i>开馆</span><span class="legend-item"><i class="dot tight"></i>闭馆</span><span class="legend-item"><i class="dot mid"></i>部分馆区开放</span><span class="legend-item"><i class="dot unknown"></i>未注明/无时段</span></div>' +
          monthSummaryHtml(m, year, month, choice) +
          dayDetailHtml(m, month, selectedDay, choice) +
        '</section>' +
        '<div class="detail-side">' +
          '<section class="card" data-reveal style="--d:90"><div class="card-head"><div><div class="card-title">开放时间与闭馆日</div><div class="card-sub">原文照录；临时调整以馆方公告为准</div></div></div>' +
            '<dl class="info-list">' +
              '<dt>开放时间（Y）</dt><dd>' + esc(m.openText) + '</dd>' +
              '<dt>闭馆日（Z）</dt><dd>' + esc(m.closedText) + '</dd>' +
              '<dt>全年开放天数（AA）</dt><dd>' + fmt(m.openDays) + ' 天</dd>' +
              '<dt>是否免费（I）</dt><dd>' + (m.free ? '是（免费）' : '否（收费）') + '</dd>' +
              '<dt>质量等级（H）</dt><dd>' + esc(m.level) + '</dd>' +
              '<dt>当前月规则</dt><dd>' + esc(ruleCondText) + '</dd>' +
              '<dt>馆方错峰提示（AG）</dt><dd>' + esc(m.officialTip || '—') + '</dd>' +
            '</dl>' +
            '<p class="small muted" style="margin-top:12px">说明：开放时间与闭馆日按年报/馆方原文照录；法定节假日、临时闭馆与夜间开放以馆方最新公告为准。月历按当前年份与 2025 年开放规则推算。</p>' +
          '</section>' +
        '</div>' +
      '</div>' +
      '<section class="card" style="margin-top:18px" data-reveal><div class="card-head"><div><div class="card-title">开放时段图</div><div class="card-sub">横轴 07:00—22:00；每个馆区/规则一行</div></div></div>' +
        hoursSvg(m, month, choice) +
      '</section>' +
      '<section class="card" style="margin-top:18px" data-reveal><div class="card-head"><div><div class="card-title">原文与字段</div><div class="card-sub">字段名 + 原值，可回查</div></div></div>' +
        '<div class="table-wrap"><table class="data-table data-table--kv"><tbody>' +
          '<tr><th>开放时间（Y）</th><td>' + esc(m.openText) + '</td></tr>' +
          '<tr><th>闭馆日（Z）</th><td>' + esc(m.closedText) + '</td></tr>' +
          '<tr><th>全年开放天数（AA）</th><td>' + fmt(m.openDays) + ' 天</td></tr>' +
          '<tr><th>是否免费（I）</th><td>' + (m.free ? '是（免费）' : '否（收费）') + '</td></tr>' +
          '<tr><th>质量等级（H）</th><td>' + esc(m.level) + '</td></tr>' +
          '<tr><th>馆方错峰提示（AG）</th><td>' + esc(m.officialTip || '—') + '</td></tr>' +
          '<tr><th>备注</th><td>' + esc(m.dataNote || '—') + '</td></tr>' +
        '</tbody></table></div>' +
      '</section>';

    app.innerHTML =
      heroHtml({
        cls: 'hero--sub hero--calendar',
        fx: 'horizon',
        kicker: 'VISIT CALENDAR · 开放日历',
        title: '可参观时段',
        sub: '按馆区与季节查看每周开放日历、闭馆日与全年开放天数，区分固定闭馆、节假日例外与未注明状态。',
        art: monthDialHtml(state.month),
        extra: calStripHtml(state.month)
      }) +
      '<div class="toolbar" data-reveal>' +
        '<div class="field"><label for="province">省区</label><select id="province" class="select" data-filter="province">' +
          ['全部'].concat(PROVINCE_OPTIONS).map(function (p) { return '<option' + (p === state.province ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field grow"><label for="search">名称搜索</label><input id="search" class="input" data-filter="search" value="' + esc(state.search) + '" placeholder="输入馆名、省区、地市"></div>' +
        '<div class="field"><label for="month">月份</label><select id="month" class="select" data-month>' +
          Array.from({ length: 12 }, function (_, i) { return i + 1; }).map(function (n) { return '<option value="' + n + '"' + (n === state.month ? ' selected' : '') + '>' + n + ' 月</option>'; }).join('') +
        '</select></div>' +
        ruleSwitch +
        '<div class="spacer"></div><a class="btn btn-outline" href="#/overview">返回总览</a>' +
      '</div>' +
      '<div class="cal-layout">' +
        '<aside class="museum-list" data-reveal><div class="museum-list-head">' + TOTAL + ' 家馆</div><div class="museum-list-scroll">' + listHtml + '</div><div class="museum-list-foot"><strong>当前显示 ' + list.length + ' 家</strong><br>绿=开馆 · 红=闭馆 · 橙=部分 · 灰=未注明</div></aside>' +
        '<div class="cal-detail">' + detail + '</div>' +
      '</div>';
    enhance();
  }

  /* ---------- page: crowding ---------- */
  function crowdFiltered() {
    var p = state.crowdingProvince, l = state.crowdingLevel;
    return MUSEUMS.filter(function (m) {
      return (p === '全部' || m.province === p) && (l === '全部' || m.level === l);
    });
  }
  function crowdListHtml(ms) {
    var sorted = ms.slice().sort(function (a, b) {
      if (a.saturation === null && b.saturation === null) return a.id - b.id;
      if (a.saturation === null) return 1;
      if (b.saturation === null) return -1;
      return b.saturation - a.saturation;
    });
    var max = 2;
    var rows = sorted.map(function (m, idx) {
      var val = m.saturation;
      var width = val === null ? 0 : Math.max(2, Math.min(100, val / max * 100));
      var cls = val === null ? 'unknown' : tierClass(m.tier);
      return '<a class="crowd-row" href="#/museum/' + m.id + '">' +
        '<div class="crowd-name">' + esc(m.name) + '<span class="crowd-sub">' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.level) + '</span></div>' +
        '<div class="crowd-bar-wrap"><span class="crowd-bar ' + cls + '" style="width:' + (val === null ? 0 : width) + '%;--i:' + Math.min(idx, 16) + '"></span></div>' +
        '<div class="crowd-value">' + (val === null ? '暂不可比' : pct(val)) + '</div>' +
        '<div class="crowd-tier">' + tierTag(m.tier) + '</div>' +
      '</a>';
    }).join('');
    return '<div class="crowd-list"><div class="crowd-head"><span>博物馆（全称）</span><span>承载饱和度</span><span>数值</span><span>档位</span></div>' + rows + '</div>';
  }

  function scrollToCrowdResult() {
    var el = document.getElementById('crowd-result');
    if (!el) return;
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    el.classList.remove('flash');
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1500);
  }

  function renderCrowding() {
    var province = state.crowdingProvince;
    var level = state.crowdingLevel;
    var filtered = crowdFiltered();
    var numeric = filtered.filter(function (m) { return m.saturation !== null; }).sort(function (a, b) { return b.saturation - a.saturation; });
    var unknown = filtered.filter(function (m) { return m.saturation === null; });
    var quad = crowdQuadData(filtered);
    var cap = crowdCapData(filtered);
    var unknownPills = unknown.map(function (m) { return '<span class="pill" data-museum="' + m.id + '">' + esc(m.name) + ' · ' + esc(m.capacityLabel || '未公布') + '</span>'; }).join('');
    var map = mapBlock(filtered, {
      selectedProvince: province !== '全部' ? province : '',
      provinceFill: function (name) {
        if (province !== '全部' && name !== province) return '#0d241f';
        var ms = provinceMuseums(name).filter(function (m) { return level === '全部' || m.level === level; });
        var a = avgSat(ms);
        if (a === null) return '#15352d';
        if (a < 0.5) return '#1b5145';
        if (a < 0.9) return '#5a4524';
        return '#6a2f25';
      }
    });
    var provStrip = PROVINCE_OPTIONS.map(function (p) {
      var ms = provinceMuseums(p).filter(function (m) { return level === '全部' || m.level === level; });
      var a = avgSat(ms);
      var t = a === null ? '暂不可比' : (a < 0.5 ? '宽松' : (a < 0.9 ? '适中' : '偏挤'));
      return '<button type="button" class="province-chip' + (province === p ? ' active' : '') + '" data-province="' + p + '"><strong>' + p + '</strong><span>' + ms.length + ' 家 · ' + (a === null ? '暂不可比' : pct(a)) + ' · ' + t + '</span></button>';
    }).join('');
    var scope = (province === '全部' ? '全部省区' : province) + ' · ' + (level === '全部' ? '全部等级' : level + '馆');

    app.innerHTML =
      heroHtml({
        cls: 'hero--sub hero--crowding',
        fx: 'rings',
        kicker: 'HOW CROWDED · 年度承载压力',
        title: '同省与同类馆对比',
        sub: '承载饱和度 = 2025 年参观量 ÷（全年开放天数 × 日最大承载量）。省区与质量等级可以同时筛选，用来比较同省馆、同级馆或两者的交集；承载压力是相对指标，不是实时客流。',
        art: gaugeHtml(avgSat(filtered), numeric.length)
      }) +
      '<div class="toolbar" data-reveal>' +
        '<div class="field"><label for="cp">省区</label><select id="cp" class="select" data-crowd-province><option value="全部"' + (province === '全部' ? ' selected' : '') + '>全部</option>' +
          PROVINCE_OPTIONS.map(function (p) { return '<option' + (p === province ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label for="cl">质量等级（同类馆）</label><select id="cl" class="select" data-crowd-level><option value="全部"' + (level === '全部' ? ' selected' : '') + '>全部</option>' +
          ['一级', '二级', '三级', '未定级'].map(function (x) { return '<option' + (x === level ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>当前筛选</label><div class="pill-row" style="margin:0"><span class="pill">' + esc(scope) + ' · ' + filtered.length + ' 家</span></div></div>' +
        '<div class="spacer"></div><button class="btn btn-outline" type="button" data-crowd-reset>重置筛选</button><a class="btn btn-outline" href="#/overview">返回总览</a>' +
      '</div>' +
      '<div class="section card map-section" id="crowd-map" style="margin-top:0" data-reveal>' +
        '<div class="card-head"><div><div class="card-title">九省分级地图 · ' + filtered.length + ' 家</div><div class="card-sub">省域颜色=该省当前等级筛选下可计算馆的平均饱和度；悬停省份放大查看各馆点位，点击圆点进详情；点击省份筛选并跳到下方结果</div></div></div>' +
        map +
        '<div class="province-strip">' + provStrip + '</div>' +
      '</div>' +
      '<div class="section card" id="crowd-result" data-reveal>' +
        '<div class="card-head"><div><div class="card-title">筛选结果 · ' + esc(scope) + '（' + filtered.length + ' 家）</div><div class="card-sub">同时按省区与质量等级筛选；名称使用全称。同类馆按质量等级，完整数据未含题材类型。</div></div><button class="btn btn-outline btn-sm" type="button" data-scroll-map>回到地图 ↑</button></div>' +
        (filtered.length ? crowdListHtml(filtered) : '<div class="empty">没有符合条件的博物馆。</div>') +
      '</div>' +
      quadChartCard(quad) +
      decompChartCard(cap) +
      '<div class="section card" data-reveal>' +
        foldPanel('crowd-unknown', '暂不可比 · 不排名', unknown.length + ' 家',
          '当前筛选下原表未给出可用承载饱和度的馆；不用邻近馆均值或设计日接待量替代。名单可滚动，点馆名进入单馆详情。',
          unknown.length ? '<div class="pill-row">' + unknownPills + '</div>' : '<div class="empty">当前筛选下没有暂不可比的馆。</div>',
          'scroll-box--pills') +
        '<div class="sticky-note">承载饱和度 >1 的馆（如临汾 1.790、洛阳 1.406、陕历博 1.255）标为「限额顶满」，只说明相对该分母已满，不写「物理超载」。</div>' +
      '</div>';
    enhance();
  }

  /* ---------- page: museum ---------- */
  function renderMuseum(id) {
    var m = byId(id) || MUSEUMS[0];
    var rows = PANEL.filter(function (p) { return p.museumId === m.museumId; });
    var same = provinceMuseums(m.province).filter(function (x) { return x.id !== m.id; })
      .map(function (x) { return { m: x, km: distanceKm(m, x) }; })
      .sort(function (a, b) {
        var lv = levelOrder(a.m.level) - levelOrder(b.m.level);
        if (lv) return lv;
        var da = a.km === null ? Infinity : a.km;
        var db = b.km === null ? Infinity : b.km;
        if (da !== db) return da - db;
        return a.m.id - b.m.id;
      });
    var slipName = String(m.name);
    var slipCols = [slipName], slipVariant = '';
    if (slipName.length > 12) {
      var per3 = Math.ceil(slipName.length / 3);
      slipCols = [slipName.slice(0, per3), slipName.slice(per3, per3 * 2), slipName.slice(per3 * 2)];
      slipVariant = ' hero-slip--three';
    } else if (slipName.length > 6) {
      var half = Math.ceil(slipName.length / 2);
      slipCols = [slipName.slice(0, half), slipName.slice(half)];
      slipVariant = ' hero-slip--two';
    }
    var slipHtml = '<aside class="hero-slip' + slipVariant + '" aria-hidden="true">' +
      slipCols.map(function (c) { return '<span class="slip-col">' + esc(c) + '</span>'; }).join('') +
      '<span class="slip-seal">黄河</span></aside>';
    app.innerHTML =
      '<section class="hero hero--sub hero--museum" data-hero data-fx="river" data-river="museum">' +
        '<canvas class="hero-canvas" aria-hidden="true"></canvas>' +
        '<div class="hero-veil" aria-hidden="true"></div>' +
        '<div class="hero-grid" aria-hidden="true"></div>' +
        '<div class="hero-inner">' +
          '<div class="hero-top">' +
            '<div class="hero-copy">' +
              '<div class="hero-kicker" data-reveal="now" style="--d:80"><span class="kicker-line"></span><span>MUSEUM DOSSIER · NO.' + ('0' + m.id).slice(-2) + ' / ' + MUSEUMS.length + '</span></div>' +
              '<h1 class="hero-title" data-reveal="now" style="--d:160">' + esc(m.name) + '</h1>' +
              '<div class="detail-sub" data-reveal="now" style="--d:240">' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.systemName) + '</div>' +
              '<div class="tags" data-reveal="now" style="--d:300">' + freeTag(m) + levelTag(m) + tierTag(m.tier) + (m.parseStatus !== '完全解析' ? '<span class="tag unknown">' + esc(m.parseStatus) + '</span>' : '') + '</div>' +
            '</div>' +
            '<a class="btn btn-ghost hero-back" href="#/overview" data-reveal="now" style="--d:340"><i class="btn-ico" aria-hidden="true">←</i><span>返回总览</span></a>' +
          '</div>' +
          slipHtml +
        '</div>' +
      '</section>' +
      '<div class="kpis kpis--overlap">' +
        '<div class="kpi" data-reveal style="--d:0"><div class="kpi-index">01</div><div class="kpi-value" data-count>' + fmtWan(m.visitors2025) + '</div><div class="kpi-label">2025 年参观量</div><div class="kpi-note">精确 ' + fmt(m.visitors2025Exact) + ' 人</div></div>' +
        '<div class="kpi" data-reveal style="--d:80"><div class="kpi-index">02</div><div class="kpi-value" data-count>' + fmt(m.openDays) + '</div><div class="kpi-label">全年开放天数</div><div class="kpi-note">2025 年报</div></div>' +
        '<div class="kpi" data-reveal style="--d:160"><div class="kpi-index">03</div><div class="kpi-value"' + (m.capacityValue === null ? '' : ' data-count') + '>' + (m.capacityValue === null ? '未公布' : fmt(m.capacityValue)) + '</div><div class="kpi-label">日最大承载量</div><div class="kpi-note">' + esc(m.capacityBasis || '—') + '</div></div>' +
        '<div class="kpi" data-reveal style="--d:240"><div class="kpi-index">04</div><div class="kpi-value"' + (m.saturation === null ? '' : ' data-count') + '>' + (m.saturation === null ? '暂不可比' : pct(m.saturation)) + '</div><div class="kpi-label">承载饱和度</div><div class="kpi-note">' + esc(m.tier) + '</div></div>' +
      '</div>' +
      '<div class="museum-search-wrap" data-reveal>' +
        '<label for="museum-search-input">搜索博物馆</label>' +
        '<div class="museum-search">' +
          '<svg class="search-ico" viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M13.6 13.6 17.5 17.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>' +
          '<input id="museum-search-input" class="input" placeholder="输入馆名、省区或地市，例如：陕西历史博物馆、山东、成都" autocomplete="off">' +
          '<div id="museum-search-results" class="museum-search-results"></div>' +
        '</div>' +
      '</div>' +
      '<div class="grid grid-2 section">' +
        '<div class="card" data-reveal><div class="card-head"><div><div class="card-title">2019—2025 年参观量</div><div class="card-sub">单位：万人次；2020—2022 为疫情期，断线=未报送；历史数据不作推荐</div></div></div>' + lineSvg(rows) + '</div>' +
        '<div class="card" data-reveal style="--d:90"><div class="card-head"><div><div class="card-title">开放信息</div><div class="card-sub">原文照录；临时调整以馆方公告为准</div></div></div>' +
          '<table class="data-table data-table--kv"><tbody>' +
            '<tr><th>开放时间</th><td>' + esc(m.openText) + '</td></tr>' +
            '<tr><th>闭馆日</th><td>' + esc(m.closedText) + '</td></tr>' +
            '<tr><th>馆方提示</th><td>' + esc(m.officialTip || '—') + '</td></tr>' +
            '<tr><th>地址</th><td>' + esc(m.address) + '</td></tr>' +
          '</tbody></table>' +
        '</div>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">看什么</div><div class="card-sub">全部藏品/珍贵文物为 2023 值；陈列展览为 2025 基本陈列</div></div></div>' +
        '<div class="pill-row">' +
          '<span class="pill">全部藏品 <strong>' + fmt(m.collectionCount) + '</strong> 件/套</span>' +
          '<span class="pill">珍贵文物 <strong>' + fmt(m.preciousRelics) + '</strong> 件/套</span>' +
          '<span class="pill">基本陈列 <strong>' + fmt(m.exhibitions2025) + '</strong> 个</span>' +
        '</div>' +
        '<p style="margin-top:12px">' + esc(m.highlights || '暂无代表性馆藏记录') + '</p>' +
        '<div class="small muted">据馆方公开介绍与年报系统整理；只收被点名的器物或门类。</div>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">同省其他 ' + same.length + ' 家</div><div class="card-sub">一级馆优先；同等级按馆址直线距离由近到远；点击卡片切换</div></div></div>' +
        '<div class="same-grid">' + same.map(function (item) {
          var x = item.m, km = item.km;
          return '<a class="same-item" href="#/museum/' + x.id + '">' +
            '<div class="same-name">' + esc(x.name) + '</div>' +
            '<div class="same-meta">' + (x.free ? '免费' : '收费') + ' · ' + esc(x.level) + ' · ' + (km === null ? '距离未知' : '距本馆 ' + km.toFixed(1) + ' km') + ' · ' + fmt(x.openDays) + ' 天</div>' +
            '<div class="same-val"><strong>' + (x.saturation === null ? '暂不可比' : pct(x.saturation)) + '</strong> ' + tierTag(x.tier) + '</div>' +
          '</a>';
        }).join('') + '</div>' +
      '</div>';
    enhance();
  }

  /* ---------- page: about ---------- */
  function renderAbout() {
    var noRank = MUSEUMS.filter(function (m) { return m.saturation === null; });
    var nameDiff = MUSEUMS.filter(function (m) { return m.name !== m.systemName; });
    var parseStats = {};
    MUSEUMS.forEach(function (m) { parseStats[m.parseStatus] = (parseStats[m.parseStatus] || 0) + 1; });
    var srcSummary = {};
    SOURCES.forEach(function (s) { srcSummary[s.item] = (srcSummary[s.item] || 0) + 1; });
    var srcSummaryRows = Object.keys(srcSummary).sort(function (a, b) { return srcSummary[b] - srcSummary[a]; }).slice(0, 14);
    var museumSources = SOURCES.filter(function (s) { return s.museum === state.aboutMuseum; });
    var fields = FIELDS.filter(function (f) {
      if (!state.fieldSearch) return true;
      var q = state.fieldSearch;
      return [f.col, f.name, f.meaning, f.source, f.caliber].join(' ').indexOf(q) !== -1;
    });
    var batchText = META.batches.map(function (b) { return b.name + '（' + b.count + ' 家，截至 ' + b.cutoff + '，' + b.source + '）'; }).join('；');
    var missYears = Object.keys(META.visitorsMissingByYear).filter(function (y) { return META.visitorsMissingByYear[y] > 0; })
      .map(function (y) { return y + ' 年 ' + META.visitorsMissingByYear[y] + ' 条'; }).join('、');
    app.innerHTML =
      heroHtml({
        cls: 'hero--sub hero--about',
        fx: 'columns',
        kicker: 'DATA NOTES · 口径与来源',
        title: '数据说明',
        sub: '本页说明平台数据的来源、字段定义、统计口径、缺失与质量情况，并提供数据文件下载。',
        extra: '<div class="about-colophon" data-reveal="now" style="--d:360" aria-hidden="true">' +
          '<span>黄河流域九省区</span><i></i><span>2019—2025 年度数据</span><i></i><span>逐项来源可回查</span>' +
        '</div>'
      }) +
      '<div class="kpis kpis--overlap">' +
        '<div class="kpi" data-reveal style="--d:0"><div class="kpi-index">01</div><div class="kpi-value" data-count>' + META.museumCount + '</div><div class="kpi-label">博物馆</div><div class="kpi-note">两批数据合并</div></div>' +
        '<div class="kpi" data-reveal style="--d:80"><div class="kpi-index">02</div><div class="kpi-value" data-count>' + META.panelRows + '</div><div class="kpi-label">馆-年记录</div><div class="kpi-note">' + META.batches.map(function (b) { return b.count; }).join(' + ') + ' × 2019—2025</div></div>' +
        '<div class="kpi" data-reveal style="--d:160"><div class="kpi-index">03</div><div class="kpi-value" data-count>' + META.sourceRows + '</div><div class="kpi-label">来源条目</div><div class="kpi-note">逐单元格来源表</div></div>' +
        '<div class="kpi" data-reveal style="--d:240"><div class="kpi-index">04</div><div class="kpi-value" data-count>' + META.fieldCount + '</div><div class="kpi-label">字段说明</div><div class="kpi-note">原 45 家数据字典</div></div>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">版本与范围</div><div class="card-sub">' + esc(META.dataFile) + ' · ' + esc(META.dataCutoff) + '</div></div></div>' +
        '<p class="small">年度参观量覆盖 2019—2025 年。平台合并展示两批数据：' + esc(batchText) + '。两批时点与口径不同，统计与对比时请留意。</p>' +
        '<div class="formula">承载饱和度 = 2025 参观量（人次） ÷（全年开放天数 × 日最大承载量）</div>' +
        '<p class="small" style="margin-top:10px">三档：宽松 &lt;0.5；适中 0.5—0.9；偏挤 ≥0.9；原表未给出可用饱和度=暂不可比。当前分布：宽松 ' + META.tiers['宽松'] + ' / 适中 ' + META.tiers['适中'] + ' / 偏挤 ' + META.tiers['偏挤'] + ' / 暂不可比 ' + META.tiers['未公示'] + '。</p>' +
        '<p class="small">新增 104 家中，57 家有日最大承载量数值，其中 43 家原表给出饱和度；其余 47 家无承载量数值，14 家有数值但原表未给出饱和度（可用性为 B 或 C）。平台只展示原表给出的饱和度，不为空值补算或排名。</p>' +
        '<p class="small">开放日历解析状态：完全解析 ' + (parseStats['完全解析'] || 0) + ' / 部分解析 ' + (parseStats['部分解析'] || 0) + ' / 未解析 ' + (parseStats['未解析'] || 0) + '。新增馆只把原文中明确的单一固定周规则写入日历；分季节、分时段和特殊日期保留原文。</p>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">来源表 · ' + META.sourceRows + ' 条</div><div class="card-sub">按博物馆筛选；每条记来源 URL、访问日期、采集方式、覆盖、单位、口径（新增批原表未附版权列）</div></div><select class="select" data-about-museum aria-label="按博物馆筛选来源">' +
        MUSEUMS.map(function (m) { return '<option' + (m.name === state.aboutMuseum ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></div>' +
        '<details class="fold" open><summary>当前馆来源 · ' + museumSources.length + ' 条（点击展开/收起）</summary>' +
        '<div class="table-wrap" style="max-height:420px;overflow:auto"><table class="data-table"><thead><tr><th>数据项</th><th>值</th><th>单位</th><th>口径</th><th>访问日期</th><th>URL</th></tr></thead><tbody>' +
        museumSources.map(function (s) {
          return '<tr><td>' + esc(s.item) + '</td><td>' + esc(s.value) + '</td><td>' + esc(s.unit) + '</td><td>' + esc(s.caliber) + '</td><td>' + esc(s.accessDate) + '</td><td>' + (s.url && s.url.indexOf('http') === 0 ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.url.length > 56 ? s.url.slice(0, 56) + '…' : s.url) + '</a>' : esc(s.url || '—')) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '</details>' +
      '</div>' +
      '<div class="grid grid-2 section">' +
        '<div class="card" data-reveal><div class="card-head"><div><div class="card-title">来源类型汇总</div><div class="card-sub">按数据项计数</div></div></div>' +
          '<table class="data-table data-table--kv"><thead><tr><th>数据项</th><th class="num">条数</th></tr></thead><tbody>' +
          srcSummaryRows.map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="num">' + srcSummary[k] + '</td></tr>'; }).join('') +
          '</tbody></table></div>' +
        '<div class="card" data-reveal style="--d:90"><div class="card-head"><div><div class="card-title">缺失与断点</div><div class="card-sub">空值不补 0、不推断</div></div></div>' +
          '<ul class="note-list">' +
            '<li>参观量空值：' + esc(missYears) + '；折线断线，不补 0。</li>' +
            '<li>珍贵文物 2023 有 ' + META.preciousMissingCount + ' 家为空；空不是 0。</li>' +
            '<li>承载量：数值 ' + META.capacity.numeric + ' 家、文字 ' + META.capacity.text + ' 家、空白 ' + META.capacity.empty + ' 家；有可比较饱和度 ' + META.rankableCount + ' 家，' + META.notRankableCount + ' 家暂不可比、不参与排名。</li>' +
            '<li>馆名差异 ' + META.nameDiffCount + ' 家；详情页保留标准名与年报系统馆名。</li>' +
            '<li>两批数据的参观量、承载量与开放信息时点不同；承载量日期从 2020 到 2026 不等，饱和度只作量级参考。</li>' +
          '</ul></div>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">字段字典 · ' + FIELDS.length + ' 条</div><div class="card-sub">沿用原 45 家表的数据字典；字段名与新增表一致，列标以原表为准</div></div><input class="input" data-field-search value="' + esc(state.fieldSearch) + '" placeholder="搜索字段名 / 含义 / 来源" aria-label="搜索字段" style="width:100%;max-width:340px"></div>' +
        '<div class="table-wrap" style="max-height:460px"><table class="data-table"><thead><tr><th>列</th><th>字段</th><th>含义</th><th>类型/单位</th><th>缺失与异常</th><th>来源</th><th>口径</th></tr></thead><tbody>' +
        fields.map(function (f) {
          return '<tr><td>' + esc(f.col) + '</td><td>' + esc(f.name) + '</td><td>' + esc(f.meaning) + '</td><td>' + esc(f.type) + ' · ' + esc(f.unit) + '</td><td>' + esc(f.missing) + '</td><td>' + esc(f.source) + '</td><td>' + esc(f.caliber) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">' + noRank.length + ' 家暂不可比 / ' + nameDiff.length + ' 家馆名差异</div><div class="card-sub">完整名单；两块均可折叠、可滚动，点馆名进入单馆详情</div></div></div>' +
        '<div class="fold-grid">' +
          foldPanel('about-norank', '无可比较饱和度', noRank.length + ' 家',
            '原表未给出可用承载饱和度的馆；点馆名进入详情。',
            '<div class="pill-row">' + noRank.map(function (m) { return '<span class="pill" data-museum="' + m.id + '">' + esc(m.name) + ' · ' + esc(m.capacityLabel || '空值') + '</span>'; }).join('') + '</div>',
            'scroll-box--tall') +
          (nameDiff.length ? foldPanel('about-namediff', '馆名差异', nameDiff.length + ' 家',
            '标准名与年报系统馆名对照；年报系统名可含登记全称。',
            '<table class="data-table"><thead><tr><th>标准名</th><th>年报系统名</th></tr></thead><tbody>' +
            nameDiff.map(function (m) { return '<tr><td>' + esc(m.name) + '</td><td>' + esc(m.systemName) + '</td></tr>'; }).join('') + '</tbody></table>',
            'scroll-box--tall') : '') +
        '</div>' +
      '</div>' +
      '<div class="section card" data-reveal><div class="card-head"><div><div class="card-title">下载与复现</div><div class="card-sub">平台数字与 data/*.json 一致</div></div></div>' +
        '<div class="pill-row">' +
          '<a class="pill" href="data/museums.json" download>museums.json</a>' +
          '<a class="pill" href="data/panel.json" download>panel.json</a>' +
          '<a class="pill" href="data/sources.json" download>sources.json</a>' +
          '<a class="pill" href="data/field_dictionary.json" download>field_dictionary.json</a>' +
          '<a class="pill" href="data/meta.json" download>meta.json</a>' +
        '</div>' +
        '<p class="small">源文件：原 45 家数据（data/base45 基线）与《黄河流域104家博物馆数据（原始数据集，104家馆核查表，数据字典，来源表）》（只读副本 source/museums104.xlsx）。构建脚本：tools/build_data.py、tools/parse_open_rules.py；校验脚本：tools/validate_data.py。平台离线可开，无 CDN、无框架。</p>' +
      '</div>';
    enhance();
  }

  function setNav(page) {
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === page);
    });
  }

  function paintRoute(raw) {
    var parts = raw.split('/');
    var page = parts[0];
    if (page === 'calendar') { setNav('calendar'); if (parts[1]) state.selectedId = Number(parts[1]); renderCalendar(); }
    else if (page === 'crowding') {
      setNav('crowding');
      if (parts[1] === 'peer') { /* 兼容旧链接 */ }
      else if (parts[1] && PROVINCES.indexOf(decodeURIComponent(parts[1])) !== -1) state.crowdingProvince = decodeURIComponent(parts[1]);
      if (parts[2]) state.crowdingLevel = decodeURIComponent(parts[2]);
      renderCrowding();
    }
    else if (page === 'museum') { setNav('museum'); renderMuseum(parts[1] || 1); }
    else if (page === 'about') { setNav('about'); renderAbout(); }
    else { setNav('overview'); renderOverview(); }
  }

  var activeVT = null;

  function jumpTop() {
    var root = document.documentElement;
    root.classList.add('no-smooth');
    try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }
    catch (e) { window.scrollTo(0, 0); }
    requestAnimationFrame(function () { root.classList.remove('no-smooth'); });
  }

  function route() {
    cleanupFX();
    var raw = location.hash.replace(/^#\/?/, '') || 'overview';
    function paint() { paintRoute(raw); jumpTop(); }
    if (HAS_VT && !prefersReduced && !firstPaint) {
      enterQueue = 'instant';
      try {
        if (activeVT) { try { activeVT.skipTransition(); } catch (err) {} activeVT = null; }
        var vt = document.startViewTransition(paint);
        activeVT = vt;
        var clear = function () { if (activeVT === vt) activeVT = null; };
        if (vt.finished && vt.finished.then) vt.finished.then(clear, clear);
        if (vt.ready && vt.ready.then) vt.ready.then(null, function () {});
        if (vt.updateCallbackDone && vt.updateCallbackDone.then) vt.updateCallbackDone.then(null, function () {});
        firstPaint = false;
        return;
      } catch (e) { activeVT = null; /* 降级为普通切换 */ }
    }
    firstPaint = false;
    enterQueue = 'anim';
    paint();
  }

  document.addEventListener('click', function (e) {
    var skip = e.target.closest('.skip-link');
    if (skip) {
      e.preventDefault();
      app.setAttribute('tabindex', '-1');
      app.focus({ preventScroll: true });
      app.scrollIntoView();
      return;
    }
    var toTop = e.target.closest('[data-to-top]');
    if (toTop) {
      window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
      return;
    }
    var t = e.target.closest('[data-museum]');
    if (t) {
      var mid = t.getAttribute('data-museum');
      if (mid) { location.hash = '#/museum/' + mid; return; }
    }
    var sel = e.target.closest('[data-select]');
    if (sel) {
      state.selectedId = Number(sel.getAttribute('data-select'));
      renderCalendar();
      return;
    }
    var dayBtn = e.target.closest('[data-day]');
    if (dayBtn) {
      state.selectedDay = Number(dayBtn.getAttribute('data-day'));
      renderCalendar();
      return;
    }
    var dialBtn = e.target.closest('[data-dial-month]');
    if (dialBtn) {
      var dm = Number(dialBtn.getAttribute('data-dial-month'));
      if (dm >= 1 && dm <= 12 && dm !== state.month) {
        state.month = dm;
        var nowD = new Date();
        state.selectedDay = (dm === nowD.getMonth() + 1) ? nowD.getDate() : 1;
        renderCalendar();
      }
      return;
    }
    var prov = e.target.closest('[data-province]');
    if (prov) {
      var p = prov.getAttribute('data-province');
      if (p) {
        state.crowdingProvince = p;
        try { history.replaceState(null, '', '#/crowding'); } catch (err) { location.hash = '#/crowding'; }
        setNav('crowding');
        renderCrowding();
        setTimeout(scrollToCrowdResult, 40);
        return;
      }
    }
    var scrollMap = e.target.closest('[data-scroll-map]');
    if (scrollMap) {
      var mapEl = document.getElementById('crowd-map');
      if (mapEl) mapEl.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    var mode = e.target.closest('[data-mode]');
    if (mode) {
      state.crowdingMode = mode.getAttribute('data-mode');
      renderCrowding();
      return;
    }
    var todayBtn = e.target.closest('[data-today-toggle]');
    if (todayBtn) {
      state.todayExpanded = !state.todayExpanded;
      renderOverview();
      return;
    }
    var crowdReset = e.target.closest('[data-crowd-reset]');
    if (crowdReset) {
      state.crowdingProvince = '全部';
      state.crowdingLevel = '全部';
      renderCrowding();
      return;
    }
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches('[data-filter="province"]')) { state.province = el.value; renderCalendar(); return; }
    if (el.matches('[data-month]')) {
      state.month = Number(el.value);
      var now = new Date();
      state.selectedDay = (state.month === now.getMonth() + 1) ? now.getDate() : 1;
      renderCalendar();
      return;
    }
    if (el.matches('[data-rule]')) {
      state.ruleChoice[Number(el.getAttribute('data-rule'))] = Number(el.value);
      renderCalendar();
      return;
    }
    if (el.matches('[data-crowd-province]')) { state.crowdingProvince = el.value; renderCrowding(); return; }
    if (el.matches('[data-crowd-level]')) { state.crowdingLevel = el.value; renderCrowding(); return; }
    if (el.matches('[data-about-museum]')) { state.aboutMuseum = el.value; renderAbout(); return; }
  });

  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el.id === 'museum-search-input') {
      var q = el.value.trim();
      var box = document.getElementById('museum-search-results');
      if (!box) return;
      if (!q) { box.innerHTML = ''; box.classList.remove('open'); return; }
      var res = MUSEUMS.filter(function (m) {
        return [m.name, m.systemName, m.province, m.city].join(' ').indexOf(q) !== -1;
      }).slice(0, 8);
      box.innerHTML = res.length ? res.map(function (m) {
        return '<a class="search-result" href="#/museum/' + m.id + '"><strong>' + esc(m.name) + '</strong><span>' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.level) + '</span></a>';
      }).join('') : '<div class="empty">没有匹配的博物馆</div>';
      box.classList.add('open');
      return;
    }
    if (el.matches('[data-filter="search"]')) {
      var v = el.value;
      state.search = v;
      renderCalendar();
      var input = document.querySelector('[data-filter="search"]');
      if (input) { input.focus(); input.setSelectionRange(v.length, v.length); }
      return;
    }
    if (el.matches('[data-field-search]')) {
      state.fieldSearch = el.value;
      renderAbout();
      var fi = document.querySelector('[data-field-search]');
      if (fi) { fi.focus(); fi.setSelectionRange(el.value.length, el.value.length); }
      return;
    }
  });

  /* 折叠面板展开状态（toggle 不冒泡，用捕获阶段记录，重渲染后保持） */
  document.addEventListener('toggle', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('details.fold-panel[data-fold]')) {
      state.folds[el.getAttribute('data-fold')] = el.open;
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.id === 'museum-search-input' && e.key === 'Enter') {
      var first = document.querySelector('#museum-search-results .search-result');
      if (first) { e.preventDefault(); location.hash = first.getAttribute('href'); }
    }
    if (e.key === 'Escape' && MAP_CTRL) { MAP_CTRL.reset(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest) {
      var cpt = e.target.closest('.pt');
      if (cpt) {
        e.preventDefault();
        var cid = cpt.getAttribute('data-museum');
        if (cid) location.hash = '#/museum/' + cid;
        return;
      }
      var mp = e.target.closest('.mp');
      if (mp && mp.getAttribute('tabindex') === '0') {
        e.preventDefault();
        var mid = mp.getAttribute('data-museum');
        if (mid) location.hash = '#/museum/' + mid;
        return;
      }
      var prov = e.target.closest('.map-svg .province');
      if (prov && MAP_CTRL) { e.preventDefault(); MAP_CTRL.zoom(prov.getAttribute('data-province')); return; }
    }
  });

  /* 顶部阅读进度 + 顶栏投影 + 滚动条宽度补偿（经典滚动条下全幅区块与内容对齐） */
  var topbarEl = document.getElementById('topbar');
  var barEl = document.getElementById('scrollBar');
  var scrollTick = false;
  function syncScrollbar() {
    var sbw = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    document.documentElement.style.setProperty('--sbw', sbw + 'px');
  }
  function onScroll() {
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(function () {
      scrollTick = false;
      var doc = document.documentElement;
      var y = window.scrollY || window.pageYOffset || doc.scrollTop || 0;
      var max = (doc.scrollHeight - window.innerHeight) || 1;
      var p = Math.max(0, Math.min(1, y / max));
      if (barEl) barEl.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      if (topbarEl) topbarEl.classList.toggle('scrolled', y > 10);
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () { syncScrollbar(); onScroll(); });
  syncScrollbar();
  onScroll();

  window.addEventListener('hashchange', route);
  route();
})();
