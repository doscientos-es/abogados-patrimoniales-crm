import type { TareaPersistida } from './task-types'

type State = Pick<TareaPersistida, 'estado'>
type Deadline = State & Pick<TareaPersistida, 'tipo' | 'validacion'>
type NextAction = State & Pick<TareaPersistida, 'esSiguienteAccion' | 'bloqueada'>

export const isOpenTask = ({ estado }: State) => estado !== 'Completada' && estado !== 'Cancelada'

export const isVisibleNextAction = ({ estado, esSiguienteAccion, bloqueada }: NextAction) =>
  esSiguienteAccion && !bloqueada && (estado === 'Pendiente' || estado === 'En curso')

// The legal review is independent of task completion. A completed task can still have a proposed deadline.
export const needsDeadlineValidation = ({ tipo, estado, validacion }: Deadline) =>
  tipo === 'Plazo' && estado !== 'Cancelada' && validacion === 'Propuesto'
