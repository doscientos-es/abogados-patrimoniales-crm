import { Gauge, HeartHandshake, TriangleAlert, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FIELD_BOX, FIELD_LABEL } from '@/components/ui/field-styles'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionCard, SummaryValue } from '@/components/ui/section-card'
import { Textarea } from '@/components/ui/textarea'
import { useActualizarPerfilContacto, type ContactoPersistido } from '@/features/contactos'
import {
  ATTENTION_CATEGORIES,
  EMPTY_CONTACT_PROFILE,
  INCIDENT_TYPES,
  SATISFACTION_LEVELS,
  type ContactIncident,
  type ContactProfile,
  type IncidentStatus,
  type SatisfactionLevel,
} from '@/features/contactos/application/contact-profile'
import { SatisfactionMeter } from '@/features/contactos/ui/satisfaction-meter'
import { cn } from '@/lib/utils'
import type { MemberRole } from '@/shared/infrastructure/supabase'

const INCIDENT_STATUSES: IncidentStatus[] = ['Abierta', 'En revisión', 'Resuelta', 'Cerrada']

export function ContactProfileTab({
  firmId,
  contact,
  userId,
  role,
}: {
  firmId: string
  contact: ContactoPersistido
  userId: string
  role: MemberRole | undefined
}) {
  const update = useActualizarPerfilContacto(firmId)
  const [profile, setProfile] = useState<ContactProfile>(contact.profile ?? EMPTY_CONTACT_PROFILE)
  const [attention, setAttention] = useState<ContactProfile['attention']>(profile.attention)
  const [attentionFeedback, setAttentionFeedback] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [attentionError, setAttentionError] = useState<string | null>(null)
  const [nextRating, setNextRating] = useState<SatisfactionLevel>(profile.satisfaction)
  const [ratingNotes, setRatingNotes] = useState('')
  const [incidentType, setIncidentType] = useState<string>(INCIDENT_TYPES[0] ?? 'Otro')
  const [incidentDescription, setIncidentDescription] = useState('')
  const canManage = role === 'owner' || role === 'admin' || role === 'lawyer'

  const persist = async (next: ContactProfile, success: string): Promise<boolean> => {
    try {
      await update.mutateAsync({ contactId: contact.id, version: contact.version, profile: next })
      setProfile(next)
      toast.success(success)
      return true
    } catch (error) {
      toast.error(profileErrorMessage(error))
      return false
    }
  }

  const saveAttention = async (value: ContactProfile['attention']) => {
    const next = { ...profile, attention: value }
    setAttention(value)
    setAttentionFeedback('saving')
    setAttentionError(null)
    try {
      await update.mutateAsync({ contactId: contact.id, version: contact.version, profile: next })
      setProfile(next)
      setAttentionFeedback('saved')
    } catch (error) {
      setAttention(profile.attention)
      setAttentionFeedback('idle')
      setAttentionError(profileErrorMessage(error))
    }
  }

  const addRating = () => {
    const record = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      level: nextRating,
      notes: ratingNotes.trim(),
      actorId: userId,
    }
    void persist(
      {
        ...profile,
        satisfaction: nextRating,
        satisfactionHistory: [record, ...profile.satisfactionHistory],
      },
      'Valoración registrada en el historial.',
    ).then((saved) => {
      if (saved) setRatingNotes('')
    })
  }

  const addIncident = () => {
    if (!incidentDescription.trim()) return
    const incident: ContactIncident = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      type: incidentType,
      description: incidentDescription.trim(),
      status: 'Abierta',
      resolution: '',
      observations: '',
    }
    void persist(
      { ...profile, incidents: [incident, ...profile.incidents] },
      'Incidencia registrada.',
    ).then((saved) => {
      if (saved) setIncidentDescription('')
    })
  }

  const setIncident = (incidentId: string, patch: Partial<ContactIncident>) => {
    void persist(
      {
        ...profile,
        incidents: profile.incidents.map((item) =>
          item.id === incidentId ? { ...item, ...patch } : item,
        ),
      },
      'Incidencia actualizada.',
    )
  }

  return (
    <section className="grid items-start gap-3 xl:grid-cols-2!" aria-label="Perfil del contacto">
      <SectionCard icon={UserPlus} title="Origen del contacto" className="h-full">
        <div className="grid gap-3 sm:grid-cols-2!">
          <SummaryValue label="Origen" value={contact.origen} />
          <SummaryValue label="Fecha de alta" value={contact.creado} />
          <SummaryValue label="Referencia" value={contact.referencia ?? '—'} />
          {contact.recommendedById ? (
            <SummaryValue label="Recomendado por" value="Contacto vinculado en Datos generales" />
          ) : null}
        </div>
      </SectionCard>

      <SectionCard icon={HeartHandshake} title="Preferencias de atención" className="h-full">
        <div className="space-y-2">
          <div className="w-full max-w-sm space-y-1.5">
            <Label htmlFor="contact-attention" className={FIELD_LABEL}>
              Categoría de atención
            </Label>
            <select
              id="contact-attention"
              value={attention}
              disabled={!canManage || update.isPending}
              onChange={(event) =>
                void saveAttention(event.target.value as ContactProfile['attention'])
              }
              className={cn(FIELD_BOX, 'w-full px-1.5! disabled:opacity-60')}
            >
              {ATTENTION_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
          {canManage ? (
            <output
              aria-live="polite"
              className={`min-h-4 text-xs ${attentionError ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {attentionError ??
                (attentionFeedback === 'saving'
                  ? 'Guardando…'
                  : attentionFeedback === 'saved'
                    ? 'Guardado'
                    : '')}
            </output>
          ) : (
            <p className="text-muted-foreground text-xs">
              Tu perfil puede consultar las preferencias, pero no modificarlas.
            </p>
          )}
        </div>
      </SectionCard>

      <SectionCard icon={Gauge} title="Nivel de satisfacción" className="xl:col-span-2!">
        <p className="text-muted-foreground -mt-2 mb-3 text-xs">
          Las valoraciones quedan guardadas con fecha y autor.
        </p>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 rounded-md border p-3">
            <SatisfactionMeter value={profile.satisfaction} />
            <span className="text-muted-foreground text-xs">
              Última valoración:{' '}
              {profile.satisfactionHistory[0]
                ? formatDate(profile.satisfactionHistory[0].createdAt)
                : 'Sin valoraciones registradas'}
            </span>
          </div>
          {canManage ? (
            <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto]">
              <select
                aria-label="Nuevo nivel de satisfacción"
                value={nextRating}
                disabled={update.isPending}
                onChange={(event) => setNextRating(event.target.value as SatisfactionLevel)}
                className={cn(FIELD_BOX, 'px-1.5!')}
              >
                {SATISFACTION_LEVELS.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <Input
                value={ratingNotes}
                onChange={(event) => setRatingNotes(event.target.value)}
                placeholder="Observación de la valoración"
                aria-label="Observación de la valoración"
                className={FIELD_BOX}
                disabled={update.isPending}
              />
              <Button
                type="button"
                className="h-8!"
                disabled={update.isPending}
                onClick={addRating}
              >
                Registrar valoración
              </Button>
            </div>
          ) : null}
          <div className="divide-y rounded-md border">
            {profile.satisfactionHistory.length ? (
              profile.satisfactionHistory.map((record) => (
                <div
                  key={record.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                >
                  <SatisfactionMeter value={record.level} />
                  <span className="text-muted-foreground">{formatDate(record.createdAt)}</span>
                  <span className="flex-1">{record.notes || '—'}</span>
                  <span className="text-muted-foreground text-xs">
                    {record.actorId === userId ? 'Tú' : 'Equipo'}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-muted-foreground p-3 text-sm">Sin valoraciones registradas.</p>
            )}
          </div>
        </div>
      </SectionCard>

      <SectionCard
        icon={TriangleAlert}
        title="Reclamaciones e incidencias"
        className="xl:col-span-2!"
      >
        <p className="text-muted-foreground -mt-2 mb-3 text-xs">
          Registro interno de incidencias y seguimiento de su resolución.
        </p>
        <div className="space-y-3">
          {canManage ? (
            <div className="grid gap-3 sm:grid-cols-[240px_1fr_auto]">
              <select
                aria-label="Tipo de incidencia"
                value={incidentType}
                disabled={update.isPending}
                onChange={(event) => setIncidentType(event.target.value)}
                className={cn(FIELD_BOX, 'px-1.5!')}
              >
                {INCIDENT_TYPES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <Input
                value={incidentDescription}
                onChange={(event) => setIncidentDescription(event.target.value)}
                placeholder="Descripción de la incidencia"
                aria-label="Descripción de la incidencia"
                className={FIELD_BOX}
                disabled={update.isPending}
              />
              <Button
                type="button"
                className="h-8!"
                disabled={!incidentDescription.trim() || update.isPending}
                onClick={addIncident}
              >
                Registrar
              </Button>
            </div>
          ) : null}
          {profile.incidents.length ? (
            profile.incidents.map((incident) => (
              <article key={incident.id} className="space-y-3 rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm">{incident.type}</strong>
                  <Badge variant={incident.status === 'Abierta' ? 'destructive' : 'secondary'}>
                    {incident.status}
                  </Badge>
                  <span className="text-muted-foreground text-xs">
                    {formatDate(incident.createdAt)}
                  </span>
                  {canManage ? (
                    <select
                      aria-label={`Estado de ${incident.type}`}
                      value={incident.status}
                      disabled={update.isPending}
                      onChange={(event) =>
                        setIncident(incident.id, { status: event.target.value as IncidentStatus })
                      }
                      className={cn(FIELD_BOX, 'ml-auto px-1.5!')}
                    >
                      {INCIDENT_STATUSES.map((status) => (
                        <option key={status}>{status}</option>
                      ))}
                    </select>
                  ) : null}
                </div>
                <p className="text-sm">{incident.description}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`incident-resolution-${incident.id}`} className={FIELD_LABEL}>
                      Resolución
                    </Label>
                    <Textarea
                      id={`incident-resolution-${incident.id}`}
                      rows={2}
                      className="bg-muted/30! text-[13px]!"
                      value={incident.resolution}
                      disabled={!canManage || update.isPending}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          incidents: profile.incidents.map((item) =>
                            item.id === incident.id
                              ? { ...item, resolution: event.target.value }
                              : item,
                          ),
                        })
                      }
                      onBlur={() => {
                        if (canManage) {
                          const next = {
                            ...profile,
                            incidents: profile.incidents.map((item) =>
                              item.id === incident.id
                                ? {
                                    ...item,
                                    resolution: (
                                      document.getElementById(
                                        `incident-resolution-${incident.id}`,
                                      ) as HTMLTextAreaElement
                                    ).value,
                                  }
                                : item,
                            ),
                          }
                          void persist(next, 'Resolución guardada.')
                        }
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`incident-notes-${incident.id}`} className={FIELD_LABEL}>
                      Observaciones
                    </Label>
                    <Textarea
                      id={`incident-notes-${incident.id}`}
                      rows={2}
                      className="bg-muted/30! text-[13px]!"
                      value={incident.observations}
                      disabled={!canManage || update.isPending}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          incidents: profile.incidents.map((item) =>
                            item.id === incident.id
                              ? { ...item, observations: event.target.value }
                              : item,
                          ),
                        })
                      }
                      onBlur={() => {
                        if (canManage) {
                          const next = {
                            ...profile,
                            incidents: profile.incidents.map((item) =>
                              item.id === incident.id
                                ? {
                                    ...item,
                                    observations: (
                                      document.getElementById(
                                        `incident-notes-${incident.id}`,
                                      ) as HTMLTextAreaElement
                                    ).value,
                                  }
                                : item,
                            ),
                          }
                          void persist(next, 'Observaciones guardadas.')
                        }
                      }}
                    />
                  </div>
                </div>
              </article>
            ))
          ) : (
            <p className="text-muted-foreground text-sm">Sin incidencias registradas.</p>
          )}
        </div>
      </SectionCard>
    </section>
  )
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-ES', {
        dateStyle: 'medium',
        ...(value.includes('T') ? { timeStyle: 'short' as const } : {}),
      }).format(date)
}

function profileErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  if (
    error !== null &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message
  }
  return 'No se pudo guardar el perfil.'
}
