import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TareaPersistida } from '@/features/tareas'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original()),
  Link: ({ children }: { children: ReactNode }) => <a href="/contactos/contact-1">{children}</a>,
}))

vi.mock('@/features/tareas/ui/task-detail-dialog', () => ({
  TaskDetailDialog: ({
    taskId,
    onOpenChange,
  }: {
    taskId: string | null
    onOpenChange: (open: boolean) => void
  }) =>
    taskId ? (
      <div role="dialog" aria-label="Ficha completa de tarea">
        <p>Detalle de la tarea {taskId}</p>
        <button type="button" onClick={() => onOpenChange(false)}>
          Cerrar detalle
        </button>
      </div>
    ) : null,
}))

import { LeadCommunicationDialogs } from '@/features/crm/ui/lead-communication-dialogs'
import {
  LeadNoteDialog,
  LeadHistoryTimeline,
  LeadTaskCreateDialog,
  LeadTasksTable,
  QualificationQuestions,
} from '@/features/crm/ui/lead-workspace'
import {
  LeadPrimaryContactCard,
  LeadDetailTabs,
  LeadHeroActions,
  LeadSummary,
  PendingFirstMeetingWarning,
  hasHeldFirstMeeting,
  leadDescription,
} from '@/routes/oportunidades.$id'

afterEach(cleanup)

