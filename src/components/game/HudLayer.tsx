import { defineComponent, onMounted, onBeforeUnmount, ref, watchEffect } from "vue"
import { css, keyframes } from "@emotion/css"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { useBridge } from "@/composables/useBridge"
import { useGameState } from "@/composables/useGameState"
import { getHeroConfig } from "@/data/heroes.config"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"
import type { CharacterStats } from "@/types/character"
import { SKILL_CATALOG } from "@/data/skills.catalog"

interface HpState {
  hp: number
  max: number
}

interface XpState {
  xp: number
  needed: number
  level: number
}

interface CombatState {
  fps: number
  enemyCount: number
  projectileCount: number
}

interface ActiveWeaponSlot {
  weaponId: string
  level: number
  isMega: boolean
  label: string
}

const BREAK_BANNER_DURATION_MS = 3_000
const MEGA_FLASH_DURATION_MS = 1_800
const SPECIAL_SKILL_COOLDOWN_MS = 5_000

/**
 * Vue DOM HUD. Subscribes to bridge events for live HP, XP, wave and
 * combat-stats. Renders above the Phaser canvas via fixed positioning.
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
    // cooldownRatio: 0 = just fired (fully blocked), 1 = ready
    const isRunActive = ref(false)
    const cooldownRatio = ref(1)
    let cooldownTimer: ReturnType<typeof setInterval> | null = null

    const startSpecialCooldown = (): void => {
      cooldownRatio.value = 0
      const start = Date.now()
      if (cooldownTimer !== null) clearInterval(cooldownTimer)
      cooldownTimer = setInterval(() => {
        const ratio = Math.min(1, (Date.now() - start) / SPECIAL_SKILL_COOLDOWN_MS)
        cooldownRatio.value = ratio
        if (ratio >= 1) {
          clearInterval(cooldownTimer!)
          cooldownTimer = null
        }
      }, 50)
    }

    const handleSpecialSkill = (): void => {
      if (cooldownRatio.value < 1) return
      startSpecialCooldown()
      bridge.emit({ type: "cmd:use-special-skill" })
    }
    // ─────────────────────────────────────────────────────────────────────────

    const live = ref<HpState>({ hp: gearStats.value.hp, max: gearStats.value.hp })
    const xpState = ref<XpState>({ xp: 0, needed: 100, level: 1 })
    const waveNum = ref(1)
    const isBossWave = ref(false)
    const combat = ref<CombatState>({ fps: 0, enemyCount: 0, projectileCount: 0 })
    const breakBanner = ref<string | null>(null)
    // Live in-run stats (includes run-skill bonuses). Null until run starts.
    const runStats = ref<CharacterStats | null>(null)

    const activeWeapons = ref<ActiveWeaponSlot[]>([])
    const megaFlash = ref(false)

    const hpFillRef = ref<HTMLDivElement | null>(null)
    const xpFillRef = ref<HTMLDivElement | null>(null)

    let breakTimer: ReturnType<typeof setTimeout> | null = null
    let megaTimer: ReturnType<typeof setTimeout> | null = null

    const handlePause = (): void => {
      bridge.emit({ type: "cmd:pause" })
    }

    onMounted(() => {
      bridge.on("run:hp-changed", (e) => {
        live.value = { hp: e.hp, max: e.max }
      })

      bridge.on("run:xp-changed", (e) => {
        xpState.value = { xp: e.xp, needed: e.needed, level: e.level }
      })

      bridge.on("run:wave-changed", (e) => {
        waveNum.value = e.wave
        isBossWave.value = e.isBossWave
        breakBanner.value = null
      })

      bridge.on("run:wave-break", (e) => {
        const label = `Wave ${e.wave} Complete — Get Ready!`
        breakBanner.value = label
        if (breakTimer !== null) clearTimeout(breakTimer)
        breakTimer = setTimeout(() => {
          breakBanner.value = null
          breakTimer = null
        }, BREAK_BANNER_DURATION_MS)
      })

      bridge.on("run:combat-stats", (e) => {
        combat.value = { fps: e.fps, enemyCount: e.enemyCount, projectileCount: e.projectileCount }
      })

      // run:stats-changed carries live player stats including all run-skill
      // bonuses. Formula: FinalStat = (Base + Gear) × (1 + RunSkills%)
      // The Player entity already applies this math; we just display it.
      bridge.on("run:stats-changed", (e) => {
        runStats.value = e.stats
      })

      bridge.on("run:weapons-changed", (e) => {
        activeWeapons.value = e.weapons.map((w) => {
          const def = SKILL_CATALOG.find(
            (c) =>
              (c.effect.kind === "new-weapon" || c.effect.kind === "weapon-upgrade") &&
              "weaponId" in c.effect &&
              c.effect.weaponId === w.weaponId
          )
          return {
            weaponId: w.weaponId,
            level: w.level,
            isMega: w.isMega,
            label: def?.title ?? w.weaponId,
          }
        })
      })

      bridge.on("run:skill-mega", () => {
        megaFlash.value = true
        if (megaTimer !== null) clearTimeout(megaTimer)
        megaTimer = setTimeout(() => {
          megaFlash.value = false
          megaTimer = null
        }, MEGA_FLASH_DURATION_MS)
      })

      // Reset live stats on run start/end.
      bridge.on("run:started", () => {
        isRunActive.value = true
        xpState.value = { xp: 0, needed: 100, level: 1 }
        waveNum.value = 1
        isBossWave.value = false
        activeWeapons.value = []
        megaFlash.value = false
        cooldownRatio.value = 1
        if (cooldownTimer !== null) { clearInterval(cooldownTimer); cooldownTimer = null }
      })
      bridge.on("run:ended", () => {
        isRunActive.value = false
        runStats.value = null
        activeWeapons.value = []
        cooldownRatio.value = 1
        if (cooldownTimer !== null) { clearInterval(cooldownTimer); cooldownTimer = null }
      })
    })

    onBeforeUnmount(() => {
      if (breakTimer !== null) {
        clearTimeout(breakTimer)
        breakTimer = null
      }
      if (megaTimer !== null) {
        clearTimeout(megaTimer)
        megaTimer = null
      }
      if (cooldownTimer !== null) {
        clearInterval(cooldownTimer)
        cooldownTimer = null
      }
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
      // Use live in-run stats when available; fall back to gear-only stats.
      const s: CharacterStats = runStats.value ?? gearStats.value
      const xp = xpState.value
      const heroConfig = getHeroConfig(game.state.selectedHeroId)
      const skillName = heroConfig?.specialSkill.name ?? "Special"
      const isReady = cooldownRatio.value >= 1
      const overlayDeg = Math.round((1 - cooldownRatio.value) * 360)
      const secondsLeft = Math.ceil(((1 - cooldownRatio.value) * SPECIAL_SKILL_COOLDOWN_MS) / 1000)

      return (
        <div class={rootStyle}>
          {/* Mega Evolution screen flash */}
          {megaFlash.value && <div class={megaFlashOverlayStyle} />}

          {/* Wave break banner */}
          {breakBanner.value && <div class={breakBannerStyle}>{breakBanner.value}</div>}

          <div class={topBlockStyle}>
            {/* Wave badge + pause button row */}
            <div class={waveBadgeRowStyle}>
              <span class={waveBadgeStyle(isBossWave.value)}>
                {isBossWave.value ? "⚠ BOSS WAVE" : `Wave ${waveNum.value}`}
              </span>
              <span class={levelBadgeStyle}>Lv.{xp.level}</span>
              {/* Spacer */}
              <div style={{ flex: 1 }} />
              {/* Pause button — touch-friendly, pointer-events auto */}
              <button type="button" class={pauseBtnStyle} onClick={handlePause} aria-label="Pause">
                ⏸
              </button>
            </div>

            {/* HP bar */}
            <div class={hpRowStyle}>
              <span class={barLabelStyle}>HP</span>
              <div class={barShellStyle}>
                <div ref={hpFillRef} class={hpFillStyle} />
              </div>
              <span class={barValueStyle}>
                {Math.round(live.value.hp)} / {Math.round(live.value.max)}
              </span>
            </div>

            {/* XP bar */}
            <div class={xpRowStyle}>
              <span class={barLabelStyle}>XP</span>
              <div class={barShellStyle}>
                <div ref={xpFillRef} class={xpFillStyle} />
              </div>
              <span class={barValueStyle}>
                {xp.xp} / {xp.needed}
              </span>
            </div>

            {/* Dev Stats Panel — base + gear + passive tree + in-run modifiers */}
            <div class={devPanelStyle}>
              <span class={devPanelLabelStyle}>DEV STATS</span>
              <div class={devStatsGridStyle}>
                <DevPill label="ATK" value={Math.round(s.atk)} />
                <DevPill label="HP" value={Math.round(s.hp)} />
                <DevPill label="DEF" value={Math.round(s.def)} />
                <DevPill label="ASPD" value={s.attackSpeed.toFixed(2)} />
                <DevPill label="SPD" value={Math.round(s.moveSpeed)} />
                <DevPill label="CRIT" value={`${Math.round(s.critChance * 100)}%`} />
                <DevPill label="CRIT×" value={`${s.critDmg.toFixed(1)}×`} />
                <DevPill label="PICK" value={Math.round(s.pickupRadius)} />
              </div>
            </div>

            {/* Skill Bar — active weapons with levels */}
            {activeWeapons.value.length > 0 && (
              <div class={skillBarStyle}>
                {activeWeapons.value.map((w) => (
                  <div key={w.weaponId} class={skillSlotStyle(w.isMega)}>
                    <span class={skillSlotLabelStyle(w.isMega)}>{w.label}</span>
                    <div class={skillPipsRowStyle}>
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} class={skillPipStyle(i < w.level, w.isMega)} />
                      ))}
                    </div>
                    {w.isMega && <span class={megaBadgeStyle}>MEGA</span>}
                  </div>
                ))}
              </div>
            )}

            {/* Combat debug row */}
            <div class={statsRowStyle}>
              <StatPill label="FPS" value={combat.value.fps} />
              <StatPill label="ORCS" value={combat.value.enemyCount} />
              <StatPill label="SHOTS" value={combat.value.projectileCount} />
            </div>
          </div>

          {/* ── Special Skill Button ── */}
          {isRunActive.value && (
            <div class={specialSkillAreaStyle}>
              <button
                type="button"
                class={specialSkillBtnStyle(isReady)}
                onClick={handleSpecialSkill}
                aria-label={`${skillName} (special skill)`}
              >
                {/* Cooldown pie overlay */}
                {!isReady && (
                  <div
                    class={cooldownOverlayStyle}
                    style={{ backgroundImage: `conic-gradient(from -90deg at center, rgba(0,0,0,0.75) ${overlayDeg}deg, transparent ${overlayDeg}deg)` }}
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

// ─── Sub-components ───────────────────────────────────────────────────────────

const StatPill = defineComponent({
  name: "StatPill",
  props: {
    label: { type: String, required: true },
    value: { type: [String, Number], required: true },
  },
  setup(props) {
    return () => (
      <div class={pillStyle}>
        <span class={pillLabelStyle}>{props.label}</span>
        <span class={pillValueStyle}>{props.value}</span>
      </div>
    )
  },
})

/** Compact pill used inside the Dev Stats Panel (0.625rem font). */
const DevPill = defineComponent({
  name: "DevPill",
  props: {
    label: { type: String, required: true },
    value: { type: [String, Number], required: true },
  },
  setup(props) {
    return () => (
      <div class={devPillStyle}>
        <span class={devPillLabelStyle}>{props.label}</span>
        <span class={devPillValueStyle}>{props.value}</span>
      </div>
    )
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

const rootStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.hud,
  pointerEvents: "none",
  padding: `calc(env(safe-area-inset-top, 0) + ${spacing.md}) ${spacing.lg} 0`,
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

const bannerEntrance = keyframes({
  from: { opacity: 0, marginTop: "-0.75rem" },
  to: { opacity: 1, marginTop: "0" },
})

const breakBannerStyle = css({
  position: "fixed",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  padding: `${spacing.md} ${spacing.xxl}`,
  background: "rgba(10, 7, 4, 0.88)",
  border: `0.125rem solid ${colors.gold}`,
  borderRadius: radius.lg,
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.08em",
  textAlign: "center",
  boxShadow: "0 0 2rem rgba(212, 165, 72, 0.4), 0 0.5rem 2rem rgba(0,0,0,0.7)",
  backdropFilter: "blur(0.375rem)",
  pointerEvents: "none",
  animation: `${bannerEntrance} 250ms ease-out`,
  zIndex: zIndex.overlay,
  whiteSpace: "nowrap",
})

const topBlockStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  maxWidth: "40rem",
})

const waveBadgeRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
})

const waveBadgeStyle = (boss: boolean) =>
  css({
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
  })

const levelBadgeStyle = css({
  padding: `${spacing.xxs} ${spacing.md}`,
  background: "rgba(36,25,15,0.88)",
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  color: colors.diamond,
  backdropFilter: "blur(0.375rem)",
  letterSpacing: "0.06em",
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

const xpRowStyle = css({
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

const statsRowStyle = css({
  display: "flex",
  gap: spacing.xs,
  flexWrap: "wrap",
})

const pillStyle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: spacing.xs,
  padding: `${spacing.xxs} ${spacing.sm}`,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  backdropFilter: "blur(0.375rem)",
})

const pillLabelStyle = css({
  color: colors.textDim,
  letterSpacing: "0.1em",
  fontWeight: 700,
})

const pillValueStyle = css({
  color: colors.gold,
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
})

// ─── Dev Stats Panel ──────────────────────────────────────────────────────────

const devPanelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  padding: `0.375rem ${spacing.sm}`,
  background: `rgba(59, 47, 34, 0.78)`,
  border: `0.125rem solid rgba(107, 94, 75, 0.38)`,
  borderRadius: radius.md,
  backdropFilter: "blur(0.375rem)",
})

const devPanelLabelStyle = css({
  fontSize: "0.625rem",
  fontWeight: 900,
  letterSpacing: "0.18em",
  color: colors.stone,
  textTransform: "uppercase",
  lineHeight: 1,
  marginBottom: spacing.xxs,
})

const devStatsGridStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "0.185rem",
})

const devPillStyle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.185rem",
  padding: "0.125rem 0.375rem",
  background: "rgba(20, 14, 8, 0.55)",
  border: `0.125rem solid rgba(107, 94, 75, 0.28)`,
  borderRadius: radius.pill,
  fontSize: "0.625rem",
})

