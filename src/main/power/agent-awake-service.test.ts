import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import { bindAgentAwakeToHookStatus } from './agent-awake-hook-status-binding'
import { AgentAwakeService } from './agent-awake-service'
import {
  AGENT_AWAKE_STATUS_STALE_AFTER_MS,
  AGENT_MAINTENANCE_ACTIVE_AFTER_MS,
  type AgentAwakeStatus
} from './agent-awake-status-lease'
import { createLinuxPowerSupplyReader, type PowerSupplyReader } from './power-supply-reader'
import type { PowerSupplyState } from '../../shared/app-lifecycle/computer-awake-power-policy'

vi.mock('electron', () => ({
  powerMonitor: { on: vi.fn(), off: vi.fn() },
  powerSaveBlocker: { start: vi.fn(), stop: vi.fn(), isStarted: vi.fn() }
}))

const HOUR_MS = 60 * 60 * 1000

function createAssertion() {
  return { start: vi.fn(() => false), stop: vi.fn(), dispose: vi.fn() }
}

function createService(
  clock: { now: number },
  supply: { current: PowerSupplyState | null } = { current: null },
  reader: PowerSupplyReader = { needsPolling: false, read: async () => supply.current }
) {
  const resumeListeners = new Set<() => void>()
  const onTimerExpired = vi.fn()
  let blocking = false
  const blocker = {
    start: vi.fn(() => {
      blocking = true
      return 1
    }),
    stop: vi.fn(() => {
      blocking = false
    }),
    isStarted: vi.fn(() => blocking)
  }
  const service = new AgentAwakeService({
    blocker,
    powerSupplyReader: reader,
    linuxAssertion: createAssertion(),
    macosAssertion: createAssertion(),
    windowsAssertion: createAssertion(),
    logger: { debug: vi.fn(), warn: vi.fn() },
    now: () => clock.now,
    onTimerExpired,
    platform: 'linux',
    powerMonitor: {
      on: (_event, listener) => resumeListeners.add(listener),
      off: (_event, listener) => resumeListeners.delete(listener)
    }
  })
  const emitResume = () => resumeListeners.forEach((listener) => listener())
  return { service, onTimerExpired, emitResume, isBlocking: () => blocking }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('AgentAwakeService timed On', () => {
  it('returns to the previous mode when the timer runs out', () => {
    vi.useFakeTimers()
    const clock = { now: 0 }
    const { service, onTimerExpired } = createService(clock)
    service.setMode('on', { until: 3 * HOUR_MS, resumeMode: 'auto', hours: 3 })
    expect(service.getStatus().mode).toBe('on')

    clock.now = 3 * HOUR_MS
    vi.advanceTimersByTime(3 * HOUR_MS)

    expect(service.getStatus().mode).toBe('auto')
    expect(onTimerExpired).toHaveBeenCalledWith('auto')
    service.dispose()
  })

  it('expires on resume when the deadline passed during sleep', () => {
    vi.useFakeTimers()
    const clock = { now: 0 }
    const { service, onTimerExpired, emitResume } = createService(clock)
    service.setMode('on', { until: HOUR_MS, resumeMode: 'off', hours: 1 })

    clock.now = 2 * HOUR_MS
    emitResume()

    expect(service.getStatus().mode).toBe('off')
    expect(onTimerExpired).toHaveBeenCalledWith('off')
    service.dispose()
  })

  it('expires a timer whose deadline passed while the app was closed', () => {
    const { service, onTimerExpired } = createService({ now: 10 * HOUR_MS })
    service.setMode('on', { until: HOUR_MS, resumeMode: 'auto', hours: 1 })

    expect(service.getStatus().mode).toBe('auto')
    expect(onTimerExpired).toHaveBeenCalledWith('auto')
    service.dispose()
  })
})

describe('AgentAwakeService on battery', () => {
  it('releases the block on battery and takes it again on AC', async () => {
    const supply: { current: PowerSupplyState | null } = {
      current: { onBattery: true, batteryPercent: 80 }
    }
    const { service, emitResume, isBlocking } = createService({ now: 0 }, supply)
    service.setPowerPolicy({
      onlyWhilePluggedIn: true,
      batteryFloorPercent: 50,
      lidCloseSleeps: true
    })
    service.setMode('on')

    await vi.waitFor(() =>
      expect(service.getStatus()).toMatchObject({ mode: 'on', active: false, paused: 'battery' })
    )
    expect(isBlocking()).toBe(false)

    supply.current = { onBattery: false, batteryPercent: 80 }
    emitResume()

    await vi.waitFor(() => expect(service.getStatus()).toMatchObject({ mode: 'on', active: true }))
    expect(isBlocking()).toBe(true)
    service.dispose()
  })

  it('keeps the block on battery above the floor and releases it below', async () => {
    const supply: { current: PowerSupplyState | null } = {
      current: { onBattery: true, batteryPercent: 60 }
    }
    const { service, emitResume, isBlocking } = createService({ now: 0 }, supply)
    service.setPowerPolicy({
      onlyWhilePluggedIn: false,
      batteryFloorPercent: 50,
      lidCloseSleeps: true
    })
    service.setMode('on')
    await vi.waitFor(() => expect(isBlocking()).toBe(true))

    supply.current = { onBattery: true, batteryPercent: 49 }
    emitResume()

    await vi.waitFor(() =>
      expect(service.getStatus()).toMatchObject({
        mode: 'on',
        active: false,
        paused: 'low-battery'
      })
    )
    expect(isBlocking()).toBe(false)
    service.dispose()
  })
})

describe('AgentAwakeService with a failing power supply read', () => {
  it('keeps polling after a failed read and releases the block once on battery', async () => {
    vi.useFakeTimers()
    const read = vi
      .fn<PowerSupplyReader['read']>()
      .mockRejectedValueOnce(new Error('EIO'))
      .mockResolvedValue({ onBattery: true, batteryPercent: 80 })
    const { service, isBlocking } = createService({ now: 0 }, undefined, {
      needsPolling: true,
      read
    })
    service.setMode('on')
    await vi.waitFor(() => expect(isBlocking()).toBe(true))

    await vi.advanceTimersByTimeAsync(60_000)

    expect(service.getStatus()).toMatchObject({ mode: 'on', active: false, paused: 'battery' })
    expect(isBlocking()).toBe(false)
    service.dispose()
  })
})

describe('readLinuxPowerSupply', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  })

  async function supplyDir(entries: Record<string, Record<string, string>>): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'orca-power-supply-'))
    roots.push(root)
    for (const [name, values] of Object.entries(entries)) {
      await mkdir(join(root, name))
      for (const [key, value] of Object.entries(values)) {
        await writeFile(join(root, name, key), `${value}\n`)
      }
    }
    return root
  }

  it('reads an unplugged laptop and ignores peripheral batteries', async () => {
    const root = await supplyDir({
      AC: { type: 'Mains', online: '0' },
      BAT0: { type: 'Battery', capacity: '42', status: 'Discharging' },
      hid_mouse: { type: 'Battery', scope: 'Device', capacity: '5', status: 'Discharging' }
    })
    await expect(createLinuxPowerSupplyReader(root).read(true)).resolves.toEqual({
      onBattery: true,
      batteryPercent: 42
    })
  })

  it('ignores a peripheral USB supply without an online file', async () => {
    const root = await supplyDir({
      AC: { type: 'Mains', online: '0' },
      BAT0: { type: 'Battery', capacity: '42', status: 'Discharging' },
      apple_mfi_fastcharge: { type: 'USB', scope: 'Device' }
    })
    await expect(createLinuxPowerSupplyReader(root).read(true)).resolves.toEqual({
      onBattery: true,
      batteryPercent: 42
    })
  })

  it('reports no battery on a desktop', async () => {
    const root = await supplyDir({ AC: { type: 'Mains', online: '1' } })
    await expect(createLinuxPowerSupplyReader(root).read(true)).resolves.toBeNull()
  })
})

