import type { FolderWorkspace } from '../../folder-workspaces/folder-workspace-types'
import type { HiddenProjectRowRef } from '../../project/catalog/hidden-projects'
import {
  projectGroupRowHider,
  resolveProjectGroupFilter
} from '../../project/groups/project-group-filter'
import type { ProjectGroup } from '../../project/groups/project-group-types'
import type { Repo } from '../../repository/repo-types'

type ScopedCatalog = {
  visibleRepos: readonly Repo[]
  visibleFolderWorkspaces: readonly FolderWorkspace[]
  visibleProjectGroups: readonly ProjectGroup[]
}

type HiddenRowFacts = {
  isInHiddenProject: (row: HiddenProjectRowRef) => boolean
  isProjectHidden: (repoId: string) => boolean
}

/** The view's project-group filter, applied to the rows and catalog a feed reader lists. */
export function feedProjectGroupScope(
  projectGroups: readonly ProjectGroup[],
  hiddenProjectGroupIds: readonly string[] | undefined,
  repoMap: ReadonlyMap<string, Repo>
): {
  /** A hidden group's rows read as a hidden project's (same lineage and reveal rules). */
  hideRows: (facts: HiddenRowFacts) => HiddenRowFacts
  scopeCatalog: (catalog: ScopedCatalog) => ScopedCatalog
} {
  const filter = resolveProjectGroupFilter(projectGroups, hiddenProjectGroupIds ?? [])
  const isRowHidden = projectGroupRowHider(filter, (id) => repoMap.get(id))
  return {
    hideRows: (facts) =>
      isRowHidden
        ? { ...facts, isInHiddenProject: (row) => facts.isInHiddenProject(row) || isRowHidden(row) }
        : facts,
    scopeCatalog: (catalog) =>
      filter.active
        ? {
            visibleRepos: catalog.visibleRepos.filter((repo) => !filter.isRepoHidden(repo)),
            visibleFolderWorkspaces: catalog.visibleFolderWorkspaces.filter(
              (folder) => !filter.isGroupHidden(folder.projectGroupId)
            ),
            visibleProjectGroups: catalog.visibleProjectGroups.filter(
              (group) => !filter.isGroupHidden(group.id)
            )
          }
        : catalog
  }
}
