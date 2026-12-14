/**
 * Regression checks for loading projects that omit one-shots, and for
 * normalizing a frozen one-shot bank.
 * Run: npx ts-node --transpile-only scripts/one-shots-load-selftest.ts
 */
import fs from 'fs'
import Module from 'module'
import path from 'path'
import type { OneShotsState } from '../src/shared/oneShots'
import type { SaveConfig, SaveInfo, SaveState } from '../src/shared/save'

/** Webpack resolves `src` aliases and extensionless three imports; ts-node does not. */
function installRendererResolveHooks() {
  const srcRoot = path.join(__dirname, '..', 'src')
  const resolver = Module as unknown as {
    _resolveFilename: (
      request: string,
      parent: unknown,
      isMain: boolean,
      options: unknown
    ) => string
  }
  const original = resolver._resolveFilename
  resolver._resolveFilename = function (request, parent, isMain, options) {
    let next = request
    if (
      typeof request === 'string' &&
      !request.startsWith('.') &&
      !path.isAbsolute(request)
    ) {
      const first = request.split('/')[0]
      if (fs.existsSync(path.join(srcRoot, first))) {
        next = path.join(srcRoot, request)
      }
    }
    try {
      return original.call(this, next, parent, isMain, options)
    } catch (err) {
      if (typeof next === 'string' && !next.endsWith('.js') && !next.endsWith('.json')) {
        try {
          return original.call(this, `${next}.js`, parent, isMain, options)
        } catch {
          // Keep the original resolution error.
        }
      }
      throw err
    }
  }
}

installRendererResolveHooks()

type OneShotsModule = typeof import('../src/shared/oneShots')
type SaveModule = typeof import('../src/shared/save')
type StoreModule = typeof import('../src/renderer/redux/store')
type ControlModule = typeof import('../src/renderer/redux/controlSlice')

let initOneShot: OneShotsModule['initOneShot']
let initOneShotsState: OneShotsModule['initOneShotsState']
let normalizeOneShots: OneShotsModule['normalizeOneShots']
let getSaveConfig: SaveModule['getSaveConfig']
let parseVersionedProjectSave: SaveModule['parseVersionedProjectSave']
let applySave: StoreModule['applySave']
let mergeProjectSave: StoreModule['mergeProjectSave']
let store: StoreModule['store']
let addOneShot: ControlModule['addOneShot']
let setOneShotName: ControlModule['setOneShotName']
let triggerOneShot: ControlModule['triggerOneShot']

async function loadModules() {
  const oneShots = await import('../src/shared/oneShots')
  const save = await import('../src/shared/save')
  const storeModule = await import('../src/renderer/redux/store')
  const control = await import('../src/renderer/redux/controlSlice')
  initOneShot = oneShots.initOneShot
  initOneShotsState = oneShots.initOneShotsState
  normalizeOneShots = oneShots.normalizeOneShots
  getSaveConfig = save.getSaveConfig
  parseVersionedProjectSave = save.parseVersionedProjectSave
  applySave = storeModule.applySave
  mergeProjectSave = storeModule.mergeProjectSave
  store = storeModule.store
  addOneShot = control.addOneShot
  setOneShotName = control.setOneShotName
  triggerOneShot = control.triggerOneShot
}

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(message)
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value as object)) {
      deepFreeze(child)
    }
  }
  return value
}

function sampleBank(): OneShotsState {
  const shot = initOneShot()
  shot.name = '  '
  shot.beats = 100
  shot.epicness = 0.4
  shot.autoEnabled = true
  return {
    ids: ['keep', 'missing', 12 as unknown as string],
    byId: {
      keep: shot,
      orphan: initOneShot(),
    },
    editingId: 'missing',
    playing: [{ id: 'keep', startBeat: 2 }],
  }
}

function omittedConfig(state: SaveState): SaveConfig {
  return getSaveConfig(state)
}

function testNormalizeDoesNotMutateFrozenInput() {
  const bank = sampleBank()
  const before = JSON.stringify(bank)
  deepFreeze(bank)
  const normalized = normalizeOneShots(bank)
  assert(JSON.stringify(bank) === before, 'frozen bank stays unchanged')
  assert(normalized !== bank, 'normalize returns a copy')
  assert(normalized.ids.join(',') === 'keep', 'drops ids that are missing or not strings')
  assert(normalized.editingId === 'keep', 'replaces an editing id that is not in the bank')
  assert(normalized.playing.length === 0, 'clears in-progress plays')
  assert(normalized.byId.keep.name === 'One-shot', 'fills a blank one-shot name')
  assert(normalized.byId.keep.beats === 64, 'clamps beats')
  assert(normalized.byId.keep.epicness === 0, 'clears epicness')
  assert(normalized.byId.keep.autoEnabled === false, 'clears autoEnabled')
  assert(normalized.byId.orphan !== undefined, 'keeps shots that are not listed in ids')

  const empty = normalizeOneShots(undefined)
  assert(empty.ids.length === 0 && empty.editingId === null, 'missing bank becomes empty')

  const mutable = sampleBank()
  const fromMutable = normalizeOneShots(mutable)
  assert(fromMutable.ids.join(',') === 'keep', 'mutable saves still normalize the same way')
  assert(mutable.ids.length === 3, 'mutable input is left unchanged')
  assert(mutable.playing.length === 1, 'mutable input keeps its plays')
}