describe('AgentAwakeService blocker state', () => {
  function createBlockerService(
    start: (type: 'prevent-app-suspension' | 'prevent-display-sleep') => number,
    isStarted: () => boolean = () => true,
    platform: NodeJS.Platform = 'win32'
  ) {
    const stop = vi.fn()
    const published = vi.fn()
    const service = new AgentAwakeService({
      blocker: { start, stop, isStarted },
      powerSupplyReader: {
        needsPolling: false,
        read: async () => null,
        readOnBatteryNow: () => false
      },
      linuxAssertion: { start: vi.fn(() => false), stop: vi.fn(), dispose: vi.fn() },
      macosAssertion: { start: vi.fn(() => false), stop: vi.fn(), dispose: vi.fn() },
      windowsAssertion: { start: vi.fn(() => false), stop: vi.fn(), dispose: vi.fn() },
      logger: { debug: vi.fn(), warn: vi.fn() },
      platform,
      powerMonitor: null
    })
    service.subscribe(published)
    return { service, published, stop }
  }

  it('reports inactive until the sleep blocker actually starts', () => {
    let fail = true
    const { service, published } = createBlockerService(() => {
      if (fail) {
        throw new Error('blocker unavailable')
      }
      return 7
    })

    service.setMode('on')
    expect(service.getStatus()).toMatchObject({ mode: 'on', active: false })
    expect(published).toHaveBeenLastCalledWith(expect.objectContaining({ active: false }))

    fail = false
    service.setBlockedByTeam(true)
    service.setBlockedByTeam(false)
    expect(service.getStatus()).toMatchObject({ mode: 'on', active: true })
    expect(published).toHaveBeenLastCalledWith(expect.objectContaining({ active: true }))
    service.dispose()
  })

  it('does not retry a failed blocker on every agent heartbeat in auto mode', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const start = vi.fn(() => 7)
    const { service } = createBlockerService(start, () => false)
    const working: AgentAwakeStatus = {
      paneKey: 'pane-1',
      state: 'working',
      receivedAt: 1_000_000,
      observedInCurrentRuntime: true
    }

    service.setMode('auto')
    service.updateStatus(working.paneKey, working)
    expect(start).toHaveBeenCalledTimes(1)
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: false })

    for (let i = 0; i < 5; i++) {
      service.observeStatusFreshness(working)
    }
    expect(start).toHaveBeenCalledTimes(1)
    service.dispose()
  })

  it('holds owned chat rows past 2h until idle, owned-to-held expiry, or dispose while expiring terminal rows at 2h', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    let activeBlockerId: number | null = null
    const { service, stop } = createBlockerService(
      () => {
        activeBlockerId = 7
        return 7
      },
      () => activeBlockerId !== null
    )
    stop.mockImplementation(() => {
      activeBlockerId = null
    })

    const rows = new Map<string, AgentStatusIpcPayload>()
    type MutationListener = Parameters<
      Parameters<typeof bindAgentAwakeToHookStatus>[0]['subscribeStatusRowMutations']
    >[0]
    let onMutation: MutationListener | null = null
    const unbind = bindAgentAwakeToHookStatus(
      {
        getStatusSnapshotForPane: (paneKey) => {
          const row = rows.get(paneKey)
          return row ? [row] : []
        },
        subscribeStatusRowMutations: (listener) => {
          onMutation = listener
          return () => {
            onMutation = null
          }
        },
        subscribeStatusFreshness: () => () => {}
      },
      service
    )

    const emitRow = (
      paneKey: string,
      state: AgentStatusIpcPayload['state'],
      structuredHost?: AgentStatusIpcPayload['structuredHost']
    ) => {
      const prev = rows.get(paneKey)
      const now = Date.now()
      const next: AgentStatusIpcPayload = {
        paneKey,
        state,
        prompt: '',
        connectionId: null,
        receivedAt: now,
        stateStartedAt: now,
        ...(structuredHost ? { structuredHost } : {})
      }
      rows.set(paneKey, next)
      onMutation?.({
        before: prev ? { paneKey: prev.paneKey } : null,
        after: { paneKey: next.paneKey }
      })
    }

    service.setMode('auto')

    emitRow('chat:1', 'working', 'owned')
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    expect(service.getWorkingAgentCount()).toBe(1)

    vi.advanceTimersByTime(AGENT_AWAKE_STATUS_STALE_AFTER_MS * 6)
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    expect(service.getWorkingAgentCount()).toBe(1)

    emitRow('chat:1', 'done', 'owned')
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: false })
    expect(service.getWorkingAgentCount()).toBe(0)

    emitRow('chat:1', 'working', 'owned')
    vi.advanceTimersByTime(AGENT_AWAKE_STATUS_STALE_AFTER_MS + 60_000)
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })

    emitRow('chat:1', 'working', 'held')
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    vi.advanceTimersByTime(AGENT_AWAKE_STATUS_STALE_AFTER_MS)
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    vi.advanceTimersByTime(1)
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: false })
    expect(service.getWorkingAgentCount()).toBe(0)

    emitRow('term-1', 'working')
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    vi.advanceTimersByTime(AGENT_AWAKE_STATUS_STALE_AFTER_MS + 1)
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: false })
    expect(service.getWorkingAgentCount()).toBe(0)

    emitRow('chat:1', 'working', 'owned')
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    const stopsBeforeDispose = stop.mock.calls.length
    service.dispose()
    expect(stop.mock.calls.length).toBe(stopsBeforeDispose + 1)
    unbind()
  })

  it('excludes monitoring/remote panes and ages silent panes into pseudo-inactive for maintenance without dropping keep-awake', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { service } = createBlockerService(() => 7)
    service.setMode('auto')

    service.updateStatus('monitor-pane', {
      paneKey: 'monitor-pane',
      state: 'working',
      receivedAt: 1_000_000,
      observedInCurrentRuntime: true,
      monitoring: true,
      worktreeId: 'repo-a::/repos/a'
    })
    service.updateStatus('ssh-pane', {
      paneKey: 'ssh-pane',
      state: 'working',
      receivedAt: 1_000_000,
      observedInCurrentRuntime: true,
      isRemoteHost: true,
      worktreeId: 'repo-ssh::/srv/repo'
    })
    // Both still keep the machine awake, but neither blocks local repo maintenance.
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    expect(service.getMaintenanceActiveWorktreeIds()).toEqual([])

    service.updateStatus('active-pane', {
      paneKey: 'active-pane',
      state: 'working',
      receivedAt: 1_000_000,
      observedInCurrentRuntime: true,
      worktreeId: 'repo-a::/repos/a'
    })
    expect(service.getMaintenanceActiveWorktreeIds()).toEqual(['repo-a::/repos/a'])

    // Still active at 59m; after 60m with no fresh hook activity, the pane becomes pseudo-inactive for maintenance while keep-awake stays active.
    vi.advanceTimersByTime(AGENT_MAINTENANCE_ACTIVE_AFTER_MS - 60_000)
    expect(service.getMaintenanceActiveWorktreeIds()).toEqual(['repo-a::/repos/a'])
    vi.advanceTimersByTime(60_001)
    expect(service.getMaintenanceActiveWorktreeIds()).toEqual([])
    expect(service.getStatus()).toMatchObject({ mode: 'auto', active: true })
    service.dispose()
  })

  it('uses prevent-app-suspension fallback on Windows and macOS when keepScreenOn is off, switching macOS to prevent-display-sleep when on', () => {
    for (const [platform, keepScreenOn, expected] of [
      ['win32', false, 'prevent-app-suspension'],
      ['darwin', false, 'prevent-app-suspension'],
      ['darwin', true, 'prevent-display-sleep'],
      ['linux', false, 'prevent-display-sleep']
    ] as const) {
      const start = vi.fn(() => 7)
      const { service } = createBlockerService(start, () => true, platform)
      service.applySettings({ mode: 'on', keepScreenOn })
      expect(start).toHaveBeenCalledWith(expected)
      service.dispose()
    }
  })
})
