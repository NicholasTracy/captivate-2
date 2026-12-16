/**
 * Floating remove (X) hangs outside the control box.
 * Sibling margin must clear that overhang plus a gap before the next block.
 *
 * Keep in sync with ParamXButton / ParamSlider CornerRemoveButton /
 * XyParamsPad & ZParamsPad ParamToolbar `right` offsets.
 */
export const SPLIT_CONTROL_X_OUTSET = 'calc(0.72rem + 10px)'

/** Breathing room after the X before the next control's content. */
export const SPLIT_CONTROL_PEER_GAP = '0.45rem'

/** Default margin-right between split controls (includes X in the footprint). */
export const SPLIT_CONTROL_MARGIN_RIGHT = `calc(0.72rem + 10px + 0.45rem)`

/**
 * Tighter gap for clustered sibling sliders (e.g. White / Amber / UV) —
 * still clears the floating X.
 */
export const SPLIT_CONTROL_CLUSTER_MARGIN_RIGHT = `calc(0.72rem + 10px + 0.2rem)`
