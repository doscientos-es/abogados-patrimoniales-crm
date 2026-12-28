import {
  Select,
  SelectContent,
  SelectItem,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@doscientos/ui'
import { Pencil } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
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
import {
  ESTADO_ASISTENTE_LABEL,
  estadoAsistente,
  googleCalendarDraft,
  meetingHosts,
} from '@/features/crm/application/first-meeting-cycle'
import {
  useActualizarReunionEspecial,
  type DetallesReunion,
  type TareaPersistida,
} from '@/features/tareas'
import type { MemberRole } from '@/shared/infrastructure/supabase'

export const FIRST_MEETING_MODES = [
  { value: 'office_bilbao', label: 'Despacho Bilbao' },
  { value: 'office_recalde', label: 'Despacho Rekalde' },
  { value: 'phone', label: 'Telefónica' },
  { value: 'outside_office', label: 'Videollamada / otro lugar' },
] as const
const DURATIONS = [15, 30, 45, 60, 90]

const pad = (value: number) => String(value).padStart(2, '0')

function localParts(iso: unknown) {
  const timestamp = typeof iso === 'string' ? Date.parse(iso) : Number.NaN
  if (Number.isNaN(timestamp)) return { date: '', time: '' }
  const date = new Date(timestamp)
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

function durationOf(reunion: Record<string, unknown>) {
  if (typeof reunion['durationMinutes'] === 'number') return reunion['durationMinutes']
  const start = Date.parse(String(reunion['startsAt'] ?? ''))
  const end = Date.parse(String(reunion['endsAt'] ?? ''))
  return Number.isNaN(start) || Number.isNaN(end) ? 30 : Math.round((end - start) / 60_000)
}

/** Compact summary of the first meeting with a short edit/reschedule dialog. */
export function FirstMeetingData({
  firmId,
  task,
  members,
  canEdit,
}: {
  firmId: string
  task: TareaPersistida
  members: Array<{ id: string; nombre: string; rol?: MemberRole }>
  canEdit: boolean
}) {
  const reunion = task.reunion
  const [open, setOpen] = useState(false)
  const { date, time } = localParts(reunion['startsAt'])
  const mode = FIRST_MEETING_MODES.find((item) => item.value === reunion['mode'])?.label ?? '—'
  const lawyer =
    typeof reunion['abogadoPrimeraCita'] === 'string' && reunion['abogadoPrimeraCita']
      ? reunion['abogadoPrimeraCita']
      : members
          .filter((member) => meetingHosts(reunion).includes(member.id))
          .map((member) => member.nombre)
          .join(', ') || '—'
  const estado = estadoAsistente(reunion)
  const editable = canEdit && estado === 'programada'
  const googleDraft = googleCalendarDraft(reunion)
  const items: Array<[string, string]> = [
    ['Fecha', date ? new Date(`${date}T00:00`).toLocaleDateString('es-ES') : '—'],
    ['Hora', time || '—'],
    ['Duración', `${durationOf(reunion)} min`],
    ['Abogado', lawyer],
    ['Modalidad', mode],
    ...(typeof reunion['actualDurationMinutes'] === 'number'
      ? ([['Duración real', `${reunion['actualDurationMinutes']} min`]] as Array<[string, string]>)
      : []),
  ]

  return (
    <section aria-label="Datos de la cita" className="rounded-lg border px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-bold tracking-wide uppercase">Datos de la cita</h2>
          <Badge variant="secondary">{ESTADO_ASISTENTE_LABEL[estado]}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {googleDraft ? (
            <a
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              href={googleDraft}
              target="_blank"
              rel="noopener noreferrer"
            >
              Añadir a Google Calendar
            </a>
          ) : null}
          {editable ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
              <Pencil className="size-3.5" aria-hidden="true" /> Editar / reprogramar cita
            </Button>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {items.map(([label, value]) => (
          <span key={label}>
            <span className="text-muted-foreground">{label}: </span>
            <span className="font-medium">{value}</span>
          </span>
        ))}
      </div>
      {open ? (
        <EditDialog firmId={firmId} task={task} members={members} onClose={() => setOpen(false)} />
      ) : null}
    </section>
  )
}

const NO_VALUE = 'none'

/** Desplegable de la aplicación que envía su valor con el formulario, como un select nativo. */
function FormSelect({
  id,
  name,
  label,
  defaultValue,
  options,
}: {
  id: string
  name: string
  label: string
  defaultValue: string
  options: Array<{ value: string; label: string }>
}) {
  const [value, setValue] = useState(defaultValue)
  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <input type="hidden" name={name} value={value} />
      <Select
        aria-label={label}
        value={value || NO_VALUE}
        onChange={(next) => {
          if (typeof next === 'string') setValue(next === NO_VALUE ? '' : next)
        }}
      >
        <SelectTrigger id={id} className="h-10! w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectList>
            {options.map((option) => (
              <SelectItem key={option.value} id={option.value || NO_VALUE}>
                {option.label}
              </SelectItem>
            ))}
          </SelectList>
        </SelectContent>
      </Select>
    </>
  )
}

function EditDialog({
  firmId,
  task,
  members,
  onClose,
}: {
  firmId: string
  task: TareaPersistida
  members: Array<{ id: string; nombre: string; rol?: MemberRole }>
  onClose: () => void
}) {
  const reunion = task.reunion
  const update = useActualizarReunionEspecial(firmId)
  const initial = localParts(reunion['startsAt'])
  const savedLawyer =
    typeof reunion['abogadoPrimeraCita'] === 'string' ? reunion['abogadoPrimeraCita'] : ''
  const savedLawyerId =
    typeof reunion['abogadoPrimeraCitaId'] === 'string' ? reunion['abogadoPrimeraCitaId'] : ''
  // Solo se ofrecen abogados; quien ya figura en la cita se conserva aunque no lo sea.
  const lawyers = members.filter((member) => member.rol === 'lawyer')
  const initialLawyerId = lawyers.some((member) => member.id === savedLawyerId)
    ? savedLawyerId
    : savedLawyer || savedLawyerId
      ? '__legacy__'
      : (lawyers.find((member) => member.id === task.asignadoId)?.id ?? '')
  const legacyLawyerName =
    savedLawyer || members.find((member) => member.id === savedLawyerId)?.nombre || 'Abogado'

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? '')
    const start = new Date(`${get('date')}T${get('time')}`)
    if (!get('date') || !get('time') || Number.isNaN(start.getTime())) {
      toast.error('Indica una fecha y una hora válidas.')
      return
    }
    const minutes = Number(get('duration')) || 30
    const status = reunion['status']
    const selectedLawyer = lawyers.find((member) => member.id === get('lawyer'))
    try {
      await update.mutateAsync({
        task,
        details: {
          ...(reunion as unknown as DetallesReunion),
          specialType: 'meeting',
          status: !status || status === 'preparation' ? 'scheduled' : (status as never),
          startsAt: start.toISOString(),
          endsAt: new Date(start.getTime() + minutes * 60_000).toISOString(),
          durationMinutes: minutes,
          abogadoPrimeraCita:
            selectedLawyer?.nombre ?? (get('lawyer') === '__legacy__' ? savedLawyer : ''),
          abogadoPrimeraCitaId:
            selectedLawyer?.id ?? (get('lawyer') === '__legacy__' ? savedLawyerId : ''),
          mode: get('mode') as DetallesReunion['mode'],
          ...(reunion['primeraCita']
            ? {
                primeraCita: {
                  ...(reunion['primeraCita'] as DetallesReunion['primeraCita']),
                  duracion: `${minutes} minutos`,
                } as NonNullable<DetallesReunion['primeraCita']>,
              }
            : {}),
        },
      })
      toast.success('Cita actualizada.')
      onClose()
    } catch (error) {
      toast.error(
        error && typeof error === 'object' && 'message' in error
          ? String((error as { message: unknown }).message)
          : 'No se pudo actualizar la cita.',
      )
    }
  }

  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar / reprogramar cita</DialogTitle>
          <DialogDescription>Actualiza los datos básicos de la cita.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)}>
          <div className="grid grid-cols-1 gap-4 pb-6 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fm-date">Fecha</Label>
              <Input
                id="fm-date"
                className="h-10!"
                name="date"
                type="date"
                defaultValue={initial.date}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fm-time">Hora</Label>
              <Input
                id="fm-time"
                className="h-10!"
                name="time"
                type="time"
                step={60}
                defaultValue={initial.time}
                required
              />
            </div>
            <div className="space-y-1.5">
              <FormSelect
                id="fm-duration"
                name="duration"
                label="Duración"
                defaultValue={String(durationOf(reunion))}
                options={[...new Set([...DURATIONS, durationOf(reunion)])]
                  .sort((a, b) => a - b)
                  .map((minutes) => ({ value: String(minutes), label: `${minutes} minutos` }))}
              />
            </div>
            <div className="space-y-1.5">
              <FormSelect
                id="fm-lawyer"
                name="lawyer"
                label="Abogado"
                defaultValue={initialLawyerId}
                options={[
                  { value: '', label: 'Sin indicar' },
                  ...(initialLawyerId === '__legacy__'
                    ? [
                        {
                          value: '__legacy__',
                          label: `${legacyLawyerName} (${savedLawyerId ? 'no figura como abogado' : 'sin vincular'})`,
                        },
                      ]
                    : []),
                  ...lawyers.map((member) => ({ value: member.id, label: member.nombre })),
                ]}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <FormSelect
                id="fm-mode"
                name="mode"
                label="Modalidad"
                defaultValue={
                  FIRST_MEETING_MODES.some((item) => item.value === reunion['mode'])
                    ? String(reunion['mode'])
                    : 'office_bilbao'
                }
                options={[...FIRST_MEETING_MODES]}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={update.isPending}>
              Guardar cita
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
