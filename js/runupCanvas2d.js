/* =========================================================================
   WSM — Wave Simulation Model
   Module: runupCanvas2d.js (ES Module — High-DPI 2D Cross-Section Renderer)
   CE-Tools inspired continuous 2D wave profile, surf breaking, uprush/backwash
   swash tongue, surface velocity arrows, layered structure cross-sections,
   SWL / Ru2% / Rc / Scour callouts, horizontal reach & 5 m scale bar.
   ========================================================================= */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class RunupCanvas2D {
  constructor(containerEl) {
    this.container = containerEl;
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.container.innerHTML = '';
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this.state = null;
    this.theme = 'dark';
    this.zoom = 1.0;
    this.showBackwashMeeting = true;
    this.paused = false;
    this.visible = false;
    this.simTime = 0;

    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    this._resize();
  }

  _resize() {
    const w = Math.max(320, this.container.clientWidth || 920);
    const h = Math.max(260, this.container.clientHeight || 540);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setVisible(flag) {
    this.visible = Boolean(flag);
    if (this.visible) {
      this._resize();
      if (this.state) this.renderFrame(this.simTime);
    }
  }

  setTheme(mode) {
    this.theme = mode === 'light' ? 'light' : 'dark';
    if (this.visible && this.state) this.renderFrame(this.simTime);
  }

  setPaused(flag) {
    this.paused = Boolean(flag);
  }

  setZoom(z) {
    this.zoom = clamp(z, 0.75, 2.2);
    if (this.visible && this.state) this.renderFrame(this.simTime);
  }

  setBackwashMeeting(flag) {
    this.showBackwashMeeting = Boolean(flag);
    if (this.visible && this.state) this.renderFrame(this.simTime);
  }

  updateSimulation(simState) {
    this.state = simState;
    if (this.visible) this.renderFrame(this.simTime);
  }

  step(dt) {
    if (!this.visible || !this.state) return;
    if (!this.paused) this.simTime += dt;
    this.renderFrame(this.simTime);
  }

  // World coordinates: x in meters [-28 (offshore) .. +14 (landward)], y in meters (vertical elev)
  _makeTransform() {
    const swl = this.state ? this.state.params.swl : 1.5;
    const xMinBase = -26;
    const xMaxBase = 13;
    const xCenter = 1.5;
    const halfSpanX = ((xMaxBase - xMinBase) / 2) / this.zoom;
    const xMin = xCenter - halfSpanX;
    const xMax = xCenter + halfSpanX;

    const yCenter = swl + 0.3;
    const worldSpanY = 12.2 / this.zoom;
    const yMin = yCenter - worldSpanY * 0.56;
    const yMax = yCenter + worldSpanY * 0.44;

    const padL = 18;
    const padR = 18;
    const padT = 18;
    const padB = 22;
    const plotW = this.width - padL - padR;
    const plotH = this.height - padT - padB;

    return {
      xMin, xMax, yMin, yMax,
      pxPerM: plotW / (xMax - xMin),
      toX: (x) => padL + ((x - xMin) / (xMax - xMin)) * plotW,
      toY: (y) => padT + ((yMax - y) / (yMax - yMin)) * plotH
    };
  }

  _getBedYBase(x) {
    const { params, defense, sediment } = this.state;
    const swl = params.swl;
    const slope = clamp(params.beachSlope || 0.055, 0.015, 0.16);
    const baseDepth = clamp(params.depth || 8.0, 2.8, 5.2);
    const toeX = 0.0;

    if (x <= toeX) {
      const dist = toeX - x;
      const deanDrop = (sediment ? sediment.deanA : 0.12) * Math.pow(dist * 2.2, 2 / 3);
      const linDrop = dist * slope * 1.45;
      return swl - Math.min(baseDepth, 0.5 * deanDrop + 0.5 * linDrop) - 1.35;
    }
    if (defense.kind === 'beach') {
      const bermMax = Math.max(swl + 1.4, params.crestElev + 0.8);
      return Math.min(bermMax, swl - 1.35 + x * Math.max(slope * 2.3, 0.12));
    }
    if (defense.kind === 'breakwater') {
      return Math.min(swl + 2.2, swl - 1.35 + x * Math.max(slope * 2.2, 0.12));
    }
    if (defense.structureId === 'enrocamento') {
      // Natural beach profile crossing through the lower embedded part of the stone section
      return Math.min(swl + 0.55, swl - 1.35 + x * Math.max(slope * 1.6, 0.09));
    }
    return Math.min(params.crestElev - 0.15, swl - 1.35 + x * 0.45);
  }

  _getEnrocamento2DGeom(toeY) {
    const { params, defense } = this.state;
    const crestY = params.crestElev;
    const cot = clamp(defense.slopeCot || 1.5, 0.35, 3.0);
    const crestW = 0.80;
    const keyW = 0.80;
    const keyDepth = 1.00;
    // Base embedded cleanly below natural beach line (H ~ 3.00 m for default crestElev = 4.00 m)
    const baseY = Math.min(toeY - 0.15, crestY - 1.0);
    const h = Math.max(1.0, crestY - baseY);
    const runFront = clamp(h * cot, 0.85, 9.2);
    // Keep the full section centered nicely inside x in [-26 .. +13]
    const xBack = Math.min(9.6, Math.max(4.8, runFront + crestW - 0.4));
    const xApex = xBack - crestW;
    const xToe = xApex - runFront;
    return { xToe, xApex, xBack, baseY, crestY, h, crestW, keyW, keyDepth, runFront };
  }

  _getBedY(x) {
    const { params, defense, sediment, temporalSnap } = this.state;
    const slope = clamp(params.beachSlope || 0.055, 0.015, 0.16);
    const deltaCenter = temporalSnap ? (temporalSnap.deltaCenter || 0) : 0;
    const scourM = temporalSnap ? (temporalSnap.scourDepthM || 0) : (sediment ? sediment.scourDepthM : 0);

    // Horizontal beach shift for natural beach / breakwater lee shore; vertical lowering for fixed walls
    let y;
    if (defense.kind === 'beach' || defense.kind === 'breakwater') {
      const shiftX = clamp(deltaCenter * 0.25, -4.5, 4.5);
      y = this._getBedYBase(x + shiftX);
    } else {
      y = this._getBedYBase(x);
      if (x <= 0.4) {
        const dist = Math.max(0, -x);
        const bell = Math.exp(-(dist * dist) / 28.0);
        y += clamp(deltaCenter * slope * 1.3, -1.9, 1.4) * bell;
      }
    }

    // Unified progressive frontal toe scour trench
    if (scourM > 0.02 && defense.kind !== 'beach') {
      const scCenter = defense.kind === 'breakwater' ? -11.8 : -1.3;
      const d = Math.abs(x - scCenter);
      if (d < 3.0) {
        y -= scourM * Math.exp(-(d * d) / 1.9);
      }
    }
    return y;
  }

  _getStructureSurfaceY(x) {
    const { params, defense } = this.state;
    const id = defense.structureId;
    const crestY = params.crestElev;
    const toeY = this._getBedY(0.0);

    if (id === 'praia_natural') return this._getBedY(x);

    if (id === 'quebra_mar') {
      const bwCenter = -8.5;
      const bwToeY = this._getBedY(bwCenter);
      const h = Math.max(0.6, crestY - bwToeY);
      const cot = clamp(defense.slopeCot || 1.8, 1.0, 2.5);
      const halfTop = 1.2;
      const halfBase = halfTop + h * cot;
      const dx = Math.abs(x - bwCenter);
      if (dx <= halfTop) return crestY;
      if (dx <= halfBase) {
        return crestY - ((dx - halfTop) / Math.max(0.2, halfBase - halfTop)) * h;
      }
      return this._getBedY(x);
    }

    if (id === 'muro_vertical' || id === 'muro_recurvo') {
      if (x < 0.0) return this._getBedY(x);
      return crestY;
    }

    if (id === 'enrocamento') {
      const g = this._getEnrocamento2DGeom(toeY);
      if (x <= g.xToe || x > g.xBack) return this._getBedY(x);
      if (x <= g.xApex) {
        return g.baseY + ((x - g.xToe) / Math.max(0.2, g.runFront)) * g.h;
      }
      return g.crestY;
    }

    // Sloped structures (bagwall, muro_lego, revestimento_escalonado)
    const cot = clamp(defense.slopeCot || 1.6, 0.35, 3.0);
    const h = Math.max(0.5, crestY - toeY);
    const runX = h * cot;
    if (x <= 0.0) return this._getBedY(x);
    if (x < runX) {
      if (id === 'revestimento_escalonado') {
        const steps = 6;
        const stepIdx = Math.floor((x / runX) * steps);
        return toeY + ((stepIdx + 1) / steps) * h;
      }
      return toeY + (x / runX) * h;
    }
    return crestY;
  }

  renderFrame(t) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const isLight = this.theme === 'light';
    const { params, wave, defense, sediment } = this.state;
    const tr = this._makeTransform();

    // 1. Sky / Engineering Paper Background
    const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (isLight) {
      skyGrad.addColorStop(0, '#f7fafc');
      skyGrad.addColorStop(1, '#e8f1f6');
    } else {
      skyGrad.addColorStop(0, '#10161e');
      skyGrad.addColorStop(1, '#182433');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle elevation grid lines every 1 m
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(244, 244, 244, 0.06)';
    ctx.lineWidth = 1;
    for (let gy = Math.floor(tr.yMin); gy <= Math.ceil(tr.yMax); gy++) {
      const py = tr.toY(gy);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Compute continuous 2D wave + uprush/backwash free surface profile
    const temporalSnap = this.state.temporalSnap;
    const swl = temporalSnap ? temporalSnap.swlAtT : params.swl;
    const Tp = Math.max(2.0, params.Tp);
    const omega = (2 * Math.PI) / Tp;
    const Lvis = clamp(wave.offshore.disp.L * 0.22, 9.5, 20.0);
    const k = (2 * Math.PI) / Lvis;

    // Swash cycle phase: smooth uprush to R2% and rundown backwash
    const swashOsc = Math.sin(omega * t * 1.15);
    const swashVel = Math.cos(omega * t * 1.15); // >0 uprush, <0 backwash
    const swashElev = swl + defense.R2 * (0.18 + 0.82 * Math.max(-0.22, swashOsc));

    // Find shoreline/runup contact x where structure/beach reaches swashElev
    const toeY = this._getBedY(0.0);
    const cot = defense.kind === 'vertical' ? 0.0 : (defense.kind === 'beach' ? (1 / Math.max(0.03, params.beachSlope * 2.2)) : clamp(defense.slopeCot || 1.6, 0.35, 3.0));
    const swashX = defense.kind === 'vertical'
      ? 0.0
      : (defense.kind === 'breakwater'
        ? clamp((swashElev - toeY) / Math.max(0.06, params.beachSlope * 2.2), 0.5, 11.0)
        : (defense.structureId === 'enrocamento'
          ? (() => {
            const g = this._getEnrocamento2DGeom(toeY);
            const u = clamp((swashElev - g.baseY) / Math.max(0.2, g.h), 0, 1.02);
            return g.xToe + u * g.runFront;
          })()
          : clamp((swashElev - toeY) * cot, -0.5, Math.min(11.5, Math.max(0.8, (params.crestElev - toeY) * cot + 0.4)))));

    const samples = 220;
    const surfPts = [];
    const bwCenter = -8.5;

    for (let i = 0; i <= samples; i++) {
      const x = tr.xMin + (i / samples) * (tr.xMax - tr.xMin);
      const solidY = Math.max(this._getBedY(x), this._getStructureSurfaceY(x));
      const localD = Math.max(0.05, swl - this._getBedY(x));

      // Offshore incident + breaking wave profile
      let amp = params.Hs * 0.46;
      const shoal = 1.0 + 0.26 * Math.exp(-Math.pow((x + 6.0) / 5.5, 2));
      amp *= shoal;
      const maxAmp = 0.44 * localD;
      const breaking = amp > maxAmp * 0.9;
      amp = Math.min(amp, maxAmp);

      if (defense.kind === 'breakwater' && x > bwCenter + 1.2) {
        amp *= clamp(defense.Kt, 0.14, 0.94);
      }

      const ph = k * x - omega * t * 1.15;
      // Asymmetric Stokes-like steepening crest
      let eta = amp * Math.sin(ph) + 0.22 * amp * Math.sin(2 * ph - 0.35);

      // Partial reflected wave seaward of structure
      const refX = defense.kind === 'breakwater' ? bwCenter : 0.0;
      if (x < refX && defense.Kr > 0.18) {
        const decay = Math.exp(-(refX - x) / 14.0);
        const phRef = -k * x - omega * t * 1.15;
        eta += amp * defense.Kr * 0.45 * decay * Math.sin(phRef);
      }

      // Backwash meeting wave bore bump (when toggle enabled & during rundown)
      let boreFoam = 0;
      if (this.showBackwashMeeting && swashVel < 0 && x > -5.5 && x < 2.5) {
        const meetX = -1.8 + (-swashVel) * 1.4;
        const dMeet = Math.abs(x - meetX);
        if (dMeet < 1.6) {
          const bump = Math.cos((dMeet / 1.6) * Math.PI * 0.5);
          eta += 0.26 * params.Hs * (-swashVel) * bump * bump;
          boreFoam = 0.85 * bump;
        }
      }

      let waterY = swl + eta;

      // Blend into swash tongue climbing the slope up to swashX
      if (x > -1.0 && x <= swashX + 0.4 && defense.kind !== 'vertical') {
        const u = clamp((x + 1.0) / Math.max(0.8, swashX + 1.0), 0, 1);
        const tongueThickness = (1 - u) * Math.min(0.45, params.Hs * 0.22) + 0.07;
        const tongueY = solidY + tongueThickness;
        waterY = waterY * (1 - u * u) + Math.max(waterY, tongueY) * (u * u);
      }

      // Vertical wall splash / bullnose deflection
      if (defense.kind === 'vertical' && x >= -0.6 && x <= 0.05) {
        const splashBoost = Math.max(0, swashOsc) * defense.R2 * 0.55;
        waterY = Math.max(waterY, swl + splashBoost);
      }

      const dry = (defense.kind === 'vertical' && x > 0.02) ||
        (defense.kind !== 'vertical' && x > swashX + 0.15) ||
        (waterY < solidY + 0.02);

      const crestFactor = clamp((eta / Math.max(0.15, amp) - 0.5) * 1.6, 0, 1);
      const foam = dry ? 0 : clamp((breaking ? 0.65 : 0) + crestFactor * 0.35 + boreFoam, 0, 1);

      surfPts.push({ x, waterY: dry ? solidY : waterY, solidY, dry, foam });
    }

    // 3. Draw Water Body (CE-Tools continuous gradient fill)
    ctx.save();
    ctx.beginPath();
    let started = false;
    let lastWetX = tr.xMin;
    for (const p of surfPts) {
      if (!p.dry) {
        const px = tr.toX(p.x);
        const py = tr.toY(p.waterY);
        if (!started) {
          ctx.moveTo(px, tr.toY(tr.yMin));
          ctx.lineTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
        lastWetX = p.x;
      }
    }
    if (started) {
      ctx.lineTo(tr.toX(lastWetX), tr.toY(tr.yMin));
      ctx.closePath();
      const wGrad = ctx.createLinearGradient(0, tr.toY(swl + params.Hs), 0, tr.toY(tr.yMin));
      wGrad.addColorStop(0, '#22a6c9');
      wGrad.addColorStop(0.32, '#137ca8');
      wGrad.addColorStop(1, '#083b5c');
      ctx.fillStyle = wGrad;
      ctx.fill();
    }
    ctx.restore();

    // Crisp bright surface stroke + white breaking foam cap
    ctx.save();
    ctx.lineWidth = 2.6;
    for (let i = 1; i < surfPts.length; i++) {
      const a = surfPts[i - 1];
      const b = surfPts[i];
      if (a.dry || b.dry) continue;
      ctx.strokeStyle = b.foam > 0.35
        ? `rgba(255, 255, 255, ${clamp(0.55 + b.foam * 0.45, 0.55, 1)})`
        : '#7dd3fc';
      ctx.lineWidth = b.foam > 0.35 ? 3.8 : 2.2;
      ctx.beginPath();
      ctx.moveTo(tr.toX(a.x), tr.toY(a.waterY));
      ctx.lineTo(tr.toX(b.x), tr.toY(b.waterY));
      ctx.stroke();
    }
    ctx.restore();

    // 4. Draw Overtopping Jet Arc (if q > 0.1 L/s·m) or Bullnose Deflection Spray
    if (defense.qLsm > 0.1 && defense.kind !== 'beach') {
      const jetStrength = clamp(Math.log10(1 + defense.qLsm) / 2.2, 0.15, 1.0);
      const jetPulse = Math.max(0, swashOsc);
      if (jetPulse > 0.15) {
        const crestX = defense.kind === 'breakwater'
          ? bwCenter + 1.0
          : (defense.kind === 'vertical'
            ? 0.2
            : (defense.structureId === 'enrocamento'
              ? this._getEnrocamento2DGeom(toeY).xApex
              : Math.max(0.5, (params.crestElev - toeY) * cot)));
        const crestY = params.crestElev;
        const isBullnose = defense.structureId === 'muro_recurvo';
        ctx.save();
        ctx.strokeStyle = `rgba(224, 242, 254, ${0.45 + 0.45 * jetPulse})`;
        ctx.lineWidth = 2.5 + 3.0 * jetStrength;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(tr.toX(crestX), tr.toY(crestY + 0.08));
        if (isBullnose) {
          ctx.quadraticCurveTo(
            tr.toX(crestX - 1.4), tr.toY(crestY + 1.5 * jetStrength),
            tr.toX(crestX - 3.2 * jetStrength), tr.toY(swl + 0.2)
          );
        } else {
          ctx.quadraticCurveTo(
            tr.toX(crestX + 1.6 * jetStrength), tr.toY(crestY + 1.2 * jetStrength),
            tr.toX(crestX + 3.8 * jetStrength), tr.toY(crestY - 0.15)
          );
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Draw Sand Seabed & Stratigraphy
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tr.toX(tr.xMin), tr.toY(tr.yMin));
    for (const p of surfPts) {
      ctx.lineTo(tr.toX(p.x), tr.toY(this._getBedY(p.x)));
    }
    ctx.lineTo(tr.toX(tr.xMax), tr.toY(tr.yMin));
    ctx.closePath();
    const sandGrad = ctx.createLinearGradient(0, tr.toY(swl + 2), 0, tr.toY(tr.yMin));
    sandGrad.addColorStop(0, '#d8b77c');
    sandGrad.addColorStop(0.5, '#b69056');
    sandGrad.addColorStop(1, '#7a5f38');
    ctx.fillStyle = sandGrad;
    ctx.fill();
    ctx.strokeStyle = '#8b6d3f';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 5b. Highlight Accretion (Green) / Erosion (Red) relative to Year 0 baseline
    if (temporalSnap && temporalSnap.month > 0) {
      ctx.save();
      for (let i = 0; i < surfPts.length - 1; i++) {
        const xA = surfPts[i].x;
        const xB = surfPts[i + 1].x;
        const y0A = this._getBedYBase(xA);
        const y0B = this._getBedYBase(xB);
        const yTA = this._getBedY(xA);
        const yTB = this._getBedY(xB);
        const diff = 0.5 * ((yTA - y0A) + (yTB - y0B));
        if (Math.abs(diff) < 0.03) continue;
        ctx.beginPath();
        ctx.moveTo(tr.toX(xA), tr.toY(y0A));
        ctx.lineTo(tr.toX(xA), tr.toY(yTA));
        ctx.lineTo(tr.toX(xB), tr.toY(yTB));
        ctx.lineTo(tr.toX(xB), tr.toY(y0B));
        ctx.closePath();
        ctx.fillStyle = diff > 0 ? 'rgba(36, 161, 72, 0.48)' : 'rgba(218, 30, 40, 0.48)';
        ctx.fill();
      }
      // Dashed Year-0 baseline contour
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < surfPts.length; i++) {
        const px = tr.toX(surfPts[i].x);
        const py = tr.toY(this._getBedYBase(surfPts[i].x));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 6. Draw Structure Cross-Section (with authentic layering per family!)
    this._drawStructure2D(ctx, tr, toeY);

    // 7. Draw Directional Flow Arrows (red-tipped arrows like CE-Tools!)
    this._drawFlowArrows(ctx, tr, surfPts, swashVel);

    // 8. Draw Reference Lines & Callout Annotations (SWL, Ru2%, Rc, Scour, 5m scale, LANDWARD)
    this._drawAnnotations(ctx, tr, toeY, cot, isLight);
  }

  _drawStructure2D(ctx, tr, toeY) {
    const { params, defense } = this.state;
    const id = defense.structureId;
    const crestY = params.crestElev;
    if (id === 'praia_natural') return;

    ctx.save();
    if (id === 'muro_vertical' || id === 'muro_recurvo') {
      const wallW = 1.3;
      const baseY = toeY - 1.2;
      ctx.fillStyle = '#8d959e';
      ctx.strokeStyle = '#4c545c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.rect(tr.toX(0), tr.toY(crestY), tr.toX(wallW) - tr.toX(0), tr.toY(baseY) - tr.toY(crestY));
      ctx.fill();
      ctx.stroke();

      // Concrete esplanade behind wall
      ctx.fillStyle = '#737d87';
      ctx.fillRect(tr.toX(wallW), tr.toY(crestY - 0.1), tr.toX(tr.xMax) - tr.toX(wallW), tr.toY(crestY - 0.45) - tr.toY(crestY - 0.1));

      // Bullnose recurved crown
      if (id === 'muro_recurvo') {
        ctx.fillStyle = '#636d78';
        ctx.beginPath();
        ctx.moveTo(tr.toX(0), tr.toY(crestY - 0.85));
        ctx.quadraticCurveTo(tr.toX(-0.08), tr.toY(crestY - 0.35), tr.toX(-0.65), tr.toY(crestY));
        ctx.lineTo(tr.toX(wallW), tr.toY(crestY));
        ctx.lineTo(tr.toX(wallW), tr.toY(crestY - 0.85));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (id === 'quebra_mar') {
      const bwC = -8.5;
      const bwToe = this._getBedY(bwC);
      const h = Math.max(0.6, crestY - bwToe);
      const cot = clamp(defense.slopeCot || 1.8, 1.0, 2.5);
      const halfTop = 1.2;
      const halfBase = halfTop + h * cot;

      // Core
      ctx.fillStyle = '#626870';
      ctx.beginPath();
      ctx.moveTo(tr.toX(bwC - halfBase), tr.toY(bwToe - 0.3));
      ctx.lineTo(tr.toX(bwC - halfTop), tr.toY(crestY));
      ctx.lineTo(tr.toX(bwC + halfTop), tr.toY(crestY));
      ctx.lineTo(tr.toX(bwC + halfBase), tr.toY(bwToe - 0.3));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#393e44';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Rock armour circles along outer face
      this._drawRockCircles(ctx, tr, bwC - halfBase, bwToe, bwC - halfTop, crestY, 7);
      this._drawRockCircles(ctx, tr, bwC + halfTop, crestY, bwC + halfBase, bwToe, 7);
      ctx.restore();
      return;
    }

    // Sloped structures: enrocamento, bagwall, muro_lego, revestimento_escalonado
    const cot = clamp(defense.slopeCot || 1.6, 0.35, 3.0);
    const h = Math.max(0.6, crestY - toeY);
    const runX = h * cot;

    if (id === 'enrocamento') {
      // Standard Engineering Cross-Section (Seção Tipo Transversal):
      // Sloped seaward face (run = H * cot alpha) + 0.80 m horizontal crest + vertical landward back face
      // + horizontal base + 0.80 m x 1.00 m embedded toe key + Bidim geotextile wrap + compacted backfill behind wall.
      const g = this._getEnrocamento2DGeom(toeY);
      const isLight = this.theme === 'light';

      // 0. Compacted Backfill behind vertical back face (aterro no fundo)
      const bfX0 = tr.toX(g.xBack);
      const bfX1 = tr.toX(tr.xMax);
      const bfTopY = tr.toY(g.crestY - 0.06);
      const bfBotY = tr.toY(Math.min(g.baseY - g.keyDepth - 0.4, tr.yMin));
      ctx.save();
      const bfGrad = ctx.createLinearGradient(0, bfTopY, 0, tr.toY(g.baseY - 1.2));
      bfGrad.addColorStop(0, '#a68252');
      bfGrad.addColorStop(0.55, '#8a693e');
      bfGrad.addColorStop(1, '#6b502e');
      ctx.fillStyle = bfGrad;
      ctx.fillRect(bfX0, bfTopY, Math.max(0, bfX1 - bfX0), Math.max(0, bfBotY - bfTopY));

      // Subtle horizontal compaction layer lines inside the backfill
      ctx.strokeStyle = 'rgba(42, 28, 12, 0.22)';
      ctx.lineWidth = 1;
      for (let ly = g.baseY - 0.4; ly < g.crestY - 0.15; ly += 0.45) {
        const py = tr.toY(ly);
        ctx.beginPath();
        ctx.moveTo(bfX0 + 2, py);
        ctx.lineTo(bfX1, py);
        ctx.stroke();
      }
      // Crisp top ground surface line of backfill
      ctx.strokeStyle = '#5c4324';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(bfX0, bfTopY);
      ctx.lineTo(bfX1, bfTopY);
      ctx.stroke();
      ctx.restore();

      const traceSection = () => {
        ctx.beginPath();
        ctx.moveTo(tr.toX(g.xToe), tr.toY(g.baseY - g.keyDepth));
        ctx.lineTo(tr.toX(g.xToe + g.keyW), tr.toY(g.baseY - g.keyDepth));
        ctx.lineTo(tr.toX(g.xToe + g.keyW), tr.toY(g.baseY));
        ctx.lineTo(tr.toX(g.xBack), tr.toY(g.baseY));
        ctx.lineTo(tr.toX(g.xBack), tr.toY(g.crestY));
        ctx.lineTo(tr.toX(g.xApex), tr.toY(g.crestY));
        ctx.lineTo(tr.toX(g.xToe), tr.toY(g.baseY));
        ctx.closePath();
      };

      // 1. Dark permeable stone matrix filling body + toe key
      ctx.fillStyle = '#3f454c';
      traceSection();
      ctx.fill();

      // 2. Clipped angular 2-ton quarry stone blocks (W50 = 2 t, rho = 2650 kg/m³ -> Dn50 ≈ 0.91 m)
      ctx.save();
      traceSection();
      ctx.clip();
      const colors = ['#9aa1a8', '#7d848c', '#aba59a', '#636a72', '#868d95'];
      const dn50 = defense.rockDn50 || 0.91;
      const stepM = dn50 * 0.92; // ~0.84 m real-scale block spacing

      const drawAngularBoulder = (cxM, cyM, rM, seed) => {
        const cx = tr.toX(cxM);
        const cy = tr.toY(cyM);
        const rPx = Math.max(9, tr.pxPerM * rM);
        const verts = 6 + (seed % 2);
        const baseAng = ((seed * 53) % 360) * (Math.PI / 180);
        ctx.beginPath();
        for (let v = 0; v < verts; v++) {
          const a = baseAng + (v / verts) * Math.PI * 2;
          const jitter = 0.78 + (((seed * 31 + v * 17) % 100) / 100) * 0.34;
          const vx = cx + Math.cos(a) * rPx * jitter * 1.06;
          const vy = cy + Math.sin(a) * rPx * jitter * 0.90;
          if (v === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fillStyle = colors[seed % colors.length];
        ctx.fill();
        ctx.strokeStyle = '#1f2328';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Subtle stone facet highlight on top-left face
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(cx - rPx * 0.45, cy - rPx * 0.15);
        ctx.lineTo(cx + rPx * 0.05, cy - rPx * 0.45);
        ctx.lineTo(cx + rPx * 0.38, cy - rPx * 0.12);
        ctx.stroke();
      };

      // Main triangular/trapezoidal section: dynamically scaled to W50 / Dn50
      const rows = Math.max(2, Math.min(10, Math.round(g.h / stepM)));
      let rockIdx = 1;
      for (let r = 0; r < rows; r++) {
        const frac = (r + 0.5) / rows;
        const ry = g.baseY + frac * g.h;
        const pad = Math.min(0.28, dn50 * 0.25);
        const xL = g.xToe + frac * g.runFront + pad;
        const xR = g.xBack - pad;
        const span = Math.max(0.05, xR - xL);
        const cols = Math.max(1, Math.round(span / stepM) + 1);
        for (let c = 0; c < cols; c++) {
          const u = cols === 1 ? 0.5 : c / (cols - 1);
          const jx = ((rockIdx * 37) % 11 - 5) * 0.022;
          const jy = ((rockIdx * 23) % 9 - 4) * 0.018;
          const rx = xL + u * span + jx;
          const rM = dn50 * (0.46 + (rockIdx % 3) * 0.045);
          drawAngularBoulder(rx, ry + jy, rM, rockIdx++);
        }
      }

      // Embedded toe key (0.80 m x 1.00 m): dynamically filled according to Dn50
      if (dn50 >= 0.72) {
        drawAngularBoulder(g.xToe + g.keyW * 0.5, g.baseY - g.keyDepth * 0.5, Math.min(0.46, dn50 * 0.48), 97);
      } else {
        const kCols = Math.max(2, Math.round(g.keyW / stepM));
        const kRows = Math.max(2, Math.round(g.keyDepth / stepM));
        for (let kr = 0; kr < kRows; kr++) {
          for (let kc = 0; kc < kCols; kc++) {
            const kx = g.xToe + ((kc + 0.5) / kCols) * g.keyW;
            const ky = g.baseY - g.keyDepth + ((kr + 0.5) / kRows) * g.keyDepth;
            drawAngularBoulder(kx, ky, dn50 * 0.46, rockIdx++);
          }
        }
      }
      ctx.restore();

      // 3. Crisp engineering outline + internal vertical reference line at crest edge (as in design drawing)
      ctx.strokeStyle = '#161616';
      ctx.lineWidth = 2.0;
      traceSection();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(22, 22, 22, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(tr.toX(g.xApex), tr.toY(g.crestY));
      ctx.lineTo(tr.toX(g.xApex), tr.toY(g.baseY));
      ctx.moveTo(tr.toX(g.xToe), tr.toY(g.baseY));
      ctx.lineTo(tr.toX(g.xToe + g.keyW), tr.toY(g.baseY));
      ctx.stroke();

      // 3b. Geotextile filter wrap (Envoltória com Bidim) around back face, base & toe key
      const traceBidim = () => {
        ctx.beginPath();
        // Top anchor fold under crest -> down vertical back face -> under horizontal base -> around 0.80x1.00m toe key
        ctx.moveTo(tr.toX(g.xApex + 0.15), tr.toY(g.crestY - 0.04));
        ctx.lineTo(tr.toX(g.xBack) + 1.5, tr.toY(g.crestY - 0.04));
        ctx.lineTo(tr.toX(g.xBack) + 1.5, tr.toY(g.baseY) + 1.5);
        ctx.lineTo(tr.toX(g.xToe + g.keyW) + 1.5, tr.toY(g.baseY) + 1.5);
        ctx.lineTo(tr.toX(g.xToe + g.keyW) + 1.5, tr.toY(g.baseY - g.keyDepth) + 1.5);
        ctx.lineTo(tr.toX(g.xToe) - 1.5, tr.toY(g.baseY - g.keyDepth) + 1.5);
        ctx.lineTo(tr.toX(g.xToe) - 1.5, tr.toY(g.baseY));
      };
      ctx.save();
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = '#0d262b';
      ctx.lineWidth = 5.4;
      traceBidim();
      ctx.stroke();

      ctx.strokeStyle = '#f4f8fb';
      ctx.lineWidth = 3.2;
      traceBidim();
      ctx.stroke();

      ctx.strokeStyle = '#00b4b0';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      traceBidim();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 4. Compact technical dimensions & callouts (crest, backfill, Bidim wrap, 2t rock + Van der Meer, toe key)
      const dimCol = isLight ? '#161616' : '#f4f4f4';
      const massT = defense.rockMassTon || 2.0;
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      // Crest width label
      ctx.fillStyle = dimCol;
      ctx.fillText(`${g.crestW.toFixed(2)}m`, tr.toX(g.xApex + g.crestW * 0.5) - 16, tr.toY(g.crestY) - 6);

      // Technical spec box over the backfill right behind the vertical face (crisp contrast!)
      const specLines = [
        `ATERRO COMPACTADO`,
        `H=${g.h.toFixed(2)}m • Rocha ${massT.toFixed(1)}t (Dn50 ${dn50.toFixed(2)}m)`
      ];
      if (defense.vdmHmax) {
        specLines.push(`VdM: ${defense.armorStatus} (H≤${defense.vdmHmax.toFixed(1)}m • P=${(defense.vdmPermP || 0.45).toFixed(2)})`);
      }
      const boxX = tr.toX(g.xBack) + 10;
      const boxY = tr.toY(g.baseY + g.h * 0.68) - 14;
      const boxW = Math.min(this.width - boxX - 10, Math.max(...specLines.map((l) => ctx.measureText(l).width)) + 14);
      const boxH = specLines.length * 14 + 8;
      if (boxW > 80) {
        ctx.fillStyle = isLight ? 'rgba(255,255,255,0.88)' : 'rgba(20,24,29,0.82)';
        ctx.strokeStyle = isLight ? '#8a693e' : '#a68252';
        ctx.lineWidth = 1;
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.strokeRect(boxX, boxY, boxW, boxH);
        ctx.fillStyle = isLight ? '#5c4324' : '#f1c21b';
        ctx.fillText(specLines[0], boxX + 7, boxY + 13);
        ctx.fillStyle = isLight ? '#161616' : '#f4f4f4';
        for (let si = 1; si < specLines.length; si++) {
          ctx.fillText(specLines[si], boxX + 7, boxY + 13 + si * 14);
        }
      }

      // Bidim geotextile callout under horizontal base
      const bidimMidX = tr.toX((g.xToe + g.keyW + g.xBack) * 0.5);
      const bidimY = tr.toY(g.baseY) + 16;
      const bidimTxt = '▲ Envoltória Bidim (Geotêxtil)';
      ctx.fillStyle = isLight ? '#005d5d' : '#3ddbd9';
      ctx.fillText(bidimTxt, bidimMidX - ctx.measureText(bidimTxt).width * 0.5, bidimY);

      // Toe key label below embedded key
      ctx.fillStyle = dimCol;
      ctx.fillText(`Dente ${g.keyW.toFixed(2)}×${g.keyDepth.toFixed(2)}m`, tr.toX(g.xToe) - 12, tr.toY(g.baseY - g.keyDepth) + 15);

      ctx.restore();
      return;
    }

    if (id === 'bagwall') {
      const rows = 5;
      const rh = h / rows;
      ctx.fillStyle = '#c4b496';
      ctx.strokeStyle = '#6f624c';
      ctx.lineWidth = 1.5;
      for (let r = 0; r < rows; r++) {
        const yC = toeY + (r + 0.5) * rh;
        const xC = (r / rows) * runX + 0.7;
        ctx.beginPath();
        ctx.ellipse(tr.toX(xC), tr.toY(yC), Math.max(12, tr.pxPerM * 0.78), Math.max(6, tr.pxPerM * rh * 0.48), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (id === 'muro_lego') {
      const rows = 5;
      const bh = h / rows;
      ctx.fillStyle = '#9aa2ab';
      ctx.strokeStyle = '#474f57';
      ctx.lineWidth = 1.4;
      for (let r = 0; r < rows; r++) {
        const yTop = toeY + (r + 1) * bh;
        const xL = (r / rows) * runX;
        const xR = xL + 1.15;
        ctx.fillRect(tr.toX(xL), tr.toY(yTop), tr.toX(xR) - tr.toX(xL), tr.toY(yTop - bh) - tr.toY(yTop));
        ctx.strokeRect(tr.toX(xL), tr.toY(yTop), tr.toX(xR) - tr.toX(xL), tr.toY(yTop - bh) - tr.toY(yTop));
      }
      ctx.restore();
      return;
    }

    if (id === 'revestimento_escalonado') {
      const steps = 6;
      const stepW = runX / steps;
      const stepH = h / steps;
      ctx.fillStyle = '#a2aab3';
      ctx.strokeStyle = '#474f57';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(tr.toX(0), tr.toY(toeY - 0.3));
      for (let s = 0; s < steps; s++) {
        const x0 = s * stepW;
        const x1 = (s + 1) * stepW;
        const yS = toeY + (s + 1) * stepH;
        ctx.lineTo(tr.toX(x0), tr.toY(yS));
        ctx.lineTo(tr.toX(x1), tr.toY(yS));
      }
      ctx.lineTo(tr.toX(tr.xMax), tr.toY(crestY));
      ctx.lineTo(tr.toX(tr.xMax), tr.toY(toeY - 0.3));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawRockCircles(ctx, tr, x0, y0, x1, y1, count) {
    const colors = ['#787e86', '#646a72', '#8c867c', '#575d65'];
    for (let i = 0; i < count; i++) {
      const u = i / Math.max(1, count - 1);
      const rx = x0 + (x1 - x0) * u;
      const ry = y0 + (y1 - y0) * u;
      const rad = Math.max(5, tr.pxPerM * (0.28 + (i % 3) * 0.06));
      ctx.fillStyle = colors[i % colors.length];
      ctx.strokeStyle = '#2d3136';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(tr.toX(rx), tr.toY(ry), rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  _drawFlowArrows(ctx, tr, surfPts, swashVel) {
    // Sleek horizontal red-tipped arrows spaced along the wave surface (CE-Tools signature!)
    ctx.save();
    const step = Math.max(12, Math.floor(surfPts.length / 13));
    for (let i = 10; i < surfPts.length - 6; i += step) {
      const p = surfPts[i];
      if (p.dry) continue;
      const px = tr.toX(p.x);
      const py = tr.toY(p.waterY) - 8;
      // Near the swash zone (x > -2.5), flip arrow seaward during backwash!
      const isBackwash = this.showBackwashMeeting && p.x > -2.5 && swashVel < 0;
      const dir = isBackwash ? -1 : 1;

      ctx.strokeStyle = isBackwash ? '#fa4d56' : '#dc2626';
      ctx.fillStyle = isBackwash ? '#fa4d56' : '#dc2626';
      ctx.lineWidth = 1.5;

      ctx.beginPath();
      ctx.moveTo(px - dir * 9, py);
      ctx.lineTo(px + dir * 9, py);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(px + dir * 11, py);
      ctx.lineTo(px + dir * 5, py - 3.2);
      ctx.lineTo(px + dir * 5, py + 3.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawAnnotations(ctx, tr, toeY, cot, isLight) {
    const { params, defense, sediment, temporalSnap } = this.state;
    const swl = temporalSnap ? temporalSnap.swlAtT : params.swl;
    const scourM = temporalSnap ? temporalSnap.scourDepthM : (sediment ? sediment.scourDepthM : 0);
    const swlPy = tr.toY(swl);
    const runupY = defense.runupElev;
    const runupPy = tr.toY(runupY);
    const crestPy = tr.toY(params.crestElev);

    const textCol = isLight ? '#161616' : '#f4f4f4';
    const mutedCol = isLight ? '#525252' : '#c6c6c6';

    // 1. SWL dashed line + left pill
    ctx.save();
    ctx.strokeStyle = '#4589ff';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, swlPy);
    ctx.lineTo(this.width, swlPy);
    ctx.stroke();

    // SWL Pill
    ctx.setLineDash([]);
    const swlLabel = `NÍVEL DA MARÉ · ${swl.toFixed(2)} m`;
    ctx.font = '600 10.5px "IBM Plex Mono", monospace';
    const swlW = ctx.measureText(swlLabel).width + 14;
    ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(22,22,22,0.88)';
    ctx.strokeStyle = '#4589ff';
    ctx.fillRect(14, swlPy - 20, swlW, 18);
    ctx.strokeRect(14, swlPy - 20, swlW, 18);
    ctx.fillStyle = isLight ? '#0043ce' : '#78a9ff';
    ctx.fillText(swlLabel, 21, swlPy - 7.5);

    // 2. Crest elevation dashed line (Rc)
    if (defense.kind !== 'beach') {
      ctx.strokeStyle = '#f1c21b';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(tr.toX(-12), crestPy);
      ctx.lineTo(this.width - 14, crestPy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = isLight ? '#8a6600' : '#f1c21b';
      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      ctx.fillText(`COROAMENTO ${params.crestElev.toFixed(2)} m (Rc = ${defense.Rc.toFixed(2)} m)`, this.width - 265, crestPy - 5);
    }

    // 3. Runup Ru2% marker dot on slope face + horizontal reach & vertical arrow
    const r2ContactX = defense.kind === 'vertical'
      ? 0.0
      : (defense.kind === 'breakwater'
        ? clamp((runupY - toeY) / Math.max(0.06, params.beachSlope * 2.2), 1.0, 10.5)
        : (defense.structureId === 'enrocamento'
          ? (() => {
            const g = this._getEnrocamento2DGeom(toeY);
            const u = clamp((runupY - g.baseY) / Math.max(0.2, g.h), 0, 1.0);
            return g.xToe + u * g.runFront;
          })()
          : clamp((runupY - toeY) * cot, 0.2, 10.5)));
    const r2Px = tr.toX(r2ContactX);

    ctx.strokeStyle = '#ff6b4a';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(tr.toX(-3.5), runupPy);
    ctx.lineTo(r2Px, runupPy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical Ru2% dimension arrow from SWL up to Ru2%
    const dimX = tr.toX(-2.2);
    ctx.strokeStyle = '#ff6b4a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(dimX, swlPy);
    ctx.lineTo(dimX, runupPy);
    ctx.stroke();

    // Coral dot on slope face (CE-Tools signature)
    ctx.fillStyle = '#ff6b4a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r2Px, runupPy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ru2% Callout label
    const r2Txt = `Ru2% = +${defense.R2.toFixed(2)} m (cota ${runupY.toFixed(2)} m)`;
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    const r2W = ctx.measureText(r2Txt).width + 14;
    const r2BoxX = clamp(r2Px - r2W - 12, 14, this.width - r2W - 14);
    const minTopY = r2BoxX + r2W > this.width - 280 ? 48 : 30;
    const r2BoxY = clamp(runupPy - 24, minTopY, this.height - 46);
    ctx.fillStyle = isLight ? 'rgba(255,255,255,0.94)' : 'rgba(22,22,22,0.9)';
    ctx.strokeStyle = '#ff6b4a';
    ctx.lineWidth = 1.2;
    ctx.fillRect(r2BoxX, r2BoxY, r2W, 20);
    ctx.strokeRect(r2BoxX, r2BoxY, r2W, 20);
    ctx.fillStyle = isLight ? '#c23418' : '#ff8a70';
    ctx.fillText(r2Txt, r2BoxX + 7, r2BoxY + 13.5);

    // 4. Solapamento callout at toe trench
    if (scourM > 0.08 && defense.kind !== 'beach') {
      const scX = defense.kind === 'breakwater'
        ? -11.8
        : (defense.structureId === 'enrocamento' ? (this._getEnrocamento2DGeom(toeY).xToe - 1.5) : -1.3);
      const scPx = tr.toX(scX);
      const scPy = tr.toY(this._getBedY(scX));
      ctx.fillStyle = isLight ? '#8a6600' : '#f1c21b';
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const scTxt = `SOLAPAMENTO ${scourM.toFixed(2)} m`;
      const scW = ctx.measureText(scTxt).width;
      const drawX = defense.structureId === 'enrocamento'
        ? Math.min(scPx - scW * 0.5, tr.toX(this._getEnrocamento2DGeom(toeY).xToe) - scW - 10)
        : (scPx - scW * 0.5);
      ctx.fillText(scTxt, Math.max(14, drawX), scPy + 15);
    }

    // 4b. Active Simulation Year & Δy pill (top center)
    if (temporalSnap) {
      const dC = temporalSnap.deltaCenter;
      const yrTxt = `ANO ${temporalSnap.year.toFixed(1)} • Δy Centro: ${dC >= 0 ? '+' : ''}${dC.toFixed(1)} m (tracejado = Ano 0)`;
      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      const yrW = ctx.measureText(yrTxt).width + 16;
      const yrX = (this.width - yrW) / 2;
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(22,22,22,0.88)';
      ctx.strokeStyle = dC >= 1.0 ? '#24a148' : (dC <= -1.0 ? '#da1e28' : '#78a9ff');
      ctx.lineWidth = 1.2;
      ctx.fillRect(yrX, 10, yrW, 20);
      ctx.strokeRect(yrX, 10, yrW, 20);
      ctx.fillStyle = isLight ? '#161616' : '#f4f4f4';
      ctx.fillText(yrTxt, yrX + 8, 23.5);
    }

    // 5. MAR / TERRA labels & 5m scale bar
    ctx.font = '600 10.5px "IBM Plex Sans", sans-serif';
    ctx.fillStyle = mutedCol;
    ctx.fillText('← MAR (AO LARGO)', 14, 24);
    const landTxt = 'TERRA / CONTINENTE →';
    ctx.fillText(landTxt, this.width - ctx.measureText(landTxt).width - 14, this.height - 14);

    // 5 m horizontal scale bar
    const scalePx = tr.pxPerM * 5.0;
    const sbX = 16;
    const sbY = this.height - 16;
    ctx.strokeStyle = textCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sbX, sbY - 4);
    ctx.lineTo(sbX, sbY);
    ctx.lineTo(sbX + scalePx, sbY);
    ctx.lineTo(sbX + scalePx, sbY - 4);
    ctx.stroke();
    ctx.fillStyle = textCol;
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillText('5 m horizontal', sbX + 4, sbY - 6);
    ctx.restore();
  }
}