import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { TaskInboxItemRow } from '@/shared/infrastructure/supabase'

import { TaskInbox } from './task-inbox'

const capture: TaskInboxItemRow = {
  id: 'inbox-item-1',
  firm_id: 'firm-1',
  user_id: 'me',
  task_id: null,
  capture_text: 'Revisar la documentación.',
  capture_notes: '',
  capture_due_on: '2026-12-09',
  resolved_at: null,
  resolved_task_id: null,
  resolved_kind: null,
  stage: 'inbox',
  position: 0,
  created_at: '2026-09-20T09:00:00.000Z',
  updated_at: '2026-09-20T09:00:00.000Z',
}

const options = {
  cases: [{ id: 'case-1', label: 'EXP-1 · Asunto' }],
  leads: [{ id: 'lead-1', label: 'Lead: ACME' }],
  colleagues: [{ id: 'peer', label: 'Otra persona' }],
  viewerId: 'me',
  pending: false,
  onCapture: vi.fn(),
  onMove: vi.fn(),
  onRoute: vi.fn(),
  onResolve: vi.fn(),
  defaultOpen: true,
}

describe('TaskInbox', () => {
  it('solo muestra capturas sin ficha ni resolver y conserva las etapas históricas en tres columnas', () => {
    render(
      <TaskInbox
        {...options}
        items={[
          capture,
          { ...capture, id: 'later', stage: 'weekly_review', capture_text: 'Revisar facturas' },
          { ...capture, id: 'linked', task_id: 'task-1', capture_text: 'Tarea de expediente' },
          {
            ...capture,
            id: 'resolved',
            resolved_at: '2026-12-09T08:30:00Z',
            capture_text: 'Ya delegada',
          },
        ]}
      />,
    )
    expect(screen.getAllByTestId(/task-inbox-stage-/)).toHaveLength(3)
    expect(
      within(screen.getByTestId('task-inbox-stage-later')).getByText('Revisar facturas'),
    ).toBeTruthy()
    expect(screen.queryByText('Tarea de expediente')).toBeNull()
    expect(screen.queryByText('Ya delegada')).toBeNull()
  })

  it('mueve una captura con arrastre sin cambiar una tarea', () => {
    const onMove = vi.fn().mockResolvedValue(undefined)
    const setData = vi.fn()
    const dataTransfer = {
      effectAllowed: '',
      getData: vi.fn(() => capture.id),
      setData,
    } as unknown as DataTransfer
    render(<TaskInbox {...options} items={[capture]} onMove={onMove} />)
    const dragHandle = screen.getByRole('button', {
      name: 'Arrastrar entrada Revisar la documentación.',
    })
    const later = screen.getByTestId('task-inbox-stage-later')
    fireEvent.dragStart(dragHandle, { dataTransfer })
    fireEvent.dragOver(later, { dataTransfer })
    fireEvent.drop(later, { dataTransfer })
    expect(setData).toHaveBeenCalledWith('text/plain', capture.id)
    expect(onMove).toHaveBeenCalledWith(capture.id, 'later')
  })

  it('mantiene la captura y los campos en caso de fallo al delegar', async () => {
    const onRoute = vi.fn().mockRejectedValue(new Error('El expediente ya no está disponible.'))
    render(<TaskInbox {...options} items={[capture]} onRoute={onRoute} />)
    fireEvent.click(screen.getByRole('button', { name: /^Delegar$/ }))
    fireEvent.change(screen.getByLabelText('Expediente'), { target: { value: 'case-1' } })
    fireEvent.change(screen.getByLabelText('Asignar a'), { target: { value: 'peer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delegar tarea' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'El expediente ya no está disponible.',
    )
    expect(screen.getByLabelText('Asignar a')).toHaveProperty('value', 'peer')
    expect(onRoute).toHaveBeenCalledWith({
      itemId: capture.id,
      caseId: 'case-1',
      assigneeId: 'peer',
      dueOn: '2026-12-09',
      opportunityId: null,
    })
  })

  it('pasa una captura a un lead sin expediente', async () => {
    const onRoute = vi.fn().mockResolvedValue(undefined)
    render(<TaskInbox {...options} items={[capture]} onRoute={onRoute} />)
    fireEvent.click(screen.getByRole('button', { name: /^Pasar a tarea$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Lead' }))
    fireEvent.change(screen.getByLabelText('Lead'), { target: { value: 'lead-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    expect(onRoute).toHaveBeenCalledWith({
      itemId: capture.id,
      caseId: null,
      assigneeId: 'me',
      dueOn: '2026-12-09',
      opportunityId: 'lead-1',
    })
  })

  it('pasa una captura a tarea personal sin expediente ni lead', async () => {
    const onRoute = vi.fn().mockResolvedValue(undefined)
    render(<TaskInbox {...options} items={[capture]} onRoute={onRoute} />)
    fireEvent.click(screen.getByRole('button', { name: /^Pasar a tarea$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Personal' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear tarea' }))
    expect(onRoute).toHaveBeenCalledWith({
      itemId: capture.id,
      caseId: null,
      assigneeId: 'me',
      dueOn: '2026-12-09',
      opportunityId: null,
    })
  })

  it('completa o descarta una captura desde la tarjeta', async () => {
    const onResolve = vi.fn().mockResolvedValue(undefined)
    render(<TaskInbox {...options} items={[capture]} onResolve={onResolve} />)
    fireEvent.click(screen.getByRole('button', { name: /^Completar$/ }))
    expect(onResolve).toHaveBeenCalledWith({ itemId: capture.id, resolution: 'completed' })
    fireEvent.click(screen.getByRole('button', { name: /^Descartar$/ }))
    expect(onResolve).toHaveBeenCalledWith({ itemId: capture.id, resolution: 'discarded' })
  })
})
