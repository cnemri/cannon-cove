import * as THREE from 'three';

// ---------------------------------------------------------------------------
// ProceduralTextures — a small, mathematically grounded texture foundry.
//
// Everything here is built from one primitive: a smooth 2D *value-noise* field
// and its fractal sum (fBm). From that single tool we synthesise the natural
// textures the game needs — wood grain, beach sand and cumulus clouds — by
// modelling the physics/geometry that actually produces each pattern:
//
//   • wood   : annual growth rings  ->  a periodic function of radius that a
//              saw-cut turns into near-parallel wavy bands, warped by turbulence.
//   • sand   : a granular medium    ->  broadband noise (many octaves) plus a
//              low-frequency tonal drift and faint wind ripples (a sine grating).
//   • clouds : condensed vapour     ->  fBm density thresholded against a radial
//              falloff, giving self-similar cauliflower edges.
//
// All generators are deterministic given a seed, so worlds stay reproducible.
// ---------------------------------------------------------------------------

// Deterministic 2D hash in [0,1). Two large irrational-ish constants decorrelate
// the lattice; the seed shifts the whole field.
function hash2(ix, iy, seed) {
  const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 0.113) * 43758.5453;
  return s - Math.floor(s);
}

// Quintic smootherstep 6t^5-15t^4+10t^3 — C2 continuous, so fBm has no visible
// lattice creases (the usual cubic smoothstep leaves faint second-derivative seams).
function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// Bilinearly-interpolated value noise on the integer lattice. Range [0,1].
function valueNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fade(fx);
  const v = fade(fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (
    a * (1 - u) * (1 - v) +
    b * u * (1 - v) +
    c * (1 - u) * v +
    d * u * v
  );
}

// Fractal Brownian motion: sum octaves at geometrically rising frequency
// (lacunarity) and falling amplitude (gain). Normalised to [0,1].
export function fbm(x, y, { octaves = 5, lacunarity = 2, gain = 0.5, seed = 0 } = {}) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 17.13);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

// Turbulence — |fBm| style ridged sum. Absolute value of a signed noise makes
// sharp valleys (creases), the signature of turbulent / veiny structure.
function turbulence(x, y, { octaves = 5, lacunarity = 2, gain = 0.5, seed = 0 } = {}) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * Math.abs(valueNoise(x * freq, y * freq, seed + o * 9.7) * 2 - 1);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function toRGB(hex) {
  return { r: (hex >> 16) & 255, g: (hex >> 8) & 255, b: hex & 255 };
}

