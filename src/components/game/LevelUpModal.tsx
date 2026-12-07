import { computed, defineComponent, ref, onMounted, onBeforeUnmount } from "vue"
import type { VNode } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { onRunOver } from "@/composables/useRunOver"
import { colors, fontSize, radius, spacing, zIndex } from "@/styles/tokens"
import type { RunBuild, SkillCard } from "@/types/skills"
import { BuildStrip } from "@/components/game/levelUp/BuildStrip"
import { OfferCard } from "@/components/game/levelUp/OfferCard"
import { cardFace } from "@/components/game/levelUp/cardFace"
import { warmCardIconSheet } from "@/components/game/levelUp/cardIcon"
import {
  CHEST_EXIT_MS,
  HEADER_FADE_MS,
  PICK_ANIM_MS,
  TITLE_GLINT_MS,
  chestExitKeyframes,
  headerFadeKeyframes,
  reducedMotion,
  reducedMotionOut,
  screenFadeKeyframes,
  titleGlintKeyframes,
} from "@/components/game/levelUp/levelUpMotion"

/**
 * Entrance delay of the level-up cards (FR-030): the XP bar flashes for this long first, and a
 * stray tap during the flash cannot pick a card.
 */
export const LEVEL_UP_FLASH_MS = 250

const EMPTY_BUILD: RunBuild = { actives: [], passives: [], basicCardKey: null }

/**
 * LevelUpModal — appears as a full-screen overlay when `run:levelup-offer` fires: a title plate,
 * one row of 1 to 3 cards and a hint. Clicking a card emits `cmd:select-levelup-card`, which tells
 * LevelUpDirector to apply the effect and resume the paused Phaser scene. The chest screen
 * (`run:skill-chest-opened`) uses the same shell with display-only cards and a Continue button.
 *
 * The scene is paused when this modal is visible, so the background canvas
 * shows the frozen last-frame (intentional "game-pause" aesthetic).
 */
