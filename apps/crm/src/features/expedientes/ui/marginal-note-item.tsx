import { Eye, FileText, History, Pencil } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useVersionesNotaMarginal } from '@/features/expedientes'
import type {
  DocumentoOrigen,
  NotaMarginal,
} from '@/features/expedientes/application/marginal-notes'

import { CaseDocumentPreview } from './case-document-preview'

export type OrigenesNotas = {
  documentos: DocumentoOrigen[]
  cargando: boolean
  error: boolean
}

export function MarginalNoteItem({
  firmId,
  nota,
  origenes,
  nombrePersona,
  onEdit,
}: {
  firmId: string
  nota: NotaMarginal
  origenes: OrigenesNotas
  nombrePersona: (id: string) => string
  /** Ausente si el usuario no puede editar esta nota. */
  onEdit?: (() => void) | undefined
}) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyId = useId()
  return (
    <article aria-label={nota.titulo} className="space-y-3 rounded-lg border p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold break-words">{nota.titulo}</h3>
        {onEdit ? (
          <Button type="button" variant="outline" size="sm" onClick={onEdit}>
            <Pencil className="size-4" aria-hidden="true" /> Editar
          </Button>
        ) : null}
      </header>
      <p className="text-sm leading-6 break-words whitespace-pre-wrap">{nota.contenido}</p>
      <NoteSource documentoId={nota.documentoOrigenId} origenes={origenes} />
      <p className="text-muted-foreground text-xs">
        {nombrePersona(nota.autorId)} · {formatMoment(nota.creadaEn)}
        {nota.version > 1
          ? ` · Editada por ${nombrePersona(nota.modificadaPorId)} el ${formatMoment(nota.modificadaEn)}`
          : ''}
      </p>
      {nota.version > 1 ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={historyOpen}
            aria-controls={historyOpen ? historyId : undefined}
            onClick={() => setHistoryOpen((open) => !open)}
          >
            <History className="size-4" aria-hidden="true" />
            {historyOpen ? 'Ocultar historial' : 'Ver historial'}
          </Button>
          {historyOpen ? (
            <div id={historyId}>
              <NoteHistory
                firmId={firmId}
                nota={nota}
                origenes={origenes}
                nombrePersona={nombrePersona}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  )
}

function NoteHistory({
  firmId,
  nota,
  origenes,
  nombrePersona,
}: {
  firmId: string
  nota: NotaMarginal
  origenes: OrigenesNotas
  nombrePersona: (id: string) => string
}) {
  const versiones = useVersionesNotaMarginal(firmId, nota.expedienteId, nota.id, true)
  if (versiones.isPending)
    return <output className="text-muted-foreground text-sm">Cargando historial…</output>
  if (versiones.isError)
    return (
      <p role="alert" className="text-sm">
        No se pudo cargar el historial.{' '}
        <button type="button" className="underline" onClick={() => void versiones.refetch()}>
          Reintentar
        </button>
      </p>
    )
  return (
    <ol aria-label={`Versiones anteriores de ${nota.titulo}`} className="space-y-4 border-l-2 pl-4">
      {versiones.data
        .filter((version) => version.version < nota.version)
        .map((version) => (
          <li key={version.version} className="space-y-1.5">
            <p className="text-muted-foreground text-xs">
              Versión {version.version} · {nombrePersona(version.modificadaPorId)} ·{' '}
              {formatMoment(version.modificadaEn)}
            </p>
            <p className="text-sm font-medium break-words">{version.titulo}</p>
            <p className="text-sm break-words whitespace-pre-wrap">{version.contenido}</p>
            <NoteSource documentoId={version.documentoOrigenId} origenes={origenes} />
          </li>
        ))}
    </ol>
  )
}

function NoteSource({
  documentoId,
  origenes,
}: {
  documentoId: string | null
  origenes: OrigenesNotas
}) {
  const [previewOpen, setPreviewOpen] = useState(false)
  if (!documentoId) return null
  const documento = origenes.documentos.find((item) => item.id === documentoId)
  if (!documento)
    return (
      <p className="text-muted-foreground text-xs">
        {origenes.cargando
          ? 'Cargando documento de origen…'
          : origenes.error
            ? 'No se pudo cargar el documento de origen.'
            : 'Documento de origen no disponible.'}
      </p>
    )
  return (
    <div className="flex max-w-full items-center gap-1">
      <p className="flex min-w-0 items-start gap-1.5 text-xs">
        <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">Fuente: {documento.nombre}</span>
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="shrink-0"
        aria-label={`Ver documento ${documento.nombre}`}
        onClick={() => setPreviewOpen(true)}
      >
        <Eye className="size-4" aria-hidden="true" />
      </Button>
      {previewOpen ? (
        <CaseDocumentPreview documento={documento} onClose={() => setPreviewOpen(false)} />
      ) : null}
    </div>
  )
}

function formatMoment(value: string) {
  return new Date(value).toLocaleString('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Madrid',
  })
}
