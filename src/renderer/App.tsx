import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import Video from './pages/VisualizerPage'
import VisualizerProxy from './pages/VisualizerProxy'
import Modulation from './pages/Scenes'
import OneShots from './pages/OneShots'
import Performance from './pages/Performance'
import Universe from './pages/Universe'
import Movers from './pages/Movers'
import Lighting3DPage from './pages/Lighting3D'
import Lighting3DProxy from './pages/Lighting3DProxy'
import AtmosphericsPage from './pages/Atmospherics'
import Mixer from './pages/Mixer'
import MenuBar from './menu/MenuBar'
import VisualizerMirror from './visualizer/VisualizerMirror'
import DetachedVisualizerFullscreenBar from './visualizer/DetachedVisualizerFullscreenBar'
import { useTypedSelector } from './redux/store'
import { setActivePage } from './redux/guiSlice'
import { universeHasMovers } from '../shared/dmxFixtures'
import { universeHasAtmospherics } from '../shared/atmosphericsMapping'
import FullscreenOverlay from './overlays/FullscreenOverlay'
import BottomStatus from './menu/BottomStatus'
import LedPage from './pages/LedPage'
import LotusLanternPage from './pages/LotusLanternPage'
import { stopLotusLanternFind } from './lotusLantern/scanSession'
import { ErrorBoundary } from 'react-error-boundary'
import ErrorBoundaryFallback from './error-boundary/ErrorBoundaryFallback'
import useGlobalControlTooltips from './hooks/useGlobalControlTooltips'
import useKeyboardShortcuts from './hooks/useKeyboardShortcuts'
import KeyboardMappingFocus from './base/KeyboardMappingFocus'
import DetachedKeyboardMappingBar from './menu/DetachedKeyboardMappingBar'
import AutoManagedSplitSync from './sync/AutoManagedSplitSync'
import ProjectSaveLoadDialogs from './menu/ProjectSaveLoadDialogs'
import InteractiveTour from './tutorial/InteractiveTour'
import FirstRunTutorialPrompt from './tutorial/FirstRunTutorialPrompt'

export default function App() {
  useGlobalControlTooltips()
  useKeyboardShortcuts()
  const dispatch = useDispatch()
  const activePage = useTypedSelector((state) => state.gui.activePage)
  const ledSidebarEnabled = useTypedSelector((state) => state.gui.ledSidebarEnabled)
  const lotusLanternEnabled = useTypedSelector(
    (state) => state.gui.lotusLanternEnabled
  )
  const hasMoverFixtures = useTypedSelector((state) =>
    universeHasMovers(state.dmx.present.universe, state.dmx.present.fixtureTypesByID)
  )
  const hasAtmosphericsFixtures = useTypedSelector((state) =>
    universeHasAtmospherics(
      state.dmx.present.universe,
      state.dmx.present.fixtureTypesByID
    )
  )
  useEffect(() => {
    if (activePage === 'Movers' && !hasMoverFixtures) {
      dispatch(setActivePage('Universe'))
    }
  }, [activePage, dispatch, hasMoverFixtures])
  useEffect(() => {
    if (activePage === 'Atmospherics' && !hasAtmosphericsFixtures) {
      dispatch(setActivePage('Universe'))
    }
  }, [activePage, dispatch, hasAtmosphericsFixtures])
  useEffect(() => {
    if (activePage === 'Led' && !ledSidebarEnabled) {
      dispatch(setActivePage('Universe'))
    }
  }, [activePage, dispatch, ledSidebarEnabled])
  useEffect(() => {
    if (activePage === 'LotusLantern' && !lotusLanternEnabled) {
      dispatch(setActivePage('Universe'))
    }
  }, [activePage, dispatch, lotusLanternEnabled])
  useEffect(() => {
    if (!lotusLanternEnabled) {
      stopLotusLanternFind()
    }
  }, [lotusLanternEnabled])
  const detachedPage = new URLSearchParams(window.location.search).get('page')
  const isDedicatedLighting3DWindow = detachedPage === 'Lighting3D'
  const isDedicatedVisualizerWindow = detachedPage === 'Video'
  const isDedicatedStreamingWindow = detachedPage === 'Streaming'
  const isDedicatedVisualizerViewportWindow = detachedPage === 'VideoViewport'

  function getActivePage() {
    if (activePage == 'Modulation') return <Modulation />
    if (activePage == 'OneShots') return <OneShots />
    if (activePage == 'Performance') return <Performance />
    if (activePage == 'Universe') return <Universe />
    if (activePage == 'Movers') return <Movers />
    if (activePage == 'Lighting3D') return <Lighting3DProxy />
    if (activePage == 'Atmospherics') return <AtmosphericsPage />
    if (activePage == 'Video') return <VisualizerProxy />
    if (activePage == 'VideoViewport') return <VisualizerProxy />
    if (activePage == 'Streaming') return <VisualizerProxy />
    if (activePage == 'Mixer') return <Mixer />
    if (activePage == 'Led') return <LedPage />
    if (activePage == 'LotusLantern') return <LotusLanternPage />
    console.error(`Bad activePage value: ${activePage}`)
    return null
  }

  if (isDedicatedLighting3DWindow) {
    return (
      <Root>
        <KeyboardMappingFocus />
        <ErrorBoundary FallbackComponent={ErrorBoundaryFallback}>
          <Col>
            <PageWrapper>
              <Lighting3DPage standalonePreview />
            </PageWrapper>
          </Col>
          <FullscreenOverlay />
        </ErrorBoundary>
      </Root>
    )
  }

  if (isDedicatedVisualizerWindow) {
    return (
      <Root>
        <KeyboardMappingFocus />
        <ErrorBoundary FallbackComponent={ErrorBoundaryFallback}>
          <Col>
            <PageWrapper style={{ position: 'relative' }}>
              <DetachedKeyboardMappingBar />
              <Video standalone />
            </PageWrapper>
          </Col>
          <FullscreenOverlay />
        </ErrorBoundary>
      </Root>
    )
  }

  if (isDedicatedStreamingWindow) {
    return (
      <Root>
        <KeyboardMappingFocus />
        <ErrorBoundary FallbackComponent={ErrorBoundaryFallback}>
          <Col>
            <PageWrapper style={{ position: 'relative' }}>
              <DetachedKeyboardMappingBar />
              <Video standalone previewMode="mirror" />
            </PageWrapper>
          </Col>
          <FullscreenOverlay />
        </ErrorBoundary>
      </Root>
    )
  }

  if (isDedicatedVisualizerViewportWindow) {
    return (
      <Root>
        <KeyboardMappingFocus />
        <ErrorBoundary FallbackComponent={ErrorBoundaryFallback}>
          <Col>
            <PageWrapper style={{ position: 'relative' }}>
              <DetachedKeyboardMappingBar />
              <DetachedVisualizerFullscreenBar />
              <VisualizerMirror />
            </PageWrapper>
          </Col>
          <FullscreenOverlay />
        </ErrorBoundary>
      </Root>
    )
  }

  return (
    <Root>
      <KeyboardMappingFocus />
      <ErrorBoundary FallbackComponent={ErrorBoundaryFallback}>
        <AutoManagedSplitSync />
        <MenuBar />
        <Col>
          <PageWrapper>
            {getActivePage()}
          </PageWrapper>
          <BottomStatus />
        </Col>
        <FullscreenOverlay />
        <ProjectSaveLoadDialogs />
        <InteractiveTour />
        <FirstRunTutorialPrompt />
      </ErrorBoundary>
    </Root>
  )
}

const Root = styled.div`
  display: flex;
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
`

const PageWrapper = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
`

const Col = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`
