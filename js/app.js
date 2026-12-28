/* =========================================================================
   WSM — Wave Simulation Model
   Module: app.js (ES Module UI Controller)
   ========================================================================= */
import { TankRenderer3D } from './tankRenderer3d.js?v=22';
import { RunupCanvas2D } from './runupCanvas2d.js?v=22';
import { TemporalCanvas } from './temporalCanvas.js?v=18';

const WE = window.WaveEngine3D;
const DE = window.DefenseEngine;
const SE = window.SedimentEngine;
const TE = window.TemporalEngine;
const SL = window.SpacScenarioLoader;

const DEFAULTS = {
  structureId: 'enrocamento',
  crestElev: 4.0,
  porosity: 0.42,
  slopeCot: 1.5,
  rockMassTon: 2.0,
  Hs: 2.10,
  Tp: 9.5,
  thetaDeg: 22,
  swl: 1.80,
  depth: 8.0,
  beachSlope: 0.055,
  d50Mm: 0.28,
  stormHours: 12,
  tempYears: 5,
  tempStructureLenM: 100,
  tempBgTrendMYr: 0.0,
  tempSlrMmYr: 3.2,
  tempSeasonality: true
};

const params = Object.assign({}, DEFAULTS);
let renderer3d = null;
let renderer2d = null;
let rendererTemporal = null;
let lastWave = null;
let lastSediment = null;
let lastTemporalSim = null;
let tempCurrentMonth = 60;
let isTempPlaying = false;
let tempPlayAccum = 0;
let currentCameraMode = 'orbit';
let isPaused = false;

const els = {
  selStructure: document.getElementById('selStructure'),
  structDesc: document.getElementById('structDesc'),
  rngCrest: document.getElementById('rngCrest'),
  valCrest: document.getElementById('valCrest'),
  rngPorosity: document.getElementById('rngPorosity'),
  valPorosity: document.getElementById('valPorosity'),
  rngSlopeCot: document.getElementById('rngSlopeCot'),
  valSlopeCot: document.getElementById('valSlopeCot'),
  rngRockMass: document.getElementById('rngRockMass'),
  valRockMass: document.getElementById('valRockMass'),
  rngHs: document.getElementById('rngHs'),
  valHs: document.getElementById('valHs'),
  rngTp: document.getElementById('rngTp'),
  valTp: document.getElementById('valTp'),
  rngTheta: document.getElementById('rngTheta'),
  valTheta: document.getElementById('valTheta'),
  rngSwl: document.getElementById('rngSwl'),
  valSwl: document.getElementById('valSwl'),
  rngDepth: document.getElementById('rngDepth'),
  valDepth: document.getElementById('valDepth'),
  rngBeachSlope: document.getElementById('rngBeachSlope'),
  valBeachSlope: document.getElementById('valBeachSlope'),
  rngD50: document.getElementById('rngD50'),
  valD50: document.getElementById('valD50'),
  selSpacPreset: document.getElementById('selSpacPreset'),
  btnApplySpacPreset: document.getElementById('btnApplySpacPreset'),
  selSpacLivePort: document.getElementById('selSpacLivePort'),
  inpSpacLiveDate: document.getElementById('inpSpacLiveDate'),
  btnLoadSpacLiveDate: document.getElementById('btnLoadSpacLiveDate'),
  spacLoadStatus: document.getElementById('spacLoadStatus'),
  inpWindKmh: document.getElementById('inpWindKmh'),
  inpFetchKm: document.getElementById('inpFetchKm'),
  btnApplyWindGrowth: document.getElementById('btnApplyWindGrowth'),
  windGrowthOut: document.getElementById('windGrowthOut'),
  btnPauseSim: document.getElementById('btnPauseSim'),
  btnResetDefaults: document.getElementById('btnResetDefaults'),
  btnToggleWsmTheme: document.getElementById('btnToggleWsmTheme'),
  btnOpenTheory: document.getElementById('btnOpenTheory'),
  btnCloseTheory: document.getElementById('btnCloseTheory'),
  theoryModal: document.getElementById('theoryModal'),
  tankCanvasContainer: document.getElementById('tankCanvasContainer'),
  runup2dContainer: document.getElementById('runup2dContainer'),
  runup2dControls: document.getElementById('runup2dControls'),
  hudOverlay: document.getElementById('hudOverlay'),
  btn2dZoomIn: document.getElementById('btn2dZoomIn'),
  btn2dZoomOut: document.getElementById('btn2dZoomOut'),
  btn2dZoomReset: document.getElementById('btn2dZoomReset'),
  chk2dBackwash: document.getElementById('chk2dBackwash'),
  temporalContainer: document.getElementById('temporalContainer'),
  temporalControls: document.getElementById('temporalControls'),
  temporalVerdictBar: document.getElementById('temporalVerdictBar'),
  temporalVerdictBadge: document.getElementById('temporalVerdictBadge'),
  temporalVerdictDetail: document.getElementById('temporalVerdictDetail'),
  temporalVerdictMeta: document.getElementById('temporalVerdictMeta'),
  selTempYears: document.getElementById('selTempYears'),
  btnTempPlay: document.getElementById('btnTempPlay'),
  rngTempMonth: document.getElementById('rngTempMonth'),
  valTempYear: document.getElementById('valTempYear'),
  btnExportTempCsv: document.getElementById('btnExportTempCsv'),
  rngTempLen: document.getElementById('rngTempLen'),
  valTempLen: document.getElementById('valTempLen'),
  rngTempBgTrend: document.getElementById('rngTempBgTrend'),
  valTempBgTrend: document.getElementById('valTempBgTrend'),
  rngTempSlr: document.getElementById('rngTempSlr'),
  valTempSlr: document.getElementById('valTempSlr'),
  chkTempSeason: document.getElementById('chkTempSeason')
};

