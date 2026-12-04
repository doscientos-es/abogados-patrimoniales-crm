import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type {
  GuardarInstanciaInput,
  InstanciaJudicial,
} from '@/features/expedientes/application/judicial-instances'
import {
  getSupabaseBrowserClient,
  type JudicialInstanceRow,
} from '@/shared/infrastructure/supabase'

const instanceFromRow = (row: JudicialInstanceRow): InstanciaJudicial => ({
  id: row.id,
  expedienteId: row.case_id,
  juzgadoId: row.court_id,
  fase: row.phase,
  referenciaProcedimiento: row.procedure_reference,
  nig: row.nig,
  vigente: row.is_current,
  creadaEn: row.created_at,
})

const queryKey = (firmId: string | undefined, caseId: string) => [
  'expedientes',
  firmId,
  caseId,
  'instancias',
]

/** Instancias activas del expediente (las dadas de baja se conservan en base de datos). */
export function useInstanciasJudiciales(
  firmId: string | undefined,
  caseId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKey(firmId, caseId),
    enabled: Boolean(firmId && caseId) && enabled,
    queryFn: async (): Promise<InstanciaJudicial[]> => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) return []
      const { data, error } = await client
        .from('crm_case_judicial_instances')
        .select('*')
        .eq('firm_id', firmId)
        .eq('case_id', caseId)
        .is('removed_at', null)
      if (error) throw error
      return data.map(instanceFromRow)
    },
  })
}

function useInstanceMutation<TInput extends { expedienteId: string }>(
  firmId: string | undefined,
  run: (
    client: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>,
    input: TInput,
  ) => Promise<void>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: TInput) => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) throw new Error('No hay un despacho activo.')
      await run(client, input)
    },
    onSettled: (_data, _error, input) =>
      queryClient.invalidateQueries({ queryKey: queryKey(firmId, input.expedienteId) }),
  })
}

export function useGuardarInstanciaJudicial(firmId: string | undefined) {
  return useInstanceMutation(firmId, async (client, input: GuardarInstanciaInput) => {
    const { error } = await client.rpc('crm_save_judicial_instance', {
      target_case_id: input.expedienteId,
      target_instance_id: input.instanciaId,
      new_court_id: input.juzgadoId,
      new_phase: input.fase,
      new_procedure_reference: input.referenciaProcedimiento,
      new_nig: input.nig,
      make_current: input.hacerVigente,
    })
    if (error) throw error
  })
}

export function useQuitarInstanciaJudicial(firmId: string | undefined) {
  return useInstanceMutation(
    firmId,
    async (
      client,
      input: { expedienteId: string; instanciaId: string; reemplazoId: string | null },
    ) => {
      const { error } = await client.rpc('crm_remove_judicial_instance', {
        target_instance_id: input.instanciaId,
        replacement_instance_id: input.reemplazoId,
      })
      if (error) throw error
    },
  )
}

export function useMarcarInstanciaActual(firmId: string | undefined) {
  return useInstanceMutation(
    firmId,
    async (client, input: { expedienteId: string; instanciaId: string }) => {
      const { error } = await client.rpc('crm_set_current_judicial_instance', {
        target_case_id: input.expedienteId,
        target_instance_id: input.instanciaId,
      })
      if (error) throw error
    },
  )
}
