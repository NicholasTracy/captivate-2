import './telemetry/deferResizeObserver'
import { createRoot } from 'react-dom/client'
import GlobalStyle from './GlobalStyle'
import App from './App'
import AppThemeShell from './AppThemeShell'
import { Provider } from 'react-redux'
import {
  store,
  getCleanReduxState,
  resetState,
  resetRemoteState,
  type CleanReduxState,
} from './redux/store'
import {
  setDmx,
  setMidi,
  setMidiOut,
  setOsc,
  setProDjLink,
  setSaving,
  setLoading,
  setNewProjectDialog,
  setActivePage,
  setAboutOpen,
  setSettingsOpen,
  setAppSettings,
  hideAppDialog,
  setConnectionsMenu,
  setStatusLogOpen,
  setLedSidebarEnabled,
  setLotusLanternEnabled,
  setInteractiveTourActive,
} from './redux/guiSlice'
import { startLotusLanternRuntime } from './lotusLantern/runtime'
import type { Page } from '../shared/pages'
import type { Lighting3dRealtimeTick } from '../shared/lighting3dPreviewTransport'
import {
  realtimeStore,
  realtimeContext,
  initRealtimeState,
  update as updateRealtimeStore,
  updateTime as updateRealtimeTime,
} from './redux/realtimeStore'
import {
  ipc_setup,
  requestAppQuit,
  requestWindowClose,
  send_dispatch_to_main,
  send_control_state,
  send_sync_led_sidebar_menu,
  send_sync_lotus_lantern_menu,
  send_sync_autosave_menu,
  send_open_page_window,
  send_detached_window_close_prompt_ack,
} from './ipcHandler'
import { registerHostTransport } from '../shared/hostTransport'
import ipc_channels from '../shared/ipc_channels'
import { lighting3dPreviewRuntimeManager } from './lighting3d/Lighting3dPreviewRuntimeManager'
import {
  fetchAppSettings,
  clearRecentProjectPaths,
  persistAppSettings,
} from './appSettingsClient'
import {
  autoSave,
  type AutoSaveRestoreStatus,
  setFileAutosaveEnabled,
  flushAutoSaveForQuit,
  restoreAudioInputFromProjectIfNewer,
} from './autosave'
import { loadFixtureLibraryFromDefaultPath, getDefaultFixtureLibraryPath } from './autosave'
import { getUndoGroup, undoAction, redoAction } from './controls/UndoRedo'
import { load, loadFromPath } from './menu/SaveLoad'
import { applyProjectLoad } from './menu/ProjectSaveLoadDialogs'
import { reportProjectLoadError } from './menu/ProjectSaveLoadDialogs'
import {
  applyWorkspacePaths,
  isIncompatibleSaveError,
  loadFixtureDatabase,
  saveFixtureDatabase,
  saveProject,
} from './menu/projectSaveLoadActions'
import { getSaveConfig } from 'shared/save'
import { countProjectContent } from '../shared/projectPersistenceSummary'
import {
  logProjectPersistence,
} from './telemetry/projectPersistenceTelemetry'
import { addFixtureType, updateFixtureType } from './redux/dmxSlice'
import {
  cloneFixtureType,
  parseFixtureLibrary,
} from '../shared/fixtureLibrary'
import AudioInputEngine from './audio/AudioInputEngine'
import defaultState from './redux/defaultState'
import RendererTelemetry from './telemetry/RendererTelemetry'
import {
  closeAllAppDialogs,
  openAppAlert,
  openAppChoice,
  openAppConfirm,
} from './overlays/appDialogService'
import { runGenerateScenesFromMenu } from './sceneGeneration/runGenerateScenesFromMenu'
import type { TimeState } from '../shared/TimeState'
import {
  createTimeExtrapolationAnchor,
  engineConnectionTimeChanged,
  extrapolateTimeState,
  mergeEngineConnectionTime,
  resyncTimeExtrapolationAnchor,
  timeStatesVisuallyEqual,
  type TimeExtrapolationAnchor,
} from '../shared/timeExtrapolation'
import {
  flushDmxMixerOutputSync,
  startDmxMixerOutputSync,
  stopDmxMixerOutputSync,
} from './dmx/dmxMixerOutputSync'
import {
  flushBeatMeterEngineSync,
  startBeatMeterEngineSync,
  stopBeatMeterEngineSync,
} from './menu/beatMeterDisplay'

let _frequentlyUpdatedRealtimeState = initRealtimeState()
let _timeExtrapolationAnchor: TimeExtrapolationAnchor = createTimeExtrapolationAnchor(
  _frequentlyUpdatedRealtimeState.time
)
let _isApplyingRemoteState = false
let _isApplyingRemoteDispatch = false
const _audioInputEngine = new AudioInputEngine()
let _appClosePromptOpen = false
let _detachedClosePromptOpen = false
const pageFromLocation = parsePageFromLocation()
const isDetachedPageWindow = pageFromLocation !== null
const isPrimaryWindow = pageFromLocation === null
let _canPublishControlState = !isDetachedPageWindow
let _lastPublishedControlStateSerialized: string | null = null
let _lastReceivedControlStateSerialized: string | null = null
/** Detached windows: coalesce rapid full-state IPC to one Redux replace per frame. */
let _pendingRemoteCleanState: CleanReduxState | null = null
let _pendingRemoteStateRaf: number | null = null

/** Last visual-scene slice applied in this window. Editor windows use it to ignore stale echoes. */
let _lastAppliedVisualSliceJson: string | null = null

