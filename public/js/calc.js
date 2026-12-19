(function (global) {
  'use strict';

  var MS_PER_DAY = 86400000;

  // Typische monatliche Ertragsanteile Deutschland (PVGIS, Summe = 1.000)
  var DE_MONTHLY_SOLAR_SHARES = [
    0.028, 0.050, 0.090, 0.118, 0.138, 0.142,
    0.138, 0.122, 0.089, 0.050, 0.022, 0.013
  ];

  function estimateSolarForMsRange(fromMs, toMs, annualYieldKwh) {
    var annual = Number(annualYieldKwh);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs || !Number.isFinite(annual) || annual <= 0) {
      return 0;
    }
    var total = 0;
    var curMs = fromMs;
    var guard = 0;
    while (curMs < toMs && guard < 1200) {
      guard += 1;
      var d = new Date(curMs);
      var year = d.getUTCFullYear();
      var month = d.getUTCMonth();
      var monthStartMs = Date.UTC(year, month, 1, 0, 0, 0, 0);
      var nextMonthMs = Date.UTC(year, month + 1, 1, 0, 0, 0, 0);
      var daysInMonth = (nextMonthMs - monthStartMs) / MS_PER_DAY;
      var segEndMs = Math.min(toMs, nextMonthMs);
      var segDays = (segEndMs - curMs) / MS_PER_DAY;
      var share = DE_MONTHLY_SOLAR_SHARES[month] || (1 / 12);
      total += annual * share * (segDays / daysInMonth);
      curMs = segEndMs;
    }
    return total;
  }

  function estimateSolarForPeriod(fromIso, toIso, annualYieldKwh) {
    return estimateSolarForMsRange(parseDatetimeMs(fromIso), parseDatetimeMs(toIso), annualYieldKwh);
  }

  function parseDatetimeParts(dtStr) {
    if (typeof dtStr !== 'string') return null;
    var s = dtStr.trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (!m) return null;
    var year = Number(m[1]);
    var month = Number(m[2]);
    var day = Number(m[3]);
    var hour = m[4] !== undefined ? Number(m[4]) : 12;
    var minute = m[5] !== undefined ? Number(m[5]) : 0;
    var second = m[6] !== undefined ? Number(m[6]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      return null;
    }
    var ms = Date.UTC(year, month - 1, day, hour, minute, second, 0);
    var d = new Date(ms);
    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) {
      return null;
    }
    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: minute,
      second: second,
      ms: ms,
      normalized:
        m[1] + '-' + m[2] + '-' + m[3] + 'T' +
        String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0')
    };
  }

  function parseDatetimeMs(dtStr) {
    var parts = parseDatetimeParts(dtStr);
    return parts ? parts.ms : NaN;
  }

  function parseNumber(str) {
    if (typeof str === 'number') {
      return Number.isFinite(str) ? str : null;
    }
    if (str === null || str === undefined || typeof str !== 'string') {
      return null;
    }
    var s = str.trim().replace(/\u00A0/g, '').replace(/\s+/g, '');
    if (s === '') return null;

    var hasComma = s.indexOf(',') !== -1;
    var hasDot = s.indexOf('.') !== -1;
    var cleaned = s;

    if (hasComma && hasDot) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        // Deutsches Format z. B. "1.234,5"
        cleaned = s.replace(/\./g, '').replace(',', '.');
      } else {
        // Englisches Format z. B. "1,234.5"
        cleaned = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      var commaCount = (s.match(/,/g) || []).length;
      cleaned = commaCount > 1 ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (hasDot) {
      var dotCount = (s.match(/\./g) || []).length;
      if (dotCount > 1) {
        cleaned = s.replace(/\./g, '');
      }
    }

    if (!/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
      return null;
    }
    var num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function toFiniteOrNull(val) {
    if (val === null || val === undefined || val === '') return null;
    var n = typeof val === 'number' ? val : parseNumber(String(val));
    return n !== null && Number.isFinite(n) ? n : null;
  }

  function sortReadings(readings) {
    if (!Array.isArray(readings)) return [];
    return readings.slice().sort(function (a, b) {
      var ta = parseDatetimeMs(a.datetime);
      var tb = parseDatetimeMs(b.datetime);
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
        return ta - tb;
      }
      var sa = String(a.datetime || '');
      var sb = String(b.datetime || '');
      if (sa < sb) return -1;
      if (sa > sb) return 1;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }

  function tariffAt(settings, isoDate) {
    var tariffs = settings && Array.isArray(settings.tariffs) ? settings.tariffs : [];
    if (tariffs.length === 0) return 0;
    var sorted = tariffs.slice().sort(function (a, b) {
      return String(a.from || '').localeCompare(String(b.from || ''));
    });
    var dateStr = String(isoDate || '').slice(0, 10);
    var active = sorted[0];
    for (var i = 0; i < sorted.length; i++) {
      if (String(sorted[i].from || '') <= dateStr) {
        active = sorted[i];
      }
    }
    var price = Number(active && active.pricePerKwh);
    return Number.isFinite(price) ? price : 0;
  }

  function systemAt(systems, isoDate) {
    if (!Array.isArray(systems) || systems.length === 0) return null;
    var sorted = systems.slice().sort(function (a, b) {
      return String(a.from || '').localeCompare(String(b.from || ''));
    });
    var dateStr = String(isoDate || '').slice(0, 10);
    var active = null;
    for (var i = 0; i < sorted.length; i++) {
      if (String(sorted[i].from || '') <= dateStr) {
        active = sorted[i];
      }
    }
    return active;
  }

  function buildIntervalWarnings(iv) {
    var warnings = [];
    if (!(iv.days > 0)) {
      warnings.push('Zeitraum hat 0 oder negative Tage.');
    }
    if (iv.gridImport !== null && iv.gridImport < 0) {
      warnings.push('Negativer Netzbezug (Zählerstand kleiner als vorherige Ablesung).');
    }
    if (iv.gridExport !== null && iv.gridExport < 0) {
      warnings.push('Negative Einspeisung (Zählerstand kleiner als vorherige Ablesung).');
    }
    if (iv.solar !== null && iv.solar < 0) {
      warnings.push('Negativer Solarertrag.');
    }
    if (iv.selfConsumption !== null && iv.selfConsumption < 0) {
      warnings.push('Negativer Eigenverbrauch (Einspeisung größer als Solarertrag).');
    }
    if (iv.perDay.solar !== null && iv.perDay.solar > 50) {
      warnings.push('Unplausibel hoher Solarertrag (> 50 kWh/Tag).');
    }
    if (iv.perDay.gridImport !== null && iv.perDay.gridImport > 100) {
      warnings.push('Unplausibel hoher Netzbezug (> 100 kWh/Tag).');
    }
    if (iv.perDay.gridExport !== null && iv.perDay.gridExport > 50) {
      warnings.push('Unplausibel hohe Einspeisung (> 50 kWh/Tag).');
    }
    return warnings;
  }

  function resolvePreShellyDates(data) {
    var systems = data && Array.isArray(data.systems) ? data.systems : [];
    var readings = data && Array.isArray(data.readings) ? sortReadings(data.readings) : [];
    var earliestSystem = null;
    var earliestSysDate = null;
    for (var i = 0; i < systems.length; i++) {
      var s = systems[i];
      var d = s && typeof s.from === 'string' ? s.from.slice(0, 10) : '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (!earliestSysDate || d < earliestSysDate)) {
        earliestSysDate = d;
        earliestSystem = s;
      }
    }
    var earliestReadingDate = readings.length && typeof readings[0].datetime === 'string'
      ? readings[0].datetime.slice(0, 10)
      : null;
    return {
      installDate: earliestSysDate,
      meterChangeDate: earliestReadingDate && /^\d{4}-\d{2}-\d{2}$/.test(earliestReadingDate)
        ? earliestReadingDate
        : null,
      earliestSystem: earliestSystem
    };
  }

  function computeIntervals(data) {
    if (!data || !Array.isArray(data.readings) || data.readings.length < 2) {
      return [];
    }
    var sorted = sortReadings(data.readings);
    var settings = data.settings || {};
    var systems = Array.isArray(data.systems) ? data.systems : [];
    var shellyMode = settings.shellyMode === 'cumulative' ? 'cumulative' : 'period';
    var feedInTariff = Number(settings.feedInTariff);
    if (!Number.isFinite(feedInTariff)) feedInTariff = 0;

    var est = settings.preShellyEstimate;
    var estEnabled = Boolean(est && est.enabled === true && Number(est.annualYieldKwh) > 0);
    var estAnnualYield = estEnabled ? Number(est.annualYieldKwh) : 0;
    var derivedDates = resolvePreShellyDates(data);
    var estInstallDate = derivedDates.installDate;
    var estMeterDate = derivedDates.meterChangeDate;

    var intervals = [];
    for (var i = 1; i < sorted.length; i++) {
      var prev = sorted[i - 1];
      var cur = sorted[i];
      var fromMs = parseDatetimeMs(prev.datetime);
      var toMs = parseDatetimeMs(cur.datetime);
      var days = Number.isFinite(fromMs) && Number.isFinite(toMs)
        ? (toMs - fromMs) / MS_PER_DAY
        : 0;

      var prevImp = toFiniteOrNull(prev.gridImportKwh);
      var curImp = toFiniteOrNull(cur.gridImportKwh);
      var prevExp = toFiniteOrNull(prev.gridExportKwh);
      var curExp = toFiniteOrNull(cur.gridExportKwh);

      var gridImport = prevImp !== null && curImp !== null ? curImp - prevImp : null;
      var gridExport = prevExp !== null && curExp !== null ? curExp - prevExp : null;

      var prevShelly = toFiniteOrNull(prev.shellyKwh);
      var curShelly = toFiniteOrNull(cur.shellyKwh);
      var solar = null;
      if (shellyMode === 'cumulative') {
        if (curShelly !== null && prevShelly !== null) {
          solar = curShelly - prevShelly;
        }
      } else {
        if (curShelly !== null) {
          solar = curShelly;
        }
      }

      var selfConsumption = solar !== null && gridExport !== null ? solar - gridExport : null;
      var selfRate = solar !== null && solar > 0 && selfConsumption !== null
        ? selfConsumption / solar
        : null;
      var houseConsumption = selfConsumption !== null && gridImport !== null
        ? gridImport + selfConsumption
        : null;
      var autarky = houseConsumption !== null && houseConsumption > 0 && selfConsumption !== null
        ? selfConsumption / houseConsumption
        : null;

      var tariff = tariffAt(settings, prev.datetime);
      var savings = selfConsumption !== null && gridExport !== null
        ? selfConsumption * tariff + gridExport * feedInTariff
        : null;

      var sys = systemAt(systems, prev.datetime);
      var perDay = {
        gridImport: days > 0 && gridImport !== null ? gridImport / days : null,
        gridExport: days > 0 && gridExport !== null ? gridExport / days : null,
        solar: days > 0 && solar !== null ? solar / days : null,
        selfConsumption: days > 0 && selfConsumption !== null ? selfConsumption / days : null,
        houseConsumption: days > 0 && houseConsumption !== null ? houseConsumption / days : null,
        savings: days > 0 && savings !== null ? savings / days : null
      };

      var iv = {
        fromId: prev.id,
        toId: cur.id,
        from: prev.datetime,
        to: cur.datetime,
        days: days,
        systemId: sys ? sys.id : null,
        systemName: sys ? sys.name : '',
        gridImport: gridImport,
        gridExport: gridExport,
        solar: solar,
        selfConsumption: selfConsumption,
        selfRate: selfRate,
        houseConsumption: houseConsumption,
        autarky: autarky,
        savings: savings,
        perDay: perDay,
        estimated: false,
        reverseMeter: false,
        warnings: []
      };
      iv.warnings = buildIntervalWarnings(iv);
      intervals.push(iv);
    }

    if (estEnabled && estAnnualYield > 0) {
      // Erstes gemessenes Shelly-Intervall finden (nur Lücken DAVOR schätzen)
      var firstShellyStartMs = NaN;
      for (var fs = 0; fs < intervals.length; fs++) {
        if (intervals[fs].solar !== null && Number.isFinite(intervals[fs].solar)) {
          firstShellyStartMs = parseDatetimeMs(intervals[fs].from);
          break;
        }
      }

      // B) Zeitabschnitt nach Zählerwechsel, aber vor erster Shelly-Messung
      if (Number.isFinite(firstShellyStartMs)) {
        for (var e = 0; e < intervals.length; e++) {
          var cand = intervals[e];
          var candToMs = parseDatetimeMs(cand.to);
          if (cand.solar === null && Number.isFinite(candToMs) && candToMs <= firstShellyStartMs && cand.days > 0) {
            var estSolar = estimateSolarForPeriod(cand.from, cand.to, estAnnualYield);
            var estSelf = cand.gridExport !== null ? estSolar - cand.gridExport : estSolar;
            var estSelfRate = estSolar > 0 ? estSelf / estSolar : null;
            var estHouse = cand.gridImport !== null ? cand.gridImport + estSelf : null;
            var estAutarky = estHouse !== null && estHouse > 0 ? estSelf / estHouse : null;
            var estTariff = tariffAt(settings, cand.from);
            var estExp = cand.gridExport !== null ? cand.gridExport : 0;
            var estSavings = estSelf * estTariff + estExp * feedInTariff;

            cand.solar = estSolar;
            cand.selfConsumption = estSelf;
            cand.selfRate = estSelfRate;
            cand.houseConsumption = estHouse;
            cand.autarky = estAutarky;
            cand.savings = estSavings;
            cand.perDay = {
              gridImport: cand.days > 0 && cand.gridImport !== null ? cand.gridImport / cand.days : null,
              gridExport: cand.days > 0 && cand.gridExport !== null ? cand.gridExport / cand.days : null,
              solar: cand.days > 0 ? estSolar / cand.days : null,
              selfConsumption: cand.days > 0 ? estSelf / cand.days : null,
              houseConsumption: cand.days > 0 && estHouse !== null ? estHouse / cand.days : null,
              savings: cand.days > 0 ? estSavings / cand.days : null
            };
            cand.estimated = true;
            cand.reverseMeter = false;
            cand.estimateAnnualYield = estAnnualYield;
            cand.warnings = buildIntervalWarnings(cand);
          }
        }
      }

      // A) Rückwärtszähler-Phase (Startdatum Phase 1 → 1. Ablesung/Zählerwechsel): 100 % Eigenverbrauch
      var installMs = estInstallDate ? parseDatetimeMs(estInstallDate) : NaN;
      var meterMs = estMeterDate ? parseDatetimeMs(estMeterDate) : NaN;
      if (Number.isFinite(installMs) && Number.isFinite(meterMs) && installMs < meterMs) {
        var firstSys = derivedDates.earliestSystem;
        var revDays = (meterMs - installMs) / MS_PER_DAY;
        var revSolar = estimateSolarForPeriod(estInstallDate, estMeterDate, estAnnualYield);
        var revTariff = tariffAt(settings, estInstallDate);
        var revSavings = revSolar * revTariff;
        var revIv = {
          fromId: '__est_start__',
          toId: sorted[0] ? sorted[0].id : '__est_meter__',
          from: estInstallDate,
          to: estMeterDate,
          days: revDays,
          systemId: firstSys ? firstSys.id : null,
          systemName: firstSys ? firstSys.name : '800W Solar + 600W Wechselrichter',
          gridImport: null,
          gridExport: 0,
          solar: revSolar,
          selfConsumption: revSolar,
          selfRate: revSolar > 0 ? 1 : null,
          houseConsumption: null,
          autarky: null,
          savings: revSavings,
          perDay: {
            gridImport: null,
            gridExport: 0,
            solar: revDays > 0 ? revSolar / revDays : null,
            selfConsumption: revDays > 0 ? revSolar / revDays : null,
            houseConsumption: null,
            savings: revDays > 0 ? revSavings / revDays : null
          },
          estimated: true,
          reverseMeter: true,
          estimateAnnualYield: estAnnualYield,
          warnings: []
        };
        intervals.unshift(revIv);
      }
    }

    return intervals;
  }

  function computeTotals(intervals) {
    var list = Array.isArray(intervals) ? intervals : [];
    var days = 0;
    var gridImport = 0;
    var gridExport = 0;
    var solar = 0;
    var selfConsumption = 0;
    var houseConsumption = 0;
    var savings = 0;
    var solarKnownDays = 0;
    var houseKnownDays = 0;
    var houseKnownSelf = 0;
    var solarKnownGridImport = 0;
    var solarCount = 0;

    for (var i = 0; i < list.length; i++) {
      var iv = list[i];
      if (Number.isFinite(iv.days)) days += iv.days;
      if (iv.gridImport !== null && Number.isFinite(iv.gridImport)) gridImport += iv.gridImport;
      if (iv.gridExport !== null && Number.isFinite(iv.gridExport)) gridExport += iv.gridExport;

      if (iv.solar !== null && Number.isFinite(iv.solar)) {
        solarCount += 1;
        solar += iv.solar;
        if (Number.isFinite(iv.days)) solarKnownDays += iv.days;
        if (iv.selfConsumption !== null && Number.isFinite(iv.selfConsumption)) {
          selfConsumption += iv.selfConsumption;
        }
        if (iv.houseConsumption !== null && Number.isFinite(iv.houseConsumption)) {
          houseConsumption += iv.houseConsumption;
          if (Number.isFinite(iv.days)) houseKnownDays += iv.days;
          if (iv.gridImport !== null && Number.isFinite(iv.gridImport)) {
            solarKnownGridImport += iv.gridImport;
          }
          if (iv.selfConsumption !== null && Number.isFinite(iv.selfConsumption)) {
            houseKnownSelf += iv.selfConsumption;
          }
        }
        if (iv.savings !== null && Number.isFinite(iv.savings)) {
          savings += iv.savings;
        }
      }
    }

    if (solarCount === 0) {
      return {
        days: days,
        gridImport: gridImport,
        gridExport: gridExport,
        solar: null,
        selfConsumption: null,
        selfRate: null,
        houseConsumption: null,
        autarky: null,
        savings: null,
        solarKnownDays: 0,
        houseKnownDays: 0
      };
    }

    var selfRate = solar > 0 ? selfConsumption / solar : null;
    var autarkyDenom = solarKnownGridImport + houseKnownSelf;
    var autarky = autarkyDenom > 0 ? houseKnownSelf / autarkyDenom : null;

    return {
      days: days,
      gridImport: gridImport,
      gridExport: gridExport,
      solar: solar,
      selfConsumption: selfConsumption,
      selfRate: selfRate,
      houseConsumption: houseKnownDays > 0 ? houseConsumption : null,
      autarky: autarky,
      savings: savings,
      solarKnownDays: solarKnownDays,
      houseKnownDays: houseKnownDays
    };
  }

  function aggregateBySystem(data, intervals) {
    var list = Array.isArray(intervals) ? intervals : [];
    var systems = data && Array.isArray(data.systems) ? data.systems : [];
    var sysMap = {};
    var order = [];

    for (var i = 0; i < systems.length; i++) {
      var s = systems[i];
      sysMap[s.id] = { meta: s, intervals: [] };
      order.push(s.id);
    }

    for (var j = 0; j < list.length; j++) {
      var iv = list[j];
      var key = iv.systemId || '__none__';
      if (!sysMap[key]) {
        sysMap[key] = {
          meta: { id: iv.systemId || null, from: iv.from ? iv.from.slice(0, 10) : '', name: iv.systemName || 'Ohne Anlage', costEur: null },
          intervals: []
        };
        order.push(key);
      }
      sysMap[key].intervals.push(iv);
    }

    var result = [];
    for (var k = 0; k < order.length; k++) {
      var id = order[k];
      var entry = sysMap[id];
      if (!entry || entry.intervals.length === 0) continue;
      var totals = computeTotals(entry.intervals);
      var skd = totals.solarKnownDays;
      var effectiveFrom = entry.meta.from;
      var hasEstimated = false;
      for (var ei = 0; ei < entry.intervals.length; ei++) {
        var eiv = entry.intervals[ei];
        var ivFromDate = eiv.from ? eiv.from.slice(0, 10) : '';
        if (ivFromDate && (!effectiveFrom || ivFromDate < effectiveFrom)) {
          effectiveFrom = ivFromDate;
        }
        if (eiv.estimated) hasEstimated = true;
      }
      result.push({
        systemId: entry.meta.id,
        name: entry.meta.name,
        from: effectiveFrom,
        costEur: entry.meta.costEur != null ? entry.meta.costEur : null,
        hasEstimated: hasEstimated,
        days: totals.days,
        solarKnownDays: skd,
        gridImport: totals.gridImport,
        gridExport: totals.gridExport,
        solar: totals.solar,
        selfConsumption: totals.selfConsumption,
        selfRate: totals.selfRate,
        houseConsumption: totals.houseConsumption,
        autarky: totals.autarky,
        savings: totals.savings,
        gridImportPerDay: totals.days > 0 ? totals.gridImport / totals.days : null,
        gridExportPerDay: totals.days > 0 ? totals.gridExport / totals.days : null,
        solarPerDay: totals.solar !== null && skd > 0 ? totals.solar / skd : null,
        selfConsumptionPerDay: totals.selfConsumption !== null && skd > 0 ? totals.selfConsumption / skd : null,
        houseConsumptionPerDay: totals.houseConsumption !== null && skd > 0 ? totals.houseConsumption / skd : null,
        savingsPerDay: totals.savings !== null && skd > 0 ? totals.savings / skd : null
      });
    }
    return result;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function aggregateByPeriod(intervals, mode) {
    var list = Array.isArray(intervals) ? intervals : [];
    var buckets = {};

    for (var i = 0; i < list.length; i++) {
      var iv = list[i];
      if (!(iv.days > 0)) continue;
      var fromMs = parseDatetimeMs(iv.from);
      var toMs = parseDatetimeMs(iv.to);
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) continue;

      var curMs = fromMs;
      while (curMs < toMs) {
        var d = new Date(curMs);
        var year = d.getUTCFullYear();
        var month = d.getUTCMonth();
        var key = mode === 'year' ? String(year) : year + '-' + pad2(month + 1);
        var nextBoundaryMs = mode === 'year'
          ? Date.UTC(year + 1, 0, 1, 0, 0, 0, 0)
          : Date.UTC(year, month + 1, 1, 0, 0, 0, 0);

        var segEndMs = Math.min(toMs, nextBoundaryMs);
        var segDays = (segEndMs - curMs) / MS_PER_DAY;
        var share = segDays / iv.days;

        if (!buckets[key]) {
          buckets[key] = {
            key: key,
            days: 0,
            gridImport: 0,
            gridExport: 0,
            solar: 0,
            selfConsumption: 0,
            houseConsumption: 0,
            savings: 0,
            hasSolar: false
          };
        }
        var b = buckets[key];
        b.days += segDays;
        if (iv.gridImport !== null) b.gridImport += iv.gridImport * share;
        if (iv.gridExport !== null) b.gridExport += iv.gridExport * share;

        if (iv.solar !== null) {
          b.hasSolar = true;
          var solarShare = share;
          if (iv.estimated && iv.estimateAnnualYield > 0 && iv.solar > 0) {
            solarShare = estimateSolarForMsRange(curMs, segEndMs, iv.estimateAnnualYield) / iv.solar;
          }
          b.solar += iv.solar * solarShare;
          if (iv.selfConsumption !== null) b.selfConsumption += iv.selfConsumption * solarShare;
          if (iv.houseConsumption !== null) b.houseConsumption += iv.houseConsumption * share;
          if (iv.savings !== null) b.savings += iv.savings * solarShare;
        }

        curMs = segEndMs;
      }
    }

    var keys = Object.keys(buckets).sort();
    return keys.map(function (k) {
      var b = buckets[k];
      return {
        key: b.key,
        days: b.days,
        gridImport: b.gridImport,
        gridExport: b.gridExport,
        solar: b.hasSolar ? b.solar : null,
        selfConsumption: b.hasSolar ? b.selfConsumption : null,
        houseConsumption: b.hasSolar ? b.houseConsumption : null,
        savings: b.hasSolar ? b.savings : null
      };
    });
  }

  function aggregateByMonth(intervals) {
    return aggregateByPeriod(intervals, 'month');
  }

  function aggregateByYear(intervals) {
    return aggregateByPeriod(intervals, 'year');
  }

  function validateReading(data, reading) {
    var errors = [];
    var warnings = [];
    var r = reading || {};
    var readings = data && Array.isArray(data.readings) ? data.readings : [];
    var shellyMode = data && data.settings && data.settings.shellyMode === 'cumulative'
      ? 'cumulative'
      : 'period';

    var dtParts = parseDatetimeParts(r.datetime);
    if (!dtParts) {
      errors.push('Bitte ein gültiges Datum mit Uhrzeit angeben (JJJJ-MM-TTTHH:MM).');
    }

    var imp = toFiniteOrNull(r.gridImportKwh);
    var exp = toFiniteOrNull(r.gridExportKwh);
    var shellyPresent = r.shellyKwh !== null && r.shellyKwh !== undefined && String(r.shellyKwh).trim() !== '';
    var shelly = shellyPresent ? toFiniteOrNull(r.shellyKwh) : null;

    if (imp === null || imp < 0) {
      errors.push('Netzbezug (Zählerstand kWh) muss eine Zahl ≥ 0 sein.');
    }
    if (exp === null || exp < 0) {
      errors.push('Einspeisung (Zählerstand kWh) muss eine Zahl ≥ 0 sein.');
    }
    if (shellyPresent && (shelly === null || shelly < 0)) {
      errors.push('Solar (Shelly kWh) muss leer oder eine Zahl ≥ 0 sein.');
    }

    var others = readings.filter(function (item) {
      return !r.id || item.id !== r.id;
    });
    var sortedOthers = sortReadings(others);

    if (dtParts) {
      for (var i = 0; i < sortedOthers.length; i++) {
        if (parseDatetimeMs(sortedOthers[i].datetime) === dtParts.ms) {
          errors.push('Für diesen Zeitpunkt existiert bereits eine Ablesung.');
          break;
        }
      }

      var prev = null;
      var next = null;
      for (var j = 0; j < sortedOthers.length; j++) {
        var ms = parseDatetimeMs(sortedOthers[j].datetime);
        if (ms < dtParts.ms) {
          prev = sortedOthers[j];
        } else if (ms > dtParts.ms && !next) {
          next = sortedOthers[j];
        }
      }

      if (prev) {
        if (imp !== null && imp < prev.gridImportKwh) {
          errors.push(
            'Netzbezug (' + imp + ' kWh) ist kleiner als die vorherige Ablesung (' + prev.gridImportKwh + ' kWh).'
          );
        }
        if (exp !== null && exp < prev.gridExportKwh) {
          errors.push(
            'Einspeisung (' + exp + ' kWh) ist kleiner als die vorherige Ablesung (' + prev.gridExportKwh + ' kWh).'
          );
        }
        if (shellyMode === 'cumulative' && shelly !== null && prev.shellyKwh != null && shelly < prev.shellyKwh) {
          errors.push(
            'Kumulativer Shelly-Stand (' + shelly + ' kWh) ist kleiner als die vorherige Ablesung (' + prev.shellyKwh + ' kWh).'
          );
        }
      }

      if (next) {
        if (imp !== null && imp > next.gridImportKwh) {
          errors.push(
            'Netzbezug (' + imp + ' kWh) ist größer als die nachfolgende Ablesung (' + next.gridImportKwh + ' kWh).'
          );
        }
        if (exp !== null && exp > next.gridExportKwh) {
          errors.push(
            'Einspeisung (' + exp + ' kWh) ist größer als die nachfolgende Ablesung (' + next.gridExportKwh + ' kWh).'
          );
        }
        if (shellyMode === 'cumulative' && shelly !== null && next.shellyKwh != null && shelly > next.shellyKwh) {
          errors.push(
            'Kumulativer Shelly-Stand (' + shelly + ' kWh) ist größer als die nachfolgende Ablesung (' + next.shellyKwh + ' kWh).'
          );
        }
      }

      if (errors.length === 0) {
        var draftId = r.id || '__validate__';
        var draftReading = {
          id: draftId,
          datetime: dtParts.normalized,
          gridImportKwh: imp,
          gridExportKwh: exp,
          shellyKwh: shelly,
          note: r.note || ''
        };
        var tempData = {
          version: data ? data.version : 1,
          settings: data ? data.settings : {},
          systems: data ? data.systems : [],
          readings: sortedOthers.concat([draftReading])
        };
        var ivs = computeIntervals(tempData);
        for (var k = 0; k < ivs.length; k++) {
          if (ivs[k].toId === draftId || ivs[k].fromId === draftId) {
            for (var w = 0; w < ivs[k].warnings.length; w++) {
              if (warnings.indexOf(ivs[k].warnings[w]) === -1) {
                warnings.push(ivs[k].warnings[w]);
              }
            }
          }
        }
      }
    }

    return { errors: errors, warnings: warnings };
  }

  function previewInterval(data, draft) {
    var validation = validateReading(data, draft);
    var d = draft || {};
    var dtParts = parseDatetimeParts(d.datetime);
    if (!dtParts) {
      return { interval: null, warnings: validation.warnings, errors: validation.errors };
    }

    var imp = toFiniteOrNull(d.gridImportKwh);
    var exp = toFiniteOrNull(d.gridExportKwh);
    var shellyPresent = d.shellyKwh !== null && d.shellyKwh !== undefined && String(d.shellyKwh).trim() !== '';
    var shelly = shellyPresent ? toFiniteOrNull(d.shellyKwh) : null;

    if (imp === null || exp === null) {
      return { interval: null, warnings: validation.warnings, errors: validation.errors };
    }

    var readings = data && Array.isArray(data.readings) ? data.readings : [];
    var previewId = d.id || '__preview__';
    var filtered = readings.filter(function (item) {
      return !d.id || item.id !== d.id;
    });
    filtered.push({
      id: previewId,
      datetime: dtParts.normalized,
      gridImportKwh: imp,
      gridExportKwh: exp,
      shellyKwh: shelly,
      note: d.note || ''
    });

    var ivs = computeIntervals({
      version: data ? data.version : 1,
      settings: data ? data.settings : {},
      systems: data ? data.systems : [],
      readings: filtered
    });

    var target = null;
    for (var i = 0; i < ivs.length; i++) {
      if (ivs[i].toId === previewId) {
        target = ivs[i];
        break;
      }
    }

    var combinedWarnings = validation.warnings.slice();
    if (target && Array.isArray(target.warnings)) {
      for (var w = 0; w < target.warnings.length; w++) {
        if (combinedWarnings.indexOf(target.warnings[w]) === -1) {
          combinedWarnings.push(target.warnings[w]);
        }
      }
    }

    return {
      interval: target,
      warnings: combinedWarnings,
      errors: validation.errors
    };
  }

  function systemTotalCost(sys) {
    if (!sys || typeof sys !== 'object') return null;
    if (Array.isArray(sys.costItems) && sys.costItems.length > 0) {
      var sum = 0;
      var hasItem = false;
      for (var i = 0; i < sys.costItems.length; i++) {
        var item = sys.costItems[i];
        if (!item) continue;
        var amount = toFiniteOrNull(item.amountEur);
        if (amount !== null) {
          hasItem = true;
          sum += amount;
        }
      }
      if (hasItem) return sum;
    }
    var legacy = toFiniteOrNull(sys.costEur);
    return legacy !== null ? legacy : null;
  }

  function amortization(data, totals) {
    var systems = data && Array.isArray(data.systems) ? data.systems : [];
    var investSum = 0;
    var hasCost = false;
    for (var i = 0; i < systems.length; i++) {
      var num = systemTotalCost(systems[i]);
      if (num !== null && Number.isFinite(num)) {
        hasCost = true;
        investSum += num;
      }
    }
    var savings = totals && totals.savings !== null && Number.isFinite(totals.savings)
      ? totals.savings
      : null;

    if (!hasCost) {
      return {
        invest: null,
        savings: savings,
        percent: null
      };
    }

    var percent = savings === null
      ? null
      : (investSum > 0 ? (savings / investSum) * 100 : 100);
    return {
      invest: investSum,
      savings: savings,
      percent: percent
    };
  }

  function formatUtcIsoDate(ms) {
    var d = new Date(ms);
    var y = d.getUTCFullYear();
    var m = String(d.getUTCMonth() + 1).padStart(2, '0');
    var day = String(d.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function computeAmortizationTimeline(data, intervals) {
    var systems = data && Array.isArray(data.systems) ? data.systems : [];
    var ivList = Array.isArray(intervals) ? intervals : [];
    var events = [];
    var hasCost = false;

    for (var i = 0; i < systems.length; i++) {
      var s = systems[i];
      var cost = systemTotalCost(s);
      var sDate = String((s && s.from) || '').slice(0, 10);
      var sMs = parseDatetimeMs(sDate);
      if (cost !== null && Number.isFinite(cost) && Number.isFinite(sMs)) {
        hasCost = true;
        events.push({
          type: 'purchase',
          ms: sMs,
          date: sDate,
          delta: -cost,
          label: s.name || 'Anlagenkauf',
          sortOrder: 1
        });
      }
    }

    var solarKnownDays = 0;
    var lastSolarMs = NaN;
    for (var j = 0; j < ivList.length; j++) {
      var iv = ivList[j];
      var toDate = String(iv.to || '').slice(0, 10);
      var fromDate = String(iv.from || '').slice(0, 10);
      var toMs = parseDatetimeMs(toDate);
      if (iv.savings !== null && iv.savings !== undefined && Number.isFinite(iv.savings) && Number.isFinite(toMs)) {
        if (Number.isFinite(iv.days) && iv.days > 0) {
          solarKnownDays += iv.days;
        }
        if (!Number.isFinite(lastSolarMs) || toMs > lastSolarMs) {
          lastSolarMs = toMs;
        }
        events.push({
          type: 'savings',
          ms: toMs,
          date: toDate,
          fromDate: fromDate,
          delta: iv.savings,
          label: 'Ersparnis (' + fromDate + ' → ' + toDate + ')',
          sortOrder: 0
        });
      }
    }

    if (!hasCost) {
      return {
        hasCost: false,
        points: [],
        totalInvest: 0,
        totalSavings: 0,
        balance: 0,
        projectedAnnualSavings: null,
        avgSavingsPerDay: null,
        forecastBasis: null,
        forecastPoints: [],
        daysRemaining: null,
        breakEvenDate: null,
        breakEvenMs: null,
        status: 'no_cost'
      };
    }

    events.sort(function (a, b) {
      if (a.ms !== b.ms) return a.ms - b.ms;
      return a.sortOrder - b.sortOrder;
    });

    var points = [];
    var balance = 0;
    var totalInvest = 0;
    var totalSavings = 0;
    var lastCrossedUpDate = null;

    for (var k = 0; k < events.length; k++) {
      var ev = events[k];
      if (ev.type === 'purchase') {
        points.push({
          ms: ev.ms,
          date: ev.date,
          balance: balance,
          type: 'step',
          delta: 0,
          label: ev.label
        });
        var prevBal = balance;
        balance += ev.delta;
        totalInvest += -ev.delta;
        if (prevBal < 0 && balance >= 0) {
          lastCrossedUpDate = ev.date;
        } else if (balance < 0) {
          lastCrossedUpDate = null;
        }
        points.push({
          ms: ev.ms,
          date: ev.date,
          balance: balance,
          type: 'purchase',
          delta: ev.delta,
          label: ev.label
        });
      } else {
        if (points.length === 0 && ev.fromDate) {
          var fMs = parseDatetimeMs(ev.fromDate);
          if (Number.isFinite(fMs)) {
            points.push({
              ms: fMs,
              date: ev.fromDate,
              balance: 0,
              type: 'start',
              delta: 0,
              label: 'Start'
            });
          }
        }
        var beforeSav = balance;
        balance += ev.delta;
        totalSavings += ev.delta;
        if (beforeSav < 0 && balance >= 0) {
          lastCrossedUpDate = ev.date;
        } else if (balance < 0) {
          lastCrossedUpDate = null;
        }
        points.push({
          ms: ev.ms,
          date: ev.date,
          balance: balance,
          type: 'savings',
          delta: ev.delta,
          label: ev.label
        });
      }
    }

    var lastPt = points[points.length - 1];
    var anchorMs = lastPt ? lastPt.ms : Date.now();
    if (Number.isFinite(lastSolarMs) && lastSolarMs > anchorMs) {
      anchorMs = lastSolarMs;
    }

    // Zukünftige Sparrate ausschließlich aus real gemessenen Intervallen
    // der aktuellen (neuesten) Anlage, saisonbereinigt über das PVGIS-Profil.
    var latestSys = null;
    var latestSysFrom = '';
    for (var ls = 0; ls < systems.length; ls++) {
      var lsf = String((systems[ls] && systems[ls].from) || '').slice(0, 10);
      if (!latestSys || lsf > latestSysFrom) {
        latestSys = systems[ls];
        latestSysFrom = lsf;
      }
    }

    function calcSeasonalRate(list) {
      var sav = 0;
      var dSum = 0;
      var pvgisYears = 0;
      for (var ri = 0; ri < list.length; ri++) {
        var rIv = list[ri];
        if (rIv.savings === null || rIv.savings === undefined || !Number.isFinite(rIv.savings)) continue;
        if (!Number.isFinite(rIv.days) || rIv.days <= 0) continue;
        var share = estimateSolarForPeriod(rIv.from, rIv.to, 1);
        sav += rIv.savings;
        dSum += rIv.days;
        pvgisYears += share;
      }
      return { savings: sav, days: dSum, pvgisYears: pvgisYears };
    }

    var realSolarIvs = ivList.filter(function (iv) {
      return !iv.estimated && iv.savings !== null && Number.isFinite(iv.savings) && iv.days > 0;
    });
    var currentSysReal = latestSys
      ? realSolarIvs.filter(function (iv) { return iv.systemId === latestSys.id; })
      : [];
    var allSolarIvs = ivList.filter(function (iv) {
      return iv.savings !== null && Number.isFinite(iv.savings) && iv.days > 0;
    });

    var projectedAnnualSavings = null;
    var forecastBasis = null;

    var curRate = calcSeasonalRate(currentSysReal);
    if (curRate.days >= 30 && curRate.pvgisYears >= 0.08 && curRate.savings > 0) {
      projectedAnnualSavings = curRate.savings / curRate.pvgisYears;
      forecastBasis = 'current_system';
    } else {
      var measRate = calcSeasonalRate(realSolarIvs);
      if (measRate.days > 0 && measRate.pvgisYears > 0 && measRate.savings > 0) {
        projectedAnnualSavings = measRate.savings / measRate.pvgisYears;
        forecastBasis = 'measured';
      } else {
        var allRate = calcSeasonalRate(allSolarIvs);
        if (allRate.days > 0 && allRate.pvgisYears > 0 && allRate.savings > 0) {
          projectedAnnualSavings = allRate.savings / allRate.pvgisYears;
          forecastBasis = 'all';
        }
      }
    }

    var avgSavingsPerDay = projectedAnnualSavings !== null
      ? projectedAnnualSavings / 365.25
      : null;

    var status = 'no_rate';
    var daysRemaining = null;
    var breakEvenMs = null;
    var breakEvenDate = null;
    var forecastPoints = [];

    if (balance >= 0) {
      status = 'amortized';
      daysRemaining = 0;
      breakEvenDate = lastCrossedUpDate || (lastPt ? lastPt.date : null);
      breakEvenMs = breakEvenDate ? parseDatetimeMs(breakEvenDate) : null;
    } else if (projectedAnnualSavings !== null && projectedAnnualSavings > 0) {
      status = 'pending';
      var curMs = anchorMs;
      var curBal = balance;
      forecastPoints.push({ ms: curMs, date: formatUtcIsoDate(curMs), balance: curBal });
      for (var mStep = 0; mStep < 240; mStep++) {
        var dt = new Date(curMs);
        var yr = dt.getUTCFullYear();
        var mo = dt.getUTCMonth();
        var mStartMs = Date.UTC(yr, mo, 1, 0, 0, 0, 0);
        var nextMMs = Date.UTC(yr, mo + 1, 1, 0, 0, 0, 0);
        var dim = (nextMMs - mStartMs) / MS_PER_DAY;
        var segMs = nextMMs - curMs;
        var segDays = segMs / MS_PER_DAY;
        var segEur = projectedAnnualSavings * (DE_MONTHLY_SOLAR_SHARES[mo] || (1 / 12)) * (segDays / dim);
        if (curBal + segEur >= 0 && segEur > 0) {
          var frac = (-curBal) / segEur;
          var hitMs = curMs + segMs * frac;
          breakEvenMs = hitMs;
          breakEvenDate = formatUtcIsoDate(hitMs);
          daysRemaining = Math.max(1, Math.round((hitMs - anchorMs) / MS_PER_DAY));
          forecastPoints.push({ ms: hitMs, date: breakEvenDate, balance: 0 });
          break;
        }
        curBal += segEur;
        curMs = nextMMs;
        forecastPoints.push({ ms: curMs, date: formatUtcIsoDate(curMs), balance: curBal });
      }
      if (!breakEvenDate && avgSavingsPerDay > 0) {
        daysRemaining = Math.ceil((-balance) / avgSavingsPerDay);
        breakEvenMs = anchorMs + daysRemaining * MS_PER_DAY;
        breakEvenDate = formatUtcIsoDate(breakEvenMs);
      }
    }

    return {
      hasCost: true,
      points: points,
      totalInvest: totalInvest,
      totalSavings: totalSavings,
      balance: balance,
      solarKnownDays: solarKnownDays,
      projectedAnnualSavings: projectedAnnualSavings,
      avgSavingsPerDay: avgSavingsPerDay,
      forecastBasis: forecastBasis,
      forecastPoints: forecastPoints,
      daysRemaining: daysRemaining,
      breakEvenDate: breakEvenDate,
      breakEvenMs: breakEvenMs,
      status: status
    };
  }

  global.Solar = global.Solar || {};
  global.Solar.calc = {
    computeIntervals: computeIntervals,
    computeTotals: computeTotals,
    aggregateBySystem: aggregateBySystem,
    aggregateByMonth: aggregateByMonth,
    aggregateByYear: aggregateByYear,
    validateReading: validateReading,
    previewInterval: previewInterval,
    tariffAt: tariffAt,
    systemAt: systemAt,
    parseNumber: parseNumber,
    systemTotalCost: systemTotalCost,
    amortization: amortization,
    computeAmortizationTimeline: computeAmortizationTimeline,
    estimateSolarForPeriod: estimateSolarForPeriod,
    resolvePreShellyDates: resolvePreShellyDates,
    sortReadings: sortReadings,
    parseDatetimeMs: parseDatetimeMs
  };
})(window);
