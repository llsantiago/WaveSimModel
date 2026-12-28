'use strict';

const assert = require('assert');
const WE = require('../js/waveEngine3d.js');
const DE = require('../js/defenseEngine.js');
const SE = require('../js/sedimentEngine.js');
const TE = require('../js/temporalEngine.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('[PASS]', name);
}

// 1. Dispersão linear por bisseção (águas profundas, intermediárias e rasas)
test('WaveEngine3D: dispersão linear converge em águas profundas, intermediárias e rasas', () => {
  const deep = WE.solveDispersion(10, 200);
  assert.strictEqual(deep.regime, 'profunda');
  assert.ok(Math.abs(deep.L - 156.1) < 0.5, `L0 esperado ~156.1 m, obtido ${deep.L}`);
  assert.ok(Math.abs(deep.n - 0.5) < 0.01);

  const shallow = WE.solveDispersion(10, 1.0);
  assert.strictEqual(shallow.regime, 'rasa');
  const cShallowTheory = Math.sqrt(WE.G * 1.0);
  assert.ok(Math.abs(shallow.C - cShallowTheory) < 0.15, `C rasas esperado ~${cShallowTheory}, obtido ${shallow.C}`);
  assert.ok(Math.abs(shallow.n - 1.0) < 0.05);

  const inter = WE.solveDispersion(8, 8);
  assert.strictEqual(inter.regime, 'intermediaria');
  const residual = Math.abs(WE.G * inter.k * Math.tanh(inter.k * 8) - inter.omega * inter.omega);
  assert.ok(residual < 1e-8, `Resíduo da dispersão alto: ${residual}`);
});

// 2. Empinamento (shoaling), refração de Snell, arrebentação e Iribarren
test('WaveEngine3D: shoaling, refração de Snell, quebra (Hb <= 0.78*db) e Iribarren', () => {
  const tr = WE.transformWaveToDepth(2.0, 10.0, 35, 5.0);
  assert.ok(tr.thetaDeg < 35 && tr.thetaDeg > 0, 'Refração deve aproximar onda da normal à costa');
  assert.ok(tr.Kr <= 1.0 && tr.Kr > 0.7);
  assert.ok(tr.Ks > 0.9);

  const brk = WE.computeBreakingPoint(2.0, 10.0, 20, 0.05);
  assert.ok(Math.abs(brk.Hb - 0.78 * brk.db) < 0.02, 'Critério de quebra Hb = 0.78*db');
  assert.ok(brk.Hb > 1.5 && brk.db > 1.8);

  const spill = WE.computeIribarren(0.015, 2.5, 100);
  assert.strictEqual(spill.breakerType, 'spilling');
  const plunge = WE.computeIribarren(0.08, 1.5, 120);
  assert.strictEqual(plunge.breakerType, 'plunging');
  const surge = WE.computeIribarren(0.35, 0.5, 140);
  assert.strictEqual(surge.breakerType, 'collapsing_surging');
});

// 3. Crescimento de ondas pelo vento (CEM / Young & Verhagen)
test('WaveEngine3D: crescimento de onda pelo vento (Young & Verhagen / CEM) cresce com U10 e pista', () => {
  const calm = WE.computeWindWaveGrowth(8, 50, 25);
  const storm = WE.computeWindWaveGrowth(18, 50, 25);
  const longFetch = WE.computeWindWaveGrowth(18, 250, 25);
  assert.ok(storm.Hs > calm.Hs && storm.Tp > calm.Tp);
  assert.ok(longFetch.Hs > storm.Hs && longFetch.Tp > storm.Tp);
});

