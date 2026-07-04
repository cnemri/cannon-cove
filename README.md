# Cannon Cove — Pirate Boat Battle

A browser-based 3D naval combat game built by composing
[GameBlocks](https://github.com/xt4d/GameBlocks) modules. Sail a pirate ship
through a tropical archipelago, sink the enemy fleet with broadside cannon fire,
and avoid being sent to the seabed.

It's a **pure static site** — native ES modules with Three.js loaded from a CDN,
no build step, no dependencies to install.

## Play / deploy on Vercel

This repo is preconfigured for **zero-config** static hosting on Vercel:

1. Go to [vercel.com/new](https://vercel.com/new) and import this repository.
2. Leave every setting at its default and click **Deploy**.

The included [`vercel.json`](./vercel.json) tells Vercel to skip any build and
serve the [`game/`](./game) folder as the site root, so nothing needs to be
configured in the Vercel dashboard.

## Run locally

The game uses native ES modules, so it must be served over HTTP (opening the
file via `file://` will not work). From the `game/` folder:

```bash
cd game
python3 -m http.server 8000
# then open http://localhost:8000/
```

Alternatives: `npx serve game` from the repo root, or the VS Code "Live Server"
extension. Requires an internet connection (Three.js is fetched from jsDelivr)
and a WebGL-capable browser.

## Controls

| Key | Action |
|---|---|
| `W` / `↑` | Sail (throttle) |
| `S` / `↓` | Reverse |
| `A` `D` / `← →` | Steer |
| `Shift` | Anchor / brake |
| `Space` or `Left click` | Fire broadside |
| `R` | Restart (after the battle ends) |

Sink all 7 enemy ships to win. If your hull hits zero, you lose.

## Project layout

- [`game/`](./game) — the deployable game (served as the site root on Vercel).
  - `game/index.html`, `game/src/main.js` — entry point, renderer, game loop.
  - `game/src/modules/` — vendored GameBlocks modules (structure preserved).
  - `game/src/game/` — game-specific composition (world, boats, combat, HUD).
  - `game/gameblocks_usage.md` — exactly which GameBlocks modules are used and how.

The upstream [GameBlocks](https://github.com/xt4d/GameBlocks) library is not
committed here (see `.gitignore`); only the specific modules the game uses are
vendored under `game/src/modules/`.
