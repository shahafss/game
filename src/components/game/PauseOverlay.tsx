import { defineComponent, ref, computed, onMounted } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { useGameState } from "@/composables/useGameState"
import { restartRun } from "@/composables/useRunSync"
import { RunItemsList } from "@/components/game/RunItemsList"
import { RunMaterialsList } from "@/components/game/RunMaterialsList"
import { materialChipLinesOf } from "@/components/game/materialChip"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { rarityPalette } from "@/styles/tokens"
import { colors, fontSize, radius, shadow, spacing, transition, zIndex } from "@/styles/tokens"

interface AcquiredSkill {
  cardKey: string
  title: string
  description: string
  rarity: string
}

/**
 * PauseOverlay — always mounted, shows itself when run:paused fires.
 *
 * Tracks acquired skills via run:levelup-applied events so the skill
 * list persists across multiple pause sessions within a run.
 *
 * Buttons:
 *   Resume   → cmd:resume  (Phaser unpauses, overlay hides)
 *   Restart  → restartRun() (abandons the server run, starts a new one with a new seed)
 *   Surrender → cmd:end-run (ends run with current loot, returns to lobby)
 */
export const PauseOverlay = defineComponent({
  name: "PauseOverlay",
  setup() {
    const bridge = useBridge()
    const gameState = useGameState()
    const collectedItems = computed(() => gameState.state.activeRun?.collectedLoot?.items ?? [])
    const collectedMaterials = computed(
      () => gameState.state.activeRun?.collectedLoot?.materials ?? {}
    )
    // The same check the list uses, so the heading never shows above an empty list.
    const hasMaterials = computed(() => materialChipLinesOf(collectedMaterials.value).length > 0)
    const visible = ref(false)
    const acquiredSkills = ref<AcquiredSkill[]>([])

    // One chip per skill (feature 028): nothing is added for a fallback key, an unknown key or a
    // skill that already has a chip.
    const addSkillChip = (cardKey: string): void => {
      const def = getSkillDefinitionByKey(cardKey)
      if (!def || def.kind === "fallback") return
      if (acquiredSkills.value.some((skill) => skill.cardKey === def.cardKey)) return
      acquiredSkills.value.push({
        cardKey: def.cardKey,
        title: def.title,
        description: def.description,
        rarity: def.rarity,
      })
    }
    const restarting = ref(false)
    const restartError = ref<string | null>(null)

    onMounted(() => {
      bridge.on("run:paused", () => {
        visible.value = true
      })

      bridge.on("run:resumed", () => {
        visible.value = false
      })

      // Reset skill list when a fresh run starts.
      // On resume, skip the clear so the list isn't blanked before
      // run:skills-restored arrives to repopulate it.
      bridge.on("run:started", (e) => {
        visible.value = false
        if (!e.isResume) {
          acquiredSkills.value = []
        }
      })

      // Repopulate the skill list when resuming a saved run.
      // cardKeys is a flat array where multi-level picks repeat the key;
      // addSkillChip deduplicates so the pause screen shows one chip per unique skill.
      bridge.on("run:skills-restored", (e) => {
        acquiredSkills.value = []
        for (const key of e.cardKeys) addSkillChip(key)
      })

      // Track every skill card the player picks during the live run. A second pick of the same
      // skill raises its level and adds no chip; a fallback card is no skill.
      bridge.on("run:levelup-applied", (e) => {
        addSkillChip(e.cardKey)
      })

      bridge.on("run:ended", () => {
        visible.value = false
      })
    })

    const handleResume = (): void => {
      bridge.emit("cmd:resume", {})
    }

    const handleRestart = async (): Promise<void> => {
      if (restarting.value) return
      restarting.value = true
      restartError.value = null
      try {
        const outcome = await restartRun()
        if (!outcome.ok) {
          // The run goes on and stays paused: say why, and let the player resume or try again.
          restartError.value = outcome.message
          return
        }
        // The overlay is hidden by the `run:started` handler above.
        acquiredSkills.value = []
      } finally {
        restarting.value = false
      }
    }

    const handleSurrender = (): void => {
      visible.value = false
      acquiredSkills.value = []
      // cmd:end-run triggers RunScene.endRun() → run:ended → useRunSync reports it to the server
      // → RunResultModal displays it
      try {
        bridge.emit("cmd:end-run", {})
      } catch (err) {
        console.error("PauseOverlay: cmd:end-run handler threw", err)
      }
    }

    return () => {
      if (!visible.value) return null

      return (
        <div class={overlayStyle}>
          <div class={panelStyle}>
            {/* ── Header ── */}
            <div class={headerStyle}>
              <span class={pauseIconStyle}>⏸</span>
              <h2 class={titleStyle}>PAUSED</h2>
            </div>

            {/* ── Acquired Skills ── */}
            <div class={sectionStyle}>
              <h3 class={sectionTitleStyle}>Skills Acquired</h3>
              {acquiredSkills.value.length === 0 ? (
                <p class={emptySkillsStyle}>No skills yet — keep fighting!</p>
              ) : (
                <div class={skillsListStyle}>
                  {acquiredSkills.value.map((skill, i) => {
                    const pal =
                      rarityPalette[skill.rarity as keyof typeof rarityPalette] ??
                      rarityPalette.common
                    return (
                      <div key={`${skill.cardKey}-${i}`} class={skillRowStyle(pal.bg, pal.glow)}>
                        <span class={skillRarityDotStyle(pal.fg)} />
                        <div class={skillTextStyle}>
                          <span class={skillTitleStyle}>{skill.title}</span>
                          <span class={skillDescStyle}>{skill.description}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* ── Collected Items ── */}
            <div class={sectionStyle}>
              <h3 class={sectionTitleStyle}>Items Collected</h3>
              <RunItemsList
                items={collectedItems.value}
                emptyText="No items yet — keep exploring!"
              />
            </div>

            {/* ── Collected Materials (scrolls by rank, stones) ── */}
            {hasMaterials.value && (
              <div class={sectionStyle}>
                <h3 class={sectionTitleStyle}>Materials Collected</h3>
                <RunMaterialsList materials={collectedMaterials.value} />
              </div>
            )}

            {/* ── Actions ── */}
            <div class={actionsStyle}>
              <button
                type="button"
                class={resumeBtnStyle}
                onClick={handleResume}
                data-testid="pause-resume"
              >
                ▶ Resume
              </button>

              <button
                type="button"
                class={restartBtnStyle}
                onClick={handleRestart}
                data-testid="pause-restart"
              >
                ↺ Restart
              </button>
              {restartError.value !== null && (
                <p class={restartErrorStyle} role="alert" data-testid="pause-restart-error">
                  {restartError.value}
                </p>
              )}

              <button
                type="button"
                class={surrenderBtnStyle}
                onClick={handleSurrender}
                data-testid="pause-surrender"
              >
                🏳 Surrender
              </button>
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
  background: "rgba(8, 4, 2, 0.88)",
  backdropFilter: "blur(0.5rem)",
  padding: spacing.lg,
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "26.25rem",
  maxHeight: "100%",
  overflowY: "auto",
  padding: spacing.xxl,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  boxShadow: shadow.floating,
})

const headerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.md,
})

const pauseIconStyle = css({
  fontSize: "1.75rem",
  opacity: 0.8,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.2em",
  textShadow: `0 0.125rem 1rem rgba(212,165,72,0.35)`,
})

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const sectionTitleStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
  borderBottom: `0.125rem solid ${colors.border}`,
  paddingBottom: spacing.xs,
})

const emptySkillsStyle = css({
  fontSize: fontSize.sm,
  color: colors.textDim,
  textAlign: "center",
  padding: spacing.md,
  fontStyle: "italic",
})

const skillsListStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  maxHeight: "15rem",
  overflowY: "auto",
  paddingRight: spacing.xs,
})

const skillRowStyle = (bg: string, glow: string) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.md,
    padding: `${spacing.sm} ${spacing.md}`,
    background: bg,
    border: `0.125rem solid ${glow}`,
    borderRadius: radius.md,
    boxShadow: `0 0 0.375rem ${glow}`,
  })