function populateCatalogs() {
  els.selStructure.innerHTML = DE.STRUCTURES.map((s) =>
    `<option value="${s.id}">${s.name}</option>`
  ).join('');
  els.selStructure.value = params.structureId;

  els.selSpacPreset.innerHTML = SL.BUILTIN_PRESETS.map((p) =>
    `<option value="${p.id}">${p.label}</option>`
  ).join('');
}

function syncControlsFromParams() {
  const st = DE.getStructureById(params.structureId);
  els.selStructure.value = params.structureId;
  els.structDesc.textContent = st.description;

  els.rngCrest.value = params.crestElev;
  els.valCrest.textContent = `${params.crestElev.toFixed(2)} m`;

  els.rngPorosity.disabled = !st.permeableAllowed;
  els.rngPorosity.value = params.porosity;
  els.valPorosity.textContent = st.permeableAllowed
    ? `${Math.round(params.porosity * 100)}%`
    : '0% (Impermeável)';

  els.rngSlopeCot.disabled = st.kind === 'vertical' || st.kind === 'beach';
  els.rngSlopeCot.value = params.slopeCot;
  els.valSlopeCot.textContent = st.kind === 'vertical'
    ? 'Vertical (90°)'
    : (st.kind === 'beach' ? 'Praia natural' : `${params.slopeCot.toFixed(1)} : 1`);

  const hasRock = Boolean(st.rockMassTon);
  els.rngRockMass.disabled = !hasRock;
  els.rngRockMass.value = params.rockMassTon;
  if (hasRock) {
    const dn50 = Math.cbrt((params.rockMassTon * 1000) / (st.rockDensityKgM3 || 2650));
    els.valRockMass.textContent = `${params.rockMassTon.toFixed(1)} t (Dn50 ${dn50.toFixed(2)} m)`;
  } else {
    els.valRockMass.textContent = 'Não aplicável';
  }

  els.rngHs.value = params.Hs;
  els.valHs.textContent = `${params.Hs.toFixed(2)} m`;

  els.rngTp.value = params.Tp;
  els.valTp.textContent = `${params.Tp.toFixed(1)} s`;

  els.rngTheta.value = params.thetaDeg;
  els.valTheta.textContent = `${params.thetaDeg}°`;

  els.rngSwl.value = params.swl;
  els.valSwl.textContent = `${params.swl.toFixed(2)} m`;

  els.rngDepth.value = params.depth;
  els.valDepth.textContent = `${params.depth.toFixed(1)} m`;

  els.rngBeachSlope.value = params.beachSlope;
  els.valBeachSlope.textContent = params.beachSlope.toFixed(3);

  els.rngD50.value = params.d50Mm;
  els.valD50.textContent = `${params.d50Mm.toFixed(2)} mm`;

  els.selTempYears.value = String(params.tempYears);
  els.rngTempLen.value = params.tempStructureLenM;
  els.valTempLen.textContent = `${params.tempStructureLenM} m`;
  els.rngTempBgTrend.value = params.tempBgTrendMYr;
  els.valTempBgTrend.textContent = `${params.tempBgTrendMYr >= 0 ? '+' : ''}${params.tempBgTrendMYr.toFixed(1)} m/ano`;
  els.rngTempSlr.value = params.tempSlrMmYr;
  els.valTempSlr.textContent = `${params.tempSlrMmYr.toFixed(1)} mm/ano`;
  els.chkTempSeason.checked = Boolean(params.tempSeasonality);
}