// 4. Catálogo das 7 famílias de estruturas + EurOtop 2018 monotonicidade
test('DefenseEngine: todas as 7 famílias presentes e monotonicidade física EurOtop 2018', () => {
  const families = new Set(DE.STRUCTURES.map(s => s.family));
  for (const f of ['praia_natural', 'bagwall', 'muro_lego', 'muro_vertical', 'enrocamento', 'revestimento_escalonado', 'quebra_mar']) {
    assert.ok(families.has(f), `Família ausente: ${f}`);
  }

  // Aumentar cota de coroamento Rc reduz overtopping q
  const lowCrest = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.2, Tp: 10, swl: 1.5, crestElev: 2.8, porosity: 0.4 });
  const highCrest = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.2, Tp: 10, swl: 1.5, crestElev: 4.5, porosity: 0.4 });
  assert.ok(highCrest.qLsm < lowCrest.qLsm, 'Maior borda livre Rc deve reduzir overtopping q');

  // Enrocamento permeável tem menor R2%, menor Kr e menor q que muro vertical na mesma cota
  const rock = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.2, Tp: 10, swl: 1.5, crestElev: 3.5, porosity: 0.42 });
  const wall = DE.evaluateDefense({ structureId: 'muro_vertical', Hs: 2.2, Tp: 10, swl: 1.5, crestElev: 3.5, porosity: 0.0 });
  assert.ok(rock.Kr < wall.Kr, 'Enrocamento deve refletir menos que muro vertical');
  assert.ok(rock.qLsm < wall.qLsm, 'Enrocamento permeável deve ter menos overtopping que muro vertical liso');

  // Muro recurvo (bullnose) reduz overtopping frente ao muro vertical simples
  const bullnose = DE.evaluateDefense({ structureId: 'muro_recurvo', Hs: 2.2, Tp: 10, swl: 1.5, crestElev: 3.5, porosity: 0.0 });
  assert.ok(bullnose.qLsm < wall.qLsm, 'Muro recurvo (bullnose) deve reduzir q frente ao muro vertical');

  // Quebra-mar submerso (Rc < 0) tem transmissão Kt maior que emerso (Rc > 0)
  const bwSub = DE.evaluateDefense({ structureId: 'quebra_mar', Hs: 2.0, Tp: 9, swl: 2.0, crestElev: 1.0, porosity: 0.35 });
  const bwEm = DE.evaluateDefense({ structureId: 'quebra_mar', Hs: 2.0, Tp: 9, swl: 2.0, crestElev: 3.5, porosity: 0.35 });
  assert.strictEqual(bwSub.breakwaterMode, 'submerso');
  assert.strictEqual(bwEm.breakwaterMode, 'emerso');
  assert.ok(bwSub.Kt > bwEm.Kt, 'Quebra-mar submerso deve transmitir mais energia (Kt) que emerso');
});

// 5. Sedimentos: perfil de Dean, scour frontal e deriva litorânea CERC
test('SedimentEngine: perfil de Dean, scour maior em muro refletor e deriva CERC', () => {
  const aFine = SE.computeDeanA(0.18);
  const aCoarse = SE.computeDeanA(0.65);
  assert.ok(aCoarse > aFine, 'Areia mais grossa deve produzir perfil de Dean mais íngreme');

  const waveOblique = WE.analyzeWaveState({ Hs: 2.2, Tp: 10, thetaDeg: 28, depth: 8, swl: 1.6, beachSlope: 0.05 });
  const waveNormal = WE.analyzeWaveState({ Hs: 2.2, Tp: 10, thetaDeg: 0, depth: 8, swl: 1.6, beachSlope: 0.05 });

  const defWall = DE.evaluateDefense({ structureId: 'muro_vertical', Hs: 2.2, Tp: 10, swl: 1.6, crestElev: 4.0, porosity: 0.0 });
  const defRock = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.2, Tp: 10, swl: 1.6, crestElev: 4.0, porosity: 0.42 });
  const defBeach = DE.evaluateDefense({ structureId: 'praia_natural', Hs: 2.2, Tp: 10, swl: 1.6, crestElev: 2.2, porosity: 0.38 });

  const sedWall = SE.evaluateSedimentDynamics({ wave: waveOblique, defense: defWall, d50Mm: 0.25, stormHours: 12 });
  const sedRock = SE.evaluateSedimentDynamics({ wave: waveOblique, defense: defRock, d50Mm: 0.25, stormHours: 12 });
  const sedBeach = SE.evaluateSedimentDynamics({ wave: waveOblique, defense: defBeach, d50Mm: 0.25, stormHours: 12 });
  const sedNormal = SE.evaluateSedimentDynamics({ wave: waveNormal, defense: defBeach, d50Mm: 0.25, stormHours: 12 });

  assert.ok(sedWall.scourDepthM > sedRock.scourDepthM, 'Muro vertical refletor deve gerar maior scour que enrocamento permeável');
  assert.strictEqual(sedBeach.scourDepthM, 0, 'Praia natural não possui toe scour estrutural');
  assert.ok(sedBeach.shorelineRetreatM > sedWall.shorelineRetreatM, 'Praia natural sofre maior recuo erosivo que trecho protegido');
  assert.strictEqual(sedNormal.qlM3Day, 0, 'Deriva CERC deve ser 0 para incidência normal (theta=0)');
  assert.ok(sedBeach.qlM3Day > 50, `Deriva CERC oblíqua deve ser significativa, obtido ${sedBeach.qlM3Day}`);
});

