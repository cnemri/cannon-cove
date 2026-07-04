import * as THREE from 'three';
import { DEFAULT_WORLD_BASIS } from '../modules/math/WorldBasis.js';
import { RandomGenerator } from '../modules/math/RandomUtils.js';
import { CombatPlay, COMBAT_PLAY_EVENTS, COMBAT_STATES } from '../modules/gameplay/CombatPlay.js';
import { ProjectileManager } from '../modules/gameplay/combat/ProjectileManager.js';
import {
  ProjectileWeaponSystem, WEAPON_DECISIONS, WEAPON_AIM_MODES, WEAPON_TYPES,
} from '../modules/gameplay/combat/ProjectileWeaponSystem.js';
import { WeaponEffectsSystem } from '../modules/world/visual-effects/WeaponEffectsSystem.js';
import { CombatBehaviorDirector, ENEMY_BEHAVIOR_STATES } from '../modules/behavior/CombatBehaviorDirector.js';
import { NearbyAvoidanceSteering } from '../modules/behavior/NearbyAvoidanceSteering.js';
import { PoseFollowCameraRig } from '../modules/camera/PoseFollowCameraRig.js';

import { Sky } from './Sky.js';
import { Ocean } from './Ocean.js';
import { IslandWorld } from './IslandWorld.js';
import { Boat } from './Boat.js';
import { Minimap } from './Minimap.js';
import { Hud } from './Hud.js';
import { createCannonballVisual } from './CannonballVisualFactory.js';

const BASIS = DEFAULT_WORLD_BASIS;
const ENEMY_COUNT = 7;
const PLAYER_BALL_SPEED = 128;
const ENEMY_BALL_SPEED = 108;
const BALL_GRAVITY = 58;
const PLAYER_DAMAGE = 22;
const ENEMY_DAMAGE = 8;
const BROADSIDE_RANGE = 240;
const BROADSIDE_ARC = Math.cos(THREE.MathUtils.degToRad(60));

export class PirateGame {
  constructor({ scene, camera, renderer, input, minimapCanvas }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.input = input;
    this.prng = new RandomGenerator(7);

    this.sky = new Sky(scene, { sunElevationDeg: 33, sunAzimuthDeg: 46 });
    this.ocean = new Ocean({ sunDirection: this.sky.sunDirection, fog: scene.fog });
    scene.add(this.ocean.mesh);
    this.world = new IslandWorld(scene, { size: 1500, segments: 300 });

    this.effects = new WeaponEffectsSystem({ maxEffects: 48, prng: this.prng });
    this.effects.group.name = 'Effects';
    scene.add(this.effects.group);

    this.playerShots = new ProjectileManager({ basis: BASIS });
    this.enemyShots = new ProjectileManager({ basis: BASIS });

    this.cameraRig = new PoseFollowCameraRig({
      cameraOffset: { forward: -36, up: 16, right: 0 },
      lookAtOffset: { forward: 22, up: 5, right: 0 },
      speedCameraOffset: { forward: -0.18, up: 0.05, right: 0 },
      positionLag: 0.22,
      lookLag: 0.14,
      basis: BASIS,
    });

    this.hud = new Hud();
    this.minimap = new Minimap(minimapCanvas);

    this.combat = new CombatPlay({ maxHealth: 100, maxArmor: 0 });
    this.enemies = [];
    this.state = 'playing';
    this.score = 0;

    this._setupFleet();
    this.combat.startGame();
    this.hud.notify('Sink the enemy fleet!', 'info');

    // player cannon cadence via GameBlocks weapon system (drives the reload bar)
    this.playerWeapon = new ProjectileWeaponSystem({ aimMode: WEAPON_AIM_MODES.BORESIGHT, gunHeatPerShot: 0 });
    this.playerWeapon.updateWeaponConfig(WEAPON_TYPES.GUN, {
      ammo: Infinity, maxAmmo: Infinity, fireRate: 1.35, speed: PLAYER_BALL_SPEED, launchOffset: {},
    });

    this.director = new CombatBehaviorDirector({
      chaseDistance: 900, loseTargetDistance: 1000, attackDistance: 210,
      attackCooldownMs: 2100, repathIntervalMs: 400, strafeBias: 0.5, prng: this.prng, basis: BASIS,
    });
    this.avoidance = new NearbyAvoidanceSteering({
      neighborDistance: 40, separationWeight: 1.4, sideStepWeight: 1.0, maxSteering: 2.5, basis: BASIS,
    });

    this._tmp = new THREE.Vector3();
  }

