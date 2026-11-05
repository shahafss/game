// Feature 027 (data-model.md section 1): tuning values of the three special skills. Pure data, no
// Phaser, Vue or DOM (Principles I and IX). Every number is a starting value the user tunes by eye
// at the play-test, unless the spec fixes it.

// ── Damage profile (FR-001 – FR-004) ─────────────────────────────────────────

/** Titan's Cleave damage as a multiple of the hero's attack. */
export const CLEAVE_DAMAGE_MULT = 12
/** Void Blink damage as a multiple of the hero's attack. */
export const BLINK_DAMAGE_MULT = 10
/** Arrow Storm damage per arrow as a multiple of the hero's attack. */
export const STORM_DAMAGE_MULT = 4
/** Titan's Cleave hit radius, px. */
export const CLEAVE_RADIUS = 220
/** Void Blink blast radius, px. */
export const BLINK_BLAST_RADIUS = 200
/** Cleave knockback speed, px/s; regular enemies only, bosses are never pushed. */
export const CLEAVE_KNOCKBACK = 500

// ── Void Blink (FR-009 – FR-015) ─────────────────────────────────────────────

/** World speed while the Blink is aiming. */
export const BLINK_TIME_SCALE = 0.2
/** Targeting lasts at most this much play time, then the Mage blinks automatically. */
export const BLINK_TARGETING_LIMIT_MS = 2_000
/** The automatic blink lands at least this far from the hero (when the view allows it). */
export const BLINK_AUTO_MIN_DISTANCE = 200
/** The automatic blink stays this far inside the visible view. */
export const BLINK_AUTO_VIEW_MARGIN = 24
/** Blink targets are clamped to this world half size, px. */
export const WORLD_CLAMP = 1_450
/** Radius of the targeting circle at scale 1, px. */
export const BLINK_AURA_RADIUS = 52
/** The targeting circle shrinks from scale 1 to this over the targeting window. */
export const BLINK_AURA_MIN_SCALE = 0.25
/** Targeting circle colour: cyan (FR-013, changed from purple at the play-test). */
export const BLINK_CIRCLE_TINT = 0x3fe0ff
/** Colour of the circle's outer ring: a light cyan, so the whole circle reads cyan. */
export const BLINK_CIRCLE_RING_TINT = 0xb8f4ff
/** Departure flash colour: the purple the circle had before the play-test, unchanged. */
export const BLINK_DEPARTURE_TINT = 0xa560ff
/** One full pulse of the targeting circle, ms. */
export const BLINK_CIRCLE_PULSE_MS = 960
/** Targeting circle depth, above all charge art. */
export const BLINK_CIRCLE_DEPTH = 13
/** Raw time between two charge bolts, ms. */
export const BLINK_BOLT_INTERVAL_MS = 110
/** A bolt ends this far beyond the circle's current radius, px. */
export const BLINK_BOLT_OUTSIDE_PX = 40
/** Beams in the charge lightning instance (no halos). */
export const BLINK_BOLT_POOL_SIZE = 6
/** Departure flash duration, ms. */
export const BLINK_DEPARTURE_MS = 260
/** Effects atlas key of the landing frames (research R1a swap point). */
export const BLINK_LANDING_EFFECT = "voidBlast"
/** Landing animation speed: 10 frames take about 417 ms. */
export const BLINK_LANDING_FPS = 24
/** Landing art depth. */
export const BLINK_LANDING_DEPTH = 12

// ── Arrow Storm (FR-016 – FR-021) ────────────────────────────────────────────

/** Release moment inside the 400 ms Throwing clip, ms. */
export const STORM_RELEASE_MS = 200
/** Bow flight from the hand to the orbit start, ms. */
export const STORM_FLY_OUT_MS = 150
/** Orbit duration, ms. */
export const STORM_ORBIT_MS = 2_400
/** Full turns around the hero during the orbit. */
export const STORM_ORBITS = 3
/** Orbit radius at the start and the end, px. */
export const STORM_ORBIT_MIN_PX = 50
/** Orbit radius at the middle, px. */
export const STORM_ORBIT_MAX_PX = 50
/** 1 = clockwise on screen (y down), -1 = counter-clockwise. */
export const STORM_ORBIT_DIRECTION = 1
/** Arrows fired per orbit turn (48 in all). */
export const STORM_ARROWS_PER_ORBIT = 16
/** Arrow speed, px/s; slower than the basic arrow's 540. */
export const STORM_ARROW_SPEED = 400
/** Arrow range, ms of flight. */
export const STORM_RANGE_MS = 1_600
/** Extra enemies each arrow passes through. */
export const STORM_PIERCE = 2
/** Bow flight from the orbit end back to the hand, ms. */
export const STORM_RETURN_MS = 200
/** Damage multiplier of the spinning bow's contact hit, times atk (FR-021a, tuning). */
export const STORM_BOW_DAMAGE_MULT = 8
/** The bow hits every enemy and boss whose centre is within this distance of it, px (tuning). */
export const STORM_BOW_HIT_RADIUS_PX = 35
/** Spin of the thrown bow, rad/s. */
export const STORM_SPIN_RAD_PER_S = 4 * Math.PI
/** Height of the thrown bow on screen, px (as the held bow). */
export const THROWN_BOW_HEIGHT_PX = 42

