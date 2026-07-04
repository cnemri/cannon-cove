import * as THREE from 'three';
import { makeCloudTexture } from './ProceduralTextures.js';

// A small library of distinct fBm cumulus puffs. Varying the seed/threshold gives
// each cloud a different silhouette so a scattered sky never looks stamped from
// one sprite. The sun sprite reuses a soft round glow (low threshold puff).
function buildCloudTextures(count = 6) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    list.push(
      makeCloudTexture({
        size: 256,
        seed: 3 + i * 13.7,
        threshold: 0.4 + (i % 3) * 0.03,
        softness: 0.3 + (i % 2) * 0.08,
      })
    );
  }
  return list;
}

function makeSunGlowTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Sky {
  constructor(scene, { sunElevationDeg = 34, sunAzimuthDeg = 42 } = {}) {
    this.scene = scene;
    const el = THREE.MathUtils.degToRad(sunElevationDeg);
    const az = THREE.MathUtils.degToRad(sunAzimuthDeg);
    // Direction FROM the scene TOWARD the sun (used for shading + reflections).
    this.sunDirection = new THREE.Vector3(
      Math.cos(el) * Math.sin(az),
      Math.sin(el),
      Math.cos(el) * Math.cos(az)
    ).normalize();

    this._buildDome();
    this._buildSun();
    this._buildClouds();
    this._buildLights();
  }

  _buildDome() {
    const uniforms = {
      uSunDir: { value: this.sunDirection.clone() },
      uZenith: { value: new THREE.Color(0x2f7ad0) },
      uHorizon: { value: new THREE.Color(0xcfeaff) },
      uGround: { value: new THREE.Color(0x9fb9c9) },
      uSunColor: { value: new THREE.Color(0xfff2cf) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vDir;
        void main(){
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform vec3 uSunDir, uZenith, uHorizon, uGround, uSunColor;
        varying vec3 vDir;
        void main(){
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 sky = mix(uHorizon, uZenith, pow(clamp(h,0.0,1.0), 0.55));
          sky = mix(sky, uGround, clamp(-h*2.0, 0.0, 1.0));
          float d = max(dot(dir, normalize(uSunDir)), 0.0);
          // wide warm glow + tight disk
          sky += uSunColor * pow(d, 8.0) * 0.35;
          sky += uSunColor * pow(d, 220.0) * 1.2;
          sky += uSunColor * smoothstep(0.9975, 0.9992, d) * 2.0;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(6000, 32, 20), mat);
    this.dome.name = 'SkyDome';
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    this.scene.add(this.dome);
  }

  _buildSun() {
    const tex = makeSunGlowTexture();
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: 0xfff0c0,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      depthTest: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.sunGlow = new THREE.Sprite(mat);
    this.sunGlow.scale.setScalar(1400);
    this.scene.add(this.sunGlow);
  }

  _buildClouds() {
    this.clouds = new THREE.Group();
    this.clouds.name = 'Clouds';
    const textures = buildCloudTextures(6);
    const rng = (min, max) => min + Math.random() * (max - min);
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const clusterCount = 22;
    for (let i = 0; i < clusterCount; i += 1) {
      const cluster = new THREE.Group();
      const angle = rng(0, Math.PI * 2);
      const radius = rng(900, 3200);
      const height = rng(650, 1500);
      cluster.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
      const puffs = Math.floor(rng(4, 8));
      for (let p = 0; p < puffs; p += 1) {
        const mat = new THREE.SpriteMaterial({
          map: pick(textures),
          color: 0xffffff,
          transparent: true,
          opacity: rng(0.6, 0.92),
          depthWrite: false,
          fog: false,
        });
        const puff = new THREE.Sprite(mat);
        // cumulus are wider than tall; stack lower puffs bigger for a flat base
        const scale = rng(300, 660);
        puff.scale.set(scale * rng(1.3, 2.0), scale * rng(0.75, 1.0), 1);
        puff.position.set(rng(-340, 340), rng(-50, 70), rng(-170, 170));
        cluster.add(puff);
      }
      cluster.userData.drift = rng(2, 6);
      this.clouds.add(cluster);
    }
    this.scene.add(this.clouds);
  }

  _buildLights() {
    const sun = new THREE.DirectionalLight(0xfff1d0, 2.4);
    sun.position.copy(this.sunDirection).multiplyScalar(900);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const d = 380;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 50;
    sun.shadow.camera.far = 2600;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 1.2;
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);

    const hemi = new THREE.HemisphereLight(0xcfeaff, 0x2b4a5a, 0.9);
    this.scene.add(hemi);
    this.scene.add(new THREE.AmbientLight(0x4a5b66, 0.35));
  }

  // Keep the dome + sun locked around the viewer, drift clouds, aim shadows.
  update(dt, cameraPosition, followTarget) {
    this.time = (this.time ?? 0) + dt;
    this.dome.position.copy(cameraPosition);
    this.sunGlow.position.copy(cameraPosition).addScaledVector(this.sunDirection, 5200);

    for (const cluster of this.clouds.children) {
      cluster.position.x += cluster.userData.drift * dt;
      if (cluster.position.x > 3400) cluster.position.x = -3400;
    }
    this.clouds.position.x = cameraPosition.x;
    this.clouds.position.z = cameraPosition.z;

    if (followTarget) {
      this.sun.position.copy(followTarget).addScaledVector(this.sunDirection, 900);
      this.sun.target.position.copy(followTarget);
      this.sun.target.updateMatrixWorld();
    }
  }
}
