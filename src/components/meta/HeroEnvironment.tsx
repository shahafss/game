import { defineComponent, ref, watch, nextTick, onUnmounted, type Ref } from "vue"
import { css, keyframes } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { HERO_CONFIGS } from "@/data/heroes.config"

const N = HERO_CONFIGS.length
// Must match HeroSelectCarousel's strip transition (350ms + same easing)
const TRANSITION_MS = 350

// ─── Direction helper ─────────────────────────────────────────────────────────

// Determines which way the new hero arrived in the carousel.
// Uses shortest-path on the circular hero list to stay in sync with carousel direction.
function getDirection(fromId: string, toId: string): "left" | "right" {
  const fromIdx = HERO_CONFIGS.findIndex((h) => h.id === fromId)
  const toIdx = HERO_CONFIGS.findIndex((h) => h.id === toId)
  const diff = (toIdx - fromIdx + N) % N
  return diff <= N / 2 ? "right" : "left"
}

// ─── Particle data (seeded, deterministic per hero) ───────────────────────────

interface ParticleData {
  id: number
  left: number // %
  top: number // %
  size: number // rem
  delay: number // s
  duration: number // s
  opacity: number // max alpha
  blur: number // px — simulates depth (0 = near/crisp, 1 = far/soft)
  kfIdx: 0 | 1 | 2
}

function seededRng(seed: number) {
  let s = seed | 0
  return (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0
    return (s >>> 0) / 4294967295
  }
}

function buildParticles(heroId: string, count: number): readonly ParticleData[] {
  const rng = seededRng(heroId.split("").reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7))
  return Array.from({ length: count }, (_, i) => {
    // Three depth tiers: 0=near(35%), 1=mid(37%), 2=far(28%)
    const depthRand = rng()
    const depth = depthRand < 0.35 ? 0 : depthRand < 0.72 ? 1 : 2
    // Near particles are larger and crisp; far are tiny and blurry
    const sizeBase = depth === 0 ? 0.22 : depth === 1 ? 0.14 : 0.08
    const sizeRange = depth === 0 ? 0.3 : depth === 1 ? 0.18 : 0.09
    return {
      id: i,
      left: 1 + rng() * 95,
      top: rng() * 92,
      size: sizeBase + rng() * sizeRange,
      delay: rng() * 9,
      duration: 3 + rng() * 7,
      opacity: 0.42 + rng() * 0.52,
      blur: depth === 0 ? 0 : depth === 1 ? 0.5 : 1.1,
      kfIdx: (i % 3) as 0 | 1 | 2,
    }
  })
}

const PARTICLE_DATA: Record<string, readonly ParticleData[]> = {
  warrior: buildParticles("warrior", 25),
  mage: buildParticles("mage", 25),
  archer: buildParticles("archer", 25),
}

// ─── Particle keyframes ───────────────────────────────────────────────────────

// WARRIOR — embers rise with erratic horizontal drift
const emberA = keyframes({
  "0%": { transform: "translateY(0) translateX(0) scale(1)", opacity: 0 },
  "12%": { opacity: 1 },
  "55%": { transform: "translateY(-11vh) translateX(16px) scale(0.72)" },
  "100%": { transform: "translateY(-22vh) translateX(22px) scale(0.12)", opacity: 0 },
})
const emberB = keyframes({
  "0%": { transform: "translateY(0) translateX(0) scale(0.9)", opacity: 0 },
  "14%": { opacity: 0.9 },
  "52%": { transform: "translateY(-9vh) translateX(-11px) scale(0.78)" },
  "100%": { transform: "translateY(-19vh) translateX(-17px) scale(0.18)", opacity: 0 },
})
const emberC = keyframes({
  "0%": { transform: "translateY(0) translateX(0) scale(1.1)", opacity: 0 },
  "10%": { opacity: 0.85 },
  "42%": { transform: "translateY(-6vh) translateX(7px) scale(0.88)" },
  "74%": { transform: "translateY(-15vh) translateX(-5px) scale(0.48)" },
  "100%": { transform: "translateY(-23vh) translateX(3px) scale(0.08)", opacity: 0 },
})

