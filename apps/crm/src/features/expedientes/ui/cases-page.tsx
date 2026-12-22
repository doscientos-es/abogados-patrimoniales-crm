import { PopoverContent, PopoverTrigger } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  GripVertical,
  Search,
  SlidersHorizontal,
  X,
  Plus,
} from 'lucide-react'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'

import { SectionHeader } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { UnderlineTabs } from '@/components/ui/underline-tabs'
import type { ContactoPersistido } from '@/features/contactos'
import type { MiembroDespacho } from '@/features/crm'
import { nombreCompletoContacto } from '@/features/crm/application/contact-autocomplete'
import {
  CASE_CONTROL_COLUMNS,
  caseAlerts,
  caseControlColumn,
  caseDependency,
  caseLastMovement,
  caseMegaphase,
  caseNextAction,
  casePhaseForColumn,
  caseStatusLabel,
  relativeDays,
  type CaseControlColumnId,
} from '@/features/expedientes/application/case-control'
import type {
  ActuacionPersistida,
  ExpedientePersistido,
} from '@/features/expedientes/application/case-types'
import type { TareaPersistida } from '@/features/tareas/application/task-types'
import { BoardScroller } from '@/shared/ui/board-scroller'

type CaseNature = 'all' | 'Judicial' | 'Extrajudicial'
type ActiveFilter = { label: string; value: string; onRemove: () => void }

const CASE_NATURE_TABS = [
  { value: 'all', label: 'Todos' },
  { value: 'Extrajudicial', label: 'Extrajudicial' },
  { value: 'Judicial', label: 'Judicial' },
] as const

