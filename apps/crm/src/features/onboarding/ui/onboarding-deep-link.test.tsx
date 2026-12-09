import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type * as OnboardingApplication from '@/features/onboarding/application'

import { OnboardingPage } from './onboarding-page'

const mocks = vi.hoisted(() => ({
  onboardings: [] as unknown[],
  leads: [] as unknown[],
  tasks: [] as unknown[],
  openCase: vi.fn().mockResolvedValue({ id: 'case-new' }),
  transition: vi.fn(),
  handoff: vi.fn().mockResolvedValue(undefined),
  manual: null as unknown,
  recordManual: vi.fn().mockResolvedValue(undefined),
  empty: () => ({ data: [], isLoading: false, isError: false }),
  mutation: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    ...props
  }: {
    children: ReactNode
    to: string
    search?: { abrir?: string }
  }) => (
    <a {...props} href={search?.abrir ? `${to}?abrir=${search.abrir}` : to}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}))
vi.mock('@/features/auth', () => ({
  useAuthSession: () => ({ status: 'signed-in', user: { id: 'user-1' } }),
  useActiveMembership: () => ({ data: { firmId: 'firm-1', role: 'owner' }, isPending: false }),
}))
vi.mock('@/features/contactos', () => ({ useContactos: mocks.empty }))
vi.mock('@/features/crm', () => ({
  useActualizarDetallesOportunidad: mocks.mutation,
  useMiembrosDespacho: () => ({
    ...mocks.empty(),
    data: [{ id: 'user-1', nombre: 'Receptor', rol: 'lawyer' }],
  }),
  useOportunidades: mocks.empty,
  useOportunidadesCompletas: () => ({ ...mocks.empty(), data: mocks.leads }),
  useRefrescoTablerosEnVivo: vi.fn(),
}))
vi.mock('@/features/facturacion/ui/matter-economy-panel', () => ({
  MatterEconomyPanel: () => null,
}))
vi.mock('@/features/expedientes', () => ({ useExpedientesPersistentes: mocks.empty }))
vi.mock('@/features/tareas', () => ({
  useCrearTarea: mocks.mutation,
  useTareasPersistentes: () => ({ ...mocks.empty(), data: mocks.tasks }),
}))
vi.mock('@/features/onboarding/ui/payment-evidence', () => ({
  PaymentEvidenceList: () => null,
  PaymentEvidencePicker: () => null,
  uploadPaymentEvidence: vi.fn(),
}))
vi.mock('@/features/onboarding/application', async (importOriginal) => ({
  ...(await importOriginal<typeof OnboardingApplication>()),
  useOnboardings: () => ({ ...mocks.empty(), data: mocks.onboardings }),
  useEventosOnboarding: mocks.empty,
  useAbrirExpedienteDesdeOnboarding: () => ({ isPending: false, mutateAsync: mocks.openCase }),
  useActualizarSiguienteAccion: mocks.mutation,
  useCrearOnboarding: mocks.mutation,
  useManualVigente: () => ({ ...mocks.empty(), data: mocks.manual, isPending: false }),
  useRegistrarEntregaManual: () => ({ isPending: false, mutateAsync: mocks.recordManual }),
  useTraspasoOnboarding: () => ({ isPending: false, mutateAsync: mocks.handoff }),
  useRegistrarComunicacionOnboarding: mocks.mutation,
  useTransicionarOnboarding: () => ({ isPending: false, mutateAsync: mocks.transition }),
}))

const item = {
  id: 'onboarding-1',
  referencia: 'ONB-1',
  contactoId: 'contacto-1',
  oportunidadId: 'lead-1',
  expedienteId: 'case-1',
  asunto: 'Asunto seleccionado',
  fase: 'completed',
  cambioFase: '2020-01-01',
  presupuestoReferencia: null,
  importePresupuesto: null,
  proformaEnviada: null,
  pagoConfirmado: '2020-01-01',
  inicioProgramado: null,
  inicioRealizado: null,
  responsableId: null,
  siguienteAccion: '',
  modalidad: 'pending',
  version: 1,
}

afterEach(() => {
  mocks.manual = null
  cleanup()
  mocks.onboardings = []
  mocks.leads = []
  mocks.tasks = []
  mocks.openCase.mockClear()
  mocks.transition.mockReset()
})

