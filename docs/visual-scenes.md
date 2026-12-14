# Visual scenes and built-in generators

A visual scene is one saved look for the visualizer: a stack of layers, post
effects, optional camera moves, and a transition into the next scene. **Add VJ
looks** inserts starter looks whose names are missing. Each one is a normal
scene you can edit, duplicate, or delete.

**File → New Project** chooses the starting list:

| Choice | Visual scenes |
|--------|----------------|
| **Empty Project** | The 30 starter looks below (`initState` → `initVisualScenesState`). |
| **Default Scenes** | The 12 looks in `src/renderer/redux/defaultSave.json` (Beat Grid + Bloom through Energy Stack). None of those names match the starter bank, so **Add VJ looks** appends all 30 and selects Slow Sky. |

Light-scene generation does not touch this list. See
[scene generation](scene-generation.md).

## Use the list

The visual scene column (same list as light scenes, on the visual side) has:

| Control | What it does |
|---------|----------------|
| Row click | Makes that scene active. |
| Crossed-out icon | `autoEnabled` is off, so auto skips the row. Click to include it again. |
| **auto** | Advances on the beat. The number beside it is the period (1–64). |
| **Scene Transition** | Cut, fade, dissolve, or flash for the **active** scene, plus a time slider. |
| **Add VJ looks** | Appends starter looks whose names are not already in the list. |
| New scene | Appends one default look named `Name` (see below). |

You cannot delete the last remaining scene. A second click on new scene within
400 ms is ignored.

**Add VJ looks** matches the scene **name** exactly. Renaming Honeycomb and
clicking the button adds Honeycomb again. If every starter name is already
present, the button changes nothing. The first look it actually inserts becomes
the active scene.

### What a new scene contains

**New scene** is not a starter look. It uses `initBuiltinVisualizerConfig`:

- Preset name `Pulse Grid`
- Layers: Beat Grid, Spike Ball, Classic 1.03 Particle Text
- Effects: Bloom, Film Grain, Vignette
- No camera moves, and **Shuffle Camera Effects** on

**+ Layer** in the visualizer editor appends the next plate in the generative
list (Living Fractal, Kaleidoscope, Oil & Water, …), not a copy of the selected
layer. Layer 0 blends **Alpha**. Later layers default to **Add**.

### Save and import a look

In the visualizer editor, **Save Scene** writes the current builtin config as
JSON:

- `schema`: `captivate.visualizer.scene`
- `version`: `1`
- Extensions: `.captivate-visscene` or `.json`

**Import Scene** accepts that wrapper, or a raw builtin config object. Either
way the file is passed through `normBuiltinVisCfg` (unknown generator and
effect types fall back, sliders clamp). This file is the look only. It is not
a `.cap` project.

## Starter bank

`createVjLookScenes` builds 30 looks, then sorts by stored energy, then name.
Every starter look has `autoEnabled: true` and **Shuffle Camera Effects** off,
so its camera moves play in list order. Slider links are **Manual**. The
numbers in the preset are the look.

