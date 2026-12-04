import { useQuery } from '@tanstack/react-query'

import {
  matterEconomyKey,
  matterEconomySchema,
  type MatterEconomyScope,
} from '@/features/facturacion/application/matter-economy'
import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

export function useMatterEconomy(firmId: string, scope: MatterEconomyScope, id: string) {
  return useQuery({
    queryKey: [...matterEconomyKey(firmId), scope, id],
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con el despacho.')
      const result = await client.rpc('crm_matter_economy', { target_kind: scope, target_id: id })
      if (result.error) throw new Error(result.error.message)
      return result.data === null ? null : matterEconomySchema.parse(result.data)
    },
  })
}
