/* 黄河流域博物馆参观参考平台 · 原生 JS / SVG，无框架、无构建、无外部依赖 */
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
  var WEEK = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  var TIERS = ['宽松', '适中', '偏挤', '未公示'];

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
    fieldSearch: ''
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
  function tierTag(t) { return '<span class="tag ' + tierClass(t) + '">' + esc(t) + '</span>'; }
  function freeTag(m) { return '<span class="tag ' + (m.free ? 'free' : 'paid') + '">' + (m.free ? '免费' : '收费') + '</span>'; }
  function levelTag(m) { return '<span class="tag level">' + esc(m.level) + '</span>'; }
  function shortName(n) { return (n.replace(/博物馆|博物院/g, '').slice(0, 6)) || n; }
  function normProvince(n) { return String(n || '').replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|省|市)$/, ''); }
  var LABEL_OFFSET = { '陕西': [-18, -18], '山西': [12, -6], '河南': [12, 16], '甘肃': [-18, -8], '宁夏': [-10, -14], '内蒙古': [0, -4] };
  function heroArtSvg() {
    return '<svg viewBox="0 0 320 220" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g fill="none" stroke="#b4863f" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="262" cy="42" r="18" opacity=".55"/>' +
        '<path d="M40 92 L160 40 L280 92" opacity=".7"/>' +
        '<path d="M56 92 H264" opacity=".7"/>' +
        '<path d="M72 92 V166 M102 92 V166 M132 92 V166 M162 92 V166 M192 92 V166 M222 92 V166 M252 92 V166" opacity=".55"/>' +
        '<path d="M56 166 H264" opacity=".7"/>' +
        '<path d="M44 180 H276" opacity=".55"/>' +
        '<path d="M18 198 C70 178 110 214 160 196 S250 180 302 198" opacity=".7"/>' +
        '<path d="M18 210 C70 190 110 226 160 208 S250 192 302 210" opacity=".35"/>' +
      '</g>' +
    '</svg>';
  }
  function provinceMuseums(p) { return MUSEUMS.filter(function (m) { return m.province === p; }); }
  function avgSat(ms) {
    var a = ms.map(function (m) { return m.saturation; }).filter(function (v) { return v !== null; });
    return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null;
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
  function calendarHtml(m, month, choice) {
    var zones = (m.zones && m.zones.length) ? m.zones : [{ zone: '', rules: [] }];
    var multi = zones.length > 1;
    var notes = {};
    var h = '<table class="cal-table"><thead><tr>';
    if (multi) h += '<th>馆区</th>';
    WEEK.forEach(function (d) { h += '<th>' + d + '</th>'; });
    h += '</tr></thead><tbody>';
    zones.forEach(function (z) {
      h += '<tr>';
      if (multi) h += '<td class="zone-cell">' + esc(z.zone || '本馆') + '</td>';
      for (var wd = 1; wd <= 7; wd++) {
        var rule = chooseRule(z, month, wd, choice);
        var cls = 'unknown', body = '—';
        if (rule) {
          if ((rule.closedWeekdays || []).indexOf(wd) !== -1) {
            cls = 'closed'; body = '闭馆';
            if ((rule.notes || []).some(function (n) { return n.indexOf('节假日') !== -1; })) body = '闭馆（节假日除外）';
          } else if ((rule.segments || []).length) {
            cls = 'open'; body = ruleSegments(rule).join('<br>');
          }
          (rule.notes || []).forEach(function (n) { notes[n] = 1; });
        }
        h += '<td class="cal-cell ' + cls + '"><span class="cal-time">' + body + '</span></td>';
      }
      h += '</tr>';
    });
    h += '</tbody></table>';
    var nk = Object.keys(notes);
    if (nk.length) h += '<div class="small muted" style="margin-top:6px">规则备注：' + esc(nk.join('；')) + '</div>';
    return h;
  }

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
      h += '<button type="button" class="month-cell ' + cls + '" data-day="' + d + '" title="' + esc(title) + '">' +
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
    var W = 760, rowH = 34, padL = 160, padR = 16, padT = 22, padB = 30;
    var H = padT + padB + uniq.length * rowH;
    var start = 7 * 60, end = 22 * 60;
    function x(t) {
      var p = t.split(':');
      return padL + (Number(p[0]) * 60 + Number(p[1]) - start) / (end - start) * (W - padL - padR);
    }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="开放时段图">';
    for (var hr = 7; hr <= 22; hr += 2) {
      var px = x((hr < 10 ? '0' : '') + hr + ':00');
      s += '<line class="grid-line" x1="' + px + '" y1="' + (padT - 6) + '" x2="' + px + '" y2="' + (H - padB + 4) + '"/>';
      s += '<text x="' + px + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="#5f6f68">' + hr + ':00</text>';
    }
    uniq.forEach(function (row, i) {
      var y = padT + i * rowH;
      var label = (row.z.zone ? row.z.zone + ' · ' : '') + row.r.condition;
      s += '<text x="' + (padL - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="11" fill="#5f6f68">' + esc(label) + '</text>';
      (row.r.segments || []).forEach(function (seg) {
        var x1 = x(seg[0]), x2 = x(seg[1]);
        s += '<rect x="' + x1 + '" y="' + y + '" width="' + Math.max(2, x2 - x1) + '" height="20" fill="#3f7d5c" opacity=".9" rx="1"><title>' + esc(label) + ' ' + seg[0] + '–' + seg[1] + '</title></rect>';
        s += '<text x="' + (x1 + 3) + '" y="' + (y + 14) + '" font-size="9" fill="#fff">' + seg[0] + '–' + seg[1] + '</text>';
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

  function mapSvg(museums, opts) {
    opts = opts || {};
    if (!GEO || !GEO.features) return '<div class="empty">地图数据未加载</div>';
    var W = 900, H = 520, pad = 18, coords = [];
    GEO.features.forEach(function (f) {
      var g = f.geometry;
      var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      polys.forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(function (p) { coords.push(p); }); }); });
    });
    var lons = coords.map(function (p) { return p[0]; });
    var lats = coords.map(function (p) { return p[1]; });
    var minLon = Math.min.apply(null, lons), maxLon = Math.max.apply(null, lons);
    var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
    function px(lon) { return pad + (lon - minLon) / (maxLon - minLon) * (W - 2 * pad); }
    function py(lat) { return pad + (maxLat - lat) / (maxLat - minLat) * (H - 2 * pad); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg map-svg" role="img" aria-label="九省地图">';
    var labels = [];
    GEO.features.forEach(function (f) {
      var p = f.properties || {};
      var name = p.name || '';
      var short = normProvince(name);
      var fill = opts.provinceFill ? opts.provinceFill(short) : '#e6e0cf';
      var selCls = (opts.selectedProvince && short === opts.selectedProvince) ? ' selected-province' : '';
      s += '<path class="province' + selCls + '" d="' + featurePath(f, px, py) + '" fill="' + fill + '" data-province="' + esc(short) + '"><title>' + esc(name) + '</title></path>';
      var c = p.centroid || p.center;
      if (c) {
        var off = LABEL_OFFSET[short] || [0, 0];
        labels.push('<text class="province-label" x="' + (px(c[0]) + off[0]).toFixed(1) + '" y="' + (py(c[1]) + off[1]).toFixed(1) + '" text-anchor="middle">' + esc(name) + '</text>');
      }
    });
    museums.forEach(function (m) {
      if (m.lon === null || m.lat === null) return;
      var x = px(m.lon), y = py(m.lat);
      var r = 4 + Math.min(10, Math.sqrt((m.visitors2025 || 0) / 40));
      var color = m.tier === '宽松' ? '#3f7d5c' : m.tier === '适中' ? '#c8922e' : m.tier === '偏挤' ? '#b84b36' : '#9aa39b';
      s += '<circle class="point" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + color + '" data-museum="' + m.id + '"><title>' +
        esc(m.name) + ' · ' + esc(m.province) + ' · ' + fmtWan(m.visitors2025) + ' · ' + esc(m.tier) + '</title></circle>';
    });
    s += labels.join('');
    s += '</svg>';
    return s;
  }

  /* ---------- bars ---------- */
  function barVertical(items, opts) {
    opts = opts || {};
    var W = 760, H = 280, padL = 46, padR = 16, padT = 22, padB = 56;
    var max = Math.max.apply(null, items.map(function (d) { return d.value || 0; }).concat([1])) * 1.15;
    var bw = (W - padL - padR) / items.length * 0.58;
    function x(i) { return padL + (i + 0.5) * (W - padL - padR) / items.length; }
    function y(v) { return H - padB - (v / max) * (H - padT - padB); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="' + esc(opts.aria || '柱状图') + '">';
    for (var i = 0; i <= 4; i++) {
      var v = max * i / 4, yy = y(v);
      s += '<line class="grid-line" x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy + '"/>';
      s += '<text x="' + (padL - 6) + '" y="' + (yy + 4) + '" text-anchor="end" font-size="9" fill="#5f6f68">' + v.toFixed(2) + '</text>';
    }
    items.forEach(function (d, i) {
      var val = d.value, h = val === null ? 6 : Math.max(2, (val / max) * (H - padT - padB));
      var yy = H - padB - h;
      var cls = val === null ? 'unknown' : (d.cls || tierClass(d.tier));
      s += '<rect class="bar ' + cls + '" x="' + (x(i) - bw / 2) + '" y="' + yy + '" width="' + bw + '" height="' + h + '"' +
        (d.id ? ' data-museum="' + d.id + '"' : '') + '><title>' + esc(d.label) + ' · ' + (val === null ? '未公示' : pct(val)) + '</title></rect>';
      s += '<text class="bar-value" x="' + x(i) + '" y="' + (yy - 5) + '" text-anchor="middle">' + (val === null ? '未公示' : pct(val)) + '</text>';
      var label = d.short || d.label;
      if (label.length <= 6) {
        s += '<text class="bar-label" x="' + x(i) + '" y="' + (H - padB + 20) + '" text-anchor="middle">' + esc(label) + '</text>';
      } else {
        var mid = Math.ceil(label.length / 2);
        s += '<text class="bar-label" x="' + x(i) + '" y="' + (H - padB + 16) + '" text-anchor="middle">' + esc(label.slice(0, mid)) + '</text>';
        s += '<text class="bar-label" x="' + x(i) + '" y="' + (H - padB + 29) + '" text-anchor="middle">' + esc(label.slice(mid)) + '</text>';
      }
    });
    s += '</svg>';
    return s;
  }

  function barHorizontal(items, opts) {
    opts = opts || {};
    var W = 760, rowH = 24, padL = 216, padR = 62, padT = 10, padB = 22;
    var H = padT + padB + items.length * rowH;
    var max = Math.max.apply(null, items.map(function (d) { return d.value || 0; }).concat([1])) * 1.05;
    function x(v) { return padL + (v / max) * (W - padL - padR); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="' + esc(opts.aria || '排名图') + '">';
    items.forEach(function (d, i) {
      var y = padT + i * rowH;
      var cls = d.value === null ? 'unknown' : tierClass(d.tier);
      s += '<text x="' + (padL - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="11" fill="#1e2a28">' + esc(d.label) + '</text>';
      if (d.value === null) {
        s += '<rect class="bar unknown" x="' + padL + '" y="' + (y + 3) + '" width="24" height="14"><title>' + esc(d.label) + ' · 未公示</title></rect>';
      } else {
        s += '<rect class="bar ' + cls + '" x="' + padL + '" y="' + (y + 3) + '" width="' + Math.max(2, x(d.value) - padL) + '" height="14"' +
          (d.id ? ' data-museum="' + d.id + '"' : '') + '><title>' + esc(d.label) + ' · ' + pct(d.value) + '</title></rect>';
      }
      s += '<text x="' + (W - padR) + '" y="' + (y + 15) + '" text-anchor="end" font-size="10" fill="#5f6f68">' + (d.value === null ? '未公示' : pct(d.value)) + '</text>';
    });
    s += '</svg>';
    return s;
  }

  /* ---------- line ---------- */
  function lineSvg(rows) {
    var W = 760, H = 260, padL = 48, padR = 16, padT = 20, padB = 36;
    var years = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
    var vals = years.map(function (yr) {
      var r = rows.find(function (x) { return x.year === yr; });
      return r ? r.visitorsWan : null;
    });
    var max = Math.max.apply(null, vals.filter(function (v) { return v !== null; }).concat([1])) * 1.15;
    function x(i) { return padL + i * (W - padL - padR) / (years.length - 1); }
    function y(v) { return H - padB - (v / max) * (H - padT - padB); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="2019—2025 年参观量折线">';
    s += '<rect class="band" x="' + x(1) + '" y="' + padT + '" width="' + (x(3) - x(1)) + '" height="' + (H - padT - padB) + '"><title>2020—2022 疫情期</title></rect>';
    for (var i = 0; i <= 3; i++) {
      var v = max * i / 3, yy = y(v);
      s += '<line class="grid-line" x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy + '"/>';
      s += '<text x="' + (padL - 6) + '" y="' + (yy + 4) + '" text-anchor="end" font-size="9" fill="#5f6f68">' + v.toFixed(0) + '</text>';
    }
    var path = [], started = false;
    vals.forEach(function (v, i) {
      if (v === null) {
        if (path.length > 1) s += '<path class="line-path" d="' + path.join(' ') + '"/>';
        path = []; started = false; return;
      }
      path.push((started ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1));
      started = true;
    });
    if (path.length > 1) s += '<path class="line-path" d="' + path.join(' ') + '"/>';
    vals.forEach(function (v, i) {
      if (v === null) return;
      s += '<circle class="line-dot" cx="' + x(i) + '" cy="' + y(v) + '" r="3"><title>' + years[i] + ' · ' + fmtWan(v) + '</title></circle>';
      s += '<text x="' + x(i) + '" y="' + (y(v) - 8) + '" text-anchor="middle" font-size="9" fill="#1e2a28">' + v.toFixed(1) + '</text>';
    });
    years.forEach(function (yr, i) { s += '<text x="' + x(i) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="10" fill="#5f6f68">' + yr + '</text>'; });
    s += '</svg>';
    return s;
  }

  /* ---------- page: overview ---------- */
  function todayOpen() {
    return MUSEUMS.filter(function (m) {
      return openTodayInfo(m).open;
    }).sort(function (a, b) { return (b.visitors2025 || 0) - (a.visitors2025 || 0); });
  }

  function renderOverview() {
    var kpi = [
      ['45', '重点博物馆', '9 省各 5 家'],
      ['9', '黄河流域省区', '青海—山东'],
      ['32', '有可计算承载量', '32 / 45'],
      ['37', '免费开放', '收费 8 家']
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
      { n: '02', title: '拥挤度对比', desc: '以 2025 年参观量、开放天数与日最大承载量计算承载饱和度，支持同省与同类馆对比，并单列未公示馆。', href: '#/crowding', cta: '比较承载压力', art: featureArt.river },
      { n: '03', title: '单馆详情', desc: '汇总单馆开放信息、承载量、2019—2025 年参观量、馆藏规模与代表性馆藏，附年报与来源。', href: '#/museum/1', cta: '查看单馆详情', art: featureArt.museum },
      { n: '04', title: '数据说明', desc: '列明 45 家馆的数据来源、字段口径、缺失与断点，提供字段字典、质量标志与可下载数据。', href: '#/about', cta: '阅读数据说明', art: featureArt.book }
    ];
    var provItems = PROVINCES.map(function (p) {
      return { label: p, value: provinceMuseums(p).reduce(function (s, m) { return s + (m.visitors2025 || 0); }, 0), tier: '', id: '', cls: 'province' };
    });
    var provStrip = PROVINCES.map(function (p) {
      var ms = provinceMuseums(p);
      var a = avgSat(ms);
      var t = a === null ? '未公示' : (a < 0.5 ? '宽松' : (a < 0.9 ? '适中' : '偏挤'));
      return '<div class="province-chip"><strong>' + p + '</strong><span>' + ms.length + ' 家 · ' + (a === null ? '未公示' : pct(a)) + ' · ' + t + '</span></div>';
    }).join('');
    var todayHtml = showToday.length ? showToday.map(function (m) {
      var info = openTodayInfo(m);
      return '<a class="today-item" href="#/museum/' + m.id + '">' +
        '<div class="today-main"><div class="today-name">' + esc(m.name) + '</div>' +
        '<div class="today-meta">' + esc(m.province) + ' · ' + esc(m.city) + ' ' + freeTag(m) + levelTag(m) + tierTag(m.tier) + '</div></div>' +
        '<div class="today-time">' + esc(formatOpenZones(info)) + '</div>' +
      '</a>';
    }).join('') : '<div class="empty">按当前规则没有可确认开馆的馆，请查看开放日历或馆方公告。</div>';
    var todayMore = today.length > 4 ? '<div class="today-actions"><button class="btn ghost" data-today-toggle>' +
      (state.todayExpanded ? '收起列表 ▴' : '展开全部（' + today.length + ' 家） ▾') + '</button></div>' : '';

    app.innerHTML =
      '<section class="hero">' +
        '<div class="hero-kicker">公众参观决策支持 · 45 家馆 · 9 省 · 2019—2025</div>' +
        '<h1 class="hero-title">黄河流域博物馆参观参考平台</h1>' +
        '<p class="hero-sub">本平台面向公众参观决策，整合黄河流域九省区 45 家重点博物馆的年度参观量、开放时间、闭馆日、日最大承载量、门票政策与代表性馆藏信息，提供省域分布、开放日历、承载压力对比与单馆详情查询，辅助用户在出行前完成相对拥挤程度、可参观时段与门票信息的比较。</p>' +
        '<p class="hero-note">平台以年度数据为基础，不提供实时客流或分时预约预测；承载压力为相对指标，具体开放安排以馆方公告为准。</p>' +
        '<div class="hero-actions">' +
          '<a class="btn" href="#/calendar">查看开放日历</a>' +
          '<a class="btn ghost" href="#/crowding">比较承载压力</a>' +
          '<a class="btn ghost" href="#/about">阅读数据说明</a>' +
        '</div>' +
        '<div class="hero-art" aria-hidden="true">' + heroArtSvg() + '</div>' +
      '</section>' +
      '<div class="kpis">' + kpi.map(function (k) {
        return '<div class="kpi"><div class="kpi-value">' + k[0] + '</div><div class="kpi-label">' + k[1] + '</div><div class="kpi-note">' + k[2] + '</div></div>';
      }).join('') + '</div>' +
      '<div class="section"><div class="section-title-row"><h2>平台功能</h2><span class="muted">从四个入口进入分析视图</span></div>' +
        '<div class="feature-grid">' + features.map(function (f) {
          return '<a class="feature-card" href="' + f.href + '"><div class="feature-num">' + f.n + '</div><h3>' + f.title + '</h3><p>' + f.desc + '</p><div class="cta">' + f.cta + ' →</div><div class="feature-art" aria-hidden="true">' + f.art + '</div></a>';
        }).join('') + '</div></div>' +
      '<div class="section card map-section">' +
        '<div class="card-head"><div><div class="card-title">省域分布 · 45 家重点博物馆</div><div class="card-sub">点位颜色表示承载档位，点位大小表示 2025 年参观量；点击省份进入同省对比，点击馆进入详情</div></div></div>' +
        '<div class="map-wrap map-large">' + mapSvg(MUSEUMS, {}) + '</div>' +
        '<div class="legend"><span class="legend-item"><i class="dot loose"></i>宽松</span><span class="legend-item"><i class="dot mid"></i>适中</span><span class="legend-item"><i class="dot tight"></i>偏挤</span><span class="legend-item"><i class="dot unknown"></i>未公示</span><span class="legend-item">点位越大 = 2025 参观量越大</span></div>' +
        '<div class="province-strip">' + provStrip + '</div>' +
      '</div>' +
      '<div class="section card">' +
        '<div class="card-head"><div><div class="card-title">今日可参观博物馆</div><div class="card-sub">按馆方 2025 年开放规则与当前日期推算；法定节假日、临时闭馆以馆方公告为准</div></div><a class="btn ghost small" href="#/calendar">全部日历</a></div>' +
        '<div class="today-grid">' + todayHtml + '</div>' + todayMore +
      '</div>' +
      '<div class="section card">' +
        '<div class="card-head"><div><div class="card-title">九省 2025 年参观量合计</div><div class="card-sub">单位：万人次；点条形进入该省同省对比</div></div></div>' +
        barVertical(provItems, { aria: '九省2025参观量合计' }) +
      '</div>';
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
      return '<div class="museum-item' + (x.id === m.id ? ' active' : '') + '" data-select="' + x.id + '">' +
        '<div class="mi-name">' + esc(x.name) + '</div>' +
        '<div class="mi-meta"><span>' + esc(x.province) + ' · ' + esc(x.city) + '</span>' + freeTag(x) + levelTag(x) + '</div>' +
      '</div>';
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
        var seasonal = rules.filter(function (r) { return !r.months.length && !r.weekdays.length; });
        if (seasonal.length) {
          var sr = seasonal[Math.min(choice || 0, seasonal.length - 1)];
          ruleConds[(z.zone ? z.zone + '：' : '') + sr.condition] = 1;
        }
        rules.filter(function (r) { return r.weekdays.length; }).forEach(function (r) {
          ruleConds[(z.zone ? z.zone + '：' : '') + r.condition] = 1;
        });
      }
    });
    var ruleCondText = Object.keys(ruleConds).join('；') || '—';

    var detail =
      '<div class="detail-head">' +
        '<div><div class="detail-title">' + esc(m.name) + '</div>' +
        '<div class="detail-sub">' + esc(m.province) + ' · ' + esc(m.city) + ' · 年报系统馆名：' + esc(m.systemName) + '</div>' +
        '<div class="tags">' + freeTag(m) + levelTag(m) + '<span class="tag">全年开放 ' + fmt(m.openDays) + ' 天</span>' +
          (m.parseStatus !== '完全解析' ? '<span class="tag unknown">' + esc(m.parseStatus) + '</span>' : '') + '</div></div>' +
      '</div>' +
      (m.parseStatus !== '完全解析' ? '<div class="sticky-note">解析状态：' + esc(m.parseStatus) + '。未解析的部分保留原文，日历显示「—」或「未注明」，不臆造时段。</div>' : '') +
      '<div class="detail-grid">' +
        '<section class="card cal-card">' +
          '<div class="card-head"><div><div class="card-title">' + year + ' 年 ' + month + ' 月 · 每周开放日历</div><div class="card-sub">按 2025 年开放规则与当前年份日历推算；点日期查看当日详情</div></div></div>' +
          monthCalendarHtml(m, year, month, choice, selectedDay) +
          '<div class="legend"><span class="legend-item"><i class="dot loose"></i>开馆</span><span class="legend-item"><i class="dot tight"></i>闭馆</span><span class="legend-item"><i class="dot mid"></i>部分馆区开放</span><span class="legend-item"><i class="dot unknown"></i>未注明/无时段</span></div>' +
          monthSummaryHtml(m, year, month, choice) +
          dayDetailHtml(m, month, selectedDay, choice) +
        '</section>' +
        '<div class="detail-side">' +
          '<section class="card"><div class="card-head"><div><div class="card-title">开放时间与闭馆日</div><div class="card-sub">原文照录；临时调整以馆方公告为准</div></div></div>' +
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
      '<section class="card" style="margin-top:16px"><div class="card-head"><div><div class="card-title">开放时段图</div><div class="card-sub">横轴 07:00—22:00；每个馆区/规则一行</div></div></div>' +
        hoursSvg(m, month, choice) +
      '</section>' +
      '<section class="card" style="margin-top:16px"><div class="card-head"><div><div class="card-title">原文与字段</div><div class="card-sub">字段名 + 原值，可回查</div></div></div>' +
        '<div class="table-wrap"><table class="data-table"><tbody>' +
          '<tr><th style="width:180px">开放时间（Y）</th><td>' + esc(m.openText) + '</td></tr>' +
          '<tr><th>闭馆日（Z）</th><td>' + esc(m.closedText) + '</td></tr>' +
          '<tr><th>全年开放天数（AA）</th><td>' + fmt(m.openDays) + ' 天</td></tr>' +
          '<tr><th>是否免费（I）</th><td>' + (m.free ? '是（免费）' : '否（收费）') + '</td></tr>' +
          '<tr><th>质量等级（H）</th><td>' + esc(m.level) + '</td></tr>' +
          '<tr><th>馆方错峰提示（AG）</th><td>' + esc(m.officialTip || '—') + '</td></tr>' +
          '<tr><th>备注</th><td>' + esc(m.dataNote || '—') + '</td></tr>' +
        '</tbody></table></div>' +
      '</section>';

    app.innerHTML =
      '<div class="toolbar">' +
        '<div class="field"><label for="province">省区</label><select id="province" class="select" data-filter="province">' +
          ['全部'].concat(PROVINCES).map(function (p) { return '<option' + (p === state.province ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field grow"><label for="search">名称搜索</label><input id="search" class="input" data-filter="search" value="' + esc(state.search) + '" placeholder="输入馆名、省区、地市"></div>' +
        '<div class="field"><label for="month">月份</label><select id="month" class="select" data-month>' +
          Array.from({ length: 12 }, function (_, i) { return i + 1; }).map(function (n) { return '<option value="' + n + '"' + (n === state.month ? ' selected' : '') + '>' + n + ' 月</option>'; }).join('') +
        '</select></div>' +
        ruleSwitch +
        '<div class="spacer"></div><a class="btn ghost" href="#/overview">返回总览</a>' +
      '</div>' +
      '<div class="cal-layout">' +
        '<aside class="museum-list"><div class="museum-list-head">45 家馆 · 按序号</div><div class="museum-list-scroll">' + listHtml + '</div><div class="museum-list-foot"><strong>当前显示 ' + list.length + ' 家</strong><br>绿=开馆 · 红=闭馆 · 橙=部分 · 灰=未注明</div></aside>' +
        '<div class="cal-detail">' + detail + '</div>' +
      '</div>';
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
    var rows = sorted.map(function (m) {
      var val = m.saturation;
      var width = val === null ? 0 : Math.max(2, Math.min(100, val / max * 100));
      var cls = val === null ? 'unknown' : tierClass(m.tier);
      return '<a class="crowd-row" href="#/museum/' + m.id + '">' +
        '<div class="crowd-name">' + esc(m.name) + '<span class="crowd-sub">' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.level) + '</span></div>' +
        '<div class="crowd-bar-wrap"><span class="crowd-bar ' + cls + '" style="width:' + (val === null ? 0 : width) + '%"></span></div>' +
        '<div class="crowd-value">' + (val === null ? '未公示' : pct(val)) + '</div>' +
        '<div class="crowd-tier">' + tierTag(m.tier) + '</div>' +
      '</a>';
    }).join('');
    return '<div class="crowd-list"><div class="crowd-head"><span>博物馆（全称）</span><span>承载饱和度</span><span>数值</span><span>档位</span></div>' + rows + '</div>';
  }

  function scrollToCrowdResult() {
    var el = document.getElementById('crowd-result');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1500);
  }

  function renderCrowding() {
    var province = state.crowdingProvince;
    var level = state.crowdingLevel;
    var filtered = crowdFiltered();
    var numeric = filtered.filter(function (m) { return m.saturation !== null; }).sort(function (a, b) { return b.saturation - a.saturation; });
    var unknown = filtered.filter(function (m) { return m.saturation === null; });
    var rankItems = numeric.map(function (m) { return { label: m.name, value: m.saturation, tier: m.tier, id: m.id }; });
    var unknownPills = unknown.map(function (m) { return '<span class="pill" data-museum="' + m.id + '">' + esc(m.name) + ' · ' + esc(m.capacityLabel || '未公示') + '</span>'; }).join('');
    var map = mapSvg(filtered, {
      selectedProvince: province !== '全部' ? province : '',
      provinceFill: function (name) {
        if (province !== '全部' && name !== province) return '#f0ebdf';
        var ms = provinceMuseums(name).filter(function (m) { return level === '全部' || m.level === level; });
        var a = avgSat(ms);
        if (a === null) return '#e8e2d2';
        if (a < 0.5) return '#cfe0cf';
        if (a < 0.9) return '#efd6a2';
        return '#e4b0a2';
      }
    });
    var provStrip = PROVINCES.map(function (p) {
      var ms = provinceMuseums(p).filter(function (m) { return level === '全部' || m.level === level; });
      var a = avgSat(ms);
      var t = a === null ? '未公示' : (a < 0.5 ? '宽松' : (a < 0.9 ? '适中' : '偏挤'));
      return '<button type="button" class="province-chip' + (province === p ? ' active' : '') + '" data-province="' + p + '"><strong>' + p + '</strong><span>' + ms.length + ' 家 · ' + (a === null ? '未公示' : pct(a)) + ' · ' + t + '</span></button>';
    }).join('');
    var scope = (province === '全部' ? '全部省区' : province) + ' · ' + (level === '全部' ? '全部等级' : level + '馆');

    app.innerHTML =
      '<div class="hero"><div class="hero-kicker">HOW CROWDED · 年度承载压力</div><h1 class="hero-title">同省与同类馆对比</h1><p class="hero-sub">承载饱和度 = 2025 年参观量 ÷（全年开放天数 × 日最大承载量）。省区与质量等级可以同时筛选，用来比较同省馆、同级馆或两者的交集；承载压力是相对指标，不是实时客流。</p><div class="hero-art" aria-hidden="true">' + heroArtSvg() + '</div></div>' +
      '<div class="toolbar">' +
        '<div class="field"><label for="cp">省区</label><select id="cp" class="select" data-crowd-province><option value="全部"' + (province === '全部' ? ' selected' : '') + '>全部</option>' +
          PROVINCES.map(function (p) { return '<option' + (p === province ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label for="cl">质量等级（同类馆）</label><select id="cl" class="select" data-crowd-level><option value="全部"' + (level === '全部' ? ' selected' : '') + '>全部</option>' +
          ['一级', '二级', '三级', '未定级'].map(function (x) { return '<option' + (x === level ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>当前筛选</label><div class="pill-row" style="margin:0"><span class="pill">' + esc(scope) + ' · ' + filtered.length + ' 家</span></div></div>' +
        '<div class="spacer"></div><button class="btn ghost" data-crowd-reset>重置筛选</button><a class="btn ghost" href="#/overview">返回总览</a>' +
      '</div>' +
      '<div class="section card map-section" id="crowd-map">' +
        '<div class="card-head"><div><div class="card-title">九省分级地图 · ' + filtered.length + ' 家</div><div class="card-sub">省域颜色=该省当前等级筛选下可计算馆的平均饱和度；点省筛选并跳到下方对比结果，点馆进入详情；未选省时显示当前等级的全部馆</div></div></div>' +
        '<div class="map-wrap map-large">' + map + '</div>' +
        '<div class="legend"><span class="legend-item"><i class="dot loose"></i>均值 &lt;0.5</span><span class="legend-item"><i class="dot mid"></i>0.5—0.9</span><span class="legend-item"><i class="dot tight"></i>≥0.9</span><span class="legend-item"><i class="dot unknown"></i>无数据</span><span class="legend-item">点位颜色=馆的承载档位</span></div>' +
        '<div class="province-strip">' + provStrip + '</div>' +
      '</div>' +
      '<div class="section card" id="crowd-result">' +
        '<div class="card-head"><div><div class="card-title">筛选结果 · ' + esc(scope) + '（' + filtered.length + ' 家）</div><div class="card-sub">同时按省区与质量等级筛选；名称使用全称。同类馆按质量等级，完整数据未含题材类型。</div></div><button class="btn ghost small" data-scroll-map>回到地图 ↑</button></div>' +
        (filtered.length ? crowdListHtml(filtered) : '<div class="empty">没有符合条件的博物馆。</div>') +
      '</div>' +
      '<div class="section card">' +
        '<div class="card-head"><div><div class="card-title">筛选结果排名 · ' + rankItems.length + ' 家有数字承载量</div><div class="card-sub">按承载饱和度降序；点条形进入单馆详情。未公示不参与排名。</div></div></div>' +
        (rankItems.length ? '<div class="table-wrap" style="max-height:620px">' + barHorizontal(rankItems, { aria: '筛选结果排名' }) + '</div>' : '<div class="empty">当前筛选下没有可计算承载饱和度的馆。</div>') +
      '</div>' +
      '<div class="section card">' +
        '<div class="card-head"><div><div class="card-title">未公示 · ' + unknown.length + ' 家（不排名）</div><div class="card-sub">当前筛选下无数字承载量的馆；不用邻近馆均值或设计日接待量替代</div></div></div>' +
        (unknown.length ? '<div class="pill-row">' + unknownPills + '</div>' : '<div class="empty">当前筛选下没有未公示馆。</div>') +
        '<div class="sticky-note">承载饱和度 >1 的馆（如临汾 1.790、洛阳 1.406、陕历博 1.255）标为「限额顶满」，只说明相对该分母已满，不写「物理超载」。</div>' +
      '</div>';
  }

  /* ---------- page: museum ---------- */
  function renderMuseum(id) {
    var m = byId(id) || MUSEUMS[0];
    var rows = PANEL.filter(function (p) { return p.museumId === m.museumId; });
    var same = provinceMuseums(m.province).filter(function (x) { return x.id !== m.id; })
      .sort(function (a, b) { return (b.saturation === null ? -1 : b.saturation) - (a.saturation === null ? -1 : a.saturation); });
    app.innerHTML =
      '<div class="detail-head">' +
        '<div><div class="hero-kicker">MUSEUM DETAIL</div><h1 class="hero-title" style="font-size:30px;margin:6px 0">' + esc(m.name) + '</h1>' +
        '<div class="detail-sub">' + esc(m.province) + ' · ' + esc(m.city) + ' · ' + esc(m.systemName) + '</div>' +
        '<div class="tags">' + freeTag(m) + levelTag(m) + tierTag(m.tier) + (m.parseStatus !== '完全解析' ? '<span class="tag unknown">' + esc(m.parseStatus) + '</span>' : '') + '</div></div>' +
        '<a class="btn ghost" href="#/overview">返回总览</a>' +
      '</div>' +
      '<div class="museum-search-wrap"><label class="small muted" for="museum-search-input">搜索博物馆</label>' +
        '<div class="museum-search"><input id="museum-search-input" class="input" placeholder="输入馆名、省区或地市，例如：陕西历史博物馆、山东、成都" autocomplete="off"><div id="museum-search-results" class="museum-search-results"></div></div>' +
      '</div>' +
      '<div class="kpis">' +
        '<div class="kpi"><div class="kpi-value">' + fmtWan(m.visitors2025) + '</div><div class="kpi-label">2025 年参观量</div><div class="kpi-note">精确 ' + fmt(m.visitors2025Exact) + ' 人</div></div>' +
        '<div class="kpi"><div class="kpi-value">' + fmt(m.openDays) + '</div><div class="kpi-label">全年开放天数</div><div class="kpi-note">2025 年报</div></div>' +
        '<div class="kpi"><div class="kpi-value">' + (m.capacityValue === null ? '未公示' : fmt(m.capacityValue)) + '</div><div class="kpi-label">日最大承载量</div><div class="kpi-note">' + esc(m.capacityBasis || '—') + '</div></div>' +
        '<div class="kpi"><div class="kpi-value">' + (m.saturation === null ? '未公示' : pct(m.saturation)) + '</div><div class="kpi-label">承载饱和度</div><div class="kpi-note">' + esc(m.tier) + '</div></div>' +
      '</div>' +
      '<div class="grid grid-2">' +
        '<div class="card"><div class="card-head"><div><div class="card-title">2019—2025 年参观量</div><div class="card-sub">单位：万人次；2020—2022 为疫情期，断线=未报送；历史数据不作推荐</div></div></div>' + lineSvg(rows) + '</div>' +
        '<div class="card"><div class="card-head"><div><div class="card-title">开放信息</div><div class="card-sub">原文照录；临时调整以馆方公告为准</div></div></div>' +
          '<table class="data-table"><tbody>' +
            '<tr><th style="width:120px">开放时间</th><td>' + esc(m.openText) + '</td></tr>' +
            '<tr><th>闭馆日</th><td>' + esc(m.closedText) + '</td></tr>' +
            '<tr><th>馆方提示</th><td>' + esc(m.officialTip || '—') + '</td></tr>' +
            '<tr><th>地址</th><td>' + esc(m.address) + '</td></tr>' +
          '</tbody></table>' +
        '</div>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">看什么</div><div class="card-sub">全部藏品/珍贵文物为 2023 值；陈列展览为 2025 基本陈列</div></div></div>' +
        '<div class="pill-row">' +
          '<span class="pill">全部藏品 <strong>' + fmt(m.collectionCount) + '</strong> 件/套</span>' +
          '<span class="pill">珍贵文物 <strong>' + fmt(m.preciousRelics) + '</strong> 件/套</span>' +
          '<span class="pill">基本陈列 <strong>' + fmt(m.exhibitions2025) + '</strong> 个</span>' +
        '</div>' +
        '<p style="margin-top:10px">' + esc(m.highlights || '暂无代表性馆藏记录') + '</p>' +
        '<div class="small muted">据馆方公开介绍与年报系统整理；只收被点名的器物或门类。</div>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">同省其他 4 家</div><div class="card-sub">按饱和度降序；未公示排后；点击卡片切换</div></div></div>' +
        '<div class="same-grid">' + same.map(function (x) {
          return '<a class="same-item" href="#/museum/' + x.id + '">' +
            '<div class="same-name">' + esc(x.name) + '</div>' +
            '<div class="same-meta">' + (x.free ? '免费' : '收费') + ' · ' + esc(x.level) + ' · ' + fmt(x.openDays) + ' 天</div>' +
            '<div class="same-val"><strong>' + (x.saturation === null ? '未公示' : pct(x.saturation)) + '</strong> ' + tierTag(x.tier) + '</div>' +
          '</a>';
        }).join('') + '</div>' +
      '</div>';
  }

  /* ---------- page: about ---------- */
  function renderAbout() {
    var noCap = MUSEUMS.filter(function (m) { return m.capacityStatus !== 'numeric'; });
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
    app.innerHTML =
      '<div class="hero"><div class="hero-kicker">DATA NOTES · 口径与来源</div><h1 class="hero-title">数据说明</h1><p class="hero-sub">本页说明平台数据的来源、字段定义、统计口径、缺失与质量情况，并提供数据文件下载。</p><div class="hero-art" aria-hidden="true">' + heroArtSvg() + '</div></div>' +
      '<div class="kpis">' +
        '<div class="kpi"><div class="kpi-value">' + META.museumCount + '</div><div class="kpi-label">博物馆</div><div class="kpi-note">9 省各 5 家</div></div>' +
        '<div class="kpi"><div class="kpi-value">' + META.panelRows + '</div><div class="kpi-label">馆-年记录</div><div class="kpi-note">45 × 2019—2025</div></div>' +
        '<div class="kpi"><div class="kpi-value">' + META.sourceRows + '</div><div class="kpi-label">来源条目</div><div class="kpi-note">逐单元格来源表</div></div>' +
        '<div class="kpi"><div class="kpi-value">' + META.fieldCount + '</div><div class="kpi-label">字段说明</div><div class="kpi-note">数据字典</div></div>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">版本与范围</div><div class="card-sub">' + esc(META.dataFile) + ' · ' + esc(META.dataCutoff) + '</div></div></div>' +
        '<p class="small">年度参观量覆盖 2019—2025 年；承载量、开放时间、馆藏为截至 2026-12 的时点核验。数据共 45 家馆、315 条馆-年记录。</p>' +
        '<div class="formula">承载饱和度 = 2025 参观量（人次） ÷（全年开放天数 × 日最大承载量）</div>' +
        '<p class="small" style="margin-top:10px">三档：宽松 &lt;0.5；适中 0.5—0.9；偏挤 ≥0.9；无数字承载量=未公示。当前分布：宽松 18 / 适中 8 / 偏挤 6 / 未公示 13。</p>' +
        '<p class="small">解析状态：完全解析 ' + (parseStats['完全解析'] || 0) + ' / 部分解析 ' + (parseStats['部分解析'] || 0) + ' / 未解析 ' + (parseStats['未解析'] || 0) + ' / 多馆区未拆分 ' + (parseStats['多馆区未拆分'] || 0) + '。</p>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">来源表 · ' + META.sourceRows + ' 条</div><div class="card-sub">按博物馆筛选；每条记 URL、访问日期、采集方式、覆盖、单位、口径、版权</div></div><select class="select" data-about-museum>' +
        MUSEUMS.map(function (m) { return '<option' + (m.name === state.aboutMuseum ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></div>' +
        '<details class="fold" open><summary>当前馆来源 · ' + museumSources.length + ' 条（点击展开/收起）</summary>' +
        '<div class="table-wrap" style="max-height:420px;overflow:auto"><table class="data-table"><thead><tr><th>数据项</th><th>值</th><th>单位</th><th>口径</th><th>访问日期</th><th>URL</th></tr></thead><tbody>' +
        museumSources.map(function (s) {
          return '<tr><td>' + esc(s.item) + '</td><td>' + esc(s.value) + '</td><td>' + esc(s.unit) + '</td><td>' + esc(s.caliber) + '</td><td>' + esc(s.accessDate) + '</td><td>' + (s.url && s.url.indexOf('http') === 0 ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.url.length > 56 ? s.url.slice(0, 56) + '…' : s.url) + '</a>' : esc(s.url || '—')) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '</details>' +
      '</div>' +
      '<div class="grid grid-2 section">' +
        '<div class="card"><div class="card-head"><div><div class="card-title">来源类型汇总</div><div class="card-sub">按数据项计数</div></div></div>' +
          '<table class="data-table"><thead><tr><th>数据项</th><th class="num">条数</th></tr></thead><tbody>' +
          srcSummaryRows.map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="num">' + srcSummary[k] + '</td></tr>'; }).join('') +
          '</tbody></table></div>' +
        '<div class="card"><div class="card-head"><div><div class="card-title">缺失与断点</div><div class="card-sub">Q1—Q7 的公众版</div></div></div>' +
          '<ul class="note-list">' +
            '<li>2020 年珍贵文物 44 条为空：42 家源表记 0 按未报送置空 + 山西两馆承接机构留空；空不是 0。</li>' +
            '<li>参观量空值 2 条：喇家 2020、韩城 2022；折线断线，不补 0。</li>' +
            '<li>承载量：32 家数值（A/B 可用性）、11 家文字、2 家空值；13 家不参与排名。</li>' +
            '<li>馆名差异 12 家：按年报系统馆名关联，详情页保留标准名与年报名。</li>' +
            '<li>承载量日期从 2020 到 2026 不等；10 家标 2026，饱和度只作量级参考。</li>' +
          '</ul></div>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">字段字典 · ' + FIELDS.length + ' 条</div><div class="card-sub">字段、含义、类型、单位、缺失、来源、口径</div></div><input class="input" data-field-search value="' + esc(state.fieldSearch) + '" placeholder="搜索字段名 / 含义 / 来源"></div>' +
        '<div class="table-wrap" style="max-height:460px"><table class="data-table"><thead><tr><th>列</th><th>字段</th><th>含义</th><th>类型/单位</th><th>缺失与异常</th><th>来源</th><th>口径</th></tr></thead><tbody>' +
        fields.map(function (f) {
          return '<tr><td>' + esc(f.col) + '</td><td>' + esc(f.name) + '</td><td>' + esc(f.meaning) + '</td><td>' + esc(f.type) + ' · ' + esc(f.unit) + '</td><td>' + esc(f.missing) + '</td><td>' + esc(f.source) + '</td><td>' + esc(f.caliber) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">13 家未公示 / 12 家馆名差异</div><div class="card-sub">完整名单</div></div></div>' +
        '<div class="two-col"><div><h3>13 家无数字承载量</h3><div class="pill-row">' + noCap.map(function (m) { return '<span class="pill" data-museum="' + m.id + '">' + esc(m.name) + ' · ' + esc(m.capacityLabel || '空值') + '</span>'; }).join('') + '</div></div>' +
        '<div><h3>12 家馆名差异</h3><table class="data-table"><thead><tr><th>标准名</th><th>年报系统名</th></tr></thead><tbody>' +
        nameDiff.map(function (m) { return '<tr><td>' + esc(m.name) + '</td><td>' + esc(m.systemName) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '</div>' +
      '<div class="section card"><div class="card-head"><div><div class="card-title">下载与复现</div><div class="card-sub">平台数字与 data/*.json 一致</div></div></div>' +
        '<div class="pill-row">' +
          '<a class="pill" href="data/museums.json" download>museums.json</a>' +
          '<a class="pill" href="data/panel.json" download>panel.json</a>' +
          '<a class="pill" href="data/sources.json" download>sources.json</a>' +
          '<a class="pill" href="data/field_dictionary.json" download>field_dictionary.json</a>' +
          '<a class="pill" href="data/meta.json" download>meta.json</a>' +
        '</div>' +
        '<p class="small">源文件：根目录 `完整数据.xlsx`（只读）。构建脚本：`scripts/build_site_data.py`；校验脚本：`project/tools/validate_data.py`。平台离线可开，无 CDN、无框架、无构建。</p>' +
      '</div>';
  }

  /* ---------- router / events ---------- */
  function setNav(page) {
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === page);
    });
  }

  function route() {
    var raw = location.hash.replace(/^#\/?/, '') || 'overview';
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
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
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
      if (mapEl) mapEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.id === 'museum-search-input' && e.key === 'Enter') {
      var first = document.querySelector('#museum-search-results .search-result');
      if (first) { e.preventDefault(); location.hash = first.getAttribute('href'); }
    }
  });

  window.addEventListener('hashchange', route);
  route();
})();
