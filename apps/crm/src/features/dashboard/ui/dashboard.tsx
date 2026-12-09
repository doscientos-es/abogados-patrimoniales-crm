import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleDollarSign,
  FileText,
  FolderOpen,
  HandCoins,
  ListTodo,
  MessageSquare,
  UsersRound,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { PendingPanel } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { isOverdue } from '@/shared/lib/time-status'

import { PendingHandoffs } from './pending-handoffs'
import { RequiresAttention } from './requires-attention'

const openTask = (status: string) => !['Completada', 'Cancelada'].includes(status)
const PENDING_INVOICE_STATUSES = ['draft', 'cancelled', 'paid']
const UPCOMING_WINDOW_MS = 14 * 86_400_000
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
  const risks = [
    {
      label: 'Tareas vencidas',
      value: dashboard.overdueTasks.length,
      detail: 'Requieren una acción inmediata.',
      to: '/tareas' as const,
    },
    {
      label: 'Fechas críticas',
      value: dashboard.criticalDeadlines.length,
      detail: 'Plazos o hitos que requieren revisión.',
      to: '/tareas' as const,
    },
    {
      label: 'Expedientes en riesgo',
      value: dashboard.casesWithOverdueTask.size,
      detail: 'Tienen al menos una tarea vencida.',
      to: '/expedientes' as const,
    },
  ].filter((risk) => risk.value > 0)

  return (
    <main className="mx-auto max-w-350 space-y-4 pb-8 sm:space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">Inicio</h1>
          <p className="text-muted-foreground mt-1 text-sm">{summary}</p>
        </div>
        <Link
          to="/tareas"
          className={buttonVariants({ size: 'sm', className: 'gap-2 rounded-xl' })}
        >
          <ListTodo className="size-4" aria-hidden="true" /> Ver tareas
        </Link>
      </header>
      {session.user ? <PersonalGmailCard firmId={firmId} userId={session.user.id} /> : null}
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
        className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4"
      >
        {[
          {
            label: 'Tareas pendientes',
            value: dashboard.openTasks.length,
            to: '/tareas' as const,
            icon: ListTodo,
          },
          {
            label: 'Expedientes activos',
            value: dashboard.activeCases.length,
            to: '/expedientes' as const,
            icon: BriefcaseBusiness,
          },
          {
            label: 'Oportunidades activas',
            value: dashboard.activeOpportunities.length,
            to: '/oportunidades' as const,
            icon: UsersRound,
          },
          {
            label: 'Facturas pendientes de cobro',
            value: dashboard.pendingInvoices.length,
            to: '/facturacion' as const,
            icon: CircleDollarSign,
          },
        ].map(({ label, value, to, icon: Icon }) => (
          <Link
            key={label}
            to={to}
            aria-label={`${value} ${label}`}
            className="border-border/70 bg-card hover:border-primary/30 focus-visible:ring-ring flex min-w-0 flex-col gap-2 rounded-xl border p-3 shadow-sm transition-colors outline-none focus-visible:ring-2 sm:gap-3 sm:rounded-2xl sm:p-5"
          >
            <span className="flex items-center gap-2.5 sm:gap-3">
              <span className="bg-primary/8 text-primary flex size-8 shrink-0 items-center justify-center rounded-lg sm:size-10 sm:rounded-xl">
                <Icon className="size-4 sm:size-5" aria-hidden="true" />
              </span>
              <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                {value}
              </span>
            </span>
            <span className="text-muted-foreground text-xs leading-snug font-medium sm:text-sm">
              {label}
            </span>
          </Link>
        ))}
      </section>
      <section
        aria-labelledby="quick-actions-heading"
        className="flex flex-wrap items-center gap-2"
      >
        <span
          id="quick-actions-heading"
          className="text-muted-foreground mr-1 text-xs font-medium tracking-wide uppercase"
        >
          Accesos rápidos
        </span>
        {[
          {
            to: '/expedientes' as const,
            icon: FolderOpen,
            title: 'Expedientes',
          },
          {
            to: '/tareas' as const,
            icon: ListTodo,
            title: 'Tareas',
          },
          {
            to: '/comunicaciones' as const,
            icon: MessageSquare,
            title: 'Comunicaciones',
          },
          {
            to: '/documentos' as const,
            icon: FileText,
            title: 'Documentos',
          },
        ].map(({ to, icon: Icon, title }) => (
          <Link
            key={title}
            to={to}
            className={buttonVariants({
              variant: 'outline',
              size: 'sm',
              className: 'h-9 gap-2 rounded-xl px-3',
            })}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {title}
          </Link>
        ))}
      </section>
      <RequiresAttention
        firmId={firmId}
        userId={session.user?.id ?? null}
        tasks={tasksQuery.data ?? []}
        cases={casesQuery.data ?? []}
        opportunities={opportunitiesQuery.data ?? []}
        now={dashboardTime}
      />
      <PendingHandoffs firmId={firmId} userId={session.user?.id ?? null} />
      <TodayActionInbox
        actions={todayActions}
        relatedRecords={relatedRecords}
        contactNames={contactNames}
        pending={changeTaskStatus.isPending}
        onComplete={async (task) => {
          try {
            await changeTaskStatus.mutateAsync({ task, estado: 'Completada' })
            toast.success('Tarea completada.')
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo completar la tarea.')
          }
        }}
      />
      <DashboardControl dashboard={dashboard} />
      <div className="grid gap-4 lg:grid-cols-3">
        <DashboardCard
          className="lg:col-span-2"
          title="Próximas tareas"
          description="Tareas abiertas ordenadas por vencimiento y criticidad."
          empty="No hay tareas abiertas."
          action={<CardAction to="/tareas" label="Ver tareas" />}
        >
          {dashboard.immediateTasks.map((task) => (
            <Link
              key={task.id}
              to="/tareas"
              className="hover:bg-muted/50 focus-visible:ring-ring -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-md border-b px-2 py-3 transition-colors outline-none last:border-0 focus-visible:ring-2"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{task.titulo}</span>
                <span className="text-muted-foreground block text-xs">
                  {relatedRecords.get(task.expedienteId ?? task.oportunidadId ?? '') ??
                    'Sin vínculo'}{' '}
                  · {formatTaskDueDate(task)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <Badge variant="outline">{task.tipo}</Badge>
                {isOverdue(task.venceEn, dashboardTime) ? (
                  <Badge variant="destructive">Vencida</Badge>
                ) : task.critico ? (
                  <Badge variant="destructive">Crítica</Badge>
                ) : null}
              </span>
            </Link>
          ))}
        </DashboardCard>
        <DashboardCard
          title="Riesgos operativos"
          description="Aspectos que requieren revisión."
          empty=""
        >
          {risks.length ? (
            risks.map((risk) => (
              <Link
                key={risk.label}
                to={risk.to}
                className="hover:bg-muted/50 focus-visible:ring-ring -mx-2 flex items-center gap-3 rounded-md px-2 py-3 transition-colors outline-none focus-visible:ring-2"
              >
                <span className="bg-destructive/10 text-destructive flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-2 text-lg font-semibold tabular-nums">
                  {risk.value}
                </span>
                <span className="min-w-0">
                  <span className="block text-base font-semibold">{risk.label}</span>
                  <span className="text-muted-foreground block text-sm">{risk.detail}</span>
                </span>
                <ArrowRight
                  className="text-muted-foreground ml-auto h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              </Link>
            ))
          ) : (
            <div className="flex items-start gap-3 py-2">
              <CheckCircle2 className="text-success mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p className="text-muted-foreground text-sm">No hay riesgos operativos detectados.</p>
            </div>
          )}
        </DashboardCard>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <DashboardCard
          title="Oportunidades que requieren avance"
          description="Primero las que no tienen seguimiento y las que están en fase de presupuesto."
          empty="No hay oportunidades que requieran seguimiento."
          action={<CardAction to="/oportunidades" label="Ver oportunidades" />}
        >
          {dashboard.attentionOpportunities.slice(0, 5).map((item) => (
            <Link
              key={item.id}
              to="/oportunidades/$id"
              params={{ id: item.id }}
              className="hover:bg-muted/50 focus-visible:ring-ring -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-md border-b px-2 py-3 transition-colors outline-none last:border-0 focus-visible:ring-2"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {item.referencia} · {item.titulo}
                </span>
                <span className="text-muted-foreground block truncate text-xs">
                  {contactNames.get(item.contactoId) ?? 'Contacto no disponible'}
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
                <Badge variant="secondary">{OPPORTUNITY_STAGE_LABELS[item.fase]}</Badge>
                {!dashboard.leadsWithoutFollowUp.some((lead) => lead.id === item.id) ? null : (
                  <Badge variant="outline">Sin seguimiento</Badge>
                )}
              </span>
            </Link>
          ))}
        </DashboardCard>
        <DashboardCard
          title="Cobros pendientes"
          description="Facturas emitidas con saldo pendiente de cobro."
          empty="No hay cobros pendientes."
          action={<CardAction to="/facturacion" label="Ver facturación" />}
        >
          {dashboard.pendingInvoices.slice(0, 5).map((invoice) => (
            <Link
              key={invoice.id}
              to="/facturacion"
              className="hover:bg-muted/50 focus-visible:ring-ring -mx-2 flex items-center justify-between gap-3 rounded-md border-b px-2 py-3 transition-colors outline-none last:border-0 focus-visible:ring-2"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{invoice.referencia}</span>
                <span className="text-muted-foreground block truncate text-xs">
                  {invoice.cliente}
                </span>
              </span>
              <span className="text-warning-foreground shrink-0 text-sm font-semibold tabular-nums">
                {formatCurrency(invoice.importePendiente, invoice.moneda)}
              </span>
            </Link>
          ))}
        </DashboardCard>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <DashboardCard
          title="Actividad reciente"
          description="Últimas actuaciones registradas en los expedientes."
          empty="Todavía no hay actuaciones registradas."
        >
          {dashboard.recentActivities.slice(0, 6).map((activity) => (
            <Link
              key={activity.id}
              to="/expedientes/$id"
              params={{ id: activity.expedienteId }}
              className="hover:bg-muted/50 focus-visible:ring-ring -mx-2 block rounded-md border-b px-2 py-3 transition-colors outline-none last:border-0 focus-visible:ring-2"
            >
              <p className="truncate text-sm font-medium">{activity.titulo}</p>
              <p className="text-muted-foreground text-xs">
                {formatActivityDate(activity.ocurridaEn)} ·{' '}
                {relatedRecords.get(activity.expedienteId) ?? 'Expediente no disponible'}
              </p>
            </Link>
          ))}
        </DashboardCard>
        <DashboardCard
          title="Presupuestos en curso"
          description="Oportunidades que ya han alcanzado la fase de presupuesto."
          empty="No hay presupuestos en curso."
        >
          {dashboard.activeQuoteOpportunities.slice(0, 6).map((item) => (
            <Link
              key={item.id}
              to="/oportunidades/$id"
              params={{ id: item.id }}
              className="hover:bg-muted/50 focus-visible:ring-ring flex items-center justify-between gap-3 rounded-xl border px-3 py-3 transition-colors outline-none focus-visible:ring-2"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {item.referencia} · {item.titulo}
                </span>
                <span className="text-muted-foreground block truncate text-xs">
                  {contactNames.get(item.contactoId) ?? 'Contacto no disponible'}
                </span>
              </span>
              <Badge variant="secondary">{OPPORTUNITY_STAGE_LABELS[item.fase]}</Badge>
            </Link>
          ))}
        </DashboardCard>
      </div>
    </main>
  )
}

