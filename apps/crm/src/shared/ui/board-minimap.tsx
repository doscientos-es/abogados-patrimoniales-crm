import { cn } from '@/lib/utils'

export type BoardMinimapColumn = { name: string; count: number }

const MAX_BARS = 5

/** Miniatura flotante del tablero en móvil: muestra dónde estás y salta de columna al pulsar. */
export function BoardMinimap({
  label,
  columns,
  activeIndex,
  onSelect,
}: {
  label: string
  columns: BoardMinimapColumn[]
  activeIndex: number
  onSelect: (index: number) => void
}) {
  return (
    <nav
      aria-label={`Columnas de ${label}`}
      className="bg-card pointer-events-auto flex max-w-full gap-1 rounded-xl border p-1.5 shadow-lg"
    >
      {columns.map(({ name, count }, index) => {
        const active = index === activeIndex
        return (
          <button
            key={name}
            type="button"
            aria-label={`Ir a ${name} (${count})`}
            aria-current={active || undefined}
            onClick={() => onSelect(index)}
            className={cn(
              'focus-visible:ring-ring flex h-11 w-8 min-w-0 flex-col gap-1 rounded-md border-2 p-1 transition-colors outline-none focus-visible:ring-2',
              active ? 'border-primary bg-primary/10' : 'bg-muted border-transparent',
            )}
          >
            {Array.from({ length: Math.min(count, MAX_BARS) }, (_, bar) => (
              <span
                key={bar}
                aria-hidden="true"
                className={cn(
                  'h-1 w-full shrink-0 rounded-full',
                  active ? 'bg-primary/60' : 'bg-muted-foreground/35',
                )}
              />
            ))}
          </button>
        )
      })}
    </nav>
  )
}
