import { PopoverContent, PopoverTrigger } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'
import {
  BellRing,
  BriefcaseBusiness,
  CalendarDays,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  GripVertical,
  Link2,
  Search,
  ShieldAlert,
  Milestone,
  SlidersHorizontal,
  Star,
  Tag,
  X,
} from 'lucide-react'
import { useMemo, useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { PendingPanel, SectionHeader } from '@/components/common'
import {
  specialMeetingCreationIssue,
  TaskCreateDialog,
  taskLabelClass,
} from '@/components/tareas/task-create-dialog'
import { TaskHoldDialog } from '@/components/tareas/task-hold-dialog'
import { TaskInbox } from '@/components/tareas/task-inbox'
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
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useMiembrosDespacho, useOportunidades } from '@/features/crm'
import { useExpedientesPersistentes } from '@/features/expedientes'
import { useOnboardings } from '@/features/onboarding'
import {
  RELEVANCIA_TAREA_LABELS,
  useCambiarEstadoTarea,
  useCapturarInboxTarea,
  useCrearTarea,
  useEditarTarea,
  useEnrutarCapturaPersonal,
  useEtiquetasTarea,
  useInboxTareas,
  useMoverInboxTarea,
  usePonerTareaEnEspera,
  useReordenarTableroTareas,
  useResolverCapturaPersonal,
  useTareasPersistentes,
  useValidarPlazo,
  type CrearTareaInput,
  type RelevanciaTarea,
  type TareaPersistida,
} from '@/features/tareas'
import {
  madridCalendarDate,
  type PersonalInboxStage,
} from '@/features/tareas/application/personal-inbox'
import {
  restoreTaskDescriptionMarkers,
  visibleTaskDescription,
} from '@/features/tareas/application/task-description'
import {
  isOpenTask,
  isVisibleNextAction,
  needsDeadlineValidation,
} from '@/features/tareas/application/task-visibility'
import { DeadlineValidationBanner } from '@/features/tareas/ui/deadline-validation-banner'
import { TaskDetailDialog } from '@/features/tareas/ui/task-detail-dialog'
import { isOverdue } from '@/shared/lib/time-status'
import { BoardScroller } from '@/shared/ui/board-scroller'

type TaskView = 'calendar' | 'kanban' | 'list' | 'inbox'
type TaskFilterStatus = 'all' | TareaPersistida['estado']
type TaskBoardColumnId = 'pending' | 'in-progress' | 'waiting'
type TaskScope = 'mine' | 'delegated' | 'all' | 'administration'
type QuickFilter = 'next' | 'overdue' | 'today' | 'week' | 'waiting' | 'unseen' | 'review'

const TASK_SCOPES = [
  ['mine', 'Mis tareas'],
  ['delegated', 'Delegadas'],
  ['all', 'Todas'],
  ['administration', 'Administración'],
] as const

const QUICK_FILTERS: ReadonlyArray<[QuickFilter, string]> = [
  ['next', 'Siguientes'],
  ['overdue', 'Vencidas'],
  ['today', 'Hoy'],
  ['week', 'Esta semana'],
  ['waiting', 'En espera'],
  ['unseen', 'Sin abrir'],
]

const AGENDA_WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const AGENDA_START_HOUR = 8
const AGENDA_END_HOUR = 20
const AGENDA_HOURS = Array.from(
  { length: AGENDA_END_HOUR - AGENDA_START_HOUR },
  (_, index) => index + AGENDA_START_HOUR,
)
const CALENDAR_HOUR_HEIGHT = 80
const CALENDAR_EVENT_DURATION_MINUTES = 50

export type CalendarEventLayout = {
  task: TareaPersistida
  top: number
  height: number
  column: number
  columnCount: number
}

const TASK_BOARD_COLUMNS: ReadonlyArray<{
  id: TaskBoardColumnId
  title: string
  description: string
}> = [
  { id: 'pending', title: 'Pendiente', description: 'Trabajo por iniciar' },
  { id: 'in-progress', title: 'En curso', description: 'Trabajo activo' },
  { id: 'waiting', title: 'En espera', description: 'Pendientes de una respuesta o revisión' },
]

