import { powerMonitor } from 'electron'
import {
  normalizeComputerAwakeMode,
  type ComputerAwakeMode,
  type ComputerAwakeStatus,
  type ComputerAwakeTimer
} from '#shared/app-lifecycle/computer-awake-mode'
import { ElectronAwakeBlocker } from './electron-awake-blocker'
import { isOwnSleepLockObeyed } from './linux-sleep-lock-support'
import { windowsNeedsScreenOn } from './windows-power-request'
import {
  createPlatformAwakeAssertions,
  electronFallbackBlockerType
} from './agent-awake-platform-assertions'
import { ComputerAwakeStatusChannel } from './computer-awake-status-channel'
import { AgentAwakeStatusLease, type AgentAwakeStatus } from './agent-awake-status-lease'
import { ComputerAwakeTimerLease } from './computer-awake-timer-lease'
import { ComputerAwakePowerGate } from './computer-awake-power-gate'
import { createPowerSupplyReader } from './power-supply-reader'
import type {
  AgentAwakeLogger,
  AgentAwakeServiceOptions,
  AgentAwakeSettingsUpdate,
  PlatformAwakeAssertion
} from './agent-awake-service-options'
import type {
  ComputerAwakePause,
  ComputerAwakePowerPolicy
} from '#shared/app-lifecycle/computer-awake-power-policy'

/** A pane working on a WSL host, stamped with this machine's receipt time, never the host's clock. */
export type WslHostAwakeStatus = { paneKey: string; receivedAt: number; monitoring?: boolean }

export class AgentAwakeService {
  private mode: ComputerAwakeMode = 'off'
  private blockedByTeam = false
  private keepScreenOn = false
  // Why separate from published active: a failing blocker must not be retried on every hook heartbeat.
  private blockRequested = false
  private readonly onTimerExpired: ((resumeMode: ComputerAwakeMode) => void) | null
  private readonly statusChannel = new ComputerAwakeStatusChannel()
  private readonly blocker: ElectronAwakeBlocker
  private readonly linuxAssertion: PlatformAwakeAssertion
  private readonly logger: AgentAwakeLogger
  private readonly macosAssertion: PlatformAwakeAssertion
  private readonly windowsAssertion: PlatformAwakeAssertion
  private readonly platform: NodeJS.Platform
  private readonly now: () => number
  private readonly statusLease: AgentAwakeStatusLease
  // Why separate: WSL-host agents report through their host's session stream, not the local hook server.
  private readonly wslHostStatusLease: AgentAwakeStatusLease
  private readonly wslHostKeysByEnvironment = new Map<string, string[]>()
  private readonly timerLease: ComputerAwakeTimerLease
  private readonly powerGate: ComputerAwakePowerGate
  private readonly unsubscribeResume: (() => void) | null

  constructor(options: AgentAwakeServiceOptions = {}) {
    this.logger = options.logger ?? console
    this.blocker = new ElectronAwakeBlocker(this.logger, options.blocker)
    this.now = options.now ?? Date.now
    this.platform = options.platform ?? process.platform
    this.onTimerExpired = options.onTimerExpired ?? null
    this.statusLease = new AgentAwakeStatusLease(this.now, () => this.refresh('stale-expiry'))
    this.wslHostStatusLease = new AgentAwakeStatusLease(this.now, () =>
      this.refresh('stale-expiry')
    )
    this.timerLease = new ComputerAwakeTimerLease(this.now, () => this.refresh('timer-expiry'))
    const assertions = createPlatformAwakeAssertions(options, {
      logger: this.logger,
      now: this.now,
      platform: this.platform,
      refresh: (reason) => this.refresh(reason),
      blocksLidSwitch: () => !this.powerGate.getPolicy().lidCloseSleeps
    })
    this.linuxAssertion = assertions.linux
    this.macosAssertion = assertions.macos
    this.windowsAssertion = assertions.windows
    const resumeSource = options.powerMonitor === undefined ? powerMonitor : options.powerMonitor
    this.powerGate = new ComputerAwakePowerGate(
      options.powerSupplyReader ?? createPowerSupplyReader(this.platform),
      () => this.refresh('power-supply-change'),
      this.logger,
      resumeSource,
      this.now
    )
    if (resumeSource) {
      const onResume = () => {
        this.refresh('power-resume')
        this.timerLease.reschedule()
      }
      resumeSource.on('resume', onResume)
      this.unsubscribeResume = () => resumeSource.off('resume', onResume)
    } else {
      this.unsubscribeResume = null
    }
  }

  setEnabled(enabled: boolean): void {
    this.setMode(enabled ? 'auto' : 'off')
  }

  setMode(mode: ComputerAwakeMode, timer: ComputerAwakeTimer | null = null): void {
    this.applySettings({ mode, timer })
  }

