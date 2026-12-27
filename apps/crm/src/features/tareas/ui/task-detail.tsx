import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BellPlus,
  BellRing,
  BriefcaseBusiness,
  CalendarClock,
  CircleCheck,
  CircleDot,
  CirclePause,
  Copy,
  Eye,
  FileText,
  Flag,
  GitBranch,
  Hourglass,
  Link2,
  ListChecks,
  ListOrdered,
  Lock,
  Maximize2,
  Megaphone,
  MessageSquare,
  Milestone,
  MoreHorizontal,
  Paperclip,
  Play,
  Plus,
  Send,
  Star,
  StarOff,
  Tag,
  Undo2,
  UserPen,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { PendingPanel } from '@/components/common'
import { MeetingAttendeesPicker } from '@/components/tareas/meeting-attendees-picker'
import { TaskCreateDialog } from '@/components/tareas/task-create-dialog'
import { TaskHoldDialog } from '@/components/tareas/task-hold-dialog'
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
import { useContacto } from '@/features/contactos'
import { useMiembrosDespacho, useOportunidades } from '@/features/crm'
import { isAppointment, meetingHosts } from '@/features/crm/application/first-meeting-cycle'
import { leerMarcador } from '@/features/crm/application/quote-editor'
import { leerMarcadorEnvio } from '@/features/crm/application/quote-send-task'
import { AppointmentLink } from '@/features/crm/ui/appointment-link'
import { QuoteReviewPanel } from '@/features/crm/ui/quote-review-panel'
import { SendTaskLink } from '@/features/crm/ui/quote-send-task'
import { useExpedientesPersistentes, useParticipantesPersistentes } from '@/features/expedientes'
import {
  useAbrirTarea,
  useActualizarReunionTarea,
  useActualizarReunionEspecial,
  useAnadirMensajeTarea,
  useAnadirSiguienteTarea,
  useAnadirSubtareaTarea,
  useCambiarEstadoTarea,
  useCancelarTarea,
  useCompletarTarea,
  useConvertirSubtareaTarea,
  useCrearDependenciaTarea,
  useCrearTarea,
  useDependenciasDespacho,
  useDependenciasTarea,
  useDocumentosTarea,
  useEditarTarea,
  useEliminarDependenciaTarea,
  useMarcarNotificacionesLeidas,
  useMarcarSiguienteAccion,
  useMarcarSubtareaTarea,
  useMensajesTarea,
  useEventosTarea,
  usePonerTareaEnEspera,
  useRechazarTarea,
  useTareasPersistentes,
  useValidarPlazo,
  type DetallesReunion,
  type EstadoTarea,
  type SiguienteTareaInput,
  type SubtareaPersistida,
  type TareaPersistida,
  RELEVANCIA_TAREA_LABELS,
  historialEsperas,
  leerDetalleEspera,
} from '@/features/tareas'
import { visibleTaskDescription } from '@/features/tareas/application/task-description'
import {
  findPotentialTaskDuplicates,
  isVisibleNextAction,
  needsDeadlineValidation,
} from '@/features/tareas/application/task-visibility'
import { TaskCommunications } from '@/features/tareas/ui/task-communications'
import { TaskCompleteDialog } from '@/features/tareas/ui/task-complete-dialog'
import { MeetingCalendarPanel } from '@/features/tareas/ui/task-meeting-calendar'
import { MeetingInternalNotes } from '@/features/tareas/ui/task-meeting-notes'

export const REMINDER_PREFIX = 'Recordatorio al responsable: '
const selectClass = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm'
const inlineFieldClass =
  'hover:border-input focus-visible:border-input h-8 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm shadow-none transition-colors disabled:cursor-default disabled:opacity-100'

