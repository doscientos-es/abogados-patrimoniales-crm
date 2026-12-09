import { Link } from '@tanstack/react-router'
import { ChevronRight, Plus } from 'lucide-react'

import { TaskCreateDialog } from '@/components/tareas/task-create-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useMiembrosDespacho } from '@/features/crm'
import { useCrearTarea, useTareasPersistentes, type TareaPersistida } from '@/features/tareas'
import { isOpenTask } from '@/features/tareas/application/task-visibility'

type LinkedScope =
  | { contactoId: string; onboardingId?: never }
  | {
      contactoId?: never
      onboardingId: string
    }

export function LinkedTasksPanel({
  firmId,
  scope,
  contextLabel,
  defaultAssigneeId,
}: {
  firmId: string
  scope: LinkedScope
  contextLabel: string
  defaultAssigneeId?: string | null
}) {
  const members = useMiembrosDespacho(firmId)
  const tasks = useTareasPersistentes(firmId)
  const create = useCrearTarea(firmId)
  const memberNames = new Map((members.data ?? []).map((member) => [member.id, member.nombre]))
  const scopedTasks = (tasks.data ?? []).filter((task) =>
    scope.contactoId
      ? task.contactoId === scope.contactoId
      : task.onboardingId === scope.onboardingId,
  )
  const active = scopedTasks
    .filter(isOpenTask)
    .sort((a, b) => (a.venceEn ?? '').localeCompare(b.venceEn ?? ''))
  const closed = scopedTasks.filter((task) => !isOpenTask(task))

  const rows = (items: TareaPersistida[]) => (
    <ul className="divide-border divide-y">
      {items.map((task) => (
        <li key={task.id}>
          <Link
            to="/tareas/$taskId"
            params={{ taskId: task.id }}
            className="group hover:bg-muted/50 focus-visible:ring-ring flex min-w-0 items-center gap-2 rounded-sm px-1 py-2.5 focus-visible:ring-2"
          >
            <div className="min-w-0 flex-1">
              <p className="group-hover:text-primary text-sm font-medium">{task.titulo}</p>
              <p className="text-muted-foreground text-xs leading-5">
                {[
                  task.tipo,
                  memberNames.get(task.asignadoId ?? ''),
                  task.venceEn ? new Date(task.venceEn).toLocaleDateString('es-ES') : undefined,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <Badge variant="outline" className="shrink-0">
              {task.estado}
            </Badge>
            <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Tareas</CardTitle>
        <TaskCreateDialog
          key={scope.contactoId ?? scope.onboardingId}
          firmId={firmId}
          {...scope}
          contextLabel={contextLabel}
          defaultAssigneeId={
            defaultAssigneeId && memberNames.has(defaultAssigneeId) ? defaultAssigneeId : null
          }
          members={members.data ?? []}
          pending={create.isPending}
          onCreate={(input) => create.mutateAsync(input)}
          trigger={
            <Button type="button" size="sm" disabled={members.isPending || members.isError}>
              <Plus className="size-4" aria-hidden="true" /> Nueva tarea
            </Button>
          }
        />
      </CardHeader>
      <CardContent className="space-y-2">
        {members.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se han podido cargar los responsables.
          </p>
        ) : null}
        {tasks.isPending ? (
          <p role="status" className="text-muted-foreground text-sm">
            Cargando tareas…
          </p>
        ) : tasks.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se han podido cargar las tareas.
          </p>
        ) : active.length ? (
          rows(active)
        ) : (
          <p className="text-muted-foreground text-sm">No hay tareas pendientes en esta ficha.</p>
        )}
        {closed.length ? (
          <details>
            <summary className="text-muted-foreground cursor-pointer py-2 text-sm">
              Cerradas ({closed.length})
            </summary>
            {rows(closed)}
          </details>
        ) : null}
      </CardContent>
    </Card>
  )
}
