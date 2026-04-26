import { defineComponent } from "vue"
import { css, keyframes } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { HERO_CONFIGS } from "@/data/heroes.config"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

const XP_PER_HERO_LEVEL = 1000

// ─── Per-hero theme data ──────────────────────────────────────────────────────

interface HeroTheme {
  portrait: string
  gradient: string
  borderIdle: string
  borderActive: string
  accentColor: string
  selectedKf: string
}

const pulseWarrior = keyframes({
  "0%,100%": { boxShadow: "0 0 10px rgba(200,110,30,0.45), inset 0 0 6px rgba(200,110,30,0.08)" },
  "50%": { boxShadow: "0 0 26px rgba(220,130,40,0.8), inset 0 0 12px rgba(220,130,40,0.14)" },
})

const pulseMage = keyframes({
  "0%,100%": { boxShadow: "0 0 10px rgba(140,70,230,0.5), inset 0 0 6px rgba(140,70,230,0.08)" },
  "50%": { boxShadow: "0 0 26px rgba(160,90,255,0.85), inset 0 0 12px rgba(160,90,255,0.16)" },
})

const pulseArcher = keyframes({
  "0%,100%": { boxShadow: "0 0 10px rgba(60,175,60,0.45), inset 0 0 6px rgba(60,175,60,0.08)" },
  "50%": { boxShadow: "0 0 26px rgba(80,200,80,0.8), inset 0 0 12px rgba(80,200,80,0.14)" },
})

const HERO_THEMES: Record<string, HeroTheme> = {
  warrior: {
    portrait: "⚔",
    gradient: "linear-gradient(160deg, #2e1505 0%, #5c2c0e 60%, #7a3d15 100%)",
    borderIdle: "rgba(160, 90, 25, 0.3)",
    borderActive: "rgba(210, 130, 40, 0.85)",
    accentColor: "#d4842a",
    selectedKf: pulseWarrior,
  },
  mage: {
    portrait: "◆",
    gradient: "linear-gradient(160deg, #150830 0%, #321268 60%, #4a1a8c 100%)",
    borderIdle: "rgba(120, 60, 210, 0.3)",
    borderActive: "rgba(160, 90, 255, 0.85)",
    accentColor: "#a560ff",
    selectedKf: pulseMage,
  },
  archer: {
    portrait: "⟹",
    gradient: "linear-gradient(160deg, #051e06 0%, #0f4a14 60%, #18671d 100%)",
    borderIdle: "rgba(50, 160, 50, 0.3)",
    borderActive: "rgba(80, 200, 80, 0.85)",
    accentColor: "#4ec84e",
    selectedKf: pulseArcher,
  },
}

const HERO_KEY_STATS: Record<
  string,
  Array<{ label: string; value: (b: Record<string, number>) => string }>
> = {
  warrior: [
    { label: "HP", value: (b) => `+${b.hp ?? 0}` },
    { label: "DEF", value: (b) => `+${b.def ?? 0}` },
  ],
  mage: [
    { label: "ATK", value: (b) => `+${b.atk ?? 0}` },
    { label: "CRIT", value: (b) => `+${Math.round((b.critChance ?? 0) * 100)}%` },
  ],
  archer: [
    { label: "SPD", value: (b) => `+${b.moveSpeed ?? 0}` },
    { label: "ASPD", value: (b) => `+${(b.attackSpeed ?? 0).toFixed(1)}` },
  ],
}

// ─── Component ────────────────────────────────────────────────────────────────

