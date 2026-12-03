import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BUILDINGS, GX_PROJECT_TYPES } from '../game/constants';
import type { LocalMegaProjectSlot, ProjectType } from '../game/types';
import { CITY_PLOTS, MEGA_PROJECT_SLOTS } from './cityLayout';
import {
  buildDiamondLandmarkGroup,
  buildMegaProjectMonumentGroup,
  buildPlotGroup,
  createCityMaterialLibrary,
  DIAMOND_LANDMARK_SLOTS,
  getVisualUpgradeStage,
  type AnimatedCityPart,
} from './buildingModels';

function countVertices(obj: THREE.Object3D): number {
  let total = 0;
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      const pos = mesh.geometry.getAttribute('position');
      if (pos) total += pos.count;
    }
  });
  return total;
}

test('getVisualUpgradeStage maps Lv 1..50 cleanly across 5 distinct visual stages', () => {
  assert.equal(getVisualUpgradeStage(1), 1);
  assert.equal(getVisualUpgradeStage(2), 2);
  assert.equal(getVisualUpgradeStage(3), 3);
  assert.equal(getVisualUpgradeStage(10), 3);
  assert.equal(getVisualUpgradeStage(11), 4);
  assert.equal(getVisualUpgradeStage(30), 4);
  assert.equal(getVisualUpgradeStage(31), 5);
  assert.equal(getVisualUpgradeStage(50), 5);
});

test('all 227 city plots build with merged LOD meshes, valid hitboxes, and growing stage geometry', () => {
  assert.equal(CITY_PLOTS.length, BUILDINGS.length);
  const lib = createCityMaterialLibrary(1);
  const byId = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));

  try {
    for (const plot of CITY_PLOTS) {
      const def = byId[plot.id];
      assert.ok(def, `Missing BuildingDef for plot ${plot.id}`);
      const anim: AnimatedCityPart[] = [];
      const grp = buildPlotGroup({
        plot,
        def,
        count: 1,
        level: 3,
        underConstruction: false,
        lib,
        animatedParts: anim,
      });
      const hitBox = grp.children.find((c) => c.userData?.plotId === plot.id);
      assert.ok(hitBox, `Missing raycast hitbox on ${plot.id}`);
      const lod = grp.children.find((c): c is THREE.LOD => (c as THREE.LOD).isLOD);
      assert.ok(lod, `Missing THREE.LOD on ${plot.id}`);
      assert.equal(lod.levels.length, 2, `Expected 2 LOD levels on ${plot.id}`);
      assert.ok(countVertices(lod.levels[0].object) > 20, `Empty detail geometry on ${plot.id}`);
      assert.ok(countVertices(lod.levels[1].object) > 8, `Empty low LOD geometry on ${plot.id}`);
    }

    // Verify 5-stage visual upgrade progression genuinely adds structural detail on key archetypes
    const sampleIds = ['roads', 'factories', 'hospitals', 'schools', 'shopping_centers', 'power_stations', 'airports', 'ports', 'business_districts'];
    for (const id of sampleIds) {
      const plot = CITY_PLOTS.find((p) => p.id === id)!;
      const def = byId[id]!;
      const vByStage = [1, 2, 4, 15, 35].map((lvl) => {
        const anim: AnimatedCityPart[] = [];
        const g = buildPlotGroup({
          plot,
          def,
          count: 2,
          level: lvl,
          underConstruction: false,
          lib,
          animatedParts: anim,
        });
        const lod = g.children.find((c): c is THREE.LOD => (c as THREE.LOD).isLOD)!;
        return countVertices(lod.levels[0].object);
      });
      assert.ok(
        vByStage[4] > vByStage[0],
        `Expected Stage 5 vertex count (${vByStage[4]}) > Stage 1 (${vByStage[0]}) for ${id}`,
      );
      assert.ok(
        new Set(vByStage).size >= 3,
        `Expected multiple distinct upgrade stages for ${id}, got ${vByStage.join(',')}`,
      );
    }

    // Verify Diamond Landmarks and Mega Projects construct cleanly
    for (const assetId of Object.keys(DIAMOND_LANDMARK_SLOTS)) {
      const anim: AnimatedCityPart[] = [];
      const grp = buildDiamondLandmarkGroup({ assetId, lib, animatedParts: anim });
      assert.ok(grp && countVertices(grp) > 30, `Diamond landmark ${assetId} invalid`);
    }

    for (const pt of Object.keys(MEGA_PROJECT_SLOTS) as ProjectType[]) {
      const slot = MEGA_PROJECT_SLOTS[pt];
      const def = GX_PROJECT_TYPES[pt];
      const anim: AnimatedCityPart[] = [];
      const proj: LocalMegaProjectSlot = {
        id: `m_${pt}`,
        type: pt,
        paid: def.cost,
        startedAt: 0,
        finishAt: 1,
        totalSec: 1,
        status: 'done',
        claimed: true,
        stage: 3,
        totalStages: 3,
      };
      const grp = buildMegaProjectMonumentGroup({ slot, proj, def, lib, animatedParts: anim });
      assert.ok(countVertices(grp) > 30, `Mega project ${pt} invalid`);
    }
  } finally {
    lib.dispose();
  }
});