describe('enlace directo a onboarding', () => {
  it('muestra el onboarding indicado, incluso si está completado y los filtros lo ocultaban', () => {
    mocks.onboardings = [item, { ...item, id: 'onboarding-2', referencia: 'ONB-2' }]
    const page = render(<OnboardingPage />)
    fireEvent.click(screen.getByLabelText('Mostrar completados'))
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }))
    page.rerender(<OnboardingPage abrir="onboarding-1" />)
    expect(screen.getByText('ONB-1')).toBeTruthy()
    expect(screen.queryByText('ONB-2')).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Ver todos los onboardings' }).getAttribute('href'),
    ).toBe('/onboarding')
  })

  it('muestra tareas del onboarding abierto sin mezclarlas con las del Lead', () => {
    mocks.onboardings = [item]
    const task = { id: 'one', tipo: 'Tarea', estado: 'Pendiente', titulo: 'Verificar justificante' }
    mocks.tasks = [
      { ...task, onboardingId: 'onboarding-1' },
      { ...task, id: 'two', onboardingId: 'onboarding-2', titulo: 'Otro onboarding' },
      { ...task, id: 'three', oportunidadId: 'lead-1', titulo: 'Solo en el Lead' },
    ]
    render(<OnboardingPage abrir="onboarding-1" />)
    expect(screen.getByRole('button', { name: 'Nueva tarea' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Verificar justificante/ })).toBeTruthy()
    expect(screen.queryByText('Otro onboarding')).toBeNull()
    expect(screen.queryByText('Solo en el Lead')).toBeNull()
  })

  it('muestra los cinco hitos en el tablero y conserva el acceso al histórico', () => {
    const sinPago = { ...item, expedienteId: null, fase: 'proforma', pagoConfirmado: null }
    mocks.manual = { version: 3 }
    mocks.onboardings = [
      { ...sinPago, referencia: 'ONB-PROFORMA' },
      { ...sinPago, id: '2', referencia: 'ONB-PAGO', proformaEnviada: '2026-11-24' },
      { ...item, id: '3', referencia: 'ONB-TRASPASO', expedienteId: null, fase: 'payment' },
      {
        ...item,
        id: '4',
        referencia: 'ONB-MANUAL',
        expedienteId: null,
        fase: 'payment',
        recibiFirmadoEn: '2026-11-24',
      },
      { ...item, id: '5', referencia: 'ONB-EXCEPCION', pagoConfirmado: null },
      { ...item, id: '6', referencia: 'ONB-COMPLETO' },
    ]
    render(<OnboardingPage />)
    const board = within(screen.getByRole('region', { name: 'Kanban de Onboarding' }))
    const proforma = within(board.getByRole('region', { name: 'Proforma' }))
    expect(
      proforma.getByRole('link', { name: 'Abrir onboarding ONB-PROFORMA' }).getAttribute('href'),
    ).toBe('/onboarding?abrir=onboarding-1')
    expect(proforma.getByRole('listitem', { current: 'step' }).textContent).toContain('Proforma')
    expect(
      within(board.getByRole('region', { name: 'Pago' })).getByText('Confirmar el pago'),
    ).toBeTruthy()
    expect(
      within(board.getByRole('region', { name: 'Traspaso' })).getByText('Preparar el traspaso'),
    ).toBeTruthy()
    expect(
      within(board.getByRole('region', { name: 'Bienvenida' })).getByText(
        'Entregar el manual del cliente',
      ),
    ).toBeTruthy()
    expect(
      within(board.getByRole('region', { name: 'Expediente' })).getByText('Abierto sin provisión'),
    ).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Abrir onboarding ONB-COMPLETO' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Completados/ }))
    expect(screen.getByRole('link', { name: 'Abrir onboarding ONB-COMPLETO' })).toBeTruthy()
  })

  it('avisa cuando el onboarding solicitado no existe', () => {
    render(<OnboardingPage abrir="desconocido" />)
    expect(screen.getByRole('status').textContent).toContain('No se ha encontrado')
  })

  it('transfiere la materia del lead al abrir el expediente', async () => {
    mocks.onboardings = [
      {
        ...item,
        expedienteId: null,
        fase: 'payment',
        receptorTraspasoId: 'user-1',
        recibiFirmadoEn: '2026-11-25T18:00:00Z',
      },
    ]
    mocks.leads = [
      {
        id: 'lead-1',
        area: 'SUCESIONES Y HERENCIAS',
        detalles: { naturalezaAsunto: { valor: 'extrajudicial' } },
      },
    ]
    render(<OnboardingPage abrir="onboarding-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Abrir expediente' }))
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Abrir expediente' }),
    )
    await waitFor(() =>
      expect(mocks.openCase).toHaveBeenCalledWith(
        expect.objectContaining({ area: 'SUCESIONES Y HERENCIAS', responsableId: 'user-1' }),
      ),
    )
  })

  it('confirma el pago con importe y medio reales', async () => {
    mocks.onboardings = [
      {
        ...item,
        expedienteId: null,
        fase: 'proforma',
        pagoConfirmado: null,
        proformaEnviada: '2026-11-24',
      },
    ]
    mocks.transition.mockResolvedValue({
      ...item,
      expedienteId: null,
      pagoConfirmado: '2026-11-25',
    })
    render(<OnboardingPage abrir="onboarding-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Marcar pago confirmado' }))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByLabelText(/Importe recibido/), { target: { value: '250.50' } })
    fireEvent.change(dialog.getByLabelText(/Medio de pago/), { target: { value: 'card' } })
    fireEvent.change(dialog.getByLabelText(/Fecha de confirmación/), {
      target: { value: '2026-11-25' },
    })
    fireEvent.change(dialog.getByLabelText(/Referencia de pago/), { target: { value: 'OPER-1' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Confirmar pago' }))
    await waitFor(() =>
      expect(mocks.transition).toHaveBeenCalledWith(
        expect.objectContaining({
          accion: 'payment_confirmed',
          fecha: '2026-11-25',
          cobro: { importe: 250.5, metodo: 'card', referencia: 'OPER-1' },
        }),
      ),
    )
  })

  it('solo ofrece firmar RECIBÍ al receptor y no permite abrir antes de firmar', async () => {
    mocks.onboardings = [
      { ...item, expedienteId: null, fase: 'payment', receptorTraspasoId: 'otro' },
    ]
    const { rerender } = render(<OnboardingPage abrir="onboarding-1" />)
    expect(screen.queryByRole('button', { name: 'Abrir expediente' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Firmar RECIBÍ' })).toBeNull()
    mocks.onboardings = [
      { ...item, expedienteId: null, fase: 'payment', receptorTraspasoId: 'user-1' },
    ]
    rerender(<OnboardingPage abrir="onboarding-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Firmar RECIBÍ' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y asumir el asunto' }))
    await waitFor(() =>
      expect(mocks.handoff).toHaveBeenCalledWith({
        action: 'sign',
        onboardingId: 'onboarding-1',
        version: 1,
      }),
    )
  })

  it('pide registrar la entrega antes de abrir cuando existe un manual publicado', async () => {
    mocks.manual = {
      version: 3,
      title: 'Bienvenida {referencia}',
      body: 'Tu asunto: {asunto}',
      office_phone: '',
      office_email: '',
    }
    mocks.onboardings = [
      {
        ...item,
        expedienteId: null,
        fase: 'payment',
        receptorTraspasoId: 'user-1',
        recibiFirmadoEn: '2026-11-25T18:00:00Z',
      },
    ]
    render(<OnboardingPage abrir="onboarding-1" />)
    expect(screen.queryByRole('button', { name: 'Abrir expediente' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Preparar entrega del manual' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Ver Bienvenida ONB-1')).toBeTruthy()
    fireEvent.change(dialog.getByLabelText(/Medio de entrega/), { target: { value: 'email' } })
    fireEvent.change(dialog.getByLabelText(/Fecha de entrega/), { target: { value: '2026-11-26' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Registrar entrega' }))
    await waitFor(() =>
      expect(mocks.recordManual).toHaveBeenCalledWith({
        onboardingId: 'onboarding-1',
        onboardingVersion: 1,
        manualVersion: 3,
        fecha: '2026-11-26',
        medio: 'email',
      }),
    )
  })
})
