import type { VisibleWorktreeOptions } from '@/lib/workspace/sidebar-visibility/compute-visible-worktrees'

type VisibleProjectScope = Pick<
  VisibleWorktreeOptions,
  'repoMap' | 'hiddenProjects' | 'projectGroupFilter'
>

/** The options deciding which projects the list draws from, compared by identity. */
export function haveSameProjectScope(a: VisibleProjectScope, b: VisibleProjectScope): boolean {
  return (
    a.repoMap === b.repoMap &&
    a.hiddenProjects === b.hiddenProjects &&
    a.projectGroupFilter === b.projectGroupFilter
  )
}
