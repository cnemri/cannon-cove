import * as THREE from 'three';
import { clamp, fract, lerp } from '../../math/ScalarUtils.js';
import { DEFAULT_WORLD_BASIS } from '../../math/WorldBasis.js';

export class NaturalTerrainSampler {
  constructor({
    baseHeight = 0,
    undulation = 3.6,
    hillFrequency = 1,
    colorHeightThreshold = 2.1,
    normalStep = 0.2,
    basis = DEFAULT_WORLD_BASIS,
  }) {
    this.baseHeight = baseHeight;
    this.undulation = undulation;
    this.hillFrequency = hillFrequency;
    this.colorHeightThreshold = colorHeightThreshold;
    this.normalStep = normalStep;
    this.basis = basis;
  }

  heightAt(right, forward) {
    const baseHeight = this.baseHeight;
    const undulation = this.undulation;
    const hillFrequency = this.hillFrequency;
    const hillA = Math.sin(right * 0.055 * hillFrequency)
      * Math.cos(forward * 0.047 * hillFrequency)
      * (2.2 / 3.6);
    const hillB = Math.sin((right + forward) * 0.022 * hillFrequency)
      * (1.4 / 3.6);
    return baseHeight + (hillA + hillB) * undulation;
  }

  normalAt(right, forward, step = this.normalStep) {
    const epsilon = Math.max(0.0001, step);
    const rightHigh = this.heightAt(right + epsilon, forward);
    const rightLow = this.heightAt(right - epsilon, forward);
    const forwardHigh = this.heightAt(right, forward + epsilon);
    const forwardLow = this.heightAt(right, forward - epsilon);

    return this.basis.surfaceNormalFromSlopes(
      (rightHigh - rightLow) / (2 * epsilon),
      (forwardHigh - forwardLow) / (2 * epsilon)
    );
  }

  colorAt(right, forward) {
    const height = this.heightAt(right, forward);
    const color = new THREE.Color(height > this.colorHeightThreshold ? 0x8fa55f : 0x639b4f);
    const tint = Math.sin(right * 12.9898 + forward * 78.233) * 43758.5453;
    const noise = tint - Math.floor(tint);
    color.offsetHSL((noise - 0.5) * 0.03, (noise - 0.45) * 0.035, (noise - 0.5) * 0.05);
    return color;
  }

  sample(right, forward) {
    const height = this.heightAt(right, forward);
    return {
      height,
      normal: this.normalAt(right, forward),
      color: this.colorAt(right, forward),
    };
  }
}

export class RoadTerrainSampler {
  constructor({
    seed = 2026,
    roadHalfWidth = 6,
    roadSegments = [],
    roadHeight = 0,
    roadFlatnessAtHalfWidth = 0.8,
    largeWaveScale = 0.05,
    largeWaveAmp = 1.45,
    midNoiseScale = 0.12,
    midNoiseAmp = 1.15,
    normalStep = 0.2,
    basis = DEFAULT_WORLD_BASIS,
  }) {
    this.seed = seed;
    this.roadHalfWidth = roadHalfWidth;
    this.roadHeight = roadHeight;
    this.roadFlatnessAtHalfWidth = roadFlatnessAtHalfWidth;
    this.roadSegmentCache = [];

    const sourceSegments = Array.isArray(roadSegments) ? roadSegments : [];
    for (const segment of sourceSegments) {
      const start = segment.start;
      const end = segment.end;
      const deltaRight = end.right - start.right;
      const deltaForward = end.forward - start.forward;
      const lengthSq = deltaRight * deltaRight + deltaForward * deltaForward;
      if (lengthSq <= 1e-8) continue;

      this.roadSegmentCache.push({
        start: { right: start.right, forward: start.forward },
        end: { right: end.right, forward: end.forward },
        deltaRight,
        deltaForward,
        lengthSq,
      });
    }

    this.largeWaveScale = largeWaveScale;
    this.largeWaveAmp = largeWaveAmp;

    this.midNoiseScale = midNoiseScale;
    this.midNoiseAmp = midNoiseAmp;

    this.normalStep = normalStep;
    this.basis = basis;
  }

  hash2D(right, forward, seedOffset = 0) {
    const seed = this.seed + seedOffset;
    return fract(Math.sin(right * 127.1 + forward * 311.7 + seed * 101.3) * 43758.5453123);
  }

  noise2D(right, forward, seedOffset = 0) {
    const rightIndex = Math.floor(right);
    const forwardIndex = Math.floor(forward);
    const rightFrac = right - rightIndex;
    const forwardFrac = forward - forwardIndex;

    const rightBlend = rightFrac * rightFrac * (3 - 2 * rightFrac);
    const forwardBlend = forwardFrac * forwardFrac * (3 - 2 * forwardFrac);

    const a = this.hash2D(rightIndex, forwardIndex, seedOffset);
    const b = this.hash2D(rightIndex + 1, forwardIndex, seedOffset);
    const c = this.hash2D(rightIndex, forwardIndex + 1, seedOffset);
    const d = this.hash2D(rightIndex + 1, forwardIndex + 1, seedOffset);

    const rightLow = a + (b - a) * rightBlend;
    const rightHigh = c + (d - c) * rightBlend;
    return (rightLow + (rightHigh - rightLow) * forwardBlend) * 2 - 1;
  }