// ARCHER — leaves/petals fall with gentle sway
const leafA = keyframes({
  "0%": { transform: "translateY(-2vh) translateX(0) rotate(0deg)", opacity: 0 },
  "10%": { opacity: 0.82 },
  "48%": { transform: "translateY(10vh) translateX(-19px) rotate(85deg)" },
  "88%": { opacity: 0.38 },
  "100%": { transform: "translateY(22vh) translateX(-13px) rotate(165deg)", opacity: 0 },
})
const leafB = keyframes({
  "0%": { transform: "translateY(0) translateX(0) rotate(18deg)", opacity: 0 },
  "14%": { opacity: 0.78 },
  "54%": { transform: "translateY(12vh) translateX(24px) rotate(112deg)" },
  "100%": { transform: "translateY(25vh) translateX(15px) rotate(215deg)", opacity: 0 },
})
const leafC = keyframes({
  "0%": { transform: "translateY(-1vh) translateX(9px) rotate(-8deg)", opacity: 0 },
  "18%": { opacity: 0.72 },
  "58%": { transform: "translateY(9vh) translateX(-15px) rotate(72deg)" },
  "100%": { transform: "translateY(21vh) translateX(-7px) rotate(155deg)", opacity: 0 },
})

// MAGE — mana crystals/stardust float upward with a slow pulse
const crystalA = keyframes({
  "0%": { transform: "translateY(3vh) scale(0.35)", opacity: 0 },
  "22%": { opacity: 1, transform: "translateY(0) translateX(7px) scale(1.05)" },
  "62%": { transform: "translateY(-9vh) translateX(11px) scale(0.82)" },
  "100%": { transform: "translateY(-15vh) translateX(8px) scale(0.18)", opacity: 0 },
})
const crystalB = keyframes({
  "0%": { transform: "translateY(0) translateX(0) scale(0.28)", opacity: 0 },
  "26%": { opacity: 0.95, transform: "translateY(-2vh) translateX(-9px) scale(1.18)" },
  "66%": { transform: "translateY(-10vh) translateX(-13px) scale(0.88)" },
  "100%": { transform: "translateY(-17vh) translateX(-10px) scale(0.2)", opacity: 0 },
})
const crystalC = keyframes({
  "0%": { transform: "translateY(4vh) translateX(13px) scale(0.32)", opacity: 0 },
  "28%": { opacity: 0.88, transform: "translateY(1vh) translateX(5px) scale(1)" },
  "68%": { transform: "translateY(-7vh) translateX(9px) scale(0.72)" },
  "100%": { transform: "translateY(-14vh) translateX(4px) scale(0.14)", opacity: 0 },
})

// ─── Hero environment configs ─────────────────────────────────────────────────

interface HeroEnvConfig {
  background: string
  particleColor: string
  particleShape: "circle" | "diamond" | "leaf"
  animations: readonly [string, string, string]
}

const HERO_ENV: Record<string, HeroEnvConfig> = {
  warrior: {
    background:
      "radial-gradient(ellipse at 55% 35%, #5a2508 0%, #3d1600 38%, #1e0900 72%, #0d0400 100%)",
    particleColor: "rgba(255, 125, 14, 1)",
    particleShape: "circle",
    animations: [emberA, emberB, emberC],
  },
  archer: {
    background:
      "radial-gradient(ellipse at 42% 25%, #13400f 0%, #0b240a 38%, #050f04 72%, #020802 100%)",
    particleColor: "rgba(68, 178, 68, 1)",
    particleShape: "leaf",
    animations: [leafA, leafB, leafC],
  },
  mage: {
    background:
      "radial-gradient(ellipse at 50% 30%, #2c0062 0%, #17003a 38%, #08001a 72%, #030008 100%)",
    particleColor: "rgba(185, 115, 255, 1)",
    particleShape: "diamond",
    animations: [crystalA, crystalB, crystalC],
  },
}

// ─── Layer state type ─────────────────────────────────────────────────────────

interface LayerState {
  heroId: Ref<string>
  x: Ref<number>
  withTrans: Ref<boolean>
  z: Ref<number> // incoming=2 during transition, settled front=1, back=0
  mask: Ref<string> // soft leading-edge gradient mask on the incoming layer only
  maskTrans: Ref<boolean> // enables mask-image CSS transition during settle fade-out
}

// ─── Particle renderer (module-level; returns VNodes) ─────────────────────────

function renderParticles(heroId: string) {
  const config = HERO_ENV[heroId]
  if (!config) return null
  return PARTICLE_DATA[heroId].map((p) => (
    <div
      key={p.id}
      class={particleStyle(
        config.particleColor,
        config.particleShape,
        config.animations[p.kfIdx],
        p
      )}
    />
  ))
}

// ─── Component ────────────────────────────────────────────────────────────────

