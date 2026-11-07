import { defineComponent, ref, onMounted, onBeforeUnmount } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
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
import type { SkillCard } from "@/types/skills"

/**
 * Entrance delay of the level-up cards (FR-030): the XP bar flashes for this long first, and a
 * stray tap during the flash cannot pick a card.
 */
export const LEVEL_UP_FLASH_MS = 250

/**
 * LevelUpModal — appears as a full-screen overlay when `run:levelup-offer`
 * fires. Renders three rarity-themed skill cards. Clicking a card emits
 * `cmd:select-levelup-card`, which tells LevelUpDirector to apply the
 * effect and resume the paused Phaser scene.
 *
 * The scene is paused when this modal is visible, so the background canvas
 * shows the frozen last-frame (intentional "game-pause" aesthetic).
 */
export const LevelUpModal = defineComponent({
  name: "LevelUpModal",
  setup() {
    const bridge = useBridge()
    const visible = ref(false)
    const cards = ref<SkillCard[]>([])
    // Feature 028 (FR-022): the skill chest screen shows the applied upgrades, display only.
    const chestMode = ref(false)
    const hoveredKey = ref<string | null>(null)

    let entranceTimer: ReturnType<typeof setTimeout> | null = null

    const clearEntranceTimer = (): void => {
      if (entranceTimer === null) return
      clearTimeout(entranceTimer)
      entranceTimer = null
    }

    onMounted(() => {
      bridge.on("run:levelup-offer", (event) => {
        // The cards show up after the flash; a newer offer restarts the wait.
        clearEntranceTimer()
        chestMode.value = false
        cards.value = event.cards
        entranceTimer = setTimeout(() => {
          entranceTimer = null
          visible.value = true
        }, LEVEL_UP_FLASH_MS)
      })

      // The chest screen is shown at once: the upgrades are already applied.
      bridge.on("run:skill-chest-opened", (event) => {
        clearEntranceTimer()
        chestMode.value = true
        cards.value = event.upgrades
        visible.value = true
      })
    })

    onBeforeUnmount(clearEntranceTimer)

    const handlePick = (cardKey: string): void => {
      visible.value = false
      bridge.emit("cmd:select-levelup-card", { cardKey })
    }

    const handleCloseChest = (): void => {
      visible.value = false
      chestMode.value = false
      bridge.emit("cmd:close-skill-chest", {})
    }

    const rarityLabel: Record<string, string> = {
      common: "Common",
      uncommon: "Uncommon",
      rare: "Rare",
      epic: "Epic",
      legendary: "Legendary",
    }

    /** Chest mode: the same card look, but plain boxes (no pick) and one Continue button. */
    const renderChest = () => (
      <div class={overlayStyle} data-testid="skill-chest-modal">
        <div class={panelStyle}>
          <div class={headerStyle}>
            <div class={levelBadgeStyle}>✦ BOSS REWARD</div>
            <h2 class={titleStyle}>Skill Chest</h2>
            <p class={subtitleStyle}>Your skills grew stronger</p>
          </div>

          <div class={cardsRowStyle}>
            {cards.value.map((card, index) => {
              const pal = rarityPalette[card.rarity]
              return (
                <div
                  key={`${card.cardKey}-${index}`}
                  class={chestCardStyle(pal.bg, pal.glow, card.isMega)}
                  data-testid={`skill-chest-card-${card.cardKey}-${index}`}
                >
                  {card.isMega && <div class={megaBannerStyle}>✦ MEGA EVOLUTION</div>}
                  <span class={rarityBadgeStyle(pal.fg)}>
                    {rarityLabel[card.rarity] ?? card.rarity}
                  </span>
                  <div class={iconOrbStyle(pal.glow, false, card.isMega)} />
                  {card.skillKind !== "fallback" && card.maxLevel > 1 && (
                    <div class={levelPipsRowStyle}>
                      {Array.from({ length: card.maxLevel }).map((_, pipIndex) => (
                        <div
                          key={pipIndex}
                          data-testid="card-pip"
                          data-filled={pipIndex < card.level ? "true" : "false"}
                          class={levelPipStyle(pipIndex < card.level, pal.fg, card.isMega)}
                        />
                      ))}
                    </div>
                  )}
                  <span class={cardTitleStyle(pal.fg, card.isMega)}>{card.title}</span>
                  {card.pairedActiveTitle && (
                    <span class={pairsWithStyle} data-testid="card-pairs-with">
                      Pairs with {card.pairedActiveTitle}
                    </span>
                  )}
                  <p class={cardDescStyle}>{card.description}</p>
                </div>
              )
            })}
          </div>

          <button
            type="button"
            class={continueBtnStyle}
            onClick={handleCloseChest}
            data-testid="skill-chest-continue"
          >
            Continue
          </button>
        </div>
      </div>
    )

    return () => {
      if (!visible.value) return null

      if (chestMode.value) return renderChest()

      return (
        <div class={overlayStyle} data-testid="levelup-modal">
          <div class={panelStyle}>
            {/* Header */}
            <div class={headerStyle}>
              <div class={levelBadgeStyle}>⚔ LEVEL UP</div>
              <h2 class={titleStyle}>Choose Your Power</h2>
              <p class={subtitleStyle}>Choose a skill to grow stronger</p>
            </div>

            {/* Cards */}
            <div class={cardsRowStyle}>
              {cards.value.map((card, index) => {
                const pal = rarityPalette[card.rarity]
                // Hover and keys use the card id: an offer can hold two fallback_heal cards.
                const hovered = hoveredKey.value === card.id
                // The first card of a key keeps the plain test id (the Cypress helpers use it);
                // a repeat of the same key gets its index.
                const isRepeat =
                  cards.value.findIndex((other) => other.cardKey === card.cardKey) !== index
                return (
                  <button
                    key={card.id}
                    type="button"
                    class={cardStyle(pal.bg, pal.glow, hovered, card.isMega)}
                    onMouseenter={() => {
                      hoveredKey.value = card.id
                    }}
                    onMouseleave={() => {
                      hoveredKey.value = null
                    }}
                    onClick={() => handlePick(card.cardKey)}
                    data-testid={
                      isRepeat
                        ? `levelup-card-${card.cardKey}-${index}`
                        : `levelup-card-${card.cardKey}`
                    }
                  >
                    {/* Mega Evolution banner */}
                    {card.isMega && <div class={megaBannerStyle}>✦ MEGA EVOLUTION</div>}

                    {/* Rarity badge */}
                    <span class={rarityBadgeStyle(pal.fg)}>
                      {rarityLabel[card.rarity] ?? card.rarity}
                    </span>

                    {/* Icon orb */}
                    <div class={iconOrbStyle(pal.glow, hovered, card.isMega)} />

                    {/* Level pip row: every skill (passives too), never a fallback card */}
                    {card.skillKind !== "fallback" && card.maxLevel > 1 && (
                      <div class={levelPipsRowStyle}>
                        {Array.from({ length: card.maxLevel }).map((_, idx) => (
                          <div
                            key={idx}
                            data-testid="card-pip"
                            data-filled={idx < card.level ? "true" : "false"}
                            class={levelPipStyle(idx < card.level, pal.fg, card.isMega)}
                          />
                        ))}
                      </div>
                    )}

                    {/* Title */}
                    <span class={cardTitleStyle(pal.fg, card.isMega)}>{card.title}</span>

                    {/* Passive cards name the active they pair with */}
                    {card.pairedActiveTitle && (
                      <span class={pairsWithStyle} data-testid="card-pairs-with">
                        Pairs with {card.pairedActiveTitle}
                      </span>
                    )}

                    {/* Description */}
                    <p class={cardDescStyle}>{card.description}</p>

                    {/* Bottom CTA hint */}
                    <span class={ctaStyle(pal.glow, hovered)}>Tap to Select</span>
                  </button>
                )
              })}
            </div>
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
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(8, 5, 2, 0.9)",
  backdropFilter: "blur(0.375rem)",
  padding: spacing.lg,
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "40rem",
})

const headerStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.sm,
  textAlign: "center",
})

const levelBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: `linear-gradient(135deg, #6b3a0f, ${colors.gold})`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: colors.stoneDark,
  boxShadow: `0 0 1.25rem rgba(212, 165, 72, 0.5)`,
  textTransform: "uppercase",
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 0.125rem 1rem rgba(212, 165, 72, 0.45)`,
})

const subtitleStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textMuted,
})

const cardsRowStyle = css({
  display: "flex",
  gap: spacing.md,
  width: "100%",
  justifyContent: "center",
  flexWrap: "wrap",
})

const rarityBadgeStyle = (fg: string) =>
  css({
    fontSize: "0.625rem",
    fontWeight: 900,
    letterSpacing: "0.18em",
    color: fg,
    textTransform: "uppercase",
    opacity: 0.9,
  })

const cardDescStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  lineHeight: 1.6,
  margin: 0,
  flexGrow: 1,
})

const pairsWithStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.textMuted,
  lineHeight: 1.3,
  margin: 0,
})

const ctaStyle = (glow: string, hovered: boolean) =>
  css({
    fontSize: "0.625rem",
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    color: hovered ? glow : "transparent",
    transition: `color ${transition.fast}`,
    fontWeight: 700,
    marginTop: spacing.xs,
    textShadow: hovered ? shadow.glow(glow) : "none",
  })

// ─── Levelling additions ──────────────────────────────────────────────────────

const megaBannerStyle = css({
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  padding: "0.25rem 0",
  background: `linear-gradient(90deg, #7b00ff, #ff00cc, #7b00ff)`,
  backgroundSize: "200% 100%",
  fontSize: "0.625rem",
  fontWeight: 900,
  letterSpacing: "0.22em",
  textTransform: "uppercase",
  color: "#fff",
  textAlign: "center",
  textShadow: "0 0 0.5rem rgba(255,255,255,0.8)",
  borderRadius: `${radius.lg} ${radius.lg} 0 0`,
  animation: "none",
  zIndex: 1,
})

