import {
  DropdownMenu,
  DropdownMenuItem,
  Select,
  SelectContent,
  SelectItem,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@doscientos/ui'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  ContactRound,
  MoreHorizontal,
  Pencil,
} from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { PendingPanel } from '@/components/common'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { UnderlineTabs } from '@/components/ui/underline-tabs'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useContacto, type ContactoPersistido } from '@/features/contactos'
import {
  OPPORTUNITY_STAGE_LABELS,
  OPPORTUNITY_TRANSITIONS,
  OpportunityEditForm,
  opportunityTransitionNeedsReason,
  useActualizarOportunidad,
  useArchivarOportunidad,
  useMiembrosDespacho,
  useOportunidad,
  useTransicionarOportunidad,
  type OportunidadPersistida,
} from '@/features/crm'
import {
  canHoldAppointment,
  estadoAsistente,
  isAppointment,
  isFirstMeeting,
  pickFirstMeeting,
} from '@/features/crm/application/first-meeting-cycle'
import { leerViabilidad, permitePrimeraCita } from '@/features/crm/application/initial-viability'
import { subestadoVisible } from '@/features/crm/application/lead-milestones'
import { decisionActual } from '@/features/crm/application/qualification-decision'
import { versionEnviada } from '@/features/crm/application/quote-acceptance'
import { leerEditor } from '@/features/crm/application/quote-editor'
import { usePracticeAreas } from '@/features/crm/infrastructure/practice-areas'
import { FirstMeetingAssistant } from '@/features/crm/ui/first-meeting-assistant'
import { LeadChatgptAction } from '@/features/crm/ui/lead-chatgpt-action'
import { LeadConflictMatches } from '@/features/crm/ui/lead-conflict-matches'
import { LeadFirstMeetingTab } from '@/features/crm/ui/lead-first-meeting-tab'
import {
  LeadParticipantsTree,
  LinkedCaseParticipants,
} from '@/features/crm/ui/lead-participants-tree'
import { LeadQualificationDecision } from '@/features/crm/ui/lead-qualification-decision'
import { LeadViabilityPanel } from '@/features/crm/ui/lead-viability-panel'
import { LeadWorkspace } from '@/features/crm/ui/lead-workspace'
import { NoNextActionWarning } from '@/features/crm/ui/no-next-action-warning'
import { QuoteAcceptancePanel } from '@/features/crm/ui/quote-acceptance-panel'
import { QuoteEditor } from '@/features/crm/ui/quote-editor'
import { QuoteSendPanel } from '@/features/crm/ui/quote-send-panel'
import { MatterEconomyPanel } from '@/features/facturacion/ui/matter-economy-panel'
import { ContextCriticalNotes } from '@/features/notas/ui/critical-notes-banner'
import { HITO_ONBOARDING_LABEL, hitoOnboarding, useOnboardingDelLead } from '@/features/onboarding'
import { LeadOnboardingPanel } from '@/features/onboarding/ui/lead-onboarding-panel'
import { useTareasPersistentes, type TareaPersistida } from '@/features/tareas'
import { TaskDetailDialog } from '@/features/tareas/ui/task-detail-dialog'
import type { OpportunityStage } from '@/shared/infrastructure/supabase'

export type LeadDetailTab =
  | 'summary'
  | 'firstMeeting'
  | 'tasks'
  | 'communications'
  | 'notes'
  | 'quote'
  | 'sent'
  | 'documents'
  | 'acceptance'
  | 'onboarding'
  | 'economic'
  | 'history'

function isLeadTab(tab: unknown): tab is LeadDetailTab {
  if (typeof tab !== 'string') return false
  if (tab === 'sent' || tab === 'acceptance') return true
  return LEAD_DETAIL_TABS.some((candidate) => candidate.id === tab)
}

const LEAD_DETAIL_TABS: ReadonlyArray<{ id: LeadDetailTab; label: string }> = [
  { id: 'summary', label: 'Resumen' },
  { id: 'firstMeeting', label: 'Citas' },
  { id: 'quote', label: 'Presupuesto' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'economic', label: 'Económico' },
  { id: 'tasks', label: 'Tareas' },
  { id: 'communications', label: 'Comunicaciones' },
  { id: 'notes', label: 'Notas internas' },
  { id: 'documents', label: 'Documentación' },
  { id: 'history', label: 'Histórico' },
]

type QuoteTab = 'quote' | 'sent' | 'acceptance'

const QUOTE_DETAIL_TABS: ReadonlyArray<{ id: QuoteTab; label: string }> = [
  { id: 'quote', label: 'Presupuesto' },
  { id: 'sent', label: 'Envío' },
  { id: 'acceptance', label: 'Validación y aceptación' },
]

function isQuoteTab(tab: LeadDetailTab): tab is QuoteTab {
  return tab === 'quote' || tab === 'sent' || tab === 'acceptance'
}

