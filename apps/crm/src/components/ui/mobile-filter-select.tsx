import { cn } from '@/lib/utils'

/** Filtro para móvil: sustituye a una fila de botones que no cabe en pantalla. */
export function MobileFilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const next = options.find(([id]) => id === event.target.value)
        if (next) onChange(next[0])
      }}
      className={cn(
        'border-input bg-card focus-visible:ring-ring h-10 w-full min-w-0 rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-2 sm:hidden!',
        className,
      )}
    >
      {options.map(([id, text]) => (
        <option key={id} value={id}>
          {text}
        </option>
      ))}
    </select>
  )
}
