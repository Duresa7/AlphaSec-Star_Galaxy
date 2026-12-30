# Prototype: three directions for the ship view

Question: what should an opened fleet look like, so that it belongs in Star Wars and stays easy to read?

Nothing here is meant to be merged. It only runs in development, behind `?view=`:

| `?view=`    | Idea                                                        |
| ----------- | ----------------------------------------------------------- |
| `today`     | The map as it is                                            |
| `targeting` | A targeting computer: every readout is tied to its own ship |
| `holotable` | A briefing room: the fleet stands over a holotable          |
| `datapad`   | An officer's datapad, built by the side the fleet is on     |

`&open=<fleet or system ID>` opens something at once. Works in both looks. The switcher at the top
changes direction in place.

The hooks outside this folder are marked `Prototype`: `modern/Modern.tsx`, `console/Console.tsx` and
`scene/CloseUp.tsx`.