  /** Holds the display too while awake; off lets the screen turn off and lock. */
  setKeepScreenOn(keepScreenOn: boolean): void {
    this.applySettings({ keepScreenOn })
  }

  /** Applies committed mode (with its timer) and screen preference together in one refresh. */
  applySettings(settings: AgentAwakeSettingsUpdate): void {
    let changed = false
    if (settings.mode !== undefined) {
      const normalized = normalizeComputerAwakeMode(settings.mode)
      const timer = normalized === 'on' ? (settings.timer ?? null) : null
      if (this.mode !== normalized || !this.timerLease.holds(timer)) {
        this.mode = normalized
        this.timerLease.set(timer)
        changed = true
      }
    }
    if (settings.keepScreenOn !== undefined && this.keepScreenOn !== settings.keepScreenOn) {
      this.keepScreenOn = settings.keepScreenOn
      changed = true
    }
    if (changed) {
      this.refresh('settings-change')
    }
  }

  /** True where keeping this machine awake holds the screen on whatever the setting says. */
  async needsScreenOn(): Promise<boolean> {
    if (this.platform === 'linux') {
      return !(await isOwnSleepLockObeyed())
    }
    return this.platform === 'win32' && windowsNeedsScreenOn()
  }

  setBlockedByTeam(blocked: boolean): void {
    if (this.blockedByTeam === blocked) {
      return
    }
    this.blockedByTeam = blocked
    this.refresh('team-policy-change')
  }

  setPowerPolicy(policy: ComputerAwakePowerPolicy): void {
    if (this.powerGate.hasPolicy(policy)) {
      return
    }
    if (policy.lidCloseSleeps !== this.powerGate.getPolicy().lidCloseSleeps) {
      // A held inhibitor keeps the lock it was spawned with; the next start takes the new one.
      this.runAssertion(this.linuxAssertion, 'stop', 'Linux lid', 'lid')
    }
    this.powerGate.setPolicy(policy)
    this.refresh('power-policy-change')
  }

  setStatuses(statuses: AgentAwakeStatus[]): void {
    this.statusLease.replace(statuses)
    this.refresh('status-change')
  }

  updateStatus(paneKey: string, status?: AgentAwakeStatus): void {
    this.statusLease.remove(paneKey)
    if (status) {
      this.statusLease.renew(status)
    }
    this.refresh('status-change')
  }

  clearWslHostStatuses(): void {
    this.wslHostKeysByEnvironment.clear()
    this.wslHostStatusLease.replace([])
    this.refresh('wsl-host-status-change')
  }

  /** Replace one WSL host's working agents; an empty list clears that host. */
  setWslHostStatuses(environmentId: string, statuses: readonly WslHostAwakeStatus[]): void {
    for (const key of this.wslHostKeysByEnvironment.get(environmentId) ?? []) {
      this.wslHostStatusLease.remove(key)
    }
    const keys: string[] = []
    const now = this.now()
    for (const status of statuses) {
      const key = `${environmentId}\0${status.paneKey}`
      keys.push(key)
      this.wslHostStatusLease.renew({
        paneKey: key,
        state: 'working',
        // Why clamp: a future stamp would overflow the expiry timer and re-arm it every millisecond.
        receivedAt: Math.min(status.receivedAt, now),
        observedInCurrentRuntime: true,
        ...(status.monitoring ? { monitoring: true } : {})
      })
    }
    if (keys.length > 0) {
      this.wslHostKeysByEnvironment.set(environmentId, keys)
    } else {
      this.wslHostKeysByEnvironment.delete(environmentId)
    }
    this.refresh('wsl-host-status-change')
  }

  /** Renew one accepted observation without rescanning every active agent. */
  observeStatusFreshness(status: AgentAwakeStatus): void {
    if (!this.statusLease.renew(status)) {
      return
    }
    // A paused block stays released whatever the agents do, so only an idle Agent mode reacts.
    const paused = this.statusChannel.lastStatus?.paused
    if (this.effectiveMode() === 'auto' && !this.blockRequested && !paused) {
      this.applyAwakeDecision('status-freshness', 1)
    }
  }

  getStatus(): ComputerAwakeStatus {
    this.powerGate.primeBatteryAnswer()
    const wanted = this.isBlockWanted(this.getEligibleRunningStatusCount())
    const paused = wanted ? this.powerGate.getPause() : null
    // Why: active means a sleep blocker is held, which only the last decision knows.
    const held = this.statusChannel.lastStatus?.active ?? false
    const active = held && wanted && !paused && !this.powerGate.isAwaitingFirstAnswer()
    return this.buildStatus(active, paused)
  }

