# DMX connections (USB, Art-Net, sACN)

How Captivate lists USB DMX adapters, routes universes over Art-Net and sACN,
and picks the DMX compute rate. Channel math and mover aiming stay in
[DMX output and movers](dmx-movers.md).

## Intent

Use this when fixtures stay dark, a network node never sees packets, or a
wireless Open DMX link glitches. Captivate can send the same computed universes
on USB, Art-Net, and sACN at once. Each path has its own enable rules.

Open **Connections** from the ethernet icon in the status bar.

## Architecture

```text
calculateDmx → atmospherics → finalizeDmxUniverses
  → USB adapters (one assigned universe each)
  → Art-Net ArtDmx (per-universe IPv4)
  → sACN E1.31 (multicast or unicast, when enabled)
```

The engine builds universes `1 .. N`, where `N` is the larger of
**Universe Count** and the highest patched fixture universe (capped at 16).
Connections UI rows follow **Universe Count** only.

| Layer | Path |
|-------|------|
| Connections UI | `src/renderer/overlays/Devices.tsx` |
| USB scan / open / prune | `src/main/engine/connections/ConnectionManager.ts` |
| USB listing filter | `src/main/engine/connections/dmx/DmxDevice_t.ts` |
| USB Pro vs Open DMX | `src/main/engine/connections/dmx/DmxConnectionUsb.ts` |
| Open DMX frame timing | `src/main/engine/connections/dmx/OpenDmxUsb.ts`, `src/shared/openDmxTiming.ts` |
| Art-Net sender | `src/main/engine/connections/art-net/ArtNetManager.ts` |
| sACN sender | `src/main/engine/connections/sacn/SacnManager.ts` |
| Compute rate | `src/shared/dmxOutputRate.ts` |
| Status-bar `dmx` dot | `src/renderer/menu/ConnectionStatus.tsx` |

Settings live on `control.device` and save with
**Serial Device Settings (MIDI & DMX)** in the `.cap` file.

## Universes and rates

| Constraint | Value |
|------------|--------|
| Channels per universe | 512 (`DMX_NUM_CHANNELS`) |
| Max universes | 16 (`DMX_MAX_UNIVERSES`) |
| Universe Count UI | 1–16 |
| USB scan period | 1000 ms |
| Open DMX USB default | 25 Hz (UI range 5–40) |
| USB DMX Pro | 40 Hz |
| Art-Net ArtDmx | ~44 Hz (`1000/44` ms), UDP `6454` (`0x1936`) |
| sACN data | ~44 Hz, UDP `5568` |

DMX compute uses the highest rate among active targets:

1. Start from the Open DMX refresh setting (default 25 Hz).
2. Raise to ~44 Hz when sACN is enabled, or when the legacy
   `connectable.artNet[0]` string is non-empty.
3. Raise to 40 Hz when at least one USB adapter is enabled in Connections.

Per-universe Art-Net IPs alone leave compute at the Open DMX floor. Enable a
USB adapter, turn on sACN, or keep a legacy Art-Net target if the show needs
the faster compute tick.

## USB adapters

### Listing

A serial port appears in the DMX list when product id is `6001` and vendor id
is empty or `0403` (FTDI). Other USB-serial chips stay hidden. The connection
id is the serial number, or the port path when the serial number is missing.

Click a listed adapter to enable it. Assign **Universe** `1 .. Universe Count`.
Unassigned enabled adapters default to universe 1.

Until the port opens, the row is named **Dmx Usb Device**. After open, the name
becomes **Dmx Usb Pro** or **Open Dmx Usb**.

### Probe

On connect, Captivate sends one Enttec Get Widget Parameters request and waits
300 ms. A framed reply (`0x7E` … `0xE7`) selects USB Pro. A miss selects Open
DMX (FTDI BREAK + UART).

Turn on **USB Pro protocol** for a clone that uses widget framing and skips
the probe. Changing that toggle reconnects the adapter on the next scan.

### Open DMX timing

Open DMX holds BREAK for 1 ms, MAB for 0.2 ms, then writes start code + 512
slots at 250000 baud 8N2 (~22.6 ms UART) and waits another 1.5 ms after the
calculated wire time. `drain()` can return before the FTDI UART finishes the
last stop bit, so the next BREAK waits for that settle. Frames are serialized:
the next send starts only after the previous frame completes.

A full frame needs about 25 ms, so rates near the 40 Hz UI max self-throttle.
Wireless links prefer idle mark between frames. Keep the refresh at **25 Hz
or lower** unless a wired receiver needs more.

The Open DMX refresh control appears only after at least one open adapter has
type `OpenDmxUsb`.

### USB DMX Pro

USB Pro sends Enttec label `0x06` packets at a fixed 40 Hz. Refresh is not
configurable.

## Art-Net

Enter an IPv4 address on each universe you want to transmit. Captivate sends
ArtDmx to that address on UDP 6454.