  distanceToRoad(right, forward) {
    let nearestSq = Infinity;
    for (const segment of this.roadSegmentCache) {
      const relativeRight = right - segment.start.right;
      const relativeForward = forward - segment.start.forward;
      const t = clamp(
        (relativeRight * segment.deltaRight + relativeForward * segment.deltaForward) / segment.lengthSq,
        0,
        1
      );
      const nearestRight = segment.start.right + segment.deltaRight * t;
      const nearestForward = segment.start.forward + segment.deltaForward * t;
      const distRight = right - nearestRight;
      const distForward = forward - nearestForward;
      nearestSq = Math.min(nearestSq, distRight * distRight + distForward * distForward);
    }
    return Math.sqrt(nearestSq);
  }

  roadFlatnessAt(right, forward) {
    const distanceRatio = this.distanceToRoad(right, forward) / this.roadHalfWidth;
    return this.roadFlatnessAtHalfWidth ** (distanceRatio * distanceRatio);
  }

  heightAt(right, forward) {
    const roadFlatness = this.roadFlatnessAt(right, forward);
    const largeWave =
      Math.sin(right * this.largeWaveScale) * this.largeWaveAmp
      + Math.cos(forward * this.largeWaveScale) * this.largeWaveAmp;
    const midNoise = this.noise2D(right * this.midNoiseScale, forward * this.midNoiseScale, 31) * this.midNoiseAmp;
    const terrainHeight = largeWave + midNoise;
    return lerp(terrainHeight, this.roadHeight, roadFlatness);
  }

  normalAt(right, forward, step = this.normalStep) {
    const e = Math.max(0.0001, step);
    const rightHigh = this.heightAt(right + e, forward);
    const rightLow = this.heightAt(right - e, forward);
    const forwardHigh = this.heightAt(right, forward + e);
    const forwardLow = this.heightAt(right, forward - e);

    return this.basis.surfaceNormalFromSlopes(
      (rightHigh - rightLow) / (2 * e),
      (forwardHigh - forwardLow) / (2 * e)
    );
  }

  colorAt(right, forward) {
    const roadFlatness = this.roadFlatnessAt(right, forward);
    const colorNoise = this.noise2D(right * 0.21 + 13, forward * 0.21 - 5, 103) * 0.08;
    return {
      r: 0.2 + roadFlatness * 0.25 + colorNoise,
      g: 0.3 + roadFlatness * 0.18 + colorNoise * 0.6,
      b: 0.15 + roadFlatness * 0.2 + colorNoise * 0.35,
    };
  }

  sample(right, forward) {
    const height = this.heightAt(right, forward);
    return {
      height,
      normal: this.normalAt(right, forward),
      color: this.colorAt(right, forward),
    };
  }
}

export class ArchipelagoTerrainSampler {
  constructor({
    seed = 20260424,
    normalStep = 1.2,
    seaLevel = 0,
    underwaterFloorDrop = 18,
    shorelineBlend = 10,
    islands = null,
    basis = DEFAULT_WORLD_BASIS,
  }) {
    this.seed = seed;
    this.normalStep = normalStep;
    this.seaLevel = seaLevel;
    this.underwaterFloorDrop = underwaterFloorDrop;
    this.shorelineBlend = Math.max(0.001, shorelineBlend);
    this.basis = basis;
    this.islands = islands ?? [
      { right: -285, forward: -250, radiusRight: 180, radiusForward: 170, height: 64 },
      { right: -110, forward: -70, radiusRight: 240, radiusForward: 225, height: 94 },
      { right: 115, forward: 90, radiusRight: 255, radiusForward: 205, height: 112 },
      { right: 245, forward: -165, radiusRight: 200, radiusForward: 185, height: 82 },
      { right: 15, forward: -280, radiusRight: 200, radiusForward: 150, height: 56 },
    ];
  }

  hash2D(right, forward, seedOffset = 0) {
    const seed = this.seed + seedOffset;
    return fract(Math.sin(right * 127.1 + forward * 311.7 + seed * 0.017) * 43758.5453123);
  }

  noise2D(right, forward, seedOffset = 0) {
    const rightIndex = Math.floor(right);
    const forwardIndex = Math.floor(forward);
    const rightFrac = right - rightIndex;
    const forwardFrac = forward - forwardIndex;
    const rightBlend = rightFrac * rightFrac * (3 - 2 * rightFrac);
    const forwardBlend = forwardFrac * forwardFrac * (3 - 2 * forwardFrac);

    const a = this.hash2D(rightIndex, forwardIndex, seedOffset);
    const b = this.hash2D(rightIndex + 1, forwardIndex, seedOffset);
    const c = this.hash2D(rightIndex, forwardIndex + 1, seedOffset);
    const d = this.hash2D(rightIndex + 1, forwardIndex + 1, seedOffset);

    const rightLow = lerp(a, b, rightBlend);
    const rightHigh = lerp(c, d, rightBlend);
    return lerp(rightLow, rightHigh, forwardBlend) * 2 - 1;
  }