function TodayActionInbox({
  actions,
  relatedRecords,
  contactNames,
  pending,
  onComplete,
}: {
  actions: TodayAction[]
  relatedRecords: ReadonlyMap<string, string>
  contactNames: ReadonlyMap<string, string>
  pending: boolean
  onComplete: (task: TareaPersistida) => Promise<void>
}) {
  const actionCount = actions.length
  return (
    <section
      aria-labelledby="today-actions-heading"
      className="border-border/70 bg-card overflow-hidden rounded-2xl border shadow-sm"
    >
      <div className="border-border/70 bg-primary/5 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-5 sm:px-6">
        <div>
          <p className="text-primary text-xs font-semibold tracking-[0.12em] uppercase">
            Bandeja de hoy
          </p>
          <h2 id="today-actions-heading" className="mt-1 font-serif text-xl font-semibold">
            {actionCount ? 'Acciones prioritarias' : 'Todo bajo control.'}
          </h2>
          {actionCount ? (
            <p className="text-muted-foreground mt-1 text-sm">
              {actionCount} {actionCount === 1 ? 'acción mostrada' : 'acciones mostradas'}
            </p>
          ) : null}
        </div>
        {actionCount ? (
          <Link
            to="/tareas"
            className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'shrink-0' })}
          >
            Ver todas <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {actionCount ? (
        <ul className="divide-y">
          {actions.map((action) => (
            <TodayActionRow
              key={action.id}
              action={action}
              relatedRecords={relatedRecords}
              contactNames={contactNames}
              pending={pending}
              onComplete={onComplete}
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground px-5 py-6 text-sm sm:px-6">
          No hay plazos, seguimientos ni cobros que requieran atención inmediata.
        </p>
      )}
    </section>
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
  const toneClass = action.tone === 'riesgo' ? 'bg-destructive' : 'bg-warning'

  if (action.type === 'task') {
    const { task } = action
    return (
      <li className="hover:bg-muted/30 flex flex-wrap items-center gap-3 px-5 py-4 transition-colors sm:px-6">
        <span className={`h-8 w-1 shrink-0 rounded-full ${toneClass}`} aria-hidden="true" />
        <Link
          to="/tareas"
          className="min-w-0 flex-1 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="block text-base font-semibold break-words">{task.titulo}</span>
          <span className="text-muted-foreground block text-sm break-words">
            {relatedRecords.get(task.expedienteId ?? task.oportunidadId ?? '') ?? 'Sin vínculo'} ·{' '}
            {formatTaskDueDate(task)}
          </span>
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          disabled={pending}
          onClick={() => void onComplete(task)}
        >
          <Check className="h-4 w-4" aria-hidden="true" /> Completar
        </Button>
      </li>
    )
  }

  if (action.type === 'opportunity') {
    const { opportunity } = action
    return (
      <li className="hover:bg-muted/30 flex flex-wrap items-center gap-3 px-5 py-4 transition-colors sm:px-6">
        <span className={`h-8 w-1 shrink-0 rounded-full ${toneClass}`} aria-hidden="true" />
        <Link
          to="/oportunidades/$id"
          params={{ id: opportunity.id }}
          className="min-w-0 flex-1 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="block text-base font-semibold break-words">
            {opportunity.referencia} · {opportunity.titulo}
          </span>
          <span className="text-muted-foreground block text-sm break-words">
            Sin seguimiento · {contactNames.get(opportunity.contactoId) ?? 'Contacto no disponible'}
          </span>
        </Link>
        <Link
          to="/oportunidades/$id"
          params={{ id: opportunity.id }}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'shrink-0' })}
        >
          Abrir
        </Link>
      </li>
    )
  }

  const { invoice } = action
  return (
    <li className="hover:bg-muted/30 flex flex-wrap items-center gap-3 px-5 py-4 transition-colors sm:px-6">
      <span className={`h-8 w-1 shrink-0 rounded-full ${toneClass}`} aria-hidden="true" />
      <Link
        to="/facturacion"
        className="min-w-0 flex-1 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
      >
        <span className="block text-base font-semibold break-words">
          Cobro pendiente · {invoice.referencia}
        </span>
        <span className="text-muted-foreground block text-sm break-words">
          {invoice.cliente} · {formatCurrency(invoice.importePendiente, invoice.moneda)}
        </span>
      </Link>
      <Link
        to="/facturacion"
        className={buttonVariants({ variant: 'outline', size: 'sm', className: 'shrink-0' })}
      >
        Revisar
      </Link>
    </li>
  )
}

