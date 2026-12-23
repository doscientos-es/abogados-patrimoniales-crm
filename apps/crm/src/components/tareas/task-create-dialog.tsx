import { useQuery } from '@tanstack/react-query'
import { CalendarClock, ChevronDown, ListOrdered, MessageSquare, Plus } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { MeetingAttendeesPicker } from '@/components/tareas/meeting-attendees-picker'
import { Button } from '@/components/ui/button'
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
import { useAuthSession } from '@/features/auth'
import { useParticipantesPersistentes } from '@/features/expedientes/infrastructure/supabase-expedientes'
import type {
  CrearTareaInput,
  DetallesReunion,
  TareaPersistida,
} from '@/features/tareas/application/task-types'
import { findPotentialTaskDuplicates } from '@/features/tareas/application/task-visibility'
import { cn } from '@/lib/utils'
import { getSupabaseBrowserClient, type MemberRole } from '@/shared/infrastructure/supabase'

export type TaskLabelOption = { id: string; nombre: string; color: string }
type SpecialTask = 'none' | 'meeting' | 'communication'
type TaskContextOption = {
  id: string
  referencia: string
  titulo: string
  asignadoId?: string | null
}

export type MeetingPreset = {
  meetingType: string
  subject: string
  contactIds: string[]
  contactLabel?: string
}

export type TaskOnboardingOption = {
  id: string
  referencia: string
  asunto: string
  oportunidadId: string | null
  expedienteId: string | null
  responsableId?: string | null
}

export type TaskCreateDialogProps = {
  firmId?: string | undefined
  expedienteId?: string | null
  lineaId?: string | null
  oportunidadId?: string | null
  cases?: TaskContextOption[]
  leads?: TaskContextOption[]
  onboardings?: TaskOnboardingOption[]
  /** Open tasks to warn about possible duplicates (advisory only). */
  tasks?: TareaPersistida[]
  title?: string
  contextLabel?: string
  defaultAssigneeId?: string | null
  members: Array<{ id: string; nombre: string; rol?: MemberRole }>
  labels?: TaskLabelOption[]
  titleTemplates?: string[]
  titleAriaLabel?: string
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  description?: string | undefined
  defaultKind?: CrearTareaInput['tipo']
  defaultDueDate?: string | undefined
  defaultDueTime?: string | undefined
  defaultTitle?: string | undefined
  defaultDescription?: string | undefined
  pending: boolean
  successMessage?: string
  allowNextActionOnCreate?: boolean
  onPersonalCapture?: (input: { title: string; notes: string; dueOn: string }) => Promise<unknown>
  onCreate: (input: CrearTareaInput) => Promise<unknown>
  meetingPreset?: MeetingPreset | undefined
}

export function specialMeetingCreationIssue(details: DetallesReunion): string | null {
  if (!details.subject?.trim()) return 'Indica el objeto de la reunión.'
  if (
    !details.attendeeContactIds.length &&
    !details.attendeeUserIds.length &&
    !details.attendeeNames?.some((name) => name.trim())
  ) {
    return 'Añade al menos una persona asistente.'
  }
  return null
}

export function taskLabelClass(color: string) {
  const classes: Record<string, string> = {
    gray: 'border-border text-muted-foreground',
    blue: 'border-blue-500/30 text-blue-700 dark:text-blue-300',
    amber: 'border-amber-500/30 text-amber-700 dark:text-amber-300',
    rose: 'border-rose-500/30 text-rose-700 dark:text-rose-300',
    green: 'border-green-500/30 text-green-700 dark:text-green-300',
    purple: 'border-purple-500/30 text-purple-700 dark:text-purple-300',
    teal: 'border-teal-500/30 text-teal-700 dark:text-teal-300',
  }
  return classes[color] ?? classes['gray']
}