  _findSpawn(minR, maxR) {
    for (let i = 0; i < 200; i += 1) {
      const a = this.prng.uniform(0, Math.PI * 2);
      const r = this.prng.uniform(minR, maxR);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (this.world.isDeepWater(x, z, 10)) return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(0, 0, maxR);
  }

  _setupFleet() {
    const playerPos = this._findSpawn(360, 430);
    this.player = new Boat({
      scene: this.scene, variant: 'player', isPlayer: true,
      position: playerPos, yaw: Math.atan2(-(-playerPos.x), -playerPos.z), // face roughly toward center
    });
    this.combat.addPlayer({ playerId: 'player', teamId: 'player', health: 100 });

    for (let i = 0; i < ENEMY_COUNT; i += 1) {
      const pos = this._findSpawn(160, 620);
      const boat = new Boat({
        scene: this.scene, variant: 'enemy', isPlayer: false,
        position: pos, yaw: this.prng.uniform(0, Math.PI * 2),
      });
      boat.id = `enemy-${i}`;
      this.enemies.push(boat);
      this.combat.addPlayer({ playerId: boat.id, teamId: 'enemy', health: 100 });
    }
  }

  // ---- target descriptors for ProjectileObject collision ----
  _enemyTargets() {
    return this.enemies
      .filter((e) => e.alive)
      .map((e) => ({ position: e.position, destroyed: !e.alive, boat: e }));
  }

  _playerTargets() {
    return [{ position: this.player.position, destroyed: !this.player.alive, boat: this.player }];
  }

  _ballisticVelocity(from, to, speed, gravity) {
    const to2 = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const dist = to2.length();
    const dir = dist > 1e-3 ? to2.clone().multiplyScalar(1 / dist) : new THREE.Vector3(0, 0, -1);
    const y = to.y - from.y;
    const s2 = speed * speed;
    const disc = s2 * s2 - gravity * (gravity * dist * dist + 2 * y * s2);
    let angle;
    if (disc < 0) angle = THREE.MathUtils.degToRad(38); // out of range: best-effort lob
    else angle = Math.atan((s2 - Math.sqrt(disc)) / (gravity * dist));
    const v = new THREE.Vector3().copy(dir).multiplyScalar(Math.cos(angle) * speed);
    v.y = Math.sin(angle) * speed;
    return v;
  }

  _spawnBall(manager, from, velocity, metadata, hot) {
    const speed = velocity.length();
    const visual = createCannonballVisual({ radius: 0.6, hot });
    this.scene.add(visual.group);
    manager.spawnProjectile({
      visual,
      metadata,
      position: from.clone(),
      direction: velocity.clone().normalize(),
      speed,
      lifetimeSeconds: 6,
      hitRadius: 7.5,
      gravity: BALL_GRAVITY,
      basis: BASIS,
    });
  }

  _firePlayerBroadside() {
    const frame = this.player.headingFrame();
    const pos = this.player.position;
    let firedAny = false;

    for (const side of [-1, 1]) {
      const sideDir = frame.right.clone().multiplyScalar(side);
      // find best enemy in this side's arc
      let best = null;
      let bestDist = Infinity;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const to = new THREE.Vector3(e.position.x - pos.x, 0, e.position.z - pos.z);
        const dist = to.length();
        if (dist > BROADSIDE_RANGE) continue;
        to.multiplyScalar(1 / Math.max(1e-3, dist));
        if (to.dot(sideDir) < BROADSIDE_ARC) continue;
        if (dist < bestDist) { bestDist = dist; best = e; }
      }

      const muzzles = side < 0 ? this.player.group.userData.muzzles.port : this.player.group.userData.muzzles.starboard;
      for (const local of muzzles) {
        const from = this.player.group.localToWorld(local.clone());
        let velocity;
        if (best) {
          const tHit = bestDist / (PLAYER_BALL_SPEED * 0.85);
          const lead = best.position.clone().addScaledVector(best.motion.velocity, tHit);
          lead.y = this.ocean.heightAt(lead.x, lead.z) + 3;
          velocity = this._ballisticVelocity(from, lead, PLAYER_BALL_SPEED, BALL_GRAVITY);
        } else {
          velocity = sideDir.clone().multiplyScalar(Math.cos(0.24) * PLAYER_BALL_SPEED);
          velocity.y = Math.sin(0.24) * PLAYER_BALL_SPEED;
        }
        this._spawnBall(this.playerShots, from, velocity, { owner: 'player', damage: PLAYER_DAMAGE });
        this.effects.emitHitBurst(from, sideDir, 0xffd27a, 10, 12, 0.7, 260);
        this.effects.emitHitBurst(from, sideDir, 0x6b6b6b, 8, 4, 1.1, 650);
        firedAny = true;
      }
    }
    if (firedAny) this._cameraShake = 0.35;
  }

