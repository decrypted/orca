import type { WorkspaceRowFactReader } from '../../workspace-view/workspace-row-filters'
import type { Worktree } from '../../worktree/types'

/** Rows of a hidden project group read as a hidden project's (same lineage and reveal rules). */
export function withProjectGroupHidden(
  facts: WorkspaceRowFactReader<Worktree>,
  isHiddenByProjectGroup: ((worktree: Worktree) => boolean) | undefined
): WorkspaceRowFactReader<Worktree> {
  return isHiddenByProjectGroup
    ? {
        ...facts,
        isInHiddenProject: (row) =>
          facts.isInHiddenProject(row) ||
          (!facts.isFolderWorkspace(row) && isHiddenByProjectGroup(row))
      }
    : facts
}