export const HeroEnvironment = defineComponent({
  name: "HeroEnvironment",
  setup() {
    const game = useGameState()
    const initialHeroId = game.state.selectedHeroId

    const layerA: LayerState = {
      heroId: ref(initialHeroId),
      x: ref(0),
      withTrans: ref(false),
      z: ref(1),
      mask: ref("none"),
      maskTrans: ref(false),
    }
    // Layer B starts offscreen; invisible until first transition
    const layerB: LayerState = {
      heroId: ref(initialHeroId),
      x: ref(100),
      withTrans: ref(false),
      z: ref(0),
      mask: ref("none"),
      maskTrans: ref(false),
    }
    // layerA is the settled front (z=1) layer at init
    const frontIsA = ref(true)
    const containerRef = ref<HTMLElement | null>(null)
    // Suppresses animated transitions until the server's player state has arrived (hydration).
    // This component only reads state: it never sends an action (feature 007, R7).
    let isHydrating = !game.isReady.value
    const layerARef = ref<HTMLElement | null>(null)
    const layerBRef = ref<HTMLElement | null>(null)
    let transitionTimer: ReturnType<typeof setTimeout> | null = null
    // Holds the active transitionend listener removal so commitIncoming can cancel it
    let transitionCleanup: (() => void) | null = null

    function commitIncoming(): void {
      if (transitionTimer !== null) {
        clearTimeout(transitionTimer)
        transitionTimer = null
      }
      if (transitionCleanup !== null) {
        transitionCleanup()
        transitionCleanup = null
      }
      const incoming = frontIsA.value ? layerB : layerA
      const outgoing = frontIsA.value ? layerA : layerB
      incoming.withTrans.value = false
      incoming.x.value = 0
      incoming.z.value = 1
      incoming.mask.value = "none"
      incoming.maskTrans.value = false
      outgoing.z.value = 0
      outgoing.mask.value = "none"
      outgoing.maskTrans.value = false
      frontIsA.value = !frontIsA.value
    }

    function startTransition(newId: string, oldId: string): void {
      const dir = getDirection(oldId, newId)
      const outgoing = frontIsA.value ? layerA : layerB
      const incoming = frontIsA.value ? layerB : layerA
      const incomingRef = frontIsA.value ? layerBRef : layerARef

      incoming.z.value = 2
      outgoing.z.value = 1

      // Soft leading-edge gradient (3 stops). Using identical stop structure to the
      // settle target so CSS can interpolate between them smoothly.
      incoming.mask.value =
        dir === "right"
          ? "linear-gradient(to right, transparent 0%, black 25%, black 100%)"
          : "linear-gradient(to left,  transparent 0%, black 25%, black 100%)"

      incoming.heroId.value = newId
      incoming.withTrans.value = false
      incoming.x.value = dir === "right" ? 100 : -100

      nextTick(() => {
        void containerRef.value?.offsetHeight

        incoming.withTrans.value = true
        incoming.x.value = 0

        let didSettle = false

        function settle(): void {
          if (didSettle) return
          didSettle = true
          if (transitionCleanup !== null) {
            transitionCleanup()
            transitionCleanup = null
          }
          if (transitionTimer !== null) {
            clearTimeout(transitionTimer)
            transitionTimer = null
          }

          // Double rAF: browser commits the final arrival frame before we touch styles
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              // Enable mask-image CSS transition (vendor-prefixed for WebKit/Safari).
              // Same 3-stop structure → browser interpolates the gradient stops cleanly.
              incoming.maskTrans.value = true

              // Animate transparent stop → black: leading-edge zone fades to opaque
              incoming.mask.value =
                dir === "right"
                  ? "linear-gradient(to right, black 0%, black 25%, black 100%)"
                  : "linear-gradient(to left,  black 0%, black 25%, black 100%)"

              // 350ms covers the 0.3s mask transition + safety buffer, then clear everything
              transitionTimer = setTimeout(() => {
                frontIsA.value = !frontIsA.value
                incoming.z.value = 1
                outgoing.z.value = 0
                incoming.maskTrans.value = false
                incoming.mask.value = "none"
                transitionTimer = null
              }, 350)
            })
          })
        }

        function onEnd(e: TransitionEvent): void {
          if (e.propertyName !== "transform" || e.target !== incomingRef.value) return
          settle()
        }
        const el = incomingRef.value
        el?.addEventListener("transitionend", onEnd)
        transitionCleanup = () => el?.removeEventListener("transitionend", onEnd)

        // Fallback if transitionend never fires (tab hidden, visibility change, etc.)
        transitionTimer = setTimeout(settle, TRANSITION_MS + 80)
      })
    }

    // When hydration completes, clear the guard and silently correct the front layer in case the
    // server's hero differs from the one shown while the state was loading.
    watch(
      () => game.isReady.value,
      (ready) => {
        if (!ready) return
        isHydrating = false
        const front = frontIsA.value ? layerA : layerB
        if (front.heroId.value !== game.state.selectedHeroId) {
          front.heroId.value = game.state.selectedHeroId
        }
      }
    )

    watch(
      () => game.state.selectedHeroId,
      (newId, oldId) => {
        if (!oldId || newId === oldId) return
        if (isHydrating) {
          // Silent correction: patch the front layer's content without any animation
          const front = frontIsA.value ? layerA : layerB
          front.heroId.value = newId
          return
        }
        if (transitionTimer !== null || transitionCleanup !== null) commitIncoming()
        startTransition(newId, oldId)
      }
    )

    onUnmounted(() => {
      if (transitionTimer !== null) clearTimeout(transitionTimer)
      if (transitionCleanup !== null) transitionCleanup()
    })

    return () => (
      <div ref={containerRef} class={containerStyle} data-component="hero-environment">
        {/* Layer B */}
        <div
          ref={layerBRef}
          class={layerStyle(HERO_ENV[layerB.heroId.value].background, layerB.z.value)}
          data-layer="b"
          style={{
            transform: `translate3d(${layerB.x.value}%, 0, 0)`,
            transition: layerB.withTrans.value
              ? `transform ${TRANSITION_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`
              : layerB.maskTrans.value
                ? "-webkit-mask-image 0.3s linear, mask-image 0.3s linear"
                : "none",
            WebkitMaskImage: layerB.mask.value,
            maskImage: layerB.mask.value,
          }}
        >
          <div class={particleContainerStyle} data-component="particles-b">
            {layerB.z.value >= 1 && renderParticles(layerB.heroId.value)}
          </div>
        </div>

        {/* Layer A */}
        <div
          ref={layerARef}
          class={layerStyle(HERO_ENV[layerA.heroId.value].background, layerA.z.value)}
          data-layer="a"
          style={{
            transform: `translate3d(${layerA.x.value}%, 0, 0)`,
            transition: layerA.withTrans.value
              ? `transform ${TRANSITION_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`
              : layerA.maskTrans.value
                ? "-webkit-mask-image 0.3s linear, mask-image 0.3s linear"
                : "none",
            WebkitMaskImage: layerA.mask.value,
            maskImage: layerA.mask.value,
          }}
        >
          <div class={particleContainerStyle} data-component="particles-a">
            {layerA.z.value >= 1 && renderParticles(layerA.heroId.value)}
          </div>
        </div>
      </div>
    )
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

