import { useEffect, useMemo, useState } from 'react'
import styled from 'styled-components'
import { Button, MenuItem, TextField } from '@mui/material'
import { useDispatch } from 'react-redux'
import { useDmxSelector } from '../redux/store'
import {
  addLotusLanternGroup,
  removeLotusLanternToy,
  setLotusLanternGroupPattern,
  setLotusLanternToyGroups,
} from '../redux/dmxSlice'
import { LOTUS_LANTERN_PATTERNS } from '../../shared/lotusLantern/protocol'
import {
  LOTUS_LANTERN_GROUP_NAME,
  lotusLanternGroupNames,
  lotusLanternToyAssignedGroup,
  lotusLanternToyGroupsForAssignment,
} from '../../shared/lotusLantern/state'
import type { LotusLanternDiscoveredDevice } from '../../shared/lotusLantern/transport'
import {
  chooseLotusLanternScanDevice,
  connectLotusLanternSavedDevice,
  disconnectLotusLanternBluetoothDevice,
  isLotusLanternDeviceConnected,
  lotusLanternScanLooksLikeToy,
  subscribeLotusLanternConnections,
} from '../lotusLantern/bluetooth'
import {
  getLotusLanternScanSnapshot,
  setLotusLanternScanError,
  setLotusLanternShowAllDevices,
  startLotusLanternFind,
  stopLotusLanternFind,
  subscribeLotusLanternScan,
} from '../lotusLantern/scanSession'
import {
  forgetLotusLanternOutputSignature,
  syncLotusLanternGroup,
} from '../lotusLantern/runtime'
import SectionHelpButton, {
  HelpIntro,
  HelpList,
  HelpTitle,
} from '../base/SectionHelpPopover'
import StatusBar from '../menu/StatusBar'