const levelPipsRowStyle = css({
  display: "flex",
  gap: "0.375rem",
  alignItems: "center",
  justifyContent: "center",
})

const levelPipStyle = (filled: boolean, color: string, isMega: boolean) =>
  css({
    width: "0.625rem",
    height: "0.625rem",
    borderRadius: "50%",
    background: filled
      ? isMega
        ? `radial-gradient(circle, #fff 0%, ${color} 60%)`
        : color
      : "rgba(255,255,255,0.1)",
    border: `0.125rem solid ${filled ? color : "rgba(255,255,255,0.2)"}`,
    boxShadow: filled && isMega ? `0 0 0.5rem ${color}` : "none",
    transition: `background ${transition.fast}`,
  })

const cardStyle = (bg: string, glow: string, hovered: boolean, isMega = false) =>
  css({
    flex: "1 1 10rem",
    maxWidth: "12rem",
    minHeight: "13.75rem",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: spacing.sm,
    padding: isMega ? `1.75rem ${spacing.lg} ${spacing.lg}` : spacing.lg,
    background: hovered
      ? `linear-gradient(160deg, ${bg}, rgba(36,25,15,0.95))`
      : `linear-gradient(160deg, ${bg}, rgba(26,16,8,0.98))`,
    border: `0.125rem solid ${hovered ? glow : `${glow.replace(/[\d.]+\)$/, "0.45)")}`}`,
    borderRadius: radius.lg,
    cursor: "pointer",
    transition: `all ${transition.base}`,
    transform: hovered ? "translateY(-0.5rem) scale(1.04)" : "none",
    boxShadow: isMega
      ? `0 0 2.5rem rgba(168,0,255,0.6), 0 0 0.75rem ${glow}, 0 0.75rem 2.25rem rgba(0,0,0,0.7)`
      : hovered
        ? `0 0 2rem ${glow}, 0 0.75rem 2.25rem rgba(0,0,0,0.7), inset 0 0.0625rem 0 rgba(255,255,255,0.08)`
        : `0 0 0.625rem ${glow.replace(/[\d.]+\)$/, "0.3)")}, 0 0.25rem 1rem rgba(0,0,0,0.55)`,
    position: "relative",
    overflow: "hidden",
    textAlign: "center",
    "&::before": {
      content: '""',
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      height: "0.125rem",
      background: `linear-gradient(90deg, transparent 0%, ${glow} 50%, transparent 100%)`,
      opacity: hovered ? 1 : 0.5,
    },
    "&::after": {
      content: '""',
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: "2.5rem",
      background: `linear-gradient(0deg, ${bg.replace(/[\d.]+\)$/, "0.25)")} 0%, transparent 100%)`,
      pointerEvents: "none",
    },
  })

