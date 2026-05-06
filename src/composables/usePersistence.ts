import { Preferences } from "@capacitor/preferences"
import type { SaveFile, SaveFileV1 } from "@/types/save"
import { createEmptySave, isSaveFileV1, normalizeSave } from "@/types/save"

const SAVE_KEY = "gem-survivor.save.v1"

const hasLocalStorage = (): boolean => {
  try {
    return typeof window !== "undefined" && !!window.localStorage
  } catch {
    return false
  }
}

const readRaw = async (): Promise<string | null> => {
  try {
    const result = await Preferences.get({ key: SAVE_KEY })
    if (result.value !== null && result.value !== undefined) return result.value
  } catch {
    // fall through to localStorage
  }
  if (hasLocalStorage()) {
    return window.localStorage.getItem(SAVE_KEY)
  }
  return null
}

const writeRaw = async (value: string): Promise<void> => {
  try {
    await Preferences.set({ key: SAVE_KEY, value })
    return
  } catch {
    // fall through to localStorage
  }
  if (hasLocalStorage()) {
    window.localStorage.setItem(SAVE_KEY, value)
  }
}

const clearRaw = async (): Promise<void> => {
  try {
    await Preferences.remove({ key: SAVE_KEY })
  } catch {
    // ignore
  }
  if (hasLocalStorage()) {
    window.localStorage.removeItem(SAVE_KEY)
  }
}

export const loadSave = async (): Promise<SaveFileV1> => {
  const raw = await readRaw()
  if (raw === null) return createEmptySave()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (isSaveFileV1(parsed)) return normalizeSave(parsed)
  } catch {
    // fall through to empty save
  }
  return createEmptySave()
}

export const persistSave = async (save: SaveFile): Promise<void> => {
  const serialized = JSON.stringify(save)
  await writeRaw(serialized)
}

export const wipeSave = async (): Promise<void> => {
  await clearRaw()
}

export interface DebouncedSaver {
  /**
   * Stage a save. Accepts a builder thunk so the (potentially expensive)
   * snapshot is only constructed once at flush time, even when schedule()
   * is called many times within the debounce window — e.g. during a flurry
   * of equip/unequip operations.
   */
  schedule: (build: () => SaveFile) => void
  flush: () => Promise<void>
  cancel: () => void
}

export const createDebouncedSaver = (delayMs = 250): DebouncedSaver => {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pendingBuild: (() => SaveFile) | null = null
  let flushing: Promise<void> | null = null

  const runFlush = async (): Promise<void> => {
    if (pendingBuild === null) return
    const build = pendingBuild
    pendingBuild = null
    await persistSave(build())
  }

  const schedule = (build: () => SaveFile): void => {
    pendingBuild = build
    if (timer !== null) return
    timer = setTimeout(() => {
      timer = null
      flushing = runFlush()
    }, delayMs)
  }

  const flush = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (flushing) await flushing
    await runFlush()
  }

  const cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    pendingBuild = null
  }

  return { schedule, flush, cancel }
}
