import { useMemo } from 'react'
import type { useWindowOwnershipIndex } from '@/lib/workspace/ownership/window-ownership-index'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { NO_PROJECT_GROUP_FILTER } from '../../../../../../shared/project/groups/project-group-filter'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  filterReposForVisibleHosts,
  getVisibleSidebarHostIdSet
} from '../../../../../../shared/sidebar-list/hosts/host-filtering'
import { withoutPoppedOutRepos } from '../../../../../../shared/sidebar-list/windows/popped-out-workspace-filter'
import {
  PROJECT_GROUP_FILTER_FIELDS,
  selectProjectGroupFilter
} from '../controls/project-group-filter-selection'
import type { SidebarListModelArgs } from './sidebar-list-model'

/** The repos the main-model list may draw under its host, popped-out and project-group filters. */
export function useMainVisibleRepos(args: {
  repos: readonly Repo[]
  filterState: SidebarListModelArgs['filterState']
  defaultHostId: ExecutionHostId
  projectWindowScope: SidebarListModelArgs['projectWindowScope']
  hidePoppedOutWorkspaces: boolean
  ownershipIndex: ReturnType<typeof useWindowOwnershipIndex>
  thisWindowKey: string
}): Repo[] {
  const { repos, defaultHostId, hidePoppedOutWorkspaces, ownershipIndex, thisWindowKey } = args
  const { visibleWorkspaceHostIds, workspaceHostScope } = args.filterState
  const storeProjectGroupFilter = useAppStoreFields(
    PROJECT_GROUP_FILTER_FIELDS,
    selectProjectGroupFilter
  )
  const projectGroupFilter = args.projectWindowScope
    ? NO_PROJECT_GROUP_FILTER
    : storeProjectGroupFilter
  return useMemo(() => {
    const visibleHosts = getVisibleSidebarHostIdSet(visibleWorkspaceHostIds, workspaceHostScope)
    const hostRepos = filterReposForVisibleHosts(repos, visibleHosts, defaultHostId)
    return withoutPoppedOutRepos(
      hostRepos,
      hidePoppedOutWorkspaces,
      ownershipIndex,
      defaultHostId,
      thisWindowKey
    ).filter((repo) => !projectGroupFilter.isRepoHidden(repo))
  }, [
    repos,
    visibleWorkspaceHostIds,
    workspaceHostScope,
    defaultHostId,
    hidePoppedOutWorkspaces,
    ownershipIndex,
    thisWindowKey,
    projectGroupFilter
  ])
}
