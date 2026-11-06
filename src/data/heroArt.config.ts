// Hero art tuning values (feature 017, research R15). Prototype defaults, decided by eye.
import type {
  HeroClip,
  RigSlot,
  SkillClip,
  WeaponArmPose,
  WeaponArt,
  WeaponArtId,
} from "@/types/heroArt"

// The clip played while the hero moves (Walk or Run).
export const LOCOMOTION_CLIP: HeroClip = "Walk"

// Whether the weapon arm and hand keep their Idle pose during a skill clip (feature 027). The jumps
// hold the weapon like any locomotion clip; Throwing swings the arm itself, so it is not held.
export const SKILL_CLIP_HOLDS_WEAPON_ARM: Record<SkillClip, boolean> = {
  Throwing: false,
  JumpStart: true,
  JumpLoop: true,
}

// Side of the square weapon PNGs (dex_sword, dex_bow, dex_staff).
export const WEAPON_IMAGE_PX = 256

// The hand whose bone frame holds the weapon: the near hand of the 3/4 view (research R19.6).
// Chosen by eye at T052.
export const WEAPON_HAND: Extract<RigSlot, "Right_Hand" | "Left_Hand"> = "Right_Hand"

// The arm that belongs to WEAPON_HAND: it is held still with the hand (research R19.11, R19.12).
export const WEAPON_ARM: Extract<RigSlot, "Right_Arm" | "Left_Arm"> =
  WEAPON_HAND === "Right_Hand" ? "Right_Arm" : "Left_Arm"

// Where the game's weapon PNG (256x256) sits in the holding hand's bone frame (research R17,
// R19.6). Starting values for the chibi rigs, to be tuned by eye at T052:
// - handleX/handleY: the handle point in the image (0-1, y from the top); the sprite origin.
//   (R17's measured handle points.)
// - angle: radians added to the holding hand's bone angle. The hand bone's x axis points down
//   the arm, at about 1.75 rad (clockwise, y down) at Idle in all three base rigs, and each PNG's
//   long axis leans about 0.5 rad clockwise (tip up and to the right). -1.75 cancels the bone and
//   leaves the PNG as drawn: a diagonal sword and bow across the front of the body. The staff
//   turns 0.5 rad further back so it stands upright beside the hero.
// - heightPx: the PNG's on-screen height in the run, game px (the hero is about 48 px tall).
// - dx, dy: offset from the hand bone's position, game px, in the bone's frame. The hand image's
//   centre is about 2 px from the bone origin along the bone.
// - T057 (research R19.11): the staff's bottom is level with the hero's feet at Idle frame 0 (dx
//   4.8: down the arm); the bow's bottom is no lower than the feet. Both are checked per hero by
//   weaponPlacement.spec.ts.
// - T060 (research R19.12): the bow stands upright, within 0.15 rad of the staff's angle, and
//   its handle point (0.42, 0.715) lies on the limb where the bow's opaque pixels cover most of
//   the Archer's hand at Idle frame 0 at the bow's size (42 px, kept at the user's choice): about
//   77% of the hand's visible pixels, measured from the images and held by weaponPlacement.spec.ts.
//   Full cover would need about 74 px, which the user declined.
// - flipX: mirror the image (and the swing's x and rotation). The art faces right already.
// - opaque: the PNG's non-transparent box (0-1), measured once with sharp (alpha > 8, rounded
//   outwards to 3 decimals) from src/assets/items/dex_*.png; the lobby fit uses it.
export const WEAPON_ART: Record<WeaponArtId, WeaponArt> = {
  sword: {
    handleX: 0.3,
    handleY: 0.82,
    angle: -1.18,
    heightPx: 42,
    dx: 2,
    dy: 0,
    flipX: false,
    opaque: { x0: 0.175, y0: 0.035, x1: 0.762, y1: 0.997 },
  },
  bow: {
    handleX: 0.42,
    handleY: 0.715,
    angle: -2.3,
    heightPx: 42,
    dx: 2,
    dy: 0,
    flipX: false,
    opaque: { x0: 0.292, y0: 0.097, x1: 0.704, y1: 0.911 },
    // Feature 019 (research R5): midway between the string (x about 121 px) and the grip's inner
    // edge (x about 148 px) at mid-string height (y about 112 px) of dex_bow.png. Chosen by eye.
    arrowStart: { x: 0.525, y: 0.438 },
  },
  staff: {
    handleX: 0.28,
    handleY: 0.8,
    angle: -2.25,
    heightPx: 60,
    dx: 4.8,
    dy: 0,
    flipX: false,
    opaque: { x0: 0.222, y0: 0.089, x1: 0.774, y1: 0.895 },
    // Feature 018 (research R4): the centroid of the light-blue crystal in dex_staff.png (its
    // box is x 0.570-0.641, y 0.262-0.359). A future staff image gets its own entry and point.
    beamStart: { x: 0.604, y: 0.309 },
  },
}

