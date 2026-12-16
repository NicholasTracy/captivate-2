/**
 * Impact / one-shot look library — single-use hits over the active scene.
 * Same LD discipline as professional scene gen; never sustained washes.
 */

export type ImpactLookId =
  | 'strobe_burst'
  | 'white_hit'
  | 'blackout_punch'
  | 'color_bang'
  | 'kick_flash'
  | 'iris_punch'
  | 'position_slam'
  | 'bar_sweep_hit'
  | 'chase_burst'
  | 'wigwag_hit'
  | 'mover_swoop'
  | 'mover_mirror_hit'
  | 'peak_strobe'
  | 'open_flash'

export type ImpactLookNeeds = {
  strobe?: boolean
  audio?: boolean
  spatial?: boolean
  movers?: boolean
}

export type ImpactLookDef = {
  id: ImpactLookId
  name: string
  /** How long the override plays when triggered. */
  beats: number
  needs?: ImpactLookNeeds
}

export const IMPACT_ONE_SHOT_LOOKS: readonly ImpactLookDef[] = [
  { id: 'strobe_burst', name: 'Strobe Burst', beats: 2, needs: { strobe: true } },
  { id: 'white_hit', name: 'White Hit', beats: 1 },
  { id: 'blackout_punch', name: 'Blackout Punch', beats: 1 },
  { id: 'color_bang', name: 'Color Bang', beats: 2 },
  { id: 'kick_flash', name: 'Kick Flash', beats: 2, needs: { audio: true } },
  { id: 'iris_punch', name: 'Iris Punch', beats: 4 },
  { id: 'position_slam', name: 'Position Slam', beats: 4 },
  { id: 'bar_sweep_hit', name: 'Bar Sweep Hit', beats: 4 },
  {
    id: 'chase_burst',
    name: 'Chase Burst',
    beats: 4,
    needs: { spatial: true },
  },
  {
    id: 'wigwag_hit',
    name: 'Wig-Wag Hit',
    beats: 4,
    needs: { spatial: true },
  },
  {
    id: 'mover_swoop',
    name: 'Mover Swoop',
    beats: 4,
    needs: { movers: true },
  },
  {
    id: 'mover_mirror_hit',
    name: 'Mover Mirror Hit',
    beats: 4,
    needs: { movers: true },
  },
  {
    id: 'peak_strobe',
    name: 'Peak Strobe',
    beats: 2,
    needs: { strobe: true },
  },
  { id: 'open_flash', name: 'Open Flash', beats: 1 },
] as const
