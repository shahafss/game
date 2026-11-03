// feature 015 T002: the wave model's values, computed before the cut-over; never recomputed.
// Per stage, per hour of frontier play (50% wins, normal difficulty, full rate) unless noted. Rounded to
// 4 significant digits. The model is tests/unit/data/helpers/frontierModel.ts (feature 013/014).

export interface PacingBaseline {
  scrollsPerHour: number
  stonesPerHour: number
  purityPerHour: number
  heroXpPerHour: number
  /** Gear items per hour by tier. */
  gearPerHour: { common: number; uncommon: number; rare: number; epic: number; legendary: number }
  /** Boss-chest gold and diamonds per hour; information only (plan review W5). */
  chestPerHour: {
    normal: { gold: number; diamonds: number }
    hard: { gold: number; diamonds: number }
  }
}

export const PACING_BASELINE: Readonly<Record<number, PacingBaseline>> = {
  1: {
    scrollsPerHour: 1.568,
    stonesPerHour: 0.9585,
    purityPerHour: 0.1917,
    heroXpPerHour: 13640,
    gearPerHour: {
      common: 82.57,
      uncommon: 0,
      rare: 0,
      epic: 0,
      legendary: 0,
    },
    chestPerHour: {
      normal: { gold: 3600, diamonds: 65.45 },
      hard: { gold: 18000, diamonds: 327.3 },
    },
  },
  10: {
    scrollsPerHour: 5.944,
    stonesPerHour: 3.632,
    purityPerHour: 0.7267,
    heroXpPerHour: 13630,
    gearPerHour: {
      common: 61.28,
      uncommon: 41.39,
      rare: 0,
      epic: 0,
      legendary: 0,
    },
    chestPerHour: {
      normal: { gold: 3328, diamonds: 60.5 },
      hard: { gold: 16640, diamonds: 302.5 },
    },
  },
  20: {
    scrollsPerHour: 10.85,
    stonesPerHour: 6.628,
    purityPerHour: 1.326,
    heroXpPerHour: 13640,
    gearPerHour: {
      common: 0,
      uncommon: 91.56,
      rare: 66.67,
      epic: 0,
      legendary: 0,
    },
    chestPerHour: {
      normal: { gold: 2729, diamonds: 49.61 },
      hard: { gold: 13640, diamonds: 248.1 },
    },
  },
  30: {
    scrollsPerHour: 13.23,
    stonesPerHour: 8.086,
    purityPerHour: 1.618,
    heroXpPerHour: 13640,
    gearPerHour: {
      common: 0,
      uncommon: 0,
      rare: 183.4,
      epic: 31.08,
      legendary: 0,
    },
    chestPerHour: {
      normal: { gold: 7058, diamonds: 133.8 },
      hard: { gold: 22990, diamonds: 431.7 },
    },
  },
  40: {
    scrollsPerHour: 15.25,
    stonesPerHour: 9.32,
    purityPerHour: 1.864,
    heroXpPerHour: 13640,
    gearPerHour: {
      common: 0,
      uncommon: 0,
      rare: 128.3,
      epic: 147.1,
      legendary: 0,
    },
    chestPerHour: {
      normal: { gold: 6108, diamonds: 116 },
      hard: { gold: 19520, diamonds: 367.2 },
    },
  },
  50: {
    scrollsPerHour: 17.19,
    stonesPerHour: 10.5,
    purityPerHour: 2.101,
    heroXpPerHour: 13630,
    gearPerHour: {
      common: 0,
      uncommon: 0,
      rare: 28.13,
      epic: 282.4,
      legendary: 0.2189,
    },
    chestPerHour: {
      normal: { gold: 9973, diamonds: 193.8 },
      hard: { gold: 28270, diamonds: 542.2 },
    },
  },
}

/** Minutes to the first Low scroll on stage 1. */
export const BASELINE_MINUTES_TO_FIRST_LOW_SCROLL = 45.01

/** The four 013 day-anchors (days). */
export const BASELINE_DAY_ANCHORS = {
  stage5LowTo10: 9.327,
  stage5LowTo15: 79.62,
  stage20MediumTo15: 91.46,
  stage50HighTo15: 70.38,
} as const
