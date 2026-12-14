import defaultSave from './defaultSave.json'
import { SaveState } from 'shared/save'
import initState from './initState'
import { CleanReduxState } from './store'
import fixState from '../../shared/fixState'
import { includeMissingVjLookScenes } from '../../shared/Scenes'
import cloneDeep from 'lodash.clonedeep'

export default function defaultState(): CleanReduxState {
  const save = defaultSave as unknown as SaveState
  const state = initState()
  if (save.device) state.control.device = save.device
  if (save.dmx) state.dmx = save.dmx
  if (save.light) state.control.light = save.light
  if (save.visual) state.control.visual = cloneDeep(save.visual)
  includeMissingVjLookScenes(state.control.visual)
  return fixState(state)
}

