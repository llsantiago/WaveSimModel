/* =========================================================================
   WSM — Wave Simulation Model
   Module: spacScenarioLoader.js
   Optional read-only loader for SPAC real port scenarios (data/mares.js &
   data/meteo_2026.js — Areia Branca, Natal, Recife) with standalone fallback presets.
   ========================================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SpacScenarioLoader = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Representative real 2026 presets from SPAC (used immediately and if running standalone)
  var BUILTIN_PRESETS = [
    {
      id: 'natal_ressaca_20260718',
      portId: 'natal',
      portName: 'Natal (COM3DN) — RN',
      date: '2026-07-18',
      label: 'Natal • Ressaca Crítica (18/07/2026 • Sizígia)',
      Hs: 2.71,
      Tp: 8.5,
      thetaDeg: 24,
      swl: 2.39,
      depth: 8.0,
      beachSlope: 0.055,
      d50Mm: 0.28,
      source: 'DHN + CPTEC/INPE WW3 (SPAC 2026)'
    },
    {
      id: 'natal_media_2026',
      portId: 'natal',
      portName: 'Natal (COM3DN) — RN',
      date: '2026-05-15',
      label: 'Natal • Condição Típica Alísios SE',
      Hs: 1.55,
      Tp: 8.2,
      thetaDeg: 20,
      swl: 1.85,
      depth: 8.0,
      beachSlope: 0.055,
      d50Mm: 0.28,
      source: 'DHN + CPTEC/INPE WW3 (SPAC 2026)'
    },
    {
      id: 'areia_branca_sizigia',
      portId: 'areia_branca',
      portName: 'Areia Branca (Termisa) — RN',
      date: '2026-04-18',
      label: 'Areia Branca • Sizígia Extrema (PM 3,61 m)',
      Hs: 1.85,
      Tp: 10.5,
      thetaDeg: 30,
      swl: 3.10,
      depth: 8.5,
      beachSlope: 0.035,
      d50Mm: 0.22,
      source: 'DHN + CPTEC/INPE WW3 (SPAC 2026)'
    },
    {
      id: 'recife_swell_ressaca',
      portId: 'recife',
      portName: 'Porto do Recife — PE',
      date: '2026-07-19',
      label: 'Recife • Ondulação Longa / Ressaca de Inverno',
      Hs: 2.45,
      Tp: 12.8,
      thetaDeg: 18,
      swl: 2.35,
      depth: 9.0,
      beachSlope: 0.06,
      d50Mm: 0.30,
      source: 'DHN + CPTEC/INPE WW3 (SPAC 2026)'
    }
  ];

  // Approximate coastline normal azimuth (deg clockwise from North) to convert compass deg -> obliquity angle
  var COAST_NORMAL_DEG = {
    areia_branca: 20,
    natal: 85,
    recife: 100
  };

  var loadedLive = false;
  var loadingPromise = null;

  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { reject(new Error('Falha ao ler ' + src)); };
      document.head.appendChild(s);
    });
  }

  /**
   * Attempt read-only load of sibling SPAC data files (../sistema_controle_mares/data/*).
   */
  function tryLoadSpacFiles() {
    if (loadedLive && window.TIDE_DATA && window.METEO_DATA) {
      return Promise.resolve({ ok: true, mode: 'live' });
    }
    if (loadingPromise) return loadingPromise;

    loadingPromise = Promise.all([
      loadScriptOnce('../sistema_controle_mares/data/mares.js'),
      loadScriptOnce('../sistema_controle_mares/data/meteo_2026.js')
    ]).then(function () {
      if (window.TIDE_DATA && window.METEO_DATA) {
        loadedLive = true;
        return { ok: true, mode: 'live' };
      }
      return { ok: false, mode: 'builtin' };
    }).catch(function () {
      return { ok: false, mode: 'builtin' };
    });

    return loadingPromise;
  }

  function extractScenarioFromLiveSpac(portId, dateStr) {
    if (!window.TIDE_DATA || !window.METEO_DATA) return null;
    var tPort = (window.TIDE_DATA.ports || []).find(function (p) { return p.id === portId; });
    var mPort = (window.METEO_DATA.ports || []).find(function (p) { return p.id === portId; });
    if (!tPort || !mPort) return null;
    var tDay = tPort.days && tPort.days[dateStr];
    var mDay = mPort.days && mPort.days[dateStr];
    if (!tDay && !mDay) return null;

    var hs = mDay && mDay.hsMax != null ? mDay.hsMax : 1.6;
    var tp = mDay && mDay.tpMean != null ? mDay.tpMean : 8.5;
    var swl = tDay && tDay.max != null ? tDay.max : (tPort.meanLevel || 1.5);

    var waveDirDeg = 90;
    if (mDay && Array.isArray(mDay.slots) && mDay.slots.length) {
      var peakSlot = mDay.slots.reduce(function (best, s) {
        return (s.hs || 0) > (best.hs || 0) ? s : best;
      }, mDay.slots[0]);
      if (peakSlot && peakSlot.waveDirDeg != null) waveDirDeg = peakSlot.waveDirDeg;
    }

    var coastNorm = COAST_NORMAL_DEG[portId] || 90;
    var diff = ((waveDirDeg - coastNorm + 540) % 360) - 180;
    var thetaDeg = Math.max(-55, Math.min(55, Math.round(diff)));

    return {
      portId: portId,
      portName: tPort.shortName + ' (' + tPort.state + ')',
      date: dateStr,
      Hs: Number(hs.toFixed(2)),
      Tp: Number(tp.toFixed(1)),
      thetaDeg: thetaDeg,
      swl: Number(swl.toFixed(2)),
      depth: 8.0,
      beachSlope: portId === 'areia_branca' ? 0.035 : 0.055,
      d50Mm: 0.28,
      waveDirDom: mDay ? (mDay.waveDirDom || '') : '',
      regime: tDay ? (tDay.regime || '') : '',
      source: 'Leitura direta SPAC (DHN + CPTEC/INPE WW3)'
    };
  }

  return {
    BUILTIN_PRESETS: BUILTIN_PRESETS,
    tryLoadSpacFiles: tryLoadSpacFiles,
    extractScenarioFromLiveSpac: extractScenarioFromLiveSpac
  };
});