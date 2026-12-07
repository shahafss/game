import { defineComponent, ref, computed, watch } from "vue"
import { css } from "@emotion/css"
import { usePassiveSkillTree } from "@/composables/usePassiveSkillTree"
import type { PassiveNodeState } from "@/composables/usePassiveSkillTree"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { PASSIVE_SKILL_NODES, TREE_CANVAS, getPassiveNode } from "@/data/passiveSkills.config"
import type { StatBlock } from "@/types/character"
import type { PassiveSkillNode } from "@/types/skills"
import { colors, fontSize, radius, spacing, shadow, transition } from "@/styles/tokens"

/** Touch target of a node button, in rem (at least 2.75 rem, mobile first). */
export const NODE_SIZE_REM = 2.75
/** The same size in px, to place the button by its center (1 rem = 16 px). */
const NODE_SIZE_PX = NODE_SIZE_REM * 16
/** Room below the canvas for the rank label of the lowest nodes. */
const CANVAS_PAD_BOTTOM = 28

/** Vertical offset of every second specialization label, so neighbours don't overlap. */
const LABEL_STAGGER_PX = 12

// ─── Formatting ──────────────────────────────────────────────────────────────

const trimNumber = (value: number): string => String(Math.round(value * 1000) / 1000)

/** "+2 ATK  ·  +1% Crit" for a stat block (per rank or total). */
export const formatPassiveEffect = (effect: StatBlock): string => {
  const parts: string[] = []
  if (effect.atk) parts.push(`+${trimNumber(effect.atk)} ATK`)
  if (effect.hp) parts.push(`+${trimNumber(effect.hp)} HP`)
  if (effect.def) parts.push(`+${trimNumber(effect.def)} DEF`)
  if (effect.moveSpeed) parts.push(`+${trimNumber(effect.moveSpeed)} Speed`)
  if (effect.attackSpeed) parts.push(`+${trimNumber(effect.attackSpeed * 100)}% Atk Spd`)
  if (effect.critChance) parts.push(`+${trimNumber(effect.critChance * 100)}% Crit`)
  if (effect.critDmg) parts.push(`+${trimNumber(effect.critDmg * 100)}% Crit Dmg`)
  if (effect.pickupRadius) parts.push(`+${trimNumber(effect.pickupRadius)} Pickup`)
  return parts.join("  ·  ")
}

const scaleEffect = (effect: StatBlock, rank: number): StatBlock => {
  const scaled: StatBlock = {}
  for (const key of Object.keys(effect) as Array<keyof StatBlock>) {
    scaled[key] = (effect[key] ?? 0) * rank
  }
  return scaled
}

/** What the node looks like: its state, with "ranked" for a node the hero has put points into. */
type NodeVisual = "maxed" | "ranked" | "available" | "locked"

const visualOf = (state: PassiveNodeState, rank: number): NodeVisual => {
  if (state === "maxed") return "maxed"
  if (rank > 0) return "ranked"
  if (state === "available") return "available"
  return "locked"
}

// ─── Sub-component: single passive skill node ────────────────────────────────

const PassiveSkillNodeCard = defineComponent({
  name: "PassiveSkillNodeCard",
  props: {
    node: { type: Object as () => PassiveSkillNode, required: true },
    rank: { type: Number, required: true },
    nodeState: { type: String as () => PassiveNodeState, required: true },
    selected: { type: Boolean, required: true },
    onSelect: { type: Function as unknown as () => () => void, required: true },
  },
  setup(props) {
    return () => {
      const { node, rank, nodeState, selected } = props
      const visual = visualOf(nodeState, rank)
      return (
        <div
          class={nodeWrapperStyle}
          style={{
            left: `${node.pos.x - NODE_SIZE_PX / 2}px`,
            top: `${node.pos.y - NODE_SIZE_PX / 2}px`,
          }}
        >
          <button
            type="button"
            class={nodeCircleStyle(visual, selected)}
            style={{ width: `${NODE_SIZE_REM}rem`, height: `${NODE_SIZE_REM}rem` }}
            onClick={() => props.onSelect()}
            aria-label={`${node.name}: rank ${rank} of ${node.maxRank}, ${nodeState}`}
            data-testid={`skill-node-${node.id}`}
            data-rank={rank}
            data-max-rank={node.maxRank}
            data-state={nodeState}
          >
            <span class={nodeIconStyle(visual)}>{node.icon}</span>
            {nodeState === "forkLocked" && (
              <span class={lockStyle} aria-hidden="true">
                🔒
              </span>
            )}
          </button>
          <span class={rankLabelStyle(visual)} data-testid={`skill-node-rank-${node.id}`}>
            {rank}/{node.maxRank}
          </span>
        </div>
      )
    }
  },
})

