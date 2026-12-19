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
    activeTab: 'uebersicht',
    showMonthlyPhases: true,
    toastTimer: null,
    authRequired: false,
    authenticated: true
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

  function initPwa() {
    var proto = global.location && global.location.protocol;
    if (proto !== 'http:' && proto !== 'https:') return;

    if (!document.querySelector('link[rel="manifest"]')) {
      var link = document.createElement('link');
      link.rel = 'manifest';
      link.href = 'manifest.webmanifest';
      document.head.appendChild(link);
    }

    if (global.navigator && 'serviceWorker' in global.navigator) {
      global.navigator.serviceWorker.register('sw.js').catch(function () {
        // SW-Registrierung ist optional und darf den App-Start nicht blockieren.
      });
    }
  }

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

    var mode = (Solar.store && typeof Solar.store.storageMode === 'function')
      ? Solar.store.storageMode()
      : 'local';
    var badge = $('storage-badge');
    if (badge) {
      if (mode === 'cloud') {
        badge.textContent = 'Cloud';
        badge.className = 'badge badge-cloud';
        badge.title = 'Daten werden in der Cloud (Vercel Blob) gespeichert';
      } else {
        badge.textContent = 'Lokal';
        badge.className = 'badge badge-neutral';
        badge.title = 'Daten werden lokal im Browser gespeichert';
      }
    }

    var logoutBtn = $('btn-logout');
    if (logoutBtn) {
      logoutBtn.hidden = !(state.authRequired && state.authenticated);
    }

    var storageInfo = $('settings-storage-info');
    if (storageInfo) {
      storageInfo.textContent = mode === 'cloud'
        ? 'Speicherort: Cloud (Vercel Blob) mit lokalem Browser-Cache.'
        : 'Speicherort: Browser-Speicher (localStorage). Bitte regelmäßig über „JSON exportieren“ sichern.';
    }
  }

  function handleAuthRequiredError(err) {
    if (err && err.code === 'AUTH_REQUIRED') {
      state.authRequired = true;
      state.authenticated = false;
      updateHeader();
      showAuthOverlay('Sitzung abgelaufen. Bitte erneut anmelden.');
      return true;
    }
    return false;
  }

  function showAuthOverlay(errorMsg) {
    var overlay = $('auth-overlay');
    var errEl = $('auth-error');
    var pwInput = $('auth-password');
    if (errEl) {
      if (errorMsg) {
        errEl.textContent = errorMsg;
        errEl.hidden = false;
      } else {
        errEl.textContent = '';
        errEl.hidden = true;
      }
    }
    if (overlay) overlay.hidden = false;
    if (pwInput) {
      pwInput.value = '';
      setTimeout(function () {
        try { pwInput.focus(); } catch (_err) { /* ignore */ }
      }, 20);
    }
  }

  function hideAuthOverlay() {
    var overlay = $('auth-overlay');
    var errEl = $('auth-error');
    var pwInput = $('auth-password');
    if (overlay) overlay.hidden = true;
    if (errEl) {
      errEl.textContent = '';
      errEl.hidden = true;
    }
    if (pwInput) pwInput.value = '';
  }

  function initAuth() {
    var form = $('auth-form');
    var submitBtn = $('btn-auth-submit');
    var pwInput = $('auth-password');
    var errEl = $('auth-error');

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var password = pwInput ? pwInput.value : '';
        if (!password) {
          if (errEl) {
            errEl.textContent = 'Bitte Passwort eingeben.';
            errEl.hidden = false;
          }
          if (pwInput) pwInput.focus();
          return;
        }
        if (errEl) {
          errEl.textContent = '';
          errEl.hidden = true;
        }
        if (submitBtn) submitBtn.disabled = true;

        Promise.resolve(Solar.store.login(password)).then(function (res) {
          state.authRequired = Boolean(res && res.authRequired);
          state.authenticated = !state.authRequired || Boolean(res && res.authenticated);
          hideAuthOverlay();
          updateHeader();
          return loadAndRender();
        }).catch(function (err) {
          if (errEl) {
            errEl.textContent = (err && err.message) ? err.message : 'Anmeldung fehlgeschlagen.';
            errEl.hidden = false;
          }
          if (pwInput) {
            pwInput.focus();
            if (typeof pwInput.select === 'function') pwInput.select();
          }
        }).then(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
      });
    }

    var logoutBtn = $('btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        Promise.resolve(Solar.store.logout()).then(function (res) {
          state.authRequired = Boolean(res && res.authRequired);
          state.authenticated = !state.authRequired || Boolean(res && res.authenticated);
          updateHeader();
          if (state.authRequired && !state.authenticated) {
            showAuthOverlay('');
          }
        }).catch(function (err) {
          showToast('Abmelden fehlgeschlagen: ' + (err && err.message ? err.message : err), true);
        });
      });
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
      if (!handleAuthRequiredError(err)) {
        showToast('Fehler beim Speichern: ' + (err && err.message ? err.message : err), true);
      }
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
    if (state.activeTab === 'uebersicht') renderUebersicht();
    else if (state.activeTab === 'verlauf') renderVerlaufPage();
  }

  function renderVerlaufPage() {
    renderErfassen();
    renderVerlauf();
    renderSystemsList();
    renderTariffsList();
    renderYearlyList();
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

    ['input-import', 'input-export', 'input-shelly'].forEach(function (id) {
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

    var lastShelly = null;
    var readingsAsc = sortedReadings();
    for (var sIdx = readingsAsc.length - 1; sIdx >= 0; sIdx--) {
      if (readingsAsc[sIdx].shellyKwh !== null && readingsAsc[sIdx].shellyKwh !== undefined) {
        lastShelly = readingsAsc[sIdx].shellyKwh;
        break;
      }
    }

    var inputImp = $('input-import');
    var inputExp = $('input-export');
    var inputSh = $('input-shelly');
    if (inputImp) inputImp.placeholder = prev ? 'z. B. ' + fmtIntOrDec(prev.gridImportKwh) : 'z. B. 0';
    if (inputExp) inputExp.placeholder = prev ? 'z. B. ' + fmtIntOrDec(prev.gridExportKwh) : 'z. B. 0';
    if (inputSh) {
      var shExample = (prev && prev.shellyKwh !== null && prev.shellyKwh !== undefined) ? prev.shellyKwh : lastShelly;
      inputSh.placeholder = shExample !== null ? 'z. B. ' + fmtIntOrDec(shExample) : 'z. B. 0';
    }

    updateErfassenPreview();
  }

  function parseDraftFromForm() {
    var dt = ($('input-datetime').value || '').trim();
    var rawImp = ($('input-import').value || '').trim();
    var rawExp = ($('input-export').value || '').trim();
    var rawSh = ($('input-shelly').value || '').trim();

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
        note: ''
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
    var saveBtn = $('btn-save-reading');

    msgWrap.innerHTML = '';

    if (parsed.rawEmpty) {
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
      saveBtn.disabled = true;
      return;
    }

    if (!parsed.hasRequiredInputs) {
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
      $('input-datetime').value = todayIsoDate();
      renderErfassen();
    }).catch(function () { /* toast already shown */ });
  }

  /* ---------- TAB 2: ÜBERSICHT ---------- */

  function getEstimateConfig(data) {
    var target = data || state.data;
    var raw = (target && target.settings && target.settings.preShellyEstimate) || {};
    var dates = (Solar.calc && typeof Solar.calc.resolvePreShellyDates === 'function')
      ? Solar.calc.resolvePreShellyDates(target)
      : { installDate: null, meterChangeDate: null, earliestSystem: null };
    return {
      enabled: Boolean(raw.enabled),
      annualYieldKwh: Number.isFinite(Number(raw.annualYieldKwh)) && Number(raw.annualYieldKwh) > 0 ? Number(raw.annualYieldKwh) : 650,
      installDate: dates.installDate,
      meterChangeDate: dates.meterChangeDate
    };
  }

  function renderEstimateBar() {
    var bar = $('estimate-bar');
    if (!bar || !state.data || !Solar.calc) return;
    var cfg = getEstimateConfig(state.data);
    var savedCfg = { enabled: cfg.enabled, annualYieldKwh: cfg.annualYieldKwh };

    var baseClone = cloneDeep(state.data);
    baseClone.settings.preShellyEstimate = { enabled: false, annualYieldKwh: cfg.annualYieldKwh };
    var estClone = cloneDeep(state.data);
    estClone.settings.preShellyEstimate = { enabled: true, annualYieldKwh: cfg.annualYieldKwh };

    var baseTotals = Solar.calc.computeTotals(Solar.calc.computeIntervals(baseClone));
    var estTotals = Solar.calc.computeTotals(Solar.calc.computeIntervals(estClone));

    var deltaEur = (estTotals.savings !== null && baseTotals.savings !== null)
      ? estTotals.savings - baseTotals.savings
      : null;
    var deltaSolar = (estTotals.solar !== null && baseTotals.solar !== null)
      ? estTotals.solar - baseTotals.solar
      : null;

    var deltaStr = (deltaEur !== null && deltaSolar !== null)
      ? '+' + fmtEur(deltaEur) + ' (+' + fmtNum(deltaSolar, 0) + ' kWh)'
      : '–';

    var hasReverse = Boolean(cfg.installDate && cfg.meterChangeDate && cfg.installDate < cfg.meterChangeDate);
    var rangeLabel = hasReverse
      ? 'ab ' + escapeHtml(fmtDate(cfg.installDate)) + ' (' + fmtNum(cfg.annualYieldKwh, 0) + ' kWh/Jahr · 100 % Eigenverbrauch bis ' + escapeHtml(fmtDate(cfg.meterChangeDate)) + ')'
      : 'Vor-Shelly-Zeitraum bis zur ersten Shelly-Messung (' + fmtNum(cfg.annualYieldKwh, 0) + ' kWh/Jahr)';

    bar.classList.toggle('is-active', cfg.enabled);
    bar.innerHTML =
      '<div class="estimate-bar-left">' +
        '<label class="toggle-wrap" for="toggle-pre-shelly">' +
          '<input id="toggle-pre-shelly" type="checkbox" class="toggle-input"' + (cfg.enabled ? ' checked' : '') + '>' +
          '<span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span>' +
          '<span class="toggle-text"><strong>Vor-Shelly-Schätzung</strong> <span class="badge ' + (cfg.enabled ? 'badge-solar' : 'badge-neutral') + '">' + (cfg.enabled ? 'AN' : 'AUS') + '</span></span>' +
        '</label>' +
        '<p class="muted estimate-sub">' +
          (cfg.enabled
            ? 'Aktiv ' + rangeLabel + ' · Differenz: <strong>' + deltaStr + '</strong>'
            : 'Nur gemessene Shelly-Werte · Schätzung ' + (hasReverse ? 'ab ' + escapeHtml(fmtDate(cfg.installDate)) + ' ' : '') + 'würde ca. <strong>' + deltaStr + '</strong> ergänzen') +
        '</p>' +
      '</div>' +
      '<button type="button" id="btn-edit-estimate" class="btn btn-secondary btn-sm">Anpassen</button>';

    $('toggle-pre-shelly').addEventListener('change', function () {
      state.data.settings.preShellyEstimate = { enabled: this.checked, annualYieldKwh: savedCfg.annualYieldKwh };
      persistAndRefresh(this.checked ? 'Vor-Shelly-Schätzung aktiviert' : 'Vor-Shelly-Schätzung deaktiviert');
    });
    $('btn-edit-estimate').addEventListener('click', openEstimateModal);
  }

  function openEstimateModal() {
    var cfg = getEstimateConfig(state.data);
    var hasReverse = Boolean(cfg.installDate && cfg.meterChangeDate && cfg.installDate < cfg.meterChangeDate);
    openModal('Vor-Shelly-Schätzung anpassen',
      '<form id="modal-est-form" class="reading-form">' +
        '<p class="muted" style="margin:0;">Für die Zeit vor deinem Shelly (und die Rückwärtszähler-Phase mit 100 % Eigenverbrauch) wird der Solarertrag saisonal nach deutschem PVGIS-Profil geschätzt.</p>' +
        '<div class="hint-box" style="margin:0;">' +
          '<div class="hint-title">Automatisch aus deinen Daten erkannt</div>' +
          '<div class="hint-values">' +
            '<span>Start (Anlagen-Phase 1): <strong>' + escapeHtml(cfg.installDate ? fmtDate(cfg.installDate) : '–') + '</strong></span>' +
            '<span>Zählerwechsel (1. Ablesung): <strong>' + escapeHtml(cfg.meterChangeDate ? fmtDate(cfg.meterChangeDate) : '–') + '</strong></span>' +
          '</div>' +
          '<div class="hint-period">' +
            (hasReverse
              ? 'Rückwärtszähler-Phase: ' + escapeHtml(fmtDate(cfg.installDate)) + ' → ' + escapeHtml(fmtDate(cfg.meterChangeDate)) + ' (100 % Eigenverbrauch). Datum änderbar im Tab Verlauf.'
              : 'Hinweis: Setze in Verlauf → Anlagen & Kosten das Startdatum deiner ersten Phase vor die 1. Ablesung, um die Rückwärtszähler-Phase einzubeziehen.') +
          '</div>' +
        '</div>' +
        '<label class="field"><span class="field-label">Geschätzter Jahresertrag 800W-Anlage (kWh/Jahr)</span>' +
          '<input id="est-yield" type="text" inputmode="decimal" value="' + escapeHtml(String(cfg.annualYieldKwh)) + '" required>' +
          '<span class="field-sub">Richtwert: ~650 kWh/Jahr (abgeleitet aus deinen eigenen Shelly-Werten ≈ 816 kWh/kWp/Jahr).</span></label>' +
        '<div id="modal-est-msg" class="messages-stack"></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" id="modal-cancel">Abbrechen</button>' +
          '<button type="submit" class="btn btn-primary">Speichern</button>' +
        '</div>' +
      '</form>'
    );

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-est-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var yieldKwh = Solar.calc.parseNumber($('est-yield').value);
      var msg = $('modal-est-msg');
      msg.innerHTML = '';

      if (yieldKwh === null || yieldKwh <= 0 || yieldKwh > 5000) {
        msg.innerHTML = '<div class="alert alert-error">Bitte einen gültigen Jahresertrag zwischen 1 und 5.000 kWh angeben.</div>';
        return;
      }
      state.data.settings.preShellyEstimate = {
        enabled: cfg.enabled,
        annualYieldKwh: Math.round(yieldKwh * 10) / 10
      };
      closeModal();
      persistAndRefresh('Schätzungsparameter gespeichert');
    });
  }

  function renderMonthlyChartView() {
    if (!Solar.charts || !state.data) return;
    Solar.charts.renderMonthlyChart($('chart-monthly'), state.monthlyAgg, {
      systems: state.data.systems || [],
      showSystems: state.showMonthlyPhases
    });
  }

  function initMonthlyPhaseToggle() {
    var saved = null;
    try {
      saved = global.localStorage.getItem('solar-monthly-phases');
    } catch (_err) { /* ignore */ }
    state.showMonthlyPhases = saved !== '0';

    var toggle = $('toggle-monthly-phases');
    if (!toggle) return;
    toggle.checked = state.showMonthlyPhases;
    toggle.addEventListener('change', function () {
      state.showMonthlyPhases = Boolean(this.checked);
      try {
        global.localStorage.setItem('solar-monthly-phases', state.showMonthlyPhases ? '1' : '0');
      } catch (_err) { /* ignore */ }
      renderMonthlyChartView();
    });
  }

  function renderUebersicht() {
    renderEstimateBar();
    var estCfg = getEstimateConfig(state.data);
    var t = state.totals || {};
    var readings = sortedReadings();
    var latest = readings.length ? readings[readings.length - 1] : null;
    var daysSince = null;
    if (latest && latest.datetime) {
      var ms = Date.now() - new Date(latest.datetime).getTime();
      daysSince = Math.max(0, Math.floor(ms / 86400000));
    }

    var houseDays = t.houseKnownDays !== undefined ? t.houseKnownDays : t.solarKnownDays;
    var avgSolarPerDay = t.solarKnownDays > 0 && t.solar !== null ? t.solar / t.solarKnownDays : null;
    var avgHousePerDay = houseDays > 0 && t.houseConsumption !== null ? t.houseConsumption / houseDays : null;
    var estTag = estCfg.enabled ? ' (inkl. Schätzung)' : '';

    var kpiGrid = $('kpi-grid');
    if (kpiGrid) {
      kpiGrid.innerHTML =
        kpiCard('Ersparnis gesamt', fmtEur(t.savings), 'über ' + fmtNum(t.solarKnownDays, 0) + ' Tage' + estTag, 'kpi-export') +
        kpiCard('Eigenverbrauchsquote', fmtPct(t.selfRate), fmtKwh(t.selfConsumption, 0) + ' von ' + fmtKwh(t.solar, 0), 'kpi-self') +
        kpiCard('Autarkie', fmtPct(t.autarky), 'Selbstversorgung (mit Zähler-Daten)', 'kpi-self') +
        kpiCard('Solarertrag', fmtKwh(t.solar, 0), 'Ø ' + fmtNum(avgSolarPerDay, 2) + ' kWh/Tag' + estTag, 'kpi-solar') +
        kpiCard('Ø Verbrauch/Tag', avgHousePerDay === null ? '–' : fmtNum(avgHousePerDay, 2) + ' kWh', 'Netzbezug + Eigenverbrauch', 'kpi-import') +
        kpiCard('Seit letzter Ablesung', daysSince === null ? '–' : (daysSince === 0 ? 'Heute' : daysSince + (daysSince === 1 ? ' Tag' : ' Tage')),
          latest ? fmtDate(latest.datetime) + ' · ' + fmtIntOrDec(latest.gridImportKwh) + ' kWh' : 'Keine Ablesung', '');
    }

    renderAmortization();

    if (Solar.charts) {
      renderMonthlyChartView();
      Solar.charts.renderCumulativeSavingsChart($('chart-savings'), state.intervals);
      Solar.charts.renderYearlyConsumptionChart($('chart-yearly'), state.data.yearlyConsumption);
    }

    renderSystemComparison();
    renderIntervalsTable();
  }

  function kpiCard(label, value, sub, cls) {
    return '<div class="kpi-card ' + (cls || '') + '">' +
      '<div class="kpi-label">' + escapeHtml(label) + '</div>' +
      '<div class="kpi-value">' + escapeHtml(value) + '</div>' +
      '<div class="kpi-sub">' + escapeHtml(sub) + '</div>' +
    '</div>';
  }

  function formatDurationApprox(days) {
    if (days === null || !Number.isFinite(days) || days <= 0) return '';
    if (days < 45) return days + (days === 1 ? ' Tag' : ' Tage');
    var months = Math.round(days / 30.44);
    if (months < 18) return months + (months === 1 ? ' Monat' : ' Monate');
    var years = days / 365.25;
    return fmtNum(years, 1) + ' Jahre';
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
      if (btn) {
        btn.addEventListener('click', function () {
          switchTab('verlauf');
          var sec = $('section-systems');
          if (sec && typeof sec.scrollIntoView === 'function') {
            sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }
      return;
    }

    var timeline = (Solar.calc && typeof Solar.calc.computeAmortizationTimeline === 'function')
      ? Solar.calc.computeAmortizationTimeline(state.data, state.intervals)
      : null;

    var rateText = '';
    if (timeline && timeline.projectedAnnualSavings !== null && timeline.avgSavingsPerDay !== null) {
      var basisLabel = timeline.forecastBasis === 'current_system' ? 'aktuelle Anlage' : 'Messdaten';
      rateText = ' · Prognose (' + basisLabel + '): ~' + fmtNum(timeline.projectedAnnualSavings, 0) + ' €/Jahr (Ø ' + fmtNum(timeline.avgSavingsPerDay, 2) + ' €/Tag)';
    }

    var rightHtml = '';
    if (a.invest <= 0) {
      el.innerHTML =
        '<div class="amort-header">' +
          '<div><h3 style="margin:0;font-size:1.05rem;">Amortisation (100,0 %)</h3>' +
          '<p class="muted">Netto-Investition ≤ 0 € (' + fmtEur(a.invest) + ') · Ersparnis: ' + fmtEur(a.savings) + rateText + '</p></div>' +
          '<div class="amort-right"><strong>Amortisiert!</strong></div>' +
        '</div>' +
        '<div class="progress-track"><div class="progress-fill" style="width:100%"></div></div>' +
        '<div id="chart-amortization" class="chart-container amort-chart-wrap"></div>';
      if (Solar.charts && typeof Solar.charts.renderAmortizationChart === 'function' && timeline) {
        Solar.charts.renderAmortizationChart($('chart-amortization'), timeline);
      }
      return;
    }

    var pct = Math.min(100, Math.max(0, a.percent || 0));
    var remaining = a.invest - (a.savings || 0);
    if (remaining <= 0) {
      var doneSub = timeline && timeline.breakEvenDate
        ? '<span class="muted">0 € erreicht am ' + escapeHtml(fmtDate(timeline.breakEvenDate)) + '</span>'
        : '';
      rightHtml = '<strong>Amortisiert! (+' + fmtEur(Math.abs(remaining)) + ')</strong>' + doneSub;
    } else {
      var forecastSub = '';
      if (timeline && timeline.status === 'pending' && timeline.breakEvenDate) {
        forecastSub = '<span class="muted">Vorauss. 0 €: <strong>' + escapeHtml(fmtDate(timeline.breakEvenDate)) +
          '</strong> (in ~' + escapeHtml(formatDurationApprox(timeline.daysRemaining)) + ')</span>';
      }
      rightHtml = '<strong>Noch ' + fmtEur(remaining) + '</strong>' + forecastSub;
    }

    el.innerHTML =
      '<div class="amort-header">' +
        '<div><h3 style="margin:0;font-size:1.05rem;">Amortisation (' + fmtNum(a.percent, 1) + ' %)</h3>' +
        '<p class="muted">' + fmtEur(a.savings) + ' von ' + fmtEur(a.invest) + ' Investition wieder eingespielt' + rateText + '</p></div>' +
        '<div class="amort-right">' + rightHtml + '</div>' +
      '</div>' +
      '<div class="progress-track"><div class="progress-fill" style="width:' + pct.toFixed(1) + '%"></div></div>' +
      '<div id="chart-amortization" class="chart-container amort-chart-wrap"></div>';

    if (Solar.charts && typeof Solar.charts.renderAmortizationChart === 'function' && timeline) {
      Solar.charts.renderAmortizationChart($('chart-amortization'), timeline);
    }
  }

  function renderSystemComparison() {
    var wrap = $('system-comparison');
    if (!wrap) return;
    var list = (state.systemsAgg || []).slice().sort(function (a, b) {
      return String(b.from || '').localeCompare(String(a.from || ''));
    });
    if (!list.length) {
      wrap.innerHTML = '<div class="preview-empty">Noch keine Anlagen-Phasen ausgewertet.</div>';
      return;
    }

    var rows = list.map(function (s, idx) {
      var rangeStr = idx === 0
        ? fmtDate(s.from) + ' → heute'
        : fmtDate(s.from) + ' → ' + fmtDate(list[idx - 1].from);
      var estBadge = s.hasEstimated ? ' <span class="badge badge-solar">≈ geschätzt</span>' : '';
      return '<tr>' +
        '<td><strong>' + escapeHtml(s.name) + '</strong><br><span class="muted">' + escapeHtml(rangeStr) + '</span>' + estBadge + '</td>' +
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
    document.querySelectorAll('[data-jump]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = $(btn.getAttribute('data-jump'));
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  function renderVerlauf() {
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
      var savPerDay = iv.perDay && iv.perDay.savings !== null && iv.perDay.savings !== undefined
        ? fmtNum(iv.perDay.savings, 2) + ' €/T'
        : '–';
      var estMeta = iv.estimated
        ? ' <span class="badge badge-solar">' + (iv.reverseMeter ? '≈ Rückwärtszähler 100 %' : '≈ geschätzt') + '</span>'
        : '';
      return '<tr>' +
        '<td>' + escapeHtml(fmtDate(iv.from)) + ' → ' + escapeHtml(fmtDate(iv.to)) + '<br><span class="muted">' + escapeHtml(iv.systemName || '') + '</span>' + estMeta + '</td>' +
        '<td class="num">' + fmtNum(iv.days, 0) + '</td>' +
        '<td class="num val-import">' + (iv.gridImport === null ? '–' : fmtIntOrDec(iv.gridImport)) + '</td>' +
        '<td class="num val-export">' + (iv.gridExport === null ? '–' : fmtIntOrDec(iv.gridExport)) + '</td>' +
        '<td class="num val-solar">' + (iv.solar === null ? '–' : fmtIntOrDec(iv.solar)) + '</td>' +
        '<td class="num val-self">' + (iv.selfConsumption === null ? '–' : fmtIntOrDec(iv.selfConsumption) + ' <span class="muted">(' + fmtPct(iv.selfRate) + ')</span>') + '</td>' +
        '<td class="num">' + fmtPct(iv.autarky) + '</td>' +
        '<td class="num val-export">' + savPerDay + '</td>' +
        '<td class="num val-export"><strong>' + fmtEur(iv.savings) + '</strong></td>' +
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
          '<th class="num">Ersparnis / Tag</th>' +
          '<th class="num">Ersparnis</th>' +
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
        note: reading.note || ''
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

  /* ---------- VERWALTUNG & SICHERUNG (IM VERLAUF-TAB) ---------- */

  function initVerwaltung() {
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
        if (!imported.settings) imported.settings = {};
        imported.settings.shellyMode = 'period';
        imported.settings.feedInTariff = 0;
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
          if (!handleAuthRequiredError(err)) {
            showToast('Zurücksetzen fehlgeschlagen: ' + (err && err.message ? err.message : err), true);
          }
        });
      });
    });

    $('btn-add-tariff').addEventListener('click', function () { openTariffModal(null); });
    $('btn-add-system').addEventListener('click', function () { openSystemModal(null); });
    $('btn-add-yearly').addEventListener('click', function () { openYearlyModal(null); });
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

  function loadAndRender() {
    return Promise.resolve(Solar.store.loadData()).then(function (data) {
      if (!data.settings) data.settings = {};
      var needsNormalize = data.settings.shellyMode !== 'period' || Number(data.settings.feedInTariff) !== 0;
      data.settings.shellyMode = 'period';
      data.settings.feedInTariff = 0;
      if (!data.settings.preShellyEstimate) {
        data.settings.preShellyEstimate = {
          enabled: false,
          annualYieldKwh: 650
        };
      }
      state.data = data;
      if (needsNormalize) {
        Promise.resolve(Solar.store.saveData(state.data)).catch(function (err) {
          handleAuthRequiredError(err);
        });
      }
      recompute();
      renderActiveTab();
    }).catch(function (err) {
      if (err && err.code === 'AUTH_REQUIRED') {
        state.authRequired = true;
        state.authenticated = false;
        updateHeader();
        showAuthOverlay('');
        return;
      }
      showToast('Daten konnten nicht geladen werden: ' + (err && err.message ? err.message : err), true);
    });
  }

  function boot() {
    initPwa();
    initTheme();
    initMonthlyPhaseToggle();
    initTabs();
    initErfassen();
    initVerlauf();
    initVerwaltung();
    initModal();
    initAuth();

    var checkPromise = (Solar.store && typeof Solar.store.checkAuth === 'function')
      ? Promise.resolve(Solar.store.checkAuth())
      : Promise.resolve({ authRequired: false, authenticated: true });

    checkPromise.then(function (auth) {
      state.authRequired = Boolean(auth && auth.authRequired);
      state.authenticated = !state.authRequired || Boolean(auth && auth.authenticated);
      updateHeader();
      if (state.authRequired && !state.authenticated) {
        showAuthOverlay('');
        return;
      }
      return loadAndRender();
    }).catch(function () {
      state.authRequired = false;
      state.authenticated = true;
      updateHeader();
      return loadAndRender();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
