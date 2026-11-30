import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat, uiNumberFormat } from '@/i18n/ui-intl-formatters'
import type {
  ComputerAwakeMode,
  ComputerAwakeTimer
} from '../../../../../../shared/app-lifecycle/computer-awake-mode'
import { searchKeywords } from '../../search/settings-search-keywords'

// Intl formatter caches key on option identity, so these must be module constants.
const TIMER_END_FORMAT: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
const PERCENT_FORMAT: Intl.NumberFormatOptions = { style: 'percent' }

export const AGENT_AWAKE_SEARCH_ENTRY_ID = 'agent-awake'
const AGENT_AWAKE_TITLE_KEY = 'auto.components.settings.agent-awake-copy.modeTitle'
const AGENT_AWAKE_DESCRIPTION_WINDOWS_KEY =
  'auto.components.settings.agent-awake-copy.modeDescriptionWindows'
const AGENT_AWAKE_DESCRIPTION_MAC_KEY =
  'auto.components.settings.agent-awake-copy.modeDescriptionMac'
const AGENT_AWAKE_DESCRIPTION_DEFAULT_KEY =
  'auto.components.settings.agent-awake-copy.modeDescriptionDefault'

export function getAgentAwakeTitle(t: Translate = translate): string {
  return t(AGENT_AWAKE_TITLE_KEY, 'Keep computer awake')
}

export function getAgentAwakeModeLabel(mode: ComputerAwakeMode, t: Translate = translate): string {
  if (mode === 'on') {
    return t('auto.components.settings.AgentAwakeSetting.on', 'On')
  }
  if (mode === 'auto') {
    return t('auto.components.settings.AgentAwakeSetting.auto', 'Agent')
  }
  return t('auto.components.settings.AgentAwakeSetting.off', 'Off')
}

export function getAgentAwakeTimerLabel(
  timer: ComputerAwakeTimer,
  t: Translate = translate
): string {
  return t('auto.components.settings.agent-awake-copy.timerUntil', 'Until {{time}}', {
    time: uiDateTimeFormat(TIMER_END_FORMAT).format(timer.until)
  })
}

export function formatAgentAwakeBatteryPercent(percent: number): string {
  return uiNumberFormat(PERCENT_FORMAT).format(percent / 100)
}

export function getAgentAwakeDescription(
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  t: Translate = translate,
  lidCloseSleeps = true
): string {
  if (userAgent.includes('Windows')) {
    return t(
      AGENT_AWAKE_DESCRIPTION_WINDOWS_KEY,
      'Agent mode prevents sleep while agents work. Power settings control what happens when you close the lid.'
    )
  }
  // macOS caffeinate can't hold a closed lid awake; Linux blocks logind's lid switch only on request.
  if (userAgent.includes('Mac')) {
    return t(
      AGENT_AWAKE_DESCRIPTION_MAC_KEY,
      'Agent mode prevents idle sleep while agents work. Keep the lid open.'
    )
  }

  if (lidCloseSleeps) {
    return t(
      'auto.components.settings.agent-awake-copy.modeDescriptionLidSleeps',
      'Agent mode prevents sleep while agents work. Closing the lid still puts this device to sleep, unless logind is set to honor sleep locks (LidSwitchIgnoreInhibited=no).'
    )
  }
  return t(
    AGENT_AWAKE_DESCRIPTION_DEFAULT_KEY,
    'Agent mode prevents sleep while agents work, even with the lid closed if power settings allow.'
  )
}

export function getAgentAwakeSearchKeywords(
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  t?: Translate
): string[] {
  const keywords = searchKeywords(
    [
      ['auto.components.settings.agents.search.66b6b82eb4', 'awake'],
      ['auto.components.settings.agents.search.dbc8aca6b0', 'sleep'],
      ['auto.components.settings.agents.search.845ad9128a', 'power'],
      ['auto.components.settings.agents.search.96ba2373b6', 'agent'],
      ['auto.components.settings.agents.search.48f84d10f1', 'running'],
      ['auto.components.settings.agents.search.affbf130f6', 'working'],
      ['auto.components.settings.agents.search.0d1c334987', 'lid'],
      ['auto.components.settings.agents.search.ff8de8a2ad', 'display']
    ],
    t
  )

  return userAgent.includes('Linux')
    ? [
        ...keywords,
        ...searchKeywords([['auto.components.settings.agents.search.f622b8eb2a', 'linux']], t)
      ]
    : keywords
}

export function getAgentAwakeSearchEntry() {
  return {
    title: getAgentAwakeTitle(),
    id: AGENT_AWAKE_SEARCH_ENTRY_ID,
    description: getAgentAwakeDescription(),
    keywords: getAgentAwakeSearchKeywords()
  }
}
