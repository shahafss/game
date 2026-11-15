import { defineComponent, onBeforeUnmount, ref, watch } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { useRunSession } from "@/composables/useRunSession"
import { useRunSync } from "@/composables/useRunSync"
import { itemNameWithLevel } from "@/components/game/itemNameWithLevel"
import { materialChipLinesOf } from "@/components/game/materialChip"
import { resultHeadingOf, SAVING_BADGE } from "@/components/game/resultHeading"
import type { ResultHeading } from "@/components/game/resultHeading"
import { formatStageTime } from "@/data/stageClock.rules"
import { getStageById } from "@/data/stages.config"
import {
  colors,
  fontSize,
  radius,
  shadow,
  spacing,
  transition,
  zIndex,
  rarityPalette,
} from "@/styles/tokens"
import { ItemOptionsList } from "@/components/meta/ItemOptionsList"

/**
 * RunResultModal — full-screen post-run summary.
 *
 * Shows itself when `useRunSync` publishes a new `lastRunResult`, `revealDelayMs` later (after a
 * death the hero's fall plays first, feature 017; 0 for a quit or a victory). While the end report is on its
 * way it shows a neutral saving badge and says "Saving your results…"; once the server answers it displays the server's numbers
 * (`RunResultDto`):
 *   - Time survived badge, level-up and unlocked stages
 *   - The run's loot (`RunResultDto.loot`, rarity-coloured items)
 *   - Gold and Diamond totals
 * The modal is display-only: the server granted everything, and no user action here grants
 * currency. "unavailable" (the report was deferred) hides it: useRunSync already went back to the
 * lobby.
 */
