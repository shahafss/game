import { computed, defineComponent, onMounted, onUnmounted, ref, watch } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { useHeroArt } from "@/composables/useHeroArt"
import { drawHeroFrame, glowMarginPx } from "@/components/meta/heroCanvasDraw"
import type { HeroDrawAtlas, HeroDrawBox, HeroGlowOptions } from "@/components/meta/heroCanvasDraw"
import { BLINK_INTERVAL_MS, LOBBY_PLAYBACK_RATE } from "@/data/heroArt.config"
import { framePositionAt } from "@/heroArt/frames"
import { heroLooks } from "@/heroArt/looks"
import { getGlowStep } from "@/styles/tokens"
import type { GlowStep } from "@/styles/tokens"
import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type { ClipData } from "@/types/heroArt"

// The animated hero on the Character screen (feature 017, research R12, R19.7, FR-024 to FR-026):
// one canvas, the same looks as the run, in the 3/4 view facing right. A requestAnimationFrame
// loop redraws at every animation frame while the document is visible, with the in-between pose of
// the two baked frames around the clip time (smooth at any display rate, research R19.11); it
// stops while the document is hidden and on unmount. The animation clock runs at
// LOBBY_PLAYBACK_RATE (slower than the run). The blink starts only at an Idle loop boundary and
// the Idle starts again from its first frame after it, so no pose ever jumps (research R19.10).

const MAX_PIXEL_RATIO = 3
const DEFAULT_ROOT_FONT_PX = 16

const itemInSlot = (
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>,
  slot: EquipSlot
): Item | undefined => {
  const id = equipped[slot]
  return id ? inventory.find((item) => item.id === id) : undefined
}

