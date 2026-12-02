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
// Feature 040 (research R8): 32 each, so two overlapping Void Storm casts (12 beams and 12 halos
// each) fit.
export const BEAM_POOL_SIZE = 32
export const HALO_POOL_SIZE = 32

// The Phaser 4 fill tint mode, 1 = Phaser.TintModes.FILL (a number, so this file stays free of
// Phaser). Feature 040 Revision 1 (research "plan-review round 2"): renamed from EFFECT_TINT_MODE
// when the Void Storm beams and halos stopped using a tint; kept for the Hunter's Volley arrow fill.
export const TINT_MODE_FILL = 1

// Feature 040 Revision 1 (spec FR-012a, research R16 and "plan-review round 2"): the Void Storm
// "Dark void" look (preview B). Today's lightning frames are recoloured once, at the first Chain
// Lightning run, through a gradient map: a pixel's luminance (0-1) picks a colour on the ramp
// dark -> violet -> pale, so the art keeps its shading and bright core.

// Ramp stops: t = 0, t = VOID_RAMP_VIOLET_AT and t = 1, linear between.
export const VOID_RAMP_DARK = 0x1a0030
export const VOID_RAMP_VIOLET = 0x9b3dff
export const VOID_RAMP_PALE = 0xf3e0ff
export const VOID_RAMP_VIOLET_AT = 0.55

// The luminance window the ramp spans: darker pixels take the dark stop, brighter ones the pale.
export const VOID_RAMP_LUMINANCE_LOW = 0.3
export const VOID_RAMP_LUMINANCE_HIGH = 0.95

// The soft black-purple shadow under every void beam and halo.
export const VOID_SHADOW_COLOR = 0x14001f

// Size of the generated shadow disc texture, px; the shadows are scaled from it.
export const VOID_SHADOW_TEXTURE_SIZE = 64

// A beam's shadow is stretched along the beam: its length plus this, game px.
export const VOID_BEAM_SHADOW_EXTRA_LENGTH_PX = 20

// A beam's shadow width, game px.
export const VOID_BEAM_SHADOW_WIDTH_PX = 32

// A halo's shadow disc diameter, game px.
export const VOID_HALO_SHADOW_SIZE_PX = 60

// Base alphas, multiplied every frame by the beam's or the halo's own alpha (they fade together).
export const VOID_BEAM_SHADOW_ALPHA = 0.75
export const VOID_HALO_SHADOW_ALPHA = 0.7

// Over the enemies (6), under the hero (10), so the shadows never darken the Mage; under the halos
// and the beams.
export const VOID_SHADOW_DEPTH = 9

// Fixed shadow pools of the staff's lightning on a Chain Lightning run (a Void Storm cast shows 12
// beams and 12 halos; two overlapping casts fit). Any other instance builds none.
export const VOID_BEAM_SHADOW_POOL_SIZE = 32
export const VOID_HALO_SHADOW_POOL_SIZE = 32

// Feature 040 Revision 1 (spec FR-015a, research R17 and "plan-review round 2"): the Hunter's
// Volley "Gold comet + sparkles" look (preview C). The arrow is filled gold and drawn bigger (its
// hit size stays the plain one); a soft gold glow and a gold-to-orange light trail follow it, and
// it drops a sparkle along its trail every so often. Glow, trail and sparkle are textures drawn in
// the game (no new downloaded art). Normal blending: additive washes out on the bright meadow.

// The volley arrow's fill colour (TINT_MODE_FILL) and its drawn size relative to a plain arrow.
export const VOLLEY_ARROW_FILL = 0xffe27a
export const VOLLEY_ARROW_SCALE = 1.3

// The glow: a soft ellipse centred on the arrow, turned with it, drawn at this size, game px.
export const VOLLEY_GLOW_WIDTH_PX = 72
export const VOLLEY_GLOW_HEIGHT_PX = 28
export const VOLLEY_GLOW_COLOR = 0xffc23a
export const VOLLEY_GLOW_ALPHA = 0.56

// The trail behind the arrow at full length, game px: it grows to this over the first stretch of
// the flight. Width tapers from the head (at the arrow) to the tail.
export const VOLLEY_TRAIL_LENGTH_PX = 90
export const VOLLEY_TRAIL_HEAD_WIDTH_PX = 12
export const VOLLEY_TRAIL_TAIL_WIDTH_PX = 3

// Feature 040 Revision 3 (research R23): the trail follows a locked arrow's curved path. Each trail
// records the arrow's path, one point every VOLLEY_TRAIL_LENGTH_PX / VOLLEY_TRAIL_PATH_SAMPLES px
// flown (by distance, not per frame, so the trail is the same at any frame rate).
export const VOLLEY_TRAIL_PATH_SAMPLES = 8

// Trail colour from the head to the tail; its alpha goes from this at the head to 0 at the tail.
export const VOLLEY_TRAIL_HEAD_COLOR = 0xffd24a
export const VOLLEY_TRAIL_TAIL_COLOR = 0xff9a1a
export const VOLLEY_TRAIL_ALPHA = 0.77

// The sparkles: a small four-point star with a white centre, a random radius in this range, one
// per arrow every interval of game time, each fading out over the fade time where it was dropped.
export const VOLLEY_SPARKLE_MIN_RADIUS_PX = 3
export const VOLLEY_SPARKLE_MAX_RADIUS_PX = 6
export const VOLLEY_SPARKLE_COLOR = 0xfff0a0
export const VOLLEY_SPARKLE_INTERVAL_MS = 100
export const VOLLEY_SPARKLE_FADE_MS = 300

