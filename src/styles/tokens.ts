import { css, keyframes } from "@emotion/css"
import type { Rarity } from "@/types/item"

/**
 * Medieval Fantasy palette.
 * Foundation colours: stone (dark bg), iron (panel/metal), gold (accent),
 * parchment (text), blood red (hp/danger). Rarity palette shifts from
 * iron-grey → emerald → sapphire → amethyst → molten gold.
 */
export const colors = {
  bg: "#14100a",
  bgElevated: "#26190f",
  bgPanel: "rgba(36, 25, 15, 0.9)",
  border: "rgba(166, 122, 66, 0.22)",
  borderStrong: "rgba(166, 122, 66, 0.55)",
  text: "#ede3cb",
  textMuted: "rgba(237, 227, 203, 0.68)",
  textDim: "rgba(237, 227, 203, 0.4)",
  accent: "#d4a548",
  accentSoft: "rgba(212, 165, 72, 0.22)",
  danger: "#a01b1b",
  success: "#6aa143",
  warning: "#e2a148",
  gold: "#f2c24b",
  diamond: "#6fa2c7",
  stone: "#6b5e4b",
  stoneDark: "#3b2f22",
  iron: "#4c5563",
  ironDark: "#2a313b",
  ironDeep: "#1c2129",
  inkDeep: "#0e0b07",
  // The light band that crosses a Mega card (feature 030)
  sweepLight: "rgba(255, 236, 170, 0.35)",
  // Dark bronze plates (feature 030 Revision 1): the plate face and the title plate's dim frame
  bronze: "#5a3d1c",
  bronzeRim: "#8a6a2e",
  parchment: "#e8d9b1",
  hp: "#a01b1b",
  xp: "#6fa2c7",
} as const

export const rarityPalette: Record<Rarity, { fg: string; bg: string; glow: string }> = {
  common: {
    fg: "#b5a992",
    bg: "rgba(181, 169, 146, 0.14)",
    glow: "rgba(181, 169, 146, 0.35)",
  },
  uncommon: {
    fg: "#6ea74a",
    bg: "rgba(110, 167, 74, 0.14)",
    glow: "rgba(110, 167, 74, 0.4)",
  },
  rare: {
    fg: "#5b92c4",
    bg: "rgba(91, 146, 196, 0.16)",
    glow: "rgba(91, 146, 196, 0.45)",
  },
  epic: {
    fg: "#a876d8",
    bg: "rgba(168, 118, 216, 0.16)",
    glow: "rgba(168, 118, 216, 0.5)",
  },
  legendary: {
    fg: "#e8a23a",
    bg: "rgba(232, 162, 58, 0.2)",
    glow: "rgba(232, 162, 58, 0.6)",
  },
}

/**
 * Border colours of the two stones' chips in the run result and the pause overlay (feature 011):
 * a strong blue and a near-white. They differ from `materialPalette` on purpose: those soft tints
 * read well on tiles, these must stand out on the dark chip background.
 */
export const stoneChipColor = {
  enhancement_stone: "#3d8bff",
  purity_stone: "#e8eef7",
} as const

/** Colours of the two stones (feature 011's stone UI), shared by tiles, tooltip and ground aura. */
export const materialPalette = {
  enhancement_stone: {
    fg: "#7dd3fc",
    bg: "rgba(125, 211, 252, 0.14)",
    glow: "rgba(125, 211, 252, 0.35)",
  },
  purity_stone: {
    fg: "#c4b5fd",
    bg: "rgba(196, 181, 253, 0.14)",
    glow: "rgba(196, 181, 253, 0.35)",
  },
} as const satisfies Record<
  "enhancement_stone" | "purity_stone",
  { fg: string; bg: string; glow: string }
>

/** Ground glow of chest gold and diamond piles, feature 037. */
export const currencyAuraColor = {
  gold: "#e8c33a",
  diamonds: "#e05aa8",
} as const

