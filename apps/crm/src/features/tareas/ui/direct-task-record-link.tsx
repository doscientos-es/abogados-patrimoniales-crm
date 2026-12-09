import { Link } from '@tanstack/react-router'
import { ClipboardCheck, UserRound } from 'lucide-react'

import type { TareaPersistida } from '@/features/tareas'

export function DirectTaskRecordLink({
  task,
  className,
}: {
  task: Pick<TareaPersistida, 'contactoId' | 'onboardingId'>
  className: string
}) {
  if (task.contactoId) {
    return (
      <Link
        to="/contactos/$id"
        params={{ id: task.contactoId }}
        search={{ tab: 'tasks' }}
        className={className}
      >
        <UserRound className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">Contacto vinculado</span>
      </Link>
    )
  }
  if (task.onboardingId) {
    return (
      <Link to="/onboarding" search={{ abrir: task.onboardingId }} className={className}>
        <ClipboardCheck className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">Onboarding vinculado</span>
      </Link>
    )
  }
  return null
}
