/* =========================================================================
   WSM — Wave Simulation Model
   Module: tankRenderer3d.js (ES Module using Three.js WebGL)
   Interactive 3D Open Coastal Wave Simulation, 7 Coastal Defense Families,
   Dynamic Dean/Scour Seabed, Breaking Foam, Overtopping & Sediment Particles,
   and 3 Pre-configured Camera Modes (3D Livre, Corte Transversal, Planta).
   ========================================================================= */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const FLUME_LEN = 36;      // x in [-18, +18]
const FLUME_HALF_X = 18;
const FLUME_WID = 13;      // z in [-6.5, +6.5]
const FLUME_HALF_Z = 6.5;
const SHORE_X = 7.4;       // nominal structure toe / shoreline x
const BW_X = -1.5;         // detached breakwater center x
const TANK_BOTTOM_Y = -6.2;
const TANK_TOP_Y = 5.6;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return function () {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class TankRenderer3D {
  constructor(containerEl) {
    this.container = containerEl;
    this.cameraMode = 'orbit'; // 'orbit' | 'section' | 'plan'
    this.paused = false;
    this.simTime = 0;
    this.state = null;
    this.theme = 'dark';

    this._initScene();
    this._initLights();
    this._initSeabed();
    this._initWater();
    this._initStructureGroup();
    this._initReferenceLines();
    this._initParticles();
    this._initDriftOverlay();
    this._bindResize();
  }

  _initScene() {
    const w = Math.max(320, this.container.clientWidth || 960);
    const h = Math.max(260, this.container.clientHeight || 560);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1929);
    this.scene.fog = new THREE.FogExp2(0x0c1929, 0.0065);

    this.perspCam = new THREE.PerspectiveCamera(42, w / h, 0.1, 200);
    this.perspCam.position.set(-14, 10.5, 24);

    const aspect = w / h;
    const frustumH = 14.5;
    this.orthoCam = new THREE.OrthographicCamera(
      (-frustumH * aspect) / 2,
      (frustumH * aspect) / 2,
      frustumH / 2,
      -frustumH / 2,
      0.1,
      120
    );
    this.orthoCam.position.set(1.5, 0.2, 28);
    this.orthoCam.lookAt(1.5, 0.2, 0);

    this.activeCam = this.perspCam;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.perspCam, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(1.0, 0.0, 0);
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 60;
    this.controls.update();
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x2a241b, 0.85);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
    this.dirLight.position.set(14, 24, 18);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.left = -22;
    this.dirLight.shadow.camera.right = 22;
    this.dirLight.shadow.camera.top = 15;
    this.dirLight.shadow.camera.bottom = -15;
    this.scene.add(this.dirLight);

    const rimLight = new THREE.DirectionalLight(0x78a9ff, 0.45);
    rimLight.position.set(-18, 12, -16);
    this.scene.add(rimLight);
  }

  setTheme(themeMode) {
    this.theme = themeMode === 'light' ? 'light' : 'dark';
    const bgHex = this.theme === 'light' ? 0xdbeafe : 0x0c1929;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, this.theme === 'light' ? 0.0035 : 0.0065);
  }

  _initSeabed() {
    this.bedSegX = 96;
    this.bedSegZ = 18;
    this.bedGeo = new THREE.PlaneGeometry(FLUME_LEN, FLUME_WID - 0.08, this.bedSegX, this.bedSegZ);
    this.bedGeo.rotateX(-Math.PI / 2);

    const vCount = this.bedGeo.attributes.position.count;
    const colors = new Float32Array(vCount * 3);
    this.bedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const bedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02
    });
    this.bedMesh = new THREE.Mesh(this.bedGeo, bedMat);
    this.bedMesh.receiveShadow = true;
    this.scene.add(this.bedMesh);

    // Front & back sand cross-section curtains (visible through glass in JBA Trust section mode)
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xc29d63,
      roughness: 0.95,
      side: THREE.DoubleSide
    });
    this.sandCurtainFrontGeo = new THREE.PlaneGeometry(FLUME_LEN, 1, this.bedSegX, 1);
    this.sandCurtainFront = new THREE.Mesh(this.sandCurtainFrontGeo, skirtMat);
    this.sandCurtainFront.position.z = FLUME_HALF_Z - 0.04;
    this.scene.add(this.sandCurtainFront);

    this.sandCurtainBackGeo = new THREE.PlaneGeometry(FLUME_LEN, 1, this.bedSegX, 1);
    this.sandCurtainBack = new THREE.Mesh(this.sandCurtainBackGeo, skirtMat);
    this.sandCurtainBack.position.z = -FLUME_HALF_Z + 0.04;
    this.scene.add(this.sandCurtainBack);
  }

  _initWater() {
    this.waterSegX = 110;
    this.waterSegZ = 24;
    this.waterGeo = new THREE.PlaneGeometry(FLUME_LEN, FLUME_WID - 0.1, this.waterSegX, this.waterSegZ);
    this.waterGeo.rotateX(-Math.PI / 2);

    const vCount = this.waterGeo.attributes.position.count;
    const colors = new Float32Array(vCount * 3);
    this.waterGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const waterMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      roughness: 0.16,
      metalness: 0.08,
      side: THREE.DoubleSide
    });
    this.waterMesh = new THREE.Mesh(this.waterGeo, waterMat);
    this.scene.add(this.waterMesh);

    // Translucent water cross-section wall pressed to front glass
    const waterWallMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f74b8,
      transparent: true,
      opacity: 0.56,
      roughness: 0.15,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.waterCurtainGeo = new THREE.PlaneGeometry(FLUME_LEN, 1, this.waterSegX, 1);
    this.waterCurtain = new THREE.Mesh(this.waterCurtainGeo, waterWallMat);
    this.waterCurtain.position.z = FLUME_HALF_Z - 0.05;
    this.scene.add(this.waterCurtain);
  }

  _initStructureGroup() {
    this.structureGroup = new THREE.Group();
    this.scene.add(this.structureGroup);
  }

  _initReferenceLines() {
    this.refGroup = new THREE.Group();

    const makeLine = (color) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-FLUME_HALF_X, 0, FLUME_HALF_Z + 0.06),
        new THREE.Vector3(FLUME_HALF_X, 0, FLUME_HALF_Z + 0.06)
      ]);
      const mat = new THREE.LineDashedMaterial({ color, dashSize: 0.5, gapSize: 0.3, transparent: true, opacity: 0.9 });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      return line;
    };

    this.swlLine = makeLine(0x4589ff);    // SWL (Carbon Blue 50)
    this.crestLine = makeLine(0xf1c21b);  // Crest elevation (Carbon Yellow 30)
    this.runupLine = makeLine(0xfa4d56);  // Runup R2% (Carbon Red 50)

    this.refGroup.add(this.swlLine, this.crestLine, this.runupLine);
    this.scene.add(this.refGroup);
  }

  _initParticles() {
    // 1. Overtopping / spray particles
    this.sprayCount = 320;
    const sprayPos = new Float32Array(this.sprayCount * 3);
    this.sprayVel = new Float32Array(this.sprayCount * 3);
    this.sprayLife = new Float32Array(this.sprayCount);
    for (let i = 0; i < this.sprayCount; i++) {
      sprayPos[i * 3 + 1] = -999;
      this.sprayLife[i] = Math.random();
    }
    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
    const sprayMat = new THREE.PointsMaterial({
      color: 0xe6f4ff,
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    this.sprayPoints = new THREE.Points(this.sprayGeo, sprayMat);
    this.scene.add(this.sprayPoints);

    // 2. Suspended sediment plume particles
    this.sedCount = 360;
    const sedPos = new Float32Array(this.sedCount * 3);
    this.sedPhase = new Float32Array(this.sedCount);
    for (let i = 0; i < this.sedCount; i++) {
      sedPos[i * 3] = -2 + Math.random() * 10;
      sedPos[i * 3 + 1] = -2.0;
      sedPos[i * 3 + 2] = (Math.random() - 0.5) * (FLUME_WID - 1.0);
      this.sedPhase[i] = Math.random() * Math.PI * 2;
    }
    this.sedGeo = new THREE.BufferGeometry();
    this.sedGeo.setAttribute('position', new THREE.BufferAttribute(sedPos, 3));
    const sedMat = new THREE.PointsMaterial({
      color: 0xe8c488,
      size: 0.20,
      transparent: true,
      opacity: 0.68,
      depthWrite: false
    });
    this.sedPoints = new THREE.Points(this.sedGeo, sedMat);
    this.scene.add(this.sedPoints);
  }

  _initDriftOverlay() {
    // Longshore drift arrows (visible especially in Plan/Longitudinal camera mode)
    this.driftGroup = new THREE.Group();
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xf1c21b });
    const coneGeo = new THREE.ConeGeometry(0.32, 0.9, 6);
    const shaftGeo = new THREE.BoxGeometry(0.14, 0.1, 1.4);

    this.driftArrows = [];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeo, arrowMat);
      const head = new THREE.Mesh(coneGeo, arrowMat);
      head.rotation.x = Math.PI / 2;
      head.position.z = 1.05;
      g.add(shaft, head);
      g.position.set(SHORE_X - 3.2, 2.2, -4.2 + i * 2.8);
      this.driftGroup.add(g);
      this.driftArrows.push(g);
    }
    this.scene.add(this.driftGroup);
  }

  /**
   * Sample unified temporal shoreline displacement Δy(z) (m) from TemporalEngine snapshot.
   * Positive = seaward accretion, Negative = landward erosion.
   */
  _getTemporalDeltaYAtZ(z) {
    if (!this.state || !this.state.temporalSnap || !this.state.temporalSim) return 0.0;
    const snap = this.state.temporalSnap;
    const sim = this.state.temporalSim;
    if (this.cameraMode === 'section') return snap.deltaCenter || 0.0;
    // Map 3D z in [-6.5, +6.5] -> alongshore coastal stretch [-175 m, +175 m]
    const zWorld = clamp((z / FLUME_HALF_Z) * 175.0, -250, 250);
    const zMin = sim.gridZ[0];
    const zMax = sim.gridZ[sim.gridZ.length - 1];
    const u = clamp((zWorld - zMin) / (zMax - zMin), 0, 1) * (sim.gridZ.length - 1);
    const i0 = Math.floor(u);
    const i1 = Math.min(sim.gridZ.length - 1, i0 + 1);
    const frac = u - i0;
    return snap.yShoreline[i0] * (1 - frac) + snap.yShoreline[i1] * frac;
  }

  /**
   * Compute seabed elevation y(x, z) incorporating Dean profile, unified multi-year
   * shoreline evolution (accretion salient / coastal squeeze / downdrift erosion) & toe scour.
   */
  getSeabedY(x, z = 0) {
    if (!this.state) return -3.0;
    const { params, defense, sediment, temporalSnap } = this.state;
    const swl = temporalSnap ? temporalSnap.swlAtT : (params.swl || 0);
    const baseDepth = clamp(params.depth || 7.0, 2.5, 5.4);
    const deanA = sediment ? sediment.deanA : 0.12;
    const slope = clamp(params.beachSlope || 0.05, 0.015, 0.18);

    const deltaY = this._getTemporalDeltaYAtZ(z);
    // Accretion (deltaY > 0) advances shoreline seaward (-x); erosion (deltaY < 0) retreats landward (+x)
    const shoreShiftX = clamp(deltaY * 0.19, -3.4, 3.6);
    const effShoreX = (defense.kind === 'beach' || defense.kind === 'breakwater')
      ? (SHORE_X - shoreShiftX)
      : SHORE_X;

    const distSea = Math.max(0, effShoreX - x);
    let y;
    if (x <= effShoreX) {
      const deanDrop = deanA * Math.pow(distSea * 2.8, 2 / 3) * 1.15;
      const linearDrop = distSea * slope * 1.85;
      const drop = Math.min(baseDepth, 0.55 * deanDrop + 0.45 * linearDrop);
      y = swl - drop - 0.15;
    } else {
      const inland = x - effShoreX;
      if (defense.kind === 'beach') {
        const bermH = clamp((params.crestElev || 2.2) + deltaY * 0.04, 0.45, 4.2);
        y = Math.min(bermH, swl - 0.15 + inland * slope * 2.4);
      } else if (defense.kind === 'breakwater') {
        const bermH = clamp(2.1 + deltaY * 0.05, 0.55, 3.8);
        y = Math.min(bermH, swl - 0.15 + inland * slope * 2.2);
      } else if (defense.structureId === 'enrocamento') {
        // Natural gentle beach profile crossing the embedded base of the stone seawall
        const bermH = clamp(swl + 0.45, 0.5, 2.5);
        y = Math.min(bermH, swl - 0.15 + inland * slope * 1.35);
      } else {
        const targetH = Math.max(swl + 0.3, (params.crestElev || 3.6) - 0.25);
        y = Math.min(targetH, swl + inland * 0.55);
      }
    }

    // For shore-attached seawalls/revetments: vertical lowering (coastal squeeze) or accretion in front of toe
    if ((defense.kind === 'vertical' || defense.kind === 'sloped') && x < SHORE_X + 0.2) {
      const frontDist = Math.max(0, SHORE_X - x);
      const frontBell = Math.exp(-(frontDist * frontDist) / 22.0);
      y += clamp(deltaY * slope * 1.35, -1.9, 1.4) * frontBell;
    }

    // Unified progressive toe scour trench from TemporalEngine snapshot
    const scourM = temporalSnap ? temporalSnap.scourDepthM : (sediment ? sediment.scourDepthM : 0);
    if (scourM > 0.02 && defense.kind !== 'beach') {
      const scourCenter = defense.kind === 'breakwater' ? (BW_X - 2.3) : (SHORE_X - 1.45);
      const sd = Math.abs(x - scourCenter);
      if (sd < 2.8) {
        const gauss = Math.exp(-(sd * sd) / 1.8);
        y -= scourM * gauss;
      }
    }

    return clamp(y, TANK_BOTTOM_Y + 0.25, TANK_TOP_Y - 0.6);
  }

  _rebuildSeabedMesh() {
    const pos = this.bedGeo.attributes.position;
    const col = this.bedGeo.attributes.color;
    const swl = this.state && this.state.temporalSnap ? this.state.temporalSnap.swlAtT : (this.state ? this.state.params.swl : 0);
    const cDry = new THREE.Color(0xd9b97e);
    const cAccrete = new THREE.Color(0xc8d89c); // subtle fresh accreted sand highlight
    const cWet = new THREE.Color(0xa6834b);
    const cDeep = new THREE.Color(0x6e5a3b);
    const tmpC = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.getSeabedY(x, z);
      pos.setY(i, y);

      const dY = this._getTemporalDeltaYAtZ(z);
      if (y > swl + 0.25) {
        tmpC.copy(cDry);
        if (dY > 2.0 && x > SHORE_X - 4.5 && x < SHORE_X + 2.5) {
          tmpC.lerp(cAccrete, clamp((dY - 2.0) / 10.0, 0, 0.55));
        }
      } else if (y > swl - 1.5) {
        tmpC.copy(cWet);
      } else {
        tmpC.copy(cDeep);
      }
      col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.bedGeo.computeVertexNormals();

    // Update front & back sand cross-section curtains
    const updateCurtain = (geo, zSample) => {
      const p = geo.attributes.position;
      const cols = this.bedSegX + 1;
      for (let ix = 0; ix < cols; ix++) {
        const x = p.getX(ix);
        const yTop = this.getSeabedY(x, zSample);
        p.setY(ix, yTop);
        p.setY(ix + cols, TANK_BOTTOM_Y);
      }
      p.needsUpdate = true;
      geo.computeVertexNormals();
    };
    const frontZ = this.cameraMode === 'section' ? 0 : (FLUME_HALF_Z - 0.04);
    updateCurtain(this.sandCurtainFrontGeo, frontZ);
    updateCurtain(this.sandCurtainBackGeo, -FLUME_HALF_Z + 0.04);
  }

  _getEnrocamentoGeom() {
    const { params, defense } = this.state;
    const crestY = clamp(params.crestElev, -1.0, TANK_TOP_Y - 0.4);
    const slopeCot = clamp(params.slopeCot != null ? params.slopeCot : (defense.slopeCot || 1.5), 0.25, 3.0);
    const crestW = 0.80;
    const keyW = 0.80;
    const keyDepth = 1.00;
    const apexX = SHORE_X + 3.2; // front edge of the 0.80 m horizontal crest
    const backX = apexX + crestW; // vertical landward back face
    const toeSampleY = this.getSeabedY(SHORE_X - 1.2, 0);
    const baseY = clamp(Math.min(toeSampleY - 0.05, crestY - 1.2), TANK_BOTTOM_Y + 1.4, crestY - 1.0);
    const baseH = Math.max(1.0, crestY - baseY);
    const runFront = clamp(baseH * slopeCot, 0.80, 9.0);
    const toeX = apexX - runFront;
    return { crestY, baseY, baseH, slopeCot, crestW, keyW, keyDepth, runFront, toeX, apexX, backX };
  }

  _rebuildStructureMesh() {
    // Dispose old structure geometries/materials
    while (this.structureGroup.children.length > 0) {
      const ch = this.structureGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
    }
    if (!this.state) return;

    const { defense, params } = this.state;
    const id = defense.structureId;
    const crestY = clamp(params.crestElev, -1.5, TANK_TOP_Y - 0.5);
    const toeY = this.getSeabedY(id === 'quebra_mar' ? BW_X : SHORE_X);
    const hStruct = Math.max(0.6, crestY - toeY + 0.5);
    const width = FLUME_WID - 0.22;
    const rng = seededRand(42);

    if (id === 'praia_natural') {
      // Sparse coastal dune vegetation tufts on upper backshore
      const grassMat = new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.9 });
      for (let i = 0; i < 24; i++) {
        const gx = SHORE_X + 3.5 + rng() * 6.5;
        const gz = (rng() - 0.5) * (width - 1.2);
        const gy = this.getSeabedY(gx);
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55 + rng() * 0.25, 5), grassMat);
        tuft.position.set(gx, gy + 0.25, gz);
        this.structureGroup.add(tuft);
      }
      return;
    }

    if (id === 'bagwall') {
      // Stacked geotextile containers / geotubes (slope controlled by cot alpha)
      const bagMat = new THREE.MeshStandardMaterial({ color: 0xb7a78a, roughness: 0.88, metalness: 0.02 });
      const rows = Math.max(3, Math.min(7, Math.round(hStruct / 0.55)));
      const radius = clamp(hStruct / (rows * 1.65), 0.28, 0.46);
      const slopeCotBag = clamp(params.slopeCot != null ? params.slopeCot : 1.35, 0.2, 3.0);
      const rowStepX = (hStruct / rows) * slopeCotBag * 0.85;
      for (let r = 0; r < rows; r++) {
        const y = toeY + radius * 0.7 + r * radius * 1.52;
        const xOff = SHORE_X - 0.6 + r * rowStepX;
        const nBags = 6;
        const bagLen = width / nBags - 0.06;
        for (let b = 0; b < nBags; b++) {
          const z = -width / 2 + bagLen / 2 + b * (bagLen + 0.06);
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, bagLen, 12), bagMat);
          tube.rotation.x = Math.PI / 2;
          tube.scale.set(1.35, 1.0, 0.82);
          tube.position.set(xOff, y, z);
          tube.castShadow = true;
          tube.receiveShadow = true;
          this.structureGroup.add(tube);
        }
      }
      return;
    }

    if (id === 'muro_lego') {
      // Precast concrete Lego interlocking blocks
      const blockMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.72, metalness: 0.08 });
      const studMat = new THREE.MeshStandardMaterial({ color: 0x828b94, roughness: 0.7 });
      const rows = Math.max(3, Math.min(8, Math.round(hStruct / 0.65)));
      const bh = hStruct / rows;
      const slopeCotLego = clamp(params.slopeCot != null ? params.slopeCot : 0.45, 0.0, 3.0);
      const bw = Math.max(0.85, bh * slopeCotLego + 0.45);
      const bl = 1.55;
      const cols = Math.floor(width / bl);
      for (let r = 0; r < rows; r++) {
        const y = toeY + bh / 2 + r * bh;
        const x = SHORE_X + 0.4 + r * bh * slopeCotLego * 0.85;
        for (let c = 0; c < cols; c++) {
          const z = -width / 2 + (c + 0.5) * (width / cols);
          const blk = new THREE.Mesh(new THREE.BoxGeometry(bw, bh - 0.04, (width / cols) - 0.05), blockMat);
          blk.position.set(x, y, z);
          blk.castShadow = true;
          blk.receiveShadow = true;
          this.structureGroup.add(blk);
          if (r === rows - 1) {
            const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10), studMat);
            stud.position.set(x, y + bh / 2 + 0.05, z);
            this.structureGroup.add(stud);
          }
        }
      }
      return;
    }

    if (id === 'muro_vertical' || id === 'muro_recurvo') {
      const concMat = new THREE.MeshStandardMaterial({ color: 0x8d959e, roughness: 0.65, metalness: 0.1 });
      const wallThick = 1.1;
      const wallH = Math.max(1.0, crestY - (toeY - 0.8));
      const wall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, width), concMat);
      wall.position.set(SHORE_X + wallThick / 2, (toeY - 0.8) + wallH / 2, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.structureGroup.add(wall);

      // Esplanade slab behind wall
      const slab = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.35, width), concMat);
      slab.position.set(SHORE_X + wallThick + 5.0, crestY - 0.22, 0);
      slab.receiveShadow = true;
      this.structureGroup.add(slab);

      // Bullnose recurved wave-return crown
      if (id === 'muro_recurvo') {
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(0.85, 0);
        shape.lineTo(0.85, 0.95);
        shape.lineTo(-0.55, 0.95);
        shape.quadraticCurveTo(-0.05, 0.45, 0, 0);
        const extrude = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
        extrude.translate(0, 0, -width / 2);
        const bullnose = new THREE.Mesh(extrude, new THREE.MeshStandardMaterial({ color: 0x737d87, roughness: 0.55 }));
        bullnose.position.set(SHORE_X, crestY - 0.85, 0);
        bullnose.castShadow = true;
        this.structureGroup.add(bullnose);
      }
      return;
    }

    if (id === 'revestimento_escalonado') {
      const stepMat = new THREE.MeshStandardMaterial({ color: 0xa2aab3, roughness: 0.72 });
      const steps = 6;
      const stepH = hStruct / steps;
      const slopeCotStep = clamp(params.slopeCot != null ? params.slopeCot : 1.6, 0.25, 3.0);
      const stepD = clamp(stepH * slopeCotStep * 0.9, 0.24, 1.85);
      for (let s = 0; s < steps; s++) {
        const currH = (s + 1) * stepH + 0.4;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(stepD, currH, width), stepMat);
        mesh.position.set((SHORE_X - 1.15) + s * stepD + stepD / 2, toeY + currH / 2 - 0.5, 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.structureGroup.add(mesh);
      }
      return;
    }

    if (id === 'enrocamento') {
      // Standard engineering cross-section:
      // Horizontal crest (0.80 m) + vertical landward back face + sloped seaward face (run = H * cot alpha)
      // + horizontal base + embedded toe key (0.80 m wide x 1.00 m deep) at seaward toe.
      const geom = this._getEnrocamentoGeom();
      const { baseY, baseH, crestW, keyW, keyDepth, runFront, apexX } = geom;
      const coreMat = new THREE.MeshStandardMaterial({ color: 0x454b52, roughness: 0.96 });
      const rockPalette = [0x7c828a, 0x646a72, 0x8e887e, 0x545a62, 0x707780];
      const rockMats = rockPalette.map((hex) => new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.92,
        flatShading: true
      }));

      // Local coordinates relative to (apexX, baseY):
      // Seaward toe at x = -runFront, horizontal crest [0 .. +crestW], vertical back at x = +crestW
      const coreShape = new THREE.Shape();
      coreShape.moveTo(-runFront, -keyDepth);
      coreShape.lineTo(-runFront + keyW, -keyDepth);
      coreShape.lineTo(-runFront + keyW, 0);
      coreShape.lineTo(crestW, 0);
      coreShape.lineTo(crestW, baseH);
      coreShape.lineTo(0, baseH);
      coreShape.lineTo(-runFront, 0);
      coreShape.closePath();

      // Extend flush to the front cross-section plane so the embedded base & 0.80x1.00 m toe key are clearly visible in Section view!
      const extrudeDepth = width + 0.14;
      const coreGeo = new THREE.ExtrudeGeometry(coreShape, { depth: extrudeDepth, bevelEnabled: false });
      coreGeo.translate(0, 0, -extrudeDepth / 2);
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.set(apexX, baseY, 0);
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      this.structureGroup.add(coreMesh);

      const porosity = clamp(defense.porosity || 0.38, 0.1, 0.52);
      // 2-ton quarry stone blocks: W50 = 2000 kg, rho = 2650 kg/m^3 -> Dn50 = 0.91 m (radius ~0.46 m)
      const dn50 = defense.rockDn50 || 0.91;
      const rockGeo = new THREE.DodecahedronGeometry(dn50 * 0.54, 0);

      // 1. Seaward sloped face + 0.80 m top crest + vertical back face (2-ton boulders at true 1:1 scale)
      const faceRocks = Math.round(135 - porosity * 55);
      for (let i = 0; i < faceRocks; i++) {
        const z = (rng() - 0.5) * (width - 0.55);
        const pick = rng();
        let xLocal;
        let yLocal;
        if (pick < 0.66) {
          // Seaward sloped face
          const frac = rng();
          yLocal = frac * (baseH - 0.25) + 0.15;
          xLocal = -runFront * (1 - frac) + 0.12 + (rng() - 0.5) * 0.24;
        } else if (pick < 0.82) {
          // 0.80 m horizontal top crest (single 2-ton cap block width)
          xLocal = crestW * 0.5 + (rng() - 0.5) * 0.22;
          yLocal = baseH - 0.28 + (rng() - 0.5) * 0.12;
        } else {
          // Vertical landward back face
          xLocal = crestW - 0.22 + (rng() - 0.5) * 0.14;
          yLocal = rng() * (baseH - 0.35) + 0.2;
        }
        const rock = new THREE.Mesh(rockGeo, rockMats[i % rockMats.length]);
        const sc = 0.86 + rng() * 0.28;
        rock.scale.set(sc * 1.06, sc * 0.88, sc);
        rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        rock.position.set(apexX + xLocal, baseY + yLocal, z);
        rock.castShadow = true;
        rock.receiveShadow = true;
        this.structureGroup.add(rock);
      }

      // 2. Cross-section 2-ton rock mosaic on front & back faces (~0.91 m blocks: 3-4 courses high + 1 boulder in 0.80x1.00 m toe key)
      const blockStep = dn50 * 0.92; // ~0.84 m center-to-center spacing
      const rows = Math.max(2, Math.min(6, Math.round(baseH / blockStep)));
      const sideZs = [extrudeDepth / 2 + 0.02, -(extrudeDepth / 2 + 0.02)];
      let idx = 0;
      for (const zSide of sideZs) {
        // Main triangular/trapezoidal section filled with 2-ton angular blocks
        for (let r = 0; r < rows; r++) {
          const frac = (r + 0.5) / rows;
          const yLocal = frac * (baseH - 0.18) + 0.08;
          const xMinR = -runFront * (1 - frac) + 0.34;
          const xMaxR = crestW - 0.32;
          const span = Math.max(0.05, xMaxR - xMinR);
          const cols = Math.max(1, Math.round(span / blockStep) + 1);
          for (let c = 0; c < cols; c++) {
            const u = cols === 1 ? 0.5 : c / (cols - 1);
            const xLocal = xMinR + u * span + (rng() - 0.5) * 0.10;
            const rock = new THREE.Mesh(rockGeo, rockMats[idx++ % rockMats.length]);
            const sc = 0.84 + rng() * 0.26;
            rock.scale.set(sc * 1.02, sc * 0.88, sc * 0.36);
            rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
            rock.position.set(apexX + xLocal, baseY + yLocal, zSide);
            this.structureGroup.add(rock);
          }
        }
        // Embedded toe key (0.80 m x 1.00 m): sized dynamically from Dn50 (small rocks -> multiple stones; large boulders -> 1 anchor block)
        if (dn50 >= 0.72) {
          const keyRock = new THREE.Mesh(rockGeo, rockMats[idx++ % rockMats.length]);
          const kSc = clamp(0.84 * (0.91 / dn50), 0.55, 0.92);
          keyRock.scale.set(kSc, clamp(kSc * 1.15, 0.65, 1.0), 0.38);
          keyRock.rotation.set(0.4, 0.7, 0.25);
          keyRock.position.set(apexX - runFront + keyW * 0.5, baseY - keyDepth * 0.5, zSide);
          this.structureGroup.add(keyRock);
        } else {
          const kCols = Math.max(2, Math.round(keyW / blockStep));
          const kRows = Math.max(2, Math.round(keyDepth / blockStep));
          for (let kr = 0; kr < kRows; kr++) {
            for (let kc = 0; kc < kCols; kc++) {
              const xLocal = -runFront + ((kc + 0.5) / kCols) * keyW;
              const yLocal = -keyDepth + ((kr + 0.5) / kRows) * keyDepth;
              const krMesh = new THREE.Mesh(rockGeo, rockMats[idx++ % rockMats.length]);
              krMesh.scale.set(0.86, 0.86, 0.38);
              krMesh.rotation.set(rng() * 3, rng() * 3, rng() * 3);
              krMesh.position.set(apexX + xLocal, baseY + yLocal, zSide);
              this.structureGroup.add(krMesh);
            }
          }
        }
      }

      // Crisp dark outline on front cross-section face so the engineering contour (crest + vertical back + toe key) pops in Section view
      const pts2d = coreShape.getPoints();
      const linePts = pts2d.map((p) => new THREE.Vector3(apexX + p.x, baseY + p.y, extrudeDepth / 2 + 0.16));
      linePts.push(linePts[0].clone());
      const outlineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      const outlineMat = new THREE.LineBasicMaterial({ color: 0x161616 });
      this.structureGroup.add(new THREE.Line(outlineGeo, outlineMat));

      // 3. Compacted Backfill behind the vertical back face (aterro no fundo)
      const backfillStartX = apexX + crestW + 0.08;
      const backfillLen = Math.max(1.5, FLUME_HALF_X - backfillStartX);
      const backfillTopY = crestY - 0.06;
      const backfillBotY = Math.max(TANK_BOTTOM_Y + 0.05, baseY - keyDepth - 0.6);
      const backfillH = Math.max(0.8, backfillTopY - backfillBotY);
      const backfillMat = new THREE.MeshStandardMaterial({
        color: 0x8f6e44,
        roughness: 0.96,
        metalness: 0.0
      });
      const backfillMesh = new THREE.Mesh(
        new THREE.BoxGeometry(backfillLen, backfillH, width + 0.06),
        backfillMat
      );
      backfillMesh.position.set(backfillStartX + backfillLen / 2, backfillBotY + backfillH / 2, 0);
      backfillMesh.receiveShadow = true;
      this.structureGroup.add(backfillMesh);

      // Compacted soil surface cap on top of backfill
      const capMat = new THREE.MeshStandardMaterial({ color: 0xa68556, roughness: 0.94 });
      const capMesh = new THREE.Mesh(new THREE.BoxGeometry(backfillLen, 0.14, width + 0.08), capMat);
      capMesh.position.set(backfillStartX + backfillLen / 2, backfillTopY - 0.04, 0);
      capMesh.receiveShadow = true;
      this.structureGroup.add(capMesh);

      // 4. Geotextile filter wrap (Envoltória com Bidim) separating stones from backfill & sand base/toe key
      const bidimMat = new THREE.MeshStandardMaterial({
        color: 0xf0f6fa,
        emissive: 0x1a3a45,
        emissiveIntensity: 0.25,
        roughness: 0.85
      });
      const bidimThick = 0.09;
      const bidimW = extrudeDepth + 0.04;
      const addBidimStrip = (x0, y0, x1, y1) => {
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 0.05) return;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(len + bidimThick * 0.5, bidimThick, bidimW), bidimMat);
        strip.position.set(apexX + (x0 + x1) / 2, baseY + (y0 + y1) / 2, 0);
        strip.rotation.z = Math.atan2(dy, dx);
        this.structureGroup.add(strip);
      };
      // Anchor overlap under crest -> vertical back face -> horizontal base -> toe key wrap
      addBidimStrip(0.18, baseH - 0.02, crestW + 0.04, baseH - 0.02);
      addBidimStrip(crestW + 0.04, baseH, crestW + 0.04, -0.02);
      addBidimStrip(crestW + 0.04, -0.04, -runFront + keyW + 0.04, -0.04);
      addBidimStrip(-runFront + keyW + 0.04, -0.02, -runFront + keyW + 0.04, -keyDepth - 0.04);
      addBidimStrip(-runFront + keyW + 0.04, -keyDepth - 0.04, -runFront - 0.04, -keyDepth - 0.04);
      addBidimStrip(-runFront - 0.04, -keyDepth - 0.04, -runFront - 0.04, 0.02);

      // High-visibility Bidim geotextile trace on front cross-section plane
      const bidimFrontPts = [
        new THREE.Vector3(apexX + 0.18, baseY + baseH - 0.02, extrudeDepth / 2 + 0.20),
        new THREE.Vector3(apexX + crestW + 0.05, baseY + baseH - 0.02, extrudeDepth / 2 + 0.20),
        new THREE.Vector3(apexX + crestW + 0.05, baseY - 0.04, extrudeDepth / 2 + 0.20),
        new THREE.Vector3(apexX - runFront + keyW + 0.05, baseY - 0.04, extrudeDepth / 2 + 0.20),
        new THREE.Vector3(apexX - runFront + keyW + 0.05, baseY - keyDepth - 0.05, extrudeDepth / 2 + 0.20),
        new THREE.Vector3(apexX - runFront - 0.05, baseY - keyDepth - 0.05, extrudeDepth / 2 + 0.20),
        new THREE.Vector3(apexX - runFront - 0.05, baseY + 0.02, extrudeDepth / 2 + 0.20)
      ];
      const bidimLineGeo = new THREE.BufferGeometry().setFromPoints(bidimFrontPts);
      const bidimLineMat = new THREE.LineBasicMaterial({ color: 0x3ddbd9 });
      this.structureGroup.add(new THREE.Line(bidimLineGeo, bidimLineMat));
      return;
    }

    if (id === 'quebra_mar') {
      const coreMat = new THREE.MeshStandardMaterial({ color: 0x525860, roughness: 0.95 });
      const rockPalette = [0x6e737a, 0x5d6268, 0x7c766d, 0x4f545c];
      const slopeCot = clamp(params.slopeCot != null ? params.slopeCot : (defense.slopeCot || 1.8), 0.25, 3.0);
      const baseH = Math.max(0.8, crestY - (toeY - 0.6));
      const runX = baseH * slopeCot * 0.85;
      const centerX = BW_X;

      // Permeable core prism
      const coreShape = new THREE.Shape();
      const halfBase = Math.max(1.8, runX + 1.0);
      const halfTop = 1.0;
      coreShape.moveTo(-halfBase, 0);
      coreShape.lineTo(halfBase, 0);
      coreShape.lineTo(halfTop, baseH);
      coreShape.lineTo(-halfTop, baseH);
      coreShape.closePath();

      const coreGeo = new THREE.ExtrudeGeometry(coreShape, { depth: width - 0.4, bevelEnabled: false });
      coreGeo.translate(0, 0, -(width - 0.4) / 2);
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.set(centerX, toeY - 0.6, 0);
      this.structureGroup.add(coreMesh);

      // Faceted rock armour layer (density reflects porosity & block size reflects W50 / Dn50)
      const porosity = clamp(defense.porosity || 0.42, 0.1, 0.60);
      const bwDn50 = defense.rockDn50 || 0.91;
      const rockCount = Math.round(clamp(135 * (0.85 / bwDn50) - porosity * 60, 55, 190));
      const rockGeo = new THREE.DodecahedronGeometry(bwDn50 * 0.48, 0);
      for (let i = 0; i < rockCount; i++) {
        const frac = rng();
        const yLocal = frac * baseH;
        const z = (rng() - 0.5) * (width - 0.6);
        const side = rng() > 0.45 ? -1 : 1;
        const halfW = (1.0 + (1 - frac) * runX);
        const xLocal = side * halfW + (rng() - 0.5) * 0.45;
        const mat = new THREE.MeshStandardMaterial({
          color: rockPalette[i % rockPalette.length],
          roughness: 0.92,
          flatShading: true
        });
        const rock = new THREE.Mesh(rockGeo, mat);
        const sc = 0.72 + rng() * 0.75;
        rock.scale.set(sc * 1.1, sc * 0.85, sc);
        rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        rock.position.set(centerX + xLocal, (toeY - 0.55) + yLocal, z);
        rock.castShadow = true;
        this.structureGroup.add(rock);
      }
    }
  }

  _updateReferenceLines() {
    if (!this.state) return;
    const { params, defense } = this.state;
    const showLines = this.cameraMode === 'section' || this.cameraMode === 'orbit';
    this.refGroup.visible = showLines;

    const swl = this.state.temporalSnap ? this.state.temporalSnap.swlAtT : params.swl;
    this.swlLine.position.y = swl;
    this.crestLine.position.y = params.crestElev;
    this.runupLine.position.y = clamp(defense.runupElev, -3, TANK_TOP_Y - 0.2);
  }

  updateSimulation(simState) {
    const prevId = this.state && this.state.defense ? this.state.defense.structureId : null;
    const prevCrest = this.state && this.state.params ? this.state.params.crestElev : null;
    const prevPor = this.state && this.state.params ? this.state.params.porosity : null;
    const prevSlope = this.state && this.state.params ? this.state.params.slopeCot : null;
    const prevRock = this.state && this.state.params ? this.state.params.rockMassTon : null;
    this.state = simState;

    this._rebuildSeabedMesh();
    if (
      prevId !== simState.defense.structureId ||
      prevCrest !== simState.params.crestElev ||
      prevPor !== simState.params.porosity ||
      prevSlope !== simState.params.slopeCot ||
      prevRock !== simState.params.rockMassTon
    ) {
      this._rebuildStructureMesh();
    }
    this._updateReferenceLines();

    // Update longshore drift arrows visibility & direction
    const driftDir = simState.sediment.driftDirection;
    const showDrift = Math.abs(simState.params.thetaDeg) > 1.0;
    this.driftGroup.visible = showDrift && (this.cameraMode === 'plan' || this.cameraMode === 'orbit');
    for (const arr of this.driftArrows) {
      arr.rotation.y = driftDir >= 0 ? 0 : Math.PI;
    }
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (mode === 'section') {
      this.activeCam = this.orthoCam;
      this.controls.enabled = false;
      this.orthoCam.position.set(1.5, 0.2, 28);
      this.orthoCam.lookAt(1.5, 0.2, 0);
      this.orthoCam.updateProjectionMatrix();
    } else if (mode === 'plan') {
      this.activeCam = this.perspCam;
      this.controls.enabled = true;
      this.perspCam.position.set(1.0, 31.0, 5.5);
      this.controls.target.set(1.0, 0.0, 0.0);
      this.controls.update();
    } else {
      this.activeCam = this.perspCam;
      this.controls.enabled = true;
      this.perspCam.position.set(-13.5, 10.2, 23.5);
      this.controls.target.set(1.0, 0.0, 0.0);
      this.controls.update();
    }
    this._updateReferenceLines();
    if (this.state) {
      this._rebuildSeabedMesh();
      const showDrift = Math.abs(this.state.params.thetaDeg) > 1.0;
      this.driftGroup.visible = showDrift && (mode === 'plan' || mode === 'orbit');
    }
  }

  setPaused(flag) {
    this.paused = Boolean(flag);
  }

  /**
   * Evaluate animated free-surface elevation eta(x, z, t) with shoaling, obliquity,
   * partial reflection Kr, and breakwater transmission Kt.
   */
  _evalWaveSurface(x, z, t) {
    const { params, wave, defense, temporalSnap } = this.state;
    const swl = temporalSnap ? temporalSnap.swlAtT : params.swl;
    const H0 = params.Hs;
    const Tp = params.Tp;
    const omega = (2 * Math.PI) / Math.max(2.0, Tp);
    // Scaled visual wavenumber so 3-4 wavelengths fit nicely inside the 36m glass flume
    const Lref = (wave.offshore && wave.offshore.disp && wave.offshore.disp.L) || 80.0;
    const kBase = clamp((2 * Math.PI) / clamp(Lref * 0.14, 7.5, 16.0), 0.35, 0.95);
    const thetaRad = clamp(params.thetaDeg || 0, -55, 55) * Math.PI / 180;

    const bedY = this.getSeabedY(x, z);
    const localDepth = Math.max(0.05, swl - bedY);

    // Shoaling amplification & depth-limited breaking decay
    let amp = H0 * 0.42;
    const shoalBoost = clamp(1.0 + 0.28 * Math.exp(-Math.pow((x - 1.5) / 5.5, 2)), 1.0, 1.35);
    amp *= shoalBoost;
    const maxAmp = Math.max(0.03, 0.44 * localDepth);
    const breakingRatio = amp / Math.max(0.05, maxAmp);
    const isBreaking = breakingRatio > 0.92 && x > -5 && x < SHORE_X + 0.8;
    amp = Math.min(amp, maxAmp);

    // Transmission behind detached breakwater
    if (defense.kind === 'breakwater' && x > BW_X + 1.2) {
      amp *= clamp(defense.Kt, 0.12, 0.95);
    }

    // Clamp water inland of hard seawalls (or past enrocamento crest)
    if (defense.structureId === 'enrocamento') {
      const g = this._getEnrocamentoGeom();
      if (x > g.apexX + 0.1) {
        return { y: bedY - 0.08, foam: 0, dry: true };
      }
    } else if (defense.kind !== 'beach' && defense.kind !== 'breakwater' && x > SHORE_X + 0.5) {
      return { y: bedY - 0.08, foam: 0, dry: true };
    }

    const phaseInc = kBase * (x * Math.cos(thetaRad) + z * Math.sin(thetaRad)) - omega * t * 1.45;
    let eta = amp * Math.sin(phaseInc) + 0.16 * amp * Math.sin(2 * phaseInc);

    // Partial reflected wave travelling seaward (-x) from structure face
    const reflectX = defense.kind === 'breakwater' ? BW_X : SHORE_X;
    if (x < reflectX && defense.Kr > 0.18) {
      const distFromFace = reflectX - x;
      const decay = Math.exp(-distFromFace / 11.0);
      const phaseRef = -kBase * (x * Math.cos(thetaRad) - z * Math.sin(thetaRad)) - omega * t * 1.45;
      eta += amp * defense.Kr * 0.55 * decay * Math.sin(phaseRef);
    }

    // Runup swash oscillation near shoreline
    let y = swl + eta;
    let dry = false;
    if (y < bedY + 0.02) {
      y = bedY - 0.04;
      dry = true;
    }

    const crestFoam = clamp((eta / Math.max(0.15, amp) - 0.48) * 2.1, 0, 1);
    const shorelineFoam = clamp(1.0 - Math.max(0, y - bedY) / 0.65, 0, 1) * 0.85;
    const rippleFoam = 0.5 + 0.5 * Math.sin(z * 1.4 + t * 2.4 + x * 0.8);
    const breakBand = isBreaking ? (0.18 + 0.58 * crestFoam * (0.6 + 0.4 * rippleFoam)) : 0.0;
    const foam = dry ? 0 : clamp(Math.max(breakBand, shorelineFoam, crestFoam * 0.35), 0, 0.95);
    return { y, foam, dry };
  }

  _animateWater(t) {
    const pos = this.waterGeo.attributes.position;
    const col = this.waterGeo.attributes.color;
    const cDeep = new THREE.Color(0x0b4f8a);
    const cShallow = new THREE.Color(0x1192e8);
    const cFoam = new THREE.Color(0xf4f9ff);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const s = this._evalWaveSurface(x, z, t);
      pos.setY(i, s.y);

      const shallowMix = clamp((x + 6) / 14, 0, 1);
      tmp.copy(cDeep).lerp(cShallow, shallowMix);
      if (s.foam > 0.02) {
        tmp.lerp(cFoam, s.foam);
      }
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.waterGeo.computeVertexNormals();

    // Update front-glass water side curtain
    const wp = this.waterCurtainGeo.attributes.position;
    const cols = this.waterSegX + 1;
    const frontZ = this.cameraMode === 'section' ? 0 : (FLUME_HALF_Z - 0.1);
    for (let ix = 0; ix < cols; ix++) {
      const x = wp.getX(ix);
      const bedY = this.getSeabedY(x, frontZ);
      const s = this._evalWaveSurface(x, frontZ, t);
      wp.setY(ix, Math.max(bedY, s.y));
      wp.setY(ix + cols, bedY);
    }
    wp.needsUpdate = true;
    this.waterCurtainGeo.computeVertexNormals();
  }

  _animateParticles(dt, t) {
    const { params, defense, sediment } = this.state;

    // 1. Overtopping / splash spray particles
    const q = defense.qLsm || 0;
    const activeSpray = q > 0.05 || defense.structureId === 'muro_recurvo';
    const intensity = clamp(Math.log10(1 + q) / 2.2, 0, 1);
    const spawnX = defense.kind === 'breakwater'
      ? BW_X
      : (defense.structureId === 'enrocamento' ? this._getEnrocamentoGeom().apexX : SHORE_X + 0.4);
    const crestY = params.crestElev;
    const isBullnose = defense.structureId === 'muro_recurvo';

    const sp = this.sprayGeo.attributes.position;
    for (let i = 0; i < this.sprayCount; i++) {
      this.sprayLife[i] -= dt * (0.75 + (i % 5) * 0.1);
      if (this.sprayLife[i] <= 0) {
        if (activeSpray && (i / this.sprayCount) <= Math.max(isBullnose ? 0.35 : 0.0, intensity)) {
          this.sprayLife[i] = 0.65 + Math.random() * 0.65;
          sp.setXYZ(
            i,
            spawnX + (Math.random() - 0.5) * 0.6,
            crestY + 0.1 + Math.random() * 0.35,
            (Math.random() - 0.5) * (FLUME_WID - 1.0)
          );
          const vx = isBullnose ? (-1.8 - Math.random() * 2.2) : (1.6 + intensity * 4.2 + Math.random() * 1.4);
          const vy = 1.8 + intensity * 3.0 + Math.random() * 1.2;
          this.sprayVel[i * 3] = vx;
          this.sprayVel[i * 3 + 1] = vy;
          this.sprayVel[i * 3 + 2] = (Math.random() - 0.5) * 0.6;
        } else {
          sp.setY(i, -999);
          this.sprayLife[i] = 0.3 + Math.random() * 0.5;
        }
      } else if (sp.getY(i) > -100) {
        this.sprayVel[i * 3 + 1] -= 7.8 * dt; // gravity
        const nx = sp.getX(i) + this.sprayVel[i * 3] * dt;
        const ny = sp.getY(i) + this.sprayVel[i * 3 + 1] * dt;
        const nz = sp.getZ(i) + this.sprayVel[i * 3 + 2] * dt;
        if (ny < this.getSeabedY(nx) - 0.1 || nx > FLUME_HALF_X - 0.3 || nx < -FLUME_HALF_X + 0.3) {
          sp.setY(i, -999);
          this.sprayLife[i] = 0;
        } else {
          sp.setXYZ(i, nx, ny, nz);
        }
      }
    }
    sp.needsUpdate = true;

    // 2. Suspended sediment plume (breaking zone + toe scour + CERC drift along z)
    const sedPos = this.sedGeo.attributes.position;
    const susp = sediment ? sediment.suspensionIndex : 0.3;
    const driftSpeed = sediment ? clamp(sediment.driftDirection * Math.log10(1 + sediment.qlM3Day) * 0.55, -2.5, 2.5) : 0;
    const scourX = defense.kind === 'breakwater' ? (BW_X - 2.0) : (SHORE_X - 1.8);

    for (let i = 0; i < this.sedCount; i++) {
      if ((i / this.sedCount) > susp) {
        sedPos.setY(i, -999);
        continue;
      }
      const ph = this.sedPhase[i];
      let sx = sedPos.getX(i);
      let sz = sedPos.getZ(i) + driftSpeed * dt;
      if (sz > FLUME_HALF_Z - 0.4) sz = -FLUME_HALF_Z + 0.4;
      if (sz < -FLUME_HALF_Z + 0.4) sz = FLUME_HALF_Z - 0.4;

      if (sx < -6 || sx > SHORE_X - 0.3 || sedPos.getY(i) < -100) {
        sx = scourX - 3.5 + Math.random() * 5.2;
      }
      const bedY = this.getSeabedY(sx);
      const lift = 0.12 + (0.35 + susp * 0.85) * (0.5 + 0.5 * Math.sin(t * 2.2 + ph));
      const swl = params.swl;
      const sy = Math.min(swl - 0.15, bedY + lift);
      sedPos.setXYZ(i, sx + Math.sin(t * 1.8 + ph) * 0.015, sy, sz);
    }
    sedPos.needsUpdate = true;

    // Animate drift arrows sliding gently along z
    if (this.driftGroup.visible && Math.abs(driftSpeed) > 0.05) {
      for (const arr of this.driftArrows) {
        arr.position.z += driftSpeed * dt * 0.9;
        if (arr.position.z > FLUME_HALF_Z - 0.8) arr.position.z = -FLUME_HALF_Z + 0.8;
        if (arr.position.z < -FLUME_HALF_Z + 0.8) arr.position.z = FLUME_HALF_Z - 0.8;
      }
    }
  }

  _bindResize() {
    this._onResize = () => {
      const w = Math.max(320, this.container.clientWidth || 960);
      const h = Math.max(260, this.container.clientHeight || 560);
      const aspect = w / h;
      this.perspCam.aspect = aspect;
      this.perspCam.updateProjectionMatrix();

      const frustumH = 14.5;
      this.orthoCam.left = (-frustumH * aspect) / 2;
      this.orthoCam.right = (frustumH * aspect) / 2;
      this.orthoCam.top = frustumH / 2;
      this.orthoCam.bottom = -frustumH / 2;
      this.orthoCam.updateProjectionMatrix();

      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);
  }

  start() {
    let lastTs = performance.now();
    const tick = (now) => {
      this._rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (!this.paused && this.state) {
        this.simTime += dt;
        this._animateWater(this.simTime);
        this._animateParticles(dt, this.simTime);
      }

      if (this.controls.enabled) {
        this.controls.update();
      }
      this.renderer.render(this.scene, this.activeCam);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}