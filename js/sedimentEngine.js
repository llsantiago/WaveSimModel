/* =========================================================================
   WSM — Wave Simulation Model
   Module: sedimentEngine.js
   Parametric / Conceptual Coastal Morphodynamics:
   - Dean Equilibrium Profile h(x) = A(D50) * x^(2/3)
   - Conceptual Storm Beach Erosion (Dean number Ω)
   - Reflective Toe Scour (Kr & permeability scaling)
   - CERC Potential Longshore Sediment Transport (Ql)
   ========================================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./waveEngine3d.js'));
  } else {
    root.SedimentEngine = factory(root.WaveEngine3D);
  }
})(typeof self !== 'undefined' ? self : this, function (WE) {
  'use strict';

  var G = WE ? WE.G : 9.80665;
  var RHO_W = 1025;
  var RHO_S = 2650;
  var SED_POROSITY = 0.40;
  var CERC_K = 0.39;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * Settling velocity ws (m/s) via Ferguson & Church (2004) for quartz sand.
   */
  function computeFallVelocity(d50Mm) {
    var d = clamp(Number(d50Mm) || 0.25, 0.08, 3.0) / 1000.0; // meters
    var s = (RHO_S - RHO_W) / RHO_W;
    var nu = 1.0e-6; // kinematic viscosity of seawater (~20 C)
    var C1 = 18.0;
    var C2 = 1.0;
    return (s * G * d * d) / (C1 * nu + Math.sqrt(0.75 * C2 * s * G * d * d * d));
  }

  /**
   * Dean (1977, 1991) equilibrium profile scale parameter A (m^(1/3)) from D50 (mm).
   * Smooth monotonic fit to Dean's tabulated values (0.15 mm -> 0.085, 0.25 -> 0.115, 0.50 -> 0.16, 1.0 -> 0.21).
   */
  function computeDeanA(d50Mm) {
    var ws = computeFallVelocity(d50Mm);
    return clamp(0.067 * Math.pow(ws * 100.0, 0.44), 0.055, 0.30);
  }

  /**
   * Generate Dean equilibrium seabed elevation y(x) relative to SWL=0
   * xDistOffshore >= 0 (meters seaward from shoreline).
   */
  function computeDeanDepth(xDistOffshore, d50Mm) {
    var A = computeDeanA(d50Mm);
    var x = Math.max(0, Number(xDistOffshore) || 0);
    return A * Math.pow(x, 2 / 3);
  }

  /**
   * Evaluate conceptual storm erosion, frontal toe scour, and CERC longshore drift.
   */
  function evaluateSedimentDynamics(params) {
    var wave = params.wave;
    var def = params.defense;
    var d50Mm = clamp(Number(params.d50Mm) || 0.28, 0.10, 2.0);
    var stormHours = clamp(Number(params.stormHours) || 6.0, 0.0, 72.0);

    var Hb = wave && wave.breaking ? wave.breaking.Hb : (Number(params.Hs) || 1.5);
    var Tp = wave ? wave.Tp : (Number(params.Tp) || 8.0);
    var thetaBRad = wave && wave.breaking ? wave.breaking.thetaBRad : 0.0;
    var gammaB = wave && wave.breaking ? wave.breaking.gammaB : 0.78;

    var ws = computeFallVelocity(d50Mm);
    var deanA = computeDeanA(d50Mm);

    // Dimensionless fall velocity (Dean number Ω = Hb / (ws * Tp))
    var deanOmega = Hb / Math.max(1e-4, ws * Tp);

    // Beach morphodynamic state (Wright & Short)
    var morphState = 'intermediaria';
    var morphLabel = 'Praia Intermediária';
    if (deanOmega < 1.5) {
      morphState = 'refletiva';
      morphLabel = 'Praia Refletiva';
    } else if (deanOmega > 5.5) {
      morphState = 'dissipativa';
      morphLabel = 'Praia Dissipativa';
    }

    // Conceptual storm erosion retreat & lowering
    var timeFactor = 1.0 - Math.exp(-stormHours / 12.0);
    var erosiveDrive = Math.max(0.0, (deanOmega - 1.2) / 5.0);
    var protectionFactor = 1.0;
    if (def) {
      if (def.kind === 'breakwater') {
        // Breakwater reduces lee wave energy proportional to Kt^2
        protectionFactor = clamp(def.Kt * def.Kt, 0.08, 0.95);
      } else if (def.kind === 'vertical' || def.kind === 'sloped') {
        // Hard/flexible revetment blocks inland shoreline retreat (transfers energy to toe scour)
        protectionFactor = 0.15;
      }
    }
    var shorelineRetreatM = clamp(Hb * 3.8 * erosiveDrive * timeFactor * protectionFactor, 0.0, 25.0);
    var bermLoweringM = clamp(Hb * 0.42 * erosiveDrive * timeFactor * protectionFactor, 0.0, 2.2);

    // Conceptual Frontal Toe Scour S_max (Sumer & Fredsøe / Fowler reflection scaling)
    // Strongest at impermeable vertical walls (high Kr, low porosity), minimal at natural beach or permeable rock armour
    var scourDepthM = 0.0;
    var scourRisk = 'baixo';
    if (def && def.kind !== 'beach') {
      var krFactor = Math.pow(clamp(def.Kr, 0.05, 1.0), 1.45);
      var permRelief = 1.0 - 0.55 * clamp(def.porosity, 0.0, 0.55);
      var grainRelief = clamp(Math.pow(0.25 / d50Mm, 0.25), 0.70, 1.25);
      var bwScale = def.kind === 'breakwater' ? 0.65 : 1.0;
      scourDepthM = clamp(0.85 * def.HsToe * krFactor * permRelief * grainRelief * bwScale * (0.35 + 0.65 * timeFactor), 0.02, 2.6);
      if (scourDepthM >= 0.90) {
        scourRisk = 'critico';
      } else if (scourDepthM >= 0.45) {
        scourRisk = 'alto';
      } else if (scourDepthM >= 0.20) {
        scourRisk = 'moderado';
      }
    }

    // CERC Potential Longshore Sediment Transport Formula (m^3/s)
    // Ql = K * (rho * g^(3/2)) / (16 * sqrt(gamma_b) * (rho_s - rho) * (1 - p)) * Hb^(5/2) * sin(2 * alpha_b)
    var effHb = (def && def.kind === 'breakwater') ? Hb * clamp(0.35 + 0.65 * def.Kt, 0.35, 1.0) : Hb;
    var cercCoeff = (CERC_K * RHO_W * Math.pow(G, 1.5)) /
      (16.0 * Math.sqrt(gammaB) * (RHO_S - RHO_W) * (1.0 - SED_POROSITY));
    var qlM3sSigned = cercCoeff * Math.pow(effHb, 2.5) * Math.sin(2.0 * thetaBRad);
    var qlM3s = Math.abs(qlM3sSigned);
    var qlM3Day = qlM3s * 86400.0;
    var qlM3Year = qlM3Day * 365.0;
    var driftDirection = Math.abs(qlM3sSigned) < 1e-5 ? 0 : (qlM3sSigned > 0 ? 1 : -1);

    // Normalized suspended sediment intensity [0..1] for 3D particle plume
    var suspensionIndex = clamp(
      0.20 + 0.45 * clamp(Hb / 3.0, 0, 1) + 0.25 * clamp(scourDepthM / 1.4, 0, 1) + 0.15 * clamp(0.25 / d50Mm, 0, 1),
      0.08,
      1.0
    );

    return {
      d50Mm: d50Mm,
      wsMs: ws,
      deanA: deanA,
      deanOmega: deanOmega,
      morphState: morphState,
      morphLabel: morphLabel,
      stormHours: stormHours,
      shorelineRetreatM: shorelineRetreatM,
      bermLoweringM: bermLoweringM,
      scourDepthM: scourDepthM,
      scourRisk: scourRisk,
      qlM3s: qlM3s,
      qlM3sSigned: qlM3sSigned,
      qlM3Day: qlM3Day,
      qlM3Year: qlM3Year,
      driftDirection: driftDirection,
      suspensionIndex: suspensionIndex
    };
  }

  return {
    RHO_S: RHO_S,
    CERC_K: CERC_K,
    computeFallVelocity: computeFallVelocity,
    computeDeanA: computeDeanA,
    computeDeanDepth: computeDeanDepth,
    evaluateSedimentDynamics: evaluateSedimentDynamics
  };
});