import { defineComponent, type PropType } from "vue"
import { css } from "@emotion/css"
import type { StageId } from "@/types/ids"
import type { StageBlock } from "@/types/stages"
import { stageNumberOf } from "@/data/stages.config"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

const STAGES_PER_BLOCK = 10

/**
 * The stage jump bar above the carousel (feature 013, FR-018): a Frontier chip and one chip per
 * block of ten stages. A chip only asks the carousel to scroll; a block with no unlocked stage is
 * dimmed but stays tappable, so the player can still look at locked stages.
 */
export const StageJumpBar = defineComponent({
  name: "StageJumpBar",
  props: {
    frontierStageId: {
      type: String as unknown as PropType<StageId>,
      required: true,
    },
    blocks: {
      type: Array as PropType<StageBlock[]>,
      required: true,
    },
    /** The stage in view; the chip of the block that holds it is highlighted. */
    viewedStageId: {
      type: String as unknown as PropType<StageId>,
      required: true,
    },
  },
  emits: {
    jump: (_stageId: StageId) => true,
  },
  setup(props, { emit }) {
    const isBlockViewed = (block: StageBlock): boolean => {
      const firstNumber = stageNumberOf(block.firstStageId)
      const viewedNumber = stageNumberOf(props.viewedStageId)
      return viewedNumber >= firstNumber && viewedNumber < firstNumber + STAGES_PER_BLOCK
    }

    // Feature 032 (FR-010): the Frontier chip is active while the frontier stage is in view.
    const isFrontierViewed = (): boolean => props.viewedStageId === props.frontierStageId

    return () => (
      <div class={rowStyle} data-component="stage-jump-bar">
        <button
          type="button"
          class={chipStyle(isFrontierViewed(), true)}
          data-testid="stage-jump-frontier"
          data-active={isFrontierViewed() ? "true" : "false"}
          onClick={() => emit("jump", props.frontierStageId)}
        >
          Frontier
        </button>
        {props.blocks.map((block) => (
          <button
            key={block.firstStageId}
            type="button"
            class={chipStyle(isBlockViewed(block), block.hasUnlocked)}
            data-testid={`stage-jump-${stageNumberOf(block.firstStageId)}`}
            data-active={isBlockViewed(block) ? "true" : "false"}
            data-dimmed={block.hasUnlocked ? "false" : "true"}
            onClick={() => emit("jump", block.firstStageId)}
          >
            {block.label}
          </button>
        ))}
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const rowStyle = css({
  display: "flex",
  gap: spacing.xs,
  width: "100%",
  overflowX: "auto",
  scrollbarWidth: "none",
  transform: "translateZ(0)",
  "&::-webkit-scrollbar": {
    display: "none",
  },
})

const chipStyle = (active: boolean, bright: boolean) =>
  css({
    flex: "1 0 auto",
    minHeight: "2.75rem",
    padding: `0 ${spacing.sm}`,
    borderRadius: radius.md,
    fontSize: fontSize.xs,
    fontWeight: 700,
    letterSpacing: "0.04em",
    whiteSpace: "nowrap",
    cursor: "pointer",
    touchAction: "manipulation",
    transition: `background ${transition.fast}, color ${transition.fast}, opacity ${transition.fast}`,
    background: active ? `rgba(212,165,72,0.3)` : `rgba(36, 25, 15, 0.6)`,
    border: `0.125rem solid ${active ? colors.borderStrong : colors.border}`,
    color: active ? colors.text : colors.textMuted,
    opacity: bright ? 1 : 0.5,
  })
