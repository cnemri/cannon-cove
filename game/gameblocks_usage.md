# GameBlocks Usage — "Cannon Cove" Pirate Boat Battle

This project was built by composing GameBlocks modules (copied under `src/modules/`
with their original relative structure preserved so internal imports keep working).
Below is every selected module, why it was chosen, whether it was reused as-is or
adapted, and how it is wired into the game.

## Math foundation
| Module | Status | Use |
|---|---|---|
| `math/WorldBasis.js` | reused as-is | Single source of truth for coordinate frames. All boats, camera, projectiles and buoyancy use `DEFAULT_WORLD_BASIS` (right +x, up +y, forward −z). `yawPitchRollFrame` builds boat orientation (heading + banking + wave tilt); `fromBasisComponents` maps terrain samples to world space. |
| `math/ScalarUtils.js` | reused as-is | `clamp`, `lerp`, `smoothToward` in motion, hull shaping and wave tilt clamping. |
| `math/Vector3Utils.js` | reused as-is | Safe vector coercion inside projectiles/effects. |
| `math/RandomUtils.js` | reused as-is | Deterministic PRNG for island scatter, palms/rocks, enemy spawns, weapon spread, particle bursts. |
| `math/TimeUtils.js` | reused as-is | Clock backing the weapon-system reload cadence and notification timing. |

## Actor motion
| Module | Status | Use |
|---|---|---|
| `actor-motion/GeneralVehicleMotionController.js` | reused as-is | Drives **every boat** as watercraft: throttle/reverse + speed-scaled steering (boats only turn while making way) + roll banking into turns. Player and AI share it with different tuning. |
| `actor-motion/GeneralObjectModelController.js` | reused as-is | Applies each boat's `{position, frame}` to its Three.js model (`localForward: '-z'`, `keepBasisUp: false`) so hulls heel with the frame. |

## World / environment
| Module | Status | Use |
|---|---|---|
| `world/environment/TerrainSampler.js` (`ArchipelagoTerrainSampler`) | reused as-is | Procedural archipelago: islands, beaches (sand), grass, rock, snow bands and an underwater floor. Also queried at runtime for boat/cannonball land collisions. |
| `world/environment/TerrainMeshFactory.js` (`createTerrainMesh`) | reused as-is | Builds the vertex-coloured island terrain mesh. (The Rapier collider export is intentionally not used — collisions are handled by height sampling, so the game needs no physics engine.) |
| `world/environment/PlanarUtils.js` | reused as-is (transitive) | Used by `TerrainMeshFactory`. |
| `world/Object3DUtils.js` | reused as-is | Disposes projectile hierarchies. |
| `world/object/ProjectileObject.js` | **adapted** | Added an optional `gravity` field (down-basis acceleration) so cannonballs arc ballistically. Change is marked `// ADAPTED (pirate game)`. Existing linear/homing behaviour is untouched when `gravity` is 0. |
| `world/object/HealthBarView.js` | reused as-is | Floating health bars above enemy ships, billboarded to the camera. |
| `world/object/factory/PlantVisualFactory.js` | referenced/adapted | Its low-poly + shared-PRNG + flat-shaded-material conventions were adapted into `src/game/PalmVisualFactory.js` to produce coconut palms and beach rocks (the stock factory makes conifer/broadleaf trees, not palms). |
| `world/visual-effects/WeaponEffectsSystem.js` | reused as-is | GPU-pooled particles: muzzle smoke/flash, wooden hull-hit debris, and water splashes for missed shots. |

## Gameplay / combat
| Module | Status | Use |
|---|---|---|
| `gameplay/CombatPlay.js` | reused as-is | Owns health/armor, damage resolution, death events and team win resolution. Player = team `player`; the fleet = team `enemy`. Emits `PLAYER_KILLED` and `COMBAT_FINISHED` (drives victory/defeat). |
| `gameplay/combat/ProjectileWeaponSystem.js` | reused as-is | Gates the player's cannon cadence (boresight gun, `fireRate` = reload) and feeds the HUD reload bar. A `FIRE_GUN` decision triggers a broadside volley. |
| `gameplay/combat/ProjectileManager.js` | **adapted** | Added pass-through of the new `gravity` option to `spawnProjectile`. Two managers run: player shots (target the fleet) and enemy shots (target the player) — this cleanly prevents friendly fire. |

## Behavior (enemy AI)
| Module | Status | Use |
|---|---|---|
| `behavior/CombatBehaviorDirector.js` | reused as-is | Per-enemy state machine (idle → patrol → chase → attack). `wantsAttack` triggers enemy cannon fire; `moveTarget` feeds the seek steering. |
| `behavior/NearbyAvoidanceSteering.js` | reused as-is | Keeps the enemy fleet from clumping/colliding while they converge on the player. |

## Camera
| Module | Status | Use |
|---|---|---|
| `camera/PoseFollowCameraRig.js` (+ `BaseCameraRig.js`) | reused as-is | Third-person chase camera that follows and turns with the player ship, with speed-reactive offset and smoothing. |

## User interface
| Module | Status | Use |
|---|---|---|
| `user-interface/UiStateModel.js` | reused as-is | Observable HUD state (hull, cannons/reload, speed, ships-left, plunder). |
| `user-interface/DomHudRenderer.js` | reused as-is | Binds that state to the DOM HUD (bar widths, text, ready/low class toggles). |
| `user-interface/NotificationQueue.js` | reused as-is | Kill feed / status toasts ("Enemy ship sunk!", "Your ship is going down!"). |
| `user-interface/MinimapProjector2D.js` | reused as-is | Projects world positions/headings into the circular canvas minimap (islands, enemy blips, player arrow). |

## Custom glue (not from GameBlocks)
`src/game/` contains the project-specific composition layer: `Ocean.js` (shader
water + shared CPU wave function for buoyancy), `Sky.js` (atmospheric dome, sun
disk/glow, drifting clouds, lights), `IslandWorld.js` (terrain + scatter),
`BoatVisualFactory.js` / `PalmVisualFactory.js` / `CannonballVisualFactory.js`
(models), `Boat.js` (entity binding motion + model + wake + buoyancy + health bar),
`PirateGame.js` (orchestrator), plus `Hud.js`, `Minimap.js`, `Input.js`, `main.js`.

## Summary of adaptations
1. `ProjectileObject.js` — optional ballistic `gravity` for arcing cannonballs.
2. `ProjectileManager.js` — forwards the `gravity` option to spawned projectiles.
3. `PalmVisualFactory.js` — new file following `PlantVisualFactory` conventions to
   provide palms/rocks suited to tropical islands.

Everything else is used verbatim.