export function TaskCreateDialog({
  firmId,
  expedienteId,
  lineaId,
  oportunidadId,
  cases,
  leads,
  onboardings,
  tasks,
  title = 'Nueva tarea',
  contextLabel,
  defaultAssigneeId,
  members,
  labels = [],
  titleTemplates = [],
  titleAriaLabel,
  trigger,
  open: openProp,
  onOpenChange,
  description,
  defaultKind = 'Tarea',
  defaultDueDate,
  defaultDueTime,
  defaultTitle = '',
  defaultDescription,
  pending,
  successMessage,
  allowNextActionOnCreate = false,
  onCreate,
  onPersonalCapture,
  meetingPreset,
}: TaskCreateDialogProps) {
  const session = useAuthSession()
  const currentUserId = session.user?.id
  const [internalOpen, setInternalOpen] = useState(false)
  const controlled = openProp !== undefined
  const open = controlled ? openProp : internalOpen
  const setOpen = (next: boolean) => {
    if (!controlled) setInternalOpen(next)
    onOpenChange?.(next)
  }
  const [kind, setKind] = useState<CrearTareaInput['tipo']>(defaultKind)
  const [special, setSpecial] = useState<SpecialTask>(meetingPreset ? 'meeting' : 'none')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [linkedRecord, setLinkedRecord] = useState(expedienteId ?? '')
  const [labelIds, setLabelIds] = useState<string[]>([])
  const [titleValue, setTitleValue] = useState(defaultTitle)
  const firstMeeting = meetingPreset?.meetingType === 'Primera cita'
  const firstMeetingLawyers = members.filter((member) => member.rol === 'lawyer')
  const selectContext = !expedienteId && !oportunidadId && Boolean(cases || leads || onboardings)
  const selectedOnboarding = linkedRecord.startsWith('onboarding:')
    ? onboardings?.find((item) => `onboarding:${item.id}` === linkedRecord)
    : undefined
  const selectedLead = linkedRecord.startsWith('lead:')
    ? leads?.find((item) => `lead:${item.id}` === linkedRecord)
    : selectedOnboarding?.oportunidadId
      ? leads?.find((item) => item.id === selectedOnboarding.oportunidadId)
      : undefined
  const onboardingCaseId = selectedOnboarding?.expedienteId ?? null
  const caseId =
    expedienteId ??
    onboardingCaseId ??
    (selectedLead || linkedRecord.startsWith('onboarding:') ? '' : linkedRecord)
  const linkedLeadId =
    oportunidadId ?? selectedLead?.id ?? selectedOnboarding?.oportunidadId ?? null
  const personal = Boolean(selectContext && !linkedRecord && onPersonalCapture)
  const canChooseNextAction =
    allowNextActionOnCreate &&
    !firstMeeting &&
    kind === 'Tarea' &&
    special === 'none' &&
    Boolean(caseId || linkedLeadId)
  // A lead (directly, or through an onboarding without a case yet) cannot
  // hold a Plazo; an onboarding that already opened a case can.
  const resolvesToLead = (value: string) =>
    value.startsWith('lead:') ||
    (value.startsWith('onboarding:') &&
      !onboardings?.find((item) => `onboarding:${item.id}` === value)?.expedienteId)
  const allowsDeadline =
    Boolean(expedienteId || onboardingCaseId) || (selectContext && !selectedLead)
  const showAdvanced = advancedOpen || special === 'communication'
  const assigneeDefault =
    selectedLead?.asignadoId ??
    selectedOnboarding?.responsableId ??
    cases?.find((item) => item.id === caseId)?.asignadoId ??
    defaultAssigneeId ??
    currentUserId ??
    ''
  // Advisory only: same title + kind in the same record (or the same person,
  // for a personal task). The assignee is the dialog default; changing it in
  // the form does not recompute the warning.
  const duplicates =
    tasks && !personal && titleValue.trim().length >= 3
      ? findPotentialTaskDuplicates(
          {
            id: '',
            expedienteId: caseId || null,
            oportunidadId: linkedLeadId,
            lineaId: lineaId ?? null,
            tipo: kind,
            titulo: titleValue,
            estado: 'Pendiente',
            asignadoId: assigneeDefault || null,
          },
          tasks,
        )
      : []
  const defaultDate = defaultDueDate ?? localDateInputValue(new Date())
  const memberOptions = [
    ['', 'Selecciona responsable'] as const,
    ...(currentUserId ? [[currentUserId, 'Asignarme a mí mismo'] as const] : []),
    ...members
      .filter((member) => member.id !== currentUserId)
      .map((member) => [member.id, member.nombre] as const),
  ]

  const reset = () => {
    setKind(defaultKind)
    setSpecial(meetingPreset ? 'meeting' : 'none')
    setAdvancedOpen(false)
    setLinkedRecord(expedienteId ?? '')
    setLabelIds([])
    setTitleValue(defaultTitle)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (personal && onPersonalCapture) {
      const title = text(data, 'title').trim()
      const dueOn = text(data, 'dueDate')
      if (!title || !dueOn) {
        toast.error(!title ? 'Indica qué tienes que hacer.' : 'Indica la fecha de la captura.')
        return
      }
      try {
        await onPersonalCapture({ title, dueOn, notes: text(data, 'description') })
        toast.success('Captura guardada en tu Inbox.')
        form.reset()
        reset()
        setOpen(false)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se pudo guardar la captura.')
      }
      return
    }
    const details = firstMeeting
      ? firstMeetingDetails(data, firstMeetingLawyers)
      : special === 'meeting'
        ? meetingDetails(data)
        : special === 'communication'
          ? communicationDetails(data)
          : undefined
    const titulo =
      firstMeeting || special === 'meeting'
        ? `Reunión: ${details?.subject?.trim() ?? ''}`.trim()
        : text(data, 'title').trim()
    if (!titulo || titulo === 'Reunión:') {
      toast.error(
        firstMeeting || special === 'meeting'
          ? 'Indica el objeto de la reunión.'
          : 'Indica al menos un título.',
      )
      return
    }
    const issue = firstMeeting
      ? firstMeetingCreationIssue(data, firstMeetingLawyers)
      : details?.specialType === 'meeting'
        ? specialMeetingCreationIssue(details)
        : null
    if (issue) {
      toast.error(issue)
      return
    }
    const meetingRequest = details?.specialType === 'meeting'
    const dueDate = firstMeeting ? '' : text(data, 'dueDate')
    const dueAt = dueDate ? iso(`${dueDate}T${text(data, 'dueTime') || '23:59'}`) : null
    const assigneeId = firstMeeting ? text(data, 'firstMeetingLawyer') : text(data, 'assignee')
    if (!assigneeId || (!firstMeeting && !dueAt)) {
      toast.error(!assigneeId ? 'Selecciona quién hará la tarea.' : 'Indica la fecha de la tarea.')
      return
    }
    try {
      const requestNextAction = canChooseNextAction && data.get('markNextAction') === 'on'
      const saved = await onCreate({
        expedienteId: caseId || null,
        oportunidadId: linkedLeadId,
        ...(lineaId ? { lineaId } : {}),
        tipo: meetingRequest ? 'Evento' : kind,
        titulo,
        descripcion: text(data, 'description'),
        prioridad: (text(data, 'priority') || 'Media') as CrearTareaInput['prioridad'],
        venceEn: dueAt,
        recordarEn: iso(text(data, 'reminder')),
        clasePlazo:
          !meetingRequest && kind === 'Plazo'
            ? ((text(data, 'deadlineClass') || 'Judicial') as CrearTareaInput['clasePlazo'])
            : null,
        critico: data.get('critical') === 'on',
        asignadoId: assigneeId,
        etiquetaIds: labelIds,
        ...(requestNextAction ? { marcarSiguienteAccion: true } : {}),
        ...(details ? { detallesReunion: details } : {}),
      })
      if (
        requestNextAction &&
        (typeof saved !== 'object' ||
          !saved ||
          !('esSiguienteAccion' in saved) ||
          saved.esSiguienteAccion !== true)
      ) {
        toast.warning(
          'La tarea se creó, pero no se pudo confirmar la marca de siguiente acción. Compruébala desde su ficha.',
        )
      } else
        toast.success(
          successMessage ??
            (!meetingRequest && kind === 'Plazo'
              ? 'Plazo propuesto; requiere validación.'
              : 'Tarea creada.'),
        )
      form.reset()
      reset()
      setOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo crear la tarea.')
    }
  }

  const contextPicker = selectContext ? (
    <SelectField
      name="linkedRecord"
      label="Vinculada a"
      className="sm:col-span-2"
      value={linkedRecord}
      onChange={(value) => {
        setLinkedRecord(value)
        if (!value && onPersonalCapture) {
          setKind('Tarea')
          setSpecial('none')
          setLabelIds([])
        } else if (kind === 'Plazo' && resolvesToLead(value)) setKind('Tarea')
      }}
      options={[
        ['', onPersonalCapture ? 'Ninguna · captura personal' : 'Ninguna · tarea personal'],
        ...(cases ?? []).map((item) => [item.id, `${item.referencia} · ${item.titulo}`] as const),
        ...(leads ?? []).map(
          (item) => [`lead:${item.id}`, `Lead: ${item.titulo} · ${item.referencia}`] as const,
        ),
        ...(onboardings ?? [])
          .filter((item) => item.expedienteId || item.oportunidadId)
          .map(
            (item) =>
              [`onboarding:${item.id}`, `Onboarding: ${item.asunto} · ${item.referencia}`] as const,
          ),
      ]}
    />
  ) : null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) reset()
      }}
    >
      {trigger || !controlled ? (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button type="button">
              <Plus className="h-4 w-4" aria-hidden="true" /> Nueva tarea
            </Button>
          )}
        </DialogTrigger>
      ) : null}
      <DialogContent
        size={firstMeeting ? 'lg' : special === 'meeting' ? '2xl' : 'xl'}
        className={firstMeeting ? 'first-meeting-dialog' : ''}
      >
        <DialogHeader>
          <DialogTitle className={firstMeeting ? 'text-lg tracking-normal normal-case' : ''}>
            {firstMeeting && title === 'Nueva tarea' ? 'Programar primera cita' : title}
          </DialogTitle>
          <DialogDescription>
            {description ??
              (firstMeeting
                ? 'Elige quién atenderá la cita y cuándo tendrá lugar.'
                : contextLabel
                  ? `Quedará vinculada ${contextLabel.startsWith('el ') ? `al ${contextLabel.slice(3)}` : `a ${contextLabel}`}.`
                  : onPersonalCapture
                    ? 'Sin ficha vinculada, se guarda solo en tu Inbox personal.'
                    : 'Selecciona la ficha, la persona responsable y la fecha.')}
          </DialogDescription>
        </DialogHeader>
        {selectContext &&
        !onPersonalCapture &&
        !(cases?.length || leads?.length || onboardings?.length) ? (
          <p className="text-muted-foreground py-6 text-sm">
            Crea un expediente, un lead o un onboarding para vincular la tarea. Sin ficha, se crea
            como tarea personal.
          </p>
        ) : (
          <form className="space-y-4" aria-busy={pending} onSubmit={(event) => void submit(event)}>
            {firstMeeting && meetingPreset ? (
              <FirstMeetingFields
                preset={meetingPreset}
                contextLabel={contextLabel}
                members={firstMeetingLawyers}
              />
            ) : special === 'meeting' ? (
              <>
                {contextPicker}
                <MeetingFields
                  firmId={firmId}
                  caseId={caseId}
                  members={members}
                  preset={meetingPreset}
                  currentUserId={currentUserId}
                  defaultAssigneeId={assigneeDefault}
                  defaultDate={defaultDate}
                  defaultTime={defaultDueTime}
                  onBack={() => setSpecial('none')}
                />
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  {!personal ? (
                    <fieldset className="space-y-2 sm:col-span-2">
                      <legend className="text-sm font-medium">Tipo</legend>
                      <div className="flex flex-wrap gap-1">
                        {KINDS.filter((value) => allowsDeadline || value !== 'Plazo').map(
                          (value) => (
                            <Button
                              key={value}
                              type="button"
                              size="sm"
                              variant={kind === value ? 'default' : 'outline'}
                              aria-pressed={kind === value}
                              onClick={() => setKind(value)}
                            >
                              {value}
                            </Button>
                          ),
                        )}
                      </div>
                    </fieldset>
                  ) : null}
                  <Field
                    name="title"
                    label="Título *"
                    aria-label={titleAriaLabel}
                    required
                    maxLength={240}
                    placeholder="Qué hay que hacer"
                    value={titleValue}
                    onChange={setTitleValue}
                    action={
                      personal ? undefined : (
                        <PresetPicker
                          firmId={firmId}
                          presets={titleTemplates}
                          onPick={setTitleValue}
                          onSpecial={(next) => {
                            setSpecial(next)
                            setAdvancedOpen(true)
                          }}
                        />
                      )
                    }
                    className="sm:col-span-2"
                  />

                  {duplicates[0] ? (
                    <output className="text-sm text-amber-700 sm:col-span-2 dark:text-amber-300">
                      Ya hay una tarea abierta parecida: «{duplicates[0].titulo}»
                      {duplicates.length > 1 ? ` y ${duplicates.length - 1} más` : ''}. Se creará
                      igualmente.
                    </output>
                  ) : null}

                  {contextPicker}
                  {!personal ? (
                    <>
                      <SelectField
                        key={`${linkedRecord}:${assigneeDefault}`}
                        name="assignee"
                        label="Asignada a"
                        required
                        defaultValue={assigneeDefault}
                        options={memberOptions}
                      />
                      <SelectField
                        name="priority"
                        label="Prioridad"
                        defaultValue="Media"
                        options={PRIORITIES.map((value) => [value, value] as const)}
                      />
                    </>
                  ) : (
                    <p className="text-muted-foreground self-end text-sm">Asignada a ti</p>
                  )}
                  <Field
                    name="dueDate"
                    label="Fecha *"
                    type="date"
                    required
                    defaultValue={defaultDate}
                  />
                  {!personal ? (
                    <Field
                      name="dueTime"
                      label="Hora límite"
                      type="time"
                      defaultValue={defaultDueTime}
                    />
                  ) : null}
                  {!personal && kind === 'Plazo' ? (
                    <>
                      <SelectField
                        name="deadlineClass"
                        label="Clase de plazo *"
                        options={[
                          ['Judicial', 'Judicial'],
                          ['Extrajudicial', 'Extrajudicial'],
                        ]}
                      />
                      <label className="flex items-center gap-2 text-sm sm:col-span-2">
                        <input name="critical" type="checkbox" className="accent-primary h-4 w-4" />
                        Marcar como crítica
                      </label>
                    </>
                  ) : null}
                  <Field
                    name="description"
                    label="Encargo"
                    multiline
                    className="sm:col-span-2"
                    placeholder="Indicaciones para quien realiza la tarea"
                    defaultValue={defaultDescription}
                  />
                </div>
                {!personal ? (
                  <div className="border-t pt-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground -ml-2"
                      aria-expanded={showAdvanced}
                      aria-controls="task-create-advanced"
                      disabled={special === 'communication'}
                      onClick={() => setAdvancedOpen((value) => !value)}
                    >
                      <ChevronDown
                        className={cn('h-4 w-4 transition-transform', showAdvanced && 'rotate-180')}
                        aria-hidden="true"
                      />
                      Más opciones
                    </Button>
                    <div
                      id="task-create-advanced"
                      className={cn('grid gap-4 pt-3 sm:grid-cols-2', !showAdvanced && 'hidden')}
                    >
                      <Field name="reminder" label="Recordatorio" type="datetime-local" />
                      <SelectField
                        name="special"
                        label="Tarea especial"
                        value={special}
                        onChange={(value) => setSpecial(value as SpecialTask)}
                        options={[
                          ['none', 'Ninguna'],
                          ['meeting', 'Reunión'],
                          ['communication', 'Comunicación'],
                        ]}
                      />
                      <LabelPicker
                        labels={labels}
                        value={labelIds}
                        onChange={setLabelIds}
                        className="sm:col-span-2"
                      />
                      {special === 'communication' ? <CommunicationFields /> : null}
                    </div>
                  </div>
                ) : null}
              </>
            )}
            {canChooseNextAction ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="markNextAction" disabled={pending} />
                Marcar como siguiente acción
              </label>
            ) : null}
            <DialogFooter className="bg-background">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={pending || (firstMeeting && !firstMeetingLawyers.length)}
              >
                {pending
                  ? 'Creando…'
                  : firstMeeting
                    ? 'Crear primera cita'
                    : special === 'meeting'
                      ? 'Crear reunión'
                      : personal
                        ? 'Guardar en Inbox'
                        : 'Crear tarea'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

const PRIORITIES = ['Alta', 'Media', 'Baja'] as const
const KINDS: CrearTareaInput['tipo'][] = ['Tarea', 'Plazo', 'Recordatorio', 'Evento']
const selectClassName =
  'border-input bg-background h-10 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

function LabelPicker({
  labels,
  value,
  onChange,
  className,
}: {
  labels: TaskLabelOption[]
  value: string[]
  onChange: (value: string[]) => void
  className?: string
}) {
  return (
    <fieldset className={cn('space-y-1.5', className)}>
      <legend className="text-sm font-medium">Etiquetas</legend>
      {labels.length ? (
        <div className="flex flex-wrap gap-1.5">
          {labels.map((label) => {
            const selected = value.includes(label.id)
            return (
              <button
                key={label.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  onChange(selected ? value.filter((id) => id !== label.id) : [...value, label.id])
                }
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs transition-colors',
                  taskLabelClass(label.color),
                  selected ? 'bg-accent font-medium' : 'opacity-70 hover:opacity-100',
                )}
              >
                {label.nombre}
              </button>
            )
          })}
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">No hay etiquetas configuradas.</p>
      )}
    </fieldset>
  )
}