const cardTitleStyle = (fg: string, isMega = false) =>
  css({
    fontSize: isMega ? fontSize.md : fontSize.md,
    fontWeight: 700,
    color: fg,
    lineHeight: 1.3,
    margin: 0,
    textShadow: isMega ? `0 0 0.625rem ${fg}` : "none",
  })

const iconOrbStyle = (glow: string, hovered: boolean, isMega = false) =>
  css({
    width: isMega ? "3.75rem" : "3.25rem",
    height: isMega ? "3.75rem" : "3.25rem",
    borderRadius: "50%",
    flexShrink: 0,
    background: `radial-gradient(circle at 38% 38%, ${glow.replace(/[\d.]+\)$/, "0.9)")}, ${glow.replace(/[\d.]+\)$/, "0.15)")})`,
    border: `0.125rem solid ${glow}`,
    boxShadow: isMega
      ? `0 0 1.75rem ${glow}, 0 0 0.75rem rgba(168,0,255,0.6), inset 0 0 0.625rem ${glow.replace(/[\d.]+\)$/, "0.3)")}`
      : hovered
        ? `0 0 1.25rem ${glow}, inset 0 0 0.625rem ${glow.replace(/[\d.]+\)$/, "0.3)")}`
        : `0 0 0.625rem ${glow.replace(/[\d.]+\)$/, "0.4)")}`,
    transition: `box-shadow ${transition.fast}`,
  })

