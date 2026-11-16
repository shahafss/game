/** Shared percent formatting for stat displays (feature 035): one rounding rule everywhere. */

/** 1.25 -> "125%", 0.12 -> "12%". */
export const formatPercent = (value: number): string => `${Math.round(value * 100)}%`

/** 0.25 -> "+25%", -0.05 -> "-5%", 0 -> "+0%". */
export const formatSignedPercent = (value: number): string => {
  const percent = Math.round(value * 100)
  return `${percent >= 0 ? "+" : ""}${percent}%`
}