const devPillLabelStyle = css({
  color: colors.stone,
  letterSpacing: "0.08em",
  fontWeight: 700,
  lineHeight: 1.4,
})

const devPillValueStyle = css({
  color: colors.parchment,
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1.4,
})

// ─── Skill Bar ────────────────────────────────────────────────────────────────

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

const skillBarStyle = css({
  display: "flex",
  gap: spacing.xs,
  flexWrap: "wrap",
})

const skillSlotStyle = (isMega: boolean) =>
  css({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "0.185rem",
    padding: `0.25rem ${spacing.sm}`,
    background: isMega ? "rgba(90,0,140,0.75)" : "rgba(36, 25, 15, 0.88)",
    border: `0.0625rem solid ${isMega ? "rgba(168,0,255,0.7)" : colors.borderStrong}`,
    borderRadius: radius.md,
    backdropFilter: "blur(0.375rem)",
    boxShadow: isMega ? "0 0 0.875rem rgba(168,0,255,0.5)" : "none",
    minWidth: "3.25rem",
    position: "relative",
    transition: `box-shadow ${transition.fast}`,
  })

const skillSlotLabelStyle = (isMega: boolean) =>
  css({
    fontSize: "0.625rem",
    fontWeight: 900,
    letterSpacing: "0.1em",
    color: isMega ? "#d888ff" : colors.gold,
    textTransform: "uppercase",
    lineHeight: 1,
    whiteSpace: "nowrap",
  })