type MetricTone = 'neutro' | 'exito' | 'aviso' | 'riesgo' | 'info'

type ControlMetric = {
  label: string
  value: number
  to: DashboardRoute
  tone: MetricTone
}

function DashboardControl({ dashboard }: { dashboard: ReturnType<typeof buildDashboardMetrics> }) {
  const groups: Array<{ title: string; icon: typeof CalendarDays; metrics: ControlMetric[] }> = [
    {
      title: 'Trabajo diario',
      icon: CalendarDays,
      metrics: [
        {
          label: 'Tareas pendientes',
          value: dashboard.openTasks.length,
          to: '/tareas',
          tone: 'aviso',
        },
        {
          label: 'Tareas vencidas',
          value: dashboard.overdueTasks.length,
          to: '/tareas',
          tone: 'riesgo',
        },
        {
          label: 'Actuaciones de hoy',
          value: dashboard.todayEvents.length,
          to: '/tareas',
          tone: 'info',
        },
        {
          label: 'Próximas citas',
          value: dashboard.upcomingEvents.length,
          to: '/tareas',
          tone: 'neutro',
        },
      ],
    },
    {
      title: 'Captación',
      icon: UsersRound,
      metrics: [
        {
          label: 'Fechas críticas',
          value: dashboard.criticalDeadlines.length,
          to: '/tareas',
          tone: 'riesgo',
        },
        {
          label: 'Leads nuevos',
          value: dashboard.newLeads.length,
          to: '/oportunidades',
          tone: 'info',
        },
        {
          label: 'Sin seguimiento',
          value: dashboard.leadsWithoutFollowUp.length,
          to: '/oportunidades',
          tone: 'aviso',
        },
        {
          label: 'Expedientes activos',
          value: dashboard.activeCases.length,
          to: '/expedientes',
          tone: 'exito',
        },
      ],
    },
    {
      title: 'Onboarding y cobros',
      icon: HandCoins,
      metrics: [
        {
          label: 'Pendientes de elaboración',
          value: dashboard.preparationQuotes.length,
          to: '/oportunidades',
          tone: 'aviso',
        },
        {
          label: 'Pendientes de validación',
          value: dashboard.validationQuotes.length,
          to: '/oportunidades',
          tone: 'riesgo',
        },
        {
          label: 'Enviados sin respuesta',
          value: dashboard.sentQuotes.length,
          to: '/oportunidades',
          tone: 'info',
        },
        {
          label: 'Proformas pendientes',
          value: dashboard.pendingProformas.length,
          to: '/onboarding',
          tone: 'aviso',
        },
        {
          label: 'Expedientes con actuación vencida',
          value: dashboard.casesWithOverdueTask.size,
          to: '/expedientes',
          tone: 'riesgo',
        },
      ],
    },
  ]

  return (
    <section aria-label="Centro de control operativo">
      <div className="mb-4">
        <h2 className="font-serif text-xl font-semibold">Resumen operativo</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Una visión de la actividad del despacho.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {groups.map((group) => (
          <MetricGroup key={group.title} {...group} />
        ))}
      </div>
    </section>
  )
}

