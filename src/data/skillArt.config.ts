// Skills art tuning values (feature 028, data-model §5, research R11). Pure numbers: the frame
// counts of the skills atlas (`dagger/0`, `meteor/0..11`, ... built by `npm run skill-art:build`)
// and how the skills draw them, plus the body radii of the projectiles. Start values; the play test
// may change them.

// Frames per effect in the skills atlas (88 in all in revision 1, 92 since revision 2, 106 since
// revision 3, 94 since revision 4)
export const DAGGER_FRAME_COUNT = 1
export const DAGGER_MEGA_FRAME_COUNT = 1
export const FIREBALL_FRAME_COUNT = 8
export const METEOR_FRAME_COUNT = 12
// Revision 2: the Fire Explosion replaces Flame and Explosion_1; the Typhoon replaces Cyclone
export const FIRE_EXPLOSION_FRAME_COUNT = 12
export const TYPHOON_FRAME_COUNT = 12
// Revision 3: the Fireball's explosion, flame2 frames 00-13 (14 and 15 of the pack are empty)
export const FIREBALL_BURST_FRAME_COUNT = 14
export const SHURIKEN_FRAME_COUNT = 1
export const WIND_FRAME_COUNT = 18
export const HALO_ORB_FRAME_COUNT = 12

// Fireball: the flying ball and the explosion it leaves
// Revision 2: 3 x the revision 1 size (34), and the body grew with it (FIREBALL_BODY_RADIUS_PX)
export const FIREBALL_SIZE_PX = 102
// The Fire Explosion (the Meteor Strike's impact only since revision 3): one scale for the whole
// animation so the widest visible frame is this many times the explosion radius across, played at
// this rate, anchored on the first frame's visible centre (the burst)
export const FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS = 2
export const FIRE_EXPLOSION_FPS = 24
// Fireball explosion (levels 1-4, revision 3): the 14 flame2 frames play once at this rate, drawn at
// one scale so the widest trimmed frame is this many times the blast radius across (the visible fire
// ring is about 58% of the trimmed width, so the ring itself is about 2 x the radius)
export const FIREBALL_BURST_FPS = 30
export const FIREBALL_BURST_WIDTH_PER_RADIUS = 3.4

// Meteor Strike: a meteor drawn this long, game px, its frames played at this rate
export const METEOR_FPS = 20
export const METEOR_LENGTH_PX = 180
// The meteor frames fly tail first: the sprite is turned by the arrival angle minus this (degrees)
export const METEOR_ART_ANGLE_DEG = 180
// The rock sits near one end of its frame: the sprite's centre is placed this share of the drawn
// length behind the fall point along the arrival direction, so the rock lands on the shadow
export const METEOR_HEAD_OFFSET_SHARE = 0.36

// Toxic Pool art (revision 1): one still puddle frame drawn `radius * 2` wide at its own aspect,
// pulsing gently and fading over the last 300 ms
export const TOXIC_FADE_MS = 300
export const TOXIC_ALPHA = 0.85
export const TOXIC_WIDTH_PER_RADIUS = 2
// The puddle frame's height / width (71 / 169): the drawn height and the hit ellipse's y radius
export const TOXIC_Y_SCALE = 0.42
// Revision 2: the black-purple Mega puddle (toxicMega/0, 203 px trimmed) is drawn so its puddle
// BODY, not the green glow around it, is `radius * 2` wide: the body's width / the trimmed frame's
// width (187 / 203, measured after the build in T038)
export const TOXIC_MEGA_BODY_WIDTH_SHARE = 0.92
// Scale pulse: +-4% over a 1.2 s cycle
export const TOXIC_PULSE_AMPLITUDE = 0.04
export const TOXIC_PULSE_MS = 1_200
// Under the enemies (depth 6), above the ground props and cracks
export const TOXIC_DEPTH = 2

// Wind Boomerang: the looping crescent
export const WIND_FPS = 30

