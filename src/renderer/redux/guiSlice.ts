import type { Page } from '../../shared/pages'
import { createSlice, PayloadAction } from '@reduxjs/toolkit'
import { SaveInfo } from '../../shared/save'
import {
  MidiConnections,
  MidiOutConnections,
  OscConnections,
  DmxConnectionInfo,
  initDmxConnections,
  initMidiConnections,
  initMidiOutConnections,
  initOscConnections,
} from '../../shared/connection'
import {
  DEFAULT_APP_SETTINGS,
  normalizeAppSettings,
  type AppSettings,
} from '../../shared/appSettings'
import {
  initProDjLinkStatus,
  type ProDjLinkStatus,
} from '../../shared/proDjLink'
import type { FixtureChannelPreviewOverride } from '../../shared/fixtureChannelPreview'

export type { Page }

export interface MoverCalibrationOverride {
  fixtureId: string
  panDmx: number
  tiltDmx: number
  /** Bumps on each preview click so identical DMX values still flush to the engine. */
  previewNonce?: number
}

export interface ColorMapCalibrationOverride {
  fixtureTypeId: string
  channelIndex: number
  dmxValue: number
}

export interface GoboMapCalibrationOverride {
  fixtureTypeId: string
  channelIndex: number
  dmxValue: number
}

export interface PrismMapCalibrationOverride {
  fixtureTypeId: string
  channelIndex: number
  dmxValue: number
}

export type { FixtureChannelPreviewOverride }

export interface StatusMessage {
  id: string
  level: 'info' | 'warn' | 'error'
  message: string
  source?: string
  ts: number
}

export interface AppDialogChoice {
  id: string
  label: string
  tone?: 'default' | 'danger'
}

export interface AppDialogState {
  id: string
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  /** Quit app and other must-see prompts — above all other overlays except tooltips. */
  critical?: boolean
  /**
   * When set, dialog buttons are these choices (ids returned to `openAppChoice`).
   * Confirm/cancel labels are ignored.
   */
  choices?: AppDialogChoice[]
}

export interface ProjectWorkspace {
  projectFilePath: string | null
  fixtureLibraryFilePath: string | null
}

export interface GuiState {
  activePage: Page
  blackout: boolean
  connectionMenu: boolean
  midi: MidiConnections
  midiOut: MidiOutConnections
  osc: OscConnections
  proDj: ProDjLinkStatus
  dmx: DmxConnectionInfo
  /** @deprecated Save no longer opens a config modal; kept for compatibility. */
  saving: boolean
  loading: SaveInfo | null
  newProjectDialog: boolean
  /** Active on-disk project + paired fixture DB paths. */
  projectWorkspace: ProjectWorkspace
  ledEnabled: boolean
  videoEnabled: boolean
  moverCalibrationOverride: MoverCalibrationOverride | null
  /** When true, show floor bounds calibration and related Advanced mover tools. */
  moverAdvancedControlEnabled: boolean
  colorMapCalibrationOverride: ColorMapCalibrationOverride | null
  goboMapCalibrationOverride: GoboMapCalibrationOverride | null
  prismMapCalibrationOverride: PrismMapCalibrationOverride | null
  /** Live DMX preview while a fixture channel mapping is being edited. */
  fixtureChannelPreviewOverride: FixtureChannelPreviewOverride | null
  fxtrDepthOn: boolean
  /** When true, the left sidebar shows the LED editor page (off by default; Extras menu). */
  ledSidebarEnabled: boolean
  /** Experimental Lotus Lantern Bluetooth flow-toy connections (Extras menu, beta). */
  lotusLanternEnabled: boolean
  statusMessages: StatusMessage[]
  statusLogOpen: boolean
  appDialog: AppDialogState | null
  aboutOpen: boolean
  settingsOpen: boolean
  sceneGenerationWizardOpen: boolean
  /** Spotlight / coach-mark interactive tutorial. */
  interactiveTourActive: boolean
  /** True after app settings have been loaded from disk at least once. */
  appSettingsLoaded: boolean
  appSettings: AppSettings
  atmosManualTriggerNonceByFixtureId: { [fixtureId: string]: number | undefined }
}

export function initGuiState(): GuiState {
  return {
    activePage: 'Universe',
    blackout: false,
    connectionMenu: false,
    midi: initMidiConnections(),
    midiOut: initMidiOutConnections(),
    osc: initOscConnections(),
    proDj: initProDjLinkStatus(),
    dmx: initDmxConnections(),
    saving: false,
    loading: null,
    newProjectDialog: false,
    projectWorkspace: {
      projectFilePath: null,
      fixtureLibraryFilePath: null,
    },
    ledEnabled: true,
    videoEnabled: false,
    moverCalibrationOverride: null,
    moverAdvancedControlEnabled: false,
    colorMapCalibrationOverride: null,
    goboMapCalibrationOverride: null,
    prismMapCalibrationOverride: null,
    fixtureChannelPreviewOverride: null,
    fxtrDepthOn: false,
    ledSidebarEnabled: false,
    lotusLanternEnabled: false,
    statusMessages: [],
    statusLogOpen: false,
    appDialog: null,
    aboutOpen: false,
    settingsOpen: false,
    sceneGenerationWizardOpen: false,
    interactiveTourActive: false,
    appSettingsLoaded: false,
    appSettings: { ...DEFAULT_APP_SETTINGS },
    atmosManualTriggerNonceByFixtureId: {},
  }
}