// ─── Skill chest mode (feature 028) ──────────────────────────────────────────

const chestCardStyle = (bg: string, glow: string, isMega: boolean) =>
  css({
    flex: "1 1 10rem",
    maxWidth: "12rem",
    minHeight: "13.75rem",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: spacing.sm,
    padding: isMega ? `1.75rem ${spacing.lg} ${spacing.lg}` : spacing.lg,
    background: `linear-gradient(160deg, ${bg}, rgba(26,16,8,0.98))`,
    border: `0.125rem solid ${glow.replace(/[\d.]+\)$/, "0.45)")}`,
    borderRadius: radius.lg,
    boxShadow: isMega
      ? `0 0 2.5rem rgba(168,0,255,0.6), 0 0 0.75rem ${glow}, 0 0.75rem 2.25rem rgba(0,0,0,0.7)`
      : `0 0 0.625rem ${glow.replace(/[\d.]+\)$/, "0.3)")}, 0 0.25rem 1rem rgba(0,0,0,0.55)`,
    position: "relative",
    overflow: "hidden",
    textAlign: "center",
  })

const continueBtnStyle = css({
  minWidth: "12rem",
  minHeight: "3rem",
  padding: `${spacing.sm} ${spacing.xl}`,
  background: `linear-gradient(135deg, #6b3a0f, ${colors.gold})`,
  border: "none",
  borderRadius: radius.pill,
  fontSize: fontSize.md,
  fontWeight: 900,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: colors.stoneDark,
  cursor: "pointer",
  boxShadow: `0 0 1.25rem rgba(212, 165, 72, 0.5)`,
  transform: "translateZ(0)",
})
