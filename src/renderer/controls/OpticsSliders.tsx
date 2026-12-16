import { useEffect, useMemo } from 'react'
import { useDispatch } from 'react-redux'
import {
  useActiveLightScene,
  useBaseParams,
  useDmxSelector,
} from '../redux/store'
import { setBaseParams } from '../redux/controlSlice'
import {
  isMoverFixtureType,
  type NamedSplitLeafChannelType,
} from '../../shared/dmxFixtures'
import { dmxFixtureMatchesSceneGroups } from '../../shared/sceneGroups'
import {
  listSplitOpticsFixtureTypes,
  opticsControlLabel,
  opticsParamKey,
  OPTICS_LEAF_BY_KIND,
  type OpticsParamKind,
  type SplitOpticsFixtureType,
} from '../../shared/opticsParams'
import GoboControl from './GoboControl'
import PrismControl from './PrismControl'
import FocusControl from './FocusControl'
import RangeMotionControl from './RangeMotionControl'

interface Props {
  splitIndex: number
}

type OpticsInstance = {
  kind: OpticsParamKind
  fixtureTypeId: string | undefined
  paramKey: string
  label: string
  typeName?: string
}

function buildInstancesForKind(
  kind: OpticsParamKind,
  types: SplitOpticsFixtureType[],
  baseParams: { [key: string]: number | undefined },
  fixtureTypesByID: Parameters<typeof opticsControlLabel>[1],
  allTypeIds: string[]
): OpticsInstance[] {
  if (types.length === 0) return []

  const legacyDefined = baseParams[kind] !== undefined
  const scopedDefined = types.filter(
    (type) => baseParams[opticsParamKey(kind, type.id)] !== undefined
  )

  if (types.length === 1) {
    const only = types[0]!
    const scopedKey = opticsParamKey(kind, only.id)
    if (baseParams[scopedKey] !== undefined) {
      return [
        {
          kind,
          fixtureTypeId: only.id,
          paramKey: scopedKey,
          label: opticsControlLabel(
            kind,
            fixtureTypesByID,
            [only.id],
            only.id,
            only.name
          ),
          typeName: only.name,
        },
      ]
    }
    if (!legacyDefined) return []
    return [
      {
        kind,
        fixtureTypeId: only.id,
        paramKey: kind,
        label: opticsControlLabel(
          kind,
          fixtureTypesByID,
          [only.id],
          only.id,
          undefined
        ),
        typeName: only.name,
      },
    ]
  }

  // Multiple fixture types: one slider per type that has a param (scoped or via legacy).
  if (!legacyDefined && scopedDefined.length === 0) return []

  const typesToShow =
    scopedDefined.length > 0
      ? scopedDefined
      : types /* legacy present → show all; migrate seeds scoped keys */

  return typesToShow.map((type) => ({
    kind,
    fixtureTypeId: type.id,
    paramKey: opticsParamKey(kind, type.id),
    label: opticsControlLabel(
      kind,
      fixtureTypesByID,
      allTypeIds,
      type.id,
      type.name
    ),
    typeName: type.name,
  }))
}