export const LevelUpModal = defineComponent({
  name: "LevelUpModal",
  setup() {
    const bridge = useBridge()
    const visible = ref(false)
    const cards = ref<SkillCard[]>([])
    const build = ref<RunBuild>(EMPTY_BUILD)
    // Feature 028 (FR-022): the skill chest screen shows the applied upgrades, display only.
    const chestMode = ref(false)

    // Computed once per offer, never in the render block (Principle V)
    const faces = computed(() =>
      cards.value.map((card) => cardFace(card, build.value, chestMode.value ? "chest" : "offer"))
    )

    // Feature 030 (FR-005): the strip outlines the owned skills that are on the shown cards
    const offeredKeys = computed<ReadonlySet<string>>(
      () => new Set(cards.value.map((card) => card.cardKey))
    )

    // Feature 030 (FR-020): the first tap stores the card id and starts the pick animation; the
    // command goes out when it ends, so the run stays paused until then.
    const pickedCardId = ref<string | null>(null)

    let entranceTimer: ReturnType<typeof setTimeout> | null = null
    let pickTimer: ReturnType<typeof setTimeout> | null = null
    // Feature 030 (FR-018): after Continue the chest fades out; one timer then hides it and emits
    // the close command. Only an unmount or the end of the run clears it, so the close is never
    // lost while the run lasts (data-model.md 6).
    const chestClosing = ref(false)
    let chestExitTimer: ReturnType<typeof setTimeout> | null = null

    const clearEntranceTimer = (): void => {
      if (entranceTimer === null) return
      clearTimeout(entranceTimer)
      entranceTimer = null
    }

    const clearPickTimer = (): void => {
      if (pickTimer === null) return
      clearTimeout(pickTimer)
      pickTimer = null
    }

    const clearChestExitTimer = (): void => {
      if (chestExitTimer === null) return
      clearTimeout(chestExitTimer)
      chestExitTimer = null
    }

    // The run is over: close the offer or the chest and drop every timer without sending the
    // pick or close command it was waiting to send, so it cannot reach the next run (feature 033).
    onRunOver(() => {
      clearEntranceTimer()
      clearPickTimer()
      clearChestExitTimer()
      visible.value = false
      chestMode.value = false
      chestClosing.value = false
      pickedCardId.value = null
    })

    onMounted(() => {
      bridge.on("run:levelup-offer", (event) => {
        // The cards show up after the flash; a newer offer restarts the wait and cancels a
        // pick that is still animating (the director still waits for a pick).
        clearEntranceTimer()
        clearPickTimer()
        pickedCardId.value = null
        visible.value = false
        chestMode.value = false
        cards.value = event.cards
        build.value = event.build
        entranceTimer = setTimeout(() => {
          entranceTimer = null
          visible.value = true
        }, LEVEL_UP_FLASH_MS)
      })

      // Loads the icon sheet before the first level-up (it guards itself: once per session)
      bridge.on("run:started", () => {
        warmCardIconSheet()
      })

      // The chest screen is shown at once: the upgrades are already applied.
      bridge.on("run:skill-chest-opened", (event) => {
        clearEntranceTimer()
        clearPickTimer()
        pickedCardId.value = null
        chestMode.value = true
        cards.value = event.upgrades
        build.value = event.build
        visible.value = true
      })
    })

    onBeforeUnmount(() => {
      clearEntranceTimer()
      clearPickTimer()
      clearChestExitTimer()
    })

    const handlePick = (card: SkillCard): void => {
      if (pickedCardId.value !== null) return
      pickedCardId.value = card.id
      pickTimer = setTimeout(() => {
        pickTimer = null
        pickedCardId.value = null
        visible.value = false
        bridge.emit("cmd:select-levelup-card", { cardKey: card.cardKey })
      }, PICK_ANIM_MS)
    }

    const handleCloseChest = (): void => {
      if (chestClosing.value) return
      chestClosing.value = true
      chestExitTimer = setTimeout(() => {
        chestExitTimer = null
        chestClosing.value = false
        // A newer offer may already own the screen; only hide the chest itself
        if (chestMode.value) {
          visible.value = false
          chestMode.value = false
        }
        bridge.emit("cmd:close-skill-chest", {})
      }, CHEST_EXIT_MS)
    }

    /** Both screens: the title plate on top, the card row below. */
    const renderShell = (
      rootTestId: string,
      title: string,
      renderCards: () => VNode[],
      footer: VNode
    ) => (
      <div
        class={[
          overlayStyle,
          pickedCardId.value !== null ? pickingOverlayStyle : "",
          chestMode.value && chestClosing.value ? closingOverlayStyle : "",
        ]}
        data-testid={rootTestId}
        data-closing={chestMode.value && chestClosing.value ? "true" : undefined}
        data-picking={pickedCardId.value !== null ? "true" : undefined}
      >
        <div class={columnStyle}>
          <h2 class={titlePlateStyle} data-testid="levelup-title" data-animated-border="true">
            <span class={titleFaceStyle}>{title}</span>
          </h2>
          <div class={stripWrapStyle}>
            <BuildStrip build={build.value} offeredKeys={offeredKeys.value} />
          </div>
          <div
            class={cardRowStyle(cards.value.length)}
            data-testid="levelup-card-row"
            data-card-count={cards.value.length}
          >
            {renderCards()}
          </div>
          {footer}
        </div>
      </div>
    )

    return () => {
      if (!visible.value) return null

      if (chestMode.value) {
        return renderShell(
          "skill-chest-modal",
          "Skill chest",
          () =>
            cards.value.map((card, index) => (
              <OfferCard
                key={`${card.cardKey}-${index}`}
                face={faces.value[index]}
                testId={`skill-chest-card-${card.cardKey}-${index}`}
                tappable={false}
                entryIndex={index}
              />
            )),
          <button
            type="button"
            class={continueButtonStyle}
            onClick={handleCloseChest}
            data-testid="skill-chest-continue"
          >
            Continue
          </button>
        )
      }

      return renderShell(
        "levelup-modal",
        "Level up",
        () =>
          cards.value.map((card, index) => {
            // The first card of a key keeps the plain test id (the Cypress helpers use it);
            // a repeat of the same key gets its index.
            const isRepeat =
              cards.value.findIndex((other) => other.cardKey === card.cardKey) !== index
            return (
              <OfferCard
                key={card.id}
                face={faces.value[index]}
                testId={
                  isRepeat
                    ? `levelup-card-${card.cardKey}-${index}`
                    : `levelup-card-${card.cardKey}`
                }
                tappable
                entryIndex={index}
                picked={pickedCardId.value === card.id}
                dropped={pickedCardId.value !== null && pickedCardId.value !== card.id}
                onPick={() => handlePick(card)}
              />
            )
          }),
        <p class={hintStyle} data-testid="levelup-hint">
          Choose Your Power
        </p>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflowY: "auto",
  // No backdrop blur: it is the most expensive thing on this screen in WebKit (research R9)
  background: "rgba(14, 11, 7, 0.88)",
  padding: `calc(${spacing.lg} + env(safe-area-inset-top, 0px)) ${spacing.lg} calc(${spacing.lg} + env(safe-area-inset-bottom, 0px))`,
  boxSizing: "border-box",
})

/** The last 200 ms of the pick: the whole screen fades out. */
const pickingOverlayStyle = css({
  animation: `${screenFadeKeyframes} 200ms ease-in ${PICK_ANIM_MS - 200}ms forwards`,
  ...reducedMotionOut,
})

/** The chest exit (FR-018): the whole screen fades out. */
const closingOverlayStyle = css({
  animation: `${chestExitKeyframes} ${CHEST_EXIT_MS}ms ease-in forwards`,
  ...reducedMotionOut,
})

const columnStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.lg,
  width: "100%",
  maxWidth: "32rem",
  margin: "auto",
})

/**
 * The title plate (FR-026, FR-027, research R14): the dark outline, then a bronze frame with a
 * gold wedge circling under it. The wedge layer only turns (`transform`), one composited layer.
 */
const titlePlateStyle = css({
  position: "relative",
  overflow: "hidden",
  isolation: "isolate",
  margin: 0,
  padding: "0.1875rem",
  background: colors.bronzeRim,
  border: `0.1875rem solid ${colors.inkDeep}`,
  borderRadius: radius.md,
  fontSize: fontSize.lg,
  fontWeight: 800,
  lineHeight: 1.2,
  textAlign: "center",
  animation: `${headerFadeKeyframes} ${HEADER_FADE_MS}ms ease-out backwards`,
  "&::before": {
    content: '""',
    position: "absolute",
    zIndex: -1,
    left: "50%",
    top: "50%",
    width: "150%",
    aspectRatio: "1",
    marginLeft: "-75%",
    marginTop: "-75%",
    pointerEvents: "none",
    background: `conic-gradient(from 0deg, transparent 0deg, transparent 300deg, ${colors.gold} 350deg, transparent 360deg)`,
    animation: `${titleGlintKeyframes} ${TITLE_GLINT_MS}ms linear infinite`,
  },
  // Reduced motion: the fade fragment, no glint, a still gold frame (FR-026)
  "@media (prefers-reduced-motion: reduce)": {
    ...reducedMotion["@media (prefers-reduced-motion: reduce)"],
    background: colors.accent,
    "&::before": { display: "none" },
  },
})

/** The plate face inside the frame: bronze with gold text. */
const titleFaceStyle = css({
  position: "relative",
  zIndex: 1,
  display: "block",
  padding: `${spacing.xs} ${spacing.xl}`,
  background: colors.bronze,
  color: colors.gold,
  borderRadius: radius.sm,
})

/** Fades in with the title plate. */
const stripWrapStyle = css({
  maxWidth: "100%",
  animation: `${headerFadeKeyframes} ${HEADER_FADE_MS}ms ease-out backwards`,
  ...reducedMotion,
})

const cardRowStyles = new Map<number, string>()

/** Largest card column; a 3-card row gets `min(MAX, (row width - 2 gaps) / 3)` at any viewport. */
const CARD_COLUMN = `min(8.5rem, calc((100% - 2 * ${spacing.sm}) / 3))`

/** One row of `count` equal columns that never wraps; every N uses the 3-card column, centred. */
export const cardRowStyle = (count: number): string => {
  const cached = cardRowStyles.get(count)
  if (cached !== undefined) return cached
  const created = css({
    display: "grid",
    gridTemplateColumns: `repeat(${count}, ${CARD_COLUMN})`,
    justifyContent: "center",
    alignItems: "stretch",
    gap: spacing.sm,
    width: "100%",
  })
  cardRowStyles.set(count, created)
  return created
}

const hintStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  fontWeight: 600,
  color: colors.parchment,
  textAlign: "center",
})

const continueButtonStyle = css({
  minWidth: "12rem",
  minHeight: "3rem",
  padding: `${spacing.sm} ${spacing.xl}`,
  background: colors.ironDark,
  color: colors.gold,
  border: `0.1875rem solid ${colors.inkDeep}`,
  borderRadius: radius.md,
  outline: `0.125rem solid ${colors.gold}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
  transform: "translate3d(0, 0, 0)",
})
