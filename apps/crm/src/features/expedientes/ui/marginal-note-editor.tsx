import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  borradorCoincide,
  MARGINAL_NOTE_CONTENT_MAX,
  MARGINAL_NOTE_TITLE_MAX,
  mensajeErrorNotaMarginal,
  type BorradorNotaMarginal,
  type NotaMarginal,
} from '@/features/expedientes/application/marginal-notes'

/** Alta o edición de una nota. El borrador vive fuera para no perderlo al cerrar la hoja. */
export function MarginalNoteEditor({
  borrador,
  actual,
  documentos,
  pending,
  onChange,
  onCancel,
  onSave,
}: {
  borrador: BorradorNotaMarginal
  /** Versión guardada de esta nota, si existe. */
  actual: NotaMarginal | undefined
  documentos: Array<{ id: string; nombre: string }>
  pending: boolean
  onChange: (borrador: BorradorNotaMarginal) => void
  onCancel: () => void
  onSave: (versionEsperada: number) => Promise<unknown>
}) {
  const [failure, setFailure] = useState('')
  const coincide = actual ? borradorCoincide(borrador, actual) : false
  const conflicto =
    actual && !pending && !coincide && actual.version !== borrador.versionBase ? actual : undefined
  const origenId = borrador.documentoOrigenId

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    if (!borrador.titulo.trim() || !borrador.contenido.trim()) {
      setFailure('Escribe un título y el contenido de la nota.')
      return
    }
    // Sin cambios no se crea otra versión.
    if (coincide) {
      onCancel()
      return
    }
    setFailure('')
    try {
      await onSave(conflicto?.version ?? borrador.versionBase)
    } catch (error) {
      setFailure(mensajeErrorNotaMarginal(error))
    }
  }

  return (
    <form
      aria-label={borrador.versionBase ? 'Editar nota marginal' : 'Nueva nota marginal'}
      className="border-primary/40 space-y-4 rounded-lg border p-4"
      onSubmit={(event) => void submit(event)}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="marginal-note-title">Título</Label>
        <Input
          id="marginal-note-title"
          value={borrador.titulo}
          maxLength={MARGINAL_NOTE_TITLE_MAX}
          disabled={pending}
          required
          onChange={(event) => onChange({ ...borrador, titulo: event.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="marginal-note-content">Contenido</Label>
        <Textarea
          id="marginal-note-content"
          value={borrador.contenido}
          maxLength={MARGINAL_NOTE_CONTENT_MAX}
          rows={6}
          disabled={pending}
          required
          onChange={(event) => onChange({ ...borrador, contenido: event.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="marginal-note-source">Documento de origen (opcional)</Label>
        <select
          id="marginal-note-source"
          className="border-input bg-background focus-visible:ring-ring h-9 w-full min-w-0 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
          value={origenId ?? ''}
          disabled={pending}
          onChange={(event) =>
            onChange({ ...borrador, documentoOrigenId: event.target.value || null })
          }
        >
          <option value="">Sin documento</option>
          {origenId && !documentos.some((documento) => documento.id === origenId) ? (
            <option value={origenId}>Documento de origen actual</option>
          ) : null}
          {documentos.map((documento) => (
            <option key={documento.id} value={documento.id}>
              {documento.nombre}
            </option>
          ))}
        </select>
      </div>
      {conflicto ? (
        <div role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm font-medium text-amber-900">
            Esta nota ha cambiado mientras escribías. Así está guardada ahora:
          </p>
          <p className="text-sm font-medium break-words text-amber-900">{conflicto.titulo}</p>
          <p className="text-sm break-words whitespace-pre-wrap text-amber-900">
            {conflicto.contenido}
          </p>
          <p className="text-xs text-amber-900">
            Si guardas tu versión, la otra se conserva en el historial.
          </p>
        </div>
      ) : failure ? (
        <p role="alert" className="text-destructive text-sm">
          {failure}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Guardando…' : conflicto ? 'Guardar mi versión' : 'Guardar nota'}
        </Button>
      </div>
    </form>
  )
}