  /** Local agents this runtime has seen working recently, independent of the awake setting.
   *  WSL-host agents are left out: they run git inside their distro, not on this machine's repos. */
  getWorkingAgentCount(): number {
    return this.statusLease.countEligible()
  }

  /** Recently active, non-monitoring local/WSL agents for repo maintenance (silent panes age out after 60m). */
  getMaintenanceActiveWorktreeIds(): readonly (string | undefined)[] {
    return [
      ...this.statusLease.listActiveMaintenanceWorktreeIds(),
      ...this.wslHostStatusLease.listActiveMaintenanceWorktreeIds()
    ]
  }

  /** Count of recently active, non-monitoring local/WSL agents for repo maintenance. */
  getMaintenanceWorkingAgentCount(): number {
    return this.getMaintenanceActiveWorktreeIds().length
  }

  subscribe(listener: (status: ComputerAwakeStatus) => void): () => void {
    return this.statusChannel.subscribe(listener)
  }

  dispose(): void {
    this.timerLease.dispose()
    this.powerGate.dispose()
    this.statusLease.dispose()
    this.wslHostStatusLease.dispose()
    this.unsubscribeResume?.()
    this.blocker.stop({ reason: 'dispose', mode: this.mode })
    this.windowsAssertion.dispose()
    this.macosAssertion.dispose()
    this.linuxAssertion.dispose()
  }

  private effectiveMode(): ComputerAwakeMode {
    return this.blockedByTeam ? 'off' : this.mode
  }

  private refresh(reason: string): void {
    const resumeMode = this.timerLease.takeExpired()
    if (resumeMode) {
      this.mode = resumeMode
      this.onTimerExpired?.(resumeMode)
    }
    const runningStatusCount = this.getEligibleRunningStatusCount()
    this.applyAwakeDecision(reason, runningStatusCount)
  }

  private isBlockWanted(runningStatusCount: number): boolean {
    const mode = this.effectiveMode()
    return mode === 'on' || (mode === 'auto' && runningStatusCount > 0)
  }

  private applyAwakeDecision(reason: string, runningStatusCount: number): void {
    const wanted = this.isBlockWanted(runningStatusCount)
    const paused = this.powerGate.evaluate(wanted)
    const shouldBlock = wanted && !paused && !this.powerGate.isAwaitingFirstAnswer()
    this.blockRequested = shouldBlock
    const blockerDetails = { reason, mode: this.mode, runningStatusCount }
    let held = false
    if (shouldBlock) {
      // First: a failing Linux assertion re-enters refresh, and this call's result must publish last.
      const linuxHeld = this.runAssertion(this.linuxAssertion, 'start', 'Linux lid', reason)
      const macosHeld = this.runAssertion(this.macosAssertion, 'start', 'macOS system', reason)
      const windowsHeld = this.runAssertion(this.windowsAssertion, 'start', 'Windows power', reason)
      if (
        (this.platform === 'darwin' && macosHeld) ||
        (this.platform === 'linux' && linuxHeld) ||
        (this.platform === 'win32' && windowsHeld)
      ) {
        this.blocker.stop({ ...blockerDetails, reason: 'native-assertion-active' })
        held = true
      } else {
        held = this.blocker.start(
          electronFallbackBlockerType(this.platform, this.keepScreenOn),
          blockerDetails
        )
      }
    } else {
      this.blocker.stop({ ...blockerDetails, reason: paused ? `paused-${paused}` : reason })
      this.runAssertion(this.windowsAssertion, 'stop', 'Windows power', reason)
      this.runAssertion(this.macosAssertion, 'stop', 'macOS system', reason)
      this.runAssertion(this.linuxAssertion, 'stop', 'Linux lid', reason)
    }
    this.statusChannel.publish(this.buildStatus(held, paused))
  }

  private buildStatus(active: boolean, paused: ComputerAwakePause | null): ComputerAwakeStatus {
    return {
      mode: this.effectiveMode(),
      active,
      ...(paused ? { paused } : {}),
      hasBattery: this.powerGate.getHasBattery(),
      lidInhibitAvailable:
        this.platform === 'linux' && (this.linuxAssertion.isAvailable?.() ?? true)
    }
  }

  private getEligibleRunningStatusCount(): number {
    return this.statusLease.countEligible() + this.wslHostStatusLease.countEligible()
  }

  private runAssertion(
    assertion: PlatformAwakeAssertion,
    action: 'start' | 'stop',
    label: string,
    reason: string
  ): boolean {
    try {
      return assertion[action](reason, this.keepScreenOn) !== false
    } catch (err) {
      this.logger.warn(`[agent-awake] failed to ${action} ${label} sleep assertion`, {
        reason,
        mode: this.mode,
        error: err
      })
      return false
    }
  }
}
