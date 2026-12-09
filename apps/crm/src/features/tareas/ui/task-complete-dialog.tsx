import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type {
  CompletarTareaInput,
  RelevanciaTarea,
  TareaPersistida,
} from '@/features/tareas/application/task-types'

const RELEVANCE = [
  { value: 'normal', label: 'Normal' },
  { value: 'activity', label: 'Actuación' },
  { value: 'milestone', label: 'Hito' },
] as const

const field = (data: FormData, name: string) => {
  const value = data.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

const todayInMadrid = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

type CompletionFormProps = {
  task: TareaPersistida
  memberNames: ReadonlyMap<string, string>
  currentUserId: string | undefined
  pending: boolean
  onSubmit: (input: CompletarTareaInput) => void
}

export function TaskCompleteDialog({
  open,
  onOpenChange,
  ...props
}: CompletionFormProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={(value) => !props.pending && onOpenChange(value)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Completar tarea</DialogTitle>
          <DialogDescription>{props.task.titulo}</DialogDescription>
        </DialogHeader>
        {open ? <CompletionForm key={props.task.id} {...props} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function CompletionForm({
  task,
  memberNames,
  currentUserId,
  pending,
  onSubmit,
}: CompletionFormProps) {
  const [relevancia, setRelevancia] = useState<RelevanciaTarea>('normal')
  const [closeWithoutContinuation, setCloseWithoutContinuation] = useState(false)
  const [error, setError] = useState('')
  const pendingSubtasks = task.subtareas.filter((subtask) => !subtask.hecha)
  const canCopySubtasks = pendingSubtasks.some((subtask) => !subtask.convertidaEnId)
  const dueDate = todayInMadrid()
  const assignee = [task.asignadoId, currentUserId].find((id) => id && memberNames.has(id)) ?? ''

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const resultado = field(data, 'result')
    setError('')

    if (pendingSubtasks.length && !data.has('acknowledgeSubtasks')) {
      setError('Confirma que has revisado las subtareas pendientes.')
      return
    }
    if (relevancia !== 'normal' && !resultado) {
      setError('Anota el resultado de la actuación o el hito.')
      return
    }

    const input: CompletarTareaInput = { task, resultado, relevancia }
    if (!task.esSiguienteAccion) {
      onSubmit(input)
    } else if (closeWithoutContinuation) {
      onSubmit({ ...input, continuidad: 'close_without_continuity' })
    } else {
      const titulo = field(data, 'nextTitle')
      const asignadoId = field(data, 'nextAssignee')
      const fecha = field(data, 'nextDate')
      if (!titulo || titulo.length > 240 || !memberNames.has(asignadoId) || !fecha) {
        setError('Indica qué se hará, quién lo hará y la fecha.')
        return
      }
      onSubmit({
        ...input,
        continuidad:
          canCopySubtasks && data.has('copySubtasks')
            ? 'create_next_task_with_subtasks'
            : 'create_next_task',
        siguiente: { titulo, asignadoId, fecha },
      })
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <fieldset className="space-y-2" disabled={pending}>
        <legend className="text-sm font-medium">Relevancia</legend>
        <div className="flex flex-wrap gap-2">
          {RELEVANCE.map((option) => (
            <label key={option.value} className="cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name="relevance"
                value={option.value}
                checked={relevancia === option.value}
                onChange={() => setRelevancia(option.value)}
              />
              <span className="border-input peer-checked:border-primary peer-checked:bg-primary/10 peer-focus-visible:ring-ring inline-flex min-h-9 items-center rounded-md border px-3 text-sm peer-focus-visible:ring-2">
                {option.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Label>
        Resultado{relevancia === 'normal' ? ' (opcional)' : ''}
        <Textarea name="result" required={relevancia !== 'normal'} disabled={pending} />
      </Label>
      {pendingSubtasks.length ? (
        <div className="space-y-2 rounded-md border p-3 text-sm">
          <p>Hay subtareas pendientes:</p>
          <ul className="list-inside list-disc">
            {pendingSubtasks.map((subtask) => (
              <li key={subtask.id}>
                {subtask.texto}
                {subtask.convertidaEnId ? ' (convertida en tarea)' : ''}
              </li>
            ))}
          </ul>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="acknowledgeSubtasks" required disabled={pending} />
            <span>He revisado las subtareas pendientes.</span>
          </label>
        </div>
      ) : null}
      {task.esSiguienteAccion ? (
        <fieldset className="space-y-3 rounded-md border p-3" disabled={pending}>
          <legend className="px-1 text-sm font-medium">Siguiente acción</legend>
          {!closeWithoutContinuation ? (
            <div className="space-y-3">
              <Label>
                Qué hay que hacer
                <Input name="nextTitle" maxLength={240} required />
              </Label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Label>
                  Quién
                  <select
                    className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    name="nextAssignee"
                    defaultValue={assignee}
                    required
                  >
                    <option value="">Selecciona un responsable</option>
                    {Array.from(memberNames, ([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Label>
                <Label>
                  Fecha
                  <Input type="date" name="nextDate" defaultValue={dueDate} required />
                </Label>
              </div>
              {canCopySubtasks ? (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="copySubtasks" />
                  <span>Copiar las subtareas pendientes que no se han convertido en tareas.</span>
                </label>
              ) : null}
            </div>
          ) : null}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={closeWithoutContinuation}
              onChange={(event) => setCloseWithoutContinuation(event.currentTarget.checked)}
            />
            <span>Cerrar sin continuidad</span>
          </label>
        </fieldset>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? 'Guardando…' : 'Completar'}
        </Button>
      </DialogFooter>
    </form>
  )
}
