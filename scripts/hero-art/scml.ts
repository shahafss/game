// Spriter .scml reader (feature 017, research R1/R2). Spriter files only use elements with
// attributes (no text content), so a small tokenizer is enough; no XML dependency.

export interface XmlElement {
  name: string
  attrs: Record<string, string>
  children: XmlElement[]
  // 1-based line where the element starts, for error messages
  line: number
}

export type CurveType = "instant" | "linear" | "quadratic" | "cubic" | "bezier"

export interface Curve {
  type: CurveType
  c1: number
  c2: number
  c3: number
  c4: number
}

export interface ScmlFile {
  id: number
  name: string
  width: number
  height: number
  // Spriter convention: pivotY counts from the bottom of the image
  pivotX: number
  pivotY: number
}

export interface ScmlFolder {
  id: number
  name: string
  files: ScmlFile[]
}

export interface ScmlBoneRef {
  id: number
  parent: number | null
  timeline: number
  key: number
}

export interface ScmlObjectRef extends ScmlBoneRef {
  zIndex: number
}

export interface ScmlMainlineKey {
  id: number
  time: number
  curve: Curve
  boneRefs: ScmlBoneRef[]
  objectRefs: ScmlObjectRef[]
}

// One key of a timeline. Bone keys have folder, file and the pivots as null.
export interface ScmlTimelineKey {
  id: number
  time: number
  spin: number
  curve: Curve
  // Spriter space: degrees, counter-clockwise, y up
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
  alpha: number
  folder: number | null
  file: number | null
  // Optional pivot override on the object; null = the file's pivot
  pivotX: number | null
  pivotY: number | null
}

export interface ScmlTimeline {
  id: number
  name: string
  objectType: string
  keys: ScmlTimelineKey[]
}

export interface ScmlAnimation {
  id: number
  name: string
  length: number
  interval: number
  looping: boolean
  mainlineKeys: ScmlMainlineKey[]
  timelines: ScmlTimeline[]
}

export interface ScmlEntity {
  name: string
  // The folders of the whole file (shared by every entity in it)
  folders: ScmlFolder[]
  animations: ScmlAnimation[]
}

export interface ScmlDocument {
  folders: ScmlFolder[]
  entities: ScmlEntity[]
}

const XML_ENTITIES: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
  "&quot;": '"',
  "&apos;": "'",
}

function decodeEntities(value: string): string {
  return value.replace(/&(?:lt|gt|amp|quot|apos);/g, (entity) => XML_ENTITIES[entity])
}

export function parseXml(source: string): XmlElement {
  let position = 0
  let root: XmlElement | null = null
  const stack: XmlElement[] = []

  function lineAt(index: number): number {
    let line = 1
    for (let cursor = 0; cursor < index && cursor < source.length; cursor++) {
      if (source[cursor] === "\n") line++
    }
    return line
  }

  function fail(message: string, index: number): never {
    throw new Error(`Malformed XML at line ${lineAt(index)}: ${message}`)
  }

  function parseAttributes(text: string, tagStart: number): Record<string, string> {
    const attrs: Record<string, string> = {}
    let cursor = 0
    const attributePattern = /\s*([A-Za-z_][\w:.-]*)\s*=\s*/y
    while (cursor < text.length) {
      if (/^\s*$/.test(text.slice(cursor))) break
      attributePattern.lastIndex = cursor
      const nameMatch = attributePattern.exec(text)
      if (!nameMatch)
        fail(`bad attribute near "${text.slice(cursor, cursor + 20).trim()}"`, tagStart)
      cursor = attributePattern.lastIndex
      const quote = text[cursor]
      if (quote !== '"' && quote !== "'") {
        fail(`attribute "${nameMatch[1]}" has no quoted value`, tagStart)
      }
      const end = text.indexOf(quote, cursor + 1)
      if (end === -1) fail(`attribute "${nameMatch[1]}" value is not closed`, tagStart)
      attrs[nameMatch[1]] = decodeEntities(text.slice(cursor + 1, end))
      cursor = end + 1
    }
    return attrs
  }

  while (position < source.length) {
    const open = source.indexOf("<", position)
    if (open === -1) break
    if (source.startsWith("<!--", open)) {
      const end = source.indexOf("-->", open)
      if (end === -1) fail("comment is not closed", open)
      position = end + 3
      continue
    }
    if (source.startsWith("<?", open)) {
      const end = source.indexOf("?>", open)
      if (end === -1) fail("declaration is not closed", open)
      position = end + 2
      continue
    }
    // Find the end of the tag, skipping ">" inside quoted values
    let cursor = open + 1
    let quote: string | null = null
    while (cursor < source.length) {
      const char = source[cursor]
      if (quote) {
        if (char === quote) quote = null
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === ">") {
        break
      }
      cursor++
    }
    if (cursor >= source.length) fail("tag is not closed", open)
    const inner = source.slice(open + 1, cursor)
    position = cursor + 1

    if (inner.startsWith("/")) {
      const closingName = inner.slice(1).trim()
      const current = stack.pop()
      if (!current) fail(`unexpected closing tag </${closingName}>`, open)
      if (current.name !== closingName) {
        fail(`closing tag </${closingName}> does not match <${current.name}>`, open)
      }
      continue
    }

    const selfClosing = inner.endsWith("/")
    const body = selfClosing ? inner.slice(0, -1) : inner
    const nameMatch = /^\s*([A-Za-z_][\w:.-]*)/.exec(body)
    if (!nameMatch) fail("tag has no name", open)
    const element: XmlElement = {
      name: nameMatch[1],
      attrs: parseAttributes(body.slice(nameMatch[0].length), open),
      children: [],
      line: lineAt(open),
    }
    const parent = stack[stack.length - 1]
    if (parent) {
      parent.children.push(element)
    } else if (root) {
      fail("more than one root element", open)
    } else {
      root = element
    }
    if (!selfClosing) stack.push(element)
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1]
    throw new Error(`Malformed XML at line ${unclosed.line}: <${unclosed.name}> is not closed`)
  }
  if (!root) throw new Error("Malformed XML at line 1: no root element")
  return root
}

