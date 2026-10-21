export type CurrencyKind = "gold" | "diamonds"

export interface CurrencyDelta {
  gold?: number
  diamonds?: number
  rareScrolls?: number
  /** Enhancement Stones (feature 011). */
  enhancementStones?: number
  /** Purity Stones (feature 011). */
  purityStones?: number
}

export const zeroCurrencyDelta = (): Required<CurrencyDelta> => ({
  gold: 0,
  diamonds: 0,
  rareScrolls: 0,
  enhancementStones: 0,
  purityStones: 0,
})

export const addCurrencyDelta = (a: CurrencyDelta, b: CurrencyDelta): Required<CurrencyDelta> => ({
  gold: (a.gold ?? 0) + (b.gold ?? 0),
  diamonds: (a.diamonds ?? 0) + (b.diamonds ?? 0),
  rareScrolls: (a.rareScrolls ?? 0) + (b.rareScrolls ?? 0),
  enhancementStones: (a.enhancementStones ?? 0) + (b.enhancementStones ?? 0),
  purityStones: (a.purityStones ?? 0) + (b.purityStones ?? 0),
})
