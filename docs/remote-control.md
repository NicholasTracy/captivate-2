# Captivate remote control (LAN)

Optional **web UI** for phones and tablets on the same network. The show computer runs full Captivate; remotes control **scenes / modulation**, the **performance** bank, and the **DMX mixer**, and can view **connections** and **audio** status.

## Enable on the show computer

1. Open **Connections** (ethernet icon in the status bar).
2. Scroll to **Remote control (LAN)**.
3. Turn on **Enable remote control**, note the **URL** and **PIN**.
4. Run `npm run build:remote` before packaging if the remote UI was not built yet (included in `npm run build`).

## Connect from a tablet or phone

1. Join the same Wi‑Fi / LAN as the show computer.
2. In Chrome (or any modern browser), open the URL shown (e.g. `http://192.168.1.42:8765`).
3. Enter the **PIN** from Connections.

![Remote control sign-in](screenshots/Captivate_Remote_Login.png)

4. Use **Scenes & modulation**, **Performance**, or **DMX mixer** tabs; open **Connections** from the status bar for DMX/MIDI/Link settings.

The **Performance** tab shares the host snap-grid bank: unlock **Edit** to add/remove/move pads and sliders; when locked, only drag values and press pads. Destination routes are per active light scene (same as the host Performance page).

## Security

- Remote control stays **off** until it is enabled in Connections.
- Intended for **trusted local networks** only. Traffic is plain HTTP.
- The PIN is shown in Connections on the show computer. It is not sent to browsers that connect to the remote server.
- New PINs are six digits generated with a cryptographic random source. Use a strong PIN; regenerate if shared with too many people.
- After 5 failed PIN attempts from the same address, further attempts from that address are rejected for 60 seconds.
- Firewall may need to allow inbound TCP on the chosen port (default **8765**).

## Not available on remote

Visualizer, fixture editor, Lighting 3D, wLED, MIDI learn, keyboard shortcuts, save/load dialogs. Audio **capture** stays on the show computer; remotes see **meters** and can change audio **settings** that sync to the host. MIDI/keyboard mapping on the show computer: [MIDI and keyboard mapping](midi-mapping.md).

AI tools on the show computer can use the local [MCP show control](mcp-control.md) server. That server reuses this PIN.
