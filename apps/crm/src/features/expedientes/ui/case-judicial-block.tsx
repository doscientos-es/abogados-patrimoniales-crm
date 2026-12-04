import { Pencil, Plus, Star, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { courtLabel, type CourtOption } from '@/features/configuracion/application/judicial-courts'
import {
  sortInstances,
  type GuardarInstanciaInput,
  type InstanciaJudicial,
} from '@/features/expedientes/application/judicial-instances'
import { errorMessage } from '@/shared/lib/error-message'

import { CaseJudicialInstanceDialog } from './case-judicial-instance-dialog'
import { IconAction } from './case-participants-groups'

/** Instancias judiciales del expediente. Solo se monta en expedientes de naturaleza Judicial. */
export function CaseJudicialBlock({
  expedienteId,
  instancias,
  juzgados,
  pending,
  onSave,
  onMakeCurrent,
  onRemove,
}: {
  expedienteId: string
  instancias: InstanciaJudicial[]
  juzgados: CourtOption[]
  pending: boolean
  onMakeCurrent: (id: string) => Promise<unknown>
  onSave: (input: GuardarInstanciaInput) => Promise<unknown>
  onRemove: (input: {
    expedienteId: string
    instanciaId: string
    reemplazoId: string | null
  }) => Promise<unknown>
}) {
  const [dialog, setDialog] = useState<{ editing: InstanciaJudicial | null } | null>(null)
  const [removing, setRemoving] = useState<InstanciaJudicial | null>(null)
  const [replacement, setReplacement] = useState('')
  const sorted = useMemo(() => sortInstances(instancias), [instancias])
  const courtsById = useMemo(() => new Map(juzgados.map((c) => [c.id, c])), [juzgados])
  const others = removing ? sorted.filter((i) => i.id !== removing.id) : []
  const needsReplacement = Boolean(removing?.vigente && others.length)

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action()
      toast.success(success)
      return true
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo completar la acción.'))
      return false
    }
  }
  const confirmRemove = async () => {
    if (!removing) return
    const removed = await run(
      () =>
        onRemove({
          expedienteId,
          instanciaId: removing.id,
          reemplazoId: needsReplacement ? replacement : null,
        }),
      'Instancia retirada. Se conserva en el histórico.',
    )
    if (removed) setRemoving(null)
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          Instancias judiciales
          <span className="text-muted-foreground ml-2 text-sm font-normal">{sorted.length}</span>
        </h2>
        <Button size="sm" disabled={pending} onClick={() => setDialog({ editing: null })}>
          <Plus className="size-4" /> Añadir instancia
        </Button>
      </div>
      {sorted.length ? (
        <ul className="divide-y rounded-lg border">
          {sorted.map((instance) => {
            const court = instance.juzgadoId ? courtsById.get(instance.juzgadoId) : undefined
            const detail = [
              instance.referenciaProcedimiento,
              instance.nig ? `NIG ${instance.nig}` : '',
            ].filter(Boolean)
            return (
              <li
                key={instance.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="min-w-0 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{instance.fase}</span>
                    {instance.vigente ? <Badge variant="secondary">Actual</Badge> : null}
                  </p>
                  <p className="text-muted-foreground break-words">{courtLabel(court)}</p>
                  {court?.nombreAnterior ? (
                    <p className="text-muted-foreground text-xs break-words">
                      Antes: {court.nombreAnterior}
                    </p>
                  ) : null}
                  {detail.length ? (
                    <p className="text-muted-foreground text-xs">{detail.join(' · ')}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-0.5">
                  {!instance.vigente ? (
                    <IconAction
                      label="Marcar como actual"
                      disabled={pending}
                      onClick={() =>
                        void run(() => onMakeCurrent(instance.id), 'Instancia actual actualizada.')
                      }
                    >
                      <Star className="size-4" />
                    </IconAction>
                  ) : null}
                  <IconAction
                    label="Editar instancia"
                    disabled={pending}
                    onClick={() => setDialog({ editing: instance })}
                  >
                    <Pencil className="size-4" />
                  </IconAction>
                  <IconAction
                    label="Quitar instancia"
                    disabled={pending}
                    onClick={() => {
                      setReplacement('')
                      setRemoving(instance)
                    }}
                  >
                    <X className="size-4" />
                  </IconAction>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground rounded-lg border px-4 py-6 text-center text-sm">
          Sin instancias. Añade la primera para indicar fase y órgano.
        </p>
      )}

      <CaseJudicialInstanceDialog
        open={dialog !== null}
        editing={dialog?.editing ?? null}
        courts={juzgados}
        hasCurrent={sorted.some((i) => i.vigente)}
        pending={pending}
        onClose={() => setDialog(null)}
        onSubmit={async (values) => {
          await onSave({ expedienteId, instanciaId: dialog?.editing?.id ?? null, ...values })
          toast.success('Instancia guardada.')
        }}
      />

      <Dialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open && !pending) setRemoving(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Quitar la instancia «{removing?.fase}»?</DialogTitle>
            <DialogDescription>
              {needsReplacement
                ? 'Es la instancia actual. Elige cuál ocupará su lugar.'
                : 'Dejará de aparecer en el resumen y se conservará en el historial.'}
            </DialogDescription>
          </DialogHeader>
          {needsReplacement ? (
            <label className="grid gap-1 text-sm">
              Nueva instancia actual
              <select
                className="border-input bg-background h-9 rounded-md border px-3"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                disabled={pending}
              >
                <option value="">Selecciona…</option>
                {others.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fase}
                    {i.referenciaProcedimiento ? ` · ${i.referenciaProcedimiento}` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setRemoving(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={pending || (needsReplacement && !replacement)}
              onClick={() => void confirmRemove()}
            >
              {pending ? 'Quitando…' : 'Quitar instancia'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
