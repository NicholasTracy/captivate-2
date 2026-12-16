/**
 * Pre-baked professional look library for Auto Generate.
 * One job per look; seed only jitters palette inside the family.
 */

export type ProfessionalLookId =
  | 'cool_wash'
  | 'warm_wash'
  | 'soft_dim'
  | 'ballad_wash'
  | 'ambient_glow'
  | 'color_drift'
  | 'position_drift'
  | 'beat_pulse'
  | 'offbeat_pulse'
  | 'half_time'
  | 'kick_accent'
  | 'snare_accent'
  | 'hat_shimmer'
  | 'vocal_wash'
  | 'energy_swell'
  | 'build_ramp'
  | 'travel_bar_x'
  | 'pos_sweep'
  | 'bass_drop'
  | 'expand_iris'
  | 'call_response'
  | 'wigwag'
  | 'zone_wash'
  | 'travel_bar_y'
  | 'dual_pulse'
  | 'strobe_gate'
  | 'peak_drive'
  | 'open_peak'

export type ProfessionalLookTag =
  | 'wash'
  | 'ballad'
  | 'groove'
  | 'audio'
  | 'motion'
  | 'spatial'
  | 'strobe'
  | 'peak'

export type ProfessionalLookNeeds = {
  beat?: boolean
  audio?: boolean
  spatial?: boolean
  strobe?: boolean
}

export type ProfessionalLookDef = {
  id: ProfessionalLookId
  name: string
  /** Auto Scene energy match (0–1). */
  epicness: number
  tags: ProfessionalLookTag[]
  /** Soft requirements — realizer substitutes when missing. */
  needs?: ProfessionalLookNeeds
  /**
   * When true, look may use fixture strobe. Never used for random flash soup.
   */
  allowsStrobe?: boolean
}

/**
 * Calm → peak cue list. Mirrors how an LD builds a show file:
 * open washes → groove → build → motion → spatial → intentional peaks.
 */
export const PROFESSIONAL_CORE_LOOKS: readonly ProfessionalLookDef[] = [
  {
    id: 'cool_wash',
    name: 'Cool Stage Wash',
    epicness: 0.04,
    tags: ['wash'],
  },
  {
    id: 'warm_wash',
    name: 'Warm Stage Wash',
    epicness: 0.07,
    tags: ['wash'],
  },
  {
    id: 'soft_dim',
    name: 'Soft Dim Wash',
    epicness: 0.1,
    tags: ['wash'],
  },
  {
    id: 'ballad_wash',
    name: 'Ballad Wash',
    epicness: 0.14,
    tags: ['wash', 'ballad'],
  },
  {
    id: 'ambient_glow',
    name: 'Ambient Glow',
    epicness: 0.18,
    tags: ['wash'],
  },
  {
    id: 'color_drift',
    name: 'Soft Color Drift',
    epicness: 0.22,
    tags: ['wash'],
  },
  {
    id: 'position_drift',
    name: 'Soft Position Drift',
    epicness: 0.26,
    tags: ['motion'],
    needs: { spatial: true },
  },
  {
    id: 'beat_pulse',
    name: 'On-Beat Pulse',
    epicness: 0.3,
    tags: ['groove'],
    needs: { beat: true },
  },
  {
    id: 'offbeat_pulse',
    name: 'Offbeat Pulse',
    epicness: 0.34,
    tags: ['groove'],
    needs: { beat: true },
  },
  {
    id: 'half_time',
    name: 'Half-Time Gate',
    epicness: 0.38,
    tags: ['groove'],
    needs: { beat: true },
  },
  {
    id: 'kick_accent',
    name: 'Kick Accent',
    epicness: 0.42,
    tags: ['audio'],
    needs: { audio: true },
  },
  {
    id: 'snare_accent',
    name: 'Snare Accent',
    epicness: 0.46,
    tags: ['audio'],
    needs: { audio: true },
  },
  {
    id: 'hat_shimmer',
    name: 'Hi-Hat Shimmer',
    epicness: 0.5,
    tags: ['audio'],
    needs: { audio: true },
  },
  {
    id: 'vocal_wash',
    name: 'Vocal Wash',
    epicness: 0.54,
    tags: ['audio'],
    needs: { audio: true },
  },
  {
    id: 'energy_swell',
    name: 'Energy Swell',
    epicness: 0.58,
    tags: ['audio'],
    needs: { audio: true },
  },
  {
    id: 'build_ramp',
    name: 'Build Ramp',
    epicness: 0.62,
    tags: ['groove'],
  },
  {
    id: 'travel_bar_x',
    name: 'Traveling Bar L→R',
    epicness: 0.66,
    tags: ['motion'],
    needs: { spatial: true },
  },
  {
    id: 'pos_sweep',
    name: 'Position Sweep L→R',
    epicness: 0.7,
    tags: ['motion'],
    needs: { spatial: true },
  },
  {
    id: 'bass_drop',
    name: 'Bass Drop',
    epicness: 0.74,
    tags: ['audio'],
    needs: { audio: true },
  },
  {
    id: 'expand_iris',
    name: 'Expanding Iris',
    epicness: 0.77,
    tags: ['motion'],
    needs: { spatial: true },
  },
  {
    id: 'call_response',
    name: 'Call & Response',
    epicness: 0.8,
    tags: ['spatial', 'groove'],
    needs: { spatial: true, beat: true },
  },
  {
    id: 'wigwag',
    name: 'Wig-Wag Halves',
    epicness: 0.83,
    tags: ['spatial'],
    needs: { spatial: true },
  },
  {
    id: 'zone_wash',
    name: 'Zone Wash',
    epicness: 0.86,
    tags: ['spatial'],
    needs: { spatial: true },
  },
  {
    id: 'travel_bar_y',
    name: 'Traveling Bar T→B',
    epicness: 0.88,
    tags: ['motion'],
    needs: { spatial: true },
  },
  {
    id: 'dual_pulse',
    name: 'Dual Side Pulse',
    epicness: 0.9,
    tags: ['spatial', 'groove'],
    needs: { spatial: true, beat: true },
  },
  {
    id: 'strobe_gate',
    name: 'Strobe Gate',
    epicness: 0.93,
    tags: ['strobe', 'peak'],
    needs: { strobe: true, beat: true },
    allowsStrobe: true,
  },
  {
    id: 'peak_drive',
    name: 'Peak Drive',
    epicness: 0.96,
    tags: ['peak'],
    needs: { beat: true },
  },
  {
    id: 'open_peak',
    name: 'Open Peak',
    epicness: 1,
    tags: ['peak'],
  },
] as const

export const PROFESSIONAL_CORE_LOOK_COUNT = PROFESSIONAL_CORE_LOOKS.length
