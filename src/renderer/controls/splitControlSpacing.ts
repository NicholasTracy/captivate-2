/**
 * Floating remove (X) hangs outside the control box.
 * Sibling margin must clear that overhang plus a gap before the next block.
 *
 * Keep in sync with ParamXButton / ParamSlider CornerRemoveButton /
 * XyParamsPad & ZParamsPad ParamToolbar `right` offsets.
 */
export const SPLIT_CONTROL_X_OUTSET = '0.42rem'

/** Breathing room after the X before the next unrelated control. */
export const SPLIT_CONTROL_PEER_GAP = '0.28rem'

/** Default margin-right between split controls that hang a floating X. */
export const SPLIT_CONTROL_MARGIN_RIGHT = `calc(${SPLIT_CONTROL_X_OUTSET} + ${SPLIT_CONTROL_PEER_GAP})`

/**
 * Gap between controls with no floating X (HSB pad, aux color cluster, etc.).
 */
export const SPLIT_CONTROL_SOFT_MARGIN_RIGHT = '0.28rem'

/**
 * Tighter gap for clustered sibling sliders that still hang an X
 * (e.g. strobe → mask column).
 */
export const SPLIT_CONTROL_CLUSTER_GAP = '0.06rem'
export const SPLIT_CONTROL_CLUSTER_MARGIN_RIGHT = `calc(${SPLIT_CONTROL_X_OUTSET} + ${SPLIT_CONTROL_CLUSTER_GAP})`

/**
 * Parent module → attached child (Feather beside XY/Z, White/WW/Amber/UV
 * pack, Color Organ panel → organ level). No floating X between them.
 */
export const SPLIT_CONTROL_NESTED_MARGIN_RIGHT = '0.14rem'

/** Flex gap inside a pad / color-wheel row (plot + nested sliders). */
export const SPLIT_CONTROL_NESTED_GAP = '0.2rem'