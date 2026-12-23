import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/auth', () => ({
  useAuthSession: () => ({
    status: 'signed-in',
    user: { id: 'me', email: null, displayName: null },
  }),
}))

import { TaskCreateDialog } from './task-create-dialog'

afterEach(cleanup)

const members = [
  { id: 'other', nombre: 'Otra persona' },
  { id: 'me', nombre: 'Mi nombre' },
]

const renderDialog = (dialog: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{dialog}</QueryClientProvider>)

describe('TaskCreateDialog', () => {
  it('permite pedir la marca de siguiente acción al crear una tarea vinculada', async () => {
    const onCreate = vi.fn().mockResolvedValue({ esSiguienteAccion: true })
    renderDialog(
      <TaskCreateDialog
        oportunidadId="lead-1"
        members={members}
        pending={false}
        allowNextActionOnCreate
        defaultTitle="Revisar escritura"
        defaultDueDate="2026-12-30"
        onCreate={onCreate}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar como siguiente acción' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ oportunidadId: 'lead-1', marcarSiguienteAccion: true }),
      ),
    )
  })
  it('guarda una tarea sin ficha en el Inbox propio, incluso sin expedientes', async () => {
    const onCreate = vi.fn()
    const onPersonalCapture = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        cases={[]}
        members={members}
        pending={false}
        defaultDueDate="2026-12-09"
        onCreate={onCreate}
        onPersonalCapture={onPersonalCapture}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    expect(screen.getByText('Asignada a ti')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Título *'), {
      target: { value: 'Revisar facturación' },
    })
    fireEvent.change(screen.getByLabelText('Encargo'), { target: { value: 'Este mes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en Inbox' }))
    await waitFor(() =>
      expect(onPersonalCapture).toHaveBeenCalledWith({
        title: 'Revisar facturación',
        notes: 'Este mes',
        dueOn: '2026-12-09',
      }),
    )
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('muestra primero la autoasignación y la envía al crear la tarea', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        oportunidadId="lead-1"
        members={members}
        pending={false}
        onCreate={onCreate}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    const assignee = screen.getByLabelText('Asignada a') as HTMLSelectElement
    expect(Array.from(assignee.options, (option) => [option.value, option.text])).toEqual([
      ['', 'Selecciona responsable'],
      ['me', 'Asignarme a mí mismo'],
      ['other', 'Otra persona'],
    ])
    expect(assignee.value).toBe('me')

    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Mi tarea' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ asignadoId: 'me' })),
    )
  })

  it('respeta el responsable explícito y no permite crear una tarea sin asignar', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        oportunidadId="lead-1"
        defaultAssigneeId="other"
        members={members}
        pending={false}
        onCreate={onCreate}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    const assignee = screen.getByLabelText('Asignada a') as HTMLSelectElement
    expect(assignee.value).toBe('other')
    fireEvent.change(assignee, { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Sin responsable' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    expect(onCreate).not.toHaveBeenCalled()

    fireEvent.change(assignee, { target: { value: 'other' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ asignadoId: 'other' })),
    )
  })

  it('puede vincular una tarea a un Lead y carga su responsable', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        leads={[{ id: 'lead-1', referencia: 'OP-1', titulo: 'Consulta', asignadoId: 'other' }]}
        members={members}
        defaultDueDate="2026-12-15"
        pending={false}
        onCreate={onCreate}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    fireEvent.change(screen.getByLabelText('Vinculada a'), { target: { value: 'lead:lead-1' } })
    expect(screen.getByLabelText('Asignada a')).toHaveProperty('value', 'other')
    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Llamar' } })
    fireEvent.change(screen.getByLabelText('Encargo'), {
      target: { value: 'Confirmar fecha con el cliente' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          expedienteId: null,
          oportunidadId: 'lead-1',
          descripcion: 'Confirmar fecha con el cliente',
          asignadoId: 'other',
          venceEn: new Date('2026-12-15T23:59').toISOString(),
        }),
      ),
    )
  })

  it('guarda el vencimiento de preparación sin agendar la reunión', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        cases={[{ id: 'case-1', referencia: 'EXP-1', titulo: 'Consulta' }]}
        members={members}
        defaultAssigneeId="other"
        defaultKind="Plazo"
        defaultDueDate="2026-12-01"
        pending={false}
        onCreate={onCreate}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    fireEvent.change(screen.getByLabelText('Vinculada a'), { target: { value: 'case-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plantilla' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reunión' }))
    fireEvent.change(screen.getByLabelText('Objeto de la reunión *'), {
      target: { value: 'Seguimiento' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir compañero' }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Mi nombre' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear reunión' }))

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          expedienteId: 'case-1',
          tipo: 'Evento',
          asignadoId: 'other',
          venceEn: new Date('2026-12-01T23:59').toISOString(),
          clasePlazo: null,
          detallesReunion: expect.objectContaining({
            specialType: 'meeting',
            status: 'preparation',
            startsAt: '',
            attendeeUserIds: ['me'],
          }),
        }),
      ),
    )
  })

  it('identifica al abogado elegido por su identificador aunque haya nombres iguales', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        oportunidadId="lead-1"
        contextLabel="OP-1"
        members={[
          { id: 'a', nombre: 'Ana', rol: 'lawyer' },
          { id: 'b', nombre: 'Ana', rol: 'lawyer' },
          { id: 'c', nombre: 'Administración', rol: 'paralegal' },
        ]}
        pending={false}
        onCreate={onCreate}
        meetingPreset={{
          meetingType: 'Primera cita',
          subject: 'Consulta',
          contactIds: ['contact-1'],
          contactLabel: 'María',
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    const dialog = screen.getByRole('dialog', { name: 'Programar primera cita' })
    expect(dialog.className).toContain('first-meeting-dialog')
    expect(screen.getByText('OP-1 · María')).toBeTruthy()
    expect(screen.queryByText(/Sólo el título es obligatorio/)).toBeNull()
    const [, lawyer] = screen.getAllByRole('radio', { name: 'Ana' })
    expect(screen.queryByRole('radio', { name: 'Administración' })).toBeNull()
    if (!lawyer) throw new Error('No aparece el segundo abogado con el mismo nombre.')
    fireEvent.click(lawyer)
    fireEvent.change(screen.getByLabelText('Fecha de la cita *'), {
      target: { value: '2026-12-02' },
    })
    fireEvent.change(screen.getByLabelText('Hora *'), { target: { value: '10:30' } })
    fireEvent.change(screen.getByLabelText('Duración'), { target: { value: '45' } })
    fireEvent.change(screen.getByLabelText('Modalidad / lugar'), { target: { value: 'phone' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear primera cita' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          asignadoId: 'b',
          detallesReunion: expect.objectContaining({
            abogadoPrimeraCita: 'Ana',
            abogadoPrimeraCitaId: 'b',
            durationMinutes: 45,
            mode: 'phone',
          }),
        }),
      ),
    )
  })

  it('avisa de un posible duplicado sin impedir la creación', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        cases={[{ id: 'case-1', referencia: 'EXP-1', titulo: 'Consulta' }]}
        tasks={[
          {
            id: 'task-1',
            tipo: 'Tarea',
            estado: 'Pendiente',
            expedienteId: 'case-1',
            oportunidadId: null,
            lineaId: null,
            titulo: 'Preparar proforma',
            asignadoId: 'me',
          } as never,
        ]}
        members={members}
        pending={false}
        onCreate={onCreate}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    fireEvent.change(screen.getByLabelText('Vinculada a'), { target: { value: 'case-1' } })
    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Preparar proforma' } })
    expect(screen.getByRole('status').textContent).toContain('Ya hay una tarea abierta parecida')
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() => expect(onCreate).toHaveBeenCalled())
  })

  it('resuelve un onboarding sin expediente a su lead', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        onboardings={[
          {
            id: 'ob-1',
            referencia: 'OB-1',
            asunto: 'Alta de cliente',
            oportunidadId: 'lead-1',
            expedienteId: null,
            responsableId: 'other',
          },
        ]}
        members={members}
        pending={false}
        onCreate={onCreate}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    fireEvent.change(screen.getByLabelText('Vinculada a'), {
      target: { value: 'onboarding:ob-1' },
    })
    expect(screen.getByLabelText('Asignada a')).toHaveProperty('value', 'other')
    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Llamar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ expedienteId: null, oportunidadId: 'lead-1' }),
      ),
    )
  })

  it('crea una tarea personal cuando no se vincula a nada y no hay captura', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    renderDialog(
      <TaskCreateDialog
        cases={[{ id: 'case-1', referencia: 'EXP-1', titulo: 'Consulta' }]}
        members={members}
        pending={false}
        onCreate={onCreate}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    fireEvent.change(screen.getByLabelText('Vinculada a'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Llamar al banco' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ expedienteId: null, oportunidadId: null }),
      ),
    )
  })

  it('explica y bloquea la creación de la primera cita si no hay miembros disponibles', () => {
    renderDialog(
      <TaskCreateDialog
        oportunidadId="lead-1"
        members={[]}
        pending={false}
        onCreate={vi.fn()}
        meetingPreset={{ meetingType: 'Primera cita', subject: 'Consulta', contactIds: [] }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    expect(screen.getByText('No hay abogados disponibles para atender la cita.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Crear primera cita' })).toHaveProperty(
      'disabled',
      true,
    )
  })
})