function numberAttr(element: XmlElement, name: string, fallback: number): number {
  const raw = element.attrs[name]
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    throw new Error(`Bad number "${raw}" for ${name} on <${element.name}> at line ${element.line}`)
  }
  return value
}

function requiredNumber(element: XmlElement, name: string): number {
  if (element.attrs[name] === undefined) {
    throw new Error(`Missing ${name} on <${element.name}> at line ${element.line}`)
  }
  return numberAttr(element, name, 0)
}

const CURVE_TYPES: readonly CurveType[] = ["instant", "linear", "quadratic", "cubic", "bezier"]

function readCurve(element: XmlElement): Curve {
  const type = element.attrs.curve_type ?? "linear"
  if (!CURVE_TYPES.includes(type as CurveType)) {
    throw new Error(`Unsupported curve_type "${type}" at line ${element.line}`)
  }
  return {
    type: type as CurveType,
    c1: numberAttr(element, "c1", 0),
    c2: numberAttr(element, "c2", 0),
    c3: numberAttr(element, "c3", 0),
    c4: numberAttr(element, "c4", 0),
  }
}

function childrenNamed(element: XmlElement, name: string): XmlElement[] {
  return element.children.filter((child) => child.name === name)
}

function readFolder(element: XmlElement): ScmlFolder {
  return {
    id: requiredNumber(element, "id"),
    name: element.attrs.name ?? "",
    files: childrenNamed(element, "file").map((file) => ({
      id: requiredNumber(file, "id"),
      name: file.attrs.name ?? "",
      width: numberAttr(file, "width", 0),
      height: numberAttr(file, "height", 0),
      pivotX: numberAttr(file, "pivot_x", 0),
      pivotY: numberAttr(file, "pivot_y", 1),
    })),
  }
}

function readBoneRef(element: XmlElement): ScmlBoneRef {
  return {
    id: requiredNumber(element, "id"),
    parent: element.attrs.parent === undefined ? null : numberAttr(element, "parent", 0),
    timeline: requiredNumber(element, "timeline"),
    key: requiredNumber(element, "key"),
  }
}

function readMainlineKey(element: XmlElement): ScmlMainlineKey {
  return {
    id: requiredNumber(element, "id"),
    time: numberAttr(element, "time", 0),
    curve: readCurve(element),
    boneRefs: childrenNamed(element, "bone_ref").map(readBoneRef),
    objectRefs: childrenNamed(element, "object_ref").map((ref) => ({
      ...readBoneRef(ref),
      zIndex: numberAttr(ref, "z_index", 0),
    })),
  }
}

function readTimelineKey(element: XmlElement): ScmlTimelineKey {
  const payload = element.children.find((child) => child.name === "object" || child.name === "bone")
  if (!payload) {
    throw new Error(`Timeline key without <object> or <bone> at line ${element.line}`)
  }
  const isObject = payload.name === "object"
  const hasPivot = payload.attrs.pivot_x !== undefined && payload.attrs.pivot_y !== undefined
  return {
    id: requiredNumber(element, "id"),
    time: numberAttr(element, "time", 0),
    spin: numberAttr(element, "spin", 1),
    curve: readCurve(element),
    x: numberAttr(payload, "x", 0),
    y: numberAttr(payload, "y", 0),
    angle: numberAttr(payload, "angle", 0),
    scaleX: numberAttr(payload, "scale_x", 1),
    scaleY: numberAttr(payload, "scale_y", 1),
    alpha: numberAttr(payload, "a", 1),
    folder: isObject ? requiredNumber(payload, "folder") : null,
    file: isObject ? requiredNumber(payload, "file") : null,
    pivotX: hasPivot ? numberAttr(payload, "pivot_x", 0) : null,
    pivotY: hasPivot ? numberAttr(payload, "pivot_y", 0) : null,
  }
}

function readAnimation(element: XmlElement): ScmlAnimation {
  const mainline = childrenNamed(element, "mainline")[0]
  if (!mainline) throw new Error(`Animation without <mainline> at line ${element.line}`)
  return {
    id: requiredNumber(element, "id"),
    name: element.attrs.name ?? "",
    length: requiredNumber(element, "length"),
    interval: numberAttr(element, "interval", 0),
    looping: element.attrs.looping !== "false",
    mainlineKeys: childrenNamed(mainline, "key").map(readMainlineKey),
    timelines: childrenNamed(element, "timeline").map((timeline) => ({
      id: requiredNumber(timeline, "id"),
      name: timeline.attrs.name ?? "",
      objectType: timeline.attrs.object_type ?? "sprite",
      keys: childrenNamed(timeline, "key").map(readTimelineKey),
    })),
  }
}

export function parseScml(source: string): ScmlDocument {
  const root = parseXml(source)
  if (root.name !== "spriter_data") {
    throw new Error(`Not a Spriter file: root element is <${root.name}>, expected <spriter_data>`)
  }
  const folders = childrenNamed(root, "folder").map(readFolder)
  const entities = childrenNamed(root, "entity").map((entity) => ({
    name: entity.attrs.name ?? "",
    folders,
    animations: childrenNamed(entity, "animation").map(readAnimation),
  }))
  return { folders, entities }
}
