(function (global) {
  'use strict';

  var STORAGE_KEY = 'solar-data-v1';
  var currentMode = 'local';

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
          installDate: '2023-08-23',
          meterChangeDate: '2024-08-08',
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
      installDate: typeof rawEst.installDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawEst.installDate)
        ? rawEst.installDate
        : '2023-08-23',
      meterChangeDate: typeof rawEst.meterChangeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawEst.meterChangeDate)
        ? rawEst.meterChangeDate
        : '2024-08-08',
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

  function loadData() {
    currentMode = 'local';
    var local = readLocalStorage();
    if (local) return Promise.resolve(local);
    var seed = getSeed();
    writeLocalStorage(seed);
    return Promise.resolve(seed);
  }

  function saveData(data) {
    var normalized = validateAndNormalizeData(data);
    writeLocalStorage(normalized);
    return Promise.resolve(normalized);
  }

  function resetToSeed() {
    var seed = getSeed();
    return saveData(seed);
  }

  function storageMode() {
    return currentMode;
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
    loadData: loadData,
    saveData: saveData,
    resetToSeed: resetToSeed,
    storageMode: storageMode,
    exportJson: exportJson,
    importJson: importJson,
    exportCsv: exportCsv,
    validateData: validateAndNormalizeData
  };
})(window);
