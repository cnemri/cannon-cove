import * as THREE from 'three';
import { ArchipelagoTerrainSampler } from '../modules/world/environment/TerrainSampler.js';
import { createTerrainMesh } from '../modules/world/environment/TerrainMeshFactory.js';
import { RandomGenerator } from '../modules/math/RandomUtils.js';
import { createPalmVisual, createRockVisual } from './PalmVisualFactory.js';

// The terrain sampler works in (right, forward) planar coords. Under the default
// world basis those map to world as: worldX = right, worldZ = -forward. Helpers
// below convert so the rest of the game can think purely in world (x, z).

export class IslandWorld {
  constructor(scene, { size = 1500, segments = 300 } = {}) {
    this.scene = scene;
    this.size = size;
    this.halfSize = size / 2;

    this.islands = [
      { right: -285, forward: -250, radiusRight: 180, radiusForward: 170, height: 64 },
      { right: -110, forward: -70, radiusRight: 240, radiusForward: 225, height: 94 },
      { right: 115, forward: 90, radiusRight: 255, radiusForward: 205, height: 112 },
      { right: 245, forward: -165, radiusRight: 200, radiusForward: 185, height: 82 },
      { right: 15, forward: -280, radiusRight: 200, radiusForward: 150, height: 56 },
    ];

    this.sampler = new ArchipelagoTerrainSampler({
      seaLevel: 0,
      underwaterFloorDrop: 20,
      shorelineBlend: 12,
      islands: this.islands,
    });

    this.mesh = createTerrainMesh({
      terrainSampler: this.sampler,
      size,
      segments,
      materialOptions: { roughness: 0.96, metalness: 0.0 },
    });
    this.mesh.name = 'IslandTerrain';
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);

    this.props = new THREE.Group();
    this.props.name = 'IslandProps';
    scene.add(this.props);
    this._scatter();
  }

  // world (x,z) -> terrain height (y)
  heightAt(x, z) {
    return this.sampler.heightAt(x, -z);
  }

  normalYAt(x, z) {
    return this.sampler.normalAt(x, -z).y;
  }

  isDeepWater(x, z, margin = 6) {
    return this.heightAt(x, z) < -margin;
  }

  // island world-space centers (for minimap + spawn logic)
  islandWorldInfo() {
    return this.islands.map((i) => ({
      x: i.right,
      z: -i.forward,
      radius: (i.radiusRight + i.radiusForward) / 2,
    }));
  }

  _scatter() {
    const prng = new RandomGenerator(1337);
    for (const island of this.islands) {
      const cx = island.right;
      const cz = -island.forward;
      const rr = island.radiusRight;
      const rf = island.radiusForward;

      const palmCount = 9;
      let placed = 0;
      let attempts = 0;
      while (placed < palmCount && attempts < 90) {
        attempts += 1;
        const a = prng.uniform(0, Math.PI * 2);
        const rad = Math.sqrt(prng.random()) * 0.8;
        const x = cx + Math.cos(a) * rr * rad;
        const z = cz + Math.sin(a) * rf * rad;
        const h = this.heightAt(x, z);
        if (h < 2.5 || h > 26) continue;
        if (this.normalYAt(x, z) < 0.86) continue;
        const palm = createPalmVisual({ prng, scale: prng.uniform(0.85, 1.25) });
        palm.position.set(x, h - 0.3, z);
        palm.rotation.y = prng.uniform(0, Math.PI * 2);
        this.props.add(palm);
        placed += 1;
      }

      const rockCount = 7;
      let rocks = 0;
      attempts = 0;
      while (rocks < rockCount && attempts < 80) {
        attempts += 1;
        const a = prng.uniform(0, Math.PI * 2);
        const rad = 0.75 + prng.random() * 0.35;
        const x = cx + Math.cos(a) * rr * rad;
        const z = cz + Math.sin(a) * rf * rad;
        const h = this.heightAt(x, z);
        if (h < -1.5 || h > 8) continue;
        const rock = createRockVisual({ prng, scale: prng.uniform(0.9, 2.0) });
        rock.position.set(x, h - 0.2, z);
        this.props.add(rock);
        rocks += 1;
      }
    }
  }
}
