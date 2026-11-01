import { ref, shallowRef } from "vue"
import type { Ref, ShallowRef } from "vue"
import { HERO_ART_URLS } from "@/heroArt/assets"
import type { AtlasFile, HeroRigFile, PartsFile, WeaponArtId } from "@/types/heroArt"

// Loads the lobby hero art once per app (feature 017, research R12, R19, FR-028): the lobby atlas
// image and JSON plus the three rig files, parts.json (every character's placements) and the
// three weapon images. Components never fetch directly. A failure sets `failed` once (with a console warning) and is not retried: the
// lobby then keeps its empty themed backgrounds.

export type HeroArtStatus = "loading" | "ready" | "failed"

export interface LobbyAtlas {
  image: HTMLImageElement
  /** The whole Phaser JSON-hash file: `frames` and `meta` (the source scale). */
  frames: AtlasFile
}

export interface HeroArt {
  status: Readonly<Ref<HeroArtStatus>>
  /** Present when ready. */
  lobbyAtlas: Readonly<ShallowRef<LobbyAtlas | null>>
  rigs: Readonly<ShallowRef<Record<string, HeroRigFile> | null>>
  /** parts.json: every character's placement per slot (research R19.2); present when ready. */
  parts: Readonly<ShallowRef<PartsFile | null>>
  /** The game's weapon PNGs the hero holds (research R17); present when ready. */
  weaponImages: Readonly<ShallowRef<Record<WeaponArtId, HTMLImageElement> | null>>
}

const status = ref<HeroArtStatus>("loading")
const lobbyAtlas = shallowRef<LobbyAtlas | null>(null)
const rigs = shallowRef<Record<string, HeroRigFile> | null>(null)
const parts = shallowRef<PartsFile | null>(null)
const weaponImages = shallowRef<Record<WeaponArtId, HTMLImageElement> | null>(null)
let loadStarted = false

const loadImage = (url: string, what: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`The ${what} ${url} did not load`))
    image.src = url
  })

const loadJson = async <T>(url: string): Promise<T> => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Request for ${url} failed`)
  return (await response.json()) as T
}

async function load(): Promise<void> {
  try {
    const rigEntries = Object.entries(HERO_ART_URLS.rigs)
    const weaponIds = Object.keys(HERO_ART_URLS.weapons) as WeaponArtId[]
    const [image, atlasFile, partsFile, loadedWeapons, ...rigFiles] = await Promise.all([
      loadImage(HERO_ART_URLS.lobbyAtlasImage, "hero atlas image"),
      loadJson<AtlasFile>(HERO_ART_URLS.lobbyAtlasJson),
      loadJson<PartsFile>(HERO_ART_URLS.parts),
      Promise.all(
        weaponIds.map((id) => loadImage(HERO_ART_URLS.weapons[id], `${id} weapon image`))
      ),
      ...rigEntries.map(([, url]) => loadJson<HeroRigFile>(url)),
    ])
    const loadedWeaponImages = {} as Record<WeaponArtId, HTMLImageElement>
    weaponIds.forEach((id, index) => {
      loadedWeaponImages[id] = loadedWeapons[index]
    })
    const loadedRigs: Record<string, HeroRigFile> = {}
    rigEntries.forEach(([heroId], index) => {
      loadedRigs[heroId] = rigFiles[index]
    })
    lobbyAtlas.value = { image, frames: atlasFile }
    parts.value = partsFile
    weaponImages.value = loadedWeaponImages
    rigs.value = loadedRigs
    status.value = "ready"
  } catch (error) {
    console.warn("[HeroArt] The lobby hero art did not load", error)
    status.value = "failed"
  }
}

/** Loads once per app; later calls share the same state. */
export const useHeroArt = (): HeroArt => {
  if (!loadStarted) {
    loadStarted = true
    void load()
  }
  return { status, lobbyAtlas, rigs, parts, weaponImages }
}

/** Test helper: forgets the loaded art so the next call loads again. */
export const resetHeroArtForTests = (): void => {
  loadStarted = false
  status.value = "loading"
  lobbyAtlas.value = null
  rigs.value = null
  parts.value = null
  weaponImages.value = null
}
