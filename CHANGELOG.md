# Changelog

## 1.3.3

### Features

- MCP show control: Captivate can run a localhost MCP server so AI tools read show status, drive scenes, one-shots, Performance, mixer, blackout, and transport, and set up the rig. Rig tools can import fixture types, patch fixtures, assign universes and USB DMX adapters, and clear a stale adapter assignment. Enable it in Connections. It uses the same show PIN as LAN remote control.
- Lotus Lantern Bluetooth beta: an experimental Extras toggle adds a sidebar page to find, connect, group, and sync Lotus Lantern flow toys. Scene splits send group color and brightness. This has not been tested with real toys.
- Connections stacks each column at its own panel height. Pro DJ Link sits directly under Ableton Link, and the menu uses one column on a narrow window.

### Fixes

- Lotus Lantern toys stay in their own groups, saved toys can reconnect, and a Lotus Lantern split does not also drive DMX fixtures through virtual All.
- MCP rig setup reports an error when a write does not land in show state, and it rejects unknown USB DMX devices.

## 1.3.2

### Features

- sACN (E1.31) output can be enabled in Connections and sends selected universes by multicast or unicast.
- Color Organ maps audio bands to color and position, with Left/Right/Center and Front/Back fixture maps, and peak decay.
- Auto Generate uses a professional look library and hit catalog. Scenes and one-shots follow the Full Rig hand-built look rules: full-stage soft washes, real narrow sweeps, mover split separation, Sin pan/tilt, crowd-side aim, spectrum Color Organ, and Audio Energy to saturation and brightness.
- Fixture channel and split-range edits preview live on every patched fixture of that type.
- Nested split maps use absolute DMX ranges, wheel Rotate / Shake / Move subtypes, and absolute priority cascade.
- Add Params offers Gobo and Prism when those maps live inside split channels. Optics sliders can break out per fixture type.
- Z Depth pads on splits, including when Add Params arms depth.
- Free Aim pad guides: pan Left / Center / Right / Rear and tilt Floor / Ceiling from mover calibration, with soft detents.
- Lighting 3D emitters glow and throw beams; gizmo moves write fixture location.
- Visualizer sources: Fit Screen, Fill Screen, Tile Image, animated images, and screen capture.
- VJ pattern generators, Subtract / Lighten / Darken blends, and extra picture effects. Starter looks include Wash Bed, Metaball Drift, Rain Grid, and Tape Rings. New projects include visualizer presets.
- Projection mapping lives on the visualizer, with a tool ribbon for mirror, rotate, and transform.

### Fixes

- Play NDI and USB cameras from one visualizer preview.
- Performance pad grid fits the window from a cell size.
- Remote-control PIN is not disclosed to LAN clients.
- One-shots are cloned before normalizing a project load.
- Linux starts when the ALSA sequencer cannot be opened. MIDI stays unavailable until a sequencer is present.
- Mixer overrides on unpatched addresses stay in the DMX output, including channels shown by All channels. JSON-null mixer slots stay inactive.
- Unversioned legacy `.captivate` project samples open again.
- Clicking a performance pad body selects it while Edit is unlocked.
- Cancel closes the New Project dialog.
- Unpackaged About shows the application version.
- Tour copy points autosave at File > Autosave. Continue / Skip require the click and close open modals.
- The unfinished Share page is removed. Share to Library stays available on fixtures.
- Restored windows stay on screen. Resize-observer loop errors are ignored.
- Visualizer and lighting playback keep running when windows lose focus, are hidden, or minimized.
- Visualizer window stays responsive during scene list updates.
- Audio capture settings persist across restarts.
- Living Fractal reacts more clearly to music and costs less per frame.
- Tile repeats stay bounded when Tile Scale moves toward smaller tiles.
- Open DMX USB frames are serialized so BREAK cannot overlap UART TX.
- Custom channel defaults stay outside their controllable span.
- Color Organ layouts work for mid-stage banks.
- Z-Depth pad no longer collapses to a thin border.
- Mover calibration and color-wheel maps persist after Save DB/Project.
- Number fields commit on blur, not each keystroke.
- Scene HTP lets Prism Off and low Patterns beat fixture defaults.
- Free Aim pad right aims stage right.
- MIDI pan/tilt updates the live cursor and DMX immediately.
- Performance page has MIDI and keyboard assign.
- Sidebar page buttons stay clickable during MIDI learn.

## 1.3.0

### Show control

- Performance pads and sliders can drive several scene routes plus MIDI and OSC outs.
- Show-control hub for MIDI, OSC, Ableton Link tempo roles, and Pro DJ Link BPM follow.
- One-shot DMX cues.

