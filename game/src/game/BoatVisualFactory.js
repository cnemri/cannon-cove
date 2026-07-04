import * as THREE from 'three';
import { clamp01, lerp } from '../modules/math/ScalarUtils.js';
import { makeWoodTexture } from './ProceduralTextures.js';

// A stylised low-poly pirate ship. Built so the bow points toward -Z, starboard
// toward +X, up toward +Y — matching the GameBlocks DEFAULT_WORLD_BASIS and the
// GeneralObjectModelController localForward '-z'.

// Procedural wood grain is expensive to synthesise, so build one texture set per
// variant once and share it across every ship of that faction.
const WOOD_CACHE = new Map();

function cloneRepeat(tex, rx, ry) {
  const t = tex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function woodSetFor(variant) {
  if (WOOD_CACHE.has(variant)) return WOOD_CACHE.get(variant);
  const enemy = variant === 'enemy';
  const hull = makeWoodTexture({
    light: enemy ? 0x4a3226 : 0x8a5a30,
    dark: enemy ? 0x241611 : 0x4f2f18,
    ringFreq: 5,
    seed: enemy ? 21 : 7,
  });
  const deck = makeWoodTexture({
    light: enemy ? 0x7a5636 : 0xd8bd85,
    dark: enemy ? 0x40291a : 0x9c8250,
    ringFreq: 9,
    ringSharp: 2.1,
    seed: enemy ? 33 : 15,
  });
  const timber = makeWoodTexture({
    light: enemy ? 0x54381f : 0x6d4a2a,
    dark: enemy ? 0x2c1c10 : 0x3a2616,
    ringFreq: 6,
    seed: enemy ? 44 : 26,
  });
  const set = { hull, deck, timber };
  WOOD_CACHE.set(variant, set);
  return set;
}

function billowSail(w, h) {
  const geo = new THREE.PlaneGeometry(w, h, 6, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const billow = Math.cos((x / w) * Math.PI) * 0.9 + Math.cos((y / h) * Math.PI) * 0.3;
    pos.setZ(i, billow); // bulge backward (+Z)
  }
  geo.computeVertexNormals();
  return geo;
}

function shapeHull(width, height, depth) {
  const geo = new THREE.BoxGeometry(width, height, depth, 4, 3, 10);
  const pos = geo.attributes.position;
  const halfD = depth / 2;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    const nz = (z + halfD) / depth; // 0 bow(-z) .. 1 stern(+z)

    // pointed bow: squeeze width toward the front 30%
    if (nz < 0.3) {
      const t = clamp01(nz / 0.3);
      x *= lerp(0.08, 1, t);
      if (y < 0) y = lerp(y * 0.4, y, t) + (1 - t) * 0.9; // lift the forefoot
    }
    // slightly tucked stern
    if (nz > 0.85) x *= 0.92;
    // V-hull: narrow the underside
    if (y < 0) x *= 0.55;

    pos.setX(i, x);
    pos.setY(i, y);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createBoatVisual(variant = 'player') {
  const palette = variant === 'enemy'
    ? { hull: 0x3d2a22, hullDark: 0x241611, deck: 0x6b4a2f, trim: 0x120d0a, sail: 0x8f1f1f, sailShade: 0x6a1414, flag: 0xb01717, wood: 0x3a2a1e }
    : { hull: 0x7a4a28, hullDark: 0x4f2f18, deck: 0xc9a86e, trim: 0x2a1a10, sail: 0xf0e6cf, sailShade: 0xd8c9a6, flag: 0x1f66c4, wood: 0x5a3c22 };

  const wood = woodSetFor(variant);
  const mat = {
    hull: new THREE.MeshStandardMaterial({
      map: cloneRepeat(wood.hull.map, 2, 1),
      roughnessMap: cloneRepeat(wood.hull.rough, 2, 1),
      color: 0xffffff, roughness: 0.85, flatShading: true,
    }),
    hullDark: new THREE.MeshStandardMaterial({
      map: cloneRepeat(wood.hull.map, 2, 1),
      color: palette.hullDark, roughness: 0.9, flatShading: true,
    }),
    deck: new THREE.MeshStandardMaterial({
      map: cloneRepeat(wood.deck.map, 1, 5),
      roughnessMap: cloneRepeat(wood.deck.rough, 1, 5),
      color: 0xffffff, roughness: 0.8, flatShading: true,
    }),
    trim: new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.7, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({
      map: cloneRepeat(wood.timber.map, 1, 2),
      color: 0xffffff, roughness: 0.85, flatShading: true,
    }),
    sail: new THREE.MeshStandardMaterial({ color: palette.sail, roughness: 0.9, side: THREE.DoubleSide }),
    sailShade: new THREE.MeshStandardMaterial({ color: palette.sailShade, roughness: 0.9, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.4, metalness: 0.7, flatShading: true }),
    flag: new THREE.MeshStandardMaterial({ color: palette.flag, roughness: 0.7, side: THREE.DoubleSide }),
  };

  const ship = new THREE.Group();
  ship.name = `PirateShip.${variant}`;

  // ---- hull ----
  const hull = new THREE.Mesh(shapeHull(5.2, 3.2, 16), mat.hull);
  hull.position.y = 0.4;
  ship.add(hull);

  // waterline stripe / lower hull
  const lower = new THREE.Mesh(shapeHull(5.25, 1.6, 15.6), mat.hullDark);
  lower.position.y = -0.6;
  ship.add(lower);

  // ---- deck ----
  const deck = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.3, 13.6), mat.deck);
  deck.position.y = 2.0;
  ship.add(deck);

  // gunwale rails
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.7, 12.8), mat.trim);
    rail.position.set(side * 2.35, 2.35, 0.4);
    ship.add(rail);
  }

  // raised stern castle (quarterdeck)
  const castle = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.5, 3.6), mat.wood);
  castle.position.set(0, 2.85, 5.4);
  ship.add(castle);
  const castleRail = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.5, 0.3), mat.trim);
  castleRail.position.set(0, 3.7, 3.7);
  ship.add(castleRail);

  // small bow forecastle
  const fore = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 2.2), mat.wood);
  fore.position.set(0, 2.55, -5.4);
  ship.add(fore);

  // bowsprit
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 5, 6), mat.wood);
  bowsprit.rotation.x = Math.PI / 2.35;
  bowsprit.position.set(0, 2.6, -8.4);
  ship.add(bowsprit);

  // ---- cannons + gun ports ----
  ship.userData.muzzles = { port: [], starboard: [] };
  const cannonZs = [-2.4, 0.2, 2.8];
  for (const side of [-1, 1]) {
    for (const z of cannonZs) {
      const port = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.7), mat.trim);
      port.position.set(side * 2.5, 1.5, z);
      ship.add(port);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.5, 8), mat.metal);
      cannon.rotation.z = Math.PI / 2;
      cannon.position.set(side * 2.75, 1.55, z);
      ship.add(cannon);
      const muzzle = new THREE.Vector3(side * 3.3, 1.55, z);
      (side < 0 ? ship.userData.muzzles.port : ship.userData.muzzles.starboard).push(muzzle);
    }
  }

  // ---- masts + sails ----
  const masts = [
    { x: 0, z: -2.6, height: 12, sailW: 5.2, sailH: 5.0, main: false },
    { x: 0, z: 1.4, height: 15, sailW: 6.2, sailH: 6.4, main: true },
  ];
  ship.userData.sails = [];
  for (const m of masts) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, m.height, 8), mat.wood);
    mast.position.set(m.x, 2 + m.height / 2, m.z);
    ship.add(mast);

    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, m.sailW + 1, 6), mat.wood);
    yard.rotation.z = Math.PI / 2;
    const sailY = 2 + m.height * 0.66;
    yard.position.set(m.x, sailY + m.sailH / 2, m.z);
    ship.add(yard);

    const sail = new THREE.Mesh(billowSail(m.sailW, m.sailH), mat.sail);
    sail.position.set(m.x, sailY, m.z + 0.2);
    ship.add(sail);
    ship.userData.sails.push(sail);

    // lower stripe sail band for detail
    const band = new THREE.Mesh(new THREE.PlaneGeometry(m.sailW, m.sailH * 0.22), mat.sailShade);
    band.position.set(m.x, sailY - m.sailH * 0.3, m.z + 0.22);
    ship.add(band);

    if (m.main) {
      // flag on top
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.1), mat.flag);
      flag.position.set(0.9, 2 + m.height + 0.4, m.z);
      ship.add(flag);
      ship.userData.flag = flag;
    }
  }

  ship.traverse((n) => {
    if (n.isMesh) {
      n.castShadow = true;
      n.receiveShadow = true;
    }
  });

  return ship;
}
