import type { ComponentType } from 'react'

import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'

/** Con más pestañas no caben en un móvil y habría que deslizarlas. */
const MAX_MOBILE_TABS = 3

export type UnderlineTabItem<T extends string> = {
  id: T
  label: string
  Icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>
  count?: number | undefined
  /** Optional DOM id of the tab button. Defaults to `${idPrefix}-${id}`. */
  domId?: string
  /** Optional id of the controlled panel. Defaults to `${panelIdPrefix}-${id}`. */
  controls?: string
}

type UnderlineTabsProps<T extends string> = {
  items: Array<UnderlineTabItem<T>>
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
  idPrefix?: string
  panelIdPrefix?: string
  className?: string
}

/** Shared underline-style tab bar used across detail pages and dialogs; a dropdown on mobile. */
export function UnderlineTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  idPrefix,
  panelIdPrefix,
  className,
}: UnderlineTabsProps<T>) {
  const isMobile = useIsMobile()

  if (isMobile && items.length > MAX_MOBILE_TABS) {
    const current = items.find(({ id }) => id === value)
    return (
      <select
        // El panel se etiqueta con el id de su pestaña: aquí la representa el desplegable.
        id={current?.domId ?? (idPrefix ? `${idPrefix}-${value}` : undefined)}
        aria-label={ariaLabel ?? 'Sección'}
        value={value}
        onChange={(event) => {
          const next = items.find(({ id }) => id === event.target.value)
          if (next) onChange(next.id)
        }}
        className={cn(
          'border-input bg-card focus-visible:ring-ring h-10 w-full rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-2',
          className,
        )}
      >
        {items.map(({ id, label, count }) => (
          <option key={id} value={id}>
            {count === undefined ? label : `${label} (${count})`}
          </option>
        ))}
      </select>
    )
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'border-border/80 flex max-w-full gap-0.5 border-b sm:overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {items.map(({ id, label, Icon, count, domId, controls }) => {
        const selected = value === id
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={domId ?? (idPrefix ? `${idPrefix}-${id}` : undefined)}
            aria-controls={controls ?? (panelIdPrefix ? `${panelIdPrefix}-${id}` : undefined)}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(id)}
            className={cn(
              '-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-[13px] font-medium transition-colors max-sm:min-w-0 max-sm:flex-auto max-sm:justify-center max-sm:px-1 sm:shrink-0 sm:whitespace-nowrap',
              selected
                ? 'border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground hover:border-border border-transparent',
            )}
          >
            {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
            {label}
            {count !== undefined ? (
              <span
                className={cn(
                  'rounded-full px-1.5 text-[11px] leading-4 tabular-nums',
                  selected ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                )}
              >
                {count}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
