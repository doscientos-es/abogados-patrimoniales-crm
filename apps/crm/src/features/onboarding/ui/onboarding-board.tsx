import { Link, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState, type DragEvent } from 'react'

import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BoardScroller } from '@/shared/ui/board-scroller'

import type { OnboardingPersistido } from '../application/onboarding-types'
import {
  COLUMNA_ONBOARDING_LABEL,
  HITOS_TABLERO,
  type ColumnaOnboarding,
  type EstadoHitoTablero,
  type resumenOnboarding,
} from '../application/onboarding-workflow'

type TarjetaTablero = {
  item: OnboardingPersistido
  cliente: string
  responsable: string | undefined
  resumen: ReturnType<typeof resumenOnboarding>
}

/** Hito al que puede arrastrarse una tarjeta: solo el siguiente del tablero. */
function siguienteHito(columna: ColumnaOnboarding): ColumnaOnboarding | undefined {
  const index = (HITOS_TABLERO as readonly ColumnaOnboarding[]).indexOf(columna)
  return index >= 0 ? HITOS_TABLERO[index + 1] : undefined
}

const ESTADO_LABEL: Record<EstadoHitoTablero, string> = {
  realizado: 'realizado',
  actual: 'siguiente paso',
  pendiente: 'sin completar',
  no_aplica: 'no aplica',
}

