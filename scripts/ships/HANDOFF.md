# Handoff: fleet ships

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

## The current order

The owner approved the Harrower as the standard for all seven. The strength of its flames and lights is
right, so keep it. Sith ships stay plain grey with almost no red. The order is to finish all seven, full
and light, one commit per ship, without stopping between ships unless something forces a real choice:

1. **Harrower.** Bridge less round, with the flat-sided stepped blocks of the references, set slightly
   lower as in the class art. Lift the underside through the material, not the app's lights.
2. **Hammerhead.** Hard-edged overlapping plates with flat faces and a shadow gap beneath, a body wider
   and flatter at the stern, no round drum end between the engines, flat side pods with an open front and
   visible arms, a blue bridge strip that steps up towards each cheek.
3. **Thranta.** Blade rounded as in the Balmorra picture, with the bridge slit cut across it.
4. **Hutt.** Our own design, so give it its own character: heavy, ornate, lived in, warm gallery lights,
   green-gold engine glow. Same leap in depth as the others.
5. **Interdictor, Valor, Terminus**, from the corrected shapes. Try the Terminus's Rabaan view again.

Keep plate pattern, wear, light rhythm and engine character different on every ship. Republic ships look
maintained and proud. The Hutt one looks neither Republic nor Sith.

Limits: full about 150k triangles and 6 MB, light 25k and 1 MB, and 60 frames a second with two escorts
on an integrated graphics chip, measured for the heaviest ship.

The final report needs: several angles and close-ups per ship, the comparison beside the references for
the six named ships, sizes, measured speed, and anything weaker than the Harrower. An independent
likeness check follows.

## State of each ship

| Ship        | Script                  | State                                                                                                                                                              |
| ----------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Harrower    | `fleet/harrower.py`     | Approved: 117,382 triangles / 3.67 MB full, 23,919 / 0.88 MB light. Bridge change **not started**. Underside fill is in the material and draws, strength not tuned |
| Hammerhead  | `shapes/hammerhead.py`  | Corrected grey shape only. No detail started                                                                                                                       |
| Thranta     | `shapes/thranta.py`     | Corrected grey shape only. No detail started                                                                                                                       |
| Interdictor | `shapes/interdictor.py` | Corrected grey shape only. No detail started                                                                                                                       |
| Valor       | `shapes/valor.py`       | Corrected grey shape only. No detail started                                                                                                                       |
| Terminus    | `shapes/terminus.py`    | Corrected grey shape only. Rabaan view is its weakest match                                                                                                        |
| Hutt        | `fleet/hutt.py`         | First-round model, before `plating.py`. No new detail started                                                                                                      |

`fleet/hammerhead.py`, `thranta.py`, `valor.py`, `terminus.py` and `interdictor.py` are the **old first
round** with wrong hulls. Replace them, using the forms in `shapes/`. Do not build on them.

The review page shows the Harrower in full, five grey shapes and the earlier Hutt.

### Half done: the component for the real map

`src/components/three/liveShip/` was moved out of the review page in the last commit:

- `LiveShip.tsx`: `<LiveShip model={{ light, full }} version="light" effects fallback={...} />`. It has
  its own loading and error handling, follows reduced motion and gives each instance its own moment, so
  two ships of one class do not flicker together.
- `createLiveShip.ts` does the work without React. `looks.ts` holds every colour and rhythm, by model
  name. `clock.ts` moves once per page frame, however many ships or canvases there are.

Types and lint pass, and a render in the harness looks right. **Not done since the move:** the page check,
the tests, the build, a test with many instances, a test of loading and failure, and the README note on
how to use it.

## How it fits together

1. **Hull.** `shapes/<ship>.py` holds measured proportions as plain volumes, using `shapes/form.py`.
   Script axes: +Y nose, +Z up, +X starboard, about 1 unit long. Export turns that into nose +Z, up +Y
   and scales the longest side to 1.
2. **Detail.** `fleet/<ship>.py` builds the finished ship with `kit.py` (turrets, engines, lamps, export)
   and `plating.py` (large plates, edge trenches, hangars). `kit.DETAIL` is `plain`, `full` or `light`.
   `plating.face` plates a flat polygon, `edge` makes two armour lips over a deep trench, `bay` a hangar.
3. **Paint.** `atlas.py` draws a trim atlas per side (`republic`, `sith`, `hutt`) and one seamless paint
   sheet per side for large plates. Materials: `hull` uses the atlas, `plates` the paint sheet.
4. **Shading.** `kit.finish` bakes soft shadow into vertex colour, and engine and hangar light into a
   second set of coordinates. It also exports named points (`engine_01`, `light_nav_01`, `bay_01`).
5. **Packing.** `pack.mjs` adds textures and compresses. `CLAY=1` packs a grey shape without paint.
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
CLAY=1 node pack.mjs .cache/raw/shapes .cache/atlas .cache/out/shape

# a finished ship beside the references
export OUT=output/ships/harrower RAW=scripts/ships/.cache/raw/full
python3 compare.py jobs .cache/h.json harrower && node shapes.mjs .cache/h.json && python3 compare.py sheet harrower

