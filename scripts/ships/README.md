# Fleet ship models

Seven capital ships and four small craft live in `public/models/fleet/v1`.
The six civilian traffic models live in `public/models/traffic/v1`. These scripts generate all
geometry and paint. No third-party models or images are used.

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
| `shapes/*.py`    | Plain grey forms of six capital ships and four small craft      |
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
bash make.sh              # all eleven
bash make.sh harrower     # one ship
DRAFT=1 bash make.sh hutt # faster shading while changing shapes
```

`DETAIL="full light plain" bash make.sh` builds several versions in sequence into
`.cache/out/<version>`. `bash make.sh bench` builds a test block with every outlet shape.

### Civilian traffic

From `scripts/ships`, run `bash traffic.sh` to rebuild the six traffic GLBs. Supply names to
rebuild a subset, for example `bash traffic.sh courier hauler`. The default destination is
`public/models/traffic/v1`. Use `OUT=.cache/check bash traffic.sh` for a scratch build.
The three legacy files in `public/models/ships` stay available to older clients.

`traffic/yard.py` builds hull sections, raised decks, cargo, cabins and engine collars with the
same Blender kit and ambient occlusion bake as the fleet. `traffic/pack.mjs` combines the paint
and shading into vertex colours and compresses the result with meshopt. Each ship uses two
draw calls, one for the hull and one for the fixed engine glow. It needs no textures, effect
points or live flames. The packer rejects a model over 120,000 bytes or three draw calls.

The map loads one version of each ship. The freighter, corvette and transport keep the
outlines of the original traffic. The courier, port survey launch (`patrol`) and container
hauler are original designs. `src/utils/civilianModels.ts` sets their sizes. The ships face
+Z like the fleet, so their heading follows the route tangent directly.

### Small craft

The four small craft follow ships from the game Star Wars: The Old Republic. A shape file holds the
proportions measured from private reference pictures, and a layout that both versions share: the plain
grey study in `shapes/` and the finished ship in `fleet/`. `shapes/small.py` draws the study,
`fleet/small.py` draws the same surfaces with plates, glass, louvres and machinery. Both versions of
these ships use half-width textures. There are no rows of cabin windows.

| Module       | Model file stem      | Side        | Ship                               |
| ------------ | -------------------- | ----------- | ---------------------------------- |
| `star_guard` | `star_guard_fighter` | Republic    | FT-8 Star Guard, strike fighter    |
| `supremacy`  | `supremacy_fighter`  | Sith Empire | Supremacy-class starfighter        |
| `extinction` | `extinction_bomber`  | Sith Empire | B-28 Extinction-class bomber       |
| `shuttle`    | `imperial_shuttle`   | Sith Empire | Imperial troop and assault shuttle |

The shuttle folds its wings in the game. Ours holds them raised, as in most of the pictures. The picture
scripts use `preview/ships.js` to include these models before the app catalogue and database add them.
To build and photograph just these four, from this directory with the app and script dependencies
installed:

```bash
DETAIL="full light" bash make.sh star_guard supremacy extinction shuttle
bash publish.sh star_guard_fighter supremacy_fighter extinction_bomber imperial_shuttle
```

To check them against the reference pictures, first as grey shapes and then as finished ships with
live engines from the same cameras:

```bash
SHIPS=shapes DRAFT=1 blender -b -P build.py -- .cache/raw/shapes star_guard supremacy extinction shuttle
python3 compare.py jobs .cache/shapes.json star_guard supremacy extinction shuttle
node shapes.mjs .cache/shapes.json
python3 compare.py sheet star_guard supremacy extinction shuttle

export RAW=scripts/ships/.cache/raw/full OUT=output/ships/compare
python3 compare.py jobs .cache/colour.json star_guard supremacy extinction shuttle
LIVE=1 node shapes.mjs .cache/colour.json
python3 compare.py sheet star_guard supremacy extinction shuttle
```

The measurement script also accepts a group of twelve light ships. Ships of the same type share files.
The default view keeps all twelve in frame. Set `MEASURE_PORT` if port 5191 is busy.

```bash
four='"star_guard_fighter","supremacy_fighter","extinction_bomber","imperial_shuttle"'
node measure.mjs "[{\"group\":[$four,$four,$four]}]" 3
```

### Capital ships

To check the plain shapes against the reference pictures:

```bash
SHIPS=shapes DRAFT=1 blender -b -P build.py -- .cache/raw/shapes hammerhead harrower valor thranta terminus interdictor
python3 compare.py jobs .cache/shapes.json && node shapes.mjs .cache/shapes.json && python3 compare.py sheet
```

`bash publish.sh` copies the built full and light versions into the app and takes their pictures.
After a planet's model changed, take its picture for the map with `node markers.mjs korriban`.
A map that is open keeps the ships it has, so once a version is live, changed ships need a new folder (`v2`).

Set `BLENDER` to the Blender to use. The capital ships used Blender 5.3.0 and the small craft used 5.3.1. The browser scripts run on Windows and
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
- **Memory.** A full capital ship takes about 200 MB on the graphics chip. A full small craft and its
  two light escorts together use about 47 MB. `useShipFile` in
  `src/components/three/shipFiles.ts` lets go of ships nobody looks at. Use it wherever one is shown.
- **Loading and failure.** `fallback` stands in while the file loads, and stays if it cannot be loaded.
  `onError` is then called once. The other ships carry on. It has its own loading and error handling, so
  it needs no `Suspense` around it. A failed address is remembered: to try it again, call
  `useGLTF.clear(url)` and mount the ship again.
- **Many ships.** Ships of one class share their hull and textures. Each has its own rhythm, so they do
  not flicker together. A live small craft takes 6 draw calls and a capital ship about 7.
  Nothing is left behind when a ship goes.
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
