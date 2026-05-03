import { ref } from "vue"
import type { ItemId } from "@/types/ids"
import { useGameState } from "@/composables/useGameState"

interface PendingTransfer {
  itemId: ItemId
  ownerId: string
}

export const useEquipWithTransfer = () => {
  const game = useGameState()
  const pendingTransfer = ref<PendingTransfer | null>(null)

  const requestEquip = (itemId: ItemId): boolean => {
    const result = game.equipItem(itemId)
    if (result.success) return true
    if (result.conflict) {
      pendingTransfer.value = { itemId, ownerId: result.ownerId }
    }
    return false
  }

  const confirmTransfer = (): void => {
    if (!pendingTransfer.value) return
    game.equipItem(pendingTransfer.value.itemId, true)
    pendingTransfer.value = null
  }

  const cancelTransfer = (): void => {
    pendingTransfer.value = null
  }

  return { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer }
}