const skillRarityDotStyle = (color: string) =>
  css({
    width: "0.5rem",
    height: "0.5rem",
    borderRadius: "50%",
    background: color,
    flexShrink: 0,
    boxShadow: `0 0 0.375rem ${color}`,
  })

const skillTextStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: "0.0625rem",
  minWidth: 0,
})

const skillTitleStyle = css({
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.text,
})

const skillDescStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  lineHeight: 1.3,
})

const actionsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const baseBtnStyle = css({
  width: "100%",
  padding: `${spacing.md} ${spacing.xl}`,
  borderRadius: radius.lg,
  fontSize: fontSize.sm,
  fontWeight: 900,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
  cursor: "pointer",
  transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
  "&:hover": { transform: "translateY(-0.125rem)" },
  "&:active": { transform: "translateY(0)" },
})

const resumeBtnStyle = css(baseBtnStyle, {
  background: `linear-gradient(135deg, #3a6b18, #6aa143)`,
  border: `0.125rem solid #6aa143`,
  color: "#e8f5d8",
  boxShadow: `0 0 0.875rem rgba(106,161,67,0.35)`,
  "&:hover": {
    transform: "translateY(-0.125rem)",
    boxShadow: `0 0 1.375rem rgba(106,161,67,0.5)`,
  },
})

const restartErrorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.warning,
  textAlign: "center",
})

const restartBtnStyle = css(baseBtnStyle, {
  background: `rgba(36,25,15,0.8)`,
  border: `0.125rem solid ${colors.borderStrong}`,
  color: colors.text,
  "&:hover": {
    transform: "translateY(-0.125rem)",
    background: `rgba(60,45,25,0.9)`,
  },
})

const surrenderBtnStyle = css(baseBtnStyle, {
  background: `rgba(60,10,10,0.6)`,
  border: `0.125rem solid rgba(160,27,27,0.6)`,
  color: "#ff9999",
  "&:hover": {
    transform: "translateY(-0.125rem)",
    background: `rgba(90,15,15,0.7)`,
    boxShadow: `0 0 1rem rgba(160,27,27,0.4)`,
  },
})
