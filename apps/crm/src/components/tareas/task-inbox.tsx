import { ChevronRight, GripVertical, Inbox, Plus } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
import {
  madridCalendarDate,
  PERSONAL_INBOX_STAGES,
  personalInboxStage,
  visiblePersonalCaptures,
  type PersonalInboxStage,
  type RoutePersonalCaptureInput,
} from '@/features/tareas/application/personal-inbox'
import type { TaskInboxItemRow } from '@/shared/infrastructure/supabase'

type Option = { id: string; label: string }
type RouteRequest = { item: TaskInboxItemRow; action: 'link' | 'delegate' }
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'No se pudo completar la operación. Inténtalo de nuevo.'
const fieldValue = (data: FormData, key: string) => {
  const value = data.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

export function TaskInbox({
  items,
  cases,
  colleagues,
  viewerId,
  pending,
  onCapture,
  onMove,
  onRoute,
  defaultOpen = false,
}: {
  items: TaskInboxItemRow[]
  cases: Option[]
  colleagues: Option[]
  viewerId: string
  pending: boolean
  onCapture: (captureText: string) => Promise<void>
  onMove: (itemId: string, stage: PersonalInboxStage) => Promise<void>
  onRoute: (input: RoutePersonalCaptureInput) => Promise<void>
  defaultOpen?: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(defaultOpen)
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null)
  const [captureOpen, setCaptureOpen] = useState(false)
  const [route, setRoute] = useState<RouteRequest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const captures = visiblePersonalCaptures(items)
  const delegable = colleagues.filter((option) => option.id !== viewerId)

  async function submitCapture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const text = fieldValue(new FormData(form), 'capture')
    if (!text || pending) return
    setError(null)
    try {
      await onCapture(text)
      form.reset()
      setCaptureOpen(false)
      setOpen(true)
    } catch (reason) {
      setError(errorText(reason))
    }
  }

  async function submitRoute(event: FormEvent<HTMLFormElement>, request: RouteRequest) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const caseId = fieldValue(data, 'case')
    const assigneeId = request.action === 'link' ? viewerId : fieldValue(data, 'assignee')
    const dueOn = fieldValue(data, 'dueOn')
    if (!caseId || !assigneeId || !dueOn) return
    setError(null)
    try {
      await onRoute({ itemId: request.item.id, caseId, assigneeId, dueOn })
      setRoute(null)
    } catch (reason) {
      setError(errorText(reason))
    }
  }

  function startRoute(item: TaskInboxItemRow, action: RouteRequest['action']) {
    setError(null)
    setRoute({ item, action })
  }

  return (
    <section className="space-y-3" aria-label="Inbox personal">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-board`}
            onClick={() => setOpen((current) => !current)}
            className="focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2"
          >
            <ChevronRight
              className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
              aria-hidden="true"
            />
            <Inbox className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-semibold">Inbox personal</span>
            <Badge variant="secondary">{captures.length}</Badge>
          </button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setError(null)
              setCaptureOpen(true)
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Captura rápida
          </Button>
        </CardContent>
      </Card>
      <Dialog
        open={captureOpen}
        onOpenChange={(next) => {
          if (!pending) setCaptureOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <form className="space-y-4" onSubmit={(event) => void submitCapture(event)}>
            <DialogHeader>
              <DialogTitle>Captura rápida</DialogTitle>
              <DialogDescription>
                Solo la verás tú hasta que la pases a un expediente o la delegues.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-capture`}>Qué hay que hacer</Label>
              <Input
                id={`${id}-capture`}
                name="capture"
                required
                maxLength={240}
                placeholder="Anota algo…"
              />
            </div>
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setCaptureOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                Capturar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <p id={`${id}-drag-help`} className="sr-only">
        Arrastra una captura a otra columna o utiliza su selector.
      </p>
      <div id={`${id}-board`} hidden={!open}>
        <div className="grid gap-3 md:grid-cols-3">
          {PERSONAL_INBOX_STAGES.map(([stage, label]) => {
            const stageItems = captures.filter((item) => personalInboxStage(item.stage) === stage)
            return (
              <section
                key={stage}
                aria-label={label}
                data-testid={`task-inbox-stage-${stage}`}
                onDragOver={(event) => {
                  if (!pending && draggedItemId) event.preventDefault()
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const itemId = event.dataTransfer.getData('text/plain')
                  setDraggedItemId(null)
                  if (
                    !pending &&
                    captures.some(
                      (item) => item.id === itemId && personalInboxStage(item.stage) !== stage,
                    )
                  ) {
                    void onMove(itemId, stage)
                  }
                }}
                className="border-border/70 bg-muted/40 min-w-0 space-y-2 rounded-lg border p-3"
              >
                <header className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{label}</h3>
                  <Badge variant="secondary">{stageItems.length}</Badge>
                </header>
                {stageItems.map((item) => (
                  <article
                    key={item.id}
                    className={`bg-background min-w-0 space-y-2 rounded-md border p-2.5 text-sm ${draggedItemId === item.id ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-start gap-1">
                      <button
                        type="button"
                        draggable={!pending}
                        disabled={pending}
                        aria-label={`Arrastrar entrada ${item.capture_text}`}
                        aria-describedby={`${id}-drag-help`}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData('text/plain', item.id)
                          setDraggedItemId(item.id)
                        }}
                        onDragEnd={() => setDraggedItemId(null)}
                        className="text-muted-foreground flex h-6 w-6 shrink-0 cursor-grab items-center justify-center"
                      >
                        <GripVertical className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <p className="min-w-0 flex-1 py-0.5 break-words">{item.capture_text}</p>
                    </div>
                    {item.capture_due_on ? (
                      <p className="text-muted-foreground text-xs">
                        Fecha:{' '}
                        <time dateTime={item.capture_due_on}>
                          {item.capture_due_on.split('-').reverse().join('/')}
                        </time>
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => startRoute(item, 'link')}
                      >
                        Pasar a expediente
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => startRoute(item, 'delegate')}
                      >
                        Delegar
                      </Button>
                    </div>
                    <select
                      aria-label={`Mover ${item.capture_text} del Inbox`}
                      value={stage}
                      disabled={pending}
                      onChange={(event) => {
                        const next = PERSONAL_INBOX_STAGES.find(
                          ([value]) => value === event.target.value,
                        )
                        if (next && next[0] !== stage) void onMove(item.id, next[0])
                      }}
                      className="border-input bg-background text-muted-foreground h-8 w-full rounded-md border px-2 text-xs"
                    >
                      {PERSONAL_INBOX_STAGES.map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </article>
                ))}
                {!stageItems.length ? (
                  <p className="text-muted-foreground text-xs">No hay capturas.</p>
                ) : null}
              </section>
            )
          })}
        </div>
      </div>
      <Dialog
        open={Boolean(route)}
        onOpenChange={(next) => {
          if (!next && !pending) setRoute(null)
        }}
      >
        {route ? (
          <DialogContent className="sm:max-w-lg">
            <form
              key={`${route.item.id}-${route.action}`}
              className="space-y-4"
              onSubmit={(event) => void submitRoute(event, route)}
            >
              <DialogHeader>
                <DialogTitle>
                  {route.action === 'link' ? 'Pasar a expediente' : 'Delegar captura'}
                </DialogTitle>
                <DialogDescription>
                  «{route.item.capture_text}» se convertirá en una tarea y saldrá de tu Inbox.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-case`}>Expediente</Label>
                <select
                  id={`${id}-case`}
                  name="case"
                  required
                  defaultValue=""
                  className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                >
                  <option value="">Selecciona un expediente</option>
                  {cases.map(({ id: value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              {route.action === 'delegate' ? (
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-assignee`}>Asignar a</Label>
                  <select
                    id={`${id}-assignee`}
                    name="assignee"
                    required
                    defaultValue=""
                    className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                  >
                    <option value="">Selecciona una persona</option>
                    {delegable.map(({ id: value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-due`}>Fecha</Label>
                <Input
                  id={`${id}-due`}
                  name="dueOn"
                  type="date"
                  defaultValue={route.item.capture_due_on ?? madridCalendarDate()}
                  required
                />
              </div>
              {error ? (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setRoute(null)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={
                    pending || !cases.length || (route.action === 'delegate' && !delegable.length)
                  }
                >
                  {route.action === 'link' ? 'Crear en expediente' : 'Delegar tarea'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  )
}
