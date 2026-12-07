# projectM runtime and presets

Captivate plays Milkdrop-style visuals by loading a projectM shared library from a
native bridge and reading a folder of preset files. Git ignores the bridge, the
library, and the preset pack. `npm start` leaves them unstaged. A release
bundle downloads them, and the running app can install a missing pack into its
settings the first time a projectM layer looks for presets.

## Pieces

| Piece | Build output (gitignored) | What the app loads |
|-------|---------------------------|--------------------|
| Bridge | `assets/projectm-bridge/projectm_bridge.node` | Native addon. `CAPTIVATE_PROJECTM_BRIDGE_PATH` overrides the search. |
| Runtime | `assets/projectm-runtime/` | Shared library whose filename contains `projectm` (`.dll`, `.dylib`, or `.so`). Playlist and plugin filenames are skipped. `CAPTIVATE_PROJECTM_RUNTIME_PATH` is tried first. |
| Presets | `assets/projectm-presets/` | `.milk` pack from [presets-cream-of-the-crop](https://github.com/projectM-visualizer/presets-cream-of-the-crop). User data is used when a short walk finds a `.milk` file there. |

`extraResources` packs `./assets/**`, so a staged tree is what ends up in a
release. macOS then replaces the runtime inside each DMG with the matching
architecture (below).

## Prepare a checkout or a release bundle

```bash
npm run prepare:projectm-bridge
CAPTIVATE_BUILD_PROJECTM_RUNTIME=1 npm run prepare:projectm-runtime
CAPTIVATE_BUILD_PROJECTM_RUNTIME=1 npm run prepare:projectm-presets
```

`npm run package:win`, `package:mac`, and `package:linux` call
`package:bundle:inner`, which sets `CAPTIVATE_BUILD_PROJECTM_RUNTIME=1` and
`CAPTIVATE_BUILD_PROJECTM_BRIDGE=1` before those scripts. The release workflow
calls `__package:bundle:inner` with both variables set to `true`, plus `CI=true`
and `GITHUB_TOKEN` for the runtime download. `CI=true` alone also turns the
downloads on.

| Variable | Effect |
|----------|--------|
| `CAPTIVATE_BUILD_PROJECTM_RUNTIME=1` | Download the runtime and the preset pack. |
| `CI=true` | Same as the flag above, and (on macOS) stage both Darwin architectures. |
| `CAPTIVATE_SKIP_PROJECTM_RUNTIME=1` | Skip both downloads even in CI. Verify will not require them. |
| `CAPTIVATE_ALLOW_PROJECTM_RUNTIME_FALLBACK=1` | Log a download/extract failure and exit 0. |
| `CAPTIVATE_PROJECTM_RUNTIME_ARCH` | `x64`, `arm64`, or `ia32`. The prepare script sets this itself when staging one arch. |
| `CAPTIVATE_PROJECTM_RELEASE_MANIFEST_URL` | Use this JSON URL instead of the projectM GitHub releases API. |
| `GITHUB_TOKEN` or `GH_TOKEN` | Bearer token on the build-time runtime download when set. The in-app installer sends a Captivate user agent and no token. |
| `CAPTIVATE_ALLOW_PROJECTM_BRIDGE_FALLBACK=1` | A failed bridge build does not fail packaging, and verify will not require the `.node`. |

`npm run verify:release-assets` requires `projectm_bridge.node` when `CI` or
`CAPTIVATE_BUILD_PROJECTM_BRIDGE` is set, unless the bridge fallback is set. It
requires a runtime library and at least one `.milk` file when runtime staging
was required, not skipped, and not allowed to fall back.

`npm run build:projectm-bridge` rebuilds the addon for the **system Node** ABI.
The packaged app loads an Electron-ABI build from `prepare:projectm-bridge`.
Do not copy the system-Node `.node` into a release and expect it to load.

### Which runtime archive is chosen

The build helper and the in-app installer both walk projectM GitHub releases
and take the first release that has a usable asset. A usable asset is a
`.zip`, `.tar.gz`, or `.tgz` whose name contains `projectm`, is not a source
tarball (`libprojectm-<version>`, `projectm-<version>`, `projectm-src-…`, or a
name containing `source` / `-src` / `src-`), and is not an iTunes, Music.app,
SDL, or `.pkg` bundle.

Among those, it keeps the current platform, then the target arch, then names
containing `shared`, then names that do not contain `static`.

On Windows, if the staged library directory has no `glew32.dll`, staging copies
one from the archive or downloads GLEW 2.2.0. The `x64` folder in that zip is
used when `process.arch` is `x64`; otherwise the `win32` folder.
`CAPTIVATE_GLEW_WINDOWS_ZIP_URL` overrides the download URL.

### macOS packages

With `CAPTIVATE_DARWIN_UNIVERSAL_NATIVE` or `CI` on Darwin:

- The bridge is built for arm64 and x64 and combined with `lipo` into
  `assets/projectm-bridge/projectm_bridge.node`. The plain copy step is skipped
  after `lipo` so that universal binary stays in place.
- The runtime is downloaded twice into
  `.captivate-darwin-runtime-staging/arm64` and `…/x64` (gitignored). The host
  arch is also copied to `assets/projectm-runtime`: `x64` when `process.arch`
  is `x64`, otherwise `arm64`.
- `.erb/scripts/macAdhocSign.js` replaces
  `Contents/Resources/assets/projectm-runtime` with the staged tree for that
  DMG’s arch when the staged folder exists. Presets are one tree for both DMGs.

### How the zip is extracted

Each caller extracts a `.zip` with its own command.

| Caller | Windows `.zip` | macOS / Linux `.zip` |
|--------|----------------|----------------------|
| `prepare:projectm-presets` | `tar -xf` only. The file must start with `PK`. | `unzip -q`, then `tar -xf`. Must start with `PK`. |
| `prepare:projectm-runtime` | `tar -xf`, then PowerShell `Expand-Archive` | `unzip -oq`, then `tar -xf` |
| In-app runtime install | PowerShell `Expand-Archive` only | `unzip -oq`, then `tar -xf` |
| In-app preset install | `tar -xf`, then PowerShell `Expand-Archive` | `unzip -q`, then `tar -xf` |

`.tar.gz` and `.tgz` runtimes use `tar -xzf` on every platform.

`prepare:projectm-presets` does not download again when
`assets/projectm-presets` already contains a `.milk` file in the first 500
visited entries. Delete that directory to refresh the pack. A successful stage
writes `.captivate-preset-pack` containing the pack URL.

## In the app

The projectM layer editor and the built-in visualizer’s projectM source share
one bridge.

**Runtime Default** is an empty preset string. Before a native session starts,
an empty path is replaced with the first path in the scanned catalog. Paths are
sorted with a locale compare. If the catalog is empty, the session is created
with no preset file, which the native side accepts.

**Download + Install Runtime** writes the library under
`<userData>/projectm/projectm-runtime` when that folder is writable, and
otherwise under the app resources `assets` directory. User data is searched
before the bundled runtime, so an older install there hides a newer bundle.
The same install then makes sure a preset pack exists.

**Choose Folder** scans only that directory when it exists and the scan finds
`.milk`, `.prjm`, or `.preset` files. If the folder is missing or has none of
those, the automatic roots are shown instead, and the status text says so.

Automatic roots, in order:

1. `CAPTIVATE_PROJECTM_PRESET_DIR`, split on the platform path delimiter, for
   each entry that exists.
2. Paths next to the detected library, when they exist: the library directory,
   `presets` under it, its parent, and `presets`, `share/projectM/presets`, and
   `share/projectm/presets` under that parent.
3. `<userData>/projectm/presets` when a walk of at most 400 directory entries
   finds a `.milk` file.
4. Otherwise each bundled `assets/projectm-presets` directory that passes the
   same 400-entry check.

If that scan still finds nothing, the app downloads the cream-of-the-crop pack
into `<userData>/projectm/presets`. The download is skipped when user data or a
bundled directory has a `.milk` file within 500 visited entries.

A scan stops at depth 8, at 12,000 preset files, or after 15 seconds. Directory
names `node_modules`, `.git`, `cmake`, `include`, `lib`, `obj`, and `build` are
skipped. A folder whose name contains `texture` is recorded as a texture
directory and is still walked.

When the runtime exports the symbols, a new native session locks the preset,
turns hard cuts off, sets the preset duration to 120 seconds and the soft cut
to 0.2 seconds, and sets the mesh to 40×30. The only transport is
`bgra-buffer`. `render` returns a BGRA byte buffer with rows flipped.

Runtime detection is cached for 3 seconds. Loading the library during detection
requires `CAPTIVATE_PROJECTM_UNSAFE_PROBE=1`. Otherwise a found file is reported
as available, `version` stays null, and the library is loaded when a bridge
session starts.

### Frame size

| Caller | Session fps | Render cadence | Width | Height |
|--------|-------------|----------------|-------|--------|
| projectM layer | 30 | about 24 fps | 256–640 | 144–360 |
| Built-in visualizer projectM source | 30 | about 24 fps | 256–960 | 144–540 |

The native addon clamps a requested size to 16–3840 × 16–2160 and fps to 1–240.
The layer sizes above are what the TypeScript callers send. A render IPC that
runs longer than 7 seconds is treated as a miss.

Worker calls time out at 45 seconds for session create, 20 seconds for
`loadPreset`, 30 seconds for `render`, and 2.5 seconds for audio.

## Troubleshooting

| Symptom | Check |
|---------|--------|
| Log says preset or runtime staging was skipped | Set `CAPTIVATE_BUILD_PROJECTM_RUNTIME=1`, or run under CI. `CAPTIVATE_SKIP_PROJECTM_RUNTIME` skips even then. |
| Staged presets look old | Delete `assets/projectm-presets`. One existing `.milk` file skips the download. |
| Windows packaging fails to extract presets, but the app can install them | Packaging uses `tar` only. The running app tries `tar`, then `Expand-Archive`. |
| macOS or Linux extract fails | `unzip` is tried first, then `tar`. The preset script also rejects a download that does not start with `PK`. |
| Runtime Default picked an unexpected file | It is the first path after a locale sort of the catalog. |
| A chosen folder is ignored | It must exist and contain `.milk`, `.prjm`, or `.preset`. Otherwise the installed pack is listed. |
| “Scan timed out after 15s” | Point the editor at a smaller folder. The walk also stops at 12,000 files or depth 8. |
| Bridge stays in compatibility mode | Run `prepare:projectm-bridge`. A `.node` from `build:projectm-bridge` is the wrong ABI for Electron. |
| Runtime version is blank | Expected unless `CAPTIVATE_PROJECTM_UNSAFE_PROBE=1`. |
| A new bundle still uses an old library or pack | User data is preferred: `<userData>/projectm/projectm-runtime`, and `<userData>/projectm/presets` when a 400-entry walk finds a `.milk` file. |
| A macOS DMG has the wrong runtime arch | `afterPack` swaps the runtime only when `.captivate-darwin-runtime-staging/<arch>` exists for that DMG. |

## Codepaths

| Role | Path |
|------|------|
| Bundle order | `package.json` → `__package:bundle:inner` |
| Bridge build and lipo | `tools/prepare_projectm_bridge.js` |
| System-Node rebuild (not for the app) | `tools/run-projectm-node-gyp.js` |
| Runtime download | `tools/prepare_projectm_runtime.js`, `tools/projectm_runtime_fetch.mjs` |
| Preset pack download | `tools/prepare_projectm_presets.js` |
| Release checks | `tools/verify-release-assets.js` |
| Per-DMG runtime swap | `.erb/scripts/macAdhocSign.js` |
| In-app runtime install | `src/main/engine/projectmInstaller.ts` |
| In-app preset install and user-data path | `src/main/engine/projectmPresets.ts` |
| Detection, search paths, preset scan | `src/main/engine/projectmRuntime.ts` |
| Empty preset → first catalog path | `initSession` in `src/main/engine/ProjectMBridgeManager.ts` |
| Native session | `native/projectm-bridge/src/projectm_bridge.cc` |
| Layer editors | `src/renderer/visualizer/ProjectMEditor.tsx`, `src/renderer/visualizer/BuiltinVisualizerEditor.tsx` |

## Related

- [macOS packaging and native modules](macos-packaging-natives.md)
- [Audio input](audio-input.md) — energy also feeds the projectM layers
- [Release notes 1.3.0](RELEASE-NOTES-1.3.0.md) — preset pack ships with the app
