import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import type { OportunidadPersistida } from '@/features/crm/application/opportunity-types'

const mocks = vi.hoisted(() => ({
  complete: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  advance: vi.fn(),
  error: vi.fn(),
  findTask: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: mocks.error } }))
vi.mock('@tanstack/react-router', () => ({ Link: () => null }))
vi.mock('@/features/auth', () => ({
  useAuthSession: () => ({ status: 'signed-in', user: { id: 'user' } }),
}))
vi.mock('@/features/crm', () => ({
  useActualizarDetallesOportunidad: () => ({ mutateAsync: mocks.save }),
  useAvanzarLeadPorHito: () => ({ mutateAsync: mocks.advance }),
  useMiembrosDespacho: () => ({ data: [] }),
  useQuoteEmailTemplates: () => ({ data: [] }),
  useRegistrarProformaEnviada: () => ({}),
}))
vi.mock('@/features/onboarding', () => ({
  useOnboardingDelLead: () => ({}),
  useCrearOnboarding: () => ({ mutateAsync: mocks.create }),
}))
vi.mock('@/features/tareas', () => ({
  useCompletarTarea: () => ({ mutateAsync: mocks.complete, isPending: false }),
  useCrearTarea: () => ({ mutateAsync: mocks.create }),
  useTareaPorId: (_firmId: string, id?: string) => ({ data: mocks.findTask(id) }),
}))
vi.mock('@/shared/infrastructure/supabase', () => ({ getSupabaseBrowserClient: () => null }))
vi.mock('./proforma-card', () => ({ ProformaCard: () => null }))
vi.mock('./quote-followup-card', () => ({ QuoteFollowupCard: () => null }))
vi.mock('./quote-send-task', () => ({ CrearTareaEnvioBox: () => null }))

import { QuoteAcceptancePanel } from './quote-acceptance-panel'
import { QuoteSendPanel } from './quote-send-panel'

const sent = {
  version: 2,
  estado: 'enviado',
  referencia: 'PR-SINTÉTICO',
  lineas: [],
  envioTarea: { tareaId: 'send' },
  envio: { destinatario: 'prueba@example.test', fecha: '2026-12-01', canal: 'Email' },
}
const task = { id: 'send', estado: 'Pendiente', version: 4 }
const cliente = { nombre: 'Cliente ficticio', nif: '', domicilio: '', email: '' }
const opportunity = {
  id: 'lead',
  version: 7,
  fase: 'engagement',
  detalles: {
    presupuesto: {
      referencia: sent.referencia,
      versionEnviada: 2,
      editor: { actual: sent, anteriores: [] },
    },
    seguimientoCliente: { tarea: { tareaId: 'followup', version: 2 } },
  },
} as unknown as OportunidadPersistida

function renderPanel(panel: ReactNode) {
  return render(<QueryClientProvider client={new QueryClient()}>{panel}</QueryClientProvider>)
}

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

it('permite reintentar el cierre de un envío registrado sin cambiar el presupuesto', async () => {
  mocks.findTask.mockImplementation((id) => (id === 'send' ? task : null))
  mocks.complete.mockRejectedValueOnce(new Error('Error temporal')).mockResolvedValueOnce({})
  renderPanel(
    <QuoteSendPanel
      firmId="firm"
      opportunity={opportunity}
      cliente={cliente}
      nombrePila="Ana"
      canEdit
    />,
  )

  const retry = screen.getByRole('button', { name: 'Completar tarea de envío' })
  fireEvent.click(retry)
  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('El envío sigue registrado')),
  )
  fireEvent.click(retry)
  await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(2))
  expect(mocks.complete).toHaveBeenLastCalledWith({
    task,
    resultado: 'Presupuesto PR-SINTÉTICO v2 enviado.',
  })
  expect(mocks.save).not.toHaveBeenCalled()
  expect(mocks.advance).not.toHaveBeenCalled()
  expect(mocks.create).not.toHaveBeenCalled()
})

it('cierra solo el seguimiento de la versión aceptada al reintentar', async () => {
  const followup = { ...task, id: 'followup' }
  mocks.findTask.mockImplementation((id) => (id === 'followup' ? followup : null))
  mocks.complete.mockResolvedValue({})
  const accepted: OportunidadPersistida = {
    ...opportunity,
    fase: 'won',
    detalles: {
      ...(opportunity.detalles as object),
      aceptacion: { fecha: '2026-12-03', medio: 'Verbal', version: 2 },
    },
  }
  renderPanel(
    <QuoteAcceptancePanel
      firmId="firm"
      opportunity={accepted}
      cliente={cliente}
      canEdit
      onIrPresupuesto={() => {}}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Completar tarea de seguimiento' }))
  await waitFor(() =>
    expect(mocks.complete).toHaveBeenCalledWith({
      task: followup,
      resultado: 'Presupuesto PR-SINTÉTICO v2 aceptado.',
    }),
  )
  expect(mocks.save).not.toHaveBeenCalled()
  expect(mocks.create).not.toHaveBeenCalled()
})
