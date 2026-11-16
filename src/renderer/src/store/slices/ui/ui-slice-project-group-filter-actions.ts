import type { UISlice, UISliceSet } from './ui-slice-contract'

export function createProjectGroupFilterActions(set: UISliceSet): Partial<UISlice> {
  return {
    hiddenProjectGroupIds: [],
    setHiddenProjectGroupIds: (ids) => set({ hiddenProjectGroupIds: ids })
  }
}
