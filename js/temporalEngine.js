/* =========================================================================
   WSM — Wave Simulation Model
   Module: temporalEngine.js (UMD — Node.js + Browser)
   UNIFIED Multi-Year (0–10 yrs) Morphodynamic + Hydrodynamic Evolution Engine:
   - Single source of truth consumed by ALL 5 views (3D Orbit, 3D Section,
     3D Plan, 2D Runup & Swash, and Temporal Evolution Plan + Curves).
   - Coupled feedback: shoreline erosion / coastal squeeze + toe scour increases
     local water depth hToe(t) -> increases HsToe(t), R2%(t) and overtopping q(t).
   - Accretion (e.g. salient behind detached breakwater) widens the beach and
     reduces local wave impact over time.
   ========================================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./waveEngine3d.js'),
      require('./defenseEngine.js'),
      require('./sedimentEngine.js')
    );
  } else {
    root.TemporalEngine = factory(root.WaveEngine3D, root.DefenseEngine, root.SedimentEngine);
  }
})(typeof self !== 'undefined' ? self : this, function (WE, DE, SE) {
  'use strict';

  var G = WE ? WE.G : 9.80665;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * Hallermeier (1981) depth of closure Dc (m).
   */
  function computeClosureDepth(Hs, Tp) {
    var he = Math.max(0.4, (Number(Hs) || 1.8) * 1.35);
    var t = Math.max(3.0, Number(Tp) || 9.0);
    var dc = 2.28 * he - 68.5 * ((he * he) / (G * t * t));
    return clamp(dc, 2.5, 12.5);
  }

  /**
   * Simulate unified multi-year evolution (month 0 to years * 12).
   * Every snapshot contains both morphodynamics (yShoreline, deltaCenter, scour)
   * and coupled hydrodynamics (hToe, defense evaluation at that year's seabed!).
   */
  function simulateMultiYearEvolution(opts) {
    opts = opts || {};
    var wave = opts.wave;
    var defense0 = opts.defense;
    var sediment0 = opts.sediment;
    var params = opts.params || {};

    var years = clamp(parseInt(opts.years, 10) || 5, 1, 10);
    var totalMonths = years * 12;
    var structureLenM = clamp(Number(opts.structureLenM) || 100, 40, 220);
    var bgTrendMYr = clamp(Number(opts.bgTrendMYr != null ? opts.bgTrendMYr : 0.0), -3.5, 3.5);
    var slrMmYr = clamp(Number(opts.slrMmYr != null ? opts.slrMmYr : 3.2), 0.0, 12.0);
    var useSeasonality = opts.useSeasonality !== false;

    var Hs = Math.max(0.2, Number(params.Hs) || (wave ? wave.Hs : 1.8));
    var Tp = Math.max(2.5, Number(params.Tp) || (wave ? wave.Tp : 9.0));
    var swl0 = Number(params.swl != null ? params.swl : (defense0 ? defense0.swl : 1.8));
    var beachSlope = clamp(Number(params.beachSlope) || (wave ? wave.beachSlope : 0.055), 0.015, 0.20);
    var thetaDeg = Number(params.thetaDeg) || 0;
    var d50Mm = clamp(Number(params.d50Mm) || (sediment0 ? sediment0.d50Mm : 0.28), 0.10, 2.0);

    var Dc = computeClosureDepth(Hs, Tp);
    var Db = 1.8;
    var activeHeight = Dc + Db;

    // Bruun Rule retreat rate (m/yr, negative = landward erosion)
    var activeSlope = Math.max(0.012, beachSlope * 0.55);
    var bruunMYr = -(slrMmYr / 1000.0) / activeSlope;

    // 1D Alongshore grid: z from -250 m to +250 m (101 nodes, dz = 5 m)
    var N = 101;
    var zMin = -250;
    var zMax = 250;
    var dz = (zMax - zMin) / (N - 1);
    var gridZ = [];
    for (var i = 0; i < N; i++) {
      gridZ.push(zMin + i * dz);
    }

    var halfL = structureLenM / 2.0;
    var stKind = defense0 ? defense0.kind : 'beach';
    var Kr = defense0 ? clamp(defense0.Kr, 0.05, 0.96) : 0.14;
    var Kt = defense0 ? clamp(defense0.Kt, 0.05, 0.95) : 0.0;
    var porosity = defense0 ? clamp(defense0.porosity, 0.0, 0.55) : 0.38;
    var qlDay = sediment0 ? Math.max(0, sediment0.qlM3Day) : 0;
    var driftDir = sediment0 ? sediment0.driftDirection : (Math.abs(thetaDeg) < 1 ? 0 : (thetaDeg > 0 ? 1 : -1));
    var driftSign = driftDir === 0 ? 1 : driftDir;
    var obliquityFactor = clamp(Math.abs(thetaDeg) / 30.0, 0.0, 1.3);

    var gDiffMonth = clamp((qlDay * 30.0) / Math.max(2.0, activeHeight) * 0.18 + 38.0 * Math.pow(Hs, 1.5), 25.0, 420.0);

    var y = new Array(N).fill(0.0);
    var initialBeachWidth = 18.0;
    var baseHToe = Math.max(0.6, 1.0 + Math.max(0, swl0 * 0.7));

    var idxCenter = Math.floor(N / 2);
    var upZ = -driftSign * Math.min(210, halfL + 55);
    var downZ = driftSign * Math.min(210, halfL + 55);
    var idxUp = clamp(Math.round((upZ - zMin) / dz), 2, N - 3);
    var idxDown = clamp(Math.round((downZ - zMin) / dz), 2, N - 3);

    // Base equilibrium toe scour capacity (reaches ~90% over ~2 years for hard reflective walls)
    var maxScourCapacity = 0.0;
    if (defense0 && stKind !== 'beach') {
      var krFactor = Math.pow(Kr, 1.45);
      var permRelief = 1.0 - 0.55 * porosity;
      var grainRelief = clamp(Math.pow(0.25 / d50Mm, 0.25), 0.70, 1.25);
      var bwScale = stKind === 'breakwater' ? 0.65 : 1.0;
      maxScourCapacity = clamp(0.95 * defense0.HsToe * krFactor * permRelief * grainRelief * bwScale, 0.03, 2.6);
    }

    function buildSnapshot(monthIdx, yArr) {
      var yearVal = monthIdx / 12.0;
      var accArea = 0;
      var eroArea = 0;
      for (var k = 0; k < N; k++) {
        if (yArr[k] > 0) accArea += yArr[k] * dz;
        else eroArea += Math.abs(yArr[k]) * dz;
      }

      var dCenter = yArr[idxCenter];
      var dUp = yArr[idxUp];
      var dDown = yArr[idxDown];
      var frontWidth = clamp(initialBeachWidth + dCenter, 0.0, 60.0);

      // Progressive toe scour growth over time (0 at Ano 0, grows asymptotically with storm exposure)
      var scourTimeFactor = monthIdx === 0 ? 0.0 : (1.0 - Math.exp(-yearVal / 1.4));
      // If beach is accreting strongly in front, scour is buried/reduced; if eroding, scour intensifies
      var scourEroBoost = dCenter < 0 ? clamp(1.0 + Math.abs(dCenter) / 25.0, 1.0, 1.45) : clamp(1.0 - dCenter / 20.0, 0.2, 1.0);
      var scourDepthM = stKind === 'beach' ? 0.0 : clamp(maxScourCapacity * scourTimeFactor * scourEroBoost, 0.0, 2.6);

      // Coupled sea-level rise + morphological bed change at toe -> dynamic hToe(t) and swl(t)
      var slrM = (slrMmYr / 1000.0) * yearVal;
      var swlAtT = swl0 + slrM;
      // Shoreline erosion lowers seabed at toe by ~deltaCenter * beachSlope; accretion raises seabed!
      var bedShiftAtToe = dCenter * beachSlope * 0.85;
      var hToeAtT = clamp(baseHToe + slrM - bedShiftAtToe + scourDepthM * 0.65, 0.45, 7.5);

      // Re-evaluate EurOtop hydraulics at Year t so ALL views share exact evolved R2%, q, Rc, Kr, Kt!
      var defAtT = DE ? DE.evaluateDefense({
        structureId: defense0 ? defense0.structureId : (params.structureId || 'enrocamento'),
        Hs: wave && wave.breaking ? wave.breaking.Hb : Hs,
        Tp: Tp,
        hToe: hToeAtT,
        swl: swlAtT,
        crestElev: params.crestElev != null ? params.crestElev : (defense0 ? defense0.crestElev : 4.0),
        porosity: porosity,
        slopeCot: params.slopeCot != null ? params.slopeCot : (defense0 ? defense0.slopeCot : 2.0),
        rockMassTon: params.rockMassTon != null ? params.rockMassTon : (defense0 ? defense0.rockMassTon : 2.0),
        thetaDeg: wave && wave.breaking ? wave.breaking.thetaBDeg : thetaDeg,
        beachSlope: beachSlope
      }) : defense0;

      // Normalized vertical seabed shift for 3D / 2D cross-section visualization
      var bermDeltaY = clamp(dCenter * beachSlope * 1.15, -2.0, 1.8);

      return {
        month: monthIdx,
        year: Number(yearVal.toFixed(2)),
        yShoreline: yArr.slice(),
        deltaCenter: Number(dCenter.toFixed(2)),
        deltaUpdrift: Number(dUp.toFixed(2)),
        deltaDowndrift: Number(dDown.toFixed(2)),
        frontalBeachWidthM: Number(frontWidth.toFixed(2)),
        scourDepthM: Number(scourDepthM.toFixed(2)),
        bermDeltaY: Number(bermDeltaY.toFixed(3)),
        swlAtT: Number(swlAtT.toFixed(3)),
        hToeAtT: Number(hToeAtT.toFixed(2)),
        defenseAtT: defAtT,
        accretionVolumeM3: Math.round(accArea * activeHeight),
        erosionVolumeM3: Math.round(eroArea * activeHeight),
        netVolumeM3: Math.round((accArea - eroArea) * activeHeight)
      };
    }

    var snapshots = [buildSnapshot(0, y)];

    var subSteps = 6;
    var dtMonth = 1.0 / subSteps;
    var dtYear = dtMonth / 12.0;
    var diffAlpha = Math.min(0.32, (gDiffMonth * dtMonth) / (dz * dz));

    for (var m = 1; m <= totalMonths; m++) {
      var seasonEnergy = useSeasonality ? (1.0 + 0.25 * Math.sin((2 * Math.PI * (m - 4)) / 12.0)) : 1.0;
      var seasonalShift = useSeasonality ? (-0.95 * (Hs / 2.0) * Math.sin((2 * Math.PI * (m - 4)) / 12.0)) : 0.0;

      for (var s = 0; s < subSteps; s++) {
        var yNext = y.slice();

        for (var j = 1; j < N - 1; j++) {
          var z = gridZ[j];
          var inStructSpan = Math.abs(z) <= halfL;

          var lap = y[j - 1] - 2.0 * y[j] + y[j + 1];
          var dy = diffAlpha * lap;
          var dyBg = (bgTrendMYr + bruunMYr) * dtYear;
          var dyStruct = 0.0;

          if (stKind === 'breakwater') {
            var shelter = clamp(1.0 - Kt, 0.05, 0.94);
            var leeSigma = halfL * 0.48 + 6.0;
            var leeBell = Math.exp(-(z * z) / (2.0 * leeSigma * leeSigma));

            var targetSalient = clamp(24.0 * Math.pow(shelter, 1.25) * clamp(structureLenM / 95.0, 0.65, 1.45), 1.5, 28.0);
            var growthRate = 0.55 * seasonEnergy * clamp(Hs / 1.8, 0.45, 1.6);
            var accTerm = Math.max(0, (targetSalient - y[j])) * growthRate * leeBell * dtYear;

            var downCenter = driftSign * (halfL + 62.0);
            var upCenter = -driftSign * (halfL + 42.0);
            var downBell = Math.exp(-Math.pow(z - downCenter, 2) / (2.0 * 44.0 * 44.0));
            var upBell = Math.exp(-Math.pow(z - upCenter, 2) / (2.0 * 30.0 * 30.0));

            var driftPower = clamp(Math.pow(Hs / 1.8, 1.45) * obliquityFactor * shelter * seasonEnergy, 0.0, 2.2);
            var downErosion = -6.8 * driftPower * downBell * dtYear;
            var upFillet = 1.25 * driftPower * upBell * dtYear;

            dyStruct = accTerm + downErosion + upFillet;
          } else if (stKind === 'vertical' || stKind === 'sloped') {
            var reflDrive = Math.pow(Kr, 1.55) * (1.0 - 0.55 * porosity) * clamp(Hs / 1.8, 0.45, 1.8) * seasonEnergy;
            var spanProfile = Math.exp(-Math.pow(Math.max(0, Math.abs(z) - halfL), 2) / (2.0 * 14.0 * 14.0));
            var frontalLoss = -2.65 * reflDrive * spanProfile * dtYear;

            var dDown = Math.abs(z - driftSign * (halfL + 22.0));
            var dUp = Math.abs(z + driftSign * (halfL + 22.0));
            var flankDown = -2.4 * reflDrive * (0.45 + 0.85 * obliquityFactor) * Math.exp(-(dDown * dDown) / (2.0 * 24.0 * 24.0)) * dtYear;
            var flankUp = -0.85 * reflDrive * Math.exp(-(dUp * dUp) / (2.0 * 20.0 * 20.0)) * dtYear;

            dyStruct = frontalLoss + flankDown + flankUp;

            if (inStructSpan && porosity >= 0.30 && dyBg < 0) {
              dyBg *= 0.65;
            }
          }

          var nextVal = y[j] + dy + dyBg + dyStruct;
          if ((stKind === 'vertical' || stKind === 'sloped') && inStructSpan) {
            nextVal = Math.max(-initialBeachWidth, nextVal);
          }
          yNext[j] = clamp(nextVal, -38.0, 35.0);
        }

        yNext[0] = yNext[1];
        yNext[N - 1] = yNext[N - 2];
        y = yNext;
      }

      var yForSnap = y.slice();
      if (useSeasonality && stKind === 'beach') {
        for (var q = 0; q < N; q++) {
          yForSnap[q] = Number((yForSnap[q] + seasonalShift * 0.45).toFixed(2));
        }
      }
      snapshots.push(buildSnapshot(m, yForSnap));
    }

    function evaluateVerdictForSnap(snap) {
      var yr = Math.max(0.1, snap.year);
      var cRate = snap.deltaCenter / yr;
      var verdict = 'equilibrio';
      var verdictLabel = 'Equilíbrio Dinâmico';
      var verdictDetail = 'Condição inicial / variações moderadas na linha de costa.';

      if (snap.month === 0) {
        verdict = 'equilibrio';
        verdictLabel = 'Estado Inicial (Ano 0)';
        verdictDetail = 'Linha de costa de referência antes da evolução multi-anual. Avance o controle de anos ou clique em Animar.';
      } else if (stKind === 'breakwater') {
        if (snap.deltaCenter >= 2.0 && snap.deltaDowndrift <= -1.5) {
          verdict = 'acrecao_com_erosao_sotamar';
          verdictLabel = 'Acreção na Sombra + Erosão a Sotamar';
          verdictDetail = 'Saliente/tômbolo atrás do quebra-mar (+' + snap.deltaCenter.toFixed(1) + ' m) com déficit erosivo a sotamar (' + snap.deltaDowndrift.toFixed(1) + ' m) no Ano ' + snap.year.toFixed(1) + '.';
        } else if (snap.deltaCenter >= 1.5) {
          verdict = 'acrecao';
          verdictLabel = 'Acreção Dominante (Saliente)';
          verdictDetail = 'Retenção de sedimentos atrás do quebra-mar (+' + snap.deltaCenter.toFixed(1) + ' m no Ano ' + snap.year.toFixed(1) + ').';
        } else if (snap.deltaDowndrift <= -2.0) {
          verdict = 'erosao';
          verdictLabel = 'Erosão Dominante';
          verdictDetail = 'Déficit regional/sotamar supera a capacidade de retenção da obra.';
        }
      } else if (stKind === 'vertical' || stKind === 'sloped') {
        if (snap.frontalBeachWidthM <= 4.0) {
          verdict = 'coastal_squeeze';
          verdictLabel = 'Estreitamento Costeiro (Perda da Faixa de Areia)';
          verdictDetail = 'Retroterra protegida, mas a praia frontal estreitou para ~' + snap.frontalBeachWidthM.toFixed(1) + ' m, aumentando a prof. no pé (' + snap.hToeAtT.toFixed(2) + ' m) e o galgamento.';
        } else if (snap.deltaCenter <= -2.0 || snap.deltaDowndrift <= -2.5) {
          verdict = 'erosao_frontal';
          verdictLabel = 'Erosão Frontal & Efeito de Extremidade';
          verdictDetail = 'Perda frontal (' + snap.deltaCenter.toFixed(1) + ' m) e recuo lateral a sotamar (' + snap.deltaDowndrift.toFixed(1) + ' m) no Ano ' + snap.year.toFixed(1) + '.';
        } else if (snap.deltaCenter >= 1.5) {
          verdict = 'acrecao';
          verdictLabel = 'Acreção / Estabilização';
          verdictDetail = 'Engorda à frente da estrutura (+' + snap.deltaCenter.toFixed(1) + ' m no Ano ' + snap.year.toFixed(1) + ').';
        }
      } else {
        if (snap.deltaCenter <= -1.5) {
          verdict = 'erosao';
          verdictLabel = 'Erosão Costeira Progressiva';
          verdictDetail = 'Recuo médio de ' + cRate.toFixed(2) + ' m/ano (total ' + snap.deltaCenter.toFixed(1) + ' m no Ano ' + snap.year.toFixed(1) + ').';
        } else if (snap.deltaCenter >= 1.5) {
          verdict = 'acrecao';
          verdictLabel = 'Acreção Natural';
          verdictDetail = 'Avanço médio de +' + cRate.toFixed(2) + ' m/ano (total +' + snap.deltaCenter.toFixed(1) + ' m no Ano ' + snap.year.toFixed(1) + ').';
        }
      }
      return { verdict: verdict, verdictLabel: verdictLabel, verdictDetail: verdictDetail };
    }

    for (var si = 0; si < snapshots.length; si++) {
      var vd = evaluateVerdictForSnap(snapshots[si]);
      snapshots[si].verdict = vd.verdict;
      snapshots[si].verdictLabel = vd.verdictLabel;
      snapshots[si].verdictDetail = vd.verdictDetail;
    }

    var finalSnap = snapshots[snapshots.length - 1];
    return {
      years: years,
      totalMonths: totalMonths,
      structureId: defense0 ? defense0.structureId : 'praia_natural',
      structureName: defense0 && defense0.structure ? defense0.structure.name : 'Praia Natural',
      structureKind: stKind,
      structureLenM: structureLenM,
      halfL: halfL,
      closureDepthM: Number(Dc.toFixed(2)),
      activeHeightM: Number(activeHeight.toFixed(2)),
      bruunMYr: Number(bruunMYr.toFixed(3)),
      bgTrendMYr: bgTrendMYr,
      slrMmYr: slrMmYr,
      driftDir: driftDir,
      gridZ: gridZ,
      idxCenter: idxCenter,
      idxUp: idxUp,
      idxDown: idxDown,
      snapshots: snapshots,
      summary: {
        verdict: finalSnap.verdict,
        verdictLabel: finalSnap.verdictLabel,
        verdictDetail: finalSnap.verdictDetail,
        finalDeltaCenter: finalSnap.deltaCenter,
        finalDeltaUpdrift: finalSnap.deltaUpdrift,
        finalDeltaDowndrift: finalSnap.deltaDowndrift,
        centerRateMYr: Number((finalSnap.deltaCenter / years).toFixed(2)),
        downdriftRateMYr: Number((finalSnap.deltaDowndrift / years).toFixed(2)),
        finalBeachWidthM: finalSnap.frontalBeachWidthM,
        finalScourDepthM: finalSnap.scourDepthM,
        finalHToeM: finalSnap.hToeAtT,
        finalQLsm: finalSnap.defenseAtT ? finalSnap.defenseAtT.qLsm : 0,
        accretionVolumeM3: finalSnap.accretionVolumeM3,
        erosionVolumeM3: finalSnap.erosionVolumeM3,
        netVolumeM3: finalSnap.netVolumeM3
      }
    };
  }

  function exportTemporalCsv(sim) {
    if (!sim || !Array.isArray(sim.snapshots)) return '';
    var lines = [
      'Mes;Ano;Estrutura;Delta_Centro_m;Delta_Barlamar_m;Delta_Sotamar_m;Largura_Praia_Frontal_m;Solapamento_m;Prof_Pe_m;Galgamento_Ls_m;Vol_Acrecao_m3;Vol_Erosao_m3;Vol_Liquido_m3;Diagnostico'
    ];
    for (var i = 0; i < sim.snapshots.length; i++) {
      var s = sim.snapshots[i];
      lines.push([
        s.month,
        s.year.toFixed(2),
        '"' + String(sim.structureName || '').replace(/"/g, '""') + '"',
        s.deltaCenter.toFixed(2),
        s.deltaUpdrift.toFixed(2),
        s.deltaDowndrift.toFixed(2),
        s.frontalBeachWidthM.toFixed(2),
        s.scourDepthM.toFixed(2),
        s.hToeAtT.toFixed(2),
        (s.defenseAtT ? s.defenseAtT.qLsm : 0).toFixed(2),
        s.accretionVolumeM3,
        s.erosionVolumeM3,
        s.netVolumeM3,
        '"' + String(s.verdictLabel || '').replace(/"/g, '""') + '"'
      ].join(';'));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  return {
    computeClosureDepth: computeClosureDepth,
    simulateMultiYearEvolution: simulateMultiYearEvolution,
    exportTemporalCsv: exportTemporalCsv
  };
});