  _enemyFire(boat) {
    const from = boat.group.position.clone();
    from.y += 3;
    const target = this.player.position;
    const dist = Math.hypot(target.x - from.x, target.z - from.z);
    const tHit = dist / (ENEMY_BALL_SPEED * 0.85);
    const lead = target.clone().addScaledVector(this.player.motion.velocity, tHit);
    lead.y = this.ocean.heightAt(lead.x, lead.z) + 2.5;
    for (let i = 0; i < 2; i += 1) {
      const v = this._ballisticVelocity(from, lead, ENEMY_BALL_SPEED, BALL_GRAVITY);
      v.x += (this.prng.random() - 0.5) * 10;
      v.z += (this.prng.random() - 0.5) * 10;
      this._spawnBall(this.enemyShots, from, v, { owner: boat.id, damage: ENEMY_DAMAGE });
    }
    const dir = new THREE.Vector3(target.x - from.x, 0, target.z - from.z).normalize();
    this.effects.emitHitBurst(from, dir, 0xffb060, 8, 10, 0.7, 240);
  }

  _updateEnemies(dt) {
    const boats = [this.player, ...this.enemies];
    for (const e of this.enemies) {
      if (!e.alive) { e.update(dt, this.ocean, this.world); continue; }

      const toPlayer = new THREE.Vector3().subVectors(this.player.position, e.position);
      const dist = Math.hypot(toPlayer.x, toPlayer.z);

      const cmd = this.director.step({
        actorId: e.id,
        actorPosition: e.position,
        actorAlive: e.alive,
        targetPosition: this.player.alive ? this.player.position : null,
        canSeeTarget: true,
        canAttackTarget: dist < 220,
        hasMovePath: true,
        deltaMs: dt * 1000,
      });

      let forward = 0; let steerLeft = 0; let steerRight = 0;
      if (cmd.moveTarget || cmd.state === ENEMY_BEHAVIOR_STATES.PATROL) {
        const targetPt = cmd.moveTarget ?? this.player.position;
        const desired = new THREE.Vector3(targetPt.x - e.position.x, 0, targetPt.z - e.position.z);
        if (desired.lengthSq() > 1e-4) desired.normalize();
        const avoid = this.avoidance.step({
          selfPosition: e.position,
          neighbors: boats.filter((b) => b !== e).map((b) => ({ position: b.position })),
          desiredDirection: desired,
          self: null,
        });
        desired.add(avoid.steering.multiplyScalar(0.5));
        if (desired.lengthSq() > 1e-4) desired.normalize();

        const heading = e.headingFrame().forward;
        const turnY = heading.z * desired.x - heading.x * desired.z;
        if (turnY > 0.03) steerLeft = 1;
        else if (turnY < -0.03) steerRight = 1;
        const facing = heading.dot(desired);
        // keep a stand-off distance so they broadside instead of ramming
        forward = dist < 130 ? 0.35 : (facing > -0.3 ? 1 : 0.5);
      }

      e.setControls({ forward, backward: 0, steerLeft, steerRight, brake: false });
      e.update(dt, this.ocean, this.world);

      if (cmd.wantsAttack && this.player.alive) this._enemyFire(e);
    }
  }

  _handleHits(events) {
    for (const ev of events) {
      const meta = ev.metadata ?? {};
      const boat = ev.hittedTarget?.boat;
      if (!boat) continue;
      const pid = boat.isPlayer ? 'player' : boat.id;
      const before = this.combat.getPlayer(pid).alive;
      this.combat.damage({ playerId: pid, amount: meta.damage ?? 10, sourceId: meta.owner });

      const hitPos = ev.position.clone();
      this.effects.emitHitBurst(hitPos, new THREE.Vector3(0, 1, 0), 0xffb347, 16, 9, 1.0, 500);
      this.effects.emitHitBurst(hitPos, new THREE.Vector3(0, 1, 0), 0x8a6b45, 12, 6, 1.2, 650);

      const after = this.combat.getPlayer(pid).alive;
      if (before && !after) this._onKilled(pid, boat);
      if (boat.isPlayer) this._cameraShake = 0.7;
    }
  }

  _onKilled(pid, boat) {
    boat.kill();
    if (boat.isPlayer) {
      this.hud.notify('Your ship is going down!', 'danger');
    } else {
      this.score += 100;
      this.hud.notify('Enemy ship sunk!', 'success');
    }
  }

