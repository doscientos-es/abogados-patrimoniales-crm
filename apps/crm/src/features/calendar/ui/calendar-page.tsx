import { Link } from '@tanstack/react-router'
import { CalendarDays, CheckSquare, ChevronLeft, ChevronRight, List, Plus, X } from 'lucide-react'
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { PendingPanel, SectionHeader } from '@/components/common'
import { TaskCreateDialog } from '@/components/tareas/task-create-dialog'
import { Badge } from '@/components/ui/badge'
import { buttonVariants, Button } from '@/components/ui/button'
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
import { useActiveMembership, useAuthSession } from '@/features/auth'
import {
  buildMonthGrid,
  calendarEntries,
  isPersonalAppointment,
  dayKey,
  EMPTY_CALENDAR_FILTERS,
  filterCalendarEntries,
  isSameDay,
  isSameMonth,
  shiftMonth,
  startOfMonth,
  type CalendarEntry,
  type CalendarEntryFilters,
} from '@/features/calendar/application/calendar-model'
import { useMiembrosDespacho } from '@/features/crm'
import { estadoAsistente, isAppointment } from '@/features/crm/application/first-meeting-cycle'
import { AppointmentLink } from '@/features/crm/ui/appointment-link'
import { useExpedientesPersistentes } from '@/features/expedientes'
import {
  useCrearTarea,
  useEditarTarea,
  useEtiquetasTarea,
  useTareasPersistentes,
  type TareaPersistida,
} from '@/features/tareas'
import { visibleTaskDescription } from '@/features/tareas/application/task-description'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'

import { MonthCompact } from './month-compact'

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const EVENT_LIMIT_PER_DAY = 3

export type CalendarView = 'month' | 'agenda'

export function isCalendarView(value: unknown): value is CalendarView {
  return value === 'month' || value === 'agenda'
}

const eventStyle: Record<TareaPersistida['tipo'], string> = {
  Tarea: 'border-border bg-secondary text-secondary-foreground hover:bg-secondary/80',
  Recordatorio: 'border-warning/30 bg-warning/10 text-warning-foreground hover:bg-warning/15',
  Evento: 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15',
  Plazo: 'border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15',
}

const eventLabel: Record<TareaPersistida['tipo'], string> = {
  Tarea: 'Tarea',
  Recordatorio: 'Recordatorio',
  Evento: 'Evento',
  Plazo: 'Plazo',
}

function dateTimeLocalValue(value: Date) {
  const offsetDate = new Date(value.getTime() - value.getTimezoneOffset() * 60_000)
  return offsetDate.toISOString().slice(0, 16)
}

function dateInputValue(value: Date) {
  return dateTimeLocalValue(value).slice(0, 10)
}

function formatEventDate(value: Date) {
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(value)
    .replace(',', ' ·')
}

