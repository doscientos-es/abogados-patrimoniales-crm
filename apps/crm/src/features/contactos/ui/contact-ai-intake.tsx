import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  LoaderCircle,
  Upload,
  X,
} from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { CONTACT_DOCUMENT_MIME } from '@/features/contactos'
import { cn } from '@/lib/utils'
import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'
import { LexiaIcon } from '@/shared/ui/lexia'

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

type ExtractedField = {
  id: string
  field: string
  label: string
  value: string
  excerpt: string
  source: string
}

type ExtractionResult = { fields?: Omit<ExtractedField, 'id' | 'source'>[]; error?: string }

function mimeFor(file: File) {
  if (['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return file.type
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXTENSION[extension]
}

async function asBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}

export function ContactAIIntake({
  firmId,
  onApply,
}: {
  firmId: string
  onApply: (values: Record<string, string>, documents: File[]) => void
}) {
  const proposalId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<'upload' | 'review'>('upload')
  const [attachDocuments, setAttachDocuments] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [fields, setFields] = useState<ExtractedField[]>([])
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [documents, setDocuments] = useState<File[]>([])

  const changeOpen = (nextOpen: boolean) => {
    if (!nextOpen && processing) return
    setOpen(nextOpen)
    if (!nextOpen) {
      setStep('upload')
      setAttachDocuments(true)
      setFields([])
      setSelected(new Set())
      setDocuments([])
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const readFiles = async (files: FileList | null) => {
    if (!files?.length) return
    if (files.length > 5) {
      toast.error('Puedes procesar como máximo 5 documentos a la vez.')
      if (fileInput.current) fileInput.current.value = ''
      return
    }
    const client = getSupabaseBrowserClient()
    if (!client) {
      toast.error('El servicio de documentos no está disponible.')
      return
    }
    setProcessing(true)
    let readCount = 0
    let nextFields = [...fields]
    for (const file of Array.from(files)) {
      const mime = mimeFor(file)
      if (!mime) {
        toast.error(`${file.name}: formato no admitido. Usa un PDF o una imagen JPG, PNG o WEBP.`)
        continue
      }
      if (!file.size || file.size > 4 * 1024 * 1024) {
        toast.error(`${file.name}: el tamaño máximo es 4 MB.`)
        continue
      }
      try {
        const { data, error } = await client.functions.invoke<ExtractionResult>(
          'extract-contact-document',
          { body: { firmId, document: { name: file.name, mime, data: await asBase64(file) } } },
        )
        if (error) {
          let message = data?.error || error.message || 'No se ha podido leer el documento.'
          const context = 'context' in error ? error.context : null
          if (context instanceof Response) {
            try {
              const payload = (await context.clone().json()) as { error?: unknown }
              if (typeof payload.error === 'string') message = payload.error
            } catch {
              // Keep the client-side error message when the response has no JSON body.
            }
          }
          throw new Error(message)
        }
        const document =
          file.type === mime
            ? file
            : new File([file], file.name, { type: mime, lastModified: file.lastModified })
        setDocuments((current) => [...current, document])
        readCount += 1
        const extracted = (data?.fields ?? []).flatMap((item, index) => {
          if (
            typeof item.field !== 'string' ||
            typeof item.label !== 'string' ||
            typeof item.value !== 'string' ||
            !item.value.trim()
          )
            return []
          return [
            { ...item, id: `${file.name}-${crypto.randomUUID()}-${index}`, source: file.name },
          ]
        })
        const replacedIds = new Set(
          nextFields
            .filter((item) => extracted.some((entry) => entry.field === item.field))
            .map((item) => item.id),
        )
        nextFields = [
          ...nextFields.filter((item) => !extracted.some((entry) => entry.field === item.field)),
          ...extracted,
        ]
        setFields(nextFields)
        setSelected((current) => {
          const next = new Set(current)
          for (const id of replacedIds) next.delete(id)
          for (const item of extracted) next.add(item.id)
          return next
        })
        toast.success(
          extracted.length
            ? `${file.name}: lectura completada.`
            : `${file.name}: no se encontraron datos del contacto.`,
        )
      } catch (error) {
        toast.error(error instanceof Error ? error.message : `No se ha podido leer ${file.name}.`)
      }
    }
    setProcessing(false)
    if (fileInput.current) fileInput.current.value = ''
    if (readCount) setStep('review')
  }

  const toggleField = (field: ExtractedField) => {
    setSelected((current) => {
      const next = new Set(current)
      const competing = fields.filter((item) => item.field === field.field)
      for (const item of competing) next.delete(item.id)
      if (!current.has(field.id)) next.add(field.id)
      return next
    })
  }

  const applySelected = () => {
    const values = Object.fromEntries(
      fields.filter((field) => selected.has(field.id)).map((field) => [field.field, field.value]),
    )
    if (!Object.keys(values).length && !(attachDocuments && documents.length)) {
      toast.error('Selecciona al menos un dato o documento para trasladarlo al formulario.')
      return
    }
    if (attachDocuments && documents.some((file) => !CONTACT_DOCUMENT_MIME.includes(file.type))) {
      toast.error(
        'Los archivos WEBP no se pueden adjuntar. Usa PDF, JPG o PNG, o desmarca la opción de adjuntar.',
      )
      return
    }
    onApply(values, attachDocuments ? documents : [])
    toast.success('Datos y documentos preparados. Revísalos antes de guardar.')
    changeOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="lg"
          className="h-10 gap-2 rounded-lg px-4 text-[15px] shadow-sm"
        >
          <LexiaIcon className="size-4.5" /> Dar de alta con LEXIA
        </Button>
      </DialogTrigger>
      <DialogContent
        size="sm"
        className={cn(
          'flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0',
          'sm:max-w-sm',
        )}
      >
        <DialogHeader className="shrink-0 space-y-3 border-b px-5 py-4 pr-12 text-left">
          <DialogTitle className="text-base font-semibold tracking-normal normal-case">
            Datos del contacto
          </DialogTitle>
          <ol className="flex items-center gap-2 text-xs" aria-label="Pasos">
            {(
              [
                ['upload', 'Subir documento'],
                ['review', 'Comprobar datos'],
              ] as const
            ).map(([key, label], index) => {
              const current = step === key
              const done = step === 'review' && key === 'upload'
              return (
                <li
                  key={key}
                  className="flex items-center gap-2"
                  aria-current={current ? 'step' : undefined}
                >
                  {index > 0 ? <span className="bg-border h-px w-6" aria-hidden="true" /> : null}
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full text-[11px] font-semibold',
                      current
                        ? 'bg-primary text-primary-foreground'
                        : done
                          ? 'bg-success/15 text-success'
                          : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {done ? <Check className="size-3" aria-hidden="true" /> : index + 1}
                  </span>
                  <span
                    className={cn(
                      current ? 'text-foreground font-medium' : 'text-muted-foreground',
                    )}
                  >
                    {label}
                  </span>
                </li>
              )
            })}
          </ol>
        </DialogHeader>

        <input
          ref={fileInput}
          aria-label="Seleccionar documentos PDF o imágenes"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
          multiple
          className="sr-only"
          onChange={(event) => void readFiles(event.currentTarget.files)}
        />

        {step === 'upload' ? (
          <section
            className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
            aria-label="Carga de documentos"
          >
            <div
              className={cn(
                'flex flex-col items-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors',
                dragging ? 'border-primary bg-primary/5' : 'bg-muted/30 border-border',
              )}
              aria-live="polite"
              data-testid="lexia-dropzone"
              onDragEnter={(event) => {
                event.preventDefault()
                if (!processing) setDragging(true)
              }}
              onDragOver={(event) => {
                event.preventDefault()
                event.dataTransfer.dropEffect = processing ? 'none' : 'copy'
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setDragging(false)
              }}
              onDrop={(event) => {
                event.preventDefault()
                setDragging(false)
                if (!processing) void readFiles(event.dataTransfer.files)
              }}
            >
              <span className="bg-background text-primary mb-3 flex h-11 w-11 items-center justify-center rounded-xl border shadow-sm">
                {processing ? (
                  <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
              <p className="text-sm font-semibold">
                {processing
                  ? 'LEXIA está leyendo los documentos…'
                  : dragging
                    ? 'Suelta el archivo aquí'
                    : 'Sube una imagen o PDF del documento'}
              </p>
              <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                {processing
                  ? 'Esto puede tardar unos segundos.'
                  : 'Arrastra aquí el DNI, NIE o escritura, o selecciónalo · PDF, JPG, PNG o WEBP · hasta 4 MB'}
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-4"
                disabled={processing}
                onClick={() => fileInput.current?.click()}
              >
                {processing ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-4 w-4" aria-hidden="true" />
                )}
                {processing ? 'Leyendo documentos…' : 'Añadir PDF o imagen'}
              </Button>
            </div>

            {documents.length ? <DocumentList documents={documents} /> : null}
            <AttachDocumentsOption checked={attachDocuments} onChange={setAttachDocuments} />
          </section>
        ) : (
          <section
            aria-label="Datos propuestos"
            className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground text-sm">
                Marca los datos que quieres trasladar a la ficha.
              </p>
              <span
                className="bg-background text-muted-foreground rounded-full border px-2.5 py-0.5 text-xs font-medium"
                aria-live="polite"
              >
                {selected.size} {selected.size === 1 ? 'seleccionado' : 'seleccionados'}
              </span>
            </div>
            {fields.length ? (
              <div className="grid gap-2" aria-label="Propuestas encontradas">
                {fields.map((field, index) => (
                  <div
                    key={field.id}
                    className={cn(
                      'grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 rounded-lg border p-2.5 text-sm transition-colors',
                      selected.has(field.id)
                        ? 'border-primary/30 bg-primary/5'
                        : 'bg-background hover:border-primary/30',
                    )}
                  >
                    <label
                      className="contents"
                      aria-labelledby={`${proposalId}-label-${index} ${proposalId}-value-${index}`}
                    >
                      <input
                        type="checkbox"
                        aria-labelledby={`${proposalId}-label-${index} ${proposalId}-value-${index}`}
                        checked={selected.has(field.id)}
                        onChange={() => toggleField(field)}
                        className="border-input accent-primary mt-0.5 h-4 w-4 rounded"
                      />
                      <span className="min-w-0 cursor-pointer">
                        <span
                          id={`${proposalId}-label-${index}`}
                          className="text-muted-foreground block text-xs font-medium"
                        >
                          {field.label}
                        </span>
                        <span
                          id={`${proposalId}-value-${index}`}
                          className="text-foreground block text-sm leading-snug font-semibold break-words"
                        >
                          {field.value}
                        </span>
                        <span
                          className="text-muted-foreground block truncate text-[11px]"
                          title={
                            field.excerpt ? `«${field.excerpt}» · ${field.source}` : field.source
                          }
                        >
                          {field.excerpt ? `«${field.excerpt}» · ` : ''}
                          {field.source}
                        </span>
                      </span>
                    </label>
                    <button
                      type="button"
                      aria-label={`Quitar propuesta de ${field.label}`}
                      className="text-muted-foreground hover:bg-muted hover:text-foreground self-start rounded-md p-1 transition-colors"
                      onClick={() => {
                        setFields((current) => current.filter((item) => item.id !== field.id))
                        setSelected(
                          (current) => new Set([...current].filter((id) => id !== field.id)),
                        )
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="bg-muted/20 flex flex-col items-center justify-center rounded-xl border px-6 py-8 text-center"
                aria-live="polite"
              >
                <LexiaIcon className="text-primary mb-2 h-5 w-5" />
                <p className="text-sm font-semibold">No hay datos propuestos</p>
                <p className="text-muted-foreground mt-1 max-w-sm text-xs leading-relaxed">
                  Vuelve para añadir otro documento o adjunta los archivos leídos.
                </p>
              </div>
            )}
            <DocumentList documents={documents} />
            <AttachDocumentsOption checked={attachDocuments} onChange={setAttachDocuments} />
          </section>
        )}

        <DialogFooter className="bg-background sticky bottom-0 mx-0 mb-0 shrink-0 border-t px-5 py-3">
          {step === 'upload' ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={processing}
                onClick={() => changeOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={processing || !documents.length}
                onClick={() => setStep('review')}
              >
                Comprobar datos <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="mr-auto"
                onClick={() => setStep('upload')}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver
              </Button>
              <Button
                type="button"
                disabled={!selected.size && !(attachDocuments && documents.length)}
                onClick={applySelected}
              >
                Aplicar datos confirmados
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DocumentList({ documents }: { documents: File[] }) {
  if (!documents.length) return null
  return (
    <div className="space-y-1.5" aria-label="Documentos procesados">
      <p className="text-muted-foreground text-xs font-medium">
        Documentos leídos · {documents.length}
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {documents.map((document, index) => (
          <li
            key={`${document.name}-${index}`}
            className="bg-muted/40 flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
          >
            <FileText className="text-muted-foreground h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate" title={document.name}>
              {document.name}
            </span>
            <CheckCircle2
              className="text-success h-3.5 w-3.5 shrink-0"
              aria-label="Lectura completada"
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function AttachDocumentsOption({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="accent-primary h-4 w-4 shrink-0"
        />
        Adjuntar los documentos a la ficha
      </label>
      <p className="text-muted-foreground mt-0.5 pl-6.5 text-xs">
        Se guardan al crear el contacto. Solo PDF, JPG o PNG.
      </p>
    </div>
  )
}
