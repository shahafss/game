import { defineComponent, ref, computed, nextTick, watch } from "vue"
import { css, cx, keyframes } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { HERO_CONFIGS, heroLevelProgress } from "@/data/heroes.config"
import { colors, radius, spacing, transition } from "@/styles/tokens"

const N = HERO_CONFIGS.length
const TOTAL = N * 3

// ─── Per-hero theme data ──────────────────────────────────────────────────────

interface HeroTheme {
  portrait: string
  gradient: string
  borderIdle: string
  borderActive: string
  accentColor: string
}

const HERO_THEMES: Record<string, HeroTheme> = {
  warrior: {
    portrait: "⚔",
    gradient: "linear-gradient(160deg, #2e1505 0%, #5c2c0e 60%, #7a3d15 100%)",
    borderIdle: "rgba(160, 90, 25, 0.3)",
    borderActive: "rgba(210, 130, 40, 0.85)",
    accentColor: "#d4842a",
  },
  mage: {
    portrait: "◆",
    gradient: "linear-gradient(160deg, #150830 0%, #321268 60%, #4a1a8c 100%)",
    borderIdle: "rgba(120, 60, 210, 0.3)",
    borderActive: "rgba(160, 90, 255, 0.85)",
    accentColor: "#a560ff",
  },
  archer: {
    portrait: "⟹",
    gradient: "linear-gradient(160deg, #051e06 0%, #0f4a14 60%, #18671d 100%)",
    borderIdle: "rgba(50, 160, 50, 0.3)",
    borderActive: "rgba(80, 200, 80, 0.85)",
    accentColor: "#4ec84e",
  },
}

interface HeroCardView {
  level: number
  ratio: number
  isMax: boolean
}

// ─── Keyframes ────────────────────────────────────────────────────────────────

const shineKf = keyframes({
  "0%": { opacity: 0, transform: "translateX(-100%) rotate(20deg)" },
  "50%": { opacity: 0.3 },
  "100%": { opacity: 0, transform: "translateX(220%) rotate(20deg)" },
})

// Tight aura: sharp inner ring + short halo, max visual spread ≈ 1rem
const centerGlowKf = keyframes({
  "0%, 100%": {
    boxShadow:
      "0 0 0.375rem 0.125rem rgba(255, 204, 34, 0.82), 0 0 0.875rem 0 rgba(255, 200, 30, 0.38)",
  },
  "50%": {
    boxShadow:
      "0 0 0.5rem 0.125rem rgba(255, 220, 60, 0.97), 0 0 1.125rem 0 rgba(255, 200, 30, 0.52)",
  },
})

const glowCenterClass = css({
  animation: `${centerGlowKf} 1.8s ease-in-out infinite`,
  border: "0.125rem solid rgba(255, 204, 34, 0.85) !important",
})

// ─── Component ────────────────────────────────────────────────────────────────

