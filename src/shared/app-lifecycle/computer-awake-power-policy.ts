export const COMPUTER_AWAKE_BATTERY_FLOOR_CHOICES = [20, 30, 50, 70] as const

export const DEFAULT_COMPUTER_AWAKE_BATTERY_FLOOR_PERCENT = 50

// Resuming a few points above the floor keeps a charge hovering at it from flapping the block.
export const COMPUTER_AWAKE_BATTERY_RESUME_MARGIN_PERCENT = 5

/** When keep-awake lets go to save the battery or for a closed lid. */
export type ComputerAwakeBatterySettings = {
  /** Releases every awake block on battery power; absent reads as on. */
  computerAwakeOnlyWhilePluggedIn?: boolean
  /** With blocks allowed on battery, releases them below this charge; absent reads as 50 %. */
  computerAwakeBatteryFloorPercent?: number
  /** Linux only: off also takes logind's lid-switch inhibitor; absent reads as on. */
  computerAwakeLidCloseSleeps?: boolean
}

export const COMPUTER_AWAKE_POWER_SETTING_KEYS: readonly (keyof ComputerAwakeBatterySettings)[] = [
  'computerAwakeOnlyWhilePluggedIn',
  'computerAwakeBatteryFloorPercent',
  'computerAwakeLidCloseSleeps'
]

export type ComputerAwakePowerPolicy = {
  onlyWhilePluggedIn: boolean
  batteryFloorPercent: number
  lidCloseSleeps: boolean
}

/** Why a wanted awake block is released: on battery at all, or on battery below the floor. */
export type ComputerAwakePause = 'battery' | 'low-battery'

export type PowerSupplyState = {
  onBattery: boolean
  batteryPercent: number | null
}

export function readComputerAwakePowerPolicy(
  settings: Partial<ComputerAwakeBatterySettings> | null | undefined
): ComputerAwakePowerPolicy {
  const floor = settings?.computerAwakeBatteryFloorPercent
  return {
    onlyWhilePluggedIn: settings?.computerAwakeOnlyWhilePluggedIn !== false,
    batteryFloorPercent:
      typeof floor === 'number' && Number.isFinite(floor) && floor > 0 && floor < 100
        ? Math.round(floor)
        : DEFAULT_COMPUTER_AWAKE_BATTERY_FLOOR_PERCENT,
    lidCloseSleeps: settings?.computerAwakeLidCloseSleeps !== false
  }
}

/** A null supply means no battery was found, which never pauses (desktops behave as before). */
export function resolveComputerAwakePause(
  policy: ComputerAwakePowerPolicy,
  supply: PowerSupplyState | null,
  previous: ComputerAwakePause | null
): ComputerAwakePause | null {
  if (!supply?.onBattery) {
    return null
  }
  if (policy.onlyWhilePluggedIn) {
    return 'battery'
  }
  if (supply.batteryPercent === null) {
    return null
  }
  const resumeAt =
    previous === 'low-battery'
      ? policy.batteryFloorPercent + COMPUTER_AWAKE_BATTERY_RESUME_MARGIN_PERCENT
      : policy.batteryFloorPercent
  return supply.batteryPercent < resumeAt ? 'low-battery' : null
}
