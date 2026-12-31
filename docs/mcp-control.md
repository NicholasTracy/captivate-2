# MCP show control

Captivate can run a local **MCP server** so AI tools on the same computer drive
the live show and set up the rig. Captivate is the server; clients call it. The
server does not connect out to other MCP servers.

Live tools use the same control path as the host UI, MIDI, OSC, and the LAN
remote: scenes, one-shots, Performance, mixer, blackout, master, and transport.
Rig tools use the same Redux operations as Fixture Manager, Universe patch,
Fixture Placement, stage settings, and Connections. If the project library is
empty, import fixture types before patching.

## Enable on the show computer

1. Open **Connections** (ethernet icon in the status bar).
2. Scroll to **MCP show control**.
3. Turn on **Enable**. Note the **URL** (default `http://127.0.0.1:8766/mcp`)
   and the show **PIN**.
4. The PIN is the same PIN as **Remote control (LAN)**. Regenerating that PIN
   disconnects MCP clients.

MCP stays **off** until it is enabled. It binds to **127.0.0.1** only.

## Connect from an AI tool

Add a Streamable HTTP MCP server pointed at the URL from Connections. Send the
PIN on every request:

```json
{
  "mcpServers": {
    "captivate-2": {
      "url": "http://127.0.0.1:8766/mcp",
      "headers": {
        "Authorization": "Bearer 123456"
      }
    }
  }
}
```

`X-Captivate-Pin: 123456` is also accepted. Replace `123456` with the PIN shown
in Connections.

Cursor, Claude Desktop, and other MCP clients that support Streamable HTTP can
use this URL. After connecting, the client lists tools and can call them.

## Tools

| Tool | What it does |
|------|----------------|
| `get_status` | Blackout, master, BPM, transport, active scenes, playing one-shots, mixer, DMX, audio |
| `list_scenes` | Light and/or visual scenes |
| `select_scene` | Select a light or visual scene by index, id, or name |
| `list_one_shots` | One-shot bank and which shots are playing |
| `fire_one_shot` | Fire a one-shot by id or name |
| `list_performance_controls` | Performance pads and sliders |
| `set_performance_value` | Set a Performance control (0..1) and apply active-scene routes |
| `fire_performance_pad` | Fire a Performance pad, including button routes |
| `set_blackout` | Enable or disable blackout |
| `set_master` | Master intensity 0..1 |
| `set_group_intensity` | Named fixture-group intensity 0..1 |
| `set_base_param` | Active light-scene split parameter |
| `get_mixer` | Mixer overwrites and a short DMX output sample |
| `set_mixer_channel` | Overwrite one mixer channel (1..512, value 0..1) |
| `clear_mixer_overwrites` | Clear mixer overwrites on a universe |
| `set_bpm` | Master BPM |
| `tap_tempo` | Tap-tempo pulse |
| `set_playing` | Start or stop transport |
| `set_auto_scene` | Auto scene changes for light or visual |
| `get_rig` | Patched fixtures, universes, stage, and DMX routing |
| `list_fixture_types` | Fixture library types that can be patched |
| `import_fixture_library` | Import fixture types from a local library file or JSON |
| `remove_fixture_type` | Delete an unused fixture type from the project library |
| `list_fixtures` | Patched fixtures with address, universe, and position |
| `add_fixture` | Patch a library fixture onto a universe and start channel |
| `edit_fixture` | Rename, regroup, remount, or change a patched fixture type |
| `remove_fixture` | Remove a fixture from the patch |
| `patch_fixture` | Move a fixture to another start channel and/or universe |
| `set_fixture_position` | Stage position, normalized 0..1 |
| `set_fixture_rotation` | Fixture rotation in degrees |
| `get_stage` | Stage size, units, Z-depth, Lighting 3D room |
| `set_stage` | Stage units/dimensions, Z-depth, Lighting 3D room |
| `set_universe_count` | Project universe count, 1..16 |
| `set_active_universe` | Active patch universe |
| `assign_dmx_universe` | Assign a USB DMX device to a universe, or pass universe 0 to clear |
| `set_dmx_device_enabled` | Enable or disable a USB DMX adapter |
| `set_dmx_usb_widget_protocol` | Force USB Pro / widget framing for an adapter |
| `set_artnet_route` | Art-Net destination IP for a universe |
| `set_sacn` | sACN enable, priority, and universe routes |
| `set_open_dmx_refresh_rate` | Open DMX USB refresh rate |

## Security

- The server stays off until it is enabled in Connections.
- Bind address is localhost. Other machines on the LAN cannot open the port.
- Every request must send the show PIN. The PIN is not returned to MCP clients.
- After 5 failed PIN attempts from the same address, further attempts from that
  address are rejected for 60 seconds.
- Browser origins other than localhost are rejected.

## Related

- [Remote control (LAN)](remote-control.md) — same show PIN
- [Show control hub](show-control.md) — MIDI, OSC, Link, and the control bus
