import * as THREE from 'three';
import { GeneralVehicleMotionController } from '../modules/actor-motion/GeneralVehicleMotionController.js';
import { GeneralObjectModelController } from '../modules/actor-motion/GeneralObjectModelController.js';
import { HealthBarView } from '../modules/world/object/HealthBarView.js';
import { DEFAULT_WORLD_BASIS } from '../modules/math/WorldBasis.js';
import { clamp } from '../modules/math/ScalarUtils.js';
import { createBoatVisual } from './BoatVisualFactory.js';

const BASIS = DEFAULT_WORLD_BASIS;
const PLAY_RADIUS = 690;
const GROUND_LEVEL = -2.2; // water shallower than this counts as land

let FOAM_TEXTURE = null;
function foamTexture() {
  if (FOAM_TEXTURE) return FOAM_TEXTURE;
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(230,245,255,0.4)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  FOAM_TEXTURE = new THREE.CanvasTexture(c);
  return FOAM_TEXTURE;
}

export class Boat {
  constructor({
    scene,
    variant = 'player',
    isPlayer = false,
    position = new THREE.Vector3(),
    yaw = 0,
    tuning = {},
  }) {
    this.scene = scene;
    this.isPlayer = isPlayer;
    this.variant = variant;
    this.alive = true;
    this.sinking = false;
    this.dead = false;
    this.grounded = false;
    this.sinkTime = 0;

    this.motion = new GeneralVehicleMotionController({
      acceleration: tuning.acceleration ?? (isPlayer ? 30 : 24),
      maxSpeed: tuning.maxSpeed ?? (isPlayer ? 48 : 36),
      damping: 0.7,
      brakeDamping: 3.2,
      steerYawRate: tuning.steerYawRate ?? 2.3,
      rotateYawRate: 0,
      instantMotion: false,
      maxLeftRightBank: 0.2,
      maxForwardBackwardBank: 0.06,
      bankLag: 0.28,
      basis: BASIS,
    });
    this.motion.reset({ position: position.clone(), velocity: new THREE.Vector3(), pathYaw: yaw });

    this.group = createBoatVisual(variant);
    scene.add(this.group);
    this.model = new GeneralObjectModelController({
      model: this.group,
      localForward: '-z',
      basis: BASIS,
      keepBasisUp: false,
    });

    // wake foam pool
    this.wake = new THREE.Group();
    scene.add(this.wake);
    this._foamPool = [];
    this._foamSpawnTimer = 0;

    if (!isPlayer) {
      this.healthBar = new HealthBarView({ upOffset: 12, width: 12, height: 1.1, fillWidth: 11, basis: BASIS });
      this.healthBar.group.scale.setScalar(1.1);
      scene.add(this.healthBar.group);
    }

    this.controls = { forward: 0, backward: 0, steerLeft: 0, steerRight: 0, brake: false };
    this._sailPhase = Math.random() * Math.PI * 2;
  }

  get position() {
    return this.motion.position;
  }

  get speed() {
    return this.motion.velocity.length();
  }

  // Body frame from heading only (used for aiming broadsides / camera).
  headingFrame() {
    return BASIS.yawPitchRollFrame(this.motion.bodyYaw, 0, 0);
  }

  setControls(c) {
    Object.assign(this.controls, c);
  }

  kill() {
    if (this.sinking) return;
    this.alive = false;
    this.sinking = true;
    this.sinkTime = 0;
    this.controls = { forward: 0, backward: 0, steerLeft: 0, steerRight: 0, brake: true };
    if (this.healthBar) this.healthBar.group.visible = false;
  }

