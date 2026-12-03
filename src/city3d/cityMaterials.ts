import * as THREE from 'three';
import type { TextureQuality } from '../game/types';

export interface AnimatedCityPart {
  obj: THREE.Object3D;
  kind: 'rotor' | 'radar' | 'beacon';
  speed: number;
  phase: number;
}

export interface CityMaterialLibrary {
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  glassFacade: THREE.MeshPhysicalMaterial;
  resFacade: THREE.MeshStandardMaterial;
  industrialFacade: THREE.MeshStandardMaterial;
  wallWhite: THREE.MeshStandardMaterial;
  wallCream: THREE.MeshStandardMaterial;
  concreteBase: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  brightSteel: THREE.MeshStandardMaterial;
  goldAccent: THREE.MeshStandardMaterial;
  solarMat: THREE.MeshPhysicalMaterial;
  roofSlate: THREE.MeshStandardMaterial;
  roofRed: THREE.MeshStandardMaterial;
  roofBlue: THREE.MeshStandardMaterial;
  roofTeal: THREE.MeshStandardMaterial;
  roofYellow: THREE.MeshStandardMaterial;
  warmBrick: THREE.MeshStandardMaterial;
  mountainMat: THREE.MeshStandardMaterial;
  foliageGreen: THREE.MeshStandardMaterial;
  foliageBright: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
  trunkBrown: THREE.MeshStandardMaterial;
  cropMat: THREE.MeshStandardMaterial;
  tarmacMat: THREE.MeshStandardMaterial;
  roadMat: THREE.MeshStandardMaterial;
  crosswalkMat: THREE.MeshStandardMaterial;
  waterMat: THREE.MeshPhysicalMaterial;
  plotPadMat: THREE.MeshStandardMaterial;
  plotOutlineMat: THREE.MeshBasicMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  emissiveGlassMat: THREE.MeshStandardMaterial;
  emissiveWarmMat: THREE.MeshStandardMaterial;
  getAccentMaterial: (tintHex: string) => THREE.MeshStandardMaterial;
  setTextureQuality: (q: TextureQuality, maxAniso: number) => void;
  setNightFactor: (night: number) => void;
  setReflections: (enabled: boolean) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement | null, CanvasRenderingContext2D | null] {
  if (typeof document === 'undefined') {
    return [null, null];
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  return [c, ctx];
}

/**
 * Style No. 11 sleek sky-cyan glass curtain wall with crisp white spandrel bands.
 */
function createCurtainWallTextures(): { colorMap: THREE.CanvasTexture | null; emissiveMap: THREE.CanvasTexture | null } {
  const [cc, cctx] = makeCanvas(256, 256);
  const [ec, ectx] = makeCanvas(256, 256);
  if (!cc || !cctx || !ec || !ectx) return { colorMap: null, emissiveMap: null };

  // Crisp light aluminum-white spandrel base
  cctx.fillStyle = '#e8eff8';
  cctx.fillRect(0, 0, 256, 256);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 256);

  const cols = 8;
  const rows = 10;
  const cw = 256 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const seed = ((r * 31 + col * 17) % 13) / 13;
      const lit = seed > 0.3;
      const x = col * cw + 3;
      const y = r * rh + 4;
      const w = cw - 6;
      const h = rh - 7;

      cctx.fillStyle = lit ? '#3daae8' : '#257fc7';
      cctx.fillRect(x, y, w, h);

      // Diagonal daylight sky specular reflection
      cctx.fillStyle = 'rgba(218, 245, 255, 0.34)';
      cctx.fillRect(x, y, w, Math.max(3, h * 0.34));

      if (lit) {
        const warm = seed > 0.72;
        ectx.fillStyle = warm ? '#ffe5a3' : '#96e4ff';
        ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
      }
    }
    // Crisp white floor slab line
    cctx.fillStyle = '#f4f7fc';
    cctx.fillRect(0, r * rh, 256, 3);
  }

  const colorMap = new THREE.CanvasTexture(cc);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = colorMap.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;

  return { colorMap, emissiveMap };
}

