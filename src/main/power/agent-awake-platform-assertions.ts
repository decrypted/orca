import type { AwakeBlockerType } from './electron-awake-blocker'
import { LinuxLidSleepAssertion } from './linux-lid-sleep-assertion'
import { MacosSystemSleepAssertion } from './macos-system-sleep-assertion'
import { WindowsPowerRequestAssertion, windowsFallbackBlockerType } from './windows-power-request'
import type {
  AgentAwakeLogger,
  AgentAwakeServiceOptions,
  PlatformAwakeAssertion
} from './agent-awake-service-options'

export type PlatformAwakeAssertions = {
  linux: PlatformAwakeAssertion
  macos: PlatformAwakeAssertion
  windows: PlatformAwakeAssertion
}

/** The native sleep holds (injected ones win); an unexpected failure or a granted lock re-runs refresh. */
export function createPlatformAwakeAssertions(
  options: AgentAwakeServiceOptions,
  deps: {
    logger: AgentAwakeLogger
    now: () => number
    platform: NodeJS.Platform
    refresh: (reason: string) => void
    blocksLidSwitch: () => boolean
  }
): PlatformAwakeAssertions {
  const { logger, now, platform, refresh } = deps
  return {
    // Preventing Windows lid sleep requires changing the user’s global power plan.
    linux:
      options.linuxAssertion ??
      new LinuxLidSleepAssertion({
        blocksLidSwitch: deps.blocksLidSwitch,
        logger,
        now,
        onLockObeyed: refresh,
        platform,
        onUnexpectedFailure: refresh
      }),
    macos:
      options.macosAssertion ??
      new MacosSystemSleepAssertion({ logger, now, platform, onUnexpectedFailure: refresh }),
    windows:
      options.windowsAssertion ??
      new WindowsPowerRequestAssertion({ logger, platform, onUnexpectedFailure: refresh })
  }
}

/** Electron's share when no native hold is enough alone. */
export function electronFallbackBlockerType(
  platform: NodeJS.Platform,
  keepScreenOn: boolean
): AwakeBlockerType {
  if (platform === 'win32') {
    // Electron holds one type, so here staying awake outranks keepScreenOn.
    return windowsFallbackBlockerType()
  }
  // Linux gets here only to hold the display; app suspension holds nothing on desktops without that service.
  return platform === 'darwin' && !keepScreenOn ? 'prevent-app-suspension' : 'prevent-display-sleep'
}