export const HeroRigCanvas = defineComponent({
  name: "HeroRigCanvas",
  props: {
    heroId: { type: String, required: true },
    inventory: { type: Array as PropType<readonly Item[]>, required: true },
    equipped: {
      type: Object as PropType<Partial<Record<EquipSlot, ItemId>>>,
      required: true,
    },
  },
  setup(props) {
    const art = useHeroArt()
    const canvasRef = ref<HTMLCanvasElement | null>(null)

    const looks = computed(() => heroLooks(props.inventory, props.equipped))
    const weaponGlow = computed<GlowStep | null>(() => {
      const item = itemInSlot(props.inventory, props.equipped, "weapon")
      return item ? getGlowStep(item.level) : null
    })
    const armorGlow = computed<GlowStep | null>(() => {
      const item = itemInSlot(props.inventory, props.equipped, "armor")
      return item ? getGlowStep(item.level) : null
    })

    // ── Loop state (plain variables: nothing here needs to be reactive) ──
    let frameHandle: number | null = null
    let startTimestamp: number | null = null
    let lastElapsedMs = 0
    // Real time (ms of the elapsed clock) of the next blink
    let nextBlinkAtMs = 0
    // Play time (elapsed x LOBBY_PLAYBACK_RATE) at which the current Idle run began (its frame 0)
    let idleOriginPlayMs = 0
    // Play time at which the running blink began, or null
    let blinkStartPlayMs: number | null = null
    let canvasWidth = -1
    let canvasHeight = -1
    let pixelRatio = 1
    let pxPerRem = DEFAULT_ROOT_FONT_PX
    let offscreenCanvas: HTMLCanvasElement | null = null
    let offscreenContext: CanvasRenderingContext2D | null = null

    // The objects handed to the drawing are created once and rewritten, so a draw builds none
    // (Constitution V).
    let drawAtlas: HeroDrawAtlas | null = null
    const drawBox: HeroDrawBox = { width: 0, height: 0, marginPx: 0 }
    let drawGlow: HeroGlowOptions | null = null

    const scheduleBlink = (fromMs: number): void => {
      const [minDelay, maxDelay] = BLINK_INTERVAL_MS
      nextBlinkAtMs = fromMs + minDelay + Math.random() * (maxDelay - minDelay) // visual-only random
    }

    // Keeps the backing store at the CSS size x pixel ratio (capped).
    const syncSize = (canvas: HTMLCanvasElement): void => {
      pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
      const width = Math.round(canvas.clientWidth * pixelRatio)
      const height = Math.round(canvas.clientHeight * pixelRatio)
      if (width === canvasWidth && height === canvasHeight) return
      canvas.width = width
      canvas.height = height
      canvasWidth = width
      canvasHeight = height
      if (offscreenCanvas) {
        offscreenCanvas.width = width
        offscreenCanvas.height = height
      }
      const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
      pxPerRem = (Number.isFinite(rootFontPx) ? rootFontPx : DEFAULT_ROOT_FONT_PX) * pixelRatio
    }

    const offscreen = (): CanvasRenderingContext2D | null => {
      if (!offscreenCanvas) {
        offscreenCanvas = document.createElement("canvas")
        offscreenCanvas.width = canvasWidth
        offscreenCanvas.height = canvasHeight
        offscreenContext = offscreenCanvas.getContext("2d")
      }
      return offscreenContext
    }

    // `framePosition` is the clip position: the baked frame with the share to the next as fraction
    const draw = (
      canvas: HTMLCanvasElement,
      clip: ClipData,
      framePosition: number,
      seconds: number
    ) => {
      const atlas = art.lobbyAtlas.value
      const rigs = art.rigs.value
      const parts = art.parts.value
      const weaponImages = art.weaponImages.value
      if (canvas.width === 0 || canvas.height === 0) return
      const context = canvas.getContext("2d")
      if (!context || !atlas || !rigs || !parts || !weaponImages) return
      context.clearRect(0, 0, canvas.width, canvas.height)

      if (drawAtlas === null) {
        drawAtlas = { image: atlas.image, frames: atlas.frames, weaponImages, parts }
      } else {
        drawAtlas.image = atlas.image
        drawAtlas.frames = atlas.frames
        drawAtlas.weaponImages = weaponImages
        drawAtlas.parts = parts
      }
      drawBox.width = canvas.width
      drawBox.height = canvas.height
      drawBox.marginPx = glowMarginPx(pxPerRem)

      let glow: HeroGlowOptions | undefined
      if (weaponGlow.value || armorGlow.value) {
        const scratch = offscreen()
        if (scratch) {
          if (drawGlow === null) {
            drawGlow = {
              weapon: weaponGlow.value,
              armor: armorGlow.value,
              timeSeconds: seconds,
              pxPerRem,
              offscreen: scratch,
            }
          } else {
            drawGlow.weapon = weaponGlow.value
            drawGlow.armor = armorGlow.value
            drawGlow.timeSeconds = seconds
            drawGlow.pxPerRem = pxPerRem
            drawGlow.offscreen = scratch
          }
          glow = drawGlow
        }
      }
      drawHeroFrame(
        context,
        drawAtlas,
        rigs,
        props.heroId,
        looks.value,
        clip,
        framePosition,
        drawBox,
        glow
      )
    }

    const tick = (timestamp: number): void => {
      frameHandle = requestAnimationFrame(tick)
      const canvas = canvasRef.value
      const rigs = art.rigs.value
      if (!canvas || art.status.value !== "ready" || !rigs || !(props.heroId in rigs)) return

      if (startTimestamp === null) {
        startTimestamp = timestamp - lastElapsedMs
        if (lastElapsedMs === 0) scheduleBlink(0)
      }
      const elapsedMs = timestamp - startTimestamp
      lastElapsedMs = elapsedMs

      const heroClips = rigs[props.heroId].clips
      const idleClip = heroClips.Idle
      const blinkClip = heroClips.IdleBlinking
      if (!idleClip) return

      // One clock for the idle and the blink, slowed to the lobby rate
      const playMs = elapsedMs * LOBBY_PLAYBACK_RATE
      if (blinkStartPlayMs === null && blinkClip) {
        // The blink waits for the first Idle loop boundary at or after its time, so the pose
        // never jumps: it starts on the Idle's first frame, exactly on the boundary
        const dueAtPlayMs = nextBlinkAtMs * LOBBY_PLAYBACK_RATE
        const loops = Math.max(0, Math.ceil((dueAtPlayMs - idleOriginPlayMs) / idleClip.durationMs))
        const boundaryPlayMs = idleOriginPlayMs + loops * idleClip.durationMs
        if (playMs >= boundaryPlayMs) blinkStartPlayMs = boundaryPlayMs
      }
      let clip = idleClip
      let clipTimeMs = playMs - idleOriginPlayMs
      if (blinkStartPlayMs !== null && blinkClip) {
        if (playMs - blinkStartPlayMs >= blinkClip.durationMs) {
          // The blink is over: the Idle starts again from its first frame
          idleOriginPlayMs = blinkStartPlayMs + blinkClip.durationMs
          blinkStartPlayMs = null
          scheduleBlink(elapsedMs)
          clipTimeMs = playMs - idleOriginPlayMs
        } else {
          clip = blinkClip
          clipTimeMs = playMs - blinkStartPlayMs
        }
      }

      syncSize(canvas)
      draw(canvas, clip, framePositionAt(clip, clipTimeMs), elapsedMs / 1000)
    }

    const start = (): void => {
      if (frameHandle !== null || document.hidden || art.status.value === "failed") return
      // Resume where the clock stopped, so a long hidden spell does not jump the animation
      startTimestamp = null
      frameHandle = requestAnimationFrame(tick)
    }

    const stop = (): void => {
      if (frameHandle === null) return
      cancelAnimationFrame(frameHandle)
      frameHandle = null
    }

    const onVisibilityChange = (): void => {
      if (document.hidden) stop()
      else start()
    }

    onMounted(() => {
      document.addEventListener("visibilitychange", onVisibilityChange)
      start()
    })

    onUnmounted(() => {
      document.removeEventListener("visibilitychange", onVisibilityChange)
      stop()
    })

    // A failed load will not recover: stop polling the status every frame
    watch(
      () => art.status.value,
      (status) => {
        if (status === "failed") stop()
        else start()
      }
    )

    return () => {
      const current = looks.value
      return (
        <div
          class={rootStyle}
          data-testid="hero-rig-canvas"
          data-hero={props.heroId}
          data-look-weapon={current.weapon ?? "none"}
          data-look-helmet={current.helmet ?? "none"}
          data-look-armor={current.armor ?? "none"}
          data-look-gloves={current.gloves ?? "none"}
          data-look-boots={current.boots ?? "none"}
          data-glow-weapon={weaponGlow.value?.level}
          data-glow-armor={armorGlow.value?.level}
          data-art-status={art.status.value}
        >
          <canvas ref={canvasRef} class={canvasStyle} />
        </div>
      )
    }
  },
})

// The box keeps its size while the art loads or fails: the canvas fills it either way.
const rootStyle = css({
  position: "relative",
  width: "100%",
  height: "100%",
  flex: 1,
  minHeight: 0,
})

const canvasStyle = css({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  display: "block",
  pointerEvents: "none",
  transform: "translate3d(0, 0, 0)",
})
