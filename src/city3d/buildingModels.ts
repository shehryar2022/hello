import { MAX_BUILDING_LEVEL } from '../game/buildingLevelConfig.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BuildingDef, LocalMegaProjectSlot, ProjectTypeDef } from '../game/types';
import type { CityPlotDef, MegaProjectSlotDef } from './cityLayout';
import {
  createCityMaterialLibrary,
  type AnimatedCityPart,
  type CityMaterialLibrary,
} from './cityMaterials';

export { createCityMaterialLibrary, type AnimatedCityPart, type CityMaterialLibrary };

export type VisualUpgradeStage = 1 | 2 | 3 | 4 | 5;

/**
 * Deterministic 5-stage visual milestone mapping across building levels 1..20:
 * - Stage 1 (Lv 1): Starter / basic architecture
 * - Stage 2 (Lv 2): Expanded footprint, extra wing, bay, or dispensers
 * - Stage 3 (Lv 3..10): Modern amenities, signage, courtyard trees, secondary structures
 * - Stage 4 (Lv 11..15): Advanced multi-story / industrial expansion & rooftop helipads/arrays
 * - Stage 5 (Lv 16..20): Futuristic flagship tier with skyline crown, solar & beacon systems
 */
export function getVisualUpgradeStage(level: number): VisualUpgradeStage {
  const lv = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(Number(level) || 1)));
  if (lv === 1) return 1;
  if (lv === 2) return 2;
  if (lv <= 10) return 3;
  if (lv <= 15) return 4;
  return 5;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();

/**
 * Collects static low-poly primitives grouped by shared material and merges each bucket
 * via BufferGeometryUtils.mergeGeometries so each complex building renders in ~4-8 draw calls.
 */
