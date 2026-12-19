(function (global) {
  'use strict';

  var STORAGE_KEY = 'solar-data-v1';
  var currentMode = 'local';
  var authRequiredState = false;
  var authenticatedState = true;

  function isHttpOrigin() {
    var proto = global.location && global.location.protocol;
    return proto === 'http:' || proto === 'https:';
  }

  function createAuthError(message) {
    var err = new Error(message || 'Anmeldung erforderlich.');
    err.code = 'AUTH_REQUIRED';
    err.status = 401;
    return err;
  }

  function parseJsonSafe(res) {
    return res.text().then(function (text) {
      if (!text) return null;
      try {
        return JSON.parse(text);
      } catch (_err) {
        return null;
      }
    });
  }

  function apiFetch(url, options) {
    var opts = Object.assign({
      credentials: 'same-origin',
      cache: 'no-store'
    }, options || {});
    return global.fetch(url, opts);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function getSeed() {
    if (global.SOLAR_SEED) {
      return clone(global.SOLAR_SEED);
    }
    return {
      version: 1,
      settings: {
        shellyMode: 'period',
        tariffs: [{ from: '2024-01-01', pricePerKwh: 0.294 }],
        feedInTariff: 0,
        preShellyEstimate: {
          enabled: false,
          annualYieldKwh: 650
        }
      },
      systems: [],
      readings: [],
      yearlyConsumption: []
    };
  }

  function validateAndNormalizeData(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Ungültiges Datenformat: JSON-Objekt erwartet.');
    }
    if (raw.version !== 1) {
      throw new Error('Nicht unterstützte Daten-Version: ' + String(raw.version));
    }
    if (!raw.settings || typeof raw.settings !== 'object') {
      throw new Error('Einstellungen (settings) fehlen.');
    }
    if (!Array.isArray(raw.systems)) {
      throw new Error('Anlagen-Liste (systems) fehlt.');
    }
    if (!Array.isArray(raw.readings)) {
      throw new Error('Ablesungen (readings) fehlen.');
    }

    var shellyMode = raw.settings.shellyMode === 'cumulative' ? 'cumulative' : 'period';
    var tariffs = Array.isArray(raw.settings.tariffs)
      ? raw.settings.tariffs
          .filter(function (t) { return t && typeof t.from === 'string' && Number.isFinite(Number(t.pricePerKwh)); })
          .map(function (t) { return { from: t.from, pricePerKwh: Number(t.pricePerKwh) }; })
      : [];
    if (tariffs.length === 0) {
      tariffs.push({ from: '2024-01-01', pricePerKwh: 0.294 });
    }
    var feedInTariff = Number(raw.settings.feedInTariff);
    if (!Number.isFinite(feedInTariff)) feedInTariff = 0;

    var rawEst = raw.settings.preShellyEstimate && typeof raw.settings.preShellyEstimate === 'object'
      ? raw.settings.preShellyEstimate
      : {};
    var estYield = Number(rawEst.annualYieldKwh);
    var preShellyEstimate = {
      enabled: Boolean(rawEst.enabled),
      annualYieldKwh: Number.isFinite(estYield) && estYield > 0 ? estYield : 650
    };

    var systems = raw.systems.map(function (s, idx) {
      var costItems = Array.isArray(s.costItems)
        ? s.costItems
            .map(function (item, itemIdx) {
              if (!item || typeof item !== 'object') return null;
              var amount = item.amountEur === null || item.amountEur === undefined || item.amountEur === ''
                ? null
                : Number(item.amountEur);
              if (amount === null || !Number.isFinite(amount)) return null;
              return {
                id: String(item.id || ('ci-' + (idx + 1) + '-' + (itemIdx + 1))),
                label: String(item.label || 'Kostenpunkt'),
                amountEur: Math.round(amount * 100) / 100
              };
            })
            .filter(function (item) { return item !== null; })
        : [];

      var cost = null;
      if (costItems.length > 0) {
        var sum = costItems.reduce(function (acc, item) { return acc + item.amountEur; }, 0);
        cost = Math.round(sum * 100) / 100;
      } else {
        var legacy = s.costEur === null || s.costEur === undefined || s.costEur === ''
          ? null
          : Number(s.costEur);
        cost = legacy !== null && Number.isFinite(legacy) ? legacy : null;
      }

      return {
        id: String(s.id || ('s' + (idx + 1))),
        from: String(s.from || ''),
        name: String(s.name || ''),
        costEur: cost,
        costItems: costItems
      };
    });

    var readings = raw.readings.map(function (r, idx) {
      var imp = Number(r.gridImportKwh);
      var exp = Number(r.gridExportKwh);
      var sh = r.shellyKwh === null || r.shellyKwh === undefined || r.shellyKwh === ''
        ? null
        : Number(r.shellyKwh);
      if (!r.datetime || !Number.isFinite(imp) || !Number.isFinite(exp)) {
        throw new Error('Ungültige Ablesung an Position ' + (idx + 1));
      }
      return {
        id: String(r.id || ('r' + (idx + 1))),
        datetime: String(r.datetime),
        gridImportKwh: imp,
        gridExportKwh: exp,
        shellyKwh: sh !== null && Number.isFinite(sh) ? sh : null,
        note: r.note ? String(r.note) : ''
      };
    });

    var yearlyConsumption = Array.isArray(raw.yearlyConsumption)
      ? raw.yearlyConsumption
          .filter(function (y) { return y && Number.isFinite(Number(y.year)) && Number.isFinite(Number(y.kwh)); })
          .map(function (y) { return { year: Math.round(Number(y.year)), kwh: Number(y.kwh) }; })
      : [];

    return {
      version: 1,
      settings: {
        shellyMode: shellyMode,
        tariffs: tariffs,
        feedInTariff: feedInTariff,
        preShellyEstimate: preShellyEstimate
      },
      systems: systems,
      readings: readings,
      yearlyConsumption: yearlyConsumption
    };
  }

  function readLocalStorage() {
    try {
      var text = global.localStorage.getItem(STORAGE_KEY);
      if (!text) return null;
      return validateAndNormalizeData(JSON.parse(text));
    } catch (_err) {
      return null;
    }
  }

  function writeLocalStorage(data) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (_err) {
      // Ignoriere Speicherfehler im privaten Modus o. ä.
    }
  }

  function checkAuth() {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      authRequiredState = false;
      authenticatedState = true;
      currentMode = 'local';
      return Promise.resolve({ authRequired: false, authenticated: true, offline: true });
    }
    return apiFetch('/api/auth', { method: 'GET' }).then(function (res) {
      if (!res.ok) {
        authRequiredState = false;
        authenticatedState = true;
        return { authRequired: false, authenticated: true, offline: true };
      }
      return parseJsonSafe(res).then(function (payload) {
        if (!payload || typeof payload !== 'object') {
          authRequiredState = false;
          authenticatedState = true;
          return { authRequired: false, authenticated: true, offline: true };
        }
        authRequiredState = Boolean(payload.authRequired);
        authenticatedState = !authRequiredState || Boolean(payload.authenticated);
        return {
          authRequired: authRequiredState,
          authenticated: authenticatedState
        };
      });
    }).catch(function () {
      authRequiredState = false;
      authenticatedState = true;
      return { authRequired: false, authenticated: true, offline: true };
    });
  }

  function login(password) {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      authRequiredState = false;
      authenticatedState = true;
      return Promise.resolve({ authRequired: false, authenticated: true });
    }
    return apiFetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: String(password == null ? '' : password) })
    }).then(function (res) {
      return parseJsonSafe(res).then(function (payload) {
        if (res.status === 401) {
          authRequiredState = true;
          authenticatedState = false;
          throw createAuthError((payload && payload.error) || 'Falsches Passwort.');
        }
        if (!res.ok) {
          throw new Error((payload && payload.error) || ('Anmeldung fehlgeschlagen (HTTP ' + res.status + ').'));
        }
        authRequiredState = Boolean(payload && payload.authRequired);
        authenticatedState = !authRequiredState || Boolean(payload && payload.authenticated);
        return {
          authRequired: authRequiredState,
          authenticated: authenticatedState
        };
      });
    });
  }

  function logout() {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      authRequiredState = false;
      authenticatedState = true;
      return Promise.resolve({ authRequired: false, authenticated: true });
    }
    return apiFetch('/api/auth', { method: 'DELETE' }).then(function (res) {
      return parseJsonSafe(res).then(function (payload) {
        if (!res.ok) {
          throw new Error((payload && payload.error) || ('Abmelden fehlgeschlagen (HTTP ' + res.status + ').'));
        }
        authRequiredState = Boolean(payload && payload.authRequired);
        authenticatedState = !authRequiredState || Boolean(payload && payload.authenticated);
        return {
          authRequired: authRequiredState,
          authenticated: authenticatedState
        };
      });
    });
  }

  function putCloud(normalized) {
    return apiFetch('/api/data', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalized)
    }).then(function (res) {
      if (res.status === 401) {
        authRequiredState = true;
        authenticatedState = false;
        throw createAuthError('Sitzung abgelaufen. Bitte erneut anmelden.');
      }
      return parseJsonSafe(res).then(function (payload) {
        if (res.status === 503) {
          var err503 = new Error((payload && payload.error) || 'Cloud-Speicher ist nicht konfiguriert.');
          err503.code = 'CLOUD_UNAVAILABLE';
          err503.status = 503;
          throw err503;
        }
        if (!res.ok) {
          throw new Error((payload && payload.error) || ('Cloud-Speicherung fehlgeschlagen (HTTP ' + res.status + ').'));
        }
        return payload;
      });
    });
  }

  function loadLocalFallback() {
    currentMode = 'local';
    var local = readLocalStorage();
    if (local) return local;
    var seed = getSeed();
    writeLocalStorage(seed);
    return seed;
  }

  function loadData() {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      return Promise.resolve(loadLocalFallback());
    }

    return apiFetch('/api/data', { method: 'GET' }).then(function (res) {
      if (res.status === 401) {
        authRequiredState = true;
        authenticatedState = false;
        throw createAuthError('Anmeldung erforderlich.');
      }
      if (res.status === 503 || !res.ok) {
        return loadLocalFallback();
      }
      return parseJsonSafe(res).then(function (payload) {
        if (!payload || typeof payload !== 'object') {
          return loadLocalFallback();
        }
        if (payload.initialized === false) {
          var initial = readLocalStorage() || getSeed();
          return putCloud(initial).then(function () {
            writeLocalStorage(initial);
            currentMode = 'cloud';
            return initial;
          }).catch(function (err) {
            if (err && err.code === 'AUTH_REQUIRED') throw err;
            currentMode = 'local';
            writeLocalStorage(initial);
            return initial;
          });
        }
        if (payload.initialized === true && payload.data) {
          var normalized = validateAndNormalizeData(payload.data);
          writeLocalStorage(normalized);
          currentMode = 'cloud';
          return normalized;
        }
        return loadLocalFallback();
      });
    }).catch(function (err) {
      if (err && err.code === 'AUTH_REQUIRED') throw err;
      return loadLocalFallback();
    });
  }

  function saveData(data) {
    var normalized = validateAndNormalizeData(data);
    writeLocalStorage(normalized);
    if (currentMode !== 'cloud' || !isHttpOrigin() || typeof global.fetch !== 'function') {
      return Promise.resolve(normalized);
    }
    return putCloud(normalized).then(function () {
      return normalized;
    });
  }

  function resetToSeed() {
    var seed = getSeed();
    return saveData(seed);
  }

  function storageMode() {
    return currentMode;
  }

  function isAuthRequired() {
    return authRequiredState;
  }

  function isAuthenticated() {
    return authenticatedState;
  }

  function triggerDownload(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function todayIsoDate() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function exportJson(data) {
    var normalized = validateAndNormalizeData(data);
    var json = JSON.stringify(normalized, null, 2);
    triggerDownload('solar-data-' + todayIsoDate() + '.json', json, 'application/json;charset=utf-8');
  }

  function readFileAsText(file) {
    if (file && typeof file.text === 'function') {
      return file.text();
    }
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('Datei konnte nicht gelesen werden.')); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function importJson(file) {
    var textPromise = typeof file === 'string' ? Promise.resolve(file) : readFileAsText(file);
    return textPromise.then(function (text) {
      var parsed;
      try {
        parsed = JSON.parse(text);
      } catch (_err) {
        throw new Error('Datei enthält kein gültiges JSON.');
      }
      return validateAndNormalizeData(parsed);
    });
  }

  function csvFmt(val, decimals) {
    if (val === null || val === undefined || !Number.isFinite(val)) return '';
    return val.toFixed(decimals).replace('.', ',');
  }

  function csvEscape(str) {
    var s = String(str == null ? '' : str);
    if (s.indexOf(';') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportCsv(intervals) {
    var list = Array.isArray(intervals) ? intervals : [];
    var header = [
      'Von',
      'Bis',
      'Tage',
      'Anlage',
      'Netzbezug [kWh]',
      'Einspeisung [kWh]',
      'Netzbezug/Tag [kWh]',
      'Einspeisung/Tag [kWh]',
      'Solar [kWh]',
      'Eigenverbrauch [kWh]',
      'Eigenverbrauch [%]',
      'Hausverbrauch [kWh]',
      'Autarkie [%]',
      'Ersparnis [EUR]',
      'Ersparnis/Tag [EUR]'
    ].join(';');

    var rows = list.map(function (iv) {
      return [
        csvEscape(String(iv.from || '').slice(0, 10)),
        csvEscape(String(iv.to || '').slice(0, 10)),
        csvFmt(iv.days, 2),
        csvEscape(iv.systemName),
        csvFmt(iv.gridImport, 2),
        csvFmt(iv.gridExport, 2),
        csvFmt(iv.perDay ? iv.perDay.gridImport : null, 2),
        csvFmt(iv.perDay ? iv.perDay.gridExport : null, 2),
        csvFmt(iv.solar, 2),
        csvFmt(iv.selfConsumption, 2),
        csvFmt(iv.selfRate !== null ? iv.selfRate * 100 : null, 2),
        csvFmt(iv.houseConsumption, 2),
        csvFmt(iv.autarky !== null ? iv.autarky * 100 : null, 2),
        csvFmt(iv.savings, 2),
        csvFmt(iv.perDay ? iv.perDay.savings : null, 2)
      ].join(';');
    });

    var csvContent = '\uFEFF' + [header].concat(rows).join('\r\n');
    triggerDownload('solar-auswertung-' + todayIsoDate() + '.csv', csvContent, 'text/csv;charset=utf-8');
  }

  global.Solar = global.Solar || {};
  global.Solar.store = {
    load: loadData,
    loadData: loadData,
    save: saveData,
    saveData: saveData,
    reset: resetToSeed,
    resetToSeed: resetToSeed,
    getSeed: getSeed,
    checkAuth: checkAuth,
    login: login,
    logout: logout,
    storageMode: storageMode,
    authRequired: isAuthRequired,
    isAuthRequired: isAuthRequired,
    isAuthenticated: isAuthenticated,
    exportJson: exportJson,
    importJson: importJson,
    exportCsv: exportCsv,
    validateData: validateAndNormalizeData
  };
})(window);
