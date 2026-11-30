# Projection mapping

The visualizer window can replace the flat preview with one or more keystoned
outputs of the same frame. Each visual scene stores its own mapping. The
on-screen picture is the warp; this build does not open a second projector
output.

## Turn it on

1. Open the visualizer window (sidebar visualizer icon).
2. Leave **Visualizer** on. Off unmounts the canvas, so the corner editor is
   not there.
3. **Projection Mapping** toggles the mapping on the **active visual scene**.
   On hides the raw stage and draws the warped outputs. Off shows the unwarped
   frame. The flag starts off.

Corner order is top-left, top-right, bottom-right, bottom-left, in a unit
square (0..1). The editor clamps corners into that square. A singular quad
falls back to a bilinear pin so the mesh still draws.

## What an output is

An output is a crop of the source frame (`sourceRect`) placed through those
four corners. The preview draws every output. The selected output is the one
in the output menu; corner handles follow that output.

| Control | Effect |
|---------|--------|
| Add | Full-frame output, unit-square corners. |
| Duplicate | Copies the selected output and nudges corners by 0.04, then clamps to 0..1. A full-bleed quad does not move its right or bottom edge. |
| Split 2x2 | Replaces the selected output with four crops. Each crop is one quarter of that output's source rect, and its corners are the keystone of that quadrant. Names are `{name} 1`..`4`, row-major, top-left first. |
| Delete | Removes the selection. The last remaining output cannot be deleted. |
| Copy / Paste | In-memory clipboard for this window, not the system clipboard. |
| Copy To All | Writes the current mapping onto **every** visual scene. |
| Align Grid / Keystone / Output Grid | Preview guides. They do not change the warp. |
| Box Select | Marquee-select outputs. |

Edits save onto the active visual scene as you drag. Switching visual scenes
loads that scene's mapping. A corner drag in progress is not replaced by the
incoming scene until the drag ends.

The **Video Viewport** window shows the warped picture without handles or the
output toolbar (`viewportOnly`). Edit in the visualizer window.

## How the frame is drawn

The visualizer renders once. That canvas is copied in the same turn, because a
later animation frame reads a cleared WebGL buffer and the warp would go black.
The copy is sampled as a texture:

- WebGL (WebGL2, else WebGL1) draws each output as a 16×16 projective mesh.
  Crop is the mesh UVs. Blend is off.
- If that context fails, each output is a canvas crop of `sourceRect` with a
  CSS `matrix3d` homography. That fallback is one quad, not the subdivided mesh.

The animation loop pauses while the document is hidden and resumes when it is
visible again.

## What this build does not do

`docs/visualizer-projection-mapping-plan.md` is the earlier research note.
These parts of that note are not in the app:

- Opacity, blend mode, feather, or masks
- Per-output gamma or brightness
- A Three.js render-target pass (the warp is a second canvas over the
  visualizer canvas)
- A separate display output per surface

## Helios trace is not in the UI

Release 1.3.0 added a single-DAC Helios session, and the visualizer can trace
the frame through the **active** output's keystone. The panel is not mounted:
`showLaserOutput` in `src/renderer/visualizer/Visualizer.tsx` is `false`, so
Scan, Connect, Arm, and Trace are not on screen. Nothing in the UI calls the
Helios IPC.

The session, if something else calls it, stays blank until armed. Connect
leaves the DAC disarmed. Points sent while disarmed are ignored. Quit calls
`heliosShutdown`, which stops output and closes the device. Only USB
VID `0x1209` / PID `0xe500` is scanned, and only one DAC is held.

Trace limits, for when that panel is enabled:

| Limit | Value |
|-------|--------|
| Sample | 80×45 of the visualizer canvas |
| Effects | Edge trace (gradient magnitude ≥ 46) or dot sample (every other pixel, luma ≥ 32) |
| Point cap | 3000 (protocol allows 4095) |
| Point rate | 30000 pps |
| Send spacing | At most one frame per 70 ms, and only while the visualizer loop is running |
| Warp | Active output only, and only while mapping is on. Points more than 0.02 outside that source rect are dropped. Mapping off keeps full-frame normalized points. |
| Test pattern | Green square. The panel refuses it while trace is on. Trace does not arm the DAC. |

An empty trace frame calls `stopOutput`. Turning trace off sends an empty
point list.

## Persistence

Mapping lives on each visual scene (`config.projectionMapping`) inside the
**Visual Scenes** project section. See [Project files](PROJECTS.md).

Helios connect, arm, and trace are process state. They are not in the `.cap`
file.

## Code

- Page toggle: `src/renderer/pages/VisualizerPage.tsx`
- Editor, save, split: `src/renderer/visualizer/Visualizer.tsx`
- GPU mesh: `src/renderer/visualizer/ProjectionMappingGpuCompositor.ts`
- Homography: `src/shared/projectionHomography.ts`
- Load clamp: `normProjMapCfg` in `src/visualizer/threejs/layers/LayerConfig.ts`
- Helios session: `src/main/engine/laser/heliosSession.ts`,
  `src/shared/heliosOutput.ts`,
  `src/renderer/visualizer/traceVisualizerFrame.ts`
