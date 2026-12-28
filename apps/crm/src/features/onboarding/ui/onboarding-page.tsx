import { IconButton } from '@doscientos/ui'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  Bell,
  CalendarClock,
  ClipboardCheck,
  Ellipsis,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  ListPlus,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  UserRound,
} from 'lucide-react'
import {
  useMemo,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'

import { PendingPanel, SectionHeader, ViewSwitch, UserAvatar } from '@/components/common'
import { PresetPicker } from '@/components/tareas/task-create-dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { renderClientManual } from '@/features/configuracion/application/client-manual'
import { downloadClientManualPdf } from '@/features/configuracion/application/client-manual-pdf'
import { useContactos, type ContactoPersistido } from '@/features/contactos'
import {
  useActualizarDetallesOportunidad,
  useMiembrosDespacho,
  useOportunidadesCompletas,
  type MiembroDespacho,
  type OportunidadResumen,
} from '@/features/crm'
import {
  fijarNaturaleza,
  leerNaturaleza,
  NATURALEZA_LABEL,
  naturalezaDefinitiva,
  type NaturalezaAsunto,
} from '@/features/crm/application/matter-nature'
import { leerProforma } from '@/features/crm/application/proforma'
import { useExpedientesPersistentes } from '@/features/expedientes'
import { METODOS_COBRO, METODO_COBRO_LABEL } from '@/features/facturacion/application/factura-ciclo'
import { MatterEconomyPanel } from '@/features/facturacion/ui/matter-economy-panel'
import { ContextCriticalNotes } from '@/features/notas/ui/critical-notes-banner'
import {
  COLUMNA_ONBOARDING_LABEL,
  datosEntregaManual,
  estadoBienvenida,
  resumenOnboarding,
  HITO_ONBOARDING_LABEL,
  HITOS_TABLERO,
  hitoOnboarding,
  MODALIDAD_LABEL,
  PROXIMO_PASO,
  diasEnFase,
  useAbrirExpedienteDesdeOnboarding,
  useActualizarSiguienteAccion,
  useCrearOnboarding,
  useEventosOnboarding,
  useOnboardings,
  useManualVigente,
  useRegistrarEntregaManual,
  useRegistrarComunicacionOnboarding,
  useTransicionarOnboarding,
  useTraspasoOnboarding,
  type EventoOnboardingPersistido,
  type DatosCobroProvisiones,
  type OnboardingPersistido,
} from '@/features/onboarding/application'
import { siguienteReferenciaExpediente } from '@/features/onboarding/application/next-case-reference'
import {
  PaymentEvidenceList,
  PaymentEvidencePicker,
  uploadPaymentEvidence,
} from '@/features/onboarding/ui/payment-evidence'
import { useCrearTarea } from '@/features/tareas'
import { cn } from '@/lib/utils'
import type { ClientManualRow, Json } from '@/shared/infrastructure/supabase'

import { OnboardingBoard, ProgresoOnboarding } from './onboarding-board'

const today = () => new Date().toISOString().slice(0, 10)
const contactName = (contacto: ContactoPersistido | undefined) =>
  contacto?.razonSocial || `${contacto?.nombre ?? 'Contacto'} ${contacto?.apellidos ?? ''}`.trim()
const currency = (amount: number | null) =>
  amount === null
    ? 'Importe pendiente'
    : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount)
const date = (value: string | null) =>
  value ? new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(new Date(value)) : '—'
const dateTime = (value: string) =>
  new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(value),
  )
export function onboardingErrorMessage(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : error &&
          typeof error === 'object' &&
          'message' in error &&
          typeof error.message === 'string'
        ? error.message
        : ''
  const messages: Record<string, string> = {
    Forbidden: 'No tienes permiso para registrar una proforma en este despacho.',
    'Lead not found': 'El Lead seleccionado ya no está disponible.',
    'Archived leads cannot start onboarding':
      'No puedes registrar una proforma para un Lead archivado.',
    'This lead already has onboarding': 'Este Lead ya tiene una proforma registrada.',
    'Matter title is required': 'Indica un asunto para la proforma.',
    'Quote reference is required': 'Indica la referencia del presupuesto.',
    'Quote amount cannot be negative': 'El importe no puede ser negativo.',
    'Proforma sent date is required': 'Indica la fecha de envío de la proforma.',
    'Only accepted leads can start onboarding':
      'Este Lead debe estar aceptado antes de registrar la proforma.',
  }
  return messages[message] ?? (message || 'No se pudo iniciar el onboarding.')
}
export function leadsDisponiblesParaProforma(
  oportunidades: OportunidadResumen[],
  onboardings: OnboardingPersistido[],
) {
  const oportunidadesConOnboarding = new Set(
    onboardings.map((item) => item.oportunidadId).filter((id): id is string => Boolean(id)),
  )
  return oportunidades.filter(
    (item) => item.fase === 'won' && !oportunidadesConOnboarding.has(item.id),
  )
}
const onboardingEventLabel = (type: string, payload: Json) => {
  const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const labels: Record<string, string> = {
    created: 'Onboarding creado',
    updated: 'Datos actualizados',
    proforma_sent_registered: 'Envío de proforma registrado',
    payment_confirmed: 'Pago confirmado',
    receipt_applied: 'Provisión vinculada a factura',
    formal_start_scheduled: 'Inicio formal programado',
    formal_start_completed: 'Inicio formal completado',
    case_opened: 'Expediente abierto',
    handoff_requested: 'Traspaso preparado',
    handoff_signed: 'RECIBÍ firmado',
    manual_delivery_recorded: 'Entrega del manual registrada',
    email_draft: 'Borrador de email registrado',
    phone_call: 'Llamada registrada',
  }
  const summary = data['summary']
  return `${labels[type] ?? 'Actividad de onboarding'}${typeof summary === 'string' && summary ? `: ${summary}` : ''}`
}

