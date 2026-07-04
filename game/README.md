# Cannon Cove — Pirate Boat Battle

A browser-based 3D naval combat game built by composing
[GameBlocks](https://github.com/xt4d/GameBlocks) modules. Sail a pirate ship
through a tropical archipelago, sink the enemy fleet with broadside cannon fire,
and avoid being sent to the seabed.

## Run it

The game uses native ES modules and loads Three.js from a CDN, so it must be
served over HTTP (opening `index.html` via `file://` will not work).

From this `game/` folder, start any static server, e.g.:

```bash
python3 -m http.server 8000
```

Then open: **http://localhost:8000/index.html**

Alternatives: `npx serve .` or the VS Code "Live Server" extension.
Requires an internet connection (Three.js is fetched from jsDelivr) and a
WebGL-capable browser.

## Controls

| Key | Action |
|---|---|
| `W` / `↑` | Sail (throttle) |
| `S` / `↓` | Reverse |
| `A` `D` / `← →` | Steer (boats turn faster the more way they have) |
| `Shift` | Anchor / brake |
| `Space` or `Left click` | Fire broadside |
| `R` | Restart (after the battle ends) |

## How to play

- Cannons fire from **both sides** of your ship. Turn a **flank** toward the
  enemy so a broadside can bear — shots auto-aim at the nearest enemy inside each
  side's firing arc and lob ballistically, so keep moving to dodge return fire.
- Watch the **minimap** (top-right): sand blobs are islands, red dots are enemy
  ships, the gold arrow is you.
- Running aground on reefs damages your hull — mind the beaches.
- Sink all **7** enemy ships to win. If your hull hits zero, you lose.

## Project layout

- `src/modules/` — GameBlocks modules (copied, structure preserved). See
  `gameblocks_usage.md` for exactly which ones and how they're used.
- `src/game/` — game-specific composition (world, boats, combat wiring, HUD).
- `index.html` / `src/main.js` — entry point, renderer, and game loop.
