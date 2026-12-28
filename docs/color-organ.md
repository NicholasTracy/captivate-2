# Color Organ

Per-split audio spectrum mapper. Color Organ turns live audio bands into
assigned colors, then mixes those hues across the split’s fixture bank or LED
pixels. Saturation and brightness stay on the HSB pad and other scene drivers.

## Intent

Use Color Organ when a wash should follow the music’s spectrum instead of a
single pad hue. Each band keeps its own color. Fixtures sample that spectrum
by stage position (or LED pixel index). The mix slider decides how far the
organ pulls hue away from the pad.

Color Organ needs **Audio Mode** on and transport **playing**. With audio off,
or with transport stopped, the organ has no live spectrum to follow.

## Setup

1. Turn on **Audio Mode** and pick an input ([audio input](audio-input.md)).
2. Start transport.
3. On a light split, choose **Add Params → Color Organ**. The mix starts at
   **1.0**.
4. Keep HSB (or a color wheel that follows hue) on the split so the mixed hue
   can reach fixture channels.
5. Edit band colors, band count, **Position shift**, **Decay**, and
   **Fixture Map**.

The Color Organ panel sits behind the HSB pad. Removing the **Color Organ**
slider hides the panel. Band colors and map settings stay on the split and
return if you add the param again.

The mix slider is a normal `setBaseParam` control (`colorOrgan`), so it can be
MIDI-learned, modulated, and saved with the light scene.

## Controls

| Control | Saved field | Range | Default | Effect |
|---------|-------------|-------|---------|--------|
| Band colors | `colorOrgan.colors` | 2–8 hex colors | 6-color default palette | One color per spectrum band, low to high. |
| Band count | length of `colors` | 2–8 | 6 | Log-spaced bands from 40 Hz to `min(12000, nyquist)`. |
| Position shift | `colorOrgan.positionShift` | 0–1 | 0.65 | How far band energy moves each color along the spectrum. Bank offset scale is `0.35 + shift * 0.65`. |
| Decay | `colorOrgan.decay` | 0–1 | 0.45 | Peak hold. `0` follows the spectrum immediately. Higher values let peaks hang. |
| Fixture Map | `colorOrgan.fixtureLayout` | see below | Left → Right | How the bank or pixel strip samples the spectrum. |
| Color Organ mix | `baseParams.colorOrgan` | 0–1 | 1.0 when added | Hue lerp from the pad toward the sampled organ hue. Mix `0` leaves pad hue unchanged. |

Default band colors:

`#ff2d2d`, `#ff8a1f`, `#f2e14a`, `#3dcc62`, `#2f7dff`, `#b44cff`

(The 7th and 8th slots, if added, are `#ff4fbf` and `#4ce0d2`.)

### Fixture Map

Always available:

| Map | Behavior |
|-----|----------|
| Left → Right | Low bands on the left of the bank. |
| Right → Left | Horizontal flip. |
| Center Out | Spectrum starts at the bank center and runs outward on both sides. |

When **Enable Z Depth** is on, two more maps appear:

| Map | Behavior |
|-----|----------|
| Front → Back | Along fixture `window.z`. High Z is toward the stage / front. |
| Back → Front | Depth flip. |

If Z Depth is turned off while a Front/Back map is selected, the UI writes
**Left → Right**. DMX output also falls back to Left → Right while depth is
off.

XY maps use fixture `window.x`. If the split’s chase **slot axis** is
vertical, XY maps use `window.y` instead (top of stage toward spectrum 0).

## How a frame is built

```text
Audio spectrum (Audio Mode on)
  → log bands 40 Hz … min(12 kHz, Nyquist)
  → activity vs spectrum median, with a mild high-band lift
  → peak decay in beats
  → band positions + bank offset from the level centroid
  → sample hue at each fixture / pixel
  → lerp split hue toward that sample by mix
  → RGB / color-wheel / LED output from the mixed hue
```

| Layer | Path |
|-------|------|
| Options, bands, mix | `src/shared/colorOrgan.ts` |
| Per-split state | `src/main/engine/engine.ts` (`computeColorOrganState`) |
| DMX fixture bank | `src/main/engine/dmxEngine.ts` |
| Panel | `src/renderer/controls/ColorOrgan.tsx` |
| LED preview | `src/renderer/led/LedFixturePlacement.tsx` |
| WLED pixels | `src/main/engine/wled/wled_manager.ts` |

