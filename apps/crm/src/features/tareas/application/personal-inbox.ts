import type { TaskInboxItemRow } from '@/shared/infrastructure/supabase'

export const PERSONAL_INBOX_STAGES = [
  ['inbox', 'Inbox'],
  ['now', 'Ahora'],
  ['later', 'Más adelante'],
] as const

export type PersonalInboxStage = (typeof PERSONAL_INBOX_STAGES)[number][0]

export function personalInboxStage(stage: TaskInboxItemRow['stage']): PersonalInboxStage {
  switch (stage) {
    case 'inbox':
    case 'clarify':
      return 'inbox'
    case 'now':
    case 'next':
      return 'now'
    default:
      return 'later'
  }
}

export function visiblePersonalCaptures(items: TaskInboxItemRow[]) {
  return items.filter((item) => item.task_id === null && item.resolved_at === null)
}

export function madridCalendarDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(date)
}

export type RoutePersonalCaptureInput = {
  itemId: string
  caseId: string | null
  assigneeId: string
  dueOn: string
  opportunityId?: string | null
}

export type ResolvePersonalCaptureInput = {
  itemId: string
  resolution: 'completed' | 'discarded'
}