function visualSliceJson(state: CleanReduxState) {
  return JSON.stringify(state.control?.visual ?? null)
}

function isVisualizerEditorPage(page: Page | null) {
  return page === 'Video' || page === 'Streaming'
}

/**
 * The visualizer editor applies each change locally, then the engine echoes a
 * full snapshot. A slower echo can roll the text field back a character.
 * While this window has a newer visual scene than the last snapshot it
 * accepted, keep that local slice and still take the rest of the show.
 */
function keepLocalVisualEdits(incoming: CleanReduxState): CleanReduxState {
  if (!isVisualizerEditorPage(pageFromLocation)) {
    return incoming
  }
  const local = getCleanReduxState(store.getState())
  const localSlice = visualSliceJson(local)
  const remoteSlice = visualSliceJson(incoming)
  if (_lastAppliedVisualSliceJson === null || localSlice === remoteSlice) {
    _lastAppliedVisualSliceJson = remoteSlice
    return incoming
  }
  if (localSlice === _lastAppliedVisualSliceJson) {
    _lastAppliedVisualSliceJson = remoteSlice
    return incoming
  }
  const next: CleanReduxState = {
    ...incoming,
    control: {
      ...incoming.control,
      visual: JSON.parse(localSlice) as CleanReduxState['control']['visual'],
    },
  }
  _lastAppliedVisualSliceJson = localSlice
  return next
}

function flushPendingRemoteState() {
  _pendingRemoteStateRaf = null
  if (_pendingRemoteCleanState === null) {
    return
  }
  const next = keepLocalVisualEdits(_pendingRemoteCleanState)
  _pendingRemoteCleanState = null
  _isApplyingRemoteState = true
  try {
    store.dispatch(resetRemoteState(next))
  } finally {
    _isApplyingRemoteState = false
  }
  if (_pendingRemoteCleanState !== null) {
    scheduleRemoteStateApply()
  }
}

function scheduleRemoteStateApply() {
  if (_pendingRemoteStateRaf !== null) {
    return
  }
  _pendingRemoteStateRaf = window.setTimeout(
    flushPendingRemoteState,
    16
  ) as unknown as number
}

const LOCAL_ONLY_ACTION_TYPES = new Set<string>([
  'gui/setActivePage',
  'gui/setConnectionsMenu',
  'gui/setMidi',
  'gui/setMidiOut',
  'gui/setDmx',
  'gui/setSaving',
  'gui/setLoading',
  'gui/setNewProjectDialog',
  'gui/toggleLedEnabled',
  'gui/toggleVideoEnabled',
  'gui/setMoverCalibrationOverride',
  'gui/clearMoverCalibrationOverride',
  'gui/setColorMapCalibrationOverride',
  'gui/clearColorMapCalibrationOverride',
  'gui/setGoboMapCalibrationOverride',
  'gui/clearGoboMapCalibrationOverride',
  'gui/setPrismMapCalibrationOverride',
  'gui/clearPrismMapCalibrationOverride',
  'gui/setFixtureChannelPreviewOverride',
  'gui/clearFixtureChannelPreviewOverride',
  'gui/pushStatusMessage',
  'gui/clearStatusMessages',
  'gui/setStatusLogOpen',
  'gui/showAppDialog',
  'gui/hideAppDialog',
  'gui/setAboutOpen',
  'gui/clearAtmosManualTriggers',
  'gui/setLedSidebarEnabled',
  'gui/setLotusLanternEnabled',
  'reset-state',
  'reset-remote-state',
  'reset-universe',
  'reset-control',
  'apply-save',
])

const SHARED_GUI_ACTION_TYPES = new Set<string>([
  'gui/setBlackout',
  'gui/setFxtrDepthOn',
  'gui/fireAtmosManualTrigger',
])

const SHARED_MIXER_ACTION_TYPES = new Set<string>([
  'mixer/setPageIndex',
  'mixer/setChannelsPerPage',
  'mixer/setActiveMixerUniverse',
  'mixer/setOverwrite',
  'mixer/clearOverwrites',
  'mixer/setMixerShowAllChannels',
])

/** Publish to the engine on the next microtask — no debounce — so live controls hit DMX immediately. */
const IMMEDIATE_DMX_PUBLISH_ACTION_TYPES = new Set<string>([
  ...SHARED_GUI_ACTION_TYPES,
  ...SHARED_MIXER_ACTION_TYPES,
  'gui/setMoverCalibrationOverride',
  'gui/clearMoverCalibrationOverride',
  'gui/setColorMapCalibrationOverride',
  'gui/clearColorMapCalibrationOverride',
  'gui/setGoboMapCalibrationOverride',
  'gui/clearGoboMapCalibrationOverride',
  'gui/setPrismMapCalibrationOverride',
  'gui/clearPrismMapCalibrationOverride',
  'gui/setFixtureChannelPreviewOverride',
  'gui/clearFixtureChannelPreviewOverride',
  // Light-scene live params (MIDI / pad / sliders). Slice name is `scenes`, not `control`.
  'scenes/setBaseParams',
  'scenes/incrementBaseParams',
  'scenes/deleteBaseParams',
  'scenes/setMaster',
  'scenes/setGroupIntensity',
  'scenes/setModulation',
  'scenes/setPerformanceControlValue',
])

function controlPublishAffectsLiveDmx(actionType: string | null): boolean {
  if (actionType === null) {
    return false
  }
  if (actionType.startsWith('control/')) {
    return true
  }
  return IMMEDIATE_DMX_PUBLISH_ACTION_TYPES.has(actionType)
}

let _lastDispatchActionType: string | null = null