### Visuals

- Starter VJ looks, added from the visual scene list and editable like any other scene.
- Generative plates, including a living fractal, a honeycomb, and a sloshing water surface.
- projectM preset pack ships with the app. A missing pack is installed into the app’s settings on first use.
- The detached visualizer keeps its own On/Off state.

### Projection

- One keystone homography shared by the projection preview and point mapping.
- Helios tracing through the projection keystone is present in the codebase and stays off in the shipped visualizer until that output is finished.

## 1.2.1

### Fixes

- Quit confirm no longer blocked by the interactive tutorial coach overlay.
- Closing the app is more reliable when a pre-exit save stalls: choose Save and Quit or Quit Without Saving.
- Detached window close confirm uses the same critical dialog stack as app quit.

## 1.2.0

### Show control

- Group intensity ceilings (GRP) under Master, with MIDI-assignable sliders.
- Chase, and split beat-coordinated behavior (randomizer, chase, LFOs, strobe) follows each split’s phase offset.
- Optional mover group kinematics.

### Themes & UI

- White, Captivate, and Black themes, plus loadable `.cth` theme files.
- Label, mixer, and position-pad polish (size via secondary drag; Feather kept).

### Fixtures & scenes

- Scene generation wizard, smart fixture groupings, and a first-run tutorial.
- Master channel assignment and detached preview window close crash fixes.

## 1.1.3

### Fixes

- macOS: stop wiping koffi’s prebuilt natives during darwin universal rebuild (app no longer crashes on launch with “Cannot find the native Koffi module”).
- macOS: prefer vendor universal prebuilds for `usb` / `@serialport/bindings-cpp`; install correct-arch `ffmpeg-static` and projectM runtime per DMG in afterPack.
- Lazy-load koffi so a missing native cannot brick main-process boot.

## 1.1.2

### Show control & DMX

- Audio LFO envelope correctness (per-split state, beat clock, peek vs advance).
- Randomizer slot identity and universe-safe lookup.
- Gobo/prism mid-slot DMX, focus clamp, and safer type lookups.
- Modulation matrix dedicated-group / movers filter fixes.

### Packaging & docs

- projectM packaging env fixes; README CI/release badges.
- Release CI screenshot review pack (artifact + `screenshots-review.zip`, not auto-merged).
- Fixture-rich screenshot demo project (`tools/screenshots/fixtures/demo.cap`).

### Fixes

- Scene remove/copy guards, audio stream start race, mixer slice naming, and related hardening.
- Project load no longer mutates frozen Redux device state when a save omits the device slice.
- Atmospherics no longer infinite-loops (React #185) when selecting a fixture without existing control config.

## 1.1.1

### Audio input

- Advanced Music Energy controls: energy response, dynamics, and rhythm emphasis in the audio input menu.

### Connections & fixes

- Ableton Link toggle and status stay in sync while transport is playing.
- Windows CI native rebuild fix for updated GitHub Actions runner images.

## 1.1.0

### Projects & fixtures

- File-based projects (`.cap` + `.cfx`), New Project dialog, file autosave, and Recent Projects.
- Subfixtures, emitter layout editor improvements, and fixture mapping/placement polish.

### Show engine & UI

- True transport stop/play freeze with live mixer, audio, and patching while paused.
- Instant DMX response for master, blackout, split params, and mixer overrides.
- Smoother engine/UI timing, engine-synced beat meter and mixer display, canvas LFO graph.
- Redesigned status bar; wide master fader and aligned blackout control.
- Lighting 3D preview improvements and detached preview window.

### Fixes

- Transport resume jump, live control lag, UI stutter, beat gauge drift, mixer display lag, and layout regressions.
- Windows/macOS packaging and CI build fixes.

## 1.0.1

### Community fixture library

- **Search For Fixture Online** now includes **Captivate Community Library** — download fixtures other users have shared, organized by manufacturer and model.
- **Share to Library…** on any fixture sends your definition to the community library after a quick GitHub sign-in in your browser (paste the sign-in code from your clipboard when asked).
- Clear step-by-step progress in the share dialog so you know what happens from sign-in through publishing.
- Help links and documentation for browsing and sharing fixtures.

### Fixtures improvements

- Cleaner **Fixtures** list layout with easier-to-read rows and **Load DB** / **Save DB** always at the bottom.
- **Fixture mapping** panel updates: compact position and rotation controls, clearer help, and options that match your fixture settings (including Z depth when enabled).
- Small polish across fixture editing and online search.

## 1.0.0

- First public release of Captivate 2.

## 0.9.4

- Initial Beta release
