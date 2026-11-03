# Contract: shared hero art module (`src/heroArt/`) and Phaser hero

`src/heroArt/` is pure TypeScript shared by Phaser and Vue (research R8). It MUST NOT import
`vue`, `@vue/*`, `phaser`, `@/game`, `@/components`, `@/composables`, `@/api`, and MUST NOT use
browser globals. It may import `@/types`, `@/data` and Vite asset URLs. Types live in
`src/types/heroArt.ts` (see data-model.md). Since the art source change: research R19.

## `compose.ts`

```ts
/**
 * A part's world transform from its bone frame and its placement in the bone (Spriter object
 * composition, the same maths as scripts/hero-art/spriter.ts). Writes into `out`, no allocation.
 * Imports only types, by relative path, so the build script can import it too (research R19.2).
 */
export const composePart: (bone: BoneFrame, placement: PartPlacement, out: PartTransform) => void
//   BoneFrame = { x, y, angle, scaleX, scaleY } (rig units, screen convention)
```

## `assets.ts`

```ts
/** Vite URLs of the shipped files; the run and the lobby import these, never their own copies (FR-008). */
export const HERO_ART_URLS: {
  runAtlasImage: string; runAtlasJson: string
  lobbyAtlasImage: string; lobbyAtlasJson: string
  rigs: Record<HeroId, string>
  parts: string                                 // parts.json (R19.2)
  weapons: Record<WeaponArtId, string>          // src/assets/items/dex_<id>.png (research R17)
}
export const RUN_ATLAS_KEY = "hero_run"
export const PARTS_JSON_KEY = "hero_parts"
export const weaponTextureKey: (id: WeaponArtId) => string   // "wpn_sword" | "wpn_bow" | "wpn_staff"
export const rigJsonKey: (heroId: HeroId) => string           // Phaser cache key, e.g. "hero_rig_warrior"
```

## `looks.ts`

```ts
export const PACK_IDS: readonly PackId[]                  // knight, archer, shaman
export const CHARACTER_IDS: readonly GearCharacterId[]    // the nine gear looks (no `barbarian`)
export const HERO_BASE_LOOK: Readonly<Record<HeroId, CharacterId>>   // knight1, archer1, shaman1
export const lookForItem: (baseId: string, rarity: Rarity) => LookId | WeaponArtId | null
//   theme → pack, rarity → rank (common/uncommon 1, rare 2, epic/legendary 3); weapons by type
export const heroLooks: (inventory: readonly Item[], equipped: Partial<Record<EquipSlot, ItemId>>) => HeroLooks
//   HeroLooks = { weapon: WeaponArtId | null } & Record<"helmet" | "armor" | "gloves" | "boots", LookId | null>
export const lookKey: (looks: HeroLooks) => string        // "sword|none|knight2|none|none" in slot order
export const HERO_BARE_ARMOR_LOOK: Readonly<Record<HeroId, CharacterId>>  // barbarian, archer3, shaman1 (R19.10)
export const HERO_BARE_HEAD_LOOK: Readonly<Record<HeroId, CharacterId>>   // barbarian, archerGuy, magician2 (R19.13)
export const HERO_FACE_LOOK: Readonly<Record<HeroId, CharacterId>>        // barbarian, archerGuy, magician2 (R19.13)
/** The character whose image a rig slot shows: Face always HERO_FACE_LOOK (R19.13, whatever the helmet); the equipped look otherwise; an empty helmet slot gives HERO_BARE_HEAD_LOOK for Head; an empty armor slot gives HERO_BARE_ARMOR_LOOK for Body and both arms; any other empty slot the hero's base look. */
export const lookForSlot: (slot: RigSlot, heroId: HeroId, looks: HeroLooks) => CharacterId
/** Atlas frame for a slot, or null (Face under a helmet look without faces, knight3; or a face index outside 1–3). `face` = 1–3. */
export const frameNameFor: (slot: RigSlot, heroId: HeroId, looks: HeroLooks, face: number) => string | null
// frameNameFor builds strings: callers precompute tables in setLooks (per slot, and per face index
// for Face); never call it per frame.
```