class LowPolyCollector {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  addGeo(
    rawGeo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    yCenter: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (geo !== rawGeo) rawGeo.dispose();

    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    if (!geo.getAttribute('uv')) {
      const count = geo.getAttribute('position').count;
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    _pos.set(x, yCenter, z);
    _euler.set(rx, ry, rz);
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _mat4.compose(_pos, _quat, _scale);
    geo.applyMatrix4(_mat4);

    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(geo);
  }

  box(
    w: number,
    h: number,
    d: number,
    x: number,
    yBottom: number,
    z: number,
    mat: THREE.Material,
    ry = 0,
    rx = 0,
    rz = 0,
  ): void {
    this.addGeo(new THREE.BoxGeometry(w, h, d), mat, x, yBottom + h * 0.5, z, rx, ry, rz);
  }

  cyl(
    rt: number,
    rb: number,
    h: number,
    seg: number,
    x: number,
    yBottom: number,
    z: number,
    mat: THREE.Material,
    ry = 0,
    rx = 0,
    rz = 0,
  ): void {
    this.addGeo(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, yBottom + h * 0.5, z, rx, ry, rz);
  }

  cone(
    r: number,
    h: number,
    seg: number,
    x: number,
    yBottom: number,
    z: number,
    mat: THREE.Material,
    ry = 0,
  ): void {
    this.addGeo(new THREE.ConeGeometry(r, h, seg), mat, x, yBottom + h * 0.5, z, 0, ry, 0);
  }

  dome(r: number, x: number, yBase: number, z: number, mat: THREE.Material, sx = 1, sy = 1, sz = 1): void {
    this.addGeo(
      new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
      mat,
      x,
      yBase,
      z,
      0,
      0,
      0,
      sx,
      sy,
      sz,
    );
  }

  sphere(r: number, x: number, yCenter: number, z: number, mat: THREE.Material, sx = 1, sy = 1, sz = 1): void {
    this.addGeo(new THREE.SphereGeometry(r, 10, 8), mat, x, yCenter, z, 0, 0, 0, sx, sy, sz);
  }

  torus(r: number, tube: number, x: number, yCenter: number, z: number, mat: THREE.Material, rx = Math.PI * 0.5): void {
    this.addGeo(new THREE.TorusGeometry(r, tube, 7, 18), mat, x, yCenter, z, rx, 0, 0);
  }

  ico(r: number, x: number, yCenter: number, z: number, mat: THREE.Material, sx = 1, sy = 1, sz = 1): void {
    this.addGeo(new THREE.IcosahedronGeometry(r, 1), mat, x, yCenter, z, 0, 0, 0, sx, sy, sz);
  }

  /** Helper: Stylized low-poly rounded deciduous or pine courtyard tree */
  tree(x: number, yBase: number, z: number, scale: number, lib: CityMaterialLibrary, pine = false): void {
    this.cyl(0.11 * scale, 0.16 * scale, 0.9 * scale, 6, x, yBase, z, lib.trunkBrown);
    if (pine) {
      this.cone(0.75 * scale, 1.55 * scale, 6, x, yBase + 0.72 * scale, z, lib.foliageGreen);
    } else {
      this.ico(0.78 * scale, x, yBase + 1.32 * scale, z, lib.foliageBright, 1.0, 0.95, 1.0);
    }
  }

  /** Helper: Stylized low-poly vehicle (car, truck, or ambulance) */
  vehicle(
    x: number,
    yBase: number,
    z: number,
    bodyMat: THREE.Material,
    lib: CityMaterialLibrary,
    ry = 0,
    isTruck = false,
  ): void {
    const len = isTruck ? 1.85 : 1.25;
    const h = isTruck ? 0.65 : 0.36;
    const w = isTruck ? 0.74 : 0.64;
    this.box(len, h, w, x, yBase + 0.12, z, bodyMat, ry);
    if (!isTruck) {
      this.box(len * 0.56, 0.28, w * 0.86, x, yBase + 0.48, z, lib.glassFacade, ry);
    } else {
      const dx = Math.cos(ry) * 0.52;
      const dz = -Math.sin(ry) * 0.52;
      this.box(0.55, 0.45, w * 0.94, x + dx, yBase + 0.12, z + dz, lib.wallWhite, ry);
    }
  }

  /** Helper: Yellow & navy rooftop helipad circle with "H" */
  helipad(x: number, yBase: number, z: number, radius: number, lib: CityMaterialLibrary): void {
    this.cyl(radius, radius * 1.05, 0.14, 14, x, yBase, z, lib.roofSlate);
    this.torus(radius * 0.8, 0.09, x, yBase + 0.15, z, lib.roofYellow, Math.PI * 0.5);
    const barW = radius * 0.18;
    const barL = radius * 0.92;
    this.box(barW, 0.06, barL, x - radius * 0.3, yBase + 0.14, z, lib.roofYellow);
    this.box(barW, 0.06, barL, x + radius * 0.3, yBase + 0.14, z, lib.roofYellow);
    this.box(radius * 0.6, 0.06, barW, x, yBase + 0.14, z, lib.roofYellow);
  }

  /** Helper: Classic red-and-white striped industrial smokestack */
  stripedStack(x: number, yBase: number, z: number, radius: number, height: number, lib: CityMaterialLibrary): void {
    const segs = 4;
    const sh = height / segs;
    for (let i = 0; i < segs; i++) {
      const rBot = THREE.MathUtils.lerp(radius, radius * 0.68, i / segs);
      const rTop = THREE.MathUtils.lerp(radius, radius * 0.68, (i + 1) / segs);
      const mat = i % 2 === 0 ? lib.wallWhite : lib.roofRed;
      this.cyl(rTop, rBot, sh, 10, x, yBase + i * sh, z, mat);
    }
  }

  buildInto(target: THREE.Group, castShadow = true, receiveShadow = true): void {
    for (const [mat, geos] of this.buckets.entries()) {
      if (geos.length === 0) continue;
      let finalGeo: THREE.BufferGeometry;
      if (geos.length === 1) {
        finalGeo = geos[0];
      } else {
        finalGeo = mergeGeometries(geos, false);
        for (const g of geos) g.dispose();
      }
      const mesh = new THREE.Mesh(finalGeo, mat);
      mesh.castShadow = castShadow && !libMatIgnoreShadow(mat);
      mesh.receiveShadow = receiveShadow;
      target.add(mesh);
    }
    this.buckets.clear();
  }
}

function libMatIgnoreShadow(mat: THREE.Material): boolean {
  return Boolean((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial);
}

// Standalone dynamic meshes (for rotating wind rotors, radar dishes, beacons, construction crane)
function addStandaloneBox(
  group: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  yBottom: number,
  z: number,
  mat: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, yBottom + h * 0.5, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addStandaloneCyl(
  group: THREE.Group,
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  yBottom: number,
  z: number,
  mat: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  mesh.position.set(x, yBottom + h * 0.5, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

export function attachPlotProxy(group: THREE.Group, plot: CityPlotDef, height = 4.5): void {
  const existing = group.children.find((c) => c.userData?.plotId === plot.id);
  if (existing) return;
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(plot.w, height, plot.d),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitBox.position.set(0, height * 0.5, 0);
  hitBox.userData = { plotId: plot.id };
  hitBox.layers.set(1);
  group.add(hitBox);
}

/**
 * Constructs a polished Style No. 11 Futuristic Low-Poly 3D building wrapped in a 2-level THREE.LOD
 * (high detail 0..145 units, clean simplified silhouette 145+ units).
 * Every building preserves its true catalog identity across all 5 visual upgrade stages (Lv 1..20).
 */
export function buildPlotGroup(params: {
  plot: CityPlotDef;
  def: BuildingDef;
  count: number;
  level: number;
  underConstruction: boolean;
  lib: CityMaterialLibrary;
  animatedParts: AnimatedCityPart[];
  skipVacantVisual?: boolean;
}): THREE.Group {
  const { plot, def, count, level, underConstruction, lib, animatedParts, skipVacantVisual } = params;
  const g = new THREE.Group();
  g.position.set(plot.x, 0, plot.z);
  g.name = `plot:${plot.id}`;

  const { w, d, archetype } = plot;
  const rawLvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(level || 1)));
  const stage = getVisualUpgradeStage(rawLvl);
  // Continuous subtle vertical refinement within stages up to the maximum building level
  const lvGrowth = Math.log1p(rawLvl - 1) * 0.42;

  if (count <= 0) {
    if (!skipVacantVisual) {
      const c = new LowPolyCollector();
      c.box(w - 0.8, 0.12, d - 0.8, 0, 0, 0, lib.plotPadMat);
      const fw = w - 1.0;
      const fd = d - 1.0;
      c.box(fw, 0.06, 0.16, 0, 0.1, -fd * 0.5, lib.plotOutlineMat);
      c.box(fw, 0.06, 0.16, 0, 0.1, fd * 0.5, lib.plotOutlineMat);
      c.box(0.16, 0.06, fd, -fw * 0.5, 0.1, 0, lib.plotOutlineMat);
      c.box(0.16, 0.06, fd, fw * 0.5, 0.1, 0, lib.plotOutlineMat);
      c.buildInto(g, false, true);
    }
    attachPlotProxy(g, plot, 2.4);
    return g;
  }

  const accent = lib.getAccentMaterial(def.c);
  const tierScale = 1 + Math.min(0.24, Math.log1p(count) * 0.06) + lvGrowth * 0.14;
  const hi = new LowPolyCollector();
  const lo = new LowPolyCollector();
  const detailGroup = new THREE.Group();
  const lowGroup = new THREE.Group();

  // Grounded crisp concrete plaza & front curb strip on every populated building
  hi.box(w - 0.5, 0.24, d - 0.5, 0, 0, 0, lib.sidewalkMat);
  hi.box(w - 0.7, 0.08, 0.34, 0, 0.24, d * 0.5 - 0.42, accent);
  lo.box(w - 0.6, 0.24, d - 0.6, 0, 0, 0, lib.sidewalkMat);

  let approxHeight = 5;

  switch (archetype) {
    // 1. ROADSIDE SERVICE & FUEL CANOPY HUB (Roadside station / Petrol & EV service progression)
    case 'road_hub': {
      const canopyW = stage >= 2 ? w * 0.68 : w * 0.48;
      const canopyD = stage >= 3 ? d * 0.42 : d * 0.34;
      const canopyZ = stage >= 3 ? d * 0.14 : 0;
      const canopyH = 2.15 + (stage >= 4 ? 0.3 : 0);

      // Asphalt forecourt
      hi.box(w * 0.84, 0.06, d * 0.78, 0, 0.24, 0, lib.tarmacMat);
      // Canopy pillars & sleek roof fascia (blue top, red trim stripe)
      const px = canopyW * 0.36;
      hi.box(0.28, canopyH, 0.28, -px, 0.28, canopyZ, lib.wallWhite);
      hi.box(0.28, canopyH, 0.28, px, 0.28, canopyZ, lib.wallWhite);
      hi.box(canopyW, 0.46, canopyD, 0, 0.28 + canopyH, canopyZ, lib.roofBlue);
      hi.box(canopyW + 0.12, 0.2, canopyD + 0.12, 0, 0.28 + canopyH + 0.38, canopyZ, lib.roofRed);

      // Fuel / EV dispenser islands (Stage 1: 2 pumps -> Stage 2+: 4 pumps -> Stage 4+: 6)
      const numPumps = stage === 1 ? 2 : stage <= 3 ? 4 : 6;
      for (let i = 0; i < numPumps; i++) {
        const col = (i % 3) - (numPumps >= 6 ? 1 : numPumps === 4 ? 0.5 : 0);
        const row = i >= 3 || (numPumps === 4 && i >= 2) ? 0.72 : -0.72;
        const fx = numPumps === 2 ? (i === 0 ? -1.1 : 1.1) : col * (canopyW * 0.28);
        const fz = canopyZ + (numPumps === 2 ? 0 : row);
        hi.box(0.55, 0.14, 0.42, fx, 0.28, fz, lib.concreteBase);
        hi.box(0.38, 0.85, 0.26, fx, 0.42, fz, lib.wallWhite);
        hi.box(0.4, 0.22, 0.28, fx, 1.05, fz, lib.roofRed);
      }

      // Stage 2+: Station pylon sign + parked vehicle
      if (stage >= 2) {
        hi.box(0.32, 3.3, 0.32, -w * 0.34, 0.24, d * 0.28, lib.wallWhite);
        hi.box(1.1, 1.35, 0.26, -w * 0.34, 2.4, d * 0.28, lib.roofBlue);
        hi.box(1.14, 0.42, 0.28, -w * 0.34, 3.3, d * 0.28, lib.roofRed);
        hi.vehicle(-0.9, 0.3, canopyZ + 1.1, lib.roofRed, lib, 0.08);
      }
      // Stage 3+: Modern convenience shop behind canopy + 2nd vehicle
      if (stage >= 3) {
        const shopH = stage >= 4 ? 2.4 : 1.75;
        hi.box(w * 0.56, shopH, d * 0.28, 0, 0.28, -d * 0.24, lib.wallWhite);
        hi.box(w * 0.5, shopH * 0.62, 0.12, 0, 0.45, -d * 0.1, lib.glassFacade);
        hi.box(w * 0.58, 0.28, d * 0.3, 0, 0.28 + shopH, -d * 0.24, lib.roofBlue);
        hi.vehicle(1.3, 0.3, canopyZ + 0.95, lib.roofYellow, lib, -0.06);
      }
      // Stage 4+: Car wash / EV rapid-charge bay
      if (stage >= 4) {
        hi.box(1.9, 1.9, d * 0.3, w * 0.32, 0.28, -d * 0.2, lib.wallCream);
        hi.box(1.95, 0.22, d * 0.32, w * 0.32, 2.18, -d * 0.2, lib.roofTeal);
      }
      // Stage 5: Solar canopy array & corner courtyard greenery
      if (stage >= 5) {
        hi.box(canopyW * 0.85, 0.14, canopyD * 0.75, 0, 0.28 + canopyH + 0.62, canopyZ, lib.solarMat);
        hi.tree(-w * 0.38, 0.24, -d * 0.3, 0.95, lib);
        hi.tree(w * 0.38, 0.24, d * 0.28, 0.95, lib);
      }
      lo.box(canopyW, 2.8, canopyD, 0, 0.28, canopyZ, lib.roofBlue);
      approxHeight = 4.6;
      break;
    }

    // 2. SKYCRAPERS, CORPORATE, FINANCIAL, TRADE, HOTEL
    case 'skyscraper':
    case 'corporate':
    case 'financial':
    case 'trade':
    case 'hotel': {
      const baseHeights: Record<string, number> = {
        financial: 11.2,
        corporate: 10.2,
        skyscraper: 9.8,
        trade: 8.8,
        hotel: 8.4,
      };
      const stageBoost = [0, 2.2, 4.6, 7.2, 10.5][stage - 1];
      const hMain = (baseHeights[archetype] || 9.5) * (1 + lvGrowth * 0.12) + stageBoost;

      // Ground podium lobby + glass entrance awning
      hi.box(w * 0.76, 2.0, d * 0.74, 0, 0.24, 0, lib.wallWhite);
      hi.box(w * 0.56, 1.4, 0.12, 0, 0.4, d * 0.37, lib.glassFacade);
      hi.box(w * 0.38, 0.2, 1.5, 0, 1.7, d * 0.42, lib.emissiveGlassMat);

      // Sleek white-framed sky-cyan curtain wall tower
      const tw = w * 0.54;
      const td = d * 0.52;
      hi.box(tw, hMain, td, 0, 2.24, 0, lib.glassFacade);
      // Four crisp white corner structural piers (Style No. 11 signature)
      for (const sx of [-tw * 0.49, tw * 0.49]) {
        for (const sz of [-td * 0.49, td * 0.49]) {
          hi.box(0.45, hMain + 0.35, 0.45, sx, 2.24, sz, lib.wallWhite);
        }
      }
      // Horizontal floor spandrel bands for crisp architectural rhythm
      const bands = Math.max(2, Math.floor(hMain / 3.2));
      for (let b = 1; b < bands; b++) {
        hi.box(tw + 0.14, 0.22, td + 0.14, 0, 2.24 + b * (hMain / bands), 0, lib.wallWhite);
      }
      // Roof parapet rim
      const topY = 2.24 + hMain;
      hi.box(tw + 0.22, 0.45, td + 0.22, 0, topY, 0, lib.wallWhite);
      hi.box(tw * 0.88, 0.16, td * 0.88, 0, topY + 0.45, 0, lib.roofSlate);

      // Stage 2+: Flanking executive annex + front trees
      if (stage >= 2) {
        hi.box(w * 0.22, hMain * 0.46, d * 0.42, -w * 0.3, 2.24, -0.3, lib.resFacade);
        hi.tree(-w * 0.36, 0.24, d * 0.34, 0.85, lib);
        hi.tree(w * 0.36, 0.24, d * 0.34, 0.85, lib);
      }
      // Stage 3+: Setback mechanical / penthouse tier
      if (stage >= 3) {
        hi.box(tw * 0.66, 1.85, td * 0.66, 0, topY + 0.45, 0, lib.wallWhite);
        hi.box(tw * 0.56, 1.35, td * 0.56, 0, topY + 0.65, 0, lib.glassFacade);
      }
      // Stage 4+: Iconic Style No. 11 Rooftop Yellow/Slate H Helipad + second wing
      if (stage >= 4) {
        const padY = topY + (stage >= 3 ? 2.3 : 0.6);
        hi.helipad(0, padY, 0, Math.min(tw, td) * 0.28, lib);
        hi.box(w * 0.22, hMain * 0.58, d * 0.4, w * 0.3, 2.24, -0.3, lib.glassFacade);
      }
      // Stage 5: Illuminated architectural crown fins + beacon mast
      if (stage >= 5) {
        const crownBase = topY + 2.5;
        hi.box(tw * 0.45, 0.24, td * 0.45, 0, crownBase, 0, accent);
        hi.cyl(0.08, 0.22, 3.2, 8, tw * 0.25, crownBase, -td * 0.25, lib.brightSteel);
        const beacon = addStandaloneCyl(
          detailGroup,
          0.16,
          0.16,
          0.26,
          8,
          tw * 0.25,
          crownBase + 3.2,
          -td * 0.25,
          lib.beaconMat,
        );
        animatedParts.push({ obj: beacon, kind: 'beacon', speed: 2.2, phase: plot.x * 0.3 });
      }
      lo.box(tw, hMain + 2.2, td, 0, 0.24, 0, lib.glassFacade);
      lo.box(tw * 0.6, 1.4, td * 0.6, 0, 2.4 + hMain, 0, lib.wallWhite);
      approxHeight = topY + 4;
      break;
    }

    // 3. HOSPITAL (Crisp white medical complex + 3D red cross + ambulance + Stage 4+ H helipad)
    case 'hospital': {
      const hMain = 2.9 + (stage - 1) * 1.1 + lvGrowth * 0.35;
      // Main clinical wing
      hi.box(w * 0.72, hMain, d * 0.48, 0, 0.24, -0.4, lib.resFacade);
      hi.box(w * 0.75, 0.35, d * 0.52, 0, 0.24 + hMain, -0.4, lib.roofBlue);
      // Blue canopy & 3D white/red cross emblem facing front
      hi.box(w * 0.38, 0.28, 1.5, 0, 1.55, d * 0.22, lib.roofBlue);
      hi.box(0.24, 1.1, 1.35, -0.5, 0.24, d * 0.22, lib.wallWhite);
      hi.box(0.24, 1.1, 1.35, 0.5, 0.24, d * 0.22, lib.wallWhite);
      // Red Cross parapet emblem
      const crossY = 0.24 + hMain + 0.45;
      hi.box(1.9, 1.4, 0.3, 0, crossY - 0.15, d * 0.22, lib.wallWhite);
      hi.box(1.15, 0.38, 0.38, 0, crossY + 0.36, d * 0.23, lib.roofRed);
      hi.box(0.38, 1.15, 0.38, 0, crossY - 0.02, d * 0.23, lib.roofRed);

      if (stage >= 2) {
        // Emergency ambulance bay + parked ambulance
        hi.box(w * 0.28, 1.9, d * 0.32, w * 0.28, 0.24, d * 0.18, lib.wallWhite);
        hi.vehicle(-w * 0.28, 0.24, d * 0.3, lib.wallWhite, lib, 0.05, true);
        hi.box(0.35, 0.2, 0.8, -w * 0.28, 0.85, d * 0.3, lib.roofRed);
      }
      if (stage >= 3) {
        // Outpatient L-wing + courtyard garden trees
        hi.box(w * 0.28, hMain * 0.85, d * 0.42, -w * 0.28, 0.24, d * 0.06, lib.wallWhite);
        hi.box(w * 0.3, 0.28, d * 0.44, -w * 0.28, 0.24 + hMain * 0.85, d * 0.06, lib.roofTeal);
        hi.tree(w * 0.38, 0.24, d * 0.36, 0.85, lib);
      }
      if (stage >= 4) {
        // Rooftop Helipad for air-ambulance + HVAC penthouse
        hi.helipad(-w * 0.14, 0.59 + hMain, -0.4, 1.55, lib);
        hi.box(1.8, 0.9, 1.4, w * 0.2, 0.59 + hMain, -0.4, lib.wallWhite);
      }
      if (stage >= 5) {
        // Glazed atrium skybridge + solar array
        hi.box(w * 0.32, 2.2, d * 0.28, w * 0.26, 0.24 + hMain, -0.4, lib.glassFacade);
        hi.box(2.2, 0.14, 1.4, w * 0.26, 2.44 + hMain, -0.4, lib.solarMat);
      }
      lo.box(w * 0.72, hMain + 1.2, d * 0.5, 0, 0.24, 0, lib.wallWhite);
      lo.box(1.4, 0.6, 0.5, 0, 0.24 + hMain + 1.2, 0, lib.roofRed);
      approxHeight = hMain + 3.2;
      break;
    }

    // 4. POLICE HQ (Blue/white civic fortress, gold star badge crest, patrol cruiser)
    case 'police': {
      const hMain = 2.6 + (stage - 1) * 0.9 + lvGrowth * 0.3;
      hi.box(w * 0.72, hMain, d * 0.6, 0, 0.24, 0, lib.resFacade);
      hi.box(w * 0.76, 0.5, d * 0.64, 0, 0.24 + hMain, 0, lib.roofBlue);
      // Entrance glass atrium + gold police shield crest on roof pediment
      hi.box(w * 0.34, 1.7, 1.1, 0, 0.24, d * 0.28, lib.glassFacade);
      hi.box(1.8, 1.2, 0.3, 0, 0.74 + hMain, d * 0.26, lib.roofBlue);
      hi.ico(0.48, 0, 1.4 + hMain, d * 0.42, lib.goldAccent, 1.0, 1.15, 0.35);

      if (stage >= 2) {
        hi.vehicle(-w * 0.24, 0.24, d * 0.38, lib.roofBlue, lib, 0);
        hi.box(0.45, 0.14, 0.22, -w * 0.24, 0.74, d * 0.38, lib.wallWhite);
      }
      if (stage >= 3) {
        hi.box(w * 0.24, hMain * 0.85, d * 0.48, w * 0.28, 0.24, 0, lib.wallWhite);
        hi.tree(-w * 0.38, 0.24, d * 0.32, 0.85, lib);
        hi.tree(w * 0.38, 0.24, d * 0.32, 0.85, lib);
      }
      if (stage >= 4) {
        hi.helipad(0, 0.74 + hMain, -0.35, 1.45, lib);
      }
      if (stage >= 5) {
        hi.cyl(0.1, 0.24, 2.8, 8, -w * 0.26, 0.74 + hMain, -d * 0.18, lib.brightSteel);
        const beacon = addStandaloneCyl(
          detailGroup,
          0.22,
          0.26,
          0.32,
          8,
          -w * 0.26,
          3.54 + hMain,
          -d * 0.18,
          lib.emissiveGlassMat,
        );
        animatedParts.push({ obj: beacon, kind: 'beacon', speed: 3.2, phase: 0.4 });
      }
      lo.box(w * 0.72, hMain + 0.6, d * 0.6, 0, 0.24, 0, lib.roofBlue);
      approxHeight = hMain + 2.8;
      break;
    }

    // 5. FIRE STATION (Vibrant red engine bays, fire trucks, rooftop garden, red/white lattice tower)
    case 'fire': {
      const hMain = 2.4 + (stage - 1) * 0.75 + lvGrowth * 0.25;
      hi.box(w * 0.72, hMain, d * 0.58, -0.3, 0.24, 0, lib.roofRed);
      hi.box(w * 0.75, 0.32, d * 0.6, -0.3, 0.24 + hMain, 0, lib.wallWhite);
      // 2 -> 3 garage bays
      const bays = stage >= 3 ? 3 : 2;
      for (let b = 0; b < bays; b++) {
        const bx = -0.3 + (b - (bays - 1) * 0.5) * 1.95;
        hi.box(1.45, 1.35, 0.2, bx, 0.24, d * 0.28, lib.darkSteel);
        if (b < 2 || stage >= 3) {
          hi.vehicle(bx, 0.24, d * 0.36, lib.roofRed, lib, Math.PI * 0.5, true);
        }
      }
      if (stage >= 2) {
        // Upper white dorm floor + red hose/comms tower on right
        hi.box(w * 0.66, 1.1, d * 0.52, -0.3, 0.56 + hMain, 0, lib.wallWhite);
        hi.stripedStack(w * 0.36, 0.24, -d * 0.12, 0.42, 4.4 + stage * 0.65, lib);
      }
      if (stage >= 3) {
        // Style No. 11 Lush green rooftop terrace garden!
        hi.box(w * 0.58, 0.16, d * 0.44, -0.3, 1.66 + hMain, 0, lib.grassMat);
        hi.tree(-1.4, 1.82 + hMain, 0, 0.62, lib);
        hi.tree(0.8, 1.82 + hMain, 0, 0.62, lib);
      }
      if (stage >= 4) {
        hi.box(w * 0.24, hMain, d * 0.42, -w * 0.34, 0.24, 0, lib.wallWhite);
      }
      if (stage >= 5) {
        const siren = addStandaloneCyl(
          detailGroup,
          0.24,
          0.28,
          0.38,
          8,
          w * 0.36,
          0.24 + 4.4 + stage * 0.65,
          -d * 0.12,
          lib.beaconMat,
        );
        animatedParts.push({ obj: siren, kind: 'beacon', speed: 3.6, phase: 0.2 });
      }
      lo.box(w * 0.72, hMain + 1.1, d * 0.58, 0, 0.24, 0, lib.roofRed);
      approxHeight = hMain + 4.5;
      break;
    }

    // 6. FACTORIES & MANUFACTURING BELT (Sawtooth halls, loading docks, red/white striped chimneys)
    case 'factory_small':
    case 'factory':
    case 'steel_plant':
    case 'auto_factory':
    case 'electronics_factory':
    case 'heavy_industry':
    case 'robotics_plant':
    case 'food_plant': {
      const baseH = archetype === 'heavy_industry' || archetype === 'steel_plant' ? 3.1 : 2.4;
      const hHall = baseH + (stage - 1) * 0.65 + lvGrowth * 0.28;
      hi.box(w * 0.76, hHall, d * 0.62, -0.35, 0.24, 0, lib.wallWhite);
      // Warm industrial trim band & garage loading doors
      hi.box(w * 0.78, 0.34, d * 0.64, -0.35, 0.24 + hHall * 0.62, 0, accent);
      hi.box(1.5, 1.25, 0.18, -1.6, 0.24, d * 0.31, lib.darkSteel);
      hi.box(1.5, 1.25, 0.18, 0.8, 0.24, d * 0.31, lib.darkSteel);
      // Sawtooth roof bays
      const bays = stage >= 2 ? 3 : 2;
      for (let b = 0; b < bays; b++) {
        const bx = -0.35 + (b - (bays - 1) * 0.5) * (w * 0.23);
        hi.box(w * 0.21, 0.65, d * 0.58, bx, 0.24 + hHall, 0, lib.roofSlate);
      }

      // Red-and-white striped chimneys (1 -> 2 -> 3)
      const stacks = stage === 1 ? 1 : stage <= 3 ? 2 : 3;
      for (let s = 0; s < stacks; s++) {
        hi.stripedStack(
          w * 0.32,
          0.24,
          -d * 0.2 + s * 1.9,
          0.44,
          4.4 + stage * 0.75 + s * 0.35,
          lib,
        );
      }

      if (stage >= 2) {
        // Cylindrical storage silos + truck at loading dock
        hi.cyl(0.85, 0.85, 2.8 + stage * 0.35, 10, -w * 0.34, 0.24, -d * 0.22, lib.brightSteel);
        hi.vehicle(-1.5, 0.24, d * 0.38, lib.roofYellow, lib, 0, true);
      }
      if (stage >= 3) {
        hi.cyl(0.85, 0.85, 2.8 + stage * 0.35, 10, -w * 0.34, 0.24, d * 0.04, lib.brightSteel);
        hi.box(w * 0.3, 0.22, 0.22, -w * 0.22, 2.5, -d * 0.1, lib.roofYellow);
      }
      if (stage >= 4) {
        // Second production annex hall + rooftop solar
        hi.box(w * 0.44, hHall * 0.7, d * 0.34, -0.3, 0.89 + hHall, -d * 0.08, lib.resFacade);
        hi.box(w * 0.38, 0.14, d * 0.28, -0.3, 0.92 + hHall * 1.7, -d * 0.08, lib.solarMat);
      }
      if (stage >= 5) {
        hi.box(w * 0.4, 0.25, d * 0.4, -0.35, 1.0 + hHall, 0.5, lib.emissiveGlassMat);
      }
      if (archetype === 'auto_factory') {
        hi.vehicle(0.9, 0.24, d * 0.4, lib.roofBlue, lib, 0);
        if (stage >= 2) hi.vehicle(2.4, 0.24, d * 0.4, lib.roofRed, lib, 0);
      }
      if (archetype === 'robotics_plant' || archetype === 'electronics_factory') {
        const arm = addStandaloneBox(detailGroup, 0.34, 2.1, 0.34, -w * 0.18, 0.9 + hHall, 0.3, lib.roofYellow);
        animatedParts.push({ obj: arm, kind: 'radar', speed: 1.4, phase: plot.x * 0.2 });
      }
      lo.box(w * 0.76, hHall + 0.8, d * 0.62, -0.3, 0.24, 0, lib.wallWhite);
      lo.cyl(0.45, 0.55, 5 + stage * 0.7, 6, w * 0.32, 0.24, 0, lib.roofRed);
      approxHeight = 5.5 + stage * 0.8;
      break;
    }

    // 7. AIRPORT (Tarmac runway markings + curved arch white/cyan terminal + ATC radar tower + airliner)
    case 'airport': {
      // Dark asphalt runway & apron
      hi.box(w * 0.94, 0.16, d * 0.44, 0, 0.22, -d * 0.2, lib.tarmacMat);
      for (let m = -4; m <= 4; m++) {
        hi.box(1.4, 0.03, 0.22, m * 2.1, 0.38, -d * 0.2, lib.wallWhite);
      }
      // Curved-roof sleek white/cyan passenger terminal
      const termH = 2.0 + stage * 0.45 + lvGrowth * 0.2;
      hi.box(w * 0.52, termH, d * 0.26, -w * 0.12, 0.24, d * 0.24, lib.glassFacade);
      hi.box(w * 0.54, 0.35, d * 0.28, -w * 0.12, 0.24 + termH, d * 0.24, lib.wallWhite);
      hi.box(w * 0.42, 0.25, d * 0.18, -w * 0.12, 0.59 + termH, d * 0.24, lib.roofBlue);

      // Flared Air Traffic Control Tower
      const atcH = 4.6 + stage * 0.95;
      hi.cyl(0.45, 0.72, atcH, 10, w * 0.28, 0.24, d * 0.22, lib.wallWhite);
      hi.cyl(1.15, 0.65, 1.15, 10, w * 0.28, 0.24 + atcH, d * 0.22, lib.glassFacade);
      hi.cyl(1.22, 1.22, 0.22, 10, w * 0.28, 1.39 + atcH, d * 0.22, lib.wallWhite);
      const radar = addStandaloneBox(detailGroup, 1.25, 0.26, 0.18, w * 0.28, 1.61 + atcH, d * 0.22, lib.goldAccent);
      animatedParts.push({ obj: radar, kind: 'radar', speed: 1.6, phase: 0 });

      // Parked white & blue airliner
      hi.cyl(0.32, 0.28, 3.6, 8, -w * 0.2, 0.56, -d * 0.12, lib.wallWhite, 0, 0, Math.PI * 0.5);
      hi.box(0.85, 0.08, 3.5, -w * 0.2, 0.55, -d * 0.12, lib.wallWhite);
      hi.box(0.55, 0.72, 0.12, -w * 0.2 - 1.5, 0.68, -d * 0.12, lib.roofBlue);

      if (stage >= 2) {
        // Boarding jetbridge & airport shuttle
        hi.box(0.5, 0.5, 1.6, -w * 0.12, 1.1, d * 0.04, lib.wallWhite);
      }
      if (stage >= 3) {
        // Second terminal wing & parked second jet
        hi.box(w * 0.22, termH * 0.85, d * 0.2, w * 0.14, 0.24, d * 0.24, lib.wallWhite);
        hi.cyl(0.28, 0.24, 3.0, 8, w * 0.1, 0.52, -d * 0.16, lib.wallWhite, 0, 0, Math.PI * 0.5);
        hi.box(0.7, 0.07, 2.8, w * 0.1, 0.52, -d * 0.16, lib.roofRed);
      }
      if (stage >= 4) {
        // Hangar bay + fuel truck
        hi.dome(1.9, -w * 0.38, 0.24, d * 0.22, lib.brightSteel, 1.1, 0.8, 0.9);
      }
      if (stage >= 5) {
        // Solar roof array on terminal + approach beacon
        hi.box(w * 0.36, 0.12, d * 0.14, -w * 0.12, 0.85 + termH, d * 0.24, lib.solarMat);
      }
      lo.box(w * 0.86, 0.2, d * 0.42, 0, 0.22, -d * 0.2, lib.tarmacMat);
      lo.box(w * 0.52, termH, d * 0.26, -w * 0.1, 0.24, d * 0.24, lib.glassFacade);
      lo.cyl(0.8, 0.6, atcH + 1, 6, w * 0.28, 0.24, d * 0.22, lib.wallWhite);
      approxHeight = atcH + 2.4;
      break;
    }

    // 8. PORT & LOGISTICS (Concrete quay, bright yellow gantry cranes, colorful containers, cargo ship)
    case 'port':
    case 'logistics': {
      hi.box(w * 0.92, 0.42, d * 0.64, 0, 0.12, -d * 0.12, lib.concreteBase);
      const containerMats = [lib.roofRed, lib.roofBlue, lib.roofYellow, lib.roofTeal];
      const stacksPerCol = stage >= 2 ? 2 : 1;
      const numCols = stage >= 3 ? 4 : 3;
      for (let c = 0; c < numCols * 2; c++) {
        const cx = -w * 0.34 + (c % numCols) * (w * 0.19);
        const cz = -d * 0.24 + Math.floor(c / numCols) * 1.65;
        for (let lvIdx = 0; lvIdx < stacksPerCol; lvIdx++) {
          hi.box(1.95, 0.88, 1.05, cx, 0.54 + lvIdx * 0.88, cz, containerMats[(c + lvIdx) % 4]);
        }
      }
      // Signature Style No. 11 Bright Yellow Gantry Cranes (1 -> 2 -> 3)
      const cranes = stage === 1 ? 1 : stage <= 3 ? 2 : 3;
      for (let k = 0; k < cranes; k++) {
        const gx = cranes === 1 ? 0 : (k - (cranes - 1) * 0.5) * (w * 0.34);
        const gh = 4.2 + stage * 0.45;
        hi.box(0.32, gh, 0.32, gx - 0.55, 0.54, d * 0.08, lib.roofYellow);
        hi.box(0.32, gh, 0.32, gx + 0.55, 0.54, d * 0.08, lib.roofYellow);
        hi.box(1.55, 0.38, 4.6, gx, 0.54 + gh, d * 0.18, lib.roofYellow);
      }
      if (archetype === 'port') {
        // Moored red-and-navy container cargo ship along south quay
        const shipW = stage >= 3 ? 8.2 : 6.4;
        hi.box(shipW, 1.05, 2.25, w * 0.1, 0.06, d * 0.42, lib.roofSlate);
        hi.box(shipW + 0.1, 0.35, 2.3, w * 0.1, 0.06, d * 0.42, lib.roofRed);
        hi.box(1.45, 1.55, 1.85, w * 0.1 + shipW * 0.34, 1.12, d * 0.42, lib.wallWhite);
        hi.box(3.6, 0.78, 1.6, w * 0.02, 1.12, d * 0.42, lib.roofYellow);
        if (stage >= 4) {
          hi.box(2.8, 0.75, 1.4, w * 0.02, 1.9, d * 0.42, lib.roofRed);
        }
      } else {
        // Logistics distribution warehouse with docks
        hi.box(w * 0.44, 2.2 + stage * 0.3, d * 0.32, 0, 0.54, -d * 0.22, lib.wallWhite);
        hi.box(w * 0.46, 0.25, d * 0.34, 0, 2.74 + stage * 0.3, -d * 0.22, lib.roofBlue);
      }
      if (stage >= 4) {
        hi.box(w * 0.26, 2.0, d * 0.24, -w * 0.34, 0.54, -d * 0.22, lib.glassFacade);
      }
      lo.box(w * 0.9, 0.5, d * 0.64, 0, 0.12, -d * 0.1, lib.concreteBase);
      lo.box(w * 0.6, 1.8, d * 0.36, 0, 0.54, -d * 0.1, lib.roofBlue);
      lo.box(0.8, 4.6, 3.2, 0, 0.54, d * 0.1, lib.roofYellow);
      approxHeight = 5.4 + stage * 0.5;
      break;
    }

    // 9. SCHOOLS & UNIVERSITIES
    case 'school':
    case 'university': {
      const isUni = archetype === 'university';
      const hMain = (isUni ? 3.1 : 2.3) + (stage - 1) * 0.65 + lvGrowth * 0.25;
      hi.box(w * 0.72, hMain, d * 0.54, 0, 0.24, 0, isUni ? lib.resFacade : lib.warmBrick);
      hi.box(w * 0.76, 0.36, d * 0.58, 0, 0.24 + hMain, 0, lib.roofRed);
      hi.box(w * 0.26, hMain * 0.85, 0.8, 0, 0.24, d * 0.28, lib.wallWhite);

      if (stage >= 2) {
        // Flanking academic wing + courtyard trees
        hi.box(w * 0.24, hMain * 0.85, d * 0.38, -w * 0.3, 0.24, 0.3, lib.wallWhite);
        hi.tree(w * 0.36, 0.24, d * 0.34, 0.85, lib);
      }
      if (isUni || stage >= 3) {
        // Bell / Clock tower
        const twH = hMain + (isUni ? 3.4 : 2.1);
        hi.box(1.65, twH, 1.65, 0, 0.24, -d * 0.12, lib.wallWhite);
        hi.cone(1.15, 1.4, 4, 0, 0.24 + twH, -d * 0.12, isUni ? lib.goldAccent : lib.roofRed, Math.PI * 0.25);
        hi.box(0.85, 0.65, 0.15, 0, 0.24 + twH - 0.9, -d * 0.12 + 0.85, lib.emissiveWarmMat);
      }
      if (stage >= 4) {
        hi.box(w * 0.24, hMain * 0.85, d * 0.38, w * 0.3, 0.24, 0.3, lib.glassFacade);
      }
      if (stage >= 5) {
        hi.dome(1.6, 0, 0.6 + hMain, d * 0.08, lib.goldAccent);
      }
      lo.box(w * 0.72, hMain + 0.5, d * 0.54, 0, 0.24, 0, isUni ? lib.resFacade : lib.warmBrick);
      approxHeight = hMain + 4;
      break;
    }

    // 10. MARKETS, SHOPPING MALLS & CONVENTION CENTERS
    case 'market':
    case 'mall':
    case 'convention': {
      const hMain = (archetype === 'convention' ? 2.8 : 2.2) + (stage - 1) * 0.75 + lvGrowth * 0.25;
      hi.box(w * 0.82, hMain, d * 0.68, 0, 0.24, -0.2, lib.wallWhite);
      hi.box(w * 0.84, 0.42, d * 0.7, 0, 0.24 + hMain * 0.78, -0.2, accent);
      // Curved sky-cyan skylight glass atrium
      hi.box(w * 0.58, 0.95 + stage * 0.2, d * 0.4, 0, 0.24 + hMain, -0.2, lib.glassFacade);

      if (archetype === 'market') {
        const stalls = stage >= 3 ? 5 : 3;
        for (let s = 0; s < stalls; s++) {
          const sx = (s - (stalls - 1) * 0.5) * 1.65;
          hi.box(1.25, 0.95, 1.2, sx, 0.24, d * 0.36, s % 2 === 0 ? lib.roofRed : lib.roofYellow);
        }
      } else if (stage >= 2) {
        hi.vehicle(-w * 0.24, 0.24, d * 0.38, lib.roofBlue, lib, 0);
        hi.vehicle(w * 0.2, 0.24, d * 0.38, lib.roofRed, lib, 0);
      }
      if (stage >= 3) {
        hi.box(w * 0.44, 1.35, d * 0.4, 0, 0.24 + hMain, -0.2, lib.resFacade);
        hi.tree(-w * 0.38, 0.24, d * 0.34, 0.85, lib);
        hi.tree(w * 0.38, 0.24, d * 0.34, 0.85, lib);
      }
      if (stage >= 4) {
        hi.dome(Math.min(w, d) * 0.22, 0, 1.45 + hMain, -0.2, lib.emissiveGlassMat);
      }
      if (stage >= 5) {
        hi.box(w * 0.5, 0.14, d * 0.24, 0, 0.3 + hMain, d * 0.18, lib.solarMat);
      }
      lo.box(w * 0.82, hMain + 0.9, d * 0.68, 0, 0.24, 0, lib.wallWhite);
      lo.box(w * 0.58, 0.8, d * 0.4, 0, 0.24 + hMain, 0, lib.glassFacade);
      approxHeight = hMain + 3.2;
      break;
    }

    // 11. CAPITOL, NATIONAL BANK & MUSEUMS
    case 'capitol':
    case 'bank':
    case 'museum': {
      const hMain = 2.6 + (stage - 1) * 0.6 + lvGrowth * 0.22;
      hi.box(w * 0.84, 0.6, d * 0.72, 0, 0.24, 0, lib.concreteBase);
      hi.box(w * 0.7, hMain, d * 0.54, 0, 0.84, -0.2, lib.wallWhite);
      for (let i = -2; i <= 2; i++) {
        hi.cyl(0.2, 0.23, hMain, 8, i * 1.15, 0.84, d * 0.27, lib.wallWhite);
      }
      const roofY = 0.84 + hMain;
      hi.cyl(1.85, 2.1, 1.15, 14, 0, roofY, -0.2, lib.wallWhite);
      hi.dome(
        1.8,
        0,
        roofY + 1.15,
        -0.2,
        archetype === 'capitol' || archetype === 'museum' ? lib.goldAccent : lib.brightSteel,
      );
      if (stage >= 2) {
        hi.box(w * 0.24, hMain * 0.78, d * 0.44, -w * 0.3, 0.84, 0, lib.wallCream);
        hi.box(w * 0.24, hMain * 0.78, d * 0.44, w * 0.3, 0.84, 0, lib.wallCream);
      }
      if (stage >= 3) {
        hi.tree(-w * 0.38, 0.24, d * 0.36, 0.85, lib);
        hi.tree(w * 0.38, 0.24, d * 0.36, 0.85, lib);
      }
      if (stage >= 4) {
        hi.box(w * 0.46, 1.1, d * 0.36, 0, roofY, -0.2, lib.glassFacade);
      }
      if (stage >= 5) {
        hi.cyl(0.08, 0.16, 2.2, 8, 0, roofY + 2.9, -0.2, lib.goldAccent);
      }
      lo.box(w * 0.72, hMain + 1.4, d * 0.54, 0, 0.24, 0, lib.wallWhite);
      lo.dome(1.8, 0, roofY + 1.0, 0, lib.goldAccent);
      approxHeight = roofY + 4.8;
      break;
    }

    // 12. RESIDENTIAL (Cottages, Villas, Apartments, Residential Towers, Smart Homes)
    case 'house_small':
    case 'luxury_res':
    case 'apartment':
    case 'res_tower':
    case 'smart_res': {
      if (archetype === 'house_small' || archetype === 'luxury_res') {
        const num = stage === 1 ? 2 : stage === 2 ? 3 : 4;
        const coords: [number, number][] =
          num === 2
            ? [
                [-w * 0.22, 0],
                [w * 0.22, 0],
              ]
            : num === 3
              ? [
                  [-w * 0.24, -d * 0.18],
                  [w * 0.24, -d * 0.18],
                  [0, d * 0.22],
                ]
              : [
                  [-w * 0.24, -d * 0.2],
                  [w * 0.24, -d * 0.2],
                  [-w * 0.24, d * 0.2],
                  [w * 0.24, d * 0.2],
                ];
        for (const [ox, oz] of coords) {
          const bw = archetype === 'luxury_res' ? 3.5 : 3.0;
          const bh = (archetype === 'luxury_res' ? 2.1 : 1.5) + stage * 0.32;
          hi.box(bw, bh, 2.7, ox, 0.24, oz, lib.resFacade);
          hi.cone(bw * 0.76, 1.35, 4, ox, 0.24 + bh, oz, archetype === 'luxury_res' ? lib.roofBlue : lib.roofRed, Math.PI * 0.25);
          if (archetype === 'luxury_res' && stage >= 2) {
            hi.box(1.3, 0.1, 1.0, ox, 0.26, oz + 1.75, lib.waterMat);
          }
          if (stage >= 4) {
            hi.box(bw * 0.48, 0.12, 1.0, ox, 0.24 + bh + 0.6, oz, lib.solarMat);
          }
        }
        if (stage >= 3) {
          hi.tree(0, 0.24, 0, 0.9, lib);
          hi.tree(-w * 0.4, 0.24, d * 0.34, 0.8, lib, true);
        }
        lo.box(w * 0.72, 2.4 + stage * 0.3, d * 0.62, 0, 0.24, 0, lib.resFacade);
        approxHeight = 4.2 + stage * 0.35;
      } else {
        const towers = stage >= 3 || count >= 4 ? 2 : 1;
        const baseH = archetype === 'res_tower' ? 6.2 : archetype === 'smart_res' ? 5.6 : 4.2;
        const th = baseH + (stage - 1) * 2.1 + lvGrowth * 0.55;
        for (let t = 0; t < towers; t++) {
          const ox = towers === 2 ? (t === 0 ? -w * 0.22 : w * 0.22) : 0;
          hi.box(w * 0.38, th, d * 0.52, ox, 0.24, 0, lib.resFacade);
          hi.box(w * 0.4, 0.36, d * 0.54, ox, 0.24 + th, 0, lib.wallWhite);
          if (archetype === 'smart_res' || stage >= 4) {
            hi.box(w * 0.32, 0.16, d * 0.38, ox, 0.6 + th, 0, lib.grassMat);
            hi.tree(ox, 0.76 + th, 0, 0.6, lib);
          }
          if (stage >= 5) {
            hi.box(w * 0.26, 0.14, d * 0.22, ox, 0.62 + th, d * 0.15, lib.solarMat);
          }
        }
        if (stage >= 2) {
          hi.tree(-w * 0.38, 0.24, d * 0.34, 0.85, lib);
          hi.tree(w * 0.38, 0.24, d * 0.34, 0.85, lib);
        }
        lo.box(towers === 2 ? w * 0.72 : w * 0.38, th, d * 0.52, 0, 0.24, 0, lib.resFacade);
        approxHeight = th + 2.2;
      }
      break;
    }

    // 13. STADIUM
    case 'stadium': {
      const hBowl = 2.4 + (stage - 1) * 0.55 + lvGrowth * 0.22;
      hi.cyl(w * 0.42, w * 0.45, hBowl, 20, 0, 0.24, 0, lib.wallWhite);
      hi.cyl(w * 0.3, w * 0.3, 0.25, 20, 0, 0.28, 0, lib.foliageGreen);
      hi.torus(w * 0.38, 0.5, 0, 0.24 + hBowl, 0, stage >= 3 ? lib.roofBlue : accent);
      if (stage >= 2) {
        for (const [fx, fz] of [
          [-w * 0.34, -d * 0.3],
          [w * 0.34, -d * 0.3],
          [-w * 0.34, d * 0.3],
          [w * 0.34, d * 0.3],
        ]) {
          hi.cyl(0.14, 0.2, 4.2 + stage * 0.4, 6, fx, 0.24, fz, lib.brightSteel);
          hi.box(0.85, 0.38, 0.28, fx, 4.44 + stage * 0.4, fz, lib.emissiveWarmMat);
        }
      }
      if (stage >= 4) {
        hi.torus(w * 0.33, 0.32, 0, 0.7 + hBowl, 0, lib.glassFacade);
      }
      if (stage >= 5) {
        hi.tree(-w * 0.42, 0.24, d * 0.38, 0.9, lib);
        hi.tree(w * 0.42, 0.24, d * 0.38, 0.9, lib);
      }
      lo.cyl(w * 0.42, w * 0.45, hBowl + 0.5, 12, 0, 0.24, 0, lib.wallWhite);
      approxHeight = hBowl + 4.8;
      break;
    }

    // 14. SOLAR POWER
    case 'solar': {
      hi.box(w * 0.22, 1.5 + stage * 0.2, d * 0.3, -w * 0.32, 0.24, 0, lib.wallWhite);
      const cols = stage >= 2 ? 3 : 2;
      const rows = stage >= 3 ? 3 : 2;
      for (let rx = 0; rx < cols; rx++) {
        for (let rz = 0; rz < rows; rz++) {
          const px = (rx - 0.5) * 2.5 + 0.8;
          const pz = (rz - (rows - 1) * 0.5) * 2.6;
          hi.box(2.1, 0.12, 1.9, px, 1.0, pz, lib.solarMat, 0, 0.38);
          hi.cyl(0.09, 0.11, 0.85, 6, px, 0.24, pz, lib.darkSteel);
        }
      }
      if (stage >= 4) {
        // Concentrated solar receiver tower
        hi.cyl(0.45, 0.75, 4.8 + stage * 0.5, 10, -w * 0.32, 0.24, -d * 0.24, lib.wallWhite);
        hi.cyl(0.55, 0.55, 0.65, 10, -w * 0.32, 5.04 + stage * 0.5, -d * 0.24, lib.emissiveWarmMat);
      }
      lo.box(w * 0.8, 1.3, d * 0.7, 0, 0.24, 0, lib.solarMat);
      approxHeight = stage >= 4 ? 7.5 : 3;
      break;
    }

    // 15. WIND FARMS (Smooth rotating 3-blade turbines)
    case 'wind': {
      const turbines = stage === 1 ? 2 : stage <= 3 ? 3 : 4;
      const hTower = 5.4 + (stage - 1) * 0.85 + lvGrowth * 0.25;
      for (let i = 0; i < turbines; i++) {
        const tx = (i - (turbines - 1) * 0.5) * 2.75;
        const tz = i % 2 === 0 ? -1.35 : 1.35;
        hi.cyl(0.16, 0.32, hTower, 8, tx, 0.24, tz, lib.wallWhite);
        hi.box(0.55, 0.5, 1.0, tx, 0.24 + hTower, tz, lib.wallWhite);

        const hub = new THREE.Group();
        hub.position.set(tx, 0.48 + hTower, tz + 0.55);
        for (let b = 0; b < 3; b++) {
          const bladePivot = new THREE.Group();
          bladePivot.rotation.z = (b * Math.PI * 2) / 3;
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.35 + stage * 0.14, 0.07), lib.wallWhite);
          blade.position.y = (2.35 + stage * 0.14) * 0.5;
          blade.castShadow = true;
          bladePivot.add(blade);
          hub.add(bladePivot);
        }
        detailGroup.add(hub);
        animatedParts.push({ obj: hub, kind: 'rotor', speed: 2.0 + i * 0.22, phase: i * 1.1 });
      }
      if (stage >= 3) {
        hi.box(2.2, 1.35, 1.6, 0, 0.24, 0, lib.concreteBase);
        hi.box(2.3, 0.22, 1.7, 0, 1.59, 0, lib.roofBlue);
      }
      lo.cyl(0.25, 0.35, hTower, 6, 0, 0.24, 0, lib.wallWhite);
      approxHeight = hTower + 3.2;
      break;
    }

    // 16. POWER STATIONS, NUCLEAR, HYDRO, BATTERY
    case 'power_station':
    case 'nuclear':
    case 'hydro':
    case 'battery': {
      if (archetype === 'battery') {
        const banks = stage === 1 ? 2 : stage <= 3 ? 3 : 4;
        for (let b = 0; b < banks; b++) {
          const bx = (b - (banks - 1) * 0.5) * 2.25;
          hi.box(1.7, 2.0 + stage * 0.3, d * 0.62, bx, 0.24, 0, lib.wallWhite);
          hi.box(1.74, 0.25, d * 0.64, bx, 1.6 + stage * 0.2, 0, lib.emissiveGlassMat);
        }
        if (stage >= 2) {
          hi.box(2.0, 1.4, 1.2, 0, 0.24, -d * 0.34, lib.roofSlate);
        }
        if (stage >= 4) {
          hi.box(w * 0.6, 0.14, 1.4, 0, 2.5 + stage * 0.3, 0, lib.solarMat);
        }
        if (stage >= 5) {
          hi.tree(-w * 0.4, 0.24, d * 0.36, 0.8, lib);
          hi.tree(w * 0.4, 0.24, d * 0.36, 0.8, lib);
        }
        lo.box(w * 0.72, 2.4 + stage * 0.3, d * 0.6, 0, 0.24, 0, lib.brightSteel);
        approxHeight = 3.5 + stage * 0.35;
      } else if (archetype === 'hydro') {
        hi.box(w * 0.82, 3.2 + stage * 0.45, d * 0.36, 0, 0.24, -d * 0.16, lib.concreteBase);
        hi.box(w * 0.78, 0.35, d * 0.42, 0, 0.26, d * 0.2, lib.waterMat);
        hi.box(w * 0.38, 1.6, d * 0.24, 0, 3.44 + stage * 0.45, -d * 0.16, lib.roofBlue);
        if (stage >= 2) {
          hi.box(w * 0.22, 1.2, 0.8, -w * 0.28, 0.24, d * 0.04, lib.wallWhite);
          hi.box(w * 0.22, 1.2, 0.8, w * 0.28, 0.24, d * 0.04, lib.wallWhite);
        }
        if (stage >= 3) {
          hi.box(w * 0.7, 0.22, 0.25, 0, 1.4, d * 0.04, lib.wallWhite);
        }
        if (stage >= 4) {
          hi.box(2.2, 1.6, 1.2, w * 0.26, 3.44 + stage * 0.45, -d * 0.16, lib.glassFacade);
        }
        if (stage >= 5) {
          hi.box(w * 0.4, 0.14, 1.1, 0, 5.1 + stage * 0.45, -d * 0.16, lib.solarMat);
        }
        lo.box(w * 0.82, 3.8 + stage * 0.45, d * 0.5, 0, 0.24, 0, lib.concreteBase);
        approxHeight = 5.2 + stage * 0.5;
      } else if (archetype === 'nuclear') {
        hi.cyl(1.85, 2.05, 3.8 + stage * 0.45, 14, -w * 0.18, 0.24, 0, lib.wallWhite);
        hi.dome(1.85, -w * 0.18, 4.04 + stage * 0.45, 0, lib.brightSteel);
        hi.cyl(1.15, 1.6, 4.4 + stage * 0.55, 12, w * 0.22, 0.24, 0, lib.concreteBase);
        hi.cyl(1.2, 1.2, 0.35, 12, w * 0.22, 4.64 + stage * 0.55, 0, lib.emissiveGlassMat);
        if (stage >= 2) {
          hi.box(2.4, 1.8, 2.0, -w * 0.24, 0.24, d * 0.24, lib.glassFacade);
        }
        if (stage >= 3) {
          hi.cyl(0.95, 1.35, 4.2 + stage * 0.5, 12, w * 0.22, 0.24, -d * 0.24, lib.concreteBase);
        }
        if (stage >= 4) {
          hi.torus(1.92, 0.16, -w * 0.18, 3.8 + stage * 0.45, 0, lib.emissiveGlassMat);
        }
        if (stage >= 5) {
          hi.tree(-w * 0.4, 0.24, d * 0.36, 0.85, lib);
          hi.tree(w * 0.4, 0.24, d * 0.36, 0.85, lib);
        }
        lo.cyl(1.9, 2.05, 5.2, 10, -w * 0.18, 0.24, 0, lib.wallWhite);
        lo.cyl(1.2, 1.6, 5.4, 10, w * 0.22, 0.24, 0, lib.concreteBase);
        approxHeight = 6.2 + stage * 0.6;
      } else {
        // Thermal / Grid Power Station (turbine hall + cooling towers + substation stages)
        hi.box(w * 0.44, 3.0 + stage * 0.35, d * 0.52, -w * 0.2, 0.24, 0, lib.wallWhite);
        hi.box(w * 0.46, 0.32, d * 0.54, -w * 0.2, 3.24 + stage * 0.35, 0, accent);
        const coolingCount = stage === 1 ? 1 : stage <= 2 ? 2 : 3;
        for (let t = 0; t < coolingCount; t++) {
          const tz = (t - (coolingCount - 1) * 0.5) * 2.55;
          hi.cyl(1.1, 1.55, 4.6 + stage * 0.55, 12, w * 0.22, 0.24, tz, lib.concreteBase);
          hi.cyl(1.16, 1.12, 0.38, 12, w * 0.22, 4.84 + stage * 0.55, tz, lib.roofRed);
        }
        if (stage >= 2) {
          hi.stripedStack(-w * 0.34, 0.24, -d * 0.22, 0.36, 5.2 + stage * 0.4, lib);
        }
        if (stage >= 4) {
          // High-voltage transformer substation yard
          hi.box(2.2, 1.35, 1.6, -w * 0.2, 3.56 + stage * 0.35, 0, lib.glassFacade);
          hi.box(0.45, 2.2, 0.45, -w * 0.36, 0.24, d * 0.32, lib.roofYellow);
          hi.box(0.45, 2.2, 0.45, -w * 0.04, 0.24, d * 0.32, lib.roofYellow);
          hi.box(w * 0.36, 0.2, 0.2, -w * 0.2, 2.2, d * 0.32, lib.brightSteel);
        }
        if (stage >= 5) {
          hi.box(w * 0.34, 0.14, d * 0.28, -w * 0.2, 4.95 + stage * 0.35, 0, lib.solarMat);
          hi.tree(-w * 0.4, 0.24, d * 0.36, 0.85, lib);
        }
        lo.box(w * 0.44, 3.4, d * 0.52, -w * 0.2, 0.24, 0, lib.wallWhite);
        lo.cyl(1.2, 1.55, 5.2, 10, w * 0.22, 0.24, 0, lib.concreteBase);
        approxHeight = 5.6 + stage * 0.6;
      }
      break;
    }

    // 17. OIL & PETROCHEMICAL REFINERIES / MINES
    case 'refinery': {
      hi.box(w * 0.82, 0.38, d * 0.68, 0, 0.24, 0, lib.tarmacMat);
      const cols = stage >= 3 ? 4 : 3;
      for (let i = 0; i < cols; i++) {
        const cx = (i - (cols - 1) * 0.5) * 1.95 - 0.8;
        const ch = 3.8 + stage * 0.55 + (i % 2) * 0.9;
        hi.cyl(0.55, 0.62, ch, 10, cx, 0.62, -d * 0.14, lib.brightSteel);
        hi.cyl(0.64, 0.64, 0.26, 10, cx, 0.62 + ch * 0.65, -d * 0.14, accent);
      }
      for (const sx of [-w * 0.2, w * 0.16]) {
        hi.sphere(1.28 + stage * 0.08, sx, 1.85, d * 0.2, lib.wallWhite);
      }
      hi.cyl(0.14, 0.22, 6.0 + stage * 0.65, 8, w * 0.34, 0.62, -d * 0.22, lib.darkSteel);
      const flare = addStandaloneCyl(
        detailGroup,
        0.24,
        0.14,
        0.42,
        8,
        w * 0.34,
        6.62 + stage * 0.65,
        -d * 0.22,
        lib.emissiveWarmMat,
      );
      animatedParts.push({ obj: flare, kind: 'beacon', speed: 3.1, phase: plot.x * 0.1 });
      if (stage >= 2) {
        hi.vehicle(-w * 0.32, 0.62, d * 0.24, lib.roofYellow, lib, 0, true);
      }
      if (stage >= 4) {
        hi.box(w * 0.26, 2.0, d * 0.26, w * 0.3, 0.62, d * 0.18, lib.wallWhite);
      }
      if (stage >= 5) {
        hi.box(w * 0.52, 0.22, 0.24, 0, 2.8, -d * 0.14, lib.roofYellow);
      }
      lo.box(w * 0.78, 3.8, d * 0.64, 0, 0.24, 0, lib.brightSteel);
      approxHeight = 7.2 + stage * 0.7;
      break;
    }

    case 'mine': {
      hi.box(w * 0.82, 0.36, d * 0.72, 0, 0.24, 0, lib.tarmacMat);
      hi.box(w * 0.42, 1.75 + stage * 0.35, d * 0.38, -w * 0.18, 0.6, 0, lib.wallWhite);
      hi.box(0.32, 4.8 + stage * 0.5, 0.32, -w * 0.26, 0.6, -0.9, lib.roofYellow);
      hi.box(0.32, 4.8 + stage * 0.5, 0.32, -w * 0.1, 0.6, -0.9, lib.roofYellow);
      hi.box(1.85, 0.38, 1.3, -w * 0.18, 5.3 + stage * 0.5, -0.9, lib.roofRed);
      hi.cyl(1.2, 1.35, 3.1 + stage * 0.4, 10, w * 0.24, 0.6, d * 0.12, lib.concreteBase);
      if (stage >= 2) {
        hi.vehicle(-w * 0.28, 0.6, d * 0.28, lib.roofYellow, lib, 0, true);
      }
      if (stage >= 3) {
        hi.cyl(1.05, 1.15, 2.7 + stage * 0.35, 10, w * 0.24, 0.6, -d * 0.18, lib.brightSteel);
      }
      if (stage >= 4) {
        hi.box(w * 0.4, 0.24, 0.45, 0, 2.2, d * 0.04, lib.roofYellow, 0, 0, -0.18);
      }
      lo.box(w * 0.7, 4.5, d * 0.6, 0, 0.24, 0, lib.concreteBase);
      approxHeight = 6.2 + stage * 0.5;
      break;
    }

    // 18. AGRICULTURE (Farms, Greenhouses, Aquaculture, Biosphere)
    case 'farm':
    case 'greenhouse':
    case 'aquaculture': {
      if (archetype === 'aquaculture') {
        hi.box(w * 0.86, 0.28, d * 0.68, 0, 0.18, 0, lib.concreteBase);
        const ponds = stage >= 3 ? 4 : 2;
        for (let p = 0; p < ponds; p++) {
          const px = (p % 2 === 0 ? -1 : 1) * w * 0.22;
          const pz = ponds === 4 ? (p < 2 ? -d * 0.16 : d * 0.18) : 0.3;
          hi.cyl(1.75, 1.85, 0.65, 14, px, 0.42, pz, lib.waterMat);
        }
        hi.box(w * 0.28, 1.85 + stage * 0.3, d * 0.34, 0, 0.42, -d * 0.18, lib.roofBlue);
        if (stage >= 2) {
          hi.cyl(0.65, 0.72, 2.1, 10, -w * 0.32, 0.42, -d * 0.24, lib.wallWhite);
        }
        if (stage >= 4) {
          hi.box(w * 0.24, 0.14, d * 0.24, 0, 2.3 + stage * 0.3, -d * 0.18, lib.solarMat);
        }
        lo.box(w * 0.84, 1.2, d * 0.66, 0, 0.24, 0, lib.waterMat);
        approxHeight = 3.2 + stage * 0.3;
      } else if (archetype === 'farm') {
        hi.box(w * 0.52, 0.12, d * 0.72, -w * 0.16, 0.24, 0, lib.cropMat);
        hi.box(3.1, 1.8 + stage * 0.28, 2.5, w * 0.24, 0.24, -d * 0.14, lib.roofRed);
        hi.box(3.25, 0.28, 2.65, w * 0.24, 2.04 + stage * 0.28, -d * 0.14, lib.wallWhite);
        const silos = Math.min(3, stage);
        for (let s = 0; s < silos; s++) {
          hi.cyl(0.68, 0.68, 3.2 + stage * 0.35, 10, w * 0.32, 0.24, d * 0.18 - s * 1.45, lib.brightSteel);
        }
        if (stage >= 2) {
          hi.tree(-w * 0.38, 0.24, d * 0.32, 0.85, lib);
          hi.tree(-w * 0.38, 0.24, -d * 0.32, 0.85, lib);
        }
        if (stage >= 4) {
          hi.box(w * 0.36, 1.2, d * 0.34, -w * 0.16, 0.36, -d * 0.15, lib.emissiveGlassMat);
        }
        if (stage >= 5) {
          hi.box(2.2, 0.12, 1.4, w * 0.24, 2.34 + stage * 0.28, -d * 0.14, lib.solarMat);
        }
        lo.box(w * 0.8, 1.8, d * 0.7, 0, 0.24, 0, lib.cropMat);
        approxHeight = 4.2 + stage * 0.4;
      } else {
        const bays = stage >= 3 ? 3 : 2;
        for (let b = 0; b < bays; b++) {
          const gx = (b - (bays - 1) * 0.5) * (w * 0.28);
          hi.box(w * 0.24, 1.65 + stage * 0.28, d * 0.62, gx, 0.24, 0, lib.emissiveGlassMat);
          hi.box(w * 0.26, 0.22, d * 0.64, gx, 1.89 + stage * 0.28, 0, lib.wallWhite);
        }
        if (stage >= 2) {
          hi.tree(-w * 0.38, 0.24, d * 0.34, 0.8, lib);
        }
        if (stage >= 4) {
          hi.cyl(0.75, 0.85, 2.4, 10, -w * 0.36, 0.24, -d * 0.24, lib.brightSteel);
        }
        lo.box(w * 0.74, 2.0 + stage * 0.3, d * 0.62, 0, 0.24, 0, lib.emissiveGlassMat);
        approxHeight = 3.2 + stage * 0.3;
      }
      break;
    }

    case 'biosphere': {
      hi.box(w * 0.8, 0.32, d * 0.7, 0, 0.24, 0, lib.cropMat);
      const rDome = Math.min(w, d) * 0.34;
      hi.dome(rDome, 0, 0.54, 0, lib.emissiveGlassMat, 1.1, 0.9 + stage * 0.08, 1.0);
      hi.tree(-w * 0.28, 0.54, d * 0.26, 0.9, lib);
      if (stage >= 2) {
        hi.tree(w * 0.28, 0.54, d * 0.26, 0.85, lib);
      }
      if (stage >= 3) {
        hi.dome(rDome * 0.58, w * 0.28, 0.54, -d * 0.18, lib.glassFacade, 1, 0.85, 1);
      }
      if (stage >= 4) {
        hi.cyl(0.14, 0.32, 3.6, 8, 0, 0.54 + rDome * 0.9, 0, lib.brightSteel);
      }
      lo.dome(rDome, 0, 0.4, 0, lib.emissiveGlassMat);
      approxHeight = rDome * 1.4 + 2;
      break;
    }

    // 19. WATER PLANT
    case 'water_plant': {
      hi.box(w * 0.34, 2.0 + stage * 0.35, d * 0.54, -w * 0.24, 0.24, 0, lib.wallWhite);
      hi.box(w * 0.36, 0.24, d * 0.56, -w * 0.24, 2.24 + stage * 0.35, 0, lib.roofBlue);
      const basins = stage >= 3 ? 3 : 2;
      for (let i = 0; i < basins; i++) {
        const tz = (i - (basins - 1) * 0.5) * 2.55;
        hi.cyl(1.55, 1.65, 0.95, 14, w * 0.18, 0.24, tz, lib.concreteBase);
        hi.cyl(1.38, 1.38, 0.16, 14, w * 0.18, 1.18, tz, lib.waterMat);
      }
      if (stage >= 2) {
        hi.tree(-w * 0.38, 0.24, d * 0.36, 0.8, lib);
      }
      if (stage >= 4) {
        hi.cyl(0.32, 0.42, 3.4, 8, -w * 0.24, 2.48 + stage * 0.35, 0, lib.brightSteel);
        hi.sphere(1.05, -w * 0.24, 6.1 + stage * 0.35, 0, lib.roofBlue);
      }
      lo.box(w * 0.72, 2.4, d * 0.6, 0, 0.24, 0, lib.concreteBase);
      approxHeight = 4 + stage * 0.5;
      break;
    }

    // 20. TECH, LABS, SEMICON, DATA CENTERS, AI, CYBER, TELECOM
    case 'lab':
    case 'tech_park':
    case 'semicon':
    case 'data_center':
    case 'ai_campus':
    case 'cyber_ops':
    case 'telecom':
    case 'telecom_dish': {
      if (archetype === 'telecom' || archetype === 'telecom_dish') {
        hi.box(w * 0.52, 2.1 + stage * 0.25, d * 0.48, 0, 0.24, 0, lib.wallWhite);
        hi.box(w * 0.54, 0.26, d * 0.5, 0, 2.34 + stage * 0.25, 0, lib.roofBlue);
        const towerH = 6.8 + stage * 1.1 + lvGrowth * 0.35;
        hi.stripedStack(0, 2.6 + stage * 0.25, 0, 0.65, towerH, lib);
        const dish = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.8, 10), lib.emissiveGlassMat);
        dish.position.set(0, 2.6 + towerH * 0.78, 0.55);
        dish.rotation.x = Math.PI * 0.35;
        detailGroup.add(dish);
        animatedParts.push({ obj: dish, kind: 'radar', speed: 0.9, phase: 0.2 });
        if (stage >= 2) {
          hi.tree(-w * 0.34, 0.24, d * 0.32, 0.8, lib);
          hi.tree(w * 0.34, 0.24, d * 0.32, 0.8, lib);
        }
        if (stage >= 4) {
          hi.box(w * 0.22, 1.5, d * 0.24, -w * 0.34, 0.24, -0.3, lib.glassFacade);
        }
        lo.cyl(0.3, 0.7, towerH + 2, 6, 0, 0.24, 0, lib.roofRed);
        approxHeight = towerH + 3.2;
      } else if (archetype === 'data_center') {
        const blocks = stage >= 3 ? 3 : 2;
        for (let b = 0; b < blocks; b++) {
          const ox = (b - (blocks - 1) * 0.5) * (w * 0.29);
          hi.box(w * 0.24, 2.8 + stage * 0.55, d * 0.64, ox, 0.24, 0, lib.wallWhite);
          hi.box(w * 0.26, 0.24, d * 0.66, ox, 1.9 + stage * 0.25, 0, lib.emissiveGlassMat);
        }
        if (stage >= 2) {
          hi.box(w * 0.64, 0.6, d * 0.24, 0, 3.04 + stage * 0.55, 0, lib.roofSlate);
        }
        if (stage >= 4) {
          hi.box(w * 0.54, 0.14, d * 0.42, 0, 3.64 + stage * 0.55, 0, lib.solarMat);
        }
        lo.box(w * 0.72, 3.0 + stage * 0.5, d * 0.64, 0, 0.24, 0, lib.wallWhite);
        approxHeight = 4 + stage * 0.6;
      } else if (archetype === 'ai_campus') {
        hi.box(w * 0.74, 2.2 + stage * 0.45, d * 0.64, 0, 0.24, 0, lib.glassFacade);
        hi.box(w * 0.78, 0.28, d * 0.68, 0, 2.44 + stage * 0.45, 0, lib.wallWhite);
        const core = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.45 + stage * 0.16, 0),
          lib.emissiveGlassMat,
        );
        core.position.set(0, 4.4 + stage * 0.5, 0);
        detailGroup.add(core);
        animatedParts.push({ obj: core, kind: 'radar', speed: 1.05, phase: plot.z * 0.15 });
        if (stage >= 2) {
          hi.tree(-w * 0.38, 0.24, d * 0.34, 0.85, lib);
          hi.tree(w * 0.38, 0.24, d * 0.34, 0.85, lib);
        }
        if (stage >= 4) {
          hi.torus(2.2, 0.16, 0, 4.4 + stage * 0.5, 0, lib.goldAccent);
        }
        lo.box(w * 0.74, 2.8 + stage * 0.45, d * 0.64, 0, 0.24, 0, lib.glassFacade);
        approxHeight = 6.2 + stage * 0.5;
      } else if (archetype === 'cyber_ops') {
        hi.box(w * 0.68, 2.8 + stage * 0.5, d * 0.58, 0, 0.24, 0, lib.roofSlate);
        hi.box(w * 0.72, 0.28, d * 0.62, 0, 2.0 + stage * 0.25, 0, accent);
        const dish = new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.65, 10), lib.emissiveGlassMat);
        dish.position.set(w * 0.16, 3.8 + stage * 0.5, 0);
        dish.rotation.x = Math.PI * 0.3;
        detailGroup.add(dish);
        animatedParts.push({ obj: dish, kind: 'radar', speed: 1.2, phase: 0.4 });
        if (stage >= 2) {
          hi.box(w * 0.24, 2.0 + stage * 0.3, d * 0.36, -w * 0.28, 0.24, d * 0.1, lib.wallWhite);
        }
        if (stage >= 4) {
          hi.helipad(-w * 0.12, 3.04 + stage * 0.5, 0, 1.35, lib);
        }
        lo.box(w * 0.68, 3.2 + stage * 0.5, d * 0.58, 0, 0.24, 0, lib.roofSlate);
        approxHeight = 5.2 + stage * 0.5;
      } else if (archetype === 'semicon') {
        hi.box(w * 0.82, 2.6 + stage * 0.4, d * 0.64, 0, 0.24, 0, lib.wallWhite);
        hi.box(w * 0.84, 0.28, d * 0.66, 0, 1.85, 0, lib.emissiveGlassMat);
        for (const sx of [-w * 0.24, 0, w * 0.24]) {
          hi.cyl(0.65, 0.72, 1.4 + stage * 0.22, 10, sx, 2.84 + stage * 0.4, -d * 0.16, lib.brightSteel);
        }
        if (stage >= 2) {
          hi.tree(-w * 0.38, 0.24, d * 0.34, 0.85, lib);
        }
        if (stage >= 3) {
          hi.box(w * 0.44, 1.15, d * 0.28, 0, 2.84 + stage * 0.4, d * 0.14, lib.glassFacade);
        }
        if (stage >= 5) {
          hi.box(w * 0.4, 0.14, d * 0.22, 0, 3.99 + stage * 0.4, d * 0.14, lib.solarMat);
        }
        lo.box(w * 0.82, 3.0 + stage * 0.4, d * 0.64, 0, 0.24, 0, lib.wallWhite);
        approxHeight = 4.6 + stage * 0.45;
      } else {
        // lab / tech_park
        hi.box(w * 0.72, 2.6 + stage * 0.55, d * 0.6, 0, 0.24, 0, lib.glassFacade);
        hi.box(w * 0.76, 0.28, d * 0.64, 0, 2.84 + stage * 0.55, 0, lib.wallWhite);
        hi.dome(1.9, 0, 3.12 + stage * 0.55, 0, lib.brightSteel);
        if (stage >= 2) {
          hi.tree(-w * 0.38, 0.24, d * 0.34, 0.85, lib);
          hi.tree(w * 0.38, 0.24, d * 0.34, 0.85, lib);
        }
        if (stage >= 3) {
          hi.box(w * 0.24, 2.2 + stage * 0.3, d * 0.42, w * 0.3, 0.24, 0, lib.wallWhite);
        }
        if (stage >= 5) {
          hi.box(w * 0.36, 0.14, d * 0.26, -w * 0.14, 3.12 + stage * 0.55, d * 0.16, lib.solarMat);
        }
        lo.box(w * 0.72, 3.2 + stage * 0.55, d * 0.6, 0, 0.24, 0, lib.glassFacade);
        approxHeight = 5.2 + stage * 0.6;
      }
      break;
    }

    // 21. FUSION, SPACE, SPACEPORT, ARCOLOGY, MONUMENT, BRIDGE, HIGHWAY, RAILWAY, TRANSIT
    case 'fusion': {
      hi.box(w * 0.8, 1.1, d * 0.72, 0, 0.24, 0, lib.wallWhite);
      hi.torus(2.5, 0.78, 0, 2.4 + stage * 0.2, 0, lib.brightSteel);
      hi.torus(2.5, 0.24, 0, 3.1 + stage * 0.2, 0, lib.emissiveGlassMat);
      const pulseCore = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), lib.beaconMat);
      pulseCore.position.set(0, 3.1 + stage * 0.2, 0);
      detailGroup.add(pulseCore);
      animatedParts.push({ obj: pulseCore, kind: 'radar', speed: 1.8, phase: plot.z * 0.2 });
      if (stage >= 3) {
        hi.cyl(0.55, 0.65, 3.2, 10, -w * 0.32, 1.34, -d * 0.22, lib.wallWhite);
        hi.cyl(0.55, 0.65, 3.2, 10, w * 0.32, 1.34, -d * 0.22, lib.wallWhite);
      }
      lo.torus(2.5, 0.8, 0, 2.5, 0, lib.brightSteel);
      approxHeight = 5 + stage * 0.3;
      break;
    }

    case 'space':
    case 'spaceport': {
      hi.box(w * 0.84, 0.36, d * 0.72, 0, 0.2, 0, lib.tarmacMat);
      hi.box(w * 0.38, 2.2 + stage * 0.35, d * 0.46, -w * 0.22, 0.56, 0, lib.glassFacade);
      hi.box(0.65, 9.2 + stage * 0.8, 0.65, w * 0.28, 0.56, -0.7, lib.roofRed);
      hi.cyl(0.62, 0.74, 7.4 + stage * 0.65, 10, w * 0.14, 0.56, 0.35, lib.wallWhite);
      hi.cone(0.66, 1.9, 10, w * 0.14, 7.96 + stage * 0.65, 0.35, lib.goldAccent);
      if (stage >= 3) {
        hi.cyl(0.32, 0.36, 4.6, 8, w * 0.14 - 0.85, 0.56, 0.35, lib.wallWhite);
        hi.cyl(0.32, 0.36, 4.6, 8, w * 0.14 + 0.85, 0.56, 0.35, lib.wallWhite);
      }
      if (stage >= 4) {
        hi.dome(1.5, -w * 0.22, 2.76 + stage * 0.35, 0, lib.emissiveGlassMat);
      }
      lo.box(w * 0.4, 2.6, d * 0.46, -w * 0.2, 0.56, 0, lib.glassFacade);
      lo.cyl(0.7, 0.75, 9.2 + stage * 0.7, 8, w * 0.15, 0.56, 0.2, lib.wallWhite);
      approxHeight = 10.5 + stage * 0.8;
      break;
    }

    case 'arcology': {
      const baseH = 4.8 + (stage - 1) * 1.4 + lvGrowth * 0.4;
      hi.box(w * 0.74, baseH * 0.45, d * 0.66, 0, 0.24, 0, lib.glassFacade);
      hi.box(w * 0.78, 0.28, d * 0.7, 0, 0.24 + baseH * 0.45, 0, lib.grassMat);
      const y2 = 0.52 + baseH * 0.45;
      hi.box(w * 0.54, baseH * 0.44, d * 0.48, 0, y2, 0, lib.glassFacade);
      hi.box(w * 0.58, 0.26, d * 0.52, 0, y2 + baseH * 0.44, 0, lib.grassMat);
      const y3 = y2 + 0.26 + baseH * 0.44;
      hi.box(w * 0.34, baseH * 0.38, d * 0.34, 0, y3, 0, lib.wallWhite);
      hi.cyl(0.1, 0.26, 2.8 + stage * 0.3, 8, 0, y3 + baseH * 0.38, 0, lib.goldAccent);
      if (stage >= 2) {
        hi.tree(-w * 0.3, 0.52 + baseH * 0.45, d * 0.24, 0.6, lib);
        hi.tree(w * 0.3, 0.52 + baseH * 0.45, -d * 0.24, 0.6, lib);
      }
      if (stage >= 4) {
        hi.helipad(0, y3 + baseH * 0.38, 0, 1.25, lib);
      }
      lo.box(w * 0.68, baseH * 1.2, d * 0.6, 0, 0.24, 0, lib.glassFacade);
      approxHeight = y3 + baseH * 0.4 + 3;
      break;
    }

    case 'monument': {
      hi.box(w * 0.62, 1.0, d * 0.62, 0, 0.24, 0, lib.concreteBase);
      const obH = 7.4 + stage * 1.05;
      hi.cyl(0.4, 1.2, obH, 4, 0, 1.24, 0, lib.goldAccent, Math.PI * 0.25);
      const beacon = addStandaloneCyl(detailGroup, 0.24, 0.24, 0.32, 8, 0, 1.24 + obH, 0, lib.beaconMat);
      animatedParts.push({ obj: beacon, kind: 'beacon', speed: 2.0, phase: 0.7 });
      if (stage >= 3) {
        hi.tree(-w * 0.36, 0.24, d * 0.34, 0.85, lib);
        hi.tree(w * 0.36, 0.24, d * 0.34, 0.85, lib);
      }
      lo.cyl(0.4, 1.2, obH, 4, 0, 1.24, 0, lib.goldAccent, Math.PI * 0.25);
      approxHeight = obH + 2;
      break;
    }

    case 'bridge': {
      hi.box(w * 0.92, 0.58, d * 0.44, 0, 2.3 + stage * 0.15, 0, lib.tarmacMat);
      for (const px of [-w * 0.24, w * 0.24]) {
        hi.cyl(0.32, 0.46, 5.6 + stage * 0.5, 8, px, 0.24, 0, lib.wallWhite);
        hi.box(0.58, 0.42, d * 0.48, px, 5.8 + stage * 0.5, 0, accent);
      }
      if (stage >= 3) {
        hi.vehicle(-1.5, 2.88 + stage * 0.15, 0, lib.roofRed, lib, 0);
        hi.vehicle(1.8, 2.88 + stage * 0.15, 0, lib.roofYellow, lib, Math.PI);
      }
      lo.box(w * 0.92, 0.6, d * 0.44, 0, 2.3, 0, lib.tarmacMat);
      approxHeight = 6.5 + stage * 0.5;
      break;
    }

    case 'highway':
    case 'railway':
    case 'transit':
    default: {
      const hDeck = 2.0 + stage * 0.28;
      hi.box(w * 0.84, 0.5, d * 0.42, 0, hDeck, 0, lib.roofSlate);
      for (const px of [-w * 0.3, 0, w * 0.3]) {
        hi.cyl(0.32, 0.42, hDeck, 8, px, 0.24, 0, lib.wallWhite);
      }
      hi.box(w * 0.54, 1.5 + stage * 0.28, d * 0.3, 0, hDeck + 0.5, 0, lib.glassFacade);
      hi.box(w * 0.58, 0.25, d * 0.34, 0, hDeck + 2.0 + stage * 0.28, 0, accent);
      if (stage >= 2) {
        hi.vehicle(-1.4, 0.24, d * 0.34, lib.roofYellow, lib, 0, true);
        hi.vehicle(1.4, 0.24, d * 0.34, lib.roofBlue, lib, 0);
      }
      if (stage >= 4) {
        hi.box(w * 0.46, 0.14, d * 0.26, 0, hDeck + 2.25 + stage * 0.28, 0, lib.solarMat);
        hi.tree(-w * 0.38, 0.24, d * 0.34, 0.8, lib);
      }
      lo.box(w * 0.82, hDeck + 2.0, d * 0.42, 0, 0.24, 0, lib.wallWhite);
      approxHeight = hDeck + 2.8;
      break;
    }
  }

  hi.buildInto(detailGroup, true, true);
  lo.buildInto(lowGroup, false, true);

  // Construction scaffolding tower crane (only shown while actively constructing/upgrading)
  if (underConstruction) {
    addStandaloneBox(detailGroup, 0.36, Math.max(7.2, approxHeight + 1.5), 0.36, w * 0.38, 0.24, -d * 0.34, lib.roofYellow);
    const jib = addStandaloneBox(
      detailGroup,
      5.0,
      0.32,
      0.32,
      w * 0.22,
      Math.max(7.4, approxHeight + 1.7),
      -d * 0.34,
      lib.roofYellow,
    );
    animatedParts.push({ obj: jib, kind: 'radar', speed: 0.7, phase: 0 });
  }

  const lod = new THREE.LOD();
  lod.addLevel(detailGroup, 0);
  lod.addLevel(lowGroup, 145);
  g.add(lod);

  attachPlotProxy(g, plot, Math.max(4.5, approxHeight));
  return g;
}

