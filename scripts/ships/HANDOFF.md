# Handoff: fleet ships

> **Since then:** the ships are on the map. Their files moved to `public/models/fleet/v1`. The review
> page and its two scripts (`check-page.mjs`, `page-speed.mjs`) are gone from here, because the screens
> it copied no longer exist. They remain on the branch `feat/redesign-fleet-ships`. The owner approved
> all seven ships, the Hutt cruiser in bronze and olive. The rest of this file is as it was written.

Written 30 December 2026, when the work moved from Windows to a Linux machine. Branch
`feat/redesign-fleet-ships`. Read this first, then `README.md` in this folder.

## Rules given for this work

- Players have saved custom planets and fleets on the live map. Never connect to the live database or
  any deployed site, never read or copy a `.env` file, and run the app without database settings.
- Local commits only. Do not push or open a pull request.
- Do the work yourself, with no subagents. Check pages with headless Playwright.
- `npm run lint` and `npm run build` must pass.
- `output/ships/references` is copyrighted study material. Never commit it, put it in the site or trace
  it into textures. Leave that folder as it is.
- Leave `output/ships/shapes` alone. The independent checker uses it. New sheets go elsewhere.
- Model everything here. No downloaded or traced models, and nothing derived from the site's old GLBs.
- Do not change the ship list, types, database, live components or the app's lighting config.
- `feat/modern-map` will load these ships later. Read it if useful, do not edit it.
- Reports are in plain language, with absolute paths to images.

## State

All seven ships are finished in both versions and shown on the review page, one commit per ship. The
owner approved the Harrower as the standard, with its flames and lights at their present strength. Sith
ships stay plain grey with almost no red, Republic ships look maintained and proud, and the Hutt one is
our own design. Plate pattern, wear, light rhythm and engine character differ on every ship, so keep that.

| Ship        | Script                 | Full              | Light            |
| ----------- | ---------------------- | ----------------- | ---------------- |
| Harrower    | `fleet/harrower.py`    | 115,942 / 3.64 MB | 24,364 / 0.89 MB |
| Hammerhead  | `fleet/hammerhead.py`  | 86,249 / 3.51 MB  | 23,668 / 0.91 MB |
| Thranta     | `fleet/thranta.py`     | 116,789 / 4.05 MB | 24,948 / 0.91 MB |
| Hutt        | `fleet/hutt.py`        | 155,979 / 4.79 MB | 24,804 / 0.93 MB |
| Interdictor | `fleet/interdictor.py` | 82,685 / 3.30 MB  | 15,874 / 0.72 MB |
| Valor       | `fleet/valor.py`       | 154,068 / 4.66 MB | 23,716 / 0.87 MB |
| Terminus    | `fleet/terminus.py`    | 91,824 / 3.32 MB  | 16,361 / 0.71 MB |

Limits: full about 150k triangles and 6 MB, light 25k and 1 MB, and 60 frames a second with two escorts
on an integrated graphics chip.

`LiveShip`, the component for the real map, is finished and tested. `README.md` says how to use it.

An independent likeness check asked for corrections on every ship but the Harrower. They are made, one
commit per ship. The owner has still to choose between the Hutt's new bronze and olive and its earlier
orange copper and blue-green (commit `d510242` holds that change alone).

Still open: a second look by the checker, a test on a real laptop, and putting the ships into the map,
which is a separate step.

## How it fits together

1. **Hull.** `shapes/<ship>.py` holds measured proportions as plain volumes, using `shapes/form.py`.
   Script axes: +Y nose, +Z up, +X starboard, about 1 unit long. Export turns that into nose +Z, up +Y
   and scales the longest side to 1.
2. **Detail.** `fleet/<ship>.py` builds the finished ship with `kit.py` (turrets, engines, lamps, export)
   and `plating.py` (large plates, edge trenches, hangars). `kit.DETAIL` is `plain`, `full` or `light`.
   `plating.face` plates a flat polygon, `edge` makes two armour lips over a deep trench, `bay` a hangar.