const guiSlice = createSlice({
  name: 'gui',
  initialState: initGuiState(),
  reducers: {
    setActivePage: (state, { payload }: PayloadAction<Page>) => {
      state.activePage = payload === 'Streaming' ? 'Video' : payload
    },
    setBlackout: (state, { payload }: PayloadAction<boolean>) => {
      state.blackout = payload
    },
    setConnectionsMenu: (state, { payload }: PayloadAction<boolean>) => {
      state.connectionMenu = payload
    },
    setMidi: (state, { payload }: PayloadAction<MidiConnections>) => {
      state.midi = payload
    },
    setMidiOut: (state, { payload }: PayloadAction<MidiOutConnections>) => {
      state.midiOut = payload
    },
    setOsc: (state, { payload }: PayloadAction<OscConnections>) => {
      state.osc = payload
    },
    setProDjLink: (state, { payload }: PayloadAction<ProDjLinkStatus>) => {
      state.proDj = payload
    },
    setDmx: (state, { payload }: PayloadAction<DmxConnectionInfo>) => {
      state.dmx = payload
    },
    setSaving: (state, { payload }: PayloadAction<boolean>) => {
      state.saving = payload
    },
    setLoading: (state, { payload }: PayloadAction<SaveInfo | null>) => {
      state.loading = payload
    },
    setNewProjectDialog: (state, { payload }: PayloadAction<boolean>) => {
      state.newProjectDialog = payload
    },
    setProjectWorkspace: (state, { payload }: PayloadAction<ProjectWorkspace>) => {
      state.projectWorkspace = {
        projectFilePath: payload.projectFilePath,
        fixtureLibraryFilePath: payload.fixtureLibraryFilePath,
      }
    },
    clearProjectWorkspace: (state) => {
      state.projectWorkspace = {
        projectFilePath: null,
        fixtureLibraryFilePath: null,
      }
    },
    toggleLedEnabled: (state, _: PayloadAction<undefined>) => {
      state.ledEnabled = true
    },
    toggleVideoEnabled: (state, _: PayloadAction<undefined>) => {
      state.videoEnabled = !state.videoEnabled
    },
    setVideoEnabled: (state, { payload }: PayloadAction<boolean>) => {
      state.videoEnabled = payload === true
    },
    setMoverCalibrationOverride: (
      state,
      { payload }: PayloadAction<MoverCalibrationOverride>
    ) => {
      state.moverCalibrationOverride = payload
    },
    clearMoverCalibrationOverride: (state, _: PayloadAction<undefined>) => {
      state.moverCalibrationOverride = null
    },
    setMoverAdvancedControlEnabled: (
      state,
      { payload }: PayloadAction<boolean>
    ) => {
      state.moverAdvancedControlEnabled = payload === true
      if (!state.moverAdvancedControlEnabled) {
        state.moverCalibrationOverride = null
      }
    },
    toggleMoverAdvancedControl: (state, _: PayloadAction<undefined>) => {
      state.moverAdvancedControlEnabled = !state.moverAdvancedControlEnabled
      if (!state.moverAdvancedControlEnabled) {
        state.moverCalibrationOverride = null
      }
    },
    setColorMapCalibrationOverride: (
      state,
      { payload }: PayloadAction<ColorMapCalibrationOverride>
    ) => {
      state.colorMapCalibrationOverride = payload
    },
    clearColorMapCalibrationOverride: (state, _: PayloadAction<undefined>) => {
      state.colorMapCalibrationOverride = null
    },
    setGoboMapCalibrationOverride: (
      state,
      { payload }: PayloadAction<GoboMapCalibrationOverride>
    ) => {
      state.goboMapCalibrationOverride = payload
    },
    clearGoboMapCalibrationOverride: (state, _: PayloadAction<undefined>) => {
      state.goboMapCalibrationOverride = null
    },
    setPrismMapCalibrationOverride: (
      state,
      { payload }: PayloadAction<PrismMapCalibrationOverride>
    ) => {
      state.prismMapCalibrationOverride = payload
    },
    clearPrismMapCalibrationOverride: (state, _: PayloadAction<undefined>) => {
      state.prismMapCalibrationOverride = null
    },
    setFixtureChannelPreviewOverride: (
      state,
      { payload }: PayloadAction<FixtureChannelPreviewOverride>
    ) => {
      state.fixtureChannelPreviewOverride = payload
    },
    clearFixtureChannelPreviewOverride: (
      state,
      _: PayloadAction<undefined>
    ) => {
      state.fixtureChannelPreviewOverride = null
    },
    setFxtrDepthOn: (
      state,
      { payload }: PayloadAction<boolean>
    ) => {
      state.fxtrDepthOn = payload === true
    },
    setLedSidebarEnabled: (state, { payload }: PayloadAction<boolean>) => {
      const on = payload === true
      state.ledSidebarEnabled = on
      if (!on && state.activePage === 'Led') {
        state.activePage = 'Universe'
      }
    },
    setLotusLanternEnabled: (state, { payload }: PayloadAction<boolean>) => {
      const on = payload === true
      state.lotusLanternEnabled = on
      if (!on && state.activePage === 'LotusLantern') {
        state.activePage = 'Universe'
      }
    },
    pushStatusMessage: (
      state,
      {
        payload,
      }: PayloadAction<{
        level: 'info' | 'warn' | 'error'
        message: string
        source?: string
      }>
    ) => {
      const nextMessage = payload.message.trim()
      if (nextMessage.length <= 0) {
        return
      }
      const now = Date.now()
      const latest = state.statusMessages[state.statusMessages.length - 1]
      if (
        latest !== undefined &&
        latest.level === payload.level &&
        latest.message === nextMessage &&
        now - latest.ts < 1500
      ) {
        latest.ts = now
        return
      }
      state.statusMessages.push({
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        level: payload.level,
        message: nextMessage,
        source: payload.source,
        ts: now,
      })
      if (state.statusMessages.length > 150) {
        state.statusMessages.splice(0, state.statusMessages.length - 150)
      }
    },
    clearStatusMessages: (state, _: PayloadAction<undefined>) => {
      state.statusMessages = []
    },
    setStatusLogOpen: (state, { payload }: PayloadAction<boolean>) => {
      state.statusLogOpen = payload === true
    },
    showAppDialog: (state, { payload }: PayloadAction<AppDialogState>) => {
      state.appDialog = payload
    },
    hideAppDialog: (state, _: PayloadAction<undefined>) => {
      state.appDialog = null
    },
    setAboutOpen: (state, { payload }: PayloadAction<boolean>) => {
      state.aboutOpen = payload === true
    },
    setSettingsOpen: (state, { payload }: PayloadAction<boolean>) => {
      state.settingsOpen = payload === true
    },
    setSceneGenerationWizardOpen: (
      state,
      { payload }: PayloadAction<boolean>
    ) => {
      state.sceneGenerationWizardOpen = payload === true
    },
    setInteractiveTourActive: (state, { payload }: PayloadAction<boolean>) => {
      state.interactiveTourActive = payload === true
    },
    setAppSettingsLoaded: (state, { payload }: PayloadAction<boolean>) => {
      state.appSettingsLoaded = payload === true
    },
    setAppSettings: (state, { payload }: PayloadAction<AppSettings>) => {
      state.appSettings = normalizeAppSettings(payload)
      state.appSettingsLoaded = true
    },
    fireAtmosManualTrigger: (state, { payload }: PayloadAction<string>) => {
      const fixtureId = typeof payload === 'string' ? payload.trim() : ''
      if (fixtureId.length <= 0) {
        return
      }
      const current = state.atmosManualTriggerNonceByFixtureId[fixtureId] ?? 0
      state.atmosManualTriggerNonceByFixtureId[fixtureId] = current + 1
    },
    clearAtmosManualTriggers: (state, _: PayloadAction<undefined>) => {
      state.atmosManualTriggerNonceByFixtureId = {}
    },
  },
})