export default function LotusLanternPage() {
  const lotus = useDmxSelector((dmx) => dmx.lotusLantern)
  const dispatch = useDispatch()
  const [scan, setScan] = useState(getLotusLanternScanSnapshot)
  const [newGroupName, setNewGroupName] = useState('')
  const [selectedGroup, setSelectedGroup] = useState(LOTUS_LANTERN_GROUP_NAME)
  const [connectionTick, setConnectionTick] = useState(0)

  useEffect(
    () =>
      subscribeLotusLanternConnections(() => {
        setConnectionTick((value) => value + 1)
      }),
    []
  )
  useEffect(
    () =>
      subscribeLotusLanternScan(() => {
        setScan(getLotusLanternScanSnapshot())
      }),
    []
  )

  const groups = useMemo(
    () => lotusLanternGroupNames(lotus ?? { toys: [], groups: [] }),
    [lotus]
  )
  const selectedGroupState = lotus?.groups.find(
    (group) => group.name === selectedGroup
  )
  const visibleDevices = scan.discovered.filter((device) =>
    scan.showAllDevices ? true : lotusLanternScanLooksLikeToy(device.name)
  )
  const toys = lotus?.toys ?? []

  const connectDiscovered = (device: LotusLanternDiscoveredDevice) => {
    setLotusLanternScanError(null)
    chooseLotusLanternScanDevice(device.deviceId)
  }

  const connectSaved = async (deviceId: string) => {
    setLotusLanternScanError(null)
    try {
      const connectedNow = await connectLotusLanternSavedDevice(deviceId)
      if (!connectedNow) {
        await startLotusLanternFind()
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Bluetooth connect failed'
      if (!/cancel/i.test(message)) {
        setLotusLanternScanError(message)
      }
    }
  }

  return (
    <Root>
      <StatusBar />
      <Body>
        <Header>
          <TitleRow>
            <Title>Lotus Lantern</Title>
            <BetaMark>Beta</BetaMark>
          </TitleRow>
          <SectionHelpButton ariaLabel="How to use Lotus Lantern toys">
            <HelpTitle>Lotus Lantern Bluetooth flow toys</HelpTitle>
            <HelpIntro>
              Experimental beta. Find nearby Lotus Lantern / ELK Bluetooth toys,
              connect them, and put them in groups. Scene splits send color and
              brightness only. These toys stay off location mapping.
            </HelpIntro>
            <HelpList>
              <li>
                Turn Bluetooth on and keep toys awake and unpaired from the phone
                app.
              </li>
              <li>
                Find lists nearby devices. Connect adds a toy as a fixture group.
              </li>
              <li>
                Assign that group on a light-scene split. Location pads do not
                move the toys.
              </li>
              <li>
                Synchronize resends the group look. Patterns run on the toy until
                scene color resumes.
              </li>
            </HelpList>
          </SectionHelpButton>
        </Header>
        <Hint>
          Experimental. Needs a Bluetooth adapter. Phone app control should be
          disconnected first. Leaving this page keeps connections, an in-progress
          scan, and synced output.
        </Hint>
        <Columns>
          <Panel>
            <Subhead>Find and connect</Subhead>
            <Row>
              <Button
                variant="contained"
                onClick={() => void startLotusLanternFind()}
                disabled={scan.scanning}
              >
                {scan.scanning ? 'Finding…' : 'Find toys'}
              </Button>
              {scan.scanning && (
                <Button variant="outlined" onClick={stopLotusLanternFind}>
                  Stop
                </Button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={scan.showAllDevices}
                  onChange={(event) =>
                    setLotusLanternShowAllDevices(event.target.checked)
                  }
                />{' '}
                Show all nearby Bluetooth devices
              </label>
            </Row>
            {scan.error !== null && <ErrorText>{scan.error}</ErrorText>}
            {scan.scanning && visibleDevices.length === 0 && (
              <Hint>
                Scanning… click Connect on a toy. Find again to add another toy.
              </Hint>
            )}
            {visibleDevices.length > 0 && (
              <List>
                {visibleDevices.map((device) => (
                  <ListRow key={device.deviceId}>
                    <span>
                      {device.name}
                      {lotusLanternScanLooksLikeToy(device.name)
                        ? ''
                        : ' (unconfirmed)'}
                    </span>
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => connectDiscovered(device)}
                    >
                      Connect
                    </Button>
                  </ListRow>
                ))}
              </List>
            )}

            <Subhead>Connected / saved toys</Subhead>
            {toys.length === 0 ? (
              <Hint>No Lotus Lantern toys in this project yet.</Hint>
            ) : (
              <List>
                {toys.map((toy) => {
                  const live = isLotusLanternDeviceConnected(toy.deviceId)
                  return (
                    <ToyCard key={`${toy.id}-${connectionTick}`}>
                      <ListRow>
                        <strong>{toy.name}</strong>
                        <span>
                          {live ? 'Connected' : 'Saved, not connected'}
                        </span>
                      </ListRow>
                      <TextField
                        select
                        size="small"
                        label="Group"
                        value={lotusLanternToyAssignedGroup(toy.groups)}
                        onChange={(event) =>
                          dispatch(
                            setLotusLanternToyGroups({
                              toyId: toy.id,
                              groups: lotusLanternToyGroupsForAssignment(
                                event.target.value
                              ),
                            })
                          )
                        }
                      >
                        {groups.map((group) => (
                          <MenuItem key={group} value={group}>
                            {group}
                          </MenuItem>
                        ))}
                      </TextField>
                      <Row>
                        {!live && (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => void connectSaved(toy.deviceId)}
                          >
                            Connect
                          </Button>
                        )}
                        {!live && (
                          <Hint>
                            Use Find toys if this saved device is not listed yet.
                          </Hint>
                        )}
                        {live && (
                          <Button
                            size="small"
                            onClick={() =>
                              void disconnectLotusLanternBluetoothDevice(
                                toy.deviceId
                              )
                            }
                          >
                            Disconnect
                          </Button>
                        )}
                        <Button
                          size="small"
                          color="warning"
                          onClick={() => {
                            forgetLotusLanternOutputSignature(toy.id)
                            void disconnectLotusLanternBluetoothDevice(
                              toy.deviceId
                            )
                            dispatch(removeLotusLanternToy(toy.id))
                          }}
                        >
                          Remove
                        </Button>
                      </Row>
                    </ToyCard>
                  )
                })}
              </List>
            )}
          </Panel>

          <Panel>
            <Subhead>Groups, sync, and patterns</Subhead>
            <Row>
              <TextField
                size="small"
                label="New group"
                value={newGroupName}
                onChange={(event) => setNewGroupName(event.target.value)}
              />
              <Button
                variant="outlined"
                onClick={() => {
                  dispatch(addLotusLanternGroup(newGroupName))
                  if (newGroupName.trim().length > 0) {
                    setSelectedGroup(newGroupName.trim())
                  }
                  setNewGroupName('')
                }}
              >
                Add group
              </Button>
            </Row>
            <TextField
              select
              size="small"
              label="Group"
              value={
                groups.includes(selectedGroup)
                  ? selectedGroup
                  : LOTUS_LANTERN_GROUP_NAME
              }
              onChange={(event) => setSelectedGroup(event.target.value)}
            >
              {groups.map((group) => (
                <MenuItem key={group} value={group}>
                  {group}
                </MenuItem>
              ))}
            </TextField>
            <Row>
              <Button
                variant="contained"
                onClick={() => void syncLotusLanternGroup(selectedGroup)}
              >
                Synchronize group
              </Button>
              <Button
                onClick={() =>
                  dispatch(
                    setLotusLanternGroupPattern({
                      groupName: selectedGroup,
                      patternId: null,
                    })
                  )
                }
              >
                Follow scene colors
              </Button>
            </Row>
            <TextField
              select
              size="small"
              label="Pattern"
              value={
                selectedGroupState?.patternId === null ||
                selectedGroupState?.patternId === undefined
                  ? ''
                  : String(selectedGroupState.patternId)
              }
              InputLabelProps={{ shrink: true }}
              SelectProps={{
                displayEmpty: true,
                renderValue: (selected) => {
                  const value = String(selected ?? '')
                  if (value === '') return 'Scene color / brightness'
                  return (
                    LOTUS_LANTERN_PATTERNS.find(
                      (pattern) => String(pattern.id) === value
                    )?.name ?? 'Scene color / brightness'
                  )
                },
              }}
              onChange={(event) => {
                const raw = event.target.value
                dispatch(
                  setLotusLanternGroupPattern({
                    groupName: selectedGroup,
                    patternId: raw === '' ? null : Number(raw),
                  })
                )
              }}
            >
              <MenuItem value="">Scene color / brightness</MenuItem>
              {LOTUS_LANTERN_PATTERNS.map((pattern) => (
                <MenuItem key={pattern.id} value={String(pattern.id)}>
                  {pattern.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="number"
              label="Pattern speed (0–100)"
              value={selectedGroupState?.patternSpeed ?? 50}
              inputProps={{ min: 0, max: 100 }}
              onChange={(event) =>
                dispatch(
                  setLotusLanternGroupPattern({
                    groupName: selectedGroup,
                    patternId: selectedGroupState?.patternId ?? null,
                    patternSpeed: Number(event.target.value),
                  })
                )
              }
            />
          </Panel>
        </Columns>
      </Body>
    </Root>
  )
}

const Root = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
`

const Body = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: 1rem 1.15rem 1.4rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
`

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
`

const TitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.55rem;
`

const Title = styled.h1`
  margin: 0;
  font-size: 1.25rem;
  font-weight: 650;
`

const BetaMark = styled.span`
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 0.12rem 0.42rem;
  border-radius: 999px;
  border: 1px solid ${(p) => p.theme.colors.divider};
  color: ${(p) => p.theme.colors.text.secondary};
`

const Subhead = styled.h2`
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
`

const Hint = styled.p`
  margin: 0;
  font-size: 0.8rem;
  color: ${(p) => p.theme.colors.text.secondary};
`

const ErrorText = styled.p`
  margin: 0;
  color: #ff8a80;
  font-size: 0.82rem;
`

const Columns = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 0.9rem;
  align-items: start;

  @media (max-width: 860px) {
    grid-template-columns: minmax(0, 1fr);
  }
`

const Panel = styled.section`
  border: 1px solid ${(p) => p.theme.colors.divider};
  border-radius: 0.45rem;
  padding: 0.85rem 0.95rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  min-width: 0;
  background: ${(p) => p.theme.colors.bg.panel};
`

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
`

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`

const ListRow = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 0.6rem;
  align-items: center;
  font-size: 0.86rem;
`

const ToyCard = styled.div`
  border: 1px solid ${(p) => p.theme.colors.divider};
  border-radius: 0.35rem;
  padding: 0.6rem 0.7rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`