// ── Titan's Cleave (FR-022 – FR-025) ─────────────────────────────────────────

/** Jump duration, ms. */
export const CLEAVE_JUMP_MS = 600
/** Rise part of the jump, ms; the fall is the rest. */
export const CLEAVE_RISE_MS = 400
/** Jump height at the apex, px. */
export const CLEAVE_JUMP_HEIGHT_PX = 55
/** Shadow scale at the apex. */
export const CLEAVE_SHADOW_MIN_SCALE = 0.5
/** Shadow ellipse width, px. */
export const CLEAVE_SHADOW_WIDTH_PX = 34
/** Shadow ellipse height, px. */
export const CLEAVE_SHADOW_HEIGHT_PX = 12
/** Shadow ellipse alpha. */
export const CLEAVE_SHADOW_ALPHA = 0.4
/** Shadow offset below the hero centre, px. */
export const CLEAVE_SHADOW_OFFSET_Y = 22
/** Shadow depth. */
export const CLEAVE_SHADOW_DEPTH = 5
/** Camera shake duration at the landing, ms. */
export const CLEAVE_SHAKE_MS = 250
/** Camera shake intensity (about 3 px). */
export const CLEAVE_SHAKE_INTENSITY = 0.004
/** Crack animation speed, frames per second (8 frames). */
export const CRACK_FPS = 24
/** Crack hold after the last frame, ms. */
export const CRACK_HOLD_MS = 200
/** Crack fade-out, ms. */
export const CRACK_FADE_MS = 500
/** Crack width on screen, px (about the Cleave diameter). */
export const CRACK_WIDTH_PX = 440
/** Crack depth: above obstacle shadows (-75), below obstacles (-70). */
export const CRACK_DEPTH = -72
/** Dust ring spread duration, ms; it spreads to the Cleave radius. */
export const DUST_RING_MS = 400
/** Dust ring start scale. */
export const DUST_RING_START_SCALE = 0.2
/** Dust ring start alpha. */
export const DUST_RING_ALPHA = 0.6
/** Dust ring colour. */
export const DUST_RING_TINT = 0xc8a878
/** Dust ring stroke width, px. */
export const DUST_RING_STROKE_PX = 12
/** Alpha of the faint disc inside the dust ring. */
export const DUST_RING_DISC_ALPHA = 0.12
/** Dust ring depth. */
export const DUST_RING_DEPTH = 5
/** Spikes on the inner ring. */
export const SPIKE_INNER_COUNT = 8
/** Inner ring radius, px. */
export const SPIKE_INNER_RADIUS = 110
/** Spikes on the outer ring (offset by half a step). */
export const SPIKE_OUTER_COUNT = 12
/** Outer ring radius, px. */
export const SPIKE_OUTER_RADIUS = 190
/** The outer ring starts this long after the inner ring, ms. */
export const SPIKE_OUTER_DELAY_MS = 100
/** Spike rise speed, frames per second (12 frames). */
export const SPIKE_RISE_FPS = 30
/** Spike hold at full height, ms. */
export const SPIKE_HOLD_MS = 250
/** Spike sink speed, frames per second. */
export const SPIKE_SINK_FPS = 40
/** Spike width on screen, px. */
export const SPIKE_WIDTH_PX = 70
/** Spike origin Y: the art has its own shadow under the base, so the base sits above the frame bottom. */
export const SPIKE_ORIGIN_Y = 0.75
/** Spike depth: above the enemies. */
export const SPIKE_DEPTH = 11

// Blink landing shield (play-test round 2, FR-015a). Starting tuning values.
/** The Mage takes no damage this long after every blink landing, ms of game time. */
export const BLINK_SHIELD_MS = 2000
/** Atlas key prefix of the shield frames (`manaShield/0` ... `/11`). */
export const BLINK_SHIELD_EFFECT = "manaShield"
/** Shield animation speed, frames per second (it loops). */
export const BLINK_SHIELD_FPS = 24
/** Shield width on screen, px. */
export const BLINK_SHIELD_WIDTH_PX = 130
/** Shield origin Y: the rune circle sits at the Mage's feet. */
export const BLINK_SHIELD_ORIGIN_Y = 0.72
/** Shield alpha until it starts to fade. */
export const BLINK_SHIELD_ALPHA = 0.85
/** The shield fades to 0 over this last part of its time, ms. */
export const BLINK_SHIELD_FADE_MS = 300
/**
 * Shield depth: the ground layer (round 3: at 11 it covered the Mage). Under obstacles (-70) and
 * cracks (-72), so under the hero (10), enemies and every effect; above the obstacle shadows (-75)
 * and the props (-90).
 */
export const BLINK_SHIELD_DEPTH = -73
