import { useMemo } from 'react'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RuntimeEnvironmentStatus } from '../../../../shared/remote-runtime/host-status/runtime-host-status'

/** Servers whose status owner is retired, such as held or disconnected ones, answer scans with a refusal. */
function retiredEnvironmentIdsKey(statuses: ReadonlyMap<string, RuntimeEnvironmentStatus>): string {
  const ids: string[] = []
  for (const [environmentId, entry] of statuses) {
    if (entry.snapshot?.retired) {
      ids.push(environmentId)
    }
  }
  return ids.sort().join('\n')
}

export function useScanTargetsWithoutHeldHosts<Target extends RuntimeClientTarget>(
  targets: Target[]
): Target[] {
  const statuses = useRuntimeStatusByEnvironmentId()
  // Why a string key: status updates arrive often, the retired set rarely changes.
  const retiredKey = useMemo(() => retiredEnvironmentIdsKey(statuses), [statuses])
  return useMemo(() => {
    if (!retiredKey) {
      return targets
    }
    const retired = new Set(retiredKey.split('\n'))
    return targets.filter(
      (target) => target.kind !== 'environment' || !retired.has(target.environmentId)
    )
  }, [targets, retiredKey])
}