export const RunResultModal = defineComponent({
  name: "RunResultModal",
  setup() {
    const bridge = useBridge()
    const runSession = useRunSession()
    const { lastRunResult } = useRunSync()
    const visible = ref(false)

    // The reveal timer of the newest result; the saving -> saved change keeps its seq, so it does
    // not restart it.
    let revealTimer: ReturnType<typeof setTimeout> | null = null
    const clearRevealTimer = (): void => {
      if (revealTimer === null) return
      clearTimeout(revealTimer)
      revealTimer = null
    }

    watch(lastRunResult, (result, previous) => {
      if (result === null || result.seq === previous?.seq) return
      clearRevealTimer()
      if (result.revealDelayMs <= 0) {
        visible.value = true
        return
      }
      visible.value = false
      revealTimer = setTimeout(() => {
        revealTimer = null
        visible.value = true
      }, result.revealDelayMs)
    })

    // The deferred cmd:return-to-lobby of Return to Camp (feature 029): at most one at a time.
    let returnFrame: number | null = null
    const cancelReturnEmit = (): void => {
      if (returnFrame === null) return
      cancelAnimationFrame(returnFrame)
      returnFrame = null
    }

    onBeforeUnmount(() => {
      clearRevealTimer()
      cancelReturnEmit()
    })

    const emitReturnToLobby = (): void => {
      // A new run started meanwhile: stopping the scene now would kill it.
      if (runSession.inRun.value) return
      try {
        bridge.emit("cmd:return-to-lobby", {})
      } catch (err) {
        console.error("RunResultModal: cmd:return-to-lobby handler threw", err)
      }
    }

    const handleContinue = (): void => {
      visible.value = false
      // Reset Vue run state first so the lobby is shown right away.
      runSession.endRun()
      // Feature 029: stop the RunScene only after the lobby has been drawn (two animation
      // frames), so the scene teardown never delays the lobby.
      cancelReturnEmit()
      returnFrame = requestAnimationFrame(() => {
        returnFrame = requestAnimationFrame(() => {
          returnFrame = null
          emitReturnToLobby()
        })
      })
    }

    const rarityLabel: Record<string, string> = {
      common: "Common",
      uncommon: "Uncommon",
      rare: "Rare",
      epic: "Epic",
      legendary: "Legendary",
    }

    return () => {
      const published = lastRunResult.value
      if (!visible.value || published === null || published.phase === "unavailable") return null

      if (published.phase === "saving" || published.result === null) {
        return (
          <div class={overlayStyle} data-testid="run-result-modal">
            <div class={panelStyle}>
              <div class={headerStyle}>
                <div class={badgeStyleOf.saving} data-testid="run-result-badge" data-tone="saving">
                  {SAVING_BADGE}
                </div>
                <p class={savingStyle} role="status" data-testid="run-result-saving">
                  Saving your results…
                </p>
              </div>
            </div>
          </div>
        )
      }

      const dto = published.result
      // Feature 033: the header follows the server's outcome, never the device's guess.
      const heading = resultHeadingOf(dto.outcome)
      const timeSurvived = formatStageTime(dto.stageTimeMs)
      const items = dto.loot.items
      // The run's gold: what the claims granted plus the kill gold the server paid at the end.
      const gold = dto.loot.gold + dto.killGold
      const diamonds = dto.loot.diamonds
      // A result stored before feature 012 has no materials map (a repeated end request returns it).
      const materials = dto.loot.materials ?? {}
      // One chip per scroll rank earned, in rank order, then the stones (shared with the pause overlay).
      const materialLines = materialChipLinesOf(materials)
      const scrollLines = materialLines
        .filter((line) => line.kind === "scroll")
        .map((line) => ({ ...line, testId: `result-${line.id.replace("_", "-")}` }))
      const enhancementStoneLine = materialLines.find((line) => line.id === "enhancement_stone")
      const purityStoneLine = materialLines.find((line) => line.id === "purity_stone")
      // One passive point per level gained, for that hero (feature 014).
      const passivePointsEarned = dto.passivePointsEarned
      const levelUpTo = dto.levelAfter > dto.levelBefore ? dto.levelAfter : null
      const unlocked = dto.newlyUnlockedStageIds.map(
        (stageId) => getStageById(stageId)?.name ?? stageId
      )

      return (
        <div class={overlayStyle} data-testid="run-result-modal">
          <div class={panelStyle}>
            {/* ── Header ── */}
            <div class={headerStyle}>
              <div
                class={badgeStyleOf[heading.tone]}
                data-testid="run-result-badge"
                data-tone={heading.tone}
              >
                {heading.badge}
              </div>
              <h2 class={titleStyle} data-testid="run-result-title">
                {heading.title}
              </h2>

              <div class={summaryRowStyle}>
                <div class={timeBadgeStyle}>
                  <span class={timeLabelStyle}>Time Survived</span>
                  <span class={timeValueStyle} data-testid="result-time">
                    {timeSurvived}
                  </span>
                </div>
                <div class={timeBadgeStyle}>
                  <span class={timeLabelStyle}>Kills</span>
                  <span class={timeValueStyle} data-testid="result-kills">
                    {published.kills}
                  </span>
                </div>
              </div>
            </div>

            {/* ── Hero XP (feature 014): the share is shown only when below 100% ── */}
            {dto.heroXp > 0 && (
              <span class={xpLineStyle} data-testid="run-result-xp">
                {`+${dto.heroXp} XP`}
                {dto.xpFactor < 1 ? ` (${Math.round(dto.xpFactor * 100)}%)` : ""}
              </span>
            )}

            {/* ── Level up ── */}
            {levelUpTo !== null && (
              <div class={levelUpSectionStyle} data-testid="run-result-level-up">
                <span class={levelUpLabelStyle}>Level up!</span>
                <span class={levelUpValueStyle} data-testid="run-result-new-level">
                  Lv.{levelUpTo}
                </span>
                <span class={levelUpLineStyle} data-testid="run-result-level-line">
                  Level {dto.levelBefore} → {dto.levelAfter}
                  {passivePointsEarned > 0 &&
                    ` · +${passivePointsEarned} passive ${passivePointsEarned === 1 ? "point" : "points"}`}
                </span>
              </div>
            )}

            {/* ── Loot summary ── */}
            <div class={sectionStyle}>
              <h3 class={sectionTitleStyle}>Loot Collected</h3>

              {/* Currency row */}
              <div class={currencyRowStyle} data-testid="run-result-currency-row">
                <div class={currencyChipStyle(colors.gold)}>
                  <span class={currencyIconStyle}>⚙</span>
                  <span class={currencyValueStyle}>{gold}</span>
                  <span class={currencyLabelStyle}>Gold</span>
                </div>
                <div class={currencyChipStyle(colors.diamond)}>
                  <span class={currencyIconStyle}>◆</span>
                  <span class={currencyValueStyle}>{diamonds}</span>
                  <span class={currencyLabelStyle}>Diamonds</span>
                </div>
                {scrollLines.map((line) => (
                  <div
                    key={line.id}
                    class={currencyChipStyle(line.color)}
                    data-testid={line.testId}
                  >
                    <span class={currencyIconStyle}>{line.icon}</span>
                    <span class={currencyLabelStyle}>
                      {line.label} ×{line.count}
                    </span>
                  </div>
                ))}
                {enhancementStoneLine && (
                  <div
                    class={currencyChipStyle(enhancementStoneLine.color)}
                    data-testid="run-result-stones"
                  >
                    <span class={currencyIconStyle}>{enhancementStoneLine.icon}</span>
                    <span class={currencyLabelStyle}>
                      {enhancementStoneLine.label} ×{enhancementStoneLine.count}
                    </span>
                  </div>
                )}
                {purityStoneLine && (
                  <div
                    class={currencyChipStyle(purityStoneLine.color)}
                    data-testid="run-result-purity"
                  >
                    <span class={currencyIconStyle}>{purityStoneLine.icon}</span>
                    <span class={currencyLabelStyle}>
                      {purityStoneLine.label} ×{purityStoneLine.count}
                    </span>
                  </div>
                )}
              </div>

              {/* Items */}
              {items.length > 0 ? (
                <div class={itemsGridStyle} data-testid="run-result-items">
                  {items.map((item, i) => {
                    const pal = rarityPalette[item.rarity]
                    return (
                      <div key={`${item.id}-${i}`} class={itemCardStyle(pal.bg, pal.glow)}>
                        <span class={itemRarityStyle(pal.fg)}>{rarityLabel[item.rarity]}</span>
                        <span class={itemNameStyle} data-testid="run-result-item-name">
                          {itemNameWithLevel(item)}
                        </span>
                        <span class={itemSlotStyle}>{item.slot}</span>
                        <ItemOptionsList options={item.dropOptions} variant="drop" />
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p class={emptyLootStyle}>No items found — defeat bosses to earn loot!</p>
              )}
            </div>

            {dto.capped && (
              <p class={cappedStyle} role="status" data-testid="run-result-capped">
                This run couldn't be fully verified.
              </p>
            )}

            {/* ── Newly unlocked stages ── */}
            {unlocked.length > 0 && (
              <div class={unlockedSectionStyle}>
                <h3 class={sectionTitleStyle}>New Stage Unlocked!</h3>
                {unlocked.map((name) => (
                  <div key={name} class={unlockedStageStyle}>
                    <span>⚔</span>
                    <span>{name}</span>
                  </div>
                ))}
              </div>
            )}

            {/* ── CTA ── */}
            <button
              type="button"
              class={continueButtonStyle}
              onClick={handleContinue}
              data-testid="run-result-return"
            >
              Return to Camp
            </button>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
  display: "flex",
  justifyContent: "center",
  background: "rgba(8, 4, 2, 0.93)",
  backdropFilter: "blur(0.375rem)",
  padding: spacing.lg,
  overflowY: "auto",
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "32.5rem",
  // Auto margins centre the panel but never push a tall panel's top above the overlay (unlike
  // alignItems: center), so the title stays reachable and the overlay scrolls instead.
  margin: "auto",
  padding: spacing.xxl,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  boxShadow: shadow.floating,
})

const headerStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.md,
  textAlign: "center",
  width: "100%",
})

const savingStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 700,
  color: colors.parchment,
})

const cappedStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.warning,
  textAlign: "center",
})

const defeatedBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: `linear-gradient(135deg, #6b0f0f, #a01b1b)`,
  // Same width as the saving and surrender badges, so the header does not shift when they swap.
  border: "0.125rem solid transparent",
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: "#ffcccc",
  boxShadow: `0 0 1.25rem rgba(160, 27, 27, 0.5)`,
  textTransform: "uppercase" as const,
})

const victoryBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: `linear-gradient(135deg, #8b4f10, ${colors.gold})`,
  // Same width as the saving and surrender badges, so the header does not shift when they swap.
  border: "0.125rem solid transparent",
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: colors.stoneDark,
  boxShadow: `0 0 1.5rem rgba(212, 165, 72, 0.6)`,
  textTransform: "uppercase" as const,
})

const surrenderBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: colors.parchment,
  textTransform: "uppercase" as const,
})

const savingBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: "rgba(0, 0, 0, 0.3)",
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: colors.textDim,
  textTransform: "uppercase" as const,
})

// Typed on every tone, so a new tone fails the type check until it has a badge style.
const badgeStyleOf: Record<ResultHeading["tone"] | "saving", string> = {
  victory: victoryBadgeStyle,
  defeat: defeatedBadgeStyle,
  surrender: surrenderBadgeStyle,
  saving: savingBadgeStyle,
}

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 0.125rem 1rem rgba(212, 165, 72, 0.4)`,
})

const summaryRowStyle = css({
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  gap: spacing.md,
})

const timeBadgeStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xxs,
  padding: `${spacing.md} ${spacing.xl}`,
  background: `linear-gradient(135deg, rgba(212,165,72,0.15), rgba(212,165,72,0.05))`,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  minWidth: "8.75rem",
})

const timeLabelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  letterSpacing: "0.1em",
  textTransform: "uppercase" as const,
  fontWeight: 600,
})

const timeValueStyle = css({
  fontSize: fontSize.hero,
  fontWeight: 900,
  color: colors.gold,
  lineHeight: 1,
  textShadow: shadow.glow(colors.accentSoft),
})

const levelUpSectionStyle = css({
  display: "flex",
  flexWrap: "wrap" as const,
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.md,
  width: "100%",
  padding: `${spacing.md} ${spacing.lg}`,
  background: `linear-gradient(135deg, rgba(110,167,74,0.2), rgba(110,167,74,0.06))`,
  border: `0.125rem solid rgba(110,167,74,0.5)`,
  borderRadius: radius.lg,
})

const levelUpLabelStyle = css({
  fontSize: fontSize.sm,
  fontWeight: 900,
  letterSpacing: "0.15em",
  textTransform: "uppercase" as const,
  color: "#8fd35f",
})

const levelUpValueStyle = css({
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.text,
})

const levelUpLineStyle = css({
  flexBasis: "100%",
  textAlign: "center" as const,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.textMuted,
})

const xpLineStyle = css({
  textAlign: "center" as const,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.textMuted,
})

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  width: "100%",
})

const sectionTitleStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase" as const,
  borderBottom: `0.125rem solid ${colors.border}`,
  paddingBottom: spacing.sm,
})

const currencyRowStyle = css({
  display: "flex",
  // Gold, diamonds, the scroll ranks and the stones are up to eight chips: they wrap on a phone
  // instead of being clipped on both sides (feature 025 T028).
  flexWrap: "wrap",
  gap: spacing.md,
  justifyContent: "center",
})

const currencyChipStyle = (color: string) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.xs,
    padding: `${spacing.sm} ${spacing.lg}`,
    background: `rgba(0,0,0,0.3)`,
    border: `0.125rem solid ${color}44`,
    borderRadius: radius.pill,
    minWidth: "6.875rem",
    justifyContent: "center",
  })

const currencyIconStyle = css({
  fontSize: fontSize.md,
})

const currencyValueStyle = css({
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.text,
})

const currencyLabelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  textTransform: "uppercase" as const,
  letterSpacing: "0.08em",
})

const itemsGridStyle = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(8.75rem, 1fr))",
  gap: spacing.sm,
  // A long list scrolls inside the section instead of growing the whole modal past the screen.
  maxHeight: "min(18rem, 40vh)",
  overflowY: "auto",
  overscrollBehavior: "contain",
})

const itemCardStyle = (bg: string, glow: string) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.xxs,
    padding: spacing.md,
    background: bg,
    border: `0.125rem solid ${glow}`,
    borderRadius: radius.md,
    boxShadow: `0 0 0.5rem ${glow}`,
  })

const itemRarityStyle = (fg: string) =>
  css({
    fontSize: "0.625rem",
    fontWeight: 900,
    letterSpacing: "0.18em",
    color: fg,
    textTransform: "uppercase" as const,
    opacity: 0.9,
  })

const itemNameStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.text,
  textTransform: "capitalize" as const,
  lineHeight: 1.3,
})

const itemSlotStyle = css({
  fontSize: "0.625rem",
  color: colors.textDim,
  textTransform: "uppercase" as const,
  letterSpacing: "0.1em",
})

const emptyLootStyle = css({
  fontSize: fontSize.sm,
  color: colors.textDim,
  textAlign: "center",
  padding: spacing.lg,
  fontStyle: "italic",
})

const unlockedSectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  width: "100%",
  padding: spacing.md,
  background: `rgba(110,167,74,0.1)`,
  border: `0.125rem solid rgba(110,167,74,0.4)`,
  borderRadius: radius.lg,
})

const unlockedStageStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: "#6ea74a",
  letterSpacing: "0.06em",
})

const continueButtonStyle = css({
  padding: `${spacing.md} ${spacing.xxxl}`,
  background: `linear-gradient(135deg, #6b3a0f, ${colors.gold})`,
  borderRadius: radius.pill,
  fontSize: fontSize.sm,
  fontWeight: 900,
  letterSpacing: "0.12em",
  textTransform: "uppercase" as const,
  color: colors.stoneDark,
  cursor: "pointer",
  boxShadow: `0 0 1.5rem rgba(212, 165, 72, 0.4)`,
  transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
  "&:hover": {
    transform: "translateY(-0.125rem)",
    boxShadow: `0 0 2.25rem rgba(212, 165, 72, 0.6)`,
  },
  "&:active": {
    transform: "translateY(0)",
  },
})
