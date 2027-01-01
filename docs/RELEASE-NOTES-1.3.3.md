## What's new in Captivate 2 1.3.3

This patch adds localhost MCP show control, an experimental Lotus Lantern Bluetooth page, and a Connections layout that stacks each column at its own height.

### Features

- MCP show control: Captivate can run a localhost MCP server so AI tools read show status, drive scenes, one-shots, Performance, mixer, blackout, and transport, and set up the rig. Rig tools can import fixture types, patch fixtures, assign universes and USB DMX adapters, and clear a stale adapter assignment. Enable it in Connections. It uses the same show PIN as LAN remote control.
- Lotus Lantern Bluetooth beta: an experimental Extras toggle adds a sidebar page to find, connect, group, and sync Lotus Lantern flow toys. Scene splits send group color and brightness. Lotus Lantern is experimental and has not been tested with real toys.
- Connections stacks each column at its own panel height. Pro DJ Link sits directly under Ableton Link, and the menu uses one column on a narrow window.

### Fixes

- Lotus Lantern toys stay in their own groups, saved toys can reconnect, and a Lotus Lantern split does not also drive DMX fixtures through virtual All.
- MCP rig setup reports an error when a write does not land in show state, and it rejects unknown USB DMX devices.

### Installing

Download the installer for your operating system below. You can install over Captivate 2 1.3.2; projects and settings are kept.

#### macOS install

Captivate 2 is not Apple-notarized. Download the **architecture-specific** DMG:

- **Apple Silicon (M1–M4):** `Captivate.2-1.3.3-arm64.dmg`
- **Intel Mac:** `Captivate.2-1.3.3-x64.dmg`

Check **About This Mac** → **Chip** (Apple M…) vs **Processor** (Intel). Do not use a generic `.dmg` without `-arm64` or `-x64` if both are listed.

First launch: drag to **Applications**, then **right-click → Open** and confirm. Full steps: [docs/MACOS-INSTALL.md](https://github.com/NicholasTracy/captivate-2/blob/Main/docs/MACOS-INSTALL.md).
