import { computed, defineComponent, ref } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { nanoid } from "nanoid"
import { ENEMY_CAP } from "@/data/crowd.config"
import { createItem } from "@/data/itemFactory"
import { LOOT_SHOWCASE_GEAR_BASE_ID, lootShowcaseSlots } from "@/data/lootShowcase.rules"
import { toItemId } from "@/types/ids"
import { REGULAR_ARCHETYPES } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"
import { DEBUG_SPEEDS, minuteJumpTarget, nextBossJumpTarget } from "@/data/stageClock.rules"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"
import type { ClockDisplay, DebugSpeed } from "@/types/stages"

// Feature 015 T032 (research R14; contracts/bridge-ui.md "Dev controls panel"; FR-047a): DEV-only
// controls to judge a 15-minute stage quickly. Mounted by HudLayer under import.meta.env.DEV. It
// holds no run state beyond the shown speed and the invulnerable flag, and sends only commands.

const MIN_TOUCH_TARGET = "2.75rem"

// Feature 016 T028 (research R13; FR-027, FR-028): the dev spawn and the feature override.
type DebugSpawnType = RegularArchetype | "splitterCopy"
/** The order of the type button: the drawable types, then the splitter copy (never forced). */
const DEBUG_SPAWN_TYPE_CYCLE: readonly DebugSpawnType[] = [...REGULAR_ARCHETYPES, "splitterCopy"]
const DEBUG_SPAWN_COUNTS = [1, 10, 50] as const

/**
 * Feature 037 Revision 2 (research R16; FR-028): the dev boss chest lands this far right of the
 * hero, outside the 80 px pickup radius, so the player walks onto it.
 */
const DEV_CHEST_OFFSET_PX = 120

/**
 * Collapsed to one small `DEV` button so it does not cover play. The jump targets come from the
 * pure rules and the stage time from `run:stage-clock`.
 */
