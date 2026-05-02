import type { Component } from "vue"
import { DexSwordIcon } from "./DexSwordIcon"
import { DexVestIcon } from "./DexVestIcon"
import { DexAmuletIcon } from "./DexAmuletIcon"
import { DexRingIcon } from "./DexRingIcon"

export { DexSwordIcon } from "./DexSwordIcon"
export { DexVestIcon } from "./DexVestIcon"
export { DexAmuletIcon } from "./DexAmuletIcon"
export { DexRingIcon } from "./DexRingIcon"

export const ITEM_ICONS: Readonly<Record<string, Component>> = Object.freeze({
  dex_sword: DexSwordIcon,
  dex_vest: DexVestIcon,
  dex_amulet: DexAmuletIcon,
  dex_ring: DexRingIcon,
})