/**
 * Clean warm alabaster & slate-blue window facade for residential, hospital & civic blocks.
 */
function createResFacadeTextures(): { colorMap: THREE.CanvasTexture | null; emissiveMap: THREE.CanvasTexture | null } {
  const [cc, cctx] = makeCanvas(256, 256);
  const [ec, ectx] = makeCanvas(256, 256);
  if (!cc || !cctx || !ec || !ectx) return { colorMap: null, emissiveMap: null };

  cctx.fillStyle = '#eef2f8';
  cctx.fillRect(0, 0, 256, 256);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 256);

  const cols = 6;
  const rows = 8;
  const cw = 256 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    cctx.fillStyle = 'rgba(148, 166, 194, 0.32)';
    cctx.fillRect(0, r * rh, 256, 3);
    for (let col = 0; col < cols; col++) {
      const seed = ((r * 19 + col * 29) % 11) / 11;
      const x = col * cw + 6;
      const y = r * rh + 6;
      const w = cw - 12;
      const h = rh - 10;
      cctx.fillStyle = '#3b8ad1';
      cctx.fillRect(x, y, w, h);
      cctx.fillStyle = 'rgba(215, 242, 255, 0.35)';
      cctx.fillRect(x, y, w, Math.max(2, h * 0.3));
      if (seed > 0.32) {
        ectx.fillStyle = seed > 0.65 ? '#ffe39f' : '#fff0c7';
        ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
      }
    }
  }

  const colorMap = new THREE.CanvasTexture(cc);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = colorMap.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;

  return { colorMap, emissiveMap };
}

/**
 * Clean charcoal-slate asphalt road texture with light curb edges & crisp white lane dashes.
 */
function createRoadTexture(): THREE.CanvasTexture | null {
  const [c, ctx] = makeCanvas(256, 128);
  if (!c || !ctx) return null;
  ctx.fillStyle = '#3a4254';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle asphalt grain
  for (let i = 0; i < 420; i++) {
    const gx = (i * 73) % 256;
    const gy = (i * 41) % 128;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(gx, gy, 2, 2);
  }
  // Light sidewalk edge curbs
  ctx.fillStyle = '#cfd8e6';
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 120, 256, 8);
  // Subtle shoulder lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.45)';
  ctx.fillRect(0, 12, 256, 2);
  ctx.fillRect(0, 114, 256, 2);
  // Crisp dashed center divider
  ctx.fillStyle = '#f8fafc';
  for (let x = 8; x < 256; x += 42) {
    ctx.fillRect(x, 62, 22, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 1);
  return tex;
}

