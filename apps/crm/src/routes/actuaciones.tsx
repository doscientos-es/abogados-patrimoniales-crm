import { Link, createFileRoute } from '@tanstack/react-router'
import { Star } from 'lucide-react'

import { PendingPanel, SectionHeader } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useMiembrosDespacho } from '@/features/crm'
import { useActuacionesDespacho, useExpedientesPersistentes } from '@/features/expedientes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/actuaciones')({ component: ActuacionesPage })

function ActuacionesPage() {
  const auth = useAuthSession()
  const membership = useActiveMembership(auth.user?.id)
  const firmId = membership.data?.firmId
  const activities = useActuacionesDespacho(firmId)
  const cases = useExpedientesPersistentes(firmId)
  const members = useMiembrosDespacho(firmId)

  if (auth.status === 'loading' || membership.isPending)
    return (
      <PendingPanel
        title="Cargando actuaciones"
        description="Consultando la actividad del despacho…"
      />
    )
  if (auth.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel
        title="Actuaciones no disponibles"
        description="Necesitas una membresía activa."
      />
    )
  if (activities.isPending || cases.isPending || members.isPending)
    return <PendingPanel title="Cargando actuaciones" description="Leyendo registros guardados…" />
  if (activities.isError || cases.isError || members.isError)
    return (
      <PendingPanel
        title="No se pudieron cargar las actuaciones"
        description="Reintenta en unos instantes."
      />
    )

  const caseNames = new Map((cases.data ?? []).map((item) => [item.id, item]))
  const memberNames = new Map((members.data ?? []).map((item) => [item.id, item.nombre]))

  return (
    <main className="space-y-5">
      <SectionHeader title="Actuaciones" />
      {!activities.data?.length ? (
        <Card>
          <CardContent className="space-y-4 py-10 text-center text-sm">
            <div className="space-y-1">
              <p className="font-medium">Todavía no hay actuaciones registradas.</p>
              <p className="text-muted-foreground mx-auto max-w-xl">
                Las actuaciones no se crean aquí: nacen al completar una tarea vinculada a un
                expediente y marcada como actuación o hito. Crea o completa tareas desde el
                expediente o desde Tareas.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/tareas" className={buttonVariants({ size: 'sm' })}>
                Ir a Tareas
              </Link>
              <Link
                to="/expedientes"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                Ir a Expedientes
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <ol className="bg-card divide-y overflow-hidden rounded-lg border">
          {activities.data.map((activity) => {
            const caseItem = caseNames.get(activity.expedienteId)
            const milestone = activity.relevancia === 'milestone'
            return (
              <li
                key={activity.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5"
              >
                <div className="min-w-0 flex-1 basis-80">
                  <div className="flex items-start gap-2">
                    <Badge
                      variant="secondary"
                      className={cn(
                        'shrink-0',
                        milestone &&
                          'gap-1 bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100',
                      )}
                    >
                      {milestone ? (
                        <Star className="size-3 fill-current" aria-hidden="true" />
                      ) : null}
                      {activity.tipo}
                    </Badge>
                    <p className="min-w-0 text-sm font-medium wrap-anywhere whitespace-pre-wrap">
                      {activity.resultado || activity.titulo}
                    </p>
                  </div>
                  <p className="text-muted-foreground mt-1 text-xs wrap-anywhere">
                    {new Intl.DateTimeFormat('es-ES', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(activity.ocurridaEn))}
                    {activity.resultado ? ` · ${activity.titulo}` : ''}
                    {` · ${memberNames.get(activity.asignadoId ?? '') ?? 'Sin responsable'}`}
                  </p>
                </div>
                {caseItem ? (
                  <Link
                    to="/expedientes/$id"
                    params={{ id: caseItem.id }}
                    className="text-primary text-xs hover:underline"
                  >
                    {caseItem.referencia} · {caseItem.titulo}
                  </Link>
                ) : null}
              </li>
            )
          })}
        </ol>
      )}
    </main>
  )
}
