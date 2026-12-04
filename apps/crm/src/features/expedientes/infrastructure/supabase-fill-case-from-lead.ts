import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { getSupabaseBrowserClient, type Json } from '@/shared/infrastructure/supabase'

function parseChanges(value: Json) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (value['area'] !== null && typeof value['area'] !== 'string') ||
    typeof value['line_count'] !== 'number' ||
    !Number.isSafeInteger(value['line_count']) ||
    value['line_count'] < 0
  ) {
    return null
  }
  return { area: value['area'], lineCount: value['line_count'], token: value['token'] }
}

function previewKey(firmId: string, caseId: string) {
  return ['expedientes', firmId, caseId, 'completar-desde-lead']
}

export function useVistaCompletarDesdeLead(firmId: string, caseId: string, enabled: boolean) {
  return useQuery({
    queryKey: previewKey(firmId, caseId),
    enabled,
    retry: false,
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) return null
      const { data, error } = await client.rpc('crm_fill_case_from_accepted_lead', {
        target_case_id: caseId,
      })
      // A rollout must not block opening a case before its migration lands.
      if (error?.code === 'PGRST202') return null
      if (error) throw error
      const changes = parseChanges(data)
      return typeof changes?.token === 'string' ? { ...changes, token: changes.token } : null
    },
  })
}

export function useCompletarDesdeLead(firmId: string, caseId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (confirmedPlan: string) => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay una sesión activa.')
      const { data, error } = await client.rpc('crm_fill_case_from_accepted_lead', {
        target_case_id: caseId,
        confirmed_plan: confirmedPlan,
      })
      if (error?.code === '40001') {
        throw new Error('El expediente o el lead cambiaron. Revisa los datos antes de continuar.')
      }
      if (error) throw new Error('No se pudo completar el expediente desde el lead.')
      return parseChanges(data)
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expedientes', firmId], exact: true }),
        queryClient.invalidateQueries({ queryKey: ['expedientes', firmId, caseId] }),
      ])
    },
  })
}
