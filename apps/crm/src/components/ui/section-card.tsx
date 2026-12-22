import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { FIELD_LABEL } from './field-styles'

/** Tarjeta pequeña de fichas y configuración: icono gris, título y contenido. */
export function SectionCard({
  icon: Icon,
  title,
  action,
  className,
  children,
}: {
  icon: LucideIcon
  title: string
  action?: ReactNode
  className?: string | undefined
  children: ReactNode
}) {
  return (
    <section className={cn('bg-card min-w-0 rounded-lg border p-4', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Icon className="text-muted-foreground size-4" aria-hidden="true" />
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function SummaryValue({
  label,
  value,
  wide = false,
}: {
  label: string
  value: string
  wide?: boolean
}) {
  return (
    <div className={wide ? 'sm:col-span-2!' : ''}>
      <p className={FIELD_LABEL}>{label}</p>
      <p className="bg-muted/30 mt-1 min-h-8 rounded-md border px-2.5 py-1.5 text-[13px] leading-[1.125rem]">
        {value || '—'}
      </p>
    </div>
  )
}
