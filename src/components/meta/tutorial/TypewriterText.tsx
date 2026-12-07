import { defineComponent, nextTick, onMounted, onUnmounted, ref, watch } from "vue"
import { css } from "@emotion/css"
import { visibleLetterCount } from "@/data/tutorial.rules"

/**
 * One tutorial line that appears letter by letter (feature 044, research R10). The whole text is in
 * the page from the first frame (the unshown rest is `visibility: hidden`), so the line has its final
 * size at once. A screen reader gets the whole line once through a live region instead of the letters.
 *
 * Emits `done` once per line when every letter shows. `revealAll` and "reduce motion" show it all at once.
 */
export const TypewriterText = defineComponent({
  name: "TypewriterText",
  props: {
    text: { type: String, required: true },
    lettersPerSecond: { type: Number, required: true },
    revealAll: { type: Boolean, default: false },
  },
  emits: ["done"],
  setup(props, { emit }) {
    const shownCount = ref(0)
    const spokenText = ref("")
    const isDone = ref(false)
    let startTime = 0
    let frameId: number | null = null

    const cancelFrame = () => {
      if (frameId === null) return
      cancelAnimationFrame(frameId)
      frameId = null
    }

    const finish = () => {
      cancelFrame()
      shownCount.value = props.text.length
      if (isDone.value) return
      isDone.value = true
      emit("done")
    }

    const prefersReducedMotion = (): boolean =>
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches

    const onFrame = () => {
      frameId = null
      const letters = visibleLetterCount(
        performance.now() - startTime,
        props.lettersPerSecond,
        props.text.length
      )
      if (letters !== shownCount.value) shownCount.value = letters
      if (letters >= props.text.length) {
        finish()
        return
      }
      frameId = requestAnimationFrame(onFrame)
    }

    const restart = () => {
      cancelFrame()
      isDone.value = false
      startTime = performance.now()
      shownCount.value = 0
      if (props.revealAll || prefersReducedMotion() || props.text.length === 0) {
        finish()
        return
      }
      frameId = requestAnimationFrame(onFrame)
    }

    // The live region is already in the page when the text arrives, so screen readers announce it
    const speak = async () => {
      await nextTick()
      spokenText.value = props.text
    }

    onMounted(() => {
      restart()
      void speak()
    })
    watch(
      () => props.text,
      () => {
        restart()
        void speak()
      }
    )
    watch(
      () => props.revealAll,
      (revealAll) => {
        if (revealAll && !isDone.value) finish()
      }
    )
    onUnmounted(cancelFrame)

    return () => (
      <div
        class={lineStyle}
        data-testid="tutorial-line"
        data-done={isDone.value ? "true" : "false"}
      >
        <span aria-hidden="true">{props.text.slice(0, shownCount.value)}</span>
        <span aria-hidden="true" class={restStyle}>
          {props.text.slice(shownCount.value)}
        </span>
        <div class={spokenRegionStyle} aria-live="polite">
          <span data-testid="tutorial-line-spoken">{spokenText.value}</span>
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const lineStyle = css({
  position: "relative",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
})

const restStyle = css({ visibility: "hidden" })

const spokenRegionStyle = css({
  position: "absolute",
  width: "1px",
  height: "1px",
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
})
