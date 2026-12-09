import { FunctionsHttpError } from '@supabase/supabase-js'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'

import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

import { useRegistrarEntregaManual } from './supabase-onboardings'

const sendResult = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('sent'),
    manualVersion: z.number().int(),
    recipient: z.string(),
  }),
  z.object({ status: z.enum(['invalid', 'unavailable']) }),
])

function todayMadrid() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date())
}

async function sendClientManualEmail(input: { onboardingId: string; onboardingVersion: number }) {
  const client = getSupabaseBrowserClient()
  if (!client) throw new Error('No hay un despacho activo.')
  const { data, error } = await client.functions.invoke('send-client-manual', {
    body: { onboardingId: input.onboardingId, onboardingVersion: input.onboardingVersion },
  })
  let raw: unknown = data
  if (error instanceof FunctionsHttpError && error.context instanceof Response) {
    try {
      raw = await error.context.json()
    } catch {
      throw new Error('No se pudo enviar el manual.')
    }
  } else if (error) {
    throw new Error('No se pudo enviar el manual.')
  }
  const parsed = sendResult.safeParse(raw)
  if (!parsed.success || parsed.data.status !== 'sent') {
    throw new Error('No se pudo enviar el manual.')
  }
  return parsed.data
}

/** Envía el PDF vigente por email y registra la entrega (canal email, fecha de hoy). */
export function useEnviarManualCliente(firmId: string | undefined) {
  const registrarEntrega = useRegistrarEntregaManual(firmId)
  return useMutation({
    mutationFn: async (input: { onboardingId: string; onboardingVersion: number }) => {
      const sent = await sendClientManualEmail(input)
      try {
        await registrarEntrega.mutateAsync({
          onboardingId: input.onboardingId,
          onboardingVersion: input.onboardingVersion,
          manualVersion: sent.manualVersion,
          fecha: todayMadrid(),
          medio: 'email',
        })
      } catch {
        throw new Error(
          'El email se envió, pero no se pudo registrar la entrega. Regístrala desde Onboarding.',
        )
      }
      return sent
    },
  })
}