function createSolarTexture(): THREE.CanvasTexture | null {
  const [c, ctx] = makeCanvas(128, 128);
  if (!c || !ctx) return null;
  ctx.fillStyle = '#183b7a';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#7cd2ff';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCropTexture(): THREE.CanvasTexture | null {
  const [c, ctx] = makeCanvas(128, 128);
  if (!c || !ctx) return null;
  ctx.fillStyle = '#6fb838';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 12) {
    ctx.fillStyle = y % 24 === 0 ? '#8dd149' : '#589c2b';
    ctx.fillRect(0, y, 128, 6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createCityMaterialLibrary(maxAniso: number): CityMaterialLibrary {
  const glassTex = createCurtainWallTextures();
  const resTex = createResFacadeTextures();
  const roadTex = createRoadTexture();
  const solarTex = createSolarTexture();
  const cropTex = createCropTexture();

  const textures: THREE.Texture[] = [
    glassTex.colorMap,
    glassTex.emissiveMap,
    resTex.colorMap,
    resTex.emissiveMap,
    roadTex,
    solarTex,
    cropTex,
  ].filter((t): t is THREE.CanvasTexture => Boolean(t));
  const aniso = Math.min(4, Math.max(1, maxAniso));
  for (const t of textures) t.anisotropy = aniso;

  const glassFacade = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: glassTex.colorMap,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: glassTex.emissiveMap,
    emissiveIntensity: 0.12,
    roughness: 0.14,
    metalness: 0.42,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.3,
  });

  const resFacade = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: resTex.colorMap,
    emissive: new THREE.Color(0xffdfa3),
    emissiveMap: resTex.emissiveMap,
    emissiveIntensity: 0.08,
    roughness: 0.7,
    metalness: 0.05,
  });

  const wallWhite = new THREE.MeshStandardMaterial({
    color: 0xf1f5fb,
    roughness: 0.72,
    metalness: 0.04,
  });

  const wallCream = new THREE.MeshStandardMaterial({
    color: 0xf2e7cf,
    roughness: 0.74,
    metalness: 0.04,
  });

  const industrialFacade = new THREE.MeshStandardMaterial({
    color: 0xe6ecf5,
    roughness: 0.64,
    metalness: 0.12,
  });

  const concreteBase = new THREE.MeshStandardMaterial({
    color: 0xd8e0ec,
    roughness: 0.84,
    metalness: 0.04,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xe4eaf3,
    roughness: 0.86,
    metalness: 0.02,
  });

  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x364156,
    roughness: 0.36,
    metalness: 0.78,
  });

  const brightSteel = new THREE.MeshStandardMaterial({
    color: 0xe2eaf6,
    roughness: 0.26,
    metalness: 0.76,
  });

  const goldAccent = new THREE.MeshStandardMaterial({
    color: 0xf4b932,
    roughness: 0.28,
    metalness: 0.78,
    emissive: new THREE.Color(0x523400),
    emissiveIntensity: 0.08,
  });

  const solarMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: solarTex,
    roughness: 0.14,
    metalness: 0.55,
    clearcoat: 1.0,
  });

  const roofSlate = new THREE.MeshStandardMaterial({
    color: 0x4b5873,
    roughness: 0.72,
    metalness: 0.16,
  });

  const roofRed = new THREE.MeshStandardMaterial({
    color: 0xe04248,
    roughness: 0.48,
    metalness: 0.12,
  });

  const roofBlue = new THREE.MeshStandardMaterial({
    color: 0x246ae6,
    roughness: 0.42,
    metalness: 0.18,
  });

  const roofTeal = new THREE.MeshStandardMaterial({
    color: 0x18b494,
    roughness: 0.48,
    metalness: 0.12,
  });

  const roofYellow = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.36,
    metalness: 0.16,
  });

  const warmBrick = new THREE.MeshStandardMaterial({
    color: 0xe39e74,
    roughness: 0.78,
    metalness: 0.02,
  });

  const mountainMat = new THREE.MeshStandardMaterial({
    color: 0x5ab242,
    roughness: 0.88,
    metalness: 0.0,
    flatShading: true,
  });

  const foliageGreen = new THREE.MeshStandardMaterial({
    color: 0x45ba4c,
    roughness: 0.82,
    metalness: 0.0,
    flatShading: true,
  });

  const foliageBright = new THREE.MeshStandardMaterial({
    color: 0x74d14c,
    roughness: 0.8,
    metalness: 0.0,
    flatShading: true,
  });

  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x7bc44c,
    roughness: 0.9,
    metalness: 0.0,
  });

  const trunkBrown = new THREE.MeshStandardMaterial({
    color: 0x7b5234,
    roughness: 0.9,
    metalness: 0.0,
  });

  const cropMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cropTex,
    roughness: 0.88,
    metalness: 0,
  });

  const tarmacMat = new THREE.MeshStandardMaterial({
    color: 0x3b4354,
    roughness: 0.86,
    metalness: 0.05,
  });

  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: roadTex,
    roughness: 0.82,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fc,
    roughness: 0.72,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x199be6,
    roughness: 0.12,
    metalness: 0.14,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });

  const plotPadMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ef,
    roughness: 0.86,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const plotOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55,
  });

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff5a8a,
    emissive: new THREE.Color(0xff427a),
    emissiveIntensity: 0.9,
    roughness: 0.22,
  });

  const emissiveGlassMat = new THREE.MeshStandardMaterial({
    color: 0x62ccf9,
    emissive: new THREE.Color(0x3cb8f5),
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.4,
  });

  const emissiveWarmMat = new THREE.MeshStandardMaterial({
    color: 0xffe09c,
    emissive: new THREE.Color(0xffbe42),
    emissiveIntensity: 0.35,
    roughness: 0.28,
  });

  const materials: THREE.Material[] = [
    glassFacade,
    resFacade,
    wallWhite,
    wallCream,
    industrialFacade,
    concreteBase,
    sidewalkMat,
    darkSteel,
    brightSteel,
    goldAccent,
    solarMat,
    roofSlate,
    roofRed,
    roofBlue,
    roofTeal,
    roofYellow,
    warmBrick,
    mountainMat,
    foliageGreen,
    foliageBright,
    grassMat,
    trunkBrown,
    cropMat,
    tarmacMat,
    roadMat,
    crosswalkMat,
    waterMat,
    plotPadMat,
    plotOutlineMat,
    beaconMat,
    emissiveGlassMat,
    emissiveWarmMat,
  ];

  const accentCache = new Map<string, THREE.MeshStandardMaterial>();

  return {
    textures,
    materials,
    geometries: [],
    glassFacade,
    resFacade,
    wallWhite,
    wallCream,
    industrialFacade,
    concreteBase,
    sidewalkMat,
    darkSteel,
    brightSteel,
    goldAccent,
    solarMat,
    roofSlate,
    roofRed,
    roofBlue,
    roofTeal,
    roofYellow,
    warmBrick,
    mountainMat,
    foliageGreen,
    foliageBright,
    grassMat,
    trunkBrown,
    cropMat,
    tarmacMat,
    roadMat,
    crosswalkMat,
    waterMat,
    plotPadMat,
    plotOutlineMat,
    beaconMat,
    emissiveGlassMat,
    emissiveWarmMat,
    getAccentMaterial(tintHex: string) {
      const key = String(tintHex || '#38bdf8').toLowerCase();
      let mat = accentCache.get(key);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(key),
          roughness: 0.44,
          metalness: 0.24,
        });
        accentCache.set(key, mat);
        materials.push(mat);
      }
      return mat;
    },
    setTextureQuality(q: TextureQuality, maxAnisoCap: number) {
      const targetAniso = q === 'low' ? 1 : q === 'medium' ? Math.min(2, maxAnisoCap) : Math.min(4, maxAnisoCap);
      const minF = q === 'low' ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
      for (const tex of textures) {
        tex.anisotropy = targetAniso;
        tex.minFilter = minF;
        tex.needsUpdate = true;
      }
    },
    setNightFactor(night: number) {
      const clamped = Math.max(0, Math.min(1, night));
      glassFacade.emissiveIntensity = 0.06 + clamped * 1.15;
      resFacade.emissiveIntensity = 0.04 + clamped * 1.05;
      emissiveGlassMat.emissiveIntensity = 0.22 + clamped * 0.95;
      emissiveWarmMat.emissiveIntensity = 0.16 + clamped * 1.1;
      beaconMat.emissiveIntensity = 0.55 + clamped * 1.3;
    },
    setReflections(enabled: boolean) {
      const mult = enabled ? 1.0 : 0.15;
      glassFacade.envMapIntensity = 1.3 * mult;
      waterMat.envMapIntensity = 1.35 * mult;
      brightSteel.envMapIntensity = 1.0 * mult;
      goldAccent.envMapIntensity = 1.0 * mult;
    },
    dispose() {
      for (const g of this.geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      accentCache.clear();
    },
  };
}
