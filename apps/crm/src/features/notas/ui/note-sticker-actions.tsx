import { Pin, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useActualizarEstadoNota } from '@/features/notas'

import type { NotaInterna } from '../application/note-types'

const ICON_BUTTON =
  'focus-visible:ring-ring grid size-7 place-items-center rounded-md transition-colors outline-none hover:bg-black/10 focus-visible:ring-2 dark:hover:bg-white/15'

/**
 * Destacar y eliminar desde el propio post-it. Las notas no se borran de la base de
 * datos: eliminar las archiva, y se recuperan desde la página de Notas.
 */
export function NoteStickerActions({ note, firmId }: { note: NotaInterna; firmId: string }) {
  const update = useActualizarEstadoNota(firmId)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const pinLabel = note.destacada ? 'Quitar destacada' : 'Destacar nota'
  const title = note.titulo || 'Nota interna'
  const shortTitle = title.length > 80 ? `${title.slice(0, 80).trimEnd()}…` : title

  const run = async (input: Parameters<typeof update.mutateAsync>[0], success: string) => {
    try {
      await update.mutateAsync(input)
      toast.success(success)
      return true
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la nota.')
      return false
    }
  }

  return (
    <div className="-mt-1 -mr-1 flex shrink-0 gap-0.5">
      <button
        type="button"
        className={ICON_BUTTON}
        aria-label={pinLabel}
        aria-pressed={note.destacada}
        title={pinLabel}
        disabled={update.isPending}
        onClick={() =>
          void run(
            { noteId: note.id, highlighted: !note.destacada, eventType: 'highlighted' },
            note.destacada ? 'Se quitó la marca destacada.' : 'Nota destacada.',
          )
        }
      >
        <Pin className={`size-4 ${note.destacada ? 'fill-current' : ''}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={ICON_BUTTON}
        aria-label="Eliminar nota"
        title="Eliminar nota"
        disabled={update.isPending}
        onClick={() => setConfirmOpen(true)}
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!update.isPending) setConfirmOpen(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta nota?</AlertDialogTitle>
            <AlertDialogDescription>
              “{shortTitle}” dejará de verse aquí para todo el equipo. Podrás recuperarla en Notas →
              Archivadas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={update.isPending}>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={update.isPending}
              onClick={() =>
                void run(
                  { noteId: note.id, status: 'archived', eventType: 'archived' },
                  'Nota eliminada. Puedes recuperarla en Notas → Archivadas.',
                ).then((done) => {
                  if (done) setConfirmOpen(false)
                })
              }
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {update.isPending ? 'Eliminando…' : 'Eliminar nota'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