export const HeroSelectCarousel = defineComponent({
  name: "HeroSelectCarousel",
  setup() {
    const game = useGameState()
    const actions = usePlayerActions()

    // Level and XP progress per hero; the render function only reads this map.
    const heroViews = computed<Record<string, HeroCardView>>(() => {
      const views: Record<string, HeroCardView> = {}
      for (const hero of HERO_CONFIGS) {
        const { level, ratio, isMax } = heroLevelProgress(
          game.state.heroProgression[hero.id]?.xp ?? 0
        )
        views[hero.id] = { level, ratio, isMax }
      }
      return views
    })

    // Tripled list for the infinite-loop illusion
    const displayItems = [...HERO_CONFIGS, ...HERO_CONFIGS, ...HERO_CONFIGS]

    const initialIdx = Math.max(
      0,
      HERO_CONFIGS.findIndex((h) => h.id === game.shownHeroId.value)
    )

    // Points into displayItems; kept in the middle copy (N … 2N-1)
    const currentIndex = ref(N + initialIdx)
    const isAnimating = ref(false)
    // withTransition doubles as the "isJumping" inverse:
    // false → strip AND cards both have transition:none during the silent frame-swap
    const withTransition = ref(true)
    const stripRef = ref<HTMLElement | null>(null)

    // translateX as % of strip's own width (300% of container)
    // Derivation: center index i → translateX = (1 - i) / TOTAL * 100%
    const translatePct = computed(() => `${((1 - currentIndex.value) / TOTAL) * 100}%`)

    // Moves the strip to the shown hero (the server's hero, or the browsed one while view-only)
    // with the normal transition. Does nothing when the strip is already on it (no transition
    // would end, so `isAnimating` would stay set).
    function showServerHero(): void {
      const shownHeroId = game.shownHeroId.value
      const heroIdx = HERO_CONFIGS.findIndex((hero) => hero.id === shownHeroId)
      if (heroIdx < 0) return
      if (displayItems[currentIndex.value].id === shownHeroId) return
      isAnimating.value = true
      withTransition.value = true
      currentIndex.value = N + heroIdx
    }

    async function goToIndex(i: number): Promise<void> {
      if (i === currentIndex.value || isAnimating.value) return
      const indexBeforeTap = currentIndex.value
      isAnimating.value = true
      withTransition.value = true
      currentIndex.value = i
      // While view-only the strip browses silently: the browsed hero is shown locally, nothing is
      // sent and there is no message, the banner is the only notice (user decision 2026-10-18).
      if (game.runElsewhere.value) {
        game.browseHero(displayItems[i].id)
        return
      }
      // Shows the hero at once; the server confirms it, last intent wins (R7).
      const outcome = await actions.selectHero(displayItems[i].id)
      // View-only began while the request was out: outcomes are ignored (user decision A).
      if (outcome.ok || game.runElsewhere.value) return
      // A refusal that never reaches the server (offline, not ready, stale) leaves the state
      // unchanged, so no state watch fires: put the strip back on the server's hero. A server
      // refusal already snaps back through the selection watch.
      showServerHero()
      // A refusal answered on the spot (offline, not ready) that leaves the strip on the index it
      // started from started no transition, so no `transitionend` will clear the flag; clear it
      // here or every later tap is ignored. A server or stale refusal (that request did reach the
      // server, and the state watch or hydration moves the strip) stays with `transitionend`.
      const answeredOnTheSpot = outcome.kind === "offline" || outcome.kind === "not-ready"
      if (answeredOnTheSpot && currentIndex.value === indexBeforeTap) isAnimating.value = false
    }

    // When the state arrives (hydration), silently jump the strip to the server's hero. This only
    // reads state: hydration never sends an action (R7).
    watch(
      () => game.isReady.value,
      (ready) => {
        if (!ready) return
        const heroIdx = HERO_CONFIGS.findIndex((h) => h.id === game.shownHeroId.value)
        const targetIndex = N + Math.max(0, heroIdx)
        if (currentIndex.value === targetIndex) return
        isAnimating.value = false
        withTransition.value = false
        currentIndex.value = targetIndex
        nextTick(() => {
          void stripRef.value?.offsetHeight
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              withTransition.value = true
            })
          })
        })
      }
    )

    // The shown hero can change without a tap: a refused selection goes back, a fresh state
    // arrives, or view-only ends and the browsed hero resets. Move the strip to it with the normal
    // transition. A tap already moved the strip, so it finds the strip on the hero and does
    // nothing. While view-only, selection changes are ignored (user decision A).
    watch(
      () => game.shownHeroId.value,
      () => {
        if (!game.isReady.value || game.runElsewhere.value) return
        showServerHero()
      }
    )

    // While view-only the strip browses freely. When the lobby is usable again it goes back to the
    // server's hero, which has not changed, so the watch above does not fire.
    watch(
      () => game.runElsewhere.value,
      (runElsewhere) => {
        if (runElsewhere || !game.isReady.value) return
        showServerHero()
      }
    )

    function onStripTransitionEnd(e: TransitionEvent): void {
      // Ignore bubbled events from child transitions (scale/opacity on cards)
      if (e.target !== e.currentTarget) return

      const delta = currentIndex.value < N ? N : currentIndex.value >= N * 2 ? -N : 0

      if (delta === 0) {
        isAnimating.value = false
        return
      }

      // Step 1: freeze all transitions (strip + cards) — Vue schedules DOM update
      withTransition.value = false

      // Step 2: wait for transition:none to land in the DOM
      nextTick(() => {
        // Step 3: force reflow — commits the no-transition style before transform changes
        void stripRef.value?.offsetHeight

        // Step 4: silent position jump — cards look identical, no animation possible
        currentIndex.value += delta

        // Step 5: re-enable only after the jump frame is painted (double rAF)
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            withTransition.value = true
            isAnimating.value = false
          })
        })
      })
    }

    return () => {
      const ci = currentIndex.value
      // When withTransition is false we are mid-jump; freeze card transitions too
      const freeze = !withTransition.value

      return (
        <div
          class={viewportStyle}
          data-component="hero-select-carousel"
          data-pending={actions.isPending("hero")}
        >
          <div
            ref={stripRef}
            class={stripStyle}
            data-component="carousel-strip"
            style={{
              transform: `translateX(${translatePct.value})`,
              transition: withTransition.value
                ? "transform 350ms cubic-bezier(0.25, 0.46, 0.45, 0.94)"
                : "none",
            }}
            onTransitionend={onStripTransitionEnd}
          >
            {displayItems.map((hero, i) => {
              const isCenter = i === ci
              const view = heroViews.value[hero.id]
              const theme = HERO_THEMES[hero.id]

              return (
                <div
                  key={`${hero.id}-${i}`}
                  class={itemSlotStyle}
                  data-component="carousel-item"
                  data-hero={hero.id}
                >
                  <button
                    type="button"
                    class={cx(cardStyle(theme, isCenter, freeze), isCenter ? glowCenterClass : "")}
                    onClick={() => void goToIndex(i)}
                    aria-label={`Select ${hero.name}`}
                    aria-pressed={isCenter}
                    tabindex={isCenter ? 0 : -1}
                    data-testid={`hero-card-${hero.id}`}
                  >
                    <div class={portraitStyle(theme.gradient)}>
                      <span class={portraitIconStyle(isCenter, theme.accentColor, freeze)}>
                        {theme.portrait}
                      </span>
                      {isCenter && <div class={shineStyle} />}
                    </div>

                    <div class={bodyStyle}>
                      <div class={nameRowStyle}>
                        <span class={nameStyle(isCenter, theme.accentColor, freeze)}>
                          {hero.name.toUpperCase()}
                        </span>
                        <span
                          class={levelBadgeStyle(theme.accentColor)}
                          data-testid={`hero-level-${hero.id}`}
                        >
                          Lv.{view.level}
                        </span>
                      </div>

                      <div class={xpRowStyle}>
                        <div class={xpShellStyle}>
                          <div
                            class={xpFillStyle(view.ratio, theme.accentColor)}
                            data-testid={`hero-xp-fill-${hero.id}`}
                            data-ratio={view.ratio}
                          />
                        </div>
                        {view.isMax && (
                          <span
                            class={xpMaxStyle(theme.accentColor)}
                            data-testid={`hero-xp-max-${hero.id}`}
                          >
                            MAX
                          </span>
                        )}
                      </div>

                      <div class={skillChipStyle(isCenter, theme.accentColor, freeze)}>
                        <span class={skillLabelStyle}>⚡ {hero.specialSkill.name}</span>
                      </div>
                    </div>

                    {isCenter && <div class={checkBadgeStyle(theme.accentColor)}>✓</div>}
                  </button>
                </div>
              )
            })}
          </div>
          <PlayerActionNotice scope="hero" />
        </div>
      )
    }
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

