import { computed, defineComponent, onMounted, onUnmounted, ref, watch } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { useHeroArt } from "@/composables/useHeroArt"
import {
  bodyCentringShiftPx,
  drawHeroFrame,
  glowMarginPx,
  opaqueColumnRange,
} from "@/components/meta/heroCanvasDraw"
import type { ColumnRange, HeroDrawBox, HeroDrawOptions } from "@/components/meta/heroCanvasDraw"
import { heroLooks, lookKey } from "@/heroArt/looks"
import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"

// The still portrait of a hero on a carousel card (feature 017, research R12, R17, R19.7, FR-027):
// Idle frame 0 with the hero's own gear, the whole hero and its weapon scaled to fit (no crop). It
// draws when the art is ready and again only when the five-look key changes or on resize. Each draw
// measures first (feature 042 Revision 3, research R13): the full figure, then the body alone,
// reading the pixels each time, and ends with the figure shifted so the body is centred; a canvas
// that cannot be read keeps the first, unshifted drawing. While the art loads, or if it failed, the
// card keeps its box and shows only the themed background behind the empty canvas (FR-028).

const MAX_PIXEL_RATIO = 3
const DEFAULT_ROOT_FONT_PX = 16

export const HeroPortrait = defineComponent({
  name: "HeroPortrait",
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
    const currentKey = computed(() => lookKey(looks.value))
    let resizeObserver: ResizeObserver | null = null
    let canvasWidth = -1
    let canvasHeight = -1
    let pixelRatio = 1

    // Returns true when the backing store changed (a resize clears the canvas)
    const syncSize = (canvas: HTMLCanvasElement): boolean => {
      pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
      const width = Math.round(canvas.clientWidth * pixelRatio)
      const height = Math.round(canvas.clientHeight * pixelRatio)
      if (width === canvasWidth && height === canvasHeight) return false
      canvas.width = width
      canvas.height = height
      canvasWidth = width
      canvasHeight = height
      return true
    }

    const draw = (): void => {
      const canvas = canvasRef.value
      const atlas = art.lobbyAtlas.value
      const rigs = art.rigs.value
      const parts = art.parts.value
      if (!canvas) return
      syncSize(canvas)
      if (canvas.width === 0 || canvas.height === 0) return
      const weaponImages = art.weaponImages.value
      const rig = rigs?.[props.heroId]
      const idleClip = rig?.clips.Idle
      if (art.status.value !== "ready" || !atlas || !rigs || !parts || !weaponImages || !idleClip) {
        return
      }
      const context = canvas.getContext("2d", { willReadFrequently: true })
      if (!context) return
      context.clearRect(0, 0, canvas.width, canvas.height)
      const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const pxPerRem =
        (Number.isFinite(rootFontPx) ? rootFontPx : DEFAULT_ROOT_FONT_PX) * pixelRatio
      const drawingAtlas = { image: atlas.image, frames: atlas.frames, weaponImages, parts }
      const baseBox = {
        width: canvas.width,
        height: canvas.height,
        marginPx: glowMarginPx(pxPerRem),
      }
      const drawFigure = (box: HeroDrawBox, options?: HeroDrawOptions): void => {
        drawHeroFrame(
          context,
          drawingAtlas,
          rigs,
          props.heroId,
          looks.value,
          idleClip,
          0,
          box,
          undefined,
          options
        )
      }
      // Feature 042 Revision 3 (research R13): centre the drawn body, weapon excluded, then keep
      // the whole figure inside the canvas. Any unreadable canvas leaves the plain fit.
      const readColumnRange = (): ColumnRange | null => {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
        return opaqueColumnRange(pixels.data, canvas.width, canvas.height)
      }
      drawFigure(baseBox)
      let full: ColumnRange | null
      try {
        full = readColumnRange()
      } catch {
        return
      }
      context.clearRect(0, 0, canvas.width, canvas.height)
      let shiftXPx: number
      try {
        drawFigure(baseBox, { skipWeapon: true })
        const body = readColumnRange()
        shiftXPx = bodyCentringShiftPx({ canvasWidth: canvas.width, body, full })
      } catch {
        shiftXPx = 0
      }
      context.clearRect(0, 0, canvas.width, canvas.height)
      drawFigure({ ...baseBox, shiftXPx })
    }

    onMounted(() => {
      draw()
      const canvas = canvasRef.value
      if (canvas && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          const resized = syncSize(canvas)
          if (resized) draw()
        })
        resizeObserver.observe(canvas)
      }
    })

    onUnmounted(() => {
      resizeObserver?.disconnect()
      resizeObserver = null
    })

    // The look key is a string, so unrelated re-renders (new object identities) do not trigger it
    watch(
      [
        currentKey,
        () => art.status.value,
        () => art.rigs.value,
        () => art.parts.value,
        () => art.weaponImages.value,
      ],
      draw,
      { flush: "post" }
    )

    return () => (
      <div
        class={rootStyle}
        data-testid={`hero-portrait-${props.heroId}`}
        data-hero={props.heroId}
        data-look-key={currentKey.value}
      >
        <canvas ref={canvasRef} class={canvasStyle} />
      </div>
    )
  },
})

const rootStyle = css({ position: "absolute", inset: 0 })

const canvasStyle = css({
  width: "100%",
  height: "100%",
  display: "block",
  pointerEvents: "none",
  transform: "translate3d(0, 0, 0)",
})