| Field | Value |
|-------|--------|
| Captivate universe 1 | Sub-Uni `0`, Net `0` |
| Captivate universe N | Sub-Uni `N-1`, Net `0` |
| Sequence | 1–255, then wrap to 1 |
| Destination | IPv4 only |

A blank field turns that universe off, unless a legacy
`connectable.artNet[0]` address is still stored **and** the per-universe map
is empty. On normalize, that legacy address is copied onto every universe
`1 .. Universe Count`. The Connections UI writes per-universe routes only.

Hostnames and non-IPv4 strings are ignored. ArtPoll helpers exist in
`artNetBuffers.ts`; the sender loop does not call them. Discovery depends on
the node already listening at the address you typed.

## sACN (E1.31)

sACN is **off** by default. Turn on **Enable sACN**, then set priority
(0–200, default 100).

Each Connections universe row has:

| Control | Default | Role |
|---------|---------|------|
| Send | on | Include this Captivate universe |
| Universe number | same as Captivate universe | E1.31 universe, 1–63999 |
| Destination | blank | Blank = multicast; IPv4 = unicast |

Multicast address for sACN universe `U` is
`239.255.(U >> 8).(U & 0xff)` on UDP 5568. The multicast group uses the
**sACN universe number**, which can differ from the Captivate universe.

A non-empty destination that is not IPv4 skips that universe. Missing route
entries send with the defaults above. Source name is `Captivate 2`. Each
process start generates a new 16-byte CID. Sequence is per Captivate universe
and wraps 0–255. The UDP socket sets multicast TTL 16.

The engine computes universes up through the highest patched fixture, even
when that number is above **Universe Count**. With sACN enabled, those extra
universes still send with default routes, and the Connections list shows rows
only up to **Universe Count**. Raise **Universe Count** so the extra rows are
visible and editable.

## Universe Count changes

Lowering **Universe Count**:

- Clamps USB adapter assignments onto the new maximum.
- Clamps Art-Net and sACN route keys onto the new maximum. When two keys
  collapse onto the same universe, the higher original universe wins.
- Leaves fixture patches on their stored universe numbers (fixtures clamp
  only to 1–16).

Raise **Universe Count** to match the highest patched universe so patching,
mixer, and Connections rows stay aligned.

## Status bar

The status-bar **dmx** dot tracks USB adapters only:

| Color | Meaning |
|-------|---------|
| Green | At least one USB adapter is open, and either none are enabled or an enabled adapter is open |
| Amber | An adapter is enabled and waiting, or only some enabled adapters are open |
| Red | No USB adapter is open and none are enabled |

Art-Net and sACN can be sending while the dot stays red. Confirm those paths
on the node or with a packet capture.

## Setup checklist

1. Patch fixtures and set **Universe Count** to the universes the show uses.
2. USB: plug in the adapter, click it in Connections, assign its universe.
   Use **USB Pro protocol** if a widget clone fails the probe.
3. Open DMX / wireless: leave refresh at 25 Hz unless the receiver needs less.
4. Art-Net: type the node IPv4 on each universe. Leave unused universes blank.
5. sACN: enable output, set priority, then set Send / universe / destination
   per row. Leave destination blank for multicast.
6. Save the project so Serial Device Settings keep the routes.

## Troubleshooting

| Symptom | Check |
|---------|--------|
| Adapter missing from the DMX list | Product id must be `6001` and vendor id empty or `0403`. Open **Troubleshoot** in Connections to copy the raw serial-port list. |
| Adapter enabled, amber / not open | Cable, drivers, or another app holding the port. The engine retries every 1000 ms. |
| Open DMX movers glitch on wireless | Lower Open DMX refresh to 25 Hz or below. Confirm the adapter opened as Open Dmx Usb, not USB Pro. |
| Widget clone sends garbage | Enable **USB Pro protocol** so Captivate skips the probe and uses Enttec framing. |
| Art-Net node silent | Destination must be IPv4. Captivate universe 1 is Art-Net port-address 0. The app does not send ArtPoll. |
| Art-Net looks fine, movers still stepped | Per-universe IPs do not raise DMX compute rate. Enable USB, sACN, or a legacy Art-Net target if you need ~40–44 Hz compute. |
| sACN enabled, nothing on the LAN | Confirm **Send** is checked, destination is blank or IPv4, and the receiver joined the multicast group for the **sACN** universe number. |
| Status `dmx` dot red while Art-Net / sACN works | Expected. The dot is USB-only. |
| After lowering Universe Count, two Art-Net rows collapsed | Route keys clamp onto the new max; the higher original universe keeps its IP. Re-enter the lost row after raising the count. |
| Fixtures on universe 4 with Universe Count 1 | Engine still computes up through the highest patched universe. Raise Universe Count so UI and routes cover that universe. |

## Related

- [DMX output and movers](dmx-movers.md)
- [Project files and autosave](PROJECTS.md)
- [Atmospherics](atmospherics.md)
