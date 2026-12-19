# Changelog

## 1.3.2

- Linux starts when the ALSA sequencer cannot be opened. MIDI stays unavailable until a sequencer is present.
- Mixer overrides on unpatched addresses stay in the DMX output, including channels shown by All channels.
- Unversioned legacy `.captivate` project samples open again.
- Clicking a performance pad body selects it while Edit is unlocked.
- Cancel closes the New Project dialog.
- Unpackaged About shows the application version.
- Tour copy points autosave at File > Autosave.
- sACN (E1.31) output can be enabled in Connections and sends selected universes by multicast or unicast.
- The unfinished Share page for sharing scenes and fixtures is removed. Share to Library stays available on fixtures.
- VJ pattern generators cover color wash, gradient, noise, checkerboard, stripes, metaballs, Lissajous, fire, rain, rings, moire, waveform, smoke, grid, ripple, dots, and color bars. They use the existing density, speed, scale, variety, mix, color, beat, and visual slider controls.
- Layer blend modes include Subtract, Lighten, and Darken.
- Picture effects include Solarize, Threshold, Sharpen, Emboss, Tile, Twirl, Fisheye, Kaleidoscope, Slice, VHS, Duotone, Contrast, and Saturation. Amount follows the effect slider and can be linked to a visual slider.
- Layer sources include animated images (GIF, WebP, APNG) and screen capture.
- Starter looks include Wash Bed, Metaball Drift, Rain Grid, and Tape Rings.
- Twenty-one additional starter looks cover fire, rain, checker, stripes, scopes, moire, dots, color bars, ripples, smoke, camera and loop sources, and the newer blend modes and picture effects.
- Auto Generate scenes and one-shots follow the Full Rig hand-built look rules: full-stage soft washes, real narrow sweeps, mover split separation, Sin pan/tilt, crowd-side aim, spectrum Color Organ, and Audio Energy to saturation and brightness.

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
