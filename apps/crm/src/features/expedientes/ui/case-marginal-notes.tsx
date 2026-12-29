import { NotebookPen, Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  useDocumentosOrigenNotas,
  useGuardarNotaMarginal,
  useNotasMarginales,
} from '@/features/expedientes'
import {
  borradorSinCambios,
  puedeEditarNotaMarginal,
  type BorradorNotaMarginal,
} from '@/features/expedientes/application/marginal-notes'

import { MarginalNoteEditor } from './marginal-note-editor'
import { MarginalNoteItem } from './marginal-note-item'

/** Contador del resumen y hoja única con todas las notas marginales del expediente. */
export function CaseMarginalNotes({
  firmId,
  expedienteId,
  expedienteReferencia,
  currentUserId,
  memberRole,
  miembros,
  documentos,
}: {
  firmId: string
  expedienteId: string
  expedienteReferencia: string
  currentUserId: string | undefined
  memberRole: string | undefined
  miembros: Array<{ id: string; nombre: string }>
  /** Documentos vigentes que se pueden citar como fuente. */
  documentos: Array<{ id: string; nombre: string }>
}) {
  const [open, setOpen] = useState(false)
  const [borrador, setBorrador] = useState<BorradorNotaMarginal | null>(null)
  const notas = useNotasMarginales(firmId, expedienteId)
  const origenes = useDocumentosOrigenNotas(firmId, expedienteId, open)
  const guardar = useGuardarNotaMarginal(firmId)
  const lista = notas.data ?? []
  const editada = borrador ? lista.find((nota) => nota.id === borrador.notaId) : undefined
  const nombrePersona = (id: string) =>
    miembros.find((miembro) => miembro.id === id)?.nombre ?? 'Persona sin acceso actual'

  const openSheet = () => {
    setOpen(true)
    // Recoge las notas fijadas desde ChatGPT con el expediente ya abierto.
    if (!notas.isFetching) void notas.refetch()
  }
  const closeSheet = () => {
    setOpen(false)
    if (borrador && !guardar.isPending && borradorSinCambios(borrador, editada)) setBorrador(null)
  }
  const save = async (versionEsperada: number) => {
    if (!borrador) return
    await guardar.mutateAsync({
      expedienteId,
      notaId: borrador.notaId,
      versionEsperada,
      titulo: borrador.titulo,
      contenido: borrador.contenido,
      documentoOrigenId: borrador.documentoOrigenId,
    })
    setBorrador(null)
    toast.success('Nota marginal guardada.')
  }
  const editor = borrador ? (
    <MarginalNoteEditor
      key={borrador.notaId}
      borrador={borrador}
      actual={editada}
      documentos={documentos}
      pending={guardar.isPending}
      onChange={setBorrador}
      onCancel={() => setBorrador(null)}
      onSave={save}
    />
  ) : null
  const loadError = notas.isError ? (
    <p role="alert" className="text-sm">
      No se pudieron cargar las notas marginales.{' '}
      <button type="button" className="underline" onClick={() => void notas.refetch()}>
        Reintentar
      </button>
    </p>
  ) : null

  return (
    <section
      id="notas-marginales"
      aria-labelledby="notas-marginales-titulo"
      className="bg-card scroll-mt-4 space-y-2 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="notas-marginales-titulo"
          className="flex items-center gap-2 text-base font-semibold"
        >
          <NotebookPen className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          Notas marginales{notas.data ? ` (${lista.length})` : ''}
        </h2>
        <Button type="button" variant="outline" size="sm" onClick={openSheet}>
          Ver hoja
        </Button>
      </div>
      {notas.isPending ? (
        <output className="text-muted-foreground block text-sm">Cargando notas…</output>
      ) : null}
      {loadError}
      {borrador && !open ? (
        <p className="text-sm text-amber-700">Tienes una nota sin guardar en la hoja.</p>
      ) : null}
      <Dialog open={open} onOpenChange={(next) => !next && closeSheet()}>
        <DialogContent size="3xl">
          <DialogHeader>
            <DialogTitle>
              {!borrador
                ? 'Notas marginales'
                : borrador.versionBase
                  ? 'Editar nota marginal'
                  : 'Nueva nota marginal'}
            </DialogTitle>
            <DialogDescription>
              Expediente {expedienteReferencia}
              {notas.data ? ` · ${lista.length} ${lista.length === 1 ? 'nota' : 'notas'}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!borrador && notas.data ? (
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  setBorrador({
                    notaId: crypto.randomUUID(),
                    versionBase: 0,
                    titulo: '',
                    contenido: '',
                    documentoOrigenId: null,
                  })
                }
              >
                <Plus className="size-4" aria-hidden="true" /> Añadir nota
              </Button>
            ) : null}
            {editor}
            {notas.isPending ? (
              <output className="text-muted-foreground block text-sm">Cargando notas…</output>
            ) : null}
            {loadError}
            {notas.data && !lista.length && !borrador ? (
              <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
                Este expediente todavía no tiene notas marginales.
              </p>
            ) : null}
            {/* Mientras se escribe solo se ve el formulario. */}
            {(borrador ? [] : lista).map((nota) => (
              <MarginalNoteItem
                key={nota.id}
                firmId={firmId}
                nota={nota}
                origenes={{
                  documentos: origenes.data ?? [],
                  cargando: origenes.isPending,
                  error: origenes.isError,
                }}
                nombrePersona={nombrePersona}
                onEdit={
                  puedeEditarNotaMarginal(nota, currentUserId, memberRole)
                    ? () =>
                        setBorrador({
                          notaId: nota.id,
                          versionBase: nota.version,
                          titulo: nota.titulo,
                          contenido: nota.contenido,
                          documentoOrigenId: nota.documentoOrigenId,
                        })
                    : undefined
                }
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