// 6. Análise Temporal Multi-Anual (1–10 anos): erosão vs. acreção, estabilidade e CSV
test('TemporalEngine: quebra-mar gera saliente+erosão sotamar, muro reflete mais perda que enrocamento, Bruun e CSV', () => {
  const baseParams = { Hs: 2.1, Tp: 9.5, thetaDeg: 24, depth: 8, swl: 1.8, beachSlope: 0.055, d50Mm: 0.28 };
  const wave = WE.analyzeWaveState(baseParams);

  // 6a. Quebra-mar emerso (Rc > 0) com onda oblíqua -> acreção na sombra + erosão a sotamar
  const defBw = DE.evaluateDefense({ structureId: 'quebra_mar', Hs: wave.breaking.Hb, Tp: 9.5, swl: 1.8, crestElev: 3.4, porosity: 0.35, thetaDeg: 24 });
  const sedBw = SE.evaluateSedimentDynamics({ wave, defense: defBw, d50Mm: 0.28, stormHours: 12 });
  const simBw = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: defBw, sediment: sedBw, years: 5, structureLenM: 110, bgTrendMYr: 0, slrMmYr: 0 });
  assert.strictEqual(simBw.snapshots.length, 61);
  assert.ok(simBw.summary.finalDeltaCenter > 3.0, `Quebra-mar emerso deve gerar acreção (saliente), obtido ${simBw.summary.finalDeltaCenter}`);
  assert.ok(simBw.summary.finalDeltaDowndrift < -1.0, `Quebra-mar com onda oblíqua deve gerar erosão a sotamar, obtido ${simBw.summary.finalDeltaDowndrift}`);

  // 6b. Muro vertical impermeável gera maior erosão frontal/flanking que enrocamento permeável
  const defWall = DE.evaluateDefense({ structureId: 'muro_vertical', Hs: wave.breaking.Hb, Tp: 9.5, swl: 1.8, crestElev: 4.0, porosity: 0.0, thetaDeg: 24 });
  const defRock = DE.evaluateDefense({ structureId: 'enrocamento', Hs: wave.breaking.Hb, Tp: 9.5, swl: 1.8, crestElev: 4.0, porosity: 0.42, thetaDeg: 24 });
  const simWall = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: defWall, sediment: SE.evaluateSedimentDynamics({ wave, defense: defWall, d50Mm: 0.28, stormHours: 12 }), years: 5, bgTrendMYr: 0, slrMmYr: 3.2 });
  const simRock = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: defRock, sediment: SE.evaluateSedimentDynamics({ wave, defense: defRock, d50Mm: 0.28, stormHours: 12 }), years: 5, bgTrendMYr: 0, slrMmYr: 3.2 });
  assert.ok(simWall.summary.finalDeltaCenter < simRock.summary.finalDeltaCenter, 'Muro vertical deve causar maior perda frontal que enrocamento permeável');
  assert.ok(simWall.summary.finalDeltaDowndrift < simRock.summary.finalDeltaDowndrift, 'Muro vertical deve causar maior erosão lateral (flanking) que enrocamento');

  // 6c. Regra de Bruun: SLR > 0 gera maior recuo na praia natural que SLR = 0
  const defBeach = DE.evaluateDefense({ structureId: 'praia_natural', Hs: wave.breaking.Hb, Tp: 9.5, swl: 1.8, crestElev: 2.2, porosity: 0.38, thetaDeg: 24 });
  const sedBeach = SE.evaluateSedimentDynamics({ wave, defense: defBeach, d50Mm: 0.28, stormHours: 12 });
  const simSlr0 = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: defBeach, sediment: sedBeach, years: 10, bgTrendMYr: 0, slrMmYr: 0, useSeasonality: false });
  const simSlr6 = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: defBeach, sediment: sedBeach, years: 10, bgTrendMYr: 0, slrMmYr: 6.0, useSeasonality: false });
  assert.ok(simSlr6.summary.finalDeltaCenter < simSlr0.summary.finalDeltaCenter - 1.0, 'Elevação do nível do mar (Bruun) deve causar recuo erosivo adicional');

  // 6d. Estabilidade numérica em 10 anos (120 meses) para TODAS as 8 estruturas
  for (const st of DE.STRUCTURES) {
    const d = DE.evaluateDefense({ structureId: st.id, Hs: wave.breaking.Hb, Tp: 9.5, swl: 1.8, crestElev: st.defaultCrestElev, porosity: st.defaultPorosity, thetaDeg: 24 });
    const s = SE.evaluateSedimentDynamics({ wave, defense: d, d50Mm: 0.28, stormHours: 12 });
    const sim10 = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: d, sediment: s, years: 10 });
    assert.strictEqual(sim10.snapshots.length, 121);
    for (const snap of sim10.snapshots) {
      assert.ok(Number.isFinite(snap.deltaCenter) && Number.isFinite(snap.deltaDowndrift), `Valor não finito em ${st.id}`);
      for (const yv of snap.yShoreline) {
        assert.ok(Number.isFinite(yv), `NaN/Infinity na linha de costa de ${st.id}`);
      }
    }
  }

  // 6e. Exportação CSV válida
  const csv = TE.exportTemporalCsv(simBw);
  const rows = csv.trim().split(/\r?\n/);
  assert.strictEqual(rows.length, 62, 'CSV de 5 anos deve ter 1 cabeçalho + 61 linhas (mês 0..60)');
  assert.ok(rows[0].includes('Delta_Centro_m') && rows[0].includes('Solapamento_m') && rows[0].includes('Galgamento_Ls_m'));
});

