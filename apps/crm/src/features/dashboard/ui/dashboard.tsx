import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronsUp,
  Equal,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  CircleDollarSign,
  ListTodo,
  UsersRound,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { PendingPanel } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useContactos } from '@/features/contactos'
import { OPPORTUNITY_STAGE_LABELS, useOportunidades, type OportunidadResumen } from '@/features/crm'
import {
  useActuacionesRecientes,
  useExpedientesPersistentes,
  type ActuacionPersistida,
  type ExpedientePersistido,
} from '@/features/expedientes'
import { formatCurrency, useFacturas, type FacturaPersistida } from '@/features/facturacion'
import { PersonalGmailCard } from '@/features/gmail'
import { useOnboardings, type OnboardingPersistido } from '@/features/onboarding'
import {
  useCambiarEstadoTarea,
  useTareasPersistentes,
  type TareaPersistida,
} from '@/features/tareas'
import { needsDeadlineValidation } from '@/features/tareas/application/task-visibility'
import { DeadlineValidationBanner } from '@/features/tareas/ui/deadline-validation-banner'
import { cn } from '@/lib/utils'
import { isOverdue } from '@/shared/lib/time-status'

import { PendingHandoffs } from './pending-handoffs'
import { RequiresAttention } from './requires-attention'

const openTask = (status: string) => !['Completada', 'Cancelada'].includes(status)
const PENDING_INVOICE_STATUSES = ['draft', 'cancelled', 'paid']
const UPCOMING_WINDOW_MS = 14 * 86_400_000
const ROW_CLASS =
  'hover:bg-muted/50 focus-visible:ring-ring flex min-w-0 items-center gap-3 rounded-md px-2 py-2.5 transition-colors outline-none focus-visible:ring-2'
type DashboardRoute = '/tareas' | '/oportunidades' | '/expedientes' | '/facturacion' | '/onboarding'

type DashboardData = {
  tasks: TareaPersistida[]
  opportunities: OportunidadResumen[]
  cases: ExpedientePersistido[]
  invoices: FacturaPersistida[]
  onboardings: OnboardingPersistido[]
  activities: ActuacionPersistida[]
}

type TodayAction =
  | { id: string; tone: 'riesgo' | 'aviso'; type: 'task'; task: TareaPersistida }
  | { id: string; tone: 'aviso'; type: 'opportunity'; opportunity: OportunidadResumen }
  | { id: string; tone: 'aviso'; type: 'invoice'; invoice: FacturaPersistida }

export function buildDashboardMetrics(
  { tasks, opportunities, cases, invoices, onboardings, activities }: DashboardData,
  now = Date.now(),
) {
  const openTasks = tasks.filter((task) => openTask(task.estado))
  const overdueTasks = openTasks.filter((task) => isOverdue(task.venceEn, now))
  const activeOpportunities = opportunities.filter((item) => !['won', 'lost'].includes(item.fase))
  const activeCases = cases.filter((item) => !item.fechaCierre)
  const pendingInvoices = invoices.filter(
    (item) => !PENDING_INVOICE_STATUSES.includes(item.estado) && item.importePendiente > 0,
  )
  const opportunityIdsWithTask = new Set(
    openTasks.map((task) => task.oportunidadId).filter((id): id is string => Boolean(id)),
  )
  const attentionOpportunities = [...activeOpportunities].sort((first, second) => {
    const scoreDifference =
      opportunityAttentionScore(first, opportunityIdsWithTask) -
      opportunityAttentionScore(second, opportunityIdsWithTask)
    return scoreDifference || dateTimestamp(first.actualizada) - dateTimestamp(second.actualizada)
  })

  return {
    openTasks,
    overdueTasks,
    immediateTasks: [...openTasks]
      .sort((first, second) => compareTasksByAttention(first, second, now))
      .slice(0, 6),
    todayEvents: openTasks.filter(
      (task) => task.tipo === 'Evento' && isSameCalendarDay(task.venceEn, now),
    ),
    upcomingEvents: openTasks.filter(
      (task) =>
        task.tipo === 'Evento' &&
        Boolean(task.venceEn) &&
        dateTimestamp(task.venceEn) >= now &&
        dateTimestamp(task.venceEn) <= now + UPCOMING_WINDOW_MS,
    ),
    criticalDeadlines: openTasks.filter(
      (task) => task.critico || (task.tipo === 'Plazo' && Boolean(task.venceEn)),
    ),
    newLeads: activeOpportunities.filter((item) => item.fase === 'entry'),
    leadsWithoutFollowUp: activeOpportunities.filter(
      (item) => !opportunityIdsWithTask.has(item.id),
    ),
    activeOpportunities,
    attentionOpportunities,
    activeCases,
    preparationQuotes: activeOpportunities.filter((item) => item.fase === 'quote'),
    validationQuotes: activeOpportunities.filter((item) => item.fase === 'validation'),
    sentQuotes: activeOpportunities.filter((item) => item.fase === 'engagement'),
    pendingProformas: onboardings.filter((item) => item.fase === 'proforma'),
    pendingInvoices,
    pendingAmount: pendingInvoices.reduce((total, item) => total + item.importePendiente, 0),
    casesWithOverdueTask: new Set(
      overdueTasks.map((task) => task.expedienteId).filter((id): id is string => Boolean(id)),
    ),
    activeQuoteOpportunities: activeOpportunities.filter((item) =>
      ['quote', 'validation', 'engagement'].includes(item.fase),
    ),
    recentActivities: [...activities].sort(
      (first, second) => dateTimestamp(second.ocurridaEn) - dateTimestamp(first.ocurridaEn),
    ),
  }
}