export function OnboardingBoard({
  tarjetas,
  loading,
  showCompleted,
  onCreateRequest,
}: {
  tarjetas: TarjetaTablero[]
  loading: boolean
  showCompleted: boolean
  /** Abre el alta de onboarding desde una columna vacía. */
  onCreateRequest?: (() => void) | undefined
}) {
  const [mostrarHistorico, setMostrarHistorico] = useState(false)
  const [arrastrada, setArrastrada] = useState<TarjetaTablero | null>(null)
  const navigate = useNavigate()
  const destino = arrastrada ? siguienteHito(arrastrada.resumen.columna) : undefined
  // Los hitos se completan registrando su dato (proforma, pago, RECIBÍ…), así que al
  // soltar la tarjeta en el siguiente se abre el onboarding para completar ese paso.
  const soltar = (event: DragEvent<HTMLElement>, columna: ColumnaOnboarding) => {
    event.preventDefault()
    const tarjeta = arrastrada
    setArrastrada(null)
    if (tarjeta && columna === destino)
      void navigate({ to: '/onboarding', search: { abrir: tarjeta.item.id } })
  }
  const porColumna = new Map<ColumnaOnboarding, TarjetaTablero[]>()
  for (const tarjeta of tarjetas) {
    const { columna } = tarjeta.resumen
    const grupo = porColumna.get(columna)
    if (grupo) grupo.push(tarjeta)
    else porColumna.set(columna, [tarjeta])
  }
  const historico = porColumna.get('completados') ?? []

  return (
    <>
      <section
        aria-label="Kanban de Onboarding"
        className="rounded-md xl:flex xl:flex-1 xl:flex-col"
      >
        <p id="onboarding-drag-help" className="sr-only">
          Arrastra un onboarding al siguiente hito para abrirlo y completar ese paso.
        </p>
        <BoardScroller label="Onboarding" mobileOnly>
          <div className="grid gap-3 max-sm:w-max max-sm:auto-cols-72 max-sm:grid-flow-col sm:grid-cols-2 lg:grid-cols-3 xl:flex-1 xl:grid-cols-5">
            {HITOS_TABLERO.map((columna) => (
              <ColumnaTablero
                key={columna}
                columna={columna}
                tarjetas={porColumna.get(columna) ?? []}
                loading={loading}
                onCreateRequest={onCreateRequest}
                arrastrandoId={arrastrada?.item.id}
                puedeSoltar={columna === destino}
                onDrop={soltar}
                onDragStart={setArrastrada}
                onDragEnd={() => setArrastrada(null)}
              />
            ))}
          </div>
        </BoardScroller>
      </section>
      {showCompleted && historico.length ? (
        <section className="mt-4 rounded-lg border" aria-label="Histórico de onboarding">
          <button
            type="button"
            aria-expanded={mostrarHistorico}
            onClick={() => setMostrarHistorico(!mostrarHistorico)}
            className="hover:bg-muted focus-visible:ring-ring flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left text-sm font-medium focus-visible:ring-2"
          >
            Completados
            <Badge variant="secondary">{historico.length}</Badge>
          </button>
          {mostrarHistorico ? (
            <div className="grid gap-3 border-t p-3 sm:grid-cols-2 lg:grid-cols-3">
              {historico.map((tarjeta) => (
                <TarjetaCompacta key={tarjeta.item.id} tarjeta={tarjeta} />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  )
}

function ColumnaTablero({
  columna,
  tarjetas,
  loading,
  onCreateRequest,
  arrastrandoId,
  puedeSoltar,
  onDrop,
  onDragStart,
  onDragEnd,
}: {
  columna: ColumnaOnboarding
  tarjetas: TarjetaTablero[]
  loading: boolean
  onCreateRequest?: (() => void) | undefined
  arrastrandoId: string | undefined
  puedeSoltar: boolean
  onDrop: (event: DragEvent<HTMLElement>, columna: ColumnaOnboarding) => void
  onDragStart: (tarjeta: TarjetaTablero) => void
  onDragEnd: () => void
}) {
  const nombre = COLUMNA_ONBOARDING_LABEL[columna]
  return (
    <section
      aria-label={nombre}
      data-board-column={nombre}
      data-board-count={tarjetas.length}
      className={cn(
        'bg-muted/40 min-w-0 rounded-lg border transition-colors',
        puedeSoltar && 'border-primary bg-primary/5 ring-primary/20 ring-2',
      )}
      onDragOver={(event) => {
        if (puedeSoltar) event.preventDefault()
      }}
      onDrop={(event) => onDrop(event, columna)}
    >
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <h2 className="text-sm font-semibold">{nombre}</h2>
        {tarjetas.length ? <Badge variant="secondary">{tarjetas.length}</Badge> : null}
      </header>
      <div className="space-y-2 p-2">
        {loading ? (
          <div aria-hidden="true" className="bg-card h-24 animate-pulse rounded-md border" />
        ) : null}
        {!loading && !tarjetas.length ? (
          onCreateRequest && !arrastrandoId ? (
            <button
              type="button"
              aria-label="Iniciar onboarding"
              onClick={onCreateRequest}
              className="group/empty text-muted-foreground border-border/60 hover:border-primary/50 hover:bg-card hover:text-primary focus-visible:ring-ring flex w-full items-center justify-center rounded-md border border-dashed px-2 py-6 text-xs transition-colors outline-none focus-visible:ring-2"
            >
              <span className="group-hover/empty:hidden! group-focus-visible/empty:hidden!">
                No hay onboardings en este hito
              </span>
              <span className="hidden items-center gap-1.5 font-medium group-hover/empty:inline-flex! group-focus-visible/empty:inline-flex!">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Iniciar onboarding
              </span>
            </button>
          ) : (
            <p className="text-muted-foreground px-2 py-4 text-xs">
              No hay onboardings en este hito
            </p>
          )
        ) : null}
        {tarjetas.map((tarjeta) => (
          <TarjetaCompacta
            key={tarjeta.item.id}
            tarjeta={tarjeta}
            arrastrando={arrastrandoId === tarjeta.item.id}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        ))}
      </div>
    </section>
  )
}

function TarjetaCompacta({
  tarjeta,
  arrastrando = false,
  onDragStart,
  onDragEnd,
}: {
  tarjeta: TarjetaTablero
  arrastrando?: boolean
  onDragStart?: ((tarjeta: TarjetaTablero) => void) | undefined
  onDragEnd?: (() => void) | undefined
}) {
  const { item, cliente, responsable, resumen } = tarjeta
  const arrastrable = Boolean(onDragStart && siguienteHito(resumen.columna))
  return (
    <article
      aria-label={item.referencia}
      aria-describedby={arrastrable ? 'onboarding-drag-help' : undefined}
      draggable={arrastrable}
      onDragStart={
        arrastrable
          ? (event) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', item.id)
              onDragStart?.(tarjeta)
            }
          : undefined
      }
      onDragEnd={onDragEnd}
      className={cn(
        'bg-card hover:border-primary/40 space-y-2 rounded-md border px-3 py-2.5 transition-colors',
        arrastrable && 'cursor-grab active:cursor-grabbing',
        arrastrando && 'opacity-50',
      )}
    >
      <div>
        <p className="text-muted-foreground text-xs">
          {item.referencia} · {cliente}
        </p>
        <h3 className="text-sm font-semibold break-words">{item.asunto}</h3>
        {responsable ? <p className="text-muted-foreground text-xs">{responsable}</p> : null}
      </div>
      <ProgresoOnboarding resumen={resumen} />
      {resumen.cobroPendiente ? (
        <Badge variant="outline" className="border-warning/60">
          Abierto sin provisión
        </Badge>
      ) : null}
      {resumen.siguiente ? <p className="text-sm">{resumen.siguiente}</p> : null}
      <Link
        to="/onboarding"
        search={{ abrir: item.id }}
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-full')}
        aria-label={`Abrir onboarding ${item.referencia}`}
      >
        Abrir onboarding
      </Link>
    </article>
  )
}

export function ProgresoOnboarding({ resumen }: { resumen: ReturnType<typeof resumenOnboarding> }) {
  return (
    <ol aria-label="Progreso del onboarding" className="grid grid-cols-5 gap-1">
      {HITOS_TABLERO.map((hito) => {
        const estado = resumen.hitos[hito]
        return (
          <li key={hito} aria-current={estado === 'actual' ? 'step' : undefined}>
            <span className="sr-only">
              {COLUMNA_ONBOARDING_LABEL[hito]}: {ESTADO_LABEL[estado]}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'block h-1.5 rounded-full',
                estado === 'realizado'
                  ? 'bg-success'
                  : estado === 'actual'
                    ? 'bg-primary'
                    : estado === 'no_aplica'
                      ? 'border-muted-foreground/30 border border-dashed'
                      : 'bg-muted-foreground/25',
              )}
            />
          </li>
        )
      })}
    </ol>
  )
}