export function OnboardingPage({
  abrir,
  leadActions,
}: {
  abrir?: string | undefined
  leadActions?: { proforma: ReactNode; manual: ReactNode }
}) {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const onboardings = useOnboardings(firmId, true)
  const eventos = useEventosOnboarding(firmId, true)
  const contactos = useContactos(firmId)
  const leadsCompletos = useOportunidadesCompletas(firmId, true)
  const miembros = useMiembrosDespacho(firmId)
  const crear = useCrearOnboarding(firmId)
  const [crearAbierto, setCrearAbierto] = useState(false)
  const actualizarAccion = useActualizarSiguienteAccion(firmId)
  const transicionar = useTransicionarOnboarding(firmId)
  const traspaso = useTraspasoOnboarding(firmId)
  const manual = useManualVigente(firmId)
  const entregarManual = useRegistrarEntregaManual(firmId)
  const comunicar = useRegistrarComunicacionOnboarding(firmId)
  const crearTarea = useCrearTarea(firmId)
  const abrirExpediente = useAbrirExpedienteDesdeOnboarding(firmId)
  const expedientes = useExpedientesPersistentes(firmId, true)
  const boardQueries = [onboardings, eventos, leadsCompletos, expedientes]
  const refreshBoard = async () => {
    const results = await Promise.all(boardQueries.map((query) => query.refetch()))
    if (results.some((result) => result.isError))
      toast.error('No se pudo actualizar todo el tablero.')
    else toast.success('Onboarding actualizado.')
  }
  const proximaReferencia = useMemo(
    () => siguienteReferenciaExpediente((expedientes.data ?? []).map((item) => item.referencia)),
    [expedientes.data],
  )
  const guardarDetallesLead = useActualizarDetallesOportunidad(firmId)
  const navigate = useNavigate()
  const [vista, setVista] = useState('kanban')
  const [responsable, setResponsable] = useState('todos')
  const [mostrarCompletados, setMostrarCompletados] = useState(true)

  const contactosPorId = useMemo(
    () => new Map((contactos.data ?? []).map((item) => [item.id, item])),
    [contactos.data],
  )
  const miembrosPorId = useMemo(
    () => new Map((miembros.data ?? []).map((item) => [item.id, item.nombre])),
    [miembros.data],
  )
  const abogadosPorId = useMemo(
    () =>
      new Map(
        (miembros.data ?? [])
          .filter((item) => item.rol !== 'paralegal')
          .map((item) => [item.id, item.nombre]),
      ),
    [miembros.data],
  )
  const oportunidadesDisponiblesParaProforma = useMemo(
    () => leadsDisponiblesParaProforma(leadsCompletos.data ?? [], onboardings.data ?? []),
    [onboardings.data, leadsCompletos.data],
  )
  if (session.status === 'loading' || membership.isPending)
    return (
      <PendingPanel title="Cargando Onboarding" description="Consultando el despacho activo…" />
    )
  if (session.status !== 'signed-in' || !firmId || !membership.data)
    return (
      <PendingPanel
        title="Onboarding no disponible"
        description="Necesitas una membresía activa en un despacho."
      />
    )
  const manualState =
    manual.isError || eventos.isError
      ? 'error'
      : manual.isPending || eventos.isPending
        ? 'loading'
        : 'ready'
  const eventosPorOnboarding = new Map<string, EventoOnboardingPersistido[]>()
  for (const evento of eventos.data ?? []) {
    const grupo = eventosPorOnboarding.get(evento.onboardingId)
    if (grupo) grupo.push(evento)
    else eventosPorOnboarding.set(evento.onboardingId, [evento])
  }
  const tarjetas = (onboardings.data ?? []).flatMap((item) => {
    if (abrir ? item.id !== abrir : responsable !== 'todos' && item.responsableId !== responsable)
      return []
    const resumen = resumenOnboarding(
      item,
      estadoBienvenida(
        manualState,
        Boolean(manual.data),
        Boolean(datosEntregaManual(eventosPorOnboarding.get(item.id) ?? [])),
      ),
    )
    if (!abrir && !mostrarCompletados && resumen.columna === 'completados') return []
    return [
      {
        item,
        resumen,
        cliente: contactName(contactosPorId.get(item.contactoId)),
        responsable: item.responsableId ? miembrosPorId.get(item.responsableId) : undefined,
      },
    ]
  })
  const seleccion = abrir ? tarjetas[0]?.item : undefined
  const activos = tarjetas.filter(({ resumen }) => resumen.columna !== 'completados').length
  const isLoading =
    onboardings.isLoading ||
    eventos.isLoading ||
    contactos.isLoading ||
    leadsCompletos.isLoading ||
    miembros.isLoading
  const isPending =
    crear.isPending ||
    actualizarAccion.isPending ||
    transicionar.isPending ||
    traspaso.isPending ||
    entregarManual.isPending ||
    abrirExpediente.isPending

  if (leadActions) {
    if (seleccion) return renderDetalle(seleccion)
    if (onboardings.isError)
      return <p role="alert">No se pudo cargar el onboarding de este lead.</p>
    return isLoading ? (
      <PendingPanel title="Cargando onboarding" description="Consultando los pasos…" />
    ) : (
      <p role="status">No se encontró el onboarding de este lead.</p>
    )
  }

  return (
    <main className="min-w-0 xl:flex xl:min-h-full xl:flex-col">
      <SectionHeader
        title="Onboarding"
        meta={
          tarjetas.length
            ? `${tarjetas.length} onboarding${tarjetas.length === 1 ? '' : 's'}${activos ? ` · ${activos} activo${activos === 1 ? '' : 's'}` : ''}`
            : undefined
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!firmId || boardQueries.some((query) => query.isFetching)}
              onClick={() => void refreshBoard()}
            >
              <RefreshCw
                className={cn(
                  'size-4',
                  boardQueries.some((query) => query.isFetching) && 'animate-spin',
                )}
                aria-hidden="true"
              />{' '}
              Actualizar
            </Button>
            <Link
              to="/oportunidades"
              search={{ vista: 'todas', abrir: '' }}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Ver Leads aceptados
            </Link>
            <CreateOnboardingDialog
              oportunidades={oportunidadesDisponiblesParaProforma}
              contactosPorId={contactosPorId}
              miembros={miembros.data ?? []}
              pending={crear.isPending}
              onCreate={(input) => crear.mutateAsync(input)}
              open={crearAbierto}
              onOpenChange={setCrearAbierto}
            />
          </>
        }
      />

      {abrir ? (
        <div className="mb-5 flex items-center justify-between gap-3 border-b pb-4">
          <p className="text-muted-foreground text-sm">Mostrando el onboarding seleccionado.</p>
          <Link
            to="/onboarding"
            search={{}}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Ver todos los onboardings
          </Link>
        </div>
      ) : (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b pb-4">
          <div className="flex flex-wrap items-center gap-2 max-sm:contents!">
            <select
              aria-label="Filtrar por responsable"
              value={responsable}
              onChange={(event) => setResponsable(event.target.value)}
              className="border-input bg-card h-10 rounded-md border px-3 text-sm max-sm:w-full"
            >
              <option value="todos">Todos los responsables</option>
              {(miembros.data ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nombre}
                </option>
              ))}
            </select>
            <label className="text-muted-foreground flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={mostrarCompletados}
                onChange={(event) => setMostrarCompletados(event.target.checked)}
              />
              Mostrar completados
            </label>
          </div>
          <ViewSwitch
            size="lg"
            value={vista}
            onChange={setVista}
            options={[
              { id: 'kanban', label: 'Kanban' },
              { id: 'lista', label: 'Lista' },
            ]}
          />
        </div>
      )}

      {onboardings.isError || eventos.isError || leadsCompletos.isError ? (
        <p role="alert" className="text-destructive mb-4 text-sm">
          No se han podido cargar los onboardings o su trazabilidad. Puedes reintentar la página.
        </p>
      ) : null}
      {seleccion ? (
        <div className="space-y-4">
          <ContextCriticalNotes
            firmId={firmId}
            contactId={seleccion.contactoId}
            leadId={seleccion.oportunidadId}
            caseId={seleccion.expedienteId}
          />
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
            <div className="min-w-0">{renderDetalle(seleccion)}</div>
            <MatterEconomyPanel firmId={firmId} scope="onboarding" id={seleccion.id} />
          </div>
        </div>
      ) : abrir && isLoading ? (
        <PendingPanel title="Cargando onboarding" description="Buscando el expediente de inicio…" />
      ) : !abrir && (isLoading || tarjetas.length) ? (
        vista === 'kanban' ? (
          <OnboardingBoard
            tarjetas={tarjetas}
            loading={isLoading}
            showCompleted={mostrarCompletados}
            onCreateRequest={() => setCrearAbierto(true)}
          />
        ) : (
          <OnboardingList tarjetas={tarjetas} />
        )
      ) : abrir && !onboardings.isError ? (
        <output className="text-muted-foreground block text-sm">
          No se ha encontrado el onboarding seleccionado.
        </output>
      ) : !abrir ? (
        <EmptyOnboarding hasOnboardings={Boolean(onboardings.data?.length)} />
      ) : null}
    </main>
  )

  function renderDetalle(item: OnboardingPersistido) {
    const lead = leadsCompletos.data?.find((candidate) => candidate.id === item.oportunidadId)
    const proforma = leerProforma(lead?.detalles)
    return (
      <OnboardingCard
        key={item.id}
        item={item}
        firmId={firmId}
        eventos={eventosPorOnboarding.get(item.id) ?? []}
        actorNames={miembrosPorId}
        lawyerNames={abogadosPorId}
        contacto={contactosPorId.get(item.contactoId)}
        responsableNombre={item.responsableId ? miembrosPorId.get(item.responsableId) : undefined}
        naturaleza={leerNaturaleza(lead?.detalles)?.valor ?? null}
        importeProformaCents={proforma?.estado === 'enviada' ? proforma.totalCents : null}
        proximaReferencia={proximaReferencia}
        pending={isPending}
        leadActions={leadActions}
        manualState={manualState}
        manual={manual.data ?? null}
        canPublishManual={['owner', 'admin'].includes(membership.data?.role ?? '')}
        onRetryManual={() => {
          void manual.refetch()
          void eventos.refetch()
        }}
        onRecordManual={(manualVersion, fecha, medio) =>
          entregarManual.mutateAsync({
            onboardingId: item.id,
            onboardingVersion: item.version,
            manualVersion,
            fecha,
            medio,
          })
        }
        currentUserId={session.user?.id}
        canPrepareHandoff={
          ['owner', 'admin'].includes(membership.data?.role ?? '') ||
          (membership.data?.role === 'lawyer' && session.user?.id === item.responsableId)
        }
        onPrepareHandoff={(recipientId, note) =>
          traspaso.mutateAsync({
            action: 'request',
            onboardingId: item.id,
            version: item.version,
            recipientId,
            note,
          })
        }
        onSignHandoff={() =>
          traspaso.mutateAsync({
            action: 'sign',
            onboardingId: item.id,
            version: item.version,
          })
        }
        onAction={(accion, payload) =>
          transicionar.mutateAsync({ id: item.id, version: item.version, accion, ...payload })
        }
        onNextAction={(siguienteAccion) =>
          actualizarAccion.mutateAsync({
            id: item.id,
            version: item.version,
            siguienteAccion,
          })
        }
        onCommunication={(tipo, resumen) =>
          comunicar.mutateAsync({ onboardingId: item.id, tipo, resumen })
        }
        onTask={(tipo, titulo, vencimiento) =>
          crearTarea.mutateAsync({
            expedienteId: null,
            oportunidadId: item.oportunidadId,
            tipo,
            titulo,
            descripcion: `Onboarding ${item.referencia}`,
            prioridad: 'Media',
            venceEn: vencimiento,
            recordarEn: null,
            clasePlazo: null,
            critico: false,
            asignadoId: item.responsableId,
          })
        }
        onOpenCase={async (input) => {
          const { motivoNaturaleza, ...caseInput } = input
          const lead = leadsCompletos.data?.find((candidate) => candidate.id === item.oportunidadId)
          const naturalezaActual = leerNaturaleza(lead?.detalles)?.valor ?? null
          if (lead && !naturalezaDefinitiva(naturalezaActual)) {
            const actorId = session.user?.id
            if (!actorId) throw new Error('No se ha identificado al usuario.')
            await guardarDetallesLead.mutateAsync({
              id: lead.id,
              versionEsperada: lead.version,
              detalles: fijarNaturaleza(
                lead.detalles,
                caseInput.naturaleza,
                actorId,
                new Date().toISOString(),
                motivoNaturaleza ?? '',
              ) as Json,
            })
          }
          const expediente = await abrirExpediente.mutateAsync({
            ...caseInput,
            area: caseInput.area || lead?.area || '',
          })
          if (!expediente) throw new Error('No se pudo abrir el expediente.')
          toast.success('Expediente en CASEWORK.')
          await navigate({
            to: '/expedientes/$id',
            params: { id: expediente.id },
          })
        }}
      />
    )
  }
}

