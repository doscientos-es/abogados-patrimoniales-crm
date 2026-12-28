import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  openTask: vi.fn().mockResolvedValue(undefined),
  changeStatus: vi.fn().mockResolvedValue(undefined),
  completeTask: vi.fn().mockResolvedValue(undefined),
  addSubtask: vi.fn().mockResolvedValue(undefined),
  setSubtaskDone: vi.fn().mockResolvedValue(undefined),
  subtasks: [] as Array<{
    id: string
    texto: string
    hecha: boolean
    creadaPorId: string | null
    creadaEn: string
    convertidaEnId: string | null
  }>,
  cancelTask: vi.fn().mockResolvedValue(undefined),
  rejectTask: vi.fn().mockResolvedValue(undefined),
  updateMeeting: vi.fn().mockResolvedValue(undefined),
  updateSpecialMeeting: vi.fn().mockResolvedValue(undefined),
  meetingDetails: {} as Record<string, unknown>,
  caseId: 'case-1' as string | null,
  participantsState: 'success' as 'success' | 'pending' | 'error',
  role: 'paralegal',
  createTask: vi.fn().mockResolvedValue({ id: 'task-new' }),
  convertSubtask: vi.fn().mockResolvedValue(undefined),
  saveNote: vi.fn().mockResolvedValue(undefined),
  notes: [] as Array<Record<string, unknown>>,
  waitingMode: false,
  putOnHold: vi.fn().mockResolvedValue(undefined),
  completedDeadline: false,
  validateDeadline: vi.fn().mockResolvedValue(undefined),
  taskEvents: [] as Array<{
    event_type: string
    payload: Record<string, unknown>
    created_at: string
    actor_id: string | null
  }>,
}))

vi.mock('@/features/notas/infrastructure/supabase-notas', () => ({
  useNotasRemotas: () => ({ data: mocks.notes }),
  useGuardarNota: () => ({ mutateAsync: mocks.saveNote, isPending: false }),
}))