function isVisualizerDetachedPage(page: Page | null) {
  return page === 'Video' || page === 'VideoViewport' || page === 'Streaming'
}

function shouldForwardActionToPrimary(action: unknown) {
  if (isPrimaryWindow) return false
  if (_isApplyingRemoteDispatch) return false
  if (!action || typeof action !== 'object') return false
  const type = (action as { type?: unknown }).type
  if (typeof type !== 'string' || type.length <= 0) return false
  if (type.startsWith('@@')) return false
  if (LOCAL_ONLY_ACTION_TYPES.has(type)) return false
  if (type.startsWith('dmx/')) return true
  if (type.startsWith('scenes/')) return true
  if (SHARED_GUI_ACTION_TYPES.has(type)) return true
  if (SHARED_MIXER_ACTION_TYPES.has(type)) return true
  // The visualizer editor lives in a detached window. Its preview reads local
  // Redux, but the other screen and the video stream follow engine state.
  // Forward show-control edits so those outputs pick up the same scene.
  if (isVisualizerDetachedPage(pageFromLocation) && type.startsWith('control/')) {
    return true
  }
  return false
}

const rawDispatch = store.dispatch.bind(store)
;(store as { dispatch: typeof store.dispatch }).dispatch = ((action: unknown) => {
  if (action && typeof action === 'object' && 'type' in action) {
    const type = (action as { type?: unknown }).type
    if (typeof type === 'string') {
      _lastDispatchActionType = type
    }
  }
  if (shouldForwardActionToPrimary(action)) {
    const result = rawDispatch(action as any)
    send_dispatch_to_main(action as any)
    return result
  }
  return rawDispatch(action as any)
}) as typeof store.dispatch

function parsePageFromLocation(): Page | null {
  const page = new URLSearchParams(window.location.search).get('page')
  const validPages: Page[] = [
    'Universe',
    'Movers',
    'Lighting3D',
    'Atmospherics',
    'Modulation',
    'OneShots',
    'Video',
    'VideoViewport',
    'Streaming',
    'Mixer',
    'Led',
    'LotusLantern',
  ]
  if (page && validPages.includes(page as Page)) {
    return page as Page
  }
  return null
}

let autoSaveRestoreStatus: AutoSaveRestoreStatus = 'empty'
try {
  autoSaveRestoreStatus = autoSave(store)
} catch (err) {
  console.warn('Autosave restore failed; starting from defaults.', err)
  logProjectPersistence({
    phase: 'autosave_restore_failed',
    level: 'error',
    restoreStatus: 'incompatible',
    error: err,
  })
  store.dispatch(resetState(defaultState()))
}

const _telemetry = new RendererTelemetry(
  pageFromLocation !== null ? 'renderer-page' : 'renderer-main'
)
if (pageFromLocation) {
  store.dispatch(setActivePage(pageFromLocation))
}

async function autoLoadFixtureLibrary(promptForImport: boolean) {
  // Only the primary window should perform startup fixture-library sync.
  if (pageFromLocation !== null) {
    return
  }

  if (promptForImport) {
    const shouldImport = await openAppConfirm({
      title: 'Import Fixture Database',
      message:
        'An incompatible project/autosave format was detected and a new project was started. Import your saved fixture database now?',
      confirmLabel: 'Import',
      cancelLabel: 'Skip',
    })
    if (!shouldImport) {
      return
    }
  }

  try {
    const serialized = await loadFixtureLibraryFromDefaultPath()
    if (serialized === null || serialized.trim().length === 0) {
      if (promptForImport) {
        const defaultPath = await getDefaultFixtureLibraryPath().catch(() => null)
        await openAppAlert({
          title: 'Fixture Database',
          message: defaultPath
            ? `No saved fixture database found at:\n${defaultPath}`
            : 'No saved fixture database found.',
          level: 'warn',
          source: 'Startup',
        })
      }
      return
    }

    const fixtures = parseFixtureLibrary(serialized)
    // Startup: never overwrite fixtures already restored from autosave/project.
    // A stale AppData library was wiping moverCalibration + colorMap edits after
    // Save Project / Save DB. Explicit import (promptForImport) may overwrite.
    const overwriteExisting = promptForImport === true
    for (const fixture of fixtures) {
      const existing =
        store.getState().dmx.present.fixtureTypesByID[fixture.id]

      if (existing === undefined) {
        store.dispatch(addFixtureType(cloneFixtureType(fixture, { keepId: true })))
        continue
      }

      if (
        overwriteExisting &&
        JSON.stringify(existing) !== JSON.stringify(fixture)
      ) {
        store.dispatch(
          updateFixtureType(cloneFixtureType(fixture, { keepId: true }))
        )
      }
    }
  } catch (err) {
    console.warn('Failed to auto-load fixture library:', err)
  }
}

void autoLoadFixtureLibrary(autoSaveRestoreStatus === 'incompatible')

registerHostTransport({
  sendDispatch: (action) => {
    const ipcRenderer = (window as { electron?: { ipcRenderer?: { send: (c: string, a: unknown) => void } } })
      .electron?.ipcRenderer
    ipcRenderer?.send(ipc_channels.dispatch_to_main, action)
  },
  sendUserCommand: (command) => {
    const ipcRenderer = (window as { electron?: { ipcRenderer?: { send: (c: string, a: unknown) => void } } })
      .electron?.ipcRenderer
    ipcRenderer?.send(ipc_channels.user_command, command)
  },
})

