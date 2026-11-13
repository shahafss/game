import { defineComponent, onMounted, onBeforeUnmount, ref, watchEffect } from "vue"
import { css, keyframes } from "@emotion/css"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { useBridge } from "@/composables/useBridge"
import { useGameState } from "@/composables/useGameState"
import { getHeroConfig } from "@/data/heroes.config"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"
import { formatStageTime } from "@/data/stageClock.rules"
import { BOSS_COUNT, stageNumberOf } from "@/data/stages.config"
import { DevControls } from "@/components/game/DevControls"
import { LEVEL_UP_FLASH_MS } from "@/components/game/LevelUpModal"
import type { ClockDisplay } from "@/types/stages"

interface HpState {
  hp: number
  max: number
}

interface XpState {
  xp: number
  needed: number
  level: number
}

interface SpecialCooldownState {
  remainingMs: number
  cooldownMs: number
}

/** What the timer badge shows (feature 015, FR-031). */
interface StageClockView {
  stageTimeMs: number
  display: ClockDisplay
  bossIndex: number
}

/** The kill and gold counters of the run (FR-032). */
interface RunCountersView {
  kills: number
  killGold: number
}

const INITIAL_RUN_COUNTERS: RunCountersView = { kills: 0, killGold: 0 }

const INITIAL_STAGE_CLOCK: StageClockView = { stageTimeMs: 0, display: "playing", bossIndex: 1 }

/** The time while playing, the time with a warning before a boss, "BOSS k/3" in a fight. */
const timerLabel = (clock: StageClockView): string => {
  if (clock.display === "bossFight") return `BOSS ${clock.bossIndex}/${BOSS_COUNT}`
  const time = formatStageTime(clock.stageTimeMs)
  return clock.display === "bossWarning" ? `${time} ⚠ BOSS` : time
}

const MEGA_FLASH_DURATION_MS = 1_800

/** Special skill ready state; `cooldownMs` stays > 0 so the ratio is never NaN. */
const SPECIAL_SKILL_READY: SpecialCooldownState = { remainingMs: 0, cooldownMs: 1 }

/**
 * Vue DOM HUD. Subscribes to bridge events for live HP, XP, stage time, run counters, the
 * special skill cooldown and the Mega flash. Renders above the Phaser canvas via fixed positioning.
 *
 * All updates are event-driven (≤10 Hz from Phaser) so Vue never polls
 * the game loop.
 */
