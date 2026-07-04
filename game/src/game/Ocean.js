import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Ocean — a trochoidal (Gerstner) wave field.
//
// A real deep-water wave is not a simple up/down sine: each water particle
// travels a *circle*, so the surface bunches into sharp crests and spreads into
// broad flat troughs. That curve is the trochoid, and summing several of them is
// the classic Gerstner ocean model:
//
//   x' = x + Σ  Qᵢ Aᵢ Dᵢ.x cos(φᵢ)
//   z' = z + Σ  Qᵢ Aᵢ Dᵢ.y cos(φᵢ)      φᵢ = kᵢ (Dᵢ·p) + ωᵢ t
//   y' =     Σ     Aᵢ       sin(φᵢ)
//
// with steepness Qᵢ ∈ [0,1/(kᵢAᵢ)] (past that the crest self-intersects).
//
// Two extra pieces of real physics make it read as an ocean rather than a
// bedsheet:
//   • Dispersion.  In deep water phase speed depends on wavelength: ω = √(g·k).
//     Long swells roll slowly, short chop skitters — we derive every ωᵢ this way
//     instead of hand-tuning, so the whole spectrum moves in correct proportion.
//   • Whitecaps via the Jacobian.  Foam forms where the surface folds onto
//     itself, i.e. where the horizontal map (x,z)→(x',z') compresses. That is
//     exactly where the Jacobian determinant J drops toward (and below) zero, so
//     we drive foam from J — the same criterion used in film ocean rendering.
//
// The SAME wave list feeds the GPU shader (visuals) and the CPU sampleWaveHeight
// (buoyancy for boats, cannonballs, splashes), so gameplay rides the surface the
// player actually sees. The CPU uses the vertical term at the query point; the
// horizontal trochoidal shove is a small visual-only offset at these steepnesses.
// ---------------------------------------------------------------------------

// Effective gravity (world units/s²) for the dispersion relation ω = √(g·k).
// Tuned so the long swell rolls at a lively-but-legible pace for gameplay.
const GRAVITY = 34;

// Build a directional wave spectrum: geometrically spaced frequencies with an
// amplitude that falls off toward the short waves (a Phillips/PM-like tail), and
// directions fanned symmetrically about the wind so the sea has spread, not a
// single marching front.
function buildWaveSpectrum() {
  const waves = [];
  const windAngle = 0.5; // radians; prevailing wind/swell direction
  const count = 6;
  let freq = 0.013; // spatial wavenumber k of the longest swell
  let amp = 0.72;
  const spreadPattern = [0.0, 0.5, -0.4, 0.9, -0.85, 1.35];
  const steepness = 0.82; // global crest sharpness (0 flat .. ~1 cusped)

  for (let i = 0; i < count; i += 1) {
    const angle = windAngle + spreadPattern[i % spreadPattern.length];
    const dir = [Math.cos(angle), Math.sin(angle)];
    const omega = Math.sqrt(GRAVITY * freq); // deep-water dispersion
    // Cap per-wave steepness so Q·k·A ≤ 1 (no self-intersecting crests), then
    // share the budget across the spectrum.
    const q = steepness / (freq * amp * count);
    waves.push({ dir, freq, amp, speed: omega, q });
    freq *= 1.28; // lacunarity of the spectrum
    amp *= 0.76; // amplitude tail
  }
  return waves;
}

const WAVES = buildWaveSpectrum();

// CPU vertical height (buoyancy). Matches the shader's y' term exactly.
export function sampleWaveHeight(x, z, time) {
  let h = 0;
  for (const w of WAVES) {
    const phase = (x * w.dir[0] + z * w.dir[1]) * w.freq + time * w.speed;
    h += Math.sin(phase) * w.amp;
  }
  return h;
}

// Emit the unrolled GLSL that computes, in one pass, the Gerstner displacement,
// the analytic surface normal, and the folding Jacobian for foam. Unrolling from
// the JS spectrum keeps CPU and GPU provably in lock-step.
function glslGerstner() {
  let body = '';
  WAVES.forEach((w) => {
    const dx = w.dir[0].toFixed(6);
    const dy = w.dir[1].toFixed(6);
    const k = w.freq.toFixed(6);
    const a = w.amp.toFixed(6);
    const sp = w.speed.toFixed(6);
    const q = w.q.toFixed(6);
    body += `  {\n`;
    body += `    float phase = (p.x*${dx} + p.y*${dy})*${k} + t*${sp};\n`;
    body += `    float s = sin(phase); float c = cos(phase);\n`;
    body += `    float A = ${a}; float Q = ${q}; float K = ${k};\n`;
    body += `    disp.x += Q*A*${dx}*c;\n`;
    body += `    disp.z += Q*A*${dy}*c;\n`;
    body += `    disp.y += A*s;\n`;
    // analytic Gerstner normal accumulation (GPU Gems 1, ch.1)
    body += `    float WA = K*A;\n`;
    body += `    nrm.x -= ${dx}*WA*c;\n`;
    body += `    nrm.z -= ${dy}*WA*c;\n`;
    body += `    nrm.y -= Q*WA*s;\n`;
    // Jacobian of horizontal displacement: ∂disp/∂(x,z) terms use -K*Q*A*sin
    body += `    float f = Q*A*K*s;\n`;
    body += `    jxx -= ${dx}*${dx}*f;\n`;
    body += `    jzz -= ${dy}*${dy}*f;\n`;
    body += `    jxz -= ${dx}*${dy}*f;\n`;
    body += `  }\n`;
  });
  return `
    // Fills displacement, world normal and folding factor for point p at time t.
    void gerstner(vec2 p, float t, out vec3 disp, out vec3 normalOut, out float fold){
      disp = vec3(0.0);
      vec3 nrm = vec3(0.0, 1.0, 0.0);
      float jxx = 0.0, jzz = 0.0, jxz = 0.0;
${body}
      normalOut = normalize(nrm);
      // Jacobian determinant of (x,z) -> (x+disp.x, z+disp.z)
      float J = (1.0 + jxx)*(1.0 + jzz) - jxz*jxz;
      // fold in [0,1]: rises as J drops below 1 (surface compressing -> whitecap)
      fold = clamp(1.0 - J, 0.0, 1.0);
    }
  `;
}