ipc_setup({
  on_dmx_connection_update: (payload) => {
    store.dispatch(setDmx(payload))
  },
  on_midi_connection_update: (payload) => {
    store.dispatch(setMidi(payload))
  },
  on_midi_out_connection_update: (payload) => {
    store.dispatch(setMidiOut(payload))
  },
  on_osc_connection_update: (payload) => {
    store.dispatch(setOsc(payload))
  },
  on_pro_dj_link_update: (payload) => {
    store.dispatch(setProDjLink(payload))
  },
  on_time_state: (newRealtimeState) => {
    _frequentlyUpdatedRealtimeState = newRealtimeState
    if (newRealtimeState.time.isPlaying === true) {
      _timeExtrapolationAnchor = resyncTimeExtrapolationAnchor(
        _timeExtrapolationAnchor,
        newRealtimeState.time
      )
    } else {
      _timeExtrapolationAnchor = createTimeExtrapolationAnchor(
        newRealtimeState.time
      )
    }
    if (isDetachedPageWindow) {
      scheduleDetachedRealtimeApply()
      return
    }
    _ipcRealtimeDirty = true
  },
  on_dispatch: (action) => {
    // Detached mirrors receive full state via new_control_state; applying broadcast
    // dispatches here would duplicate scene/control mutations on the host.
    if (isDetachedPageWindow) {
      return
    }
    _isApplyingRemoteDispatch = true
    try {
      store.dispatch(action)
    } finally {
      _isApplyingRemoteDispatch = false
    }
  },
  on_main_command: (command) => {
    if (command.type === 'undo') {
      const group = getUndoGroup(store.getState())
      if (group !== null) {
        store.dispatch(undoAction(group))
      }
    } else if (command.type === 'redo') {
      const group = getUndoGroup(store.getState())
      if (group !== null) {
        store.dispatch(redoAction(group))
      }
    } else if (command.type === 'load') {
      load()
        .then((loaded) => {
          if (loaded === null) {
            return
          }
          logProjectPersistence({
            phase: 'project_load_dialog_opened',
            saveState: loaded.state,
            file: countProjectContent(loaded.state),
            filePath: loaded.filePath,
            extra: { source: 'menu_load' },
          })
          store.dispatch(
            setLoading({
              state: loaded.state,
              config: getSaveConfig(loaded.state),
              filePath: loaded.filePath,
            })
          )
        })
        .catch((err) => {
          logProjectPersistence({
            phase: 'project_load_apply_failed',
            level: 'error',
            error: err,
            extra: { source: 'menu_load' },
          })
          reportProjectLoadError(err)
          const message = err instanceof Error ? err.message : 'Unknown load error.'
          if (isIncompatibleSaveError(message)) {
            void autoLoadFixtureLibrary(true)
          }
        })
    } else if (command.type === 'save') {
      void saveProject()
    } else if (command.type === 'save-as') {
      void saveProject({ saveAs: true })
    } else if (command.type === 'toggle-autosave') {
      const current = store.getState().gui.appSettings
      const nextEnabled = !current.autosaveEnabled
      void persistAppSettings({ ...current, autosaveEnabled: nextEnabled }).then(
        (saved) => {
          store.dispatch(setAppSettings(saved))
          const workspace = store.getState().gui.projectWorkspace
          setFileAutosaveEnabled(
            saved.autosaveEnabled,
            workspace.projectFilePath,
            workspace.fixtureLibraryFilePath
          )
          send_sync_autosave_menu(saved.autosaveEnabled)
        }
      )
    } else if (command.type === 'load-fixture-database') {
      void loadFixtureDatabase()
    } else if (command.type === 'save-fixture-database') {
      void saveFixtureDatabase()
    } else if (command.type === 'save-fixture-database-as') {
      void saveFixtureDatabase({ saveAs: true })
    } else if (command.type === 'new-project') {
      store.dispatch(setNewProjectDialog(true))
    } else if (command.type === 'about') {
      if (typeof document === 'undefined' || document.hasFocus()) {
        store.dispatch(setAboutOpen(true))
      }
    } else if (command.type === 'set-led-sidebar-enabled') {
      store.dispatch(setLedSidebarEnabled(command.enabled === true))
    } else if (command.type === 'set-lotus-lantern-enabled') {
      store.dispatch(setLotusLanternEnabled(command.enabled === true))
    } else if (command.type === 'open-settings') {
      if (typeof document === 'undefined' || document.hasFocus()) {
        store.dispatch(setSettingsOpen(true))
      }
    } else if (command.type === 'generate-scenes') {
      if (typeof document === 'undefined' || document.hasFocus()) {
        void runGenerateScenesFromMenu()
      }
    } else if (command.type === 'start-interactive-tutorial') {
      if (typeof document === 'undefined' || document.hasFocus()) {
        store.dispatch(setConnectionsMenu(false))
        store.dispatch(setActivePage('Universe'))
        store.dispatch(setInteractiveTourActive(true))
      }
    } else if (command.type === 'load-recent-project') {
      if (typeof command.path !== 'string' || command.path.length === 0) {
        return
      }
      loadFromPath(command.path)
        .then((loaded) => {
          if (loaded === null) {
            return
          }
          logProjectPersistence({
            phase: 'project_load_dialog_opened',
            saveState: loaded.state,
            file: countProjectContent(loaded.state),
            filePath: loaded.filePath,
            extra: { source: 'menu_load_recent' },
          })
          store.dispatch(
            setLoading({
              state: loaded.state,
              config: getSaveConfig(loaded.state),
              filePath: loaded.filePath,
            })
          )
        })
        .catch((err) => {
          logProjectPersistence({
            phase: 'project_load_apply_failed',
            level: 'error',
            error: err,
            filePath: command.path,
            extra: { source: 'menu_load_recent' },
          })
          reportProjectLoadError(err)
          const message = err instanceof Error ? err.message : 'Unknown load error.'
          if (isIncompatibleSaveError(message)) {
            void autoLoadFixtureLibrary(true)
          }
        })
    } else if (command.type === 'clear-recent-projects') {
      void clearRecentProjectPaths()
    }
  },
  on_app_close_prompt: () => {
    if (_appClosePromptOpen && store.getState().gui.appDialog === null) {
      _appClosePromptOpen = false
    }
    if (_appClosePromptOpen) {
      return
    }
    _appClosePromptOpen = true
    // Tour coach sits very high; suspend it so quit confirm clicks always land.
    if (store.getState().gui.interactiveTourActive) {
      store.dispatch(setInteractiveTourActive(false))
    }
    void openAppConfirm({
      title: 'Are you sure?',
      message: 'Closing the app will stop all lighting and video output.',
      confirmLabel: 'Stop!',
      cancelLabel: 'Dont Stop',
      danger: true,
      critical: true,
    })
      .then(async (shouldQuit) => {
        if (!shouldQuit) {
          return
        }

        const flushResult = await flushAutoSaveForQuit().catch((error) => {
          console.error('Quit save flush failed:', error)
          return 'error' as const
        })

        if (flushResult === 'ok') {
          try {
            await requestAppQuit()
          } catch (error) {
            console.error('requestAppQuit failed:', error)
          }
          return
        }

        const hasProjectFile =
          store.getState().gui.projectWorkspace.projectFilePath !== null
        const reason =
          flushResult === 'timeout'
            ? 'Saving your project is taking longer than expected.'
            : 'Captivate could not finish saving before exit.'

        const choice = await openAppChoice({
          title: 'Save did not finish',
          message: hasProjectFile
            ? `${reason}\n\nYou can try saving manually, or quit without saving recent changes.`
            : `${reason}\n\nYou can save the project to a file, or quit without saving.`,
          critical: true,
          choices: [
            {
              id: 'quit',
              label: 'Quit Without Saving',
              tone: 'danger',
            },
            {
              id: 'save',
              label: hasProjectFile ? 'Save and Quit' : 'Save As and Quit',
            },
          ],
        })

        if (choice === 'quit' || choice === null) {
          try {
            await requestAppQuit()
          } catch (error) {
            console.error('requestAppQuit failed:', error)
          }
          return
        }

        if (choice === 'save') {
          try {
            await saveProject({
              saveAs: !hasProjectFile,
            })
          } catch (error) {
            console.error('Manual save before quit failed:', error)
            const fallback = await openAppChoice({
              title: 'Save Failed',
              message:
                error instanceof Error
                  ? `Could not save the project: ${error.message}\n\nQuit without saving, or try again.`
                  : 'Could not save the project.\n\nQuit without saving, or try again.',
              critical: true,
              choices: [
                {
                  id: 'quit',
                  label: 'Quit Without Saving',
                  tone: 'danger',
                },
                {
                  id: 'retry',
                  label: hasProjectFile ? 'Save and Quit' : 'Save As and Quit',
                },
              ],
            })
            if (fallback === 'retry') {
              try {
                await saveProject({
                  saveAs: !hasProjectFile,
                })
              } catch (retryError) {
                console.error('Retry save before quit failed:', retryError)
              }
            }
          }
          try {
            await requestAppQuit()
          } catch (error) {
            console.error('requestAppQuit failed:', error)
          }
        }
      })
      .finally(() => {
        _appClosePromptOpen = false
      })
  },
  on_detached_window_close_prompt: () => {
    send_detached_window_close_prompt_ack()
    if (_detachedClosePromptOpen && store.getState().gui.appDialog === null) {
      _detachedClosePromptOpen = false
    }
    if (_detachedClosePromptOpen) {
      return
    }
    _detachedClosePromptOpen = true
    if (store.getState().gui.interactiveTourActive) {
      store.dispatch(setInteractiveTourActive(false))
    }
    void openAppConfirm({
      title: 'Close Window?',
      message: 'Closing this window will not close the main window.',
      confirmLabel: 'Close',
      cancelLabel: 'Dont close',
      critical: true,
    })
      .then(async (shouldClose) => {
        if (shouldClose) {
          const didClose = await requestWindowClose().catch(() => false)
          if (!didClose) {
            await openAppAlert({
              title: 'Close Window',
              message: 'Unable to close this window from the modal action.',
              level: 'warn',
              source: 'Window',
            })
          }
        }
      })
      .finally(() => {
        _detachedClosePromptOpen = false
      })
  },
  on_control_state: (newState) => {
    if (pageFromLocation === 'Lighting3D') {
      return
    }
    const serialized = JSON.stringify(newState)
    if (serialized === _lastReceivedControlStateSerialized) {
      return
    }
    _lastReceivedControlStateSerialized = serialized
    if (isDetachedPageWindow) {
      _pendingRemoteCleanState = newState
      scheduleRemoteStateApply()
      return
    }
    // The main window owns project state; do not replace it from engine snapshots.
    if (isPrimaryWindow) {
      return
    }
    _isApplyingRemoteState = true
    store.dispatch(resetRemoteState(newState))
    _isApplyingRemoteState = false
    if (_canPublishControlState) {
      _lastPublishedControlStateSerialized = JSON.stringify(
        getCleanReduxState(store.getState())
      )
    }
  },
  ...(pageFromLocation === 'Lighting3D'
    ? {
        on_lighting3d_preview_bootstrap: (newState: CleanReduxState) => {
          _isApplyingRemoteState = true
          try {
            store.dispatch(resetRemoteState(newState))
          } finally {
            _isApplyingRemoteState = false
          }
        },
        on_lighting3d_realtime_tick: (tick: Lighting3dRealtimeTick) => {
          lighting3dPreviewRuntimeManager.applyTick(tick)
        },
      }
    : {}),
})

