import { defineComponent, ref } from "vue";
import { css } from "@emotion/css";
import { colors, fontSize, radius, shadow, spacing, zIndex } from "@/styles/tokens";
import { Battlefield } from "@/components/game/Battlefield";
import { EnhancementView } from "@/components/meta/EnhancementView";
import { LevelUpModal } from "@/components/game/LevelUpModal";
import { RunResultModal } from "@/components/game/RunResultModal";

type AppView = "battle" | "blacksmith";

const App = defineComponent({
  name: "App",
  setup() {
    const view = ref<AppView>("battle");

    const setView = (next: AppView): void => {
      view.value = next;
    };

    return () => (
      <div class={rootStyle}>
        {/*
          The Battlefield stays mounted while we toggle views so Phaser
          does not tear down between Blacksmith visits.
        */}
        <div class={layerStyle(view.value === "battle")}>
          <Battlefield />
        </div>
        {view.value === "blacksmith" && (
          <div class={overlayStyle}>
            <EnhancementView />
          </div>
        )}

        {/* Level-up modal — always mounted, shows itself on run:levelup-offer */}
        <LevelUpModal />

        {/* Post-run summary — shows itself on run:ended */}
        <RunResultModal />

        <nav class={navStyle}>
          <button
            type="button"
            class={tabStyle(view.value === "battle")}
            onClick={() => setView("battle")}
          >
            Battle
          </button>
          <button
            type="button"
            class={tabStyle(view.value === "blacksmith")}
            onClick={() => setView("blacksmith")}
          >
            Blacksmith
          </button>
        </nav>
      </div>
    );
  },
});

export default App;

const rootStyle = css({
  position: "fixed",
  inset: 0,
  color: colors.text,
  background: colors.bg,
  overflow: "hidden",
});

const layerStyle = (visible: boolean) =>
  css({
    position: "absolute",
    inset: 0,
    visibility: visible ? "visible" : "hidden",
    opacity: visible ? 1 : 0,
    pointerEvents: visible ? "auto" : "none",
    transition: "opacity 160ms ease-out",
  });

const overlayStyle = css({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.modal,
  background: colors.bg,
  display: "flex",
});

const navStyle = css({
  position: "fixed",
  bottom: `calc(env(safe-area-inset-bottom, 0px) + ${spacing.md})`,
  left: "50%",
  transform: "translateX(-50%)",
  display: "flex",
  gap: spacing.xs,
  padding: spacing.xs,
  background: colors.bgPanel,
  border: `1px solid ${colors.borderStrong}`,
  borderRadius: radius.pill,
  boxShadow: shadow.panel,
  zIndex: zIndex.toast,
  backdropFilter: "blur(8px)",
});

const tabStyle = (active: boolean) =>
  css({
    padding: `${spacing.sm} ${spacing.lg}`,
    borderRadius: radius.pill,
    fontSize: fontSize.sm,
    fontWeight: 700,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    cursor: "pointer",
    transition: "background 120ms ease-out, color 120ms ease-out",
    background: active
      ? `linear-gradient(135deg, ${colors.gold}, #a97728)`
      : "transparent",
    color: active ? colors.stoneDark : colors.textMuted,
    boxShadow: active ? shadow.glow(colors.accentSoft) : "none",
    "&:hover": {
      color: active ? colors.stoneDark : colors.text,
    },
  });