## `frames.ts`

```ts
export const FACING_DEAD_ZONE = 0.2
/** R19.4: keeps `previous` unless |vx| ≥ FACING_DEAD_ZONE·hypot(vx, vy); then sign(vx). */
export const pickFacing: (previous: Facing, vx: number, vy: number) => Facing
/** Frame index at `timeMs`: wraps looping clips; Died: min(frames − 1, floor(t / d × (frames − 1))). */
export const frameAt: (clip: ClipData, timeMs: number) => number
export const clipDurationMs: (clip: ClipData) => number
/**
 * Writes the screen transform of slot `slot`'s pivot point at `frame` into `out` (no allocation):
 * composePart(bone frame, placement), then position = (rig − anchor) × pxPerUnit,
 * scale × drawScale. The pivot is the placement's (pivotX, pivotY), the image's top-left corner
 * for these packs: callers use it as the sprite origin / draw anchor (R19.2).
 */
export const placeSlot: (rigFile: HeroRigFile, clip: ClipData, frame: number, slot: number,
  placement: PartPlacement, pxPerUnit: number, drawScale: number, out: PartTransform,
  still?: StillPose) => void
// `frame` may be fractional (lobby: bone frames interpolated between floor and ceil, angles on the
// shortest arc, R19.11). `still` (Idle, IdleBlinking, Walk, Run; never Died, R19.12): WEAPON_HAND
// and its arm keep their Idle-frame-0 pose in the Body bone's frame, with the weapon's arm pose
// on top (R19.11, R19.12).
export const framePositionAt: (clip: ClipData, timeMs: number) => number   // fractional frame for the lobby
/** A slot's Idle-frame-0 pose in the Body bone's frame. Allocates: build once, never per frame. */
export interface StillPose { bodySlot: number; local: PartPlacement }
export const buildStillPose: (rigFile: HeroRigFile, slotName: RigSlot) => StillPose
/** R19.12: the arm's and the hand's poses in use (`arm`, `hand`) and the unadjusted Idle ones. */
export interface WeaponStill { arm: StillPose; hand: StillPose; armBase: StillPose; handBase: StillPose }
/** Builds the WEAPON_ARM / WEAPON_HAND poses for `pose`; allocates, once per rig and weapon. */
export const buildWeaponStill: (rigFile: HeroRigFile, pose: WeaponArmPose) => WeaponStill
/**
 * Rewrites `still.arm` and `still.hand` in place from the base poses and `pose` (no allocation):
 * the arm turns by `pose.angle` about its own bone origin and moves by (dx, dy) game px in the
 * Body bone's frame, the hand takes the same turn about the arm's origin (rigid). All zero copies
 * the base poses exactly. Called when the weapon type changes, never per frame.
 */
export const setArmPose: (rigFile: HeroRigFile, still: WeaponStill, pose: WeaponArmPose) => void
/**
 * Writes the weapon's screen transform into `out` (no allocation): the holding hand's bone frame
 * (WEAPON_HAND) ∘ the weapon art (dx/dy, angle, heightPx, flipX) ∘ the swing (screen px).
 * heroScale = pxPerUnit ÷ rigFile.runPxPerUnit (1 in the run). No direction or mirror: the
 * facing mirror is the parts container's scaleX.
 */
export const placeWeapon: (rigFile: HeroRigFile, clip: ClipData, frame: number,
  art: WeaponArt, swing: SwingOffset, pxPerUnit: number, out: PartTransform,
  still?: StillPose) => void
```

Removed since R19: `pickDirection`, `DIRECTION_DEAD_ZONE_RATIO`, every `HeroDirection` parameter,
`HERO_IDENTITY` (hair, face map, ghost), `HERO_FACE_MAPS`.