if (isPrimaryWindow) {
  let lastLedSidebarMenu = store.getState().gui.ledSidebarEnabled
  let lastLotusLanternMenu = store.getState().gui.lotusLanternEnabled
  store.subscribe(() => {
    const nextLed = store.getState().gui.ledSidebarEnabled
    if (nextLed !== lastLedSidebarMenu) {
      lastLedSidebarMenu = nextLed
      send_sync_led_sidebar_menu(nextLed)
    }
    const nextLotus = store.getState().gui.lotusLanternEnabled
    if (nextLotus !== lastLotusLanternMenu) {
      lastLotusLanternMenu = nextLotus
      send_sync_lotus_lantern_menu(nextLotus)
    }
  })
  queueMicrotask(() => {
    send_sync_led_sidebar_menu(store.getState().gui.ledSidebarEnabled)
    send_sync_lotus_lantern_menu(store.getState().gui.lotusLanternEnabled)
  })
  startLotusLanternRuntime()
}

let realtimeFrameHandle: number | null = null
/** Latest engine snapshot; applied at most once per display frame on the primary window. */
let _ipcRealtimeDirty = false
let _lastAppliedIpcRealtimeState = initRealtimeState()
let _stoppedTransportFrameLocked = false

function stoppedTransportConnectionTimeChanged(
  prev: TimeState,
  next: TimeState
): boolean {
  return engineConnectionTimeChanged(prev, next)
}