export const DevControls = defineComponent({
  name: "DevControls",
  props: {
    stageNumber: { type: Number as PropType<number>, required: true },
  },
  setup(props) {
    const bridge = useBridge()

    const expanded = ref(false)
    const stageTimeMs = ref(0)
    const display = ref<ClockDisplay>("playing")
    const paused = ref(false)
    const speed = ref<DebugSpeed>(1)
    const invulnerable = ref(false)
    // Feature 021 T019: whether the obstacle shape outlines are shown (a new run starts with them off).
    const outlines = ref(false)
    // Local selection only; nothing is saved. The forced type resets with every new run.
    const selectedType = ref<DebugSpawnType>(DEBUG_SPAWN_TYPE_CYCLE[0])
    const forcedType = ref<RegularArchetype | null>(null)

    bridge.on("run:started", () => {
      speed.value = 1
      invulnerable.value = false
      outlines.value = false
      paused.value = false
      forcedType.value = null
    })
    bridge.on("run:stage-clock", (event) => {
      if (stageTimeMs.value !== event.stageTimeMs) stageTimeMs.value = event.stageTimeMs
      if (display.value !== event.display) display.value = event.display
    })
    bridge.on("run:paused", () => {
      if (!paused.value) paused.value = true
    })
    bridge.on("run:resumed", () => {
      if (paused.value) paused.value = false
    })

    const jumpsBlocked = computed(() => paused.value || display.value === "bossFight")
    const minuteTarget = computed(() => minuteJumpTarget(props.stageNumber, stageTimeMs.value))
    const bossTarget = computed(() => nextBossJumpTarget(props.stageNumber, stageTimeMs.value))
    const minuteDisabled = computed(() => jumpsBlocked.value || minuteTarget.value === null)
    const bossDisabled = computed(() => jumpsBlocked.value || bossTarget.value === null)

    const jumpTo = (target: number | null): void => {
      if (target === null || jumpsBlocked.value) return
      bridge.emit("cmd:debug-jump-to-time", { stageTimeMs: target })
    }

    const cycleSpeed = (): void => {
      const index = DEBUG_SPEEDS.indexOf(speed.value)
      speed.value = DEBUG_SPEEDS[(index + 1) % DEBUG_SPEEDS.length]
      bridge.emit("cmd:debug-set-speed", { speed: speed.value })
    }

    // The scene ignores the command only while paused, so a boss fight stays allowed (crowd stress test).
    const spawnCrowd = (): void => {
      if (paused.value) return
      bridge.emit("cmd:debug-spawn-crowd", { count: ENEMY_CAP })
    }

    const cycleType = (): void => {
      const index = DEBUG_SPAWN_TYPE_CYCLE.indexOf(selectedType.value)
      selectedType.value = DEBUG_SPAWN_TYPE_CYCLE[(index + 1) % DEBUG_SPAWN_TYPE_CYCLE.length]
    }

    const spawnSelected = (count: 1 | 10 | 50): void => {
      bridge.emit("cmd:debug-spawn-type", { archetype: selectedType.value, count })
    }

    // A splitter copy is never drawn by the stream, so it cannot be forced.
    const forceSelected = (): void => {
      if (paused.value) return
      const archetype = selectedType.value
      if (archetype === "splitterCopy") return
      forcedType.value = archetype
      bridge.emit("cmd:debug-feature-override", { archetype })
    }

    const clearForce = (): void => {
      if (paused.value) return
      forcedType.value = null
      bridge.emit("cmd:debug-feature-override", { archetype: null })
    }

    // Feature 025 T029: one drop of every look around the hero, to judge the ground art and aura.
    const spawnShowcase = (): void => {
      if (paused.value) return
      for (const slot of lootShowcaseSlots()) {
        if (slot.kind === "gear") {
          const item = createItem({
            id: toItemId(nanoid(10)),
            baseId: LOOT_SHOWCASE_GEAR_BASE_ID,
            rarity: slot.rarity,
          })
          bridge.emit("cmd:debug-spawn-loot", { kind: "gear", dx: slot.dx, dy: slot.dy, item })
        } else {
          bridge.emit("cmd:debug-spawn-loot", {
            kind: "material",
            dx: slot.dx,
            dy: slot.dy,
            material: slot.material,
          })
        }
      }
    }

    // Feature 037 Revision 2: a boss chest beside the hero; it behaves like a real boss chest.
    const spawnChest = (): void => {
      if (paused.value) return
      bridge.emit("cmd:debug-spawn-loot", { kind: "chest", dx: DEV_CHEST_OFFSET_PX, dy: 0 })
    }

    const makeInvulnerable = (): void => {
      invulnerable.value = true
      bridge.emit("cmd:debug-invulnerable", {})
    }

    const toggleOutlines = (): void => {
      outlines.value = !outlines.value
      bridge.emit("cmd:debug-obstacle-outlines", { visible: outlines.value })
    }

    const killHero = (): void => {
      bridge.emit("cmd:debug-kill-hero", {})
    }

    return () => (
      <div class={rootStyle}>
        <button
          type="button"
          class={toggleStyle}
          data-testid="dev-controls-toggle"
          onClick={() => {
            expanded.value = !expanded.value
          }}
        >
          DEV
        </button>
        {expanded.value && (
          <div class={panelStyle}>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-jump-minute"
              disabled={minuteDisabled.value}
              onClick={() => jumpTo(minuteTarget.value)}
            >
              +1:00
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-jump-boss"
              disabled={bossDisabled.value}
              onClick={() => jumpTo(bossTarget.value)}
            >
              Next boss
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-speed"
              onClick={cycleSpeed}
            >
              {`Speed ×${speed.value}`}
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-spawn-crowd"
              disabled={paused.value}
              onClick={spawnCrowd}
            >
              Spawn crowd
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-spawn-showcase"
              disabled={paused.value}
              onClick={spawnShowcase}
            >
              Loot showcase
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-spawn-chest"
              disabled={paused.value}
              onClick={spawnChest}
            >
              Spawn chest
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-type-cycle"
              onClick={cycleType}
            >
              {`Type: ${selectedType.value}`}
            </button>
            {DEBUG_SPAWN_COUNTS.map((count) => (
              <button
                key={count}
                type="button"
                class={buttonStyle}
                data-testid={`dev-spawn-${count}`}
                onClick={() => spawnSelected(count)}
              >
                {`×${count}`}
              </button>
            ))}
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-force-type"
              disabled={paused.value || selectedType.value === "splitterCopy"}
              onClick={forceSelected}
            >
              {forcedType.value === null ? "Force type" : `Forced: ${forcedType.value}`}
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-clear-force"
              disabled={paused.value}
              onClick={clearForce}
            >
              Clear force
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-invulnerable"
              onClick={makeInvulnerable}
            >
              {invulnerable.value ? "Invulnerable ON" : "Invulnerable"}
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-kill-hero"
              onClick={killHero}
            >
              Kill hero
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-obstacle-outlines"
              onClick={toggleOutlines}
            >
              {outlines.value ? "Outlines ON" : "Outlines"}
            </button>
          </div>
        )}
      </div>
    )
  },
})

const rootStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: spacing.xs,
  // The root can be as wide as the HUD column and would cover the play field: only the button and
  // the panel take touches.
  pointerEvents: "none",
  transform: "translateZ(0)",
})

const toggleStyle = css({
  minWidth: MIN_TOUCH_TARGET,
  minHeight: MIN_TOUCH_TARGET,
  padding: `0 ${spacing.sm}`,
  fontSize: "0.625rem",
  fontWeight: 900,
  letterSpacing: "0.18em",
  color: colors.text,
  background: "rgba(59, 47, 34, 0.78)",
  border: `0.125rem solid ${colors.stone}`,
  borderRadius: radius.md,
  touchAction: "manipulation",
  pointerEvents: "auto",
})

const panelStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: spacing.xs,
  padding: spacing.xs,
  background: "rgba(59, 47, 34, 0.78)",
  border: `0.125rem solid rgba(107, 94, 75, 0.38)`,
  borderRadius: radius.md,
  pointerEvents: "auto",
})

const buttonStyle = css({
  minWidth: MIN_TOUCH_TARGET,
  minHeight: MIN_TOUCH_TARGET,
  padding: `0 ${spacing.sm}`,
  fontSize: fontSize.xs,
  fontWeight: 800,
  color: colors.text,
  background: colors.stoneDark,
  border: `0.125rem solid ${colors.stone}`,
  borderRadius: radius.md,
  touchAction: "manipulation",
  "&:disabled": { opacity: 0.4 },
})
