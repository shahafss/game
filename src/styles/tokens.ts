import type { Rarity } from "@/types/item";

export const colors = {
  bg: "#050510",
  bgElevated: "#0f0f22",
  bgPanel: "rgba(20, 20, 40, 0.85)",
  border: "rgba(255, 255, 255, 0.08)",
  borderStrong: "rgba(255, 255, 255, 0.18)",
  text: "#f5f5f7",
  textMuted: "rgba(245, 245, 247, 0.62)",
  textDim: "rgba(245, 245, 247, 0.38)",
  accent: "#7c5cff",
  accentSoft: "rgba(124, 92, 255, 0.2)",
  danger: "#ff5c7a",
  success: "#4ade80",
  warning: "#ffb020",
  gold: "#ffcf4d",
  diamond: "#6fd1ff",
  hp: "#ff5c7a",
  xp: "#6fd1ff",
} as const;

export const rarityPalette: Record<Rarity, { fg: string; bg: string; glow: string }> = {
  common: { fg: "#c4c4cf", bg: "rgba(120, 120, 140, 0.18)", glow: "rgba(120, 120, 140, 0.35)" },
  uncommon: { fg: "#4ade80", bg: "rgba(74, 222, 128, 0.14)", glow: "rgba(74, 222, 128, 0.35)" },
  rare: { fg: "#6fd1ff", bg: "rgba(111, 209, 255, 0.14)", glow: "rgba(111, 209, 255, 0.4)" },
  epic: { fg: "#c084fc", bg: "rgba(192, 132, 252, 0.16)", glow: "rgba(192, 132, 252, 0.45)" },
  legendary: { fg: "#ffcf4d", bg: "rgba(255, 207, 77, 0.18)", glow: "rgba(255, 207, 77, 0.55)" },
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
  panel: "0 10px 30px rgba(0, 0, 0, 0.45)",
  floating: "0 14px 40px rgba(0, 0, 0, 0.55)",
  glow: (color: string) => `0 0 18px ${color}`,
} as const;

export const transition = {
  fast: "120ms ease-out",
  base: "200ms ease-out",
  slow: "320ms ease-out",
} as const;