// ─── Main component ──────────────────────────────────────────────────────────

export const SkillTreeView = defineComponent({
  name: "SkillTreeView",
  setup() {
    const tree = usePassiveSkillTree()
    const actions = usePlayerActions()
    const selectedId = ref<string | null>(null)
    /** The node whose first rank waits for the fork confirmation. */
    const confirmingId = ref<string | null>(null)

    // A confirmation belongs to the node it was opened for.
    watch(selectedId, (nextId) => {
      if (confirmingId.value !== nextId) confirmingId.value = null
    })

    const viewById = computed(() => new Map(tree.nodeViews.value.map((view) => [view.node.id, view])))

    const selectedView = computed(() =>
      selectedId.value ? (viewById.value.get(selectedId.value) ?? null) : null
    )

    const handleSelect = (id: string): void => {
      selectedId.value = selectedId.value === id ? null : id
    }

    const doRankUp = async (id: string): Promise<void> => {
      confirmingId.value = null
      await tree.rankUpNode(id)
    }

    // The first rank of a fork side is final for this hero, so it asks first.
    const handleRankUp = async (): Promise<void> => {
      const id = selectedId.value
      if (!id) return
      if (tree.forkChoiceFor(id)) {
        confirmingId.value = id
        return
      }
      await doRankUp(id)
    }

    const edges = computed(() => {
      const result: Array<{ from: PassiveSkillNode; to: PassiveSkillNode }> = []
      for (const node of PASSIVE_SKILL_NODES) {
        const parent = node.parent === null ? undefined : getPassiveNode(node.parent)
        if (parent) result.push({ from: parent, to: node })
      }
      return result
    })

    type EdgeState = "ranked" | "available" | "locked"
    const edgeState = (from: PassiveSkillNode, to: PassiveSkillNode): EdgeState => {
      const toView = viewById.value.get(to.id)
      if (toView && toView.rank > 0) return "ranked"
      if (toView?.state === "forkLocked") return "locked"
      return (viewById.value.get(from.id)?.state === "maxed") ? "available" : "locked"
    }

    // One label per branch above its first node; every second label of a row sits a bit lower.
    const branchLabels = computed(() => {
      const labels: Array<{ branch: string; x: number; y: number }> = []
      const seen = new Set<string>()
      for (const node of PASSIVE_SKILL_NODES) {
        if (node.tier === 0 || seen.has(node.branch)) continue
        seen.add(node.branch)
        const firstOfBranch = PASSIVE_SKILL_NODES.filter((other) => other.branch === node.branch)
        const x = firstOfBranch.reduce((sum, other) => sum + other.pos.x, 0) / firstOfBranch.length
        const sameRow = labels.filter((label) => Math.abs(label.y - (node.pos.y - 52)) < LABEL_STAGGER_PX * 2)
        const y = node.pos.y - 52 + (sameRow.length % 2) * LABEL_STAGGER_PX
        labels.push({ branch: node.branch, x, y })
      }
      return labels
    })

    return () => {
      const svgW = TREE_CANVAS.width
      const svgH = TREE_CANVAS.height + CANVAS_PAD_BOTTOM
      const view = selectedView.value
      const points = tree.passivePoints.value

      return (
        <div class={containerStyle}>
          {/* ── Header ────────────────────────────────────────────────── */}
          <div class={headerStyle}>
            <div>
              <h1 class={titleStyle}>Passive Skill Tree</h1>
              <p class={subtitleStyle}>
                This hero gains 1 point per level. Spend it on ranks; a fork choice is final.
              </p>
            </div>
            <div class={pointsBadgeStyle} data-tutorial-target="skillsPoints">
              <span class={pointsIconStyle}>✦</span>
              <div>
                <div class={pointsValueStyle} data-testid="hero-passive-points">
                  {points} {points === 1 ? "point" : "points"}
                </div>
                <div class={pointsLabelStyle}>Unspent</div>
              </div>
            </div>
          </div>

          {/* ── Tree canvas ───────────────────────────────────────────── */}
          <div class={scrollAreaStyle}>
            <div
              class={canvasStyle}
              style={{ width: `${svgW}px`, height: `${svgH}px` }}
              data-testid="skill-tree-canvas"
              data-tutorial-target="skillsTree"
            >
              {/* SVG connector lines (rendered below nodes) */}
              <svg
                width={svgW}
                height={svgH}
                viewBox={`0 0 ${svgW} ${svgH}`}
                class={svgLayerStyle}
                aria-hidden="true"
              >
                {edges.value.map(({ from, to }) => (
                  <line
                    key={`${from.id}->${to.id}`}
                    x1={from.pos.x}
                    y1={from.pos.y}
                    x2={to.pos.x}
                    y2={to.pos.y}
                    class={edgeLineStyle(edgeState(from, to))}
                  />
                ))}
              </svg>

              {/* Branch and specialization names above their columns */}
              {branchLabels.value.map((label) => (
                <span
                  key={label.branch}
                  class={branchLabelStyle}
                  style={{
                    top: `${label.y}px`,
                    ...(label.x < 40
                      ? { left: "0px" }
                      : label.x > svgW - 40
                        ? { right: "0px" }
                        : { left: `${label.x}px`, transform: "translateX(-50%)" }),
                  }}
                  data-testid={`skill-branch-${label.branch.toLowerCase()}`}
                >
                  {label.branch}
                </span>
              ))}

              {/* Nodes */}
              {tree.nodeViews.value.map((nodeView) => (
                <PassiveSkillNodeCard
                  key={nodeView.node.id}
                  node={nodeView.node}
                  rank={nodeView.rank}
                  nodeState={nodeView.state}
                  selected={selectedId.value === nodeView.node.id}
                  onSelect={() => handleSelect(nodeView.node.id)}
                />
              ))}
            </div>
          </div>

          {/* ── Node detail panel ─────────────────────────────────────── */}
          {view &&
            (() => {
              const { node, rank, state } = view
              const visual = visualOf(state, rank)
              const parent = node.parent === null ? undefined : getPassiveNode(node.parent)
              const parentRank = parent ? tree.rankOf(parent.id) : 0
              const forkChoice = confirmingId.value === node.id ? tree.forkChoiceFor(node.id) : null
              return (
                <div class={detailPanelStyle(visual)} data-testid="skill-detail">
                  <div class={detailHeaderStyle}>
                    <span class={detailIconStyle}>{node.icon}</span>
                    <div>
                      <div class={detailNameStyle}>{node.name}</div>
                      <div class={detailTierStyle}>
                        {node.branch} · rank {rank}/{node.maxRank}
                      </div>
                    </div>
                    <span class={stateBadgeStyle(visual)}>{stateLabel[state]}</span>
                  </div>

                  <div class={detailEffectStyle}>
                    <div data-testid="skill-detail-effect">
                      Per rank: {formatPassiveEffect(node.effectPerRank)}
                    </div>
                    <div data-testid="skill-detail-total">
                      Now: {rank > 0 ? formatPassiveEffect(scaleEffect(node.effectPerRank, rank)) : "none"}
                    </div>
                  </div>

                  {state === "available" && !forkChoice && (
                    <button
                      type="button"
                      class={rankUpButtonStyle}
                      disabled={actions.isPending("skills")}
                      aria-busy={actions.isPending("skills")}
                      data-pending={actions.isPending("skills")}
                      data-testid="skill-rank-up"
                      onClick={handleRankUp}
                    >
                      +1 rank
                    </button>
                  )}

                  {forkChoice && (
                    <div class={forkConfirmStyle} data-testid="skill-fork-confirm">
                      <p class={forkConfirmTextStyle}>
                        Choosing {forkChoice.chosenBranch} locks{" "}
                        {forkChoice.lockedBranches.join(" and ")} for this hero. There is no reset.
                      </p>
                      <div class={forkConfirmButtonsStyle}>
                        <button
                          type="button"
                          class={rankUpButtonStyle}
                          disabled={actions.isPending("skills")}
                          data-testid="skill-fork-confirm-yes"
                          onClick={() => doRankUp(node.id)}
                        >
                          Choose {forkChoice.chosenBranch}
                        </button>
                        <button
                          type="button"
                          class={cancelButtonStyle}
                          data-testid="skill-fork-confirm-cancel"
                          onClick={() => {
                            confirmingId.value = null
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  <PlayerActionNotice scope="skills" />

                  {state === "forkLocked" && (
                    <p class={lockedReasonStyle} data-testid="skill-locked-hint">
                      Locked: you chose {tree.lockedByBranch(node.id) ?? "another path"}
                    </p>
                  )}
                  {state === "waiting" && parent && (
                    <p class={lockedReasonStyle}>
                      Needs {parent.name} at max rank ({parentRank}/{parent.maxRank})
                    </p>
                  )}
                  {state === "noPoints" && (
                    <p class={lockedReasonStyle}>
                      No unspent points. This hero gains 1 point per level.
                    </p>
                  )}
                  {state === "maxed" && <p class={lockedReasonStyle}>Max rank</p>}
                </div>
              )
            })()}

          {!view && <p class={hintStyle}>Tap a node to inspect it.</p>}
        </div>
      )
    }
  },
})

// ─── Label maps ──────────────────────────────────────────────────────────────

const stateLabel: Record<PassiveNodeState, string> = {
  maxed: "Max",
  available: "Available",
  waiting: "Waiting",
  forkLocked: "Locked",
  noPoints: "No points",
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  padding: `${spacing.lg} ${spacing.lg} calc(env(safe-area-inset-bottom, 0) + 5.625rem)`,
  overflowY: "auto",
  height: "100%",
  boxSizing: "border-box",
})

const headerStyle = css({
  paddingTop: spacing.xl,
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: spacing.md,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: "0 0.125rem 0.75rem rgba(212,165,72,0.3)",
})

const subtitleStyle = css({
  margin: `${spacing.xxs} 0 0`,
  fontSize: fontSize.xs,
  color: colors.textDim,
  lineHeight: 1.5,
})

const pointsBadgeStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  flexShrink: 0,
  padding: `${spacing.sm} ${spacing.lg}`,
  background: `linear-gradient(135deg, rgba(212,165,72,0.2), rgba(212,165,72,0.08))`,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
  boxShadow: "0 0 1rem rgba(212,165,72,0.15)",
})

const pointsIconStyle = css({
  fontSize: fontSize.lg,
  color: colors.gold,
  lineHeight: 1,
})

const pointsValueStyle = css({
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  lineHeight: 1,
  textShadow: shadow.glow("rgba(212,165,72,0.4)"),
})

const pointsLabelStyle = css({
  fontSize: "0.625rem",
  color: colors.textMuted,
  letterSpacing: "0.12em",
  textTransform: "uppercase" as const,
  fontWeight: 600,
  marginTop: spacing.xxs,
})

const scrollAreaStyle = css({
  overflowX: "auto",
  display: "flex",
  justifyContent: "center",
  paddingBottom: spacing.sm,
})

const canvasStyle = css({
  position: "relative",
  flexShrink: 0,
})

const svgLayerStyle = css({
  position: "absolute",
  inset: 0,
  pointerEvents: "none",
})

const edgeLineStyle = (state: "ranked" | "available" | "locked") =>
  css({
    stroke:
      state === "ranked"
        ? colors.gold
        : state === "available"
          ? "rgba(212,165,72,0.45)"
          : "rgba(100, 80, 50, 0.3)",
    strokeWidth: state === "ranked" ? 2.5 : 1.5,
    strokeLinecap: "round" as const,
    transition: `stroke ${transition.base}`,
  })

const nodeWrapperStyle = css({
  position: "absolute",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xxs,
})

const branchLabelStyle = css({
  position: "absolute",
  fontSize: "0.625rem",
  fontWeight: 800,
  letterSpacing: "0.08em",
  textTransform: "uppercase" as const,
  color: colors.textMuted,
  whiteSpace: "nowrap" as const,
  pointerEvents: "none",
})

const nodeCircleStyle = (visual: NodeVisual, selected: boolean) =>
  css({
    position: "relative",
    padding: 0,
    borderRadius: radius.pill,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: visual === "locked" ? "default" : "pointer",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}, border-color ${transition.base}`,
    userSelect: "none" as const,
    WebkitTapHighlightColor: "transparent",
    ...(visual === "maxed" && {
      background: `linear-gradient(135deg, rgba(212,165,72,0.35), rgba(212,165,72,0.15))`,
      border: `0.125rem solid ${colors.gold}`,
      boxShadow: selected
        ? `0 0 0 0.188rem ${colors.gold}, 0 0 1.5rem rgba(212,165,72,0.7)`
        : "0 0 1rem rgba(212,165,72,0.5)",
    }),
    ...(visual === "ranked" && {
      background: `linear-gradient(135deg, rgba(212,165,72,0.25), rgba(212,165,72,0.1))`,
      border: `0.125rem solid rgba(212,165,72,0.85)`,
      boxShadow: selected
        ? `0 0 0 0.188rem rgba(212,165,72,0.7), 0 0 1.25rem rgba(212,165,72,0.55)`
        : "0 0 0.75rem rgba(212,165,72,0.35)",
    }),
    ...(visual === "available" && {
      background: `linear-gradient(135deg, rgba(212,165,72,0.18), rgba(212,165,72,0.06))`,
      border: `0.125rem solid rgba(212,165,72,0.7)`,
      boxShadow: selected
        ? "0 0 0 0.188rem rgba(212,165,72,0.6), 0 0 1.125rem rgba(212,165,72,0.5)"
        : "0 0 0.625rem rgba(212,165,72,0.3)",
    }),
    ...(visual === "locked" && {
      background: `rgba(30, 22, 12, 0.7)`,
      border: `0.125rem solid rgba(80, 62, 40, 0.4)`,
      boxShadow: selected ? "0 0 0 0.125rem rgba(212,165,72,0.35)" : "none",
      opacity: 0.55,
    }),
    ...(selected && visual !== "locked" && { transform: "translateZ(0) scale(1.08)" }),
  })

const nodeIconStyle = (visual: NodeVisual) =>
  css({
    fontSize: fontSize.lg,
    lineHeight: 1,
    filter: visual === "locked" ? "grayscale(1) brightness(0.5)" : "none",
  })

const lockStyle = css({
  position: "absolute",
  bottom: "-0.125rem",
  right: "-0.125rem",
  fontSize: "0.75rem",
  lineHeight: 1,
})

const rankLabelStyle = (visual: NodeVisual) =>
  css({
    fontSize: "0.625rem",
    fontWeight: 800,
    lineHeight: 1,
    color: visual === "locked" ? colors.textDim : visual === "available" ? colors.text : colors.gold,
    pointerEvents: "none",
  })

const detailPanelStyle = (state: NodeVisual) =>
  css({
    padding: spacing.lg,
    borderRadius: radius.lg,
    border: `0.125rem solid ${
      state === "maxed"
        ? colors.borderStrong
        : state === "available" || state === "ranked"
          ? "rgba(212,165,72,0.4)"
          : colors.border
    }`,
    background:
      state === "maxed"
        ? `linear-gradient(135deg, rgba(212,165,72,0.12), rgba(30,22,12,0.9))`
        : state === "available" || state === "ranked"
          ? `linear-gradient(135deg, rgba(212,165,72,0.07), rgba(30,22,12,0.9))`
          : `rgba(20,16,10,0.7)`,
    display: "flex",
    flexDirection: "column",
    gap: spacing.md,
    boxShadow: state === "maxed" ? "0 0 1.25rem rgba(212,165,72,0.15)" : "none",
  })

const detailHeaderStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.md,
})

const detailIconStyle = css({
  fontSize: fontSize.xxl,
  lineHeight: 1,
  flexShrink: 0,
})

const detailNameStyle = css({
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.parchment,
  letterSpacing: "0.02em",
})

const detailTierStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  marginTop: spacing.xxs,
})

const stateBadgeStyle = (state: NodeVisual) =>
  css({
    marginLeft: "auto",
    padding: `${spacing.xxs} ${spacing.sm}`,
    borderRadius: radius.pill,
    fontSize: "0.625rem",
    fontWeight: 800,
    letterSpacing: "0.12em",
    textTransform: "uppercase" as const,
    flexShrink: 0,
    ...((state === "maxed" || state === "ranked") && {
      background: `rgba(212,165,72,0.2)`,
      color: colors.gold,
      border: `0.125rem solid rgba(212,165,72,0.5)`,
    }),
    ...(state === "available" && {
      background: `rgba(110,167,74,0.2)`,
      color: "#6ea74a",
      border: `0.125rem solid rgba(110,167,74,0.4)`,
    }),
    ...(state === "locked" && {
      background: `rgba(80,60,40,0.25)`,
      color: colors.textDim,
      border: `0.125rem solid rgba(80,60,40,0.3)`,
    }),
  })

const detailEffectStyle = css({
  fontSize: fontSize.sm,
  color: colors.text,
  fontWeight: 600,
  lineHeight: 1.5,
  padding: `${spacing.sm} ${spacing.md}`,
  background: `rgba(0,0,0,0.2)`,
  borderRadius: radius.md,
  borderLeft: "0.185rem solid rgba(212,165,72,0.5)",
})

const rankUpButtonStyle = css({
  minHeight: "2.75rem",
  padding: `${spacing.md} ${spacing.xl}`,
  background: `linear-gradient(135deg, #6b3a0f, ${colors.gold})`,
  borderRadius: radius.pill,
  fontSize: fontSize.sm,
  fontWeight: 900,
  letterSpacing: "0.1em",
  textTransform: "uppercase" as const,
  color: colors.stoneDark,
  cursor: "pointer",
  border: "none",
  boxShadow: "0 0 1.25rem rgba(212,165,72,0.35)",
  transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
  alignSelf: "center" as const,
  "&:hover": {
    transform: "translateY(-0.125rem)",
    boxShadow: "0 0 2rem rgba(212,165,72,0.6)",
  },
  "&:active": { transform: "translateY(0)" },
  "&:disabled": { opacity: 0.5, cursor: "not-allowed", transform: "none" },
})

const cancelButtonStyle = css({
  minHeight: "2.75rem",
  padding: `${spacing.md} ${spacing.xl}`,
  background: "transparent",
  borderRadius: radius.pill,
  fontSize: fontSize.sm,
  fontWeight: 800,
  color: colors.textMuted,
  cursor: "pointer",
  border: `0.125rem solid ${colors.border}`,
})

const forkConfirmStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  padding: spacing.md,
  borderRadius: radius.md,
  background: "rgba(0,0,0,0.25)",
  border: `0.125rem solid ${colors.borderStrong}`,
})

const forkConfirmTextStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.text,
  lineHeight: 1.5,
  fontWeight: 600,
})

const forkConfirmButtonsStyle = css({
  display: "flex",
  flexWrap: "wrap" as const,
  gap: spacing.sm,
  justifyContent: "center",
})

const lockedReasonStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  color: colors.textDim,
  textAlign: "center" as const,
  fontStyle: "italic",
  padding: `${spacing.sm} 0`,
})

const hintStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  color: colors.textDim,
  textAlign: "center" as const,
  fontStyle: "italic",
  padding: spacing.md,
})
