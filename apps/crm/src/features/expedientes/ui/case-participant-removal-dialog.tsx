import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { QuitarIntervinienteInput } from '@/features/expedientes/application/case-types'
import type { RemovalImpact } from '@/features/expedientes/application/participant-tree'

type Person = { id: string }

/**
 * Confirma la retirada de un interviniente. Si tiene profesionales o vínculos remitidos,
 * obliga a elegir qué hacer con ellos; cancelar no cambia nada.
 */
export function CaseParticipantRemovalDialog<T extends Person>({
  target,
  impact,
  nameOf,
  pending,
  onCancel,
  onConfirm,
}: {
  target: T | null
  impact: RemovalImpact<T>
  nameOf: (row: T) => string
  pending: boolean
  onCancel: () => void
  onConfirm: (
    choice: Pick<
      QuitarIntervinienteInput,
      'estrategiaHijos' | 'destinoPadreId' | 'retirarRemitidos'
    >,
  ) => void
}) {
  const [strategy, setStrategy] = useState<'retire' | 'move'>('retire')
  const [destination, setDestination] = useState('')
  const [retireLinked, setRetireLinked] = useState(false)
  useEffect(() => {
    setStrategy('retire')
    setDestination('')
    setRetireLinked(false)
  }, [target?.id])

  const hasChildren = impact.children.length > 0
  const canMove = hasChildren && impact.destinations.length > 0
  const linkedToRetire = strategy === 'move' ? [] : impact.linked
  const contactsToRetire =
    strategy === 'move' ? impact.contacts : [...impact.contacts, ...impact.contactsOfProfessionals]
  const blocked =
    (strategy === 'move' && hasChildren && !destination) ||
    (linkedToRetire.length > 0 && !retireLinked)

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>¿Quitar a {target ? nameOf(target) : ''} del expediente?</DialogTitle>
          <DialogDescription>
            Solo se retira su intervención en este expediente. La persona seguirá en Contactos y en
            los demás asuntos donde intervenga.
          </DialogDescription>
        </DialogHeader>
        {hasChildren ? (
          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-1 font-medium">
              Tiene{' '}
              {impact.children.length === 1
                ? 'un profesional'
                : `${impact.children.length} profesionales`}
              : {impact.children.map(nameOf).join(', ')}
            </legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="children-strategy"
                checked={strategy === 'retire'}
                onChange={() => setStrategy('retire')}
              />
              Retirarlos también
            </label>
            {canMove ? (
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="children-strategy"
                  checked={strategy === 'move'}
                  onChange={() => setStrategy('move')}
                />
                Moverlos a otra parte
              </label>
            ) : null}
            {strategy === 'move' ? (
              <select
                aria-label="Parte de destino"
                className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
              >
                <option value="">Selecciona la parte de destino…</option>
                {impact.destinations.map((row) => (
                  <option key={row.id} value={row.id}>
                    {nameOf(row)}
                  </option>
                ))}
              </select>
            ) : null}
          </fieldset>
        ) : null}
        {contactsToRetire.length ? (
          <p className="text-muted-foreground text-sm">
            También se retiran sus contactos asociados: {contactsToRetire.map(nameOf).join(', ')}.
          </p>
        ) : null}
        {linkedToRetire.length ? (
          <label className="border-warning/40 bg-warning/10 flex items-start gap-2 rounded-md border p-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={retireLinked}
              onChange={(event) => setRetireLinked(event.target.checked)}
            />
            <span>
              Hay vínculos remitidos a este profesional ({linkedToRetire.map(nameOf).join(', ')}).
              Confirmo que también se retiren.
            </span>
          </label>
        ) : null}
        <DialogFooter className="border-t-0">
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            disabled={pending || blocked}
            onClick={() =>
              onConfirm({
                estrategiaHijos: strategy,
                destinoPadreId: strategy === 'move' && hasChildren ? destination : null,
                retirarRemitidos: linkedToRetire.length > 0 && retireLinked,
              })
            }
          >
            Quitar del expediente
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
