import { Link } from '@tanstack/react-router'

import { SectionHeader } from '@/components/common'
import { lexMcpOrigin } from '@/features/conexion-chatgpt'

import type { SettingsTab } from '../application/settings-tabs'
import { FirmSettings } from './firm-settings'

export function SettingsPage({
  activeTab,
  onSelectTab,
}: {
  activeTab?: SettingsTab | undefined
  onSelectTab?: ((tab: SettingsTab) => void) | undefined
} = {}) {
  return (
    <div>
      <SectionHeader title="Configuración" />
      <FirmSettings activeTab={activeTab} onSelectTab={onSelectTab} />
      {lexMcpOrigin(import.meta.env['VITE_LEX_MCP_ORIGIN']) && (
        <Link
          to="/conexion-chatgpt"
          search={{ handle: undefined }}
          className="text-primary mt-6 inline-block text-sm underline"
        >
          Gestionar conexión con ChatGPT
        </Link>
      )}
    </div>
  )
}