function MeetingFields({
  firmId,
  caseId,
  members,
  preset,
  currentUserId,
  defaultAssigneeId,
  defaultDate,
  defaultTime,
  onBack,
}: {
  firmId?: string | undefined
  caseId: string
  members: Array<{ id: string; nombre: string }>
  preset?: MeetingPreset | undefined
  currentUserId?: string | undefined
  defaultAssigneeId?: string | null | undefined
  defaultDate: string
  defaultTime?: string | undefined
  onBack: () => void
}) {
  const participants = useParticipantesPersistentes(firmId, caseId)
  const [datePreference, setDatePreference] = useState('Sin preferencia')
  const [meetingMode, setMeetingMode] = useState('office_bilbao')
  const heading = 'text-muted-foreground text-[11px] font-medium tracking-wide uppercase'
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">
          Tarea especial · Reunión. Nace en PREPARACIÓN: primero se organiza, después se agenda.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          Tarea normal
        </Button>
      </div>
      <section className="space-y-3">
        <h3 className={heading}>Qué reunión hay que organizar</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            name="meetingType"
            label="Tipo de reunión"
            required
            defaultValue={preset?.meetingType ?? 'Primera cita'}
            options={[
              'Primera cita',
              'Seguimiento',
              'Firma / formalización',
              'Económica',
              'Interna',
              'Externa',
            ].map((value) => [value, value] as const)}
          />
          <Field
            name="meetingSubject"
            label="Objeto de la reunión *"
            defaultValue={preset?.subject}
            required
          />
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Con quién *</Label>
            <MeetingAttendeesPicker
              firmId={firmId}
              caseParticipants={participants.data ?? []}
              members={members}
              contactsName="meetingContacts"
              usersName="meetingUsers"
              defaultContactIds={preset?.contactIds ?? []}
            />
          </div>
          <Field
            name="meetingOtherAttendees"
            label="Otros asistentes (separados por comas)"
            className="sm:col-span-2"
          />
        </div>
      </section>
      <section className="space-y-3">
        <h3 className={heading}>Quién la prepara</h3>
        <SelectField
          key={`${caseId}:${defaultAssigneeId ?? currentUserId ?? ''}`}
          name="assignee"
          label="Responsable de preparación"
          required
          defaultValue={defaultAssigneeId ?? currentUserId ?? ''}
          options={[
            ...(currentUserId ? [[currentUserId, 'Asignarme a mí mismo'] as const] : []),
            ...members
              .filter((member) => member.id !== currentUserId)
              .map((member) => [member.id, member.nombre] as const),
            ['', 'Selecciona responsable'],
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            name="dueDate"
            label="Preparar antes del *"
            type="date"
            required
            defaultValue={defaultDate}
          />
          <Field
            name="dueTime"
            label="Hora límite de preparación"
            type="time"
            defaultValue={defaultTime}
          />
        </div>
        <p className="text-muted-foreground text-[11px]">
          Quien organiza y deja la reunión preparada y agendada; no implica que vaya a asistir.
        </p>
      </section>
      <section className="space-y-3">
        <h3 className={heading}>Condiciones para organizarla</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            name="meetingDuration"
            label="Duración estimada"
            defaultValue="60"
            options={['15', '30', '45', '60', '90'].map(
              (value) => [value, `${value} minutos`] as const,
            )}
          />
          <SelectField
            name="meetingDatePreference"
            label="Preferencia de fecha"
            value={datePreference}
            onChange={setDatePreference}
            options={[
              'Sin preferencia',
              'Lo antes posible',
              'Esta semana',
              'Próxima semana',
              'Antes de una fecha',
              'Fecha concreta preferente',
            ].map((value) => [value, value] as const)}
          />
          {datePreference === 'Antes de una fecha' ||
          datePreference === 'Fecha concreta preferente' ? (
            <Field
              name="meetingPreferredDate"
              label={datePreference === 'Antes de una fecha' ? 'Fecha límite' : 'Fecha preferente'}
              type="date"
            />
          ) : null}
          <SelectField
            name="meetingTimeSlot"
            label="Franja preferida"
            options={['Indiferente', 'Mañana', 'Tarde'].map((value) => [value, value] as const)}
          />
          <SelectField
            name="meetingMode"
            label="Modalidad / lugar"
            value={meetingMode}
            onChange={setMeetingMode}
            options={[
              ['office_bilbao', 'Despacho Bilbao'],
              ['office_recalde', 'Despacho Rekalde'],
              ['phone', 'Teléfono'],
              ['outside_office', 'Fuera del despacho / videollamada'],
            ]}
          />
          {meetingMode === 'outside_office' ? (
            <Field name="meetingPreferredLocation" label="Dirección" />
          ) : null}
          <Field
            name="meetingInstructions"
            label="Indicaciones internas"
            multiline
            className="sm:col-span-2"
          />
        </div>
      </section>
      <p className="text-muted-foreground text-[11px]">
        Las notas internas se añaden desde la ficha de la reunión. Las fechas definitivas se guardan
        al agendarla.
      </p>
    </div>
  )
}

function CommunicationFields() {
  return (
    <div className="bg-muted/30 grid gap-4 rounded-md border p-4 sm:col-span-2 sm:grid-cols-2">
      <SelectField
        name="communicationChannel"
        label="Canal"
        options={['Email', 'WhatsApp', 'Llamada'].map((value) => [value, value] as const)}
      />
      <SelectField
        name="communicationDirection"
        label="Sentido"
        options={['Entrada', 'Salida'].map((value) => [value, value] as const)}
      />
      <Field name="communicationContact" label="Contacto" />
      <Field name="communicationPhone" label="Teléfono" type="tel" />
      <Field name="communicationSubject" label="Asunto original" className="sm:col-span-2" />
      <Field
        name="communicationOriginalContent"
        label="Resumen de la comunicación original"
        multiline
        className="sm:col-span-2"
      />
      <p className="text-muted-foreground text-xs sm:col-span-2">
        La tarea se cerrará al marcarla como contestada. Si aparece trabajo jurídico adicional, crea
        otra tarea.
      </p>
    </div>
  )
}

function Field({
  name,
  label,
  helper,
  multiline,
  className,
  action,
  onChange,
  ...props
}: {
  name: string
  label: string
  action?: ReactNode
  value?: string
  onChange?: (value: string) => void
  helper?: string
  multiline?: boolean
  className?: string
  type?: string
  required?: boolean
  maxLength?: number
  placeholder?: string
  list?: string | undefined
  defaultValue?: string | undefined
  'aria-label'?: string | undefined
}) {
  const id = `task-create-${name}`
  const helpId = helper ? `${id}-help` : undefined
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <Textarea
          id={id}
          name={name}
          rows={2}
          aria-describedby={helpId}
          onChange={onChange ? (event) => onChange(event.target.value) : undefined}
          {...props}
        />
      ) : (
        <div className="flex gap-1.5">
          <Input
            id={id}
            name={name}
            aria-describedby={helpId}
            onChange={onChange ? (event) => onChange(event.target.value) : undefined}
            {...props}
          />
          {action}
        </div>
      )}
      {helper ? (
        <p id={helpId} className="text-muted-foreground text-xs">
          {helper}
        </p>
      ) : null}
    </div>
  )
}

