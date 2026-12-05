import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useRunSession } from "@/composables/useRunSession"
import { HomeView } from "@/components/meta/HomeView"
import { CharacterView } from "@/components/meta/CharacterView"
import { ShopView } from "@/components/meta/ShopView"
import { BlacksmithView } from "@/components/meta/BlacksmithView"
import { SkillTreeView } from "@/components/meta/SkillTreeView"
import { CurrencyBar } from "@/components/meta/CurrencyBar"
import { HeroEnvironment } from "@/components/meta/HeroEnvironment"
import {
  colors,
  radius,
  RUN_ELSEWHERE_TOP_INSET_VARIABLE,
  shadow,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

type TabId = "battle" | "character" | "shop" | "blacksmith" | "skills"

interface TabDef {
  id: TabId
  label: string
  icon: string
}

const TABS: TabDef[] = [
  { id: "blacksmith", label: "Blacksmith", icon: "🔨" },
  { id: "character", label: "Character", icon: "👤" },
  { id: "battle", label: "Battle", icon: "⚔" },
  { id: "skills", label: "Skills", icon: "⭐" },
  { id: "shop", label: "Shop", icon: "🛒" },
]

export const NavigationShell = defineComponent({
  name: "NavigationShell",
  setup() {
    const runSession = useRunSession()

    const setTab = (id: TabId): void => {
      runSession.setActiveTab(id)
    }

    const renderView = (tab: TabId) => {
      switch (tab) {
        case "battle":
          return <HomeView />
        case "character":
          return <CharacterView />
        case "shop":
          return <ShopView />
        case "blacksmith":
          return <BlacksmithView />
        case "skills":
          return <SkillTreeView />
        default:
          return <HomeView />
      }
    }

    return () => {
      // Read the source ref directly — the previous redundant computed() wrapper
      // added an extra reactive layer between the source and the render function.
      // That extra hop meant NavigationShell's render was scheduled twice in some
      // flush cycles: once when the source ref changed and once when the computed
      // was re-evaluated. Reading the ref value directly here collapses those into
      // a single dependency and a single scheduled render.
      const tab = runSession.activeTab.value

      return (
        <div class={shellStyle}>
          {/* ── Global Hero Background (z=-1) ── */}
          <HeroEnvironment />

          {/* ── Vignette overlay — fixed, never participates in background transitions ── */}
          <div class={vignetteStyle} />

          {/* ── Currency Bar ── */}
          <div class={currencyBarWrapStyle}>
            <CurrencyBar />
          </div>

          {/* ── Active View ── */}
          <div class={viewportStyle}>{renderView(tab)}</div>

          {/* ── Bottom Tab Bar ── */}
          <nav class={tabBarStyle}>
            {TABS.map((t) => {
              const isActive = tab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`tab-${t.id}`}
                  class={tabItemStyle(isActive)}
                  onClick={() => setTab(t.id)}
                >
                  <span class={tabIconStyle(isActive)}>{t.icon}</span>
                  <span class={tabLabelStyle(isActive)}>{t.label}</span>
                  {isActive && <div class={activeIndicatorStyle} />}
                </button>
              )
            })}
          </nav>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const shellStyle = css({
  position: "absolute",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  isolation: "isolate",
})

const currencyBarWrapStyle = css({
  flexShrink: 0,
  // The run-elsewhere banner takes over the top inset while it shows (it sets this variable)
  paddingTop: `var(${RUN_ELSEWHERE_TOP_INSET_VARIABLE}, env(safe-area-inset-top, 0))`,
  background: `rgba(20,14,8,0.95)`,
  borderBottom: `0.125rem solid ${colors.border}`,
  zIndex: zIndex.hud,
})

// No z-index: it would make the viewport a stacking context and trap every fixed overlay a view
// opens (modals, tooltips) under the tab bar and currency bar. Being positioned and after the
// vignette in the DOM is enough to paint the view above it.
const viewportStyle = css({
  flex: 1,
  overflow: "hidden",
  position: "relative",
})

const tabBarStyle = css({
  flexShrink: 0,
  display: "flex",
  alignItems: "stretch",
  height: `calc(3.75rem + env(safe-area-inset-bottom, 0))`,
  paddingBottom: `env(safe-area-inset-bottom, 0)`,
  background: `rgba(20,14,8,0.97)`,
  borderTop: `0.125rem solid ${colors.border}`,
  backdropFilter: "blur(0.625rem)",
  zIndex: zIndex.overlay,
})

const tabItemStyle = (active: boolean) =>
  css({
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs,
    background: "transparent",
    border: "none",
    cursor: "pointer",
    position: "relative",
    transition: `opacity ${transition.fast}`,
    opacity: active ? 1 : 0.55,
    "&:hover": {
      opacity: 0.85,
    },
    "&:active": {
      opacity: 1,
    },
  })

const tabIconStyle = (active: boolean) =>
  css({
    fontSize: "1.25rem",
    lineHeight: 1,
    filter: active ? `drop-shadow(0 0 0.375rem ${colors.accentSoft})` : "none",
    transition: `filter ${transition.fast}`,
  })

const tabLabelStyle = (active: boolean) =>
  css({
    fontSize: "0.625rem",
    fontWeight: active ? 700 : 500,
    color: active ? colors.gold : colors.textMuted,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    transition: `color ${transition.fast}`,
  })

const activeIndicatorStyle = css({
  position: "absolute",
  top: 0,
  left: "50%",
  transform: "translateX(-50%)",
  width: spacing.xl,
  height: "0.125rem",
  background: `linear-gradient(90deg, ${colors.gold}, ${colors.accent})`,
  borderRadius: radius.pill,
  boxShadow: shadow.glow(colors.accentSoft),
})

const vignetteStyle = css({
  position: "absolute",
  inset: 0,
  background:
    "radial-gradient(ellipse at 50% 48%, transparent 22%, rgba(0,0,0,0.32) 58%, rgba(0,0,0,0.76) 100%)",
  zIndex: 0,
  pointerEvents: "none",
})
