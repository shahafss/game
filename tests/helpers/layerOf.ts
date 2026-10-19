// happy-dom does not compute Emotion's z-index, so the helper reads it from the rule Emotion
// injected for the element's class.
export const layerOf = (element: Element): number | null => {
  const rules = Array.from(document.querySelectorAll("style"))
    .map((style) => style.textContent ?? "")
    .join("\n")
  for (const className of Array.from(element.classList)) {
    const match = new RegExp(`\\.${className}\\{[^}]*?z-index:(\\d+)`).exec(rules)
    if (match) return Number(match[1])
  }
  return null
}
