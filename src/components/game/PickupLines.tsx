import { defineComponent, onUnmounted, ref } from "vue"
import { css, keyframes } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { groundLabelColor, groundLabelName } from "@/itemArt/aura"
import { MATERIAL_IDS } from "@/data/materials.config"
import { colors, fontSize, radius, spacing, zIndex } from "@/styles/tokens"
import type { BridgeEventMap } from "@/types/events"
import type { GroundDropArt } from "@/types/itemArt"

/** How long a pickup line shows; it fades out over this time (feature 037, FR-016). */
export const PICKUP_LINE_LIFE_MS = 2_000

/** At most this many lines show at once; the oldest gives way (FR-016). */
export const MAX_PICKUP_LINES = 4

/** Where the lines start: below the run HUD's XP bar, timer row and HP bar. */
const LINES_TOP = "6.75rem"

interface PickupLine {
  /** Increases with every line: the list key and the key of its removal timer. */
  id: number
  text: string
  /** The emotion class of the line's colour (emotion keeps one class per colour). */
  colorClass: string
}

/** What one line says and the art its colour comes from. */
interface LineContent {
  text: string
  art: GroundDropArt
}

type LootCollected = BridgeEventMap["run:loot-collected"]

/**
 * The lines one direct credit shows (contracts/loot-claims.md "Pickup lines"): one per item, one per
 * material (" ×N" when N > 1), then the gold and the diamonds by their amount. The text is the
 * ground label's name prefixed with "+ ", except the amounts ("+ 184 Gold", "+ 3 Diamonds").
 */
const lineContentsOf = (loot: LootCollected): LineContent[] => {
  const contents: LineContent[] = []
  for (const item of loot.items) {
    const art: GroundDropArt = {
      kind: "item",
      baseId: item.baseId,
      rarity: item.rarity,
      level: item.level,
    }
    contents.push({ text: `+ ${groundLabelName(art)}`, art })
  }
  const materials = loot.materials ?? {}
  for (const material of MATERIAL_IDS) {
    const count = materials[material] ?? 0
    if (count <= 0) continue
    const art: GroundDropArt = { kind: "material", material }
    const countSuffix = count > 1 ? ` ×${count}` : ""
    contents.push({ text: `+ ${groundLabelName(art)}${countSuffix}`, art })
  }
  if (loot.gold > 0) {
    contents.push({
      text: `+ ${loot.gold} Gold`,
      art: { kind: "currency", currency: "gold", amount: loot.gold },
    })
  }
  if (loot.diamonds > 0) {
    contents.push({
      text: `+ ${loot.diamonds} Diamonds`,
      art: { kind: "currency", currency: "diamonds", amount: loot.diamonds },
    })
  }
  return contents
}

/**
 * Pickup lines (feature 037, US3, FR-015, FR-016): loot the game credited without a ground pickup,
 * because the ground was full (`run:loot-collected` with `direct: true`), is named by a short line
 * near the top of the run screen, in the colour of its ground label. Each line fades out over
 * `PICKUP_LINE_LIFE_MS`; at most `MAX_PICKUP_LINES` show, the oldest gives way (the loot is credited
 * either way). The lines never take touch, and close when the run ends.
 */
export const PickupLines = defineComponent({
  name: "PickupLines",
  setup() {
    // useBridge removes every listener registered through it before the component unmounts.
    const bridge = useBridge()
    const lines = ref<PickupLine[]>([])
    const removalTimers = new Map<number, ReturnType<typeof setTimeout>>()
    let nextLineId = 0

    const stopTimer = (lineId: number): void => {
      const timer = removalTimers.get(lineId)
      if (timer === undefined) return
      clearTimeout(timer)
      removalTimers.delete(lineId)
    }

    const removeLine = (lineId: number): void => {
      stopTimer(lineId)
      lines.value = lines.value.filter((line) => line.id !== lineId)
    }

    const clearLines = (): void => {
      for (const timer of removalTimers.values()) clearTimeout(timer)
      removalTimers.clear()
      if (lines.value.length > 0) lines.value = []
    }

    bridge.on("run:loot-collected", (loot) => {
      if (loot.direct !== true) return
      const added = lineContentsOf(loot).map(
        ({ text, art }): PickupLine => ({
          id: nextLineId++,
          text,
          colorClass: css({ color: groundLabelColor(art) }),
        })
      )
      if (added.length === 0) return
      for (const line of added) {
        removalTimers.set(
          line.id,
          setTimeout(() => removeLine(line.id), PICKUP_LINE_LIFE_MS)
        )
      }
      const shown = [...lines.value, ...added]
      const overflow = shown.length - MAX_PICKUP_LINES
      for (let index = 0; index < overflow; index++) stopTimer(shown[index].id)
      lines.value = overflow > 0 ? shown.slice(overflow) : shown
    })
    bridge.on("run:ended", clearLines)

    onUnmounted(clearLines)

    return () => (
      <div class={rootStyle} data-testid="pickup-lines">
        {lines.value.map((line) => (
          <div key={line.id} class={[lineStyle, line.colorClass]} data-testid="pickup-line">
            {line.text}
          </div>
        ))}
      </div>
    )
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

// Fully visible for most of the life, then fading while drifting up (transform and opacity only).
const fadeOut = keyframes({
  "0%": { opacity: 1, transform: "translate3d(0, 0, 0)" },
  "70%": { opacity: 1, transform: "translate3d(0, -0.25rem, 0)" },
  "100%": { opacity: 0, transform: "translate3d(0, -0.75rem, 0)" },
})

const rootStyle = css({
  position: "absolute",
  top: `calc(env(safe-area-inset-top, 0px) + ${LINES_TOP})`,
  left: 0,
  right: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xs,
  padding: `0 ${spacing.lg}`,
  pointerEvents: "none",
  zIndex: zIndex.hud,
})

const lineStyle = css({
  padding: `${spacing.xxs} ${spacing.sm}`,
  background: colors.bgPanel,
  border: `0.0625rem solid ${colors.borderStrong}`,
  borderRadius: radius.sm,
  fontSize: fontSize.sm,
  fontWeight: 700,
  whiteSpace: "nowrap",
  pointerEvents: "none",
  willChange: "transform, opacity",
  animation: `${fadeOut} ${PICKUP_LINE_LIFE_MS}ms ease-out forwards`,
})
