import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { readComputerAwakeSelection } from '../../shared/app-lifecycle/computer-awake-mode'
import {
  COMPUTER_AWAKE_POWER_SETTING_KEYS,
  readComputerAwakePowerPolicy
} from '../../shared/app-lifecycle/computer-awake-power-policy'
import type { AgentAwakeService } from './agent-awake-service'

const COMPUTER_AWAKE_MODE_KEYS = [
  'computerAwakeMode',
  'keepComputerAwakeWhileAgentsRun',
  'computerAwakeTimer'
] as const

// Lives here, not in the settings handler: upstream's settings files sit at the max-lines limit.
export function applyComputerAwakeSettingsUpdate(
  service: AgentAwakeService | undefined,
  changed: Partial<GlobalSettings>,
  settings: GlobalSettings
): void {
  if (!service) {
    return
  }
  const modeChanged = COMPUTER_AWAKE_MODE_KEYS.some((key) => key in changed)
  if ('keepScreenOn' in changed || modeChanged) {
    service.applySettings({
      ...('keepScreenOn' in changed ? { keepScreenOn: changed.keepScreenOn === true } : {}),
      ...(modeChanged ? readComputerAwakeSelection(settings) : {})
    })
  }
  if (COMPUTER_AWAKE_POWER_SETTING_KEYS.some((key) => key in changed)) {
    service.setPowerPolicy(readComputerAwakePowerPolicy(settings))
  }
}