// Outer clip + positioning context.
// 1.5rem vertical padding gives the tight center glow (~1.125rem max spread) room to breathe.
const viewportStyle = css({
  position: "relative",
  overflow: "hidden",
  width: "100%",
  padding: "1.5rem 0",
  boxSizing: "border-box",
})

// 300% wide → 9 items × (1/3 container) each
const stripStyle = css({
  display: "flex",
  width: "300%",
  willChange: "transform",
})

// Each slot = 1/9 of strip = 1/3 of container
const itemSlotStyle = css({
  width: "calc(100% / 9)",
  flexShrink: 0,
  display: "flex",
  alignItems: "stretch",
  padding: `0 ${spacing.xs}`,
  boxSizing: "border-box",
})

// freeze=true during the silent index jump → disables scale/opacity transitions
// so swapped copies are visually identical and static during the frame-swap
const cardStyle = (theme: HeroTheme, isCenter: boolean, freeze: boolean) =>
  css({
    position: "relative",
    width: "100%",
    display: "flex",
    flexDirection: "column",
    padding: 0,
    borderRadius: radius.lg,
    border: `0.1rem solid ${isCenter ? theme.borderActive : theme.borderIdle}`,
    background: "transparent",
    cursor: isCenter ? "default" : "pointer",
    overflow: "hidden",
    transform: `scale(${isCenter ? 1 : 0.8})`,
    transformOrigin: "center center",
    opacity: isCenter ? 1 : 0.55,
    transition: freeze
      ? "none"
      : "transform 350ms cubic-bezier(0.25, 0.46, 0.45, 0.94), opacity 350ms ease",
    outline: "none",
    textAlign: "left",
  })

