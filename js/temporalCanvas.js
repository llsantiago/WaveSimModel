/* =========================================================================
   WSM — Wave Simulation Model
   Module: temporalCanvas.js (ES Module — High-DPI Multi-Year Evolution View)
   Renders synchronized Plan-View Shoreline Map (Accretion Green vs. Erosion Red)
   and Multi-Year Time Series Chart (Center, Updrift, Downdrift Δy in meters).
   ========================================================================= */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class TemporalCanvas {
  constructor(containerEl) {
    this.container = containerEl;
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.container.innerHTML = '';
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this.sim = null;
    this.monthIdx = 0;
    this.theme = 'dark';
    this.visible = false;

    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    this._resize();
  }

  _resize() {
    const w = Math.max(320, this.container.clientWidth || 920);
    const h = Math.max(300, this.container.clientHeight || 540);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.visible && this.sim) this.render();
  }

  setVisible(flag) {
    this.visible = Boolean(flag);
    if (this.visible) {
      this._resize();
      if (this.sim) this.render();
    }
  }

  setTheme(mode) {
    this.theme = mode === 'light' ? 'light' : 'dark';
    if (this.visible && this.sim) this.render();
  }

  setSimulation(simResult, monthIdx) {
    this.sim = simResult;
    if (monthIdx != null) {
      this.monthIdx = clamp(monthIdx, 0, simResult.snapshots.length - 1);
    } else if (this.sim) {
      this.monthIdx = clamp(this.monthIdx, 0, this.sim.snapshots.length - 1);
    }
    if (this.visible && this.sim) this.render();
  }

  setMonth(monthIdx) {
    if (!this.sim) return;
    this.monthIdx = clamp(monthIdx, 0, this.sim.snapshots.length - 1);
    if (this.visible) this.render();
  }

  render() {
    if (!this.sim) return;
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const isLight = this.theme === 'light';

    const bgMain = isLight ? '#f4f4f4' : '#11161d';
    const cardBg = isLight ? '#ffffff' : '#1a2029';
    const borderCol = isLight ? '#d8dde3' : '#333b46';
    const textPrimary = isLight ? '#161616' : '#f4f4f4';
    const textMuted = isLight ? '#525252' : '#b4becb';

    ctx.fillStyle = bgMain;
    ctx.fillRect(0, 0, W, H);

    const pad = 12;
    const gap = 10;
    const topH = Math.round((H - pad * 2 - gap) * 0.55);
    const botY = pad + topH + gap;
    const botH = H - botY - pad;

    this._renderPlanPanel(ctx, pad, pad, W - pad * 2, topH, { isLight, cardBg, borderCol, textPrimary, textMuted });
    this._renderTimeSeriesPanel(ctx, pad, botY, W - pad * 2, botH, { isLight, cardBg, borderCol, textPrimary, textMuted });
  }

  _renderPlanPanel(ctx, x0, y0, w, h, pal) {
    const sim = this.sim;
    const snap = sim.snapshots[this.monthIdx] || sim.snapshots[sim.snapshots.length - 1];
    const { isLight, cardBg, borderCol, textPrimary, textMuted } = pal;

    // Panel container
    ctx.fillStyle = cardBg;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);

    // Header strip inside panel
    const headH = 28;
    ctx.fillStyle = textPrimary;
    ctx.font = '600 12px "IBM Plex Sans", sans-serif';
    ctx.fillText(
      `PLANTA DA LINHA DE COSTA (500 m) — ANO ${snap.year.toFixed(1)} DE ${sim.years} • ${sim.structureName.toUpperCase()}`,
      x0 + 12,
      y0 + 18
    );

    // Legend on right of header
    ctx.font = '600 10.5px "IBM Plex Sans", sans-serif';
    const legY = y0 + 17;
    const drawLeg = (rx, color, lbl) => {
      ctx.fillStyle = color;
      ctx.fillRect(rx, legY - 8, 10, 10);
      ctx.fillStyle = textMuted;
      ctx.fillText(lbl, rx + 14, legY);
    };
    if (w > 560) {
      drawLeg(x0 + w - 255, '#24a148', 'Acreção (+)');
      drawLeg(x0 + w - 160, '#da1e28', 'Erosão (−)');
      drawLeg(x0 + w - 75, '#78a9ff', 'Ano 0');
    }

    // Plot box for coastal plan
    const px0 = x0 + 44;
    const py0 = y0 + headH + 4;
    const pw = w - 60;
    const ph = h - headH - 28;

    const zMin = sim.gridZ[0];
    const zMax = sim.gridZ[sim.gridZ.length - 1];

    // Dynamic vertical range for shoreline y (seaward UP = +y, landward DOWN = -y)
    let maxAbsY = 14;
    for (const sn of sim.snapshots) {
      for (const yv of sn.yShoreline) {
        if (Math.abs(yv) > maxAbsY) maxAbsY = Math.abs(yv);
      }
    }
    const ySpan = Math.min(36, Math.ceil((maxAbsY + 6) / 5) * 5);
    const ySeaTop = ySpan;
    const yLandBot = -ySpan;

    const toX = (z) => px0 + ((z - zMin) / (zMax - zMin)) * pw;
    const toY = (y) => py0 + ((ySeaTop - y) / (ySeaTop - yLandBot)) * ph;
    const yZeroPx = toY(0);

    // Ocean background (top half: seaward, y > 0)
    const seaGrad = ctx.createLinearGradient(0, py0, 0, yZeroPx);
    seaGrad.addColorStop(0, isLight ? '#0f5c8a' : '#092f4d');
    seaGrad.addColorStop(1, isLight ? '#2390c4' : '#0f5580');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(px0, py0, pw, Math.max(1, yZeroPx - py0));

    // Land/Sand background (bottom half: landward, y < 0)
    const sandGrad = ctx.createLinearGradient(0, yZeroPx, 0, py0 + ph);
    sandGrad.addColorStop(0, isLight ? '#e4c995' : '#8a7046');
    sandGrad.addColorStop(1, isLight ? '#caa76b' : '#57452a');
    ctx.fillStyle = sandGrad;
    ctx.fillRect(px0, yZeroPx, pw, Math.max(1, py0 + ph - yZeroPx));

    // Horizontal grid ticks (meters)
    ctx.save();
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = textMuted;
    ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    const stepY = ySpan > 20 ? 10 : 5;
    for (let gy = -ySpan; gy <= ySpan; gy += stepY) {
      const py = toY(gy);
      ctx.beginPath();
      ctx.moveTo(px0, py);
      ctx.lineTo(px0 + pw, py);
      ctx.stroke();
      ctx.fillText((gy > 0 ? '+' : '') + gy + 'm', x0 + 6, py + 3);
    }
    ctx.restore();

    // Fill Accretion (green, y > 0) and Erosion (red, y < 0) strips between y=0 and y(z,t)
    const ys = snap.yShoreline;
    for (let i = 0; i < sim.gridZ.length - 1; i++) {
      const zA = sim.gridZ[i];
      const zB = sim.gridZ[i + 1];
      const yA = ys[i];
      const yB = ys[i + 1];
      const yAvg = 0.5 * (yA + yB);
      if (Math.abs(yAvg) < 0.05) continue;

      ctx.beginPath();
      ctx.moveTo(toX(zA), yZeroPx);
      ctx.lineTo(toX(zA), toY(yA));
      ctx.lineTo(toX(zB), toY(yB));
      ctx.lineTo(toX(zB), yZeroPx);
      ctx.closePath();

      if (yAvg > 0) {
        ctx.fillStyle = 'rgba(36, 161, 72, 0.72)';
      } else {
        ctx.fillStyle = 'rgba(218, 30, 40, 0.72)';
      }
      ctx.fill();
    }

    // Initial shoreline dashed line (Ano 0)
    ctx.save();
    ctx.strokeStyle = '#d0e2ff';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(px0, yZeroPx);
    ctx.lineTo(px0 + pw, yZeroPx);
    ctx.stroke();
    ctx.restore();

    // Evolved shoreline solid contour
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < sim.gridZ.length; i++) {
      const sx = toX(sim.gridZ[i]);
      const sy = toY(ys[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Structure silhouette in plan view
    if (sim.structureKind !== 'beach') {
      const sLeft = toX(-sim.halfL);
      const sRight = toX(sim.halfL);
      const sW = Math.max(8, sRight - sLeft);
      ctx.save();
      if (sim.structureKind === 'breakwater') {
        // Offshore detached breakwater bar in the sea zone
        const bwY = toY(Math.min(ySpan * 0.72, 16));
        ctx.fillStyle = '#525860';
        ctx.strokeStyle = '#f1c21b';
        ctx.lineWidth = 1.6;
        ctx.fillRect(sLeft, bwY - 5, sW, 10);
        ctx.strokeRect(sLeft, bwY - 5, sW, 10);
        ctx.fillStyle = '#f1c21b';
        ctx.font = '600 9.5px "IBM Plex Mono", monospace';
        ctx.fillText(`QUEBRA-MAR (${sim.structureLenM} m)`, sLeft + 4, bwY - 8);
      } else {
        // Shore-attached seawall / revetment bar along backshore edge
        const wallY = toY(-Math.min(ySpan * 0.55, 14));
        ctx.fillStyle = '#393f46';
        ctx.strokeStyle = '#f1c21b';
        ctx.lineWidth = 1.6;
        ctx.fillRect(sLeft, wallY - 4, sW, 8);
        ctx.strokeRect(sLeft, wallY - 4, sW, 8);
        ctx.fillStyle = '#f1c21b';
        ctx.font = '600 9.5px "IBM Plex Mono", monospace';
        ctx.fillText(`OBRA FIXA (${sim.structureLenM} m)`, sLeft + 4, wallY + 15);
      }
      ctx.restore();
    }

    // Monitoring station markers (Updrift, Center, Downdrift)
    const drawPin = (idx, label, color) => {
      const z = sim.gridZ[idx];
      const yv = ys[idx];
      const px = toX(z);
      const py = toY(yv);
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const txt = `${label}: ${yv >= 0 ? '+' : ''}${yv.toFixed(1)} m`;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const tw = ctx.measureText(txt).width + 10;
      const bx = clamp(px - tw / 2, px0 + 4, px0 + pw - tw - 4);
      const by = clamp(py - 22, py0 + 4, py0 + ph - 20);
      ctx.fillStyle = 'rgba(22, 22, 22, 0.86)';
      ctx.fillRect(bx, by, tw, 16);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, tw, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(txt, bx + 5, by + 11);
      ctx.restore();
    };
    drawPin(sim.idxUp, 'Barlamar', '#3ddbd9');
    drawPin(sim.idxCenter, 'Centro', '#78a9ff');
    drawPin(sim.idxDown, 'Sotamar', '#fa4d56');

    // Sea / Land / Drift annotations
    ctx.save();
    ctx.font = '600 9.5px "IBM Plex Sans", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fillText('MAR (AO LARGO) ↑', px0 + 8, py0 + 13);
    const driftTxt = sim.driftDir === 0
      ? 'INCIDÊNCIA NORMAL (0°)'
      : (sim.driftDir > 0 ? 'DERIVA LITORÂNEA CERC ━━▶' : '◀━━ DERIVA LITORÂNEA CERC');
    ctx.fillStyle = '#f1c21b';
    ctx.fillText(driftTxt, px0 + pw - ctx.measureText(driftTxt).width - 8, py0 + 13);
    ctx.fillStyle = isLight ? '#4f3a12' : 'rgba(255,255,255,0.75)';
    ctx.fillText('PRAIA / RETROTERRA ↓', px0 + 8, py0 + ph - 6);
    ctx.restore();

    // Bottom z-axis ticks
    ctx.fillStyle = textMuted;
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    for (let gz = -250; gz <= 250; gz += 50) {
      const gx = toX(gz);
      ctx.fillText((gz > 0 ? '+' : '') + gz + 'm', gx - 14, py0 + ph + 13);
    }
  }

  _renderTimeSeriesPanel(ctx, x0, y0, w, h, pal) {
    const sim = this.sim;
    const snaps = sim.snapshots;
    const curSnap = snaps[this.monthIdx] || snaps[snaps.length - 1];
    const { isLight, cardBg, borderCol, textPrimary, textMuted } = pal;

    ctx.fillStyle = cardBg;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);

    const headH = 26;
    ctx.fillStyle = textPrimary;
    ctx.font = '600 12px "IBM Plex Sans", sans-serif';
    ctx.fillText('EVOLUÇÃO TEMPORAL DA LINHA DE COSTA (Δy em metros • Ano 0 → Ano ' + sim.years + ')', x0 + 12, y0 + 17);

    // Legend
    if (w > 540) {
      ctx.font = '600 10px "IBM Plex Sans", sans-serif';
      const drawL = (rx, col, txt) => {
        ctx.fillStyle = col;
        ctx.fillRect(rx, y0 + 10, 12, 3);
        ctx.fillStyle = textMuted;
        ctx.fillText(txt, rx + 16, y0 + 15);
      };
      drawL(x0 + w - 285, '#0f62fe', 'Centro/Obra');
      drawL(x0 + w - 185, '#009d9a', 'Barlamar');
      drawL(x0 + w - 100, '#fa4d56', 'Sotamar');
    }

    const px0 = x0 + 46;
    const py0 = y0 + headH + 6;
    const pw = w - 64;
    const ph = h - headH - 28;

    let minY = -6;
    let maxY = 6;
    for (const s of snaps) {
      minY = Math.min(minY, s.deltaCenter, s.deltaUpdrift, s.deltaDowndrift);
      maxY = Math.max(maxY, s.deltaCenter, s.deltaUpdrift, s.deltaDowndrift);
    }
    const padY = Math.max(2, (maxY - minY) * 0.14);
    minY = Math.floor(minY - padY);
    maxY = Math.ceil(maxY + padY);

    const toX = (m) => px0 + (m / Math.max(1, sim.totalMonths)) * pw;
    const toY = (v) => py0 + ((maxY - v) / Math.max(1, maxY - minY)) * ph;
    const zeroY = toY(0);

    // Subtle accretion (+) green tint above 0 and erosion (-) red tint below 0
    if (zeroY > py0) {
      ctx.fillStyle = isLight ? 'rgba(36, 161, 72, 0.06)' : 'rgba(66, 190, 101, 0.06)';
      ctx.fillRect(px0, py0, pw, Math.min(ph, zeroY - py0));
    }
    if (zeroY < py0 + ph) {
      ctx.fillStyle = isLight ? 'rgba(218, 30, 40, 0.06)' : 'rgba(250, 77, 86, 0.07)';
      ctx.fillRect(px0, Math.max(py0, zeroY), pw, py0 + ph - Math.max(py0, zeroY));
    }

    // Y gridlines
    ctx.save();
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = textMuted;
    ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    const yTicks = 4;
    for (let t = 0; t <= yTicks; t++) {
      const v = minY + ((maxY - minY) * t) / yTicks;
      const py = toY(v);
      ctx.beginPath();
      ctx.moveTo(px0, py);
      ctx.lineTo(px0 + pw, py);
      ctx.stroke();
      ctx.fillText((v > 0 ? '+' : '') + v.toFixed(0) + 'm', x0 + 6, py + 3);
    }

    // Zero baseline
    ctx.strokeStyle = isLight ? '#525252' : '#8d8d8d';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(px0, zeroY);
    ctx.lineTo(px0 + pw, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Year ticks along X axis
    ctx.fillStyle = textMuted;
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    for (let yr = 0; yr <= sim.years; yr++) {
      const gx = toX(yr * 12);
      ctx.fillText(`Ano ${yr}`, gx - 12, py0 + ph + 14);
    }

    // Draw the 3 curves
    const drawCurve = (key, color, width) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < snaps.length; i++) {
        const sx = toX(snaps[i].month);
        const sy = toY(snaps[i][key]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
    };
    drawCurve('deltaUpdrift', '#009d9a', 1.8);
    drawCurve('deltaDowndrift', '#fa4d56', 2.1);
    drawCurve('deltaCenter', '#0f62fe', 2.4);

    // Current time scrubber vertical marker + live dots
    const curX = toX(curSnap.month);
    ctx.save();
    ctx.strokeStyle = '#f1c21b';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, py0);
    ctx.lineTo(curX, py0 + ph);
    ctx.stroke();
    ctx.setLineDash([]);

    const dot = (val, col) => {
      ctx.fillStyle = col;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(curX, toY(val), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    dot(curSnap.deltaUpdrift, '#009d9a');
    dot(curSnap.deltaDowndrift, '#fa4d56');
    dot(curSnap.deltaCenter, '#0f62fe');
    ctx.restore();
  }
}