function formatOvertopping(q) {
  if (q < 0.01) return '< 0.01 L/s·m';
  if (q < 10) return `${q.toFixed(2)} L/s·m`;
  return `${q.toFixed(1)} L/s·m`;
}

function applyActiveSnapshotToAllViews() {
  if (!lastTemporalSim || !lastWave || !lastSediment) return;
  const maxM = lastTemporalSim.totalMonths;
  if (tempCurrentMonth > maxM) tempCurrentMonth = maxM;
  if (tempCurrentMonth < 0) tempCurrentMonth = 0;

  const snap = lastTemporalSim.snapshots[tempCurrentMonth] || lastTemporalSim.snapshots[maxM];
  const defense = snap.defenseAtT;
  const wave = lastWave;
  const sediment = lastSediment;

  els.rngTempMonth.max = String(maxM);
  els.rngTempMonth.value = String(tempCurrentMonth);
  els.valTempYear.textContent = `Ano ${snap.year.toFixed(1)}`;

  // Global Verdict Bar (live at Ano t!)
  els.temporalVerdictBadge.className = `wsm-verdict-badge ${snap.verdict}`;
  els.temporalVerdictBadge.textContent = snap.verdictLabel;
  els.temporalVerdictDetail.textContent = snap.verdictDetail;
  const volSign = snap.netVolumeM3 >= 0 ? '+' : '';
  els.temporalVerdictMeta.textContent =
    `Dc ${lastTemporalSim.closureDepthM.toFixed(1)} m • Prof. pé ${snap.hToeAtT.toFixed(2)} m • Vol: ${volSign}${snap.netVolumeM3.toLocaleString('pt-BR')} m³`;

  // Unified HUD Overlay (3D modes)
  const camTitles = {
    orbit: `3D Livre (Órbita) • Ano ${snap.year.toFixed(1)}`,
    section: `Corte Transversal • Ano ${snap.year.toFixed(1)}`,
    plan: `Planta / Deriva CERC • Ano ${snap.year.toFixed(1)}`
  };
  document.getElementById('hudModeTitle').textContent = camTitles[currentCameraMode] || camTitles.orbit;
  document.getElementById('hudSwl').textContent = `${snap.swlAtT.toFixed(2)} m`;
  document.getElementById('hudRc').textContent =
    `${defense.Rc.toFixed(2)} m${defense.breakwaterMode ? ` (${defense.breakwaterMode})` : ''}`;
  document.getElementById('hudR2').textContent =
    `+${defense.R2.toFixed(2)} m (cota ${defense.runupElev.toFixed(2)} m)`;
  document.getElementById('hudScour').textContent =
    defense.kind === 'beach'
      ? `Δy ${snap.deltaCenter >= 0 ? '+' : ''}${snap.deltaCenter.toFixed(1)} m`
      : `${snap.scourDepthM.toFixed(2)} m (Δy ${snap.deltaCenter >= 0 ? '+' : ''}${snap.deltaCenter.toFixed(1)} m)`;
  const dirLbl = sediment.driftDirection === 0 ? 'Normal (0°)' : (sediment.driftDirection > 0 ? '→ +Z' : '← -Z');
  document.getElementById('hudDrift').textContent =
    `${Math.round(sediment.qlM3Day).toLocaleString('pt-BR')} m³/dia ${dirLbl}`;

  const pill = document.getElementById('hudHazardPill');
  pill.className = `wsm-hazard-pill ${defense.hazardLevel}`;
  pill.textContent = `Ano ${snap.year.toFixed(1)} • Galgamento: ${formatOvertopping(defense.qLsm)} • ${defense.hazardLabel.split('—')[0].trim()}`;

  // Bottom KPI cards — 100% driven by the SAME active snapshot!
  document.getElementById('kpiWave').textContent =
    `Hb ${wave.breaking.Hb.toFixed(2)} m • L ${wave.offshore.disp.L.toFixed(0)} m`;
  document.getElementById('kpiWaveSub').textContent =
    `${wave.offshore.disp.regimeLabel} • Prof. pé ${snap.hToeAtT.toFixed(2)} m • θb ${wave.breaking.thetaBDeg.toFixed(1)}°`;

  document.getElementById('kpiIribarren').textContent = `ξ₀ = ${wave.breaking.iribarren.toFixed(2)}`;
  document.getElementById('kpiIribarrenSub').textContent = wave.breaking.breakerLabel;

  document.getElementById('kpiKrKt').textContent =
    defense.kind === 'breakwater'
      ? `Kr ${defense.Kr.toFixed(2)} / Kt ${defense.Kt.toFixed(2)}`
      : `Kr ${defense.Kr.toFixed(2)} • γf ${defense.gammaF.toFixed(2)}`;
  const kpiKrSubEl = document.getElementById('kpiKrKtSub');
  if (defense.kind === 'breakwater') {
    kpiKrSubEl.textContent =
      `Modo ${defense.breakwaterMode} • VdM (${defense.rockMassTon.toFixed(1)}t): ${defense.armorStatus}`;
    kpiKrSubEl.title = `Hs sombra ${defense.HsLee.toFixed(2)} m | Dn50=${defense.rockDn50.toFixed(2)} m | P_VdM=${defense.vdmPermP.toFixed(2)} | H_VdM=${defense.vdmHmax.toFixed(2)} m | H_Hudson=${defense.hudsonHmax.toFixed(2)} m | W50 mín.=${defense.vdmMinMassTon.toFixed(1)} t`;
  } else if (defense.rockMassTon) {
    kpiKrSubEl.textContent =
      `${defense.rockMassTon.toFixed(1)} t (P=${defense.vdmPermP.toFixed(2)}) • VdM: ${defense.armorStatus}`;
    kpiKrSubEl.title = `Rocha ${defense.rockMassTon.toFixed(1)} t (Dn50=${defense.rockDn50.toFixed(2)} m) | P_VdM=${defense.vdmPermP.toFixed(2)} | Van der Meer (${defense.vdmRegime}): H≤${defense.vdmHmax.toFixed(2)} m (W50 mín. ${defense.vdmMinMassTon.toFixed(1)} t) | Hudson: H≤${defense.hudsonHmax.toFixed(2)} m`;
  } else {
    kpiKrSubEl.textContent = `Porosidade ${Math.round(defense.porosity * 100)}% • γβ ${defense.gammaBeta.toFixed(2)}`;
    kpiKrSubEl.title = '';
  }

  document.getElementById('kpiOvertop').textContent = formatOvertopping(defense.qLsm);
  document.getElementById('kpiOvertopSub').textContent = `R2% = ${defense.R2.toFixed(2)} m • Rc = ${defense.Rc.toFixed(2)} m`;

  const dSign = snap.deltaCenter >= 0 ? '+' : '';
  document.getElementById('kpiScour').textContent =
    defense.kind === 'beach'
      ? `Δy ${dSign}${snap.deltaCenter.toFixed(1)} m`
      : `Δy ${dSign}${snap.deltaCenter.toFixed(1)} m • Solap. ${snap.scourDepthM.toFixed(2)} m`;
  document.getElementById('kpiScourSub').textContent =
    `Sotamar ${snap.deltaDowndrift >= 0 ? '+' : ''}${snap.deltaDowndrift.toFixed(1)} m • Praia ${snap.frontalBeachWidthM.toFixed(1)} m`;

  document.getElementById('kpiCerc').textContent =
    `${Math.round(sediment.qlM3Day).toLocaleString('pt-BR')} m³/dia`;
  document.getElementById('kpiCercSub').textContent =
    `~${Math.round(sediment.qlM3Year / 1000).toLocaleString('pt-BR')} mil m³/ano • ${dirLbl}`;

  const unifiedState = {
    params: Object.assign({}, params),
    wave,
    defense,
    sediment,
    temporalSim: lastTemporalSim,
    temporalSnap: snap
  };
  if (renderer3d) renderer3d.updateSimulation(unifiedState);
  if (renderer2d) renderer2d.updateSimulation(unifiedState);
  if (rendererTemporal) rendererTemporal.setSimulation(lastTemporalSim, tempCurrentMonth);
}