function mergeStoppedTransportLiveFields(
  frozen: ReturnType<typeof initRealtimeState>,
  anchor: ReturnType<typeof initRealtimeState>
): ReturnType<typeof initRealtimeState> {
  return {
    ...frozen,
    time: mergeEngineConnectionTime(frozen.time, anchor.time),
    audio: anchor.audio,
    dmxOutByUniverse: anchor.dmxOutByUniverse,
    dmxOut: anchor.dmxOut,
  }
}

function applyTransportRealtimeToStore(anchor: ReturnType<typeof initRealtimeState>) {
  const playing = anchor.time.isPlaying === true
  if (!playing) {
    if (_stoppedTransportFrameLocked) {
      const prev = _lastAppliedIpcRealtimeState
      const audioChanged = prev.audio !== anchor.audio
      const dmxChanged =
        prev.dmxOutByUniverse !== anchor.dmxOutByUniverse ||
        prev.dmxOut !== anchor.dmxOut
      const linkChanged = stoppedTransportConnectionTimeChanged(
        prev.time,
        anchor.time
      )
      if (!audioChanged && !dmxChanged && !linkChanged) {
        return
      }
      const merged = mergeStoppedTransportLiveFields(prev, anchor)
      _lastAppliedIpcRealtimeState = merged
      realtimeStore.dispatch(updateRealtimeStore(merged))
      if (dmxChanged) {
        flushDmxMixerOutputSync()
      }
      return
    }
    _stoppedTransportFrameLocked = true
    _ipcRealtimeDirty = false
    _lastAppliedIpcRealtimeState = anchor
    realtimeStore.dispatch(updateRealtimeStore(anchor))
    flushDmxMixerOutputSync()
    flushBeatMeterEngineSync()
    return
  }

  _stoppedTransportFrameLocked = false
  _lastAppliedIpcRealtimeState = anchor
  realtimeStore.dispatch(updateRealtimeStore(anchor))
  flushDmxMixerOutputSync()
  flushBeatMeterEngineSync()
}

let _detachedRealtimeFrame: number | null = null

/** Detached windows used to apply every engine snapshot immediately. Coalesce to one apply per frame. */
function scheduleDetachedRealtimeApply() {
  if (_detachedRealtimeFrame !== null) {
    return
  }
  const apply = () => {
    _detachedRealtimeFrame = null
    applyTransportRealtimeToStore(_frequentlyUpdatedRealtimeState)
  }
  _detachedRealtimeFrame = window.setTimeout(apply, 16) as unknown as number
}

function publishRealtimeStateFromIpc() {
  const anchor = _frequentlyUpdatedRealtimeState
  _ipcRealtimeDirty = false
  applyTransportRealtimeToStore(anchor)
}

function realtimeModulationChanged(
  prev: ReturnType<typeof initRealtimeState>,
  next: ReturnType<typeof initRealtimeState>
): boolean {
  return (
    prev.splitStates !== next.splitStates ||
    prev.dmxOutByUniverse !== next.dmxOutByUniverse ||
    prev.dmxOut !== next.dmxOut ||
    prev.audio !== next.audio ||
    prev.atmos !== next.atmos
  )
}