export const HudLayer = defineComponent({
  name: "HudLayer",
  setup() {
    const { stats: gearStats } = useCharacterStats()
    const bridge = useBridge()
    const game = useGameState()

    // ── Special skill cooldown ────────────────────────────────────────────────
    // The game owns the cooldown and reports it through `run:special-cooldown`. The HUD only
    // displays the last reported state and keeps no timer of its own.
    const isRunActive = ref(false)
    const specialCooldown = ref<SpecialCooldownState>(SPECIAL_SKILL_READY)

    const handleSpecialSkill = (event: PointerEvent): void => {
      // pointerdown instead of click: bypasses browser tap-synthesis which can
      // be suppressed by touch-action:none on the Phaser canvas / parent layers.
      if (event.pointerType === "mouse" && event.button !== 0) return
      // Only avoids pointless commands; the game rejects a request while cooling down.
      if (specialCooldown.value.remainingMs !== 0) return
      bridge.emit("cmd:use-special-skill", {})
    }
    // ─────────────────────────────────────────────────────────────────────────

    const live = ref<HpState>({ hp: gearStats.value.hp, max: gearStats.value.hp })
    const xpState = ref<XpState>({ xp: 0, needed: 100, level: 1 })
    const stageClock = ref<StageClockView>(INITIAL_STAGE_CLOCK)
    // Stage of the run being played (from run:started); null until a run starts.
    const runStageNumber = ref<number | null>(null)
    const runCounters = ref<RunCountersView>(INITIAL_RUN_COUNTERS)
    // True for LEVEL_UP_FLASH_MS after a level-up offer: the XP bar plays its one-time flash.
    const xpFlashing = ref(false)
    const megaFlash = ref(false)
    // Bumped on each play, so the flash element restarts its animation (feature 032, R4).
    const megaFlashKey = ref(0)

    const hpFillRef = ref<HTMLDivElement | null>(null)
    const xpFillRef = ref<HTMLDivElement | null>(null)

    let megaTimer: ReturnType<typeof setTimeout> | null = null
    // Megas waiting for the current flash to end; each plays after it (feature 032, R4).
    let queuedMegas = 0
    let xpFlashTimer: ReturnType<typeof setTimeout> | null = null

    /** Plays one Mega flash; when it ends, the next queued Mega plays, or the flash stops. */
    const playMegaFlash = (): void => {
      megaFlash.value = true
      megaFlashKey.value += 1
      megaTimer = setTimeout(() => {
        megaTimer = null
        if (queuedMegas > 0) {
          queuedMegas -= 1
          playMegaFlash()
          return
        }
        megaFlash.value = false
      }, MEGA_FLASH_DURATION_MS)
    }

    /** Stops the flash at once and drops the queued Megas (a run started or ended). */
    const resetMegaFlash = (): void => {
      if (megaTimer !== null) {
        clearTimeout(megaTimer)
        megaTimer = null
      }
      queuedMegas = 0
      megaFlash.value = false
    }

    const handlePause = (): void => {
      bridge.emit("cmd:pause", {})
    }

    onMounted(() => {
      bridge.on("run:hp-changed", (e) => {
        live.value = { hp: e.hp, max: e.max }
      })

      bridge.on("run:xp-changed", (e) => {
        xpState.value = { xp: e.xp, needed: e.needed, level: e.level }
      })

      // The game owns the stage clock; the HUD shows the last reported whole second.
      bridge.on("run:stage-clock", (e) => {
        const current = stageClock.value
        if (
          current.stageTimeMs === e.stageTimeMs &&
          current.display === e.display &&
          current.bossIndex === e.bossIndex
        )
          return
        stageClock.value = {
          stageTimeMs: e.stageTimeMs,
          display: e.display,
          bossIndex: e.bossIndex,
        }
      })

      // Kills and kill gold come only from this event; an unchanged pair is ignored.
      bridge.on("run:run-counters", (e) => {
        const current = runCounters.value
        if (current.kills === e.kills && current.killGold === e.killGold) return
        runCounters.value = { kills: e.kills, killGold: e.killGold }
      })

      // The bar flashes just before the level-up cards show up (the modal waits the same time).
      bridge.on("run:levelup-offer", () => {
        xpFlashing.value = true
        if (xpFlashTimer !== null) clearTimeout(xpFlashTimer)
        xpFlashTimer = setTimeout(() => {
          xpFlashing.value = false
          xpFlashTimer = null
        }, LEVEL_UP_FLASH_MS)
      })

      bridge.on("run:special-cooldown", (e) => {
        const current = specialCooldown.value
        if (current.remainingMs === e.remainingMs && current.cooldownMs === e.cooldownMs) return
        specialCooldown.value = { remainingMs: e.remainingMs, cooldownMs: e.cooldownMs }
      })

      // A Mega that arrives during a flash waits for it to end instead of restarting it.
      bridge.on("run:skill-mega", () => {
        if (megaTimer !== null) {
          queuedMegas += 1
          return
        }
        playMegaFlash()
      })

      // Reset the run HUD on run start/end.
      // On resume (isResume=true) we skip the data resets — the LevelUpDirector
      // constructor and StageDirector restore already set correct values
      // before this event fires, and forceEmitCurrentState() re-confirms them
      // immediately after.  Only the UI-effect fields (megaFlash, cooldown) are
      // always reset regardless.
      bridge.on("run:started", (e) => {
        isRunActive.value = true
        if (e.stageNumber !== undefined && runStageNumber.value !== e.stageNumber) {
          runStageNumber.value = e.stageNumber
        }
        resetMegaFlash()
        specialCooldown.value = SPECIAL_SKILL_READY
        if (!e.isResume) {
          xpState.value = { xp: 0, needed: 100, level: 1 }
          stageClock.value = INITIAL_STAGE_CLOCK
          runCounters.value = INITIAL_RUN_COUNTERS
        }
      })
      bridge.on("run:ended", () => {
        isRunActive.value = false
        specialCooldown.value = SPECIAL_SKILL_READY
        // No Mega flash plays over the result screen or the lobby (feature 032).
        resetMegaFlash()
      })
    })

    onBeforeUnmount(() => {
      if (xpFlashTimer !== null) {
        clearTimeout(xpFlashTimer)
        xpFlashTimer = null
      }
      if (megaTimer !== null) {
        clearTimeout(megaTimer)
        megaTimer = null
      }
      queuedMegas = 0
    })

    // HP bar — imperative DOM write to avoid Vue vdom diff overhead
    watchEffect(() => {
      const el = hpFillRef.value
      if (!el) return
      const ratio =
        live.value.max <= 0 ? 0 : Math.max(0, Math.min(1, live.value.hp / live.value.max))
      el.style.width = `${ratio * 100}%`
    })

    // XP bar
    watchEffect(() => {
      const el = xpFillRef.value
      if (!el) return
      const ratio =
        xpState.value.needed <= 0
          ? 0
          : Math.max(0, Math.min(1, xpState.value.xp / xpState.value.needed))
      el.style.width = `${ratio * 100}%`
    })

    return () => {
      const xp = xpState.value
      const clock = stageClock.value
      const counters = runCounters.value
      const heroConfig = getHeroConfig(game.state.selectedHeroId)
      const skillName = heroConfig?.specialSkill.name ?? "Special"
      const { remainingMs, cooldownMs } = specialCooldown.value
      const isReady = remainingMs === 0
      const cooldownRatio = cooldownMs > 0 ? 1 - remainingMs / cooldownMs : 1
      // The clear part grows clockwise from 12 o'clock (feature 032, research R3).
      const elapsedDeg = Math.round(cooldownRatio * 360)
      const secondsLeft = Math.ceil(remainingMs / 1000)

      return (
        <div class={rootStyle}>
          {/* Mega Evolution screen flash */}
          {megaFlash.value && (
            <div key={megaFlashKey.value} class={megaFlashOverlayStyle} data-testid="hud-mega-flash" />
          )}

          {/* XP bar: edge to edge inside the safe area (outside the max-width block), run level inside */}
          <div class={xpBarWrapStyle}>
            <div
              class={xpBarShellStyle}
              data-testid="hud-xp-bar"
              data-flashing={xpFlashing.value ? "true" : "false"}
            >
              <div ref={xpFillRef} class={xpFillStyle} data-testid="hud-xp-fill" />
              <span class={xpBarLevelStyle}>Lv.{xp.level}</span>
            </div>
          </div>

          <div class={topBlockStyle}>
            {/* Stage timer, counters and pause button row */}
            <div class={timerBadgeRowStyle}>
              <span class={timerBadgeStyle(clock.display)} data-testid="hud-timer">
                {timerLabel(clock)}
              </span>
              <span class={counterBadgeStyle} data-testid="hud-kills">
                {`☠ ${counters.kills}`}
              </span>
              <span class={counterBadgeStyle} data-testid="hud-gold">
                {`● ${counters.killGold}`}
              </span>
              {/* Spacer */}
              <div style={{ flex: 1 }} />
              {/* Pause button — touch-friendly, pointer-events auto */}
              <button
                type="button"
                class={pauseBtnStyle}
                onClick={handlePause}
                aria-label="Pause"
                data-testid="hud-pause"
              >
                ⏸
              </button>
            </div>

            {/* HP bar */}
            <div class={hpRowStyle} data-testid="hud-hp">
              <span class={barLabelStyle}>HP</span>
              <div class={barShellStyle}>
                <div ref={hpFillRef} class={hpFillStyle} />
              </div>
              <span class={barValueStyle}>
                {Math.round(live.value.hp)} / {Math.round(live.value.max)}
              </span>
            </div>

            {import.meta.env.DEV && <DevControls stageNumber={runStageNumber.value ?? stageNumberOf(game.state.selectedStage)} />}
          </div>

          {/* ── Special Skill Button ── */}
          {isRunActive.value && (
            <div class={specialSkillAreaStyle}>
              <button
                type="button"
                class={specialSkillBtnStyle(isReady)}
                onPointerdown={handleSpecialSkill}
                aria-label={`${skillName} (special skill)`}
                data-testid="hud-special"
              >
                {/* Cooldown pie overlay */}
                {!isReady && (
                  <div
                    class={cooldownOverlayStyle}
                    style={{
                      backgroundImage: `conic-gradient(from 0deg at center, transparent ${elapsedDeg}deg, rgba(0,0,0,0.75) ${elapsedDeg}deg)`,
                    }}
                  />
                )}
                <span class={specialSkillIconStyle}>⚡</span>
                <span class={specialSkillNameStyle}>{skillName}</span>
                {!isReady && <span class={cooldownCountStyle}>{secondsLeft}s</span>}
              </button>
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

const rootStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.hud,
  pointerEvents: "none",
  // Left and right only keep the safe area, so the XP bar can reach both edges of it.
  padding: `calc(env(safe-area-inset-top, 0) + ${spacing.md}) env(safe-area-inset-right, 0) 0 env(safe-area-inset-left, 0)`,
})

const xpBarWrapStyle = css({
  width: "100%",
  marginBottom: spacing.sm,
})

const pauseBtnStyle = css({
  pointerEvents: "auto",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: spacing.xxl,
  height: spacing.xxl,
  background: "rgba(20,14,8,0.82)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.md,
  fontSize: fontSize.lg,
  cursor: "pointer",
  backdropFilter: "blur(0.375rem)",
  transition: `opacity ${transition.fast}`,
  "&:hover": { opacity: 0.8 },
  "&:active": { opacity: 0.6 },
})

const bossWarningPulse = keyframes({
  "0%, 100%": { opacity: 1 },
  "50%": { opacity: 0.55 },
})

const topBlockStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  maxWidth: "40rem",
  padding: `0 ${spacing.lg}`,
})

const timerBadgeRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
})

const timerBadgeStyle = (display: ClockDisplay) => {
  const boss = display !== "playing"
  return css({
    padding: `${spacing.xxs} ${spacing.md}`,
    background: boss ? colors.danger : "rgba(36,25,15,0.88)",
    border: `0.125rem solid ${boss ? colors.danger : colors.borderStrong}`,
    borderRadius: radius.pill,
    fontSize: fontSize.xs,
    fontWeight: 900,
    letterSpacing: "0.1em",
    color: boss ? colors.parchment : colors.gold,
    textTransform: "uppercase",
    backdropFilter: "blur(0.375rem)",
    boxShadow: boss ? `0 0 0.625rem ${colors.danger}88` : "none",
    fontVariantNumeric: "tabular-nums",
    transform: "translateZ(0)",
    animation: display === "bossWarning" ? `${bossWarningPulse} 1s ease-in-out infinite` : "none",
  })
}

const counterBadgeStyle = css({
  padding: `${spacing.xxs} ${spacing.md}`,
  background: "rgba(36,25,15,0.88)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  color: colors.parchment,
  backdropFilter: "blur(0.375rem)",
  letterSpacing: "0.06em",
  fontVariantNumeric: "tabular-nums",
  transform: "translateZ(0)",
})

const hpRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  padding: `${spacing.xs} ${spacing.md}`,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.pill,
  boxShadow: "inset 0 0 0 0.0625rem rgba(0,0,0,0.3)",
  backdropFilter: "blur(0.375rem)",
})

