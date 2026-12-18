import type {
  ComputerAwakeMode,
  ComputerAwakeTimer
} from '../../shared/app-lifecycle/computer-awake-mode'
import type { PowerSaveBlocker } from './electron-awake-blocker'
import type { PowerSupplyReader } from './power-supply-reader'

export type PlatformAwakeAssertion = {
  start: (reason: string, keepScreenOn: boolean) => boolean | void
  stop: (reason: string) => void
  dispose: () => void
  isAvailable?: () => boolean
}

export type PowerMonitorEventSource = {
  on: (event: 'resume' | 'on-ac' | 'on-battery', listener: () => void) => void
  off: (event: 'resume' | 'on-ac' | 'on-battery', listener: () => void) => void
}

export type AgentAwakeLogger = Pick<Console, 'debug' | 'warn'>

export type AgentAwakeServiceOptions = {
  blocker?: PowerSaveBlocker
  linuxAssertion?: PlatformAwakeAssertion
  logger?: AgentAwakeLogger
  macosAssertion?: PlatformAwakeAssertion
  now?: () => number
  /** Persists the mode a timed On returned to, so every window and the next launch agree. */
  onTimerExpired?: (resumeMode: ComputerAwakeMode) => void
  platform?: NodeJS.Platform
  powerMonitor?: PowerMonitorEventSource | null
  powerSupplyReader?: PowerSupplyReader
  windowsAssertion?: PlatformAwakeAssertion
}

/** Committed settings the service applies together in one refresh; a timer only counts with mode. */
export type AgentAwakeSettingsUpdate = {
  mode?: ComputerAwakeMode
  timer?: ComputerAwakeTimer | null
  keepScreenOn?: boolean
}
