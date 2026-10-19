import { defineComponent, ref, computed } from "vue"
import { css } from "@emotion/css"
import { usePassiveSkillTree } from "@/composables/usePassiveSkillTree"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { PASSIVE_SKILL_NODES, TREE_CANVAS } from "@/data/passiveSkills.config"
import type { PassiveSkillNode } from "@/types/skills"
import { colors, fontSize, radius, spacing, shadow, transition } from "@/styles/tokens"

/** Radius of each node circle in pixels. */
const NODE_R = 28
/** How many pixels of vertical space to add below the canvas for node overflow. */
const CANVAS_PAD_BOTTOM = NODE_R + 4

type NodeState = "locked" | "available" | "unlocked"

// ─── Sub-component: single passive skill node ────────────────────────────────

const PassiveSkillNodeCard = defineComponent({
  name: "PassiveSkillNodeCard",
  props: {
    node: { type: Object as () => PassiveSkillNode, required: true },
    nodeState: { type: String as () => NodeState, required: true },
    selected: { type: Boolean, required: true },
    onSelect: { type: Function as unknown as () => () => void, required: true },
  },
  setup(props) {
    return () => {
      const { node, nodeState, selected } = props
      return (
        <div
          class={nodeCircleStyle(nodeState, selected)}
          style={{
            left: `${node.pos.x - NODE_R}px`,
            top: `${node.pos.y - NODE_R}px`,
          }}
          onClick={() => props.onSelect()}
          role="button"
          aria-label={`${node.name}: ${nodeState}`}
        >
          <span class={nodeIconStyle(nodeState)}>{node.icon}</span>
          {nodeState === "unlocked" && <span class={checkmarkStyle}>✓</span>}
        </div>
      )
    }
  },
})

// ─── Main component ──────────────────────────────────────────────────────────

