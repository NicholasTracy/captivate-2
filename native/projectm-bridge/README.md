# projectM native bridge

Node-API addon that owns a projectM instance for one visualizer session.
It loads `libprojectM` with `LoadLibrary` or `dlopen` when a session starts,
accepts PCM, renders into an OpenGL framebuffer, and returns BGRA bytes.

Build and install steps for the addon, the runtime library, and the preset pack
are in [docs/projectm.md](../../docs/projectm.md).

## Exports

| Export | Role |
|--------|------|
| `createSession` | Create a GL context and a projectM instance. Width is clamped to 16–3840, height to 16–2160, fps to 1–240. |
| `loadPreset` | Load another preset file into an existing session. |
| `pushAudio` | Feed PCM. |
| `render` | Advance the timeline and return a Node `Buffer` of BGRA pixels, rows flipped. |
| `destroySession` | Tear the session down. |
| `getSupportedTransports` | Always `['bgra-buffer']`. |

`createSession` loads the library from `CAPTIVATE_PROJECTM_RUNTIME_PATH` when
that variable is set, then from the usual filename next to that path
(`libprojectM.dylib`, `projectM.dll`, and the other names in
`loadProjectMApi`). An empty `presetPath` is allowed. A path that does not look
like a preset file fails the call.

When the loaded library exports the setters, a new session locks the preset,
disables hard cuts, sets the preset duration to 120 seconds, the soft cut to
0.2 seconds, and the mesh to 40×30.

## Build output

`npm run prepare:projectm-bridge` compiles against the repo’s Electron ABI and
copies `projectm_bridge.node` to `assets/projectm-bridge/`. On a Darwin
universal package it builds arm64 and x64 and `lipo`s them.

`npm run build:projectm-bridge` rebuilds with the system Node ABI for local
experiments. The Electron app loads the ABI produced by
`prepare:projectm-bridge`.

The `build/` tree is gitignored.