const xpFlashKeyframes = keyframes({
  "0%": { opacity: 1, filter: "brightness(1)" },
  "40%": { opacity: 1, filter: "brightness(2.4)" },
  "100%": { opacity: 1, filter: "brightness(1)" },
})

const xpBarShellStyle = css({
  position: "relative",
  width: "100%",
  height: "0.75rem",
  borderRadius: radius.pill,
  background: "rgba(0,0,0,0.55)",
  border: `0.125rem solid ${colors.borderStrong}`,
  overflow: "hidden",
  transform: "translateZ(0)",
  '&[data-flashing="true"]': {
    animation: `${xpFlashKeyframes} ${LEVEL_UP_FLASH_MS}ms ease-out 1`,
  },
})

const xpBarLevelStyle = css({
  position: "absolute",
  left: spacing.sm,
  top: "50%",
  transform: "translateY(-50%)",
  fontSize: "0.5625rem",
  fontWeight: 900,
  lineHeight: 1,
  letterSpacing: "0.06em",
  color: colors.parchment,
  textShadow: "0 0 0.1875rem rgba(0,0,0,0.9)",
  pointerEvents: "none",
})

const barLabelStyle = css({
  fontSize: fontSize.xs,
  letterSpacing: "0.12em",
  color: colors.gold,
  fontWeight: 700,
  width: spacing.xl,
})

