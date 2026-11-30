import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { countActiveWorkspaceFilters } from '../../../../../../shared/workspace-view/workspace-row-filters'
import { withoutHiddenRepos } from '../../../../../../shared/project/catalog/hidden-projects'
import { selectSidebarFilterState, sidebarWorkspaceRowFilters } from './sidebar-filter-actions'
import { selectProjectGroupFilter } from './project-group-filter-selection'

const EMPTY_REPO_IDS: readonly string[] = []

export function useWorkspaceOptionsFilterBadge(): {
  hasAnyFilter: boolean
  activeFilterCount: number
} {
  const filterState = useAppStore(selectSidebarFilterState)
  const repos = useAppStore((s) => s.repos)
  const projectGroupFilterActive = useAppStore((s) => selectProjectGroupFilter(s).active)
  const activeFilterCount = useMemo(
    () =>
      countActiveWorkspaceFilters(
        sidebarWorkspaceRowFilters(filterState),
        // A filter id with no listed copy filters nothing, so it does not count.
        filterState.filterRepoIds.length === 0
          ? EMPTY_REPO_IDS
          : withoutHiddenRepos(repos).map((repo) => repo.id)
      ) + (projectGroupFilterActive ? 1 : 0),
    [filterState, projectGroupFilterActive, repos]
  )
  return {
    hasAnyFilter: activeFilterCount > 0,
    activeFilterCount
  }
}