export const HeroSelectCarousel = defineComponent({
  name: "HeroSelectCarousel",
  setup() {
    const game = useGameState()

    return () => (
      <div class={wrapStyle}>
        <span class={sectionLabelStyle}>HERO</span>
        <div class={rowStyle}>
          {HERO_CONFIGS.map((hero) => {
            const isSelected = game.state.selectedHeroId === hero.id
            const prog = game.state.heroProgression[hero.id] ?? { xp: 0, level: 0 }
            const theme = HERO_THEMES[hero.id]
            const xpRatio = (prog.xp % XP_PER_HERO_LEVEL) / XP_PER_HERO_LEVEL
            const keyStats = HERO_KEY_STATS[hero.id] ?? []
            const baseStats = hero.baseStats as Record<string, number>

            return (
              <button
                key={hero.id}
                type="button"
                class={cardStyle(isSelected, theme)}
                onClick={() => game.setSelectedHero(hero.id)}
                aria-pressed={isSelected}
                aria-label={`Select ${hero.name}`}
              >
                {/* Portrait strip */}
                <div class={portraitStyle(theme.gradient)}>
                  <span class={portraitIconStyle(isSelected, theme.accentColor)}>
                    {theme.portrait}
                  </span>
                  {isSelected && <div class={shineStyle} />}
                </div>

                {/* Card body */}
                <div class={bodyStyle}>
                  <div class={nameRowStyle}>
                    <span class={nameStyle(isSelected, theme.accentColor)}>
                      {hero.name.toUpperCase()}
                    </span>
                    <span class={levelBadgeStyle(theme.accentColor)}>Lv.{prog.level}</span>
                  </div>

                  <div class={xpShellStyle}>
                    <div class={xpFillStyle(xpRatio, theme.accentColor)} />
                  </div>

                  <div class={statRowStyle}>
                    {keyStats.map((s) => (
                      <span key={s.label} class={statChipStyle(theme.accentColor)}>
                        {s.label} {s.value(baseStats)}
                      </span>
                    ))}
                  </div>

                  <div class={skillChipStyle(isSelected, theme.accentColor)}>
                    <span class={skillLabelStyle}>⚡ {hero.specialSkill.name}</span>
                  </div>
                </div>

                {/* Selected checkmark */}
                {isSelected && (
                  <div class={checkBadgeStyle(theme.accentColor)}>✓</div>
                )}
              </button>
            )
          })}
        </div>
      </div>
    )
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

const shineKf = keyframes({
  "0%": { opacity: 0, transform: "translateX(-100%) rotate(20deg)" },
  "50%": { opacity: 0.3 },
  "100%": { opacity: 0, transform: "translateX(220%) rotate(20deg)" },
})

const wrapStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const sectionLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 900,
  color: colors.textMuted,
  letterSpacing: "0.18em",
  textTransform: "uppercase",
})

const rowStyle = css({
  display: "flex",
  gap: spacing.sm,
})

const cardStyle = (selected: boolean, theme: HeroTheme) =>
  css({
    position: "relative",
    flex: "1 0 0",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    padding: 0,
    borderRadius: radius.lg,
    border: `1.5px solid ${selected ? theme.borderActive : theme.borderIdle}`,
    background: "transparent",
    cursor: "pointer",
    overflow: "hidden",
    transform: selected ? "scale(1.04)" : "scale(1)",
    transition: `transform ${transition.fast}, border-color ${transition.base}`,
    animation: selected ? `${theme.selectedKf} 2.4s ease-in-out infinite` : "none",
    outline: "none",
    textAlign: "left",
  })

const portraitStyle = (gradient: string) =>
  css({
    position: "relative",
    height: "72px",
    background: gradient,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderBottom: `1px solid rgba(255,255,255,0.05)`,
  })

const portraitIconStyle = (selected: boolean, accentColor: string) =>
  css({
    fontSize: "32px",
    lineHeight: 1,
    userSelect: "none",
    color: selected ? accentColor : "rgba(255,255,255,0.7)",
    textShadow: selected ? `0 0 20px ${accentColor}` : "none",
    transition: `color ${transition.fast}, text-shadow ${transition.fast}`,
    position: "relative",
    zIndex: 1,
  })

const shineStyle = css({
  position: "absolute",
  inset: 0,
  background:
    "linear-gradient(105deg, transparent 25%, rgba(255,255,255,0.18) 50%, transparent 75%)",
  animation: `${shineKf} 2.8s ease-in-out infinite`,
  pointerEvents: "none",
})

const bodyStyle = css({
  padding: `${spacing.sm} ${spacing.sm} ${spacing.md}`,
  display: "flex",
  flexDirection: "column",
  gap: "5px",
  flex: 1,
  background: "rgba(0,0,0,0.4)",
})

const nameRowStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: spacing.xxs,
})

const nameStyle = (selected: boolean, accentColor: string) =>
  css({
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "0.08em",
    color: selected ? accentColor : colors.parchment,
    lineHeight: 1,
    transition: `color ${transition.fast}`,
  })

const levelBadgeStyle = (accentColor: string) =>
  css({
    fontSize: "9px",
    fontWeight: 700,
    color: accentColor,
    background: `${accentColor}20`,
    border: `1px solid ${accentColor}50`,
    borderRadius: radius.pill,
    padding: "1px 5px",
    lineHeight: 1.5,
    whiteSpace: "nowrap",
    flexShrink: 0,
  })

const xpShellStyle = css({
  height: "3px",
  borderRadius: radius.pill,
  background: "rgba(255,255,255,0.08)",
  overflow: "hidden",
})

const xpFillStyle = (ratio: number, accentColor: string) =>
  css({
    height: "100%",
    width: `${ratio * 100}%`,
    background: accentColor,
    borderRadius: radius.pill,
    opacity: 0.75,
    transition: `width ${transition.base}`,
  })

const statRowStyle = css({
  display: "flex",
  gap: "3px",
  flexWrap: "wrap",
})

const statChipStyle = (accentColor: string) =>
  css({
    fontSize: "9px",
    fontWeight: 700,
    color: accentColor,
    background: `${accentColor}14`,
    border: `1px solid ${accentColor}30`,
    borderRadius: radius.pill,
    padding: "1px 5px",
    lineHeight: 1.5,
    letterSpacing: "0.03em",
  })

const skillChipStyle = (selected: boolean, accentColor: string) =>
  css({
    marginTop: "1px",
    padding: "3px 6px",
    background: selected ? `${accentColor}16` : "rgba(255,255,255,0.04)",
    border: `1px solid ${selected ? accentColor + "40" : "rgba(255,255,255,0.06)"}`,
    borderRadius: radius.sm,
    transition: `background ${transition.base}, border-color ${transition.base}`,
  })

const skillLabelStyle = css({
  fontSize: "9px",
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.03em",
  lineHeight: 1.4,
  display: "block",
})

const checkBadgeStyle = (accentColor: string) =>
  css({
    position: "absolute",
    top: "6px",
    right: "6px",
    width: "16px",
    height: "16px",
    borderRadius: "50%",
    background: accentColor,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "9px",
    fontWeight: 900,
    color: "#1a0e05",
    lineHeight: 1,
    pointerEvents: "none",
    zIndex: 2,
  })
