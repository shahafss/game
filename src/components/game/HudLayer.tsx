import { defineComponent, onMounted, ref, watchEffect } from "vue";
import { css } from "@emotion/css";
import { useCharacterStats } from "@/composables/useCharacterStats";
import { useBridge } from "@/composables/useBridge";
import { colors, fontSize, radius, spacing, zIndex } from "@/styles/tokens";

interface HpState {
  hp: number;
  max: number;
}

interface CombatState {
  fps: number;
  enemyCount: number;
  projectileCount: number;
}

/**
 * Vue DOM HUD. Subscribes to bridge events for live HP + computed stats
 * for Move Speed. Renders above the Phaser canvas.
 */
export const HudLayer = defineComponent({
  name: "HudLayer",
  setup() {
    const { stats } = useCharacterStats();
    const bridge = useBridge();

    const live = ref<HpState>({ hp: stats.value.hp, max: stats.value.hp });
    const combat = ref<CombatState>({
      fps: 0,
      enemyCount: 0,
      projectileCount: 0,
    });
    const fillRef = ref<HTMLDivElement | null>(null);

    onMounted(() => {
      bridge.on("run:hp-changed", (event) => {
        live.value = { hp: event.hp, max: event.max };
      });
      bridge.on("run:combat-stats", (event) => {
        combat.value = {
          fps: event.fps,
          enemyCount: event.enemyCount,
          projectileCount: event.projectileCount,
        };
      });
    });

    watchEffect(() => {
      const el = fillRef.value;
      if (!el) return;
      const ratio =
        live.value.max <= 0
          ? 0
          : Math.max(0, Math.min(1, live.value.hp / live.value.max));
      el.style.width = `${ratio * 100}%`;
    });

    return () => {
      const s = stats.value;
      return (
        <div class={rootStyle}>
          <div class={topBlockStyle}>
            <div class={hpRowStyle}>
              <span class={hpLabelStyle}>HP</span>
              <div class={barShellStyle}>
                <div ref={fillRef} class={barFillStyle} />
              </div>
              <span class={hpValueStyle}>
                {Math.round(live.value.hp)} / {Math.round(live.value.max)}
              </span>
            </div>

            <div class={statsRowStyle}>
              <StatPill label="SPD" value={Math.round(s.moveSpeed)} />
              <StatPill label="ATK" value={Math.round(s.atk)} />
              <StatPill label="DEF" value={Math.round(s.def)} />
              <StatPill
                label="CRIT"
                value={`${Math.round(s.critChance * 100)}%`}
              />
            </div>

            <div class={statsRowStyle}>
              <StatPill label="FPS" value={combat.value.fps} />
              <StatPill label="ORCS" value={combat.value.enemyCount} />
              <StatPill label="SHOTS" value={combat.value.projectileCount} />
            </div>
          </div>
        </div>
      );
    };
  },
});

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
    );
  },
});

const rootStyle = css({
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  zIndex: zIndex.hud,
  pointerEvents: "none",
  padding: `calc(env(safe-area-inset-top, 0px) + ${spacing.md}) ${spacing.lg} 0`,
});

const topBlockStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  maxWidth: "640px",
});

const hpRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  padding: `${spacing.xs} ${spacing.md}`,
  background: colors.bgPanel,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.pill,
  boxShadow: `inset 0 0 0 1px rgba(0,0,0,0.3)`,
  backdropFilter: "blur(6px)",
});

const hpLabelStyle = css({
  fontSize: fontSize.xs,
  letterSpacing: "0.12em",
  color: colors.gold,
  fontWeight: 700,
  width: "24px",
});

const barShellStyle = css({
  flex: 1,
  height: "10px",
  borderRadius: radius.pill,
  background: "rgba(0,0,0,0.55)",
  border: `1px solid ${colors.borderStrong}`,
  overflow: "hidden",
});

const barFillStyle = css({
  height: "100%",
  background: `linear-gradient(90deg, #6b0f0f, ${colors.hp})`,
  boxShadow: `0 0 12px ${colors.hp}88`,
  transition: "width 120ms ease-out",
});

const hpValueStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  fontVariantNumeric: "tabular-nums",
  minWidth: "72px",
  textAlign: "right",
});

const statsRowStyle = css({
  display: "flex",
  gap: spacing.xs,
  flexWrap: "wrap",
});

const pillStyle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: spacing.xs,
  padding: `2px ${spacing.sm}`,
  background: colors.bgPanel,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  backdropFilter: "blur(6px)",
});

const pillLabelStyle = css({
  color: colors.textDim,
  letterSpacing: "0.1em",
  fontWeight: 700,
});

const pillValueStyle = css({
  color: colors.gold,
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
});