# checks and speed
node check-page.mjs /tmp/page          # binds 127.0.0.1:5181; a second argument runs one check by name
node measure.mjs '[{"ship":"sith_dreadnought","detail":"full","az":170}]' 3
node page-speed.mjs                    # the real page with escorts
"$BLENDER" -b --python-exit-code 1 -P .cache/count.py -- harrower   # triangles by kind of part
```

`publish.sh` lists the finished ships in `finished=(...)`. Add each one there, drop it from the shape
list, and change its entry in `src/prototypes/ships/ships.ts` from `stage: 'shape'` to `'finished'`.

### Measured on the Harrower with two light escorts, 1920 x 1080

On this PC's integrated AMD Radeon: 60 frames a second on the review page from the opening view, from
behind and at the closest zoom. In `measure.mjs`, a whole frame took 8.8 ms from behind and 16.7 ms very
close to the engines, the worst case. About 134 MB of textures and 8 MB of geometry (calculated). A real
laptop was never tested. Numbers from the new machine are not comparable with these.

## What did not travel in git

`output/` and `scripts/ships/.cache/` are ignored by git. In `output/ships/handoff`:

- `needed-in-cache/`: copy `night.hdr` and `count.py` into `scripts/ships/.cache/`. `live.mjs`,
  `measure.mjs`, `stills.mjs` and `render.mjs` need the sky map.
- `camera-fit/`: the camera solver and the points marked on each picture.
- `scratch/`: the engine test pictures and a render taken after the move of the effects.

Everything else in `.cache` rebuilds. The atlas takes about 50 s for all three sides.

## Tied to Windows

None of this has been run on Linux yet.

- **Blender path.** `make.sh` defaults to a Windows path. Set `BLENDER`.
- **`python`.** `make.sh` and `publish.sh` call `python`. Many Linux systems only have `python3`. It needs
  numpy and Pillow, and the camera solver needs scipy. Python 3.14 and Node 26 were used.
- **Browser graphics.** Seven scripts pass `--use-angle=d3d11`: `check-page`, `live`, `measure`,
  `page-speed`, `render`, `shapes`, `stills`. That is Windows only. Try `--use-angle=vulkan` or
  `--use-angle=gl`, then confirm the printed chip is real hardware and not SwiftShader before trusting
  any speed number.
- **Choosing the integrated chip.** `ADAPTER=0,113297` sets `--use-adapter-luid`, which is Windows only
  and specific to that PC. On Linux, `DRI_PRIME` is the usual way to choose.
- **Font.** `compare.py` and `camera-fit/grid.py` load `arial.ttf`. Use an installed font.
- **Tools.** `ffmpeg` is needed for clips, and Playwright needs `npx playwright install chromium`.
- **Port 5181** on the old PC belonged to someone else's server. The scripts use 5190 to 5195, except
  `check-page.mjs`.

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
- Use `.isMesh`, not `instanceof`: two copies of three.js can be loaded.
- `check-page.mjs` must run from the repository root folder, which it now does itself. Otherwise the
  page's styles go missing and the tests still mostly pass, so look at the pictures.
- Reduced motion needed more than still shaders: the camera's glide after a drag had to stop too.
- Flames with a shaped outlet must stay inside their own prism, or the close view becomes slow.
- Running `tsc -b` leaves `vite.config.js` and `vite.config.d.ts` in the root. Use `npm run typecheck`.

## Next steps, in order

1. Set up the machine: installs, `BLENDER`, graphics flags, font, the two cache files. Rebuild the
   Harrower and compare it with `output/ships/harrower/angles.png`.
2. Run lint, tests, build and `check-page.mjs`, to prove the move of the effects.
3. Harrower bridge. In the references each deck is a broad V seen from above: point forward, two flat
   swept front sides, clipped ends and a square back. A narrower base sits on the arms, then a wide deck,
   then the widest with two long horns trailing aft and outboard, then three narrower decks set back on
   top. Tune the underside fill (`0.15` in `surfaces.ts`). Rebuild, publish, commit.
4. Tools the other ships need, planned and **not written**:
   - a curved version of `plating.face`: plates over a smooth surface with real gaps, bevels and fewer
     steps in the light version, for the Valor's shells, Interdictor, Hutt body, Thranta blade and neck;
   - the same on any four-cornered patch, to plate the flat sides of a lofted block for the Hammerhead;
   - an `accent` material with its own worn paint, for brick red (Hammerhead), orange-copper (Thranta)
     and dull red edging (Valor). `createLiveShip.ts` already accepts a material with that name;
   - one paint sheet per ship instead of per side, with its own seams, wear and grime. Keep the
     Harrower's exactly as it is;
   - `plating.trench` assumes upright walls. Let its ledges follow the wall for sloping ones.
5. Hammerhead, Thranta, Hutt, Interdictor, Valor, Terminus. Commit each one as it lands.
6. README note for `LiveShip`, with tests for many instances, loading and failure.
7. Measure the heaviest ship with two escorts, then write the report.

Colours, engine layouts and what decides each ship are in `output/ships/references/review.md`. The later
corrections are in `output/ships/references/shape-check/review.md`.
