# Lotus Lantern Bluetooth flow toys (Beta)

Captivate 2 can drive **Lotus Lantern** Bluetooth LED flow toys as an experimental beta feature. These toys are their own fixture group. They are **not** placed on the stage map.

## Enable the feature

1. Choose **Extras → Enable Lotus Lantern Feature (Beta)**.
2. Click the **lotus** button on the left sidebar. It appears only while the beta is on.
3. Use **Find toys**, then **Connect**.

The flag is stored with the project GUI profile. Saved toys stay in the project; Bluetooth connections themselves are live and must be restored on the show computer.

The Lotus Lantern page is an in-app view, like Universe or Scenes. The visualizer opens a separate window because it is an output surface. Lotus Lantern stays in the main window: Web Bluetooth is attached there, and leaving the page keeps connections, an in-progress scan, and synced output.

Captivate turns on Electron Web Bluetooth for the main window. Linux also needs BlueZ and Chromium's experimental Web Bluetooth support. If the Lotus Lantern page says Bluetooth is not available, the main window is not exposing that API.

If the beta is turned off while the Lotus Lantern page is open, Captivate returns to Universe and hides the sidebar button. A saved project that last showed this page opens Universe when the beta is off.

## Find, connect, and group

- **Find toys** scans nearby Bluetooth devices. Names that look like Lotus Lantern / ELK / XSL controllers are shown first. **Show all nearby Bluetooth devices** lists everything if a toy advertises an unexpected name.
- **Connect** pairs the selected advertisement and adds it as a fixture. A saved toy that is not live also shows **Connect**, which restores a previously permitted device or starts Find again.
- Each toy belongs to the **Lotus Lantern** group by default. Create extra groups (for example Left Poi / Right Poi) and assign toys to them. The toy card keeps that assignment visible; the toy also stays in Lotus Lantern so the dedicated split can still reach it.
- **Synchronize group** resends the current color, brightness, or pattern to every connected toy in that group.

Toys do not appear on Universe placement, Lighting 3D, or location / Z pads.

## Scene output

Assign the toy group on a light-scene split, the same way other fixture groups are chosen. Captivate then sends:

- **color** from that split’s hue and saturation
- **brightness** from that split’s brightness, master, group intensity, and blackout

Location, stage-map mix, and the virtual **All** group do not drive these toys. If no assigned split matches, the toys go dark.

A dedicated **Lotus Lantern** split is created while the feature is on and at least one toy is saved. That split targets the Lotus Lantern group only, so changing its color or brightness does not also drive every DMX fixture through virtual All.

## Patterns

The Lotus Lantern page lists the documented Lotus Lantern / ELK-BLEDOM effects (jump, crossfade, and strobe). Set a pattern on a group to hold that onboard effect; split brightness still applies. **Follow scene colors** returns the group to live hue/saturation.

Exact pattern names and counts can differ by toy firmware. Hardware confirmation is required.

## Protocol notes

Public reverse-engineering of the Lotus Lantern app describes:

- GATT service `FFF0`, write characteristic `FFF3` (fallback `FFE0` / `FFE1`)
- 9-byte frames `7E LEN CMD … EF`
- Color, brightness (0–100), power, effect, and effect speed commands
- Optional encryption when the advertised name contains `ELK-*`

Captivate implements those frames and tries the fallback characteristic if needed.

## What still needs a real toy

This environment has no Lotus Lantern hardware. Confirm on a show computer with Bluetooth:

- Discovery names and whether **Show all nearby Bluetooth devices** is required
- GATT connect on `FFF0/FFF3` versus `FFE0/FFE1`
- Color order, brightness scale, and whether brightness is independent of RGB
- Pattern IDs versus the list on the Lotus Lantern page
- Group sync with two or more toys
- That phone-app connections are released first (many controllers allow one central)

## Implementation map

- Protocol frames and patterns: `src/shared/lotusLantern/protocol.ts`
- Toy / group state: `src/shared/lotusLantern/state.ts`
- Split color and brightness mapping: `src/shared/lotusLantern/output.ts`
- Lotus Lantern page: `src/renderer/pages/LotusLanternPage.tsx`
- Web Bluetooth transport: `src/renderer/lotusLantern/bluetooth.ts`
- Scan session that survives leaving the page: `src/renderer/lotusLantern/scanSession.ts`
- Live output loop: `src/renderer/lotusLantern/runtime.ts`
- Self-test without hardware: `scripts/lotus-lantern-selftest.ts`
