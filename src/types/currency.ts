export type CurrencyKind = "gold" | "diamonds";

export interface CurrencyDelta {
  gold?: number;
  diamonds?: number;
}

export const zeroCurrencyDelta = (): Required<CurrencyDelta> => ({
  gold: 0,
  diamonds: 0,
});

export const addCurrencyDelta = (
  a: CurrencyDelta,
  b: CurrencyDelta,
): Required<CurrencyDelta> => ({
  gold: (a.gold ?? 0) + (b.gold ?? 0),
  diamonds: (a.diamonds ?? 0) + (b.diamonds ?? 0),
});
