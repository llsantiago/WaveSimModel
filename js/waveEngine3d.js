/* =========================================================================
   WSM — Wave Simulation Model
   Module: waveEngine3d.js
   Linear Wave Theory (Airy dispersion via bisection), Shoaling, Snell Refraction,
   Depth-limited Breaking, Iribarren Number & CEM / Young & Verhagen Wind Growth.
   ========================================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WaveEngine3D = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var G = 9.80665;
  var RHO = 1025;
  var TWO_PI = 2 * Math.PI;
  var DEFAULT_GAMMA_B = 0.78;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * Solve linear dispersion equation: omega^2 = g * k * tanh(k * h)
   * using guaranteed bisection on k > 0.
   */
  function solveDispersion(T, h) {
    var period = Math.max(1.5, Number(T) || 8.0);
    var depth = Math.max(0.05, Number(h) || 5.0);
    var omega = TWO_PI / period;
    var omega2 = omega * omega;
    var k0 = omega2 / G;
    var L0 = TWO_PI / k0;
    var C0 = L0 / period;

    // Bracket [kLow, kHigh] where f(k) = g*k*tanh(k*h) - omega^2 changes sign
    var kLow = 1e-7;
    var kHigh = Math.max(k0 * 2.0, omega / Math.sqrt(G * depth) * 2.0, 1.0);
    while (G * kHigh * Math.tanh(kHigh * depth) < omega2 && kHigh < 1e4) {
      kHigh *= 2.0;
    }

    var kMid = k0;
    for (var iter = 0; iter < 80; iter++) {
      kMid = 0.5 * (kLow + kHigh);
      var val = G * kMid * Math.tanh(kMid * depth) - omega2;
      if (Math.abs(val) < 1e-11 || (kHigh - kLow) < 1e-9) break;
      if (val < 0) {
        kLow = kMid;
      } else {
        kHigh = kMid;
      }
    }

    var k = kMid;
    var kh = k * depth;
    var L = TWO_PI / k;
    var C = L / period;
    var sinh2kh = Math.sinh(Math.min(2 * kh, 50));
    var n = kh > 20 ? 0.5 : 0.5 * (1 + (2 * kh) / sinh2kh);
    var Cg = n * C;
    var Cg0 = 0.5 * C0;

    var regime = 'intermediaria';
    var regimeLabel = 'Águas Intermediárias';
    if (depth / L >= 0.5) {
      regime = 'profunda';
      regimeLabel = 'Águas Profundas';
    } else if (depth / L <= 0.05) {
      regime = 'rasa';
      regimeLabel = 'Águas Rasas';
    }

    return {
      T: period,
      h: depth,
      omega: omega,
      k: k,
      k0: k0,
      kh: kh,
      L: L,
      L0: L0,
      C: C,
      C0: C0,
      Cg: Cg,
      Cg0: Cg0,
      n: n,
      regime: regime,
      regimeLabel: regimeLabel
    };
  }

  /**
   * Iribarren number (surf similarity parameter) xi_0 = tan(beta) / sqrt(H0 / L0)
   */
  function computeIribarren(beachSlope, H0, L0) {
    var m = Math.max(0.005, Number(beachSlope) || 0.05);
    var h0 = Math.max(0.05, Number(H0) || 1.5);
    var l0 = Math.max(1.0, Number(L0) || 100.0);
    var xi0 = m / Math.sqrt(h0 / l0);

    var breakerType = 'plunging';
    var breakerLabel = 'Mergulhante';
    if (xi0 < 0.5) {
      breakerType = 'spilling';
      breakerLabel = 'Deslizante';
    } else if (xi0 > 3.3) {
      breakerType = 'collapsing_surging';
      breakerLabel = 'Ascendente / Colapsante';
    }

    return {
      xi0: xi0,
      breakerType: breakerType,
      breakerLabel: breakerLabel
    };
  }

  /**
   * Transform deep-water / offshore wave (H0, T, theta0Deg) to local depth h
   * via linear shoaling Ks and Snell's law refraction Kr.
   */
  function transformWaveToDepth(H0, T, theta0Deg, h) {
    var disp = solveDispersion(T, h);
    var h0 = Math.max(0.05, Number(H0) || 1.5);
    var theta0Rad = clamp(Number(theta0Deg) || 0, -75, 75) * Math.PI / 180;

    var Ks = Math.sqrt(disp.Cg0 / Math.max(1e-6, disp.Cg));
    var sinTheta = clamp((disp.C / disp.C0) * Math.sin(theta0Rad), -0.995, 0.995);
    var thetaRad = Math.asin(sinTheta);
    var thetaDeg = thetaRad * 180 / Math.PI;
    var Kr = Math.sqrt(Math.max(0.1, Math.cos(theta0Rad)) / Math.max(0.1, Math.cos(thetaRad)));

    var H = h0 * Ks * Kr;
    var steepness = H / disp.L;
    var maxSteepnessH = 0.142 * disp.L * Math.tanh(disp.kh);
    var isBroken = H > DEFAULT_GAMMA_B * disp.h || H > maxSteepnessH;
    var HLimited = Math.min(H, DEFAULT_GAMMA_B * disp.h, maxSteepnessH);

    return {
      disp: disp,
      H0: h0,
      HUnbroken: H,
      H: HLimited,
      Ks: Ks,
      Kr: Kr,
      theta0Deg: theta0Deg,
      thetaDeg: thetaDeg,
      thetaRad: thetaRad,
      steepness: steepness,
      isBroken: isBroken,
      energyDensity: (1 / 8) * RHO * G * HLimited * HLimited,
      energyFlux: (1 / 8) * RHO * G * HLimited * HLimited * disp.Cg
    };
  }

  /**
   * Find breaking point (Hb, db, thetaB, Lb) along a monotonic shoaling seabed
   * where H(db) = gammaB * db (McCowan / depth-limited breaking).
   */
  function computeBreakingPoint(H0, T, theta0Deg, beachSlope, gammaB) {
    var h0 = Math.max(0.05, Number(H0) || 1.5);
    var period = Math.max(1.5, Number(T) || 8.0);
    var gb = clamp(Number(gammaB) || DEFAULT_GAMMA_B, 0.55, 0.95);
    var dispDeep = solveDispersion(period, 200);
    var irib = computeIribarren(beachSlope, h0, dispDeep.L0);

    // Bisection for depth db where H_unbroken(db) - gb * db = 0
    var dLow = 0.08;
    var dHigh = Math.max(h0 * 4.0, 20.0);
    for (var i = 0; i < 60; i++) {
      var dMid = 0.5 * (dLow + dHigh);
      var tr = transformWaveToDepth(h0, period, theta0Deg, dMid);
      var diff = tr.HUnbroken - gb * dMid;
      if (Math.abs(diff) < 1e-4) {
        dLow = dHigh = dMid;
        break;
      }
      if (diff > 0) {
        dLow = dMid;
      } else {
        dHigh = dMid;
      }
    }

    var db = 0.5 * (dLow + dHigh);
    var trB = transformWaveToDepth(h0, period, theta0Deg, db);
    var Hb = gb * db;

    return {
      Hb: Hb,
      db: db,
      Lb: trB.disp.L,
      Cb: trB.disp.C,
      Cgb: trB.disp.Cg,
      thetaBDeg: trB.thetaDeg,
      thetaBRad: trB.thetaRad,
      Ks: trB.Ks,
      Kr: trB.Kr,
      gammaB: gb,
      L0: dispDeep.L0,
      iribarren: irib.xi0,
      breakerType: irib.breakerType,
      breakerLabel: irib.breakerLabel
    };
  }

  /**
   * CEM / Young & Verhagen (1996) finite-depth wind-wave growth reference.
   * u10Ms: wind speed at 10 m (m/s), fetchKm: fetch length (km), depthM: mean water depth (m).
   */
  function computeWindWaveGrowth(u10Ms, fetchKm, depthM) {
    var U = Math.max(1.0, Number(u10Ms) || 10.0);
    var F = Math.max(0.5, Number(fetchKm) || 50.0) * 1000.0; // meters
    var d = Math.max(1.0, Number(depthM) || 20.0);

    var fStar = (G * F) / (U * U);
    var dStar = (G * d) / (U * U);

    // Young & Verhagen (1996) dimensionless wave energy & peak frequency
    var tanhD1 = Math.tanh(0.493 * Math.pow(dStar, 0.75));
    var tanhF1 = Math.tanh(3.13e-3 * Math.pow(fStar, 0.57) / Math.max(1e-6, tanhD1));
    var eps = 3.64e-3 * Math.pow(tanhD1 * tanhF1, 1.74);

    var tanhD2 = Math.tanh(0.331 * Math.pow(dStar, 1.01));
    var tanhF2 = Math.tanh(5.215e-4 * Math.pow(fStar, 0.73) / Math.max(1e-6, tanhD2));
    var nu = 0.133 * Math.pow(tanhD2 * tanhF2, -0.37);

    var Hs = 4.0 * Math.sqrt(eps) * (U * U) / G;
    var Tp = U / (G * nu);

    return {
      u10Ms: U,
      u10Kmh: U * 3.6,
      fetchKm: F / 1000.0,
      depthM: d,
      Hs: clamp(Hs, 0.1, 15.0),
      Tp: clamp(Tp, 2.0, 22.0),
      reference: 'Young & Verhagen (1996) / CEM'
    };
  }

  /**
   * High-level wave state summary for the flume simulator.
   */
  function analyzeWaveState(params) {
    var Hs = Math.max(0.1, Number(params.Hs) || 1.8);
    var Tp = Math.max(2.0, Number(params.Tp) || 9.0);
    var theta0Deg = clamp(Number(params.thetaDeg) || 0, -65, 65);
    var depthOffshore = Math.max(1.5, Number(params.depth) || 8.0);
    var swl = Number(params.swl) || 0.0;
    var beachSlope = clamp(Number(params.beachSlope) || 0.05, 0.01, 0.25);

    var effectiveDepth = Math.max(1.0, depthOffshore + swl);
    var offshore = transformWaveToDepth(Hs, Tp, theta0Deg, effectiveDepth);
    var breaking = computeBreakingPoint(Hs, Tp, theta0Deg, beachSlope, DEFAULT_GAMMA_B);

    return {
      Hs: Hs,
      Tp: Tp,
      theta0Deg: theta0Deg,
      depthOffshore: depthOffshore,
      swl: swl,
      effectiveDepth: effectiveDepth,
      beachSlope: beachSlope,
      offshore: offshore,
      breaking: breaking
    };
  }

  return {
    G: G,
    RHO: RHO,
    DEFAULT_GAMMA_B: DEFAULT_GAMMA_B,
    solveDispersion: solveDispersion,
    computeIribarren: computeIribarren,
    transformWaveToDepth: transformWaveToDepth,
    computeBreakingPoint: computeBreakingPoint,
    computeWindWaveGrowth: computeWindWaveGrowth,
    analyzeWaveState: analyzeWaveState
  };
});