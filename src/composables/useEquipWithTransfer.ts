import { ref } from "vue"
import type { ItemId } from "@/types/ids"
import { useGameState } from "@/composables/useGameState"
import { canHeroEquip } from "@/data/equipment.rules"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"

interface PendingTransfer {
  itemId: ItemId
  ownerId: string
}

/**
 * Equips an item on the selected hero through the server. An item another hero wears first asks
 * for a confirmation; the server's rules always move the item, so the prompt lives here.
 */
export const useEquipWithTransfer = () => {
  const game = useGameState()
  const actions = usePlayerActions()
  const pendingTransfer = ref<PendingTransfer | null>(null)

  /** True when the item ended up on the selected hero. A transfer prompt counts as false. */
  const requestEquip = async (itemId: ItemId): Promise<boolean> => {
    // A run on another device is refused at the first tap, before any transfer prompt (R17).
    if (refuseWhileRunElsewhere("equipment")) return false
    // A locked item is refused (with its notice) before any transfer prompt.
    if (game.isItemLocked(itemId)) return (await actions.equip(itemId, game.state.selectedHeroId)).ok
    // A wrong-class item is refused (with the class notice) before any transfer prompt too.
    const item = game.findItem(itemId)
    if (item && !canHeroEquip(game.state.selectedHeroId, item.baseId)) {
      return (await actions.equip(itemId, game.state.selectedHeroId)).ok
    }
    const ownerId = game.findItemOwner(itemId)
    if (ownerId !== null && ownerId !== game.state.selectedHeroId) {
      pendingTransfer.value = { itemId, ownerId }
      return false
    }
    const outcome = await actions.equip(itemId, game.state.selectedHeroId)
    return outcome.ok
  }

  const confirmTransfer = async (): Promise<boolean> => {
    const transfer = pendingTransfer.value
    if (!transfer) return false
    pendingTransfer.value = null
    const outcome = await actions.equip(transfer.itemId, game.state.selectedHeroId)
    return outcome.ok
  }

  const cancelTransfer = (): void => {
    pendingTransfer.value = null
  }

  return { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer }
}