const barShellStyle = css({
  flex: 1,
  height: "0.625rem",
  borderRadius: radius.pill,
  background: "rgba(0,0,0,0.55)",
  border: `0.125rem solid ${colors.borderStrong}`,
  overflow: "hidden",
})

const hpFillStyle = css({
  height: "100%",
  background: `linear-gradient(90deg, #6b0f0f, ${colors.hp})`,
  boxShadow: `0 0 0.75rem ${colors.hp}88`,
  transition: `width ${transition.fast}`,
})

const xpFillStyle = css({
  height: "100%",
  background: `linear-gradient(90deg, #1a4f7a, ${colors.xp})`,
  boxShadow: `0 0 0.625rem ${colors.xp}88`,
  transition: `width ${transition.fast}`,
})

const barValueStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  fontVariantNumeric: "tabular-nums",
  minWidth: "4.5rem",
  textAlign: "right",
})

// ─── Mega flash ────────────────────────────────────────────────────────────────

const megaFlashKf = keyframes({
  "0%": { opacity: 0.85 },
  "30%": { opacity: 0.4 },
  "100%": { opacity: 0 },
})

const megaFlashOverlayStyle = css({
  position: "fixed",
  inset: 0,
  background:
    "radial-gradient(ellipse at center, rgba(168,0,255,0.6) 0%, rgba(255,0,200,0.35) 60%, transparent 100%)",
  pointerEvents: "none",
  zIndex: zIndex.overlay,
  animation: `${megaFlashKf} 1800ms ease-out forwards`,
})

