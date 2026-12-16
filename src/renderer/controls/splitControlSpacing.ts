/**
 * Floating remove (X) sits in a reserved right slot on the control —
 * not over the track/plot, and not into the next block.
 *
 * Keep in sync with ParamXButton / ParamSlider CornerRemoveButton /
 * XyParamsPad & ZParamsPad ParamToolbar positioning.
 */

/** Horizontal room reserved for the X (button ≈0.95rem + air from content). */
export const SPLIT_CONTROL_X_SLOT = '1.15rem'

/** Inset of the X from the control's outer right edge. */
export const SPLIT_CONTROL_X_INSET = '0.1rem'

/** Lift of the X above the control top. */
export const SPLIT_CONTROL_X_TOP = '-0.42rem'

/** Gap between split controls after the X slot. */
export const SPLIT_CONTROL_PEER_GAP = '0.28rem'

/** Default margin-right between controls that hang a floating X. */
export const SPLIT_CONTROL_MARGIN_RIGHT = SPLIT_CONTROL_PEER_GAP

/**
 * Gap between controls with no floating X (HSB pad, aux color cluster, etc.).
 */
export const SPLIT_CONTROL_SOFT_MARGIN_RIGHT = '0.28rem'

/**
 * Tighter gap for clustered siblings when the left control still has an X
 * (e.g. strobe slider → mask column). X lives in padding, so only a small gap.
 */
export const SPLIT_CONTROL_CLUSTER_MARGIN_RIGHT = '0.18rem'

/**
 * Parent module → attached child (Feather beside XY/Z, Color Organ panel →
 * organ level). No floating X between them.
 */
export const SPLIT_CONTROL_NESTED_MARGIN_RIGHT = '0.14rem'

/** Flex gap inside a pad / color-wheel / aux row. */
export const SPLIT_CONTROL_NESTED_GAP = '0.2rem'
