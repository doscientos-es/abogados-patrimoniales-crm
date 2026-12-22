import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function UserAvatar({
  name,
  seed = name,
  size = 'md',
}: {
  name: string
  seed?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  let hash = 0
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) | 0
  const firstHue = Math.abs(hash) % 360
  const secondHue = (firstHue + 55 + (Math.abs(hash >> 3) % 80)) % 360
  return (
    <span
      className={cn(
        'text-primary-foreground flex shrink-0 items-center justify-center rounded-full font-semibold',
        size === 'xs' && 'size-6 text-[10px]',
        size === 'sm' && 'size-8 text-[11px]',
        size === 'md' && 'size-10 text-xs',
        size === 'lg' && 'size-11 text-sm',
      )}
      style={{
        background: `linear-gradient(135deg, hsl(${firstHue} 62% 42%), hsl(${secondHue} 68% 58%))`,
      }}
      aria-label={`Avatar de ${name || 'usuario'}`}
    >
      {initials || 'U'}
    </span>
  )
}

export function SectionHeader({
  title,
  actions,
  meta,
  logo = false,
}: {
  title: string
  actions?: ReactNode
  meta?: ReactNode
  logo?: boolean
}) {
  return (
    <div className="mb-4 grid gap-3 sm:mb-5 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {logo ? (
            <img src="/logo-lex.svg" alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
          ) : null}
          <h1 className="text-foreground min-w-0 font-serif text-xl font-semibold text-balance sm:text-2xl">
            {title}
          </h1>
          {meta ? (
            <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              {meta}
            </span>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="page-actions flex flex-wrap items-center gap-2 lg:justify-end">
          {actions}
        </div>
      ) : null}
    </div>
  )
}

const statTono: Record<string, string> = {
  neutro: 'text-foreground',
  info: 'text-primary',
  exito: 'text-success',
  aviso: 'text-warning-foreground',
  riesgo: 'text-destructive',
}

const statTonoBorder: Record<string, string> = {
  neutro: 'border-l-border',
  info: 'border-l-primary',
  exito: 'border-l-success',
  aviso: 'border-l-warning',
  riesgo: 'border-l-destructive',
}

/** Indicador numérico homogéneo para todas las pantallas. */
export function StatTile({
  label,
  value,
  hint,
  tono = 'neutro',
  compact = false,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  tono?: 'neutro' | 'info' | 'exito' | 'aviso' | 'riesgo'
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        'stat-item border-border/60 bg-card rounded-lg border',
        compact
          ? cn(
              'flex min-h-20 items-center justify-between gap-3 border-l-2 px-3.5 py-3',
              statTonoBorder[tono],
            )
          : 'p-4',
      )}
    >
      <div className="min-w-0">
        <p className="text-muted-foreground text-sm font-medium">{label}</p>
        {hint ? <p className="text-muted-foreground stat-note mt-1 text-xs">{hint}</p> : null}
      </div>
      <p
        className={cn(
          compact ? 'shrink-0 text-right text-xl sm:text-2xl' : 'mt-1.5 text-2xl',
          'stat-value font-serif font-semibold tabular-nums',
          statTono[tono],
        )}
      >
        {value}
      </p>
    </div>
  )
}

export function PendingPanel({
  title,
  description,
  loading = /^(cargando|preparando)\b/i.test(title),
}: {
  title: string
  description?: string
  loading?: boolean
}) {
  if (loading) {
    return (
      <section
        aria-busy="true"
        className="border-border bg-muted/40 rounded-lg border border-dashed p-5 sm:p-6"
      >
        <output aria-atomic="true" aria-live="polite" className="sr-only">
          {description ? `${title}. ${description}` : title}
        </output>
        <div className="flex items-start gap-3">
          <LoaderCircle
            aria-hidden="true"
            className="text-primary mt-0.5 size-4 shrink-0 animate-spin"
          />
          <div className="min-w-0">
            <p className="text-foreground font-medium">{title}</p>
            {description ? (
              <p className="text-muted-foreground mt-1 text-sm">{description}</p>
            ) : null}
          </div>
        </div>
        <div aria-hidden="true" className="mt-6 space-y-4" data-testid="page-loading-skeleton">
          <div className="grid gap-3 sm:grid-cols-3">
            <Skeleton className="h-20 rounded-md" />
            <Skeleton className="h-20 rounded-md" />
            <Skeleton className="h-20 rounded-md" />
          </div>
          <div className="border-border bg-card space-y-3 rounded-md border p-4">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      </section>
    )
  }

  return (
    <div className="border-border bg-muted/40 rounded-lg border border-dashed p-6 text-center">
      <p className="text-foreground font-medium">{title}</p>
      {description ? (
        <p className="text-muted-foreground mx-auto mt-1 max-w-xl text-sm">{description}</p>
      ) : null}
    </div>
  )
}

export function StatusBadge({ value }: { value: string }) {
  const bloqueado = /bloque/i.test(value)
  return (
    <span
      className={cn(
        'inline-flex rounded-full border px-2 py-0.5 text-xs font-medium',
        bloqueado
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-border bg-secondary text-secondary-foreground',
      )}
    >
      {value}
    </span>
  )
}

export function ViewSwitch({
  value,
  onChange,
  options,
  size = 'default',
}: {
  value: string
  onChange: (value: string) => void
  options: { id: string; label: string }[]
  size?: 'default' | 'lg'
}) {
  return (
    <div
      className={cn(
        'border-border bg-card inline-flex rounded-md border p-0.5',
        size === 'lg' && 'h-10 rounded-lg p-1',
      )}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            'rounded px-3 py-1.5 text-xs font-medium transition-colors',
            size === 'lg' && 'rounded-md px-4 py-0 text-sm',
            value === option.id
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