function dispatchDisplayRealtimeFrame() {
  if (!isPrimaryWindow) {
    return
  }

  const anchor = _frequentlyUpdatedRealtimeState
  const playing = anchor.time.isPlaying === true

  if (!playing) {
    if (_ipcRealtimeDirty) {
      _ipcRealtimeDirty = false
    }
    applyTransportRealtimeToStore(anchor)
    return
  }

  _stoppedTransportFrameLocked = false
  const extrapolatedTime = extrapolateTimeState(_timeExtrapolationAnchor)
  const displayTime = mergeEngineConnectionTime(extrapolatedTime, anchor.time)
  const ipcDirty = _ipcRealtimeDirty

  if (ipcDirty) {
    _ipcRealtimeDirty = false
    const modulationChanged = realtimeModulationChanged(
      _lastAppliedIpcRealtimeState,
      anchor
    )
    _lastAppliedIpcRealtimeState = anchor

    if (modulationChanged) {
      realtimeStore.dispatch(
        updateRealtimeStore({ ...anchor, time: displayTime })
      )
      return
    }

    const currentTime = realtimeStore.getState().time
    if (engineConnectionTimeChanged(currentTime, displayTime)) {
      realtimeStore.dispatch(updateRealtimeTime(displayTime))
      return
    }
  }

  const currentTime = realtimeStore.getState().time
  if (
    timeStatesVisuallyEqual(currentTime, displayTime) &&
    !engineConnectionTimeChanged(currentTime, displayTime)
  ) {
    return
  }
  realtimeStore.dispatch(updateRealtimeTime(displayTime))
}

function scheduleTelemetryFrame() {
  realtimeFrameHandle = window.setTimeout(
    animateTelemetryFrame,
    16
  ) as unknown as number
}

function animateTelemetryFrame() {
  _telemetry.onAnimationFrame(performance.now())
  dispatchDisplayRealtimeFrame()
  scheduleTelemetryFrame()
}

function startTelemetryFrameLoop() {
  if (realtimeFrameHandle !== null) {
    return
  }
  scheduleTelemetryFrame()
}

function stopTelemetryFrameLoop() {
  if (realtimeFrameHandle === null) {
    return
  }
  cancelAnimationFrame(realtimeFrameHandle)
  window.clearTimeout(realtimeFrameHandle)
  realtimeFrameHandle = null
}

function ensureDmxMixerOutputSync() {
  startDmxMixerOutputSync({
    readSnapshot: () => ({
      dmxOutByUniverse: _frequentlyUpdatedRealtimeState.dmxOutByUniverse,
    }),
    readDeviceState: () => store.getState().control.present.device,
  })
}

function ensureBeatMeterEngineSync() {
  startBeatMeterEngineSync(() => _frequentlyUpdatedRealtimeState.time)
}

const handleVisibilityChange = () => {
  if (_pendingRemoteStateRaf !== null) {
    cancelAnimationFrame(_pendingRemoteStateRaf)
    window.clearTimeout(_pendingRemoteStateRaf)
    _pendingRemoteStateRaf = null
    if (_pendingRemoteCleanState !== null) {
      scheduleRemoteStateApply()
    }
  }
  if (_detachedRealtimeFrame !== null) {
    cancelAnimationFrame(_detachedRealtimeFrame)
    window.clearTimeout(_detachedRealtimeFrame)
    _detachedRealtimeFrame = null
  }
  _stoppedTransportFrameLocked = false
  publishRealtimeStateFromIpc()
  if (isDetachedPageWindow) {
    scheduleDetachedRealtimeApply()
  }
  ensureDmxMixerOutputSync()
  flushDmxMixerOutputSync()
  ensureBeatMeterEngineSync()
  flushBeatMeterEngineSync()
  stopTelemetryFrameLoop()
  startTelemetryFrameLoop()
}

window.addEventListener('visibilitychange', handleVisibilityChange)
if (document.visibilityState === 'visible') {
  ensureDmxMixerOutputSync()
  ensureBeatMeterEngineSync()
  startTelemetryFrameLoop()
}

if (_canPublishControlState) {
  const cleanState = getCleanReduxState(store.getState())
  _lastPublishedControlStateSerialized = JSON.stringify(cleanState)
  send_control_state(cleanState)
}
if (isPrimaryWindow) {
  _audioInputEngine.start()
}
void fetchAppSettings().then((settings) => {
  store.dispatch(setAppSettings(settings))
  send_sync_autosave_menu(settings.autosaveEnabled)
  if (settings.lastProjectFilePath !== null) {
    applyWorkspacePaths(settings.lastProjectFilePath)
    setFileAutosaveEnabled(
      settings.autosaveEnabled,
      settings.lastProjectFilePath,
      settings.lastFixtureLibraryFilePath
    )
    if (pageFromLocation === null) {
      void restoreAudioInputFromProjectIfNewer(settings.lastProjectFilePath)
    }
  }
})
_telemetry.start()

window.addEventListener('beforeunload', () => {
  window.removeEventListener('visibilitychange', handleVisibilityChange)
  stopTelemetryFrameLoop()
  stopDmxMixerOutputSync()
  stopBeatMeterEngineSync()
  if (_pendingControlStatePublishRaf !== null) {
    cancelAnimationFrame(_pendingControlStatePublishRaf)
    _pendingControlStatePublishRaf = null
  }
  if (_controlStatePublishDebounceTimer !== null) {
    clearTimeout(_controlStatePublishDebounceTimer)
    _controlStatePublishDebounceTimer = null
  }
  publishControlStateIfChanged()
  closeAllAppDialogs(false)
  store.dispatch(setConnectionsMenu(false))
  store.dispatch(setSaving(false))
  store.dispatch(setLoading(null))
  store.dispatch(setNewProjectDialog(false))
  store.dispatch(setStatusLogOpen(false))
  store.dispatch(setAboutOpen(false))
  store.dispatch(setSettingsOpen(false))
  store.dispatch(hideAppDialog())
  if (isPrimaryWindow) {
    _audioInputEngine.stop()
  }
  _telemetry.stop()
})