const TASK_PRIORITY_CLASS: Record<TareaPersistida['prioridad'], string> = {
  Alta: 'border-destructive/30 bg-destructive/10 text-destructive',
  Media: 'border-warning/30 bg-warning/10 text-warning-foreground',
  Baja: 'border-border bg-secondary text-secondary-foreground',
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

function TaskIconHint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

const formatTaskDate = (value: string | null) => {
  if (!value) return 'Sin fecha'
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(new Date(value))
    .replace(',', '')
}

function taskDateValue(value: string | null) {
  const timestamp = value ? Date.parse(value) : Number.POSITIVE_INFINITY
  return Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : timestamp
}

export { specialMeetingCreationIssue }

/** Orden cronológico estable para que las acciones más próximas nunca queden ocultas. */
export function sortTasksForAgenda(tasks: TareaPersistida[]) {
  return [...tasks].sort((first, second) => {
    const dueDifference = taskDateValue(first.venceEn) - taskDateValue(second.venceEn)
    if (dueDifference) return dueDifference
    if (first.critico !== second.critico) return first.critico ? -1 : 1
    const priorityDifference =
      ({ Alta: 0, Media: 1, Baja: 2 }[first.prioridad] ?? 3) -
      ({ Alta: 0, Media: 1, Baja: 2 }[second.prioridad] ?? 3)
    if (priorityDifference) return priorityDifference
    return first.titulo.localeCompare(second.titulo, 'es')
  })
}

function weekStart(value: Date) {
  const date = new Date(value.getFullYear(), value.getMonth(), value.getDate())
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return date
}

function shiftWeek(value: Date, amount: number) {
  const date = new Date(value)
  date.setDate(date.getDate() + amount * 7)
  return date
}

/**
 * Quick-filter predicates, pure in `now` so the chip counts are testable.
 * Counts are always computed over the pre-quickFilter list (`filtered`):
 * activating a chip must not shrink the other chips' counts.
 */
export function matchesQuickFilter(task: TareaPersistida, filter: QuickFilter, now = new Date()) {
  if (filter === 'review') return needsDeadlineValidation(task)
  if (!isOpenTask(task)) return false
  const due = taskDateValue(task.venceEn)
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dayEnd = new Date(dayStart)
  dayEnd.setDate(dayEnd.getDate() + 1)
  const thisWeek = weekStart(now)
  const weekEnd = shiftWeek(thisWeek, 1)
  switch (filter) {
    case 'next':
      return isVisibleNextAction(task)
    case 'overdue':
      return isOverdue(task.venceEn, now.getTime())
    case 'today':
      return due >= dayStart.getTime() && due < dayEnd.getTime()
    case 'week':
      return due >= thisWeek.getTime() && due < weekEnd.getTime()
    case 'waiting':
      return task.estado === 'En espera'
    case 'unseen':
      return Boolean(task.asignadoId && !task.abiertaEn)
  }
}

/** Counts per quick filter over the given list (scoped, quick filter not applied). */
export function quickFilterCounts(tasks: TareaPersistida[], now = new Date()) {
  return Object.fromEntries(
    QUICK_FILTERS.map(([id]) => [
      id,
      tasks.filter((task) => matchesQuickFilter(task, id, now)).length,
    ]),
  ) as Record<QuickFilter, number>
}

/** Overdue tasks sorted for the agenda; computed in every view, including calendar. */
export function overdueTasksForAgenda(tasks: TareaPersistida[], now = new Date()) {
  return sortTasksForAgenda(tasks.filter((task) => matchesQuickFilter(task, 'overdue', now)))
}

/** The priority badge only shows for Alta: criticality drives calendar order, not the badge. */
export function showsPriorityBadge(task: TareaPersistida) {
  return task.prioridad === 'Alta'
}

function calendarDateKey(value: string) {
  const date = new Date(value)
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

export function calendarSlotHour(value: string) {
  const hour = new Date(value).getHours()
  return Math.min(Math.max(hour, AGENDA_START_HOUR), AGENDA_END_HOUR - 1)
}

/** Distribuye los eventos solapados en columnas, como una agenda semanal. */
export function layoutCalendarEvents(tasks: TareaPersistida[]): CalendarEventLayout[] {
  const startOfDay = AGENDA_START_HOUR * 60
  const endOfDay = AGENDA_END_HOUR * 60
  const events = tasks
    .filter((task): task is TareaPersistida & { venceEn: string } => Boolean(task.venceEn))
    .map((task) => {
      const date = new Date(task.venceEn)
      const minutes = date.getHours() * 60 + date.getMinutes()
      const start = Math.min(Math.max(minutes, startOfDay), endOfDay - 1)
      const reunion =
        task.reunion && typeof task.reunion === 'object' && !Array.isArray(task.reunion)
          ? task.reunion
          : {}
      const meetingStartsAt = reunion['startsAt']
      const meetingEndsAt = reunion['endsAt']
      const actualMeetingDuration =
        task.tipo === 'Evento' &&
        reunion['specialType'] === 'meeting' &&
        typeof meetingStartsAt === 'string' &&
        typeof meetingEndsAt === 'string'
          ? (Date.parse(meetingEndsAt) - Date.parse(meetingStartsAt)) / 60_000
          : Number.NaN
      const displayDuration =
        Number.isFinite(actualMeetingDuration) && actualMeetingDuration > 0
          ? Math.max(CALENDAR_EVENT_DURATION_MINUTES, Math.ceil(actualMeetingDuration))
          : CALENDAR_EVENT_DURATION_MINUTES
      const end = Math.min(start + displayDuration, endOfDay)
      return {
        task,
        start,
        end,
        height: Math.max(
          CALENDAR_EVENT_DURATION_MINUTES - 4,
          ((end - start) / 60) * CALENDAR_HOUR_HEIGHT - 4,
        ),
      }
    })
    .sort(
      (first, second) =>
        first.start - second.start || first.task.titulo.localeCompare(second.task.titulo, 'es'),
    )

  const layouts: Array<CalendarEventLayout & { end: number; group: number }> = []
  let group = -1
  let groupEnd = -1

  for (const event of events) {
    if (event.start >= groupEnd) {
      group += 1
      groupEnd = event.end
    } else {
      groupEnd = Math.max(groupEnd, event.end)
    }
    const occupiedColumns = new Set(
      layouts
        .filter((item) => item.group === group && item.end > event.start)
        .map((item) => item.column),
    )
    let column = 0
    while (occupiedColumns.has(column)) column += 1
    layouts.push({
      task: event.task,
      top: ((event.start - startOfDay) / 60) * CALENDAR_HOUR_HEIGHT,
      height: event.height,
      column,
      columnCount: 1,
      end: event.end,
      group,
    })
  }

  for (const item of layouts) {
    item.columnCount = Math.max(
      ...layouts
        .filter((candidate) => candidate.group === item.group)
        .map((candidate) => candidate.column + 1),
    )
  }
  return layouts.map(({ end: _end, group: _group, ...layout }) => layout)
}

export function taskBoardColumn(task: TareaPersistida): TaskBoardColumnId | null {
  if (task.estado === 'Pendiente') return 'pending'
  if (task.estado === 'En curso') return 'in-progress'
  if (task.estado === 'En espera') return 'waiting'
  return null
}

export function taskStatusForBoardColumn(
  column: TaskBoardColumnId,
): TareaPersistida['estado'] | null {
  if (column === 'pending') return 'Pendiente'
  if (column === 'in-progress') return 'En curso'
  return null
}

export function canMoveTaskInBoard(task: TareaPersistida, target: TaskBoardColumnId) {
  const current = taskBoardColumn(task)
  return Boolean(current && current !== target)
}

export function reorderTasksWithFilteredItems(completeOrder: string[], visibleOrder: string[]) {
  const visible = new Set(visibleOrder)
  let nextVisibleIndex = 0
  return completeOrder.map((id) => (visible.has(id) ? visibleOrder[nextVisibleIndex++] : id))
}

export function TaskWorkspace() {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const tasks = useTareasPersistentes(firmId)
  const labels = useEtiquetasTarea(firmId)
  const cases = useExpedientesPersistentes(firmId)
  const members = useMiembrosDespacho(firmId)
  const leads = useOportunidades(firmId)
  const onboardings = useOnboardings(firmId)
  const createTask = useCrearTarea(firmId)
  const change = useCambiarEstadoTarea(firmId)
  const hold = usePonerTareaEnEspera(firmId)
  const edit = useEditarTarea(firmId)
  const validate = useValidarPlazo(firmId)
  const inbox = useInboxTareas(firmId, session.user?.id)
  const captureInbox = useCapturarInboxTarea(firmId, session.user?.id)
  const moveInbox = useMoverInboxTarea(firmId, session.user?.id)
  const routeInbox = useEnrutarCapturaPersonal(firmId, session.user?.id)
  const resolveInbox = useResolverCapturaPersonal(firmId, session.user?.id)
  const reorderBoard = useReordenarTableroTareas(firmId)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | CrearTareaInput['tipo']>('all')
  const [priorityFilter, setPriorityFilter] = useState<'all' | TareaPersistida['prioridad']>('all')
  const [assigneeFilter, setAssigneeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<TaskFilterStatus>('all')
  const [labelFilter, setLabelFilter] = useState('all')
  const [relevanceFilter, setRelevanceFilter] = useState<
    'all' | Exclude<RelevanciaTarea, 'normal'>
  >('all')
  const [scope, setScope] = useState<TaskScope>('mine')
  const [quickFilter, setQuickFilter] = useState<QuickFilter | null>(null)
  const [view, setView] = useState<TaskView>('list')
  const [calendarWeek, setCalendarWeek] = useState(() => weekStart(new Date()))
  const [calendarEditTask, setCalendarEditTask] = useState<TareaPersistida | null>(null)
  const caseNames = useMemo(
    () =>
      new Map((cases.data ?? []).map((item) => [item.id, `${item.referencia} · ${item.titulo}`])),
    [cases.data],
  )
  const leadNames = useMemo(
    () => new Map((leads.data ?? []).map((lead) => [lead.id, lead.titulo])),
    [leads.data],
  )
  const memberNames = useMemo(
    () => new Map((members.data ?? []).map((member) => [member.id, member.nombre])),
    [members.data],
  )

  if (session.status === 'loading' || membership.isPending)
    return <PendingPanel title="Cargando agenda" description="Consultando el despacho…" />
  if (session.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel title="Agenda no disponible" description="Necesitas una membresía activa." />
    )
  if (
    tasks.isPending ||
    labels.isPending ||
    cases.isPending ||
    members.isPending ||
    inbox.isPending
  )
    return <PendingPanel title="Cargando agenda" description="Consultando tareas y plazos…" />
  if (tasks.isError || labels.isError || cases.isError || members.isError || inbox.isError)
    return (
      <PendingPanel
        title="No se pudo cargar la agenda"
        description="Reintenta en unos instantes."
      />
    )

  const canValidate = ['owner', 'admin', 'lawyer'].includes(membership.data?.role ?? '')
  const canEditTasks = membership.data?.role !== 'paralegal'
  const allTasks = tasks.data ?? []
  const now = new Date()
  const calendarEnd = shiftWeek(calendarWeek, 1)
  const matchesQuickFilterNow = (task: TareaPersistida, filter: QuickFilter) =>
    matchesQuickFilter(task, filter, now)
  const filtered = allTasks.filter((task) => {
    const searchable =
      `${task.titulo} ${task.descripcion} ${task.tipo} ${task.etiquetas.map((label) => label.nombre).join(' ')} ${caseNames.get(task.expedienteId ?? '') ?? ''} ${leadNames.get(task.oportunidadId ?? '') ?? ''}`.toLowerCase()
    const matchesStatus = statusFilter === 'all' || task.estado === statusFilter
    return (
      (scope === 'all' ||
        (scope === 'mine' && task.asignadoId === session.user?.id) ||
        (scope === 'delegated' &&
          task.creadaPorId === session.user?.id &&
          task.asignadoId !== session.user?.id) ||
        (scope === 'administration' &&
          ['owner', 'admin', 'lawyer'].includes(membership.data?.role ?? ''))) &&
      (!query.trim() || searchable.includes(query.trim().toLowerCase())) &&
      (typeFilter === 'all' || task.tipo === typeFilter) &&
      (priorityFilter === 'all' || task.prioridad === priorityFilter) &&
      (assigneeFilter === 'all' ||
        (assigneeFilter === '' ? !task.asignadoId : task.asignadoId === assigneeFilter)) &&
      (labelFilter === 'all' || task.etiquetas.some((label) => label.id === labelFilter)) &&
      (relevanceFilter === 'all' || task.relevancia === relevanceFilter) &&
      matchesStatus
    )
  })
  const visible = filtered.filter((task) => {
    if (quickFilter && !matchesQuickFilterNow(task, quickFilter)) return false
    if (view === 'calendar') {
      const due = taskDateValue(task.venceEn)
      return !task.venceEn || (due >= calendarWeek.getTime() && due < calendarEnd.getTime())
    }
    return statusFilter !== 'all' || quickFilter === 'review' || isOpenTask(task)
  })
  // Counters and the validation banner share the base list (scope + filters),
  // never the quick filter itself: activating a chip must not shrink the
  // other chips' counts.
  const review = canValidate ? filtered.filter(needsDeadlineValidation) : []
  const orderedVisible =
    view === 'kanban'
      ? [...visible].sort(
          (a, b) =>
            (a.boardPosition ?? Number.MAX_SAFE_INTEGER) -
              (b.boardPosition ?? Number.MAX_SAFE_INTEGER) ||
            a.titulo.localeCompare(b.titulo, 'es'),
        )
      : sortTasksForAgenda(visible)
  const activeFilterCount =
    [typeFilter, priorityFilter, assigneeFilter, statusFilter, labelFilter, relevanceFilter].filter(
      (value) => value !== 'all',
    ).length + Number(Boolean(quickFilter && quickFilter !== 'today'))
  const clearFilters = () => {
    setTypeFilter('all')
    setPriorityFilter('all')
    setAssigneeFilter('all')
    setStatusFilter('all')
    setLabelFilter('all')
    setRelevanceFilter('all')
    setQuickFilter(null)
  }
  const changeStatus = async (task: TareaPersistida, estado: TareaPersistida['estado']) => {
    try {
      await change.mutateAsync({ task, estado })
      toast.success(estado === 'Completada' ? 'Tarea completada.' : 'Estado actualizado.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la tarea.')
    }
  }
  const holdTask = async (
    task: TareaPersistida,
    motivo: string,
    revisarEn: string,
    detalle: string,
  ) => {
    try {
      await hold.mutateAsync({ task, motivo, revisarEn, detalle })
      toast.success('Tarea en espera', { description: motivo })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo poner en espera.')
      throw error
    }
  }
  const validateTask = async (
    task: TareaPersistida,
    decision: 'Validado' | 'Rechazado',
    source: string,
    note: string,
  ) => {
    try {
      await validate.mutateAsync({
        id: task.id,
        versionEsperada: task.version,
        decision,
        venceEn: task.venceEn,
        fuente: source,
        nota: note,
      })
      toast.success(decision === 'Validado' ? 'Plazo validado.' : 'Plazo rechazado.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo validar el plazo.')
    }
  }
  const editTask = async (input: Parameters<typeof edit.mutateAsync>[0]) => {
    try {
      await edit.mutateAsync(input)
      toast.success('Tarea actualizada.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la tarea.')
      throw error
    }
  }
  const addInboxItem = async (captureText: string) => {
    await captureInbox.mutateAsync({ captureText })
    toast.success('Captura guardada en tu Inbox.')
  }
  const changeInboxStage = async (itemId: string, stage: PersonalInboxStage) => {
    try {
      await moveInbox.mutateAsync({ itemId, stage })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo mover la captura.')
    }
  }

  const quickCounts = quickFilterCounts(filtered, now)
  const quickFilters = canValidate
    ? [...QUICK_FILTERS, ['review', 'Por validar'] as const]
    : QUICK_FILTERS
  const activeQuickLabel = quickFilters.find(([id]) => id === quickFilter)?.[1]
  const todayCount = quickCounts.today
  const filterActive = Boolean(activeFilterCount || quickFilter || query.trim())

  return (
    <main className="space-y-4">
      <SectionHeader
        title="Tareas y plazos"
        actions={
          <TaskCreateDialog
            firmId={firmId}
            cases={cases.data ?? []}
            leads={leads.data ?? []}
            onboardings={(onboardings.data ?? []).map((item) => ({
              id: item.id,
              referencia: item.referencia,
              asunto: item.asunto,
              oportunidadId: item.oportunidadId,
              expedienteId: item.expedienteId,
              responsableId: item.responsableId,
            }))}
            tasks={allTasks}
            members={members.data ?? []}
            labels={labels.data ?? []}
            allowNextActionOnCreate
            pending={createTask.isPending || captureInbox.isPending}
            onPersonalCapture={async ({ title, notes, dueOn }) => {
              await captureInbox.mutateAsync({ captureText: title, notes, dueOn })
            }}
            defaultDueDate={madridCalendarDate()}
            onCreate={async (input) => {
              const task = await createTask.mutateAsync(input)
              setOpenTaskId(task.id)
              return task
            }}
          />
        }
      />
      <DeadlineValidationBanner
        count={review.length}
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              clearFilters()
              setQuery('')
              setScope('all')
              setView('list')
              setQuickFilter('review')
            }}
          >
            Revisar plazos
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        {view !== 'inbox' ? (
          <>
            <label
              htmlFor="task-search"
              className="relative w-full sm:w-auto sm:min-w-44 sm:flex-1"
            >
              <span className="sr-only">Buscar tareas y plazos</span>
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                id="task-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar tareas…"
                className="h-10 !pl-10 shadow-none"
              />
            </label>
            <select
              aria-label="Ámbito de tareas"
              className="border-input bg-background focus-visible:ring-ring h-10 rounded-md border px-2.5 text-sm font-medium outline-none focus-visible:ring-2 max-sm:w-28"
              value={scope}
              onChange={(event) => {
                setScope(event.target.value as TaskScope)
                setQuickFilter(null)
              }}
            >
              {TASK_SCOPES.filter(([id]) => id !== 'administration' || canValidate).map(
                ([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ),
              )}
            </select>
            <PopoverTrigger>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="relative h-10 shadow-none max-[370px]:w-10 max-[370px]:px-0!"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span className="max-[370px]:sr-only">Filtros</span>
                {activeFilterCount ? (
                  <span className="bg-primary text-primary-foreground flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums max-[370px]:absolute max-[370px]:-top-1 max-[370px]:-right-1">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Button>
              <PopoverContent
                placement="bottom end"
                className="border-border/80 w-[min(26rem,calc(100vw-2rem))] rounded-xl p-0 shadow-lg"
              >
                <div className="border-b px-4 py-3">
                  <p className="text-sm font-semibold">Filtros de tareas</p>
                </div>
                <div className="grid max-h-[60svh] grid-cols-2 gap-3 overflow-y-auto p-4">
                  <div className="col-span-2">
                    <FilterSelect
                      label="Mostrar"
                      value={quickFilter ?? ''}
                      onChange={(value) => {
                        setQuickFilter((value || null) as QuickFilter | null)
                        if (value === 'overdue' || value === 'review') setView('list')
                      }}
                      options={[
                        ['', 'Todas las tareas del ámbito'],
                        ...quickFilters.map(([id, label]) => [
                          id,
                          `${label} (${id === 'review' ? review.length : quickCounts[id]})`,
                        ]),
                      ]}
                    />
                  </div>
                  <FilterSelect
                    label="Tipo"
                    value={typeFilter}
                    onChange={(value) => setTypeFilter(value as typeof typeFilter)}
                    options={[
                      ['all', 'Todos los tipos'],
                      ['Tarea', 'Tarea'],
                      ['Recordatorio', 'Recordatorio'],
                      ['Evento', 'Evento'],
                      ['Plazo', 'Plazo'],
                    ]}
                  />
                  <FilterSelect
                    label="Etiquetas"
                    value={labelFilter}
                    onChange={setLabelFilter}
                    options={[
                      ['all', 'Todas las etiquetas'],
                      ...(labels.data ?? []).map((label) => [label.id, label.nombre]),
                    ]}
                  />
                  <FilterSelect
                    label="Responsable"
                    value={assigneeFilter}
                    onChange={setAssigneeFilter}
                    options={[
                      ['all', 'Todos los responsables'],
                      ['', 'Sin asignar'],
                      ...(members.data ?? []).map((member) => [member.id, member.nombre]),
                    ]}
                  />
                  <FilterSelect
                    label="Prioridad"
                    value={priorityFilter}
                    onChange={(value) => setPriorityFilter(value as typeof priorityFilter)}
                    options={[
                      ['all', 'Cualquier prioridad'],
                      ['Alta', 'Alta'],
                      ['Media', 'Media'],
                      ['Baja', 'Baja'],
                    ]}
                  />
                  <FilterSelect
                    label="Estado"
                    value={statusFilter}
                    onChange={(value) => setStatusFilter(value as TaskFilterStatus)}
                    options={[
                      ['all', 'Todos los estados'],
                      ['Pendiente', 'Pendiente'],
                      ['En curso', 'En curso'],
                      ['En espera', 'En espera'],
                      ['Completada', 'Completada'],
                      ['Cancelada', 'Cancelada'],
                    ]}
                  />
                  <FilterSelect
                    label="Relevancia"
                    value={relevanceFilter}
                    onChange={(value) => setRelevanceFilter(value as typeof relevanceFilter)}
                    options={[
                      ['all', 'Cualquier relevancia'],
                      ['activity', RELEVANCIA_TAREA_LABELS.activity],
                      ['milestone', RELEVANCIA_TAREA_LABELS.milestone],
                    ]}
                  />
                </div>
                {activeFilterCount || quickFilter ? (
                  <div className="border-t px-4 py-2.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={clearFilters}
                    >
                      Limpiar filtros
                    </Button>
                  </div>
                ) : null}
              </PopoverContent>
            </PopoverTrigger>
          </>
        ) : null}
        <select
          aria-label="Vista de tareas"
          className="border-input bg-background focus-visible:ring-ring h-10 rounded-md border px-2.5 text-sm font-medium outline-none focus-visible:ring-2 max-sm:w-24"
          value={view}
          onChange={(event) => {
            const next = event.target.value as TaskView
            setView(next)
          }}
        >
          <option value="list">Lista</option>
          <option value="kanban">Tablero</option>
          <option value="calendar">Calendario</option>
          <option value="inbox">Inbox</option>
        </select>
      </div>
      {view !== 'inbox' ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            aria-pressed={quickFilter === 'today'}
            className="text-primary focus-visible:ring-ring min-h-10 rounded px-1 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 aria-pressed:underline sm:min-h-8"
            onClick={() => {
              setQuickFilter((current) => (current === 'today' ? null : 'today'))
              if (view === 'calendar') setCalendarWeek(weekStart(now))
            }}
          >
            Hoy <span className="tabular-nums">{todayCount}</span>
          </button>
          {quickCounts.overdue && quickFilter !== 'overdue' ? (
            <button
              type="button"
              className="text-destructive focus-visible:ring-ring min-h-10 rounded px-1 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 sm:min-h-8"
              onClick={() => {
                setQuickFilter('overdue')
                setView('list')
              }}
            >
              Vencidas <span className="tabular-nums">{quickCounts.overdue}</span>
            </button>
          ) : null}
          {quickFilter && quickFilter !== 'today' ? (
            <button
              type="button"
              className="text-foreground focus-visible:ring-ring inline-flex min-h-10 items-center gap-1 rounded px-1 text-sm outline-none hover:underline focus-visible:ring-2 sm:min-h-8"
              aria-label={`Quitar filtro ${activeQuickLabel ?? ''}`}
              onClick={() => setQuickFilter(null)}
            >
              {activeQuickLabel} <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
          <p aria-live="polite" className="text-muted-foreground ml-auto text-xs tabular-nums">
            {orderedVisible.length} {orderedVisible.length === 1 ? 'tarea' : 'tareas'}
          </p>
        </div>
      ) : null}
      {view === 'inbox' ? (
        <TaskInbox
          expanded
          items={inbox.data ?? []}
          cases={[...caseNames].map(([id, label]) => ({ id, label }))}
          leads={[...leadNames].map(([id, label]) => ({ id, label: `Lead: ${label}` }))}
          colleagues={[...memberNames].map(([id, label]) => ({ id, label }))}
          viewerId={session.user?.id ?? ''}
          pending={
            captureInbox.isPending ||
            moveInbox.isPending ||
            routeInbox.isPending ||
            resolveInbox.isPending
          }
          onCapture={addInboxItem}
          onMove={changeInboxStage}
          onRoute={async (input) => {
            await routeInbox.mutateAsync(input)
            toast.success(
              input.assigneeId === session.user?.id
                ? input.caseId
                  ? 'Tarea creada en el expediente.'
                  : input.opportunityId
                    ? 'Tarea creada en el lead.'
                    : 'Tarea personal creada.'
                : 'Tarea delegada.',
            )
          }}
          onResolve={async (input) => {
            await resolveInbox.mutateAsync(input)
            toast.success(
              input.resolution === 'completed' ? 'Captura completada.' : 'Captura descartada.',
            )
          }}
        />
      ) : view === 'calendar' ? (
        <TaskCalendar
          tasks={orderedVisible}
          week={calendarWeek}
          onPreviousWeek={() => setCalendarWeek((current) => shiftWeek(current, -1))}
          onNextWeek={() => setCalendarWeek((current) => shiftWeek(current, 1))}
          onCurrentWeek={() => setCalendarWeek(weekStart(new Date()))}
          onEdit={(task) => setCalendarEditTask(task)}
        />
      ) : view === 'kanban' && statusFilter !== 'Completada' && statusFilter !== 'Cancelada' ? (
        <TaskKanban
          tasks={orderedVisible}
          allTasks={allTasks}
          canValidate={canValidate}
          pending={change.isPending || validate.isPending}
          caseNames={caseNames}
          memberNames={memberNames}
          leadNames={leadNames}
          showAssignee={scope !== 'mine'}
          onChangeStatus={changeStatus}
          onValidate={validateTask}
          onEdit={editTask}
          canEdit={canEditTasks}
          memberOptions={members.data ?? []}
          onHold={holdTask}
          holdPending={hold.isPending}
          onOpenTask={(task) => setOpenTaskId(task.id)}
          onReorder={async (status, taskIds) => {
            try {
              const completeOrder = [...allTasks]
                .filter((task) =>
                  status === 'pending' ? task.estado === 'Pendiente' : task.estado === 'En curso',
                )
                .sort(
                  (a, b) =>
                    (a.boardPosition ?? Number.MAX_SAFE_INTEGER) -
                      (b.boardPosition ?? Number.MAX_SAFE_INTEGER) ||
                    a.titulo.localeCompare(b.titulo, 'es'),
                )
              const taskIdsWithHidden = reorderTasksWithFilteredItems(
                completeOrder.map((task) => task.id),
                taskIds,
              ).filter((id): id is string => Boolean(id))
              await reorderBoard.mutateAsync({ status, taskIds: taskIdsWithHidden })
            } catch (error) {
              toast.error(
                error instanceof Error ? error.message : 'No se pudo guardar el orden del tablero.',
              )
            }
          }}
        />
      ) : (
        <section aria-label="Lista de tareas">
          {orderedVisible.length ? (
            <ul className="border-border divide-border divide-y border-y">
              {orderedVisible.map((task) => {
                const due =
                  task.estado === 'En espera' && task.revisarEn
                    ? formatTaskDate(task.revisarEn)
                    : task.venceEn
                      ? formatTaskDate(task.venceEn)
                      : ''
                const overdue =
                  task.estado !== 'En espera' && matchesQuickFilterNow(task, 'overdue')
                const appointmentTime =
                  task.tipo === 'Evento' && task.estado !== 'En espera'
                    ? formatTaskTime(task.venceEn)
                    : ''
                const context =
                  caseNames.get(task.expedienteId ?? '') ?? leadNames.get(task.oportunidadId ?? '')
                const assignee =
                  scope === 'mine' ? undefined : memberNames.get(task.asignadoId ?? '')
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => setOpenTaskId(task.id)}
                      className="hover:bg-muted/50 focus-visible:ring-ring grid w-full min-w-0 gap-x-4 gap-y-1 px-2 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_8rem_7.5rem] sm:items-center"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium break-words">{task.titulo}</span>
                        {context || assignee ? (
                          <span className="text-muted-foreground block truncate text-xs">
                            {[context, assignee].filter(Boolean).join(' · ')}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {needsDeadlineValidation(task) ? 'Plazo por validar' : task.estado}
                        {task.prioridad === 'Alta' ? (
                          <span className="text-destructive"> · Alta</span>
                        ) : null}
                      </span>
                      {due ? (
                        <span
                          className={`text-xs tabular-nums sm:text-right ${overdue ? 'text-destructive' : 'text-muted-foreground'}`}
                        >
                          {task.estado === 'En espera' && task.revisarEn ? 'Revisar ' : ''}
                          {overdue ? <span className="sr-only">Vencida el </span> : null}
                          {due}
                          {appointmentTime ? ` · ${appointmentTime}` : ''}
                        </span>
                      ) : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="py-9 text-center">
              <p className="text-muted-foreground text-sm">
                {filterActive
                  ? 'No hay tareas con estos filtros.'
                  : 'No hay tareas abiertas en esta vista.'}
              </p>
              {filterActive ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    clearFilters()
                    setQuery('')
                  }}
                >
                  Limpiar búsqueda y filtros
                </Button>
              ) : null}
            </div>
          )}
        </section>
      )}
      {calendarEditTask ? (
        <div className="hidden">
          <TaskCard
            task={calendarEditTask}
            canValidate={canValidate}
            pending={change.isPending || validate.isPending}
            caseName={caseNames.get(calendarEditTask.expedienteId ?? '')}
            assigneeName={memberNames.get(calendarEditTask.asignadoId ?? '')}
            onValidate={validateTask}
            onEdit={editTask}
            canEdit={canEditTasks}
            memberOptions={members.data ?? []}
            initialEditOpen
            onEditClose={() => setCalendarEditTask(null)}
          />
        </div>
      ) : null}
      <TaskDetailDialog
        taskId={openTaskId}
        onOpenChange={(open) => {
          if (!open) setOpenTaskId(null)
        }}
        onOpenTask={setOpenTaskId}
      />
    </main>
  )
}

function TaskCalendar({
  tasks,
  week,
  onPreviousWeek,
  onNextWeek,
  onCurrentWeek,
  onEdit,
}: {
  tasks: TareaPersistida[]
  week: Date
  onPreviousWeek: () => void
  onNextWeek: () => void
  onCurrentWeek: () => void
  onEdit: (task: TareaPersistida) => void
}) {
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(week)
    day.setDate(day.getDate() + index)
    return day
  })
  const today = new Date()
  const weekEnd = new Date(week)
  weekEnd.setDate(weekEnd.getDate() + 7)
  const undated = tasks.filter((task) => !task.venceEn)
  const scheduledByDay = new Map<string, TareaPersistida[]>()
  for (const task of tasks) {
    if (!task.venceEn) continue
    const taskDate = new Date(task.venceEn)
    if (Number.isNaN(taskDate.getTime()) || taskDate < week || taskDate >= weekEnd) continue
    const key = calendarDateKey(task.venceEn)
    scheduledByDay.set(key, [...(scheduledByDay.get(key) ?? []), task])
  }

  const weekLabel = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
  })
  const weekRange = `${weekLabel.format(weekDays[0])} – ${weekLabel.format(weekDays[6])}`

  return (
    <section aria-label="Calendario de tareas y plazos" className="space-y-4">
      <Card className="border-border/80 overflow-hidden shadow-sm">
        <CardContent className="p-0">
          <header className="from-primary/10 via-background flex flex-wrap items-center justify-between gap-3 border-b bg-linear-to-r to-transparent px-4 py-4 sm:px-5">
            <div className="flex items-center gap-3">
              <div className="bg-primary/10 text-primary flex h-9 w-9 items-center justify-center rounded-xl">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold capitalize">{weekRange}</h2>
                <p className="text-muted-foreground text-xs">
                  Vista semanal · usa los filtros generales de Tareas
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onPreviousWeek}
                aria-label="Semana anterior"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onCurrentWeek}>
                Hoy
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onNextWeek}
                aria-label="Semana siguiente"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </header>
          <ul className="divide-y sm:hidden!">
            {weekDays.map((day) => {
              const dayTasks = [
                ...(scheduledByDay.get(calendarDateKey(day.toISOString())) ?? []),
              ].sort((a, b) => (a.venceEn ?? '').localeCompare(b.venceEn ?? ''))
              const isToday = day.toDateString() === today.toDateString()
              return (
                <li key={day.toISOString()} className="space-y-2 px-4 py-3">
                  <h3
                    className={`text-sm font-semibold first-letter:uppercase ${isToday ? 'text-primary' : ''}`}
                  >
                    {day.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}
                    {isToday ? ' · hoy' : ''}
                  </h3>
                  {dayTasks.length ? (
                    dayTasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => onEdit(task)}
                        aria-label={`Editar tarea: ${task.titulo}`}
                        className={`flex w-full items-start gap-2 rounded-md border px-3 py-2 text-left text-sm ${TASK_PRIORITY_CLASS[task.prioridad]}`}
                      >
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatTaskTime(task.venceEn)}
                        </span>
                        <span className="min-w-0 wrap-anywhere">{calendarTaskTitle(task)}</span>
                      </button>
                    ))
                  ) : (
                    <p className="text-muted-foreground text-xs">Sin tareas</p>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="max-h-[44rem] overflow-auto max-sm:hidden!">
            <div className="grid min-w-[760px] grid-cols-[3.5rem_repeat(7,minmax(7.5rem,1fr))]">
              <div className="bg-muted/45 sticky top-0 z-20 border-b" />
              {weekDays.map((day, index) => {
                const isToday = day.toDateString() === today.toDateString()
                return (
                  <div
                    key={day.toISOString()}
                    className="bg-muted/45 sticky top-0 z-20 border-b border-l px-2 py-2 text-center"
                  >
                    <p className="text-muted-foreground text-[10px] font-semibold tracking-wide uppercase">
                      {AGENDA_WEEKDAYS[index]}
                    </p>
                    <span
                      className={`mt-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${isToday ? 'bg-primary text-primary-foreground shadow-sm' : ''}`}
                    >
                      {day.getDate()}
                    </span>
                  </div>
                )
              })}
              <div
                className="relative"
                style={{ height: AGENDA_HOURS.length * CALENDAR_HOUR_HEIGHT }}
              >
                {AGENDA_HOURS.map((hour, index) => (
                  <div
                    key={hour}
                    className="text-muted-foreground absolute right-0 left-0 -translate-y-2 border-b pr-2 text-right text-[10px] font-medium"
                    style={{ top: index * CALENDAR_HOUR_HEIGHT }}
                  >
                    {String(hour).padStart(2, '0')}:00
                  </div>
                ))}
                <div className="text-muted-foreground absolute right-0 bottom-0 left-0 translate-y-2 pr-2 text-right text-[10px] font-medium">
                  20:00
                </div>
              </div>
              {weekDays.map((day) => (
                <CalendarDayColumn
                  key={day.toISOString()}
                  day={day}
                  tasks={scheduledByDay.get(calendarDateKey(day.toISOString())) ?? []}
                  onEdit={onEdit}
                />
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
      {undated.length ? (
        <Card className="border-dashed">
          <CardContent className="p-4">
            <p className="text-muted-foreground mb-2 text-xs font-medium">
              Sin fecha asignada ({undated.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {undated.map((task) => (
                <Badge key={task.id} variant="secondary">
                  {task.titulo}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}
      {!tasks.length ? <EmptyTasks /> : null}
    </section>
  )
}

function formatTaskTime(value: string | null | undefined) {
  return new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(value ?? ''),
  )
}

function calendarTaskTitle(task: TareaPersistida) {
  return task.reunion?.['specialType'] === 'meeting' && task.reunion?.['status'] === 'preparation'
    ? `Preparación: ${task.titulo}`
    : task.titulo
}

function CalendarDayColumn({
  day,
  tasks,
  onEdit,
}: {
  day: Date
  tasks: TareaPersistida[]
  onEdit: (task: TareaPersistida) => void
}) {
  const layouts = layoutCalendarEvents(tasks)
  const height = AGENDA_HOURS.length * CALENDAR_HOUR_HEIGHT
  return (
    <div className="relative border-l" style={{ height }}>
      {AGENDA_HOURS.map((hour, index) => (
        <div
          key={hour}
          className="pointer-events-none absolute right-0 left-0 border-b"
          style={{ top: index * CALENDAR_HOUR_HEIGHT }}
        />
      ))}
      <div className="pointer-events-none absolute right-0 bottom-0 left-0 border-b" />
      {layouts.map(({ task, top, height, column, columnCount }) => (
        <button
          type="button"
          onClick={() => onEdit(task)}
          aria-label={`Editar tarea: ${task.titulo}`}
          key={task.id}
          title={`${formatTaskDate(task.venceEn)} · ${task.titulo}`}
          className={`absolute z-10 overflow-hidden rounded-md border px-1.5 py-1 text-[11px] leading-tight font-semibold shadow-xs ${TASK_PRIORITY_CLASS[task.prioridad]}`}
          style={{
            top: top + 2,
            left: `calc(${(column / columnCount) * 100}% + 0.25rem)`,
            width: `calc(${100 / columnCount}% - 0.5rem)`,
            minHeight: height,
          }}
        >
          <span className="block opacity-75">{formatTaskTime(task.venceEn)}</span>
          <span className="line-clamp-2 block">{calendarTaskTitle(task)}</span>
        </button>
      ))}
      <span className="sr-only">Eventos del {day.toLocaleDateString('es-ES')}</span>
    </div>
  )
}

function TaskKanban({
  tasks,
  allTasks,
  canValidate,
  pending,
  caseNames,
  memberNames,
  leadNames,
  showAssignee,
  onChangeStatus,
  onValidate,
  onEdit,
  canEdit,
  memberOptions,
  onReorder,
  onHold,
  holdPending,
  onOpenTask,
}: {
  tasks: TareaPersistida[]
  allTasks: TareaPersistida[]
  onHold: (task: TareaPersistida, reason: string, reviewAt: string, detail: string) => Promise<void>
  holdPending: boolean
  onOpenTask: (task: TareaPersistida) => void
  canValidate: boolean
  pending: boolean
  caseNames: ReadonlyMap<string, string>
  memberNames: ReadonlyMap<string, string>
  leadNames: ReadonlyMap<string, string>
  showAssignee: boolean
  onChangeStatus: (task: TareaPersistida, status: TareaPersistida['estado']) => Promise<void>
  onValidate: (
    task: TareaPersistida,
    decision: 'Validado' | 'Rechazado',
    source: string,
    note: string,
  ) => Promise<void>
  onEdit: (input: Parameters<ReturnType<typeof useEditarTarea>['mutateAsync']>[0]) => Promise<void>
  canEdit: boolean
  memberOptions: Array<{ id: string; nombre: string }>
  onReorder: (status: 'pending' | 'in_progress', taskIds: string[]) => Promise<void>
}) {
  const hasActiveTasks = tasks.some((task) => taskBoardColumn(task))
  const [dragged, setDragged] = useState<TareaPersistida | null>(null)
  const [orderDropId, setOrderDropId] = useState<string | null>(null)
  const [holdTask, setHoldTask] = useState<TareaPersistida | null>(null)
  const orderedAllTasks = [...allTasks].sort(
    (a, b) =>
      (a.boardPosition ?? Number.MAX_SAFE_INTEGER) - (b.boardPosition ?? Number.MAX_SAFE_INTEGER) ||
      a.titulo.localeCompare(b.titulo, 'es'),
  )
  const canDropIn = (column: TaskBoardColumnId) =>
    Boolean(dragged && canMoveTaskInBoard(dragged, column))
  const resetDrag = () => {
    setDragged(null)
    setOrderDropId(null)
  }
  const moveToColumn = (task: TareaPersistida, column: TaskBoardColumnId) => {
    if (!canMoveTaskInBoard(task, column)) return
    if (column === 'waiting') {
      setHoldTask(task)
      return
    }
    const status = taskStatusForBoardColumn(column)
    if (status) void onChangeStatus(task, status)
  }
  const dropInColumn = (event: DragEvent<HTMLElement>, column: TaskBoardColumnId) => {
    event.preventDefault()
    if (dragged) moveToColumn(dragged, column)
    resetDrag()
  }
  return (
    <section aria-label="Tablero Kanban de tareas" className="pb-2">
      <p id="task-drag-help" className="sr-only">
        Arrastra una tarea entre columnas para actualizar su estado. Al soltarla en En espera se
        pedirá el motivo y la fecha de revisión.
      </p>
      <BoardScroller label="Tareas">
        <div className="grid min-w-[960px] grid-cols-3 gap-3">
          {TASK_BOARD_COLUMNS.map((column) => {
            const items = tasks.filter((task) => taskBoardColumn(task) === column.id)
            return (
              <section
                key={column.id}
                data-board-column={column.title}
                data-board-count={items.length}
                className={`bg-muted/40 min-h-[34rem] rounded-md border p-2.5 transition-colors ${canDropIn(column.id) ? 'border-primary bg-primary/5 ring-primary/20 ring-2' : ''}`}
                onDragOver={(event) => {
                  if (canDropIn(column.id)) event.preventDefault()
                }}
                onDrop={(event) => {
                  if (canDropIn(column.id)) dropInColumn(event, column.id)
                  else resetDrag()
                }}
              >
                <header className="border-border mb-3 flex items-start justify-between gap-3 border-b px-1 pt-1 pb-2.5">
                  <div className="min-w-0">
                    <h2 className="text-xs font-bold tracking-wide uppercase">{column.title}</h2>
                    <p className="text-muted-foreground mt-1 text-[11px] leading-4">
                      {column.description}
                    </p>
                  </div>
                  <Badge
                    variant="secondary"
                    className="h-6 min-w-6 shrink-0 rounded-full px-2 text-xs tabular-nums"
                  >
                    {items.length}
                  </Badge>
                </header>
                <div className="space-y-2.5">
                  {items.map((task) => (
                    <div
                      key={task.id}
                      className={`relative ${orderDropId === task.id ? 'before:bg-primary before:absolute before:-top-1 before:left-0 before:h-1 before:w-full before:rounded' : ''}`}
                      onDragOver={(event) => {
                        if (!dragged || dragged.id === task.id) return
                        const sameColumn = taskBoardColumn(dragged) === column.id
                        if (sameColumn && column.id === 'waiting') return
                        if (!sameColumn && !canMoveTaskInBoard(dragged, column.id)) return
                        event.preventDefault()
                        event.stopPropagation()
                        if (sameColumn) setOrderDropId(task.id)
                      }}
                      onDragLeave={() =>
                        setOrderDropId((current) => (current === task.id ? null : current))
                      }
                      onDrop={(event) => {
                        const source = dragged
                        if (!source || source.id === task.id) return
                        event.preventDefault()
                        event.stopPropagation()
                        resetDrag()
                        if (taskBoardColumn(source) !== column.id) {
                          moveToColumn(source, column.id)
                          return
                        }
                        if (column.id === 'waiting') return
                        const fullColumn = orderedAllTasks.filter(
                          (item) => taskBoardColumn(item) === column.id,
                        )
                        const next = fullColumn.filter((item) => item.id !== source.id)
                        const index = next.findIndex((item) => item.id === task.id)
                        next.splice(index < 0 ? next.length : index, 0, source)
                        void onReorder(
                          column.id === 'pending' ? 'pending' : 'in_progress',
                          next.map((item) => item.id),
                        )
                      }}
                    >
                      <TaskCard
                        task={task}
                        canValidate={canValidate}
                        pending={pending}
                        compact
                        caseName={caseNames.get(task.expedienteId ?? '')}
                        leadName={leadNames.get(task.oportunidadId ?? '')}
                        assigneeName={memberNames.get(task.asignadoId ?? '')}
                        showAssignee={showAssignee}
                        onValidate={onValidate}
                        onEdit={onEdit}
                        canEdit={canEdit}
                        memberOptions={memberOptions}
                        onOpen={onOpenTask}
                        drag={{
                          onStart: (event) => {
                            event.dataTransfer.setData('application/x-lex-task-id', task.id)
                            event.dataTransfer.effectAllowed = 'move'
                            setDragged(task)
                          },
                          onEnd: resetDrag,
                          isDragged: dragged?.id === task.id,
                        }}
                      />
                    </div>
                  ))}
                  {!items.length ? (
                    <p className="text-muted-foreground rounded-md border border-dashed bg-transparent px-3 py-9 text-center text-xs">
                      {canDropIn(column.id)
                        ? 'Suelta la tarea aquí'
                        : 'Sin elementos en esta categoría.'}
                    </p>
                  ) : null}
                </div>
              </section>
            )
          })}
        </div>
      </BoardScroller>
      {!hasActiveTasks ? <EmptyTasks /> : null}
      <TaskHoldDialog
        open={Boolean(holdTask)}
        onOpenChange={(open) => {
          if (!open) setHoldTask(null)
        }}
        pending={holdPending}
        taskTitle={holdTask?.titulo}
        onSubmit={(reason, reviewAt, detail) => {
          if (!holdTask) return
          void onHold(holdTask, reason, reviewAt, detail).then(() => setHoldTask(null))
        }}
      />
    </section>
  )
}

function TaskCard({
  task,
  canValidate,
  pending,
  compact = false,
  caseName,
  leadName,
  assigneeName,
  showAssignee = true,
  onValidate,
  onEdit,
  canEdit,
  memberOptions,
  drag,
  initialEditOpen = false,
  onEditClose,
  onOpen,
}: {
  task: TareaPersistida
  canValidate: boolean
  pending: boolean
  compact?: boolean
  caseName?: string | undefined
  leadName?: string | undefined
  assigneeName?: string | undefined
  showAssignee?: boolean
  onValidate: (
    task: TareaPersistida,
    decision: 'Validado' | 'Rechazado',
    source: string,
    note: string,
  ) => Promise<void>
  onEdit: (input: Parameters<ReturnType<typeof useEditarTarea>['mutateAsync']>[0]) => Promise<void>
  canEdit: boolean
  memberOptions: Array<{ id: string; nombre: string }>
  drag?: {
    onStart: (event: DragEvent<HTMLElement>) => void
    onEnd: () => void
    isDragged: boolean
  }
  initialEditOpen?: boolean
  onEditClose?: () => void
  onOpen?: (task: TareaPersistida) => void
}) {
  const [source, setSource] = useState('')
  const [note, setNote] = useState('')
  const [editOpen, setEditOpen] = useState(initialEditOpen ?? false)
  const [editTitle, setEditTitle] = useState(task.titulo)
  const description = visibleTaskDescription(task.descripcion)
  const [editDescription, setEditDescription] = useState(description)
  const [editPriority, setEditPriority] = useState(task.prioridad)
  const [editAssignee, setEditAssignee] = useState(task.asignadoId ?? '')
  const [editDue, setEditDue] = useState(task.venceEn?.slice(0, 16) ?? '')
  const [editBusy, setEditBusy] = useState(false)
  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canEdit) return
    setEditBusy(true)
    try {
      await onEdit({
        task,
        titulo: editTitle,
        descripcion: restoreTaskDescriptionMarkers(task.descripcion, editDescription),
        prioridad: editPriority,
        estado: task.estado,
        venceEn: editDue ? new Date(editDue).toISOString() : null,
        recordarEn: task.recordarEn,
        asignadoId: editAssignee || null,
      })
      setEditOpen(false)
    } finally {
      setEditBusy(false)
    }
  }
  const overdue = isOpenTask(task) && isOverdue(task.venceEn)
  const validateDeadline = needsDeadlineValidation(task)
  const next = isVisibleNextAction(task)
  return (
    <Card
      className={`hover:border-primary/35 relative ${compact ? 'group/task bg-card rounded-xl shadow-sm transition-all hover:shadow-md' : ''} ${validateDeadline ? 'border-destructive/60' : ''} ${drag && !pending ? 'cursor-grab active:cursor-grabbing' : ''} ${drag?.isDragged ? 'opacity-50' : ''}`}
      draggable={Boolean(drag) && !pending}
      onDragStart={drag?.onStart}
      onDragEnd={drag?.onEnd}
    >
      <CardContent className={`space-y-2.5 ${compact ? 'p-3' : 'pt-6'}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-1.5">
            {drag ? (
              <button
                type="button"
                draggable={!pending}
                disabled={pending}
                aria-label={`Arrastrar ${task.titulo}`}
                aria-describedby="task-drag-help"
                className="text-muted-foreground hover:bg-muted hover:text-foreground relative z-10 mt-0.5 -ml-1 flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded transition-colors active:cursor-grabbing disabled:cursor-not-allowed"
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <div className="min-w-0">
              {onOpen ? (
                <button
                  type="button"
                  onClick={() => onOpen(task)}
                  className="hover:text-primary focus-visible:ring-ring text-left text-[15px] leading-5 font-semibold transition-colors after:absolute after:inset-0 after:rounded-xl hover:underline focus-visible:after:ring-2"
                >
                  {next ? (
                    <Star
                      className="mr-1 inline size-3.5 fill-current text-amber-700 dark:text-amber-400"
                      aria-label="Siguiente acción"
                    />
                  ) : null}
                  {task.titulo}
                </button>
              ) : (
                <Link
                  to="/tareas/$taskId"
                  params={{ taskId: task.id }}
                  className="hover:text-primary line-clamp-2 text-left text-[15px] leading-5 font-semibold transition-colors hover:underline"
                >
                  {task.titulo}
                </Link>
              )}
              {!compact && description ? (
                <p className="text-muted-foreground mt-1 line-clamp-2 text-xs leading-5">
                  {description}
                </p>
              ) : null}
            </div>
          </div>
          {showsPriorityBadge(task) ? (
            <Badge
              className={`h-6 shrink-0 gap-1 rounded-full px-2 text-[11px] ${TASK_PRIORITY_CLASS[task.prioridad]}`}
            >
              <Flag className="h-3 w-3" aria-hidden="true" />
              {task.prioridad}
            </Badge>
          ) : null}
        </div>
        {task.expedienteId ? (
          <Link
            to="/expedientes/$id"
            params={{ id: task.expedienteId }}
            className="text-muted-foreground hover:text-primary relative z-10 flex w-fit max-w-full min-w-0 items-center gap-1.5 text-xs transition-colors"
          >
            <BriefcaseBusiness className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{caseName ?? 'Expediente vinculado'}</span>
          </Link>
        ) : null}
        {task.oportunidadId && !task.expedienteId ? (
          <Link
            to="/oportunidades/$id"
            params={{ id: task.oportunidadId }}
            className="text-muted-foreground hover:text-primary relative z-10 flex w-fit max-w-full min-w-0 items-center gap-1.5 text-xs transition-colors"
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{leadName ? `Lead: ${leadName}` : 'Lead vinculado'}</span>
          </Link>
        ) : null}
        <div className={`flex items-center gap-2 text-xs ${showAssignee ? 'justify-between' : ''}`}>
          {showAssignee ? (
            <span className="text-foreground flex min-w-0 items-center gap-1.5">
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${assigneeName ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
                aria-hidden="true"
              >
                {assigneeName ? initialsOf(assigneeName) : '?'}
              </span>
              <span className={`truncate ${assigneeName ? '' : 'text-muted-foreground'}`}>
                {assigneeName ?? 'Sin responsable'}
              </span>
            </span>
          ) : null}
          <span
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap ${overdue ? 'text-destructive font-medium' : 'text-muted-foreground'}`}
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {formatTaskDate(task.venceEn)}
          </span>
        </div>
        <div className="border-border flex items-center justify-between gap-2 border-t pt-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {task.tipo !== 'Tarea' ? (
              <Badge variant="secondary" className="h-6 gap-1 px-2 text-[11px]">
                <Tag className="h-3 w-3" aria-hidden="true" />
                {task.tipo}
              </Badge>
            ) : null}
            {task.relevancia !== 'normal' ? (
              <Badge
                variant={task.relevancia === 'milestone' ? 'default' : 'outline'}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                <Milestone className="h-3 w-3" aria-hidden="true" />
                {RELEVANCIA_TAREA_LABELS[task.relevancia]}
              </Badge>
            ) : null}
            {task.etiquetas.map((label) => (
              <Badge
                key={label.id}
                variant="outline"
                className={`h-6 gap-1 px-2 text-[11px] ${taskLabelClass(label.color)}`}
              >
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                {label.nombre}
              </Badge>
            ))}
            {task.recordarEn ? (
              <TaskIconHint label="Recordatorio activo">
                <span
                  role="img"
                  aria-label="Recordatorio activo"
                  className="bg-secondary text-secondary-foreground flex size-6 items-center justify-center rounded-md"
                >
                  <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </TaskIconHint>
            ) : null}
            {validateDeadline ? (
              <Badge
                variant="outline"
                className="border-destructive/30 bg-destructive/10 text-destructive h-6 gap-1 px-2 text-[11px]"
              >
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Validar plazo
              </Badge>
            ) : null}
          </div>
        </div>
        {validateDeadline && canValidate ? (
          <div
            className={`relative z-10 grid gap-2 ${compact ? '' : 'md:grid-cols-[1fr_1fr_auto]'}`}
          >
            <Input
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="Fuente jurídica obligatoria"
            />
            <Input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Nota profesional"
            />
            <div className="flex gap-1">
              <Button
                size="sm"
                className="gap-1"
                disabled={pending || !source.trim()}
                onClick={() => void onValidate(task, 'Validado', source, note)}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Validar
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1"
                disabled={pending}
                onClick={() => void onValidate(task, 'Rechazado', source, note)}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Rechazar
              </Button>
            </div>
          </div>
        ) : null}
        <Dialog
          open={editOpen}
          onOpenChange={(open) => {
            setEditOpen(open)
            if (!open) onEditClose?.()
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Editar tarea</DialogTitle>
              <DialogDescription>
                Actualiza la información operativa de esta tarea.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={(event) => void submitEdit(event)}>
              <div className="space-y-1.5">
                <Label htmlFor={`edit-title-${task.id}`}>Título</Label>
                <Input
                  id={`edit-title-${task.id}`}
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  required
                  maxLength={240}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`edit-description-${task.id}`}>Descripción</Label>
                <Textarea
                  id={`edit-description-${task.id}`}
                  value={editDescription}
                  onChange={(event) => setEditDescription(event.target.value)}
                  rows={5}
                  placeholder="Añade contexto, instrucciones o próximos pasos"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`edit-priority-${task.id}`}>Prioridad</Label>
                  <select
                    id={`edit-priority-${task.id}`}
                    className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    value={editPriority}
                    onChange={(event) =>
                      setEditPriority(event.target.value as TareaPersistida['prioridad'])
                    }
                  >
                    <option>Baja</option>
                    <option>Media</option>
                    <option>Alta</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`edit-due-${task.id}`}>Vencimiento</Label>
                  <Input
                    id={`edit-due-${task.id}`}
                    type="datetime-local"
                    value={editDue}
                    onChange={(event) => setEditDue(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`edit-assignee-${task.id}`}>Responsable</Label>
                  <select
                    id={`edit-assignee-${task.id}`}
                    className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    value={editAssignee}
                    onChange={(event) => setEditAssignee(event.target.value)}
                  >
                    <option value="">Sin responsable</option>
                    {memberOptions.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <DialogFooter>
                <Button type="submit" disabled={!canEdit || editBusy}>
                  {editBusy ? 'Guardando…' : 'Guardar cambios'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: string[][]
}) {
  return (
    <div className="space-y-1.5">
      <Label className="grid gap-1.5">
        <span>{label}</span>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={selectClassName}
        >
          {options.map(([optionValue, optionLabel]) => (
            <option key={optionValue} value={optionValue}>
              {optionLabel}
            </option>
          ))}
        </select>
      </Label>
    </div>
  )
}

function EmptyTasks() {
  return (
    <p className="text-muted-foreground py-10 text-center text-sm">No hay elementos que mostrar.</p>
  )
}

const selectClassName =
  'border-input bg-background h-10 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'