  fbm(right, forward, octaves = 4, lacunarity = 2, gain = 0.5, seedOffset = 0) {
    let amplitude = 1;
    let frequency = 1;
    let sum = 0;
    let normalization = 0;

    for (let index = 0; index < octaves; index += 1) {
      sum += this.noise2D(right * frequency, forward * frequency, seedOffset + index * 37) * amplitude;
      normalization += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }

    return normalization > 0 ? sum / normalization : 0;
  }

  islandContribution(right, forward, island) {
    const dRight = (right - island.right) / island.radiusRight;
    const dForward = (forward - island.forward) / island.radiusForward;
    const falloff = Math.exp(-(dRight * dRight + dForward * dForward) * 2.4);
    return island.height * falloff;
  }

  rawHeightAt(right, forward) {
    let landMass = -22;
    for (const island of this.islands) {
      landMass += this.islandContribution(right, forward, island);
    }

    const spineMask = Math.exp(-(((right - 28) * (right - 28)) / 32000 + ((forward + 12) * (forward + 12)) / 92000));
    const spineNoise = this.fbm(right * 0.016, forward * 0.012, 5, 2, 0.55, 91);
    landMass += spineMask * (58 + spineNoise * 28);

    const coastalNoise = this.fbm(right * 0.0052, forward * 0.0052, 4, 2, 0.55, 23) * 12;
    const ruggedMask = clamp((landMass + 12) / 90, 0, 1);
    const ruggedDetail = this.fbm(right * 0.021, forward * 0.021, 4, 2.1, 0.52, 147) * 10;

    return landMass + coastalNoise + ruggedDetail * ruggedMask;
  }

  heightAt(right, forward) {
    const rawHeight = this.rawHeightAt(right, forward);
    if (rawHeight >= this.seaLevel) return rawHeight;

    const submergedDepth = this.seaLevel - rawHeight;
    const floorDrop = this.underwaterFloorDrop * clamp(submergedDepth / this.shorelineBlend, 0, 1);
    return rawHeight - floorDrop;
  }

  normalAt(right, forward, step = this.normalStep) {
    const epsilon = Math.max(0.2, step);
    const rightHigh = this.heightAt(right + epsilon, forward);
    const rightLow = this.heightAt(right - epsilon, forward);
    const forwardHigh = this.heightAt(right, forward + epsilon);
    const forwardLow = this.heightAt(right, forward - epsilon);
    return this.basis.surfaceNormalFromSlopes(
      (rightHigh - rightLow) / (2 * epsilon),
      (forwardHigh - forwardLow) / (2 * epsilon)
    );
  }

  // C1-continuous ecological banding by elevation. Rather than hard `if` cutoffs
  // (which leave visible contour lines on the mesh), each band is blended into the
  // next with smoothstep. The beach carries real physics: sand below the waterline
  // is *wet* and therefore darker and more saturated (capillary water fills the
  // pore space and drops the albedo), and faint swash ripples run along the shore.
  colorAt(right, forward) {
    const height = this.heightAt(right, forward);
    // broadband albedo grain: two octaves of noise, coarse + fine
    const colorNoise = this.fbm(right * 0.03 + 5.2, forward * 0.03 - 1.7, 2, 2, 0.5, 211) * 0.05;
    const grain = this.noise2D(right * 0.9, forward * 0.9, 401) * 0.025;
    const n = colorNoise + grain;

    // palette anchors (r,g,b in 0..1)
    const wetSand = [0.45, 0.38, 0.26];
    const drySand = [0.78, 0.71, 0.47];
    const grass = [0.28, 0.44, 0.19];
    const forest = [0.2, 0.33, 0.22];
    const rock = [0.4, 0.38, 0.36];
    const snow = [0.82, 0.85, 0.9];

    const smooth = (edge0, edge1, x) => {
      const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const blend = (a, b, t) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];

    // wet -> dry sand across the swash zone just above sea level, modulated by a
    // shore-parallel ripple grating so the tide line wanders naturally.
    const ripple = 0.5 + 0.5 * Math.sin((right + forward) * 0.35 + this.noise2D(right * 0.1, forward * 0.1, 77) * 3);
    const wetness = smooth(2.4 + ripple * 0.8, 0.0, height); // 1 at/below water, 0 up the beach
    let col = blend(drySand, wetSand, wetness);

    // sand -> grass -> forest -> rock -> snow up the slope
    col = blend(col, grass, smooth(4.0, 9.0, height));
    col = blend(col, forest, smooth(24, 34, height));
    col = blend(col, rock, smooth(68, 82, height));
    col = blend(col, snow, smooth(112, 126, height));

    return {
      r: clamp(col[0] + n, 0, 1),
      g: clamp(col[1] + n * 0.85, 0, 1),
      b: clamp(col[2] + n * 0.55, 0, 1),
    };
  }

  sample(right, forward) {
    const height = this.heightAt(right, forward);
    return {
      height,
      normal: this.normalAt(right, forward),
      color: this.colorAt(right, forward),
    };
  }
}