export const spacing = {
  xxs: "0.125rem",
  xs: "0.25rem",
  sm: "0.5rem",
  md: "0.75rem",
  lg: "1rem",
  xl: "1.5rem",
  xxl: "2rem",
  xxxl: "3rem",
} as const

export const radius = {
  sm: "0.25rem",
  md: "0.5rem",
  lg: "0.75rem",
  xl: "1rem",
  pill: "62.5rem",
} as const

export const fontSize = {
  xs: "0.75rem",
  sm: "0.875rem",
  md: "1rem",
  lg: "1.125rem",
  xl: "1.375rem",
  xxl: "1.75rem",
  hero: "2.25rem",
} as const

export const zIndex = {
  canvas: 0,
  hud: 10,
  joystick: 20,
  overlay: 30,
  /** The new-player guide: above the tab bar, under the lobby's modals. */
  tutorial: 35,
  modal: 40,
  account: 42,
  runElsewhere: 43,
  runElsewhereConfirm: 44,
  /** One-time notices (fresh start, guest reminder): above the run-elsewhere banner, which they block while open. */
  startNotice: 45,
  gate: 46,
  sessionEnded: 47,
  toast: 50,
} as const

/**
 * CSS variables on the document root, set by the run-elsewhere banner only while it shows:
 * its measured height (layers below it start there) and a zero top inset (the banner itself takes
 * `env(safe-area-inset-top)`, so the layers it pushes down must not add it again).
 */
export const RUN_ELSEWHERE_OFFSET_VARIABLE = "--run-elsewhere-offset"
export const RUN_ELSEWHERE_TOP_INSET_VARIABLE = "--run-elsewhere-top-inset"

export const shadow = {
  panel: "0 0.625rem 1.875rem rgba(0, 0, 0, 0.55)",
  floating: "0 0.875rem 2.5rem rgba(0, 0, 0, 0.65)",
  glow: (color: string) => `0 0 1.125rem ${color}`,
} as const

export const transition = {
  fast: "120ms ease-out",
  base: "200ms ease-out",
  slow: "320ms ease-out",
} as const

// ─── Upgrade Glow System (feature 010: one step per level from +6) ──────

/**
 * One glow step. A single table drives the lobby (CSS) and the run (Phaser).
 *  - `color` is the step's hex colour, `phaserColor` its 0xRRGGBB tint, `cssColor` an rgba string.
 *  - `blurRem` / `spreadRem` size the static CSS glow; `cssPulseSeconds` is the CSS pulse period
 *    (`null` = static). The pulse animates only `opacity` and `transform` of a pseudo-element.
 *  - `scaleMul` and `alphaMax` drive the lobby tile glow; `alphaMin` is also the floor of the
 *    paper-doll copy's pulse.
 *  - `durationMs` is one half of the yoyo of the in-run outline tween.
 *  - `outlineStrengthMin` / `outlineStrengthMax` are the Phaser Glow filter's `outerStrength`
 *    range for the weapon and armor outline in the run; `outlineRem` is the CSS drop-shadow
 *    radius of the same outline on the paper doll (research R12).
 *  - `outerRing` adds a second, wider ring (only the top step).
 */
export interface GlowStep {
  level: number
  color: string
  phaserColor: number
  cssColor: string
  blurRem: number
  spreadRem: number
  cssPulseSeconds: number | null
  scaleMul: number
  alphaMin: number
  alphaMax: number
  durationMs: number
  outlineStrengthMin: number
  outlineStrengthMax: number
  outlineRem: number
  outerRing: boolean
}

export const GLOW_FIRST_LEVEL = 6
export const GLOW_LAST_LEVEL = 15

/** Colour of the anvil's success flash below the first glow level. */
export const ANVIL_FLASH_NEUTRAL = "rgba(232, 227, 208, 0.7)"

const GLOW_CSS_ALPHA = 0.85

const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]

