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

// ─── Enhancement Glow System (M14) ───────────────────────────────────────────

/**
 * Tier metadata shared between UI and Phaser.
 * `phaserColor` is the 0xRRGGBB integer used as the additive aura sprite tint.
 * `cssColor` is the rgba string used in box-shadow / drop-shadow.
 */
export interface GlowTierConfig {
  phaserColor: number
  cssColor: string
  outerStrength: number
  innerStrength: number
  distance: number
}

export const GLOW_TIERS = {
  none: {
    phaserColor: 0x000000,
    cssColor: "transparent",
    outerStrength: 0,
    innerStrength: 0,
    distance: 0,
  },
  tier1: {
    phaserColor: 0xe8e3d0,
    cssColor: "rgba(232, 227, 208, 0.7)",
    outerStrength: 1.2,
    innerStrength: 0.1,
    distance: 4,
  },
  tier2: {
    phaserColor: 0x4488ff,
    cssColor: "rgba(68, 136, 255, 0.8)",
    outerStrength: 2,
    innerStrength: 0.2,
    distance: 6,
  },
  tier3: {
    phaserColor: 0xaa55ff,
    cssColor: "rgba(170, 85, 255, 0.85)",
    outerStrength: 3,
    innerStrength: 0.3,
    distance: 8,
  },
  tier4: {
    phaserColor: 0xffcc22,
    cssColor: "rgba(255, 204, 34, 0.9)",
    outerStrength: 4.5,
    innerStrength: 0.5,
    distance: 10,
  },
} as const satisfies Record<string, GlowTierConfig>

export type GlowTierKey = keyof typeof GLOW_TIERS

/** Map an item level (0‑10) to its glow tier key. */
export const getGlowTierKey = (level: number): GlowTierKey => {
  if (level >= 10) return "tier4"
  if (level >= 7) return "tier3"
  if (level >= 4) return "tier2"
  if (level >= 1) return "tier1"
  return "none"
}

/**
 * Return the {@link GlowTierConfig} for a given item level.
 * Used by Phaser (postFX) and CSS utilities alike.
 */
export const getGlowConfig = (level: number): GlowTierConfig => GLOW_TIERS[getGlowTierKey(level)]

// ─── Keyframe animations ──────────────────────────────────────────────────────

const glowPulseBlue = keyframes({
  "0%, 100%": { boxShadow: "0 0 0.375rem 0.125rem rgba(68, 136, 255, 0.45)" },
  "50%": { boxShadow: "0 0 1.125rem 0.375rem rgba(68, 136, 255, 0.85)" },
})

const glowShimmerPurple = keyframes({
  "0%": { boxShadow: "0 0 0.625rem 0.125rem rgba(170,  85, 255, 0.55)" },
  "33%": { boxShadow: "0 0 1.25rem 0.375rem rgba(200, 100, 255, 0.80)" },
  "66%": { boxShadow: "0 0 0.875rem 0.25rem rgba(130,  60, 220, 0.65)" },
  "100%": { boxShadow: "0 0 0.625rem 0.125rem rgba(170,  85, 255, 0.55)" },
})

const glowRadiantGold = keyframes({
  "0%, 100%": {
    boxShadow:
      "0 0 1.25rem 0.375rem rgba(255, 204, 34, 0.65), 0 0 2.625rem 0.75rem rgba(255, 200, 30, 0.25)",
  },
  "50%": {
    boxShadow:
      "0 0 2.125rem 0.625rem rgba(255, 220, 60, 0.90), 0 0 4.125rem 1.125rem rgba(255, 200, 30, 0.45)",
  },
})

// ─── Pre-computed CSS class names (one per tier) ──────────────────────────────

const glowNoneClass = css({})

const glowTier1Class = css({
  boxShadow: "0 0 0.625rem 0.125rem rgba(232, 227, 208, 0.55)",
  border: "0.125rem solid rgba(232, 227, 208, 0.5) !important",
})

const glowTier2Class = css({
  animation: `${glowPulseBlue} 2s ease-in-out infinite`,
  border: "0.125rem solid rgba(68, 136, 255, 0.6) !important",
})

const glowTier3Class = css({
  animation: `${glowShimmerPurple} 2.5s ease-in-out infinite`,
  border: "0.125rem solid rgba(170, 85, 255, 0.7) !important",
})

const glowTier4Class = css({
  animation: `${glowRadiantGold} 1.8s ease-in-out infinite`,
  border: "0.125rem solid rgba(255, 204, 34, 0.85) !important",
})

/**
 * Return an Emotion CSS class name that applies the MU-style enhancement glow
 * for the given item level. Safe to use with {@link cx}.
 */
export const getGlowStyle = (level: number): string => {
  if (level >= 10) return glowTier4Class
  if (level >= 7) return glowTier3Class
  if (level >= 4) return glowTier2Class
  if (level >= 1) return glowTier1Class
  return glowNoneClass
}
