import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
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
import { caseDocumentUrl, openCaseDocument } from '@/features/expedientes'
import type { DocumentoOrigen } from '@/features/expedientes/application/marginal-notes'
import { errorMessage } from '@/shared/lib/error-message'

/** Vista previa de una imagen o un PDF; el navegador no puede mostrar Word ni Excel. */
export function CaseDocumentPreview({
  documento,
  onClose,
}: {
  documento: DocumentoOrigen
  onClose: () => void
}) {
  const [failed, setFailed] = useState(false)
  const image = documento.mimeType.startsWith('image/')
  const pdf = documento.mimeType === 'application/pdf'
  // Sin caché ni recargas: el enlace caduca, y renovarlo reiniciaría la lectura del PDF.
  const url = useQuery({
    queryKey: ['case-document-preview', documento.storagePath],
    enabled: image || pdf,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: () => caseDocumentUrl(documento.storagePath, 300),
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="4xl">
        <DialogHeader>
          <DialogTitle>Vista previa</DialogTitle>
          <DialogDescription className="break-words">{documento.nombre}</DialogDescription>
        </DialogHeader>
        {!image && !pdf ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
            Este tipo de archivo no se puede ver aquí. Ábrelo para consultarlo.
          </p>
        ) : url.isError || failed ? (
          <p role="alert" className="text-sm">
            No se pudo cargar la vista previa.{' '}
            <button
              type="button"
              className="underline"
              onClick={() => {
                setFailed(false)
                void url.refetch()
              }}
            >
              Reintentar
            </button>
          </p>
        ) : !url.data || url.isFetching ? (
          <output className="text-muted-foreground block text-sm">Cargando documento…</output>
        ) : image ? (
          <img
            src={url.data}
            alt={documento.nombre}
            className="mx-auto max-h-[65dvh] max-w-full rounded-md object-contain"
            onError={() => setFailed(true)}
          />
        ) : (
          <iframe
            src={url.data}
            title={documento.nombre}
            className="h-[65dvh] w-full rounded-md border"
          />
        )}
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              openCaseDocument({ storagePath: documento.storagePath }).catch((error: unknown) =>
                toast.error(errorMessage(error, 'No se pudo abrir el documento.')),
              )
            }}
          >
            <ExternalLink className="size-4" aria-hidden="true" /> Abrir en otra pestaña
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