  update(dt, ocean, world) {
    this.grounded = false;

    if (this.sinking) {
      this._updateSinking(dt, ocean);
      return;
    }

    const prev = this.motion.position.clone();
    const intent = this.motion.planMovement({
      forward: this.controls.forward,
      backward: this.controls.backward,
      steerLeft: this.controls.steerLeft,
      steerRight: this.controls.steerRight,
      brake: this.controls.brake,
      deltaSeconds: dt,
      commit: false,
    });

    let resolved = null;
    const nx = intent.position.x;
    const nz = intent.position.z;

    // land / shallow collision -> stop and push toward deeper water
    if (world.heightAt(nx, nz) > GROUND_LEVEL) {
      this.grounded = true;
      const e = 4;
      const hgx = world.heightAt(prev.x + e, prev.z) - world.heightAt(prev.x - e, prev.z);
      const hgz = world.heightAt(prev.x, prev.z + e) - world.heightAt(prev.x, prev.z - e);
      const push = new THREE.Vector3(-hgx, 0, -hgz);
      if (push.lengthSq() < 1e-4) push.set(prev.x, 0, prev.z).multiplyScalar(-1);
      push.normalize().multiplyScalar(2.2);
      const pos = prev.clone().add(push);
      const vel = intent.velocity.clone().multiplyScalar(-0.25);
      resolved = { position: pos, velocity: vel };
    } else {
      // keep inside the play area
      const r = Math.hypot(nx, nz);
      if (r > PLAY_RADIUS) {
        const pos = intent.position.clone().multiplyScalar(PLAY_RADIUS / r);
        const vel = intent.velocity.clone().multiplyScalar(0.3);
        resolved = { position: pos, velocity: vel };
      }
    }

    const state = this.motion.commitMovement(intent, resolved);

    // --- buoyancy: sit on the animated ocean, tilt with the wave slope ---
    const x = state.position.x;
    const z = state.position.z;
    const waveH = ocean.heightAt(x, z);
    const hf = this.headingFrame();
    const d = 4.0;
    const hF = ocean.heightAt(x + hf.forward.x * d, z + hf.forward.z * d);
    const hB = ocean.heightAt(x - hf.forward.x * d, z - hf.forward.z * d);
    const hR = ocean.heightAt(x + hf.right.x * d, z + hf.right.z * d);
    const hL = ocean.heightAt(x - hf.right.x * d, z - hf.right.z * d);
    const wavePitch = clamp((hF - hB) / (2 * d), -0.3, 0.3) * 0.8;
    const waveRoll = clamp((hL - hR) / (2 * d), -0.3, 0.3) * 0.8;

    const frame = BASIS.yawPitchRollFrame(
      this.motion.bodyYaw,
      this.motion.bodyPitch + wavePitch,
      this.motion.bodyRoll + waveRoll
    );
    const drawPos = new THREE.Vector3(x, waveH + 0.2, z);
    this.model.step(drawPos, frame);

    this._animateRig(dt);
    this._updateWake(dt, drawPos, hf, waveH);
  }

  _animateRig(dt) {
    this._sailPhase += dt * 1.5;
    const flutter = Math.sin(this._sailPhase) * 0.06;
    if (this.group.userData.flag) {
      this.group.userData.flag.rotation.y = flutter * 3;
      this.group.userData.flag.scale.x = 1 + flutter;
    }
    for (const sail of this.group.userData.sails ?? []) {
      sail.scale.z = 1 + flutter * 0.5;
    }
  }

  _spawnFoam(pos) {
    let sprite = this._foamPool.find((s) => !s.visible);
    if (!sprite) {
      if (this._foamPool.length > 26) return;
      sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: foamTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.8,
      }));
      this.wake.add(sprite);
      this._foamPool.push(sprite);
    }
    sprite.visible = true;
    sprite.position.copy(pos);
    sprite.userData.age = 0;
    sprite.userData.life = 1.4;
    sprite.userData.scale0 = 3 + Math.random() * 2;
    sprite.material.opacity = 0.75;
  }

  _updateWake(dt, drawPos, hf, waveH) {
    const spd = this.speed;
    if (spd > 4) {
      this._foamSpawnTimer -= dt;
      if (this._foamSpawnTimer <= 0) {
        this._foamSpawnTimer = 0.05;
        const stern = drawPos.clone().addScaledVector(hf.forward, -7).setY(waveH + 0.3);
        stern.x += (Math.random() - 0.5) * 3;
        stern.z += (Math.random() - 0.5) * 3;
        this._spawnFoam(stern);
      }
    }
    for (const s of this._foamPool) {
      if (!s.visible) continue;
      s.userData.age += dt;
      const t = s.userData.age / s.userData.life;
      if (t >= 1) { s.visible = false; continue; }
      const sc = s.userData.scale0 * (1 + t * 1.6);
      s.scale.set(sc, sc, 1);
      s.material.opacity = 0.75 * (1 - t);
    }
  }

  _updateSinking(dt, ocean) {
    this.sinkTime += dt;
    const x = this.motion.position.x;
    const z = this.motion.position.z;
    const waveH = ocean.heightAt(x, z);
    const sink = Math.min(this.sinkTime * 2.2, 14);
    this.group.position.set(x, waveH + 0.2 - sink, z);
    this.group.rotation.z += dt * 0.25;
    this.group.rotation.x += dt * 0.12;
    for (const s of this._foamPool) s.visible = false;
    if (this.sinkTime > 5) this.dead = true;
  }

  updateHealthBar(camera, current, max) {
    if (!this.healthBar || this.sinking) return;
    this.healthBar.step({
      position: this.group.position,
      cameraQuaternion: camera.quaternion,
      current,
      max,
      visible: this.alive,
    });
  }

  dispose() {
    this.scene.remove(this.group);
    this.scene.remove(this.wake);
    if (this.healthBar) this.scene.remove(this.healthBar.group);
  }
}
