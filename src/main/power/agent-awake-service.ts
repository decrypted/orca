import { powerMonitor, powerSaveBlocker } from 'electron'
import {
  normalizeComputerAwakeMode,
  type ComputerAwakeMode,
  type ComputerAwakeStatus,
  type ComputerAwakeTimer
} from '../../shared/app-lifecycle/computer-awake-mode'
import { LinuxLidSleepAssertion } from './linux-lid-sleep-assertion'
import { MacosSystemSleepAssertion } from './macos-system-sleep-assertion'
import { WindowsPowerRequestAssertion } from './windows-power-request'
import { AgentAwakeStatusLease, type AgentAwakeStatus } from './agent-awake-status-lease'
import { ComputerAwakeTimerLease } from './computer-awake-timer-lease'
import { ComputerAwakePowerGate } from './computer-awake-power-gate'
import { createPowerSupplyReader } from './power-supply-reader'
import { PowerSaveBlockerHandle, type BlockerLogContext } from './power-save-blocker-handle'
import type {
  AgentAwakeLogger,
  AgentAwakeServiceOptions,
  PlatformAwakeAssertion
} from './agent-awake-service-options'
import type {
  ComputerAwakePause,
  ComputerAwakePowerPolicy
} from '../../shared/app-lifecycle/computer-awake-power-policy'

/** A pane working on a WSL host, stamped with this machine's receipt time, never the host's clock. */
export type WslHostAwakeStatus = { paneKey: string; receivedAt: number; monitoring?: boolean }

export class AgentAwakeService {
  private mode: ComputerAwakeMode = 'off'
  private blockedByTeam = false
  // Why separate from published active: a failing blocker must not be retried on every hook heartbeat.
  private blockRequested = false
  private readonly onTimerExpired: ((resumeMode: ComputerAwakeMode) => void) | null
  private readonly statusListeners = new Set<(status: ComputerAwakeStatus) => void>()
  private lastPublishedStatus: ComputerAwakeStatus | null = null
  private readonly blocker: PowerSaveBlockerHandle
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
    this.platform = options.platform ?? process.platform
    this.blocker = new PowerSaveBlockerHandle(
      options.blocker ?? powerSaveBlocker,
      this.logger,
      this.platform
    )
    this.now = options.now ?? Date.now
    this.onTimerExpired = options.onTimerExpired ?? null
    this.statusLease = new AgentAwakeStatusLease(this.now, () => this.refresh('stale-expiry'))
    this.wslHostStatusLease = new AgentAwakeStatusLease(this.now, () =>
      this.refresh('stale-expiry')
    )
    this.timerLease = new ComputerAwakeTimerLease(this.now, () => this.refresh('timer-expiry'))
    const onUnexpectedFailure = (reason: string): void => this.refresh(reason)
    // Preventing Windows lid sleep requires changing the user’s global power plan.
    this.linuxAssertion =
      options.linuxAssertion ??
      new LinuxLidSleepAssertion({
        blocksLidSwitch: () => !this.powerGate.getPolicy().lidCloseSleeps,
        logger: this.logger,
        now: this.now,
        onUnexpectedFailure
      })
    this.macosAssertion =
      options.macosAssertion ??
      new MacosSystemSleepAssertion({
        logger: this.logger,
        now: this.now,
        onUnexpectedFailure
      })
    this.windowsAssertion =
      options.windowsAssertion ??
      new WindowsPowerRequestAssertion({ logger: this.logger, onUnexpectedFailure })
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
    const normalized = normalizeComputerAwakeMode(mode)
    const nextTimer = normalized === 'on' ? timer : null
    if (this.mode === normalized && this.timerLease.holds(nextTimer)) {
      return
    }
    this.mode = normalized
    this.timerLease.set(nextTimer)
    this.refresh('settings-change')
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
      this.runAssertion('stop Linux lid sleep assertion', () => this.linuxAssertion.stop('lid'))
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
    const last = this.lastPublishedStatus
    // A paused block stays released whatever the agents do, so only an idle Agent mode reacts.
    if (this.effectiveMode() === 'auto' && !this.blockRequested && !last?.paused) {
      this.applyAwakeDecision('status-freshness', 1)
    }
  }

  getStatus(): ComputerAwakeStatus {
    this.powerGate.primeBatteryAnswer()
    const wanted = this.isBlockWanted(this.getEligibleRunningStatusCount())
    const paused = wanted ? this.powerGate.getPause() : null
    // Why: active means a sleep blocker is held, which only the last decision knows.
    const held = this.lastPublishedStatus?.active ?? false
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
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  dispose(): void {
    this.timerLease.dispose()
    this.powerGate.dispose()
    this.statusLease.dispose()
    this.wslHostStatusLease.dispose()
    this.unsubscribeResume?.()
    this.blocker.stop('dispose', this.blockerLogContext(0))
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
    const paused = this.powerGate.evaluate(this.isBlockWanted(runningStatusCount))
    const shouldBlock =
      this.isBlockWanted(runningStatusCount) && !paused && !this.powerGate.isAwaitingFirstAnswer()
    this.blockRequested = shouldBlock
    let held = false
    if (shouldBlock) {
      // First: a failing Linux assertion re-enters refresh, and this call's result must publish last.
      this.runAssertion('start Linux lid sleep assertion', () => this.linuxAssertion.start(reason))
      const macosHeld = this.runAssertion('start macOS system sleep assertion', () =>
        this.macosAssertion.start(reason)
      )
      const windowsHeld = this.runAssertion('start Windows power sleep assertion', () =>
        this.windowsAssertion.start(reason)
      )
      if ((this.platform === 'darwin' && macosHeld) || (this.platform === 'win32' && windowsHeld)) {
        this.blocker.stop('native-assertion-active', this.blockerLogContext(runningStatusCount))
        held = true
      } else {
        held = this.blocker.start(reason, this.blockerLogContext(runningStatusCount))
      }
    } else {
      this.blocker.stop(
        paused ? `paused-${paused}` : reason,
        this.blockerLogContext(runningStatusCount)
      )
      this.runAssertion('stop Windows power sleep assertion', () =>
        this.windowsAssertion.stop(reason)
      )
      this.runAssertion('stop macOS system sleep assertion', () => this.macosAssertion.stop(reason))
      this.runAssertion('stop Linux lid sleep assertion', () => this.linuxAssertion.stop(reason))
    }
    this.publishStatus(this.buildStatus(held, paused))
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

  private publishStatus(status: ComputerAwakeStatus): void {
    // buildStatus fixes the key order, so equal statuses serialize equally.
    if (JSON.stringify(this.lastPublishedStatus) === JSON.stringify(status)) {
      return
    }
    this.lastPublishedStatus = status
    for (const listener of this.statusListeners) {
      listener(status)
    }
  }

  private blockerLogContext(runningStatusCount: number): BlockerLogContext {
    return { mode: this.mode, runningStatusCount }
  }

  private getEligibleRunningStatusCount(): number {
    return this.statusLease.countEligible() + this.wslHostStatusLease.countEligible()
  }

  private runAssertion(action: string, run: () => boolean | void): boolean {
    try {
      return run() !== false
    } catch (err) {
      this.logger.warn(`[agent-awake] failed to ${action}`, { mode: this.mode, error: err })
      return false
    }
  }
}
