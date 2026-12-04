import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { PendingPanel } from '@/components/common'
import { TaskWorkspace } from '@/components/tareas/task-workspace'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useJuzgados } from '@/features/configuracion'
import { courtLabel } from '@/features/configuracion/application/judicial-courts'
import { useContactos } from '@/features/contactos'
import { useMiembrosDespacho } from '@/features/crm'
import { nombreCompletoContacto } from '@/features/crm/application/contact-autocomplete'
import { usePracticeAreas } from '@/features/crm/infrastructure/practice-areas'
import { AppointmentsTab } from '@/features/crm/ui/lead-first-meeting-tab'
import {
  CaseEditForm,
  CaseRelatedForms,
  useComunicacionesExpediente,
  useActualizarVisibilidadActuacion,
  useActualizarLinea,
  useReordenarLineas,
  useRegistrarReporteCliente,
  useActuacionesPersistentes,
  useActualizarExpediente,
  useCrearComunicacionExpediente,
  useCrearLinea,
  useCrearParticipante,
  useActualizarParticipante,
  useQuitarParticipante,
  useReordenarParticipantes,
  useDocumentosExpediente,
  useEventosExpediente,
  useExpedientePersistente,
  useLineasPersistentes,
  useParticipantesPersistentes,
  useEsquemaIntervinientes,
  useGuardarIntervinienteArbol,
  useMoverIntervinienteArbol,
  useQuitarIntervinienteArbol,
  useAsegurarPrincipalExpediente,
  useGuardarCausante,
  useInstanciasJudiciales,
  useGuardarInstanciaJudicial,
  useQuitarInstanciaJudicial,
  useMarcarInstanciaActual,
} from '@/features/expedientes'
import { currentInstance } from '@/features/expedientes/application/judicial-instances'
import { CaseDetail, type CaseDetailTab } from '@/features/expedientes/ui/case-detail'
import { CaseHandoffBar } from '@/features/expedientes/ui/case-handoff'
import { CaseJudicialBlock } from '@/features/expedientes/ui/case-judicial-block'
import { CaseParticipantsPanel } from '@/features/expedientes/ui/case-participants-groups'
import { CaseParticipantsTree } from '@/features/expedientes/ui/case-participants-tree'
import { useCaseDocumentTitle } from '@/features/expedientes/ui/use-case-document-title'
import { useFacturas } from '@/features/facturacion'
import { useConfirmarLectura, useNotasRemotas } from '@/features/notas'
import {
  useCrearTarea,
  useEtiquetasTarea,
  useMarcarSiguienteAccion,
  useTareasPersistentes,
  tareasDelExpediente,
} from '@/features/tareas'
import { TaskDetailDialog } from '@/features/tareas/ui/task-detail-dialog'
import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

export const Route = createFileRoute('/expedientes/$id')({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    tab?: CaseDetailTab | undefined
    appointmentId?: string | undefined
    traspaso?: boolean
  } => ({
    ...(isCaseTab(search['tab']) ? { tab: search['tab'] } : {}),
    ...(search['tab'] === 'appointments' && typeof search['appointmentId'] === 'string'
      ? { appointmentId: search['appointmentId'] }
      : {}),
    ...(search['traspaso'] === true ? { traspaso: true } : {}),
  }),
  head: () => ({
    meta: [
      { title: 'Expediente — LEX' },
      { name: 'description', content: 'Ficha persistente y trazabilidad del expediente.' },
      { name: 'robots', content: 'noindex, nofollow, noarchive' },
    ],
  }),
  component: CaseRoute,
})