// Breathing animation — opacity only, compositor-thread at 120fps.
// Stress-test values (0.8→1.0 / 6s) for verification; dial back once confirmed working.
const ambientPulseKf = keyframes({
  "0%, 100%": { opacity: 0.8 },
  "50%": { opacity: 1 },
})

const containerStyle = css({
  position: "absolute",
  inset: 0,
  overflow: "hidden",
  pointerEvents: "none",
  zIndex: -1,
  // translateZ(0) forces a compositor layer so the opacity pulse below runs
  // entirely on the GPU/compositor thread instead of repainting on the CPU
  // — critical to keep the hero background cool on iOS Safari.
  transform: "translateZ(0)",
  willChange: "opacity",
  animation: `${ambientPulseKf} 6s ease-in-out infinite`,
})

const layerStyle = (bg: string, zIdx: number) =>
  css({
    position: "absolute",
    inset: 0,
    background: bg,
    zIndex: zIdx,
    // translate3d primes the GPU layer for the per-tick translateX inline
    // style; without this the slide animation can fall back to CPU rasterising
    // the gradient background each frame on lower-end devices.
    transform: "translate3d(0, 0, 0)",
    willChange: "transform",
    backfaceVisibility: "hidden",
  })

const particleContainerStyle = css({
  position: "absolute",
  inset: 0,
  // Promote the particle container to its own layer so the dozens of child
  // animations composite together rather than dirtying the parent each frame.
  transform: "translateZ(0)",
})

const particleStyle = (
  color: string,
  shape: HeroEnvConfig["particleShape"],
  kf: string,
  p: ParticleData
) =>
  css({
    position: "absolute",
    left: `${p.left}%`,
    top: `${p.top}%`,
    width: `${p.size}rem`,
    height: shape === "leaf" ? `${p.size * 1.6}rem` : `${p.size}rem`,
    background: color,
    opacity: 0,
    borderRadius: shape === "circle" ? "50%" : shape === "leaf" ? "80% 0 80% 0" : "1px",
    // Base transform sets shape orientation; keyframe takes over from there
    transform: shape !== "circle" ? "rotate(45deg)" : "none",
    // Depth blur: near=0px (crisp), mid=0.5px, far=1.1px (soft, mimics distance)
    filter: p.blur > 0 ? `blur(${p.blur}px)` : "none",
    animation: `${kf} ${p.duration}s ${p.delay}s ease-in infinite`,
    willChange: "transform, opacity",
    pointerEvents: "none",
  })