function recomputeAndRender() {
  syncControlsFromParams();

  lastWave = WE.analyzeWaveState(params);
  const hToe0 = Math.max(0.6, 1.4 + Math.max(0, params.swl));
  const defense0 = DE.evaluateDefense({
    structureId: params.structureId,
    Hs: lastWave.breaking.Hb,
    Tp: params.Tp,
    hToe: hToe0,
    swl: params.swl,
    crestElev: params.crestElev,
    porosity: params.porosity,
    slopeCot: params.slopeCot,
    rockMassTon: params.rockMassTon,
    thetaDeg: lastWave.breaking.thetaBDeg,
    beachSlope: params.beachSlope
  });
  lastSediment = SE.evaluateSedimentDynamics({
    wave: lastWave,
    defense: defense0,
    d50Mm: params.d50Mm,
    stormHours: 12
  });

  lastTemporalSim = TE.simulateMultiYearEvolution({
    params: Object.assign({}, params),
    wave: lastWave,
    defense: defense0,
    sediment: lastSediment,
    years: params.tempYears,
    structureLenM: params.tempStructureLenM,
    bgTrendMYr: params.tempBgTrendMYr,
    slrMmYr: params.tempSlrMmYr,
    useSeasonality: params.tempSeasonality
  });

  applyActiveSnapshotToAllViews();
}

