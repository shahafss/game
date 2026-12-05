export type HealKind = "meat" | "elixir"

/** One timed entry of a stage's heal schedule (stage time in ms). */
export interface HealEntry {
  atMs: number
  kind: HealKind
}