Tuning values live in `src/data/heroArt.config.ts` (research R15, R19.6): `LOCOMOTION_CLIP`,
`WEAPON_HAND`, `WEAPON_ARM` (the arm on WEAPON_HAND's side), `WEAPON_ART`, `WEAPON_ARM_POSE` (per
weapon type `{ dx, dy, angle }`, all zero at first, R19.12), `NO_ARM_POSE`, `WEAPON_IMAGE_PX`, `BLINK_INTERVAL_MS`, `SWORD_SLASH_TIMING`,
`BOW_KICK_TIMING`, `LOBBY_PLAYBACK_RATE`, `DEATH_SCREEN_DELAY_MS` (R19.10, R19.11), `RUN_DRAW_SCALE` (0.5: the
atlas source is 2× the screen size). `pxPerUnit` = atlas `meta.scale` × the draw scale.

The lobby (`src/components/meta/heroCanvasDraw.ts`, used by the Character screen and the carousel)
holds the same still poses: `weaponStillFor(rig, weapon): { still: WeaponStill; handSlot; armSlot }`
builds them once per rig file and weapon type (`weapon` null: `NO_ARM_POSE`), `layoutHeroFrame` and
`heroFitBounds` pass them to `placeSlot` / `placeWeapon` for every clip but Died (R19.12).

## Phaser hero (`src/game/entities/player/`)

```ts
class HeroRig {
  // Adds above the aura a child container `parts` holding the 9 slot sprites, the armor glow
  // copy (directly below Head/Face, R19.11) and, always last, the weapon sprite. Only `parts` is
  // reordered (R10), on frame/clip/looks change, in place.
  constructor(scene: Phaser.Scene, container: Phaser.GameObjects.Container, heroId: HeroId,
    rig: HeroRigFile, parts: PartsFile, atlasScale: number,
    swing: SwingOffset = NO_SWING)                         // WeaponSwing.offset, read every update
  readonly weaponSprite: Phaser.GameObjects.Sprite        // texture weaponTextureKey(look), origin = handle (R17)
  get weaponBaseScale(): number                             // heightPx ÷ 256 of the current weapon; never changes during a swing
  readonly armorGlowCopy: Phaser.GameObjects.Container     // Body + both arms of the armor look; sized symmetrically before any filter (R11, R19.7)
  setLooks(looks: HeroLooks): void                          // on loadout change only; rebuilds frame-name and placement tables and sets each slot and copy sprite's origin to its placement pivot
  setMovement(vx: number, vy: number): void                 // pickFacing → parts.scaleX (only on change; the copy is mirrored by its parent); Idle / LOCOMOTION_CLIP; the weapon hand and arm are held still in every clip but Died (R19.12)
  update(deltaMs: number): void                             // writes transforms on frame change only; the weapon every update
  playDied(): number                                        // starts Died, returns its durationMs (500)
  setFlash(on: boolean): void                               // white fill tint on all hero parts and the weapon
  destroy(): void
}
class WeaponSwing {                                         // T040 values, except: sword phases from SWORD_SLASH_TIMING, bow kicks forward (+4) on BOW_KICK_TIMING (R19.10, R19.11)
  readonly offset: SwingOffset                              // { x, y, rotation, scaleMul }
  trigger(weaponType: WeaponType | undefined, aimY: number): void
  destroy(): void
}
```

`Player` keeps its public API (`move`, `playAttack`, `getAimDirection`, `takeDamage`, `heal`,
`applyStats`, `updateAppearance`, `addRunBonus`, `addRunMultiplier`, `getWorldPosition`,
`destroy`), its public fields `weaponSprite` and `armorContainer` (the glow copy, for the
Cypress probe), `weaponBaseScale` and `playDied(): number`. It reads its hero's rig file
(`rigJsonKey`), `parts.json` (`PARTS_JSON_KEY`) and the run atlas `meta.scale` from the scene
caches. Its physics body offset is set once at creation and never changed by movement (hitbox
fix, R19.4).
