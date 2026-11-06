import { describe, expect, it } from "vitest"
import { itemIconUrl } from "@/assets/items"
import { clearFallbackFlag, swapToFallbackOnce } from "@/components/meta/itemImage"

// Feature 025 (research R13): a failed picture falls back once; a reused element can fall back again.

const fireOn = (image: HTMLImageElement, type: "error" | "load"): void => {
  image.dispatchEvent(new Event(type))
}

const buildImage = (): HTMLImageElement => {
  const image = document.createElement("img")
  image.addEventListener("error", swapToFallbackOnce)
  image.addEventListener("load", clearFallbackFlag)
  image.setAttribute("src", "/missing.webp")
  return image
}

describe("swapToFallbackOnce", () => {
  it("sets the fallback picture when the picture fails", () => {
    const image = buildImage()
    fireOn(image, "error")
    expect(image.getAttribute("src")).toBe(itemIconUrl("fallback"))
  })

  it("does nothing on a second failure, so there is no loop", () => {
    const image = buildImage()
    fireOn(image, "error")
    image.setAttribute("src", "/other.webp")
    fireOn(image, "error")
    expect(image.getAttribute("src")).toBe("/other.webp")
  })

  it("falls back again after a load cleared the flag (a reused element)", () => {
    const image = buildImage()
    fireOn(image, "error")
    fireOn(image, "load")
    image.setAttribute("src", "/next-material.webp")
    fireOn(image, "error")
    expect(image.getAttribute("src")).toBe(itemIconUrl("fallback"))
  })
})
