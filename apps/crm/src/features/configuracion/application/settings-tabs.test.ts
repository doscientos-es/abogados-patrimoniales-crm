import { describe, expect, it } from 'vitest'

import { SETTINGS_TABS, visibleSettingsTabs } from './settings-tabs'

describe('visibleSettingsTabs', () => {
  it('shows every section to owners and admins', () => {
    expect(visibleSettingsTabs('owner', false)).toEqual(SETTINGS_TABS)
    expect(visibleSettingsTabs('admin', false)).toEqual(SETTINGS_TABS)
  })

  it('keeps for lawyers the catalogs they can edit, without firm administration', () => {
    expect(visibleSettingsTabs('lawyer', false)).toEqual([
      'profile',
      'catalogs',
      'services',
      'blocks',
      'quoteTemplates',
      'changelog',
    ])
  })

  it('shows only personal sections to the rest, with connections when Gmail is enabled', () => {
    expect(visibleSettingsTabs('paralegal', false)).toEqual(['profile', 'changelog'])
    expect(visibleSettingsTabs('paralegal', true)).toEqual(['profile', 'drive', 'changelog'])
    expect(visibleSettingsTabs(undefined, false)).toEqual(['profile', 'changelog'])
  })
})
