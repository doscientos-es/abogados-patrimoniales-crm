import { Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  courtLabel,
  searchCourts,
  type CourtOption,
} from '@/features/configuracion/application/judicial-courts'
import {
  JUDICIAL_PHASES,
  type GuardarInstanciaInput,
  type InstanciaJudicial,
} from '@/features/expedientes/application/judicial-instances'
import { errorMessage } from '@/shared/lib/error-message'

const selectClass =
  'border-input bg-background h-9 w-full rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** Alta o edición de una instancia: fase, órgano del catálogo, referencia y NIG (texto libre). */
export function CaseJudicialInstanceDialog({
  open,
  editing,
  courts,
  hasCurrent,
  pending,
  onClose,
  onSubmit,
}: {
  open: boolean
  editing: InstanciaJudicial | null
  courts: CourtOption[]
  hasCurrent: boolean
  pending: boolean
  onClose: () => void
  onSubmit: (
    values: Omit<GuardarInstanciaInput, 'expedienteId' | 'instanciaId'>,
  ) => Promise<unknown>
}) {
  const [fase, setFase] = useState<string>(JUDICIAL_PHASES[0])
  const [court, setCourt] = useState<CourtOption | null>(null)
  const [query, setQuery] = useState('')
  const [reference, setReference] = useState('')
  const [nig, setNig] = useState('')
  const [makeCurrent, setMakeCurrent] = useState(false)
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!open) return
    setFase(editing?.fase ?? JUDICIAL_PHASES[0])
    setCourt(courts.find((c) => c.id === editing?.juzgadoId) ?? null)
    setQuery('')
    setReference(editing?.referenciaProcedimiento ?? '')
    setNig(editing?.nig ?? '')
    setMakeCurrent(false)
    setFailure('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const results = useMemo(
    () => (query.trim() ? searchCourts(courts, query).slice(0, 8) : []),
    [courts, query],
  )
  const phases = Array.from(new Set<string>([...JUDICIAL_PHASES, fase]))
  const submit = async () => {
    setFailure('')
    try {
      await onSubmit({
        juzgadoId: court?.id ?? null,
        fase,
        referenciaProcedimiento: reference,
        nig,
        hacerVigente: makeCurrent,
      })
      onClose()
    } catch (error) {
      setFailure(errorMessage(error, 'No se pudo guardar la instancia.'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar instancia' : 'Añadir instancia'}</DialogTitle>
          <DialogDescription>
            Fase y órgano de esta instancia. La primera que se añade queda como actual.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="inst-fase">Fase</Label>
            <select
              id="inst-fase"
              className={selectClass}
              value={fase}
              onChange={(e) => setFase(e.target.value)}
            >
              {phases.map((phase) => (
                <option key={phase}>{phase}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="inst-court">Órgano judicial</Label>
            {court ? (
              <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span className="min-w-0 break-words">{courtLabel(court)}</span>
                <Button variant="ghost" size="sm" onClick={() => setCourt(null)}>
                  Cambiar
                </Button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                  />
                  <Input
                    id="inst-court"
                    aria-controls="inst-court-results"
                    className="!pl-10"
                    placeholder="Buscar por denominación, denominación anterior o código"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                {query.trim() ? (
                  <div
                    id="inst-court-results"
                    className="max-h-56 overflow-y-auto rounded-md border"
                  >
                    {results.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="hover:bg-muted focus-visible:bg-muted focus-visible:outline-ring block w-full border-b px-3 py-2 text-left text-sm last:border-b-0"
                        onClick={() => setCourt(c)}
                      >
                        <span className="font-medium">{c.nombre}</span>
                        <span className="text-muted-foreground block text-xs">
                          {[c.partido, c.territorio, c.codigo].filter(Boolean).join(' · ')}
                        </span>
                        {c.nombreAnterior ? (
                          <span className="text-foreground/70 block text-xs">
                            Antes: {c.nombreAnterior}
                          </span>
                        ) : null}
                      </button>
                    ))}
                    {!results.length ? (
                      <p className="text-muted-foreground px-3 py-2 text-sm">Sin coincidencias.</p>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="inst-ref">Procedimiento (tipo y número)</Label>
              <Input
                id="inst-ref"
                value={reference}
                maxLength={120}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="inst-nig">NIG</Label>
              <Input
                id="inst-nig"
                value={nig}
                maxLength={60}
                onChange={(e) => setNig(e.target.value)}
              />
            </div>
          </div>
          {hasCurrent && !editing?.vigente ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={makeCurrent}
                onChange={(e) => setMakeCurrent(e.target.checked)}
              />
              Marcar como instancia actual
            </label>
          ) : null}
        </div>
        {failure ? (
          <p role="alert" className="text-destructive text-sm">
            {failure}
          </p>
        ) : null}
        <DialogFooter className="border-t-0">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={pending || !fase.trim()} onClick={() => void submit()}>
            {pending ? 'Guardando…' : 'Guardar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
