import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@doscientos/ui'
import {
  AlarmClock,
  ArrowRight,
  Bell,
  CheckCheck,
  LoaderCircle,
  MessageSquare,
  TriangleAlert,
  Unlock,
  UserRoundCheck,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useAuthSession } from '@/features/auth'
import {
  useMarcarNotificacionesLeidas,
  useNotificacionesSinLeer,
  useNotificacionesTareas,
  type NotificationRow,
} from '@/features/tareas'
import {
  NOTIFICATION_KIND_LABEL,
  notificationDate,
  notificationPreview,
} from '@/features/tareas/ui/notification-format'
import { TaskDetailDialog } from '@/features/tareas/ui/task-detail-dialog'
import { cn } from '@/lib/utils'

const KIND_ICON: Record<NotificationRow['kind'], LucideIcon> = {
  task_message: MessageSquare,
  task_assignment: UserRoundCheck,
  task_reminder: AlarmClock,
  task_unblocked: Unlock,
}

const NOTICE = 'text-muted-foreground flex-col justify-center gap-2 py-6 text-[13px]'

export function TaskNotificationsBell({ onNavigate }: { onNavigate?: () => void }) {
  const session = useAuthSession()
  const [taskId, setTaskId] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const markRead = useMarcarNotificacionesLeidas()
  const { mutate: markTaskRead } = markRead

  const openTask = useCallback(
    (id: string) => {
      setTaskId(id)
      markTaskRead(id, {
        onError: () => toast.error('No se pudieron marcar los avisos como leídos.'),
      })
    },
    [markTaskRead],
  )

  const notifications = useNotificacionesTareas(session.user?.id, menuOpen)
  const unreadCount = useNotificacionesSinLeer(session.user?.id)
  const items = notifications.data ?? []
  const unread = unreadCount.data ?? 0

  if (!session.user) return null

  return (
    <>
      <DropdownMenu
        isOpen={menuOpen}
        onOpenChange={setMenuOpen}
        trigger={
          <Button
            variant="ghost"
            size="icon"
            className="text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground relative"
            aria-label={unread ? `Avisos (${unread} sin leer)` : 'Avisos'}
            title="Avisos"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {unread ? (
              <span className="bg-destructive text-destructive-foreground absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold">
                {unread > 9 ? '9+' : unread}
              </span>
            ) : null}
          </Button>
        }
        placement="top start"
        className="max-h-[28rem] w-88 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg"
      >
        <DropdownMenuGroup aria-label="Avisos recientes">
          <DropdownMenuLabel className="text-foreground flex items-center gap-2 px-2.5 py-2 text-sm">
            Notificaciones
            {unread ? (
              <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[11px] tabular-nums">
                {unread} sin leer
              </span>
            ) : null}
          </DropdownMenuLabel>
          {notifications.isPending ? (
            <DropdownMenuItem textValue="Cargando avisos" isDisabled className={NOTICE}>
              <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
              Cargando avisos…
            </DropdownMenuItem>
          ) : notifications.isError ? (
            <DropdownMenuItem textValue="Error al cargar avisos" isDisabled className={NOTICE}>
              <TriangleAlert className="size-5" aria-hidden="true" />
              No se pudieron cargar los avisos.
            </DropdownMenuItem>
          ) : items.length ? (
            items.map((notification) => {
              const Icon = KIND_ICON[notification.kind] ?? Bell
              const isUnread = !notification.read_at
              return (
                <DropdownMenuItem
                  key={notification.id}
                  textValue={`${notification.task_title} ${notification.body}`}
                  className="items-start gap-2.5 px-2.5 py-2"
                  isDisabled={!notification.task_id}
                  onAction={() => {
                    if (notification.task_id) openTask(notification.task_id)
                  }}
                >
                  <span
                    className={cn(
                      'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full',
                      isUnread ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="size-3.5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-[13px]',
                          isUnread ? 'font-semibold' : 'font-medium',
                        )}
                      >
                        {notification.task_title || 'Tarea'}
                      </span>
                      {isUnread ? (
                        <span className="bg-primary size-2 shrink-0 rounded-full">
                          <span className="sr-only">Sin leer</span>
                        </span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground line-clamp-2 text-xs wrap-anywhere">
                      {notification.actor_name ? `${notification.actor_name}: ` : ''}
                      {notificationPreview(notification)}
                    </span>
                    <span className="text-muted-foreground text-[11px]">
                      {NOTIFICATION_KIND_LABEL[notification.kind]} ·{' '}
                      {notificationDate(notification.created_at)}
                    </span>
                  </span>
                </DropdownMenuItem>
              )
            })
          ) : (
            <DropdownMenuItem textValue="Sin avisos" isDisabled className={NOTICE}>
              <Bell className="size-5" aria-hidden="true" />
              No tienes avisos.
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {unread ? (
          <DropdownMenuItem
            textValue="Marcar todo como leído"
            className="px-2.5 py-1.5 text-[13px]"
            isDisabled={markRead.isPending}
            onAction={() =>
              markRead.mutate(null, {
                onError: () => toast.error('No se pudieron marcar los avisos como leídos.'),
              })
            }
          >
            <CheckCheck className="text-muted-foreground size-4" aria-hidden="true" />
            Marcar todo como leído
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          href="/notificaciones"
          textValue="Ver todas las notificaciones"
          className="px-2.5 py-1.5 text-[13px]"
          onAction={() => onNavigate?.()}
        >
          <ArrowRight className="text-muted-foreground size-4" aria-hidden="true" />
          Ver todas las notificaciones
        </DropdownMenuItem>
      </DropdownMenu>
      <TaskDetailDialog
        taskId={taskId}
        onOpenChange={(open) => !open && setTaskId(null)}
        onOpenTask={openTask}
      />
    </>
  )
}
