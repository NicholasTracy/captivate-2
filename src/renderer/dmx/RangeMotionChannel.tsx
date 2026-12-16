import NumberField from 'renderer/base/NumberField'
import Checkbox from 'renderer/base/LabelledCheckbox'
import {
  ChannelRangeMotion,
  DMX_MAX_VALUE,
  DMX_MIN_VALUE,
} from '../../shared/dmxFixtures'

interface Props {
  ch: ChannelRangeMotion
  onChange: (newChannel: ChannelRangeMotion) => void
  /** Absolute parent-range band when nested in a split. */
  valueBand?: { min: number; max: number }
  onPreviewDmxValue?: (dmxValue: number) => void
  /** When true, min/max come from the parent range and are not edited here. */
  hideMinMax?: boolean
}

export default function RangeMotionChannel({
  ch,
  onChange,
  valueBand,
  onPreviewDmxValue,
  hideMinMax = false,
}: Props) {
  const bandMin = valueBand?.min ?? DMX_MIN_VALUE
  const bandMax = valueBand?.max ?? DMX_MAX_VALUE
  const bipolar = ch.stop !== null && ch.stop !== undefined

  return (
    <>
      {!hideMinMax && (
        <>
          <NumberField
            val={ch.min}
            label="Min"
            min={DMX_MIN_VALUE}
            max={DMX_MAX_VALUE}
            onFocus={() => onPreviewDmxValue?.(ch.min)}
            onChange={(min) => onChange({ ...ch, min })}
          />
          <NumberField
            val={ch.max}
            label="Max"
            min={DMX_MIN_VALUE}
            max={DMX_MAX_VALUE}
            onFocus={() => onPreviewDmxValue?.(ch.max)}
            onChange={(max) => onChange({ ...ch, max })}
          />
        </>
      )}
      <NumberField
        val={ch.default}
        label="Default"
        min={bandMin}
        max={bandMax}
        onFocus={() => onPreviewDmxValue?.(ch.default)}
        onChange={(value) => onChange({ ...ch, default: value })}
      />
      <Checkbox
        label="Bipolar (direction + speed)"
        checked={bipolar}
        onChange={(checked) => {
          if (checked) {
            const stop = Math.round((ch.min + ch.max) / 2)
            onChange({
              ...ch,
              stop,
              default: stop,
            })
            onPreviewDmxValue?.(stop)
          } else {
            onChange({
              ...ch,
              stop: null,
              default: ch.min,
            })
            onPreviewDmxValue?.(ch.min)
          }
        }}
      />
      {bipolar && (
        <NumberField
          val={ch.stop ?? Math.round((ch.min + ch.max) / 2)}
          label="Stop"
          min={bandMin}
          max={bandMax}
          onFocus={() =>
            onPreviewDmxValue?.(ch.stop ?? Math.round((ch.min + ch.max) / 2))
          }
          onChange={(stop) => onChange({ ...ch, stop })}
        />
      )}
    </>
  )
}