const STATUS_META: Record<EstadoTarea, { icon: LucideIcon; className: string }> = {
  Pendiente: { icon: CircleDot, className: 'border-border bg-secondary text-secondary-foreground' },
  'En curso': { icon: Play, className: 'border-primary/30 bg-primary/10 text-primary' },
  'En espera': {
    icon: CirclePause,
    className: 'border-warning/30 bg-warning/10 text-warning-foreground',
  },
  Completada: { icon: CircleCheck, className: 'border-success/30 bg-success/10 text-success' },
  Cancelada: { icon: Ban, className: 'border-destructive/30 bg-destructive/10 text-destructive' },
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function DetailSection({
  icon: Icon,
  title,
  aside,
  empty,
  children,
}: {
  icon: LucideIcon
  title: string
  aside?: ReactNode
  /** Empty state folded into the header line instead of a paragraph below it. */
  empty?: string | undefined
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-foreground flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Icon className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden="true" />
          {title}
          {empty ? (
            <span className="text-muted-foreground truncate text-xs font-normal">{empty}</span>
          ) : null}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  )
}

function PropertyRow({
  icon: Icon,
  label,
  htmlFor,
  children,
}: {
  icon: LucideIcon
  label: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2">
      <Label
        htmlFor={htmlFor}
        className="text-muted-foreground flex items-center gap-2 text-xs font-normal"
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label}
      </Label>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

const date = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : 'Sin fecha'

const formText = (data: FormData, name: string) => {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

const detailsText = (details: Record<string, unknown>, name: string) =>
  typeof details[name] === 'string' ? details[name] : ''

const detailsIds = (details: Record<string, unknown>, name: string) =>
  Array.isArray(details[name])
    ? details[name].filter((value): value is string => typeof value === 'string')
    : []

const meetingPreparationItems = (details: Record<string, unknown>) =>
  Array.isArray(details['preparationItems'])
    ? details['preparationItems'].filter(
        (
          item,
        ): item is {
          id: string
          text: string
          done: boolean
          category?: string
          createdById?: string
          createdByName?: string
          createdAt?: string
        } => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return false
          const value = item as Record<string, unknown>
          return (
            typeof value['id'] === 'string' &&
            typeof value['text'] === 'string' &&
            typeof value['done'] === 'boolean' &&
            ['category', 'createdById', 'createdByName', 'createdAt'].every(
              (key) => value[key] === undefined || typeof value[key] === 'string',
            )
          )
        },
      )
    : []

const meetingRescheduleHistory = (details: Record<string, unknown>) =>
  Array.isArray(details['rescheduleHistory'])
    ? details['rescheduleHistory'].filter(
        (
          item,
        ): item is {
          requestedAt: string
          reason: string
          previousStartsAt: string
          previousEndsAt: string
        } => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return false
          const value = item as Record<string, unknown>
          return (
            typeof value['requestedAt'] === 'string' &&
            typeof value['reason'] === 'string' &&
            typeof value['previousStartsAt'] === 'string' &&
            typeof value['previousEndsAt'] === 'string'
          )
        },
      )
    : []

const toDateTimeLocal = (value: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function TaskDetail({
  taskId,
  embedded = false,
  onOpenTask,
}: {
  taskId: string
  embedded?: boolean
  onOpenTask?: (taskId: string) => void
}) {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const tasks = useTareasPersistentes(firmId)
  const members = useMiembrosDespacho(firmId)
  const cases = useExpedientesPersistentes(firmId)
  const leads = useOportunidades(firmId)
  const messages = useMensajesTarea(firmId, taskId)
  const dependencies = useDependenciasTarea(firmId, taskId)
  const documents = useDocumentosTarea(firmId, taskId)
  const open = useAbrirTarea(firmId)
  const change = useCambiarEstadoTarea(firmId)
  const hold = usePonerTareaEnEspera(firmId)
  const complete = useCompletarTarea(firmId)
  const cancel = useCancelarTarea(firmId)
  const reject = useRechazarTarea(firmId)
  const validate = useValidarPlazo(firmId)
  const updateMeeting = useActualizarReunionTarea(firmId)
  const updateSpecialMeeting = useActualizarReunionEspecial(firmId)
  const nextAction = useMarcarSiguienteAccion(firmId)
  const addMessage = useAnadirMensajeTarea(firmId, taskId)
  const addSubtask = useAnadirSubtareaTarea(firmId)
  const setSubtaskDone = useMarcarSubtareaTarea(firmId)
  const addDependency = useCrearDependenciaTarea(firmId)
  const removeDependency = useEliminarDependenciaTarea(firmId)
  const firmDependencies = useDependenciasDespacho(firmId)
  const addNextTask = useAnadirSiguienteTarea(firmId)
  const convertSubtask = useConvertirSubtareaTarea(firmId)
  const [holdOpen, setHoldOpen] = useState(false)
  const [completeOpen, setCompleteOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [remindOpen, setRemindOpen] = useState(false)
  const [reminderOpen, setReminderOpen] = useState(false)
  const [nextTaskOpen, setNextTaskOpen] = useState(false)
  const [convertingSubtask, setConvertingSubtask] = useState<SubtareaPersistida | null>(null)
  const edit = useEditarTarea(firmId)
  const create = useCrearTarea(firmId)
  const { mutate: markNotificationsRead } = useMarcarNotificacionesLeidas()
  const messageCount = messages.data?.length ?? 0
  useEffect(() => {
    if (session.user?.id) markNotificationsRead(taskId)
  }, [markNotificationsRead, messageCount, session.user?.id, taskId])
  const openedTaskId = useRef<string | null>(null)
  const task = useMemo(
    () => (tasks.data ?? []).find((item) => item.id === taskId) ?? null,
    [taskId, tasks.data],
  )
  const participants = useParticipantesPersistentes(firmId, task?.expedienteId ?? '')
  const memberNames = useMemo(
    () => new Map((members.data ?? []).map((member) => [member.id, member.nombre])),
    [members.data],
  )
  const caseNames = useMemo(
    () =>
      new Map((cases.data ?? []).map((item) => [item.id, `${item.referencia} · ${item.titulo}`])),
    [cases.data],
  )
  const taskById = useMemo(
    () => new Map((tasks.data ?? []).map((item) => [item.id, item])),
    [tasks.data],
  )
  const chain = useMemo(() => {
    const predecessorOf = new Map<string, string>()
    const successorOf = new Map<string, string>()
    for (const dependency of firmDependencies.data ?? []) {
      if (!predecessorOf.has(dependency.successor_task_id))
        predecessorOf.set(dependency.successor_task_id, dependency.predecessor_task_id)
      const current = successorOf.get(dependency.predecessor_task_id)
      if (!current || taskById.get(current)?.estado === 'Cancelada')
        successorOf.set(dependency.predecessor_task_id, dependency.successor_task_id)
    }
    const ids = [taskId]
    const seen = new Set(ids)
    for (let id = predecessorOf.get(taskId); id && !seen.has(id); id = predecessorOf.get(id)) {
      seen.add(id)
      ids.unshift(id)
    }
    for (let id = successorOf.get(taskId); id && !seen.has(id); id = successorOf.get(id)) {
      seen.add(id)
      ids.push(id)
    }
    return ids
  }, [firmDependencies.data, taskById, taskId])
  const chainPosition = chain.indexOf(taskId) + 1
  const canManage = Boolean(
    task &&
    (task.creadaPorId === session.user?.id ||
      ['owner', 'admin', 'lawyer'].includes(membership.data?.role ?? '')),
  )
  const canWork = Boolean(task && (canManage || task.asignadoId === session.user?.id))
  const parentTask = task?.tareaPadreId ? taskById.get(task.tareaPadreId) : undefined
  const appointmentParent = parentTask && isAppointment(parentTask) ? parentTask : undefined
  const predecessors = (dependencies.data ?? []).filter((item) => item.successor_task_id === taskId)
  const successors = (dependencies.data ?? []).filter((item) => item.predecessor_task_id === taskId)
  const description = visibleTaskDescription(task?.descripcion ?? '')
  const quoteReview = leerMarcador(task?.descripcion ?? '')
  const quoteSend = leerMarcadorEnvio(task?.descripcion)

  useEffect(() => {
    if (task && canWork && !task.abiertaEn && openedTaskId.current !== task.id) {
      openedTaskId.current = task.id
      void open.mutateAsync(task.id).catch(() => undefined)
    }
  }, [canWork, open, task])

  if (
    tasks.isError ||
    members.isError ||
    cases.isError ||
    (task?.expedienteId && participants.isError)
  )
    return (
      <PendingPanel title="No se pudo cargar la tarea" description="Reintenta en unos instantes." />
    )
  if (
    tasks.isPending ||
    members.isPending ||
    cases.isPending ||
    (task?.expedienteId && participants.isPending)
  )
    return (
      <PendingPanel title="Cargando tarea" description="Recuperando el encargo y su historial…" />
    )
  if (!task)
    return (
      <PendingPanel
        title="Tarea no encontrada"
        description="Puede que ya no tengas acceso a este encargo."
      />
    )

  const Root = embedded ? 'div' : 'main'
  const isOpen = !['Completada', 'Cancelada'].includes(task.estado)
  const appointment = isAppointment(task)
  const possibleDuplicates = findPotentialTaskDuplicates(task, tasks.data ?? [])
  const firstPossibleDuplicate = possibleDuplicates[0]
  const run = async (operation: () => Promise<unknown>, success: string) => {
    try {
      await operation()
      toast.success(success)
      return true
    } catch (error) {
      const message =
        error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
      toast.error(message || 'No se pudo guardar la tarea.')
      return false
    }
  }
  const submitMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const body = formText(new FormData(form), 'message')
    void run(async () => {
      await addMessage.mutateAsync(body)
      form.reset()
    }, 'Mensaje añadido.')
  }
  const submitSubtask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const text = formText(new FormData(form), 'subtask')
    if (!text.trim()) return
    void run(async () => {
      await addSubtask.mutateAsync({ task, texto: text })
      form.reset()
    }, 'Subtarea añadida.')
  }
  const saveFields = (
    patch: Partial<Pick<TareaPersistida, 'prioridad' | 'venceEn' | 'recordarEn' | 'asignadoId'>>,
    success: string,
  ) =>
    run(
      () =>
        edit.mutateAsync({
          task,
          titulo: task.titulo,
          descripcion: task.descripcion,
          estado: task.estado,
          prioridad: task.prioridad,
          venceEn: task.venceEn,
          recordarEn: task.recordarEn,
          asignadoId: task.asignadoId,
          ...patch,
        }),
      success,
    )
  const saveDateField = (field: 'venceEn' | 'recordarEn', value: string, success: string) => {
    const next = value ? new Date(value).toISOString() : null
    if (field === 'venceEn' && !next) {
      if (task.venceEn) toast.error('El vencimiento no puede quedar vacío.')
      return
    }
    if (toDateTimeLocal(next) === toDateTimeLocal(task[field])) return
    void saveFields({ [field]: next }, success)
  }
  const isViabilityTask = ['review', 'notify', 'book'].some(
    (kind) => task.reunion['leadViabilityAction'] === kind,
  )
  const duplicateTask = () =>
    run(async () => {
      const copy = await create.mutateAsync({
        expedienteId: task.expedienteId,
        oportunidadId: task.oportunidadId,
        lineaId: task.lineaId,
        tipo: task.tipo,
        titulo: `${task.titulo} (copia)`,
        descripcion: task.descripcion,
        prioridad: task.prioridad,
        venceEn: task.venceEn,
        recordarEn: task.recordarEn,
        clasePlazo: task.clasePlazo,
        critico: task.critico,
        asignadoId: task.asignadoId,
        etiquetaIds: task.etiquetas.map((label) => label.id),
      })
      onOpenTask?.(copy.id)
    }, 'Tarea duplicada.')
  const copyLink = () =>
    run(
      () => navigator.clipboard.writeText(`${window.location.origin}/tareas/${task.id}`),
      'Enlace copiado.',
    )
  const linkedCase = cases.data?.find((item) => item.id === task.expedienteId)
  const linkedLead = leads.data?.find((item) => item.id === task.oportunidadId)
  const contextOwner = task.expedienteId ? linkedCase?.asignadoId : linkedLead?.asignadoId
  const canCancel = Boolean(
    isOpen &&
    !appointment &&
    !isViabilityTask &&
    session.user?.id &&
    session.user.id === (task.creadaPorId ?? contextOwner),
  )
  const canReject = Boolean(
    isOpen &&
    !isViabilityTask &&
    session.user?.id &&
    task.creadaPorId &&
    task.creadaPorId !== session.user.id &&
    task.asignadoId === session.user.id,
  )
  const blockingTask = task.bloqueada
    ? predecessors.find(
        (dependency) => taskById.get(dependency.predecessor_task_id)?.estado !== 'Completada',
      )
    : null
  const canRemind = Boolean(
    isOpen && canManage && task.asignadoId && task.asignadoId !== session.user?.id,
  )
  const submitDependency = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const predecessorId = formText(new FormData(form), 'predecessor')
    if (!predecessorId) return
    void run(async () => {
      await addDependency.mutateAsync({ predecessorId, successorId: task.id })
      form.reset()
    }, 'Dependencia añadida.')
  }

  const status = STATUS_META[task.estado]
  const StatusIcon = status.icon
  const doneSubtasks = task.subtareas.filter((subtask) => subtask.hecha).length
  const subtaskProgress = task.subtareas.length
    ? Math.round((doneSubtasks / task.subtareas.length) * 100)
    : 0
  const overdue = isOpen && Boolean(task.venceEn) && new Date(task.venceEn ?? '') < new Date()
  const iconLinkClass =
    'text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 items-center justify-center rounded-md transition-colors'

  return (
    <Root className={embedded ? 'space-y-6' : 'mx-auto max-w-6xl space-y-6 sm:p-6'}>
      <header className="flex items-start justify-between gap-4 border-b pb-5">
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className={`h-6 gap-1 px-2 text-[11px] ${status.className}`}>
              <StatusIcon className="h-3 w-3" aria-hidden="true" />
              {task.estado}
            </Badge>
            <Badge variant="secondary" className="h-6 gap-1 px-2 text-[11px]">
              <Tag className="h-3 w-3" aria-hidden="true" />
              {task.tipo}
            </Badge>
            {task.relevancia !== 'normal' ? (
              <Badge
                variant={task.relevancia === 'milestone' ? 'default' : 'outline'}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                <Milestone className="h-3 w-3" aria-hidden="true" />
                {RELEVANCIA_TAREA_LABELS[task.relevancia]}
              </Badge>
            ) : null}
            {isVisibleNextAction(task) ? (
              <Badge
                variant="outline"
                className="border-primary/30 bg-primary/10 text-primary h-6 gap-1 px-2 text-[11px]"
              >
                <Star className="h-3 w-3" aria-hidden="true" />
                Siguiente acción
              </Badge>
            ) : null}
            {task.bloqueada ? (
              <Badge
                variant="destructive"
                className="h-auto! min-h-6 max-w-full shrink! justify-start! gap-1 rounded-xl! px-2 text-left text-[11px] whitespace-normal!"
              >
                <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                {blockingTask && taskById.get(blockingTask.predecessor_task_id)?.titulo
                  ? `Espera: ${taskById.get(blockingTask.predecessor_task_id)?.titulo}`
                  : 'Bloqueada por dependencia'}
              </Badge>
            ) : null}
            {chain.length > 1 ? (
              <Badge variant="outline" className="h-6 gap-1 px-2 text-[11px]">
                <ListOrdered className="h-3 w-3" aria-hidden="true" />
                Fase {chainPosition} de {chain.length}
              </Badge>
            ) : null}
          </div>
          <h1 className="text-foreground text-2xl leading-tight font-semibold text-balance break-words">
            {task.titulo}
          </h1>
          {task.expedienteId ? (
            <Link
              to="/expedientes/$id"
              params={{ id: task.expedienteId }}
              className="text-muted-foreground hover:text-primary inline-flex items-center gap-1.5 text-sm hover:underline"
            >
              <BriefcaseBusiness className="size-4 shrink-0" aria-hidden="true" />
              {caseNames.get(task.expedienteId) ?? 'Expediente vinculado'}
            </Link>
          ) : task.oportunidadId ? (
            <Link
              to="/oportunidades/$id"
              params={{ id: task.oportunidadId }}
              className="text-muted-foreground hover:text-primary inline-flex items-center gap-1.5 text-sm hover:underline"
            >
              <Link2 className="size-4 shrink-0" aria-hidden="true" />
              {linkedLead ? `Lead: ${linkedLead.titulo}` : 'Lead vinculado'}
            </Link>
          ) : null}
        </div>
        <div className={`flex shrink-0 items-center gap-0.5 ${embedded ? 'mr-8' : ''}`}>
          <DropdownMenu
            trigger={
              <Button
                variant="ghost"
                aria-label="Más acciones"
                title="Más acciones"
                className="text-muted-foreground size-9 p-0"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            }
            placement="bottom end"
            className="w-60"
          >
            <DropdownMenuItem
              textValue="Recordar al responsable"
              isDisabled={!canRemind}
              onAction={() => setRemindOpen(true)}
            >
              <Megaphone className="h-4 w-4" aria-hidden="true" /> Recordar al responsable
            </DropdownMenuItem>
            <DropdownMenuItem
              textValue="Recordatorio"
              isDisabled={!canManage || !isOpen}
              onAction={() => setReminderOpen(true)}
            >
              <BellPlus className="h-4 w-4" aria-hidden="true" /> Recordatorio
            </DropdownMenuItem>
            <DropdownMenuItem
              textValue="Añadir siguiente tarea"
              isDisabled={!canManage || task.estado === 'Cancelada'}
              onAction={() => setNextTaskOpen(true)}
            >
              <ListOrdered className="h-4 w-4" aria-hidden="true" /> Añadir siguiente tarea
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              textValue="Duplicar"
              isDisabled={!canManage || create.isPending}
              onAction={() => void duplicateTask()}
            >
              <Copy className="h-4 w-4" aria-hidden="true" /> Duplicar
            </DropdownMenuItem>
            <DropdownMenuItem textValue="Copiar enlace" onAction={() => void copyLink()}>
              <Link2 className="h-4 w-4" aria-hidden="true" /> Copiar enlace
            </DropdownMenuItem>
            {canReject || canCancel ? <DropdownMenuSeparator /> : null}
            {canReject ? (
              <DropdownMenuItem textValue="Rechazar" onAction={() => setRejectOpen(true)}>
                <Undo2 className="size-4" aria-hidden="true" /> Rechazar
              </DropdownMenuItem>
            ) : null}
            {canCancel ? (
              <DropdownMenuItem textValue="Cancelar" onAction={() => setCancelOpen(true)}>
                <Ban className="text-destructive size-4" aria-hidden="true" /> Cancelar
              </DropdownMenuItem>
            ) : null}
          </DropdownMenu>
          {embedded ? (
            <Hint label="Abrir página completa">
              <Link
                to="/tareas/$taskId"
                params={{ taskId: task.id }}
                aria-label="Abrir página completa"
                className={iconLinkClass}
              >
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Hint>
          ) : (
            <Link
              to="/tareas"
              className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver a tareas
            </Link>
          )}
        </div>
      </header>
      {firstPossibleDuplicate ? (
        <aside
          className="border-warning/30 bg-warning/10 flex items-start gap-2 rounded-lg border px-4 py-3"
          aria-label="Posible duplicado"
        >
          <AlertTriangle
            className="text-warning-foreground mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold">Posible duplicado</h2>
            <p className="text-muted-foreground text-sm">
              {possibleDuplicates.length === 1
                ? 'Hay otra tarea abierta con el mismo título en esta ficha.'
                : `Hay ${possibleDuplicates.length} tareas abiertas con este título en esta ficha.`}
            </p>
            <TaskReference
              id={firstPossibleDuplicate.id}
              title={
                possibleDuplicates.length === 1
                  ? 'Revisar la otra tarea'
                  : 'Revisar una coincidencia'
              }
              className="text-sm underline underline-offset-2"
              onOpenTask={onOpenTask}
            />
          </div>
        </aside>
      ) : null}
      {needsDeadlineValidation(task) ? (
        <section
          className="border-destructive/25 bg-destructive/5 space-y-3 rounded-lg border p-4"
          aria-label="Plazo por validar"
        >
          <h2 className="text-destructive text-sm font-semibold">Validar plazo</h2>
          {task.estado === 'Completada' ? (
            <p className="text-muted-foreground text-sm">
              La tarea está completada, pero el plazo aún necesita revisión.
            </p>
          ) : null}
          {['owner', 'admin', 'lawyer'].includes(membership.data?.role ?? '') ? (
            <form
              key={task.version}
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault()
                const nativeEvent = event.nativeEvent as SubmitEvent
                const decision =
                  (nativeEvent.submitter as HTMLButtonElement | null)?.value === 'reject'
                    ? 'Rechazado'
                    : 'Validado'
                const data = new FormData(event.currentTarget)
                const rawDate = formText(data, 'validatedDueAt')
                const due = rawDate ? new Date(rawDate) : null
                const source = formText(data, 'validationSource').trim()
                if (
                  decision === 'Validado' &&
                  (!source || !due || !Number.isFinite(due.getTime()))
                ) {
                  toast.error('Indica la fecha confirmada y la fuente jurídica.')
                  return
                }
                void run(
                  () =>
                    validate.mutateAsync({
                      id: task.id,
                      versionEsperada: task.version,
                      decision,
                      venceEn:
                        due && Number.isFinite(due.getTime()) ? due.toISOString() : task.venceEn,
                      fuente: source,
                      nota: formText(data, 'validationNote').trim(),
                    }),
                  decision === 'Validado' ? 'Plazo validado.' : 'Plazo rechazado.',
                )
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="validated-task-due">Fecha y hora confirmadas</Label>
                <Input
                  id="validated-task-due"
                  name="validatedDueAt"
                  type="datetime-local"
                  defaultValue={toDateTimeLocal(task.venceEn)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="validated-task-source">Fuente jurídica</Label>
                <Input
                  id="validated-task-source"
                  name="validationSource"
                  defaultValue={task.fuentePlazo}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="validated-task-note">Nota profesional</Label>
                <Input
                  id="validated-task-note"
                  name="validationNote"
                  defaultValue={task.notaValidacion}
                />
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <Button type="submit" disabled={validate.isPending}>
                  Validar plazo
                </Button>
                <Button
                  type="submit"
                  value="reject"
                  variant="outline"
                  disabled={validate.isPending}
                >
                  Rechazar plazo
                </Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}
      {task.oportunidadId && isViabilityTask ? (
        <div className="border-border bg-muted/30 mb-4 rounded-md border p-3 text-sm">
          <Link
            className="text-primary underline"
            to="/oportunidades/$id"
            params={{ id: task.oportunidadId }}
          >
            Gestionar viabilidad en la ficha del Lead
          </Link>
        </div>
      ) : null}
      {task.oportunidadId && quoteReview ? <QuoteReviewPanel task={task} firmId={firmId} /> : null}
      {task.oportunidadId && quoteSend ? (
        <SendTaskLink leadId={quoteSend.leadId} version={quoteSend.version} />
      ) : null}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-8">
          {isOpen ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {task.estado === 'Pendiente' && !appointment ? (
                  <Button
                    className="gap-1.5"
                    disabled={!canWork || change.isPending || task.bloqueada}
                    onClick={() =>
                      void run(
                        () => change.mutateAsync({ task, estado: 'En curso' }),
                        'Tarea iniciada.',
                      )
                    }
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Empezar
                  </Button>
                ) : null}
                {!appointment && !isViabilityTask ? (
                  <Button
                    className="gap-1.5"
                    variant={task.estado === 'Pendiente' ? 'outline' : 'default'}
                    disabled={!canWork || task.bloqueada}
                    onClick={() => setCompleteOpen(true)}
                  >
                    <CircleCheck className="h-4 w-4" aria-hidden="true" />
                    Completar
                  </Button>
                ) : null}
                {task.estado === 'En espera' ? (
                  <Button
                    type="button"
                    className="gap-1.5"
                    variant="outline"
                    disabled={!canWork || task.bloqueada || change.isPending}
                    onClick={() =>
                      void run(
                        () => change.mutateAsync({ task, estado: 'Pendiente' }),
                        'Tarea reanudada.',
                      )
                    }
                  >
                    <Play className="size-4" aria-hidden="true" /> Reanudar
                  </Button>
                ) : (
                  <Button
                    className="gap-1.5"
                    variant="outline"
                    disabled={!canWork || task.bloqueada}
                    onClick={() => setHoldOpen(true)}
                  >
                    <CirclePause className="h-4 w-4" aria-hidden="true" />
                    Poner en espera
                  </Button>
                )}
                <Button
                  className="gap-1.5"
                  variant="outline"
                  disabled={
                    !canManage ||
                    nextAction.isPending ||
                    (!task.esSiguienteAccion && (task.bloqueada || task.estado === 'En espera'))
                  }
                  onClick={() =>
                    void run(
                      () => nextAction.mutateAsync({ task, enabled: !task.esSiguienteAccion }),
                      task.esSiguienteAccion
                        ? 'Siguiente acción retirada.'
                        : 'Marcada como siguiente acción.',
                    )
                  }
                >
                  {task.esSiguienteAccion ? (
                    <StarOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Star className="h-4 w-4" aria-hidden="true" />
                  )}
                  {task.esSiguienteAccion ? 'Quitar siguiente acción' : 'Marcar siguiente acción'}
                </Button>
              </div>
              {!canWork ? (
                <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Solo quien encargó, la persona responsable o un administrador puede operar la
                  tarea.
                </p>
              ) : null}
            </div>
          ) : null}
          {task.estado === 'En espera' ? (
            <div className="border-warning/30 bg-warning/10 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm">
              <Hourglass
                className="text-warning-foreground mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <WaitingSummary task={task} firmId={firmId} memberNames={memberNames} />
            </div>
          ) : null}
          {task.resultadoCierre ? (
            <div className="border-success/30 bg-success/10 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm">
              <CircleCheck className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Resultado:</strong> {task.resultadoCierre}
              </p>
            </div>
          ) : null}
          <DetailSection
            icon={FileText}
            title="Encargo"
            empty={description ? undefined : 'Sin descripción adicional.'}
          >
            {description ? (
              <p className="text-foreground text-sm leading-6 whitespace-pre-wrap">{description}</p>
            ) : null}
            {appointmentParent ? <AppointmentLink task={appointmentParent} /> : null}
            {task.origenSubtareaDeId ? (
              <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Procede de una subtarea de{' '}
                <TaskReference
                  id={task.origenSubtareaDeId}
                  title={taskById.get(task.origenSubtareaDeId)?.titulo ?? 'otra tarea'}
                  onOpenTask={onOpenTask}
                />
              </p>
            ) : null}
          </DetailSection>
          {task.reunion['specialType'] === 'communication' ? (
            <Card>
              <CardContent className="space-y-4 pt-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Tarea especial · Comunicación</h2>
                    <p className="text-muted-foreground mt-1 text-sm">
                      El encargo consiste en comunicar. Si surge trabajo jurídico, regístralo como
                      otra tarea.
                    </p>
                  </div>
                  <Badge variant={task.estado === 'Completada' ? 'secondary' : 'outline'}>
                    {task.estado === 'Completada'
                      ? 'Contestado'
                      : detailsText(task.reunion, 'communicationChannel')}
                  </Badge>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <p>
                    <span className="text-muted-foreground">Canal: </span>
                    {detailsText(task.reunion, 'communicationChannel')}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Sentido: </span>
                    {detailsText(task.reunion, 'communicationDirection')}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Contacto: </span>
                    {detailsText(task.reunion, 'communicationContact') || '—'}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Teléfono: </span>
                    {detailsText(task.reunion, 'communicationPhone') || '—'}
                  </p>
                  <p className="sm:col-span-2">
                    <span className="text-muted-foreground">Asunto original: </span>
                    {detailsText(task.reunion, 'communicationSubject') || '—'}
                  </p>
                </div>
                <div className="bg-muted rounded-md p-3 text-sm whitespace-pre-wrap">
                  {detailsText(task.reunion, 'communicationOriginalContent') ||
                    'Sin resumen de comunicación original.'}
                </div>
                {isOpen ? (
                  <Button
                    type="button"
                    disabled={!canWork || complete.isPending}
                    onClick={() =>
                      task.esSiguienteAccion
                        ? setCompleteOpen(true)
                        : void run(
                            () =>
                              complete.mutateAsync({ task, resultado: 'Comunicación contestada.' }),
                            'Comunicación marcada como contestada.',
                          )
                    }
                  >
                    Marcar como contestado
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : appointment &&
            task.reunion['status'] !== 'preparation' &&
            task.reunion['status'] !== 'scheduled' ? (
            <AppointmentLink task={task} />
          ) : task.tipo === 'Evento' && task.reunion['specialType'] === 'meeting' ? (
            <SpecialMeetingWorkspace
              key={task.id}
              firmId={firmId}
              task={task}
              caseLabel={caseNames.get(task.expedienteId ?? '')}
              leadContactId={
                (leads.data ?? []).find((lead) => lead.id === task.oportunidadId)?.contactoId
              }
              members={members.data ?? []}
              participants={participants.data ?? []}
              actorId={session.user?.id ?? ''}
              canManage={canManage}
              canWork={canWork}
              pending={updateSpecialMeeting.isPending}
              callbackPending={hold.isPending || change.isPending}
              onCallback={
                isOpen && !task.bloqueada && (canManage || task.asignadoId === session.user?.id)
                  ? (reviewAt, detail) =>
                      run(
                        () =>
                          hold.mutateAsync({
                            task,
                            motivo: 'Esperando al cliente',
                            revisarEn: reviewAt,
                            detalle: detail,
                          }),
                        'Próxima llamada guardada en esta tarea.',
                      )
                  : undefined
              }
              onResume={() =>
                run(
                  () => change.mutateAsync({ task, estado: 'Pendiente' }),
                  'Seguimiento reanudado.',
                )
              }
              onSave={(details) =>
                run(
                  () => updateSpecialMeeting.mutateAsync({ task, details }),
                  details.status === 'scheduled' && task.reunion['status'] === 'preparation'
                    ? 'Cita confirmada y visible en la agenda del CRM.'
                    : 'Reunión actualizada.',
                )
              }
            />
          ) : task.tipo === 'Evento' ? (
            <MeetingDetailsCard
              task={task}
              participants={participants.data ?? []}
              members={members.data ?? []}
              canManage={canManage}
              pending={updateMeeting.isPending}
              onSubmit={(details) =>
                run(
                  () => updateMeeting.mutateAsync({ task, details }),
                  'Detalles de reunión actualizados.',
                )
              }
            />
          ) : null}
          <DetailSection
            icon={ListChecks}
            title="Subtareas"
            empty={task.subtareas.length ? undefined : 'Aún no hay subtareas.'}
            aside={
              task.subtareas.length ? (
                <span className="text-muted-foreground text-xs tabular-nums">
                  {doneSubtasks}/{task.subtareas.length} completadas
                </span>
              ) : null
            }
          >
            {task.subtareas.length ? (
              <div className="bg-muted h-1 overflow-hidden rounded-full" aria-hidden="true">
                <div
                  className="bg-success h-full transition-all"
                  style={{ width: `${subtaskProgress}%` }}
                />
              </div>
            ) : null}
            <div className="-mx-2">
              {task.subtareas.map((subtask) => (
                <div
                  key={subtask.id}
                  className="group hover:bg-muted/60 flex items-start gap-2 rounded-md px-2 py-1.5 text-sm transition-colors max-sm:flex-wrap"
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 max-sm:basis-full">
                    <input
                      type="checkbox"
                      aria-label={subtask.texto}
                      checked={subtask.hecha}
                      disabled={!canWork || !isOpen || setSubtaskDone.isPending}
                      className="accent-primary mt-0.5 size-4 shrink-0"
                      onChange={(event) =>
                        void run(
                          () =>
                            setSubtaskDone.mutateAsync({
                              task,
                              subtaskId: subtask.id,
                              completed: event.currentTarget.checked,
                            }),
                          'Subtarea actualizada.',
                        )
                      }
                    />
                    <span className="min-w-0">
                      <span
                        className={`block ${subtask.hecha ? 'text-muted-foreground line-through' : ''}`}
                      >
                        {subtask.texto}
                      </span>
                    </span>
                  </label>
                  {subtask.convertidaEnId ? (
                    <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs">
                      Convertida en
                      <TaskReference
                        id={subtask.convertidaEnId}
                        title={taskById.get(subtask.convertidaEnId)?.titulo ?? 'tarea'}
                        onOpenTask={onOpenTask}
                        className="max-w-40"
                      />
                    </span>
                  ) : canWork ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Convertir en tarea: ${subtask.texto}`}
                      className="text-muted-foreground h-6 shrink-0 px-2 text-xs opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-sm:ml-4 max-sm:h-8 max-sm:opacity-100 pointer-coarse:opacity-100"
                      onClick={() => setConvertingSubtask(subtask)}
                    >
                      Convertir en tarea
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            {isOpen ? (
              <form className="flex items-center gap-2" onSubmit={submitSubtask}>
                <Input
                  name="subtask"
                  aria-label="Nueva subtarea"
                  required
                  maxLength={300}
                  disabled={!canWork || addSubtask.isPending}
                  placeholder="Añadir subtarea…"
                  className="h-9"
                />
                <Button
                  type="submit"
                  variant="outline"
                  className="gap-1.5"
                  disabled={!canWork || addSubtask.isPending}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Añadir
                </Button>
              </form>
            ) : null}
          </DetailSection>
          <DetailSection
            icon={MessageSquare}
            title="Conversación"
            empty={(messages.data ?? []).length ? undefined : 'Todavía no hay mensajes.'}
          >
            {(messages.data ?? []).length ? (
              <div className="space-y-4">
                {(messages.data ?? []).map((message) => {
                  const author = memberNames.get(message.author_id ?? '') ?? 'Sistema'
                  const isReminder = message.body.startsWith(REMINDER_PREFIX)
                  return (
                    <article key={message.id} className="flex gap-3 text-sm">
                      <span
                        aria-hidden="true"
                        className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                      >
                        {initialsOf(author) || '·'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className="text-foreground font-medium">{author}</span>
                          <span className="text-muted-foreground">{date(message.created_at)}</span>
                        </p>
                        {isReminder ? (
                          <p className="mt-1 flex items-start gap-1.5">
                            <Badge
                              variant="outline"
                              className="h-5 shrink-0 gap-1 px-1.5 text-[10px]"
                            >
                              <BellRing className="h-3 w-3" aria-hidden="true" />
                              Recordatorio
                            </Badge>
                            <span>{message.body.slice(REMINDER_PREFIX.length)}</span>
                          </p>
                        ) : (
                          <p className="mt-1 whitespace-pre-wrap">{message.body}</p>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : null}
            <form
              className="focus-within:ring-ring/40 rounded-lg border focus-within:ring-2"
              onSubmit={submitMessage}
            >
              <Textarea
                name="message"
                aria-label="Mensaje"
                required
                disabled={!canWork}
                placeholder="Escribe una actualización…"
                className="min-h-16 resize-none border-0 shadow-none focus-visible:ring-0"
              />
              <div className="flex justify-end px-2 pb-2">
                <Button
                  type="submit"
                  size="sm"
                  className="gap-1.5"
                  disabled={!canWork || addMessage.isPending}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Enviar mensaje
                </Button>
              </div>
            </form>
          </DetailSection>
          <TaskCommunications firmId={firmId} task={task} canWork={canWork} />
          <DetailSection
            icon={Paperclip}
            title="Documentos vinculados"
            empty={documents.data?.length ? undefined : 'No hay documentos vinculados.'}
          >
            {documents.data?.length ? (
              <div className="-mx-2">
                {documents.data.map((document) => (
                  <div
                    key={document.id}
                    className="group hover:bg-muted/60 flex items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors"
                  >
                    <FileText
                      className="text-muted-foreground h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <Link to="/documentos" className="min-w-0 flex-1 truncate hover:underline">
                      {document.original_name}
                    </Link>
                    <span className="text-muted-foreground text-xs">v{document.version}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </DetailSection>
        </div>
        <aside className="space-y-6 lg:border-l lg:pl-6">
          <div className="space-y-1" key={task.version}>
            <PropertyRow icon={UserRound} label="Asignada a" htmlFor="task-quick-assignee">
              <select
                id="task-quick-assignee"
                className={inlineFieldClass}
                value={task.asignadoId ?? ''}
                disabled={!canManage || !isOpen || edit.isPending}
                onChange={(event) =>
                  void saveFields(
                    { asignadoId: event.target.value || null },
                    'Responsable actualizado.',
                  )
                }
              >
                <option value="">Sin asignar</option>
                {(members.data ?? []).map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.nombre}
                  </option>
                ))}
              </select>
            </PropertyRow>
            <PropertyRow
              icon={CalendarClock}
              label={
                task.reunion['specialType'] === 'meeting' &&
                task.reunion['status'] === 'preparation'
                  ? 'Preparar antes del'
                  : 'Vencimiento'
              }
              htmlFor="task-quick-due"
            >
              <Input
                id="task-quick-due"
                type="datetime-local"
                className={`${inlineFieldClass} ${overdue ? 'text-destructive font-medium' : ''}`}
                defaultValue={toDateTimeLocal(task.venceEn)}
                disabled={!canManage || !isOpen || edit.isPending}
                onBlur={(event) => {
                  if (!event.target.value && task.venceEn)
                    event.target.value = toDateTimeLocal(task.venceEn)
                  saveDateField('venceEn', event.target.value, 'Vencimiento actualizado.')
                }}
              />
            </PropertyRow>
            <PropertyRow icon={BellRing} label="Recordatorio" htmlFor="task-quick-reminder">
              <Input
                id="task-quick-reminder"
                type="datetime-local"
                className={inlineFieldClass}
                defaultValue={toDateTimeLocal(task.recordarEn)}
                disabled={!canManage || !isOpen || edit.isPending}
                onBlur={(event) =>
                  saveDateField('recordarEn', event.target.value, 'Recordatorio actualizado.')
                }
              />
            </PropertyRow>
            <PropertyRow icon={Flag} label="Prioridad" htmlFor="task-quick-priority">
              <select
                id="task-quick-priority"
                className={inlineFieldClass}
                value={task.prioridad}
                disabled={!canManage || !isOpen || edit.isPending}
                onChange={(event) =>
                  void saveFields(
                    { prioridad: event.target.value as TareaPersistida['prioridad'] },
                    'Prioridad actualizada.',
                  )
                }
              >
                <option value="Alta">Alta</option>
                <option value="Media">Media</option>
                <option value="Baja">Baja</option>
              </select>
            </PropertyRow>
            <PropertyRow icon={Tag} label="Etiquetas">
              <div className="flex min-h-8 flex-wrap items-center gap-1 px-2">
                {task.etiquetas.length ? (
                  task.etiquetas.map((label) => (
                    <Badge key={label.id} variant="outline" className="h-5 px-1.5 text-[11px]">
                      {label.nombre}
                    </Badge>
                  ))
                ) : (
                  <span className="text-muted-foreground text-sm">Sin etiquetas</span>
                )}
              </div>
            </PropertyRow>
            {!canManage ? (
              <p className="text-muted-foreground flex items-start gap-1.5 pt-2 text-xs">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                Solo quien encargó o un administrador puede cambiar responsable, plazo y prioridad.
              </p>
            ) : null}
          </div>
          <dl className="space-y-2.5 border-t pt-5 text-sm">
            {[
              {
                icon: UserPen,
                label: 'Encargada por:',
                value: memberNames.get(task.creadaPorId ?? '') ?? 'Sistema',
              },
              {
                icon: Eye,
                label: 'Acuse de recibo:',
                value: task.abiertaEn
                  ? `Abierta el ${date(task.abiertaEn)}`
                  : 'Todavía no abierta por el responsable',
              },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-start gap-2">
                <Icon
                  className="text-muted-foreground mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <dt className="text-muted-foreground text-xs">{label}</dt>
                  <dd className="wrap-break-word">{value}</dd>
                </div>
              </div>
            ))}
          </dl>
          {chain.length > 1 ? (
            <DetailSection
              icon={ListOrdered}
              title="Cadena de tareas"
              aside={
                canManage && task.estado !== 'Cancelada' ? (
                  <Hint label="Añadir siguiente tarea">
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label="Añadir siguiente tarea"
                      className="text-muted-foreground size-7 p-0"
                      onClick={() => setNextTaskOpen(true)}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Hint>
                ) : null
              }
            >
              <ol className="space-y-1 text-sm">
                {chain.map((id, index) => {
                  const phase = taskById.get(id)
                  const title = phase?.titulo ?? 'Tarea no disponible'
                  const state =
                    phase?.bloqueada && !['Completada', 'Cancelada'].includes(phase.estado)
                      ? 'Bloqueada'
                      : (phase?.estado ?? '—')
                  const assignee = phase?.asignadoId ? memberNames.get(phase.asignadoId) : null
                  return (
                    <li
                      key={id}
                      className={`-mx-2 flex items-center gap-2 rounded-md px-2 py-1 ${
                        id === task.id
                          ? 'bg-muted text-foreground font-medium'
                          : 'text-muted-foreground'
                      }`}
                    >
                      <span className="w-5 shrink-0 text-xs tabular-nums">{index + 1}.</span>
                      {id === task.id || !phase ? (
                        <span className="min-w-0 flex-1 truncate">{title}</span>
                      ) : onOpenTask ? (
                        <button
                          type="button"
                          className="min-w-0 flex-1 truncate text-left hover:underline"
                          onClick={() => onOpenTask(id)}
                        >
                          {title}
                        </button>
                      ) : (
                        <Link
                          to="/tareas/$taskId"
                          params={{ taskId: id }}
                          className="min-w-0 flex-1 truncate hover:underline"
                        >
                          {title}
                        </Link>
                      )}
                      {assignee ? (
                        <span className="max-w-24 shrink-0 truncate text-xs">{assignee}</span>
                      ) : null}
                      <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px]">
                        {state}
                      </Badge>
                    </li>
                  )
                })}
              </ol>
            </DetailSection>
          ) : null}
          <DetailSection
            icon={GitBranch}
            title="Dependencias"
            empty={predecessors.length || successors.length ? undefined : 'Sin dependencias.'}
          >
            <div className="space-y-1 text-sm">
              {predecessors.map((dependency) => (
                <div
                  key={dependency.id}
                  className="hover:bg-muted/60 -mx-2 flex items-center gap-2 rounded-md px-2 py-1 transition-colors"
                >
                  <Lock className="text-muted-foreground h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {onOpenTask ? (
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left hover:underline"
                      onClick={() => onOpenTask(dependency.predecessor_task_id)}
                    >
                      {taskById.get(dependency.predecessor_task_id)?.titulo ??
                        'Antecedente no disponible'}
                    </button>
                  ) : (
                    <Link
                      to="/tareas/$taskId"
                      params={{ taskId: dependency.predecessor_task_id }}
                      className="min-w-0 flex-1 truncate hover:underline"
                    >
                      {taskById.get(dependency.predecessor_task_id)?.titulo ??
                        'Antecedente no disponible'}
                    </Link>
                  )}
                  <Hint label="Quitar dependencia">
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label="Quitar dependencia"
                      className="text-muted-foreground hover:text-destructive size-7 p-0"
                      disabled={!canManage || removeDependency.isPending}
                      onClick={() =>
                        void run(
                          () => removeDependency.mutateAsync(dependency.id),
                          'Dependencia eliminada.',
                        )
                      }
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Hint>
                </div>
              ))}
              {successors.map((dependency) => (
                <p key={dependency.id} className="text-muted-foreground flex items-center gap-2">
                  <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    Desbloquea:{' '}
                    <span className="text-foreground">
                      {taskById.get(dependency.successor_task_id)?.titulo ?? 'Tarea no disponible'}
                    </span>
                  </span>
                </p>
              ))}
            </div>
            <form className="flex items-center gap-2" onSubmit={submitDependency}>
              <Label htmlFor="task-predecessor" className="sr-only">
                Añadir antecedente
              </Label>
              <select
                id="task-predecessor"
                name="predecessor"
                aria-label="Tarea antecedente"
                defaultValue=""
                disabled={!canManage}
                className={`${selectClass} min-w-0 flex-1`}
              >
                <option value="">Añadir antecedente…</option>
                {(tasks.data ?? [])
                  .filter(
                    (candidate) =>
                      candidate.id !== task.id &&
                      candidate.estado !== 'Completada' &&
                      candidate.estado !== 'Cancelada' &&
                      (candidate.expedienteId === task.expedienteId ||
                        candidate.oportunidadId === task.oportunidadId),
                  )
                  .map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.titulo}
                    </option>
                  ))}
              </select>
              <Hint label="Añadir dependencia">
                <Button
                  type="submit"
                  variant="outline"
                  aria-label="Añadir dependencia"
                  className="size-9 shrink-0 p-0"
                  disabled={!canManage || addDependency.isPending}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Hint>
            </form>
          </DetailSection>
        </aside>
      </div>
      {convertingSubtask ? (
        <TaskCreateDialog
          open
          onOpenChange={(next) => {
            if (!next) setConvertingSubtask(null)
          }}
          firmId={firmId}
          expedienteId={task.expedienteId}
          oportunidadId={task.oportunidadId}
          lineaId={task.lineaId}
          title="Convertir subtarea en tarea"
          description={`La subtarea quedará vinculada a la nueva tarea y ésta, a «${task.titulo}».`}
          defaultTitle={convertingSubtask.texto}
          defaultDescription={`Procede de una subtarea de «${task.titulo}».`}
          defaultAssigneeId={task.asignadoId}
          members={members.data ?? []}
          pending={create.isPending || convertSubtask.isPending}
          successMessage="Subtarea convertida en tarea."
          onCreate={async (input) => {
            const created = await create.mutateAsync(input)
            await convertSubtask.mutateAsync({
              task,
              subtaskId: convertingSubtask.id,
              convertedTaskId: created.id,
            })
          }}
        />
      ) : null}
      <NextTaskDialog
        open={nextTaskOpen}
        onOpenChange={setNextTaskOpen}
        pending={addNextTask.isPending}
        members={members.data ?? []}
        defaultAssigneeId={task.asignadoId}
        onSubmit={(input) => {
          void run(async () => {
            await addNextTask.mutateAsync({ task, ...input })
            setNextTaskOpen(false)
          }, 'Siguiente fase encadenada.')
        }}
      />
      <TaskHoldDialog
        open={holdOpen}
        onOpenChange={setHoldOpen}
        pending={hold.isPending}
        taskTitle={task.titulo}
        responsableNombre={memberNames.get(task.asignadoId ?? '')}
        onSubmit={(motivo, revisarEn, detalle) => {
          void run(async () => {
            await hold.mutateAsync({ task, motivo, revisarEn, detalle })
            setHoldOpen(false)
          }, 'Tarea puesta en espera.')
        }}
      />
      <TaskCompleteDialog
        open={completeOpen}
        onOpenChange={setCompleteOpen}
        task={task}
        memberNames={memberNames}
        currentUserId={session.user?.id}
        pending={complete.isPending}
        onSubmit={(input) => {
          void run(async () => {
            await complete.mutateAsync(input)
            setCompleteOpen(false)
          }, 'Tarea completada.')
        }}
      />
      <TaskReasonDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        pending={reject.isPending}
        title="Rechazar tarea"
        label="Motivo del rechazo"
        onSubmit={(motivo) => {
          void run(async () => {
            await reject.mutateAsync({ task, motivo })
            setRejectOpen(false)
          }, 'Rechazo registrado.')
        }}
      />
      <RemindAssigneeDialog
        open={remindOpen}
        onOpenChange={setRemindOpen}
        pending={addMessage.isPending}
        assigneeName={memberNames.get(task.asignadoId ?? '') ?? 'el responsable'}
        onSubmit={(message) => {
          void run(async () => {
            await addMessage.mutateAsync(`${REMINDER_PREFIX}${message}`)
            setRemindOpen(false)
          }, 'Recordatorio enviado al responsable.')
        }}
      />
      <TaskReminderDialog
        open={reminderOpen}
        onOpenChange={setReminderOpen}
        pending={edit.isPending}
        current={task.recordarEn}
        onSubmit={(recordarEn) => {
          void saveFields(
            { recordarEn },
            recordarEn ? 'Recordatorio creado.' : 'Recordatorio eliminado.',
          ).then((saved) => {
            if (saved) setReminderOpen(false)
          })
        }}
      />
      <TaskReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        pending={cancel.isPending}
        title="Cancelar tarea"
        label="Motivo de la cancelación"
        onSubmit={(motivo) => {
          void run(async () => {
            await cancel.mutateAsync({ task, motivo })
            setCancelOpen(false)
          }, 'Tarea cancelada.')
        }}
      />
    </Root>
  )
}

function WaitingSummary({
  task,
  firmId,
  memberNames,
}: {
  task: TareaPersistida
  firmId: string | undefined
  memberNames: Map<string, string>
}) {
  const events = useEventosTarea(firmId, task.id)
  const { esperamosA, detalle } = leerDetalleEspera(task.detalleEspera)
  const history = historialEsperas(events.data ?? [])

  return (
    <div className="space-y-1">
      <p>
        <strong>{task.motivoEspera}</strong>
        {esperamosA ? ` · esperamos a ${esperamosA}` : ''} · seguimiento:{' '}
        {memberNames.get(task.asignadoId ?? '') ?? 'Sin responsable'} · revisión:{' '}
        {date(task.revisarEn)}
        {detalle ? ` · ${detalle}` : ''}
      </p>
      {history.length ? (
        <details className="text-xs">
          <summary className="cursor-pointer">Historial de seguimientos ({history.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {history.map((entry, index) => (
              <li key={`${entry.fecha}-${index}`}>
                {new Date(entry.fecha).toLocaleDateString('es-ES')} ·{' '}
                {entry.tipo === 'inicio'
                  ? `Puesta en espera${entry.motivo ? ` (${entry.motivo})` : ''}${entry.revisarEn ? `, revisar el ${new Date(entry.revisarEn).toLocaleDateString('es-ES')}` : ''}`
                  : 'Llegó la fecha de revisión: la tarea vuelve a pendiente'}
                {entry.actorId
                  ? ` · ${memberNames.get(entry.actorId) ?? 'Miembro del despacho'}`
                  : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function TaskReasonDialog({
  open,
  onOpenChange,
  pending,
  title,
  label,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pending: boolean
  title: string
  label: string
  onSubmit: (reason: string) => void
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit(formText(new FormData(event.currentTarget), 'reason'))
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <Label>
            {label}
            <Textarea name="reason" required />
          </Label>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={pending}>
              Confirmar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TaskReference({
  id,
  title,
  onOpenTask,
  className = '',
}: {
  id: string
  title: string
  onOpenTask?: ((taskId: string) => void) | undefined
  className?: string
}) {
  const classes = `text-foreground truncate font-medium hover:underline ${className}`
  return onOpenTask ? (
    <button type="button" className={`${classes} text-left`} onClick={() => onOpenTask(id)}>
      {title}
    </button>
  ) : (
    <Link to="/tareas/$taskId" params={{ taskId: id }} className={classes}>
      {title}
    </Link>
  )
}

function NextTaskDialog({
  open,
  onOpenChange,
  pending,
  members,
  defaultAssigneeId,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pending: boolean
  members: { id: string; nombre: string }[]
  defaultAssigneeId: string | null
  onSubmit: (input: Omit<SiguienteTareaInput, 'task'>) => void
}) {
  const [dueMode, setDueMode] = useState<'dias' | 'fija' | 'sin'>('dias')
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const time = formText(data, 'next-time') || '18:00'
    const day = formText(data, 'next-date')
    onSubmit({
      titulo: formText(data, 'next-title'),
      descripcion: formText(data, 'next-description'),
      prioridad: formText(data, 'next-priority') as TareaPersistida['prioridad'],
      asignadoId: formText(data, 'next-assignee') || null,
      venceEn: dueMode === 'fija' && day ? new Date(`${day}T${time}:00`).toISOString() : null,
      diasTrasAnterior: dueMode === 'dias' ? Number(formText(data, 'next-days')) || 7 : null,
      horaLimite: dueMode === 'dias' ? time : null,
    })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Añadir siguiente tarea</DialogTitle>
          <DialogDescription>
            La nueva fase queda bloqueada y se activa automáticamente al completarse la anterior. El
            plazo puede fijarse por fecha o contarse desde el cierre de la fase previa.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="next-task-title">Título</Label>
            <Input id="next-task-title" name="next-title" required autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="next-task-assignee">Asignada a</Label>
            <select
              id="next-task-assignee"
              name="next-assignee"
              defaultValue={defaultAssigneeId ?? ''}
              className={selectClass}
            >
              <option value="">Sin asignar</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="next-task-priority">Prioridad</Label>
            <select
              id="next-task-priority"
              name="next-priority"
              defaultValue="Media"
              className={selectClass}
            >
              <option value="Alta">Alta</option>
              <option value="Media">Media</option>
              <option value="Baja">Baja</option>
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="next-task-due-mode">Cálculo del plazo</Label>
            <select
              id="next-task-due-mode"
              value={dueMode}
              onChange={(event) => setDueMode(event.target.value as typeof dueMode)}
              className={selectClass}
            >
              <option value="dias">Días desde el cierre de la anterior</option>
              <option value="fija">Fecha fija</option>
              <option value="sin">Sin plazo definido</option>
            </select>
          </div>
          {dueMode === 'dias' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="next-task-days">Días</Label>
              <Input
                id="next-task-days"
                name="next-days"
                type="number"
                min={1}
                max={365}
                defaultValue={7}
              />
            </div>
          ) : null}
          {dueMode === 'fija' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="next-task-date">Vencimiento</Label>
              <Input id="next-task-date" name="next-date" type="date" required />
            </div>
          ) : null}
          {dueMode !== 'sin' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="next-task-time">Hora límite</Label>
              <Input id="next-task-time" name="next-time" type="time" defaultValue="18:00" />
            </div>
          ) : null}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="next-task-description">Mensaje inicial</Label>
            <Textarea id="next-task-description" name="next-description" rows={3} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              <ListOrdered className="h-4 w-4" aria-hidden="true" /> Encadenar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RemindAssigneeDialog({
  open,
  onOpenChange,
  pending,
  assigneeName,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pending: boolean
  assigneeName: string
  onSubmit: (message: string) => void
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const message = formText(new FormData(event.currentTarget), 'remind-message').trim()
    onSubmit(message || '¿Puedes confirmar el estado de esta tarea?')
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Recordar al responsable</DialogTitle>
          <DialogDescription>
            Se avisa a {assigneeName}: el mensaje se añade a la conversación y queda en el
            histórico. El estado de la tarea no cambia.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="task-remind-message">Mensaje</Label>
            <Textarea
              id="task-remind-message"
              name="remind-message"
              rows={3}
              placeholder="¿Puedes confirmar el estado de esta tarea?"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              <Megaphone className="h-4 w-4" aria-hidden="true" /> Recordar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const defaultReminderAt = () => {
  const date = new Date()
  date.setDate(date.getDate() + 2)
  date.setHours(9, 0, 0, 0)
  return date.toISOString()
}

function TaskReminderDialog({
  open,
  onOpenChange,
  pending,
  current,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pending: boolean
  current: string | null
  onSubmit: (reminderAt: string | null) => void
}) {
  const initial = toDateTimeLocal(current ?? defaultReminderAt())
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const day = formText(data, 'reminder-date')
    const time = formText(data, 'reminder-time') || '09:00'
    if (!day) return
    onSubmit(new Date(`${day}T${time}:00`).toISOString())
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{current ? 'Editar recordatorio' : 'Nuevo recordatorio'}</DialogTitle>
          <DialogDescription>
            El recordatorio no es una tarea nueva: se guarda en este encargo y avisa al responsable
            en la fecha indicada.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="task-reminder-date">Fecha</Label>
            <Input
              id="task-reminder-date"
              name="reminder-date"
              type="date"
              required
              defaultValue={initial.slice(0, 10)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="task-reminder-time">Hora</Label>
            <Input
              id="task-reminder-time"
              name="reminder-time"
              type="time"
              defaultValue={initial.slice(11, 16)}
            />
          </div>
          <DialogFooter className="sm:col-span-2">
            {current ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => onSubmit(null)}
              >
                Quitar recordatorio
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              <BellPlus className="h-4 w-4" aria-hidden="true" /> Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function SpecialMeetingWorkspace({
  firmId,
  task,
  caseLabel,
  leadContactId,
  members,
  participants,
  actorId,
  canManage,
  canWork,
  pending,
  callbackPending,
  onCallback,
  onResume,
  onSave,
}: {
  firmId: string | undefined
  task: TareaPersistida
  caseLabel: string | undefined
  leadContactId: string | undefined
  members: Array<{ id: string; nombre: string }>
  participants: Array<{ id: string; contactoId: string | null; nombre: string }>
  actorId: string
  canManage: boolean
  canWork: boolean
  pending: boolean
  callbackPending: boolean
  onCallback: ((reviewAt: string, detail: string) => Promise<boolean>) | undefined
  onResume: () => Promise<boolean>
  onSave: (details: DetallesReunion) => Promise<unknown>
}) {
  const details = task.reunion
  const status = detailsText(details, 'status') || 'preparation'
  const preparing = status === 'preparation'
  const leadContact = useContacto(firmId, preparing ? (leadContactId ?? '') : '').data
  const contactPhone = leadContact?.telefono.trim() || leadContact?.telefono2?.trim()
  const dialNumber = contactPhone?.replace(/[\s().-]/g, '')
  const canSchedule = canManage || (canWork && preparing)
  const waiting = task.estado === 'En espera'
  const canConfirm =
    canSchedule && !task.bloqueada && !['Completada', 'Cancelada'].includes(task.estado) && !waiting
  const [callbackOpen, setCallbackOpen] = useState(false)
  const [day, setDay] = useState(() =>
    toDateTimeLocal(detailsText(details, 'startsAt')).slice(0, 10),
  )
  const [time, setTime] = useState(() =>
    toDateTimeLocal(detailsText(details, 'startsAt')).slice(11, 16),
  )
  const startTime = day && time ? `${day}T${time}` : ''
  const [duration, setDuration] = useState(() => {
    const estimate = details['durationMinutes']
    if (typeof estimate === 'number' && estimate > 0) return String(estimate)
    const savedMinutes = Math.round(
      (Date.parse(detailsText(details, 'endsAt')) - Date.parse(detailsText(details, 'startsAt'))) /
        60_000,
    )
    return savedMinutes > 0 ? String(savedMinutes) : '60'
  })
  const advancedRef = useRef<HTMLDetailsElement>(null)
  const startsAtMs = Date.parse(startTime)
  const minutes = Number(duration)
  const endMs = Number.isSafeInteger(minutes) && minutes > 0 ? startsAtMs + minutes * 60_000 : NaN
  const calculatedEnd = new Date(endMs)
  const hostNames = meetingHosts(details)
    .map((id) => members.find((member) => member.id === id)?.nombre)
    .filter(Boolean)
  const [newPreparationItem, setNewPreparationItem] = useState('')
  const [preparationCategory, setPreparationCategory] = useState('Gestión previa')
  const statusLabels: Record<string, string> = {
    preparation: 'Preparación',
    scheduled: 'Agendada',
    in_progress: 'En reunión',
    finished: 'Finalizada',
    cancelled: 'Cancelada',
    not_held: 'No celebrada',
  }
  const formRef = useRef<HTMLFormElement>(null)
  const pickMeetingDay = (day: Date) => {
    const form = formRef.current
    const startInput = form?.elements.namedItem('specialStartsAt')
    const endInput = form?.elements.namedItem('specialEndsAt')
    const durationInput = form?.elements.namedItem('specialDuration')
    if (!(startInput instanceof HTMLInputElement)) return
    const pad = (value: number) => String(value).padStart(2, '0')
    const dayText = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
    if (preparing) {
      setDay(dayText)
      if (!time) form?.querySelector<HTMLInputElement>('input[type="time"]')?.focus()
      return
    }
    if (!(endInput instanceof HTMLInputElement)) return
    const selectedTime = startInput.value.slice(11, 16) || '10:00'
    const minutes =
      durationInput instanceof HTMLInputElement ? Number(durationInput.value) || 60 : 60
    const start = new Date(`${dayText}T${selectedTime}`)
    const end = new Date(start.getTime() + minutes * 60_000)
    startInput.value = `${dayText}T${selectedTime}`
    endInput.value = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}T${pad(end.getHours())}:${pad(end.getMinutes())}`
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSchedule || pending) return
    const form = event.currentTarget
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter)
    const meetingAction = formText(data, 'meetingAction')
    const isRescheduling = meetingAction === 'reschedule'
    const rescheduleReason = formText(data, 'meetingRescheduleReason').trim()
    if (isRescheduling && !rescheduleReason) {
      toast.error('Indica el motivo para reprogramar la reunión.')
      return
    }
    const nextStatus = isRescheduling ? 'preparation' : formText(data, 'meetingStatus') || status
    const statusReason = formText(data, 'meetingStatusReason').trim()
    if (['cancelled', 'not_held'].includes(nextStatus) && nextStatus !== status && !statusReason) {
      toast.error('Indica el motivo para cancelar o marcar la reunión como no celebrada.')
      return
    }
    const startInput = Date.parse(formText(data, 'specialStartsAt'))
    const endInput = preparing
      ? calculatedEnd.getTime()
      : Date.parse(formText(data, 'specialEndsAt'))
    const startsAt =
      !isRescheduling && Number.isFinite(startInput) ? new Date(startInput).toISOString() : ''
    const endsAt =
      !isRescheduling && Number.isFinite(endInput) ? new Date(endInput).toISOString() : ''
    if (preparing && nextStatus === 'scheduled' && !canConfirm) return
    if (
      nextStatus === 'scheduled' &&
      (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt))
    ) {
      toast.error(
        preparing
          ? 'Indica la hora de inicio y una duración válida.'
          : 'El fin debe ser posterior al inicio.',
      )
      return
    }
    const now = new Date().toISOString()
    const oldNotes = Array.isArray(details['internalNotes'])
      ? details['internalNotes'].filter((item): item is string => typeof item === 'string')
      : []
    const preparationItems = meetingPreparationItems(details)
    const checkedPreparationIds = new Set(
      data.getAll('preparationDone').filter((value): value is string => typeof value === 'string'),
    )
    const submittedPreparationItems =
      status === 'preparation'
        ? preparationItems.map((item) => ({ ...item, done: checkedPreparationIds.has(item.id) }))
        : preparationItems
    const newItemText = formText(data, 'preparationNewItem').trim()
    if (meetingAction === 'add_preparation_item' && !newItemText) {
      toast.error('Escribe el punto que quieres añadir a la preparación.')
      return
    }
    const removePreparationItemId = meetingAction.startsWith('remove_preparation_item:')
      ? meetingAction.slice('remove_preparation_item:'.length)
      : ''
    const createdByName = members.find((member) => member.id === actorId)?.nombre ?? ''
    const nextPreparationItems =
      meetingAction === 'add_preparation_item'
        ? [
            ...submittedPreparationItems,
            {
              id:
                typeof crypto !== 'undefined' && 'randomUUID' in crypto
                  ? crypto.randomUUID()
                  : `preparation-${Date.now()}`,
              text: newItemText,
              done: false,
              category: formText(data, 'preparationCategory'),
              createdById: actorId,
              ...(createdByName ? { createdByName } : {}),
              createdAt: now,
            },
          ]
        : removePreparationItemId
          ? submittedPreparationItems.filter((item) => item.id !== removePreparationItemId)
          : submittedPreparationItems
    const rescheduleHistory = meetingRescheduleHistory(details)
    const result: DetallesReunion = {
      ...(details as unknown as DetallesReunion),
      startsAt,
      endsAt,
      mode: formText(data, 'specialMode') as DetallesReunion['mode'],
      location: formText(data, 'specialPreferredLocation'),
      meetingUrl: formText(data, 'specialUrl'),
      preparation: canManage
        ? formText(data, 'specialPreparation')
        : detailsText(details, 'preparation'),
      internalInstructions: canManage
        ? formText(data, 'specialInstructions')
        : detailsText(details, 'internalInstructions'),
      meetingType: canManage ? formText(data, 'specialType') : detailsText(details, 'meetingType'),
      subject: canManage ? formText(data, 'specialSubject') : detailsText(details, 'subject'),
      status: nextStatus as NonNullable<DetallesReunion['status']>,
      statusReason: ['cancelled', 'not_held'].includes(nextStatus)
        ? statusReason || detailsText(details, 'statusReason')
        : '',
      attendeeContactIds: canManage
        ? data
            .getAll('specialContacts')
            .filter((value): value is string => typeof value === 'string')
        : detailsIds(details, 'attendeeContactIds'),
      attendeeUserIds: data
        .getAll('specialUsers')
        .filter((value): value is string => typeof value === 'string'),
      attendeeNames: canManage
        ? formText(data, 'specialOtherAttendees')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : Array.isArray(details['attendeeNames'])
          ? details['attendeeNames'].filter((item): item is string => typeof item === 'string')
          : [],
      durationMinutes: Number(formText(data, 'specialDuration')) || 60,
      preferredDate: canManage
        ? formText(data, 'specialPreferredDate')
        : detailsText(details, 'preferredDate'),
      preferredTimeSlot: canManage
        ? formText(data, 'specialTimeSlot')
        : detailsText(details, 'preferredTimeSlot'),
      preferredLocation: canManage
        ? formText(data, 'specialPreferredLocation')
        : detailsText(details, 'preferredLocation'),
      preparationItems: nextPreparationItems,
      ...(isRescheduling
        ? {
            rescheduleHistory: [
              ...rescheduleHistory,
              {
                requestedAt: now,
                reason: rescheduleReason,
                previousStartsAt: detailsText(details, 'startsAt'),
                previousEndsAt: detailsText(details, 'endsAt'),
              },
            ],
          }
        : {}),
      internalNotes: [
        ...oldNotes,
        ...(isRescheduling ? [`Reprogramación: ${rescheduleReason}`] : []),
      ],
    }
    if (status === 'preparation' && nextStatus === 'scheduled') {
      if (!meetingHosts(result as unknown as Record<string, unknown>).length) {
        if (advancedRef.current) advancedRef.current.open = true
        toast.error('Selecciona al menos a una persona del despacho que vaya a celebrar la cita.')
        return
      }
      result.durationMinutes = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000)
    }
    void onSave(result)
  }
  const contactIds = detailsIds(details, 'attendeeContactIds')
  const userIds = detailsIds(details, 'attendeeUserIds')
  const notes = Array.isArray(details['internalNotes'])
    ? details['internalNotes'].filter((item): item is string => typeof item === 'string')
    : []
  const preparationItems = meetingPreparationItems(details)
  const rescheduleHistory = meetingRescheduleHistory(details)
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">{preparing ? 'Concertar cita' : 'Reunión'}</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {preparing
                ? 'Acuerda la hora con el cliente y confirma la cita.'
                : 'Consulta la cita y gestiona los cambios.'}
            </p>
          </div>
          <Badge variant="secondary">{statusLabels[status] ?? statusLabels['preparation']}</Badge>
        </div>
        <form ref={formRef} className="space-y-4" onSubmit={submit}>
          {preparing ? (
            <section aria-label="Confirmación de la cita" className="space-y-3">
              {contactPhone && dialNumber && /^\+?\d+$/.test(dialNumber) ? (
                <p className="text-sm">
                  <a
                    className="text-primary underline underline-offset-2"
                    href={`tel:${dialNumber}`}
                  >
                    Llamar a {leadContact?.nombre || 'contacto'}
                  </a>
                  <span className="text-muted-foreground"> · {contactPhone}</span>
                </p>
              ) : null}
              {hostNames.length ? (
                <p className="text-muted-foreground text-sm">
                  Asistentes de la solicitud: {hostNames.join(', ')}
                </p>
              ) : null}
              {waiting ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-muted-foreground text-sm">
                    {task.revisarEn
                      ? `Volver a llamar el ${new Date(task.revisarEn).toLocaleDateString('es-ES')}.`
                      : 'Seguimiento en espera.'}
                  </p>
                  {onCallback ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={callbackPending || pending}
                      onClick={() => void onResume()}
                    >
                      Reanudar seguimiento
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div className="grid gap-3 min-[370px]:grid-cols-2 xl:grid-cols-4">
                <Label className="grid gap-1.5">
                  Día
                  <Input
                    className="h-10"
                    type="date"
                    value={day}
                    onChange={(event) => setDay(event.target.value)}
                    disabled={!canSchedule}
                  />
                </Label>
                <Label className="grid gap-1.5">
                  Hora
                  <Input
                    className="h-10"
                    type="time"
                    value={time}
                    onChange={(event) => setTime(event.target.value)}
                    disabled={!canSchedule}
                  />
                </Label>
                <input type="hidden" name="specialStartsAt" value={startTime} />
                <Label className="grid gap-1.5">
                  Duración (minutos)
                  <Input
                    className="h-10"
                    name="specialDuration"
                    type="number"
                    min="1"
                    step="1"
                    value={duration}
                    onChange={(event) => setDuration(event.target.value)}
                    disabled={!canSchedule}
                  />
                </Label>
                <Label className="grid gap-1.5">
                  Modalidad
                  <select
                    name="specialMode"
                    defaultValue={detailsText(details, 'mode') || 'office_bilbao'}
                    disabled={!canSchedule}
                    className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
                  >
                    <option value="office_bilbao">Despacho Bilbao</option>
                    <option value="office_recalde">Despacho Rekalde</option>
                    <option value="phone">Teléfono</option>
                    <option value="outside_office">Fuera del despacho / videollamada</option>
                  </select>
                </Label>
              </div>
              {Number.isFinite(calculatedEnd.getTime()) ? (
                <p className="text-muted-foreground text-sm">
                  Fin previsto: {date(calculatedEnd.toISOString())}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  name="meetingStatus"
                  value="scheduled"
                  disabled={!canConfirm || pending || callbackPending}
                >
                  Confirmar cita con el cliente
                </Button>
                {onCallback ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending || callbackPending}
                    aria-expanded={callbackOpen}
                    onClick={() => setCallbackOpen((open) => !open)}
                  >
                    Volver a llamar
                  </Button>
                ) : null}
              </div>
              <details className="rounded-md border px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium">
                  Consultar agenda de LEX
                </summary>
                <div className="mt-3">
                  <MeetingCalendarPanel
                    firmId={firmId}
                    taskId={task.id}
                    disabled={!canSchedule}
                    initialDate={Number.isFinite(startsAtMs) ? new Date(startsAtMs) : null}
                    onPickDay={pickMeetingDay}
                  />
                </div>
              </details>
            </section>
          ) : null}
          <details
            ref={advancedRef}
            open={!preparing || !hostNames.length || undefined}
            className="rounded-md border px-3 py-2"
          >
            <summary className="cursor-pointer text-sm font-medium">
              {preparing && !hostNames.length
                ? 'Elegir asistentes del despacho y ver detalles'
                : 'Asistentes y detalles de la cita'}
            </summary>
            <div className="grid gap-3 sm:grid-cols-2">
              <Label>
                Tipo de reunión
                <Input
                  name="specialType"
                  defaultValue={detailsText(details, 'meetingType')}
                  disabled={!canManage}
                />
              </Label>
              <Label>
                Objeto de la reunión
                <Input
                  name="specialSubject"
                  defaultValue={detailsText(details, 'subject')}
                  disabled={!canManage}
                />
              </Label>
              <div className="space-y-1.5 sm:col-span-2">
                <p className="text-sm font-medium">Con quién</p>
                <MeetingAttendeesPicker
                  key={task.version}
                  firmId={firmId}
                  caseParticipants={participants}
                  members={members}
                  contactsName="specialContacts"
                  usersName="specialUsers"
                  defaultContactIds={contactIds}
                  defaultUserIds={userIds}
                  disabled={!canSchedule}
                  contactsReadOnly={!canManage}
                />
              </div>
              <Label>
                Otros asistentes
                <Input
                  name="specialOtherAttendees"
                  defaultValue={
                    Array.isArray(details['attendeeNames'])
                      ? details['attendeeNames'].join(', ')
                      : ''
                  }
                  disabled={!canManage}
                />
              </Label>
              {!preparing ? (
                <Label>
                  Duración estimada (minutos)
                  <Input
                    name="specialDuration"
                    type="number"
                    min="1"
                    defaultValue={
                      typeof details['durationMinutes'] === 'number'
                        ? String(details['durationMinutes'])
                        : '60'
                    }
                    disabled={!canSchedule}
                  />
                </Label>
              ) : null}
              <Label>
                Preferencia de fecha
                <Input
                  name="specialPreferredDate"
                  type="date"
                  defaultValue={detailsText(details, 'preferredDate')}
                  disabled={!canManage}
                />
              </Label>
              <Label>
                Franja preferida
                <select
                  name="specialTimeSlot"
                  defaultValue={detailsText(details, 'preferredTimeSlot') || 'Indiferente'}
                  disabled={!canManage}
                  className="border-input bg-background h-10 w-full rounded-md border px-3"
                >
                  <option>Indiferente</option>
                  <option>Mañana</option>
                  <option>Tarde</option>
                </select>
              </Label>
              {!preparing ? (
                <Label>
                  Modalidad
                  <select
                    name="specialMode"
                    defaultValue={detailsText(details, 'mode') || 'office_bilbao'}
                    disabled={!canSchedule}
                    className="border-input bg-background h-10 w-full rounded-md border px-3"
                  >
                    <option value="office_bilbao">Despacho Bilbao</option>
                    <option value="office_recalde">Despacho Rekalde</option>
                    <option value="phone">Teléfono</option>
                    <option value="outside_office">Fuera del despacho / videollamada</option>
                  </select>
                </Label>
              ) : null}
              <Label>
                Lugar / dirección
                <Input
                  name="specialPreferredLocation"
                  defaultValue={
                    detailsText(details, 'preferredLocation') || detailsText(details, 'location')
                  }
                  disabled={!canSchedule}
                />
              </Label>
              <Label>
                Indicaciones internas
                <Textarea
                  name="specialInstructions"
                  defaultValue={detailsText(details, 'internalInstructions')}
                  disabled={!canManage}
                />
              </Label>
              <Label>
                Preparación previa
                <Textarea
                  name="specialPreparation"
                  defaultValue={detailsText(details, 'preparation')}
                  disabled={!canManage}
                />
              </Label>
              <Label>
                Enlace de reunión
                <Input
                  name="specialUrl"
                  type="url"
                  defaultValue={detailsText(details, 'meetingUrl')}
                  disabled={!canSchedule}
                />
              </Label>
            </div>
            {status === 'preparation' ? (
              <section className="space-y-3 border-t pt-4">
                <div>
                  <h3 className="font-medium">Preparación · lista de trabajo</h3>
                  <p className="text-muted-foreground mt-1 text-sm">
                    Añade gestiones previas y marca las que ya estén hechas.
                  </p>
                </div>
                {preparationItems.length ? (
                  <ul className="space-y-2">
                    {preparationItems.map((item) => (
                      <li key={item.id}>
                        <div className="flex items-start gap-2 rounded-md border p-2 text-sm">
                          <label className="flex min-w-0 flex-1 items-start gap-2">
                            <input
                              type="checkbox"
                              name="preparationDone"
                              value={item.id}
                              defaultChecked={item.done}
                              disabled={!canSchedule || pending}
                              aria-label={`Preparación completada: ${item.text}`}
                              className="mt-1"
                            />
                            <span className={item.done ? 'text-muted-foreground line-through' : ''}>
                              {item.text}
                              <span className="text-muted-foreground block text-xs">
                                {[
                                  item.category,
                                  item.createdByName,
                                  item.createdAt ? date(item.createdAt) : undefined,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </span>
                          </label>
                          <Button
                            type="submit"
                            variant="ghost"
                            size="sm"
                            name="meetingAction"
                            value={`remove_preparation_item:${item.id}`}
                            aria-label={`Quitar punto: ${item.text}`}
                            disabled={!canSchedule || pending}
                          >
                            Quitar
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground text-sm">Sin puntos de preparación.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Label>
                    Clase del punto
                    <select
                      name="preparationCategory"
                      value={preparationCategory}
                      onChange={(event) => setPreparationCategory(event.target.value)}
                      disabled={!canSchedule || pending}
                      className="border-input bg-background h-10 rounded-md border px-3 text-sm"
                    >
                      <option>Documentación a solicitar</option>
                      <option>Documentación a revisar</option>
                      <option>Confirmar asistencia</option>
                      <option>Gestión previa</option>
                    </select>
                  </Label>
                  <Input
                    name="preparationNewItem"
                    aria-label="Punto de preparación"
                    value={newPreparationItem}
                    onChange={(event) => setNewPreparationItem(event.target.value)}
                    disabled={!canSchedule || pending}
                    placeholder="Qué hay que preparar…"
                  />
                  <Button
                    type="submit"
                    name="meetingAction"
                    value="add_preparation_item"
                    disabled={!canSchedule || pending}
                  >
                    Añadir punto de preparación
                  </Button>
                </div>
              </section>
            ) : null}
            {preparing ? (
              <Button
                className="mt-3"
                type="submit"
                variant="outline"
                name="meetingStatus"
                value={status}
                disabled={!canSchedule || pending || callbackPending}
              >
                Guardar preparación
              </Button>
            ) : null}
          </details>
          {status === 'scheduled' ? (
            <section className="space-y-3 border-t pt-4">
              <h3 className="font-medium">Calendario</h3>
              <MeetingCalendarPanel
                firmId={firmId}
                taskId={task.id}
                disabled={!canSchedule}
                initialDate={
                  detailsText(details, 'startsAt')
                    ? new Date(detailsText(details, 'startsAt'))
                    : null
                }
                onPickDay={pickMeetingDay}
              />
            </section>
          ) : null}
          {!preparing ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Label>
                Inicio
                <Input
                  name="specialStartsAt"
                  type="datetime-local"
                  defaultValue={toDateTimeLocal(detailsText(details, 'startsAt'))}
                  disabled={!canSchedule}
                />
              </Label>
              <Label>
                Fin
                <Input
                  name="specialEndsAt"
                  type="datetime-local"
                  defaultValue={toDateTimeLocal(detailsText(details, 'endsAt'))}
                  disabled={!canSchedule}
                />
              </Label>
            </div>
          ) : null}
          {status === 'scheduled' ? (
            <Label>
              Motivo de reprogramación
              <Textarea
                name="meetingRescheduleReason"
                disabled={!canManage}
                placeholder="Indica por qué hay que cambiar la fecha…"
              />
            </Label>
          ) : null}
          {!preparing ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                name="meetingStatus"
                value={status}
                disabled={!canSchedule || pending || callbackPending}
              >
                Guardar cambios
              </Button>
              {status === 'scheduled' ? (
                <>
                  <AppointmentLink task={task} />
                  <Button
                    type="submit"
                    variant="outline"
                    name="meetingAction"
                    value="reschedule"
                    disabled={!canManage || pending}
                  >
                    Reprogramar reunión
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
          {['preparation', 'scheduled'].includes(status) ? (
            <details className="rounded-md border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium">
                Cancelar o cerrar sin cita
              </summary>
              <div className="mt-3 space-y-3">
                <Label>
                  Motivo de cancelación o no celebración
                  <Textarea
                    name="meetingStatusReason"
                    disabled={!canSchedule}
                    placeholder="Indica qué ha ocurrido…"
                  />
                </Label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant="outline"
                    name="meetingStatus"
                    value="not_held"
                    disabled={!canSchedule || pending || callbackPending}
                  >
                    No celebrada
                  </Button>
                  <Button
                    type="submit"
                    variant="outline"
                    name="meetingStatus"
                    value="cancelled"
                    disabled={!canSchedule || pending || callbackPending}
                  >
                    Cancelar reunión
                  </Button>
                </div>
              </div>
            </details>
          ) : null}
        </form>
        {preparing && callbackOpen && onCallback ? (
          <form
            className="space-y-3 rounded-md border p-3"
            aria-label="Programar otra llamada"
            onSubmit={(event) => {
              event.preventDefault()
              if (callbackPending || pending) return
              const data = new FormData(event.currentTarget)
              const reviewDay = formText(data, 'callbackAt')
              const when = Date.parse(`${reviewDay}T09:00:00`)
              if (!Number.isFinite(when) || when <= Date.now()) {
                toast.error('Elige un día de revisión futuro.')
                return
              }
              void onCallback(new Date(when).toISOString(), formText(data, 'callbackNote')).then(
                (saved) => {
                  if (saved) setCallbackOpen(false)
                },
              )
            }}
          >
            <Label>
              Día para volver a llamar
              <Input name="callbackAt" type="date" required disabled={callbackPending} />
            </Label>
            <Label>
              Nota de la llamada (opcional)
              <Input name="callbackNote" maxLength={500} disabled={callbackPending} />
            </Label>
            <p className="text-muted-foreground text-sm">
              Esta tarea seguirá asignada a{' '}
              {members.find((member) => member.id === task.asignadoId)?.nombre ??
                'su responsable actual'}
              .
            </p>
            <Button type="submit" disabled={callbackPending || pending}>
              Guardar próxima llamada
            </Button>
          </form>
        ) : null}
        <MeetingInternalNotes
          firmId={firmId}
          task={task}
          caseLabel={caseLabel}
          contactIds={contactIds}
          canWork={canWork}
        />
        {notes.length ? (
          <div className="space-y-2 border-t pt-4">
            <h3 className="font-medium">Notas anteriores del historial</h3>
            {notes.map((note, index) => (
              <p
                key={`${index}-${note}`}
                className="bg-muted rounded-md p-3 text-sm whitespace-pre-wrap"
              >
                {note}
              </p>
            ))}
          </div>
        ) : null}
        {rescheduleHistory.length ? (
          <div className="space-y-2 border-t pt-4">
            <h3 className="font-medium">Historial de reprogramaciones</h3>
            {rescheduleHistory.map((entry, index) => (
              <p
                key={`${entry.requestedAt}-${index}`}
                className="bg-muted rounded-md p-3 text-sm whitespace-pre-wrap"
              >
                {date(entry.previousStartsAt)} → {date(entry.previousEndsAt)} ·{' '}
                {date(entry.requestedAt)} · {entry.reason}
              </p>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function MeetingDetailsCard({
  task,
  participants,
  members,
  canManage,
  pending,
  onSubmit,
}: {
  task: TareaPersistida
  participants: Array<{ id: string; contactoId: string | null; nombre: string }>
  members: Array<{ id: string; nombre: string }>
  canManage: boolean
  pending: boolean
  onSubmit: (details: DetallesReunion) => Promise<unknown>
}) {
  const details = task.reunion
  const storedContactIds = detailsIds(details, 'attendeeContactIds')
  const contactIds = storedContactIds.length
    ? storedContactIds
    : participants.flatMap((participant) =>
        participant.contactoId ? [participant.contactoId] : [],
      )
  const userIds = detailsIds(details, 'attendeeUserIds')
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const startsAt = formText(data, 'startsAt')
    const endsAt = formText(data, 'endsAt')
    if (!startsAt || !endsAt) return
    void onSubmit({
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      mode: formText(data, 'mode') as DetallesReunion['mode'],
      location: formText(data, 'location'),
      meetingUrl: formText(data, 'meetingUrl'),
      preparation: formText(data, 'preparation'),
      attendeeContactIds: data
        .getAll('attendeeContactIds')
        .filter((value): value is string => typeof value === 'string'),
      attendeeUserIds: data
        .getAll('attendeeUserIds')
        .filter((value): value is string => typeof value === 'string'),
    })
  }
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div>
          <h2 className="font-semibold">Datos de la reunión</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Los contactos del expediente se proponen como asistentes.
          </p>
        </div>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={submit}>
          <Label>
            Inicio
            <Input
              name="startsAt"
              type="datetime-local"
              required
              disabled={!canManage}
              defaultValue={toDateTimeLocal(detailsText(details, 'startsAt') || task.venceEn || '')}
            />
          </Label>
          <Label>
            Fin
            <Input
              name="endsAt"
              type="datetime-local"
              required
              disabled={!canManage}
              defaultValue={toDateTimeLocal(detailsText(details, 'endsAt'))}
            />
          </Label>
          <Label>
            Modalidad
            <select
              name="mode"
              disabled={!canManage}
              defaultValue={detailsText(details, 'mode') || 'office_bilbao'}
              className="border-input bg-background h-10 w-full rounded-md border px-3"
            >
              <option value="office_bilbao">Despacho Bilbao</option>
              <option value="office_recalde">Despacho Recalde</option>
              <option value="phone">Teléfono</option>
              <option value="outside_office">Fuera del despacho</option>
            </select>
          </Label>
          <Label>
            Lugar
            <Input
              name="location"
              disabled={!canManage}
              defaultValue={detailsText(details, 'location')}
            />
          </Label>
          <Label>
            Enlace de reunión
            <Input
              name="meetingUrl"
              type="url"
              disabled={!canManage}
              defaultValue={detailsText(details, 'meetingUrl')}
            />
          </Label>
          <Label>
            Preparación
            <Textarea
              name="preparation"
              disabled={!canManage}
              defaultValue={detailsText(details, 'preparation')}
            />
          </Label>
          <Label>
            Contactos asistentes
            <select
              name="attendeeContactIds"
              multiple
              disabled={!canManage}
              defaultValue={contactIds}
              className="border-input bg-background min-h-24 w-full rounded-md border px-3"
            >
              {participants
                .filter((participant) => participant.contactoId)
                .map((participant) => (
                  <option key={participant.id} value={participant.contactoId ?? ''}>
                    {participant.nombre}
                  </option>
                ))}
            </select>
          </Label>
          <Label>
            Equipo asistente
            <select
              name="attendeeUserIds"
              multiple
              disabled={!canManage}
              defaultValue={userIds}
              className="border-input bg-background min-h-24 w-full rounded-md border px-3"
            >
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.nombre}
                </option>
              ))}
            </select>
          </Label>
          <div className="md:col-span-2">
            <Button type="submit" disabled={!canManage || pending}>
              Guardar reunión
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