export const DIAMOND_LANDMARK_SLOTS: Record<string, { x: number; z: number; primary: number; accent: number }> = {
  asset_aurora_obelisk: { x: 6, z: 39, primary: 0x37e6a0, accent: 0x38bdf8 },
  asset_royal_fleet: { x: 23, z: 40, primary: 0xffc93c, accent: 0xfb7185 },
  asset_diamond_spire: { x: 38, z: 39, primary: 0x7ee8ff, accent: 0x9b6dff },
  asset_crystal_vault: { x: 54, z: 39, primary: 0xc084fc, accent: 0x7ee8ff },
  asset_solar_monolith: { x: -56, z: 39, primary: 0xfb923c, accent: 0xfde047 },
  asset_quantum_spire: { x: -38, z: 39, primary: 0x22d3ee, accent: 0xa855f7 },
  asset_imperial_pavilion: { x: -20, z: 40, primary: 0xfbbf24, accent: 0x34d399 },
  asset_celestial_observatory: { x: -72, z: 39, primary: 0x818cf8, accent: 0x7ee8ff },
  asset_sovereign_colossus: { x: 70, z: 39, primary: 0xfde047, accent: 0xf472b6 },
};

/**
 * Multi-part PBR architectural landmark rendered on the capital waterfront esplanade
 * whenever a player owns one of the Exclusive Diamond Assets (or inside the Shop 3D studio).
 */