const DEFAULT_TASK_PRESETS = [
  'NOTA SIMPLE - SOLICITUD',
  'NOTA SIMPLE - REVISIÓN',
  'REVISAR DIOR Y DAR CURSO',
  'LLAMAR AL CLIENTE',
  'PREPARAR ESCRITO',
  'PRESENTAR ESCRITO',
  'SOLICITAR DOCUMENTACIÓN AL CLIENTE',
  'REVISAR RESOLUCIÓN JUDICIAL',
  'CONTROL DE PAGO',
]

/** Plantillas de título del despacho (Configuración > Catálogos). */
function useTitleTemplates(firmId: string | undefined) {
  return useQuery({
    queryKey: ['task-title-templates', firmId],
    enabled: Boolean(firmId),
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) return [] as string[]
      const { data, error } = await client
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
}

/**
 * IconButton junto al título de una tarea: tareas preestablecidas y, si el
 * contexto lo permite (`onSpecial`), tareas especiales.
 */
export function PresetPicker({
  firmId,
  presets: extraPresets = [],
  onPick,
  onSpecial,
}: {
  firmId: string | undefined
  presets?: string[]
  onPick: (title: string) => void
  onSpecial?: (special: SpecialTask) => void
}) {
  const stored = useTitleTemplates(firmId)
  const custom = [...extraPresets, ...(stored.data ?? [])]
  // Sin catálogo en Configuración se ofrecen las tareas base del prototipo.
  const presets = Array.from(new Set(custom.length ? custom : DEFAULT_TASK_PRESETS))
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const filtered = presets.filter((preset) => preset.toLowerCase().includes(needle))
  const specials = onSpecial
    ? (
        [
          ['meeting', 'Reunión', CalendarClock],
          ['communication', 'Comunicación', MessageSquare],
        ] as const
      ).filter(([, name]) => name.toLowerCase().includes(needle))
    : []
  const close = () => {
    setOpen(false)
    setQuery('')
  }
  const itemClass =
    'hover:bg-accent focus-visible:bg-accent flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none'
  return (
    <div className="relative shrink-0">
      <Button
        type="button"
        variant="outline"
        size="default"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ListOrdered className="h-4 w-4" aria-hidden="true" />
        Plantilla
      </Button>
      {open ? (
        <div
          role="menu"
          className="bg-popover text-popover-foreground absolute right-0 z-50 mt-1 w-[22rem] max-w-[80vw] rounded-md border shadow-md"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              close()
            }
          }}
        >
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar tarea…"
            aria-label="Buscar tarea preestablecida"
            className="rounded-b-none border-0 border-b shadow-none focus-visible:ring-0"
          />
          <div className="max-h-64 overflow-y-auto p-1">
            {filtered.length ? (
              <>
                <p className="text-muted-foreground px-2 py-1 text-xs font-medium">
                  Tareas preestablecidas
                </p>
                {filtered.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    role="menuitem"
                    className={itemClass}
                    onClick={() => {
                      onPick(preset)
                      close()
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </>
            ) : null}
            {specials.length ? (
              <>
                <p className="text-muted-foreground px-2 py-1 text-xs font-medium">
                  Tareas especiales
                </p>
                {specials.map(([value, name, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    role="menuitem"
                    className={itemClass}
                    onClick={() => {
                      onSpecial?.(value)
                      close()
                    }}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {name}
                  </button>
                ))}
              </>
            ) : null}
            {!filtered.length && !specials.length ? (
              <p className="text-muted-foreground px-2 py-3 text-sm">Sin coincidencias.</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SelectField({
  name,
  label,
  options,
  className,
  onChange,
  ...props
}: {
  name: string
  label: string
  options: ReadonlyArray<readonly [string, string]>
  className?: string
  required?: boolean
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
}) {
  const id = `task-create-${name}`
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        name={name}
        className={selectClassName}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        {...props}
      >
        {options.map(([value, optionLabel]) => (
          <option key={`${name}-${value}`} value={value}>
            {optionLabel}
          </option>
        ))}
      </select>
    </div>
  )
}

function meetingDetails(data: FormData): DetallesReunion {
  return {
    startsAt: '',
    endsAt: '',
    mode: text(data, 'meetingMode') as DetallesReunion['mode'],
    location: text(data, 'meetingPreferredLocation'),
    meetingUrl: '',
    preparation: text(data, 'meetingPreparation'),
    attendeeContactIds: values(data, 'meetingContacts'),
    attendeeUserIds: values(data, 'meetingUsers'),
    specialType: 'meeting',
    status: 'preparation',
    meetingType: text(data, 'meetingType'),
    subject: text(data, 'meetingSubject'),
    attendeeNames: text(data, 'meetingOtherAttendees')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    durationMinutes: Number(text(data, 'meetingDuration')) || 60,
    preferredDateType: text(data, 'meetingDatePreference'),
    preferredDate: text(data, 'meetingPreferredDate'),
    preferredTimeSlot: text(data, 'meetingTimeSlot'),
    preferredLocation: text(data, 'meetingPreferredLocation'),
    internalInstructions: text(data, 'meetingInstructions'),
  }
}

function FirstMeetingFields({
  preset,
  contextLabel,
  members,
}: {
  preset: MeetingPreset
  contextLabel?: string | undefined
  members: Array<{ id: string; nombre: string }>
}) {
  return (
    <div className="space-y-5">
      <input type="hidden" name="meetingType" value={preset.meetingType} />
      <input type="hidden" name="meetingSubject" value={preset.subject} />
      {preset.contactIds.map((id) => (
        <input key={id} type="hidden" name="meetingContacts" value={id} />
      ))}
      {contextLabel || preset.contactLabel ? (
        <div className="bg-muted/50 text-muted-foreground flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm">
          <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">
            {[contextLabel, preset.contactLabel].filter(Boolean).join(' · ')}
          </span>
        </div>
      ) : null}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Abogado de la primera cita *</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {members.map((member, index) => (
            <label
              key={member.id}
              className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-ring flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm has-[:focus-visible]:ring-2"
            >
              <input
                type="radio"
                name="firstMeetingLawyer"
                value={member.id}
                required={index === 0}
                className="accent-primary shrink-0"
              />
              <span className="break-words">{member.nombre}</span>
            </label>
          ))}
          {!members.length ? (
            <p className="text-muted-foreground text-sm sm:col-span-2">
              No hay abogados disponibles para atender la cita.
            </p>
          ) : null}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="firstMeetingDate" label="Fecha de la cita *" type="date" required />
        <div className="space-y-1.5">
          <Label htmlFor="task-create-firstMeetingTime">Hora *</Label>
          <Input
            id="task-create-firstMeetingTime"
            name="firstMeetingTime"
            type="time"
            step={60}
            required
          />
        </div>
        <SelectField
          name="meetingDuration"
          label="Duración"
          defaultValue="30"
          options={['30', '45', '60'].map((value) => [value, `${value} minutos`] as const)}
        />
        <SelectField
          name="meetingMode"
          label="Modalidad / lugar"
          defaultValue="office_bilbao"
          options={[
            ['office_bilbao', 'Despacho Bilbao'],
            ['office_recalde', 'Despacho Rekalde'],
            ['phone', 'Telefónica'],
          ]}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        Las anotaciones de la Primera cita se registran en las Notas internas de LEX, desde la ficha
        de la cita o del Lead, y quedan vinculadas a ellos.
      </p>
    </div>
  )
}

function firstMeetingCreationIssue(data: FormData, members: Array<{ id: string }>): string | null {
  if (!members.some((member) => member.id === text(data, 'firstMeetingLawyer')))
    return 'Elige el abogado de la Primera Cita.'
  if (!text(data, 'firstMeetingDate')) return 'Indica la fecha de la cita.'
  if (!text(data, 'firstMeetingTime')) return 'Indica la hora de la cita.'
  return null
}

function firstMeetingDetails(
  data: FormData,
  members: Array<{ id: string; nombre: string }>,
): DetallesReunion {
  const duration = Number(text(data, 'meetingDuration')) || 30
  const date = text(data, 'firstMeetingDate')
  const time = text(data, 'firstMeetingTime')
  const lawyer = members.find((member) => member.id === text(data, 'firstMeetingLawyer'))
  const start = date && time ? new Date(`${date}T${time}`) : null
  const valid = start && !Number.isNaN(start.getTime())
  return {
    startsAt: valid ? start.toISOString() : '',
    endsAt: valid ? new Date(start.getTime() + duration * 60_000).toISOString() : '',
    mode: (text(data, 'meetingMode') || 'office_bilbao') as DetallesReunion['mode'],
    location: '',
    meetingUrl: '',
    preparation: '',
    attendeeContactIds: values(data, 'meetingContacts'),
    attendeeUserIds: [],
    specialType: 'meeting',
    status: 'preparation',
    meetingType: text(data, 'meetingType'),
    subject: text(data, 'meetingSubject'),
    durationMinutes: duration,
    preferredDateType: 'Fecha concreta preferente',
    preferredDate: date,
    abogadoPrimeraCita: lawyer?.nombre ?? '',
    abogadoPrimeraCitaId: lawyer?.id ?? '',
  }
}

function communicationDetails(data: FormData): DetallesReunion {
  return {
    startsAt: '',
    endsAt: '',
    mode: 'office_bilbao',
    location: '',
    meetingUrl: '',
    preparation: '',
    attendeeContactIds: [],
    attendeeUserIds: [],
    specialType: 'communication',
    communicationChannel: text(data, 'communicationChannel') as NonNullable<
      DetallesReunion['communicationChannel']
    >,
    communicationDirection: text(data, 'communicationDirection') as NonNullable<
      DetallesReunion['communicationDirection']
    >,
    communicationContact: text(data, 'communicationContact'),
    communicationPhone: text(data, 'communicationPhone'),
    communicationSubject: text(data, 'communicationSubject'),
    communicationOriginalContent: text(data, 'communicationOriginalContent'),
  }
}

function text(data: FormData, name: string) {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

function values(data: FormData, name: string) {
  return data.getAll(name).filter((value): value is string => typeof value === 'string' && !!value)
}

function localDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function iso(value: string) {
  const date = new Date(value)
  return value && Number.isFinite(date.getTime()) ? date.toISOString() : null
}
