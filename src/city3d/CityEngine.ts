import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, GX_PROJECT_TYPES, MAX_BUILDING_LEVEL } from '../game/constants';
import { DEFAULT_PERF_STATS, resolveNumericFpsCap } from '../game/graphics';
import { getConstructionQueue, getUpgradeQueue } from '../game/rules';
import type {
  CityTimeMode,
  CityWeatherMode,
  GameState,
  GraphicsSettings,
  ProjectType,
  RuntimePerfStats,
} from '../game/types';
import { getDiamondAssetBonuses } from '../game/cosmetics';
import {
  buildDiamondLandmarkGroup,
  buildMegaProjectMonumentGroup,
  buildPlotGroup,
  createCityMaterialLibrary,
  DIAMOND_LANDMARK_SLOTS,
  getVisualUpgradeStage,
  type AnimatedCityPart,
  type CityMaterialLibrary,
} from './buildingModels';
import { CITY_PLOTS, CITY_ROADS, MEGA_PROJECT_SLOTS, PLOT_BY_ID, VEHICLE_LANES } from './cityLayout';

export type CameraPresetMode = 'overview' | 'aerial' | 'closeup' | 'harbor';

export interface CityEngineCallbacks {
  onSelectBuilding: (buildingId: string | null) => void;
  onHoverBuilding: (buildingId: string | null, clientX: number, clientY: number) => void;
  onPerfStats: (stats: RuntimePerfStats) => void;
  onWebglLostChange: (lost: boolean) => void;
}

// Pre-allocated scratch math helpers (zero allocations inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _sunsetColor = new THREE.Color(0xf2a372);
const _nightColor = new THREE.Color(0x131936);
const _overcastColor = new THREE.Color(0x7c90ab);
const _rayMouse = new THREE.Vector2();

const BUILDING_BY_ID = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));
const PLOT_INDEX_BY_ID = new Map(CITY_PLOTS.map((p, idx) => [p.id, idx]));

function detectSoftwareWebGL(): { isSoftware: boolean; rendererName: string; webglSupported: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      return { isSoftware: true, rendererName: 'WebGL Unavailable', webglSupported: false };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || 'WebGL Renderer');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { isSoftware, rendererName: gpu, webglSupported: true };
  } catch {
    return { isSoftware: true, rendererName: 'WebGL Unavailable', webglSupported: false };
  }
}

function isClearOfPlotsAndRoads(tx: number, tz: number, margin = 1.6): boolean {
  for (const p of CITY_PLOTS) {
    if (Math.abs(tx - p.x) < p.w * 0.5 + margin && Math.abs(tz - p.z) < p.d * 0.5 + margin) {
      return false;
    }
  }
  for (const r of CITY_ROADS) {
    if (Math.abs(tx - r.x) < r.w * 0.5 + margin && Math.abs(tz - r.z) < r.d * 0.5 + margin) {
      return false;
    }
  }
  return true;
}

function buildCompositeCarGeometry(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(1.3, 0.36, 0.66).toNonIndexed();
  body.translate(0, 0.24, 0);
  const cabin = new THREE.BoxGeometry(0.7, 0.28, 0.56).toNonIndexed();
  cabin.translate(-0.05, 0.54, 0);
  const merged = mergeGeometries([body, cabin], false);
  body.dispose();
  cabin.dispose();
  return merged;
}

interface VehicleActor {
  laneIdx: number;
  pos: number;
  speedMult: number;
}

interface PedestrianActor {
  cx: number;
  cz: number;
  radius: number;
  angle: number;
  speed: number;
}

export class CityEngine {
  private container: HTMLElement;
  private callbacks: CityEngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private lib: CityMaterialLibrary;
  private pmremTex: THREE.Texture | null = null;
  private envRt: THREE.WebGLRenderTarget | null = null;

  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;

  private plotGroups = new Map<string, THREE.Group>();
  private plotSignatures = new Map<string, string>();
  private staticGroup = new THREE.Group();
  private vacantPadMesh!: THREE.InstancedMesh;
  private vacantRimMesh!: THREE.InstancedMesh;
  private diamondLandmarkGroups = new Map<string, THREE.Group>();
  private diamondAssetSig = '';
  private megaProjectGroups = new Map<string, THREE.Group>();
  private megaProjectSig = '';
  private hitMeshes: THREE.Object3D[] = [];
  private animatedParts: AnimatedCityPart[] = [];

  private hoverRing: THREE.Mesh;
  private selectRing: THREE.Mesh;
  private selectedId: string | null = null;
  private hoveredId: string | null = null;

  private carMesh: THREE.InstancedMesh;
  private cars: VehicleActor[] = [];
  private pedMesh: THREE.InstancedMesh;
  private peds: PedestrianActor[] = [];
  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;

  private raycaster = new THREE.Raycaster();
  private isSoftwareGl: boolean;
  private rendererName: string;
  private settings: GraphicsSettings;
  private timeMode: CityTimeMode = 'auto';
  private weatherMode: CityWeatherMode = 'clear';
  private activeTimePhase = 0.25; // Sunny Style No. 11 daylight default
  private paused = false;
  private visible = true;
  private disposed = false;

  // Frame loop & FPS pacing
  private frameId = 0;
  private loopScheduled = false;
  private loopKind: 'raf' | 'timeout' | null = null;
  private lastTickMs = performance.now();
  private lastRenderMs = performance.now();
  private fpsSamples: number[] = [];
  private lastStatsPushMs = 0;
  private adaptiveStepDown = 0;
  private slowFrameStreak = 0;
  private fastFrameStreak = 0;

  // Camera transition target
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;

  // Input state
  private keysPressed = new Set<string>();
  private pointerDownPos = { x: 0, y: 0, t: 0 };
  private lastHoverRaycastMs = 0;
  private resizeObserver: ResizeObserver | null = null;
  private modalObserver: MutationObserver | null = null;

  // Bound listeners for clean removal
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onVisibilityChangeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private onResizeBound: () => void;

  constructor(
    container: HTMLElement,
    initialSettings: GraphicsSettings,
    callbacks: CityEngineCallbacks,
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;

    const probe = detectSoftwareWebGL();
    this.isSoftwareGl = probe.isSoftware;
    this.rendererName = probe.rendererName;
    if (!probe.webglSupported) {
      throw new Error('WEBGL_UNSUPPORTED');
    }

    const width = Math.max(300, container.clientWidth || 800);
    const height = Math.max(220, container.clientHeight || 360);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && initialSettings.antiAliasing !== 'off',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.setAttribute('data-testid', 'city3d-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x6cb8f8);
    this.fog = new THREE.FogExp2(0x6cb8f8, 0.0021);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.8, 650);
    this.camera.position.set(56, 48, 72);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2, -6);
    this.controls.minDistance = 14;
    this.controls.maxDistance = 310;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minPolarAngle = 0.14;
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.075;
    this.controls.panSpeed = 0.95;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.95;
    this.controls.addEventListener('start', () => {
      this.camGoalPos = null;
      this.camGoalTarget = null;
    });