function seedCurrentBank(): string {
  store.dispatch(addOneShot())
  const id = store.getState().control.present.oneShots.ids[0]
  assert(typeof id === 'string' && id.length > 0, 'seeded a current one-shot')
  store.dispatch(setOneShotName({ id, name: 'Current bank' }))
  store.dispatch(triggerOneShot({ id, startBeat: 1 }))
  const current = store.getState().control.present.oneShots
  assert(Object.isFrozen(current), 'redux one-shots are frozen')
  assert(current.playing.length === 1, 'seeded play is active')
  return id
}

function testOmittedOneShotsReuseCurrentBank(currentId: string) {
  const fixturePath = path.join(
    process.cwd(),
    'tools/screenshots/fixtures/demo.cap'
  )
  const parsed = parseVersionedProjectSave(
    JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
  )
  assert(parsed.compatible && parsed.save !== null, 'demo.cap parses')
  const save = parsed.save as SaveState
  assert(save.oneShots === undefined, 'demo.cap omits oneShots')
  const config = omittedConfig(save)
  assert(config.oneShots === false, 'omitted section is not selected')

  const before = JSON.stringify(store.getState().control.present.oneShots)
  const merged = mergeProjectSave(store.getState(), { state: save, config })
  assert(
    JSON.stringify(store.getState().control.present.oneShots) === before,
    'load does not mutate the current frozen bank'
  )
  assert(
    merged.control.oneShots.ids.join(',') === currentId,
    'omitted one-shots keep the current bank'
  )
  assert(
    merged.control.oneShots.byId[currentId]?.name === 'Current bank',
    'kept one-shot keeps its name'
  )
  assert(
    merged.control.oneShots.playing.length === 0,
    'kept bank clears plays on load'
  )
  assert(
    merged.control.oneShots.editingId === currentId,
    'kept bank keeps a valid editing id'
  )

  store.dispatch(applySave({ state: save, config }))
  const loaded = store.getState().control.present.oneShots
  assert(loaded.ids.join(',') === currentId, 'applySave keeps the current bank')
  assert(loaded.byId[currentId]?.name === 'Current bank', 'applySave keeps the name')
  assert(loaded.playing.length === 0, 'applySave clears plays')
}

function testSelectiveLoadLeavesOneShotsUnchecked(currentId: string) {
  const incoming = initOneShot()
  incoming.name = 'From file'
  const fileBank: OneShotsState = {
    ids: ['file-shot'],
    byId: { 'file-shot': incoming },
    editingId: 'file-shot',
    playing: [{ id: 'file-shot', startBeat: 0 }],
  }
  const state: SaveState = { oneShots: fileBank }
  const config = { ...getSaveConfig(state), oneShots: false }
  const merged = mergeProjectSave(store.getState(), { state, config })
  assert(
    merged.control.oneShots.ids.join(',') === currentId,
    'unchecked one-shots keep the current bank'
  )
  assert(
    merged.control.oneShots.byId['file-shot'] === undefined,
    'unchecked one-shots ignore the file bank'
  )
}

function testIncludedOneShotsReplaceCurrentBank() {
  const incoming = initOneShot()
  incoming.name = ''
  incoming.beats = 0
  const fileBank: OneShotsState = {
    ids: ['file-shot', 'ghost'],
    byId: { 'file-shot': incoming },
    editingId: 'ghost',
    playing: [{ id: 'file-shot', startBeat: 4 }],
  }
  const state: SaveState = { oneShots: fileBank }
  const config = getSaveConfig(state)
  assert(config.oneShots === true, 'included section is selected')
  const info: SaveInfo = { state, config }
  const merged = mergeProjectSave(store.getState(), info)
  assert(
    merged.control.oneShots.ids.join(',') === 'file-shot',
    'included one-shots replace the current bank'
  )
  assert(
    merged.control.oneShots.byId['file-shot']?.name === 'One-shot',
    'included one-shots are normalized'
  )
  assert(
    merged.control.oneShots.byId['file-shot']?.beats === 0.25,
    'included one-shots clamp beats'
  )
  assert(
    merged.control.oneShots.editingId === 'file-shot',
    'included one-shots repair editing id'
  )
  assert(
    merged.control.oneShots.playing.length === 0,
    'included one-shots clear plays'
  )
  assert(
    fileBank.ids.join(',') === 'file-shot,ghost',
    'included save object is not mutated'
  )

  store.dispatch(applySave(info))
  const loaded = store.getState().control.present.oneShots
  assert(loaded.ids.join(',') === 'file-shot', 'applySave loads included one-shots')
  assert(loaded.byId['file-shot']?.name === 'One-shot', 'applySave normalizes included shots')
}

function testEmptyInitialBank() {
  const fresh = normalizeOneShots(initOneShotsState())
  assert(fresh.ids.length === 0 && fresh.playing.length === 0, 'empty bank stays empty')
}

async function main() {
  await loadModules()
  testEmptyInitialBank()
  testNormalizeDoesNotMutateFrozenInput()
  const currentId = seedCurrentBank()
  testOmittedOneShotsReuseCurrentBank(currentId)
  testSelectiveLoadLeavesOneShotsUnchecked(currentId)
  testIncludedOneShotsReplaceCurrentBank()
  // eslint-disable-next-line no-console
  console.log('one-shots-load-selftest: ok')
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
