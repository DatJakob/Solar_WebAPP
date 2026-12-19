(function (global) {
  'use strict';

  var Solar = global.Solar = global.Solar || {};

  var SVG_NS = 'http://www.w3.org/2000/svg';

  var PHASE_COLORS = [
    '#8b5cf6', '#06b6d4', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#84cc16'
  ];

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sortValidSystems(systems) {
    if (!Array.isArray(systems)) return [];
    return systems.filter(function (s) {
      return s && typeof s.from === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s.from);
    }).slice().sort(function (a, b) {
      return String(a.from).slice(0, 10).localeCompare(String(b.from).slice(0, 10));
    });
  }

  function daysInIsoMonth(key) {
    if (!key) return 30;
    var p = key.split('-');
    if (p.length !== 2) return 30;
    var y = parseInt(p[0], 10);
    var m = parseInt(p[1], 10);
    if (!y || !m) return 30;
    return new Date(Date.UTC(y, m, 0)).getUTCDate() || 30;
  }

  function dateToMonthlyX(isoDate, monthly, padLeft, slotW, plotW) {
    if (!isoDate || !monthly || !monthly.length) return padLeft;
    var dStr = String(isoDate).slice(0, 10);
    var mKey = dStr.slice(0, 7);
    var day = parseInt(dStr.slice(8, 10), 10) || 1;
    var firstKey = monthly[0].key;
    var lastKey = monthly[monthly.length - 1].key;
    if (mKey < firstKey) return padLeft;
    if (mKey > lastKey) return padLeft + plotW;
    for (var i = 0; i < monthly.length; i++) {
      if (monthly[i].key === mKey) {
        var dim = daysInIsoMonth(mKey);
        var frac = Math.max(0, Math.min(1, (day - 1) / dim));
        return padLeft + (i + frac) * slotW;
      }
      if (monthly[i].key > mKey) {
        return padLeft + i * slotW;
      }
    }
    return padLeft + plotW;
  }

  function buildMonthlyPhaseSegments(monthly, systems, padLeft, slotW, plotW) {
    if (!monthly || !monthly.length) return [];
    var sorted = sortValidSystems(systems);
    if (!sorted.length) return [];
    var segs = [];
    for (var i = 0; i < sorted.length; i++) {
      var s = sorted[i];
      var next = i + 1 < sorted.length ? sorted[i + 1] : null;
      var from = String(s.from).slice(0, 10);
      var to = next ? String(next.from).slice(0, 10) : null;
      var x1 = dateToMonthlyX(from, monthly, padLeft, slotW, plotW);
      var x2 = to ? dateToMonthlyX(to, monthly, padLeft, slotW, plotW) : (padLeft + plotW);
      var clampedX1 = Math.max(padLeft, Math.min(padLeft + plotW, x1));
      var clampedX2 = Math.max(padLeft, Math.min(padLeft + plotW, x2));
      if (clampedX2 <= clampedX1 + 0.5) continue;
      segs.push({
        num: i + 1,
        id: s.id || ('p-' + (i + 1)),
        name: s.name || ('Phase ' + (i + 1)),
        from: from,
        to: to,
        x1: clampedX1,
        x2: clampedX2,
        color: PHASE_COLORS[i % PHASE_COLORS.length]
      });
    }
    return segs;
  }

  function buildPhaseTipHtml(seg) {
    var range = 'ab ' + fmtShortDate(seg.from) + ' → ' + (seg.to ? fmtShortDate(seg.to) : 'heute');
    return '<span class="tip-phase"><span class="legend-swatch" style="background:' + seg.color + '"></span>' +
      '<strong>Phase ' + seg.num + ': ' + escapeHtml(seg.name) + '</strong></span> (' + range + ')';
  }

  function truncateSvgText(text, maxChars) {
    var s = String(text || '');
    if (s.length <= maxChars) return s;
    return s.slice(0, Math.max(1, maxChars - 1)).trim() + '…';
  }

  function svgEl(tag, attrs, text) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== undefined && attrs[k] !== null) {
          el.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined && text !== null) {
      el.textContent = String(text);
    }
    return el;
  }

  function fmtNum(val, decimals) {
    if (val === null || val === undefined || isNaN(val)) return '–';
    var d = decimals === undefined ? 1 : decimals;
    return Number(val).toLocaleString('de-DE', {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  function fmtShortDate(iso) {
    if (!iso) return '';
    var d = iso.slice(0, 10).split('-');
    if (d.length !== 3) return iso;
    return d[2] + '.' + d[1] + '.' + d[0].slice(2);
  }

  function fmtMonthLabel(key) {
    if (!key) return '';
    var p = key.split('-');
    if (p.length !== 2) return key;
    return p[1] + '/' + p[0].slice(2);
  }

  function niceTicks(maxVal, count) {
    var target = count || 4;
    if (!maxVal || maxVal <= 0) return [0, 1, 2, 3, 4];
    var rough = maxVal / target;
    var pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
    var norm = rough / pow10;
    var stepNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    var step = stepNorm * pow10;
    var ticks = [];
    for (var v = 0; v <= maxVal + step * 0.999; v += step) {
      ticks.push(Math.round(v * 10000) / 10000);
      if (ticks.length > 10) break;
    }
    return ticks;
  }

  function createLegend(items) {
    var wrap = document.createElement('div');
    wrap.className = 'chart-legend';
    items.forEach(function (it) {
      var item = document.createElement('span');
      item.className = 'legend-item';
      var sw = document.createElement('span');
      sw.className = 'legend-swatch';
      sw.style.background = it.color;
      item.appendChild(sw);
      item.appendChild(document.createTextNode(it.label));
      wrap.appendChild(item);
    });
    return wrap;
  }

  function createTooltip(defaultText) {
    var tip = document.createElement('div');
    tip.className = 'chart-tooltip';
    tip.textContent = defaultText || 'Balken oder Punkt berühren für Details';
    return tip;
  }

  function niceRangeTicks(minVal, maxVal, count) {
    var target = count || 4;
    var lo = Math.min(0, Number.isFinite(minVal) ? minVal : 0);
    var hi = Math.max(0, Number.isFinite(maxVal) ? maxVal : 0);
    var span = hi - lo;
    if (!span || span <= 0) return [0, 25, 50, 75, 100];
    var rough = span / target;
    var pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
    var norm = rough / pow10;
    var stepNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    var step = stepNorm * pow10;
    var start = Math.floor(lo / step) * step;
    var end = Math.ceil(hi / step) * step;
    var ticks = [];
    for (var v = start; v <= end + step * 0.001; v += step) {
      ticks.push(Math.round(v * 10000) / 10000);
      if (ticks.length > 12) break;
    }
    return ticks;
  }

  function drawGridAndYAxis(svg, pad, plotW, plotH, ticks, yMax, unitSuffix, yMin) {
    var g = svgEl('g');
    var minY = yMin !== undefined ? yMin : 0;
    var span = (yMax - minY) || 1;
    ticks.forEach(function (val) {
      var y = pad.top + plotH - ((val - minY) / span) * plotH;
      g.appendChild(svgEl('line', {
        x1: pad.left,
        y1: y,
        x2: pad.left + plotW,
        y2: y,
        stroke: 'var(--border)',
        'stroke-width': val === 0 ? '1.5' : '1',
        'stroke-dasharray': val === 0 ? null : '3 3'
      }));
      g.appendChild(svgEl('text', {
        x: pad.left - 8,
        y: y + 4,
        'text-anchor': 'end',
        fill: 'var(--text-soft)',
        'font-size': '11'
      }, fmtNum(val, Math.abs(val) < 10 && val % 1 !== 0 ? 1 : 0) + (unitSuffix || '')));
    });
    svg.appendChild(g);
  }

  function shouldShowXLabel(idx, n, labelStep) {
    if (idx === n - 1) return true;
    if (idx % labelStep !== 0) return false;
    var minGap = labelStep <= 1 ? 1 : Math.ceil(labelStep * 0.7);
    return (n - 1 - idx) >= minGap;
  }

  function renderEmpty(container, msg) {
    container.innerHTML = '';
    var p = document.createElement('div');
    p.className = 'preview-empty';
    p.textContent = msg;
    container.appendChild(p);
  }

  function renderStackedBars(container, rows, opts) {
    container.innerHTML = '';
    if (!rows || !rows.length) {
      renderEmpty(container, opts.emptyText || 'Keine Daten vorhanden.');
      return;
    }

    var W = 560;
    var hasPhaseBuilder = typeof opts.buildPhaseSegments === 'function';
    var basePad = { top: hasPhaseBuilder ? 36 : 14, right: 12, bottom: 42, left: 46 };
    var plotW = W - basePad.left - basePad.right;
    var n = rows.length;
    var slotW = plotW / n;
    var phaseSegments = hasPhaseBuilder ? opts.buildPhaseSegments(basePad.left, slotW, plotW) : [];
    var hasPhases = phaseSegments.length > 0;
    var H = hasPhases ? 274 : 250;
    var pad = { top: hasPhases ? 36 : 14, right: 12, bottom: 42, left: 46 };
    var plotH = H - pad.top - pad.bottom;

    var maxSum = 0;
    rows.forEach(function (r) {
      var s = Math.max(0, r.self || 0) + Math.max(0, r.imp || 0) + Math.max(0, r.exp || 0);
      if (s > maxSum) maxSum = s;
    });

    var ticks = niceTicks(maxSum, 4);
    var yMax = ticks[ticks.length - 1] || 1;

    var svg = svgEl('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart-svg',
      role: 'img',
      'aria-label': opts.ariaLabel || 'Diagramm'
    });

    var tip = createTooltip(opts.defaultTip);

    if (hasPhases) {
      var phaseBgGroup = svgEl('g', { 'aria-hidden': 'true' });
      phaseSegments.forEach(function (seg) {
        var segW = seg.x2 - seg.x1;
        phaseBgGroup.appendChild(svgEl('rect', {
          x: seg.x1,
          y: pad.top,
          width: segW,
          height: plotH,
          fill: seg.color,
          'fill-opacity': '0.09'
        }));
        if (seg.x1 > pad.left + 1) {
          phaseBgGroup.appendChild(svgEl('line', {
            x1: seg.x1,
            y1: pad.top - 4,
            x2: seg.x1,
            y2: pad.top + plotH,
            stroke: seg.color,
            'stroke-opacity': '0.65',
            'stroke-width': '1.25',
            'stroke-dasharray': '3 3'
          }));
        }
      });
      svg.appendChild(phaseBgGroup);
    }

    drawGridAndYAxis(svg, pad, plotW, plotH, ticks, yMax, '');

    var barW = Math.max(8, Math.min(38, slotW * 0.66));
    var labelStep = n > 14 ? Math.ceil(n / 10) : n > 8 ? 2 : 1;

    var barsGroup = svgEl('g');
    rows.forEach(function (r, idx) {
      var cx = pad.left + idx * slotW + slotW / 2;
      var x = cx - barW / 2;
      var curY = pad.top + plotH;

      var segments = [
        { val: r.self || 0, color: 'var(--self)' },
        { val: r.imp || 0, color: 'var(--import)' },
        { val: r.exp || 0, color: 'var(--export)' }
      ];

      segments.forEach(function (seg) {
        if (seg.val <= 0) return;
        var h = (seg.val / yMax) * plotH;
        curY -= h;
        barsGroup.appendChild(svgEl('rect', {
          x: x,
          y: curY,
          width: barW,
          height: Math.max(1.5, h),
          fill: seg.color,
          rx: 1.5
        }));
      });

      if (r.solarUnknown) {
        barsGroup.appendChild(svgEl('text', {
          x: cx,
          y: Math.max(pad.top + 10, curY - 4),
          'text-anchor': 'middle',
          fill: 'var(--solar-text)',
          'font-size': '10',
          'font-weight': '700'
        }, '?'));
      }

      if (shouldShowXLabel(idx, n, labelStep)) {
        barsGroup.appendChild(svgEl('text', {
          x: cx,
          y: pad.top + plotH + 16,
          'text-anchor': 'middle',
          fill: 'var(--text-soft)',
          'font-size': '10.5'
        }, r.label));
      }

      var hit = svgEl('rect', {
        x: pad.left + idx * slotW,
        y: pad.top,
        width: slotW,
        height: plotH + 24,
        fill: 'transparent',
        style: 'cursor:pointer'
      });
      var showTip = function () {
        tip.innerHTML = r.tipHtml;
      };
      hit.addEventListener('mouseenter', showTip);
      hit.addEventListener('click', showTip);
      barsGroup.appendChild(hit);
    });

    svg.appendChild(barsGroup);

    if (hasPhases) {
      var ribbonGroup = svgEl('g');
      phaseSegments.forEach(function (seg) {
        var segW = seg.x2 - seg.x1;
        var rx = seg.x1 + 0.75;
        var rw = Math.max(2, segW - 1.5);
        var cx = seg.x1 + segW / 2;

        ribbonGroup.appendChild(svgEl('rect', {
          x: rx,
          y: 6,
          width: rw,
          height: 18,
          rx: 4,
          fill: seg.color,
          'fill-opacity': '0.2',
          stroke: seg.color,
          'stroke-opacity': '0.55',
          'stroke-width': '1'
        }));

        if (segW >= 64) {
          var maxChars = Math.max(4, Math.floor((segW - 12) / 5.4));
          ribbonGroup.appendChild(svgEl('text', {
            x: cx,
            y: 18.5,
            'text-anchor': 'middle',
            fill: 'var(--text)',
            'font-size': '9.5',
            'font-weight': '600'
          }, truncateSvgText('P' + seg.num + ' · ' + seg.name, maxChars)));
        } else if (segW >= 22) {
          ribbonGroup.appendChild(svgEl('text', {
            x: cx,
            y: 18.5,
            'text-anchor': 'middle',
            fill: 'var(--text)',
            'font-size': '9.5',
            'font-weight': '600'
          }, 'P' + seg.num));
        }

        var hitW = Math.max(12, segW);
        var hitX = Math.max(pad.left, Math.min(pad.left + plotW - hitW, cx - hitW / 2));
        var phaseHit = svgEl('rect', {
          x: hitX,
          y: 2,
          width: hitW,
          height: 26,
          fill: 'transparent',
          style: 'cursor:pointer'
        });
        var showPhaseTip = function () {
          tip.innerHTML = buildPhaseTipHtml(seg);
        };
        phaseHit.addEventListener('mouseenter', showPhaseTip);
        phaseHit.addEventListener('click', showPhaseTip);
        ribbonGroup.appendChild(phaseHit);
      });
      svg.appendChild(ribbonGroup);
    }

    container.appendChild(svg);
    container.appendChild(createLegend([
      { label: 'Eigenverbrauch', color: 'var(--self)' },
      { label: 'Netzbezug', color: 'var(--import)' },
      { label: 'Einspeisung', color: 'var(--export)' }
    ]));

    if (hasPhases) {
      var phaseLegend = document.createElement('div');
      phaseLegend.className = 'chart-phase-legend';
      phaseSegments.forEach(function (seg) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'phase-legend-item';

        var sw = document.createElement('span');
        sw.className = 'legend-swatch';
        sw.style.background = seg.color;
        chip.appendChild(sw);

        var code = document.createElement('strong');
        code.textContent = 'P' + seg.num;
        chip.appendChild(code);

        chip.appendChild(document.createTextNode(' ' + seg.name));

        var dateSpan = document.createElement('span');
        dateSpan.className = 'phase-legend-date';
        dateSpan.textContent = '(ab ' + fmtShortDate(seg.from) + ')';
        chip.appendChild(dateSpan);

        var showChipTip = function () {
          tip.innerHTML = buildPhaseTipHtml(seg);
        };
        chip.addEventListener('mouseenter', showChipTip);
        chip.addEventListener('click', showChipTip);
        phaseLegend.appendChild(chip);
      });
      container.appendChild(phaseLegend);
    }

    container.appendChild(tip);
  }

  function renderIntervalStackedChart(container, intervals) {
    var rows = (intervals || []).map(function (iv) {
      var p = iv.perDay || {};
      var self = p.selfConsumption || 0;
      var imp = p.gridImport || 0;
      var exp = p.gridExport || 0;
      var solarUnknown = iv.solar === null || iv.solar === undefined;
      var tipHtml = '<strong>' + fmtShortDate(iv.from) + ' → ' + fmtShortDate(iv.to) + '</strong> (' + fmtNum(iv.days, 0) + ' T): ' +
        '<span class="val-self">Eigen ' + fmtNum(p.selfConsumption, 2) + '</span> · ' +
        '<span class="val-import">Netz ' + fmtNum(p.gridImport, 2) + '</span> · ' +
        '<span class="val-export">Einsp. ' + fmtNum(p.gridExport, 2) + '</span> · ' +
        '<span class="val-solar">Solar ' + (solarUnknown ? 'unbekannt' : fmtNum(p.solar, 2)) + '</span> kWh/Tag';
      return {
        label: fmtShortDate(iv.to),
        self: self,
        imp: imp,
        exp: exp,
        solarUnknown: solarUnknown,
        tipHtml: tipHtml
      };
    });

    renderStackedBars(container, rows, {
      ariaLabel: 'kWh pro Tag je Intervall gestapelt',
      emptyText: 'Mindestens zwei Ablesungen nötig für das Intervall-Diagramm.',
      defaultTip: 'Ein Intervall berühren, um kWh/Tag-Details zu sehen (? = Solarertrag unbekannt).'
    });
  }

  function renderMonthlyChart(container, monthly, opts) {
    var showSystems = Boolean(opts && opts.showSystems);
    var systems = (opts && Array.isArray(opts.systems)) ? opts.systems : [];
    var sortedSystems = showSystems ? sortValidSystems(systems) : [];

    var rows = (monthly || []).map(function (m) {
      var solarUnknown = m.solar === null || m.solar === undefined;
      var phaseNote = '';
      if (sortedSystems.length) {
        var monthStart = m.key + '-01';
        var monthEnd = m.key + '-' + String(daysInIsoMonth(m.key)).padStart(2, '0');
        var active = [];
        for (var i = 0; i < sortedSystems.length; i++) {
          var s = sortedSystems[i];
          var next = i + 1 < sortedSystems.length ? sortedSystems[i + 1] : null;
          var sFrom = String(s.from).slice(0, 10);
          var sTo = next ? String(next.from).slice(0, 10) : null;
          if (sFrom <= monthEnd && (!sTo || sTo > monthStart)) {
            active.push({
              num: i + 1,
              name: s.name || ('Phase ' + (i + 1)),
              from: sFrom,
              color: PHASE_COLORS[i % PHASE_COLORS.length]
            });
          }
        }
        if (active.length === 1) {
          phaseNote = ' · <span class="tip-phase"><span class="legend-swatch" style="background:' + active[0].color + '"></span>P' + active[0].num + ': ' + escapeHtml(active[0].name) + '</span>';
        } else if (active.length > 1) {
          var first = active[0];
          var last = active[active.length - 1];
          phaseNote = ' · <span class="tip-phase">Wechsel: P' + first.num + ' → P' + last.num + ' (ab ' + fmtShortDate(last.from) + ': ' + escapeHtml(last.name) + ')</span>';
        }
      }

      var tipHtml = '<strong>' + m.key + '</strong> (' + fmtNum(m.days, 0) + ' T): ' +
        '<span class="val-self">Eigen ' + fmtNum(m.selfConsumption, 1) + '</span> · ' +
        '<span class="val-import">Netz ' + fmtNum(m.gridImport, 1) + '</span> · ' +
        '<span class="val-export">Einsp. ' + fmtNum(m.gridExport, 1) + '</span> · ' +
        '<span class="val-solar">Solar ' + (solarUnknown ? '–' : fmtNum(m.solar, 1)) + '</span> kWh' +
        (m.savings !== null && m.savings !== undefined ? ' · <strong>' + fmtNum(m.savings, 2) + ' €</strong>' : '') +
        phaseNote;
      return {
        label: fmtMonthLabel(m.key),
        self: m.selfConsumption || 0,
        imp: m.gridImport || 0,
        exp: m.gridExport || 0,
        solarUnknown: solarUnknown,
        tipHtml: tipHtml
      };
    });

    var barOpts = {
      ariaLabel: 'Monatswerte gestapelt in kWh',
      emptyText: 'Keine Monatsdaten vorhanden.',
      defaultTip: 'Einen Monat berühren, um anteilige Monatswerte zu sehen.'
    };
    if (sortedSystems.length) {
      barOpts.buildPhaseSegments = function (padLeft, slotW, plotW) {
        return buildMonthlyPhaseSegments(monthly, systems, padLeft, slotW, plotW);
      };
    }

    renderStackedBars(container, rows, barOpts);
  }

  function renderCumulativeSavingsChart(container, intervals) {
    container.innerHTML = '';
    if (!intervals || !intervals.length) {
      renderEmpty(container, 'Noch keine Intervalle für die Ersparnis-Kurve.');
      return;
    }

    var parseMs = function (iso) {
      if (Solar.calc && typeof Solar.calc.parseDatetimeMs === 'function') {
        var ms = Solar.calc.parseDatetimeMs(String(iso || '').slice(0, 10));
        if (Number.isFinite(ms)) return ms;
      }
      var parsed = Date.parse(String(iso || '').slice(0, 10) + 'T12:00:00Z');
      return Number.isFinite(parsed) ? parsed : 0;
    };

    var points = [];
    var cum = 0;
    var minCum = 0;
    var maxCum = 0;
    points.push({
      label: fmtShortDate(intervals[0].from),
      date: intervals[0].from,
      ms: parseMs(intervals[0].from),
      cum: 0,
      delta: 0,
      known: true
    });
    intervals.forEach(function (iv) {
      var known = iv.savings !== null && iv.savings !== undefined;
      if (known) cum += iv.savings;
      if (cum < minCum) minCum = cum;
      if (cum > maxCum) maxCum = cum;
      points.push({
        label: fmtShortDate(iv.to),
        date: iv.to,
        ms: parseMs(iv.to),
        cum: cum,
        delta: known ? iv.savings : null,
        known: known
      });
    });

    var W = 560;
    var H = 250;
    var pad = { top: 18, right: 28, bottom: 42, left: 56 };
    var plotW = W - pad.left - pad.right;
    var plotH = H - pad.top - pad.bottom;

    var minMs = points[0].ms;
    var maxMs = points[points.length - 1].ms;
    var xSpan = maxMs > minMs ? (maxMs - minMs) : 1;
    var xOf = function (ms) {
      return maxMs > minMs
        ? pad.left + ((ms - minMs) / xSpan) * plotW
        : pad.left + plotW / 2;
    };

    var ticks = niceRangeTicks(minCum, maxCum, 4);
    var yMin = ticks[0];
    var yMax = ticks[ticks.length - 1];
    var ySpan = (yMax - yMin) || 1;
    var yOf = function (val) {
      return pad.top + plotH - ((val - yMin) / ySpan) * plotH;
    };

    var svg = svgEl('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart-svg',
      role: 'img',
      'aria-label': 'Kumulative Ersparnis in Euro'
    });

    drawGridAndYAxis(svg, pad, plotW, plotH, ticks, yMax, ' €', yMin);

    // Gleichmäßige, zeitproportionale X-Achsen-Beschriftungen
    var xTickCount = 5;
    for (var ti = 0; ti < xTickCount; ti++) {
      var tickMs = minMs + (ti / (xTickCount - 1)) * xSpan;
      var td = new Date(tickMs);
      var tIso = td.getUTCFullYear() + '-' +
        String(td.getUTCMonth() + 1).padStart(2, '0') + '-' +
        String(td.getUTCDate()).padStart(2, '0');
      svg.appendChild(svgEl('text', {
        x: xOf(tickMs),
        y: pad.top + plotH + 16,
        'text-anchor': ti === 0 ? 'start' : ti === xTickCount - 1 ? 'end' : 'middle',
        fill: 'var(--text-soft)',
        'font-size': '10.5'
      }, fmtShortDate(tIso)));
    }

    var coords = points.map(function (pt) {
      return { x: xOf(pt.ms), y: yOf(pt.cum), pt: pt };
    });

    var linePath = coords.map(function (c, i) {
      return (i === 0 ? 'M' : 'L') + c.x.toFixed(1) + ' ' + c.y.toFixed(1);
    }).join(' ');

    var yZero = yOf(0);
    var areaPath = linePath +
      ' L' + coords[coords.length - 1].x.toFixed(1) + ' ' + yZero.toFixed(1) +
      ' L' + coords[0].x.toFixed(1) + ' ' + yZero.toFixed(1) + ' Z';

    svg.appendChild(svgEl('path', {
      d: areaPath,
      fill: 'var(--export)',
      opacity: '0.16'
    }));

    svg.appendChild(svgEl('path', {
      d: linePath,
      fill: 'none',
      stroke: 'var(--export)',
      'stroke-width': '3',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    }));

    var tip = createTooltip('Gesamtersparnis: ' + fmtNum(cum, 2) + ' € (Punkt berühren für Details)');

    coords.forEach(function (c, idx) {
      svg.appendChild(svgEl('circle', {
        cx: c.x,
        cy: c.y,
        r: c.pt.known ? 4.2 : 3.5,
        fill: c.pt.known ? 'var(--export)' : 'var(--bg-elevated)',
        stroke: 'var(--export)',
        'stroke-width': '2'
      }));

      var hit = svgEl('circle', {
        cx: c.x,
        cy: c.y,
        r: 14,
        fill: 'transparent',
        style: 'cursor:pointer'
      });
      var show = function () {
        if (idx === 0) {
          tip.innerHTML = '<strong>Start (' + c.pt.label + ')</strong>: 0,00 €';
        } else {
          tip.innerHTML = '<strong>Bis ' + c.pt.label + '</strong>: Gesamt <strong>' + fmtNum(c.pt.cum, 2) + ' €</strong>' +
            (c.pt.delta !== null ? ' (' + (c.pt.delta >= 0 ? '+' : '') + fmtNum(c.pt.delta, 2) + ' € im Intervall)' : ' (Solarertrag unbekannt)');
        }
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('click', show);
      svg.appendChild(hit);
    });

    container.appendChild(svg);
    container.appendChild(tip);
  }

  function renderYearlyConsumptionChart(container, yearlyConsumption) {
    container.innerHTML = '';
    var list = (yearlyConsumption || []).slice().sort(function (a, b) {
      return Number(a.year) - Number(b.year);
    });
    if (!list.length) {
      renderEmpty(container, 'Keine Jahresverbrauchsdaten vorhanden.');
      return;
    }

    var W = 560;
    var H = 250;
    var pad = { top: 20, right: 12, bottom: 42, left: 52 };
    var plotW = W - pad.left - pad.right;
    var plotH = H - pad.top - pad.bottom;

    var maxKwh = 0;
    list.forEach(function (y) {
      if (Number(y.kwh) > maxKwh) maxKwh = Number(y.kwh);
    });

    var ticks = niceTicks(maxKwh, 4);
    var yMax = ticks[ticks.length - 1] || 1000;

    var svg = svgEl('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart-svg',
      role: 'img',
      'aria-label': 'Jahresverbrauch Strom in kWh'
    });

    drawGridAndYAxis(svg, pad, plotW, plotH, ticks, yMax, '');

    var tip = createTooltip('Jahr berühren für genauen Verbrauch in kWh');
    var n = list.length;
    var slotW = plotW / n;
    var barW = Math.max(10, Math.min(34, slotW * 0.65));
    var labelStep = n > 12 ? 2 : 1;

    list.forEach(function (item, idx) {
      var val = Number(item.kwh) || 0;
      var h = (val / yMax) * plotH;
      var cx = pad.left + idx * slotW + slotW / 2;
      var x = cx - barW / 2;
      var y = pad.top + plotH - h;
      var isSolarEra = Number(item.year) >= 2024;
      var color = isSolarEra ? 'var(--self)' : 'var(--import-muted)';

      svg.appendChild(svgEl('rect', {
        x: x,
        y: y,
        width: barW,
        height: Math.max(2, h),
        fill: color,
        rx: 3
      }));

      if (shouldShowXLabel(idx, n, labelStep)) {
        svg.appendChild(svgEl('text', {
          x: cx,
          y: pad.top + plotH + 16,
          'text-anchor': 'middle',
          fill: 'var(--text-soft)',
          'font-size': '10.5'
        }, String(item.year)));
      }

      var hit = svgEl('rect', {
        x: pad.left + idx * slotW,
        y: pad.top,
        width: slotW,
        height: plotH + 24,
        fill: 'transparent',
        style: 'cursor:pointer'
      });
      var show = function () {
        tip.innerHTML = '<strong>Jahr ' + item.year + '</strong>: ' + fmtNum(val, 1) + ' kWh' +
          (isSolarEra ? ' <span class="badge badge-solar">mit Solar</span>' : ' <span class="badge badge-neutral">ohne Solar</span>');
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('click', show);
      svg.appendChild(hit);
    });

    container.appendChild(svg);
    container.appendChild(createLegend([
      { label: 'Vor Solar (< 2024)', color: 'var(--import-muted)' },
      { label: 'Mit Solar (ab 2024)', color: 'var(--self)' }
    ]));
    container.appendChild(tip);
  }

  function renderAmortizationChart(container, timeline) {
    container.innerHTML = '';
    if (!timeline || !timeline.hasCost || !timeline.points || !timeline.points.length) {
      return;
    }

    var points = timeline.points;
    var minMs = points[0].ms;
    var maxMs = points[points.length - 1].ms;

    // Prognose bis 0 € einzeichnen, wenn sinnvoll (bis max. 8 Jahre voraus)
    var showForecast = timeline.status === 'pending' &&
      Number.isFinite(timeline.breakEvenMs) &&
      timeline.daysRemaining !== null &&
      timeline.daysRemaining <= 365 * 8;

    if (showForecast && timeline.breakEvenMs > maxMs) {
      maxMs = timeline.breakEvenMs;
    }
    if (maxMs <= minMs) {
      maxMs = minMs + 86400000 * 30;
    }

    var minVal = 0;
    var maxVal = 0;
    points.forEach(function (pt) {
      if (pt.balance < minVal) minVal = pt.balance;
      if (pt.balance > maxVal) maxVal = pt.balance;
    });

    var W = 680;
    var H = 240;
    var pad = { top: 20, right: 32, bottom: 38, left: 60 };
    var plotW = W - pad.left - pad.right;
    var plotH = H - pad.top - pad.bottom;

    var ticks = niceRangeTicks(minVal, maxVal, 4);
    var yMin = ticks[0];
    var yMax = ticks[ticks.length - 1];
    var ySpan = (yMax - yMin) || 1;
    var xSpan = (maxMs - minMs) || 1;

    var xOf = function (ms) {
      return pad.left + ((ms - minMs) / xSpan) * plotW;
    };
    var yOf = function (val) {
      return pad.top + plotH - ((val - yMin) / ySpan) * plotH;
    };

    var svg = svgEl('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart-svg',
      role: 'img',
      'aria-label': 'Zeitlicher Verlauf der Amortisation in Euro'
    });

    drawGridAndYAxis(svg, pad, plotW, plotH, ticks, yMax, ' €', yMin);

    // 0-€-Nulllinie hervorheben (Break-Even)
    var yZero = yOf(0);
    svg.appendChild(svgEl('line', {
      x1: pad.left,
      y1: yZero,
      x2: pad.left + plotW,
      y2: yZero,
      stroke: 'var(--export)',
      'stroke-width': '1.6',
      'stroke-dasharray': '5 4',
      opacity: '0.75'
    }));

    // X-Achse: zeitproportionale Datumslabels
    var xTickCount = 5;
    for (var ti = 0; ti < xTickCount; ti++) {
      var tickMs = minMs + (ti / (xTickCount - 1)) * xSpan;
      var td = new Date(tickMs);
      var tIso = td.getUTCFullYear() + '-' +
        String(td.getUTCMonth() + 1).padStart(2, '0') + '-' +
        String(td.getUTCDate()).padStart(2, '0');
      svg.appendChild(svgEl('text', {
        x: xOf(tickMs),
        y: pad.top + plotH + 18,
        'text-anchor': ti === 0 ? 'start' : ti === xTickCount - 1 ? 'end' : 'middle',
        fill: 'var(--text-soft)',
        'font-size': '10.5'
      }, fmtShortDate(tIso)));
    }

    var coords = points.map(function (pt) {
      return { x: xOf(pt.ms), y: yOf(pt.balance), pt: pt };
    });

    var linePath = coords.map(function (c, i) {
      return (i === 0 ? 'M' : 'L') + c.x.toFixed(1) + ' ' + c.y.toFixed(1);
    }).join(' ');

    var areaPath = linePath +
      ' L' + coords[coords.length - 1].x.toFixed(1) + ' ' + yZero.toFixed(1) +
      ' L' + coords[0].x.toFixed(1) + ' ' + yZero.toFixed(1) + ' Z';

    svg.appendChild(svgEl('path', {
      d: areaPath,
      fill: 'var(--self)',
      opacity: '0.13'
    }));

    svg.appendChild(svgEl('path', {
      d: linePath,
      fill: 'none',
      stroke: 'var(--self)',
      'stroke-width': '2.6',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    }));

    // Gestrichelte Prognose-Kurve (saisonal gewichtet) bis 0 €
    var lastCoord = coords[coords.length - 1];
    if (showForecast) {
      var bx = xOf(timeline.breakEvenMs);
      if (Array.isArray(timeline.forecastPoints) && timeline.forecastPoints.length >= 2) {
        var fPath = timeline.forecastPoints.map(function (fp, fi) {
          return (fi === 0 ? 'M' : 'L') + xOf(fp.ms).toFixed(1) + ' ' + yOf(fp.balance).toFixed(1);
        }).join(' ');
        svg.appendChild(svgEl('path', {
          d: fPath,
          fill: 'none',
          stroke: 'var(--export)',
          'stroke-width': '2.2',
          'stroke-dasharray': '6 5',
          'stroke-linejoin': 'round'
        }));
      } else {
        svg.appendChild(svgEl('line', {
          x1: lastCoord.x,
          y1: lastCoord.y,
          x2: bx,
          y2: yZero,
          stroke: 'var(--export)',
          'stroke-width': '2.2',
          'stroke-dasharray': '6 5'
        }));
      }
      svg.appendChild(svgEl('circle', {
        cx: bx,
        cy: yZero,
        r: 4.8,
        fill: 'var(--bg-elevated)',
        stroke: 'var(--export)',
        'stroke-width': '2.4'
      }));
      svg.appendChild(svgEl('text', {
        x: bx,
        y: Math.max(pad.top + 12, yZero - 10),
        'text-anchor': 'end',
        fill: 'var(--export)',
        'font-size': '10.5',
        'font-weight': '700'
      }, '0 € ca. ' + fmtShortDate(timeline.breakEvenDate)));
    }

    var defaultTip = 'Saldo aktuell: ' + fmtNum(timeline.balance, 2) + ' € (Punkt berühren für Details)';
    var tip = createTooltip(defaultTip);

    coords.forEach(function (c) {
      if (c.pt.type === 'step' || c.pt.type === 'start') return;
      var isPurchase = c.pt.type === 'purchase';
      var isCredit = isPurchase && c.pt.delta > 0;
      var dotColor = isPurchase ? (isCredit ? 'var(--export)' : 'var(--import)') : 'var(--self)';

      svg.appendChild(svgEl('circle', {
        cx: c.x,
        cy: c.y,
        r: isPurchase ? 4.8 : 3.5,
        fill: dotColor,
        stroke: 'var(--bg-elevated)',
        'stroke-width': '1.5'
      }));

      var hit = svgEl('circle', {
        cx: c.x,
        cy: c.y,
        r: 12,
        fill: 'transparent',
        style: 'cursor:pointer'
      });
      var show = function () {
        var deltaText = (c.pt.delta >= 0 ? '+' : '') + fmtNum(c.pt.delta, 2) + ' €';
        if (isPurchase) {
          tip.innerHTML = '<strong>' + fmtShortDate(c.pt.date) + ' · ' + c.pt.label + '</strong>: ' +
            '<span class="' + (isCredit ? 'val-export' : 'val-import') + '">' + deltaText + '</span> · Saldo: <strong>' + fmtNum(c.pt.balance, 2) + ' €</strong>';
        } else {
          tip.innerHTML = '<strong>Bis ' + fmtShortDate(c.pt.date) + '</strong>: ' +
            '<span class="val-export">' + deltaText + '</span> · Saldo: <strong>' + fmtNum(c.pt.balance, 2) + ' €</strong>';
        }
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('click', show);
      svg.appendChild(hit);
    });

    container.appendChild(svg);
    var legendItems = [
      { label: 'Saldo (€)', color: 'var(--self)' },
      { label: 'Anlagenkauf', color: 'var(--import)' }
    ];
    if (showForecast) {
      legendItems.push({ label: 'Prognose bis 0 €', color: 'var(--export)' });
    }
    container.appendChild(createLegend(legendItems));
    container.appendChild(tip);
  }

  Solar.charts = {
    renderIntervalStackedChart: renderIntervalStackedChart,
    renderMonthlyChart: renderMonthlyChart,
    renderCumulativeSavingsChart: renderCumulativeSavingsChart,
    renderYearlyConsumptionChart: renderYearlyConsumptionChart,
    renderAmortizationChart: renderAmortizationChart
  };
})(window);
