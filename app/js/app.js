(function (global) {
  'use strict';

  var Solar = global.Solar = global.Solar || {};

  var state = {
    data: null,
    intervals: [],
    totals: null,
    systemsAgg: [],
    monthlyAgg: [],
    amort: null,
    activeTab: 'erfassen',
    verlaufView: 'both',
    toastTimer: null
  };

  /* ---------- Utilities ---------- */

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function todayIsoDate() {
    var d = new Date();
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function fmtDateTime(iso) {
    return fmtDate(iso);
  }

  function fmtDate(iso) {
    if (!iso) return '–';
    var d = iso.slice(0, 10).split('-');
    return d.length === 3 ? d[2] + '.' + d[1] + '.' + d[0] : iso;
  }

  function fmtNum(val, decimals) {
    if (val === null || val === undefined || isNaN(val)) return '–';
    var d = decimals === undefined ? 1 : decimals;
    return Number(val).toLocaleString('de-DE', {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  function fmtIntOrDec(val) {
    if (val === null || val === undefined || isNaN(val)) return '–';
    var n = Number(val);
    var isWhole = Math.abs(n - Math.round(n)) < 0.0005;
    return n.toLocaleString('de-DE', {
      minimumFractionDigits: isWhole ? 0 : 1,
      maximumFractionDigits: 2
    });
  }

  function fmtKwh(val, decimals) {
    if (val === null || val === undefined || isNaN(val)) return '–';
    return fmtNum(val, decimals === undefined ? 1 : decimals) + ' kWh';
  }

  function fmtEur(val) {
    if (val === null || val === undefined || isNaN(val)) return '–';
    return fmtNum(val, 2) + ' €';
  }

  function fmtPct(val) {
    if (val === null || val === undefined || isNaN(val)) return '–';
    return fmtNum(val * 100, 1) + ' %';
  }

  function showToast(msg, isError) {
    var region = $('toast-region');
    if (!region) return;
    region.innerHTML = '';
    var el = document.createElement('div');
    el.className = 'toast' + (isError ? ' toast-error' : '');
    el.textContent = msg;
    region.appendChild(el);
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      region.innerHTML = '';
    }, 3200);
  }

  function sortedReadings() {
    if (Solar.calc && typeof Solar.calc.sortReadings === 'function') {
      return Solar.calc.sortReadings(state.data && state.data.readings ? state.data.readings : []);
    }
    var list = (state.data && state.data.readings) ? state.data.readings.slice() : [];
    list.sort(function (a, b) {
      return String(a.datetime).localeCompare(String(b.datetime));
    });
    return list;
  }

  function activeSystemForDate(isoDate) {
    if (Solar.calc && typeof Solar.calc.systemAt === 'function') {
      return Solar.calc.systemAt(state.data && state.data.systems ? state.data.systems : [], isoDate);
    }
    return null;
  }

  /* ---------- Theme & PWA ---------- */

  function initTheme() {
    var saved = null;
    try {
      saved = global.localStorage.getItem('solar-theme');
    } catch (e) { /* ignore */ }
    var prefersDark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'), false);

    var btn = $('theme-toggle');
    if (btn) {
      btn.addEventListener('click', function () {
        var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(cur === 'dark' ? 'light' : 'dark', true);
      });
    }
  }

  function applyTheme(theme, persist) {
    document.documentElement.setAttribute('data-theme', theme);
    var icon = $('theme-icon');
    if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
    if (persist) {
      try {
        global.localStorage.setItem('solar-theme', theme);
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------- Core State Sync ---------- */

  function recompute() {
    if (!state.data || !Solar.calc) return;
    state.intervals = Solar.calc.computeIntervals(state.data);
    state.totals = Solar.calc.computeTotals(state.intervals);
    state.systemsAgg = Solar.calc.aggregateBySystem(state.data, state.intervals);
    state.monthlyAgg = Solar.calc.aggregateByMonth(state.intervals);
    state.amort = Solar.calc.amortization(state.data, state.totals);
    updateHeader();
  }

  function updateHeader() {
    var readings = sortedReadings();
    var latestDate = readings.length ? readings[readings.length - 1].datetime : todayIsoDate();
    var sys = activeSystemForDate(latestDate);
    var sysEl = $('header-system-name');
    if (sysEl) {
      sysEl.textContent = sys ? sys.name : 'Solar-Anlage';
    }

    var badge = $('storage-badge');
    if (badge) {
      badge.textContent = 'Lokal';
      badge.title = 'Daten werden lokal im Browser gespeichert';
    }

    var storageInfo = $('settings-storage-info');
    if (storageInfo) {
      storageInfo.textContent = 'Speicherort: Browser-Speicher (localStorage). Bitte regelmäßig über „Export JSON“ sichern.';
    }
  }

  function persistAndRefresh(toastMsg, nextData) {
    var target = nextData || state.data;
    return Promise.resolve(Solar.store.saveData(target)).then(function (saved) {
      if (saved) state.data = saved;
      recompute();
      renderActiveTab();
      if (toastMsg) showToast(toastMsg);
    }).catch(function (err) {
      showToast('Fehler beim Speichern: ' + (err && err.message ? err.message : err), true);
      throw err;
    });
  }

  /* ---------- Navigation ---------- */

  function initTabs() {
    var buttons = document.querySelectorAll('.tab-btn');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-tab') === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      var active = panel.id === 'tab-' + tabId;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });
    renderActiveTab();
  }

  function renderActiveTab() {
    if (!state.data) return;
    if (state.activeTab === 'erfassen') renderErfassen();
    else if (state.activeTab === 'uebersicht') renderUebersicht();
    else if (state.activeTab === 'verlauf') renderVerlauf();
    else if (state.activeTab === 'einstellungen') renderEinstellungen();
  }

  /* ---------- TAB 1: ERFASSEN ---------- */

  function initErfassen() {
    var dtInput = $('input-datetime');
    if (dtInput && !dtInput.value) {
      dtInput.value = todayIsoDate();
    }

    var btnNow = $('btn-now');
    if (btnNow) {
      btnNow.addEventListener('click', function () {
        $('input-datetime').value = todayIsoDate();
        renderErfassen();
      });
    }

    ['input-datetime'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('input', renderErfassen);
        el.addEventListener('change', renderErfassen);
      }
    });

    ['input-import', 'input-export', 'input-shelly', 'input-note'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('input', updateErfassenPreview);
        el.addEventListener('change', updateErfassenPreview);
      }
    });

    var form = $('reading-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        handleSaveReading();
      });
    }
  }

  function findPreviousReading(dateStr) {
    var list = sortedReadings();
    if (!list.length) return null;
    var targetDate = String(dateStr || '').slice(0, 10);
    if (!targetDate) return list[list.length - 1];
    var prev = null;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].datetime || '').slice(0, 10) < targetDate) prev = list[i];
    }
    return prev || list[list.length - 1];
  }

  function daysBetweenDates(fromIso, toIso) {
    if (!Solar.calc || typeof Solar.calc.parseDatetimeMs !== 'function') return null;
    var a = Solar.calc.parseDatetimeMs(String(fromIso || '').slice(0, 10));
    var b = Solar.calc.parseDatetimeMs(String(toIso || '').slice(0, 10));
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return (b - a) / 86400000;
  }

  function renderErfassen() {
    var mode = state.data.settings && state.data.settings.shellyMode === 'cumulative' ? 'cumulative' : 'period';
    var pill = $('shelly-mode-pill');
    if (pill) {
      pill.textContent = mode === 'cumulative' ? 'Shelly: Gesamtzähler' : 'Shelly: Zeitraum';
    }

    var dt = ($('input-datetime').value || todayIsoDate()).slice(0, 10);
    var prev = findPreviousReading(dt);
    var periodDays = prev && dt ? daysBetweenDates(prev.datetime, dt) : null;
    var hintBox = $('last-reading-hint');
    if (hintBox) {
      if (prev) {
        var periodHtml = '';
        if (periodDays !== null) {
          if (periodDays > 0) {
            periodHtml = '<div class="hint-period">Gültiger Zeitraum: <strong>' +
              escapeHtml(fmtDate(prev.datetime)) + ' → ' + escapeHtml(fmtDate(dt)) +
              '</strong> (' + fmtIntOrDec(periodDays) + ' Tage)</div>';
          } else if (periodDays === 0) {
            periodHtml = '<div class="hint-period hint-period-warn">Gleiches Datum wie letzte Ablesung – bitte anderes Datum wählen.</div>';
          }
        }
        hintBox.innerHTML =
          '<div class="hint-title">Letzte Ablesung (' + escapeHtml(fmtDate(prev.datetime)) + ')</div>' +
          '<div class="hint-values">' +
            '<span>Netzbezug: <strong>' + fmtIntOrDec(prev.gridImportKwh) + ' kWh</strong></span>' +
            '<span>Einspeisung: <strong>' + fmtIntOrDec(prev.gridExportKwh) + ' kWh</strong></span>' +
            (prev.shellyKwh !== null && prev.shellyKwh !== undefined
              ? '<span>Shelly: <strong>' + fmtIntOrDec(prev.shellyKwh) + ' kWh</strong></span>'
              : '') +
          '</div>' +
          periodHtml;
      } else {
        hintBox.innerHTML = '<div class="hint-title">Erste Ablesung</div><div class="hint-values">Noch keine früheren Zählerstände vorhanden.</div>';
      }
    }

    var hintImp = $('hint-import');
    var hintExp = $('hint-export');
    var hintSh = $('hint-shelly');
    if (hintImp) hintImp.textContent = prev ? 'Vorher: ' + fmtIntOrDec(prev.gridImportKwh) + ' kWh' : 'Erster Zählerstand';
    if (hintExp) hintExp.textContent = prev ? 'Vorher: ' + fmtIntOrDec(prev.gridExportKwh) + ' kWh' : 'Erster Zählerstand';
    if (hintSh) {
      hintSh.textContent = mode === 'cumulative'
        ? (prev && prev.shellyKwh !== null && prev.shellyKwh !== undefined
            ? 'Fortlaufender Zähler (Vorher: ' + fmtIntOrDec(prev.shellyKwh) + ' kWh)'
            : 'Fortlaufender Shelly-Gesamtzähler (leer = unbekannt)')
        : (prev && periodDays !== null && periodDays > 0
            ? 'Ertrag im Zeitraum ' + fmtDate(prev.datetime) + ' – ' + fmtDate(dt) + ' (' + fmtIntOrDec(periodDays) + ' Tage) · leer = unbekannt'
            : 'Ertrag seit letzter Ablesung (leer = unbekannt)');
    }

    updateErfassenPreview();
  }

  function parseDraftFromForm() {
    var dt = ($('input-datetime').value || '').trim();
    var rawImp = ($('input-import').value || '').trim();
    var rawExp = ($('input-export').value || '').trim();
    var rawSh = ($('input-shelly').value || '').trim();
    var note = ($('input-note').value || '').trim();

    var imp = rawImp === '' ? null : Solar.calc.parseNumber(rawImp);
    var exp = rawExp === '' ? null : Solar.calc.parseNumber(rawExp);
    var sh = rawSh === '' ? null : Solar.calc.parseNumber(rawSh);

    var parseErrors = [];
    if (!dt) parseErrors.push('Bitte ein Ablesedatum angeben.');
    if (rawImp !== '' && imp === null) parseErrors.push('Netzbezug ist keine gültige Zahl.');
    if (rawExp !== '' && exp === null) parseErrors.push('Einspeisung ist keine gültige Zahl.');
    if (rawSh !== '' && sh === null) parseErrors.push('Solarertrag (Shelly) ist keine gültige Zahl.');

    return {
      hasRequiredInputs: dt !== '' && rawImp !== '' && rawExp !== '' && imp !== null && exp !== null,
      rawEmpty: rawImp === '' && rawExp === '' && rawSh === '',
      parseErrors: parseErrors,
      draft: {
        datetime: dt,
        gridImportKwh: imp,
        gridExportKwh: exp,
        shellyKwh: sh,
        note: note
      }
    };
  }

  function uniqueStrings(arr) {
    var seen = {};
    var out = [];
    (arr || []).forEach(function (item) {
      if (item && !seen[item]) {
        seen[item] = true;
        out.push(item);
      }
    });
    return out;
  }

  function updateErfassenPreview() {
    var parsed = parseDraftFromForm();
    var msgWrap = $('form-messages');
    var prevWrap = $('preview-content');
    var prevSub = $('preview-subtitle');
    var saveBtn = $('btn-save-reading');

    msgWrap.innerHTML = '';

    if (parsed.rawEmpty) {
      prevSub.textContent = 'Werte eingeben, um das Intervall zu berechnen';
      prevWrap.className = 'preview-empty';
      prevWrap.innerHTML = '<p>Sobald Netzbezug und Einspeisung eingegeben sind, siehst du hier sofort Zeitraum, Eigenverbrauch, Autarkie und Ersparnis.</p>';
      saveBtn.disabled = false;
      return;
    }

    if (parsed.parseErrors.length) {
      parsed.parseErrors.forEach(function (err) {
        var d = document.createElement('div');
        d.className = 'alert alert-error';
        d.textContent = err;
        msgWrap.appendChild(d);
      });
      prevSub.textContent = 'Bitte Eingaben prüfen';
      prevWrap.className = 'preview-empty';
      prevWrap.innerHTML = '<p>Vorschau verfügbar, sobald gültige Zahlen eingetragen sind.</p>';
      saveBtn.disabled = true;
      return;
    }

    if (!parsed.hasRequiredInputs) {
      prevSub.textContent = 'Netzbezug und Einspeisung eingeben';
      prevWrap.className = 'preview-empty';
      prevWrap.innerHTML = '<p>Für die Vorschau werden beide Zählerstände (Netzbezug &amp; Einspeisung) benötigt.</p>';
      saveBtn.disabled = false;
      return;
    }

    var valRes = Solar.calc.validateReading(state.data, parsed.draft);
    var prevRes = Solar.calc.previewInterval(state.data, parsed.draft);
    var errors = uniqueStrings(valRes && valRes.errors);
    var warnings = uniqueStrings([].concat(valRes && valRes.warnings || [], prevRes && prevRes.warnings || []));

    errors.forEach(function (err) {
      var d = document.createElement('div');
      d.className = 'alert alert-error';
      d.textContent = err;
      msgWrap.appendChild(d);
    });

    warnings.forEach(function (w) {
      var d = document.createElement('div');
      d.className = 'alert alert-warning';
      d.textContent = '⚠ ' + w;
      msgWrap.appendChild(d);
    });

    saveBtn.disabled = errors.length > 0;

    var iv = prevRes && prevRes.interval;
    if (!iv) {
      prevSub.textContent = 'Erste Ablesung (noch kein Intervall)';
      prevWrap.className = 'preview-empty';
      prevWrap.innerHTML = '<p>Dies ist die erste Ablesung – ab der zweiten Ablesung werden Verbrauch, Autarkie und Ersparnis berechnet.</p>';
      return;
    }

    prevSub.textContent = 'Zeitraum: ' + fmtDate(iv.from) + ' → ' + fmtDate(iv.to) + ' (' + fmtIntOrDec(iv.days) + ' Tage) · ' + (iv.systemName || '');
    prevWrap.className = 'preview-metrics';
    prevWrap.innerHTML =
      metricBox('Netzbezug', '+' + fmtKwh(iv.gridImport, 1), fmtNum(iv.perDay && iv.perDay.gridImport, 2) + ' kWh/Tag', 'val-import') +
      metricBox('Einspeisung', '+' + fmtKwh(iv.gridExport, 1), fmtNum(iv.perDay && iv.perDay.gridExport, 2) + ' kWh/Tag', 'val-export') +
      metricBox('Solarertrag', iv.solar === null ? 'unbekannt' : fmtKwh(iv.solar, 1), iv.solar === null ? 'Shelly leer' : fmtNum(iv.perDay && iv.perDay.solar, 2) + ' kWh/Tag', 'val-solar') +
      metricBox('Eigenverbrauch', iv.selfConsumption === null ? '–' : fmtKwh(iv.selfConsumption, 1), 'Quote: ' + fmtPct(iv.selfRate), 'val-self') +
      metricBox('Hausverbrauch', iv.houseConsumption === null ? '–' : fmtKwh(iv.houseConsumption, 1), fmtNum(iv.perDay && iv.perDay.houseConsumption, 2) + ' kWh/Tag', '') +
      metricBox('Autarkie', fmtPct(iv.autarky), 'Selbstversorgung', 'val-self') +
      metricBox('Ersparnis', fmtEur(iv.savings), fmtNum(iv.perDay && iv.perDay.savings, 2) + ' €/Tag', 'val-export') +
      metricBox('Zeitraum', fmtIntOrDec(iv.days) + ' Tage', fmtDate(iv.from) + ' → ' + fmtDate(iv.to), '');
  }

  function metricBox(label, value, sub, valClass) {
    return '<div class="metric-box">' +
      '<div class="metric-box-label">' + escapeHtml(label) + '</div>' +
      '<div class="metric-box-val ' + (valClass || '') + '">' + escapeHtml(value) + '</div>' +
      '<div class="metric-box-sub">' + escapeHtml(sub) + '</div>' +
    '</div>';
  }

  function handleSaveReading() {
    var parsed = parseDraftFromForm();
    if (!parsed.hasRequiredInputs || parsed.parseErrors.length) {
      var msgWrap = $('form-messages');
      msgWrap.innerHTML = '';
      var errs = parsed.parseErrors.length ? parsed.parseErrors : ['Bitte Netzbezug und Einspeisung als gültige Zahlen eingeben.'];
      errs.forEach(function (err) {
        var d = document.createElement('div');
        d.className = 'alert alert-error';
        d.textContent = err;
        msgWrap.appendChild(d);
      });
      return;
    }

    var valRes = Solar.calc.validateReading(state.data, parsed.draft);
    if (valRes && valRes.errors && valRes.errors.length) {
      updateErfassenPreview();
      return;
    }

    var newReading = {
      id: 'r-' + Date.now(),
      datetime: parsed.draft.datetime,
      gridImportKwh: parsed.draft.gridImportKwh,
      gridExportKwh: parsed.draft.gridExportKwh,
      shellyKwh: parsed.draft.shellyKwh,
      note: parsed.draft.note
    };

    var nextData = cloneDeep(state.data);
    nextData.readings.push(newReading);
    nextData.readings = Solar.calc.sortReadings(nextData.readings);

    persistAndRefresh('Ablesung gespeichert', nextData).then(function () {
      $('input-import').value = '';
      $('input-export').value = '';
      $('input-shelly').value = '';
      $('input-note').value = '';
      $('input-datetime').value = todayIsoDate();
      renderErfassen();
    }).catch(function () { /* toast already shown */ });
  }

  /* ---------- TAB 2: ÜBERSICHT ---------- */

  function renderUebersicht() {
    var t = state.totals || {};
    var readings = sortedReadings();
    var latest = readings.length ? readings[readings.length - 1] : null;
    var daysSince = null;
    if (latest && latest.datetime) {
      var ms = Date.now() - new Date(latest.datetime).getTime();
      daysSince = Math.max(0, Math.floor(ms / 86400000));
    }

    var avgSolarPerDay = t.solarKnownDays > 0 && t.solar !== null ? t.solar / t.solarKnownDays : null;
    var avgHousePerDay = t.solarKnownDays > 0 && t.houseConsumption !== null ? t.houseConsumption / t.solarKnownDays : null;

    var kpiGrid = $('kpi-grid');
    if (kpiGrid) {
      kpiGrid.innerHTML =
        kpiCard('Ersparnis gesamt', fmtEur(t.savings), 'über ' + fmtNum(t.solarKnownDays, 0) + ' Tage mit Solar-Daten', 'kpi-export') +
        kpiCard('Eigenverbrauchsquote', fmtPct(t.selfRate), fmtKwh(t.selfConsumption, 0) + ' von ' + fmtKwh(t.solar, 0), 'kpi-self') +
        kpiCard('Autarkie', fmtPct(t.autarky), 'Selbstversorgung (mit Solar-Daten)', 'kpi-self') +
        kpiCard('Solarertrag', fmtKwh(t.solar, 0), 'Ø ' + fmtNum(avgSolarPerDay, 2) + ' kWh/Tag', 'kpi-solar') +
        kpiCard('Ø Verbrauch/Tag', avgHousePerDay === null ? '–' : fmtNum(avgHousePerDay, 2) + ' kWh', 'Netzbezug + Eigenverbrauch', 'kpi-import') +
        kpiCard('Seit letzter Ablesung', daysSince === null ? '–' : (daysSince === 0 ? 'Heute' : daysSince + (daysSince === 1 ? ' Tag' : ' Tage')),
          latest ? fmtDate(latest.datetime) + ' · ' + fmtIntOrDec(latest.gridImportKwh) + ' kWh' : 'Keine Ablesung', '');
    }

    renderAmortization();

    if (Solar.charts) {
      Solar.charts.renderIntervalStackedChart($('chart-intervals'), state.intervals);
      Solar.charts.renderMonthlyChart($('chart-monthly'), state.monthlyAgg);
      Solar.charts.renderCumulativeSavingsChart($('chart-savings'), state.intervals);
      Solar.charts.renderYearlyConsumptionChart($('chart-yearly'), state.data.yearlyConsumption);
    }

    renderSystemComparison();
  }

  function kpiCard(label, value, sub, cls) {
    return '<div class="kpi-card ' + (cls || '') + '">' +
      '<div class="kpi-label">' + escapeHtml(label) + '</div>' +
      '<div class="kpi-value">' + escapeHtml(value) + '</div>' +
      '<div class="kpi-sub">' + escapeHtml(sub) + '</div>' +
    '</div>';
  }

  function renderAmortization() {
    var el = $('amortization-card');
    if (!el) return;
    var a = state.amort;
    if (!a || a.invest === null || a.invest === undefined) {
      el.innerHTML =
        '<div class="amort-header">' +
          '<div><h3 style="margin:0;font-size:1.05rem;">Amortisation</h3><p class="muted">Hinterlege die Anschaffungskosten deiner Anlagen-Phasen, um den Fortschritt zu sehen.</p></div>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="btn-goto-costs">Kosten eintragen</button>' +
        '</div>';
      var btn = $('btn-goto-costs');
      if (btn) btn.addEventListener('click', function () { switchTab('einstellungen'); });
      return;
    }

    if (a.invest <= 0) {
      el.innerHTML =
        '<div class="amort-header">' +
          '<div><h3 style="margin:0;font-size:1.05rem;">Amortisation (100,0 %)</h3>' +
          '<p class="muted">Netto-Investition ≤ 0 € (' + fmtEur(a.invest) + ') · Ersparnis: ' + fmtEur(a.savings) + '</p></div>' +
          '<strong>Amortisiert!</strong>' +
        '</div>' +
        '<div class="progress-track"><div class="progress-fill" style="width:100%"></div></div>';
      return;
    }

    var pct = Math.min(100, Math.max(0, a.percent || 0));
    var remaining = Math.max(0, a.invest - (a.savings || 0));
    el.innerHTML =
      '<div class="amort-header">' +
        '<div><h3 style="margin:0;font-size:1.05rem;">Amortisation (' + fmtNum(a.percent, 1) + ' %)</h3>' +
        '<p class="muted">' + fmtEur(a.savings) + ' von ' + fmtEur(a.invest) + ' Investition wieder eingespielt</p></div>' +
        '<strong>' + (remaining > 0 ? 'Noch ' + fmtEur(remaining) : 'Amortisiert!') + '</strong>' +
      '</div>' +
      '<div class="progress-track"><div class="progress-fill" style="width:' + pct.toFixed(1) + '%"></div></div>';
  }

  function renderSystemComparison() {
    var wrap = $('system-comparison');
    if (!wrap) return;
    var list = state.systemsAgg || [];
    if (!list.length) {
      wrap.innerHTML = '<div class="preview-empty">Noch keine Anlagen-Phasen ausgewertet.</div>';
      return;
    }

    var rows = list.map(function (s) {
      return '<tr>' +
        '<td><strong>' + escapeHtml(s.name) + '</strong><br><span class="muted">ab ' + escapeHtml(fmtDate(s.from)) + '</span></td>' +
        '<td class="num">' + fmtNum(s.days, 0) + '</td>' +
        '<td class="num val-solar">' + (s.solarPerDay === null ? '–' : fmtNum(s.solarPerDay, 2) + ' kWh/T') + '</td>' +
        '<td class="num val-self">' + fmtPct(s.selfRate) + '</td>' +
        '<td class="num val-self">' + fmtPct(s.autarky) + '</td>' +
        '<td class="num val-export">' + (s.savingsPerDay === null ? '–' : fmtNum(s.savingsPerDay, 2) + ' €/T') + '</td>' +
        '<td class="num val-export"><strong>' + fmtEur(s.savings) + '</strong></td>' +
      '</tr>';
    }).join('');

    wrap.innerHTML =
      '<table class="data-table">' +
        '<thead><tr>' +
          '<th>Anlagen-Phase</th>' +
          '<th class="num">Tage</th>' +
          '<th class="num">Solar / Tag</th>' +
          '<th class="num">Eigenverbr.</th>' +
          '<th class="num">Autarkie</th>' +
          '<th class="num">Ersparnis / Tag</th>' +
          '<th class="num">Ersparnis</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  /* ---------- TAB 3: VERLAUF ---------- */

  function initVerlauf() {
    document.querySelectorAll('[data-verlauf-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.verlaufView = btn.getAttribute('data-verlauf-view');
        document.querySelectorAll('[data-verlauf-view]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        updateVerlaufVisibility();
      });
    });
  }

  function updateVerlaufVisibility() {
    var ivSec = $('verlauf-intervals-section');
    var rdSec = $('verlauf-readings-section');
    if (ivSec) ivSec.hidden = state.verlaufView === 'readings';
    if (rdSec) rdSec.hidden = state.verlaufView === 'intervals';
  }

  function renderVerlauf() {
    updateVerlaufVisibility();
    renderIntervalsTable();
    renderReadingsTable();
  }

  function renderIntervalsTable() {
    var wrap = $('intervals-table-wrap');
    if (!wrap) return;
    var list = (state.intervals || []).slice().reverse();
    if (!list.length) {
      wrap.innerHTML = '<div class="preview-empty">Mindestens 2 Ablesungen nötig, um Intervalle zu berechnen.</div>';
      return;
    }

    var rows = list.map(function (iv) {
      var warnBadge = iv.warnings && iv.warnings.length
        ? '<span class="badge badge-warning" title="' + escapeHtml(iv.warnings.join('; ')) + '">⚠ ' + iv.warnings.length + '</span>'
        : '–';
      return '<tr>' +
        '<td>' + escapeHtml(fmtDate(iv.from)) + ' → ' + escapeHtml(fmtDate(iv.to)) + '<br><span class="muted">' + escapeHtml(iv.systemName || '') + '</span></td>' +
        '<td class="num">' + fmtNum(iv.days, 0) + '</td>' +
        '<td class="num val-import">' + fmtIntOrDec(iv.gridImport) + '</td>' +
        '<td class="num val-export">' + fmtIntOrDec(iv.gridExport) + '</td>' +
        '<td class="num val-solar">' + (iv.solar === null ? '–' : fmtIntOrDec(iv.solar)) + '</td>' +
        '<td class="num val-self">' + (iv.selfConsumption === null ? '–' : fmtIntOrDec(iv.selfConsumption) + ' <span class="muted">(' + fmtPct(iv.selfRate) + ')</span>') + '</td>' +
        '<td class="num">' + fmtPct(iv.autarky) + '</td>' +
        '<td class="num val-export">' + fmtEur(iv.savings) + '</td>' +
        '<td>' + warnBadge + '</td>' +
      '</tr>';
    }).join('');

    wrap.innerHTML =
      '<table class="data-table">' +
        '<thead><tr>' +
          '<th>Zeitraum &amp; Anlage</th>' +
          '<th class="num">Tage</th>' +
          '<th class="num">Netz (kWh)</th>' +
          '<th class="num">Einsp. (kWh)</th>' +
          '<th class="num">Solar (kWh)</th>' +
          '<th class="num">Eigenverbr.</th>' +
          '<th class="num">Autarkie</th>' +
          '<th class="num">Ersparnis</th>' +
          '<th>Hinweis</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  function renderReadingsTable() {
    var wrap = $('readings-table-wrap');
    if (!wrap) return;
    var asc = sortedReadings();
    if (!asc.length) {
      wrap.innerHTML = '<div class="preview-empty">Keine Ablesungen vorhanden.</div>';
      return;
    }

    var prevById = {};
    for (var i = 1; i < asc.length; i++) {
      prevById[asc[i].id] = asc[i - 1];
    }

    var list = asc.slice().reverse();
    var rows = list.map(function (r) {
      var prev = prevById[r.id] || null;
      var periodCell = '<span class="muted">Startablesung</span>';
      if (prev) {
        var d = daysBetweenDates(prev.datetime, r.datetime);
        periodCell = escapeHtml(fmtDate(prev.datetime)) + ' → ' + escapeHtml(fmtDate(r.datetime)) +
          (d !== null ? ' <span class="muted">(' + fmtIntOrDec(d) + ' Tage)</span>' : '');
      }
      return '<tr>' +
        '<td><strong>' + escapeHtml(fmtDate(r.datetime)) + '</strong></td>' +
        '<td>' + periodCell + '</td>' +
        '<td class="num val-import">' + fmtIntOrDec(r.gridImportKwh) + ' kWh</td>' +
        '<td class="num val-export">' + fmtIntOrDec(r.gridExportKwh) + ' kWh</td>' +
        '<td class="num val-solar">' + (r.shellyKwh === null || r.shellyKwh === undefined ? '–' : fmtIntOrDec(r.shellyKwh) + ' kWh') + '</td>' +
        '<td>' + escapeHtml(r.note || '–') + '</td>' +
        '<td class="row-actions">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-edit-reading="' + escapeHtml(r.id) + '">Bearbeiten</button>' +
          '<button type="button" class="btn btn-danger-outline btn-sm" data-delete-reading="' + escapeHtml(r.id) + '">Löschen</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    wrap.innerHTML =
      '<table class="data-table">' +
        '<thead><tr>' +
          '<th>Ablesedatum</th>' +
          '<th>Zeitraum</th>' +
          '<th class="num">Netzbezug</th>' +
          '<th class="num">Einspeisung</th>' +
          '<th class="num">Shelly</th>' +
          '<th>Notiz</th>' +
          '<th class="num">Aktionen</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';

    wrap.querySelectorAll('[data-edit-reading]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openEditReadingModal(btn.getAttribute('data-edit-reading'));
      });
    });

    wrap.querySelectorAll('[data-delete-reading]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openDeleteReadingModal(btn.getAttribute('data-delete-reading'));
      });
    });
  }

  function openEditReadingModal(id) {
    var reading = (state.data.readings || []).find(function (r) { return r.id === id; });
    if (!reading) return;

    openModal('Ablesung bearbeiten',
      '<form id="modal-edit-reading-form" class="reading-form">' +
        '<label class="field"><span class="field-label">Ablesedatum</span>' +
          '<input id="edit-dt" type="date" value="' + escapeHtml(String(reading.datetime || '').slice(0, 10)) + '" required></label>' +
        '<label class="field"><span class="field-label">Netzbezug (kWh)</span>' +
          '<input id="edit-imp" type="text" inputmode="decimal" value="' + escapeHtml(String(reading.gridImportKwh)) + '" required></label>' +
        '<label class="field"><span class="field-label">Einspeisung (kWh)</span>' +
          '<input id="edit-exp" type="text" inputmode="decimal" value="' + escapeHtml(String(reading.gridExportKwh)) + '" required></label>' +
        '<label class="field"><span class="field-label">Solarertrag Shelly (kWh, leer = unbekannt)</span>' +
          '<input id="edit-sh" type="text" inputmode="decimal" value="' + escapeHtml(reading.shellyKwh === null || reading.shellyKwh === undefined ? '' : String(reading.shellyKwh)) + '"></label>' +
        '<label class="field"><span class="field-label">Notiz</span>' +
          '<input id="edit-note" type="text" maxlength="140" value="' + escapeHtml(reading.note || '') + '"></label>' +
        '<div id="modal-reading-msgs" class="messages-stack"></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
          '<button type="submit" class="btn btn-primary">Speichern</button>' +
        '</div>' +
      '</form>'
    );

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-edit-reading-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var dt = ($('edit-dt').value || '').trim();
      var imp = Solar.calc.parseNumber($('edit-imp').value);
      var exp = Solar.calc.parseNumber($('edit-exp').value);
      var rawSh = ($('edit-sh').value || '').trim();
      var sh = rawSh === '' ? null : Solar.calc.parseNumber(rawSh);
      var note = ($('edit-note').value || '').trim();

      var msgs = $('modal-reading-msgs');
      msgs.innerHTML = '';

      if (!dt || imp === null || exp === null || (rawSh !== '' && sh === null)) {
        msgs.innerHTML = '<div class="alert alert-error">Bitte gültige Zahlen und Datum eingeben.</div>';
        return;
      }

      var candidate = {
        id: reading.id,
        datetime: dt,
        gridImportKwh: imp,
        gridExportKwh: exp,
        shellyKwh: sh,
        note: note
      };

      var res = Solar.calc.validateReading(state.data, candidate);
      if (res && res.errors && res.errors.length) {
        res.errors.forEach(function (err) {
          var d = document.createElement('div');
          d.className = 'alert alert-error';
          d.textContent = err;
          msgs.appendChild(d);
        });
        return;
      }

      var idx = state.data.readings.findIndex(function (r) { return r.id === id; });
      if (idx >= 0) state.data.readings[idx] = candidate;
      state.data.readings.sort(function (a, b) {
        return String(a.datetime).localeCompare(String(b.datetime));
      });

      closeModal();
      persistAndRefresh('Ablesung aktualisiert');
    });
  }

  function openDeleteReadingModal(id) {
    var reading = (state.data.readings || []).find(function (r) { return r.id === id; });
    if (!reading) return;

    openModal('Ablesung löschen?',
      '<p>Möchtest du die Ablesung vom <strong>' + escapeHtml(fmtDateTime(reading.datetime)) + '</strong> (' +
        fmtIntOrDec(reading.gridImportKwh) + ' / ' + fmtIntOrDec(reading.gridExportKwh) + ' kWh) wirklich löschen?</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
        '<button type="button" class="btn btn-danger-outline" id="modal-confirm-delete">Löschen</button>' +
      '</div>'
    );

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-confirm-delete').addEventListener('click', function () {
      state.data.readings = state.data.readings.filter(function (r) { return r.id !== id; });
      closeModal();
      persistAndRefresh('Ablesung gelöscht');
    });
  }

  /* ---------- TAB 4: EINSTELLUNGEN ---------- */

  function initEinstellungen() {
    $('setting-shelly-period').addEventListener('change', function () {
      if (this.checked) {
        state.data.settings.shellyMode = 'period';
        persistAndRefresh('Shelly-Modus: Zeitraum-Ertrag');
      }
    });
    $('setting-shelly-cumulative').addEventListener('change', function () {
      if (this.checked) {
        state.data.settings.shellyMode = 'cumulative';
        persistAndRefresh('Shelly-Modus: Gesamtzähler');
      }
    });

    $('btn-save-feedin').addEventListener('click', function () {
      var val = Solar.calc.parseNumber($('setting-feedin').value);
      if (val === null || val < 0) {
        showToast('Bitte gültige Einspeisevergütung (>= 0) eingeben.', true);
        return;
      }
      state.data.settings.feedInTariff = val;
      persistAndRefresh('Einspeisevergütung gespeichert');
    });

    $('btn-export-json').addEventListener('click', function () {
      Solar.store.exportJson(state.data);
      showToast('JSON exportiert');
    });

    $('btn-export-csv').addEventListener('click', function () {
      Solar.store.exportCsv(state.intervals);
      showToast('CSV exportiert');
    });

    $('input-import-json').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      Promise.resolve(Solar.store.importJson(file)).then(function (imported) {
        state.data = imported;
        return persistAndRefresh('Daten erfolgreich importiert');
      }).catch(function (err) {
        showToast('Import fehlgeschlagen: ' + (err && err.message ? err.message : err), true);
      });
    });

    $('btn-reset-seed').addEventListener('click', function () {
      openModal('Auf Seed-Daten zurücksetzen?',
        '<p>Alle selbst erfassten Ablesungen und Änderungen werden durch die ursprünglichen Excel-Basisdaten ersetzt.</p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
          '<button type="button" class="btn btn-danger-outline" id="modal-confirm-reset">Zurücksetzen</button>' +
        '</div>'
      );
      $('modal-cancel').addEventListener('click', closeModal);
      $('modal-confirm-reset').addEventListener('click', function () {
        closeModal();
        Promise.resolve(Solar.store.resetToSeed()).then(function (seedData) {
          state.data = seedData;
          recompute();
          renderActiveTab();
          showToast('Auf Seed-Daten zurückgesetzt');
        }).catch(function (err) {
          showToast('Zurücksetzen fehlgeschlagen: ' + (err && err.message ? err.message : err), true);
        });
      });
    });

    $('btn-add-tariff').addEventListener('click', function () { openTariffModal(null); });
    $('btn-add-system').addEventListener('click', function () { openSystemModal(null); });
    $('btn-add-yearly').addEventListener('click', function () { openYearlyModal(null); });
  }

  function renderEinstellungen() {
    var settings = state.data.settings || {};
    var isCum = settings.shellyMode === 'cumulative';
    $('setting-shelly-period').checked = !isCum;
    $('setting-shelly-cumulative').checked = isCum;
    $('setting-feedin').value = fmtNum(settings.feedInTariff || 0, 3);

    renderTariffsList();
    renderSystemsList();
    renderYearlyList();
  }

  function renderTariffsList() {
    var wrap = $('tariffs-list');
    var tariffs = (state.data.settings.tariffs || []).slice().sort(function (a, b) {
      return String(a.from).localeCompare(String(b.from));
    });

    var rows = tariffs.map(function (t, idx) {
      return '<tr>' +
        '<td>' + escapeHtml(fmtDate(t.from)) + '</td>' +
        '<td class="num"><strong>' + fmtNum(t.pricePerKwh, 4) + ' €/kWh</strong></td>' +
        '<td class="row-actions">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-edit-tariff="' + idx + '">Bearbeiten</button>' +
          (tariffs.length > 1 ? '<button type="button" class="btn btn-danger-outline btn-sm" data-del-tariff="' + idx + '">Löschen</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    wrap.innerHTML =
      '<table class="data-table">' +
        '<thead><tr><th>Gültig ab</th><th class="num">Strompreis</th><th class="num">Aktionen</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';

    wrap.querySelectorAll('[data-edit-tariff]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openTariffModal(tariffs[Number(btn.getAttribute('data-edit-tariff'))]);
      });
    });
    wrap.querySelectorAll('[data-del-tariff]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = tariffs[Number(btn.getAttribute('data-del-tariff'))];
        state.data.settings.tariffs = state.data.settings.tariffs.filter(function (x) { return x !== target; });
        persistAndRefresh('Tarif gelöscht');
      });
    });
  }

  function openTariffModal(existing) {
    openModal(existing ? 'Tarif bearbeiten' : 'Neuer Stromtarif',
      '<form id="modal-tariff-form" class="reading-form">' +
        '<label class="field"><span class="field-label">Gültig ab</span>' +
          '<input id="tariff-from" type="date" value="' + escapeHtml(existing ? existing.from : todayIsoDate()) + '" required></label>' +
        '<label class="field"><span class="field-label">Preis (€/kWh)</span>' +
          '<input id="tariff-price" type="text" inputmode="decimal" value="' + escapeHtml(existing ? String(existing.pricePerKwh) : '0,294') + '" required></label>' +
        '<div id="modal-tariff-msg" class="messages-stack"></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
          '<button type="submit" class="btn btn-primary">Speichern</button>' +
        '</div>' +
      '</form>'
    );

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-tariff-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var from = $('tariff-from').value;
      var price = Solar.calc.parseNumber($('tariff-price').value);
      if (!from || price === null || price < 0) {
        $('modal-tariff-msg').innerHTML = '<div class="alert alert-error">Bitte gültiges Datum und Preis eingeben.</div>';
        return;
      }
      if (existing) {
        existing.from = from;
        existing.pricePerKwh = price;
      } else {
        state.data.settings.tariffs.push({ from: from, pricePerKwh: price });
      }
      state.data.settings.tariffs.sort(function (a, b) {
        return String(a.from).localeCompare(String(b.from));
      });
      closeModal();
      persistAndRefresh('Tarif gespeichert');
    });
  }

  function getSystemTotalCost(sys) {
    if (Solar.calc && typeof Solar.calc.systemTotalCost === 'function') {
      return Solar.calc.systemTotalCost(sys);
    }
    if (!sys) return null;
    if (Array.isArray(sys.costItems) && sys.costItems.length > 0) {
      return sys.costItems.reduce(function (acc, item) {
        return acc + (Number(item && item.amountEur) || 0);
      }, 0);
    }
    return sys.costEur !== null && sys.costEur !== undefined ? Number(sys.costEur) : null;
  }

  function renderSystemsList() {
    var wrap = $('systems-list');
    var systems = (state.data.systems || []).slice().sort(function (a, b) {
      return String(a.from).localeCompare(String(b.from));
    });

    var grandTotal = 0;
    var hasAnyCost = false;

    var rows = systems.map(function (s) {
      var totalCost = getSystemTotalCost(s);
      if (totalCost !== null && Number.isFinite(totalCost)) {
        hasAnyCost = true;
        grandTotal += totalCost;
      }
      var itemsHtml = '';
      if (Array.isArray(s.costItems) && s.costItems.length > 0) {
        itemsHtml = '<div class="cost-items-chips">' +
          s.costItems.map(function (item) {
            var isCredit = Number(item.amountEur) < 0;
            return '<span class="cost-chip' + (isCredit ? ' cost-chip-credit' : '') + '">' + escapeHtml(item.label) + ': ' + fmtEur(item.amountEur) + '</span>';
          }).join('') +
        '</div>';
      }
      return '<tr>' +
        '<td>' + escapeHtml(fmtDate(s.from)) + '</td>' +
        '<td><strong>' + escapeHtml(s.name) + '</strong>' + itemsHtml + '</td>' +
        '<td class="num">' + (totalCost === null || totalCost === undefined ? '–' : '<strong>' + fmtEur(totalCost) + '</strong>') + '</td>' +
        '<td class="row-actions">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-edit-sys="' + escapeHtml(s.id) + '">Bearbeiten</button>' +
          (systems.length > 1 ? '<button type="button" class="btn btn-danger-outline btn-sm" data-del-sys="' + escapeHtml(s.id) + '">Löschen</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    var tfootHtml = hasAnyCost
      ? '<tfoot><tr><td colspan="2"><strong>Gesamtinvestition</strong></td><td class="num"><strong>' + fmtEur(grandTotal) + '</strong></td><td></td></tr></tfoot>'
      : '';

    wrap.innerHTML =
      '<table class="data-table">' +
        '<thead><tr><th>Ab Datum</th><th>Bezeichnung &amp; Kostenpunkte</th><th class="num">Kosten (€)</th><th class="num">Aktionen</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
        tfootHtml +
      '</table>';

    wrap.querySelectorAll('[data-edit-sys]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-edit-sys');
        openSystemModal(state.data.systems.find(function (x) { return x.id === id; }));
      });
    });
    wrap.querySelectorAll('[data-del-sys]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-sys');
        state.data.systems = state.data.systems.filter(function (x) { return x.id !== id; });
        persistAndRefresh('Anlagen-Phase gelöscht');
      });
    });
  }

  function openSystemModal(existing) {
    var initialItems = [];
    if (existing && Array.isArray(existing.costItems) && existing.costItems.length > 0) {
      initialItems = existing.costItems.map(function (it) {
        return {
          id: it.id || ('ci-' + Date.now()),
          label: it.label || '',
          amountEur: it.amountEur !== null && it.amountEur !== undefined ? String(it.amountEur) : ''
        };
      });
    } else if (existing && existing.costEur !== null && existing.costEur !== undefined && existing.costEur !== '') {
      initialItems = [{ id: 'ci-' + Date.now(), label: 'Anschaffungskosten', amountEur: String(existing.costEur) }];
    } else {
      initialItems = [{ id: 'ci-' + Date.now(), label: '', amountEur: '' }];
    }

    openModal(existing ? 'Anlagen-Phase bearbeiten' : 'Neue Anlagen-Phase',
      '<form id="modal-sys-form" class="reading-form">' +
        '<label class="field"><span class="field-label">Ab Datum</span>' +
          '<input id="sys-from" type="date" value="' + escapeHtml(existing ? existing.from : todayIsoDate()) + '" required></label>' +
        '<label class="field"><span class="field-label">Bezeichnung</span>' +
          '<input id="sys-name" type="text" value="' + escapeHtml(existing ? existing.name : '') + '" placeholder="z. B. 2610W Solar + 4kWh Akku" required></label>' +
        '<div class="field">' +
          '<span class="field-label">Kostenpunkte (€, optional – auch negativ z. B. für Förderung)</span>' +
          '<div id="cost-items-editor" class="cost-items-editor"></div>' +
          '<div class="cost-items-footer">' +
            '<button type="button" id="btn-add-cost-item" class="btn btn-secondary btn-sm">+ Kostenpunkt hinzufügen</button>' +
            '<span id="cost-items-total" class="cost-items-total">Gesamtkosten Phase: –</span>' +
          '</div>' +
        '</div>' +
        '<div id="modal-sys-msg" class="messages-stack"></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
          '<button type="submit" class="btn btn-primary">Speichern</button>' +
        '</div>' +
      '</form>'
    );

    var editor = $('cost-items-editor');
    var totalEl = $('cost-items-total');

    function updateLiveCostTotal() {
      var rows = editor.querySelectorAll('.cost-item-row');
      var sum = 0;
      var hasAny = false;
      rows.forEach(function (row) {
        var raw = (row.querySelector('.cost-item-amount').value || '').trim();
        if (raw === '') return;
        var val = Solar.calc.parseNumber(raw);
        if (val !== null) {
          hasAny = true;
          sum += val;
        }
      });
      totalEl.textContent = 'Gesamtkosten Phase: ' + (hasAny ? fmtEur(sum) : '–');
    }

    function addCostItemRow(item, shouldFocus) {
      var row = document.createElement('div');
      row.className = 'cost-item-row';
      row.setAttribute('data-cost-id', (item && item.id) || ('ci-' + Date.now() + '-' + Math.floor(Math.random() * 1000)));
      row.innerHTML =
        '<input type="text" class="cost-item-label" placeholder="z. B. Solarpanel, Kabel, Förderung" value="' + escapeHtml(item ? item.label : '') + '">' +
        '<input type="text" inputmode="decimal" class="cost-item-amount" placeholder="±0,00" value="' + escapeHtml(item ? item.amountEur : '') + '">' +
        '<button type="button" class="icon-btn cost-item-del" title="Kostenpunkt entfernen" aria-label="Kostenpunkt entfernen">✕</button>';

      row.querySelector('.cost-item-amount').addEventListener('input', updateLiveCostTotal);
      row.querySelector('.cost-item-del').addEventListener('click', function () {
        editor.removeChild(row);
        updateLiveCostTotal();
      });

      editor.appendChild(row);
      if (shouldFocus) {
        row.querySelector('.cost-item-label').focus();
      }
      updateLiveCostTotal();
    }

    initialItems.forEach(function (it) { addCostItemRow(it, false); });

    $('btn-add-cost-item').addEventListener('click', function () {
      addCostItemRow({ id: 'ci-' + Date.now() + '-' + Math.floor(Math.random() * 1000), label: '', amountEur: '' }, true);
    });

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-sys-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var from = $('sys-from').value;
      var name = ($('sys-name').value || '').trim();
      var msgBox = $('modal-sys-msg');
      msgBox.innerHTML = '';

      if (!from || !name) {
        msgBox.innerHTML = '<div class="alert alert-error">Bitte gültiges Datum und Bezeichnung angeben.</div>';
        return;
      }

      var costItems = [];
      var itemError = null;
      editor.querySelectorAll('.cost-item-row').forEach(function (row) {
        if (itemError) return;
        var label = (row.querySelector('.cost-item-label').value || '').trim();
        var rawAmt = (row.querySelector('.cost-item-amount').value || '').trim();
        if (label === '' && rawAmt === '') return; // komplett leere Zeile ignorieren
        if (label === '') {
          itemError = 'Bitte für jeden Kostenpunkt mit Betrag eine Bezeichnung eingeben.';
          return;
        }
        var amt = Solar.calc.parseNumber(rawAmt);
        if (rawAmt === '' || amt === null) {
          itemError = 'Bitte für „' + label + '“ einen gültigen Betrag eingeben (z. B. 350 oder -200 für Förderung).';
          return;
        }
        costItems.push({
          id: row.getAttribute('data-cost-id') || ('ci-' + Date.now()),
          label: label,
          amountEur: Math.round(amt * 100) / 100
        });
      });

      if (itemError) {
        msgBox.innerHTML = '<div class="alert alert-error">' + escapeHtml(itemError) + '</div>';
        return;
      }

      var cost = costItems.length > 0
        ? Math.round(costItems.reduce(function (acc, it) { return acc + it.amountEur; }, 0) * 100) / 100
        : null;

      if (existing) {
        existing.from = from;
        existing.name = name;
        existing.costItems = costItems;
        existing.costEur = cost;
      } else {
        state.data.systems.push({
          id: 's-' + Date.now(),
          from: from,
          name: name,
          costItems: costItems,
          costEur: cost
        });
      }
      state.data.systems.sort(function (a, b) {
        return String(a.from).localeCompare(String(b.from));
      });
      closeModal();
      persistAndRefresh('Anlagen-Phase gespeichert');
    });
  }

  function renderYearlyList() {
    var wrap = $('yearly-list');
    var list = (state.data.yearlyConsumption || []).slice().sort(function (a, b) {
      return Number(b.year) - Number(a.year);
    });

    var rows = list.map(function (y) {
      return '<tr>' +
        '<td><strong>' + escapeHtml(String(y.year)) + '</strong></td>' +
        '<td class="num">' + fmtKwh(y.kwh, 1) + '</td>' +
        '<td class="row-actions">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-edit-year="' + y.year + '">Bearbeiten</button>' +
          '<button type="button" class="btn btn-danger-outline btn-sm" data-del-year="' + y.year + '">Löschen</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    wrap.innerHTML =
      '<table class="data-table">' +
        '<thead><tr><th>Jahr</th><th class="num">Verbrauch</th><th class="num">Aktionen</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';

    wrap.querySelectorAll('[data-edit-year]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var yr = Number(btn.getAttribute('data-edit-year'));
        openYearlyModal(state.data.yearlyConsumption.find(function (x) { return Number(x.year) === yr; }));
      });
    });
    wrap.querySelectorAll('[data-del-year]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var yr = Number(btn.getAttribute('data-del-year'));
        state.data.yearlyConsumption = state.data.yearlyConsumption.filter(function (x) { return Number(x.year) !== yr; });
        persistAndRefresh('Jahreswert gelöscht');
      });
    });
  }

  function openYearlyModal(existing) {
    openModal(existing ? 'Jahresverbrauch bearbeiten' : 'Jahresverbrauch hinzufügen',
      '<form id="modal-year-form" class="reading-form">' +
        '<label class="field"><span class="field-label">Jahr</span>' +
          '<input id="yr-year" type="number" min="2000" max="2100" value="' + escapeHtml(existing ? String(existing.year) : String(new Date().getFullYear())) + '" required></label>' +
        '<label class="field"><span class="field-label">Stromverbrauch (kWh)</span>' +
          '<input id="yr-kwh" type="text" inputmode="decimal" value="' + escapeHtml(existing ? String(existing.kwh) : '') + '" required></label>' +
        '<div id="modal-yr-msg" class="messages-stack"></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
          '<button type="submit" class="btn btn-primary">Speichern</button>' +
        '</div>' +
      '</form>'
    );

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-year-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var year = parseInt($('yr-year').value, 10);
      var kwh = Solar.calc.parseNumber($('yr-kwh').value);
      if (!year || kwh === null || kwh < 0) {
        $('modal-yr-msg').innerHTML = '<div class="alert alert-error">Bitte gültiges Jahr und kWh eingeben.</div>';
        return;
      }
      if (existing) {
        existing.year = year;
        existing.kwh = kwh;
      } else {
        var found = state.data.yearlyConsumption.find(function (x) { return Number(x.year) === year; });
        if (found) found.kwh = kwh;
        else state.data.yearlyConsumption.push({ year: year, kwh: kwh });
      }
      state.data.yearlyConsumption.sort(function (a, b) { return Number(a.year) - Number(b.year); });
      closeModal();
      persistAndRefresh('Jahresverbrauch gespeichert');
    });
  }

  /* ---------- Modal ---------- */

  function openModal(title, bodyHtml) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHtml;
    $('modal-backdrop').hidden = false;
  }

  function closeModal() {
    $('modal-backdrop').hidden = true;
    $('modal-body').innerHTML = '';
  }

  function initModal() {
    $('modal-close').addEventListener('click', closeModal);
    $('modal-backdrop').addEventListener('click', function (e) {
      if (e.target === $('modal-backdrop')) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('modal-backdrop').hidden) closeModal();
    });
  }

  /* ---------- Bootstrap ---------- */

  function boot() {
    initTheme();
    initTabs();
    initErfassen();
    initVerlauf();
    initEinstellungen();
    initModal();

    Promise.resolve(Solar.store.loadData()).then(function (data) {
      state.data = data;
      recompute();
      renderActiveTab();
    }).catch(function (err) {
      showToast('Daten konnten nicht geladen werden: ' + (err && err.message ? err.message : err), true);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
