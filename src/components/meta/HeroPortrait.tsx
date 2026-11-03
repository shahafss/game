import { computed, defineComponent, onMounted, onUnmounted, ref, watch } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { useHeroArt } from "@/composables/useHeroArt"
import { drawHeroFrame, glowMarginPx } from "@/components/meta/heroCanvasDraw"
import { heroLooks, lookKey } from "@/heroArt/looks"
import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"

// The still portrait of a hero on a carousel card (feature 017, research R12, R17, R19.7, FR-027):
// Idle frame 0 with the hero's own gear, the whole hero and its weapon scaled to fit (no crop). It draws once when the art is ready and
// again only when the five-look key changes. While the art loads, or if it failed, the card keeps
// its box and shows only the themed background behind the empty canvas (FR-028).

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
      const context = canvas.getContext("2d")
      if (!context) return
      context.clearRect(0, 0, canvas.width, canvas.height)
      const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const pxPerRem =
        (Number.isFinite(rootFontPx) ? rootFontPx : DEFAULT_ROOT_FONT_PX) * pixelRatio
      drawHeroFrame(
        context,
        { image: atlas.image, frames: atlas.frames, weaponImages, parts },
        rigs,
        props.heroId,
        looks.value,
        idleClip,
        0,
        { width: canvas.width, height: canvas.height, marginPx: glowMarginPx(pxPerRem) }
      )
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