export function buildDiamondLandmarkGroup(params: {
  assetId: string;
  lib: CityMaterialLibrary;
  animatedParts: AnimatedCityPart[];
}): THREE.Group | null {
  const { assetId, lib, animatedParts } = params;
  const slot = DIAMOND_LANDMARK_SLOTS[assetId];
  if (!slot) return null;

  const g = new THREE.Group();
  g.position.set(slot.x, 0, slot.z);
  g.name = `diamond-asset:${assetId}`;

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: slot.primary,
    emissive: new THREE.Color(slot.primary),
    emissiveIntensity: 0.42,
    roughness: 0.1,
    metalness: 0.3,
    clearcoat: 1,
    envMapIntensity: 1.4,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: slot.accent,
    emissive: new THREE.Color(slot.accent),
    emissiveIntensity: 0.25,
    roughness: 0.25,
    metalness: 0.78,
  });

  addStandaloneBox(g, 8.6, 0.45, 7.4, 0, 0, 0, lib.concreteBase);
  addStandaloneBox(g, 6.8, 0.35, 5.8, 0, 0.45, 0, trimMat);

  if (assetId === 'asset_aurora_obelisk') {
    addStandaloneBox(g, 2.4, 1.4, 2.4, 0, 0.8, 0, lib.wallWhite);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.15, 11.5, 4), crystalMat);
    shaft.rotation.y = Math.PI * 0.25;
    shaft.position.set(0, 7.95, 0);
    shaft.castShadow = true;
    g.add(shaft);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.14, 8, 24), trimMat);
    halo.position.set(0, 11.6, 0);
    halo.rotation.x = Math.PI * 0.35;
    g.add(halo);
    animatedParts.push({ obj: halo, kind: 'radar', speed: 1.15, phase: 0.2 });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), crystalMat);
    gem.position.set(0, 14.8, 0);
    g.add(gem);
    animatedParts.push({ obj: gem, kind: 'radar', speed: -1.4, phase: 0.5 });
  } else if (assetId === 'asset_royal_fleet') {
    addStandaloneBox(g, 1.35, 7.8, 1.8, -2.55, 0.8, 0, lib.wallWhite);
    addStandaloneBox(g, 1.35, 7.8, 1.8, 2.55, 0.8, 0, lib.wallWhite);
    addStandaloneBox(g, 7.4, 1.3, 2.1, 0, 8.6, 0, trimMat);
    addStandaloneBox(g, 5.8, 0.7, 1.5, 0, 9.9, 0, lib.goldAccent);
    const crest = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), crystalMat);
    crest.position.set(0, 11.9, 0);
    g.add(crest);
    animatedParts.push({ obj: crest, kind: 'radar', speed: 1.25, phase: 0.9 });
  } else if (assetId === 'asset_diamond_spire') {
    addStandaloneBox(g, 4.4, 2.8, 4.4, 0, 0.8, 0, lib.glassFacade);
    addStandaloneBox(g, 3.2, 9.6, 3.2, 0, 3.6, 0, lib.glassFacade);
    addStandaloneBox(g, 3.4, 0.45, 3.4, 0, 8.2, 0, crystalMat);
    addStandaloneBox(g, 3.4, 0.45, 3.4, 0, 13.0, 0, trimMat);
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 0), crystalMat);
    crown.position.set(0, 15.6, 0);
    crown.scale.set(1, 1.55, 1);
    g.add(crown);
    animatedParts.push({ obj: crown, kind: 'radar', speed: 0.95, phase: 0.4 });
  } else if (assetId === 'asset_solar_monolith') {
    addStandaloneBox(g, 3.2, 8.4, 1.6, 0, 0.8, 0, trimMat);
    addStandaloneBox(g, 1.6, 10.2, 0.9, 0, 0.8, 0, crystalMat);
    const sunRing = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.16, 10, 28), crystalMat);
    sunRing.position.set(0, 10.8, 0);
    g.add(sunRing);
    animatedParts.push({ obj: sunRing, kind: 'radar', speed: 0.9, phase: 0.3 });
  } else if (assetId === 'asset_quantum_spire') {
    addStandaloneCyl(g, 1.4, 2.1, 10.5, 8, 0, 0.8, 0, lib.glassFacade);
    const q1 = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.12, 8, 28), crystalMat);
    q1.position.set(0, 8.2, 0);
    q1.rotation.x = Math.PI * 0.32;
    g.add(q1);
    const q2 = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.12, 8, 28), trimMat);
    q2.position.set(0, 10.6, 0);
    q2.rotation.z = Math.PI * 0.28;
    g.add(q2);
    animatedParts.push({ obj: q1, kind: 'radar', speed: 1.4, phase: 0.1 });
    animatedParts.push({ obj: q2, kind: 'radar', speed: -1.6, phase: 0.8 });
    addStandaloneCyl(g, 0.12, 0.35, 4.2, 8, 0, 11.3, 0, trimMat);
  } else if (assetId === 'asset_imperial_pavilion') {
    addStandaloneCyl(g, 3.1, 3.3, 3.8, 12, 0, 0.8, 0, lib.wallWhite);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      addStandaloneCyl(g, 0.24, 0.26, 3.8, 8, Math.cos(a) * 2.8, 0.8, Math.sin(a) * 2.8, trimMat);
    }
    const goldDome = new THREE.Mesh(
      new THREE.SphereGeometry(2.7, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      crystalMat,
    );
    goldDome.position.set(0, 4.6, 0);
    g.add(goldDome);
    addStandaloneCyl(g, 0.1, 0.25, 2.2, 6, 0, 7.2, 0, trimMat);
  } else if (assetId === 'asset_celestial_observatory') {
    addStandaloneBox(g, 5.2, 3.2, 4.6, 0, 0.8, 0, lib.wallWhite);
    const obsDome = new THREE.Mesh(
      new THREE.SphereGeometry(2.3, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      trimMat,
    );
    obsDome.position.set(0, 4.0, 0);
    g.add(obsDome);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 4.2, 10), crystalMat);
    scope.position.set(0.6, 6.2, 0.6);
    scope.rotation.z = -Math.PI * 0.22;
    scope.rotation.x = Math.PI * 0.14;
    g.add(scope);
    animatedParts.push({ obj: scope, kind: 'radar', speed: 0.45, phase: 0.5 });
  } else if (assetId === 'asset_sovereign_colossus') {
    addStandaloneBox(g, 3.6, 3.0, 3.6, 0, 0.8, 0, lib.wallWhite);
    addStandaloneCyl(g, 0.9, 1.5, 9.8, 8, 0, 3.8, 0, trimMat);
    const torch = new THREE.Mesh(new THREE.OctahedronGeometry(1.55, 0), crystalMat);
    torch.position.set(0, 15.2, 0);
    torch.scale.set(1, 1.4, 1);
    g.add(torch);
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.14, 8, 28), crystalMat);
    crownRing.position.set(0, 13.8, 0);
    crownRing.rotation.x = Math.PI * 0.5;
    g.add(crownRing);
    animatedParts.push({ obj: torch, kind: 'beacon', speed: 1.8, phase: 0.4 });
    animatedParts.push({ obj: crownRing, kind: 'radar', speed: 1.2, phase: 1.0 });
  } else {
    // asset_crystal_vault
    addStandaloneBox(g, 6.2, 3.6, 5.0, 0, 0.8, 0, lib.wallWhite);
    for (const px of [-2.4, -0.8, 0.8, 2.4]) {
      addStandaloneCyl(g, 0.22, 0.24, 3.4, 8, px, 0.8, 2.45, trimMat);
    }
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.35, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      crystalMat,
    );
    dome.position.set(0, 4.4, 0);
    dome.castShadow = true;
    g.add(dome);
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), crystalMat);
    beacon.position.set(0, 7.6, 0);
    g.add(beacon);
    animatedParts.push({ obj: beacon, kind: 'beacon', speed: 2.0, phase: 1.3 });
  }

  return g;
}