function finishTexture(canvas, { repeat = 1, srgb = true, aniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeat !== 1) tex.repeat.set(repeat, repeat);
  tex.anisotropy = aniso;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// WOOD
//
// A tree lays down one light (spring) + dark (summer) band per year, so density
// is a periodic function of the radius r from the pith. A plank is a planar slice
// through that cylinder, which renders the rings as gently curved, near-parallel
// stripes. We model the plank directly:
//
//   ring(u,v) = |sin( 2π · f · ( r(u,v) + T·turb(u,v) ) )|
//
// where r is a large-radius distance (so bands are almost straight), T warps the
// bands with turbulence to break the mechanical regularity, and a fine
// high-frequency streak term adds the longitudinal grain fibres.
// Returns { map, rough } where `rough` is a roughness map (dark late-wood is
// slightly glossier than porous early-wood).
// ---------------------------------------------------------------------------
export function makeWoodTexture({
  size = 256,
  light = 0x9c7b4a,
  dark = 0x5f4326,
  ringFreq = 7,
  ringSharp = 1.6,
  turbAmp = 0.9,
  grainAmp = 0.28,
  seed = 7,
  // Off-plank pith location (in normalised units) sets how curved the rings are.
  pithX = -0.35,
  pithY = 2.6,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rough = document.createElement('canvas');
  rough.width = rough.height = size;
  const rctx = rough.getContext('2d');
  const rimg = rctx.createImageData(size, size);

  const cL = toRGB(light);
  const cD = toRGB(dark);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const v = py / size;
      // radius from an off-canvas pith -> nearly-parallel, gently arced rings
      const dx = u - pithX;
      const dy = v - pithY;
      const r = Math.sqrt(dx * dx + dy * dy);
      // turbulence warps the ring radius (knots, wander)
      const warp = turbulence(u * 3.1, v * 3.1, { octaves: 4, seed }) - 0.5;
      const ringArg = (r + warp * turbAmp) * ringFreq;
      let ring = Math.abs(Math.sin(ringArg * Math.PI));
      ring = Math.pow(ring, ringSharp); // sharpen late-wood lines
      // longitudinal fibre grain: stretched high-freq noise running along u
      const grain = (valueNoise(u * 220, v * 8, seed + 4) - 0.5) * grainAmp;
      const t = Math.min(1, Math.max(0, ring + grain));

      const i = (py * size + px) * 4;
      img.data[i] = mix(cL.r, cD.r, t);
      img.data[i + 1] = mix(cL.g, cD.g, t);
      img.data[i + 2] = mix(cL.b, cD.b, t);
      img.data[i + 3] = 255;

      // dense late-wood (t high) is a touch smoother/darker in roughness
      const rr = Math.round(mix(235, 165, t));
      rimg.data[i] = rr;
      rimg.data[i + 1] = rr;
      rimg.data[i + 2] = rr;
      rimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return {
    map: finishTexture(canvas, { srgb: true }),
    rough: finishTexture(rough, { srgb: false }),
  };
}

// ---------------------------------------------------------------------------
// SAND
//
// Beach sand is a granular medium: its albedo is broadband noise (grains of every
// size => many octaves) riding on a slow tonal drift, plus faint wind/wave ripples
// modelled as a low-amplitude sine grating rotated to the prevailing direction.
// ---------------------------------------------------------------------------
export function makeSandTexture({
  size = 256,
  base = 0xcbb68a,
  light = 0xe6d6ad,
  dark = 0x9c855c,
  rippleFreq = 26,
  rippleAmp = 0.12,
  rippleAngle = 0.6,
  seed = 12,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const cB = toRGB(base);
  const cL = toRGB(light);
  const cD = toRGB(dark);
  const ca = Math.cos(rippleAngle);
  const sa = Math.sin(rippleAngle);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const v = py / size;
      // slow tonal drift across the beach
      const drift = fbm(u * 3, v * 3, { octaves: 3, seed });
      // fine grain speckle (high frequency, near-white noise)
      const grain = valueNoise(u * 300, v * 300, seed + 2);
      // ripples: sine grating along a rotated axis, jittered by noise so crests wander
      const axis = u * ca + v * sa;
      const rippleJitter = fbm(u * 5, v * 5, { octaves: 2, seed: seed + 5 }) * 0.4;
      const ripple = 0.5 + 0.5 * Math.sin((axis * rippleFreq + rippleJitter) * Math.PI * 2);

      let t = drift * 0.6 + (grain - 0.5) * 0.5 + (ripple - 0.5) * rippleAmp + 0.2;
      t = Math.min(1, Math.max(0, t));
      // blend dark->base->light across the tonal range
      let r;
      let g;
      let b;
      if (t < 0.5) {
        const k = t / 0.5;
        r = mix(cD.r, cB.r, k);
        g = mix(cD.g, cB.g, k);
        b = mix(cD.b, cB.b, k);
      } else {
        const k = (t - 0.5) / 0.5;
        r = mix(cB.r, cL.r, k);
        g = mix(cB.g, cL.g, k);
        b = mix(cB.b, cL.b, k);
      }
      const i = (py * size + px) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTexture(canvas, { srgb: true });
}

// ---------------------------------------------------------------------------
// CLOUDS
//
// A cumulus puff is condensed vapour: density is an fBm field (self-similar,
// hence the cauliflower silhouette), and we only keep density above a threshold,
// multiplied by a radial falloff so the puff is finite and fades at its edge.
// A cheap top-lit gradient (brighter toward the sun-up direction, cooler and
// greyer at the base) gives volume without a raymarch. Returns an RGBA sprite.
// ---------------------------------------------------------------------------
export function makeCloudTexture({
  size = 256,
  seed = 3,
  threshold = 0.42,
  softness = 0.34,
  topLight = 0xffffff,
  baseShade = 0xbcc6d4,
  warp = 0.35,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const cT = toRGB(topLight);
  const cB = toRGB(baseShade);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const v = py / size;
      const cx = u - 0.5;
      const cy = v - 0.5;
      // radial falloff: 1 at centre, 0 at radius ~0.5 (squashed vertically so
      // clouds are wider than tall, like real cumulus)
      const rad = Math.sqrt(cx * cx * 1.1 + cy * cy * 2.3);
      const fall = Math.max(0, 1 - rad * 2);

      // domain-warped fBm density for organic, non-repeating lumps
      const wx = fbm(u * 3, v * 3, { octaves: 2, seed: seed + 11 }) - 0.5;
      const wy = fbm(u * 3, v * 3, { octaves: 2, seed: seed + 23 }) - 0.5;
      const d = fbm(u * 4 + wx * warp * 4, v * 4 + wy * warp * 4, { octaves: 6, seed });

      const density = d * fall;
      // smooth threshold -> soft but defined edges
      let alpha = (density - threshold) / softness;
      alpha = Math.min(1, Math.max(0, alpha));
      alpha = alpha * alpha * (3 - 2 * alpha); // smoothstep

      // vertical shading: top (small v) catches light, base (large v) in shadow
      const lit = 1 - v; // 1 at top, 0 at bottom
      const shade = Math.min(1, Math.max(0, lit * 0.7 + density * 0.5));

      const i = (py * size + px) * 4;
      img.data[i] = mix(cB.r, cT.r, shade);
      img.data[i + 1] = mix(cB.g, cT.g, shade);
      img.data[i + 2] = mix(cB.b, cT.b, shade);
      img.data[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
