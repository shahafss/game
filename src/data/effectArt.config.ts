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

// Arrow and hit splash start values (feature 019, data-model "Tuning values"), tuned by eye at the
// check with the user.

// On-screen length of the arrow frame's source width, game px. Every arrow, crit or not, is drawn
// at this size (user decision Q1).
export const ARROW_LENGTH_PX = 36

// On-screen size of a splash frame's source square, game px (halved from 80 after the user's play test).
export const SPARK_SIZE_PX = 40

// Playback speed of the splash (8 frames at 30 fps = about 267 ms).
export const SPARK_FPS = 30

// Frames in the splash (`blood/0` ... `blood/7` in the effects atlas).
export const SPARK_FRAME_COUNT = 8

// The burst point inside the splash frame (sprite origin, 0-1).
export const SPARK_ORIGIN_X = 0.5
export const SPARK_ORIGIN_Y = 0.52

// Direction the splash sprays in the source image, radians (about up-left).
export const SPARK_SPRAY_ANGLE_RAD = -2.57

// Fixed pool size, created once with the scene (Principle V).
export const SPARK_POOL_SIZE = 32

// Above the enemies (6) and the arrows (8), below the hero (10).
export const SPARK_DEPTH = 9

// Fire slash start values (feature 023, data-model "Tuning values", research R1/R3/R4/R5), tuned
// by eye at the check with the user.

// Playback speed of the slash (12 frames at 40 fps = 300 ms).
export const SLASH_FPS = 40

// Frames in the slash (`slash/0` ... `slash/11` in the effects atlas).
export const SLASH_FRAME_COUNT = 12

// The wedge apex (the hero) inside the slash frame (sprite origin, 0-1).
export const SLASH_ORIGIN_X = 0.6625
export const SLASH_ORIGIN_Y = 0.558

// Direction from the apex to the middle of the art's body in the source image, radians, y down
// (left and 13 degrees up).
export const SLASH_FORWARD_ANGLE_RAD = 3.37

// Distance from the apex to the art's outer reach (90 % of its mass), as a share of the frame
// width. It is drawn at the attack's range.
export const SLASH_REACH_FRACTION = 0.4525

// Angle the art's body spans from the apex, degrees. It is drawn at the attack's arc.
export const SLASH_ART_ARC_DEG = 90

// Fixed pool size, created once with the scene (Principle V).
export const SLASH_POOL_SIZE = 4

// Above the enemies (6) and the hero (10), below the damage numbers (22).
export const SLASH_DEPTH = 12

// Feature 027 frame counts: the Void Blink blast and the Titan's Cleave crack and spikes in the
// effects atlas (`voidBlast/0-9`, `groundHit/0-7`, `earthSpike/0-11`).
export const VOID_BLAST_FRAME_COUNT = 10
export const GROUND_HIT_FRAME_COUNT = 8
export const EARTH_SPIKE_FRAME_COUNT = 12

// The blink landing shield (`manaShield/0-11`, play-test round 2).
export const MANA_SHIELD_FRAME_COUNT = 12
