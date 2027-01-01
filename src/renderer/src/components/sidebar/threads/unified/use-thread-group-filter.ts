import { useMemo } from 'react'
import {
  isInHiddenProjectGroup,
  PROJECT_GROUP_FILTER_FIELDS,
  selectProjectGroupFilter
} from '@/lib/workspace/sidebar-visibility/project-group-filter-selection'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { isRepoHiddenFromProjects } from '#shared/project/catalog/hidden-projects'
import {
  withoutHiddenProjectGroups,
  type ProjectGroupFilter
} from '#shared/project/groups/project-group-filter'
import type { ProjectGroup } from '#shared/project/groups/project-group-types'
import type { Repo } from '#shared/repository/repo-types'
import type { SidebarThread } from '../thread-record'

type ThreadGroupFilter = {
  isHidden: (thread: Pick<SidebarThread, 'worktree' | 'repo'>) => boolean
  listed: readonly Repo[]
  projectGroups: readonly ProjectGroup[]
  groupFilter: ProjectGroupFilter['active']
}

/** The project-group filter as the thread list applies it, to threads (with hidden projects) and to headings. */
export function useThreadGroupFilter(
  repos: readonly Repo[],
  allProjectGroups: readonly ProjectGroup[]
): ThreadGroupFilter {
  const filter = useAppStoreFields(PROJECT_GROUP_FILTER_FIELDS, selectProjectGroupFilter)
  return useMemo(() => {
    const shown = withoutHiddenProjectGroups(
      { repos, projectGroups: allProjectGroups, folderWorkspaces: [] },
      filter
    )
    return {
      isHidden: (thread) =>
        isRepoHiddenFromProjects(thread.repo) || isInHiddenProjectGroup(filter, thread),
      listed: shown.repos,
      projectGroups: shown.projectGroups,
      groupFilter: filter.active
    }
  }, [repos, allProjectGroups, filter])
}
