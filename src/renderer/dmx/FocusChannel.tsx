import NumberField from 'renderer/base/NumberField'
import { ChannelFocus, DMX_MAX_VALUE, DMX_MIN_VALUE } from '../../shared/dmxFixtures'

interface Props {
  ch: ChannelFocus
  onChange: (newChannel: ChannelFocus) => void
  /** Absolute parent-range band when nested in a split. */
  valueBand?: { min: number; max: number }
  onPreviewDmxValue?: (dmxValue: number) => void
  /** When true, min/max come from the parent range and are not edited here. */
  hideMinMax?: boolean
}

export default function FocusChannel({
  ch,
  onChange,
  valueBand,
  onPreviewDmxValue,
  hideMinMax = false,
}: Props) {
  const bandMin = valueBand?.min ?? DMX_MIN_VALUE
  const bandMax = valueBand?.max ?? DMX_MAX_VALUE

  const preview = (dmxValue: number) => {
    onPreviewDmxValue?.(Math.min(bandMax, Math.max(bandMin, Math.round(dmxValue))))
  }

  return (
    <>
      <NumberField
        val={ch.default}
        label="Default"
        min={bandMin}
        max={bandMax}
        onFocus={() => preview(ch.default)}
        onMouseDown={() => preview(ch.default)}
        onClick={() => preview(ch.default)}
        onChange={(value) => {
          onChange({ ...ch, default: value })
          preview(value)
        }}
      />
      {!hideMinMax && (
        <>
          <NumberField
            val={ch.min}
            label="Min"
            min={DMX_MIN_VALUE}
            max={DMX_MAX_VALUE}
            onFocus={() => preview(ch.min)}
            onMouseDown={() => preview(ch.min)}
            onClick={() => preview(ch.min)}
            onChange={(value) => {
              onChange({ ...ch, min: value })
              preview(value)
            }}
          />
          <NumberField
            val={ch.max}
            label="Max"
            min={DMX_MIN_VALUE}
            max={DMX_MAX_VALUE}
            onFocus={() => preview(ch.max)}
            onMouseDown={() => preview(ch.max)}
            onClick={() => preview(ch.max)}
            onChange={(value) => {
              onChange({ ...ch, max: value })
              preview(value)
            }}
          />
        </>
      )}
    </>
  )
}