export function CasesPage({
  nature: natureProp,
  onNatureChange,
  expedientes,
  contactos,
  miembros,
  tareas,
  actuaciones,
  moving,
  onMove,
  actions,
  onCreateRequest,
  contactId,
  onContactClear,
}: {
  contactId?: string | undefined
  onContactClear?: (() => void) | undefined
  expedientes: ExpedientePersistido[]
  nature?: CaseNature
  onNatureChange?: (nature: CaseNature) => void
  contactos: ContactoPersistido[]
  miembros: MiembroDespacho[]
  tareas: TareaPersistida[]
  actuaciones: ActuacionPersistida[]
  moving: boolean
  onMove: (expediente: ExpedientePersistido, fase: string) => Promise<void>
  actions?: ReactNode
  onCreateRequest?: () => void
}) {
  const [query, setQuery] = useState('')
  const [localNature, setLocalNature] = useState<CaseNature>('all')
  const nature = natureProp ?? localNature
  const [assignee, setAssignee] = useState('all')
  const [status, setStatus] = useState('all')
  const [dependency, setDependency] = useState('all')
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  const contactNames = useMemo(
    () => new Map(contactos.map((item) => [item.id, nombreCompletoContacto(item)])),
    [contactos],
  )
  const memberNames = useMemo(
    () => new Map(miembros.map((item) => [item.id, item.nombre])),
    [miembros],
  )
  const statusOptions = useMemo(
    () => [...new Set(expedientes.map((item) => item.estadoGeneral).filter(Boolean))].sort(),
    [expedientes],
  )
  const dependencyOptions = useMemo(
    () => [...new Set(expedientes.map((item) => caseDependency(item.estadoOperativo)))].sort(),
    [expedientes],
  )
  const activeFilters = [
    contactId && {
      label: 'Contacto',
      value: contactNames.get(contactId) ?? 'Contacto no disponible',
      onRemove: () => onContactClear?.(),
    },
    assignee !== 'all' && {
      label: 'Responsable',
      value: memberNames.get(assignee) ?? 'Usuario no disponible',
      onRemove: () => setAssignee('all'),
    },
    status !== 'all' && {
      label: 'Estado',
      value: caseStatusLabel(status),
      onRemove: () => setStatus('all'),
    },
    dependency !== 'all' && {
      label: 'Dependencia',
      value: dependency,
      onRemove: () => setDependency('all'),
    },
  ].filter((filter): filter is ActiveFilter => Boolean(filter))
  const filtered = expedientes.filter((item) => {
    const text =
      `${item.referencia} ${item.titulo} ${item.area} ${contactNames.get(item.contactoPrincipalId) ?? ''}`.toLowerCase()
    const itemDependency = caseDependency(item.estadoOperativo)
    return (
      (!contactId || item.contactoPrincipalId === contactId) &&
      (!query.trim() || text.includes(query.trim().toLowerCase())) &&
      (nature === 'all' || item.naturaleza === nature) &&
      (assignee === 'all' || item.asignadoId === assignee) &&
      (status === 'all' || item.estadoGeneral === status) &&
      (dependency === 'all' || itemDependency === dependency)
    )
  })

  const clearFilters = () => {
    setQuery('')
    onContactClear?.()
    setAssignee('all')
    setStatus('all')
    setDependency('all')
  }

  const moveToColumn = async (item: ExpedientePersistido, column: CaseControlColumnId) => {
    if (caseControlColumn(item) !== column) await onMove(item, casePhaseForColumn(column))
  }
  const dropInColumn = (event: DragEvent<HTMLElement>, column: CaseControlColumnId) => {
    event.preventDefault()
    const item = expedientes.find(
      (candidate) => candidate.id === event.dataTransfer.getData('text/plain'),
    )
    if (item) void moveToColumn(item, column)
    setDraggedId(null)
  }
  const advanceCase = async (item: ExpedientePersistido) => {
    const currentIndex = CASE_CONTROL_COLUMNS.findIndex(
      (column) => column.id === caseControlColumn(item),
    )
    const nextColumn = CASE_CONTROL_COLUMNS[currentIndex + 1]
    if (nextColumn) await moveToColumn(item, nextColumn.id)
  }

  return (
    <main className="space-y-4 xl:flex xl:min-h-full xl:flex-col">
      <SectionHeader title="Control de expedientes" actions={actions} />
      <UnderlineTabs
        items={CASE_NATURE_TABS.map(({ value, label }) => ({
          id: value,
          label,
          domId: `case-nature-tab-${value.toLowerCase()}`,
          controls: 'case-control-board',
          count:
            value === 'all'
              ? expedientes.length
              : expedientes.filter((item) => item.naturaleza === value).length,
        }))}
        value={nature}
        onChange={(value) => {
          setLocalNature(value)
          onNatureChange?.(value)
        }}
      />
      <div className="border-border/80 space-y-2 border-b pb-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:items-center">
          <label htmlFor="case-search" className="relative min-w-0">
            <span className="sr-only">Buscar expedientes</span>
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              id="case-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar expediente, referencia o cliente…"
              className="border-border/80 bg-muted/20 focus-visible:bg-background h-9 pl-11! shadow-none"
            />
          </label>
          <PopoverTrigger>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-border/80 bg-background hover:bg-muted/60 relative h-9 gap-1.5 px-3 font-normal shadow-none max-sm:w-9 max-sm:px-0!"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">Filtros</span>
              {activeFilters.length ? (
                <span className="bg-primary text-primary-foreground flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums max-sm:absolute max-sm:-top-1.5 max-sm:-right-1.5">
                  {activeFilters.length}
                </span>
              ) : null}
            </Button>
            <PopoverContent
              placement="bottom end"
              className="border-border/80 w-[min(26rem,calc(100vw-2rem))] rounded-xl p-0 shadow-lg"
            >
              <div className="border-border flex items-center justify-between border-b px-4 py-3">
                <div>
                  <p className="text-sm font-semibold">Filtros de expedientes</p>
                  <p className="text-muted-foreground text-xs">Acota el tablero por sus datos</p>
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {activeFilters.length ? `${activeFilters.length} activos` : 'Sin filtros'}
                </span>
              </div>
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                <FilterField label="Responsable">
                  <ControlSelect
                    ariaLabel="Filtrar por responsable"
                    value={assignee}
                    onChange={setAssignee}
                    options={[
                      ['all', 'Todos los responsables'],
                      ...miembros.map((item) => [item.id, item.nombre]),
                    ]}
                  />
                </FilterField>
                <FilterField label="Estado">
                  <ControlSelect
                    ariaLabel="Filtrar por estado"
                    value={status}
                    onChange={setStatus}
                    options={[
                      ['all', 'Cualquier estado'],
                      ...statusOptions.map((item) => [item, caseStatusLabel(item)]),
                    ]}
                  />
                </FilterField>
                <FilterField label="Dependencia">
                  <ControlSelect
                    ariaLabel="Filtrar por dependencia"
                    value={dependency}
                    onChange={setDependency}
                    options={[
                      ['all', 'Cualquier dependencia'],
                      ...dependencyOptions.map((item) => [item, item]),
                    ]}
                  />
                </FilterField>
              </div>
              {activeFilters.length ? (
                <div className="border-border border-t px-4 py-2.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground hover:text-foreground h-8 w-full"
                    onClick={clearFilters}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" /> Restablecer filtros
                  </Button>
                </div>
              ) : null}
            </PopoverContent>
          </PopoverTrigger>
        </div>
        {activeFilters.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeFilters.map((filter) => (
              <button
                key={filter.label}
                type="button"
                onClick={filter.onRemove}
                className="border-border bg-muted/35 hover:bg-muted inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-1.5 text-xs transition-colors"
                aria-label={`Quitar filtro ${filter.label}: ${filter.value}`}
              >
                <span className="text-muted-foreground">{filter.label}:</span>
                <span className="max-w-32 truncate font-medium">{filter.value}</span>
                <X className="text-muted-foreground h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearFilters}
              className="text-muted-foreground hover:text-foreground h-6 px-1 text-xs transition-colors"
            >
              Limpiar filtros
            </button>
          </div>
        ) : null}
      </div>
      <section
        id="case-control-board"
        role="tabpanel"
        aria-labelledby={`case-nature-tab-${nature.toLowerCase()}`}
        aria-label="Kanban de control de expedientes"
        className="pb-2 xl:flex xl:flex-1 xl:flex-col"
      >
        <BoardScroller label="Expedientes" mobileOnly>
          <div className="grid gap-x-4 gap-y-3 max-sm:w-max max-sm:auto-cols-72 max-sm:grid-flow-col sm:grid-cols-2 lg:grid-cols-3 xl:flex-1 xl:grid-cols-5 xl:grid-rows-[auto_1fr]">
            <header className="hidden items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 xl:col-span-4 xl:flex! dark:border-sky-900/70 dark:bg-sky-950/30">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-600" />
              <h2 className="text-sm font-semibold">F3 · CASEWORK</h2>
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {
                  filtered.filter(
                    (item) => caseMegaphase(caseControlColumn(item)) === 'F3 · CASEWORK',
                  ).length
                }
              </Badge>
            </header>
            <header className="hidden items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 xl:flex! dark:border-violet-900/70 dark:bg-violet-950/30">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-600" />
              <h2 className="text-sm font-semibold">F4 · DELIVERY</h2>
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {
                  filtered.filter(
                    (item) => caseMegaphase(caseControlColumn(item)) === 'F4 · DELIVERY',
                  ).length
                }
              </Badge>
            </header>
            {CASE_CONTROL_COLUMNS.map((column) => (
              <CaseColumn
                key={column.id}
                column={column.id}
                title={column.title}
                items={filtered.filter((item) => caseControlColumn(item) === column.id)}
                contactNames={contactNames}
                memberNames={memberNames}
                tasks={tareas}
                activities={actuaciones}
                now={now}
                moving={moving}
                onDrop={dropInColumn}
                draggedId={draggedId}
                onDragStart={setDraggedId}
                onDragEnd={() => setDraggedId(null)}
                onAdvance={advanceCase}
                onCreateRequest={onCreateRequest}
              />
            ))}
          </div>
        </BoardScroller>
      </section>
    </main>
  )
}

function CaseColumn({
  column,
  title,
  items,
  contactNames,
  memberNames,
  tasks,
  activities,
  now,
  moving,
  onDrop,
  draggedId,
  onDragStart,
  onDragEnd,
  onAdvance,
  onCreateRequest,
}: {
  column: CaseControlColumnId
  title: string
  items: ExpedientePersistido[]
  contactNames: Map<string, string>
  memberNames: Map<string, string>
  tasks: TareaPersistida[]
  activities: ActuacionPersistida[]
  now: number
  moving: boolean
  onDrop: (event: DragEvent<HTMLElement>, column: CaseControlColumnId) => void
  draggedId: string | null
  onDragStart: (id: string) => void
  onDragEnd: () => void
  onAdvance: (item: ExpedientePersistido) => Promise<void>
  onCreateRequest?: (() => void) | undefined
}) {
  const dragged = Boolean(draggedId)
  const canDrop = dragged && !items.some((item) => item.id === draggedId)
  return (
    <section
      data-board-column={title}
      data-board-count={items.length}
      className={`bg-muted/45 flex h-full min-h-56 flex-col rounded-xl border p-3 transition-all ${canDrop ? 'border-primary bg-primary/5 ring-primary/20 ring-2' : ''}`}
      onDragOver={(event) => {
        if (canDrop) event.preventDefault()
      }}
      onDrop={(event) => onDrop(event, column)}
    >
      <header className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Badge variant="secondary">{items.length}</Badge>
      </header>
      <div className="flex flex-1 flex-col gap-3">
        {items.map((item) => (
          <CaseCard
            key={item.id}
            item={item}
            contactName={contactNames.get(item.contactoPrincipalId) ?? 'Contacto no disponible'}
            assigneeName={memberNames.get(item.asignadoId ?? '') ?? 'Sin responsable'}
            alerts={caseAlerts(item, tasks, activities, now)}
            nextAction={caseNextAction(tasks, item.id)?.titulo}
            lastMovement={caseLastMovement(item, activities)}
            moving={moving}
            dragging={draggedId === item.id}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onAdvance={onAdvance}
          />
        ))}
        {!items.length ? (
          onCreateRequest && !dragged ? (
            <button
              type="button"
              aria-label="Nuevo expediente"
              onClick={onCreateRequest}
              className="group/empty text-muted-foreground bg-card/50 hover:border-primary/50 hover:bg-card hover:text-primary focus-visible:ring-ring flex h-16 w-full items-center justify-center rounded-lg border border-dashed px-3 text-center text-xs transition-colors outline-none focus-visible:ring-2"
            >
              <span className="group-hover/empty:hidden! group-focus-visible/empty:hidden!">
                Sin expedientes en esta fase
              </span>
              <span className="hidden items-center gap-1.5 font-medium group-hover/empty:inline-flex! group-focus-visible/empty:inline-flex!">
                <Plus className="h-4 w-4" aria-hidden="true" /> Nuevo expediente
              </span>
            </button>
          ) : (
            <p className="text-muted-foreground bg-card/50 flex h-16 items-center justify-center rounded-lg border border-dashed px-3 text-center text-xs">
              Sin expedientes en esta fase
            </p>
          )
        ) : null}
      </div>
    </section>
  )
}

function CaseCard({
  item,
  contactName,
  assigneeName,
  alerts,
  nextAction,
  lastMovement,
  moving,
  dragging,
  onDragStart,
  onDragEnd,
  onAdvance,
}: {
  item: ExpedientePersistido
  contactName: string
  assigneeName: string
  alerts: string[]
  nextAction: string | undefined
  lastMovement: string
  moving: boolean
  dragging: boolean
  onDragStart: (id: string) => void
  onDragEnd: () => void
  onAdvance: (item: ExpedientePersistido) => Promise<void>
}) {
  const currentColumn = caseControlColumn(item)
  const currentIndex = CASE_CONTROL_COLUMNS.findIndex((column) => column.id === currentColumn)
  const nextColumn = CASE_CONTROL_COLUMNS[currentIndex + 1]
  return (
    <Card
      draggable={!moving}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', item.id)
        onDragStart(item.id)
      }}
      onDragEnd={onDragEnd}
      className={`bg-card hover:border-primary/40 overflow-hidden py-0 shadow-sm transition-colors ${moving ? '' : 'cursor-grab active:cursor-grabbing'} ${dragging ? 'opacity-50' : ''}`}
    >
      <CardContent className="space-y-2.5 px-3 pt-2.5 pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground bg-muted/60 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold">
            <button
              type="button"
              draggable={!moving}
              aria-label={`Mover ${item.referencia}`}
              title="Arrastrar para mover"
              className="text-muted-foreground hover:bg-muted hover:text-foreground cursor-grab rounded p-0.5 active:cursor-grabbing"
            >
              <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {item.referencia}
          </span>
          <Badge
            variant={item.prioridad === 'Alta' ? 'danger' : 'secondary'}
            className="h-5 px-1.5 text-[10px]"
          >
            {item.prioridad}
          </Badge>
        </div>
        <Link to="/expedientes/$id" params={{ id: item.id }} className="block">
          <h3 className="line-clamp-2 text-sm leading-5 font-semibold hover:underline">
            {item.titulo}
          </h3>
          <p className="text-muted-foreground mt-0.5 truncate text-xs">{contactName}</p>
        </Link>
        <div className="flex flex-wrap gap-1">
          <Badge variant="outline">{caseMegaphase(currentColumn)}</Badge>
          <Badge variant="outline">{item.naturaleza}</Badge>
        </div>
        <div className="space-y-0.5 py-1.5 text-xs leading-4">
          <p>
            <span className="text-muted-foreground">Responsable:</span> {assigneeName}
          </p>
          <p>
            <span className="text-muted-foreground">Depende de:</span>{' '}
            {caseDependency(item.estadoOperativo)}
          </p>
          <p>
            <span className="text-muted-foreground">Próxima:</span>{' '}
            {nextAction || 'Sin próxima acción definida'}
          </p>
          <p>
            <span className="text-muted-foreground">Último movimiento:</span>{' '}
            {relativeDays(lastMovement)}
          </p>
        </div>
        {alerts.length ? (
          <div className="space-y-1 text-xs text-amber-700 dark:text-amber-400">
            {alerts.slice(0, 2).map((alert) => (
              <p key={alert} className="flex gap-1">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {alert}
              </p>
            ))}
            {alerts.length > 2 ? <p>+{alerts.length - 2} alertas</p> : null}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t pt-2">
          <Link
            to="/expedientes/$id"
            params={{ id: item.id }}
            className="text-primary text-xs font-medium hover:underline"
          >
            Abrir expediente
          </Link>
          {nextColumn ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              disabled={moving}
              title={`Mover a ${nextColumn.title}`}
              onClick={() => void onAdvance(item)}
            >
              Avanzar <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

function ControlSelect({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: string
  onChange: (value: string) => void
  options: string[][]
  ariaLabel: string
  className?: string
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={
        className ?? 'border-input bg-background h-9 w-full rounded-md border px-3 text-sm'
      }
    >
      {options.map(([optionValue, label]) => (
        <option key={optionValue} value={optionValue}>
          {label}
        </option>
      ))}
    </select>
  )
}

function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-muted-foreground text-xs font-medium">{label}</span>
      {children}
    </label>
  )
}
