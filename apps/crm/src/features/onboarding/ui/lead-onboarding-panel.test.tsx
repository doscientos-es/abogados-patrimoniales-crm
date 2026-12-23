import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LeadOnboardingPanel } from './lead-onboarding-panel'

type MockLinkProps = {
  children: ReactNode
  className?: string
  to?: string
  params?: unknown
  search?: unknown
}

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to = '/', ...props }: MockLinkProps) => (
    <a {...props} href={to}>
      {children}
    </a>
  ),
}))

const {
  mockUseOnboardingDelLead,
  mockUseManualVigente,
  mockUseEventosOnboarding,
  mockMutate,
  mockUseEnviarManualCliente,
} = vi.hoisted(() => {
  const mockMutate = vi.fn()
  return {
    mockUseOnboardingDelLead: vi.fn(),
    mockUseManualVigente: vi.fn(),
    mockUseEventosOnboarding: vi.fn(),
    mockMutate,
    mockUseEnviarManualCliente: vi.fn(() => ({ mutate: mockMutate, isPending: false })),
  }
})

vi.mock('@/features/onboarding', () => ({
  useOnboardingDelLead: mockUseOnboardingDelLead,
  useManualVigente: mockUseManualVigente,
  useEventosOnboarding: mockUseEventosOnboarding,
  useEnviarManualCliente: mockUseEnviarManualCliente,
}))

vi.mock('./onboarding-page', () => ({
  OnboardingPage: ({ leadActions }: { leadActions: { manual: ReactNode } }) => leadActions.manual,
}))

afterEach(cleanup)

const baseOnboarding = {
  id: 'onb-1',
  referencia: 'ONB-001',
  contactoId: 'contact-1',
  oportunidadId: 'lead-1',
  expedienteId: null,
  asunto: 'Asunto',
  fase: 'payment',
  cambioFase: '2026-12-01',
  presupuestoReferencia: 'PR-1',
  importePresupuesto: 100,
  proformaEnviada: '2026-12-01',
  pagoConfirmado: '2026-12-02',
  inicioProgramado: null,
  inicioRealizado: null,
  responsableId: 'user-1',
  receptorTraspasoId: null,
  recibiFirmadoEn: '2026-12-03T10:00:00Z',
  siguienteAccion: '',
  modalidad: 'pending',
  version: 3,
} as const

function renderPanel(props: { onboarding?: Record<string, unknown>; manual?: unknown } = {}) {
  mockUseOnboardingDelLead.mockReturnValue({
    data: { ...baseOnboarding, ...props.onboarding },
    isPending: false,
    isError: false,
  })
  mockUseManualVigente.mockReturnValue({
    data: props.manual ?? { pdf_path: 'firma/manual.pdf', version: 1 },
    isPending: false,
    isError: false,
  })
  mockUseEventosOnboarding.mockReturnValue({ data: [], isPending: false, isError: false })
  return render(
    <LeadOnboardingPanel
      firmId="firma"
      opportunity={{ id: 'lead-1', fase: 'won', archivadoEn: null }}
      contactEmail="cliente@test.invalid"
      contactName="Cliente de pruebas"
      proformaAction={null}
    />,
  )
}

describe('LeadOnboardingPanel · Manual del cliente', () => {
  beforeEach(() => {
    mockUseOnboardingDelLead.mockReset()
    mockUseManualVigente.mockReset()
    mockUseEventosOnboarding.mockReset()
    mockMutate.mockReset()
    mockUseEnviarManualCliente.mockReset()
    mockUseEnviarManualCliente.mockReturnValue({ mutate: mockMutate, isPending: false })
  })

  it('muestra el CTA y confirma el envío con el PDF vigente', () => {
    renderPanel()
    const cta = screen.getByRole('button', { name: /Enviar manual de cliente/i })
    expect((cta as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(cta)
    expect(screen.getByText(/Se enviará el PDF vigente del manual por email/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Enviar manual' }))
    expect(mockMutate).toHaveBeenCalledWith(
      { onboardingId: 'onb-1', onboardingVersion: 3 },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    )
  })

  it('deshabilita el CTA con su motivo si no hay PDF vigente', () => {
    renderPanel({ manual: { pdf_path: null, version: 1 } })
    const cta = screen.getByRole('button', { name: /Enviar manual de cliente/i })
    expect((cta as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/no hay un PDF del manual publicado/i)).toBeTruthy()
  })

  it('deshabilita el CTA con su motivo si aún no se firmó el RECIBÍ', () => {
    renderPanel({ onboarding: { recibiFirmadoEn: null } })
    const cta = screen.getByRole('button', { name: /Enviar manual de cliente/i })
    expect((cta as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/después de firmar el RECIBÍ/i)).toBeTruthy()
  })

  it('tras el envío, esconde el CTA en un menú de reenvío', () => {
    mockUseOnboardingDelLead.mockReturnValue({
      data: { ...baseOnboarding },
      isPending: false,
      isError: false,
    })
    mockUseManualVigente.mockReturnValue({
      data: { pdf_path: 'firma/manual.pdf', version: 1 },
      isPending: false,
      isError: false,
    })
    mockUseEventosOnboarding.mockReturnValue({
      data: [
        {
          id: 'ev-1',
          onboardingId: 'onb-1',
          tipo: 'manual_delivery_recorded',
          datos: { manual_version: 1, delivered_on: '2026-12-09', delivery_channel: 'email' },
          actorId: 'user-1',
          creadoEn: '2026-12-09T10:00:00Z',
        },
      ],
      isPending: false,
      isError: false,
    })
    render(
      <LeadOnboardingPanel
        firmId="firma"
        opportunity={{ id: 'lead-1', fase: 'won', archivadoEn: null }}
        contactEmail="cliente@test.invalid"
        contactName="Cliente de pruebas"
        proformaAction={null}
      />,
    )
    expect(screen.queryByRole('button', { name: /Enviar manual de cliente/i })).toBeNull()
    expect(screen.getByText(/Enviado el 2026-12-09 por email/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Más opciones/i }))
    expect(screen.getByText('Reenviar manual de cliente')).toBeTruthy()
  })
})