export const Route = createFileRoute('/oportunidades/$id')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: LeadDetailTab | undefined; appointmentId?: string | undefined } => {
    const tab = search['tab']
    if (tab === 'engagement') return { tab: 'acceptance' }
    if (tab === 'contact') return { tab: 'summary' }
    if (tab === 'qualification') return { tab: 'firstMeeting' }
    return isLeadTab(tab)
      ? {
          tab,
          ...(tab === 'firstMeeting' && typeof search['appointmentId'] === 'string'
            ? { appointmentId: search['appointmentId'] }
            : {}),
        }
      : {}
  },
  head: () => ({
    meta: [
      { title: 'Ficha de Lead — LEX' },
      {
        name: 'description',
        content:
          'Ficha completa del Lead: situación comercial, contacto, cualificación, tareas, notas internas e historial.',
      },
      { property: 'og:title', content: 'Ficha de Lead — LEX' },
      {
        property: 'og:description',
        content: 'Toda la información comercial del Lead en una única pantalla.',
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: FichaOportunidadPage,
})

function FichaOportunidadPage() {
  const { id } = Route.useParams()
  const { tab, appointmentId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const session = useAuthSession()
  const membership = useActiveMembership(
    session.status === 'signed-in' ? session.user.id : undefined,
  )
  const firmId = membership.data?.firmId
  const practiceAreas = usePracticeAreas(firmId)
  const oportunidad = useOportunidad(firmId, id)
  const contacto = useContacto(firmId, oportunidad.data?.contactoId ?? '')
  const onboarding = useOnboardingDelLead(firmId, oportunidad.data?.id ?? '')
  const miembros = useMiembrosDespacho(firmId)
  const tareas = useTareasPersistentes(firmId)
  const actualizar = useActualizarOportunidad(firmId)
  const activeTab: LeadDetailTab = isLeadTab(tab) ? tab : 'summary'
  const mainTab = isQuoteTab(activeTab) ? 'quote' : activeTab
  const [autoQuote, setAutoQuote] = useState(false)
  const setActiveTab = (nextTab: LeadDetailTab) => {
    void navigate({ search: { tab: nextTab === 'summary' ? undefined : nextTab } })
  }

  if (session.status === 'loading') {
    return (
      <PendingPanel title="Cargando oportunidad" description="Consultando el despacho activo…" />
    )
  }
  if (session.status !== 'signed-in') {
    return (
      <PendingPanel
        title="Oportunidad no disponible"
        description="Necesitas una sesión y una membresía activa en un despacho."
      />
    )
  }
  if (membership.isPending) {
    return (
      <PendingPanel title="Cargando oportunidad" description="Consultando el despacho activo…" />
    )
  }
  if (!membership.data) {
    return (
      <PendingPanel
        title="Oportunidad no disponible"
        description="Tu usuario no tiene una membresía activa en un despacho."
      />
    )
  }
  if (oportunidad.isPending) {
    return (
      <PendingPanel title="Cargando oportunidad" description="Consultando datos del despacho…" />
    )
  }
  if (oportunidad.isError) {
    return (
      <PendingPanel
        title="No se pudo cargar la oportunidad"
        description={oportunidad.error.message}
      />
    )
  }
  if (!oportunidad.data) {
    return (
      <PendingPanel
        title="Oportunidad no encontrada"
        description="No existe o no pertenece al despacho activo."
      />
    )
  }

  const data = oportunidad.data
  const relatedTasks = (tareas.data ?? []).filter((task) => task.oportunidadId === data.id)
  const firstMeetingTask = pickFirstMeeting(
    relatedTasks.filter((task) => !task.expedienteId),
    data.id,
  )
  const firstMeetingHeld = hasHeldFirstMeeting(relatedTasks, data.id)
  const qualification = decisionActual(data.detalles)
  const qualificationPending =
    firstMeetingHeld && !qualification && !data.archivadoEn && !['won', 'lost'].includes(data.fase)
  const hasSavedQuote = Boolean(leerEditor(data.detalles)?.actual || versionEnviada(data.detalles))
  const canAccessQuote = firstMeetingHeld || hasSavedQuote
  const participantsBox = onboarding.data?.expedienteId ? (
    <LinkedCaseParticipants firmId={membership.data.firmId} caseId={onboarding.data.expedienteId} />
  ) : data.fase === 'won' && (onboarding.isPending || onboarding.isError) ? (
    <p role="status" className="text-muted-foreground text-sm">
      {onboarding.isError
        ? 'No se pudo comprobar el expediente vinculado.'
        : 'Consultando el expediente vinculado…'}
    </p>
  ) : (
    <LeadParticipantsTree
      firmId={membership.data.firmId}
      opportunity={data}
      clienteNombre={contactName(contacto.data)}
      currentUserId={session.user.id}
    />
  )
  const memberName = miembros.data?.find((member) => member.id === data.asignadoId)?.nombre
  const viability = leerViabilidad(data.detalles)
  const viabilityAllowsMeeting = permitePrimeraCita(viability.choice)
  const viabilityTask = relatedTasks.find((task) => task.id === viability.taskId)
  const viabilityActor =
    !data.archivadoEn &&
    (data.asignadoId === session.user.id ||
      viabilityTask?.asignadoId === session.user.id ||
      viabilityTask?.creadaPorId === session.user.id ||
      ['owner', 'admin', 'lawyer'].includes(membership.data.role))
  const showFirstMeetingAssistant = Boolean(
    firstMeetingTask &&
    activeTab !== 'firstMeeting' &&
    viabilityAllowsMeeting &&
    ['programada', 'en_curso', 'no_asistencia'].includes(
      estadoAsistente(firstMeetingTask.reunion),
    ) &&
    !['Completada', 'Cancelada'].includes(firstMeetingTask.estado) &&
    ['entry', 'qualification', 'first_meeting'].includes(data.fase) &&
    !asRecord(data.detalles)['presupuesto'] &&
    !asRecord(data.detalles)['aceptacion'] &&
    !asRecord(data.detalles)['contratacion'],
  )
  return (
    <main className="space-y-5">
      <ContextCriticalNotes
        firmId={membership.data.firmId}
        contactId={data.contactoId}
        leadId={data.id}
        caseId={onboarding.data?.expedienteId ?? null}
      />
      <header className="space-y-4 pb-2">
        <div>
          <Link
            to="/oportunidades"
            search={{ vista: 'todas', abrir: '' }}
            className={buttonVariants({
              variant: 'ghost',
              size: 'sm',
              className: '-ml-2 text-muted-foreground',
            })}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Leads
          </Link>
        </div>
        <div className="flex flex-col items-start gap-3 xl:flex-row xl:items-end xl:justify-between xl:gap-6">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl leading-tight font-semibold text-balance break-words">
                {data.titulo}
              </h1>
              <Badge variant="outline" className="font-mono text-xs">
                {data.referencia}
              </Badge>
              <Badge className="text-xs">
                {onboarding.data
                  ? HITO_ONBOARDING_LABEL[hitoOnboarding(onboarding.data)]
                  : OPPORTUNITY_STAGE_LABELS[data.fase]}
              </Badge>
              {qualificationPending ? (
                <Badge variant="outline">Pendiente de cualificar</Badge>
              ) : null}
              <Badge variant="secondary" className="text-xs">
                {subestadoVisible(data.fase, data.subestado, data.detalles)}
              </Badge>
            </div>
            <p className="text-muted-foreground mt-1 max-w-3xl text-sm leading-relaxed break-words">
              {leadDescription(data)}
            </p>
            {!data.archivadoEn &&
            (data.fase === 'won' || onboarding.data) &&
            activeTab !== 'onboarding' ? (
              <Button type="button" className="mt-2" onClick={() => setActiveTab('onboarding')}>
                Continuar en Onboarding
              </Button>
            ) : null}
          </div>
          <LeadHeroActions
            stage={data.fase}
            contactId={data.contactoId}
            canEdit={!data.archivadoEn}
            onSelectTab={setActiveTab}
            chatAction={
              <LeadChatgptAction
                key={`${membership.data.firmId}:${data.id}:${session.user.id}`}
                scope={{ firmId: membership.data.firmId, leadId: data.id, userId: session.user.id }}
              />
            }
          />
        </div>
      </header>
      {showFirstMeetingAssistant && firstMeetingTask ? (
        <FirstMeetingAssistant
          firmId={membership.data.firmId}
          task={firstMeetingTask}
          reference={data.referencia}
          contactName={contacto.data ? contactName(contacto.data) : ''}
          canEdit={
            !data.archivadoEn &&
            canHoldAppointment(firstMeetingTask, session.user.id, membership.data.role)
          }
          currentUserId={session.user.id}
          onStarted={() =>
            void navigate({ search: { tab: 'firstMeeting', appointmentId: firstMeetingTask.id } })
          }
        />
      ) : null}
      {!data.archivadoEn &&
      !['won', 'lost'].includes(data.fase) &&
      tareas.isSuccess &&
      !nextLeadAction(relatedTasks) ? (
        <NoNextActionWarning onDefine={() => setActiveTab('tasks')} />
      ) : null}
      {viability.managed &&
      (activeTab === 'summary' ||
        activeTab === 'firstMeeting' ||
        activeTab === 'communications') ? (
        <LeadViabilityPanel
          key={data.id}
          opportunity={data}
          firmId={membership.data.firmId}
          tasks={relatedTasks}
          tasksLoaded={tareas.isSuccess}
          canAct={viabilityActor}
          conflictSearch={
            <LeadConflictMatches
              key={`${data.id}:${data.version}:${session.user.id}`}
              firmId={membership.data.firmId}
              opportunity={data}
            />
          }
          members={miembros.data ?? []}
          contact={{ email: contacto.data?.email ?? '', phone: contacto.data?.telefono ?? '' }}
        />
      ) : null}
      <LeadDetailTabs activeTab={activeTab} onSelectTab={setActiveTab} />
      <section
        id={`lead-detail-panel-${mainTab}`}
        role="tabpanel"
        aria-labelledby={`lead-detail-tab-${mainTab}`}
      >
        {activeTab === 'summary' ? (
          <div className="space-y-4">
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,390px)] xl:items-start">
              <LeadSummary
                opportunity={data}
                memberName={memberName}
                tasks={relatedTasks}
                tasksLoading={tareas.isPending}
                onSelectTab={setActiveTab}
              />
              <aside aria-label="Personas del asunto" className="space-y-4">
                <LeadPrimaryContactCard
                  opportunity={data}
                  contact={contacto.data}
                  contactLoading={contacto.isPending}
                />
                {participantsBox}
              </aside>
            </div>
            {data.archivadoEn ? (
              <Card>
                <CardContent className="pt-6 text-sm">
                  Lead archivado: {data.motivoArchivo || 'sin motivo visible'}.
                </CardContent>
              </Card>
            ) : (
              <OpportunityEditForm
                key={`edit-${data.id}-${data.version}`}
                id="lead-edit-details"
                oportunidad={data}
                miembros={miembros.data ?? []}
                practiceAreas={practiceAreas.data ?? []}
                miembrosCargando={miembros.isPending}
                miembrosError={miembros.isError}
                guardando={actualizar.isPending}
                onSave={async (input) => {
                  await actualizar.mutateAsync(input)
                }}
              />
            )}
          </div>
        ) : null}
        {activeTab === 'firstMeeting' ? (
          <div className="space-y-4">
            <LeadFirstMeetingTab
              key={appointmentId ?? data.id}
              appointmentId={appointmentId}
              opportunity={data}
              firmId={membership.data.firmId}
              members={miembros.data ?? []}
              allowScheduling={
                viabilityAllowsMeeting && (!viability.managed || Boolean(viability.conflictAt))
              }
              contactId={data.contactoId}
              contactName={contacto.data ? contactName(contacto.data) : 'Contacto principal'}
              currentUserId={session.user.id}
              memberRole={membership.data.role}
              canEdit={!data.archivadoEn}
            />
            {firstMeetingHeld || qualification ? (
              <LeadQualificationDecision
                opportunity={data}
                firmId={membership.data.firmId}
                canEdit={firstMeetingHeld && !data.archivadoEn}
                currentUserId={session.user.id}
                onOpenQuote={() => {
                  setAutoQuote(true)
                  setActiveTab('quote')
                }}
              />
            ) : null}
          </div>
        ) : null}
        {activeTab === 'tasks' ? (
          <LeadWorkspace opportunity={data} firmId={membership.data.firmId} section="tasks" />
        ) : null}
        {activeTab === 'communications' ? (
          <LeadWorkspace
            opportunity={data}
            firmId={membership.data.firmId}
            section="communications"
          />
        ) : null}
        {activeTab === 'notes' ? (
          <LeadWorkspace opportunity={data} firmId={membership.data.firmId} section="notes" />
        ) : null}
        {activeTab === 'documents' ? (
          <LeadWorkspace opportunity={data} firmId={membership.data.firmId} section="documents" />
        ) : null}
        {activeTab === 'history' ? (
          <LeadWorkspace opportunity={data} firmId={membership.data.firmId} section="history" />
        ) : null}
        {activeTab === 'economic' ? (
          <MatterEconomyPanel firmId={membership.data.firmId} scope="lead" id={data.id} />
        ) : null}
        {activeTab === 'onboarding' ? (
          <div className="space-y-4">
            <LeadOnboardingPanel
              firmId={membership.data.firmId}
              opportunity={data}
              contactEmail={contacto.data?.email ?? null}
              contactName={contacto.data ? contactName(contacto.data) : null}
              proformaAction={
                <QuoteAcceptancePanel
                  firmId={membership.data.firmId}
                  opportunity={data}
                  cliente={{
                    nombre: contactName(contacto.data),
                    email: contacto.data?.email ?? '',
                    ...(contacto.data?.nif ? { nif: contacto.data.nif } : {}),
                  }}
                  canEdit={!data.archivadoEn}
                  onIrPresupuesto={() => setActiveTab('quote')}
                  soloProforma
                />
              }
            />
            {participantsBox}
          </div>
        ) : null}
        {isQuoteTab(activeTab) && !canAccessQuote ? (
          <div className="space-y-4">
            <Card>
              <CardContent className="space-y-3 pt-6">
                <p className="text-sm">
                  {tareas.isPending
                    ? 'Comprobando la primera cita…'
                    : tareas.isError
                      ? 'No se pudo comprobar si la primera cita se ha celebrado.'
                      : 'El presupuesto se habilita después de celebrar la primera cita.'}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveTab('firstMeeting')}
                >
                  Ir a Citas
                </Button>
              </CardContent>
            </Card>
            {!data.archivadoEn ? (
              <OpportunityArchiveCard
                opportunityId={data.id}
                version={data.version}
                firmId={firmId}
              />
            ) : null}
          </div>
        ) : null}
        {isQuoteTab(activeTab) && canAccessQuote ? (
          <div className="space-y-4">
            <UnderlineTabs
              idPrefix="lead-quote-tab"
              panelIdPrefix="lead-quote-panel"
              items={QUOTE_DETAIL_TABS.map(({ id, label }) => ({ id, label }))}
              value={activeTab}
              onChange={setActiveTab}
            />
            <div
              id={`lead-quote-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`lead-quote-tab-${activeTab}`}
            >
              {activeTab === 'quote' ? (
                <QuoteEditor
                  key={data.id}
                  firmId={membership.data.firmId}
                  opportunity={data}
                  cliente={{
                    nombre: contactName(contacto.data),
                    email: contacto.data?.email ?? '',
                    ...(contacto.data?.nif ? { nif: contacto.data.nif } : {}),
                  }}
                  canEdit={!data.archivadoEn && data.fase !== 'lost'}
                  autoCrear={autoQuote}
                  onAutoCrearHecho={() => setAutoQuote(false)}
                />
              ) : null}
              {activeTab === 'sent' ? (
                <QuoteSendPanel
                  firmId={membership.data.firmId}
                  opportunity={data}
                  nombrePila={
                    contacto.data?.tipoPersona === 'Persona física' ? contacto.data.nombre : ''
                  }
                  cliente={{
                    nombre: contactName(contacto.data),
                    email: contacto.data?.email ?? '',
                    ...(contacto.data?.nif ? { nif: contacto.data.nif } : {}),
                  }}
                  canEdit={!data.archivadoEn}
                />
              ) : null}
              {activeTab === 'acceptance' ? (
                <div className="space-y-4">
                  <PendingFirstMeetingWarning
                    opportunityId={data.id}
                    tasks={tareas.data ?? []}
                    tasksError={tareas.isError}
                    onReview={() => setActiveTab('firstMeeting')}
                  />
                  <QuoteAcceptancePanel
                    firmId={membership.data.firmId}
                    opportunity={data}
                    cliente={{
                      nombre: contactName(contacto.data),
                      email: contacto.data?.email ?? '',
                      ...(contacto.data?.nif ? { nif: contacto.data.nif } : {}),
                    }}
                    canEdit={!data.archivadoEn}
                    onIrPresupuesto={() => setActiveTab('quote')}
                    onContinuarOnboarding={() => setActiveTab('onboarding')}
                  />
                  {!data.archivadoEn ? (
                    <>
                      <OpportunityTransitionCard
                        key={`${data.id}-${data.version}`}
                        opportunityId={data.id}
                        firmId={firmId}
                        stage={data.fase}
                      />
                      <OpportunityArchiveCard
                        opportunityId={data.id}
                        version={data.version}
                        firmId={firmId}
                      />
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </main>
  )
}

export function hasHeldFirstMeeting(tasks: TareaPersistida[], opportunityId: string) {
  return tasks.some(
    (task) =>
      task.oportunidadId === opportunityId &&
      !task.expedienteId &&
      task.estado !== 'Cancelada' &&
      isFirstMeeting(task) &&
      estadoAsistente(task.reunion) === 'finalizada',
  )
}

export function PendingFirstMeetingWarning({
  opportunityId,
  tasks,
  tasksError,
  onReview,
}: {
  opportunityId: string
  tasks: TareaPersistida[]
  tasksError: boolean
  onReview: () => void
}) {
  const pending = tasks.some(
    (task) =>
      task.oportunidadId === opportunityId &&
      !['Completada', 'Cancelada'].includes(task.estado) &&
      isFirstMeeting(task) &&
      ['pendiente', 'programada', 'en_curso'].includes(estadoAsistente(task.reunion)),
  )
  if (!pending && !tasksError) return null
  return (
    <div
      role="status"
      className="bg-warning/10 text-warning-foreground rounded-lg border p-4 text-sm"
    >
      <p>
        {tasksError
          ? 'No se pudo comprobar el estado de la primera cita.'
          : 'La primera cita sigue pendiente o en curso. Aceptar el presupuesto no la cierra automáticamente.'}
      </p>
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReview}>
        Revisar citas
      </Button>
    </div>
  )
}

export function LeadHeroActions({
  stage,
  contactId,
  canEdit = true,
  onSelectTab,
  chatAction,
}: {
  stage: OpportunityStage
  contactId: string
  canEdit?: boolean
  onSelectTab: (tab: LeadDetailTab) => void
  chatAction?: ReactNode
}) {
  const canAdvance = canEdit && OPPORTUNITY_TRANSITIONS[stage].some((target) => target !== 'lost')

  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-2 xl:shrink-0 xl:justify-end"
      aria-label="Acciones rápidas del Lead"
    >
      <a
        href="#lead-new-task"
        className={buttonVariants({ size: 'sm' })}
        onClick={() => onSelectTab('tasks')}
      >
        <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Añadir tarea
      </a>
      {canAdvance ? (
        <a
          href="#lead-stage-transition"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          onClick={() => onSelectTab('acceptance')}
        >
          Avanzar de fase <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </a>
      ) : null}
      {chatAction}
      <DropdownMenu
        trigger={
          <Button type="button" variant="outline" size="sm">
            <MoreHorizontal aria-hidden="true" /> Más opciones
          </Button>
        }
        placement="bottom end"
        className="min-w-44"
      >
        <DropdownMenuItem
          href={`/contactos/${encodeURIComponent(contactId)}`}
          textValue="Ver contacto"
        >
          <ContactRound aria-hidden="true" /> Ver contacto
        </DropdownMenuItem>
        {canEdit ? (
          <DropdownMenuItem
            href="#lead-edit-details"
            onAction={() => onSelectTab('summary')}
            textValue="Editar Lead"
          >
            <Pencil aria-hidden="true" /> Editar Lead
          </DropdownMenuItem>
        ) : null}
      </DropdownMenu>
    </div>
  )
}

export function LeadSummary({
  opportunity,
  memberName,
  tasks,
  tasksLoading,
  onSelectTab,
}: {
  opportunity: OportunidadPersistida
  memberName: string | undefined
  tasks: TareaPersistida[]
  tasksLoading: boolean
  onSelectTab: (tab: LeadDetailTab) => void
}) {
  const nextAction = nextLeadAction(tasks)
  const firstMeeting = firstMeetingStatus(tasks)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const waiting = nextAction?.estado === 'En espera'
  const actionDate = waiting ? nextAction.revisarEn : nextAction?.venceEn
  const canBook =
    nextAction && isAppointment(nextAction) && estadoAsistente(nextAction.reunion) === 'pendiente'
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Situación del Lead</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            <LeadSummaryItem label="Fase" value={OPPORTUNITY_STAGE_LABELS[opportunity.fase]} />
            <LeadSummaryItem label="Responsable" value={memberName ?? 'Sin asignar'} />
            <LeadSummaryItem label="Origen" value={opportunity.origen || 'No indicado'} />
            <LeadSummaryItem label="Tiempo como Lead" value={leadAge(opportunity.creada)} />
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Siguiente acción</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {tasksLoading ? (
            <p className="text-muted-foreground text-sm">Cargando tareas vinculadas…</p>
          ) : nextAction ? (
            <>
              <div>
                <p className="text-sm font-medium">{nextAction.titulo}</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  {waiting
                    ? actionDate
                      ? `En espera hasta el ${formatDate(actionDate)}`
                      : 'En espera'
                    : actionDate
                      ? `Prevista el ${nextAction.tipo === 'Evento' ? formatDateTime(actionDate) : formatDate(actionDate)}`
                      : 'Sin fecha'}
                </p>
              </div>
              <Button type="button" size="sm" onClick={() => setSelectedTaskId(nextAction.id)}>
                {canBook && !waiting ? 'Concertar cita' : 'Abrir siguiente acción'}
              </Button>
            </>
          ) : (
            <>
              <p className="text-muted-foreground text-sm">Sin siguiente acción</p>
              <a
                href="#lead-new-task"
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                onClick={() => onSelectTab('tasks')}
              >
                Definir siguiente acción
              </a>
            </>
          )}
          <TaskDetailDialog
            taskId={selectedTaskId}
            onOpenTask={setSelectedTaskId}
            onOpenChange={(open) => {
              if (!open) setSelectedTaskId(null)
            }}
          />
        </CardContent>
      </Card>
      <LeadContextSummary opportunity={opportunity} />
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle className="text-base">Hitos del Lead</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-5 sm:grid-cols-3">
            <LeadSummaryItem label="Primera cita" value={firstMeeting} />
            <LeadSummaryItem label="Presupuesto" value={quoteStatus(opportunity.fase)} />
            <LeadSummaryItem label="Aceptación" value={acceptanceStatus(opportunity.fase)} />
          </dl>
        </CardContent>
      </Card>
    </div>
  )
}

export function LeadContextSummary({ opportunity }: { opportunity: OportunidadPersistida }) {
  const details = asRecord(opportunity.detalles)
  const initial = asRecord(details['informacionInicial'])
  const urgency = asRecord(details['urgencia'])

  return (
    <Card className="lg:col-span-3">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Contexto del Lead</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <LeadSummaryItem label="Asunto" value={opportunity.titulo || '—'} />
          <LeadSummaryItem label="Área jurídica" value={opportunity.area || '—'} />
          <LeadSummaryItem label="Qué ha ocurrido" value={contextValue(initial['queHaOcurrido'])} />
          <LeadSummaryItem label="Qué solicita" value={contextValue(initial['queSolicita'])} />
          <LeadSummaryItem
            label="Procedimiento iniciado"
            value={contextValue(initial['procedimientoIniciado'])}
          />
          <LeadSummaryItem
            label="Documentación manifestada"
            value={contextValue(initial['documentacionManifestada'])}
          />
          <LeadSummaryItem label="Urgencia / fecha relevante" value={urgencyValue(urgency)} />
        </dl>
      </CardContent>
    </Card>
  )
}

export function LeadPrimaryContactCard({
  opportunity,
  contact,
  contactLoading,
}: {
  opportunity: OportunidadPersistida
  contact: ContactoPersistido | null | undefined
  contactLoading: boolean
}) {
  const role = textValue(asRecord(asRecord(opportunity.detalles)['rolContacto'])['rol'])

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Cliente principal</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full">
            <ContactRound className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {contactLoading ? 'Cargando contacto…' : contactName(contact)}
            </p>
            <p className="text-muted-foreground mt-0.5 text-xs">
              {role ? `Rol en el Lead · ${role}` : 'Rol en el Lead sin indicar'}
            </p>
          </div>
        </div>
        <dl>
          <LeadSummaryItem label="Fecha de entrada" value={formatDate(opportunity.creada)} />
        </dl>
        <Link
          to="/contactos/$id"
          params={{ id: opportunity.contactoId }}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'w-full' })}
        >
          Ver ficha de contacto
        </Link>
      </CardContent>
    </Card>
  )
}

function LeadSummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</dt>
      <dd className="mt-1 text-sm leading-relaxed font-medium break-words whitespace-pre-wrap">
        {value}
      </dd>
    </div>
  )
}

export function LeadDetailTabs({
  activeTab,
  onSelectTab,
}: {
  activeTab: LeadDetailTab
  onSelectTab: (tab: LeadDetailTab) => void
}) {
  return (
    <UnderlineTabs
      idPrefix="lead-detail-tab"
      panelIdPrefix="lead-detail-panel"
      items={LEAD_DETAIL_TABS.map(({ id, label }) => ({ id, label }))}
      value={isQuoteTab(activeTab) ? 'quote' : activeTab}
      onChange={onSelectTab}
    />
  )
}

function OpportunityArchiveCard({
  opportunityId,
  version,
  firmId,
}: {
  opportunityId: string
  version: number
  firmId: string | undefined
}) {
  const navigate = useNavigate()
  const archive = useArchivarOportunidad(firmId)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')

  const submit = async () => {
    try {
      await archive.mutateAsync({ id: opportunityId, versionEsperada: version, motivo: reason })
      toast.success('Lead archivado con su historial.')
      await navigate({ to: '/oportunidades', search: { vista: 'todas', abrir: '' } })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo archivar el Lead.')
    }
  }

  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-4 pt-6">
        <p className="text-muted-foreground text-sm">
          Archivar conserva la ficha y su auditoría, pero la retira del pipeline activo.
        </p>
        <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
          <Archive className="h-4 w-4" /> Archivar Lead
        </Button>
      </CardContent>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archivar Lead</AlertDialogTitle>
            <AlertDialogDescription>
              El Lead dejará de aparecer en el pipeline. Indica el motivo para conservar una traza
              profesional de la decisión.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <Label htmlFor="opportunity-archive-reason">Motivo del archivo</Label>
            <Textarea
              id="opportunity-archive-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={1000}
              rows={4}
              required
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archive.isPending}>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={archive.isPending || !reason.trim()}
              onClick={() => void submit()}
            >
              {archive.isPending ? 'Archivando…' : 'Confirmar archivo'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

function OpportunityTransitionCard({
  opportunityId,
  firmId,
  stage,
}: {
  opportunityId: string
  firmId: string | undefined
  stage: OpportunityStage
}) {
  const destinations = OPPORTUNITY_TRANSITIONS[stage]
  const initialTarget = destinations.find((target) => target !== 'lost') ?? destinations[0]

  if (!initialTarget) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm">
          Este Lead está en una fase terminal. Su reapertura requiere un flujo específico con
          justificación.
        </CardContent>
      </Card>
    )
  }

  return (
    <TransitionForm
      opportunityId={opportunityId}
      firmId={firmId}
      stage={stage}
      destinations={destinations}
      initialTarget={initialTarget}
    />
  )
}

function TransitionForm({
  opportunityId,
  firmId,
  stage,
  destinations,
  initialTarget,
}: {
  opportunityId: string
  firmId: string | undefined
  stage: OpportunityStage
  destinations: OpportunityStage[]
  initialTarget: OpportunityStage
}) {
  const transition = useTransicionarOportunidad(firmId)
  const [target, setTarget] = useState(initialTarget)
  const [substage, setSubstage] = useState('')
  const [reason, setReason] = useState('')
  const needsReason = opportunityTransitionNeedsReason(stage, target)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (needsReason && !reason.trim()) {
      toast.error('Indica el motivo del cierre o retroceso.')
      return
    }
    try {
      await transition.mutateAsync({
        id: opportunityId,
        fase: target,
        subestado: substage,
        motivo: reason,
      })
      toast.success(`Lead movido a ${OPPORTUNITY_STAGE_LABELS[target]}.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar la fase del Lead.')
    }
  }

  return (
    <Card id="lead-stage-transition">
      <CardContent className="pt-6">
        <form className="grid gap-4 md:grid-cols-3" onSubmit={(event) => void submit(event)}>
          <div className="space-y-1 text-sm">
            <Label htmlFor="opportunity-stage">Nueva fase</Label>
            <Select
              aria-label="Nueva fase"
              value={target}
              onChange={(value) => {
                if (typeof value === 'string') setTarget(value as OpportunityStage)
              }}
            >
              <SelectTrigger id="opportunity-stage">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectList>
                  {destinations.map((destination) => (
                    <SelectItem key={destination} id={destination}>
                      {OPPORTUNITY_STAGE_LABELS[destination]}
                    </SelectItem>
                  ))}
                </SelectList>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 text-sm">
            <Label htmlFor="opportunity-substage">Subestado</Label>
            <Input
              id="opportunity-substage"
              value={substage}
              onChange={(event) => setSubstage(event.target.value)}
              placeholder="Sin revisar"
            />
          </div>
          <div className="space-y-1 text-sm">
            <Label htmlFor="opportunity-transition-reason">
              Motivo {needsReason ? '(obligatorio)' : '(opcional)'}
            </Label>
            <Input
              id="opportunity-transition-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-required={needsReason}
            />
          </div>
          <div className="md:col-span-3">
            <Button type="submit" disabled={transition.isPending}>
              {transition.isPending ? 'Cambiando fase…' : 'Cambiar fase'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function nextLeadAction(tasks: TareaPersistida[]) {
  return [...tasks]
    .filter((task) => !['Completada', 'Cancelada'].includes(task.estado))
    .sort((first, second) => {
      const byExplicitAction =
        Number(Boolean(second.esSiguienteAccion)) - Number(Boolean(first.esSiguienteAccion))
      const firstDate = first.estado === 'En espera' ? first.revisarEn : first.venceEn
      const secondDate = second.estado === 'En espera' ? second.revisarEn : second.venceEn
      return byExplicitAction || taskDateValue(firstDate) - taskDateValue(secondDate)
    })[0]
}

function firstMeetingStatus(tasks: TareaPersistida[]) {
  const meeting = [...tasks]
    .filter(
      (task) =>
        task.tipo === 'Evento' &&
        task.estado !== 'Cancelada' &&
        asRecord(task.reunion['primeraCita'])['estado'] !== undefined,
    )
    .sort((first, second) => taskDateValue(first.venceEn) - taskDateValue(second.venceEn))[0]
  if (!meeting) return 'Sin programar'
  const metadata = asRecord(meeting.reunion['primeraCita'])
  const status = textValue(metadata['estado'])
  const date = textValue(meeting.reunion['startsAt']) || meeting.venceEn
  if (status === 'No comparece' || status === 'Reprogramación pendiente') return status
  if (status === 'Celebrada' || meeting.estado === 'Completada')
    return `Celebrada${date ? ` · ${formatDate(date)}` : ''}`
  if (!date) return 'Pendiente de programar'
  return `Programada · ${formatDate(date)}`
}

function quoteStatus(stage: OpportunityStage) {
  if (stage === 'quote') return 'Solicitado'
  if (stage === 'validation') return 'Pendiente de validar'
  if (stage === 'engagement') return 'Enviado al cliente'
  if (stage === 'won') return 'Aceptado'
  if (stage === 'lost') return 'Cerrado sin aceptación'
  return 'No solicitado'
}

function acceptanceStatus(stage: OpportunityStage) {
  if (stage === 'won') return 'Aceptado'
  if (stage === 'lost') return 'No aceptado'
  if (stage === 'validation') return 'En validación'
  if (stage === 'engagement') return 'Pendiente de aceptación'
  return 'Sin aceptación'
}

function leadAge(createdAt: string, now = new Date()) {
  const relative = leadAgeShort(createdAt, now)
  return relative === 'Sin fecha de alta'
    ? relative
    : `${relative} · desde ${formatDate(createdAt)}`
}

function leadAgeShort(createdAt: string, now = new Date()) {
  const created = new Date(createdAt)
  if (Number.isNaN(created.getTime())) return 'Sin fecha de alta'
  const dayMs = 86_400_000
  const createdDay = Date.UTC(created.getUTCFullYear(), created.getUTCMonth(), created.getUTCDate())
  const currentDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const days = Math.max(0, Math.floor((currentDay - createdDay) / dayMs))
  return days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : `Hace ${days} días`
}

function taskDateValue(value: string | null) {
  const timestamp = value ? Date.parse(value) : Number.POSITIVE_INFINITY
  return Number.isFinite(timestamp) ? timestamp : Number.POSITIVE_INFINITY
}

export function leadDescription(
  opportunity: Pick<OportunidadPersistida, 'descripcion' | 'detalles'>,
) {
  const initial = asRecord(asRecord(opportunity.detalles)['informacionInicial'])
  return (
    textValue(opportunity.descripcion) ||
    textValue(initial['queHaOcurrido']) ||
    'Sin descripción registrada.'
  )
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Sin fecha'
    : new Intl.DateTimeFormat('es-ES', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(date)
}

function formatDateTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Sin fecha'
    : new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function textValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function contextValue(value: unknown) {
  if (typeof value === 'string') return value.trim() || '—'
  if (Array.isArray(value)) {
    const entries = value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
    return entries.filter(Boolean).join('\n') || '—'
  }
  return '—'
}

function contactName(contact: ContactoPersistido | null | undefined) {
  if (!contact) return 'Contacto no disponible'
  return [contact.nombre, contact.apellidos].filter(Boolean).join(' ')
}

function urgencyValue(urgency: Record<string, unknown>) {
  const option = textValue(urgency['opcion'])
  const detail = textValue(urgency['detalle'])
  return [option, detail].filter(Boolean).join(' · ') || 'Sin indicar'
}
