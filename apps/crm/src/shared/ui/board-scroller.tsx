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

const INTERACTIVE = 'article, button, a, input, select, textarea, label, [role="button"]'

/**
 * Contenedor horizontal para tableros kanban. En escritorio permite moverse con
 * flechas (una columna cada vez), arrastrando el fondo con el ratón y, mientras
 * se arrastra una tarjeta, desplazándose solo al acercarse a los bordes.
 */
export function BoardScroller({
  children,
  columnSelector,
  label,
  className,
}: {
  children: ReactNode
  /** Selector de una columna, para calcular el salto de las flechas. */
  columnSelector: string
  /** Nombre del tablero para las etiquetas de las flechas. */
  label: string
  className?: string | undefined
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const pan = useRef<{ x: number; left: number; id: number } | null>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  const [panning, setPanning] = useState(false)

  const updateEdges = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const start = el.scrollLeft <= 2
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    updateEdges()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateEdges)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [updateEdges])

  const scrollByColumn = (direction: 1 | -1) => {
    const el = scrollRef.current
    if (!el) return
    const column = el.querySelector<HTMLElement>(columnSelector)
    const step = column ? column.offsetWidth + 16 : el.clientWidth * 0.8
    el.scrollBy({ left: direction * step, behavior: 'smooth' })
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
    <div className={className}>
      <div
        ref={scrollRef}
        className={cn(
          'board-scroll overflow-x-auto pb-3',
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
    </div>
  )
}
