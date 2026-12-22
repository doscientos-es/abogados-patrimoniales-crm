import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { BoardMinimap, type BoardMinimapColumn } from './board-minimap'

const COLUMN = '[data-board-column]'
const INTERACTIVE =
  '[draggable="true"], article, button, a, input, select, textarea, label, [role="button"]'

/**
 * Contenedor horizontal para tableros kanban. En escritorio permite moverse con
 * flechas (una columna cada vez), arrastrando el fondo con el ratón y, mientras
 * se arrastra una tarjeta, desplazándose solo al acercarse a los bordes. En móvil
 * muestra una miniatura para saltar de columna.
 *
 * Cada columna se marca con `data-board-column` (nombre) y `data-board-count` (tarjetas).
 */
export function BoardScroller({
  children,
  label,
  className,
  mobileOnly = false,
}: {
  children: ReactNode
  /** Nombre del tablero para las etiquetas de las flechas. */
  label: string
  className?: string | undefined
  /** Solo se desplaza en móvil; a partir de `sm` no altera la disposición del tablero. */
  mobileOnly?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const pan = useRef<{ x: number; left: number; id: number } | null>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  const [panning, setPanning] = useState(false)
  const [columns, setColumns] = useState<BoardMinimapColumn[]>([])
  const [activeColumn, setActiveColumn] = useState(0)

  const updateEdges = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const start = el.scrollLeft <= 2
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))

    const elements = [...el.querySelectorAll<HTMLElement>(COLUMN)]
    const next = elements.map((column) => ({
      name: column.dataset['boardColumn'] ?? '',
      count: Number(column.dataset['boardCount'] ?? 0),
    }))
    setColumns((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    const box = el.getBoundingClientRect()
    const center = box.left + box.width / 2
    const distances = elements.map((column) => {
      const rect = column.getBoundingClientRect()
      return Math.abs(rect.left + rect.width / 2 - center)
    })
    setActiveColumn(Math.max(0, distances.indexOf(Math.min(...distances))))
  }, [])

  // Las tarjetas cambian de columna sin que cambie el tamaño del tablero.
  useEffect(updateEdges, [children, updateEdges])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateEdges)
    observer.observe(el)
    if (el.lastElementChild) observer.observe(el.lastElementChild)
    return () => observer.disconnect()
  }, [updateEdges])

  const scrollByColumn = (direction: 1 | -1) => {
    const el = scrollRef.current
    if (!el) return
    const column = el.querySelector<HTMLElement>(COLUMN)
    const step = column ? column.offsetWidth + 16 : el.clientWidth * 0.8
    el.scrollBy({ left: direction * step, behavior: 'smooth' })
  }

  const scrollToColumn = (index: number) => {
    const el = scrollRef.current
    const column = el?.querySelectorAll<HTMLElement>(COLUMN)[index]
    if (!el || !column) return
    const box = el.getBoundingClientRect()
    const rect = column.getBoundingClientRect()
    const left = rect.left + rect.width / 2 - (box.left + box.width / 2)
    el.scrollBy({ left, behavior: 'smooth' })
  }

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    if ((event.target as HTMLElement).closest(INTERACTIVE)) return
    const el = scrollRef.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    pan.current = { x: event.clientX, left: el.scrollLeft, id: event.pointerId }
    el.setPointerCapture?.(event.pointerId)
    setPanning(true)
  }
  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el || !pan.current) return
    el.scrollLeft = pan.current.left - (event.clientX - pan.current.x)
  }
  const endPan = () => {
    const el = scrollRef.current
    if (el && pan.current) el.releasePointerCapture?.(pan.current.id)
    pan.current = null
    setPanning(false)
  }

  const autoScrollWhileDragging = (event: DragEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const zone = 96
    if (event.clientX < rect.left + zone) el.scrollLeft -= 18
    else if (event.clientX > rect.right - zone) el.scrollLeft += 18
  }

  const scrollable = !(edges.start && edges.end)

  return (
    <div className={cn(mobileOnly && 'sm:contents!', className)}>
      <div
        ref={scrollRef}
        className={cn(
          'board-scroll overflow-x-auto md:pb-3',
          scrollable && columns.length > 1 && 'board-with-minimap',
          mobileOnly && 'sm:contents!',
          panning ? 'cursor-grabbing select-none' : scrollable && 'md:cursor-grab',
        )}
        onScroll={updateEdges}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onDragOver={autoScrollWhileDragging}
      >
        {children}
      </div>
      {scrollable ? (
        <div className="pointer-events-none sticky bottom-4 z-20 -mt-12 hidden justify-end gap-2 pr-2 md:flex!">
          <Button
            type="button"
            variant="outline"
            className="bg-card! pointer-events-auto size-10! rounded-full! shadow-md"
            size="icon"
            aria-label={`Ver columnas anteriores de ${label}`}
            disabled={edges.start}
            onClick={() => scrollByColumn(-1)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            className="bg-card! pointer-events-auto size-10! rounded-full! shadow-md"
            size="icon"
            aria-label={`Ver columnas siguientes de ${label}`}
            disabled={edges.end}
            onClick={() => scrollByColumn(1)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      {scrollable && columns.length > 1 ? (
        <div className="pointer-events-none sticky bottom-2 z-20 -mt-17 flex justify-center pb-2.5 md:hidden!">
          <BoardMinimap
            label={label}
            columns={columns}
            activeIndex={activeColumn}
            onSelect={scrollToColumn}
          />
        </div>
      ) : null}
    </div>
  )
}
