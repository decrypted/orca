import type { FolderWorkspace } from '../../folder-workspaces/folder-workspace-types'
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

/** The view's project-group filter, applied to the rows and catalog a feed reader lists. */
export function feedProjectGroupScope(
  projectGroups: readonly ProjectGroup[],
  hiddenProjectGroupIds: readonly string[] | undefined,
  repoMap: ReadonlyMap<string, Repo>
): {
  isRowHidden: ((row: { repoId: string }) => boolean) | undefined
  scopeCatalog: (catalog: ScopedCatalog) => ScopedCatalog
} {
  const filter = resolveProjectGroupFilter(projectGroups, hiddenProjectGroupIds ?? [])
  return {
    isRowHidden: projectGroupRowHider(filter, (id) => repoMap.get(id)),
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
