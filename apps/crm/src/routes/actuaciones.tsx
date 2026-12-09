import { Link, createFileRoute } from '@tanstack/react-router'
import { Star } from 'lucide-react'

import { PendingPanel, SectionHeader } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useMiembrosDespacho } from '@/features/crm'
import { useActuacionesDespacho, useExpedientesPersistentes } from '@/features/expedientes'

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
    <main className="mx-auto max-w-6xl space-y-5">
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
        <ol className="space-y-3">
          {activities.data.map((activity) => {
            const caseItem = caseNames.get(activity.expedienteId)
            const milestone = activity.relevancia === 'milestone'
            return (
              <li key={activity.id}>
                <Card className={milestone ? 'border-l-4 border-amber-500/60' : undefined}>
                  <CardContent className="grid gap-3 py-4 sm:grid-cols-[1fr_auto]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="secondary"
                          className={
                            milestone
                              ? 'gap-1 bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100'
                              : undefined
                          }
                        >
                          {milestone ? (
                            <Star className="size-3 fill-current" aria-hidden="true" />
                          ) : null}
                          {activity.tipo}
                        </Badge>
                      </div>
                      {/* Como en la ficha del expediente: el resultado manda y el
                          encargo no se muestra en el listado de actuaciones. */}
                      <p className="mt-2 text-sm font-medium whitespace-pre-wrap">
                        {activity.resultado || activity.titulo}
                      </p>
                      <div className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <span>
                          {new Intl.DateTimeFormat('es-ES', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(activity.ocurridaEn))}
                        </span>
                        <span>
                          {activity.resultado ? `${activity.titulo} · ` : ''}
                          {memberNames.get(activity.asignadoId ?? '') ?? 'Sin responsable'}
                        </span>
                      </div>
                    </div>
                    {caseItem ? (
                      <Link
                        to="/expedientes/$id"
                        params={{ id: caseItem.id }}
                        className="text-primary text-sm hover:underline"
                      >
                        {caseItem.referencia} · {caseItem.titulo}
                      </Link>
                    ) : null}
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ol>
      )}
    </main>
  )
}
