import type { AgentAwakeLogger, PowerSaveBlocker } from './agent-awake-service-options'
import { windowsFallbackBlockerType } from './windows-power-request'

/** What a failed start or stop logs next to the error, so a warning names the awake decision behind it. */
export type BlockerLogContext = { mode: string; runningStatusCount: number }

/** One Electron powerSaveBlocker id at most, re-checked against Electron after every start and stop. */
export class PowerSaveBlockerHandle {
  private blockerId: number | null = null

  constructor(
    private readonly blocker: PowerSaveBlocker,
    private readonly logger: AgentAwakeLogger,
    private readonly platform: NodeJS.Platform
  ) {}

  /** Whether a blocker is running once started and re-checked. */
  start(reason: string, context: BlockerLogContext): boolean {
    if (this.blockerId !== null) {
      if (this.reconcile('start-reconcile')) {
        return true
      }
    }
    try {
      // Fallback when no native hold took; Windows chooses per sleep model, macOS/Linux keep display sleep (#63214, #68750).
      const blockerType =
        this.platform === 'win32' ? windowsFallbackBlockerType() : 'prevent-display-sleep'
      const id = this.blocker.start(blockerType)
      this.blockerId = id
      return this.reconcile('post-start')
    } catch (err) {
      this.logger.warn('[agent-awake] failed to start blocker', {
        reason,
        ...context,
        error: err
      })
      return false
    }
  }

  stop(reason: string, context: BlockerLogContext): void {
    if (this.blockerId === null) {
      return
    }
    const id = this.blockerId
    try {
      this.blocker.stop(id)
    } catch (err) {
      this.logger.warn('[agent-awake] failed to stop blocker', {
        reason,
        ...context,
        blockerId: id,
        error: err
      })
    }
    this.reconcile('post-stop')
  }

  private reconcile(reason: string): boolean {
    if (this.blockerId === null) {
      return false
    }
    const id = this.blockerId
    try {
      const isStarted = this.blocker.isStarted(id)
      if (!isStarted) {
        this.blockerId = null
      }
      return isStarted
    } catch (err) {
      this.logger.warn('[agent-awake] failed to reconcile blocker', {
        reason,
        blockerId: id,
        error: err
      })
      return true
    }
  }
}