function bindEvents() {
  els.selStructure.addEventListener('change', () => {
    const st = DE.getStructureById(els.selStructure.value);
    params.structureId = st.id;
    params.crestElev = st.defaultCrestElev;
    params.porosity = st.defaultPorosity;
    params.slopeCot = st.defaultSlopeCot;
    if (st.rockMassTon) params.rockMassTon = st.rockMassTon;
    recomputeAndRender();
  });

  const bindRange = (el, key, parseFn = parseFloat) => {
    el.addEventListener('input', () => {
      params[key] = parseFn(el.value);
      recomputeAndRender();
    });
  };
  bindRange(els.rngCrest, 'crestElev');
  bindRange(els.rngPorosity, 'porosity');
  bindRange(els.rngSlopeCot, 'slopeCot');
  bindRange(els.rngRockMass, 'rockMassTon');
  bindRange(els.rngHs, 'Hs');
  bindRange(els.rngTp, 'Tp');
  bindRange(els.rngTheta, 'thetaDeg', (v) => parseInt(v, 10));
  bindRange(els.rngSwl, 'swl');
  bindRange(els.rngDepth, 'depth');
  bindRange(els.rngBeachSlope, 'beachSlope');
  bindRange(els.rngD50, 'd50Mm');

  // Camera / View mode buttons (3D Orbit, 3D Section, 3D Plan, 2D Runup, Multi-Year Temporal)
  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCameraMode = btn.getAttribute('data-cam');
      document.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('active', b === btn));
      const is2d = currentCameraMode === 'runup2d';
      const isTemp = currentCameraMode === 'temporal';
      const is3d = !is2d && !isTemp;

      els.tankCanvasContainer.style.display = is3d ? 'block' : 'none';
      els.runup2dContainer.style.display = is2d ? 'block' : 'none';
      els.temporalContainer.style.display = isTemp ? 'block' : 'none';

      els.runup2dControls.style.display = is2d ? 'inline-flex' : 'none';
      els.hudOverlay.style.display = is3d ? 'block' : 'none';
      document.getElementById('hudHazardPill').style.display = isTemp ? 'none' : 'block';

      if (renderer2d) renderer2d.setVisible(is2d);
      if (rendererTemporal) rendererTemporal.setVisible(isTemp);
      if (is3d && renderer3d) renderer3d.setCameraMode(currentCameraMode);
      applyActiveSnapshotToAllViews();
    });
  });

  // Temporal Multi-Year controls (synced across ALL 5 views!)
  els.selTempYears.addEventListener('change', () => {
    params.tempYears = parseInt(els.selTempYears.value, 10) || 5;
    tempCurrentMonth = params.tempYears * 12;
    recomputeAndRender();
  });
  els.rngTempMonth.addEventListener('input', () => {
    tempCurrentMonth = parseInt(els.rngTempMonth.value, 10) || 0;
    applyActiveSnapshotToAllViews();
  });
  els.btnTempPlay.addEventListener('click', () => {
    isTempPlaying = !isTempPlaying;
    if (isTempPlaying && lastTemporalSim && tempCurrentMonth >= lastTemporalSim.totalMonths) {
      tempCurrentMonth = 0;
    }
    els.btnTempPlay.textContent = isTempPlaying ? '⏸ Pausar Anos' : '▶ Animar Anos';
  });
  els.btnExportTempCsv.addEventListener('click', () => {
    if (!lastTemporalSim || !TE) return;
    const csv = TE.exportTemporalCsv(lastTemporalSim);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wsm_evolucao_temporal_${lastTemporalSim.structureId}_${lastTemporalSim.years}anos.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  bindRange(els.rngTempLen, 'tempStructureLenM', (v) => parseInt(v, 10));
  bindRange(els.rngTempBgTrend, 'tempBgTrendMYr');
  bindRange(els.rngTempSlr, 'tempSlrMmYr');
  els.chkTempSeason.addEventListener('change', () => {
    params.tempSeasonality = els.chkTempSeason.checked;
    recomputeAndRender();
  });

  // 2D Runup Zoom & Backwash controls
  els.btn2dZoomIn.addEventListener('click', () => {
    if (renderer2d) renderer2d.setZoom(renderer2d.zoom + 0.2);
  });
  els.btn2dZoomOut.addEventListener('click', () => {
    if (renderer2d) renderer2d.setZoom(renderer2d.zoom - 0.2);
  });
  els.btn2dZoomReset.addEventListener('click', () => {
    if (renderer2d) renderer2d.setZoom(1.0);
  });
  els.chk2dBackwash.addEventListener('change', () => {
    if (renderer2d) renderer2d.setBackwashMeeting(els.chk2dBackwash.checked);
  });

  // Pause & Reset
  els.btnPauseSim.addEventListener('click', () => {
    isPaused = !isPaused;
    els.btnPauseSim.textContent = isPaused ? '▶ Retomar Onda' : '⏸ Pausar Onda';
    if (renderer3d) renderer3d.setPaused(isPaused);
    if (renderer2d) renderer2d.setPaused(isPaused);
  });

  els.btnResetDefaults.addEventListener('click', () => {
    Object.assign(params, DEFAULTS);
    tempCurrentMonth = params.tempYears * 12;
    isTempPlaying = false;
    els.btnTempPlay.textContent = '▶ Animar Anos';
    if (renderer2d) renderer2d.setZoom(1.0);
    recomputeAndRender();
  });

  // Theme Toggle
  els.btnToggleWsmTheme.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-wsm-theme') || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-wsm-theme', next);
    els.btnToggleWsmTheme.textContent = next === 'dark' ? 'Tema Claro' : 'Tema Escuro';
    if (renderer3d) renderer3d.setTheme(next);
    if (renderer2d) renderer2d.setTheme(next);
    if (rendererTemporal) rendererTemporal.setTheme(next);
  });

  // SPAC Built-in Preset
  els.btnApplySpacPreset.addEventListener('click', () => {
    const p = SL.BUILTIN_PRESETS.find((x) => x.id === els.selSpacPreset.value);
    if (!p) return;
    params.Hs = p.Hs;
    params.Tp = p.Tp;
    params.thetaDeg = p.thetaDeg;
    params.swl = p.swl;
    params.depth = p.depth;
    params.beachSlope = p.beachSlope;
    params.d50Mm = p.d50Mm;
    els.spacLoadStatus.textContent = `Carregado: ${p.label} (${p.source})`;
    recomputeAndRender();
  });

  // SPAC Live Read-Only Loader (sibling folder ../sistema_controle_mares/data/)
  els.btnLoadSpacLiveDate.addEventListener('click', async () => {
    els.spacLoadStatus.textContent = 'Lendo dados reais do SPAC (somente leitura)...';
    const res = await SL.tryLoadSpacFiles();
    if (!res.ok) {
      els.spacLoadStatus.textContent = 'Arquivos irmãos do SPAC não encontrados neste servidor — use os cenários pré-definidos acima.';
      return;
    }
    const sc = SL.extractScenarioFromLiveSpac(els.selSpacLivePort.value, els.inpSpacLiveDate.value);
    if (!sc) {
      els.spacLoadStatus.textContent = 'Data sem registro combinado DHN/WW3 — escolha outra data em 2026.';
      return;
    }
    params.Hs = sc.Hs;
    params.Tp = sc.Tp;
    params.thetaDeg = sc.thetaDeg;
    params.swl = sc.swl;
    params.beachSlope = sc.beachSlope;
    els.spacLoadStatus.textContent =
      `SPAC ao vivo: ${sc.portName} em ${sc.date} • Hs ${sc.Hs}m, Tp ${sc.Tp}s, PM ${sc.swl}m (${sc.waveDirDom} / ${sc.regime})`;
    recomputeAndRender();
  });

  // CEM / Young & Verhagen Wind Reference
  els.btnApplyWindGrowth.addEventListener('click', () => {
    const uMs = (parseFloat(els.inpWindKmh.value) || 45) / 3.6;
    const fetchKm = parseFloat(els.inpFetchKm.value) || 120;
    const est = WE.computeWindWaveGrowth(uMs, fetchKm, Math.max(10, params.depth * 2.5));
    params.Hs = Number(est.Hs.toFixed(2));
    params.Tp = Number(est.Tp.toFixed(1));
    els.windGrowthOut.textContent =
      `Estimado (${est.reference}): Hs = ${params.Hs} m, Tp = ${params.Tp} s`;
    recomputeAndRender();
  });

  // Theory modal
  els.btnOpenTheory.addEventListener('click', () => {
    els.theoryModal.classList.add('open');
    els.theoryModal.setAttribute('aria-hidden', 'false');
  });
  const closeTheory = () => {
    els.theoryModal.classList.remove('open');
    els.theoryModal.setAttribute('aria-hidden', 'true');
  };
  els.btnCloseTheory.addEventListener('click', closeTheory);
  els.theoryModal.addEventListener('click', (e) => {
    if (e.target === els.theoryModal) closeTheory();
  });
}

