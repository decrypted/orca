import { useMemo } from 'react'
import type { FolderWorkspace } from '../../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { SidebarWorktreeFilters } from './use-filters'
import type { ProjectGroupFilter } from '../../../../../../shared/project/groups/project-group-filter'
import { filterFolderWorkspacesFromOtherDevices } from '../../../../../../shared/workspace-view/workspace-creator-visibility'
import {
  canHidePoppedOut,
  currentWindowKey
} from '@/lib/workspace/ownership/window-ownership-client'
import { useWindowOwnershipIndex } from '@/lib/workspace/ownership/window-ownership-index'
import {
  withoutPoppedOutFolderWorkspaces,
  withoutPoppedOutRepos
} from '../../../../../../shared/sidebar-list/windows/popped-out-workspace-filter'
import { withoutBotListedFolderWorkspaces } from '../../../../../../shared/sidebar-list/selection/visible-worktrees'
import {
  filterFolderWorkspacesForVisibleHosts,
  filterProjectGroupsForVisibleHosts,
  getVisibleSidebarHostIdSet
} from '../../../../../../shared/sidebar-list/hosts/host-filtering'

// Apply host/device and project-group scope consistently to repos, project groups and folder workspaces.
export function useSidebarHostVisibleScope(args: {
  filterState: SidebarWorktreeFilters['filterState']
  defaultHostId: ExecutionHostId
  repos: readonly Repo[]
  projectGroups: readonly ProjectGroup[]
  folderWorkspaces: readonly FolderWorkspace[]
  pairedDeviceIdsByEnvironment: Parameters<typeof filterFolderWorkspacesFromOtherDevices>[1]
  /** Listed under their bot instead (compute-visible-worktrees.ts). */
  botListedWorktreeIdentities?: ReadonlySet<string>
  projectGroupFilter: ProjectGroupFilter
}) {
  const { filterState, defaultHostId, repos, projectGroups, folderWorkspaces, projectGroupFilter } =
    args
  const {
    visibleWorkspaceHostIds,
    workspaceHostScope,
    hideWorkspacesFromOtherDevices,
    hidePoppedOutWorkspaces: rawHidePoppedOutWorkspaces
  } = filterState
  const hidePoppedOutWorkspaces = rawHidePoppedOutWorkspaces === true && canHidePoppedOut()
  const ownershipIndex = useWindowOwnershipIndex()
  const thisWindowKey = currentWindowKey()
  const visibleHostIdSet = useMemo(
    () => getVisibleSidebarHostIdSet(visibleWorkspaceHostIds, workspaceHostScope),
    [visibleWorkspaceHostIds, workspaceHostScope]
  )
  const visibleReposForRows = useMemo(() => {
    const hostVisibleRepos = !visibleHostIdSet
      ? repos
      : repos.filter((repo) => {
          const hostId =
            repo.connectionId || repo.executionHostId ? getRepoExecutionHostId(repo) : defaultHostId
          return visibleHostIdSet.has(hostId)
        })
    return withoutPoppedOutRepos(
      hostVisibleRepos,
      hidePoppedOutWorkspaces,
      ownershipIndex,
      defaultHostId,
      thisWindowKey
    ).filter((repo) => !projectGroupFilter.isRepoHidden(repo))
  }, [
    defaultHostId,
    hidePoppedOutWorkspaces,
    ownershipIndex,
    projectGroupFilter,
    repos,
    thisWindowKey,
    visibleHostIdSet
  ])
  const visibleProjectGroupsForRows = useMemo<readonly ProjectGroup[]>(
    () =>
      filterProjectGroupsForVisibleHosts(projectGroups, visibleHostIdSet, defaultHostId).filter(
        (group) => !projectGroupFilter.isGroupHidden(group.id)
      ),
    [defaultHostId, projectGroupFilter, projectGroups, visibleHostIdSet]
  )
  const visibleFolderWorkspacesForRows = useMemo(() => {
    const hostVisibleWorkspaces = filterFolderWorkspacesForVisibleHosts(
      withoutBotListedFolderWorkspaces(folderWorkspaces, args.botListedWorktreeIdentities),
      projectGroups,
      visibleHostIdSet,
      defaultHostId
    )
    const deviceVisibleWorkspaces = hideWorkspacesFromOtherDevices
      ? filterFolderWorkspacesFromOtherDevices(
          hostVisibleWorkspaces,
          args.pairedDeviceIdsByEnvironment
        )
      : hostVisibleWorkspaces
    return withoutPoppedOutFolderWorkspaces(
      deviceVisibleWorkspaces,
      hidePoppedOutWorkspaces,
      ownershipIndex,
      thisWindowKey
    ).filter((folder) => !projectGroupFilter.isGroupHidden(folder.projectGroupId))
  }, [
    args.botListedWorktreeIdentities,
    args.pairedDeviceIdsByEnvironment,
    defaultHostId,
    folderWorkspaces,
    hidePoppedOutWorkspaces,
    hideWorkspacesFromOtherDevices,
    ownershipIndex,
    projectGroupFilter,
    projectGroups,
    thisWindowKey,
    visibleHostIdSet
  ])

  return { visibleReposForRows, visibleProjectGroupsForRows, visibleFolderWorkspacesForRows }
}