const buildGlowStep = (
  level: number,
  color: string,
  blurRem: number,
  spreadRem: number,
  cssPulseSeconds: number | null,
  scaleMul: number,
  alphaMin: number,
  alphaMax: number,
  durationMs: number,
  outlineStrengthMin: number,
  outlineStrengthMax: number,
  outlineRem: number,
  outerRing = false
): GlowStep => {
  const [red, green, blue] = hexToRgb(color)
  return {
    level,
    color,
    phaserColor: parseInt(color.slice(1), 16),
    cssColor: `rgba(${red}, ${green}, ${blue}, ${GLOW_CSS_ALPHA})`,
    blurRem,
    spreadRem,
    cssPulseSeconds,
    scaleMul,
    alphaMin,
    alphaMax,
    durationMs,
    outlineStrengthMin,
    outlineStrengthMax,
    outlineRem,
    outerRing,
  }
}

/** Levels +6 to +15, in order. Colour shifts and intensity rises with every level. */
export const GLOW_STEPS: readonly GlowStep[] = [
  buildGlowStep(6, "#4488FF", 0.5, 0.1, null, 1.08, 0.4, 0.55, 1300, 1.0, 1.5, 0.15),
  buildGlowStep(7, "#33AAFF", 0.65, 0.13, 2.4, 1.1, 0.45, 0.62, 1200, 1.3, 1.9, 0.18),
  buildGlowStep(8, "#22CCEE", 0.8, 0.16, 2.2, 1.13, 0.5, 0.68, 1100, 1.6, 2.3, 0.21),
  buildGlowStep(9, "#22DD99", 0.95, 0.2, 2.0, 1.16, 0.54, 0.73, 1000, 1.9, 2.7, 0.25),
  buildGlowStep(10, "#AA55FF", 1.1, 0.24, 1.8, 1.19, 0.58, 0.78, 900, 2.2, 3.1, 0.29),
  buildGlowStep(11, "#CC44FF", 1.3, 0.28, 1.6, 1.22, 0.62, 0.82, 800, 2.5, 3.5, 0.33),
  buildGlowStep(12, "#FF44CC", 1.5, 0.32, 1.45, 1.26, 0.66, 0.86, 700, 2.8, 3.9, 0.38),
  buildGlowStep(13, "#FF8833", 1.75, 0.38, 1.3, 1.3, 0.7, 0.89, 600, 3.1, 4.3, 0.44),
  buildGlowStep(14, "#FFCC22", 2.0, 0.44, 1.15, 1.35, 0.75, 0.93, 520, 3.5, 4.8, 0.5),
  buildGlowStep(15, "#FFF2A0", 2.4, 0.52, 1.0, 1.4, 0.8, 0.97, 450, 4.0, 5.5, 0.6, true),
]

/** The glow step of an item level: `null` below +6; levels above +15 clamp to +15. */
export const getGlowStep = (level: number): GlowStep | null => {
  if (level < GLOW_FIRST_LEVEL) return null
  const clamped = Math.min(Math.floor(level), GLOW_LAST_LEVEL)
  return GLOW_STEPS[clamped - GLOW_FIRST_LEVEL]
}

/** Colour of the anvil's success flash: neutral below +6, the level's glow colour from +6. */
export const getAnvilFlashColor = (level: number): string =>
  getGlowStep(level)?.cssColor ?? ANVIL_FLASH_NEUTRAL

// ─── Hero aura (feature 010 FR-015: steps +11 to +15) ────────────────────────

/**
 * One aura step. The run reads the `run*` fields (one additive sprite, yoyo tween of scale and
 * alpha); the lobby reads the `lobby*` fields (a radial gradient that animates only `opacity` and
 * `transform`).
 */
export interface AuraStep {
  step: number
  innerColor: string
  outerColor: string
  phaserColor: number
  /** Scale of the run sprite, as a multiple of the hero size. */
  runScale: number
  runAlphaMin: number
  runAlphaMax: number
  /** One half of the run yoyo. */
  runPulseMs: number
  /** Size of the lobby layer in percent of the figure. */
  lobbySizePercent: number
  lobbyOpacityMin: number
  lobbyOpacityMax: number
  lobbyPulseSeconds: number
}