function MetricGroup({
  title,
  icon: Icon,
  metrics,
}: {
  title: string
  icon: typeof CalendarDays
  metrics: ControlMetric[]
}) {
  return (
    <div className="border-border/70 bg-card rounded-2xl border p-5 shadow-sm">
      <div className="mb-3 flex items-center gap-3">
        <span className="bg-primary/8 text-primary flex size-9 items-center justify-center rounded-xl">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <ul className="divide-y">
        {metrics.map((metric) => (
          <CompactMetric key={metric.label} {...metric} />
        ))}
      </ul>
    </div>
  )
}

function CompactMetric({ label, value, tone, to }: ControlMetric) {
  const valueClass = {
    neutro: 'text-foreground',
    exito: 'text-success',
    aviso: 'text-warning-foreground',
    riesgo: 'text-destructive',
    info: 'text-primary',
  }[tone]
  return (
    <li className="list-none">
      <Link
        to={to}
        className="hover:bg-muted/50 focus-visible:ring-ring group -mx-2 flex min-w-0 items-center gap-2 rounded-lg px-2 py-2.5 transition-colors outline-none focus-visible:ring-2"
      >
        <span className="text-muted-foreground min-w-0 flex-1 text-sm">{label}</span>
        <span className={`text-base font-semibold tabular-nums ${valueClass}`}>{value}</span>
        <ArrowRight
          className="text-muted-foreground h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden="true"
        />
        <span className="sr-only">Ver listado de {label}</span>
      </Link>
    </li>
  )
}