// 7. Acoplamento Unificado (Morfodinâmica -> Hidrodinâmica): erosão ao longo dos anos aprofunda h_toe e aumenta overtopping q
test('Acoplamento Unificado: erosão + scour em muro vertical aumentam h_toe e q entre Ano 0 e Ano 5', () => {
  const baseParams = { Hs: 2.2, Tp: 9.5, thetaDeg: 22, depth: 8, swl: 1.8, beachSlope: 0.055, d50Mm: 0.28, crestElev: 3.6 };
  const wave = WE.analyzeWaveState(baseParams);
  const def0 = DE.evaluateDefense({ structureId: 'muro_vertical', Hs: wave.breaking.Hb, Tp: 9.5, swl: 1.8, crestElev: 3.6, porosity: 0.0, thetaDeg: 22 });
  const sed0 = SE.evaluateSedimentDynamics({ wave, defense: def0, d50Mm: 0.28, stormHours: 12 });
  const sim = TE.simulateMultiYearEvolution({ params: baseParams, wave, defense: def0, sediment: sed0, years: 5, slrMmYr: 3.2 });

  const s0 = sim.snapshots[0];
  const s5 = sim.snapshots[60];
  assert.strictEqual(s0.scourDepthM, 0, 'Scour deve iniciar em 0 no Ano 0');
  assert.ok(s5.scourDepthM > 0.5, `Scour deve crescer até o Ano 5, obtido ${s5.scourDepthM}`);
  assert.ok(s5.hToeAtT > s0.hToeAtT + 0.5, `Profundidade no pé h_toe deve aumentar com erosão/scour (${s0.hToeAtT} -> ${s5.hToeAtT})`);
  assert.ok(s5.defenseAtT.qLsm > s0.defenseAtT.qLsm, `Overtopping q deve agravar com aprofundamento frontal (${s0.defenseAtT.qLsm} -> ${s5.defenseAtT.qLsm})`);
  assert.strictEqual(s0.verdict, 'equilibrio');
});

  // 8. Massa da rocha W50 -> Dn50, permeabilidade nocional P_VdM e estabilidade Van der Meer + Hudson
test('DefenseEngine: massa da rocha W50 escala Dn50, P_VdM, estabilidade Van der Meer/Hudson e reduz galgamento', () => {
  const light = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.1, Tp: 9.5, swl: 1.8, crestElev: 4.0, porosity: 0.48, slopeCot: 1.5, rockMassTon: 0.5 });
  const std2t = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.1, Tp: 9.5, swl: 1.8, crestElev: 4.0, porosity: 0.48, slopeCot: 1.5, rockMassTon: 2.0 });
  const heavy = DE.evaluateDefense({ structureId: 'enrocamento', Hs: 2.1, Tp: 9.5, swl: 1.8, crestElev: 4.0, porosity: 0.48, slopeCot: 1.5, rockMassTon: 5.0 });

  assert.ok(Math.abs(std2t.rockDn50 - 0.91) < 0.01, `Dn50 para 2 t esperado ~0.91 m, obtido ${std2t.rockDn50}`);
  assert.ok(heavy.rockDn50 > std2t.rockDn50 && std2t.rockDn50 > light.rockDn50);
  assert.ok(heavy.vdmPermP > light.vdmPermP, 'Blocos maiores devem elevar permeabilidade nocional P_VdM');
  assert.ok(heavy.vdmHmax > std2t.vdmHmax && std2t.vdmHmax > light.vdmHmax, 'H_est Van der Meer deve crescer com W50');
  assert.ok(heavy.hudsonHmax > std2t.hudsonHmax && std2t.hudsonHmax > light.hudsonHmax, 'H_est Hudson deve crescer com W50');
  assert.ok(heavy.qLsm < light.qLsm, 'Blocos maiores e mais permeáveis devem reduzir galgamento q');
  assert.strictEqual(heavy.armorStatus, 'Estável');
});

console.log(`\nWSM — Todos os ${passed} blocos de testes físicos passaram com sucesso!`);