export function OnboardingCard({
  item,
  firmId,
  eventos,
  actorNames,
  lawyerNames,
  contacto,
  responsableNombre,
  pending,
  onAction,
  onNextAction,
  onCommunication,
  onTask,
  onOpenCase,
  manualState = 'ready',
  manual,
  canPublishManual = false,
  onRetryManual,
  onRecordManual,
  currentUserId,
  canPrepareHandoff,
  onPrepareHandoff,
  onSignHandoff,
  naturaleza = null,
  importeProformaCents = null,
  proximaReferencia = null,
  leadActions,
}: {
  leadActions?: { proforma: ReactNode; manual: ReactNode } | undefined
  firmId?: string | undefined
  manualState?: 'loading' | 'error' | 'ready'
  manual?: ClientManualRow | null
  canPublishManual?: boolean
  onRetryManual?: () => void
  onRecordManual?: (version: number, fecha: string, medio: string) => Promise<unknown>
  currentUserId?: string | undefined
  canPrepareHandoff?: boolean
  onPrepareHandoff?: (recipientId: string, note: string) => Promise<unknown>
  onSignHandoff?: () => Promise<unknown>
  naturaleza?: NaturalezaAsunto | null
  importeProformaCents?: number | null
  proximaReferencia?: string | null
  item: OnboardingPersistido
  eventos: EventoOnboardingPersistido[]
  actorNames: Map<string, string>
  lawyerNames: Map<string, string>
  contacto?: ContactoPersistido | undefined
  responsableNombre?: string | undefined
  pending: boolean
  onAction: (
    accion: 'payment_confirmed' | 'formal_start_scheduled' | 'formal_start_completed',
    payload?: {
      fecha?: string
      programado?: string
      modalidad?: string
      cobro?: DatosCobroProvisiones
    },
  ) => Promise<unknown>
  onNextAction: (value: string) => Promise<unknown>
  onCommunication: (tipo: 'email_draft' | 'phone_call', resumen: string) => Promise<unknown>
  onTask: (
    tipo: 'Tarea' | 'Recordatorio',
    titulo: string,
    vencimiento: string | null,
  ) => Promise<unknown>
  onOpenCase: (input: {
    onboardingId: string
    versionEsperada: number
    titulo: string
    area: string
    tipoAsunto: string
    naturaleza: 'judicial' | 'extrajudicial'
    prioridad: 'low' | 'medium' | 'high'
    responsableId: string | null
    siguienteAccion: string
    dondeEstamos: string
    motivoNaturaleza?: string
  }) => Promise<void>
}) {
  const days = diasEnFase(item.cambioFase)
  const details =
    item.fase === 'proforma'
      ? item.proformaEnviada
        ? `Proforma enviada: ${date(item.proformaEnviada)}`
        : 'Proforma pendiente de envío'
      : item.fase === 'payment'
        ? `Pago confirmado: ${date(item.pagoConfirmado)}`
        : item.fase === 'formal_start'
          ? `Inicio previsto: ${date(item.inicioProgramado)}`
          : `Finalizado: ${date(item.inicioRealizado)}`
  const needsHandoff = Boolean(item.pagoConfirmado && !item.expedienteId && !item.recibiFirmadoEn)
  const recordedManual = datosEntregaManual(eventos)
  const resumen = resumenOnboarding(
    item,
    estadoBienvenida(manualState, Boolean(manual), Boolean(recordedManual)),
  )
  const manualMissing = manualState === 'ready' && !manual && !recordedManual
  const proformaPendiente = resumen.columna === 'proforma' && Boolean(item.oportunidadId)
  const openPaidCase = Boolean(
    item.pagoConfirmado && item.recibiFirmadoEn && manualState === 'ready' && recordedManual,
  )
  const steps = {
    proforma: 'Enviar proforma',
    pago: 'Confirmar cobro',
    traspaso: 'Traspaso y firma del RECIBÍ',
    bienvenida: 'Enviar manual del cliente',
    expediente: 'Abrir expediente',
  }
  return (
    <Card className="fase-tarjeta bg-card overflow-hidden shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <CardContent
        className={cn(
          'space-y-3 p-3.5 lg:p-5 [&>*]:break-inside-avoid',
          !leadActions && 'lg:columns-2 lg:gap-8',
        )}
      >
        {leadActions ? (
          <ol className="grid gap-2 sm:grid-cols-5" aria-label="Pasos del onboarding">
            {HITOS_TABLERO.map((step) => {
              const status = resumen.hitos[step]
              return (
                <li
                  key={step}
                  aria-current={status === 'actual' ? 'step' : undefined}
                  className={cn(
                    'rounded-md border p-2 text-sm',
                    status === 'actual' && 'border-primary',
                  )}
                >
                  <p className="font-medium">{steps[step]}</p>
                  <p className="text-muted-foreground text-xs">
                    {status === 'actual'
                      ? 'En curso'
                      : status === 'realizado'
                        ? 'Completado'
                        : status === 'no_aplica'
                          ? 'Sin manual publicado'
                          : 'Pendiente'}
                  </p>
                </li>
              )
            })}
          </ol>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <span className="fase-texto text-[10px] font-semibold tracking-wider uppercase">
            {item.referencia}
          </span>
          <Badge className="fase-chip shrink-0 border text-[11px]">
            {days === null ? '—' : `${days} d`}
          </Badge>
        </div>
        <div>
          <Link
            to="/contactos/$id"
            params={{ id: item.contactoId }}
            className="hover:text-primary block truncate text-sm font-semibold transition-colors hover:underline"
          >
            {contactName(contacto)}
          </Link>
          <p className="text-muted-foreground mt-0.5 line-clamp-2 text-sm">{item.asunto}</p>
          <Badge
            variant="outline"
            className={`mt-1.5 text-[10px] ${hitoOnboarding(item) === 'expediente_sin_pago' ? 'border-warning/60 bg-warning/15 text-foreground font-semibold' : ''}`}
          >
            {hitoOnboarding(item) === 'expediente_sin_pago' ? '⚠ ' : ''}
            {HITO_ONBOARDING_LABEL[hitoOnboarding(item)]}
          </Badge>
        </div>
        <div className="border-border/70 text-muted-foreground space-y-1.5 border-y py-2 text-xs leading-5">
          <p className="flex min-w-0 items-center gap-1.5">
            <UserRound className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {nombreResponsableOnboarding(item.responsableId, responsableNombre)}
            </span>
          </p>
          <p className="flex items-center justify-between gap-2">
            <span>Presupuesto: {item.presupuestoReferencia ?? '—'}</span>
            <span className="text-foreground shrink-0 font-medium">
              {currency(item.importePresupuesto)}
            </span>
          </p>
          <p className="flex items-start gap-1.5">
            <CalendarClock className="mt-1 size-3 shrink-0" aria-hidden="true" />
            <span>{details}</span>
          </p>
          {item.fase === 'payment' || item.fase === 'formal_start' ? (
            <p>Modalidad: {MODALIDAD_LABEL[item.modalidad]}</p>
          ) : null}
        </div>
        <ProgresoOnboarding resumen={resumen} />
        {resumen.siguiente ? (
          <div className="bg-muted/65 rounded-md px-2.5 py-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
                  Siguiente paso
                </p>
                <p className="text-sm font-medium">{resumen.siguiente}</p>
              </div>
              <NextActionDialog item={item} pending={pending} onSave={onNextAction} />
            </div>
          </div>
        ) : null}
        {item.siguienteAccion && item.siguienteAccion !== resumen.siguiente ? (
          <p className="text-muted-foreground text-xs">
            Nota de seguimiento: {item.siguienteAccion}
          </p>
        ) : null}
        {eventos.length ? (
          <div className="border-border/70 space-y-1 border-t pt-2" aria-label="Trazabilidad">
            <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
              Trazabilidad reciente
            </p>
            {eventos.slice(0, 3).map((event) => (
              <p key={event.id} className="text-muted-foreground text-xs leading-5">
                {onboardingEventLabel(event.tipo, event.datos)} · {dateTime(event.creadoEn)} · Por{' '}
                {event.actorId
                  ? (actorNames.get(event.actorId) ?? 'Usuario del despacho')
                  : 'Sistema'}
              </p>
            ))}
          </div>
        ) : null}
        {leadActions && resumen.hitos.proforma === 'actual' ? (
          leadActions.proforma
        ) : proformaPendiente && item.oportunidadId && !leadActions ? (
          <Link
            to="/oportunidades/$id"
            params={{ id: item.oportunidadId }}
            search={{ tab: 'acceptance' }}
            className={buttonVariants({ variant: 'outline', className: 'w-full' })}
          >
            Ir a la proforma del Lead
          </Link>
        ) : item.fase === 'proforma' &&
          !item.pagoConfirmado &&
          (!leadActions || resumen.hitos.pago === 'actual') ? (
          <PaymentDialog
            pending={pending}
            importeProformaCents={importeProformaCents}
            onConfirm={async (fecha, cobro, files) => {
              if (files.length) {
                if (!firmId) throw new Error('No hay un despacho activo para subir justificantes.')
                await uploadPaymentEvidence({
                  firmId,
                  contactId: item.contactoId,
                  onboardingId: item.id,
                  opportunityId: item.oportunidadId,
                  paymentDate: fecha,
                  files,
                })
              }
              return onAction('payment_confirmed', { fecha, cobro })
            }}
          />
        ) : firmId && item.pagoConfirmado ? (
          <div className="border-border/70 border-t pt-2">
            <PaymentEvidenceList
              firmId={firmId}
              contactId={item.contactoId}
              onboardingId={item.id}
              opportunityId={item.oportunidadId}
              paymentDate={item.pagoConfirmado}
            />
          </div>
        ) : null}
        {needsHandoff ? (
          <section aria-label="Traspaso" className="space-y-2 border-t pt-2">
            {item.receptorTraspasoId ? (
              <p className="text-sm">
                Pendiente del RECIBÍ de{' '}
                {lawyerNames.get(item.receptorTraspasoId) ?? 'la persona receptora'}.
              </p>
            ) : (
              <p className="text-sm">
                Selecciona quién asumirá el asunto antes de abrir el expediente.
              </p>
            )}
            {onSignHandoff &&
            item.receptorTraspasoId &&
            currentUserId === item.receptorTraspasoId ? (
              <SmallDialog
                trigger={
                  <Button type="button" className="w-full">
                    Firmar RECIBÍ
                  </Button>
                }
                title="Firmar RECIBÍ"
                primary="Confirmar y asumir el asunto"
                pending={pending}
                onSubmit={onSignHandoff}
              >
                <p className="text-sm">
                  Al confirmar, quedarás como responsable del asunto y podrá abrirse el expediente a
                  tu nombre.
                </p>
              </SmallDialog>
            ) : null}
            {canPrepareHandoff && onPrepareHandoff && lawyerNames.size ? (
              <SmallDialog
                trigger={
                  <Button
                    type="button"
                    variant={item.receptorTraspasoId ? 'outline' : 'default'}
                    className="w-full"
                  >
                    {item.receptorTraspasoId ? 'Cambiar receptor' : 'Preparar traspaso'}
                  </Button>
                }
                title="Preparar traspaso"
                primary="Dejar pendiente de RECIBÍ"
                pending={pending}
                onSubmit={(form) =>
                  onPrepareHandoff(text(form, 'receptorTraspaso'), text(form, 'notaTraspaso'))
                }
              >
                <Field
                  select
                  required
                  label="Abogado receptor"
                  name="receptorTraspaso"
                  options={[
                    ['', 'Selecciona…'],
                    ...[...lawyerNames.entries()].filter(([id]) => id !== item.receptorTraspasoId),
                  ]}
                />
                <Field
                  optional
                  label="Nota para el receptor"
                  name="notaTraspaso"
                  maxLength={2000}
                />
              </SmallDialog>
            ) : null}
          </section>
        ) : null}
        {leadActions &&
        ['actual', 'realizado'].includes(resumen.hitos.bienvenida) &&
        manualState === 'ready' &&
        !manualMissing ? (
          leadActions.manual
        ) : !item.expedienteId &&
          item.recibiFirmadoEn &&
          (!leadActions || manualState !== 'ready' || manualMissing) ? (
          <section aria-label="Manual del cliente" className="space-y-2 border-t pt-2">
            {manualState === 'loading' ? (
              <output className="block text-sm">Comprobando manual…</output>
            ) : null}
            {manualState === 'error' ? (
              <>
                <p role="alert" className="text-sm">
                  No se pudo comprobar el manual o su entrega.
                </p>
                <Button type="button" variant="outline" onClick={onRetryManual}>
                  Reintentar
                </Button>
              </>
            ) : null}
            {manualState === 'ready' && recordedManual ? (
              <p className="text-sm">
                Manual v
                {typeof recordedManual['version'] === 'number' ? recordedManual['version'] : '—'}{' '}
                entregado
                {typeof recordedManual['delivered_on'] === 'string'
                  ? ` el ${date(recordedManual['delivered_on'])}`
                  : ''}
                .
              </p>
            ) : null}
            {manualState === 'ready' && manual && !recordedManual && onRecordManual ? (
              <ClientManualDeliveryDialog
                manual={manual}
                item={item}
                nombreCliente={contactName(contacto)}
                nombreAbogado={responsableNombre ?? 'Abogado responsable'}
                pending={pending}
                onRecord={onRecordManual}
              />
            ) : null}
            {manualMissing ? (
              <div className="border-warning/40 bg-warning/10 space-y-2 rounded-md border p-3">
                <p role="alert" className="text-sm font-medium">
                  No hay ningún manual del cliente publicado.
                </p>
                <p className="text-sm">
                  No se puede abrir el expediente hasta publicarlo y registrar su entrega.{' '}
                  {canPublishManual
                    ? 'Publícalo en Configuración y vuelve a este paso.'
                    : 'Pide a un propietario o administrador que lo publique en Configuración.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {canPublishManual ? (
                    <Link
                      to="/configuracion"
                      search={{ tab: 'clientManual' }}
                      className={buttonVariants({ size: 'sm' })}
                    >
                      Publicar manual
                    </Link>
                  ) : null}
                  <Button type="button" variant="outline" size="sm" onClick={onRetryManual}>
                    Volver a comprobar
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
        {item.expedienteId ? (
          <Link
            to="/expedientes/$id"
            params={{ id: item.expedienteId }}
            className={buttonVariants({ variant: 'outline', className: 'w-full gap-2' })}
          >
            <FolderOpen className="h-4 w-4" />
            Ver expediente
          </Link>
        ) : openPaidCase ? (
          <OpenCaseDialog
            item={item}
            pending={pending}
            onOpen={onOpenCase}
            naturaleza={naturaleza}
            proximaReferencia={proximaReferencia}
            miembros={lawyerNames}
          />
        ) : null}
        {!leadActions ? (
          <div
            className="border-border/70 flex items-center justify-between gap-2 border-t pt-2"
            aria-label="Acciones rápidas"
          >
            <div className="flex items-center gap-1">
              {item.oportunidadId ? (
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Link
                        to="/oportunidades/$id"
                        params={{ id: item.oportunidadId }}
                        className={buttonVariants({
                          variant: 'ghost',
                          size: 'icon-sm',
                          className: 'size-8',
                        })}
                        aria-label="Ver Lead"
                      >
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent>Ver Lead</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : null}
              {!item.expedienteId && !item.pagoConfirmado && item.fase === 'proforma' ? (
                <OpenCaseDialog
                  item={item}
                  pending={pending}
                  onOpen={onOpenCase}
                  naturaleza={naturaleza}
                  proximaReferencia={proximaReferencia}
                  miembros={lawyerNames}
                  sinProvision
                />
              ) : null}
            </div>
            <div className="border-border/70 flex items-center gap-1 border-l pl-2">
              <CommunicationDialog
                type="email_draft"
                item={item}
                pending={pending}
                onSave={onCommunication}
              />
              <CommunicationDialog
                type="phone_call"
                item={item}
                pending={pending}
                onSave={onCommunication}
              />
              <TaskDialog type="Tarea" item={item} pending={pending} onSave={onTask} />
              <TaskDialog type="Recordatorio" item={item} pending={pending} onSave={onTask} />
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function CreateOnboardingDialog({
  oportunidades,
  contactosPorId,
  miembros,
  pending,
  onCreate,
  open: openProp,
  onOpenChange,
}: {
  open?: boolean | undefined
  onOpenChange?: ((open: boolean) => void) | undefined
  oportunidades: OportunidadResumen[]
  contactosPorId: Map<string, ContactoPersistido>
  miembros: MiembroDespacho[]
  pending: boolean
  onCreate: (input: {
    contactoId: string
    oportunidadId: string
    asunto: string
    presupuestoReferencia: string
    importePresupuesto: number | null
    responsableId: string | null
    proformaEnviada: string | null
    siguienteAccion: string
  }) => Promise<unknown>
}) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = (value: boolean) => {
    setOpenState(value)
    onOpenChange?.(value)
  }
  const [opportunityId, setOpportunityId] = useState('')
  const [asunto, setAsunto] = useState('')
  const [responsableId, setResponsableId] = useState<string | null>(null)
  const selected = oportunidades.find((item) => item.id === opportunityId)
  const proposedResponsable = miembros.some((member) => member.id === selected?.asignadoId)
    ? (selected?.asignadoId ?? '')
    : ''
  const selectOpportunity = (id: string) => {
    setOpportunityId(id)
    const opportunity = oportunidades.find((item) => item.id === id)
    setAsunto(opportunity?.titulo ?? '')
    setResponsableId(null)
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (!selected) {
      toast.error('Selecciona el Lead asociado.')
      return
    }
    try {
      await onCreate({
        contactoId: selected.contactoId,
        oportunidadId: selected.id,
        asunto,
        presupuestoReferencia: text(form, 'presupuesto'),
        importePresupuesto: nullableNumber(text(form, 'importe')),
        responsableId: text(form, 'responsable') || null,
        proformaEnviada: text(form, 'proforma'),
        siguienteAccion: text(form, 'accion'),
      })
      toast.success('Onboarding iniciado con la proforma enviada.')
      setOpen(false)
      setOpportunityId('')
      setAsunto('')
      setResponsableId(null)
    } catch (error) {
      toast.error(onboardingErrorMessage(error))
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <Plus className="h-4 w-4" />
          Iniciar onboarding
        </Button>
      </DialogTrigger>
      <DialogContent
        size="xl"
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl!"
      >
        <DialogHeader className="border-b px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg">
              <FilePlus2 className="size-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-base tracking-normal normal-case">
                Iniciar onboarding
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                Registra la proforma enviada a un Lead aceptado. No se envía nada ni se crea
                factura.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {!oportunidades.length ? (
          <div className="space-y-2 px-5 py-8 text-center">
            <p className="font-medium">No hay Leads aceptados pendientes de onboarding.</p>
            <p className="text-muted-foreground text-sm">
              Acepta primero el Lead desde Leads. Los que ya tienen onboarding no aparecen aquí.
            </p>
          </div>
        ) : (
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => void submit(event)}>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <div className="space-y-2">
                <Field
                  select
                  label="Lead"
                  name="lead"
                  value={opportunityId}
                  onChange={(event) => selectOpportunity(event.target.value)}
                  options={[
                    ['', 'Selecciona un Lead aceptado'],
                    ...oportunidades.map((item) => [
                      item.id,
                      `${item.referencia} · ${item.titulo}`,
                    ]),
                  ]}
                  required
                />
                {selected ? (
                  <p className="bg-muted/50 text-muted-foreground inline-flex max-w-full items-center gap-2 rounded-full py-1 pr-3 pl-1 text-xs">
                    <UserAvatar
                      name={contactName(contactosPorId.get(selected.contactoId))}
                      seed={selected.contactoId}
                      size="xs"
                    />
                    <span className="truncate">
                      Contacto:{' '}
                      <span className="text-foreground font-medium">
                        {contactName(contactosPorId.get(selected.contactoId))}
                      </span>
                    </span>
                  </p>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2!">
                <Field
                  label="Asunto"
                  name="asunto"
                  value={asunto}
                  onChange={(event) => setAsunto(event.target.value)}
                  required
                  className="sm:col-span-2!"
                />
                <Field
                  label="Referencia del presupuesto"
                  name="presupuesto"
                  placeholder="PR-2026-0004"
                  maxLength={120}
                  required
                />
                <Field
                  label="Fecha de envío"
                  name="proforma"
                  type="date"
                  defaultValue={today()}
                  required
                />
              </div>
              <fieldset className="space-y-4 border-t pt-4">
                <legend className="text-muted-foreground float-left mb-3 w-full text-xs font-semibold tracking-wide uppercase">
                  Seguimiento · opcional
                </legend>
                <div className="clear-both grid gap-4 sm:grid-cols-2!">
                  <Field
                    label="Importe acordado"
                    name="importe"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="1.250,00 €"
                  />
                  <Field
                    label="Responsable"
                    name="responsable"
                    select
                    value={responsableId ?? proposedResponsable}
                    onChange={(event) => setResponsableId(event.target.value)}
                    options={[
                      ['', 'Sin asignar'],
                      ...miembros.map((item) => [item.id, item.nombre]),
                    ]}
                  />
                  <Field
                    label="Siguiente acción"
                    name="accion"
                    placeholder="Comprobar pago el viernes"
                    maxLength={500}
                    className="sm:col-span-2!"
                  />
                </div>
              </fieldset>
            </div>
            <DialogFooter className="mx-0 mb-0 flex-row! items-center justify-between! gap-3 rounded-none border-t px-5 py-3">
              <p className="text-muted-foreground hidden text-xs sm:block">
                Quedará en la fase «Proforma enviada».
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? 'Registrando…' : 'Registrar proforma'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function NextActionDialog({
  item,
  pending,
  onSave,
}: {
  item: OnboardingPersistido
  pending: boolean
  onSave: (value: string) => Promise<unknown>
}) {
  return (
    <SmallDialog
      trigger={
        <OnboardingIconButton label="Editar siguiente acción">
          <Pencil className="size-3.5" aria-hidden="true" />
        </OnboardingIconButton>
      }
      title="Definir siguiente acción"
      pending={pending}
      onSubmit={async (form) => onSave(text(form, 'accion'))}
    >
      <Field
        label="Siguiente acción"
        name="accion"
        defaultValue={item.siguienteAccion}
        placeholder={PROXIMO_PASO[item.fase]}
      />
    </SmallDialog>
  )
}

function PaymentDialog({
  pending,
  importeProformaCents,
  onConfirm,
}: {
  pending: boolean
  importeProformaCents: number | null
  onConfirm: (date: string, cobro: DatosCobroProvisiones, files: File[]) => Promise<unknown>
}) {
  const [files, setFiles] = useState<File[]>([])
  const expectedCents =
    importeProformaCents !== null &&
    Number.isSafeInteger(importeProformaCents) &&
    importeProformaCents > 0
      ? importeProformaCents
      : null
  const defaultAmount = expectedCents === null ? '' : (expectedCents / 100).toFixed(2)
  const [amount, setAmount] = useState(defaultAmount)
  const amountCents = Math.round(Number(amount) * 100)
  const differs = expectedCents !== null && amountCents > 0 && amountCents !== expectedCents
  return (
    <SmallDialog
      trigger={
        <Button
          type="button"
          variant="outline"
          className="border-success/35 bg-success/15 text-success-foreground hover:bg-success/25 w-full justify-center shadow-sm"
        >
          <ClipboardCheck className="size-4" aria-hidden="true" />
          Marcar pago confirmado
        </Button>
      }
      title="Confirmar pago"
      onOpenChange={(open) => {
        if (open) setAmount(defaultAmount)
      }}
      pending={pending}
      primary="Confirmar pago"
      onSubmit={async (form) => {
        const importe = Number(text(form, 'importe'))
        const metodo = text(form, 'metodo')
        if (
          !Number.isFinite(importe) ||
          importe <= 0 ||
          !METODOS_COBRO.some((item) => item === metodo)
        )
          throw new Error('Indica un importe válido y un medio de pago.')
        await onConfirm(
          text(form, 'fecha'),
          {
            importe,
            metodo: metodo as DatosCobroProvisiones['metodo'],
            referencia: text(form, 'referencia').trim(),
          },
          files,
        )
        setFiles([])
      }}
    >
      <p className="text-muted-foreground text-xs">
        Confirma la recepción real del pago de provisión. No equivale a la aceptación del
        presupuesto por el cliente.
      </p>
      <p className="text-warning-foreground text-xs">
        No se crea una factura. Aplica después la provisión en Facturación; revisa antes si el cobro
        ya existe.
      </p>
      <Field
        label="Importe recibido (€)"
        name="importe"
        type="number"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        helper={
          differs
            ? `El importe recibido no coincide con los ${currency(expectedCents / 100)} de la proforma enviada.`
            : undefined
        }
        min="0.01"
        step="0.01"
        required
      />
      <Field
        label="Medio de pago"
        name="metodo"
        select
        options={METODOS_COBRO.map((item) => [item, METODO_COBRO_LABEL[item]])}
        required
      />
      <Field label="Referencia de pago" name="referencia" maxLength={240} optional />
      <Field
        label="Fecha de confirmación"
        name="fecha"
        type="date"
        defaultValue={today()}
        required
      />
      <PaymentEvidencePicker files={files} onChange={setFiles} disabled={pending} />
    </SmallDialog>
  )
}

function CommunicationDialog({
  type,
  item,
  pending,
  onSave,
}: {
  type: 'email_draft' | 'phone_call'
  item: OnboardingPersistido
  pending: boolean
  onSave: (type: 'email_draft' | 'phone_call', summary: string) => Promise<unknown>
}) {
  const email = type === 'email_draft'
  const label = email ? 'Registrar borrador de email' : 'Registrar llamada'
  return (
    <SmallDialog
      trigger={
        <OnboardingIconButton label={label}>
          {email ? (
            <Mail className="size-3.5" aria-hidden="true" />
          ) : (
            <Phone className="size-3.5" aria-hidden="true" />
          )}
        </OnboardingIconButton>
      }
      title={label}
      pending={pending}
      primary={email ? 'Guardar borrador' : 'Registrar llamada'}
      onSubmit={(form) => onSave(type, text(form, 'resumen'))}
    >
      <p className="text-muted-foreground text-sm">
        {email
          ? 'Se registra un borrador interno; no se enviará ningún email desde esta pantalla.'
          : 'Deja constancia del resultado de la conversación.'}
      </p>
      <TextField
        label={email ? 'Asunto o resumen' : 'Resumen de la llamada'}
        name="resumen"
        defaultValue={`${item.referencia} · `}
        required
        multiline
      />
    </SmallDialog>
  )
}

function TaskDialog({
  type,
  item,
  pending,
  onSave,
}: {
  type: 'Tarea' | 'Recordatorio'
  item: OnboardingPersistido
  pending: boolean
  onSave: (type: 'Tarea' | 'Recordatorio', title: string, due: string | null) => Promise<unknown>
}) {
  const label = type === 'Tarea' ? 'Crear tarea' : 'Crear recordatorio'
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const [titleValue, setTitleValue] = useState(`${PROXIMO_PASO[item.fase]} · ${item.asunto}`)
  return (
    <SmallDialog
      trigger={
        <OnboardingIconButton label={label}>
          {type === 'Tarea' ? (
            <ListPlus className="size-3.5" aria-hidden="true" />
          ) : (
            <Bell className="size-3.5" aria-hidden="true" />
          )}
        </OnboardingIconButton>
      }
      title={label}
      pending={pending}
      primary={label}
      onSubmit={(form) =>
        onSave(
          type,
          text(form, 'titulo'),
          text(form, 'vence') ? `${text(form, 'vence')}T09:00:00` : null,
        )
      }
    >
      <div className="flex items-end gap-1.5">
        <Field
          label="Título"
          name="titulo"
          className="flex-1"
          value={titleValue}
          onChange={(event) => setTitleValue(event.target.value)}
          required
        />
        <PresetPicker firmId={membership.data?.firmId} onPick={setTitleValue} />
      </div>
      <Field label="Fecha prevista" name="vence" type="date" />
      <p className="text-muted-foreground text-xs">La tarea quedará vinculada al Lead asociado.</p>
    </SmallDialog>
  )
}

function ClientManualDeliveryDialog({
  manual,
  item,
  nombreCliente,
  nombreAbogado,
  pending,
  onRecord,
}: {
  manual: ClientManualRow
  item: OnboardingPersistido
  nombreCliente: string
  nombreAbogado: string
  pending: boolean
  onRecord: (version: number, fecha: string, medio: string) => Promise<unknown>
}) {
  const values = {
    cliente: nombreCliente,
    asunto: item.asunto,
    referencia: item.referencia,
    abogado_asignado: nombreAbogado,
    telefono_despacho: manual.office_phone,
    email_despacho: manual.office_email,
  }
  const [downloading, setDownloading] = useState(false)
  const title = manual.pdf_path ? manual.title : renderClientManual(manual.title, values)
  const body = renderClientManual(manual.body, values)
  const currentDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(
    new Date(),
  )
  const print = async () => {
    if (manual.pdf_path) {
      setDownloading(true)
      try {
        await downloadClientManualPdf(manual.pdf_path, title)
      } catch {
        toast.error('No se pudo descargar el manual. Inténtalo de nuevo.')
      } finally {
        setDownloading(false)
      }
      return
    }
    const target = window.open('', '_blank')
    if (!target) {
      toast.error('Permite ventanas emergentes para preparar el PDF.')
      return
    }
    target.opener = null
    const doc = target.document
    doc.title = title
    doc.documentElement.lang = 'es'
    const style = doc.createElement('style')
    style.textContent =
      '@page{size:A4;margin:20mm}body{max-width:760px;margin:32px auto;padding:16px;font:16px/1.6 system-ui;color:#222}p{white-space:pre-wrap;overflow-wrap:anywhere}@media print{body{margin:0;padding:0}}'
    const heading = doc.createElement('h1')
    heading.textContent = title
    const content = doc.createElement('p')
    content.textContent = body
    doc.head.append(style)
    doc.body.replaceChildren(heading, content)
    target.focus()
    target.print()
  }
  return (
    <SmallDialog
      trigger={
        <Button type="button" className="w-full">
          Preparar entrega del manual
        </Button>
      }
      title={`Entregar manual · v${manual.version}`}
      primary="Registrar entrega"
      pending={pending}
      onSubmit={(form) =>
        onRecord(manual.version, text(form, 'fechaManual'), text(form, 'medioManual'))
      }
    >
      <div className="space-y-2">
        {manual.pdf_path ? (
          <p className="text-sm font-semibold">1. Descarga y revisa {title}</p>
        ) : (
          <>
            <p className="text-sm font-semibold">1. Revisa el manual personalizado</p>
            <details className="bg-muted/50 max-h-56 overflow-y-auto rounded-md border p-2 text-sm">
              <summary className="cursor-pointer">Ver {title}</summary>
              <p className="mt-2 break-words whitespace-pre-wrap">{body}</p>
            </details>
          </>
        )}
        <Button type="button" variant="outline" onClick={() => void print()} disabled={downloading}>
          {downloading
            ? 'Descargando…'
            : manual.pdf_path
              ? 'Descargar PDF original'
              : 'Imprimir o guardar como PDF'}
        </Button>
        <p className="text-sm font-semibold">2. Entrégalo por el canal habitual del cliente</p>
        <p className="text-sm font-semibold">3. Registra cómo y cuándo lo entregaste</p>
      </div>
      <Field
        select
        required
        label="Medio de entrega"
        name="medioManual"
        options={[
          ['', 'Selecciona…'],
          ['email', 'Correo'],
          ['whatsapp', 'WhatsApp'],
          ['presencial', 'En mano'],
        ]}
      />
      <Field
        type="date"
        required
        label="Fecha de entrega"
        name="fechaManual"
        defaultValue={currentDate}
      />
    </SmallDialog>
  )
}

function OpenCaseDialog({
  item,
  pending,
  onOpen,
  naturaleza = null,
  sinProvision = false,
  proximaReferencia = null,
  miembros = new Map<string, string>(),
}: {
  miembros?: Map<string, string>
  sinProvision?: boolean
  proximaReferencia?: string | null
  naturaleza?: NaturalezaAsunto | null
  item: OnboardingPersistido
  pending: boolean
  onOpen: (input: {
    onboardingId: string
    versionEsperada: number
    titulo: string
    area: string
    tipoAsunto: string
    naturaleza: 'judicial' | 'extrajudicial'
    prioridad: 'low' | 'medium' | 'high'
    responsableId: string | null
    siguienteAccion: string
    dondeEstamos: string
    motivoNaturaleza?: string
  }) => Promise<void>
}) {
  return (
    <SmallDialog
      trigger={
        sinProvision ? (
          <OnboardingIconButton
            label="Iniciar sin provisión (excepción)"
            className="text-muted-foreground"
          >
            <Ellipsis className="size-4" aria-hidden="true" />
          </OnboardingIconButton>
        ) : (
          <Button type="button" className="w-full justify-center">
            <FilePlus2 className="size-4" aria-hidden="true" />
            Abrir expediente
          </Button>
        )
      }
      title={
        sinProvision
          ? 'Iniciar sin provisión (excepción autorizada por el abogado)'
          : 'Abrir expediente (pago de la provisión confirmado)'
      }
      pending={pending}
      primary="Abrir expediente"
      onSubmit={async (form) => {
        const motivo = text(form, 'motivoSinProvision')
        const detalle = text(form, 'detalleSinProvision')
        if (sinProvision && !motivo) throw new Error('Indica el motivo para iniciar sin provisión.')
        return onOpen({
          onboardingId: item.id,
          versionEsperada: item.version,
          titulo: text(form, 'titulo'),
          area: '',
          tipoAsunto: '',
          naturaleza: (naturalezaDefinitiva(naturaleza) ? naturaleza : text(form, 'naturaleza')) as
            | 'judicial'
            | 'extrajudicial',
          ...(!naturalezaDefinitiva(naturaleza)
            ? { motivoNaturaleza: text(form, 'motivoNaturaleza') }
            : {}),
          prioridad: text(form, 'prioridad') as 'low' | 'medium' | 'high',
          responsableId: sinProvision
            ? text(form, 'responsable') || null
            : (item.receptorTraspasoId ?? null),
          siguienteAccion: '',
          dondeEstamos: sinProvision
            ? `Inicio sin provisión autorizado: ${motivo}${detalle ? ` — ${detalle}` : ''}`
            : 'Pago de la provisión confirmado',
        })
      }}
    >
      {proximaReferencia ? (
        <div className="border-primary/40 bg-primary/10 rounded-md border px-3 py-2">
          <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
            Referencia estimada del expediente
          </p>
          <p className="text-primary text-lg font-semibold tracking-wide">{proximaReferencia}</p>
          <p className="text-muted-foreground mt-1 text-xs">
            La referencia definitiva se asignará al abrirlo.
          </p>
        </div>
      ) : null}
      <p className="text-muted-foreground text-sm">
        {sinProvision
          ? 'El expediente se abrirá en CASEWORK antes de recibir la provisión. El motivo quedará registrado y la proforma seguirá pendiente de cobro.'
          : 'Se creará un expediente y quedará vinculado al onboarding de forma atómica.'}
      </p>
      {sinProvision ? (
        <>
          <Field
            select
            required
            label="Motivo"
            name="motivoSinProvision"
            options={[
              ['', 'Selecciona…'],
              ['Urgencia procesal o plazo inminente', 'Urgencia procesal o plazo inminente'],
              ['Cliente habitual de confianza', 'Cliente habitual de confianza'],
              ['Interés comercial', 'Interés comercial'],
              ['Otro', 'Otro'],
            ]}
          />
          <Field label="Detalle del motivo" name="detalleSinProvision" />
        </>
      ) : null}
      <Field
        label="Asunto (puedes renombrarlo)"
        name="titulo"
        defaultValue={item.asunto}
        required
      />
      {sinProvision ? (
        <Field
          select
          label="Abogado responsable"
          name="responsable"
          defaultValue={item.responsableId ?? ''}
          options={[
            ['', 'Sin asignar'],
            ...[...miembros.entries()].map(([id, name]) => [id, name] as [string, string]),
          ]}
          helper="Lleva el asunto desde el inicio. Si más adelante cambia, usa «Traspasar expediente»."
        />
      ) : (
        <p className="text-sm">
          Responsable tras el RECIBÍ:{' '}
          <strong>{miembros.get(item.receptorTraspasoId ?? '') ?? 'Abogado receptor'}</strong>
        </p>
      )}
      {naturalezaDefinitiva(naturaleza) ? (
        <p className="text-sm">
          Naturaleza heredada del Lead:{' '}
          <strong>{NATURALEZA_LABEL[naturaleza].toUpperCase()} · PARA INICIAR</strong>
        </p>
      ) : (
        <>
          <p className="border-warning/40 bg-warning/10 rounded-md border px-3 py-2 text-sm">
            La naturaleza del asunto está{' '}
            {naturaleza ? 'pendiente de determinar' : 'sin clasificar'}. Para entrar en CASEWORK
            debe ser definitiva; el cambio quedará registrado en el Lead.
          </p>
          <Field
            select
            required
            label="Naturaleza definitiva"
            name="naturaleza"
            options={[
              ['', 'Selecciona…'],
              ['extrajudicial', 'Extrajudicial'],
              ['judicial', 'Judicial'],
            ]}
          />
          {naturaleza ? (
            <Field required label="Motivo de la clasificación definitiva" name="motivoNaturaleza" />
          ) : null}
        </>
      )}
      <Field
        select
        label="Prioridad"
        name="prioridad"
        options={[
          ['medium', 'Media'],
          ['high', 'Alta'],
          ['low', 'Baja'],
        ]}
      />
    </SmallDialog>
  )
}

/** Icon-only action from @doscientos/ui: accessible name plus tooltip, sized for the card footer. */
function OnboardingIconButton({
  label,
  children,
  className,
  ...props
}: ComponentProps<typeof IconButton>) {
  return (
    <IconButton label={label} variant="ghost" className={cn('size-8', className)} {...props}>
      {children}
    </IconButton>
  )
}

function SmallDialog({
  trigger,
  title,
  primary = 'Guardar',
  pending,
  children,
  onSubmit,
  onOpenChange,
}: {
  trigger: ReactNode
  title: string
  primary?: string
  pending: boolean
  children: ReactNode
  onSubmit: (form: FormData) => Promise<unknown>
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const changeOpen = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      await onSubmit(new FormData(event.currentTarget))
      toast.success('Cambios guardados.')
      changeOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron guardar los cambios.')
    }
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(event) => void submit(event)}>
          {children}
          <Button type="submit" disabled={pending}>
            {pending ? 'Guardando…' : primary}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({
  label,
  name,
  select,
  options = [],
  helper,
  optional,
  className,
  ...props
}: {
  label: string
  name: string
  select?: boolean
  options?: string[][]
  helper?: string | undefined
  optional?: boolean
  className?: string
  value?: string
  onChange?: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void
  type?: string
  defaultValue?: string
  placeholder?: string
  required?: boolean
  min?: string
  step?: string
  maxLength?: number
}) {
  const helpId = helper ? `onboarding-${name}-help` : undefined
  return (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <Label htmlFor={`onboarding-${name}`}>
        {label}
        {props.required ? ' *' : optional ? ' (Opcional)' : ''}
      </Label>
      {select ? (
        <select
          id={`onboarding-${name}`}
          name={name}
          className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
          aria-describedby={helpId}
          {...props}
        >
          {options.map(([value, label]) => (
            <option key={`${name}-${value}`} value={value}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <Input id={`onboarding-${name}`} name={name} aria-describedby={helpId} {...props} />
      )}
      {helper ? (
        <p id={helpId} className="text-muted-foreground text-xs">
          {helper}
        </p>
      ) : null}
    </div>
  )
}

function TextField({
  label,
  name,
  multiline,
  ...props
}: {
  label: string
  name: string
  multiline?: boolean
  defaultValue?: string
  required?: boolean
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={`onboarding-${name}`}>{label}</Label>
      {multiline ? (
        <Textarea id={`onboarding-${name}`} name={name} {...props} />
      ) : (
        <Input id={`onboarding-${name}`} name={name} {...props} />
      )}
    </div>
  )
}

function OnboardingList({
  tarjetas,
}: {
  tarjetas: Array<{
    item: OnboardingPersistido
    cliente: string
    responsable: string | undefined
    resumen: ReturnType<typeof resumenOnboarding>
  }>
}) {
  return (
    <div className="bg-card divide-y rounded-lg border">
      {tarjetas.map(({ item, cliente, responsable, resumen }) => (
        <div key={item.id} className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div>
            <Link
              to="/onboarding"
              search={{ abrir: item.id }}
              className="text-sm font-semibold hover:underline"
            >
              {item.referencia} · {cliente}
            </Link>
            <p className="text-muted-foreground text-sm">{item.asunto}</p>
            {resumen.siguiente ? <p className="text-sm">{resumen.siguiente}</p> : null}
          </div>
          {responsable ? <div className="text-muted-foreground text-sm">{responsable}</div> : null}
          <Badge className="self-start" variant="secondary">
            {COLUMNA_ONBOARDING_LABEL[resumen.columna]}
          </Badge>
        </div>
      ))}
    </div>
  )
}

function nombreResponsableOnboarding(id: string | null, nombre: string | undefined) {
  return nombre ?? (id ? 'Responsable no disponible' : 'Sin responsable')
}

function EmptyOnboarding({ hasOnboardings }: { hasOnboardings: boolean }) {
  return (
    <div className="border-border bg-card mt-2 rounded-xl border border-dashed px-6 py-14 text-center">
      <ClipboardCheck className="text-muted-foreground mx-auto h-8 w-8" />
      <h2 className="mt-3 font-serif text-lg font-semibold">
        {hasOnboardings ? 'No hay onboardings con estos filtros' : 'Todavía no hay onboardings'}
      </h2>
      <p className="text-muted-foreground mx-auto mt-1 max-w-md text-sm">
        {hasOnboardings
          ? 'Prueba a cambiar los filtros para ver otros registros.'
          : 'Registra una proforma para no perder el seguimiento de pago y el inicio formal del encargo.'}
      </p>
    </div>
  )
}

function text(form: FormData, name: string) {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}
function nullableNumber(value: string) {
  const number = Number(value)
  return value && Number.isFinite(number) ? number : null
}