3. **Paint.** `atlas.py` draws a trim atlas and seamless paint sheets for each ship. Materials: `hull`
   uses the atlas, `plates` the paint sheet and `accent` the sheet of the ship's second colour.
4. **Shading.** `kit.finish` bakes soft shadow into vertex colour, and engine and hangar light into a
   second set of coordinates. It also exports named points (`engine_01`, `light_nav_01`, `bay_01`).
5. **Packing.** `pack.mjs` adds textures and compresses.
6. **Effects.** `liveShip` finds the named points and adds flames, lamps and windows.

### Commands, from `scripts/ships`

```bash
npm install                                   # here and in the repository root
export BLENDER=/path/to/blender               # 5.3.0 was used
DRAFT=1 DETAIL="full light" bash make.sh harrower   # quick shading, about 35 s
DETAIL="full light" bash make.sh harrower           # final shading, about 40 s
bash publish.sh                               # copy into the review page, take card pictures

# stills and clips with live effects, from .cache/out/<detail>/
node live.mjs out.png 2 '[{"ship":"sith_dreadnought","detail":"full","az":-24,"el":28,"dist":1.45}]'
node live.mjs out.mp4 16 '[{"ship":"sith_dreadnought","detail":"full","az":-50,"el":20,"dist":1.35,"spin":45}]'

# grey shapes beside the references
for m in hammerhead harrower valor thranta terminus interdictor; do
  SHIPS=shapes RAYS=3 "$BLENDER" -b --python-exit-code 1 -P build.py -- .cache/raw/shapes $m
done
OUT=output/ships/shapes-corrected python3 compare.py jobs .cache/shapes.json
node shapes.mjs .cache/shapes.json
OUT=output/ships/shapes-corrected python3 compare.py sheet

# a finished ship beside the references
export OUT=output/ships/harrower RAW=scripts/ships/.cache/raw/full
python3 compare.py jobs .cache/h.json harrower && node shapes.mjs .cache/h.json && python3 compare.py sheet harrower

# checks and speed
node check-page.mjs /tmp/page          # binds 127.0.0.1:5181; a second argument runs one check by name
node measure.mjs '[{"ship":"sith_dreadnought","detail":"full","az":170}]' 3
node check-live.mjs /tmp/live          # the map component: a crowd, a slow file, a missing file
node page-speed.mjs thranta-corvette   # the real page with escorts
"$BLENDER" -b --python-exit-code 1 -P .cache/count.py -- harrower   # triangles by kind of part
```

`publish.sh` lists the ships in `ships=(...)`. A new one also needs an entry in
`src/prototypes/ships/ships.ts` and in `src/components/three/liveShip/looks.ts`.

### Measured with two light escorts, 1920 x 1080

On the AMD graphics built into a Ryzen 7 7700X (`RADV RAPHAEL_MENDOCINO`, `GPU=integrated`), Linux. A
frame must take under 16.7 ms for 60 a second. A real laptop was never tested.

- Review page, Hutt cruiser (the heaviest), Thranta and Valor: 60 frames a second from the opening view
  and from behind. Zoomed in as close as the page allows: 56, 59 and 60.
- `measure.mjs`, whole frame, near the engines: Hutt 9 ms, Valor 7.
- **Slowest view found:** directly behind the Thranta, almost touching, with its ten flames filling the
  screen: 24 ms, about 40 frames a second. It was 28 ms before its flames took 11 steps instead of more.
  Nine steps show a visible grain. The review page lowers its resolution by itself when it runs
  slowly. The map should too, or keep the camera a little further away.
- 42 light ships at once, 1600 x 900: 60 frames a second.

## What did not travel in git

`output/` and `scripts/ships/.cache/` are ignored by git. In `output/ships/handoff`:

- `needed-in-cache/`: copy `night.hdr` and `count.py` into `scripts/ships/.cache/`. `live.mjs`,
  `measure.mjs`, `stills.mjs` and `render.mjs` need the sky map.
- `camera-fit/`: the camera solver and the points marked on each picture.
- `scratch/`: the engine test pictures and a render taken after the move of the effects.

Everything else in `.cache` rebuilds. The atlas takes about 50 s for all three sides.

## On Linux and Windows

- **Blender.** `make.sh` uses `blender` from the path. Set `BLENDER` to use 5.3.0, which built the ships.
- **Python** needs numpy and Pillow, and the camera solver needs scipy.
- **Browser graphics.** `browser.mjs` starts Chrome on a real chip: `GPU=integrated` or `GPU=nvidia` on
  Linux, `ADAPTER=<luid>` on Windows. Check the printed chip before trusting a speed: SwiftShader means
  software drawing.
- **Tools.** `ffmpeg` is needed for clips.
- **Ports.** The scripts use 5190 to 5195, and `check-page.mjs` uses 5181.

## Matching cameras to the references

There is no plan drawing for any ship, so proportions come from several pictures at once
(`output/ships/handoff/camera-fit`):

1. `grid.py` draws a pixel grid over a crop, to read off landmarks such as a tip or an engine centre.
2. `<ship>.py` lists landmarks with a first guess in script axes and how far each may move, and the pixel
   where each is seen per picture. `name'` is the port twin of `name`.
3. `solve.py <ship>` finds every camera and every 3D point together, using left-right symmetry, and
   prints the leftover error per landmark. Above about 3% usually means a misread landmark or pictures
   that disagree.
4. Build the shape from the solved points. `refit.py <ship>` then holds the points at the built geometry
   and solves only the cameras. `un.py` turns a pixel back into a position on a plane.
5. `final.py` writes `shapes/cameras.json`, which `compare.py` uses. `measure.py` prints the ratios.

Views nearly from the side leave length and angle poorly known, so tie them down with a second picture.
The Interdictor's tower came out a tenth of the length wrong until a mislabelled stern corner was fixed.

## Learned the hard way

- Pass `OUT` when running `compare.py`. A run without it once overwrote the checker's folder, so the
  default is now `output/ships/shapes-latest`.
- A chain like `python edit.py; build` carries on after the edit fails. Use `&&`.
- Outlines for `edge` run counter clockwise seen from above. It stops with an error if not.
- Small square tiling makes ships look small and alike. What worked was large plates cut along a few
  shared directions, a repeating paint sheet with no border, and few small fittings.
- Broad plates get blotchy shadows from their own fittings, so they are shaded from slightly higher
  (`ao=2`).
- Triangles go to small parts first. `count.py` shows where. On the Harrower it was scattered fittings,
  low covers and turrets.
- The colour in `atlas.py` looks much darker on screen, because Fleet View is dim and tone mapped.
- Changing any size or count shifts the random sequence, so plates move and triangle counts jump.
- Set `s.seam` for thinner lines between plates and `s.patches = False` for calmer ones. Both leave other
  ships unchanged.
- To judge window sparkle, compare frames with and without `hide: ["windows"]`. Hull lines hide it
  otherwise. A look's `calm` then dims rooms smaller than a pixel.
- Use `.isMesh`, not `instanceof`: two copies of three.js can be loaded.
- `check-page.mjs` must run from the repository root folder, which it now does itself. Otherwise the
  page's styles go missing and the tests still mostly pass, so look at the pictures.
- Reduced motion needed more than still shaders: the camera's glide after a drag had to stop too.
- Flames with a shaped outlet must stay inside their own prism, or the close view becomes slow.
- Running `tsc -b` leaves `vite.config.js` and `vite.config.d.ts` in the root. Use `npm run typecheck`.

## Where the references are described

Colours, engine layouts and what decides each ship are in `output/ships/references/review.md`. The later
corrections are in `output/ships/references/shape-check/review.md`.
