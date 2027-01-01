import { useCallback, useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import { TextField } from '@mui/material'
import ToggleSwitch from '../base/ToggleSwitch'
import SectionHelpButton, {
  HelpIntro,
  HelpList,
  HelpTitle,
} from '../base/SectionHelpPopover'
import {
  mcpControlApplySettings,
  mcpControlGetStatus,
  remoteControlGetStatus,
} from '../ipcHandler'
import type { McpControlRuntimeStatus } from '../../shared/mcpControl'
import { MCP_CONTROL_DEFAULT_PORT } from '../../shared/mcpControl'

export default function McpControlSection() {
  const [status, setStatus] = useState<McpControlRuntimeStatus | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [port, setPort] = useState(String(MCP_CONTROL_DEFAULT_PORT))
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const enabledRef = useRef(false)

  const refresh = useCallback(async () => {
    const [s, remote] = await Promise.all([
      mcpControlGetStatus(),
      remoteControlGetStatus(),
    ])
    setStatus(s)
    setEnabled(s.enabled)
    enabledRef.current = s.enabled
    setPort(String(s.port))
    setPin(remote.pin)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (status?.running !== true) {
      return
    }
    const poll = window.setInterval(() => {
      void refresh()
    }, 1500)
    return () => clearInterval(poll)
  }, [status?.running, refresh])

  const apply = async (nextEnabled: boolean) => {
    enabledRef.current = nextEnabled
    setBusy(true)
    setNote('')
    try {
      const s = await mcpControlApplySettings({
        enabled: nextEnabled,
        port: Number(port),
      })
      setStatus(s)
      setEnabled(s.enabled)
      enabledRef.current = s.enabled
      setPort(String(s.port))
      if (s.lastError) {
        setNote(s.lastError)
      } else if (nextEnabled && !s.running) {
        setNote('Could not start MCP server. See message above or build logs.')
      } else {
        setNote('')
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const applyIfEnabled = () => {
    if (!enabledRef.current) {
      return
    }
    void apply(true)
  }

  const running = status?.running === true

  return (
    <Section>
      <SectionHeaderRow>
        <SectionTitle>MCP show control</SectionTitle>
        <SectionHelpButton ariaLabel="How to use MCP show control">
          <HelpTitle>How to use MCP show control</HelpTitle>
          <HelpIntro>
            Let AI tools on this computer drive the live show and set up the
            rig through Captivate. The server binds to localhost and uses the
            same show PIN as remote control.
          </HelpIntro>
          <HelpList>
            <li>
              Turn <strong>Enable</strong> on to start the MCP server. It listens
              only on this computer at the listed URL.
            </li>
            <li>
              In the AI tool, add an MCP server with that URL and send the show{' '}
              <strong>PIN</strong> as <code>Authorization: Bearer &lt;PIN&gt;</code>{' '}
              or <code>X-Captivate-Pin</code>.
            </li>
            <li>
              The PIN is the same one shown under Remote control. Regenerating
              that PIN disconnects MCP clients.
            </li>
            <li>
              Tools can read status, select scenes, fire one-shots, set
              performance and mixer values, blackout, and change tempo or
              transport. They can also patch fixtures, universes, stage size,
              and DMX routing.
            </li>
          </HelpList>
        </SectionHelpButton>
      </SectionHeaderRow>

      <ControlGrid $expanded={enabled}>
        <Col>
          <ColLabel>Enable</ColLabel>
          <ToggleWrap>
            <ToggleSwitch
              checked={enabled}
              disabled={busy}
              onChange={(v) => {
                enabledRef.current = v
                setEnabled(v)
                void apply(v)
              }}
            />
          </ToggleWrap>
        </Col>
        {enabled ? (
          <>
            <Col>
              <ColLabel>Port</ColLabel>
              <CompactField
                size="small"
                value={port}
                disabled={busy}
                onChange={(e) => setPort(e.target.value)}
                onBlur={applyIfEnabled}
                inputProps={{ inputMode: 'numeric' }}
                fullWidth
              />
            </Col>
            <Col>
              <ColLabel>PIN</ColLabel>
              <CompactField
                size="small"
                value={pin}
                disabled
                fullWidth
              />
            </Col>
          </>
        ) : null}
      </ControlGrid>

      {running && status.url ? (
        <StatusRow>
          <StatusUrl>{status.url}</StatusUrl>
          <StatusMeta>
            {status.clientCount} session{status.clientCount === 1 ? '' : 's'}
          </StatusMeta>
        </StatusRow>
      ) : null}
      {note.length > 0 ? <NoteLine>{note}</NoteLine> : null}
    </Section>
  )
}

const Section = styled.section`
  border: 1px solid ${(p) => p.theme.colors.divider};
  border-radius: 0.45rem;
  padding: 0.65rem 0.75rem 0.7rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
  box-sizing: border-box;
`

const SectionHeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  min-height: 1.5rem;
`

const SectionTitle = styled.h2`
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  color: ${(p) => p.theme.colors.text.primary};
  letter-spacing: 0.02em;
`

const ControlGrid = styled.div<{ $expanded: boolean }>`
  display: grid;
  grid-template-columns: ${(p) =>
    p.$expanded ? 'repeat(auto-fit, minmax(7.25rem, 1fr))' : '1fr'};
  gap: 0.5rem 0.75rem;
  align-items: end;
`

const Col = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
`

const ColLabel = styled.span`
  font-size: 0.68rem;
  color: ${(p) => p.theme.colors.text.secondary};
  line-height: 1.2;
`

const ToggleWrap = styled.div`
  display: flex;
  align-items: center;
  min-height: 2rem;
`

const CompactField = styled(TextField)`
  & .MuiInputBase-root {
    font-size: 0.78rem;
  }
  & .MuiInputBase-input {
    padding: 0.35rem 0.5rem;
  }
`

const StatusRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.65rem;
  padding-top: 0.15rem;
`

const StatusUrl = styled.span`
  font-size: 0.7rem;
  color: #8ac4f0;
  word-break: break-all;
`

const StatusMeta = styled.span`
  font-size: 0.66rem;
  color: ${(p) => p.theme.colors.text.secondary};
`

const NoteLine = styled.div`
  font-size: 0.66rem;
  color: ${(p) => p.theme.colors.text.secondary};
  line-height: 1.3;
`