// Typhoon (Wind Boomerang level 5, revision 2): the 12 frames loop at this rate, drawn so the widest
// visible frame is this many times the hit radius across, above the enemies (6) and under the
// hero (10), fading in over the first 120 ms and out over the last 250 ms of its life
export const TYPHOON_FPS = 20
export const TYPHOON_VISIBLE_WIDTH_PER_RADIUS = 2
export const TYPHOON_DEPTH = 9
export const TYPHOON_FADE_IN_MS = 120
export const TYPHOON_FADE_OUT_MS = 250

// Divine Halo (level 5): the black-purple orbs on the hero, drawn this wide, game px, and their frame rate
export const HALO_ORB_SIZE_PX = 18
export const HALO_ORB_FPS = 20
// Above the hero (depth 10)
export const WARD_DEPTH = 11

// Divine Halo (revision 3): the shade band under the orbs is a ring texture generated once per
// scene (radius = the orbit, width, colour, alpha, normal blend); the Golden Ward sparks (levels
// 1 to 5, revision 4) are drawn from the scene's soft white `glow_mask` texture (a square of
// WARD_SPARK_TEXTURE_PX, built by RunScene),
// tinted and scaled, additive, above the orbs. Depths: hero 10, shade, orbs 11, sparks.
export const HALO_SHADE_TEXTURE_KEY = "skill_halo_shade"
export const HALO_SHADE_WIDTH_PX = 18
export const HALO_SHADE_COLOR = 0x23052d
export const HALO_SHADE_ALPHA = 0.45
export const HALO_SHADE_DEPTH = 10.5
export const WARD_SPARK_TEXTURE_KEY = "glow_mask"
export const WARD_SPARK_TEXTURE_PX = 64
export const WARD_SPARK_COLOR = 0xff5adc
export const WARD_SPARK_DEPTH = 11.5
export const WARD_SPARK_HEAD_RADIUS_PX = 3.2
export const WARD_SPARK_GLOW_RADIUS_PX = 7.2
export const WARD_SPARK_GLOW_ALPHA = 0.25
// Trail dot j (1-based): radius max(MIN, START - STEP x j), alpha PEAK x (1 - j / (DOTS + 1))
export const WARD_SPARK_TRAIL_RADIUS_START_PX = 2.56
export const WARD_SPARK_TRAIL_RADIUS_STEP_PX = 0.176
export const WARD_SPARK_TRAIL_RADIUS_MIN_PX = 0.64
export const WARD_SPARK_TRAIL_ALPHA_PEAK = 0.95

// Projectile body radii (Arcade circle, game px) per skill look (data-model §5, T016)
export const DAGGER_BODY_RADIUS_PX = 12
export const DAGGER_MEGA_BODY_RADIUS_PX = 13.5
export const SHURIKEN_BODY_RADIUS_PX = 12
export const FIREBALL_BODY_RADIUS_PX = 42
export const WIND_BODY_RADIUS_PX = 30

// The dagger icon's own tilt in the atlas (degrees, measured from the frame): the sprite is turned
// by the flight angle minus this, so the blade points along the flight (start value, data-model §5)
export const DAGGER_ART_ANGLE_DEG = -45

// The flying fireball loops the 8 Fire Spell frames at this rate (start value); the frame's head
// points left, so the sprite is turned by the flight angle minus this (start value, 180 degrees)
export const FIREBALL_FPS = 16
export const FIREBALL_ART_ANGLE_DEG = 180

// Fireball and Meteor Strike: the shadow under a falling meteor (a soft dark ellipse, generated
// once) and the draw depths (enemies 6, projectiles 8, the hero 10)
export const METEOR_SHADOW_TEXTURE_KEY = "skill_meteor_shadow"
export const METEOR_SHADOW_WIDTH_PX = 70
export const METEOR_SHADOW_HEIGHT_PX = 28
export const METEOR_SHADOW_DEPTH = 3
export const EXPLOSION_DEPTH = 9
export const METEOR_DEPTH = 11
