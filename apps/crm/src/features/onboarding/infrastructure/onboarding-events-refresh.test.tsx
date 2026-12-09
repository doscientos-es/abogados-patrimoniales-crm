import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

import {
  useAbrirExpedienteDesdeOnboarding,
  useActualizarSiguienteAccion,
  useCrearOnboarding,
  useEventosOnboarding,
  useRegistrarComunicacionOnboarding,
} from './supabase-onboardings'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('@/shared/infrastructure/supabase', () => ({
  getSupabaseBrowserClient: () => mocks,
}))

const firm = 'firma'
const otherFirm = 'otra-firma'
const staleCase = { id: 'caso-anterior' }
const actionInput = { id: 'onb', version: 1, siguienteAccion: 'Llamar' }

function renderOnboarding() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['onboarding-events', otherFirm], [])
  client.setQueryData(['expedientes', firm], [staleCase])
  client.setQueryData(['tareas', firm], ['tarea anterior'])
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const hook = renderHook(
    () => ({
      events: useEventosOnboarding(firm),
      create: useCrearOnboarding(firm),
      edit: useActualizarSiguienteAccion(firm),
      communication: useRegistrarComunicacionOnboarding(firm),
      open: useAbrirExpedienteDesdeOnboarding(firm),
    }),
    { wrapper },
  )
  return { ...hook, client }
}

const persistedEvent = (type: string) => ({
  id: type,
  onboarding_id: 'onb',
  event_type: type,
  payload: {},
  actor_id: 'authorized-member',
  created_at: '2026-12-09T12:00:00Z',
})

it('recarga la trazabilidad activa tras crear, editar, comunicar y abrir expediente, sin Realtime', async () => {
  const writtenEvents: ReturnType<typeof persistedEvent>[] = []
  const query = vi.fn(async () => ({ data: [...writtenEvents], error: null }))
  const eventTypesByRpc: Record<string, string> = {
    crm_create_onboarding: 'created',
    crm_update_onboarding_action: 'updated',
    crm_log_onboarding_communication: 'phone_call',
    crm_open_onboarding_case: 'case_opened',
  }
  mocks.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ order: query }) }) }))
  mocks.rpc.mockImplementation(async (rpc: string) => {
    const type = eventTypesByRpc[rpc]
    if (!type) throw new Error('RPC inesperada')
    writtenEvents.unshift(persistedEvent(type))
    return { data: { id: 'onb', opportunity_id: 'lead' }, error: null }
  })
  const { result, client } = renderOnboarding()
  await waitFor(() => expect(result.current.events.data).toEqual([]))

  const steps = [
    {
      event: 'created',
      run: () =>
        result.current.create.mutateAsync({
          contactoId: 'contacto',
          oportunidadId: 'lead',
          asunto: 'Asunto de prueba',
          presupuestoReferencia: 'P-001',
          importePresupuesto: 100,
          responsableId: null,
          proformaEnviada: null,
          siguienteAccion: 'Llamar',
        }),
    },
    { event: 'updated', run: () => result.current.edit.mutateAsync(actionInput) },
    {
      event: 'phone_call',
      run: () =>
        result.current.communication.mutateAsync({
          onboardingId: 'onb',
          tipo: 'phone_call',
          resumen: 'Llamada de prueba',
        }),
    },
    {
      event: 'case_opened',
      run: () =>
        result.current.open.mutateAsync({
          onboardingId: 'onb',
          versionEsperada: 2,
          titulo: 'Expediente de prueba',
          area: 'Civil',
          tipoAsunto: 'Herencia',
          naturaleza: 'judicial',
          prioridad: 'medium',
          responsableId: 'authorized-member',
          siguienteAccion: 'Revisar',
          dondeEstamos: 'Inicio',
        }),
    },
  ]
  for (const step of steps) {
    await act(async () => void (await step.run()))
    await waitFor(() => expect(result.current.events.data?.[0]?.tipo).toBe(step.event))
  }
  expect(query).toHaveBeenCalledTimes(5)
  expect(client.getQueryState(['onboarding-events', otherFirm])?.isInvalidated).toBe(false)
  expect(client.getQueryState(['expedientes', firm])?.isInvalidated).toBe(true)
  expect(client.getQueryState(['tareas', firm])?.isInvalidated).toBe(true)
})

it('no refresca la trazabilidad si la escritura falla', async () => {
  const query = vi.fn(async () => ({ data: [], error: null }))
  mocks.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ order: query }) }) }))
  mocks.rpc.mockResolvedValue({ data: null, error: { code: '40001' } })
  const { result } = renderOnboarding()
  await waitFor(() => expect(result.current.events.data).toEqual([]))
  await act(async () => {
    await expect(result.current.edit.mutateAsync(actionInput)).rejects.toThrow(/Recarga/)
  })
  expect(query).toHaveBeenCalledOnce()
  expect(result.current.events.data).toEqual([])
})