  _cullProjectiles(manager) {
    for (const p of manager.projectiles) {
      if (!p.active) continue;
      const x = p.position.x; const z = p.position.z; const y = p.position.y;
      const waveH = this.ocean.heightAt(x, z);
      if (y <= waveH) {
        p.active = false;
        this.effects.emitHitBurst(new THREE.Vector3(x, waveH, z), new THREE.Vector3(0, 1, 0), 0xcfeaff, 14, 6, 1.4, 520);
        continue;
      }
      if (this.world.heightAt(x, z) > y) {
        p.active = false;
        this.effects.emitHitBurst(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0), 0xbcae94, 12, 6, 1.2, 480);
      }
    }
  }

  _updateCamera(dt) {
    const shake = this._cameraShake ?? 0;
    this.cameraRig.step({
      targetPosition: this.player.group.position,
      targetFrame: this.player.headingFrame(),
      targetSpeed: this.player.speed,
      deltaSeconds: dt,
      camera: this.camera,
    });
    if (shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * shake * 2.2;
      this.camera.position.y += (Math.random() - 0.5) * shake * 2.2;
      this._cameraShake = shake * Math.pow(0.0001, dt);
    }
  }

  update(dt) {
    dt = Math.min(dt, 1 / 30);

    // --- player controls ---
    if (this.state === 'playing' && this.player.alive) {
      const throttle = this.input.has('w', 'arrowup') ? 1 : 0;
      const reverse = this.input.has('s', 'arrowdown') ? 1 : 0;
      const left = this.input.has('a', 'arrowleft') ? 1 : 0;
      const right = this.input.has('d', 'arrowright') ? 1 : 0;
      this.player.setControls({
        forward: throttle,
        backward: reverse,
        steerLeft: left,
        steerRight: right,
        brake: this.input.has('shift'),
      });

      this.playerWeapon.step({
        shooterPosition: this.player.position,
        shooterBodyFrame: this.player.headingFrame(),
        deltaSeconds: dt,
      });
      if (this.input.consumeFire()) {
        const dec = this.playerWeapon.requestFire({
          shooterPosition: this.player.position,
          shooterBodyFrame: this.player.headingFrame(),
        });
        if (dec && dec.type === WEAPON_DECISIONS.FIRE_GUN) this._firePlayerBroadside();
      }
    } else {
      this.input.consumeFire();
    }

    // --- entities ---
    this.player.update(dt, this.ocean, this.world);
    if (this.player.grounded && this.player.alive && this.state === 'playing') {
      this.combat.damage({ playerId: 'player', amount: 12 * dt, sourceId: 'reef' });
    }
    this._updateEnemies(dt);

    // --- projectiles ---
    this._handleHits(this.playerShots.step(this._enemyTargets(), dt));
    this._handleHits(this.enemyShots.step(this._playerTargets(), dt));
    this._cullProjectiles(this.playerShots);
    this._cullProjectiles(this.enemyShots);

    // --- world / fx ---
    this.ocean.update(dt, this.player.group.position);
    this.sky.update(dt, this.camera.position, this.player.group.position);
    this.effects.step(dt);

    // --- health bars ---
    for (const e of this.enemies) {
      e.updateHealthBar(this.camera, this.combat.getPlayer(e.id).health, this.combat.maxHealth);
    }

    // --- camera ---
    this._updateCamera(dt);

    // --- combat resolution ---
    const events = this.combat.step();
    for (const ev of events) {
      if (ev.type === COMBAT_PLAY_EVENTS.COMBAT_FINISHED) this._endGame(ev.winnerTeamId);
    }

    // remove fully-sunk enemies from the alive list visuals handled by boat
    const aliveEnemies = this.enemies.filter((e) => e.alive).length;

    // --- HUD ---
    const hp = this.combat.getPlayer('player').health;
    const gun = this.playerWeapon.weapons.get(WEAPON_TYPES.GUN);
    const sinceFire = this.playerWeapon.clock.nowSeconds() - gun.lastFireTime;
    const reload = Math.max(0, Math.min(1, sinceFire / gun.fireRate));
    this.hud.update(dt, {
      health: hp,
      maxHealth: this.combat.maxHealth,
      enemies: aliveEnemies,
      score: this.score,
      speed: this.player.speed,
      reload,
      reloadMax: 1,
      ready: reload >= 1,
    });

    // --- minimap ---
    this.minimap.render(this.player, this.enemies, this.world.islandWorldInfo());
  }

  _endGame(winnerTeamId) {
    if (this.state !== 'playing') return;
    this.state = winnerTeamId === 'player' ? 'won' : 'lost';
    const overlay = document.querySelector('#end-overlay');
    const title = document.querySelector('#end-title');
    const sub = document.querySelector('#end-sub');
    if (this.state === 'won') {
      title.textContent = 'VICTORY';
      title.className = 'won';
      sub.textContent = `The seas are yours, Captain. Score: ${this.score}`;
    } else {
      title.textContent = 'DEFEATED';
      title.className = 'lost';
      sub.textContent = `Your ship rests on the seabed. Score: ${this.score}`;
    }
    overlay.classList.add('visible');
  }
}