// The weapon arm's adjustment per weapon type (research R19.12): the arm turns by `angle` radians
// about its own bone origin (the shoulder, clockwise positive) and moves by (dx, dy) game px in
// the Body bone's frame, with the hand and the weapon following rigidly. It applies wherever the
// arm is held still (Idle, Walk, Run; never Died), in the run, on the Character screen and in the
// carousel. All zero at first: nothing changes on screen until a value is chosen by eye.
export const WEAPON_ARM_POSE: Record<WeaponArtId, WeaponArmPose> = {
  sword: { dx: 0, dy: 0, angle: 0 },
  bow: { dx: 0, dy: -1, angle: 0 },
  staff: { dx: 0, dy: 0, angle: 0 },
}

// The arm pose of a hero with bare hands: no adjustment.
export const NO_ARM_POSE: WeaponArmPose = { dx: 0, dy: 0, angle: 0 }

// The sword swing's phases in ms (research R19.10): the wind-up, the slash and the way back. One
// value for both the weapon swing (WeaponSwing) and the warrior's slash effect (SwordSlashSystem): the
// fire slash shows when the sword's slash starts and plays its frames from there.
export const SWORD_SLASH_TIMING = { windUpMs: 40, slashMs: 60, recoverMs: 120 } as const

// The bow's attack in ms (research R19.11 "Bow sync"): the kick goes forward over `releaseMs` and
// the arrow leaves exactly when it peaks, then the bow comes back over `recoverMs`. One value for
// both the kick (WeaponSwing) and the arrow's release (ProjectileAttack), the way
// SWORD_SLASH_TIMING syncs the sword. Fire rate, damage and arrow speed do not depend on it.
export const BOW_KICK_TIMING = { releaseMs: 80, recoverMs: 140 } as const

// How long after the hero's death the result screen appears, in ms (research R19.11 "Death
// delay"; FR-029). The Died clip plays 500 ms and holds its end pose for the rest of it, so the
// player sees the hero fall. The user: "it should wait for about 1 or 2 seconds before ending the
// round". Reported as `run:ended.deathAnimMs`; the result itself is fixed at the moment of death.
export const DEATH_SCREEN_DELAY_MS = 1500

// Playback rate of the animation clock of the Character screen and the carousel (research
// R19.10, R19.11): 1 plays the Idle at the run's speed. The lobby plays slower: the run's Idle
// looked too fast there. 0.5 looked too slow and, drawn only at the 15 fps frames, laggy; the
// lobby now draws in-between poses at every animation frame and plays at 0.75. It scales the idle
// and the blink (the blink delay below stays in real time). Tuned by eye.
export const LOBBY_PLAYBACK_RATE = 0.75

// Random delay range between idle blinks in the lobby, in milliseconds.
export const BLINK_INTERVAL_MS = [3000, 6000] as const

// Draw scale of the hero in the run, relative to the baked run atlas.
export const RUN_DRAW_SCALE = 0.5
