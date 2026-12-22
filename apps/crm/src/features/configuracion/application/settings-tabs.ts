import type { MemberRole } from '@/shared/infrastructure/supabase'

export const SETTINGS_TABS = [
  'firm',
  'profile',
  'team',
  'catalogs',
  'services',
  'blocks',
  'quoteTemplates',
  'clientManual',
  'drive',
  'changelog',
] as const

export type SettingsTab = (typeof SETTINGS_TABS)[number]

export function isSettingsTab(tab: unknown): tab is SettingsTab {
  return typeof tab === 'string' && (SETTINGS_TABS as readonly string[]).includes(tab)
}

/** Catálogos que los abogados pueden editar; el resto de ajustes del despacho es de administración. */
const LAWYER_TABS: readonly SettingsTab[] = ['catalogs', 'services', 'blocks', 'quoteTemplates']

/** Secciones de Configuración que tiene sentido enseñar según el rol. */
export function visibleSettingsTabs(
  role: MemberRole | undefined,
  gmailEnabled: boolean,
): readonly SettingsTab[] {
  if (role === 'owner' || role === 'admin') return SETTINGS_TABS
  return SETTINGS_TABS.filter(
    (tab) =>
      tab === 'profile' ||
      tab === 'changelog' ||
      // Sin permisos de administración, en Conexiones solo queda el Gmail personal.
      (tab === 'drive' && gmailEnabled) ||
      (role === 'lawyer' && LAWYER_TABS.includes(tab)),
  )
}