Band analysis compares each band with the current spectrum median so a steady
bass floor does not pin that end of the rig. The band that rises above the
rest becomes the active band, including a quieter high band.

Peak decay snaps up with the signal and falls as
`held * exp(-dtBeats / tau)`, with `tau = 0.06 + decay * 3.5` beats. Split
phase offset is included in `dtBeats`.

## What Color Organ changes

Organ mix drives **hue only**.

- HSB pad hue is the base. Mix lerps hue toward the sampled band color.
- Pad saturation and brightness stay as they are and apply on top of that hue.
- Band brightness moves the live bars in the panel. It does not write fixture
  brightness.
- Color-wheel channels that follow hue pick the nearest slot from the mixed
  hue and pad saturation. An explicit `colorWheel` value selects a slot
  directly and ignores that mixed hue.
- Specialty washes (`white` / `warmWhite` / `amber` / `uv`) are separate
  params. Organ does not rewrite them.

Stage-map mixing, when armed, runs first. Color Organ then mixes hue on that
result.

## Fixture banks and LED pixels

### DMX fixtures

The organ maps across fixtures in the split’s **groups**, not across the XY
window. Fixtures outside the position pad still occupy a slot in the bank.
Positions are span-normalized so a mid-stage cluster still uses the full
spectrum. A single fixture, or a bank with no positional span, samples the
center (`0.5`).

### LED / WLED pixels

Pixel fixtures sample by pixel index along the strip (`0` … last pixel). The
same Fixture Map is applied. Pixel positions are not span-normalized; a strip
already runs 0..1.

WLED **PWM** fixtures skip Color Organ. They send one peak color from the
unmixed split layers.

LED preview and WLED pixel output use the split’s primary matching layer.

## Defaults vs Auto Generate

A new split stores Color Organ options even before the mix param is added:

| Field | New split |
|-------|-----------|
| Colors | first 6 default colors |
| Position shift | 0.65 |
| Decay | 0.45 |
| Fixture Map | Left → Right |
| Mix param | absent until added |

**Extras → Generate Scenes…** can arm Color Organ on wash splits. Generated
looks use the spectrum palette
`#1a5cff`, `#8a2be2`, `#f2e14a`, `#2ec4b6`, `#ff7a3d`, `#3dcc62`, drop organ
from mover / white-only / color-wheel-only splits, and often drive saturation
and brightness from Audio Energy. See [scene generation](scene-generation.md).

## Constraints and pitfalls

- **Audio Mode must be on.** `computeColorOrganState` reads the spectrum only
  when `audio.enabled` is true. Otherwise band levels go to 0.
- **Transport must be playing.** Stopped transport freezes split state,
  including organ bands. Mix or pad edits still recompute DMX from that frozen
  sample.
- **Mix 0 still shows the panel** if the param is present. Output ignores the
  organ until mix is above 0.
- **One-shot editor hides the Color Organ panel.** One-shot DMX diffs owned
  params through `getDmxValue`, which does not read `colorOrgan`. A one-shot
  that only owns the mix does not remix spectrum hue. Scene Color Organ keeps
  running on the active light scene.
- **PWM WLED ignores organ.** Use pixel stream fixtures for per-pixel maps.
- **Z maps need Enable Z Depth.** Front/Back stored while depth is off is
  treated as Left → Right on DMX.
- **Legacy `hueShift` on saved organ options is ignored.** Missing `decay`
  loads as 0.45.
- Band count is clamped to 2–8. Invalid hex colors fall back to the default
  slot color.

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Panel bars stay dark | Audio Mode on, input selected, transport playing, mix param added. |
| Whole bank stays one pad color | Mix above 0; HSB or hue-following color wheel present; fixtures in the split groups. |
| Flip / Center Out barely moves | Bank windows clustered — span normalize should still spread them; confirm fixtures have distinct X (or Y / Z) positions. |
| Front/Back missing | Turn on **Enable Z Depth**. |
| LED strip ignores organ | Pixel fixture on a matching split; PWM mode does not apply organ. |
| Organ colors freeze | Expected while transport is stopped. Start playback to follow audio again. |

## Related

- [Audio input and music energy](audio-input.md)
- [Scene generation](scene-generation.md)
- [WLED fixtures](wled-fixtures.md)
- [MIDI and keyboard mapping](midi-mapping.md)