const buildAuraStep = (
  step: number,
  innerColor: string,
  outerColor: string,
  runScale: number,
  runAlphaMin: number,
  runAlphaMax: number,
  runPulseMs: number,
  lobbySizePercent: number,
  lobbyOpacityMin: number,
  lobbyOpacityMax: number,
  lobbyPulseSeconds: number
): AuraStep => ({
  step,
  innerColor,
  outerColor,
  phaserColor: parseInt(innerColor.slice(1), 16),
  runScale,
  runAlphaMin,
  runAlphaMax,
  runPulseMs,
  lobbySizePercent,
  lobbyOpacityMin,
  lobbyOpacityMax,
  lobbyPulseSeconds,
})

/** Steps +11 to +15, in order. An outer colour of "transparent" fades the gradient out. */
export const AURA_STEPS: readonly AuraStep[] = [
  buildAuraStep(11, "#CC44FF", "transparent", 1.6, 0.25, 0.4, 1600, 120, 0.3, 0.45, 2.4),
  buildAuraStep(12, "#FF44CC", "transparent", 1.8, 0.3, 0.48, 1400, 130, 0.35, 0.52, 2.1),
  buildAuraStep(13, "#FF8833", "#CC44FF", 2.0, 0.35, 0.56, 1200, 140, 0.4, 0.6, 1.8),
  buildAuraStep(14, "#FFCC22", "#FF8833", 2.2, 0.42, 0.65, 1000, 150, 0.48, 0.7, 1.5),
  buildAuraStep(15, "#FFF2A0", "#FFCC22", 2.5, 0.5, 0.78, 800, 165, 0.55, 0.85, 1.2),
]

/** The aura step for a step number: `null` outside 11 to 15. */
export const getAuraStep = (step: number | null): AuraStep | null =>
  step === null ? null : (AURA_STEPS.find((candidate) => candidate.step === step) ?? null)

// ─── Pre-computed CSS class names (one per step) ──────────────────────────────

const glowNoneClass = ""

/**
 * The glow is a static box-shadow on an `::after` overlay. Only the overlay's `opacity` and
 * `transform` animate (Principle V), so the pulse never repaints a shadow.
 */
const buildGlowClass = (step: GlowStep): string => {
  const shadows = [`0 0 ${step.blurRem}rem ${step.spreadRem}rem ${step.cssColor}`]
  if (step.outerRing) {
    shadows.push(`0 0 ${step.blurRem * 2}rem ${step.spreadRem}rem rgba(255, 204, 34, 0.55)`)
  }
  const pulse =
    step.cssPulseSeconds === null
      ? null
      : keyframes({
          "0%, 100%": { opacity: step.alphaMin, transform: "translateZ(0) scale(1)" },
          "50%": {
            opacity: 1,
            transform: `translateZ(0) scale(${1 + (step.scaleMul - 1) / 4})`,
          },
        })
  return css({
    position: "relative",
    border: `0.125rem solid ${step.cssColor} !important`,
    "&::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: "inherit",
      pointerEvents: "none",
      boxShadow: shadows.join(", "),
      opacity: step.alphaMax,
      transform: "translateZ(0)",
      animation: pulse ? `${pulse} ${step.cssPulseSeconds}s ease-in-out infinite` : undefined,
    },
  })
}

const GLOW_CLASSES: readonly string[] = GLOW_STEPS.map(buildGlowClass)

/**
 * Return an Emotion CSS class name for the item level's glow step, or the empty class below +6.
 * Safe to use with {@link cx}.
 */
export const getGlowStyle = (level: number): string => {
  const step = getGlowStep(level)
  return step ? GLOW_CLASSES[step.level - GLOW_FIRST_LEVEL] : glowNoneClass
}

/** The tutorial guide's speech bubble (feature 044 Revision 1, research R24); text and name keep 4.5:1 on the background. */
export const guideBubblePalette = {
  background: colors.parchment,
  text: colors.inkDeep,
  name: colors.bronze,
  edge: colors.gold,
  mark: colors.bronzeRim,
} as const
