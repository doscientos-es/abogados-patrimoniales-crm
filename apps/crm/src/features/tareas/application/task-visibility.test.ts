import { describe, expect, it } from 'vitest'

import {
  findPotentialTaskDuplicates,
  isVisibleNextAction,
  needsDeadlineValidation,
} from './task-visibility'

describe('task presentation', () => {
  it('keeps a proposed legal deadline visible after the task has been completed', () => {
    const task = { tipo: 'Plazo', validacion: 'Propuesto', estado: 'Completada' } as const
    expect(needsDeadlineValidation(task)).toBe(true)
    expect(needsDeadlineValidation({ ...task, validacion: 'Validado' })).toBe(false)
    expect(needsDeadlineValidation({ ...task, estado: 'Cancelada' })).toBe(false)
  })

  it('only warns about open tasks of the same kind in the same record and line', () => {
    const task = {
      id: 'current',
      tipo: 'Tarea',
      estado: 'Pendiente',
      expedienteId: 'case-1',
      oportunidadId: null,
      lineaId: 'line-1',
      titulo: 'Preparar  proforma',
    } as const
    const candidates = [
      { ...task, id: 'actual-duplicate', titulo: ' PREPARAR proforma ' },
      { ...task, id: 'other-case', expedienteId: 'case-2' },
      { ...task, id: 'other-line', lineaId: null },
      { ...task, id: 'other-kind', tipo: 'Plazo' as const },
      { ...task, id: 'already-complete', estado: 'Completada' as const },
      task,
    ]
    expect(findPotentialTaskDuplicates(task, candidates).map(({ id }) => id)).toEqual([
      'actual-duplicate',
    ])
  })

  it('scopes personal duplicates by assignee, never by record', () => {
    const task = {
      id: 'current',
      tipo: 'Tarea',
      estado: 'Pendiente',
      expedienteId: null,
      oportunidadId: null,
      lineaId: null,
      titulo: 'Llamar al banco',
      asignadoId: 'me',
    } as const
    const candidates = [
      { ...task, id: 'same-person', titulo: ' llamar al banco ' },
      { ...task, id: 'other-person', asignadoId: 'peer' },
      { ...task, id: 'unassigned', asignadoId: null },
      { ...task, id: 'linked-case', expedienteId: 'case-1' },
      task,
    ]
    expect(findPotentialTaskDuplicates(task, candidates).map(({ id }) => id)).toEqual([
      'same-person',
    ])
  })

  it('never promotes a blocked or waiting task into the next-action slot', () => {
    const task = { estado: 'Pendiente', bloqueada: false, esSiguienteAccion: true } as const
    expect(isVisibleNextAction(task)).toBe(true)
    expect(isVisibleNextAction({ ...task, bloqueada: true })).toBe(false)
    expect(isVisibleNextAction({ ...task, estado: 'En espera' })).toBe(false)
  })
})