export const CharacterUpgradesView = defineComponent({
  name: "CharacterUpgradesView",
  setup() {
    const tree = usePassiveSkillTree()
    const actions = usePlayerActions()
    const selectedId = ref<string | null>(null)

    const selectedNode = computed<PassiveSkillNode | null>(() => {
      if (!selectedId.value) return null
      return PASSIVE_SKILL_NODES.find((n) => n.id === selectedId.value) ?? null
    })

    const getState = (id: string): NodeState => {
      if (tree.isUnlocked(id)) return "unlocked"
      if (tree.canUnlock(id)) return "available"
      return "locked"
    }

    const handleSelect = (id: string): void => {
      selectedId.value = selectedId.value === id ? null : id
    }

    const handleUnlock = async (): Promise<void> => {
      if (!selectedId.value) return
      const success = await tree.unlockNode(selectedId.value)
      if (success) {
        selectedId.value = null
      }
    }

    // Edges: list of { from: PassiveSkillNode, to: PassiveSkillNode }
    const edges = computed(() => {
      const result: Array<{ from: PassiveSkillNode; to: PassiveSkillNode }> = []
      const nodeMap = new Map(PASSIVE_SKILL_NODES.map((n) => [n.id, n]))
      for (const node of PASSIVE_SKILL_NODES) {
        for (const prereqId of node.prerequisites) {
          const parent = nodeMap.get(prereqId)
          if (parent) result.push({ from: parent, to: node })
        }
      }
      return result
    })

    // Edge state: "unlocked" if both ends unlocked, "available" if from is unlocked, else "locked"
    const edgeState = (from: PassiveSkillNode, to: PassiveSkillNode): NodeState => {
      if (tree.isUnlocked(from.id) && tree.isUnlocked(to.id)) return "unlocked"
      if (tree.isUnlocked(from.id)) return "available"
      return "locked"
    }

    const formatEffect = (node: PassiveSkillNode): string => {
      const parts: string[] = []
      const e = node.effect
      if (e.atk) parts.push(`+${e.atk} ATK`)
      if (e.hp) parts.push(`+${e.hp} HP`)
      if (e.def) parts.push(`+${e.def} DEF`)
      if (e.moveSpeed) parts.push(`+${e.moveSpeed} Speed`)
      if (e.attackSpeed) parts.push(`+${e.attackSpeed.toFixed(1)}× Atk Spd`)
      if (e.critChance) parts.push(`+${(e.critChance * 100).toFixed(0)}% Crit`)
      if (e.critDmg) parts.push(`+${e.critDmg.toFixed(1)}× Crit Dmg`)
      if (e.pickupRadius) parts.push(`+${e.pickupRadius} Pickup`)
      return parts.join("  ·  ")
    }

    return () => {
      const svgW = TREE_CANVAS.width
      const svgH = TREE_CANVAS.height + CANVAS_PAD_BOTTOM
      const node = selectedNode.value

      return (
        <div class={containerStyle}>
          {/* ── Header ────────────────────────────────────────────────── */}
          <div class={headerStyle}>
            <div>
              <h1 class={titleStyle}>Passive Skill Tree</h1>
              <p class={subtitleStyle}>Invest points earned from runs into permanent upgrades.</p>
            </div>
            <div class={pointsBadgeStyle}>
              <span class={pointsIconStyle}>✦</span>
              <div>
                <div class={pointsValueStyle}>{tree.passivePoints.value}</div>
                <div class={pointsLabelStyle}>Points</div>
              </div>
            </div>
          </div>

          {/* ── Tree canvas ───────────────────────────────────────────── */}
          <div class={scrollAreaStyle}>
            <div class={canvasStyle} style={{ width: `${svgW}px`, height: `${svgH}px` }}>
              {/* SVG connector lines (rendered below nodes) */}
              <svg
                width={svgW}
                height={svgH}
                viewBox={`0 0 ${svgW} ${svgH}`}
                class={svgLayerStyle}
                aria-hidden="true"
              >
                {edges.value.map(({ from, to }) => {
                  const state = edgeState(from, to)
                  return (
                    <line
                      key={`${from.id}->${to.id}`}
                      x1={from.pos.x}
                      y1={from.pos.y}
                      x2={to.pos.x}
                      y2={to.pos.y}
                      class={edgeLineStyle(state)}
                    />
                  )
                })}
              </svg>

              {/* Nodes */}
              {PASSIVE_SKILL_NODES.map((n) => (
                <PassiveSkillNodeCard
                  key={n.id}
                  node={n}
                  nodeState={getState(n.id)}
                  selected={selectedId.value === n.id}
                  onSelect={() => handleSelect(n.id)}
                />
              ))}
            </div>
          </div>

          {/* ── Node detail panel ─────────────────────────────────────── */}
          {node &&
            (() => {
              const state = getState(node.id)
              return (
                <div class={detailPanelStyle(state)}>
                  <div class={detailHeaderStyle}>
                    <span class={detailIconStyle}>{node.icon}</span>
                    <div>
                      <div class={detailNameStyle}>{node.name}</div>
                      <div class={detailTierStyle}>
                        Tier {node.tier} · {node.cost} {node.cost === 1 ? "point" : "points"}
                      </div>
                    </div>
                    <span class={stateBadgeStyle(state)}>{stateLabel[state]}</span>
                  </div>

                  <div class={detailEffectStyle}>{formatEffect(node)}</div>

                  {node.prerequisites.length > 0 && (
                    <div class={prereqRowStyle}>
                      <span class={prereqLabelStyle}>Requires: </span>
                      {node.prerequisites.map((prereqId) => {
                        const prereqNode = PASSIVE_SKILL_NODES.find((n) => n.id === prereqId)
                        const met = tree.isUnlocked(prereqId)
                        return (
                          <span key={prereqId} class={prereqChipStyle(met)}>
                            {prereqNode?.icon ?? "?"} {prereqNode?.name ?? prereqId}
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {state === "available" && (
                    <button
                      type="button"
                      class={unlockButtonStyle}
                      disabled={actions.isPending("skills")}
                      aria-busy={actions.isPending("skills")}
                      data-pending={actions.isPending("skills")}
                      onClick={handleUnlock}
                    >
                      Unlock — {node.cost} {node.cost === 1 ? "point" : "points"}
                    </button>
                  )}
                  <PlayerActionNotice scope="skills" />

                  {state === "locked" && (
                    <p class={lockedReasonStyle}>
                      {tree.passivePoints.value < node.cost
                        ? `Need ${node.cost - tree.passivePoints.value} more point${node.cost - tree.passivePoints.value === 1 ? "" : "s"}`
                        : "Unlock prerequisites first"}
                    </p>
                  )}
                </div>
              )
            })()}

          {!node && <p class={hintStyle}>Tap a node to inspect it.</p>}
        </div>
      )
    }
  },
})

// ─── Label maps ──────────────────────────────────────────────────────────────

const stateLabel: Record<NodeState, string> = {
  locked: "Locked",
  available: "Available",
  unlocked: "Unlocked",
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

const edgeLineStyle = (state: NodeState) =>
  css({
    stroke:
      state === "unlocked"
        ? colors.gold
        : state === "available"
          ? "rgba(212,165,72,0.45)"
          : "rgba(100, 80, 50, 0.3)",
    strokeWidth: state === "unlocked" ? 2.5 : 1.5,
    strokeLinecap: "round" as const,
    transition: `stroke ${transition.base}`,
  })

const nodeCircleStyle = (state: NodeState, selected: boolean) =>
  css({
    position: "absolute",
    width: `${NODE_R * 2}px`,
    height: `${NODE_R * 2}px`,
    borderRadius: radius.pill,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: state === "locked" ? "default" : "pointer",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}, border-color ${transition.base}`,
    userSelect: "none" as const,
    WebkitTapHighlightColor: "transparent",
    ...(state === "unlocked" && {
      background: `linear-gradient(135deg, rgba(212,165,72,0.35), rgba(212,165,72,0.15))`,
      border: `0.125rem solid ${colors.gold}`,
      boxShadow: selected
        ? `0 0 0 0.188rem ${colors.gold}, 0 0 1.5rem rgba(212,165,72,0.7)`
        : "0 0 1rem rgba(212,165,72,0.5)",
    }),
    ...(state === "available" && {
      background: `linear-gradient(135deg, rgba(212,165,72,0.18), rgba(212,165,72,0.06))`,
      border: `0.125rem solid rgba(212,165,72,0.7)`,
      boxShadow: selected
        ? "0 0 0 0.188rem rgba(212,165,72,0.6), 0 0 1.125rem rgba(212,165,72,0.5)"
        : "0 0 0.625rem rgba(212,165,72,0.3)",
      animation: "pulse-available 2s ease-in-out infinite",
    }),
    ...(state === "locked" && {
      background: `rgba(30, 22, 12, 0.7)`,
      border: `0.125rem solid rgba(80, 62, 40, 0.4)`,
      boxShadow: "none",
      opacity: 0.55,
    }),
    ...(selected &&
      state !== "locked" && {
        transform: "scale(1.12)",
      }),
  })

const nodeIconStyle = (state: NodeState) =>
  css({
    fontSize: fontSize.lg,
    lineHeight: 1,
    filter: state === "locked" ? "grayscale(1) brightness(0.5)" : "none",
  })

const checkmarkStyle = css({
  position: "absolute",
  bottom: spacing.xxs,
  right: spacing.xs,
  fontSize: "0.625rem",
  fontWeight: 900,
  color: colors.gold,
  lineHeight: 1,
})

const detailPanelStyle = (state: NodeState) =>
  css({
    padding: spacing.lg,
    borderRadius: radius.lg,
    border: `0.125rem solid ${
      state === "unlocked"
        ? colors.borderStrong
        : state === "available"
          ? "rgba(212,165,72,0.4)"
          : colors.border
    }`,
    background:
      state === "unlocked"
        ? `linear-gradient(135deg, rgba(212,165,72,0.12), rgba(30,22,12,0.9))`
        : state === "available"
          ? `linear-gradient(135deg, rgba(212,165,72,0.07), rgba(30,22,12,0.9))`
          : `rgba(20,16,10,0.7)`,
    display: "flex",
    flexDirection: "column",
    gap: spacing.md,
    boxShadow: state === "unlocked" ? "0 0 1.25rem rgba(212,165,72,0.15)" : "none",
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

const stateBadgeStyle = (state: NodeState) =>
  css({
    marginLeft: "auto",
    padding: `${spacing.xxs} ${spacing.sm}`,
    borderRadius: radius.pill,
    fontSize: "0.625rem",
    fontWeight: 800,
    letterSpacing: "0.12em",
    textTransform: "uppercase" as const,
    flexShrink: 0,
    ...(state === "unlocked" && {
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

const prereqRowStyle = css({
  display: "flex",
  flexWrap: "wrap" as const,
  alignItems: "center",
  gap: spacing.xs,
})

const prereqLabelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  fontWeight: 600,
  letterSpacing: "0.06em",
})

const prereqChipStyle = (met: boolean) =>
  css({
    fontSize: fontSize.xs,
    padding: `0.125rem ${spacing.sm}`,
    borderRadius: radius.pill,
    background: met ? `rgba(110,167,74,0.2)` : `rgba(80,60,40,0.3)`,
    border: `0.125rem solid ${met ? "rgba(110,167,74,0.5)" : "rgba(80,60,40,0.3)"}`,
    color: met ? "#6ea74a" : colors.textDim,
    fontWeight: 600,
  })

const unlockButtonStyle = css({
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
