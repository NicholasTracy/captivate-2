# One-shots

A one-shot is a light program that plays once, for a number of beats, over the
current light scene. It does not replace the scene. It only takes the
parameters it owns, then those channels go back to the scene.

Open **One-shots** from the sidebar. **Add** creates a shot named `One-shot`,
4 beats, one empty split, and one modulator. The right-hand editor is the same
split and LFO UI as a light scene. While that editor is mounted, those
controls write the one-shot, not the playing light scene.

## Trigger

**Trigger** on the row, a MIDI/OSC/keyboard binding (`fireOneShot`), or a
performance-pad button destination starts the shot at the current beat
(`time.beats`).

The window is half-open: from the start beat up to, but not including,
`start + beats`. Beats are clamped to **0.25–64**. A non-numeric value loads
as 4. The row shows the remaining beats while the window contains the clock.

Triggering the same shot again drops its previous play and starts a new
window. Different shots can overlap. Overlapping plays are applied earliest
start first, so the later trigger wins on a channel both of them change.

Stopped transport freezes `time.beats`. A shot fired while stopped stays at
the start of its window until playback moves the beat clock.

## What the shot owns

A parameter is owned when that split has a numeric base value (including 0),
or a modulator amount whose absolute value is greater than `0.0001`. Output
defaults do not count. A split that owns nothing is skipped, so a new shot
changes no DMX until you set a parameter or a modulation amount.

For each fixture in the split's groups, Captivate merges those owned keys
onto the scene's output params and writes a channel only when the DMX value
moves by more than **0.05**. Everything else stays with the scene, including
color that a strobe-only shot never set.

The shot's own LFOs run on beats since the trigger (`beats - startBeat`), not
on the show's beat counter. Audio-input LFOs still use the live analysis
frame. Grand master and group intensity still scale the byte, the same way
they scale the scene.

After the one-shot pass, mixer channel overrides replace the byte, then
unpatched addresses are zeroed. A mixer fader on that address hides the shot.

On load, `epicness` is forced to 0 and `autoEnabled` is forced off. A one-shot
is not an auto scene.

## Save and reload

One-shots are their own project section (**One-shots**). Uncheck it on load to
keep the shots already in memory.

In-progress plays are cleared on load. Opening a project does not resume a
shot that was running when it was saved.

## Code

- Page: `src/renderer/pages/OneShots.tsx`
- Editor capture: `src/renderer/redux/oneShotEdit.ts`
- Trigger and beats: `triggerOneShot` / `clampOneShotBeats` in
  `src/renderer/redux/controlSlice.ts` and `src/shared/oneShots.ts`
- DMX merge: `src/main/engine/oneShotDmx.ts` (called at the end of
  `calculateDmx`, before mixer overwrites)
- Load: `normalizeOneShots` clears `playing`