describe('LeadHeroActions', () => {
  it('distinguishes a held first meeting from an absence or an unrelated appointment', () => {
    const meeting = (status: string, lead = 'lead-1') =>
      ({
        oportunidadId: lead,
        tipo: 'Evento',
        estado: 'Completada',
        reunion: { meetingType: 'Primera cita', status },
      }) as unknown as TareaPersistida
    expect(hasHeldFirstMeeting([meeting('not_held'), meeting('finished', 'other')], 'lead-1')).toBe(
      false,
    )
    expect(hasHeldFirstMeeting([meeting('finished'), meeting('scheduled')], 'lead-1')).toBe(true)
  })
  it('avisa si la primera cita de este lead sigue pendiente y permite revisarla', () => {
    const onReview = vi.fn()
    const task = {
      oportunidadId: 'lead-1',
      tipo: 'Evento',
      estado: 'Pendiente',
      reunion: { meetingType: 'Primera cita', status: 'preparation' },
    } as unknown as TareaPersistida
    const { rerender } = render(
      <PendingFirstMeetingWarning
        opportunityId="lead-1"
        tasks={[task]}
        tasksError={false}
        onReview={onReview}
      />,
    )
    expect(screen.getByRole('status').textContent).toContain('primera cita sigue pendiente')
    fireEvent.click(screen.getByRole('button', { name: 'Revisar citas' }))
    expect(onReview).toHaveBeenCalledOnce()
    rerender(
      <PendingFirstMeetingWarning
        opportunityId="lead-1"
        tasks={[{ ...task, reunion: { ...task.reunion, status: 'finished' } }]}
        tasksError={false}
        onReview={onReview}
      />,
    )
    expect(screen.queryByRole('status')).toBeNull()
    rerender(
      <PendingFirstMeetingWarning
        opportunityId="lead-2"
        tasks={[task]}
        tasksError={false}
        onReview={onReview}
      />,
    )
    expect(screen.queryByRole('status')).toBeNull()
    rerender(
      <PendingFirstMeetingWarning
        opportunityId="lead-1"
        tasks={[]}
        tasksError
        onReview={onReview}
      />,
    )
    expect(screen.getByRole('status').textContent).toContain('No se pudo comprobar')
  })

  it('usa el relato inicial solo si no hay descripción explícita', () => {
    const detalles = { informacionInicial: { queHaOcurrido: 'Relato inicial' } }
    expect(leadDescription({ descripcion: '', detalles })).toBe('Relato inicial')
    expect(leadDescription({ descripcion: 'Descripción propia', detalles })).toBe(
      'Descripción propia',
    )
    expect(leadDescription({ descripcion: '', detalles: {} })).toBe('Sin descripción registrada.')
  })

  it('muestra la hora de la siguiente acción cuando es una cita', () => {
    const date = '2026-11-27T10:00:00Z'
    render(
      <LeadSummary
        opportunity={{ fase: 'entry', creada: date, detalles: {} } as never}
        memberName={undefined}
        tasks={[
          {
            estado: 'Pendiente',
            tipo: 'Evento',
            titulo: 'Primera cita',
            venceEn: date,
            reunion: {},
          } as TareaPersistida,
        ]}
        tasksLoading={false}
        onSelectTab={() => undefined}
      />,
    )
    const expected = new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(date))
    expect(screen.getByText(`Prevista el ${expected}`)).toBeTruthy()
  })
  it('keeps primary actions visible and groups secondary actions in a menu', async () => {
    const onSelectTab = vi.fn()
    render(<LeadHeroActions stage="entry" contactId="contact-1" onSelectTab={onSelectTab} />)

    expect(screen.queryByRole('menuitem', { name: /editar lead/i })).toBeNull()
    expect(screen.getByRole('link', { name: /añadir tarea/i }).getAttribute('href')).toBe(
      '#lead-new-task',
    )
    expect(screen.getByRole('link', { name: /avanzar de fase/i }).getAttribute('href')).toBe(
      '#lead-stage-transition',
    )
    fireEvent.click(screen.getByRole('link', { name: /añadir tarea/i }))
    expect(onSelectTab).toHaveBeenCalledWith('tasks')
    fireEvent.click(screen.getByRole('link', { name: /avanzar de fase/i }))
    expect(onSelectTab).toHaveBeenLastCalledWith('acceptance')
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    expect(
      (await screen.findByRole('menuitem', { name: /ver contacto/i })).getAttribute('href'),
    ).toBe('/contactos/contact-1')
    const edit = screen.getByRole('menuitem', { name: /editar lead/i })
    expect(edit.getAttribute('href')).toBe('#lead-edit-details')
    fireEvent.click(edit)
    expect(onSelectTab).toHaveBeenLastCalledWith('summary')
  })

  it('hides the advance action when the Lead is in a terminal stage', () => {
    render(<LeadHeroActions stage="won" contactId="contact-1" onSelectTab={() => undefined} />)

    expect(screen.getByRole('link', { name: /añadir tarea/i })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /avanzar de fase/i })).toBeNull()
  })

  it('hides editing and stage transition for archived Leads', async () => {
    render(
      <LeadHeroActions
        stage="entry"
        contactId="contact-1"
        canEdit={false}
        onSelectTab={() => undefined}
      />,
    )
    expect(screen.queryByRole('link', { name: /avanzar de fase/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    expect(await screen.findByRole('menuitem', { name: /ver contacto/i })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /editar lead/i })).toBeNull()
  })

  it('selects the requested detail tab with the correct accessibility state', () => {
    const onSelectTab = vi.fn()
    render(<LeadDetailTabs activeTab="summary" onSelectTab={onSelectTab} />)

    expect(screen.getAllByRole('tab')).toHaveLength(10)
    expect(screen.getByRole('tab', { name: 'Resumen' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('tab', { name: 'Contacto' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Cualificación' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Presupuesto' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Onboarding' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Validación y aceptación' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Documentación' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Citas' }))
    expect(onSelectTab).toHaveBeenCalledWith('firstMeeting')
    fireEvent.click(screen.getByRole('tab', { name: 'Tareas' }))
    expect(onSelectTab).toHaveBeenCalledWith('tasks')
  })

  it('keeps Presupuesto selected for old shipment and acceptance links', () => {
    const { rerender } = render(<LeadDetailTabs activeTab="sent" onSelectTab={vi.fn()} />)
    const quote = () =>
      screen.getByRole('tab', { name: 'Presupuesto' }).getAttribute('aria-selected')
    expect(quote()).toBe('true')
    rerender(<LeadDetailTabs activeTab="acceptance" onSelectTab={vi.fn()} />)
    expect(quote()).toBe('true')
  })

  it('opens the marked next action directly, ahead of other tasks due earlier', () => {
    const upcoming = {
      id: 'later',
      titulo: 'Concertar primera cita',
      estado: 'En espera',
      tipo: 'Evento',
      reunion: { specialType: 'meeting', status: 'preparation' },
      revisarEn: '2026-10-25T09:00:00Z',
      esSiguienteAccion: true,
      oportunidadId: 'lead-1',
      venceEn: null,
    } as unknown as TareaPersistida
    const earlier = {
      id: 'earlier',
      titulo: 'Revisar el correo',
      estado: 'Pendiente',
      tipo: 'Tarea',
      reunion: {},
      venceEn: '2026-10-01',
      esSiguienteAccion: false,
    } as TareaPersistida
    render(
      <LeadSummary
        opportunity={{ titulo: 'Primera consulta', fase: 'qualification' } as never}
        memberName="Ana Torregrosa"
        tasks={[earlier, upcoming]}
        tasksLoading={false}
        onSelectTab={vi.fn()}
      />,
    )
    expect(screen.getByText('Concertar primera cita')).toBeTruthy()
    expect(screen.getByText(/En espera hasta/)).toBeTruthy()
    expect(screen.queryByText('Revisar el correo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Abrir siguiente acción' }))
    expect(screen.getByText('Detalle de la tarea later')).toBeTruthy()
  })

  it('shows the action, clear matter context and milestones when none are registered', () => {
    render(
      <LeadSummary
        opportunity={
          {
            id: 'lead-1',
            referencia: 'OP-0001',
            contactoId: 'contact-1',
            titulo: 'Planificación patrimonial',
            area: 'Sucesiones',
            fase: 'qualification',
            subestado: 'Pendiente',
            prioridad: 'Media',
            estadoOperativo: 'En revisión',
            origen: 'Recomendación de colaborador',
            creada: new Date().toISOString(),
            actualizada: new Date().toISOString(),
            asignadoId: 'member-1',
            descripcion: '',
            valorEstimado: null,
            probabilidad: 0,
            fechaObjetivo: null,
            archivadoEn: null,
            motivoArchivo: null,
            detalles: {
              informacionInicial: {
                queHaOcurrido: 'División de cosa común.',
                queSolicita: 'División de herencia.',
                documentacionManifestada: 'Testamento\nNota simple',
              },
              urgencia: { opcion: 'Alta', detalle: 'Vence el 5 de junio' },
            },
            version: 1,
          } as never
        }
        memberName="Ana Torregrosa"
        tasks={[]}
        tasksLoading={false}
        onSelectTab={() => undefined}
      />,
    )

    expect(screen.getByText('Ana Torregrosa')).toBeTruthy()
    expect(screen.getByText('Recomendación de colaborador')).toBeTruthy()
    expect(screen.getByText('Sin siguiente acción')).toBeTruthy()
    expect(screen.getByText('Definir siguiente acción')).toBeTruthy()
    expect(screen.getByText('Sin programar')).toBeTruthy()
    expect(screen.getByText('No solicitado')).toBeTruthy()
    expect(screen.getByText('Sin aceptación')).toBeTruthy()
    expect(screen.getByText('Contexto del Lead')).toBeTruthy()
    expect(screen.getByText('División de cosa común.')).toBeTruthy()
    expect(screen.getByText('División de herencia.')).toBeTruthy()
    expect(screen.getByText(/Nota simple/)).toBeTruthy()
    expect(screen.getByText('Alta · Vence el 5 de junio')).toBeTruthy()
  })

  it('shows the principal contact details without duplicating summary context', () => {
    render(
      <LeadPrimaryContactCard
        opportunity={
          {
            creada: new Date().toISOString(),
            contactoId: 'contact-1',
            origen: 'Recomendación de colaborador',
            detalles: {
              rolContacto: { rol: '' },
              informacionInicial: { queHaOcurrido: 'División de cosa común.' },
            },
          } as never
        }
        contact={{ nombre: 'Ramón', apellidos: 'Iglesias Peña' } as never}
        contactLoading={false}
      />,
    )

    expect(screen.getByText('Ramón Iglesias Peña')).toBeTruthy()
    expect(screen.getByText('Rol en el Lead sin indicar')).toBeTruthy()
    expect(screen.getByText('Fecha de entrada')).toBeTruthy()
    expect(screen.queryByText('Información inicial')).toBeNull()
    expect(screen.queryByText('Otros intervinientes')).toBeNull()
  })

  it('presents accessible qualification questions and suggested additions', () => {
    const onAddQuestion = vi.fn()
    render(
      <QualificationQuestions
        questions={[]}
        newQuestion=""
        onNewQuestionChange={() => undefined}
        onAddQuestion={onAddQuestion}
        onUpdateQuestion={() => undefined}
        onUpdateResponse={() => undefined}
        onUpdateObservation={() => undefined}
        onMoveQuestion={() => undefined}
        onRemoveQuestion={() => undefined}
      />,
    )

    expect(screen.getByText('Todavía no hay preguntas de cualificación en este Lead.')).toBeTruthy()
    expect(
      screen.getByLabelText('Añadir pregunta de cualificación').getAttribute('aria-describedby'),
    ).toBe('lead-qualification-questions-help')
    fireEvent.click(screen.getByRole('button', { name: /está suficientemente explicado/i }))
    expect(onAddQuestion).toHaveBeenCalledWith('¿Está suficientemente explicado el asunto?')
  })

  it('edits and exposes a persisted response and observation for each question', () => {
    const onUpdateResponse = vi.fn()
    const onUpdateObservation = vi.fn()
    render(
      <QualificationQuestions
        questions={[
          {
            id: 'q-1',
            text: '¿Hay urgencia?',
            response: 'Pendiente',
            observation: '',
          },
        ]}
        newQuestion=""
        onNewQuestionChange={() => undefined}
        onAddQuestion={() => undefined}
        onUpdateQuestion={() => undefined}
        onUpdateResponse={onUpdateResponse}
        onUpdateObservation={onUpdateObservation}
        onMoveQuestion={() => undefined}
        onRemoveQuestion={() => undefined}
      />,
    )

    fireEvent.change(screen.getByLabelText('Respuesta de la pregunta 1'), {
      target: { value: 'Sí' },
    })
    fireEvent.change(screen.getByLabelText('Observación de la pregunta 1'), {
      target: { value: 'El plazo vence esta semana.' },
    })

    expect(onUpdateResponse).toHaveBeenCalledWith('q-1', 'Sí')
    expect(onUpdateObservation).toHaveBeenCalledWith('q-1', 'El plazo vence esta semana.')
  })

  it('keeps the internal note form in a dialog and associates helper text with its fields', () => {
    render(
      <LeadNoteDialog
        title=""
        content=""
        highlighted={false}
        pending={false}
        onTitleChange={() => undefined}
        onContentChange={() => undefined}
        onHighlightedChange={() => undefined}
        onSubmit={async (event) => {
          event.preventDefault()
          return true
        }}
      />,
    )

    expect(screen.queryByLabelText('Contenido *')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Crear nota interna' }))
    expect(screen.getByRole('form', { name: 'Formulario de nueva nota interna' })).toBeTruthy()
    expect(screen.getByLabelText('Título (opcional)').getAttribute('aria-describedby')).toBe(
      'lead-note-title-help',
    )
    expect(screen.getByLabelText('Contenido *').getAttribute('aria-describedby')).toBe(
      'lead-note-content-help',
    )
    expect(screen.getByLabelText('Contenido *').hasAttribute('required')).toBe(true)
  })

  it('uses a full-width task table and opens a form linked to the Lead', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <LeadTasksTable
          tasks={[]}
          memberNames={new Map()}
          pending={false}
          loading={false}
          onComplete={vi.fn()}
          createDialog={
            <LeadTaskCreateDialog
              reference="OP-2026-0008"
              defaultAssigneeId="member-1"
              members={[{ id: 'member-1', nombre: 'Ana Torregrosa' }]}
              labels={[]}
              titleTemplates={[]}
              pending={false}
              onCreate={onCreate}
            />
          }
        />
      </QueryClientProvider>,
    )

    expect(screen.getByText('Todavía no hay tareas vinculadas a este Lead.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }))
    expect(screen.getByText('Quedará vinculada a OP-2026-0008.')).toBeTruthy()
    expect(screen.getByLabelText('Título *')).toBeTruthy()
    expect(screen.getByLabelText('Encargo')).toBeTruthy()
    expect(screen.queryByLabelText('Mensaje inicial')).toBeNull()

    fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Llamar al cliente' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          titulo: 'Llamar al cliente',
          asignadoId: 'member-1',
          tipo: 'Tarea',
          venceEn: expect.any(String),
        }),
      ),
    )
  })

  it('opens the selected task details and gives priority a clear visual indicator', () => {
    const task = {
      id: 'task-1',
      titulo: 'Llamar al contacto',
      descripcion: 'Confirmar el alcance completo de la consulta.',
      estado: 'Pendiente',
      prioridad: 'Media',
      critico: false,
      asignadoId: 'member-1',
      venceEn: null,
    } as TareaPersistida
    render(
      <LeadTasksTable
        tasks={[task]}
        memberNames={new Map([['member-1', 'Ana Torregrosa']])}
        pending={false}
        loading={false}
        onComplete={vi.fn()}
        createDialog={null}
      />,
    )

    expect(screen.getByLabelText('Prioridad Media').className).toContain('bg-warning/10')
    fireEvent.click(
      screen.getByRole('button', { name: 'Ver detalles de la tarea: Llamar al contacto' }),
    )

    expect(screen.getByRole('dialog', { name: 'Ficha completa de tarea' })).toBeTruthy()
    expect(screen.getByText('Detalle de la tarea task-1')).toBeTruthy()
  })

  it('opens dedicated accessible communication forms and saves their multiline summaries', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    render(<LeadCommunicationDialogs reference="OP-2026-0008" pending={false} onSave={onSave} />)

    expect(screen.getByRole('button', { name: 'Nuevo email' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Registrar llamada' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nueva reunión' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Registrar llamada' }))
    const summary = screen.getByLabelText('Resumen de la llamada *')
    expect(summary.tagName).toBe('TEXTAREA')
    expect(summary.getAttribute('aria-describedby')).toBe(
      'lead-communication-phone_call-summary-help',
    )
    fireEvent.change(summary, { target: { value: 'Confirma que enviará la documentación.' } })
    fireEvent.change(screen.getByLabelText('Siguiente paso'), {
      target: { value: 'Revisar los documentos recibidos.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar llamada' }))

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        'phone_call',
        'Resumen: Confirma que enviará la documentación.\nSiguiente paso: Revisar los documentos recibidos.',
      ),
    )
  })

  it('opens the pending appointment only after the call has been recorded', async () => {
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(new Error('Save failed'))
      .mockResolvedValue(undefined)
    const onOpenPendingMeeting = vi.fn()
    render(
      <LeadCommunicationDialogs
        reference="OP-2026-0008"
        pending={false}
        onSave={onSave}
        onOpenPendingMeeting={onOpenPendingMeeting}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Registrar llamada' }))
    const summary = screen.getByLabelText('Resumen de la llamada *') as HTMLTextAreaElement
    fireEvent.change(summary, { target: { value: 'Disponibilidad para la primera cita.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar e ir a la cita' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(summary.value).toBe('Disponibilidad para la primera cita.')
    expect(onOpenPendingMeeting).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Guardar e ir a la cita' }))
    await waitFor(() => expect(onOpenPendingMeeting).toHaveBeenCalledTimes(1))
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('presents the Lead history as a dated vertical timeline', () => {
    const { container } = render(
      <LeadHistoryTimeline
        events={[
          {
            id: 'event-1',
            tipo: 'communication_logged',
            datos: { summary: 'Llamada de seguimiento registrada.' },
            creadoEn: '2026-08-06T10:30:00.000Z',
            autorId: 'member-1',
          },
          {
            id: 'event-2',
            tipo: 'stage_changed',
            datos: { from: 'entry', to: 'qualification' },
            creadoEn: '2026-08-07T09:00:00.000Z',
            autorId: null,
          },
        ]}
        loading={false}
        memberNames={new Map([['member-1', 'Ana Torregrosa']])}
      />,
    )

    expect(screen.getByRole('list')).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(container.querySelectorAll('time')).toHaveLength(2)
    const markers = container.querySelectorAll('span.bg-primary')
    expect(markers).toHaveLength(2)
    expect([...markers].every((marker) => marker.className.includes('start-0'))).toBe(true)
    expect([...markers].every((marker) => !marker.className.includes('-start-'))).toBe(true)
    expect(screen.getByText('Comunicación · Llamada de seguimiento registrada.')).toBeTruthy()
    expect(screen.getByText('Ana Torregrosa')).toBeTruthy()
    expect(screen.getByText('Sistema')).toBeTruthy()
  })
})
