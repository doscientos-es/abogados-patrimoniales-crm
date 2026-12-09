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

type PotentialDuplicate = State &
  Pick<TareaPersistida, 'id' | 'expedienteId' | 'oportunidadId' | 'lineaId' | 'tipo' | 'titulo'> & {
    asignadoId?: string | null
  }

function duplicateScope(task: PotentialDuplicate) {
  return task.expedienteId
    ? `case:${task.expedienteId}`
    : task.oportunidadId
      ? `lead:${task.oportunidadId}`
      : `personal:${task.asignadoId ?? 'sin-asignar'}`
}

const titleKey = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

/** Advisory only: never prevents creation or guesses which actor originated a task. */
export function findPotentialTaskDuplicates(
  task: PotentialDuplicate,
  candidates: PotentialDuplicate[],
) {
  const scope = duplicateScope(task)
  const title = titleKey(task.titulo)
  if (!title || !isOpenTask(task)) return []

  return candidates.filter(
    (candidate) =>
      candidate.id !== task.id &&
      isOpenTask(candidate) &&
      candidate.tipo === task.tipo &&
      duplicateScope(candidate) === scope &&
      candidate.lineaId === task.lineaId &&
      titleKey(candidate.titulo) === title,
  )
}