    // Studio IBL environment map (required for clean reflective glass & water)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRt = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.pmremTex = this.envRt.texture;
    this.scene.environment = this.pmremTex;
    pmremGenerator.dispose();

    // Sunny Style No. 11 3-point atmospheric lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xc2e6ff, 0x7bc44c, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.2);
    this.sunLight.position.set(62, 84, 48);
    this.sunLight.shadow.camera.left = -175;
    this.sunLight.shadow.camera.right = 175;
    this.sunLight.shadow.camera.top = 170;
    this.sunLight.shadow.camera.bottom = -170;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xbce4ff, 0.55);
    this.rimLight.position.set(-60, 34, -55);
    this.scene.add(this.rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.lib = createCityMaterialLibrary(maxAniso);

    this.scene.add(this.staticGroup);
    this.buildStaticTerrainAndInfrastructure();
    this.initVacantLotInstances();

    // Hover & Selection corner-ring markers
    const ringGeo = new THREE.RingGeometry(4.8, 5.5, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    this.hoverRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
    );
    this.hoverRing.visible = false;
    this.hoverRing.position.y = 0.26;
    this.scene.add(this.hoverRing);

    const selGeo = new THREE.RingGeometry(5.2, 6.1, 32);
    selGeo.rotateX(-Math.PI * 0.5);
    this.selectRing = new THREE.Mesh(
      selGeo,
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
    );
    this.selectRing.visible = false;
    this.selectRing.position.y = 0.29;
    this.scene.add(this.selectRing);

    // Instanced composite low-poly vehicles (2-part merged sedan geometry)
    const carGeo = buildCompositeCarGeometry();
    const carMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.35 });
    this.carMesh = new THREE.InstancedMesh(carGeo, carMat, 48);
    this.carMesh.frustumCulled = false;
    this.carMesh.castShadow = false;
    const carPalette = [0xe04248, 0xfacc15, 0x2899f0, 0xf8fafc, 0x18b494, 0xf97316];
    for (let i = 0; i < 48; i++) {
      this.cars.push({
        laneIdx: i % VEHICLE_LANES.length,
        pos: ((i * 29) % 130) - 65,
        speedMult: 0.82 + ((i * 7) % 5) * 0.1,
      });
      _color.setHex(carPalette[i % carPalette.length]);
      this.carMesh.setColorAt(i, _color);
    }
    this.scene.add(this.carMesh);

    // Instanced pedestrians around civic plaza & boulevards
    const pedGeo = new THREE.CapsuleGeometry(0.16, 0.36, 4, 6);
    const pedMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7 });
    this.pedMesh = new THREE.InstancedMesh(pedGeo, pedMat, 40);
    this.pedMesh.frustumCulled = false;
    for (let i = 0; i < 40; i++) {
      const zoneIdx = i % 4;
      const cx = zoneIdx === 0 ? 0 : zoneIdx === 1 ? 30 : zoneIdx === 2 ? -16 : 46;
      const cz = zoneIdx === 0 ? 4 : zoneIdx === 1 ? 25 : zoneIdx === 2 ? 12 : 10;
      this.peds.push({
        cx,
        cz,
        radius: 3.5 + (i % 6) * 1.4,
        angle: (i * 0.7) % (Math.PI * 2),
        speed: (i % 2 === 0 ? 1 : -1) * (0.35 + (i % 4) * 0.12),
      });
      _color.setHex(i % 3 === 0 ? 0xfacc15 : i % 3 === 1 ? 0x38bdf8 : 0xf8fafc);
      this.pedMesh.setColorAt(i, _color);
    }
    this.scene.add(this.pedMesh);

    // Weather rain particle cloud
    const rainCount = 420;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 150;
      this.rainPositions[i * 3 + 1] = Math.random() * 48;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 130;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xaad8ff,
      size: 0.45,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    // Raycaster strictly on layer 1 (invisible plot hitboxes only)
    this.raycaster.layers.set(1);

    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerMoveBound = (e) => this.handlePointerMove(e);
    this.onPointerUpBound = (e) => this.handlePointerUp(e);
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => this.keysPressed.clear();
    this.onVisibilityChangeBound = () => {
      if (!document.hidden && this.shouldAnimate()) {
        this.resumeLoop(true);
      }
    };
    this.onContextLostBound = (e) => {
      e.preventDefault();
      this.callbacks.onWebglLostChange(true);
    };
    this.onContextRestoredBound = () => {
      this.callbacks.onWebglLostChange(false);
      this.resumeLoop(true);
    };
    this.onResizeBound = () => this.handleResize();

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDownBound);
    dom.addEventListener('pointermove', this.onPointerMoveBound);
    dom.addEventListener('pointerup', this.onPointerUpBound);
    dom.addEventListener('webglcontextlost', this.onContextLostBound);
    dom.addEventListener('webglcontextrestored', this.onContextRestoredBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);

    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      this.modalObserver = new MutationObserver(() => {
        if (this.shouldAnimate()) {
          this.resumeLoop(true);
        }
      });
      this.modalObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', this.onResizeBound);
    }

    this.applyGraphicsSettings(this.settings);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resumeLoop(true);
  }

  private initVacantLotInstances(): void {
    const padGeo = new THREE.BoxGeometry(1, 0.12, 1);
    this.vacantPadMesh = new THREE.InstancedMesh(padGeo, this.lib.plotPadMat, CITY_PLOTS.length);
    this.vacantPadMesh.receiveShadow = true;

    const rimGeo = new THREE.BoxGeometry(1, 0.08, 1);
    this.vacantRimMesh = new THREE.InstancedMesh(rimGeo, this.lib.plotOutlineMat, CITY_PLOTS.length);

    for (let i = 0; i < CITY_PLOTS.length; i++) {
      const p = CITY_PLOTS[i];
      _v1.set(p.x, 0.06, p.z);
      _quat.identity();
      _scale.set(p.w - 0.8, 1, p.d - 0.8);
      _mat4.compose(_v1, _quat, _scale);
      this.vacantPadMesh.setMatrixAt(i, _mat4);

      _v1.set(p.x, 0.12, p.z);
      _scale.set(p.w - 0.5, 1, p.d - 0.5);
      _mat4.compose(_v1, _quat, _scale);
      this.vacantRimMesh.setMatrixAt(i, _mat4);
    }
    this.vacantPadMesh.instanceMatrix.needsUpdate = true;
    this.vacantRimMesh.instanceMatrix.needsUpdate = true;
    this.vacantPadMesh.computeBoundingSphere();
    this.vacantRimMesh.computeBoundingSphere();
    this.staticGroup.add(this.vacantPadMesh, this.vacantRimMesh);
  }

  private buildStaticTerrainAndInfrastructure(): void {
    // 1. Sunlit Emerald Low-Poly Meadow Ground
    const groundGeo = new THREE.PlaneGeometry(780, 780);
    groundGeo.rotateX(-Math.PI * 0.5);
    const ground = new THREE.Mesh(groundGeo, this.lib.grassMat);
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.staticGroup.add(ground);

    // 2. Crisp Light Concrete Urban District Slab under 227-plot grid (y = 0.01)
    const citySlabGeo = new THREE.PlaneGeometry(348, 212);
    citySlabGeo.rotateX(-Math.PI * 0.5);
    const slabMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ef,
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.lib.materials.push(slabMat);
    const citySlab = new THREE.Mesh(citySlabGeo, slabMat);
    citySlab.position.set(0, 0.01, -58);
    citySlab.receiveShadow = true;
    this.staticGroup.add(citySlab);

    // 3. Vibrant Turquoise Harbor Bay (South z = 47..290)
    const seaGeo = new THREE.PlaneGeometry(780, 260);
    seaGeo.rotateX(-Math.PI * 0.5);
    const sea = new THREE.Mesh(seaGeo, this.lib.waterMat);
    sea.position.set(0, -0.08, 177);
    sea.receiveShadow = true;
    this.staticGroup.add(sea);

    // Crisp Light Harbor Seawall Promenade
    const wall = new THREE.Mesh(new THREE.BoxGeometry(348, 0.9, 2.2), this.lib.sidewalkMat);
    wall.position.set(0, 0.35, 47.2);
    wall.receiveShadow = true;
    this.staticGroup.add(wall);

    // Coastal Suspension Bridge spanning Southern Bay at x = 23
    const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 58), this.lib.tarmacMat);
    bridgeDeck.position.set(23, 2.8, 72);
    bridgeDeck.castShadow = true;
    this.staticGroup.add(bridgeDeck);
    for (const bz of [56, 86]) {
      const pylonL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11, 0.65), this.lib.wallWhite);
      pylonL.position.set(21.1, 5.5, bz);
      const pylonR = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11, 0.65), this.lib.wallWhite);
      pylonR.position.set(24.9, 5.5, bz);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.6, 0.8), this.lib.roofYellow);
      cap.position.set(23, 10.7, bz);
      this.staticGroup.add(pylonL, pylonR, cap);
    }

    // 4. Clean Non-Overlapping Roads + Instanced Intersections + White Zebra Crosswalks
    const ewRoads = CITY_ROADS.filter((r) => r.axis === 'x');
    const nsRoads = CITY_ROADS.filter((r) => r.axis === 'z');

    for (const r of ewRoads) {
      const roadMesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.04, r.d), this.lib.roadMat);
      roadMesh.position.set(r.x, 0.032, r.z);
      roadMesh.receiveShadow = true;
      this.staticGroup.add(roadMesh);
    }
    for (const r of nsRoads) {
      const roadMesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.04, r.d), this.lib.roadMat);
      roadMesh.position.set(r.x, 0.036, r.z);
      roadMesh.rotation.y = Math.PI * 0.5;
      roadMesh.geometry.dispose();
      roadMesh.geometry = new THREE.BoxGeometry(r.d, 0.04, r.w);
      roadMesh.receiveShadow = true;
      this.staticGroup.add(roadMesh);
    }

    // Instanced clean intersection squares (zero Z-fighting, no lane lines crossing boxes)
    const interCount = ewRoads.length * nsRoads.length;
    const interGeo = new THREE.BoxGeometry(1, 0.03, 1);
    const interMesh = new THREE.InstancedMesh(interGeo, this.lib.tarmacMat, interCount);
    interMesh.receiveShadow = true;
    const stripePositions: [number, number, boolean][] = [];
    let interIdx = 0;
    for (const ew of ewRoads) {
      for (const ns of nsRoads) {
        _v1.set(ns.x, 0.045, ew.z);
        _quat.identity();
        _scale.set(ns.w + 0.15, 1, ew.d + 0.15);
        _mat4.compose(_v1, _quat, _scale);
        interMesh.setMatrixAt(interIdx++, _mat4);

        // Add crisp white zebra crosswalk bars on major downtown & boulevard intersections
        if (Math.abs(ns.x) <= 72 && ew.z >= -64 && ew.z <= 34) {
          for (let s = -1; s <= 1; s++) {
            stripePositions.push([ns.x + s * 0.72, ew.z + ew.d * 0.5 + 0.55, false]);
            stripePositions.push([ns.x + s * 0.72, ew.z - ew.d * 0.5 - 0.55, false]);
            stripePositions.push([ns.x + ns.w * 0.5 + 0.55, ew.z + s * 0.72, true]);
            stripePositions.push([ns.x - ns.w * 0.5 - 0.55, ew.z + s * 0.72, true]);
          }
        }
      }
    }
    interMesh.instanceMatrix.needsUpdate = true;
    interMesh.computeBoundingSphere();
    this.staticGroup.add(interMesh);

    if (stripePositions.length > 0) {
      const cwGeo = new THREE.BoxGeometry(0.32, 0.025, 0.85);
      const cwMesh = new THREE.InstancedMesh(cwGeo, this.lib.crosswalkMat, stripePositions.length);
      stripePositions.forEach(([sx, sz, rot], idx) => {
        _v1.set(sx, 0.052, sz);
        _euler.set(0, rot ? Math.PI * 0.5 : 0, 0);
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_v1, _quat, _scale);
        cwMesh.setMatrixAt(idx, _mat4);
      });
      cwMesh.instanceMatrix.needsUpdate = true;
      cwMesh.computeBoundingSphere();
      this.staticGroup.add(cwMesh);
    }

    // 5. Elevated Railway Viaduct along North Corridor (z = -30)
    const viaduct = new THREE.Mesh(new THREE.BoxGeometry(330, 0.42, 1.75), this.lib.roofSlate);
    viaduct.position.set(0, 2.35, -30);
    viaduct.castShadow = true;
    this.staticGroup.add(viaduct);
    for (let px = -160; px <= 160; px += 16) {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2.35, 6), this.lib.wallWhite);
      pier.position.set(px, 1.17, -30);
      this.staticGroup.add(pier);
    }

    // 6. Central National Emerald Park + Sculpted Two-Tier Fountain (x = 30, z = 25)
    const parkGrass = new THREE.Mesh(new THREE.BoxGeometry(12, 0.16, 10), this.lib.grassMat);
    parkGrass.position.set(30, 0.08, 25);
    parkGrass.receiveShadow = true;
    this.staticGroup.add(parkGrass);

    const parkPathX = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.04, 1.4), this.lib.sidewalkMat);
    parkPathX.position.set(30, 0.17, 25);
    const parkPathZ = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 9.6), this.lib.sidewalkMat);
    parkPathZ.position.set(30, 0.17, 25);
    this.staticGroup.add(parkPathX, parkPathZ);

    const fountainRim = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.45, 0.35, 16), this.lib.wallWhite);
    fountainRim.position.set(30, 0.3, 25);
    const fountainWater = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.38, 16), this.lib.waterMat);
    fountainWater.position.set(30, 0.32, 25);
    const fountainPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.1, 10), this.lib.wallWhite);
    fountainPillar.position.set(30, 0.9, 25);
    const fountainBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.35, 0.3, 12), this.lib.wallWhite);
    fountainBowl.position.set(30, 1.35, 25);
    const fountainJet = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.95, 8), this.lib.emissiveGlassMat);
    fountainJet.position.set(30, 1.85, 25);
    this.staticGroup.add(fountainRim, fountainWater, fountainPillar, fountainBowl, fountainJet);

    // 7. Faceted Low-Poly Green Perimeter Hills + Northern Highway Tunnel Portal
    const hillPalette = [0x58b442, 0x72c84a, 0x4ca23c, 0x82d152];
    const hillMeshes: THREE.Mesh[] = [];
    for (let h = 0; h < 22; h++) {
      const a = (h / 21) * Math.PI * 1.34 + Math.PI * 0.83;
      const dist = 228 + (h % 3) * 16;
      const rad = 26 + (h % 4) * 8;
      const height = 18 + (h % 4) * 7.5;
      const hillMat = new THREE.MeshStandardMaterial({
        color: hillPalette[h % hillPalette.length],
        roughness: 0.88,
        metalness: 0,
        flatShading: true,
      });
      this.lib.materials.push(hillMat);
      const mound = new THREE.Mesh(new THREE.ConeGeometry(rad, height, 6), hillMat);
      mound.position.set(Math.cos(a) * dist, height * 0.42, Math.sin(a) * dist * 0.86 - 52);
      mound.rotation.y = (h * 0.55) % Math.PI;
      mound.receiveShadow = true;
      hillMeshes.push(mound);
    }
    this.staticGroup.add(...hillMeshes);

    // Northern Boulevard Mountain Tunnel Portal (at x = 8, z = -146)
    const tunnelHill = new THREE.Mesh(new THREE.ConeGeometry(13, 12, 6), this.lib.mountainMat);
    tunnelHill.position.set(8, 5.0, -150);
    const portalArch = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.8, 3.2), this.lib.concreteBase);
    portalArch.position.set(8, 1.9, -145);
    const portalCavity = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 3.4), this.lib.darkSteel);
    portalCavity.position.set(8, 1.2, -144.8);
    this.staticGroup.add(tunnelHill, portalArch, portalCavity);

    // 8. Two-Species Composite Low-Poly Trees via InstancedMesh (Pine + Rounded Deciduous)
    const pineTrees: [number, number, number][] = [];
    const roundTrees: [number, number, number][] = [];

    // Park trees safely outside fountain
    const parkCoords: [number, number][] = [
      [25.2, 21.4],
      [34.8, 21.4],
      [25.2, 28.6],
      [34.8, 28.6],
      [26.5, 25],
      [33.5, 25],
    ];
    parkCoords.forEach(([tx, tz], idx) => {
      if (idx % 2 === 0) roundTrees.push([tx, tz, 0.92]);
      else pineTrees.push([tx, tz, 0.95]);
    });

    // Perimeter hills & greenbelt boulevard trees (strictly validated clear of plots & roads)
    for (let i = 0; i < 120; i++) {
      let tx = 0;
      let tz = 0;
      if (i < 68) {
        const angle = (i / 67) * Math.PI * 1.42 + Math.PI * 0.79;
        const rad = 186 + (i % 5) * 9.0;
        tx = Math.cos(angle) * rad;
        tz = Math.sin(angle) * rad * 0.84 - 52;
      } else {
        tx = -164 + ((i - 68) % 26) * 13;
        tz = Math.floor((i - 68) / 26) * 32 - 144;
      }
      if (!isClearOfPlotsAndRoads(tx, tz, 1.5)) continue;
      if (tz > 44) continue;
      const sc = 0.85 + (i % 4) * 0.12;
      if (i % 2 === 0) pineTrees.push([tx, tz, sc]);
      else roundTrees.push([tx, tz, sc]);
    }

    const totalTrees = pineTrees.length + roundTrees.length;
    if (totalTrees > 0) {
      const trunkMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.15, 0.22, 1.15, 6),
        this.lib.trunkBrown,
        totalTrees,
      );
      const allTrees = [...pineTrees, ...roundTrees];
      allTrees.forEach(([tx, tz, sc], idx) => {
        _v1.set(tx, 0.56 * sc, tz);
        _quat.identity();
        _scale.set(sc, sc, sc);
        _mat4.compose(_v1, _quat, _scale);
        trunkMesh.setMatrixAt(idx, _mat4);
      });
      trunkMesh.computeBoundingSphere();
      this.staticGroup.add(trunkMesh);
    }

    if (pineTrees.length > 0) {
      const pineMesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(0.92, 2.25, 6),
        this.lib.foliageGreen,
        pineTrees.length,
      );
      pineTrees.forEach(([tx, tz, sc], idx) => {
        _v1.set(tx, 1.85 * sc, tz);
        _quat.identity();
        _scale.set(sc, sc, sc);
        _mat4.compose(_v1, _quat, _scale);
        pineMesh.setMatrixAt(idx, _mat4);
        _color.setHSL(0.32 + (idx % 3) * 0.02, 0.58, 0.42 + (idx % 3) * 0.04);
        pineMesh.setColorAt(idx, _color);
      });
      pineMesh.castShadow = true;
      pineMesh.computeBoundingSphere();
      this.staticGroup.add(pineMesh);
    }

    if (roundTrees.length > 0) {
      const roundMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(0.88, 1),
        this.lib.foliageBright,
        roundTrees.length,
      );
      roundTrees.forEach(([tx, tz, sc], idx) => {
        _v1.set(tx, 1.68 * sc, tz);
        _quat.identity();
        _scale.set(sc, sc * 0.92, sc);
        _mat4.compose(_v1, _quat, _scale);
        roundMesh.setMatrixAt(idx, _mat4);
        _color.setHSL(0.28 + (idx % 4) * 0.015, 0.65, 0.48 + (idx % 3) * 0.05);
        roundMesh.setColorAt(idx, _color);
      });
      roundMesh.castShadow = true;
      roundMesh.computeBoundingSphere();
      this.staticGroup.add(roundMesh);
    }
  }

  public syncState(state: GameState, serverOffsetMs = 0, previewLandmarkId?: string | null): void {
    if (this.disposed) return;

    this.timeMode = state.cityTimeMode || 'auto';
    this.weatherMode = state.cityWeather || 'clear';

    let rebuiltAny = false;
    let vacantDirty = false;
    const now = Date.now() + serverOffsetMs;
    const queuedIds = new Set([
      ...getConstructionQueue(state, now).map((q) => q.buildingId),
      ...getUpgradeQueue(state).map((u) => u.buildingId),
    ]);

    for (const plot of CITY_PLOTS) {
      const count = Math.max(0, Math.floor(state.b?.[plot.id] || 0));
      const level = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(state.gx?.lvl?.[plot.id] || 1)));
      const visualStage = getVisualUpgradeStage(level);
      const underConstruction = queuedIds.has(plot.id);
      const tierBucket = count === 0 ? 0 : count < 4 ? 1 : count < 10 ? 2 : 3;
      const sig = `${tierBucket}:${visualStage}:${level}:${underConstruction ? 1 : 0}`;

      if (this.plotSignatures.get(plot.id) === sig) continue;
      this.plotSignatures.set(plot.id, sig);
      rebuiltAny = true;
      vacantDirty = true;

      const idx = PLOT_INDEX_BY_ID.get(plot.id);
      if (idx !== undefined) {
        _quat.identity();
        if (count === 0) {
          _v1.set(plot.x, 0.06, plot.z);
          _scale.set(plot.w - 0.8, 1, plot.d - 0.8);
          _mat4.compose(_v1, _quat, _scale);
          this.vacantPadMesh.setMatrixAt(idx, _mat4);

          _v1.set(plot.x, 0.12, plot.z);
          _scale.set(plot.w - 0.5, 1, plot.d - 0.5);
          _mat4.compose(_v1, _quat, _scale);
          this.vacantRimMesh.setMatrixAt(idx, _mat4);
        } else {
          _v1.set(plot.x, -5, plot.z);
          _scale.set(0, 0, 0);
          _mat4.compose(_v1, _quat, _scale);
          this.vacantPadMesh.setMatrixAt(idx, _mat4);
          this.vacantRimMesh.setMatrixAt(idx, _mat4);
        }
      }

      const prevGroup = this.plotGroups.get(plot.id);
      if (prevGroup) {
        this.scene.remove(prevGroup);
        this.disposeObjectChildren(prevGroup);
      }

      const def = BUILDING_BY_ID[plot.id] || BUILDINGS[0];
      const nextGroup = buildPlotGroup({
        plot,
        def,
        count,
        level,
        underConstruction,
        lib: this.lib,
        animatedParts: this.animatedParts,
        skipVacantVisual: true,
      });
      this.scene.add(nextGroup);
      this.plotGroups.set(plot.id, nextGroup);
    }

    if (vacantDirty) {
      this.vacantPadMesh.instanceMatrix.needsUpdate = true;
      this.vacantRimMesh.instanceMatrix.needsUpdate = true;
    }

    // Sync owned Diamond Landmarks + active shop preview landmark
    const ownedAssets = getDiamondAssetBonuses(state).ownedAssetIds;
    const desiredAssets =
      previewLandmarkId &&
      DIAMOND_LANDMARK_SLOTS[previewLandmarkId] &&
      !ownedAssets.includes(previewLandmarkId)
        ? [...ownedAssets, previewLandmarkId]
        : ownedAssets;
    const nextAssetSig = desiredAssets.join(',');
    if (nextAssetSig !== this.diamondAssetSig) {
      this.diamondAssetSig = nextAssetSig;
      rebuiltAny = true;
      const desiredSet = new Set(desiredAssets);
      for (const [id, grp] of Array.from(this.diamondLandmarkGroups.entries())) {
        if (!desiredSet.has(id)) {
          this.scene.remove(grp);
          this.disposeObjectChildren(grp, true);
          this.diamondLandmarkGroups.delete(id);
        }
      }
      for (const assetId of desiredAssets) {
        if (this.diamondLandmarkGroups.has(assetId)) continue;
        const grp = buildDiamondLandmarkGroup({
          assetId,
          lib: this.lib,
          animatedParts: this.animatedParts,
        });
        if (grp) {
          this.scene.add(grp);
          this.diamondLandmarkGroups.set(assetId, grp);
        }
      }
    }

    // Sync National Mega Projects
    const activeMegas = (state.megaProjects || []).filter((p) => p && MEGA_PROJECT_SLOTS[p.type as ProjectType]);
    const nextMegaSig = activeMegas
      .map((p) => `${p.type}:${p.stage}:${p.claimed ? 1 : 0}`)
      .sort()
      .join('|');
    if (nextMegaSig !== this.megaProjectSig) {
      this.megaProjectSig = nextMegaSig;
      rebuiltAny = true;
      for (const grp of this.megaProjectGroups.values()) {
        this.scene.remove(grp);
        this.disposeObjectChildren(grp, true);
      }
      this.megaProjectGroups.clear();

      const bestByType = new Map<ProjectType, (typeof activeMegas)[number]>();
      for (const proj of activeMegas) {
        const pt = proj.type as ProjectType;
        const prev = bestByType.get(pt);
        if (!prev || (proj.claimed && !prev.claimed) || (proj.stage ?? 1) > (prev.stage ?? 1)) {
          bestByType.set(pt, proj);
        }
      }
      for (const [pt, proj] of bestByType.entries()) {
        const slot = MEGA_PROJECT_SLOTS[pt];
        const def = GX_PROJECT_TYPES[pt];
        if (!slot || !def) continue;
        const grp = buildMegaProjectMonumentGroup({
          slot,
          proj,
          def,
          lib: this.lib,
          animatedParts: this.animatedParts,
        });
        this.scene.add(grp);
        this.megaProjectGroups.set(pt, grp);
      }
    }

    if (rebuiltAny) {
      const freshHits: THREE.Object3D[] = [];
      for (const grp of this.plotGroups.values()) {
        for (const child of grp.children) {
          if (child.userData?.plotId) freshHits.push(child);
        }
      }
      this.hitMeshes = freshHits;
      this.animatedParts = this.animatedParts.filter((ap) => this.isDescendantOfScene(ap.obj));
    }

    this.updateSelectionVisuals();
    if (this.shouldAnimate()) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private isDescendantOfScene(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur === this.scene) return true;
      cur = cur.parent;
    }
    return false;
  }

  private disposeObjectChildren(group: THREE.Group, disposeOwnedMaterials = false): void {
    const sharedMats = new Set<THREE.Material>(this.lib.materials);
    group.traverse((obj) => {
      const renderable = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine || (obj as THREE.Points).isPoints) {
        renderable.geometry?.dispose();
        if (Array.isArray(renderable.material)) {
          if (disposeOwnedMaterials) {
            for (const mat of renderable.material) {
              if (!sharedMats.has(mat)) mat.dispose();
            }
          }
        } else if (renderable.material && (obj.userData?.plotId || (disposeOwnedMaterials && !sharedMats.has(renderable.material)))) {
          renderable.material.dispose();
        }
      }
    });
  }

  public applyGraphicsSettings(next: GraphicsSettings): void {
    this.settings = { ...next };
    const effectiveScale = this.isSoftwareGl
      ? Math.min(1.0, next.renderScale)
      : Math.max(0.5, next.renderScale * Math.pow(0.86, this.adaptiveStepDown));
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(Math.max(0.5, baseDpr * effectiveScale));

    const allowShadows = !this.isSoftwareGl && next.shadowQuality !== 'off' && this.adaptiveStepDown < 2;
    this.renderer.shadowMap.enabled = allowShadows;
    this.sunLight.castShadow = allowShadows;
    const shadowRes =
      next.shadowQuality === 'high' ? 2048 : next.shadowQuality === 'medium' ? 1024 : 512;
    if (allowShadows && this.sunLight.shadow.mapSize.width !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    const farDist = next.viewDistance === 'near' ? 280 : next.viewDistance === 'medium' ? 440 : 650;
    this.camera.far = farDist;
    this.camera.updateProjectionMatrix();
    this.fog.density = next.viewDistance === 'near' ? 0.0036 : next.viewDistance === 'medium' ? 0.0022 : 0.0014;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.lib.setTextureQuality(next.textureQuality, maxAniso);
    this.lib.setReflections(next.reflections);
    this.hemiLight.intensity = next.ambientOcclusion ? 0.94 : 0.68;
    this.rimLight.intensity = next.ambientOcclusion ? 0.58 : 0.35;

    const densityCount = (d: GraphicsSettings['trafficDensity'], maxCount: number) =>
      d === 'off' ? 0 : d === 'low' ? Math.ceil(maxCount * 0.35) : d === 'medium' ? Math.ceil(maxCount * 0.68) : maxCount;
    const scaleFactor = this.isSoftwareGl ? 0.5 : 1;
    this.carMesh.count = Math.floor(densityCount(next.trafficDensity, 48) * scaleFactor);
    this.pedMesh.count = Math.floor(densityCount(next.pedestrianDensity, 40) * scaleFactor);
  }

  public setSelectedBuilding(buildingId: string | null): void {
    this.selectedId = buildingId;
    this.updateSelectionVisuals();
  }

  private updateSelectionVisuals(): void {
    if (this.selectedId && PLOT_BY_ID[this.selectedId]) {
      const p = PLOT_BY_ID[this.selectedId];
      this.selectRing.position.set(p.x, 0.29, p.z);
      const rScale = Math.max(p.w, p.d) / 11;
      this.selectRing.scale.set(rScale, 1, rScale);
      this.selectRing.visible = true;
    } else {
      this.selectRing.visible = false;
    }
    if (this.hoveredId && PLOT_BY_ID[this.hoveredId] && this.hoveredId !== this.selectedId) {
      const p = PLOT_BY_ID[this.hoveredId];
      this.hoverRing.position.set(p.x, 0.26, p.z);
      const rScale = Math.max(p.w, p.d) / 11;
      this.hoverRing.scale.set(rScale, 1, rScale);
      this.hoverRing.visible = true;
    } else {
      this.hoverRing.visible = false;
    }
  }

  public setCameraPreset(preset: CameraPresetMode): void {
    if (preset === 'overview') {
      this.camGoalPos = new THREE.Vector3(56, 48, 72);
      this.camGoalTarget = new THREE.Vector3(0, 2, -6);
    } else if (preset === 'aerial') {
      this.camGoalPos = new THREE.Vector3(0, 118, 42);
      this.camGoalTarget = new THREE.Vector3(0, 0, -10);
    } else if (preset === 'closeup') {
      this.camGoalPos = new THREE.Vector3(24, 18, 28);
      this.camGoalTarget = new THREE.Vector3(0, 4, 0);
    } else if (preset === 'harbor') {
      this.camGoalPos = new THREE.Vector3(-42, 24, 72);
      this.camGoalTarget = new THREE.Vector3(-18, 2, 34);
    }
  }

  public focusBuilding(buildingId: string): void {
    const plot = PLOT_BY_ID[buildingId];
    if (!plot) return;
    this.setSelectedBuilding(buildingId);
    this.camGoalTarget = new THREE.Vector3(plot.x, 2.5, plot.z);
    this.camGoalPos = new THREE.Vector3(plot.x + 18, 17, plot.z + 24);
  }

  public focusDiamondLandmark(assetId: string): void {
    const slot = DIAMOND_LANDMARK_SLOTS[assetId];
    if (!slot) return;
    this.setSelectedBuilding(null);
    this.camGoalTarget = new THREE.Vector3(slot.x, 4.5, slot.z);
    this.camGoalPos = new THREE.Vector3(slot.x + 13, 14.5, slot.z + 19);
  }

  public zoomBy(deltaScale: number): void {
    _v1.subVectors(this.camera.position, this.controls.target);
    const len = _v1.length();
    const nextLen = THREE.MathUtils.clamp(len * deltaScale, this.controls.minDistance, this.controls.maxDistance);
    _v1.setLength(nextLen);
    this.camera.position.copy(this.controls.target).add(_v1);
  }

  private shouldAnimate(): boolean {
    if (this.disposed || this.paused || !this.visible) return false;
    if (typeof document !== 'undefined') {
      if (document.hidden || document.body.classList.contains('modal-open')) return false;
    }
    return true;
  }

  public setPaused(paused: boolean): void {
    const wasPaused = this.paused;
    this.paused = paused;
    if (wasPaused && !paused && this.shouldAnimate()) {
      this.resumeLoop(true);
    }
  }

  public setVisible(visible: boolean): void {
    const wasVisible = this.visible;
    this.visible = visible;
    if (!visible) {
      this.keysPressed.clear();
      return;
    }
    if (!wasVisible && visible && !this.disposed) {
      this.lastTickMs = performance.now();
      this.handleResize();
      requestAnimationFrame(() => {
        if (this.disposed || !this.visible) return;
        this.handleResize();
        if (this.shouldAnimate()) {
          this.resumeLoop(true);
        }
      });
    }
  }

  private handleResize(): void {
    if (this.disposed || !this.visible) return;
    const rawW = this.container.clientWidth;
    const rawH = this.container.clientHeight;
    if (rawW < 10 || rawH < 10) return;
    const w = Math.max(280, rawW);
    const h = Math.max(200, rawH);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (!this.paused) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private updateRayMouse(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _rayMouse.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    _rayMouse.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private pickPlotAtPointer(e: PointerEvent): string | null {
    if (!this.hitMeshes.length) return null;
    this.updateRayMouse(e);
    this.raycaster.setFromCamera(_rayMouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
    return hits.length > 0 ? String(hits[0].object.userData?.plotId || '') || null : null;
  }

  private handlePointerDown(e: PointerEvent): void {
    this.pointerDownPos = { x: e.clientX, y: e.clientY, t: performance.now() };
  }

  private handlePointerMove(e: PointerEvent): void {
    const now = performance.now();
    if (now - this.lastHoverRaycastMs < 55) return;
    this.lastHoverRaycastMs = now;
    if (e.buttons !== 0) return;

    const plotId = this.pickPlotAtPointer(e);
    if (plotId !== this.hoveredId) {
      this.hoveredId = plotId;
      this.updateSelectionVisuals();
      this.renderer.domElement.style.cursor = plotId ? 'pointer' : 'grab';
    }
    this.callbacks.onHoverBuilding(plotId, e.clientX, e.clientY);
  }

  private handlePointerUp(e: PointerEvent): void {
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    const dt = performance.now() - this.pointerDownPos.t;
    if (Math.hypot(dx, dy) > 6 || dt > 450) return;

    const plotId = this.pickPlotAtPointer(e);
    this.setSelectedBuilding(plotId);
    this.callbacks.onSelectBuilding(plotId);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!this.visible || this.paused) return;
    const code = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      this.keysPressed.add(code);
    } else if (code === 'KeyR') {
      this.setCameraPreset('overview');
    } else if (code === 'Equal' || code === 'NumpadAdd') {
      this.zoomBy(0.85);
    } else if (code === 'Minus' || code === 'NumpadSubtract') {
      this.zoomBy(1.18);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysPressed.delete(e.code);
  }

  private applyKeyboardPan(dt: number): void {
    if (this.keysPressed.size === 0) return;
    const speed = 38 * dt;
    this.camera.getWorldDirection(_v1);
    _v1.y = 0;
    if (_v1.lengthSq() < 1e-4) _v1.set(0, 0, -1);
    _v1.normalize();
    _v2.crossVectors(_v1, this.camera.up).normalize();

    _v3.set(0, 0, 0);
    if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) _v3.addScaledVector(_v1, speed);
    if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) _v3.addScaledVector(_v1, -speed);
    if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) _v3.addScaledVector(_v2, speed);
    if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) _v3.addScaledVector(_v2, -speed);

    if (_v3.lengthSq() > 0) {
      this.camGoalPos = null;
      this.camGoalTarget = null;
      this.camera.position.add(_v3);
      this.controls.target.add(_v3);
      this.controls.target.x = THREE.MathUtils.clamp(this.controls.target.x, -168, 168);
      this.controls.target.z = THREE.MathUtils.clamp(this.controls.target.z, -156, 72);
    }

    if (this.keysPressed.has('KeyQ') || this.keysPressed.has('KeyE')) {
      const yaw = (this.keysPressed.has('KeyQ') ? 1 : -1) * 1.15 * dt;
      _v1.subVectors(this.camera.position, this.controls.target);
      _v1.applyAxisAngle(this.camera.up, yaw);
      this.camera.position.copy(this.controls.target).add(_v1);
    }
  }

  private updateAtmosphere(dt: number): void {
    if (this.timeMode === 'day') {
      this.activeTimePhase = 0.25;
    } else if (this.timeMode === 'sunset') {
      this.activeTimePhase = 0.52;
    } else if (this.timeMode === 'night') {
      this.activeTimePhase = 0.82;
    } else if (this.settings.dayNightCycle) {
      this.activeTimePhase = (this.activeTimePhase + dt * 0.008) % 1;
    } else {
      this.activeTimePhase = 0.25;
    }

    const p = this.activeTimePhase;
    const sunElev = Math.sin(p * Math.PI * 2);
    const dayFactor = THREE.MathUtils.clamp((sunElev + 0.25) / 1.25, 0, 1);
    const sunsetFactor = Math.max(0, 1 - Math.abs(sunElev) * 3.4);
    const nightFactor = THREE.MathUtils.clamp(1 - dayFactor * 1.25, 0, 1);

    const isRain = this.settings.weatherEffects && this.weatherMode === 'rain';
    const isOvercast =
      this.settings.weatherEffects && (this.weatherMode === 'overcast' || isRain);

    _color.setHex(0x6cb8f8);
    if (sunsetFactor > 0.05) {
      _color.lerp(_sunsetColor, sunsetFactor * 0.72);
    }
    if (nightFactor > 0.05) {
      _color.lerp(_nightColor, nightFactor * 0.94);
    }
    if (isOvercast) {
      _color.lerp(_overcastColor, 0.48);
    }

    (this.scene.background as THREE.Color).copy(_color);
    this.fog.color.copy(_color);

    const orbitAngle = p * Math.PI * 2;
    this.sunLight.position.set(Math.cos(orbitAngle) * 78, Math.max(14, sunElev * 86), 46);
    this.sunLight.intensity = isOvercast ? 1.05 + dayFactor * 0.65 : 0.48 + dayFactor * 1.85;
    this.sunLight.color.setHex(sunsetFactor > 0.35 ? 0xffb37a : nightFactor > 0.5 ? 0x9ab8ff : 0xfff5e0);
    this.hemiLight.intensity = (this.settings.ambientOcclusion ? 0.94 : 0.68) * (0.48 + 0.52 * dayFactor);

    this.lib.setNightFactor(nightFactor);

    this.rainPoints.visible = Boolean(isRain && this.settings.particles);
    if (this.rainPoints.visible) {
      const arr = this.rainPositions;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= 34 * dt;
        if (arr[i + 1] < 0) {
          arr[i + 1] = 44 + (i % 7);
        }
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  private updateActors(dt: number, elapsedSec: number): void {
    for (const part of this.animatedParts) {
      if (part.kind === 'rotor') {
        part.obj.rotation.z += dt * part.speed;
      } else if (part.kind === 'radar') {
        part.obj.rotation.y += dt * part.speed;
      } else if (part.kind === 'beacon') {
        const s = 0.85 + 0.35 * Math.sin(elapsedSec * part.speed + part.phase);
        part.obj.scale.set(s, s, s);
      }
    }

    const carCount = this.carMesh.count;
    if (carCount > 0) {
      for (let i = 0; i < carCount; i++) {
        const c = this.cars[i];
        const lane = VEHICLE_LANES[c.laneIdx];
        c.pos += lane.dir * lane.speed * c.speedMult * dt;
        if (c.pos > lane.max) c.pos = lane.min;
        if (c.pos < lane.min) c.pos = lane.max;
        if (lane.axis === 'x') {
          _v1.set(c.pos, 0.06, lane.coord);
          _euler.set(0, lane.dir > 0 ? 0 : Math.PI, 0);
        } else {
          _v1.set(lane.coord, 0.06, c.pos);
          _euler.set(0, lane.dir > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, 0);
        }
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_v1, _quat, _scale);
        this.carMesh.setMatrixAt(i, _mat4);
      }
      this.carMesh.instanceMatrix.needsUpdate = true;
    }

    const pedCount = this.pedMesh.count;
    if (pedCount > 0) {
      for (let i = 0; i < pedCount; i++) {
        const p = this.peds[i];
        p.angle += p.speed * dt;
        _v1.set(p.cx + Math.cos(p.angle) * p.radius, 0.38, p.cz + Math.sin(p.angle) * p.radius);
        _quat.identity();
        _scale.set(1, 1, 1);
        _mat4.compose(_v1, _quat, _scale);
        this.pedMesh.setMatrixAt(i, _mat4);
      }
      this.pedMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 180);
        }
      };
      this.frameId = window.setTimeout(poll, 8);
    } else {
      gl.finish();
      this.frameId = window.setTimeout(cb, 180);
    }
  }

  private resumeLoop(renderImmediate = false): void {
    if (this.disposed) return;
    this.lastTickMs = performance.now();
    if (renderImmediate && this.visible) {
      this.handleResize();
      this.updateAtmosphere(0);
      this.renderer.render(this.scene, this.camera);
    }
    if (this.loopScheduled || !this.shouldAnimate()) return;
    this.startLoop();
  }

  private clearScheduledFrame(): void {
    if (this.loopKind === 'raf') {
      cancelAnimationFrame(this.frameId);
    } else if (this.loopKind === 'timeout') {
      window.clearTimeout(this.frameId);
    }
    this.loopScheduled = false;
    this.loopKind = null;
  }

  private startLoop(): void {
    if (this.disposed || this.loopScheduled) return;

    const tick = () => {
      this.loopScheduled = false;
      this.loopKind = null;
      if (this.disposed) return;

      const scheduleNext = () => {
        if (this.disposed || this.loopScheduled || !this.shouldAnimate()) return;
        this.loopScheduled = true;
        if (this.isSoftwareGl) {
          this.loopKind = 'timeout';
          this.afterDraw(tick);
        } else {
          this.loopKind = 'raf';
          this.frameId = requestAnimationFrame(tick);
        }
      };

      const now = performance.now();
      if (!this.shouldAnimate()) {
        this.lastTickMs = now;
        return;
      }

      const fpsCap = resolveNumericFpsCap(this.settings.fpsTarget, this.isSoftwareGl);
      const minIntervalMs = 1000 / fpsCap;
      if (!this.isSoftwareGl && now - this.lastRenderMs < minIntervalMs - 1.5) {
        this.loopScheduled = true;
        this.loopKind = 'raf';
        this.frameId = requestAnimationFrame(tick);
        return;
      }

      const dt = Math.min(0.08, Math.max(0.001, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;
      this.lastRenderMs = now;

      if (this.camGoalPos && this.camGoalTarget) {
        const lambda = 1 - Math.exp(-6.5 * dt);
        this.camera.position.lerp(this.camGoalPos, lambda);
        this.controls.target.lerp(this.camGoalTarget, lambda);
        if (
          this.camera.position.distanceTo(this.camGoalPos) < 0.2 &&
          this.controls.target.distanceTo(this.camGoalTarget) < 0.2
        ) {
          this.camGoalPos = null;
          this.camGoalTarget = null;
        }
      }

      this.applyKeyboardPan(dt);
      this.controls.update();
      this.updateAtmosphere(dt);
      this.updateActors(dt, now / 1000);

      const renderStart = performance.now();
      this.renderer.render(this.scene, this.camera);
      const frameTimeMs = Math.max(0.5, performance.now() - renderStart);

      const measuredFps = Math.min(144, Math.round(1000 / Math.max(8, frameTimeMs, minIntervalMs)));
      this.fpsSamples.push(measuredFps);
      if (this.fpsSamples.length > 20) this.fpsSamples.shift();

      if (this.settings.adaptiveOptimization && !this.isSoftwareGl) {
        if (frameTimeMs > minIntervalMs * 1.45) {
          this.slowFrameStreak += 1;
          this.fastFrameStreak = 0;
          if (this.slowFrameStreak >= 18 && this.adaptiveStepDown < 2) {
            this.adaptiveStepDown += 1;
            this.slowFrameStreak = 0;
            this.applyGraphicsSettings(this.settings);
          }
        } else if (frameTimeMs < minIntervalMs * 0.6) {
          this.fastFrameStreak += 1;
          this.slowFrameStreak = 0;
          if (this.fastFrameStreak >= 45 && this.adaptiveStepDown > 0) {
            this.adaptiveStepDown -= 1;
            this.fastFrameStreak = 0;
            this.applyGraphicsSettings(this.settings);
          }
        }
      }

      if (now - this.lastStatsPushMs >= 950) {
        this.lastStatsPushMs = now;
        const avgFps = Math.round(
          this.fpsSamples.reduce((a, b) => a + b, 0) / Math.max(1, this.fpsSamples.length),
        );
        this.callbacks.onPerfStats({
          ...DEFAULT_PERF_STATS,
          fps: measuredFps,
          avgFps,
          frameTimeMs: Math.round(frameTimeMs * 10) / 10,
          webglActive: true,
          isSoftwareGl: this.isSoftwareGl,
          rendererName: this.rendererName,
          effectiveScale: this.isSoftwareGl
            ? Math.min(1, this.settings.renderScale)
            : Math.round(this.settings.renderScale * Math.pow(0.86, this.adaptiveStepDown) * 100) / 100,
          pixelRatio: Math.round(this.renderer.getPixelRatio() * 100) / 100,
          activePreset: this.settings.preset,
          adaptiveActive: this.settings.adaptiveOptimization,
          adaptiveStepDown: this.adaptiveStepDown,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
        });
      }

      scheduleNext();
    };

    this.loopScheduled = true;
    if (this.isSoftwareGl) {
      this.loopKind = 'timeout';
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.loopKind = 'raf';
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearScheduledFrame();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDownBound);
    dom.removeEventListener('pointermove', this.onPointerMoveBound);
    dom.removeEventListener('pointerup', this.onPointerUpBound);
    dom.removeEventListener('webglcontextlost', this.onContextLostBound);
    dom.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.modalObserver?.disconnect();
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onResizeBound);

    this.controls.dispose();
    this.disposeObjectChildren(this.staticGroup, true);
    this.scene.remove(this.staticGroup);
    for (const grp of this.plotGroups.values()) {
      this.disposeObjectChildren(grp);
    }
    this.plotGroups.clear();
    for (const grp of this.diamondLandmarkGroups.values()) {
      this.disposeObjectChildren(grp, true);
    }
    this.diamondLandmarkGroups.clear();
    for (const grp of this.megaProjectGroups.values()) {
      this.disposeObjectChildren(grp, true);
    }
    this.megaProjectGroups.clear();

    this.carMesh.geometry.dispose();
    (this.carMesh.material as THREE.Material).dispose();
    this.pedMesh.geometry.dispose();
    (this.pedMesh.material as THREE.Material).dispose();
    this.rainPoints.geometry.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
    this.hoverRing.geometry.dispose();
    (this.hoverRing.material as THREE.Material).dispose();
    this.selectRing.geometry.dispose();
    (this.selectRing.material as THREE.Material).dispose();

    this.lib.dispose();
    this.envRt?.dispose();
    this.pmremTex?.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