export class Ocean {
  constructor({ size = 5200, segments = 384, sunDirection, fog }) {
    this.time = 0;
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2); // lay flat: local x,z map to world x,z

    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uOffset: { value: new THREE.Vector2(0, 0) },
      uDeep: { value: new THREE.Color(0x08304d) },
      uShallow: { value: new THREE.Color(0x1fa2b0) },
      uSky: { value: new THREE.Color(0x9fd6ff) },
      uFoam: { value: new THREE.Color(0xf4fbff) },
      uSss: { value: new THREE.Color(0x2fe6c4) }, // subsurface teal glow at crests
      uSunColor: { value: new THREE.Color(0xfff1c9) },
      uFogColor: { value: new THREE.Color(fog.color) },
      uFogNear: { value: fog.near },
      uFogFar: { value: fog.far },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      vertexShader: `
        precision highp float;
        uniform float uTime;
        uniform vec2 uOffset;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vCrest;
        varying float vFold;
        ${glslGerstner()}
        void main(){
          vec3 pos = position;
          vec2 wp = pos.xz + uOffset;
          vec3 disp; vec3 nrm; float fold;
          gerstner(wp, uTime, disp, nrm, fold);
          pos.x += disp.x;
          pos.z += disp.z;
          pos.y += disp.y;
          vNormal = nrm;
          vFold = fold;
          // crest factor: high near wave tops, used for foam + SSS
          vCrest = smoothstep(0.35, 1.05, disp.y);
          vec4 world = modelMatrix * vec4(pos, 1.0);
          vWorldPos = world.xyz;
          vWorldPos.xz = wp + disp.xz; // world-anchored displaced position
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform vec3 uDeep, uShallow, uSky, uFoam, uSss, uSunColor, uFogColor;
        uniform vec3 uSunDir;
        uniform float uFogNear, uFogFar;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vCrest;
        varying float vFold;

        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5); }
        // value noise for foam breakup
        float vnoise(vec2 p){
          vec2 i = floor(p); vec2 f = fract(p);
          f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x),
                     mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
        }

        void main(){
          vec3 N = normalize(vNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

          // base water body colour: deeper looking straight down, teal off-angle
          float depthMix = clamp(dot(N, V), 0.0, 1.0);
          vec3 base = mix(uDeep, uShallow, depthMix * 0.72 + 0.12);

          // sky reflection via fresnel
          vec3 col = mix(base, uSky, fres * 0.85);

          vec3 L = normalize(uSunDir);
          // subsurface scattering: light transmits through thin, back-lit crests.
          // Approximated with a wrapped, view-aligned term that peaks on crest
          // faces turned away from the sun toward the eye.
          float back = pow(clamp(dot(V, -L), 0.0, 1.0), 3.0);
          float sss = back * vCrest * 1.2;
          col += uSss * sss;

          // sun specular (Blinn-Phong) + soft diffuse fill
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 220.0);
          col += uSunColor * spec * 1.7;
          float diff = max(dot(N, L), 0.0);
          col += uSunColor * diff * 0.06;

          // ---- foam ----
          // physically-placed foam where the surface folds (Jacobian), plus a
          // little on the very crests; broken up with animated value noise so it
          // reads as churn rather than a painted band.
          vec2 fp = vWorldPos.xz * 0.5;
          float n = vnoise(fp) * 0.6 + vnoise(fp * 2.7 + 4.0) * 0.4;
          float foldFoam = smoothstep(0.25, 0.65, vFold);
          float crestFoam = vCrest * 0.5;
          float foam = clamp((foldFoam + crestFoam) * (0.5 + 0.5 * n), 0.0, 0.9);
          col = mix(col, uFoam, foam);

          // linear fog to blend into the sky at the horizon
          float dist = length(cameraPosition - vWorldPos);
          float fogF = clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
          col = mix(col, uFogColor, fogF);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'Ocean';
    this.mesh.renderOrder = 0;
  }

  heightAt(x, z) {
    return sampleWaveHeight(x, z, this.time);
  }

  update(dt, cameraTarget) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (cameraTarget) {
      // keep the tessellated sheet under the action; waves stay world-anchored
      const snap = 40;
      const ox = Math.round(cameraTarget.x / snap) * snap;
      const oz = Math.round(cameraTarget.z / snap) * snap;
      this.mesh.position.x = ox;
      this.mesh.position.z = oz;
      this.uniforms.uOffset.value.set(ox, oz);
    }
  }
}
