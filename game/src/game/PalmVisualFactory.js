import * as THREE from 'three';
import { DEFAULT_PRNG } from '../modules/math/RandomUtils.js';
import { makeWoodTexture } from './ProceduralTextures.js';

// Adapted from GameBlocks PlantVisualFactory conventions (low-poly, flat-shaded
// meshes built from a shared PRNG so worlds are deterministic) but shaped into
// coconut palms for the tropical islands.
// Palm bark: high ring frequency + strong turbulence reads as the fibrous,
// stacked-scar rings of a coconut trunk.
const BARK = makeWoodTexture({
  light: 0x9c7645,
  dark: 0x6f5230,
  ringFreq: 12,
  ringSharp: 1.3,
  turbAmp: 1.2,
  seed: 61,
});
const TRUNK_MAT = new THREE.MeshStandardMaterial({ map: BARK.map, roughnessMap: BARK.rough, color: 0xffffff, roughness: 0.9, flatShading: true });
const TRUNK_DARK = new THREE.MeshStandardMaterial({ map: BARK.map, color: 0xa89578, roughness: 0.92, flatShading: true });
const FROND_MATS = [
  new THREE.MeshStandardMaterial({ color: 0x2f7d34, roughness: 0.7, flatShading: true, side: THREE.DoubleSide }),
  new THREE.MeshStandardMaterial({ color: 0x3f9440, roughness: 0.72, flatShading: true, side: THREE.DoubleSide }),
  new THREE.MeshStandardMaterial({ color: 0x57a13f, roughness: 0.74, flatShading: true, side: THREE.DoubleSide }),
];
const COCONUT_MAT = new THREE.MeshStandardMaterial({ color: 0x5b3d22, roughness: 0.6, flatShading: true });

function frondGeometry() {
  // a long tapered leaf lying along +Z, drooping handled by rotation
  const geo = new THREE.ConeGeometry(0.9, 7.2, 4, 4, false);
  geo.rotateX(Math.PI / 2);
  geo.scale(0.4, 1, 1);
  geo.translate(0, 0, 3.2);
  return geo;
}
const FROND_GEO = frondGeometry();

export function createPalmVisual({ prng = DEFAULT_PRNG, scale = 1 } = {}) {
  const palm = new THREE.Group();
  const height = prng.uniform(7.5, 12.5) * scale;
  const segments = 7;
  const lean = prng.uniform(0.12, 0.32);
  const leanAngle = prng.uniform(0, Math.PI * 2);
  const leanX = Math.cos(leanAngle) * lean;
  const leanZ = Math.sin(leanAngle) * lean;

  let prev = new THREE.Vector3(0, 0, 0);
  const top = new THREE.Vector3();
  for (let i = 0; i < segments; i += 1) {
    const t = i / (segments - 1);
    const segH = height / segments;
    const radius = THREE.MathUtils.lerp(0.55, 0.32, t) * scale;
    const bend = t * t; // curve more toward the top
    const pos = new THREE.Vector3(leanX * bend * height, (i + 0.5) * segH, leanZ * bend * height);
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.9, radius, segH * 1.06, 7),
      i % 2 === 0 ? TRUNK_MAT : TRUNK_DARK
    );
    seg.position.copy(pos);
    seg.castShadow = true;
    palm.add(seg);
    prev = pos;
    if (i === segments - 1) top.set(pos.x, pos.y + segH * 0.5, pos.z);
  }

  // crown of fronds
  const crown = new THREE.Group();
  crown.position.copy(top);
  const frondCount = Math.floor(prng.uniform(7, 10));
  for (let i = 0; i < frondCount; i += 1) {
    const frond = new THREE.Mesh(FROND_GEO, prng.choice(FROND_MATS));
    frond.rotation.y = (i / frondCount) * Math.PI * 2 + prng.uniform(-0.15, 0.15);
    frond.rotation.x = prng.uniform(0.35, 0.75); // droop
    frond.scale.setScalar(scale * prng.uniform(0.85, 1.15));
    frond.castShadow = true;
    crown.add(frond);
  }
  palm.add(crown);

  // coconuts
  const nuts = Math.floor(prng.uniform(0, 4));
  for (let i = 0; i < nuts; i += 1) {
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.42 * scale, 8, 6), COCONUT_MAT);
    const a = prng.uniform(0, Math.PI * 2);
    nut.position.copy(top).add(new THREE.Vector3(Math.cos(a) * 0.7, -0.4, Math.sin(a) * 0.7));
    nut.castShadow = true;
    palm.add(nut);
  }

  return palm;
}

const ROCK_MAT = new THREE.MeshStandardMaterial({ color: 0x7d7469, roughness: 0.95, flatShading: true });
export function createRockVisual({ prng = DEFAULT_PRNG, scale = 1 } = {}) {
  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(prng.uniform(1.1, 2.6) * scale, 0),
    ROCK_MAT
  );
  rock.rotation.set(prng.uniform(0, 3), prng.uniform(0, 3), prng.uniform(0, 3));
  rock.scale.set(prng.uniform(0.8, 1.3), prng.uniform(0.5, 0.9), prng.uniform(0.8, 1.3));
  rock.castShadow = true;
  rock.receiveShadow = true;
  return rock;
}
