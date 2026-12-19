## What's new in Captivate 2 1.3.2

This patch adds sACN output, Color Organ, a professional Auto Generate library, mover pad guides, and a larger visualizer toolkit, plus fixture, MIDI, and playback fixes.

### New features

- **sACN (E1.31)** — Enable sACN in Connections and send selected universes by multicast or unicast.
- **Color Organ** — Split block maps audio bands to color and position. Fixture maps: Left → Right, Right → Left, Center Out. With Z Depth on: Front → Back and Back → Front. Peak decay holds and releases band hits over beats.
- **Auto Generate** — Rewritten around a professional look library and a hit catalog for one-shots. Looks stay intentional: readable mover paths, gobo/prism craft, Color Organ, and music without modulation soup. Generated scenes and one-shots follow the Full Rig hand-built look rules: full-stage soft washes, real narrow sweeps, mover split separation, Sin pan/tilt, crowd-side aim, spectrum Color Organ, and Audio Energy to saturation and brightness.
- **Live channel preview** — While a fixture channel or range is open, edited values go out live on every patched fixture of that type, then restore when editing ends.
- **Absolute split ranges** — Nested maps and continuous leaves use absolute DMX min/max. Wheel Rotate / Shake / Move subtypes add scene sliders. Ranges cascade by absolute priority.
- **Gobo / Prism / Focus** — Add Params offers Gobo and Prism when those maps live inside split channels. Optics sliders can break out per fixture type. Wheel maps use the split-range names.
- **Z Depth pads** — Location Z/depth pads on splits, including when Add Params arms depth.
- **Free Aim pad guides** — Pan Left / Center / Right / Rear and tilt Floor / Ceiling with an elevation rail, placed from mover calibration, with soft detents. Upright: center Ceiling, top and bottom Floor. Hung: swapped.
- **Lighting 3D** — Emitters glow and throw beams that follow color and brightness; gizmo moves write fixture location so positions stick.
- **Visualizer sources** — Fit Screen, Fill Screen, and Tile Image. Animated images (GIF, WebP, APNG) and screen capture.
- **VJ generators** — Color wash, gradient, noise, checkerboard, stripes, metaballs, Lissajous, fire, rain, rings, moire, waveform, smoke, grid, ripple, dots, and color bars.
- **Layer blends** — Subtract, Lighten, and Darken.
- **Picture effects** — Solarize, Threshold, Sharpen, Emboss, Tile, Twirl, Fisheye, Kaleidoscope, Slice, VHS, Duotone, Contrast, and Saturation.
- **Starter looks** — Wash Bed, Metaball Drift, Rain Grid, Tape Rings, plus looks for the newer generators, blends, effects, and camera/loop sources. New projects include visualizer presets.
- **Projection mapping** — Mapping lives on the visualizer (shared across scenes). Tool ribbon: mirror, rotate, and transform.

### Fixes

- Play NDI and USB cameras from one visualizer preview.
- Performance pad grid fits the window from a cell size.
- Remote-control PIN is not disclosed to LAN clients.
- One-shots are cloned before normalizing a project load.
- Linux starts when the ALSA sequencer cannot be opened. MIDI stays unavailable until a sequencer is present.
- Mixer overrides on unpatched addresses stay in the DMX output, including All channels. JSON-null mixer slots no longer force channels to 0%.
- Unversioned legacy `.captivate` project samples open again.
- Clicking a performance pad body selects it while Edit is unlocked.
- Cancel closes the New Project dialog.
- Unpackaged About shows the application version.
- Tour copy points autosave at File > Autosave. Tour Continue / Skip require the click and close open modals.
- The unfinished Share page is removed. Share to Library stays on fixtures. A saved Share page opens Universe.
- Restored windows stay on screen. Resize-observer loop errors are ignored.
- Visualizer and lighting playback keep running when windows lose focus, are hidden, or minimized.
- Visualizer window stays responsive during scene list updates.
- Audio capture settings persist across restarts so visualizer layers keep reacting.
- Living Fractal reacts more clearly to music and costs less per frame.
- Tile repeats stay bounded when Tile Scale moves toward smaller tiles.
- Open DMX USB frames are serialized so BREAK cannot overlap UART TX. Refresh defaults to 25 Hz with post-drain timing for wireless headroom.
- Custom channel defaults stay outside their controllable span.
- Color Organ layouts work for mid-stage banks.
- Z-Depth pad no longer collapses to a thin border.
- Mover calibration and color-wheel maps persist after Save DB/Project.
- Number fields commit on blur, not each keystroke. Split-range Min/Max/setting clicks preview absolute DMX.
- Scene HTP lets Prism Off and low Patterns beat fixture defaults.
- Free Aim pad right aims stage right.
- MIDI pan/tilt updates the live cursor and DMX immediately.
- Performance page has MIDI and keyboard assign (StatusBar plus MIDI / Keys toggles).
- Sidebar page buttons stay clickable during MIDI learn.

### Installing

Download the installer for your operating system below. You can install over Captivate 2 1.3.0; projects and settings are kept.

#### macOS install

Captivate 2 is not Apple-notarized. Download the **architecture-specific** DMG:

- **Apple Silicon (M1–M4):** `Captivate.2-1.3.2-arm64.dmg`
- **Intel Mac:** `Captivate.2-1.3.2-x64.dmg`

Check **About This Mac** → **Chip** (Apple M…) vs **Processor** (Intel). Do not use a generic `.dmg` without `-arm64` or `-x64` if both are listed.

First launch: drag to **Applications**, then **right-click → Open** and confirm. Full steps: [docs/MACOS-INSTALL.md](https://github.com/NicholasTracy/captivate-2/blob/Main/docs/MACOS-INSTALL.md).
