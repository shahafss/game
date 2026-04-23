import type { Rarity } from "@/types/item";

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
} as const;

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
};

export const spacing = {
  xxs: "2px",
  xs: "4px",
  sm: "8px",
  md: "12px",
  lg: "16px",
  xl: "24px",
  xxl: "32px",
  xxxl: "48px",
} as const;

export const radius = {
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  pill: "999px",
} as const;

export const fontSize = {
  xs: "11px",
  sm: "13px",
  md: "15px",
  lg: "18px",
  xl: "22px",
  xxl: "28px",
  hero: "36px",
} as const;

export const zIndex = {
  canvas: 0,
  hud: 10,
  joystick: 20,
  overlay: 30,
  modal: 40,
  toast: 50,
} as const;

export const shadow = {
  panel: "0 10px 30px rgba(0, 0, 0, 0.55)",
  floating: "0 14px 40px rgba(0, 0, 0, 0.65)",
  glow: (color: string) => `0 0 18px ${color}`,
} as const;

export const transition = {
  fast: "120ms ease-out",
  base: "200ms ease-out",
  slow: "320ms ease-out",
} as const;