const skillPipsRowStyle = css({
  display: "flex",
  gap: "0.185rem",
  alignItems: "center",
})

const skillPipStyle = (filled: boolean, isMega: boolean) =>
  css({
    width: "0.435rem",
    height: "0.435rem",
    borderRadius: "50%",
    background: filled
      ? isMega
        ? "radial-gradient(circle, #fff 0%, #d888ff 70%)"
        : colors.gold
      : "rgba(255,255,255,0.12)",
    border: `0.125rem solid ${filled ? (isMega ? "#d888ff" : colors.gold) : "rgba(255,255,255,0.18)"}`,
    boxShadow: filled && isMega ? "0 0 0.375rem #d888ff" : "none",
  })

const megaBadgeStyle = css({
  fontSize: "0.435rem",
  fontWeight: 900,
  letterSpacing: "0.15em",
  color: "#fff",
  textTransform: "uppercase",
  background: "linear-gradient(90deg, #7b00ff, #ff00cc)",
  borderRadius: radius.pill,
  padding: "0.125rem 0.375rem",
  lineHeight: 1.4,
})

// ─── Special Skill Button ─────────────────────────────────────────────────────

const specialSkillAreaStyle = css({
  position: "absolute",
  bottom: `calc(env(safe-area-inset-bottom, 0) + 6.25rem)`,
  right: spacing.xl,
  pointerEvents: "auto",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xs,
})

const skillReadyKf = keyframes({
  "0%,100%": { boxShadow: "0 0 0.625rem rgba(242,194,75,0.5), 0 0 0 0.125rem rgba(242,194,75,0.3)" },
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
