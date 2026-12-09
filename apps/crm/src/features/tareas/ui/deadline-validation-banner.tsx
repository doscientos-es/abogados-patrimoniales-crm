import { Scale } from 'lucide-react'
import type { ReactNode } from 'react'

export function DeadlineValidationBanner({ count, action }: { count: number; action: ReactNode }) {
  if (!count) return null

  return (
    <section
      id="plazos-por-validar"
      aria-label="Plazos por validar"
      className="border-destructive/25 bg-destructive/5 flex scroll-mt-20 flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3"
    >
      <p className="text-destructive flex items-center gap-2 text-sm font-semibold">
        <Scale className="size-4 shrink-0" aria-hidden="true" />
        {count} {count === 1 ? 'plazo por validar' : 'plazos por validar'}
      </p>
      {action}
    </section>
  )
}