export const {
  setActivePage,
  setBlackout,
  setConnectionsMenu,
  setMidi,
  setMidiOut,
  setOsc,
  setProDjLink,
  setDmx,
  setSaving,
  setLoading,
  setNewProjectDialog,
  setProjectWorkspace,
  clearProjectWorkspace,
  toggleLedEnabled,
  toggleVideoEnabled,
  setVideoEnabled,
  setMoverCalibrationOverride,
  clearMoverCalibrationOverride,
  setMoverAdvancedControlEnabled,
  toggleMoverAdvancedControl,
  setColorMapCalibrationOverride,
  clearColorMapCalibrationOverride,
  setGoboMapCalibrationOverride,
  clearGoboMapCalibrationOverride,
  setPrismMapCalibrationOverride,
  clearPrismMapCalibrationOverride,
  setFixtureChannelPreviewOverride,
  clearFixtureChannelPreviewOverride,
  setFxtrDepthOn,
  setLedSidebarEnabled,
  setLotusLanternEnabled,
  pushStatusMessage,
  clearStatusMessages,
  setStatusLogOpen,
  showAppDialog,
  hideAppDialog,
  setAboutOpen,
  setSettingsOpen,
  setSceneGenerationWizardOpen,
  setInteractiveTourActive,
  setAppSettingsLoaded,
  setAppSettings,
  fireAtmosManualTrigger,
  clearAtmosManualTriggers,
} = guiSlice.actions

export default guiSlice.reducer


