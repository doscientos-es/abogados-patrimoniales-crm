import { Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import {
  dayKey,
  isSameDay,
  isSameMonth,
  startOfMonth,
  type CalendarEntry,
} from '@/features/calendar/application/calendar-model'
import type { TareaPersistida } from '@/features/tareas'
import { cn } from '@/lib/utils'

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const MAX_DOTS = 3

const DOT_CLASS: Record<TareaPersistida['tipo'], string> = {
  Tarea: 'bg-muted-foreground/60',
  Recordatorio: 'bg-warning',
  Evento: 'bg-primary',
  Plazo: 'bg-destructive',
}

const fullDate = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const dayTitle = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

/** Mes para móvil: los siete días caben en pantalla, con puntos, y debajo se lista el día elegido. */
export function MonthCompact({
  days,
  month,
  entriesByDay,
  onMonthChange,
  onCreateEvent,
  renderEntry,
}: {
  days: Date[]
  month: Date
  entriesByDay: ReadonlyMap<string, CalendarEntry[]>
  onMonthChange: (month: Date) => void
  onCreateEvent: (day: Date) => void
  renderEntry: (entry: CalendarEntry) => ReactNode
}) {
  const [picked, setPicked] = useState<Date | null>(null)
  const today = new Date()
  const defaultDay = isSameMonth(today, month) ? today : startOfMonth(month)
  const selected = picked && isSameMonth(picked, month) ? picked : defaultDay
  const selectedEntries = entriesByDay.get(dayKey(selected)) ?? []

  return (
    <div>
      <div className="grid grid-cols-7 px-1 py-2">
        {WEEKDAYS.map((weekday) => (
          <span
            key={weekday}
            aria-hidden="true"
            className="text-muted-foreground pb-1 text-center text-[11px] font-semibold"
          >
            {weekday}
          </span>
        ))}
        {days.map((day) => {
          const entries = entriesByDay.get(dayKey(day)) ?? []
          const isSelected = isSameDay(day, selected)
          const isToday = isSameDay(day, today)
          const count = `${entries.length} ${entries.length === 1 ? 'fecha' : 'fechas'}`
          return (
            <button
              key={day.toISOString()}
              type="button"
              aria-label={`Ver el ${fullDate.format(day)}${entries.length ? ` (${count})` : ''}`}
              aria-pressed={isSelected}
              onClick={() => {
                setPicked(day)
                if (!isSameMonth(day, month)) onMonthChange(startOfMonth(day))
              }}
              className="focus-visible:ring-ring flex h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-lg outline-none focus-visible:ring-2"
            >
              <span
                className={cn(
                  'grid size-8 place-items-center rounded-full text-sm font-medium tabular-nums',
                  !isSameMonth(day, month) && 'text-muted-foreground/60',
                  isToday && 'text-primary font-bold',
                  isSelected && 'bg-primary text-primary-foreground',
                )}
              >
                {day.getDate()}
              </span>
              <span className="flex h-1.5 gap-0.5" aria-hidden="true">
                {entries.slice(0, MAX_DOTS).map(({ task }) => (
                  <span
                    key={task.id}
                    className={cn(
                      'size-1.5 rounded-full',
                      task.critico ? 'bg-destructive' : DOT_CLASS[task.tipo],
                    )}
                  />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <section aria-label="Fechas del día elegido" className="space-y-3 border-t p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="min-w-0 text-sm font-semibold first-letter:uppercase">
            {dayTitle.format(selected)}
          </h3>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Crear evento el ${fullDate.format(selected)}`}
            onClick={() => onCreateEvent(selected)}
          >
            <Plus className="size-4" aria-hidden="true" /> Evento
          </Button>
        </div>
        {selectedEntries.length ? (
          <div className="space-y-2">{selectedEntries.map(renderEntry)}</div>
        ) : (
          <p className="text-muted-foreground py-3 text-center text-sm">Sin fechas este día.</p>
        )}
      </section>
    </div>
  )
}