let _pendingControlStatePublishRaf: number | null = null
let _immediateControlStatePublishQueued = false
let _controlStatePublishDebounceTimer: ReturnType<typeof setTimeout> | null =
  null
const CONTROL_STATE_PUBLISH_DEBOUNCE_MS = 64

function publishControlStateIfChanged() {
  _pendingControlStatePublishRaf = null
  if (_controlStatePublishDebounceTimer !== null) {
    clearTimeout(_controlStatePublishDebounceTimer)
    _controlStatePublishDebounceTimer = null
  }
  if (_isApplyingRemoteState || !_canPublishControlState) {
    return
  }
  const cleanState = getCleanReduxState(store.getState())
  const serialized = JSON.stringify(cleanState)
  if (serialized === _lastPublishedControlStateSerialized) {
    return
  }
  _lastPublishedControlStateSerialized = serialized
  send_control_state(cleanState)
}

function scheduleControlStatePublish() {
  const immediate = controlPublishAffectsLiveDmx(_lastDispatchActionType)
  if (_controlStatePublishDebounceTimer !== null) {
    clearTimeout(_controlStatePublishDebounceTimer)
    _controlStatePublishDebounceTimer = null
  }

  if (immediate) {
    if (!_immediateControlStatePublishQueued) {
      _immediateControlStatePublishQueued = true
      queueMicrotask(() => {
        _immediateControlStatePublishQueued = false
        publishControlStateIfChanged()
      })
    }
    return
  }

  _controlStatePublishDebounceTimer = setTimeout(() => {
    _controlStatePublishDebounceTimer = null
    if (_pendingControlStatePublishRaf !== null) {
      return
    }
    _pendingControlStatePublishRaf = requestAnimationFrame(
      publishControlStateIfChanged
    )
  }, CONTROL_STATE_PUBLISH_DEBOUNCE_MS)
}

store.subscribe(() => {
  scheduleControlStatePublish()
})

function installScreenshotHarness() {
  const enabled =
    (window as Window & { captivateScreenshotMode?: boolean })
      .captivateScreenshotMode === true
  if (!enabled || !isPrimaryWindow) {
    return
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms)
    })

  ;(window as Window & { __captivateScreenshot?: unknown }).__captivateScreenshot =
    {
      ready: true,
      async setPage(page: Page) {
        store.dispatch(setConnectionsMenu(false))
        store.dispatch(setSettingsOpen(false))
        store.dispatch(setAboutOpen(false))
        store.dispatch(setNewProjectDialog(false))
        if (page === 'Led') {
          store.dispatch(setLedSidebarEnabled(true))
        }
        if (page === 'LotusLantern') {
          store.dispatch(setLotusLanternEnabled(true))
        }
        store.dispatch(setActivePage(page))
        await sleep(50)
      },
      async setOverlay(
        overlay:
          | 'connections'
          | 'settings'
          | 'about'
          | 'newProject'
          | 'audio'
          | null
      ) {
        store.dispatch(setConnectionsMenu(overlay === 'connections'))
        store.dispatch(setSettingsOpen(overlay === 'settings'))
        store.dispatch(setAboutOpen(overlay === 'about'))
        store.dispatch(setNewProjectDialog(overlay === 'newProject'))
        await closeAudioMenuIfOpen()
        if (overlay === 'audio') {
          await clickByTitle(/audio input settings/i)
        }
        await sleep(50)
      },
      async closeOverlays() {
        store.dispatch(setConnectionsMenu(false))
        store.dispatch(setSettingsOpen(false))
        store.dispatch(setAboutOpen(false))
        store.dispatch(setNewProjectDialog(false))
        store.dispatch(hideAppDialog())
        await closeAudioMenuIfOpen()
        await sleep(50)
      },
      async openPageWindow(page: Page) {
        send_open_page_window(page)
        await sleep(100)
      },
      async clickByTitle(titlePattern: string) {
        await clickByTitle(new RegExp(titlePattern, 'i'))
        await sleep(80)
      },
      async loadProject(filePath: string) {
        const loaded = await loadFromPath(filePath)
        if (loaded === null) {
          throw new Error(`Failed to load project: ${filePath}`)
        }
        applyProjectLoad({
          state: loaded.state,
          config: getSaveConfig(loaded.state),
          filePath: loaded.filePath,
        })
        await sleep(200)
      },
    }

  async function clickByTitle(pattern: RegExp) {
    const button = Array.from(
      document.querySelectorAll('button, [role="button"]')
    ).find((el) => {
      const title = el.getAttribute('title') || ''
      const aria = el.getAttribute('aria-label') || ''
      return pattern.test(title) || pattern.test(aria)
    }) as HTMLElement | undefined
    if (!button) {
      throw new Error(`No button matching ${pattern}`)
    }
    button.click()
  }

  async function closeAudioMenuIfOpen() {
    const bodyText = document.body?.innerText || ''
    // Audio Input popup includes these labels when open.
    if (!/Audio Input/i.test(bodyText) || !/Audio Mode/i.test(bodyText)) {
      return
    }
    try {
      await clickByTitle(/audio input settings/i)
    } catch {
      // already closed or icon missing
    }
  }
}

installScreenshotHarness()

const appRoot = document.getElementById('root')
if (appRoot === null) {
  throw new Error('Renderer root element (#root) was not found.')
}

createRoot(appRoot).render(
  <Provider store={store}>
    <Provider store={realtimeStore} context={realtimeContext}>
      <AppThemeShell>
        <GlobalStyle />
        <App />
      </AppThemeShell>
    </Provider>
  </Provider>
)