/**
 * Renders a monumental 3D representation for any active or completed National Mega Project
 * on its dedicated Harbor Island (south bay) or Ceremonial Ridge (north horizon).
 */
export function buildMegaProjectMonumentGroup(params: {
  slot: MegaProjectSlotDef;
  proj: LocalMegaProjectSlot;
  def: ProjectTypeDef;
  lib: CityMaterialLibrary;
  animatedParts: AnimatedCityPart[];
}): THREE.Group {
  const { slot, proj, def, lib, animatedParts } = params;
  const g = new THREE.Group();
  g.position.set(slot.x, 0, slot.z);
  g.name = `mega-project:${slot.id}`;

  const w = 18;
  const d = 14;
  const stage = Math.max(1, Math.min(3, Math.floor(proj.stage || 1)));
  const isCompleted = Boolean(proj.claimed);

  addStandaloneBox(g, w, slot.isIsland ? 0.9 : 0.55, d, 0, slot.isIsland ? -0.15 : 0, 0, lib.concreteBase);
  addStandaloneBox(
    g,
    w - 1.2,
    0.35,
    d - 1.2,
    0,
    slot.isIsland ? 0.75 : 0.55,
    0,
    isCompleted ? lib.goldAccent : lib.roofBlue,
  );

  const synthPlot: CityPlotDef = {
    id: `mega_${slot.id}`,
    x: 0,
    z: 0,
    w: 14,
    d: 11,
    zone: 'special',
    archetype: slot.archetype,
  };
  const synthDef: BuildingDef = {
    id: `mega_${slot.id}`,
    n: def.n,
    cat: 'special',
    e: def.e,
    cost: def.cost,
    costScale: 1.2,
    buildSec: 60,
    inc: 0,
    maint: 0,
    jobs: 0,
    energy: 0,
    hapDelta: 0,
    reqRank: 1,
    d: def.desc || def.n,
    c: isCompleted ? '#facc15' : '#38bdf8',
  };

  const inner = buildPlotGroup({
    plot: synthPlot,
    def: synthDef,
    count: stage * 4,
    level: isCompleted ? 35 : stage === 1 ? 1 : stage === 2 ? 4 : 14,
    underConstruction: !isCompleted,
    lib,
    animatedParts,
  });
  inner.position.set(0, slot.isIsland ? 1.05 : 0.85, 0);
  inner.scale.set(1.18, 1.25, 1.18);
  g.add(inner);

  if (isCompleted) {
    const crownHalo = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.22, 8, 24), lib.goldAccent);
    crownHalo.rotation.x = Math.PI * 0.5;
    crownHalo.position.set(0, 14.5, 0);
    g.add(crownHalo);
    animatedParts.push({ obj: crownHalo, kind: 'radar', speed: 0.75, phase: slot.x * 0.05 });
  }

  return g;
}
