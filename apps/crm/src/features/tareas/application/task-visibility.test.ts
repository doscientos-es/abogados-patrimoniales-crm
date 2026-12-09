import { describe, expect, it } from 'vitest'

import { isVisibleNextAction, needsDeadlineValidation } from './task-visibility'

describe('task presentation', () => {
  it('keeps a proposed legal deadline visible after the task has been completed', () => {
    const task = { tipo: 'Plazo', validacion: 'Propuesto', estado: 'Completada' } as const
    expect(needsDeadlineValidation(task)).toBe(true)
    expect(needsDeadlineValidation({ ...task, validacion: 'Validado' })).toBe(false)
    expect(needsDeadlineValidation({ ...task, estado: 'Cancelada' })).toBe(false)
  })

  it('never promotes a blocked or waiting task into the next-action slot', () => {
    const task = { estado: 'Pendiente', bloqueada: false, esSiguienteAccion: true } as const
    expect(isVisibleNextAction(task)).toBe(true)
    expect(isVisibleNextAction({ ...task, bloqueada: true })).toBe(false)
    expect(isVisibleNextAction({ ...task, estado: 'En espera' })).toBe(false)
  })
})
