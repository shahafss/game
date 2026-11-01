// Effect art tuning values (feature 018, data-model "Tuning values"). Pure numbers: the start
// values are decided by eye at the check with the user (beam width, blending, halo cyan).

// On-screen width of a beam's source frame, game px. The column is stretched along the bolt only.
export const BEAM_WIDTH_PX = 24

// Playback speed of the lightning frames (6 frames at 30 fps = 200 ms).
export const BEAM_FPS = 30

// Frames in the lightning effect (`lightning/0` ... `lightning/5` in the effects atlas).
export const BEAM_FRAME_COUNT = 6

// Beams shorter than this are not drawn (the halo still is), game px.
export const BEAM_MIN_LENGTH_PX = 8

// Above the enemies (6) and the hero (10), below the damage numbers (22).
export const BEAM_DEPTH = 12

// Additive blending switch for the beam, tried by eye at the check with the user.
export const BEAM_BLEND_ADD = false

// Impact halo outer colour: cyan between the lightning frames' body and core (the old bolt was purple).
export const HALO_TINT = 0x6fd6ff

// Impact halo outer radius, game px (unchanged from the drawn bolt).
export const HALO_RADIUS_PX = 22

// White core radius as a share of the halo radius (unchanged).
export const HALO_CORE_RATIO = 0.45

// Alpha of the outer disc and of the white core (unchanged).
export const HALO_OUTER_ALPHA = 0.8
export const HALO_CORE_ALPHA = 1

// Fade time of the halo (unchanged).
export const HALO_DURATION_MS = 180

// Just under the beams.
export const HALO_DEPTH = 11

// Fixed pool sizes, created once with the scene (Principle V).
export const BEAM_POOL_SIZE = 16
export const HALO_POOL_SIZE = 16
