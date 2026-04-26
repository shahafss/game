import { defineComponent, ref, onMounted } from "vue";
import { css } from "@emotion/css";
import { useBridge } from "@/composables/useBridge";
import {
  colors,
  fontSize,
  radius,
  shadow,
  spacing,
  transition,
  zIndex,
  rarityPalette,
} from "@/styles/tokens";
import type { SkillCard } from "@/types/skills";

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
    const bridge = useBridge();
    const visible = ref(false);
    const cards = ref<SkillCard[]>([]);
    const hoveredKey = ref<string | null>(null);

    onMounted(() => {
      bridge.on("run:levelup-offer", (event) => {
        cards.value = event.cards;
        visible.value = true;
      });
    });

    const handlePick = (cardKey: string): void => {
      visible.value = false;
      bridge.emit({ type: "cmd:select-levelup-card", cardKey });
    };

    const rarityLabel: Record<string, string> = {
      common: "Common",
      uncommon: "Uncommon",
      rare: "Rare",
      epic: "Epic",
      legendary: "Legendary",
    };

    return () => {
      if (!visible.value) return null;

      return (
        <div class={overlayStyle}>
          <div class={panelStyle}>
            {/* Header */}
            <div class={headerStyle}>
              <div class={levelBadgeStyle}>⚔ LEVEL UP</div>
              <h2 class={titleStyle}>Choose Your Power</h2>
              <p class={subtitleStyle}>Select a skill to enhance your warrior</p>
            </div>

            {/* Cards */}
            <div class={cardsRowStyle}>
              {cards.value.map((card) => {
                const pal = rarityPalette[card.rarity];
                const hovered = hoveredKey.value === card.cardKey;
                const isWeapon =
                  card.effect.kind === "new-weapon" ||
                  card.effect.kind === "weapon-upgrade";
                return (
                  <button
                    key={card.cardKey}
                    type="button"
                    class={cardStyle(pal.bg, pal.glow, hovered, card.isMega)}
                    onMouseenter={() => {
                      hoveredKey.value = card.cardKey;
                    }}
                    onMouseleave={() => {
                      hoveredKey.value = null;
                    }}
                    onClick={() => handlePick(card.cardKey)}
                  >
                    {/* Mega Evolution banner */}
                    {card.isMega && (
                      <div class={megaBannerStyle}>✦ MEGA EVOLUTION</div>
                    )}

                    {/* Rarity badge */}
                    <span class={rarityBadgeStyle(pal.fg)}>
                      {rarityLabel[card.rarity] ?? card.rarity}
                    </span>

                    {/* Icon orb */}
                    <div class={iconOrbStyle(pal.glow, hovered, card.isMega)} />

                    {/* Level pip row — only for multi-level skills */}
                    {isWeapon && card.maxLevel > 1 && (
                      <div class={levelPipsRowStyle}>
                        {Array.from({ length: card.maxLevel }).map((_, idx) => (
                          <div
                            key={idx}
                            class={levelPipStyle(idx < card.level, pal.fg, card.isMega)}
                          />
                        ))}
                      </div>
                    )}

                    {/* Title */}
                    <span class={cardTitleStyle(pal.fg, card.isMega)}>{card.title}</span>

                    {/* Description */}
                    <p class={cardDescStyle}>{card.description}</p>

                    {/* Bottom CTA hint */}
                    <span class={ctaStyle(pal.glow, hovered)}>Tap to Select</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      );
    };
  },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(8, 5, 2, 0.9)",
  backdropFilter: "blur(5px)",
  padding: spacing.lg,
});

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "640px",
});

const headerStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.sm,
  textAlign: "center",
});

const levelBadgeStyle = css({
  padding: `${spacing.xs} ${spacing.xl}`,
  background: `linear-gradient(135deg, #6b3a0f, ${colors.gold})`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  fontWeight: 900,
  letterSpacing: "0.25em",
  color: colors.stoneDark,
  boxShadow: `0 0 20px rgba(212, 165, 72, 0.5)`,
  textTransform: "uppercase",
});

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 2px 16px rgba(212, 165, 72, 0.45)`,
});

const subtitleStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textMuted,
});

const cardsRowStyle = css({
  display: "flex",
  gap: spacing.md,
  width: "100%",
  justifyContent: "center",
  flexWrap: "wrap",
});

const rarityBadgeStyle = (fg: string) =>
  css({
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "0.18em",
    color: fg,
    textTransform: "uppercase",
    opacity: 0.9,
  });

const cardDescStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  lineHeight: 1.6,
  margin: 0,
  flexGrow: 1,
});

const ctaStyle = (glow: string, hovered: boolean) =>
  css({
    fontSize: "9px",
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    color: hovered ? glow : "transparent",
    transition: `color ${transition.fast}`,
    fontWeight: 700,
    marginTop: spacing.xs,
    textShadow: hovered ? shadow.glow(glow) : "none",
  });

// ─── Levelling additions ──────────────────────────────────────────────────────

const megaBannerStyle = css({
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  padding: "4px 0",
  background: `linear-gradient(90deg, #7b00ff, #ff00cc, #7b00ff)`,
  backgroundSize: "200% 100%",
  fontSize: "8px",
  fontWeight: 900,
  letterSpacing: "0.22em",
  textTransform: "uppercase",
  color: "#fff",
  textAlign: "center",
  textShadow: "0 0 8px rgba(255,255,255,0.8)",
  borderRadius: `${radius.lg} ${radius.lg} 0 0`,
  animation: "none",
  zIndex: 1,
});

