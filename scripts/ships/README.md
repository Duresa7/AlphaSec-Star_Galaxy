# Fleet ship models

Scripts that build the seven fleet ships on `/prototypes/ships`. Every shape and texture is
generated here. No third-party models or images are used.

| File             | Job                                                             |
| ---------------- | --------------------------------------------------------------- |
| `atlas.py`       | Draws the hull textures. One layout, three paint schemes.       |
| `kit.py`         | Modelling tools: decks, curved hulls, turrets, engines, shading |
| `plating.py`     | Real armour plates, trenches and hangars for the finished ships |
| `fleet/*.py`     | One file per ship                                               |
| `build.py`       | Runs a ship inside Blender and writes raw geometry              |
| `pack.mjs`       | Adds textures and compresses to the final GLB                   |
| `render.mjs`     | Renders ships under the app's own lights                        |
| `live.mjs`       | Stills and clips with live engines and lamps at exact times     |
| `measure.mjs`    | Frame time and memory on a chosen graphics chip                 |
| `shapes/*.py`    | Plain grey forms of the six named ships, before any detail      |
| `shapes.mjs`     | Renders those forms from exact cameras                          |
| `compare.py`     | Lays them beside the private reference pictures                 |
| `page-speed.mjs` | Frame rate of the real review page with escorts                 |
| `stills.mjs`     | Pictures for the fleet cards                                    |
| `browser.mjs`    | Starts headless Chrome on a chosen graphics chip                |
| `publish.sh`     | Copies built ships into the review page                         |
| `check-page.mjs` | Clicks through the review page in a headless browser            |

## Rebuild

Needs Blender 5.x, and Python 3 with numpy.

```bash
cd scripts/ships
npm install
bash make.sh              # all seven
bash make.sh harrower     # one ship
DRAFT=1 bash make.sh hutt # faster shading while changing shapes
```

`DETAIL="full light plain" bash make.sh` builds several versions at once into
`.cache/out/<version>`. `bash make.sh bench` builds a test block with every outlet shape.

To check the plain shapes against the reference pictures:

```bash
SHIPS=shapes DRAFT=1 blender -b -P build.py -- .cache/raw/shapes hammerhead harrower valor thranta terminus interdictor
python3 compare.py jobs .cache/shapes.json && node shapes.mjs .cache/shapes.json && python3 compare.py sheet
```

`CLAY=1 node pack.mjs .cache/raw/shapes .cache/atlas .cache/out/shape` packs the grey shapes for the
review page. `bash publish.sh` then copies everything into place.

Set `BLENDER` to the Blender to use. The ships were built with 5.3.0. The browser scripts run on Windows and
Linux. `GPU=integrated` makes them draw on the processor's own chip on Linux. Paint colours are in `SCHEMES` in `atlas.py`.

## Rules the models follow

- Nose along +Z, up along +Y, centred, longest side 1 unit.
- Three draw calls per ship: hull, engine glow and exhaust.
- Compressed with meshopt and WebP. The site's loader reads both without fetching a decoder.
- `render.mjs` expects the app's night sky map at `.cache/night.hdr`. Download it from the address in
  `node_modules/@react-three/drei/helpers/environment-assets.js`.
- Engines, lamps and hangar bays are exported as named points (`engine_01`, `light_nav_01`, `bay_01`).
  `src/components/three/liveShip` attaches the live flames and lights to them, so the effects work on
  any ship built here. Flame colours are in `looks.ts` there.
- An engine outlet is a point, line or triangle grown by a rounding, which gives round, slot and
  triangular nozzles. `hole` adds the dark centre of a ring drive.