function CaseRoute() {
  const { id } = Route.useParams()
  const { tab, traspaso, appointmentId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const selectedTab = isCaseTab(tab) && tab !== 'participants' ? tab : 'summary'
  useEffect(() => {
    if (tab !== 'participants') return
    const timer = window.setTimeout(
      () =>
        document
          .getElementById('intervinientes')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      300,
    )
    return () => window.clearTimeout(timer)
  }, [tab])
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const selectTab = (nextTab: string) => {
    void navigate({
      search: { tab: nextTab === 'summary' ? undefined : (nextTab as CaseDetailTab) },
    })
  }
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const practiceAreas = usePracticeAreas(firmId)
  const caseQuery = useExpedientePersistente(firmId, id)
  useCaseDocumentTitle(id, caseQuery.data)
  const workstreams = useLineasPersistentes(firmId, id)
  const activities = useActuacionesPersistentes(firmId, id)
  const participants = useParticipantesPersistentes(firmId, id)
  const events = useEventosExpediente(firmId, id)
  const communications = useComunicacionesExpediente(firmId, id)
  const documents = useDocumentosExpediente(firmId, id)
  const invoices = useFacturas(firmId)
  const tasks = useTareasPersistentes(firmId)
  const notes = useNotasRemotas(firmId)
  const acknowledgeNote = useConfirmarLectura(firmId)
  const contacts = useContactos(firmId)
  const members = useMiembrosDespacho(firmId)
  const taskLabels = useEtiquetasTarea(firmId)
  const titleTemplates = useQuery({
    queryKey: ['task-title-templates', firmId],
    enabled: Boolean(firmId),
    queryFn: async () => {
      const supabase = getSupabaseBrowserClient()
      if (!supabase || !firmId) return []
      const { data, error } = await supabase
        .from('crm_task_title_templates')
        .select('title')
        .eq('firm_id', firmId)
        .eq('archived', false)
        .order('sort_order')
        .order('title')
      if (error) throw error
      return data.map((row) => row.title)
    },
  })
  // El árbol por bandos, el causante y los juzgados solo se activan cuando el esquema existe.
  const schema = useEsquemaIntervinientes(firmId)
  const relationsReady = schema.data === true
  const isJudicial = caseQuery.data?.naturaleza === 'Judicial'
  const instances = useInstanciasJudiciales(firmId, id, relationsReady && isJudicial)
  const courts = useJuzgados(firmId, relationsReady)
  const saveTreeParticipant = useGuardarIntervinienteArbol(firmId)
  const moveTreeParticipant = useMoverIntervinienteArbol(firmId)
  const removeTreeParticipant = useQuitarIntervinienteArbol(firmId)
  const ensurePrincipal = useAsegurarPrincipalExpediente(firmId)
  const saveDeceased = useGuardarCausante(firmId)
  const saveInstance = useGuardarInstanciaJudicial(firmId)
  const removeInstance = useQuitarInstanciaJudicial(firmId)
  const makeCurrent = useMarcarInstanciaActual(firmId)
  const updateCase = useActualizarExpediente(firmId)
  const createParticipant = useCrearParticipante(firmId)
  const updateParticipant = useActualizarParticipante(firmId)
  const removeParticipant = useQuitarParticipante(firmId)
  const reorderParticipants = useReordenarParticipantes(firmId)
  const createWorkstream = useCrearLinea(firmId)
  const updateWorkstream = useActualizarLinea(firmId)
  const reorderWorkstreams = useReordenarLineas(firmId)
  const createCommunication = useCrearComunicacionExpediente(firmId, id)
  const updateActivityVisibility = useActualizarVisibilidadActuacion(firmId, id)
  const registerReport = useRegistrarReporteCliente(firmId, id)
  const createTask = useCrearTarea(firmId)
  const setNextAction = useMarcarSiguienteAccion(firmId)
  const queries = [
    caseQuery,
    workstreams,
    activities,
    participants,
    events,
    communications,
    documents,
    invoices,
    tasks,
    contacts,
    members,
  ]

  if (session.status === 'loading' || membership.isPending)
    return <PendingPanel title="Cargando expediente" description="Consultando tu despacho…" />
  if (session.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel
        title="Expediente no disponible"
        description="Necesitas una sesión y una membresía activa."
      />
    )
  if (queries.some((query) => query.isPending))
    return <PendingPanel title="Cargando expediente" description="Consultando datos operativos…" />
  if (queries.some((query) => query.isError))
    return (
      <PendingPanel
        title="No se pudo cargar el expediente"
        description="Reintenta en unos instantes."
      />
    )
  if (!caseQuery.data)
    return (
      <PendingPanel
        title="Expediente no encontrado"
        description="No existe o no pertenece a tu despacho."
      />
    )
  const expediente = caseQuery.data
  const courtOptions = courts.data ?? []
  const caseInstances = instances.data ?? []
  const showJudicial = relationsReady && expediente.naturaleza === 'Judicial'
  const currentCourt = courtOptions.find(
    (court) => court.id === currentInstance(caseInstances)?.juzgadoId,
  )
  const causante = contacts.data?.find((contact) => contact.id === expediente.causanteId)

  return (
    <>
      <CaseHandoffBar
        firmId={firmId}
        expediente={expediente}
        currentUserId={session.user?.id ?? null}
        onUpdateCase={updateCase.mutateAsync}
        autoOpen={traspaso ?? false}
      />
      <CaseDetail
        activeTab={selectedTab}
        onSelectTab={selectTab}
        onOpenTask={setOpenTaskId}
        expediente={expediente}
        lineas={workstreams.data ?? []}
        actuaciones={activities.data ?? []}
        eventos={events.data ?? []}
        comunicaciones={communications.data ?? []}
        documentos={documents.data ?? []}
        facturas={(invoices.data ?? []).filter((invoice) => invoice.asuntoId === id)}
        tareas={tareasDelExpediente(tasks.data ?? [], id, expediente.oportunidadId)}
        notas={notes.data ?? []}
        taskTitleTemplates={titleTemplates.data ?? []}
        miembros={members.data ?? []}
        firmId={firmId}
        currentUserId={session.user?.id}
        onAcknowledgeNote={(noteId) => acknowledgeNote.mutateAsync(noteId)}
        taskLabels={taskLabels.data ?? []}
        appointmentsPanel={
          <AppointmentsTab
            key={appointmentId ?? expediente.id}
            scope="case"
            parent={expediente}
            firmId={firmId}
            members={members.data ?? []}
            contactId={expediente.contactoPrincipalId}
            currentUserId={session.user?.id ?? ''}
            memberRole={membership.data?.role ?? ''}
            appointmentId={appointmentId}
            canEdit={!expediente.fechaCierre}
          />
        }
        tasksPanel={
          <TaskWorkspace
            expedienteId={expediente.id}
            expedienteLabel={expediente.referencia}
            defaultAssigneeId={expediente.asignadoId}
            titleTemplates={titleTemplates.data ?? []}
          />
        }
        clienteNombre={
          nombreCompletoContacto(
            contacts.data?.find((contact) => contact.id === expediente.contactoPrincipalId),
          ) || 'Contacto principal'
        }
        taskPending={createTask.isPending}
        onCreateTask={(input) => createTask.mutateAsync(input)}
        onSetNextAction={(task, enabled) => setNextAction.mutateAsync({ task, enabled })}
        onUpdateWorkstream={(input) => updateWorkstream.mutateAsync(input)}
        workstreamPending={updateWorkstream.isPending}
        onReorderWorkstreams={(ids) => reorderWorkstreams.mutateAsync({ expedienteId: id, ids })}
        reorderPending={reorderWorkstreams.isPending}
        canManageNextAction={(task) =>
          Boolean(
            task.creadaPorId === session.user?.id ||
            ['owner', 'admin', 'lawyer'].includes(membership.data?.role ?? ''),
          )
        }
        nextActionPending={setNextAction.isPending}
        communicationPending={createCommunication.isPending}
        onCreateCommunication={(input) => createCommunication.mutateAsync(input)}
        activityVisibilityPending={updateActivityVisibility.isPending}
        onUpdateActivityVisibility={(input) => updateActivityVisibility.mutateAsync(input)}
        reportPending={registerReport.isPending}
        onRegisterClientReport={(input) => registerReport.mutateAsync(input)}
        courtName={showJudicial && currentCourt ? courtLabel(currentCourt) : undefined}
        causanteNombre={
          relationsReady
            ? nombreCompletoContacto(causante) || (causante ? 'Sin nombre' : '')
            : undefined
        }
        judicialBlock={
          showJudicial && instances.isSuccess && courts.isSuccess ? (
            <CaseJudicialBlock
              expedienteId={expediente.id}
              instancias={caseInstances}
              juzgados={courtOptions}
              pending={saveInstance.isPending || removeInstance.isPending || makeCurrent.isPending}
              onMakeCurrent={(instanciaId) =>
                makeCurrent.mutateAsync({ expedienteId: id, instanciaId })
              }
              onSave={(input) => saveInstance.mutateAsync(input)}
              onRemove={(input) => removeInstance.mutateAsync(input)}
            />
          ) : showJudicial ? (
            <div className="space-y-2">
              <h2 className="text-base font-semibold">Instancias judiciales</h2>
              {instances.isError || courts.isError ? (
                <p role="alert" className="text-sm">
                  No se pudieron cargar las instancias o el catálogo.{' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      if (instances.isError) void instances.refetch()
                      if (courts.isError) void courts.refetch()
                    }}
                  >
                    Reintentar
                  </button>
                </p>
              ) : (
                <output className="text-muted-foreground text-sm">Cargando instancias…</output>
              )}
            </div>
          ) : undefined
        }
        participantsBox={
          relationsReady ? (
            <CaseParticipantsTree
              firmId={firmId}
              expedienteId={expediente.id}
              expedienteVersion={expediente.version}
              causanteId={expediente.causanteId}
              principalId={expediente.contactoPrincipalId}
              clienteNombre={
                nombreCompletoContacto(
                  contacts.data?.find((contact) => contact.id === expediente.contactoPrincipalId),
                ) || 'Cliente'
              }
              participantes={participants.data ?? []}
              contactos={contacts.data ?? []}
              miembros={members.data ?? []}
              pending={
                saveTreeParticipant.isPending ||
                moveTreeParticipant.isPending ||
                removeTreeParticipant.isPending ||
                ensurePrincipal.isPending ||
                saveDeceased.isPending ||
                createParticipant.isPending ||
                updateParticipant.isPending ||
                reorderParticipants.isPending
              }
              onSaveParticipant={(input) => saveTreeParticipant.mutateAsync(input)}
              onMoveParticipant={(input) => moveTreeParticipant.mutateAsync(input)}
              onRemoveParticipant={(input) => removeTreeParticipant.mutateAsync(input)}
              onEnsurePrincipal={(input) => ensurePrincipal.mutateAsync(input)}
              onTransferDeceased={(input) => saveDeceased.mutateAsync(input)}
              onCreateContactParticipant={(input) => createParticipant.mutateAsync(input)}
              onUpdateContactParticipant={(input) => updateParticipant.mutateAsync(input)}
              onReorderContactParticipants={(input) => reorderParticipants.mutateAsync(input)}
            />
          ) : (
            <CaseParticipantsPanel
              firmId={firmId}
              expedienteId={expediente.id}
              principalId={expediente.contactoPrincipalId}
              clienteNombre={
                nombreCompletoContacto(
                  contacts.data?.find((contact) => contact.id === expediente.contactoPrincipalId),
                ) || 'Cliente'
              }
              participantes={participants.data ?? []}
              contactos={contacts.data ?? []}
              miembros={members.data ?? []}
              currentUserId={session.user?.id ?? null}
              pending={
                createParticipant.isPending ||
                updateParticipant.isPending ||
                removeParticipant.isPending ||
                reorderParticipants.isPending
              }
              onCreateParticipant={(input) => createParticipant.mutateAsync(input)}
              onUpdateParticipant={(input) => updateParticipant.mutateAsync(input)}
              onRemoveParticipant={(input) => removeParticipant.mutateAsync(input)}
              onReorderParticipants={(input) => reorderParticipants.mutateAsync(input)}
            />
          )
        }
        editor={
          <CaseEditForm
            expediente={expediente}
            miembros={members.data ?? []}
            practiceAreas={practiceAreas.data ?? []}
            contactos={relationsReady ? (contacts.data ?? []) : undefined}
            pending={updateCase.isPending || saveDeceased.isPending}
            onSave={async (input, causanteChange) => {
              await updateCase.mutateAsync(
                causanteChange ? { ...input, causante: causanteChange } : input,
              )
            }}
          />
        }
        relatedForms={{
          participant: null,
          workstream: (
            <CaseRelatedForms
              expedienteId={expediente.id}
              contactos={contacts.data ?? []}
              miembros={members.data ?? []}
              pending={createWorkstream.isPending}
              section="workstream"
              onParticipant={(input) => createParticipant.mutateAsync(input)}
              onWorkstream={(input) => createWorkstream.mutateAsync(input)}
            />
          ),
        }}
      />
      <TaskDetailDialog
        taskId={openTaskId}
        onOpenChange={(open) => {
          if (!open) setOpenTaskId(null)
        }}
        onOpenTask={setOpenTaskId}
      />
    </>
  )
}

function isCaseTab(tab: unknown): tab is CaseDetailTab {
  if (typeof tab !== 'string') return false
  return [
    'summary',
    'workstreams',
    'participants',
    'activities',
    'documents',
    'economic',
    'communications',
    'appointments',
    'tasks',
    'deadlines',
    'history',
  ].includes(tab)
}