Stored energy is `epicness` from 0 to 1. The visual scene row does not show an
energy slider, and visual auto does **not** pick by that number. Light scenes
do. See [Auto](#auto).

| Look | Energy | Transition | Lead |
|------|--------|------------|------|
| Slow Sky | 0.06 | Fade 1400 ms | Clouds |
| Oil Slick | 0.10 | Fade 1100 ms | Oil & Water |
| Still Water | 0.14 | Fade 1200 ms | Fluid |
| Deep Spiral | 0.18 | Fade 1600 ms | Living Fractal |
| Nebula Drift | 0.22 | Fade 1000 ms | Nebula |
| Aurora | 0.26 | Fade 900 ms | Aurora |
| Soft Body | 0.30 | Fade 700 ms | Oil & Water |
| Honeycomb | 0.34 | Dissolve 640 ms | Hex Grid |
| Color Wash | 0.38 | Dissolve 700 ms | Plasma |
| Title | 0.40 | Fade 480 ms | Light Rays + text `LIVE` |
| Folded Room | 0.42 | Fade 560 ms | Kaleidoscope |
| Wave Field | 0.46 | Dissolve 520 ms | Waves |
| Audio Halo | 0.50 | Fade 420 ms | Audio Ring |
| Scope | 0.54 | Fade 360 ms | Oscilloscope 3D |
| Ribbon | 0.58 | Dissolve 400 ms | FFT Ribbon |
| Milkdrop | 0.60 | Fade 360 ms | projectM plate (empty preset path) |
| Knot | 0.62 | Dissolve 380 ms | Torus Knot |
| Cube Field | 0.66 | Dissolve 320 ms | Cubes |
| Triangle Swarm | 0.68 | Dissolve 300 ms | Triangles |
| Ray Cathedral | 0.70 | Dissolve 280 ms | Light Rays |
| Vortex | 0.74 | Dissolve 260 ms | Vortex |
| Tunnel Rush | 0.76 | Dissolve 240 ms | Light Tunnel |
| Voxel | 0.80 | Dissolve 220 ms | Voxel Pulse Grid |
| Spike | 0.84 | Flash 200 ms | Spike Ball |
| Warp Stars | 0.86 | Dissolve 180 ms | Stars |
| Afterimage | 0.88 | Dissolve 200 ms | Vortex |
| Glitch Grid | 0.90 | Cut | Beat Grid |
| Edge Cut | 0.92 | Cut | Particles |
| Strobe Tunnel | 0.95 | Flash 140 ms | Light Tunnel |
| Drop | 1.00 | Flash 120 ms | Light Rays + text `DROP` |

Cut looks are created with `durationMs: 0`. Cut ignores that number. If you
change the blend to fade, dissolve, or flash, the renderer uses the stored
time and raises anything under 80 ms to 80 ms.

Milkdrop is a full-frame **projectM** layer with an empty preset path. Image,
video, RTSP, and NDI are the other non-procedural sources. RTSP and NDI output
are in [visualizer streaming](visualizer-streaming.md). Changing only the
projectM preset path reloads that preset on the existing session. It does not
rebuild the layer.

## Generators

The editor groups generators as **Generative**, **Shapes**, **Audio**, and
**Classic**. These plates fill the frame (a shader quad, not a swarm of
meshes):

Living Fractal, Kaleidoscope, Oil & Water, Fluid, Soft Solid, Plasma, Light
Tunnel, Aurora, Hex Grid, Vortex, Clouds, Light Rays.

Text is a canvas plate (1024×256), not one of those full-frame shaders.

Sliders are 0–1 unless noted. A link to Visual Slider 1–8 **replaces** the
stored number with that slider. It does not scale it. A missing slider value
falls back to 0.5. Position and rotation clamp to −1…1.

The editor hides Density when the generator does not use it (Geodesic Sphere,
Imported OBJ/STL, Text) and hides Speed for Spectrograph and Text. Quantity is
shown for Spheres, Cubes, Triangles, and Particles. Variety is shown for those
four and for the full-frame plates.

### Living Fractal, Hex Grid, Fluid

| Generator | Density | Speed | Scale | Variety |
|-----------|---------|-------|-------|---------|
| Living Fractal | Escape iterations, 190 at 0 through 260 at 1 | How fast the spiral turn advances | Frames one turn of the spiral | Band spacing |
| Hex Grid | Cell count. The field is scaled by 4.5 at 0 through 14 at 1, then corrected for a 16:9 frame | Scroll and pulse | Extra zoom, 1.35 at 0 through 0.7 at 1 | Wall thickness |
| Fluid | How many beat splashes | Slosh and wave stiffness | Splash radius | How long ripples last |

Fractal travel advances by `dt × (0.04 + speed × 0.12)` and wraps one
self-similar turn (about 3.294). A single frame contributes at most 0.1 s of
that rate, so a hitch does not skip the turn.

Fluid is a 128×72 height field, four substeps, with `dt` capped at 0.05 s.
Height stays within ±1.1. A splash fires when beat pulse crosses 0.45 and the
0.12 s cooldown has elapsed. Drop count is 1 plus a random integer up to
`round(density × 3)`, so density 0 is one drop and density 1 is one to four.
Radius is `1.8 + scale × 2.2`. Damping is `2.2 − variety × 1.6` (higher
variety rings longer).

Soft Solid is a spring body, not that water grid. Density sets the point count
`6 + density × 14`, then clamped to 1–20. Variety is stiffness (`2 + variety ×
18`).

Kaleidoscope variety is the mirror count: 3 at 0 through 14 at 1, as a whole
number.

## Effects

Each effect has an amount from 0 to 1. Enabled effects of the **same type add**,
then the sum clamps to 1. A Visual Slider link replaces that effect's amount
the same way layer links do.

Default amounts when you add an effect:

| Amount | Effects |
|--------|---------|
| 0.20 | Film Grain |
| 0.25 | Vignette |
| 0.35 | Scanlines |
| 0.42 | Strobe |
| 0.45 | Bloom, ASCII, Anaglyph, Parallax Barrier, Pixelate, Radial Blur, Edge, Beat Flash |
| 0.50 | After Image |
| 0.65 | Glitch |
| 0.70 | BPM Sync, Audio React, Rim Light |
| 1.00 | Color Sync, Position Sync, Stage light map |
| 0.30 | Everything else, including Blur, Chroma Shift, Hue Shift, Mirror, Invert, Posterize |

Rim Light also has an azimuth, 0–1, with 0.5 straight behind the camera.
Azimuths from enabled rim lights are weighted by amount.

A custom effect with resolved amount 0 does not run. If it returns a patch of
other effect types, each value is added after multiplying by the custom
amount, then clamped to 0–1. A thrown custom generator or effect logs once.

## Camera

Camera moves are zoom, dolly, beat punch, orbit, spiral, fly around, pan,
tilt, crane, whip pan, dutch, barrel roll, shake, and handheld. Each has a
length in beats. The default is 4.

While the visualizer is running, a length below 1 is treated as 1 beat. On
project load, the length is rounded and clamped to 1–32. When the length
elapses, **Shuffle Camera Effects** picks any enabled move at random. With
shuffle off, moves cycle in order. An empty camera list holds the camera
still. Starter looks turn shuffle off.

## Transitions

Switching scenes uses the **incoming** scene's transition
(`control.visual.byId[active].transition`). The controls edit whichever row is
active, so they describe the blend you will see the next time you select that
row. The table above is that incoming blend.

| Blend | Behavior |
|-------|----------|
| Cut | Instant. The time value is ignored. A viewport that is 1 pixel or smaller on either side also cuts. |
| Fade | Crossfade (`mix` of the two frames). |
| Dissolve | Each pixel switches when a hash of its position passes the blend amount. |
| Flash | Same crossfade as fade, plus a white lift of `sin(amount × π) × 0.22` (peak 0.22 at mid-blend). |

The time slider is 80–3000 ms in steps of 20. At render time, fade, dissolve,
and flash clamp the stored time to 80–6000 ms. On project load, a missing,
non-finite, or non-positive time becomes 420 ms. Any other finite time is
rounded and clamped to 80–6000 ms.

Layer **Dissolve** is separate. It is a blend mode: normal blending with
opacity jittered between 0.7× and 1.3× the layer mix. **Add**, **Screen**, and
**Dodge** all use additive blending. **Multiply** and **Overlay** both use
multiply blending. **Alpha** uses normal blending.

## Auto

Visual auto and light auto are separate. Both wait `quantum × period` beats.
Quantum comes from the clock (the default time state uses 4, so period 1 waits
4 beats). A manual scene change restarts that wait.

When the wait elapses, visual auto picks a **random** scene among rows that
are not skipped. It does not call closest-energy matching. The **energy** and
**audio** toggles are rendered only for light scenes. Stored `epicness` on a
visual scene is still saved and clamped to 0–1, including the starter bank
above.

## Pitfalls

- The starter comment in `visualizerPresets.ts` describes an energy ladder.
  Visual auto does not use it. Light auto does, when **energy** is on.
- **Add VJ looks** will not refresh a look you edited in place. It only
  inserts missing names.
- Glitch Grid and Edge Cut store a 0 ms time because they cut. Switching them
  to a timed blend starts from that 0, which the renderer lifts to 80 ms.
- Screen is not a distinct blend equation from Add. Overlay is not distinct
  from Multiply.
- Stars and Nebula rebuild geometry when quantity, variety, or density
  changes, but the editor does not show a Quantity slider for them.
- A projectM preset-only edit keeps the session. Changing generator, source
  type, text, or (for spheres, cubes, triangles, stars, particles, and nebula)
  quantity, variety, or density rebuilds the layer.

## Codepaths

| Piece | Path |
|-------|------|
| Starter looks | `src/shared/visualizerPresets.ts` (`createVjLookScenes`) |
| Empty project | `initState` → `initControlState` → `initVisualScenesState` in `src/shared/Scenes.ts` |
| Default Scenes template | `defaultState` overlays `src/renderer/redux/defaultSave.json`, then `fixState` |
| New-project dialog | `src/renderer/overlays/NewProjectDialog.tsx` |
| Add / new / delete | `addVjLooks`, `newScene`, `removeScene` in `controlSlice.ts` |
| Auto pick | `handleAutoScene` in `src/shared/autoScene.ts` |
| Load clamps | `fixVisualScenes`, `normalizeVisualSceneTransition` in `src/shared/fixState.ts` |
| Generators, effects, links | `src/visualizer/threejs/layers/BuiltinVisualizer.ts` |
| Plate shaders and the water grid | `src/visualizer/threejs/layers/generativeShaders.ts` |
| Scene blend | `beginSceneTransition` in `src/visualizer/threejs/VisualizerManager.ts` |
| Editor, save, import | `src/renderer/visualizer/BuiltinVisualizerEditor.tsx` |

## Related

- [Visualizer streaming](visualizer-streaming.md) — RTSP / NDI out, and incoming relays used as layer sources
- [Audio input](audio-input.md) — beat pulse and energy that drive splashes and audio layers
- [Scene generation](scene-generation.md) — light scenes only
- [Show control](show-control.md) and [MIDI mapping](midi-mapping.md) — map the visual **auto** button and scene index