export default function OpticsSliders({ splitIndex }: Props) {
  const dispatch = useDispatch()
  const baseParams = useBaseParams(splitIndex)
  const splitGroups = useActiveLightScene(
    (scene) => scene.splitScenes[splitIndex]?.groups ?? {}
  )
  const dmx = useDmxSelector((state) => state)

  const typesByLeaf = useMemo(() => {
    const match = (args: {
      fixtureGroups: string[]
      fixtureTypeName: string | undefined
      isMover: boolean
    }) =>
      dmxFixtureMatchesSceneGroups(splitGroups, {
        fixtureGroups: args.fixtureGroups,
        fixtureTypeName: args.fixtureTypeName,
        isMover: args.isMover,
      })

    const forLeaf = (leaf: NamedSplitLeafChannelType) =>
      listSplitOpticsFixtureTypes(
        dmx,
        splitGroups,
        leaf,
        match,
        isMoverFixtureType
      )

    return {
      goboMap: forLeaf('goboMap'),
      prismMap: forLeaf('prismMap'),
      focus: forLeaf('focus'),
      rangeRotate: forLeaf('rangeRotate'),
      rangeShake: forLeaf('rangeShake'),
      rangeMove: forLeaf('rangeMove'),
    }
  }, [dmx, splitGroups])

  // When a legacy optics param is set and multiple types share the split,
  // seed per-type keys so each type gets its own slider value.
  useEffect(() => {
    const patch: { [key: string]: number } = {}
    ;(
      [
        'gobo',
        'prism',
        'focus',
        'rangeRotate',
        'rangeShake',
        'rangeMove',
      ] as const
    ).forEach((kind) => {
      const legacy = baseParams[kind]
      if (typeof legacy !== 'number' || !Number.isFinite(legacy)) return
      const leaf = OPTICS_LEAF_BY_KIND[kind]
      const types = typesByLeaf[leaf]
      if (types.length <= 1) return
      for (const type of types) {
        const key = opticsParamKey(kind, type.id)
        if (baseParams[key] === undefined) {
          patch[key] = legacy
        }
      }
    })
    if (Object.keys(patch).length === 0) return
    dispatch(setBaseParams({ splitIndex, params: patch }))
  }, [baseParams, dispatch, splitIndex, typesByLeaf])

  const instances = useMemo(() => {
    const allTypeIds = dmx.fixtureTypes
    return {
      gobo: buildInstancesForKind(
        'gobo',
        typesByLeaf.goboMap,
        baseParams,
        dmx.fixtureTypesByID,
        allTypeIds
      ),
      prism: buildInstancesForKind(
        'prism',
        typesByLeaf.prismMap,
        baseParams,
        dmx.fixtureTypesByID,
        allTypeIds
      ),
      focus: buildInstancesForKind(
        'focus',
        typesByLeaf.focus,
        baseParams,
        dmx.fixtureTypesByID,
        allTypeIds
      ),
      rangeRotate: buildInstancesForKind(
        'rangeRotate',
        typesByLeaf.rangeRotate,
        baseParams,
        dmx.fixtureTypesByID,
        allTypeIds
      ),
      rangeShake: buildInstancesForKind(
        'rangeShake',
        typesByLeaf.rangeShake,
        baseParams,
        dmx.fixtureTypesByID,
        allTypeIds
      ),
      rangeMove: buildInstancesForKind(
        'rangeMove',
        typesByLeaf.rangeMove,
        baseParams,
        dmx.fixtureTypesByID,
        allTypeIds
      ),
    }
  }, [baseParams, dmx.fixtureTypes, dmx.fixtureTypesByID, typesByLeaf])

  return (
    <>
      {instances.gobo.map((instance) => (
        <GoboControl
          key={instance.paramKey}
          splitIndex={splitIndex}
          fixtureTypeId={instance.fixtureTypeId}
          paramKey={instance.paramKey}
          controlLabel={instance.label}
        />
      ))}
      {instances.focus.map((instance) => (
        <FocusControl
          key={instance.paramKey}
          splitIndex={splitIndex}
          fixtureTypeId={instance.fixtureTypeId}
          paramKey={instance.paramKey}
          controlLabel={instance.label}
        />
      ))}
      {instances.prism.map((instance) => (
        <PrismControl
          key={instance.paramKey}
          splitIndex={splitIndex}
          fixtureTypeId={instance.fixtureTypeId}
          paramKey={instance.paramKey}
          controlLabel={instance.label}
        />
      ))}
      {instances.rangeRotate.map((instance) => (
        <RangeMotionControl
          key={instance.paramKey}
          splitIndex={splitIndex}
          motionType="rangeRotate"
          fixtureTypeId={instance.fixtureTypeId}
          paramKey={instance.paramKey}
          controlLabel={instance.label}
        />
      ))}
      {instances.rangeShake.map((instance) => (
        <RangeMotionControl
          key={instance.paramKey}
          splitIndex={splitIndex}
          motionType="rangeShake"
          fixtureTypeId={instance.fixtureTypeId}
          paramKey={instance.paramKey}
          controlLabel={instance.label}
        />
      ))}
      {instances.rangeMove.map((instance) => (
        <RangeMotionControl
          key={instance.paramKey}
          splitIndex={splitIndex}
          motionType="rangeMove"
          fixtureTypeId={instance.fixtureTypeId}
          paramKey={instance.paramKey}
          controlLabel={instance.label}
        />
      ))}
    </>
  )
}