const levelPipsRowStyle = css({
  display: "flex",
  gap: "5px",
  alignItems: "center",
  justifyContent: "center",
});

const levelPipStyle = (filled: boolean, color: string, isMega: boolean) =>
  css({
    width: "10px",
    height: "10px",
    borderRadius: "50%",
    background: filled
      ? isMega
        ? `radial-gradient(circle, #fff 0%, ${color} 60%)`
        : color
      : "rgba(255,255,255,0.1)",
    border: `1.5px solid ${filled ? color : "rgba(255,255,255,0.2)"}`,
    boxShadow: filled && isMega ? `0 0 8px ${color}` : "none",
    transition: `background ${transition.fast}`,
  });

const cardStyle = (bg: string, glow: string, hovered: boolean, isMega = false) =>
  css({
    flex: "1 1 155px",
    maxWidth: "185px",
    minHeight: "220px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: spacing.sm,
    padding: isMega ? `28px ${spacing.lg} ${spacing.lg}` : spacing.lg,
    background: hovered
      ? `linear-gradient(160deg, ${bg}, rgba(36,25,15,0.95))`
      : `linear-gradient(160deg, ${bg}, rgba(26,16,8,0.98))`,
    border: `2px solid ${hovered ? glow : `${glow.replace(/[\d.]+\)$/, "0.45)")}` }`,
    borderRadius: radius.lg,
    cursor: "pointer",
    transition: `all ${transition.base}`,
    transform: hovered ? "translateY(-8px) scale(1.04)" : "none",
    boxShadow: isMega
      ? `0 0 40px rgba(168,0,255,0.6), 0 0 12px ${glow}, 0 12px 36px rgba(0,0,0,0.7)`
      : hovered
        ? `0 0 32px ${glow}, 0 12px 36px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.08)`
        : `0 0 10px ${glow.replace(/[\d.]+\)$/, "0.3)")}, 0 4px 16px rgba(0,0,0,0.55)`,
    position: "relative",
    overflow: "hidden",
    textAlign: "center",
    "&::before": {
      content: '""',
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      height: "1px",
      background: `linear-gradient(90deg, transparent 0%, ${glow} 50%, transparent 100%)`,
      opacity: hovered ? 1 : 0.5,
    },
    "&::after": {
      content: '""',
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: "40px",
      background: `linear-gradient(0deg, ${bg.replace(/[\d.]+\)$/, "0.25)")} 0%, transparent 100%)`,
      pointerEvents: "none",
    },
  });

const cardTitleStyle = (fg: string, isMega = false) =>
  css({
    fontSize: isMega ? fontSize.md : fontSize.md,
    fontWeight: 700,
    color: fg,
    lineHeight: 1.3,
    margin: 0,
    textShadow: isMega ? `0 0 10px ${fg}` : "none",
  });

const iconOrbStyle = (glow: string, hovered: boolean, isMega = false) =>
  css({
    width: isMega ? "60px" : "52px",
    height: isMega ? "60px" : "52px",
    borderRadius: "50%",
    flexShrink: 0,
    background: `radial-gradient(circle at 38% 38%, ${glow.replace(/[\d.]+\)$/, "0.9)")}, ${glow.replace(/[\d.]+\)$/, "0.15)")})`,
    border: `2px solid ${glow}`,
    boxShadow: isMega
      ? `0 0 28px ${glow}, 0 0 12px rgba(168,0,255,0.6), inset 0 0 10px ${glow.replace(/[\d.]+\)$/, "0.3)")}`
      : hovered
        ? `0 0 20px ${glow}, inset 0 0 10px ${glow.replace(/[\d.]+\)$/, "0.3)")}`
        : `0 0 10px ${glow.replace(/[\d.]+\)$/, "0.4)")}`,
    transition: `box-shadow ${transition.fast}`,
  });
