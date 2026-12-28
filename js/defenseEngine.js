/* =========================================================================
   WSM — Wave Simulation Model
   Module: defenseEngine.js
   Coastal Defense Catalog (7 families / 8 configurations) + EurOtop (2018)
   Parametric Hydraulic Evaluation: γf, Porosity, Kr, Kt, Runup R2%, Overtopping q.
   ========================================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./waveEngine3d.js'));
  } else {
    root.DefenseEngine = factory(root.WaveEngine3D);
  }
})(typeof self !== 'undefined' ? self : this, function (WE) {
  'use strict';

  var G = WE ? WE.G : 9.80665;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  var STRUCTURES = [
    {
      id: 'praia_natural',
      family: 'praia_natural',
      name: 'Praia Natural (Dissipativa)',
      shortName: 'Praia Natural',
      category: 'Natural',
      kind: 'beach',
      defaultPorosity: 0.38,
      minPorosity: 0.25,
      maxPorosity: 0.45,
      defaultCrestElev: 2.2,
      defaultSlopeCot: 15.0,
      baseGammaF: 1.0,
      baseKr: 0.14,
      bullnoseFactor: 1.0,
      permeableAllowed: true,
      description: 'Perfil praial arenoso sem obra rígida. Dissipa energia na zona de surfe, sujeito a recuo erosivo em tempestades.'
    },
    {
      id: 'bagwall',
      family: 'bagwall',
      name: 'Bagwall (Geocontêineres / Geotubos)',
      shortName: 'Bagwall',
      category: 'Flexível',
      kind: 'sloped',
      defaultPorosity: 0.22,
      minPorosity: 0.05,
      maxPorosity: 0.35,
      defaultCrestElev: 3.4,
      defaultSlopeCot: 1.35,
      baseGammaF: 0.72,
      baseKr: 0.48,
      bullnoseFactor: 1.0,
      permeableAllowed: true,
      description: 'Sacos ou tubos geotêxteis preenchidos com areia empilhados em talude. Boa rugosidade intermediária e absorção parcial.'
    },
    {
      id: 'muro_lego',
      family: 'muro_lego',
      name: 'Muro de Concreto tipo Lego (Blocos)',
      shortName: 'Muro Lego',
      category: 'Rígida / Modular',
      kind: 'sloped',
      defaultPorosity: 0.08,
      minPorosity: 0.0,
      maxPorosity: 0.20,
      defaultCrestElev: 3.8,
      defaultSlopeCot: 0.45,
      baseGammaF: 0.90,
      baseKr: 0.74,
      bullnoseFactor: 1.0,
      permeableAllowed: true,
      description: 'Blocos pré-moldados encaixados em degraus íngremes. Baixa permeabilidade, reflexão moderada a alta.'
    },
    {
      id: 'muro_vertical',
      family: 'muro_vertical',
      name: 'Muro Vertical de Concreto',
      shortName: 'Muro Vertical',
      category: 'Rígida / Refletora',
      kind: 'vertical',
      defaultPorosity: 0.0,
      minPorosity: 0.0,
      maxPorosity: 0.08,
      defaultCrestElev: 4.0,
      defaultSlopeCot: 0.0,
      baseGammaF: 1.0,
      baseKr: 0.90,
      bullnoseFactor: 1.0,
      permeableAllowed: false,
      description: 'Parede vertical lisa impermeável. Alta reflexão de onda (Kr ~ 0.90) e elevado potencial de solapamento no pé.'
    },
    {
      id: 'muro_recurvo',
      family: 'muro_vertical',
      name: 'Muro Recurvo (Defletor de Onda)',
      shortName: 'Muro Recurvo',
      category: 'Rígida / Defletora',
      kind: 'vertical',
      defaultPorosity: 0.0,
      minPorosity: 0.0,
      maxPorosity: 0.08,
      defaultCrestElev: 4.0,
      defaultSlopeCot: 0.0,
      baseGammaF: 1.0,
      baseKr: 0.88,
      bullnoseFactor: 0.55,
      permeableAllowed: false,
      description: 'Muro vertical com coroamento recurvado (defletor) que devolve o jato ao mar, reduzindo significativamente o galgamento (EurOtop 2018).'
    },
    {
      id: 'enrocamento',
      family: 'enrocamento',
      name: 'Enrocamento de Pedra (Rocha Permeável)',
      shortName: 'Enrocamento',
      category: 'Permeável / Dissipativa',
      kind: 'sloped',
      defaultPorosity: 0.42,
      minPorosity: 0.20,
      maxPorosity: 0.60,
      defaultCrestElev: 4.0,
      defaultSlopeCot: 1.5,
      rockMassTon: 2.0,
      rockDensityKgM3: 2650,
      homogeneousRock: false,
      hasGeotextileBackfill: true,
      baseGammaF: 0.45,
      baseKr: 0.34,
      bullnoseFactor: 1.0,
      permeableAllowed: true,
      description: 'Muro de enrocamento com blocos de rocha (padrão 2 t, Dn50 ≈ 0,91 m), crista de 0,80 m, dente de fundação (0,80 × 1,00 m), envoltória filtrante em Bidim e aterro compactado no fundo.'
    },
    {
      id: 'revestimento_escalonado',
      family: 'revestimento_escalonado',
      name: 'Revestimento Escalonado (Degraus)',
      shortName: 'Escalonado',
      category: 'Rígida / Dissipativa',
      kind: 'sloped',
      defaultPorosity: 0.05,
      minPorosity: 0.0,
      maxPorosity: 0.18,
      defaultCrestElev: 3.8,
      defaultSlopeCot: 1.6,
      baseGammaF: 0.68,
      baseKr: 0.52,
      bullnoseFactor: 1.0,
      permeableAllowed: true,
      description: 'Talude em degraus de concreto que promovem turbulência e dissipação durante o espraiamento, reduzindo R2% frente a rampa lisa.'
    },
    {
      id: 'quebra_mar',
      family: 'quebra_mar',
      name: 'Quebra-mar Destacado (Submerso / Emerso)',
      shortName: 'Quebra-mar',
      category: 'Ao Largo / Atenuação',
      kind: 'breakwater',
      defaultPorosity: 0.42,
      minPorosity: 0.10,
      maxPorosity: 0.60,
      defaultCrestElev: 1.2,
      defaultSlopeCot: 1.8,
      rockMassTon: 2.0,
      rockDensityKgM3: 2650,
      homogeneousRock: false,
      baseGammaF: 0.50,
      baseKr: 0.36,
      bullnoseFactor: 1.0,
      permeableAllowed: true,
      description: 'Estrutura destacada na zona de arrebentação. Quando Rc < 0 atua submerso (transmissão Kt mais alta); quando Rc ≥ 0 atua emerso com forte sombra de onda.'
    }
  ];

  function getStructureById(id) {
    for (var i = 0; i < STRUCTURES.length; i++) {
      if (STRUCTURES[i].id === id) return STRUCTURES[i];
    }
    return STRUCTURES[0];
  }

  /**
   * Evaluate coastal defense hydraulics using EurOtop (2018) parametric equations.
   */
  function evaluateDefense(params) {
    var st = getStructureById(params.structureId);
    var Hs = Math.max(0.1, Number(params.Hs) || 1.8);
    var Tp = Math.max(2.0, Number(params.Tp) || 9.0);
    var Tm10 = Tp / 1.1; // EurOtop 2018 standard spectral relation
    var L0m = (G * Tm10 * Tm10) / (2 * Math.PI);

    var swl = Number(params.swl) || 0.0;
    var crestElev = params.crestElev != null ? Number(params.crestElev) : st.defaultCrestElev;
    var Rc = crestElev - swl; // Freeboard above SWL (negative = submerged)
    var porosity = clamp(params.porosity != null ? Number(params.porosity) : st.defaultPorosity, 0.0, 0.60);
    var slopeCot = params.slopeCot != null ? Number(params.slopeCot) : st.defaultSlopeCot;
    var thetaDeg = Math.abs(Number(params.thetaDeg) || 0);
    var beachSlope = Math.max(0.01, Number(params.beachSlope) || 0.05);
    var hToe = Math.max(0.3, Number(params.hToe) || (1.6 + Math.max(0, swl)));

    // Rock armour mass W50 (tons) -> nominal diameter Dn50 (m) and Dn50-coupled hydraulic permeability P (Van der Meer)
    var rockMassTon = st.rockMassTon
      ? clamp(params.rockMassTon != null ? Number(params.rockMassTon) : st.rockMassTon, 0.2, 12.0)
      : null;
    var rockDn50 = null;
    var vdmPermP = null;
    var dn50PermBoost = 0.0;
    if (rockMassTon) {
      var rhoRock = st.rockDensityKgM3 || 2650;
      rockDn50 = Math.cbrt((rockMassTon * 1000.0) / rhoRock); // ~0.910 m for 2.0 t
      // Larger Dn50 opens wider voids -> higher hydraulic permeability & notional P (0.10..0.60)
      // With geotextile (Bidim) + compacted backfill behind wall, P sits in semi-permeable/permeable range (~0.40..0.52)
      var baseP = st.hasGeotextileBackfill
        ? (0.24 + 0.44 * porosity)
        : (st.homogeneousRock ? (0.36 + 0.38 * porosity) : (0.18 + 0.55 * porosity));
      dn50PermBoost = clamp((rockDn50 - 0.65) * 0.14, -0.06, 0.12);
      vdmPermP = clamp(baseP + dn50PermBoost, 0.10, 0.60);
    }

    // Wave height at structure toe (depth-limited by breaking)
    var HsToe = Math.min(Hs, 0.78 * hToe);
    if (st.kind === 'breakwater') {
      HsToe = Math.min(Hs, 0.78 * Math.max(hToe, 2.2));
    }

    // EurOtop 2018 obliquity factor (eq. 5.29)
    var gammaBeta = clamp(1.0 - 0.0033 * Math.min(thetaDeg, 80), 0.72, 1.0);

    // Effective roughness factor γf adjusted by porosity and rock Dn50 (larger permeable blocks dissipate more runup)
    var porosityDelta = porosity - st.defaultPorosity;
    var gammaF = clamp(st.baseGammaF - 0.35 * porosityDelta - dn50PermBoost * 0.45, 0.35, 1.0);

    // Effective reflection coefficient Kr (Zanuttigh & van der Meer inspired scaling)
    var tanAlpha = st.kind === 'vertical' ? 8.0 : (st.kind === 'beach' ? beachSlope : (1.0 / Math.max(0.25, slopeCot)));
    var xiM = tanAlpha / Math.sqrt(Math.max(1e-4, HsToe / L0m));
    var krPorosityAdj = clamp(1.0 - 0.65 * porosity, 0.55, 1.05);
    var Kr;
    if (st.kind === 'vertical') {
      Kr = clamp(st.baseKr * (1.0 - 0.25 * porosity), 0.68, 0.96);
    } else if (st.kind === 'beach') {
      Kr = clamp(0.10 * Math.pow(xiM, 0.85), 0.05, 0.35);
    } else {
      var krCurve = Math.tanh(0.16 * Math.pow(xiM, 1.35));
      Kr = clamp(0.55 * st.baseKr + 0.45 * krCurve * gammaF * krPorosityAdj, 0.16, 0.88);
    }

    // Transmission coefficient Kt (for detached breakwater: d'Angremond / van der Meer)
    var Kt = 0.0;
    var breakwaterMode = null;
    if (st.kind === 'breakwater') {
      breakwaterMode = Rc < 0 ? 'submerso' : 'emerso';
      // Relative crest freeboard Rc / HsToe
      var relRc = Rc / Math.max(0.15, HsToe);
      // d'Angremond style linear-bounded decay + porous transmission floor
      var ktRaw = -0.4 * relRc + 0.64 * Math.pow(1.0 / Math.max(0.5, 2.0), 0.31) * (1 - Math.exp(-0.5 * xiM));
      var porousLeak = 0.22 * porosity;
      Kt = clamp(ktRaw + porousLeak, 0.08, 0.92);
      if (Rc < 0) {
        // Submerged breakwater allows more wave transmission as submergence increases
        Kt = clamp(Math.max(Kt, 0.52 + 0.22 * Math.min(1.5, Math.abs(relRc))), 0.40, 0.94);
      } else {
        // Emerged breakwater sharply attenuates wave height in lee zone
        Kt = clamp(Math.min(Kt, 0.50 * Math.exp(-0.85 * relRc) + porousLeak * 0.6), 0.07, 0.65);
      }
    }

    // Runup R2% (EurOtop 2018 eq. 5.1 & 5.2)
    var R2;
    if (st.kind === 'beach') {
      // Stockdon (2006) style dissipative beach runup for consistency with natural shore
      R2 = 1.1 * (0.35 * beachSlope * Math.sqrt(HsToe * L0m) + 0.5 * Math.sqrt(HsToe * L0m * (0.563 * beachSlope * beachSlope + 0.004)));
      R2 = clamp(R2, 0.15 * HsToe, 2.5 * HsToe);
    } else if (st.kind === 'vertical') {
      // Equivalent vertical wall splash/runup height
      R2 = clamp(HsToe * (1.35 + 0.35 * Kr) * gammaBeta * st.bullnoseFactor, 0.5 * HsToe, 2.6 * HsToe);
    } else {
      var rBreaking = 1.65 * gammaF * gammaBeta * xiM * HsToe;
      var rNonBreaking = 1.00 * gammaF * gammaBeta * (4.0 - 1.5 / Math.sqrt(Math.max(0.25, xiM))) * HsToe;
      var rPermeableCap = (1.0 - 0.22 * porosity) * rNonBreaking;
      R2 = clamp(Math.min(rBreaking, rPermeableCap), 0.2 * HsToe, 2.5 * HsToe);
    }

    // Mean overtopping discharge q in m^3/(s*m), converted to L/(s*m)
    var qM3 = 0.0;
    var effRc = Math.max(0.0, Rc);
    if (st.kind === 'beach') {
      // Conceptual berm overwash when R2% exceeds berm crest
      if (Rc <= 0) {
        qM3 = 0.09 * Math.sqrt(G * Math.pow(HsToe, 3)) + 0.54 * Math.sqrt(G * Math.pow(Math.abs(Rc), 3));
      } else if (R2 > Rc) {
        qM3 = 0.03 * Math.sqrt(G * Math.pow(HsToe, 3)) * Math.exp(-2.8 * (Rc / Math.max(0.1, R2)));
      }
    } else if (st.kind === 'vertical') {
      // EurOtop (2018) Chapter 7 — Vertical wall (smooth blend between non-impulsive & impulsive regimes)
      var relH = hToe / Math.max(0.15, HsToe);
      if (Rc <= 0) {
        qM3 = 0.047 * Math.sqrt(G * Math.pow(HsToe, 3)) + 0.54 * Math.sqrt(G * Math.pow(Math.abs(Rc), 3));
      } else {
        var qNonImp = 0.047 * Math.sqrt(G * Math.pow(HsToe, 3)) * Math.exp(-Math.pow(2.35 * effRc / (HsToe * gammaBeta), 1.3));
        var qImp = 0.011 * Math.sqrt(G * Math.pow(HsToe, 3)) * Math.pow(Math.max(0.12, effRc / HsToe), -2.0);
        qImp = Math.min(qImp, 0.09 * Math.sqrt(G * Math.pow(HsToe, 3)) * Math.exp(-1.5 * effRc / HsToe));
        // Smooth transition weight (0 for deep non-impulsive, 1 for shallow impulsive)
        var wImp = clamp((2.2 - relH) / 1.2, 0.0, 1.0);
        qM3 = qNonImp * (1.0 - wImp) + Math.max(qNonImp, qImp) * wImp;
      }
      // Bullnose / recurved crown reduction (EurOtop 2018 Sec 7.3.6)
      qM3 *= st.bullnoseFactor;
    } else {
      // EurOtop (2018) eq. 5.10 & 5.11 for sloping dikes, rock armour, bagwall, stepped & breakwater
      if (Rc <= 0) {
        qM3 = 0.09 * Math.sqrt(G * Math.pow(HsToe, 3)) + 0.54 * Math.sqrt(G * Math.pow(Math.abs(Rc), 3));
      } else {
        var qBreak = (0.023 / Math.sqrt(tanAlpha)) * xiM * Math.sqrt(G * Math.pow(HsToe, 3)) *
          Math.exp(-Math.pow(2.7 * effRc / (Math.max(0.2, xiM * HsToe * gammaF * gammaBeta)), 1.3));
        var qMax = 0.09 * Math.sqrt(G * Math.pow(HsToe, 3)) *
          Math.exp(-Math.pow(1.5 * effRc / (Math.max(0.2, HsToe * gammaF * gammaBeta)), 1.3));
        qM3 = Math.min(qBreak, qMax);
      }
      // Permeable core additional dissipation
      qM3 *= (1.0 - 0.35 * porosity);
    }

    var qLsm = Math.max(0.0, qM3 * 1000.0); // L/(s·m)

    // Operational hazard level (EurOtop 2018 Table 3.1 / 3.3 guidance)
    var hazardLevel = 'seguro';
    var hazardLabel = 'Seguro (< 0,1 L/s·m)';
    if (qLsm >= 10.0) {
      hazardLevel = 'critico';
      hazardLabel = 'Crítico — Risco Estrutural (≥ 10 L/s·m)';
    } else if (qLsm >= 1.0) {
      hazardLevel = 'alto';
      hazardLabel = 'Alto — Risco a Veículos/Via (1–10 L/s·m)';
    } else if (qLsm >= 0.1) {
      hazardLevel = 'moderado';
      hazardLabel = 'Moderado — Alerta Pedestres (0,1–1 L/s·m)';
    }

    // Rock armour stability check: Hudson (1959) + Van der Meer (1988, deep/intermediate water, Sd=2, N=3000)
    var armorNs = null;
    var hudsonHmax = null;
    var vdmHmax = null;
    var vdmRegime = null;
    var vdmMinMassTon = null;
    var armorStatus = null;
    if (rockMassTon && rockDn50) {
      var rhoR = st.rockDensityKgM3 || 2650;
      var rhoW = 1025;
      var relDelta = (rhoR - rhoW) / rhoW;
      var effCot = Math.max(0.5, slopeCot);
      var effTan = 1.0 / effCot;

      armorNs = HsToe / Math.max(0.05, relDelta * rockDn50);

      // 1. Hudson (1959) — breaking wave on angular quarry stone trunk (Kd = 2.0)
      var kD = 2.0;
      hudsonHmax = rockDn50 * relDelta * Math.cbrt(kD * effCot);

      // 2. Van der Meer (1988) — includes Tp (via xiM), notional permeability P, and storm duration N=3000, Sd=2
      var P = vdmPermP || 0.45;
      var Sd = 2.0; // start of damage (design stability limit)
      var Nw = 3000.0;
      var damageTerm = Math.pow(Sd / Math.sqrt(Nw), 0.2);
      var xiCrit = Math.pow(6.2 * Math.pow(P, 0.31) * Math.sqrt(effTan), 1.0 / (P + 0.5));
      var nsVdm;
      if (xiM < xiCrit) {
        vdmRegime = 'mergulhante';
        nsVdm = 6.2 * Math.pow(P, 0.18) * damageTerm * Math.pow(Math.max(0.25, xiM), -0.5);
      } else {
        vdmRegime = 'ascendente';
        nsVdm = 1.0 * Math.pow(P, -0.13) * damageTerm * Math.sqrt(effCot) * Math.pow(Math.max(0.25, xiM), P);
      }
      nsVdm = clamp(nsVdm, 0.8, 3.8);
      vdmHmax = nsVdm * relDelta * rockDn50;
      var reqDn50 = HsToe / Math.max(0.1, relDelta * nsVdm);
      vdmMinMassTon = (rhoR * Math.pow(reqDn50, 3)) / 1000.0;

      // Combined operational status anchored on Van der Meer (more complete than Hudson)
      if (HsToe <= vdmHmax * 0.95) {
        armorStatus = 'Estável';
      } else if (HsToe <= vdmHmax * 1.20) {
        armorStatus = 'Acomodação';
      } else {
        armorStatus = 'Risco movim.';
      }
    }

    return {
      structure: st,
      structureId: st.id,
      kind: st.kind,
      breakwaterMode: breakwaterMode,
      rockMassTon: rockMassTon,
      rockDn50: rockDn50,
      vdmPermP: vdmPermP,
      armorNs: armorNs,
      hudsonHmax: hudsonHmax,
      vdmHmax: vdmHmax,
      vdmRegime: vdmRegime,
      vdmMinMassTon: vdmMinMassTon,
      armorStatus: armorStatus,
      HsToe: HsToe,
      HsLee: st.kind === 'breakwater' ? HsToe * Kt : 0,
      hToe: hToe,
      swl: swl,
      crestElev: crestElev,
      Rc: Rc,
      porosity: porosity,
      slopeCot: slopeCot,
      gammaF: gammaF,
      gammaBeta: gammaBeta,
      xiM: xiM,
      Kr: Kr,
      Kt: Kt,
      R2: R2,
      runupElev: swl + R2,
      qM3sm: qM3,
      qLsm: qLsm,
      hazardLevel: hazardLevel,
      hazardLabel: hazardLabel
    };
  }

  return {
    STRUCTURES: STRUCTURES,
    getStructureById: getStructureById,
    evaluateDefense: evaluateDefense
  };
});