function init() {
  populateCatalogs();
  bindEvents();
  const container = document.getElementById('tankCanvasContainer');
  renderer2d = new RunupCanvas2D(document.getElementById('runup2dContainer'));
  rendererTemporal = new TemporalCanvas(els.temporalContainer);
  try {
    renderer3d = new TankRenderer3D(container);
    recomputeAndRender();
    renderer3d.start();
  } catch (err) {
    container.innerHTML = `<div style="padding:24px;color:#fa4d56;font-family:monospace">Erro ao inicializar WebGL / Three.js: ${err.message}</div>`;
    recomputeAndRender();
  }

  // Smooth animation loop for 2D Runup Canvas & Multi-Year Temporal playback
  let last2dTs = performance.now();
  function tick2d(now) {
    requestAnimationFrame(tick2d);
    const dt = Math.min(0.05, (now - last2dTs) / 1000);
    last2dTs = now;
    if (renderer2d) renderer2d.step(dt);
    if (isTempPlaying && lastTemporalSim) {
      tempPlayAccum += dt * 8.0; // ~8 months per second across ALL 5 views!
      if (tempPlayAccum >= 1.0) {
        const adv = Math.floor(tempPlayAccum);
        tempPlayAccum -= adv;
        tempCurrentMonth += adv;
        if (tempCurrentMonth >= lastTemporalSim.totalMonths) {
          tempCurrentMonth = lastTemporalSim.totalMonths;
          isTempPlaying = false;
          els.btnTempPlay.textContent = '▶ Animar Anos';
        }
        applyActiveSnapshotToAllViews();
      }
    }
  }
  requestAnimationFrame(tick2d);
}

init();