function CardAction({ to, label }: { to: DashboardRoute; label: string }) {
  return (
    <Link
      to={to}
      className="text-primary hover:text-primary/80 focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm text-xs font-medium outline-none focus-visible:ring-2"
    >
      {label} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  )
}

function DashboardCard({
  title,
  description,
  empty,
  children,
  className,
  action,
}: {
  title: string
  description?: string
  empty: string
  children: ReactNode
  className?: string
  action?: ReactNode
}) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children)
  return (
    <Card className={`border-border/70 rounded-2xl shadow-sm ${className ?? ''}`}>
      <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
        <div className="min-w-0">
          <CardTitle className="text-base font-semibold">{title}</CardTitle>
          {description ? <p className="text-muted-foreground mt-1 text-sm">{description}</p> : null}
        </div>
        {action}
      </CardHeader>
      <CardContent>
        {hasChildren ? children : <p className="text-muted-foreground text-sm">{empty}</p>}
      </CardContent>
    </Card>
  )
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

function formatActivityDate(value: string) {
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  )
}

function formatTaskDueDate(task: TareaPersistida) {
  if (!task.venceEn) return 'Sin fecha'
  const prefix = task.tipo === 'Plazo' ? 'Límite' : 'Fecha'
  return `${prefix} ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(
    new Date(task.venceEn),
  )}`
}
