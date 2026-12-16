import styled from 'styled-components'
import Tooltip from '@mui/material/Tooltip'
import { useDispatch } from 'react-redux'
import { useBaseParams } from '../redux/store'
import { setBaseParams } from '../redux/controlSlice'
import ParamSlider from './ParamSlider'
import {
  SPLIT_CONTROL_CLUSTER_MARGIN_RIGHT,
  SPLIT_CONTROL_MARGIN_RIGHT,
} from './splitControlSpacing'

type StrobeMaskParam =
  | 'strobeRgb'
  | 'strobeWhite'
  | 'strobeWarmWhite'
  | 'strobeAmber'
  | 'strobeUv'

const strobeMaskButtons: {
  param: StrobeMaskParam
  label: string
  title: string
}[] = [
  {
    param: 'strobeRgb',
    label: 'RGB',
    title: 'Apply strobe to RGB color channels',
  },
  {
    param: 'strobeWhite',
    label: 'W',
    title: 'Apply strobe to White channels',
  },
  {
    param: 'strobeWarmWhite',
    label: 'WW',
    title: 'Apply strobe to Warm White channels',
  },
  {
    param: 'strobeAmber',
    label: 'A',
    title: 'Apply strobe to Amber channels',
  },
  {
    param: 'strobeUv',
    label: 'UV',
    title: 'Apply strobe to UV channels',
  },
]

export default function StrobeControl({ splitIndex }: { splitIndex: number }) {
  const dispatch = useDispatch()
  const baseParams = useBaseParams(splitIndex)

  if (baseParams.strobe === undefined) return null

  const setMask = (param: StrobeMaskParam, value: number) => {
    dispatch(
      setBaseParams({
        splitIndex,
        params: {
          [param]: value,
        },
      })
    )
  }

  return (
    <Root>
      <ParamSlider
        param={'strobe'}
        splitIndex={splitIndex}
        wrapperStyle={{ marginRight: SPLIT_CONTROL_CLUSTER_MARGIN_RIGHT }}
      />
      <MaskColumn>
        {strobeMaskButtons.map(({ param, label, title }) => {
          const enabled = (baseParams[param] ?? 1) > 0.5
          return (
            <Tooltip key={param} title={title}>
              <MaskButton
                type="button"
                enabled={enabled}
                onClick={() => setMask(param, enabled ? 0 : 1)}
              >
                {label}
              </MaskButton>
            </Tooltip>
          )
        })}
      </MaskColumn>
    </Root>
  )
}

const Root = styled.div`
  display: flex;
  align-items: flex-start;
  margin-right: ${SPLIT_CONTROL_MARGIN_RIGHT};
`

const MaskColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin-top: 0.6rem;
`

const MaskButton = styled.button<{ enabled: boolean }>`
  width: 2rem;
  height: 2rem;
  border-radius: 1rem;
  border: 1px solid
    ${(props) =>
      props.enabled ? props.theme.colors.accent : props.theme.colors.divider};
  background: ${(props) =>
    props.enabled
      ? props.theme.colors.accentMuted
      : props.theme.colors.bg.panel};
  color: ${(props) =>
    props.enabled
      ? props.theme.mode === 'light'
        ? props.theme.colors.accent
        : props.theme.colors.accent
      : props.theme.colors.text.secondary};
  cursor: pointer;
  font-size: 0.65rem;
  line-height: 1;
  padding: 0;
  box-shadow: ${(props) => props.theme.elevation.shadowSm};
`
