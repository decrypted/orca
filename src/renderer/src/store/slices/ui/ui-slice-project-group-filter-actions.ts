import type { AppStoreSet } from '../../types'
import type { UISlice } from './ui-slice-contract'

export function createProjectGroupFilterActions(set: AppStoreSet): Partial<UISlice> {
  return {
    hiddenProjectGroupIds: [],
    setHiddenProjectGroupIds: (ids) => set({ hiddenProjectGroupIds: ids })
  }
}