// ─── Special Skill Button ─────────────────────────────────────────────────────

const specialSkillAreaStyle = css({
  position: "absolute",
  bottom: `calc(env(safe-area-inset-bottom, 0) + 6.25rem)`,
  right: `calc(env(safe-area-inset-right, 0) + ${spacing.xl})`,
  pointerEvents: "auto",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xs,
})

const skillReadyKf = keyframes({
  "0%,100%": {
    boxShadow: "0 0 0.625rem rgba(242,194,75,0.5), 0 0 0 0.125rem rgba(242,194,75,0.3)",
  },
  "50%": { boxShadow: "0 0 1.375rem rgba(242,194,75,0.9), 0 0 0 0.25rem rgba(242,194,75,0.18)" },
})

const specialSkillBtnStyle = (ready: boolean) =>
  css({
    position: "relative",
    width: "4rem",
    height: "4rem",
    borderRadius: "50%",
    background: ready
      ? `radial-gradient(circle at 35% 35%, #6b4010, #3a200a)`
      : "rgba(20, 14, 8, 0.82)",
    border: `0.125rem solid ${ready ? colors.gold : colors.borderStrong}`,
    cursor: ready ? "pointer" : "not-allowed",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs,
    overflow: "hidden",
    backdropFilter: "blur(0.375rem)",
    transition: `background ${transition.fast}, border-color ${transition.fast}`,
    animation: ready ? `${skillReadyKf} 1.8s ease-in-out infinite` : "none",
    "&:active": ready ? { transform: "scale(0.94)" } : {},
  })

const cooldownOverlayStyle = css({
  position: "absolute",
  inset: 0,
  borderRadius: "50%",
  pointerEvents: "none",
  zIndex: 1,
})

const specialSkillIconStyle = css({
  fontSize: fontSize.xl,
  lineHeight: 1,
  position: "relative",
  zIndex: 2,
})

const specialSkillNameStyle = css({
  fontSize: "0.435rem",
  fontWeight: 900,
  letterSpacing: "0.08em",
  color: colors.gold,
  textTransform: "uppercase",
  lineHeight: 1,
  position: "relative",
  zIndex: 2,
  maxWidth: "3.5rem",
  textAlign: "center",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
})

const cooldownCountStyle = css({
  fontSize: "0.625rem",
  fontWeight: 900,
  color: colors.textMuted,
  lineHeight: 1,
  position: "relative",
  zIndex: 2,
})
