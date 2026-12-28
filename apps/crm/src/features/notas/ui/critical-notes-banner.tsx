import { Link } from '@tanstack/react-router'
import { AlertTriangle, StickyNote } from 'lucide-react'

import { buttonVariants } from '@/components/ui/button'
import { useNotasRemotas, type NotaRemota } from '@/features/notas'
import { cn } from '@/lib/utils'

type NoteContext = { contactId: string; leadId?: string | null; caseId?: string | null }
type CriticalNote = Pick<
  NotaRemota,
  | 'id'
  | 'scope'
  | 'origin_id'
  | 'contactIds'
  | 'case_id'
  | 'opportunity_id'
  | 'critical'
  | 'status'
  | 'title'
  | 'content'
>

export function criticalNotesForContext(
  notes: CriticalNote[],
  { contactId, leadId, caseId }: NoteContext,
) {
  return notes.filter((note) => {
    if (!note.critical || note.status !== 'active') return false
    if (note.case_id || note.scope === 'case')
      return Boolean(caseId && (note.case_id ?? note.origin_id) === caseId)
    if (note.opportunity_id || note.scope === 'opportunity')
      return Boolean(leadId && (note.opportunity_id ?? note.origin_id) === leadId)
    return (
      note.scope === 'person' &&
      (note.origin_id === contactId || note.contactIds.includes(contactId))
    )
  })
}

export function CriticalNotesBanner({
  notes,
  ...context
}: NoteContext & { notes: CriticalNote[] }) {
  const critical = criticalNotesForContext(notes, context)
  if (!critical.length) return null

  return (
    <aside
      role="alert"
      aria-label="Advertencias críticas"
      className="border-destructive/50 bg-destructive/5 rounded-lg border p-3 text-sm"
    >
      <h2 className="text-destructive flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4" aria-hidden="true" /> Advertencias críticas
      </h2>
      <ul className="mt-2 space-y-2">
        {critical.map((note) => (
          <li key={note.id} className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              {note.title ? <p className="font-medium wrap-anywhere">{note.title}</p> : null}
              <p className="wrap-anywhere whitespace-pre-wrap">{note.content}</p>
            </div>
            <Link
              to="/notas"
              search={{ nota: note.id }}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}
            >
              <StickyNote className="size-4" aria-hidden="true" /> Ver nota
              {note.title ? <span className="sr-only">: {note.title}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </aside>
  )
}

export function ContextCriticalNotes({ firmId, ...context }: NoteContext & { firmId: string }) {
  const notes = useNotasRemotas(firmId)
  return <CriticalNotesBanner notes={notes.data ?? []} {...context} />
}
