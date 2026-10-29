/**
 * Cumulative hero XP for the levels the E2E specs use (feature 014). Cypress's bundler can't
 * resolve the `@/` alias that `src/data/heroes.config.ts` imports through, so the totals are named
 * constants here; `tests/unit/data/cypressHeroXp.spec.ts` checks them against `xpForLevel`.
 */
export const XP_FOR_LEVEL_2 = 110
export const XP_FOR_LEVEL_4 = 550
export const XP_FOR_LEVEL_8 = 4440

/** Hero XP of a surrendered run that reached 01:00 of stage time (`heroXpForRun(60_000, false)`). */
export const HERO_XP_FOR_ONE_MINUTE = 155
/** The stage time a spec jumps to so a surrender earns `HERO_XP_FOR_ONE_MINUTE`. */
export const ONE_MINUTE_MS = 60_000
