import { useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import { Button, MenuItem, TextField } from '@mui/material'
import { useDispatch } from 'react-redux'
import { useDmxSelector, useTypedSelector } from '../redux/store'
import {
  addLotusLanternGroup,
  removeLotusLanternToy,
  setLotusLanternGroupPattern,
  setLotusLanternToyGroups,
  upsertLotusLanternToy,
} from '../redux/dmxSlice'
import {
  LOTUS_LANTERN_PATTERNS,
} from '../../shared/lotusLantern/protocol'
import {
  LOTUS_LANTERN_GROUP_NAME,
  lotusLanternGroupNames,
  lotusLanternToyAssignedGroup,
  lotusLanternToyGroupsForAssignment,
} from '../../shared/lotusLantern/state'
import type { LotusLanternDiscoveredDevice } from '../../shared/lotusLantern/transport'
import {
  cancelLotusLanternScan,
  chooseLotusLanternScanDevice,
  connectLotusLanternBluetoothDevice,
  connectLotusLanternSavedDevice,
  disconnectLotusLanternBluetoothDevice,
  isLotusLanternDeviceConnected,
  lotusLanternScanLooksLikeToy,
  onLotusLanternScanDevices,
  requestLotusLanternBluetoothDevice,
  subscribeLotusLanternConnections,
} from '../lotusLantern/bluetooth'
import {
  forgetLotusLanternOutputSignature,
  syncLotusLanternGroup,
} from '../lotusLantern/runtime'
import SectionHelpButton, {
  HelpIntro,
  HelpList,
  HelpTitle,
} from '../base/SectionHelpPopover'

export default function LotusLanternConnections() {
  const enabled = useTypedSelector((state) => state.gui.lotusLanternEnabled)
  const lotus = useDmxSelector((dmx) => dmx.lotusLantern)
  const dispatch = useDispatch()
  const [scanning, setScanning] = useState(false)
  const [showAllDevices, setShowAllDevices] = useState(false)
  const [discovered, setDiscovered] = useState<LotusLanternDiscoveredDevice[]>([])
  const [error, setError] = useState<string | null>(null)
  const [newGroupName, setNewGroupName] = useState('')
  const [selectedGroup, setSelectedGroup] = useState(LOTUS_LANTERN_GROUP_NAME)
  const [connectionTick, setConnectionTick] = useState(0)
  const scanningRef = useRef(false)

  useEffect(() => subscribeLotusLanternConnections(() => {
    setConnectionTick((value) => value + 1)
  }), [])

  useEffect(() => onLotusLanternScanDevices(setDiscovered), [])

  const groups = useMemo(
    () => lotusLanternGroupNames(lotus ?? { toys: [], groups: [] }),
    [lotus]
  )
  const selectedGroupState = lotus?.groups.find(
    (group) => group.name === selectedGroup
  )

  if (!enabled) {
    return null
  }

  const visibleDevices = discovered.filter((device) =>
    showAllDevices ? true : lotusLanternScanLooksLikeToy(device.name)
  )

  const startFind = async () => {
    setError(null)
    scanningRef.current = true
    setScanning(true)
    setDiscovered([])
    try {
      const device = await requestLotusLanternBluetoothDevice()
      if (!scanningRef.current) return
      await connectLotusLanternBluetoothDevice(device)
      dispatch(
        upsertLotusLanternToy({
          deviceId: device.id,
          name: device.name?.trim() || 'Lotus Lantern toy',
        })
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bluetooth scan failed'
      if (scanningRef.current && !/cancel/i.test(message)) {
        setError(message)
      }
    } finally {
      scanningRef.current = false
      setScanning(false)
      cancelLotusLanternScan()
    }
  }

  const stopFind = () => {
    scanningRef.current = false
    cancelLotusLanternScan()
    setScanning(false)
  }

  const connectDiscovered = async (device: LotusLanternDiscoveredDevice) => {
    setError(null)
    chooseLotusLanternScanDevice(device.deviceId)
  }

  const connectSaved = async (deviceId: string) => {
    setError(null)
    try {
      const connectedNow = await connectLotusLanternSavedDevice(deviceId)
      if (!connectedNow) {
        await startFind()
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Bluetooth connect failed'
      if (!/cancel/i.test(message)) {
        setError(message)
      }
    }
  }

  const toys = lotus?.toys ?? []

  return (
    <Root>
      <Header>
        <Title>Lotus Lantern (Beta)</Title>
        <SectionHelpButton ariaLabel="How to use Lotus Lantern toys">
          <HelpTitle>Lotus Lantern Bluetooth flow toys</HelpTitle>
          <HelpIntro>
            Experimental beta. Find nearby Lotus Lantern / ELK Bluetooth toys,
            connect them, and put them in groups. Scene splits send color and
            brightness only. These toys stay off location mapping.
          </HelpIntro>
          <HelpList>
            <li>Turn Bluetooth on and keep toys awake and unpaired from the phone app.</li>
            <li>Find lists nearby devices. Connect adds a toy as a fixture group.</li>
            <li>Assign that group on a light-scene split. Location pads do not move the toys.</li>
            <li>Synchronize resends the group look. Patterns run on the toy until scene color resumes.</li>
          </HelpList>
        </SectionHelpButton>
      </Header>
      <Hint>
        Experimental. Needs a Bluetooth adapter. Phone app control should be
        disconnected first.
      </Hint>
      <Row>
        <Button
          variant="contained"
          size="small"
          onClick={() => void startFind()}
          disabled={scanning}
        >
          {scanning ? 'Finding…' : 'Find toys'}
        </Button>
        {scanning && (
          <Button variant="outlined" size="small" onClick={stopFind}>
            Stop
          </Button>
        )}
        <label>
          <input
            type="checkbox"
            checked={showAllDevices}
            onChange={(event) => setShowAllDevices(event.target.checked)}
          />{' '}
          Show all nearby Bluetooth devices
        </label>
      </Row>
      {error !== null && <ErrorText>{error}</ErrorText>}
      {scanning && visibleDevices.length === 0 && (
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
                {lotusLanternScanLooksLikeToy(device.name) ? '' : ' (unconfirmed)'}
              </span>
              <Button
                size="small"
                variant="outlined"
                onClick={() => void connectDiscovered(device)}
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
                  <span>{live ? 'Connected' : 'Saved, not connected'}</span>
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
                    <Hint>Use Find toys if this saved device is not listed yet.</Hint>
                  )}
                  {live && (
                    <Button
                      size="small"
                      onClick={() =>
                        void disconnectLotusLanternBluetoothDevice(toy.deviceId)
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
                      void disconnectLotusLanternBluetoothDevice(toy.deviceId)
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

      <Subhead>Groups, sync, and patterns</Subhead>
      <Row>
        <TextField
          size="small"
          label="New group"
          value={newGroupName}
          onChange={(event) => setNewGroupName(event.target.value)}
        />
        <Button
          size="small"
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
        value={groups.includes(selectedGroup) ? selectedGroup : LOTUS_LANTERN_GROUP_NAME}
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
          size="small"
          variant="contained"
          onClick={() => void syncLotusLanternGroup(selectedGroup)}
        >
          Synchronize group
        </Button>
        <Button
          size="small"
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
    </Root>
  )
}

const Root = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
`

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
`

const Title = styled.h2`
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
`

const Subhead = styled.h3`
  margin: 0.4rem 0 0;
  font-size: 0.85rem;
`

const Hint = styled.p`
  margin: 0;
  font-size: 0.75rem;
  color: ${(p) => p.theme.colors.text.secondary};
`

const ErrorText = styled.p`
  margin: 0;
  color: #ff8a80;
  font-size: 0.78rem;
`

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  align-items: center;
`

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
`

const ListRow = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  align-items: center;
  font-size: 0.8rem;
`

const ToyCard = styled.div`
  border: 1px solid ${(p) => p.theme.colors.divider};
  border-radius: 0.35rem;
  padding: 0.45rem 0.55rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
`
