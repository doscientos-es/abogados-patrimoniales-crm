import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TareaPersistida } from '@/features/tareas'

const { fixtures } = vi.hoisted(() => ({
  fixtures: [
    { id: 'late', titulo: 'Pedir copia de la escritura', venceEn: '2025-01-15T10:00:00Z' },
    { id: 'active', titulo: 'Concertar primera cita', venceEn: null },
    { id: 'closed', titulo: 'Registrar contacto inicial', estado: 'Completada' },
  ].map((task) => ({
    estado: 'Pendiente',
    descripcion: '',
    tipo: 'Tarea',
    prioridad: 'Media',
    asignadoId: 'secretaria',
    expedienteId: null,
    oportunidadId: 'lead-1',
    etiquetas: [],
    subtareas: [],
    reunion: {},
    ...task,
  })) as unknown as TareaPersistida[],
}))

vi.mock('@/features/auth', () => ({
  useAuthSession: () => ({ status: 'signed-in', user: { id: 'secretaria' } }),
  useActiveMembership: () => ({ data: { firmId: 'firm-1', role: 'paralegal' } }),
}))

vi.mock('@/features/crm', () => ({
  useMiembrosDespacho: () => ({ data: [{ id: 'secretaria', nombre: 'Secretaría' }] }),
  useOportunidades: () => ({ data: [{ id: 'lead-1', titulo: 'Planificación patrimonial' }] }),
}))

vi.mock('@/features/expedientes', () => ({
  useExpedientesPersistentes: () => ({ data: [] }),
}))

vi.mock('@/features/onboarding', () => ({
  useOnboardings: () => ({ data: [] }),
}))

vi.mock('@/features/tareas', async (original) => {
  const mutation = () => ({ isPending: false, mutateAsync: vi.fn() })
  return {
    ...(await original()),
    useTareasPersistentes: () => ({ data: fixtures }),
    useEtiquetasTarea: () => ({ data: [] }),
    useInboxTareas: () => ({ data: [] }),
    useCambiarEstadoTarea: mutation,
    useCapturarInboxTarea: mutation,
    useCrearTarea: mutation,
    useEditarTarea: mutation,
    useEnrutarCapturaPersonal: mutation,
    useMoverInboxTarea: mutation,
    usePonerTareaEnEspera: mutation,
    useReordenarTableroTareas: mutation,
    useResolverCapturaPersonal: mutation,
    useValidarPlazo: mutation,
  }
})

vi.mock('@/components/tareas/task-create-dialog', () => ({
  TaskCreateDialog: () => <button type="button">Nueva tarea</button>,
  specialMeetingCreationIssue: vi.fn(),
  taskLabelClass: () => '',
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
      <div>
        <p>Detalle de {taskId}</p>
        <button type="button" onClick={() => onOpenChange(false)}>
          Volver a la lista
        </button>
      </div>
    ) : null,
}))

import { TaskWorkspace } from './task-workspace'

afterEach(cleanup)

describe('TaskWorkspace', () => {
  it('shows each active task once and keeps the search on returning from its detail or the inbox', () => {
    render(<TaskWorkspace />)
    const list = screen.getByRole('region', { name: 'Lista de tareas' })
    expect(within(list).getAllByText('Pedir copia de la escritura')).toHaveLength(1)
    expect(screen.queryByText('Registrar contacto inicial')).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar tareas y plazos' }), {
      target: { value: 'concertar' },
    })
    expect(screen.queryByText('Pedir copia de la escritura')).toBeNull()
    fireEvent.click(within(list).getByRole('button', { name: /Concertar primera cita/ }))
    expect(screen.getByText('Detalle de active')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la lista' }))

    const view = screen.getByRole('combobox', { name: 'Vista de tareas' })
    fireEvent.change(view, { target: { value: 'inbox' } })
    expect(screen.getByRole('heading', { name: 'Capturas personales' })).toBeTruthy()
    fireEvent.change(view, { target: { value: 'list' } })
    expect(screen.queryByText('Pedir copia de la escritura')).toBeNull()
    expect(screen.getByText('Concertar primera cita')).toBeTruthy()
  })

  it('keeps state filters in the filter panel and can surface completed tasks', () => {
    render(<TaskWorkspace />)
    expect(screen.queryByRole('combobox', { name: 'Estado' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }))
    const status = screen.getByRole('combobox', { name: 'Estado' })
    fireEvent.change(status, { target: { value: 'Completada' } })
    expect(screen.getByText('Registrar contacto inicial')).toBeTruthy()
    expect(screen.queryByText('Concertar primera cita')).toBeNull()
  })

  it('can isolate overdue work with a visible reset and clears it without changing scope', () => {
    render(<TaskWorkspace />)
    fireEvent.click(screen.getByRole('button', { name: 'Vencidas 1' }))
    const list = screen.getByRole('region', { name: 'Lista de tareas' })
    expect(within(list).getByText('Pedir copia de la escritura')).toBeTruthy()
    expect(within(list).queryByText('Concertar primera cita')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtro Vencidas' }))
    expect(within(list).getByText('Concertar primera cita')).toBeTruthy()
    expect(
      (screen.getByRole('combobox', { name: 'Ámbito de tareas' }) as HTMLSelectElement).value,
    ).toBe('mine')
  })
})