export function CalendarPage({
  view: viewProp,
  onViewChange,
}: {
  view?: CalendarView | undefined
  onViewChange?: ((view: CalendarView) => void) | undefined
} = {}) {
  const isMobile = useIsMobile()
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const tasks = useTareasPersistentes(firmId)
  const cases = useExpedientesPersistentes(firmId)
  const members = useMiembrosDespacho(firmId)
  const taskLabels = useEtiquetasTarea(firmId)
  const createTask = useCrearTarea(firmId)
  const editTask = useEditarTarea(firmId)
  const [localView, setLocalView] = useState<CalendarView>('month')
  const view = viewProp ?? localView
  const setView = onViewChange ?? setLocalView
  const [filters, setFilters] = useState<CalendarEntryFilters>(EMPTY_CALENDAR_FILTERS)
  const [onlyMyAppointments, setOnlyMyAppointments] = useState(false)
  const userId = session.user?.id ?? ''
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [createDay, setCreateDay] = useState<Date | null>(null)
  const [selectedEntry, setSelectedEntry] = useState<CalendarEntry | null>(null)
  const caseNames = useMemo(
    () =>
      new Map((cases.data ?? []).map((item) => [item.id, `${item.referencia} · ${item.titulo}`])),
    [cases.data],
  )

  const entries = useMemo(
    () =>
      filterCalendarEntries(
        calendarEntries(
          (tasks.data ?? []).filter(
            (task) => !onlyMyAppointments || isPersonalAppointment(task, userId),
          ),
        ),
        filters,
        caseNames,
      ),
    [caseNames, filters, onlyMyAppointments, tasks.data, userId],
  )
  const activeFilterCount =
    Number(filters.tipo !== 'all') +
    Number(Boolean(filters.expedienteId)) +
    Number(Boolean(filters.desde)) +
    Number(Boolean(filters.hasta)) +
    Number(Boolean(filters.busqueda.trim())) +
    Number(filters.soloPrioritarias)
  const days = useMemo(() => buildMonthGrid(month), [month])
  const entriesByDay = useMemo(() => {
    const grouped = new Map<string, CalendarEntry[]>()
    for (const entry of entries)
      grouped.set(entry.dayKey, [...(grouped.get(entry.dayKey) ?? []), entry])
    return grouped
  }, [entries])
  const monthEntries = entries.filter((entry) => isSameMonth(entry.date, month))
  const criticalCount = monthEntries.filter(
    (entry) => entry.task.critico || entry.task.tipo === 'Plazo',
  ).length
  const monthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(
    month,
  )

  if (session.status === 'loading' || membership.isPending)
    return (
      <PendingPanel title="Cargando calendario" description="Consultando el despacho activo…" />
    )
  if (session.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel
        title="Calendario no disponible"
        description="Necesitas una membresía activa."
      />
    )
  if (tasks.isPending || cases.isPending || members.isPending)
    return (
      <PendingPanel title="Cargando calendario" description="Preparando las fechas del despacho…" />
    )
  if (tasks.isError || cases.isError || members.isError)
    return (
      <PendingPanel
        title="No se pudo cargar el calendario"
        description="Reintenta en unos instantes."
      />
    )

  return (
    <main className="space-y-4">
      <SectionHeader
        title="Calendario"
        actions={
          <Link to="/tareas" className={buttonVariants({ className: 'gap-1.5' })}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Nueva tarea
          </Link>
        }
      />

      <section className="space-y-3" aria-label="Controles del calendario">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="border-border bg-muted/30 flex rounded-lg border p-1"
            role="tablist"
            aria-label="Vista"
          >
            <CalendarViewButton
              active={view === 'month'}
              onClick={() => setView('month')}
              label="Mes"
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
            </CalendarViewButton>
            <CalendarViewButton
              active={view === 'agenda'}
              onClick={() => setView('agenda')}
              label="Agenda"
            >
              <List className="h-4 w-4" aria-hidden="true" />
            </CalendarViewButton>
          </div>
          <fieldset className="border-border bg-card flex max-w-full min-w-0 [scrollbar-width:none] rounded-lg border p-1 max-sm:w-full sm:overflow-x-auto">
            <legend className="sr-only">Filtrar por tipo</legend>
            {(['all', 'Tarea', 'Evento', 'Plazo', 'Recordatorio'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filters.tipo === value}
                onClick={() => setFilters((current) => ({ ...current, tipo: value }))}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors max-sm:flex-auto max-sm:px-1',
                  filters.tipo === value
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {value === 'all' ? 'Todo' : eventLabel[value]}
              </button>
            ))}
          </fieldset>
          <Button
            type="button"
            size="sm"
            variant={onlyMyAppointments ? 'default' : 'outline'}
            className="h-auto! self-stretch rounded-lg px-3"
            aria-pressed={onlyMyAppointments}
            onClick={() => setOnlyMyAppointments((current) => !current)}
          >
            Mis citas
          </Button>
          <Badge variant="secondary" className="h-auto! self-stretch rounded-lg px-3 tabular-nums">
            {monthEntries.length} {monthEntries.length === 1 ? 'fecha' : 'fechas'} en el mes
          </Badge>
          {criticalCount || filters.soloPrioritarias ? (
            <button
              type="button"
              aria-pressed={filters.soloPrioritarias}
              title={
                filters.soloPrioritarias
                  ? 'Ver todas las fechas'
                  : 'Ver solo las fechas críticas y los plazos'
              }
              onClick={() =>
                setFilters((current) => ({
                  ...current,
                  soloPrioritarias: !current.soloPrioritarias,
                }))
              }
              className={cn(
                'border-destructive focus-visible:ring-ring flex min-h-9 items-center gap-1.5 self-stretch rounded-lg border px-3 text-xs font-medium tabular-nums transition-colors outline-none focus-visible:ring-2',
                filters.soloPrioritarias
                  ? 'bg-destructive text-white'
                  : 'bg-card text-destructive hover:bg-destructive/10',
              )}
            >
              {criticalCount} {criticalCount === 1 ? 'prioritaria' : 'prioritarias'}
              {filters.soloPrioritarias ? <X className="size-3.5" aria-hidden="true" /> : null}
            </button>
          ) : null}
        </div>
        <Card className="border-border/70 shadow-none">
          <CardContent className="grid gap-3 p-3 sm:grid-cols-2! sm:gap-4 lg:grid-cols-[repeat(3,minmax(0,18rem))]!">
            <div className="grid content-start gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="calendar-search" className="text-muted-foreground text-xs">
                  Buscar
                </Label>
                <Input
                  id="calendar-search"
                  className="h-9!"
                  value={filters.busqueda}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, busqueda: event.target.value }))
                  }
                  placeholder="Título, descripción o expediente…"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="calendar-case" className="text-muted-foreground text-xs">
                  Expediente
                </Label>
                <select
                  id="calendar-case"
                  value={filters.expedienteId}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, expedienteId: event.target.value }))
                  }
                  className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                >
                  <option value="">Todos los expedientes</option>
                  {(cases.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {caseNames.get(item.id)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid content-start gap-3 max-sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="calendar-from" className="text-muted-foreground text-xs">
                  Desde
                </Label>
                <Input
                  id="calendar-from"
                  className="h-9!"
                  type="date"
                  value={filters.desde}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, desde: event.target.value }))
                  }
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="calendar-to" className="text-muted-foreground text-xs">
                  Hasta
                </Label>
                <Input
                  id="calendar-to"
                  className="h-9!"
                  type="date"
                  value={filters.hasta}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, hasta: event.target.value }))
                  }
                />
              </div>
            </div>
            <div className="grid content-start gap-3">
              <div className="space-y-1.5">
                <p className="text-muted-foreground text-xs font-medium">Prioridad</p>
                <label
                  htmlFor="calendar-priority"
                  className="border-input bg-background flex h-9 items-center gap-2 rounded-md border px-3 text-sm"
                >
                  <input
                    id="calendar-priority"
                    type="checkbox"
                    checked={filters.soloPrioritarias}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        soloPrioritarias: event.target.checked,
                      }))
                    }
                    className="border-input accent-primary h-4 w-4 rounded"
                  />
                  Solo prioritarias (críticas y plazos)
                </label>
              </div>
              {activeFilterCount ? (
                <div className="space-y-1.5">
                  <span aria-hidden="true" className="block text-xs max-sm:hidden">
                    &nbsp;
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    className="text-muted-foreground hover:text-foreground h-9! w-full gap-2 font-normal"
                    onClick={() => setFilters(EMPTY_CALENDAR_FILTERS)}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    Limpiar filtros
                    <span className="bg-primary text-primary-foreground flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
                      {activeFilterCount}
                    </span>
                  </Button>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card className="border-border/80 overflow-hidden py-0 shadow-sm">
        <CardContent className="p-0">
          <CalendarToolbar
            label={monthLabel}
            onPrevious={() => setMonth((current) => shiftMonth(current, -1))}
            onNext={() => setMonth((current) => shiftMonth(current, 1))}
            onToday={() => setMonth(startOfMonth(new Date()))}
          />
          {view === 'month' && isMobile ? (
            <MonthCompact
              days={days}
              month={month}
              entriesByDay={entriesByDay}
              onMonthChange={setMonth}
              onCreateEvent={setCreateDay}
              renderEntry={(entry) => (
                <CalendarEvent
                  key={entry.task.id}
                  entry={entry}
                  agenda
                  onSelect={() => setSelectedEntry(entry)}
                />
              )}
            />
          ) : view === 'month' ? (
            <MonthGrid
              days={days}
              month={month}
              entriesByDay={entriesByDay}
              onCreateEvent={setCreateDay}
              onSelectEntry={setSelectedEntry}
            />
          ) : (
            <Agenda entries={monthEntries} month={month} onSelectEntry={setSelectedEntry} />
          )}
        </CardContent>
      </Card>
      <TaskCreateDialog
        key={createDay?.toISOString()}
        open={Boolean(createDay)}
        onOpenChange={(open) => {
          if (!open) setCreateDay(null)
        }}
        firmId={firmId}
        title="Crear evento"
        description={
          createDay ? `Programa un evento para el ${formatEventDate(createDay)}.` : undefined
        }
        defaultKind="Evento"
        defaultDueDate={createDay ? dateInputValue(createDay) : undefined}
        defaultDueTime="09:00"
        cases={cases.data ?? []}
        members={members.data ?? []}
        labels={taskLabels.data ?? []}
        pending={createTask.isPending}
        successMessage="Evento creado."
        onCreate={(input) => createTask.mutateAsync(input)}
      />
      <EventDetailDialog
        key={selectedEntry?.task.id}
        entry={selectedEntry}
        pending={editTask.isPending}
        onUpdate={(task, dueAt) =>
          editTask.mutateAsync({
            task,
            titulo: task.titulo,
            descripcion: task.descripcion,
            estado: task.estado,
            prioridad: task.prioridad,
            venceEn: dueAt,
            recordarEn: task.recordarEn,
            asignadoId: task.asignadoId,
          })
        }
        onOpenChange={(open) => {
          if (!open) setSelectedEntry(null)
        }}
      />
    </main>
  )
}

function CalendarViewButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
        active
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children} {label}
    </button>
  )
}

function CalendarToolbar({
  label,
  onPrevious,
  onNext,
  onToday,
}: {
  label: string
  onPrevious: () => void
  onNext: () => void
  onToday: () => void
}) {
  return (
    <header className="from-primary/10 via-background flex flex-wrap items-center justify-between gap-3 border-b bg-linear-to-r to-transparent px-4 py-3 sm:px-5">
      <h2 className="text-base font-semibold first-letter:uppercase sm:text-lg">{label}</h2>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Mes anterior"
          onClick={onPrevious}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onToday}>
          Hoy
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Mes siguiente"
          onClick={onNext}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </header>
  )
}

function MonthGrid({
  days,
  month,
  entriesByDay,
  onCreateEvent,
  onSelectEntry,
}: {
  days: Date[]
  month: Date
  entriesByDay: ReadonlyMap<string, CalendarEntry[]>
  onCreateEvent: (day: Date) => void
  onSelectEntry: (entry: CalendarEntry) => void
}) {
  const today = new Date()
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-175 grid-cols-7">
        {WEEKDAYS.map((weekday) => (
          <div
            key={weekday}
            className="bg-muted/45 border-b px-2 py-2 text-center text-[11px] font-semibold tracking-wide uppercase"
          >
            {weekday}
          </div>
        ))}
        {days.map((day) => {
          const dayEntries = entriesByDay.get(dayKey(day)) ?? []
          const currentMonth = isSameMonth(day, month)
          const isToday = isSameDay(day, today)
          const dateLabel = new Intl.DateTimeFormat('es-ES', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          }).format(day)
          return (
            <div
              key={day.toISOString()}
              className={cn(
                'relative min-h-32 border-r border-b p-1.5 last:border-r-0',
                !currentMonth && 'bg-muted/20',
              )}
            >
              <button
                type="button"
                aria-label={`Crear evento el ${dateLabel}`}
                onClick={() => onCreateEvent(day)}
                className="focus-visible:ring-ring absolute inset-0 z-0 focus-visible:ring-2 focus-visible:outline-none"
              />
              <div className="relative z-10 mb-1 flex justify-end">
                <span
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
                    isToday && 'bg-primary text-primary-foreground',
                    !currentMonth && 'text-muted-foreground',
                  )}
                >
                  {day.getDate()}
                </span>
              </div>
              <div className="relative z-10 space-y-1">
                {dayEntries.slice(0, EVENT_LIMIT_PER_DAY).map((entry) => (
                  <CalendarEvent
                    key={entry.task.id}
                    entry={entry}
                    onSelect={() => onSelectEntry(entry)}
                  />
                ))}
                {dayEntries.length > EVENT_LIMIT_PER_DAY ? (
                  <p className="text-muted-foreground px-1 text-[10px] font-medium">
                    +{dayEntries.length - EVENT_LIMIT_PER_DAY} más
                  </p>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Agenda({
  entries,
  month,
  onSelectEntry,
}: {
  entries: CalendarEntry[]
  month: Date
  onSelectEntry: (entry: CalendarEntry) => void
}) {
  const grouped = new Map<string, CalendarEntry[]>()
  for (const entry of entries)
    grouped.set(entry.dayKey, [...(grouped.get(entry.dayKey) ?? []), entry])
  const dateLabel = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  if (!entries.length)
    return (
      <div className="p-8 text-center">
        <CheckSquare className="text-muted-foreground/60 mx-auto h-8 w-8" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium">No hay fechas para este mes</p>
        <p className="text-muted-foreground mt-1 text-sm">
          Crea o programa una tarea desde la sección de Tareas.
        </p>
      </div>
    )

  return (
    <section
      aria-label={`Agenda de ${month.toLocaleDateString('es-ES', { month: 'long' })}`}
      className="divide-y"
    >
      {[...grouped.values()].map((dayEntries) => {
        const firstEntry = dayEntries[0]
        if (!firstEntry) return null
        return (
          <div
            key={firstEntry.dayKey}
            className="grid gap-3 p-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:px-5"
          >
            <h3 className="text-sm font-semibold capitalize">
              {dateLabel.format(firstEntry.date)}
            </h3>
            <div className="space-y-2">
              {dayEntries.map((entry) => (
                <CalendarEvent
                  key={entry.task.id}
                  entry={entry}
                  agenda
                  onSelect={() => onSelectEntry(entry)}
                />
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}

function CalendarEvent({
  entry,
  agenda = false,
  onSelect,
}: {
  entry: CalendarEntry
  agenda?: boolean
  onSelect: () => void
}) {
  const task = entry.task
  const time = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' }).format(
    entry.date,
  )
  const pendingConfirmation = isAppointment(task) && estadoAsistente(task.reunion) === 'pendiente'

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onSelect()
      }}
      title={`${eventLabel[task.tipo]} · ${time} · ${task.titulo}${pendingConfirmation ? ' · Pendiente de confirmar' : ''}`}
      aria-label={`Ver detalles de ${task.titulo}`}
      className={cn(
        'focus-visible:ring-ring block w-full rounded-md border text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
        eventStyle[task.tipo],
        task.critico && 'ring-destructive/30 ring-1',
        agenda ? 'px-3 py-2 text-sm' : 'truncate px-1.5 py-1 text-[10px] font-medium',
      )}
    >
      {agenda ? (
        <span className="flex items-center gap-2">
          <span className="w-10 shrink-0 text-xs font-semibold tabular-nums">{time}</span>
          <span className="min-w-0 truncate font-medium">{task.titulo}</span>
          {pendingConfirmation && <span className="shrink-0 text-xs">Pendiente de confirmar</span>}
          <span className="ml-auto shrink-0 text-[11px] opacity-75">{eventLabel[task.tipo]}</span>
        </span>
      ) : (
        <span className="block truncate">
          <span className="mr-1 opacity-70">{time}</span>
          {task.titulo}
          {pendingConfirmation && ' · Pendiente de confirmar'}
        </span>
      )}
    </button>
  )
}

function EventDetailDialog({
  entry,
  pending,
  onUpdate,
  onOpenChange,
}: {
  entry: CalendarEntry | null
  pending: boolean
  onUpdate: (task: TareaPersistida, dueAt: string | null) => Promise<unknown>
  onOpenChange: (open: boolean) => void
}) {
  const task = entry?.task
  const appointment = Boolean(task && isAppointment(task))
  const updateDate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!task || appointment) return
    const dueAtValue = new FormData(event.currentTarget).get('dueAt')
    const dueAt = typeof dueAtValue === 'string' ? dueAtValue : ''
    try {
      await onUpdate(task, dueAt ? new Date(dueAt).toISOString() : null)
      toast.success('Fecha de tarea actualizada.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la fecha.')
    }
  }

  return (
    <Dialog open={Boolean(entry)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {task && entry ? (
          <>
            <DialogHeader>
              <DialogTitle>{task.titulo}</DialogTitle>
              <DialogDescription>
                {eventLabel[task.tipo]} · {formatEventDate(entry.date)}
                {appointment &&
                  estadoAsistente(task.reunion) === 'pendiente' &&
                  ' · Pendiente de confirmar'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              {visibleTaskDescription(task.descripcion) ? (
                <p className="text-muted-foreground whitespace-pre-wrap">
                  {visibleTaskDescription(task.descripcion)}
                </p>
              ) : (
                <p className="text-muted-foreground">Sin descripción.</p>
              )}
              <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3">
                <div>
                  <dt className="text-muted-foreground text-xs">Estado</dt>
                  <dd className="font-medium">{task.estado}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Prioridad</dt>
                  <dd className="font-medium">{task.critico ? 'Crítica' : task.prioridad}</dd>
                </div>
              </dl>
              {!appointment ? (
                <form className="space-y-1.5" onSubmit={(event) => void updateDate(event)}>
                  <Label htmlFor={`calendar-task-date-${task.id}`}>Fecha y hora</Label>
                  <div className="flex gap-2">
                    <Input
                      id={`calendar-task-date-${task.id}`}
                      name="dueAt"
                      type="datetime-local"
                      defaultValue={task.venceEn ? dateTimeLocalValue(new Date(task.venceEn)) : ''}
                    />
                    <Button type="submit" variant="outline" disabled={pending}>
                      Actualizar fecha
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
            <DialogFooter>
              {appointment && (task.expedienteId || task.oportunidadId) ? (
                <AppointmentLink task={task} />
              ) : (
                <Link
                  to="/tareas/$taskId"
                  params={{ taskId: task.id }}
                  className={buttonVariants()}
                >
                  Abrir tarea
                </Link>
              )}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
