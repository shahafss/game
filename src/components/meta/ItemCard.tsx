import { defineComponent, computed, type PropType } from "vue";
import { css, cx } from "@emotion/css";
import type { Item } from "@/types/item";
import { MAX_ITEM_LEVEL } from "@/types/item";
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens";
import { rarityPalette } from "@/styles/tokens";
import { RARITY_CONFIG } from "@/data/rarity.config";
import { getItemBase } from "@/data/items.catalog";

export const ItemCard = defineComponent({
  name: "ItemCard",
  props: {
    item: {
      type: Object as PropType<Item>,
      required: true,
    },
    selected: {
      type: Boolean,
      default: false,
    },
    compact: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    select: (_item: Item) => true,
  },
  setup(props, { emit }) {
    const base = computed(() => getItemBase(props.item.baseId));
    const palette = computed(() => rarityPalette[props.item.rarity]);

    const statsList = computed(() =>
      Object.entries(props.item.baseStats)
        .filter(([, value]) => typeof value === "number" && value !== 0)
        .map(([key, value]) => ({ key, value: value as number })),
    );

    return () => (
      <button
        type="button"
        class={cx(
          cardStyle(palette.value.fg, palette.value.bg, palette.value.glow),
          props.selected ? selectedStyle(palette.value.fg) : undefined,
          props.compact ? compactStyle : undefined,
        )}
        onClick={() => emit("select", props.item)}
      >
        <header class={headerStyle}>
          <span class={rarityTagStyle(palette.value.fg, palette.value.bg)}>
            {RARITY_CONFIG[props.item.rarity].label}
          </span>
          <span class={levelStyle(props.item.level)}>+{props.item.level}</span>
        </header>
        <div class={titleStyle}>{base.value?.displayName ?? props.item.baseId}</div>
        <div class={slotStyle}>{props.item.slot}</div>
        {!props.compact && (
          <ul class={statsStyle}>
            {statsList.value.map((stat) => (
              <li key={stat.key} class={statRowStyle}>
                <span class={statKeyStyle}>{formatStatKey(stat.key)}</span>
                <span class={statValueStyle}>{formatStatValue(stat.key, stat.value)}</span>
              </li>
            ))}
          </ul>
        )}
        <footer class={footerStyle}>
          <span class={investedStyle}>
            Invested: <strong>{props.item.investedDiamonds}</strong>
          </span>
          {props.item.level >= MAX_ITEM_LEVEL && <span class={maxBadgeStyle}>MAX</span>}
        </footer>
      </button>
    );
  },
});

const formatStatKey = (key: string): string =>
  key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();

const formatStatValue = (key: string, value: number): string => {
  const isPercent = key === "critChance" || key === "critDmg" || key === "attackSpeed";
  if (isPercent) {
    const pct = Math.round(value * 100);
    return `${pct >= 0 ? "+" : ""}${pct}%`;
  }
  return value >= 0 ? `+${value}` : `${value}`;
};

const cardStyle = (fg: string, bg: string, glow: string) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.xs,
    padding: spacing.md,
    background: `linear-gradient(180deg, ${bg}, rgba(0,0,0,0.35))`,
    border: `1px solid ${fg}55`,
    borderRadius: radius.lg,
    color: colors.text,
    textAlign: "left",
    minHeight: "120px",
    cursor: "pointer",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}, border-color ${transition.fast}`,
    boxShadow: `0 0 0 0 ${glow}`,
    "&:hover": {
      transform: "translateY(-2px)",
      boxShadow: `0 10px 24px -14px ${glow}`,
      borderColor: `${fg}aa`,
    },
  });

const selectedStyle = (fg: string) =>
  css({
    borderColor: fg,
    boxShadow: `0 0 0 2px ${fg}, 0 12px 32px -12px ${fg}88`,
    transform: "translateY(-2px)",
  });

const compactStyle = css({
  minHeight: "72px",
});

const headerStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
});

const rarityTagStyle = (fg: string, bg: string) =>
  css({
    padding: `2px ${spacing.sm}`,
    borderRadius: radius.pill,
    fontSize: fontSize.xs,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    background: bg,
    color: fg,
  });

const levelStyle = (level: number) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    color: level >= MAX_ITEM_LEVEL ? colors.gold : colors.text,
  });

const titleStyle = css({
  fontSize: fontSize.md,
  fontWeight: 600,
});

const slotStyle = css({
  fontSize: fontSize.xs,
  textTransform: "uppercase",
  letterSpacing: "0.12em",
  color: colors.textMuted,
});

const statsStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  marginTop: spacing.xs,
});

const statRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  fontSize: fontSize.xs,
  color: colors.textMuted,
});

const statKeyStyle = css({
  color: colors.textDim,
});

const statValueStyle = css({
  color: colors.success,
  fontWeight: 600,
});

const footerStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  marginTop: "auto",
  paddingTop: spacing.xs,
  borderTop: `1px dashed ${colors.border}`,
  fontSize: fontSize.xs,
  color: colors.textMuted,
});

const investedStyle = css({
  display: "inline-flex",
  gap: spacing.xs,
  "& strong": { color: colors.diamond, fontWeight: 700 },
});

const maxBadgeStyle = css({
  padding: `0 ${spacing.sm}`,
  borderRadius: radius.pill,
  background: `${colors.gold}22`,
  color: colors.gold,
  fontWeight: 700,
  letterSpacing: "0.1em",
});