vi.mock('@/components/tareas/task-create-dialog', () => ({
  TaskCreateDialog: ({
    title,
    defaultTitle,
    onCreate,
  }: {
    title: string
    defaultTitle: string
    onCreate: (input: Record<string, unknown>) => Promise<unknown>
  }) => (
    <div role="dialog" aria-label={title}>
      <span>{defaultTitle}</span>
      <button
        type="button"
        onClick={() => void onCreate({ titulo: defaultTitle, expedienteId: 'case-1' })}
      >
        Crear tarea convertida
      </button>
    </div>
  ),
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    search,
    reloadDocument: _reloadDocument,
    children,
    ...props
  }: {
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    reloadDocument?: boolean
    children?: ReactNode
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a
      href={
        to.replace(/\$(\w+)/g, (match, key: string) => params?.[key] ?? match) +
        (search ? `?${new URLSearchParams(search)}` : '')
      }
      {...props}
    >
      {children}
    </a>
  ),
}))
vi.mock('@/features/auth', () => ({
  useAuthSession: () => ({ status: 'signed-in', user: { id: 'user-1' } }),
  useActiveMembership: () => ({ data: { firmId: 'firm-1', role: mocks.role }, isPending: false }),
}))
vi.mock('@/features/crm', () => ({
  useOportunidades: () => ({ data: [{ id: 'lead-1', contactoId: 'contact-1' }] }),
  useMiembrosDespacho: () => ({
    data: [
      { id: 'user-1', nombre: 'Ana Responsable' },
      { id: 'user-2', nombre: 'Luis Encargante' },
    ],
    isPending: false,
    isError: false,
  }),
}))
vi.mock('@/features/expedientes', () => ({
  useExpedientesPersistentes: () => ({
    data: [{ id: 'case-1', referencia: 'EXP-001', titulo: 'Sucesión' }],
    isPending: false,
    isError: false,
  }),
  useParticipantesPersistentes: (_firmId: string, caseId: string) => ({
    data:
      caseId && mocks.participantsState === 'success'
        ? [{ id: 'participant-1', contactoId: 'contact-1', nombre: 'María Cliente' }]
        : undefined,
    isPending: !caseId || mocks.participantsState === 'pending',
    isError: Boolean(caseId) && mocks.participantsState === 'error',
  }),
}))
vi.mock('@/features/contactos', () => ({
  useContacto: (_firmId: string, id: string) => ({
    data: id === 'contact-1' ? { nombre: 'María', telefono: '+34 000 000 000' } : undefined,
  }),
  useContactos: () => ({ data: [], isPending: false, isError: false }),
}))
vi.mock('@/features/tareas', () => ({
  RELEVANCIA_TAREA_LABELS: {
    normal: 'Tarea normal',
    activity: 'Actuación',
    milestone: 'Hito histórico',
  },
  leerDetalleEspera: () => ({
    esperamosA: 'Notaría Pérez',
    detalle: 'Copia simple de la escritura',
  }),
  historialEsperas: () => [
    {
      fecha: '2026-10-01T09:00:00Z',
      tipo: 'inicio',
      revisarEn: '2026-10-10T07:00:00Z',
      motivo: 'Esperando al cliente',
      actorId: 'user-2',
    },
  ],
  useTareasPersistentes: () => ({
    data: [
      {
        id: 'task-1',
        expedienteId: mocks.caseId,
        oportunidadId: mocks.caseId ? null : 'lead-1',
        tipo: mocks.completedDeadline ? 'Plazo' : 'Evento',
        validacion: mocks.completedDeadline ? 'Propuesto' : 'No aplica',
        fuentePlazo: '',
        notaValidacion: '',
        titulo: 'Preparar borrador',
        descripcion: 'Revisar la documentación.',
        estado: mocks.completedDeadline
          ? 'Completada'
          : mocks.waitingMode
            ? 'En espera'
            : 'Pendiente',
        prioridad: 'Alta',
        venceEn: '2026-09-20T09:00:00Z',
        recordarEn: '2026-09-19T09:00:00Z',
        asignadoId: 'user-1',
        creadaPorId: 'user-2',
        esSiguienteAccion: true,
        motivoEspera: mocks.waitingMode ? 'Esperando al cliente' : null,
        revisarEn: mocks.waitingMode ? '2026-10-10T07:00:00Z' : null,
        detalleEspera: mocks.waitingMode
          ? 'Esperamos a: Notaría Pérez\nCopia simple de la escritura'
          : '',
        resultadoCierre: '',
        motivoCancelacion: '',
        abiertaEn: null,
        abiertaPorId: null,
        motivoRechazo: '',
        rechazadaEn: null,
        tareaPadreId: null,
        origenSubtareaDeId: null,
        reunion: mocks.meetingDetails,
        subtareas: mocks.subtasks,
        bloqueada: false,
        etiquetas: [{ id: 'label-1', nombre: 'Urgente', color: '#f00' }],
        version: 1,
      },
    ],
    isPending: false,
    isError: false,
  }),
  useMensajesTarea: () => ({
    data: [
      {
        id: 'message-1',
        body: 'Asignada para revisar.',
        author_id: 'user-2',
        created_at: '2026-09-18T09:00:00Z',
      },
    ],
  }),
  useEventosTarea: () => ({ data: mocks.taskEvents }),
  useDependenciasTarea: () => ({ data: [] }),
  useDocumentosTarea: () => ({ data: [] }),
  useDocumentosExpedienteTarea: () => ({ data: [] }),
  useAbrirTarea: () => ({ mutateAsync: mocks.openTask }),
  useCambiarEstadoTarea: () => ({ mutateAsync: mocks.changeStatus, isPending: false }),
  useCancelarTarea: () => ({ mutateAsync: mocks.cancelTask, isPending: false }),
  useValidarPlazo: () => ({ mutateAsync: mocks.validateDeadline, isPending: false }),
  useRechazarTarea: () => ({ mutateAsync: mocks.rejectTask, isPending: false }),
  useActualizarReunionTarea: () => ({ mutateAsync: mocks.updateMeeting, isPending: false }),
  useActualizarReunionEspecial: () => ({
    mutateAsync: mocks.updateSpecialMeeting,
    isPending: false,
  }),
  usePonerTareaEnEspera: () => ({ mutateAsync: mocks.putOnHold, isPending: false }),
  useCompletarTarea: () => ({ mutateAsync: mocks.completeTask, isPending: false }),
  useAnadirSubtareaTarea: () => ({ mutateAsync: mocks.addSubtask, isPending: false }),
  useMarcarSubtareaTarea: () => ({ mutateAsync: mocks.setSubtaskDone, isPending: false }),
  useMarcarSiguienteAccion: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAnadirMensajeTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useComunicacionesTarea: () => ({ data: [] }),
  useRegistrarComunicacionTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCrearDependenciaTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDependenciasDespacho: () => ({ data: [] }),
  useAnadirSiguienteTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useConvertirSubtareaTarea: () => ({ mutateAsync: mocks.convertSubtask, isPending: false }),
  useEliminarDependenciaTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useVincularDocumentoTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEditarTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCrearTarea: () => ({ mutateAsync: mocks.createTask, isPending: false }),
  useMarcarNotificacionesLeidas: () => ({ mutate: vi.fn(), isPending: false }),
  useDesvincularDocumentoTarea: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

import { TaskDetail } from './task-detail'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  mocks.meetingDetails = {}
  mocks.subtasks = []
  mocks.notes = []
  mocks.waitingMode = false
  mocks.completedDeadline = false
  mocks.taskEvents = []
  mocks.role = 'paralegal'
  mocks.caseId = 'case-1'
  mocks.participantsState = 'success'
})

describe('TaskDetail', () => {
  it('abre una reunión vinculada a un lead sin esperar participantes de expediente', () => {
    mocks.caseId = null
    mocks.meetingDetails = { specialType: 'meeting', status: 'preparation' }
    render(<TaskDetail taskId="task-1" />)

    expect(screen.queryByText('Cargando tarea')).toBeNull()
    expect(screen.getByText('Concertar cita')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Llamar a María' }).getAttribute('href')).toBe(
      'tel:+34000000000',
    )
  })

  it('espera a los participantes cuando la reunión pertenece a un expediente', () => {
    mocks.participantsState = 'pending'
    const { rerender } = render(<TaskDetail taskId="task-1" />)
    expect(screen.getByText('Cargando tarea')).toBeTruthy()

    mocks.participantsState = 'success'
    rerender(<TaskDetail taskId="task-1" />)
    expect(screen.queryByText('Cargando tarea')).toBeNull()
    expect(screen.getByText('Datos de la reunión')).toBeTruthy()
  })

  it('muestra un error si no se pueden cargar los participantes del expediente', () => {
    mocks.participantsState = 'error'
    render(<TaskDetail taskId="task-1" />)
    expect(screen.getByText('No se pudo cargar la tarea')).toBeTruthy()
  })

  it('muestra que la tarea no existe sin esperar una consulta desactivada', () => {
    render(<TaskDetail taskId="missing-task" />)
    expect(screen.getByText('Tarea no encontrada')).toBeTruthy()
  })

  it('shows who the task is waiting for and the waiting history', () => {
    mocks.waitingMode = true
    mocks.taskEvents = [
      {
        event_type: 'waiting_started',
        payload: { review_at: '2026-10-10T07:00:00Z', reason: 'Esperando al cliente' },
        created_at: '2026-10-01T09:00:00Z',
        actor_id: 'user-2',
      },
    ]
    render(<TaskDetail taskId="task-1" />)

    expect(screen.getByText(/esperamos a Notaría Pérez/)).toBeTruthy()
    expect(screen.getByText(/seguimiento: Ana Responsable/)).toBeTruthy()
    fireEvent.click(screen.getByText('Historial de seguimientos (1)'))
    expect(screen.getByText(/Puesta en espera \(Esperando al cliente\)/).textContent).toContain(
      'Luis Encargante',
    )
  })

  it('adds a checklist item to the persistent task', async () => {
    render(<TaskDetail taskId="task-1" />)

    fireEvent.change(screen.getByRole('textbox', { name: 'Nueva subtarea' }), {
      target: { value: 'Revisar escritura' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }))

    await expect.poll(() => mocks.addSubtask.mock.calls.length).toBe(1)
    expect(mocks.addSubtask).toHaveBeenCalledWith({
      task: expect.objectContaining({ id: 'task-1', version: 1 }),
      texto: 'Revisar escritura',
    })
  })

  it('marks a checklist item complete through the versioned task mutation', async () => {
    mocks.subtasks = [
      {
        id: 'subtask-1',
        texto: 'Revisar escritura',
        hecha: false,
        creadaPorId: 'user-1',
        creadaEn: '2026-09-27T09:00:00Z',
        convertidaEnId: null,
      },
    ]
    render(<TaskDetail taskId="task-1" />)

    fireEvent.click(screen.getByRole('checkbox', { name: 'Revisar escritura' }))

    await expect.poll(() => mocks.setSubtaskDone.mock.calls.length).toBe(1)
    expect(mocks.setSubtaskDone).toHaveBeenCalledWith({
      task: expect.objectContaining({ id: 'task-1', version: 1 }),
      subtaskId: 'subtask-1',
      completed: true,
    })
  })

  it('converts a checklist item into a linked task', async () => {
    mocks.subtasks = [
      {
        id: 'subtask-1',
        texto: 'Pedir nota simple',
        hecha: false,
        creadaPorId: 'user-1',
        creadaEn: '2026-09-27T09:00:00Z',
        convertidaEnId: null,
      },
    ]
    render(<TaskDetail taskId="task-1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Convertir en tarea: Pedir nota simple' }))
    const dialog = screen.getByRole('dialog', { name: 'Convertir subtarea en tarea' })
    expect(within(dialog).getByText('Pedir nota simple')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear tarea convertida' }))

    await expect.poll(() => mocks.convertSubtask.mock.calls.length).toBe(1)
    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: 'Pedir nota simple' }),
    )
    expect(mocks.convertSubtask).toHaveBeenCalledWith({
      task: expect.objectContaining({ id: 'task-1' }),
      subtaskId: 'subtask-1',
      convertedTaskId: 'task-new',
    })
  })

  it('marks converted checklist items instead of offering conversion again', () => {
    mocks.subtasks = [
      {
        id: 'subtask-1',
        texto: 'Pedir nota simple',
        hecha: false,
        creadaPorId: 'user-1',
        creadaEn: '2026-09-27T09:00:00Z',
        convertidaEnId: 'task-1',
      },
    ]
    render(<TaskDetail taskId="task-1" />)

    expect(screen.getByText('Convertida en')).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Convertir en tarea: Pedir nota simple' }),
    ).toBeNull()
  })

  it('lets a lawyer correct and validate a proposed deadline after the task is complete', async () => {
    mocks.completedDeadline = true
    mocks.role = 'lawyer'
    render(<TaskDetail taskId="task-1" />)
    const review = within(screen.getByRole('region', { name: 'Plazo por validar' }))
    expect(
      review.getByText('La tarea está completada, pero el plazo aún necesita revisión.'),
    ).toBeTruthy()
    fireEvent.change(review.getByLabelText('Fecha y hora confirmadas'), {
      target: { value: '2026-09-21T11:30' },
    })
    fireEvent.change(review.getByLabelText('Fuente jurídica'), {
      target: { value: 'Notificación ficticia' },
    })
    fireEvent.click(review.getByRole('button', { name: 'Validar plazo' }))
    await expect.poll(() => mocks.validateDeadline.mock.calls.length).toBe(1)
    expect(mocks.validateDeadline).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'task-1',
        decision: 'Validado',
        venceEn: new Date('2026-09-21T11:30').toISOString(),
        fuente: 'Notificación ficticia',
      }),
    )
  })

  it('shows task traceability and lets the responsible user work without managing protected fields', async () => {
    render(<TaskDetail taskId="task-1" />)

    expect(screen.getAllByText('Ana Responsable')).not.toHaveLength(0)
    expect(screen.getAllByText('Luis Encargante')).not.toHaveLength(0)
    expect(screen.getByText('Urgente')).toBeTruthy()
    expect(screen.getByText('Asignada para revisar.')).toBeTruthy()
    expect(screen.getByText('Siguiente acción', { exact: true })).toBeTruthy()
    expect(screen.queryByText('Siguiente acción:')).toBeNull()
    expect(screen.getByRole('link', { name: 'EXP-001 · Sucesión' }).getAttribute('href')).toBe(
      '/expedientes/case-1',
    )
    expect(
      screen.getByRole('button', { name: 'Quitar siguiente acción' }).hasAttribute('disabled'),
    ).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Empezar' }))
    await expect.poll(() => mocks.changeStatus.mock.calls.length).toBe(1)
    expect(mocks.changeStatus).toHaveBeenCalledWith(expect.objectContaining({ estado: 'En curso' }))

    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }))
    expect(screen.queryByRole('menuitem', { name: 'Cancelar' })).toBeNull()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rechazar' }))
    fireEvent.change(screen.getByLabelText('Motivo del rechazo'), {
      target: { value: 'Falta documentación' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await expect.poll(() => mocks.rejectTask.mock.calls.length).toBe(1)
    expect(mocks.rejectTask).toHaveBeenCalledWith(
      expect.objectContaining({ motivo: 'Falta documentación' }),
    )
  })

  it('requires an outcome for a milestone and saves the explicit next action', async () => {
    render(<TaskDetail taskId="task-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Completar' }))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('radio', { name: 'Hito' }))
    fireEvent.change(dialog.getByLabelText('Qué hay que hacer'), {
      target: { value: 'Presentar alegaciones' },
    })
    fireEvent.change(dialog.getByLabelText('Quién'), { target: { value: 'user-2' } })
    fireEvent.change(dialog.getByLabelText('Fecha'), { target: { value: '2026-12-10' } })
    const form = dialog.getByRole('button', { name: 'Completar' }).closest('form')
    if (!form) throw new Error('No se encontró el formulario para completar la tarea.')
    fireEvent.submit(form)
    expect(mocks.completeTask).not.toHaveBeenCalled()
    fireEvent.change(dialog.getByLabelText('Resultado'), {
      target: { value: 'Escritura revisada.' },
    })
    fireEvent.submit(form)

    await expect.poll(() => mocks.completeTask.mock.calls.length).toBe(1)
    expect(mocks.completeTask).toHaveBeenCalledWith({
      task: expect.objectContaining({ id: 'task-1', expedienteId: 'case-1' }),
      resultado: 'Escritura revisada.',
      continuidad: 'create_next_task',
      relevancia: 'milestone',
      siguiente: { titulo: 'Presentar alegaciones', asignadoId: 'user-2', fecha: '2026-12-10' },
    })
  })

  it('allows ordinary completion without result or continuation by explicit choice', async () => {
    render(<TaskDetail taskId="task-1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Completar' }))
    const dialog = within(screen.getByRole('dialog'))
    const form = dialog.getByRole('button', { name: 'Completar' }).closest('form')
    if (!form) throw new Error('No se encontró el formulario para completar la tarea.')
    fireEvent.submit(form)
    expect(mocks.completeTask).not.toHaveBeenCalled()
    expect((dialog.getByLabelText('Quién') as HTMLSelectElement).value).toBe('user-1')
    expect((dialog.getByLabelText('Fecha') as HTMLInputElement).value).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Cerrar sin continuidad' }))
    expect(dialog.queryByLabelText('Qué hay que hacer')).toBeNull()
    fireEvent.submit(form)

    await expect.poll(() => mocks.completeTask.mock.calls.length).toBe(1)
    expect(mocks.completeTask).toHaveBeenCalledWith({
      task: expect.objectContaining({ id: 'task-1' }),
      resultado: '',
      continuidad: 'close_without_continuity',
      relevancia: 'normal',
    })
  })

  it('requires acknowledgment before copying pending subtasks to the next action', async () => {
    mocks.subtasks = [
      {
        id: 'sub-1',
        texto: 'Pedir escritura',
        hecha: false,
        creadaPorId: null,
        creadaEn: '',
        convertidaEnId: null,
      },
      {
        id: 'sub-2',
        texto: 'Solicitar informe',
        hecha: false,
        creadaPorId: null,
        creadaEn: '',
        convertidaEnId: 'task-2',
      },
      {
        id: 'sub-3',
        texto: 'Revisar correo',
        hecha: true,
        creadaPorId: null,
        creadaEn: '',
        convertidaEnId: null,
      },
    ]
    render(<TaskDetail taskId="task-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Completar' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Pedir escritura')).toBeTruthy()
    expect(dialog.getByText('Solicitar informe (convertida en tarea)')).toBeTruthy()
    expect(dialog.queryByText('Revisar correo')).toBeNull()
    fireEvent.change(dialog.getByLabelText('Qué hay que hacer'), {
      target: { value: 'Pedir los originales' },
    })
    fireEvent.click(dialog.getByRole('checkbox', { name: /Copiar las subtareas pendientes/ }))
    const form = dialog.getByRole('button', { name: 'Completar' }).closest('form')
    if (!form) throw new Error('Falta el formulario de cierre')
    fireEvent.submit(form)
    expect(mocks.completeTask).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('checkbox', { name: /He revisado las subtareas/ }))
    fireEvent.submit(form)
    await expect.poll(() => mocks.completeTask.mock.calls.length).toBe(1)
    expect(mocks.completeTask).toHaveBeenCalledWith(
      expect.objectContaining({
        continuidad: 'create_next_task_with_subtasks',
        siguiente: expect.objectContaining({ titulo: 'Pedir los originales' }),
      }),
    )
  })

  it('preselects case contacts and saves enriched meeting details for a manager', async () => {
    mocks.role = 'owner'
    render(<TaskDetail taskId="task-1" />)

    expect(screen.getByText('Datos de la reunión')).toBeTruthy()
    expect(
      (screen.getByRole('option', { name: 'María Cliente' }) as HTMLOptionElement).selected,
    ).toBe(true)
    fireEvent.change(screen.getByLabelText('Inicio'), { target: { value: '2026-09-20T09:00' } })
    fireEvent.change(screen.getByLabelText('Fin'), { target: { value: '2026-09-20T10:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reunión' }))

    await expect.poll(() => mocks.updateMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          attendeeContactIds: ['contact-1'],
          mode: 'office_bilbao',
        }),
      }),
    )
  })

  it('lets the assigned scheduler confirm without editing the request or managing the task', async () => {
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'preparation',
      startsAt: '2026-09-20T09:00:00.000Z',
      endsAt: '2026-09-20T10:00:00.000Z',
      mode: 'office_bilbao',
      location: 'Sala Bilbao',
      preferredLocation: 'Sala Bilbao',
      meetingUrl: '',
      preparation: 'Revisar documentación',
      internalInstructions: 'Llevar escritura',
      meetingType: 'Seguimiento',
      subject: 'Estado del expediente',
      attendeeContactIds: ['contact-1'],
      attendeeUserIds: ['user-2'],
      attendeeNames: ['Asistente externo'],
      durationMinutes: 60,
      preferredDate: '2026-09-20',
      preferredTimeSlot: 'Mañana',
      summary: 'Resumen guardado',
      decisions: 'Decisiones guardadas',
      outcome: 'Resultado guardado',
      transcription: 'Transcripción guardada',
    }
    render(<TaskDetail taskId="task-1" />)

    expect((screen.getByLabelText('Objeto de la reunión') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Añadir contacto' })).toBeNull()
    expect(screen.getByText('Agenda y opciones de la cita').closest('details')?.open).toBe(false)
    expect(screen.getByText('Asistentes de la solicitud: Luis Encargante')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Día'), { target: { value: '2026-09-20' } })
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '14:00' } })
    fireEvent.change(screen.getByLabelText('Duración (minutos)'), { target: { value: '45' } })
    const startsAt = new Date('2026-09-20T14:00').toISOString()
    const endsAt = new Date('2026-09-20T14:45').toISOString()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cita con el cliente' }))

    await expect.poll(() => mocks.updateSpecialMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateSpecialMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          status: 'scheduled',
          startsAt,
          endsAt,
          durationMinutes: 45,
          location: 'Sala Bilbao',
          attendeeContactIds: ['contact-1'],
          attendeeUserIds: ['user-2'],
          attendeeNames: ['Asistente externo'],
          summary: 'Resumen guardado',
          decisions: 'Decisiones guardadas',
          outcome: 'Resultado guardado',
          transcription: 'Transcripción guardada',
        }),
      }),
    )
  })

  it('keeps an unanswered call on the same appointment task and with its assignee', async () => {
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'preparation',
      attendeeUserIds: ['user-2'],
    }
    render(<TaskDetail taskId="task-1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Volver a llamar' }))
    const nextYear = new Date().getFullYear() + 1
    const reviewDay = `${nextYear}-01-03`
    fireEvent.change(screen.getByLabelText('Día para volver a llamar'), {
      target: { value: reviewDay },
    })
    fireEvent.change(screen.getByLabelText('Nota de la llamada (opcional)'), {
      target: { value: 'Pendiente de respuesta' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar próxima llamada' }))

    await expect.poll(() => mocks.putOnHold.mock.calls.length).toBe(1)
    expect(mocks.putOnHold).toHaveBeenCalledWith({
      task: expect.objectContaining({ id: 'task-1', asignadoId: 'user-1' }),
      motivo: 'Esperando al cliente',
      revisarEn: new Date(`${reviewDay}T09:00:00`).toISOString(),
      detalle: 'Pendiente de respuesta',
    })
    expect(mocks.createTask).not.toHaveBeenCalled()
    expect(mocks.updateSpecialMeeting).not.toHaveBeenCalled()
  })

  it('persists preparation checklist items for a special meeting', async () => {
    mocks.role = 'owner'
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'preparation',
      startsAt: '',
      endsAt: '',
      mode: 'office_bilbao',
      location: '',
      meetingUrl: '',
      preparation: '',
      attendeeContactIds: [],
      attendeeUserIds: [],
    }
    render(<TaskDetail taskId="task-1" />)

    fireEvent.change(screen.getByRole('combobox', { name: 'Clase del punto' }), {
      target: { value: 'Documentación a solicitar' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Punto de preparación' }), {
      target: { value: 'Solicitar escritura' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir punto de preparación' }))

    await expect.poll(() => mocks.updateSpecialMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateSpecialMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          status: 'preparation',
          preparationItems: [
            expect.objectContaining({
              text: 'Solicitar escritura',
              done: false,
              category: 'Documentación a solicitar',
              createdById: 'user-1',
              createdByName: 'Ana Responsable',
              createdAt: expect.any(String),
            }),
          ],
        }),
      }),
    )
  })

  it('removes a preparation point from a special meeting', async () => {
    mocks.role = 'owner'
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'preparation',
      startsAt: '',
      endsAt: '',
      mode: 'office_bilbao',
      location: '',
      meetingUrl: '',
      preparation: '',
      preparationItems: [{ id: 'prep-1', text: 'Solicitar escritura', done: false }],
      attendeeContactIds: [],
      attendeeUserIds: [],
    }
    render(<TaskDetail taskId="task-1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Quitar punto: Solicitar escritura' }))

    await expect.poll(() => mocks.updateSpecialMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateSpecialMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ preparationItems: [] }),
      }),
    )
  })

  it('records the reason and previous schedule when reprogramming a special meeting', async () => {
    mocks.role = 'owner'
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'scheduled',
      startsAt: '2026-09-25T09:00:00.000Z',
      endsAt: '2026-09-25T10:00:00.000Z',
      mode: 'office_bilbao',
      location: 'Sala Bilbao',
      meetingUrl: '',
      preparation: '',
      attendeeContactIds: [],
      attendeeUserIds: [],
    }
    render(<TaskDetail taskId="task-1" />)

    fireEvent.change(screen.getByRole('textbox', { name: 'Motivo de reprogramación' }), {
      target: { value: 'El cliente no puede acudir.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reprogramar reunión' }))

    await expect.poll(() => mocks.updateSpecialMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateSpecialMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          status: 'preparation',
          startsAt: '',
          endsAt: '',
          rescheduleHistory: [
            expect.objectContaining({
              reason: 'El cliente no puede acudir.',
              previousStartsAt: '2026-09-25T09:00:00.000Z',
              previousEndsAt: '2026-09-25T10:00:00.000Z',
            }),
          ],
          internalNotes: ['Reprogramación: El cliente no puede acudir.'],
        }),
      }),
    )
  })

  it('requires and records a reason when a special meeting is cancelled', async () => {
    mocks.role = 'owner'
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'scheduled',
      startsAt: '2026-09-25T09:00:00.000Z',
      endsAt: '2026-09-25T10:00:00.000Z',
      mode: 'office_bilbao',
      location: 'Sala Bilbao',
      meetingUrl: '',
      preparation: '',
      attendeeContactIds: [],
      attendeeUserIds: [],
    }
    render(<TaskDetail taskId="task-1" />)

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Motivo de cancelación o no celebración' }),
      { target: { value: 'La persona asistente ha cancelado.' } },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar reunión' }))

    await expect.poll(() => mocks.updateSpecialMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateSpecialMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          status: 'cancelled',
          statusReason: 'La persona asistente ha cancelado.',
        }),
      }),
    )
  })

  it('uses saving as the default submit action for a scheduled meeting', async () => {
    mocks.role = 'owner'
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'scheduled',
      startsAt: '2026-09-25T09:00:00.000Z',
      endsAt: '2026-09-25T10:00:00.000Z',
      mode: 'office_bilbao',
    }
    render(<TaskDetail taskId="task-1" />)

    const subject = screen.getByRole<HTMLInputElement>('textbox', { name: 'Objeto de la reunión' })
    fireEvent.change(subject, { target: { value: 'Revisión de la documentación' } })
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Motivo de cancelación o no celebración' }),
      {
        target: { value: 'Motivo de cierre que todavía no se ha enviado.' },
      },
    )

    // Implicit submission uses the first submit button associated with the form.
    const defaultSubmit = subject.form?.querySelector('button[type="submit"]')
    const save = screen.getByRole('button', { name: 'Guardar cambios' })
    expect(defaultSubmit).toBe(save)
    fireEvent.click(save)

    await expect.poll(() => mocks.updateSpecialMeeting.mock.calls.length).toBe(1)
    expect(mocks.updateSpecialMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          status: 'scheduled',
          statusReason: '',
          subject: 'Revisión de la documentación',
        }),
      }),
    )
  })

  it.each(['scheduled', 'in_progress', 'finished'])(
    'opens the case appointment from a %s task instead of offering a second meeting workflow',
    (status) => {
      mocks.meetingDetails = {
        specialType: 'meeting',
        status,
        startsAt: '2026-09-25T09:00:00.000Z',
        endsAt: '2026-09-25T10:00:00.000Z',
        startedAt: new Date(Date.now() - 65_000).toISOString(),
        mode: 'office_bilbao',
        location: 'Sala Bilbao',
        meetingUrl: '',
        preparation: '',
        attendeeContactIds: [],
        attendeeUserIds: [],
      }
      render(<TaskDetail taskId="task-1" />)

      expect(
        screen.getByRole('link', { name: 'Abrir ficha de la cita' }).getAttribute('href'),
      ).toBe('/expedientes/case-1?tab=appointments&appointmentId=task-1')
      expect(screen.queryByRole('button', { name: 'Comenzar reunión' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Finalizar reunión' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Completar' })).toBeNull()
    },
  )

  it('folds empty sections into a single header line instead of a paragraph', () => {
    render(<TaskDetail taskId="task-1" />)

    expect(screen.getByRole('heading', { name: /Subtareas.*Aún no hay subtareas\./ })).toBeTruthy()
    expect(
      screen.getByRole('heading', {
        name: /Documentos vinculados.*No hay documentos vinculados\./,
      }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Dependencias.*Sin dependencias\./ })).toBeTruthy()
    // The forms stay below the folded header.
    expect(screen.getByRole('textbox', { name: 'Nueva subtarea' })).toBeTruthy()
    // A section with content does not fold.
    expect(screen.getByText('Revisar la documentación.')).toBeTruthy()
    expect(screen.queryByText('Sin descripción adicional.')).toBeNull()
    expect(screen.queryByText('Todavía no hay mensajes.')).toBeNull()
  })

  it('saves a meeting internal note linked to the task and lists linked notes', async () => {
    mocks.role = 'owner'
    mocks.meetingDetails = {
      specialType: 'meeting',
      status: 'preparation',
      attendeeContactIds: ['contact-1'],
      attendeeUserIds: [],
    }
    mocks.notes = [
      {
        id: 'note-a',
        title: 'Normal',
        content: 'Nota normal',
        highlighted: false,
        critical: false,
        details: { taskId: 'task-1' },
        created_by: null,
        created_at: '2026-09-20T10:00:00Z',
        actorNames: {},
      },
      {
        id: 'note-b',
        title: 'Destacada',
        content: 'Nota destacada',
        highlighted: true,
        critical: false,
        details: { taskId: 'task-1' },
        created_by: null,
        created_at: '2026-09-20T09:00:00Z',
        actorNames: {},
      },
      {
        id: 'note-c',
        title: 'Otra tarea',
        content: 'Nota ajena',
        highlighted: false,
        critical: false,
        details: { taskId: 'other-task' },
        created_by: null,
        created_at: '2026-09-20T09:00:00Z',
        actorNames: {},
      },
    ]
    render(<TaskDetail taskId="task-1" />)

    expect(screen.queryByText('Nota ajena')).toBeNull()
    const cards = screen.getAllByRole('article').map((card) => card.textContent ?? '')
    expect(cards[0]).toContain('Nota destacada')

    fireEvent.change(screen.getByLabelText('Contenido de nota interna'), {
      target: { value: 'Acordamos revisar la escritura.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir nota' }))

    await vi.waitFor(() =>
      expect(mocks.saveNote).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: 'case',
          caseId: 'case-1',
          content: 'Acordamos revisar la escritura.',
          requiresAcknowledgement: false,
          extraDetails: { taskId: 'task-1' },
        }),
      ),
    )
  })
})
