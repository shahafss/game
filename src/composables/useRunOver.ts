import { onBeforeUnmount, watch } from "vue"
import { useBridge } from "@/composables/useBridge"
import { useRunSession } from "@/composables/useRunSession"

/**
 * One "the run is over" signal for the run screens (feature 033, research R5). Call it in a
 * component's `setup`. The callback runs on the bridge's `run:ended` and whenever
 * `useRunSession().inRun` goes from true to false (a forced end such as a failed restart, a run
 * ended elsewhere or an account switch leaves the run without `run:ended`). Both can fire for one
 * run, so the callback must be idempotent ("hide and clear").
 *
 * The watcher uses the default flush on purpose: `startRun()` sets `inRun` false and then true in
 * one tick, and a sync watcher would fire on every run start.
 */
export const onRunOver = (callback: () => void): void => {
  const bridge = useBridge()
  const { inRun } = useRunSession()

  bridge.on("run:ended", () => callback())

  const stopWatching = watch(inRun, (isInRun, wasInRun) => {
    if (wasInRun && !isInRun) callback()
  })
  onBeforeUnmount(stopWatching)
}