const portraitStyle = (gradient: string) =>
  css({
    position: "relative",
    height: "4.5rem",
    background: gradient,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderBottom: "0.125rem solid rgba(255,255,255,0.05)",
  })

const portraitIconStyle = (isCenter: boolean, accentColor: string, freeze: boolean) =>
  css({
    fontSize: "2rem",
    lineHeight: 1,
    userSelect: "none",
    color: isCenter ? accentColor : "rgba(255,255,255,0.7)",
    textShadow: isCenter ? `0 0 1.25rem ${accentColor}` : "none",
    transition: freeze ? "none" : `color ${transition.fast}, text-shadow ${transition.fast}`,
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
  gap: "0.375rem",
  flex: 1,
  background: "rgba(0,0,0,0.4)",
})

const nameRowStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: spacing.xxs,
})

const nameStyle = (isCenter: boolean, accentColor: string, freeze: boolean) =>
  css({
    fontSize: "0.625rem",
    fontWeight: 900,
    letterSpacing: "0.08em",
    color: isCenter ? accentColor : colors.parchment,
    lineHeight: 1,
    transition: freeze ? "none" : `color ${transition.fast}`,
  })

const levelBadgeStyle = (accentColor: string) =>
  css({
    fontSize: "0.625rem",
    fontWeight: 700,
    color: accentColor,
    background: `${accentColor}20`,
    border: `0.125rem solid ${accentColor}50`,
    borderRadius: radius.pill,
    padding: "0.125rem 0.375rem",
    lineHeight: 1.5,
    whiteSpace: "nowrap",
    flexShrink: 0,
  })

const xpRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xxs,
})

const xpMaxStyle = (accentColor: string) =>
  css({
    fontSize: "0.5rem",
    fontWeight: 900,
    letterSpacing: "0.06em",
    color: accentColor,
    lineHeight: 1,
    flexShrink: 0,
  })

const xpShellStyle = css({
  flex: 1,
  height: "0.185rem",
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

const skillChipStyle = (isCenter: boolean, accentColor: string, freeze: boolean) =>
  css({
    marginTop: "0.125rem",
    padding: "0.185rem 0.375rem",
    background: isCenter ? `${accentColor}16` : "rgba(255,255,255,0.04)",
    border: `0.125rem solid ${isCenter ? accentColor + "40" : "rgba(255,255,255,0.06)"}`,
    borderRadius: radius.sm,
    transition: freeze ? "none" : `background ${transition.base}, border-color ${transition.base}`,
  })

const skillLabelStyle = css({
  fontSize: "0.625rem",
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.03em",
  lineHeight: 1.4,
  display: "block",
})

const checkBadgeStyle = (accentColor: string) =>
  css({
    position: "absolute",
    top: "0.375rem",
    right: "0.375rem",
    width: spacing.lg,
    height: spacing.lg,
    borderRadius: "50%",
    background: accentColor,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "0.625rem",
    fontWeight: 900,
    color: "#1a0e05",
    lineHeight: 1,
    pointerEvents: "none",
    zIndex: 2,
  })
