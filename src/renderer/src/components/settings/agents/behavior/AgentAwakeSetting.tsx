import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { Label } from '../../../ui/label'
import {
  getAgentAwakeDescription,
  getAgentAwakeModeLabel,
  getAgentAwakeSearchKeywords,
  getAgentAwakeTimerLabel,
  getAgentAwakeTitle,
  AGENT_AWAKE_SEARCH_ENTRY_ID
} from './agent-awake-copy'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { SettingsSegmentedControl } from '../../form-controls/SettingsFormControls'
import {
  computerAwakeSettingsForMode,
  readComputerAwakeSelection,
  type ComputerAwakeMode
} from '../../../../../../shared/app-lifecycle/computer-awake-mode'
import { useTranslate } from '../../../../i18n/use-translate'
import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../../../../../shared/orca-profiles/orca-cloud-team-policy'
import { readComputerAwakePowerPolicy } from '../../../../../../shared/app-lifecycle/computer-awake-power-policy'
import { AgentAwakeBatterySettings } from './AgentAwakeBatterySettings'

type AgentAwakeSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

export function AgentAwakeSetting({
  settings,
  updateSettings
}: AgentAwakeSettingProps): React.JSX.Element {
  const t = useTranslate()
  const blocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.keepAwake)
  const title = getAgentAwakeTitle(t)
  const description = blocked
    ? t('settings.keepAwake.teamDisabled', 'Keep computer awake is turned off by your team.')
    : getAgentAwakeDescription(undefined, t, readComputerAwakePowerPolicy(settings).lidCloseSleeps)
  const selection = readComputerAwakeSelection(settings)
  // A team block shows Off and no running timer, like the status bar hides the item.
  const mode = blocked ? 'off' : selection.mode
  const timer = blocked ? null : selection.timer
  const setMode = (nextMode: ComputerAwakeMode): void => {
    if (blocked) {
      return
    }
    updateSettings(computerAwakeSettingsForMode(nextMode))
  }

  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={getAgentAwakeSearchKeywords(undefined, t)}
      id={AGENT_AWAKE_SEARCH_ENTRY_ID}
    >
      <div data-settings-row="" className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
        <div className="min-w-0 grow basis-48 space-y-0.5">
          <Label>{title}</Label>
          <p className="text-xs text-muted-foreground">{description}</p>
          {timer ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'auto.components.settings.AgentAwakeSetting.timerActive',
                '{{until}}, then {{mode}}',
                {
                  until: getAgentAwakeTimerLabel(timer, t),
                  mode: getAgentAwakeModeLabel(timer.resumeMode, t)
                }
              )}
            </p>
          ) : null}
        </div>
        <SettingsSegmentedControl
          value={mode}
          onChange={setMode}
          ariaLabel={title}
          size="sm"
          wrap
          options={[
            {
              value: 'on',
              label: getAgentAwakeModeLabel('on', t),
              disabled: blocked
            },
            {
              value: 'auto',
              label: getAgentAwakeModeLabel('auto', t),
              disabled: blocked
            },
            {
              value: 'off',
              label: getAgentAwakeModeLabel('off', t),
              disabled: blocked
            }
          ]}
        />
      </div>
      {mode !== 'off' ? (
        <AgentAwakeBatterySettings settings={settings} updateSettings={updateSettings} />
      ) : null}
    </SearchableSetting>
  )
}
