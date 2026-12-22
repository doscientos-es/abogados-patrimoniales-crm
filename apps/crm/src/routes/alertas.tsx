import { createFileRoute, Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'

import { PendingPanel, SectionHeader, StatTile } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { useActuacionesDespacho, useExpedientesPersistentes } from '@/features/expedientes'
import { buildGlobalCaseAlerts } from '@/features/expedientes/application/global-alerts'
import { useTareasPersistentes } from '@/features/tareas'

export const Route = createFileRoute('/alertas')({ component: AlertasPage })

function AlertasPage() {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const cases = useExpedientesPersistentes(firmId)
  const tasks = useTareasPersistentes(firmId)
  const activities = useActuacionesDespacho(firmId)
  const [level, setLevel] = useState<'all' | 'critical' | 'warning'>('all')
  const allAlerts = useMemo(
    () => buildGlobalCaseAlerts(cases.data ?? [], tasks.data ?? [], activities.data ?? []),
    [activities.data, cases.data, tasks.data],
  )

  if (session.status === 'loading' || membership.isPending)
    return <PendingPanel title="Cargando alertas" description="Consultando el despacho…" />
  if (session.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel title="Alertas no disponibles" description="Necesitas una membresía activa." />
    )
  if (cases.isPending || tasks.isPending || activities.isPending)
    return <PendingPanel title="Cargando alertas" description="Revisando tareas y expedientes…" />
  if (cases.isError || tasks.isError || activities.isError)
    return (
      <PendingPanel
        title="No se pudieron cargar las alertas"
        description="Reintenta en unos instantes."
      />
    )

  const alerts = allAlerts.filter((item) => level === 'all' || item.level === level)
  const affectedCases = new Set(allAlerts.map((item) => item.caseId)).size
  const noNextActionCount = allAlerts.filter((item) => item.source === 'next-action').length
  const criticalCount = allAlerts.filter((item) => item.level === 'critical').length

  return (
    <main className="space-y-5">
      <SectionHeader title="Alertas y control" />
      <p className="text-muted-foreground text-sm">
        Avisos de expedientes sin siguiente acción, sin actividad, con plazos sin validar o con
        tareas vencidas. No incluye incidencias de Leads, documentos ni facturas; no sustituye el
        criterio del equipo.
      </p>
      <div className="stat-strip grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Alertas activas" value={allAlerts.length} />
        <StatTile label="Críticas" value={criticalCount} tono="riesgo" />
        <StatTile label="Expedientes afectados" value={affectedCases} />
        <StatTile label="Sin siguiente acción" value={noNextActionCount} />
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filtrar alertas">
        {(
          [
            ['all', 'Todas'],
            ['critical', 'Críticas'],
            ['warning', 'Avisos'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={level === value ? 'secondary' : 'ghost'}
            aria-pressed={level === value}
            onClick={() => setLevel(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {alerts.length ? (
        <ul
          className="bg-card divide-y rounded-xl border shadow-sm"
          aria-label="Expedientes con alertas"
        >
          {Array.from(new Set(alerts.map((item) => item.caseId))).map((caseId) => {
            const caseAlerts = alerts.filter((item) => item.caseId === caseId)
            const first = caseAlerts[0]
            if (!first) return null
            return (
              <li
                key={caseId}
                className="group hover:bg-muted/50 relative grid gap-x-6 gap-y-2 px-4 py-3 transition-colors first:rounded-t-xl last:rounded-b-xl md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)_auto] md:items-center"
              >
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold" title={first.caseTitle}>
                    {first.caseTitle}
                  </h2>
                  <p className="text-muted-foreground text-xs">{first.caseReference}</p>
                </div>
                <ul className="min-w-0 space-y-1.5">
                  {caseAlerts.map((item) => (
                    <li key={item.id} className="flex items-start gap-2 text-sm">
                      <Badge
                        className="shrink-0"
                        variant={item.level === 'critical' ? 'destructive' : 'secondary'}
                      >
                        {item.level === 'critical' ? 'Crítica' : 'Aviso'}
                      </Badge>
                      <span className="min-w-0 break-words">{item.message}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  to="/expedientes/$id"
                  params={{ id: caseId }}
                  className="text-primary focus-visible:after:ring-ring text-sm outline-none group-hover:underline after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2"
                >
                  Abrir expediente
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <Card>
          <CardContent className="text-muted-foreground py-10 text-center text-sm">
            No hay alertas{' '}
            {level === 'all' ? 'activas' : level === 'critical' ? 'críticas' : 'de aviso'}.
          </CardContent>
        </Card>
      )}
    </main>
  )
}
