# Fleet ship models

Scripts that build the seven fleet ships on the map. The files are in `public/models/fleet/v1`. Every shape and texture is
generated here. No third-party models or images are used.

| File             | Job                                                             |
| ---------------- | --------------------------------------------------------------- |
| `atlas.py`       | Draws the hull textures. One layout, one paint scheme per ship. |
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
| `stills.mjs`     | Pictures for the fleet builder                                  |
| `markers.mjs`    | Pictures of ships and planets for the galaxy map                |
| `browser.mjs`    | Starts headless Chrome on a chosen graphics chip                |
| `publish.sh`     | Copies built ships into the app                                 |
| `check-live.mjs` | Tests the map component: a crowd, a slow file, a missing file   |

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

`bash publish.sh` copies the built full and light versions into the app and takes their pictures.
After a planet's model changed, take its picture for the map with `node markers.mjs korriban`.
A map that is open keeps the ships it has, so once a version is live, changed ships need a new folder (`v2`).

Set `BLENDER` to the Blender to use. The ships were built with 5.3.0. The browser scripts run on Windows and
Linux. `GPU=integrated` makes them draw on the processor's own chip on Linux. Paint colours are in `SCHEMES` in `atlas.py`.

## Using the ships on the map

`src/components/three/liveShip/LiveShip.tsx` is one complete ship: hull, flames, lamps and windows.

```tsx
<group position={[x, y, z]} scale={size}>
  <LiveShip
    model={{ full: fullUrl, light: lightUrl }}
    version="light"
    effects={showEffects}
    fallback={<SomeSimpleShape />}
    onError={() => report(name)}
  />
</group>
```

- **Placing.** The nose points along +Z, up is +Y and the longest side is 1 unit. Place, turn and scale
  it with a group around it.
- **Versions.** `full` for a ship seen up close, `light` for lists, escorts and crowds. Only the version
  asked for is loaded. `model` also takes one address, used for both. The addresses are in
  `src/data/shipCatalog.ts`.
- **Memory.** One open ship takes about 200 MB on the graphics chip. `useShipFile` in
  `src/components/three/shipFiles.ts` lets go of ships nobody looks at. Use it wherever one is shown.
- **Loading and failure.** `fallback` stands in while the file loads, and stays if it cannot be loaded.
  `onError` is then called once. The other ships carry on. It has its own loading and error handling, so
  it needs no `Suspense` around it. A failed address is remembered: to try it again, call
  `useGLTF.clear(url)` and mount the ship again.
- **Many ships.** Ships of one class share their hull and textures. Each has its own rhythm, so they do
  not flicker together. One light ship is about 7 draw calls. Nothing is left behind when a ship goes.
- **Stillness.** With reduced motion everything stays lit and holds still. Effects move only when the
  canvas draws, so a canvas that is hidden should use `frameloop="never"`.
- **Looks.** Flame colours, lamp rhythms and window habits are in `looks.ts`, by the ship's name inside
  the file. A new ship needs an entry there, or it burns like a Hammerhead. Optional: `belly` lights the
  underside, `calm` dims tiny far windows and `mouth` keeps a nozzle's rim visible.

`npm test` covers sharing, loading and failure without a browser (`tests/liveShip.test.tsx`).
`node scripts/ships/check-live.mjs /tmp/live` repeats it with 42 real ships in one.

## Rules the models follow

- Nose along +Z, up along +Y, centred, longest side 1 unit.
- One draw call per material: hull, plates, accent, windows and engine glow, plus the flames and lamps.
- Compressed with meshopt and WebP. The site's loader reads both without fetching a decoder.
- `render.mjs` expects the app's night sky map at `.cache/night.hdr`. Download it from the address in
  `node_modules/@react-three/drei/helpers/environment-assets.js`.
- Engines, lamps and hangar bays are exported as named points (`engine_01`, `light_nav_01`, `bay_01`).
  `src/components/three/liveShip` attaches the live flames and lights to them, so the effects work on
  any ship built here. Flame colours are in `looks.ts` there.
- An engine outlet is a point, line or triangle grown by a rounding, which gives round, slot and
  triangular nozzles. `hole` adds the dark centre of a ring drive.
