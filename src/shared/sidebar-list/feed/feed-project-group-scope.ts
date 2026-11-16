import type { FolderWorkspace } from '../../folder-workspaces/folder-workspace-types'
import { hiddenProjectRowFacts, type HiddenProjects } from '../../project/catalog/hidden-projects'
import {
  projectGroupRowHider,
  resolveProjectGroupFilter
} from '../../project/groups/project-group-filter'
import type { ProjectGroup } from '../../project/groups/project-group-types'
import type { Repo } from '../../repository/repo-types'

type FeedGroupCatalog = {
  repos: readonly Repo[]
  projectGroups: readonly ProjectGroup[]
  folderWorkspaces: readonly FolderWorkspace[]
}

type FeedProjectGroupScope = FeedGroupCatalog & {
  /** A hidden group's rows read as a hidden project's (same lineage and reveal rules). */
  rowFacts: (hiddenProjects: HiddenProjects) => ReturnType<typeof hiddenProjectRowFacts>
}

/** The view's project-group filter, applied to the rows and catalog a feed reader lists. */
export function feedProjectGroupScope(
  { repos, projectGroups, folderWorkspaces }: FeedGroupCatalog,
  hiddenProjectGroupIds: readonly string[] | undefined,
  repoMap: ReadonlyMap<string, Repo>
): FeedProjectGroupScope {
  const filter = resolveProjectGroupFilter(projectGroups, hiddenProjectGroupIds ?? [])
  const isRowHidden = projectGroupRowHider(filter, (id) => repoMap.get(id))
  if (!isRowHidden) {
    return { repos, projectGroups, folderWorkspaces, rowFacts: hiddenProjectRowFacts }
  }
  return {
    repos: repos.filter((repo) => !filter.isRepoHidden(repo)),
    projectGroups: projectGroups.filter((group) => !filter.isGroupHidden(group.id)),
    folderWorkspaces: folderWorkspaces.filter(
      (folder) => !filter.isGroupHidden(folder.projectGroupId)
    ),
    rowFacts: (hiddenProjects) => {
      const facts = hiddenProjectRowFacts(hiddenProjects)
      return {
        ...facts,
        isInHiddenProject: (row) => facts.isInHiddenProject(row) || isRowHidden(row)
      }
    }
  }
}