// Fixed pools, created once on a Multishot run (Principle V). One glow and one trail per followed
// arrow: a level-50 Archer with Haste has about 23 volley arrows in flight (32 leaves room for gear
// attack speed); about 3 live sparkles per arrow, so 32 arrows need 96 (128 leaves room).
export const VOLLEY_ARROW_POOL_SIZE = 32
export const VOLLEY_SPARKLE_POOL_SIZE = 128

// Glow and trail over the enemies (6) and under the arrows (8); sparkles just over the arrows, under
// the hit splash (9) and the hero (10).
export const VOLLEY_TRAIL_DEPTH = 7
export const VOLLEY_GLOW_DEPTH = 7
export const VOLLEY_SPARKLE_DEPTH = 8.5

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
// Feature 040 (research R10): 12 (was 4), so four overlapping Trinity Slash swings (3 slashes
// each) or several front-and-back swings fit.
export const SLASH_POOL_SIZE = 12

// Above the enemies (6) and the hero (10), below the damage numbers (22).
export const SLASH_DEPTH = 12

// Feature 040 Revision 2 (spec FR-019a, research R20): the Trinity Slash "Inferno + ember sparks"
// look (preview L). Today's slash frames are recoloured once, on the first Cleave run, through a
// gradient map as the Void Storm's: a pixel's luminance (0-1) picks a colour on the ramp dark
// red-black -> fiery red -> pale white-yellow, so the art keeps its shading and hot core. Each
// inferno slash adds gold ember sparks along its sweep and a soft dark-red shadow on the ground
// inside the ring; both are textures drawn in the game (no new downloaded art). Start values, tuned
// by eye at the play check (T030).

// Ramp stops: t = 0, t = INFERNO_RAMP_RED_AT and t = 1, linear between.
export const INFERNO_RAMP_DARK = 0x120000
export const INFERNO_RAMP_RED = 0xff3a0a
export const INFERNO_RAMP_PALE = 0xfff2c0
export const INFERNO_RAMP_RED_AT = 0.55

// The luminance window the ramp spans: darker pixels take the dark stop, brighter ones the pale.
export const INFERNO_RAMP_LUMINANCE_LOW = 0.25
export const INFERNO_RAMP_LUMINANCE_HIGH = 0.95

// The ember sparks: a gold four-point star with a white centre and a soft gold halo reaching this
// multiple of the star's radius, at this alpha in the middle (one texture). Each ember's star radius
// is random in the range, game px (visual only).
export const INFERNO_EMBER_COLOR = 0xffc23a
export const INFERNO_EMBER_MIN_RADIUS_PX = 5
export const INFERNO_EMBER_MAX_RADIUS_PX = 10
export const INFERNO_EMBER_HALO_SCALE = 1.3
export const INFERNO_EMBER_HALO_ALPHA = 0.55

// Embers per inferno slash, each at a random angle inside the slash's wedge and a random distance
// from the hero in this range, as shares of the slash's reach (visual only).
export const INFERNO_EMBERS_PER_SLASH = 12
export const INFERNO_EMBER_MIN_DISTANCE_SHARE = 0.55
export const INFERNO_EMBER_MAX_DISTANCE_SHARE = 1.05

// Ember i appears i / INFERNO_EMBERS_PER_SLASH of the stagger time after the slash shows (the first
// half of its 300 ms play) and fades from alpha 1 to 0 over the fade time, so the last one is gone
// (287.5 ms) before the slash ends.
export const INFERNO_EMBER_STAGGER_MS = 150
export const INFERNO_EMBER_FADE_MS = 150

// The ground shadow: one soft dark-red disc per inferno slash, centred on the hero, its alpha
// falling off squared to the rim. Its diameter is this multiple of the slash's reach (2 x 0.95, inside
// the ring of slashes); its alpha starts here and fades to 0 over the slash's play (three
// overlapping slashes darken the ground to about 0.45).
export const INFERNO_SHADOW_COLOR = 0x1a0000
export const INFERNO_SHADOW_DIAMETER_SCALE = 1.9
export const INFERNO_SHADOW_ALPHA = 0.18

// Size of the generated shadow disc texture, px; the shadows are scaled from it.
export const INFERNO_SHADOW_TEXTURE_SIZE = 128

// The ground layer of Titan's Cleave's shadow (CLEAVE_SHADOW_DEPTH): under the corpses (5.9), the
// enemies (6) and the blood splashes (9), so it darkens the ground, not the enemies. It ties with
// the chests and sits over the pickups (4), as Titan's Cleave's shadow does.
export const INFERNO_SHADOW_DEPTH = 5

// Over the slash (12), under the damage numbers (22).
export const INFERNO_EMBER_DEPTH = 12.5

// Fixed pools, created once on a Cleave run (Principle V): the embers and the shadow of every slash
// of the slash pool.
export const INFERNO_EMBER_POOL_SIZE = INFERNO_EMBERS_PER_SLASH * SLASH_POOL_SIZE
export const INFERNO_SHADOW_POOL_SIZE = SLASH_POOL_SIZE

// Feature 027 frame counts: the Void Blink blast and the Titan's Cleave crack and spikes in the
// effects atlas (`voidBlast/0-9`, `groundHit/0-7`, `earthSpike/0-11`).
export const VOID_BLAST_FRAME_COUNT = 10
export const GROUND_HIT_FRAME_COUNT = 8
export const EARTH_SPIKE_FRAME_COUNT = 12

// The blink landing shield (`manaShield/0-11`, play-test round 2).
export const MANA_SHIELD_FRAME_COUNT = 12
