import { computed, defineComponent } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { colors, radius } from "@/styles/tokens"
import type { RunBuild, RunBuildSlot } from "@/types/skills"
import type { CardIconKey } from "@/assets/cardIcons/layout"
import { cardIconSheetClass, cardIconStyle } from "@/components/game/levelUp/cardIcon"

/** Slots per row (FR-004): the run holds at most 6 actives and 6 passives. */
const SLOTS_PER_KIND = 6

/** What one slot shows (data-model.md section 5); `null` is an empty slot. */
interface BuildStripSlot {
  cardKey: string
  level: number
  iconKey: CardIconKey
  isMega: boolean
  offered: boolean
}

/**
 * Feature 030 (FR-004 to FR-007): the run build as 12 slots (6 actives, a divider, 6 passives) in
 * build order. Slots whose skill is in the current offer are outlined in gold; an active or basic card at level 5
 * (its Mega form) gets the mega icon and a gold frame. The slot view models are computed once per
 * change of `build` or `offeredKeys`, never in the render block.
 */
export const BuildStrip = defineComponent({
  name: "BuildStrip",
  props: {
    build: { type: Object as PropType<RunBuild>, required: true },
    offeredKeys: { type: Object as PropType<ReadonlySet<string>>, required: true },
  },
  setup(props) {
    const toSlots = (owned: ReadonlyArray<RunBuildSlot>, canBeMega: boolean) =>
      Array.from({ length: SLOTS_PER_KIND }, (_unused, index): BuildStripSlot | null => {
        const entry = owned[index]
        if (entry === undefined) return null
        const isMega = canBeMega && entry.level >= 5
        return {
          cardKey: entry.cardKey,
          level: entry.level,
          iconKey: (isMega ? `${entry.cardKey}_mega` : entry.cardKey) as CardIconKey,
          isMega,
          offered: props.offeredKeys.has(entry.cardKey),
        }
      })

    const activeSlots = computed(() => toSlots(props.build.actives, true))
    const passiveSlots = computed(() => toSlots(props.build.passives, false))

    const renderSlot = (kind: "active" | "passive", slot: BuildStripSlot | null, index: number) => (
      <div
        key={`${kind}-${index}`}
        class={slotStyle(slot !== null && slot.offered, slot !== null && slot.isMega)}
        data-testid={`build-slot-${kind}-${index}`}
        data-card-key={slot === null ? "" : slot.cardKey}
        data-level={slot === null ? "0" : String(slot.level)}
        data-offered={slot !== null && slot.offered ? "true" : "false"}
        data-mega={slot !== null && slot.isMega ? "true" : "false"}
      >
        {slot !== null && (
          <>
            <span
              class={[cardIconSheetClass, slot.isMega ? megaIconStyle : iconStyle]}
              style={cardIconStyle(slot.iconKey)}
              data-testid="build-icon"
              data-icon-key={slot.iconKey}
            />
            <span class={levelBadgeStyle}>{slot.level}</span>
          </>
        )}
      </div>
    )

    return () => (
      <div class={stripStyle} data-testid="build-strip">
        {activeSlots.value.map((slot, index) => renderSlot("active", slot, index))}
        <span class={dividerStyle} data-testid="build-divider" />
        {passiveSlots.value.map((slot, index) => renderSlot("passive", slot, index))}
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const stripStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "0.125rem",
  maxWidth: "100%",
})

/** A 0.125 rem line with equal side margins (0.1875 rem each, 0.5 rem in all). */
const dividerStyle = css({
  flexShrink: 0,
  width: "0.125rem",
  height: "1.5rem",
  margin: "0 0.1875rem",
  background: colors.iron,
})

// The icon fills the 22 px inner slot (1.5 rem box minus its 1 px borders; 20 px with the 2 px
// Mega border); the level badge overlays a corner
const iconStyle = css({ "--icon-size": "1.375rem" })
// A Mega slot has a 0.125 rem gold border, so its inner box is 20 px
const megaIconStyle = css({ "--icon-size": "1.25rem" })

/** The four slot looks, built once (Principle V): keyed by offered and mega. */
const buildSlotStyle = (offered: boolean, isMega: boolean) =>
  css({
    position: "relative",
    flexShrink: 0,
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "1.5rem",
    height: "1.5rem",
    background: colors.ironDeep,
    border: `${isMega ? "0.125rem" : "0.0625rem"} solid ${isMega ? colors.gold : colors.iron}`,
    borderRadius: radius.sm,
    lineHeight: 0,
    ...(offered ? { outline: `0.125rem solid ${colors.gold}`, outlineOffset: "0" } : {}),
  })

const slotStyles = {
  plain: buildSlotStyle(false, false),
  offered: buildSlotStyle(true, false),
  mega: buildSlotStyle(false, true),
  offeredMega: buildSlotStyle(true, true),
}

const slotStyle = (offered: boolean, isMega: boolean): string =>
  offered
    ? isMega
      ? slotStyles.offeredMega
      : slotStyles.offered
    : isMega
      ? slotStyles.mega
      : slotStyles.plain

const levelBadgeStyle = css({
  position: "absolute",
  right: "-0.125rem",
  bottom: "-0.125rem",
  minWidth: "0.6875rem",
  padding: "0 0.0625rem",
  boxSizing: "border-box",
  background: colors.inkDeep,
  color: colors.parchment,
  borderRadius: "0.125rem",
  fontSize: "0.6875rem",
  fontWeight: 800,
  lineHeight: 1,
  textAlign: "center",
})