export function buildTodayActions(
  dashboard: ReturnType<typeof buildDashboardMetrics>,
  now = Date.now(),
): TodayAction[] {
  const urgentTasks = dashboard.immediateTasks.filter(
    (task) => task.critico || isOverdue(task.venceEn, now) || isSameCalendarDay(task.venceEn, now),
  )

  return [
    ...urgentTasks.map((task): TodayAction => ({
      id: `task-${task.id}`,
      tone: isOverdue(task.venceEn, now) || task.critico ? 'riesgo' : 'aviso',
      type: 'task' as const,
      task,
    })),
    ...dashboard.leadsWithoutFollowUp.map((opportunity) => ({
      id: `opportunity-${opportunity.id}`,
      tone: 'aviso' as const,
      type: 'opportunity' as const,
      opportunity,
    })),
    ...dashboard.pendingInvoices.map((invoice) => ({
      id: `invoice-${invoice.id}`,
      tone: 'aviso' as const,
      type: 'invoice' as const,
      invoice,
    })),
  ].slice(0, 5)
}

export function Dashboard() {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const tasksQuery = useTareasPersistentes(firmId)
  const opportunitiesQuery = useOportunidades(firmId)
  const casesQuery = useExpedientesPersistentes(firmId)
  const invoicesQuery = useFacturas(firmId)
  const onboardingsQuery = useOnboardings(firmId)
  const contactsQuery = useContactos(firmId)
  const activitiesQuery = useActuacionesRecientes(firmId)
  const changeTaskStatus = useCambiarEstadoTarea(firmId)
  const [dashboardTime] = useState(() => Date.now())

  if (session.status === 'loading' || membership.isPending)
    return <PendingPanel title="Cargando panel" description="Consultando el despacho activo…" />
  if (session.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel title="Panel no disponible" description="Necesitas una membresía activa." />
    )

  const queries = [
    tasksQuery,
    opportunitiesQuery,
    casesQuery,
    invoicesQuery,
    onboardingsQuery,
    contactsQuery,
    activitiesQuery,
  ]
  if (queries.some((query) => query.isPending))
    return <PendingPanel title="Cargando panel" description="Consultando datos compartidos…" />
  if (queries.some((query) => query.isError))
    return (
      <PendingPanel title="No se pudo cargar el panel" description="Reintenta en unos instantes." />
    )

  const dashboard = buildDashboardMetrics(
    {
      tasks: tasksQuery.data ?? [],
      opportunities: opportunitiesQuery.data ?? [],
      cases: casesQuery.data ?? [],
      invoices: invoicesQuery.data ?? [],
      onboardings: onboardingsQuery.data ?? [],
      activities: activitiesQuery.data ?? [],
    },
    dashboardTime,
  )
  const relatedRecords = new Map<string, string>([
    ...(casesQuery.data ?? []).map((item): [string, string] => [item.id, item.referencia]),
    ...(opportunitiesQuery.data ?? []).map((item): [string, string] => [item.id, item.referencia]),
  ])
  const contactNames = new Map<string, string>(
    (contactsQuery.data ?? []).map(
      (contact) =>
        [
          contact.id,
          contact.razonSocial || `${contact.nombre} ${contact.apellidos ?? ''}`.trim(),
        ] as [string, string],
    ),
  )

  const canValidate = ['owner', 'admin', 'lawyer'].includes(membership.data?.role ?? '')
  const reviewCount = canValidate
    ? (tasksQuery.data ?? []).filter(needsDeadlineValidation).length
    : 0
  const summary = dashboardSummary(dashboard)
  const todayActions = buildTodayActions(dashboard, dashboardTime)
  const allOpportunities = opportunitiesQuery.data ?? []
  const stageCounts = Object.entries(OPPORTUNITY_STAGE_LABELS).map(([stage, label]) => ({
    stage,
    label,
    value: allOpportunities.filter((item) => item.fase === stage).length,
  }))
  const maxStageCount = Math.max(1, ...stageCounts.map((item) => item.value))
  const currency = dashboard.pendingInvoices[0]?.moneda ?? 'EUR'
  const openTaskCount = dashboard.openTasks.length
  const onTimeShare = openTaskCount
    ? Math.round(((openTaskCount - dashboard.overdueTasks.length) / openTaskCount) * 100)
    : 100

  const kpis: KpiItem[] = [
    {
      label: 'Tareas pendientes',
      value: openTaskCount,
      to: '/tareas',
      icon: ListTodo,
      tone: 'info',
      footer: dashboard.overdueTasks.length
        ? `${dashboard.overdueTasks.length} con fecha vencida`
        : 'Todas en plazo',
      progress: onTimeShare,
    },
    {
      label: 'Expedientes activos',
      value: dashboard.activeCases.length,
      to: '/expedientes',
      icon: BriefcaseBusiness,
      tone: 'neutro',
      footer: dashboard.casesWithOverdueTask.size
        ? `${dashboard.casesWithOverdueTask.size} con actuación vencida`
        : 'Sin expedientes en riesgo',
    },
    {
      label: 'Oportunidades activas',
      value: dashboard.activeOpportunities.length,
      to: '/oportunidades',
      icon: UsersRound,
      tone: 'exito',
      footer: dashboard.leadsWithoutFollowUp.length
        ? `${dashboard.leadsWithoutFollowUp.length} sin seguimiento`
        : 'Todas con seguimiento',
    },
    {
      label: 'Facturas pendientes de cobro',
      value: dashboard.pendingInvoices.length,
      to: '/facturacion',
      icon: CircleDollarSign,
      tone: 'aviso',
      footer: dashboard.pendingInvoices.length
        ? `${formatCurrency(dashboard.pendingAmount, currency)} por cobrar`
        : 'Sin cobros pendientes',
    },
  ]

  return (
    <main className="space-y-4 pb-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs font-medium capitalize">
            {new Intl.DateTimeFormat('es-ES', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            }).format(dashboardTime)}
          </p>
          <h1 className="font-serif text-2xl font-semibold tracking-tight">Inicio</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">{summary}</p>
        </div>
        <div className="page-actions flex items-center gap-2">
          <Link to="/tareas" className={buttonVariants()}>
            <ListTodo aria-hidden="true" /> Ver tareas
          </Link>
        </div>
      </header>
      <DeadlineValidationBanner
        count={reviewCount}
        action={
          <Link
            to="/tareas"
            hash="plazos-por-validar"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Ver plazos por validar
          </Link>
        }
      />
      <section
        aria-label="Resumen del despacho"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {kpis.map((kpi) => (
          <KpiCard key={kpi.label} {...kpi} />
        ))}
      </section>
      {session.user ? <PersonalGmailCard firmId={firmId} userId={session.user.id} /> : null}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Panel
          title="Bandeja de hoy"
          subtitle="Plazos, seguimientos y cobros que requieren atención"
          badge={todayActions.length ? `${todayActions.length} pendientes` : undefined}
          action={<CardAction to="/tareas" label="Ver todas" />}
        >
          {todayActions.length ? (
            <ul className="max-h-[19rem] divide-y overflow-y-auto px-2 pb-2">
              {todayActions.map((action) => (
                <TodayActionRow
                  key={action.id}
                  action={action}
                  relatedRecords={relatedRecords}
                  contactNames={contactNames}
                  pending={changeTaskStatus.isPending}
                  onComplete={async (task) => {
                    try {
                      await changeTaskStatus.mutateAsync({ task, estado: 'Completada' })
                      toast.success('Tarea completada.')
                    } catch (error) {
                      toast.error(
                        error instanceof Error ? error.message : 'No se pudo completar la tarea.',
                      )
                    }
                  }}
                />
              ))}
            </ul>
          ) : (
            <EmptyPanel>
              <CheckCircle2 className="text-success h-4 w-4 shrink-0" aria-hidden="true" />
              Todo bajo control.
            </EmptyPanel>
          )}
        </Panel>
        <Panel
          title="Próximas fechas"
          subtitle="Tareas abiertas · Por vencimiento"
          action={<CardAction to="/tareas" label="Ver todas" />}
        >
          {dashboard.immediateTasks.length ? (
            <ul className="divide-y px-2 pb-2">
              {dashboard.immediateTasks.map((task) => {
                const overdue = isOverdue(task.venceEn, dashboardTime)
                const today = isSameCalendarDay(task.venceEn, dashboardTime)
                return (
                  <li key={task.id}>
                    <Link to="/tareas" className={ROW_CLASS}>
                      {task.critico || overdue ? (
                        <ChevronsUp
                          className="text-destructive h-4 w-4 shrink-0"
                          aria-label="Prioritaria"
                        />
                      ) : (
                        <Equal className="text-warning h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-muted-foreground w-16 shrink-0 truncate text-xs">
                        {relatedRecords.get(task.expedienteId ?? task.oportunidadId ?? '') ?? '—'}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">{task.titulo}</span>
                      <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex">
                        {task.tipo}
                      </Badge>
                      <span
                        className={cn(
                          'w-14 shrink-0 text-right text-xs font-medium tabular-nums',
                          overdue
                            ? 'text-destructive'
                            : today
                              ? 'text-warning-foreground'
                              : 'text-muted-foreground',
                        )}
                      >
                        {formatShortDate(task.venceEn)}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyPanel>No hay tareas abiertas.</EmptyPanel>
          )}
        </Panel>
        <Panel
          className="lg:col-span-2 xl:col-span-1"
          title="Leads por fase"
          subtitle="Distribución actual del embudo"
        >
          <ul className="space-y-3 px-4 pb-4">
            {stageCounts.map(({ stage, label, value }) => (
              <li key={stage}>
                <div>
                  <span className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                    <span className="truncate">{label}</span>
                    <span className="text-muted-foreground tabular-nums">{value}</span>
                  </span>
                  <span className="bg-muted block h-1.5 overflow-hidden rounded-full">
                    <span
                      className={cn(
                        'block h-full rounded-full transition-[width]',
                        stage === 'won'
                          ? 'bg-success'
                          : stage === 'lost'
                            ? 'bg-muted-foreground/40'
                            : 'bg-primary',
                      )}
                      style={{ width: `${(value / maxStageCount) * 100}%` }}
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <RequiresAttention
          firmId={firmId}
          userId={session.user?.id ?? null}
          tasks={tasksQuery.data ?? []}
          cases={casesQuery.data ?? []}
          opportunities={opportunitiesQuery.data ?? []}
          now={dashboardTime}
          pageSize={5}
        />
        <Panel
          title="Oportunidades que requieren avance"
          subtitle="Primero las que no tienen seguimiento"
          action={<CardAction to="/oportunidades" label="Ver tablero" />}
        >
          {dashboard.attentionOpportunities.length ? (
            <ul className="divide-y px-2 pb-2">
              {dashboard.attentionOpportunities.slice(0, 8).map((item) => {
                const withoutFollowUp = dashboard.leadsWithoutFollowUp.some(
                  (lead) => lead.id === item.id,
                )
                return (
                  <li key={item.id}>
                    <Link to="/oportunidades/$id" params={{ id: item.id }} className={ROW_CLASS}>
                      {withoutFollowUp ? (
                        <ChevronsUp
                          className="text-destructive h-4 w-4 shrink-0"
                          aria-label="Sin seguimiento"
                        />
                      ) : (
                        <Equal className="text-warning h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-muted-foreground w-16 shrink-0 truncate text-xs">
                        {item.referencia}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">{item.titulo}</span>
                      <span className="text-muted-foreground hidden min-w-0 flex-1 truncate text-xs md:block">
                        {contactNames.get(item.contactoId) ?? 'Contacto no disponible'}
                      </span>
                      <Badge variant="secondary" className="shrink-0">
                        {OPPORTUNITY_STAGE_LABELS[item.fase]}
                      </Badge>
                      <span className="text-muted-foreground hidden w-14 shrink-0 text-right text-xs tabular-nums sm:block">
                        {formatShortDate(item.actualizada)}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyPanel>No hay oportunidades que requieran seguimiento.</EmptyPanel>
          )}
        </Panel>
      </div>
      <PendingHandoffs firmId={firmId} userId={session.user?.id ?? null} />
    </main>
  )
}

type KpiTone = 'neutro' | 'info' | 'exito' | 'aviso'

type KpiItem = {
  label: string
  value: number
  to: DashboardRoute
  icon: typeof ListTodo
  tone: KpiTone
  footer: string
  progress?: number
}

const KPI_TONES: Record<KpiTone, string> = {
  neutro: 'bg-primary/8 text-primary',
  info: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  exito: 'bg-success/12 text-success',
  aviso: 'bg-warning/15 text-warning-foreground',
}

function KpiCard({ label, value, to, icon: Icon, tone, footer, progress }: KpiItem) {
  return (
    <Link
      to={to}
      aria-label={`${value} ${label}`}
      className="border-border/70 bg-muted/40 hover:border-primary/30 focus-visible:ring-ring block rounded-xl border p-1 shadow-sm transition-colors outline-none focus-visible:ring-2"
    >
      <span className="border-border/70 bg-card flex items-center gap-3 rounded-lg border px-4 py-3">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg',
            KPI_TONES[tone],
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="text-muted-foreground block truncate text-xs">{label}</span>
          <span className="block text-xl leading-tight font-semibold tracking-tight tabular-nums">
            {value}
          </span>
        </span>
      </span>
      <span className="text-muted-foreground flex items-center justify-between gap-3 px-3 pt-2 pb-1 text-xs">
        <span className="truncate">{footer}</span>
        {progress !== undefined ? (
          <span className="bg-border block h-1 w-16 shrink-0 overflow-hidden rounded-full">
            <span
              className="bg-success block h-full rounded-full"
              style={{ width: `${progress}%` }}
            />
          </span>
        ) : null}
      </span>
    </Link>
  )
}

function Panel({
  title,
  subtitle,
  badge,
  action,
  className,
  children,
}: {
  title: string
  subtitle?: string
  badge?: string | undefined
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        'border-border/70 bg-card flex min-w-0 flex-col rounded-xl border shadow-sm',
        className,
      )}
    >
      <header className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            {title}
            {badge ? (
              <span className="bg-primary/10 text-primary rounded-full px-1.5 py-0.5 text-[10px] font-medium">
                {badge}
              </span>
            ) : null}
          </h2>
          {subtitle ? <p className="text-muted-foreground mt-0.5 text-xs">{subtitle}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

function EmptyPanel({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground flex items-center gap-2 px-4 pb-4 text-sm">{children}</p>
  )
}

function CardAction({ to, label }: { to: DashboardRoute; label: string }) {
  return (
    <Link
      to={to}
      className="text-foreground hover:text-primary focus-visible:ring-ring inline-flex shrink-0 items-center gap-1 rounded-sm text-xs font-medium outline-none focus-visible:ring-2"
    >
      {label} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  )
}

function TodayActionRow({
  action,
  relatedRecords,
  contactNames,
  pending,
  onComplete,
}: {
  action: TodayAction
  relatedRecords: ReadonlyMap<string, string>
  contactNames: ReadonlyMap<string, string>
  pending: boolean
  onComplete: (task: TareaPersistida) => Promise<void>
}) {
  const iconClass = cn(
    'flex size-8 shrink-0 items-center justify-center rounded-lg',
    action.tone === 'riesgo'
      ? 'bg-destructive/10 text-destructive'
      : 'bg-warning/15 text-warning-foreground',
  )

  if (action.type === 'task') {
    const { task } = action
    return (
      <li className="flex items-center gap-3 px-2 py-2.5">
        <span className={iconClass}>
          <ListTodo className="h-4 w-4" aria-hidden="true" />
        </span>
        <Link to="/tareas" className="min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2">
          <span className="block truncate text-sm font-medium">{task.titulo}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {relatedRecords.get(task.expedienteId ?? task.oportunidadId ?? '') ?? 'Sin vínculo'} ·{' '}
            {formatTaskDueDate(task)}
          </span>
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 shrink-0 px-2 text-xs"
          disabled={pending}
          onClick={() => void onComplete(task)}
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" /> Completar
        </Button>
      </li>
    )
  }

  if (action.type === 'opportunity') {
    const { opportunity } = action
    return (
      <li>
        <Link
          to="/oportunidades/$id"
          params={{ id: opportunity.id }}
          className="hover:bg-muted/50 flex items-center gap-3 rounded-md px-2 py-2.5 outline-none focus-visible:ring-2"
        >
          <span className={iconClass}>
            <UsersRound className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {opportunity.referencia} · {opportunity.titulo}
            </span>
            <span className="text-muted-foreground block truncate text-xs">
              Sin seguimiento ·{' '}
              {contactNames.get(opportunity.contactoId) ?? 'Contacto no disponible'}
            </span>
          </span>
        </Link>
      </li>
    )
  }

  const { invoice } = action
  return (
    <li>
      <Link
        to="/facturacion"
        className="hover:bg-muted/50 flex items-center gap-3 rounded-md px-2 py-2.5 outline-none focus-visible:ring-2"
      >
        <span className={iconClass}>
          <CircleDollarSign className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            Cobro pendiente · {invoice.referencia}
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            {invoice.cliente} · {formatCurrency(invoice.importePendiente, invoice.moneda)}
          </span>
        </span>
      </Link>
    </li>
  )
}

function formatShortDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })
    .format(date)
    .replace('.', '')
}

function metricHint(value: number, singular: string, plural: string) {
  if (value === 0) return 'Sin incidencias'
  return `${value} ${value === 1 ? singular : plural}`
}

function dashboardSummary(dashboard: ReturnType<typeof buildDashboardMetrics>) {
  if (dashboard.overdueTasks.length > 0)
    return metricHint(dashboard.overdueTasks.length, 'tarea vencida', 'tareas vencidas')
  if (dashboard.criticalDeadlines.length > 0)
    return metricHint(dashboard.criticalDeadlines.length, 'fecha crítica', 'fechas críticas')
  if (dashboard.leadsWithoutFollowUp.length > 0)
    return metricHint(
      dashboard.leadsWithoutFollowUp.length,
      'oportunidad sin seguimiento',
      'oportunidades sin seguimiento',
    )
  return 'Sin incidencias prioritarias'
}

function taskAttentionScore(task: TareaPersistida, now: number) {
  if (isOverdue(task.venceEn, now)) return 0
  if (task.critico) return 1
  if (isSameCalendarDay(task.venceEn, now)) return 2
  if (task.venceEn) return 3
  return 4
}

function compareTasksByAttention(first: TareaPersistida, second: TareaPersistida, now: number) {
  const scoreDifference = taskAttentionScore(first, now) - taskAttentionScore(second, now)
  return scoreDifference || compareByDueDate(first, second)
}

function opportunityAttentionScore(
  opportunity: OportunidadResumen,
  opportunityIdsWithTask: Set<string>,
) {
  if (!opportunityIdsWithTask.has(opportunity.id)) return 0
  if (opportunity.fase === 'validation') return 1
  if (opportunity.fase === 'engagement') return 2
  if (opportunity.fase === 'quote') return 3
  if (opportunity.fase === 'entry') return 4
  return 5
}

function dateTimestamp(value: string | null) {
  const timestamp = value ? new Date(value).getTime() : Number.POSITIVE_INFINITY
  return Number.isFinite(timestamp) ? timestamp : Number.POSITIVE_INFINITY
}

function compareByDueDate(first: TareaPersistida, second: TareaPersistida) {
  return dateTimestamp(first.venceEn) - dateTimestamp(second.venceEn)
}

function isSameCalendarDay(value: string | null, now: number) {
  if (!value) return false
  const date = new Date(value)
  const reference = new Date(now)
  return (
    date.getFullYear() === reference.getFullYear() &&
    date.getMonth() === reference.getMonth() &&
    date.getDate() === reference.getDate()
  )
}

function formatTaskDueDate(task: TareaPersistida) {
  if (!task.venceEn) return 'Sin fecha'
  const prefix = task.tipo === 'Plazo' ? 'Límite' : 'Fecha'
  return `${prefix} ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(
    new Date(task.venceEn),
  )}`
}
