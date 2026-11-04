// Fallback handling for item and material pictures (feature 025, research R13). A neutral module,
// so ItemTile, PaperDollView, MaterialTile and MaterialTooltip all import it from here.

import { itemIconUrl } from "@/assets/items"

/**
 * Switches a failed picture to the fallback picture, once. A second failure of the fallback leaves
 * it as it is, so there is no loop. The flag lives on the element; `clearFallbackFlag` (on load)
 * resets it, so a reused element can fall back again for its next picture.
 */
export const swapToFallbackOnce = (event: Event): void => {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.fallbackUsed === "true") return
  image.dataset.fallbackUsed = "true"
  image.src = itemIconUrl("fallback")
}

/** Load handler of the pictures that use `swapToFallbackOnce`. */
export const clearFallbackFlag = (event: Event): void => {
  delete (event.currentTarget as HTMLImageElement).dataset.fallbackUsed
}
