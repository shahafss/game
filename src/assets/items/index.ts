// Vite URLs of the item art (feature 025, contracts/item-art-module.md). The lobby tiles, the run's
// loot atlas and the hero's held weapons import these, never their own copies.

import dexSword from "./dex_sword.png"
import dexBow from "./dex_bow.png"
import dexStaff from "./dex_staff.png"
import lootAtlasImage from "./loot-atlas.webp"
import lootAtlasJson from "./loot-atlas.json?url"
import type { ItemArtKey } from "@/types/itemArt"

const iconModules = import.meta.glob<string>("./icons/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
})

// Lobby icon URL of every art key (the key is the file name).
export const ITEM_ICON_URLS: Readonly<Partial<Record<ItemArtKey, string>>> = Object.fromEntries(
  Object.entries(iconModules).map(([path, url]) => [
    path.slice("./icons/".length, -".webp".length),
    url,
  ])
)

// The lookup behind itemIconUrl, with the map injected so it can be tested.
export function lookupItemIconUrl(
  urls: Readonly<Partial<Record<ItemArtKey, string>>>,
  key: ItemArtKey
): string {
  return urls[key] ?? urls.fallback ?? ""
}

// The lobby icon URL of a key, or the fallback icon URL when the key has no file.
export function itemIconUrl(key: ItemArtKey): string {
  return lookupItemIconUrl(ITEM_ICON_URLS, key)
}

// The run's loot atlas (Phaser loads both).
export const LOOT_ATLAS_URLS: { image: string; json: string } = {
  image: lootAtlasImage,
  json: lootAtlasJson,
}

// The held weapon pictures (also the weapon icons' source files).
export const WEAPON_IMAGES: Readonly<Record<"dex_sword" | "dex_bow" | "dex_staff", string>> = {
  dex_sword: dexSword,
  dex_bow: dexBow,
  dex_staff: dexStaff,
}
