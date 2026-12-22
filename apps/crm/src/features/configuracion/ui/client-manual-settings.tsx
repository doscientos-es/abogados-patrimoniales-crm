import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { FIELD_LABEL } from '@/components/ui/field-styles'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getSupabaseBrowserClient, type ClientManualRow } from '@/shared/infrastructure/supabase'

import { renderClientManual } from '../application/client-manual'
import {
  CLIENT_MANUAL_PDF_BUCKET,
  downloadClientManualPdf,
  saveClientManualPdf,
  validateClientManualPdf,
} from '../application/client-manual-pdf'

const when = (date: string) => new Date(date).toLocaleDateString('es-ES')

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'No se pudo completar la operación.'
}

/** El título de la versión es el nombre del archivo, sin la extensión. */
function titleFromFile(file: File) {
  const name = file.name.replace(/\.pdf$/i, '').trim()
  return (name || 'Manual del cliente').slice(0, 120)
}

export function ClientManualSettings({
  firmId,
  canPublish,
}: {
  firmId: string
  canPublish: boolean
}) {
  const versions = useQuery({
    queryKey: ['client-manual', firmId],
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con el despacho.')
      const result = await client
        .from('crm_client_manual_versions')
        .select('*')
        .eq('firm_id', firmId)
        .order('version', { ascending: false })
        .limit(50)
      if (result.error) throw new Error(result.error.message)
      return result.data
    },
  })
  if (versions.isPending) return <p role="status">Cargando manual…</p>
  if (versions.isError)
    return (
      <div className="space-y-2">
        <p role="alert">No se pudo cargar el manual.</p>
        <Button variant="outline" onClick={() => void versions.refetch()}>
          Reintentar
        </Button>
      </div>
    )
  return (
    <ManualView key={firmId} firmId={firmId} versions={versions.data} canPublish={canPublish} />
  )
}

function ManualView({
  firmId,
  versions,
  canPublish,
}: {
  firmId: string
  versions: ClientManualRow[]
  canPublish: boolean
}) {
  const id = useId()
  const latest = versions[0]
  const [baseVersion, setBaseVersion] = useState(latest?.version ?? 0)
  const [selected, setSelected] = useState<number | null>(null)
  const [pdf, setPdf] = useState<File | null>(null)
  const [uploaded, setUploaded] = useState<{ file: File; path: string } | null>(null)
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const queryClient = useQueryClient()
  const publish = useMutation({
    mutationFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con el despacho.')
      if (!pdf) throw new Error('Selecciona el PDF que quieres publicar.')
      await validateClientManualPdf(pdf)
      let path = uploaded?.file === pdf ? uploaded.path : null
      if (!path) {
        path = `${firmId}/${crypto.randomUUID()}.pdf`
        const result = await client.storage
          .from(CLIENT_MANUAL_PDF_BUCKET)
          .upload(path, pdf, { contentType: 'application/pdf', upsert: false })
        if (result.error) throw new Error('No se pudo subir el PDF. Inténtalo de nuevo.')
        setUploaded({ file: pdf, path })
      }
      const result = await client.rpc('crm_publish_client_manual_pdf', {
        target_firm_id: firmId,
        expected_version: baseVersion,
        new_title: titleFromFile(pdf),
        new_pdf_path: path,
      })
      if (result.error) throw new Error(result.error.message)
      return result.data
    },
    onSuccess: async (saved) => {
      setBaseVersion(saved.version)
      setPdf(null)
      setUploaded(null)
      setSelected(saved.version)
      setNotice(`Versión ${saved.version} publicada.`)
      await queryClient.invalidateQueries({ queryKey: ['client-manual', firmId] })
    },
  })

  const historic = versions.find((version) => version.version === selected)
  const visible = historic ?? latest ?? null
  const publishedPdf = historic?.pdf_path ?? latest?.pdf_path ?? null
  const isDraftPreview = canPublish && !historic && selected === null && Boolean(pdf)
  // Solo para previsualizar versiones antiguas publicadas como texto.
  const previewValues = {
    cliente: 'Cliente de ejemplo',
    asunto: 'Asunto de ejemplo',
    referencia: 'ONB-EJEMPLO',
    abogado_asignado: 'Abogada de ejemplo',
    telefono_despacho: visible?.office_phone ?? '',
    email_despacho: visible?.office_email ?? '',
  }

  async function openPublishedPdf(path: string, title: string) {
    setReading(true)
    setReadError('')
    try {
      await downloadClientManualPdf(path, title)
    } catch (reason) {
      setReadError(errorText(reason))
    } finally {
      setReading(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (publish.isPending) return
    setError('')
    setNotice('')
    try {
      await publish.mutateAsync()
    } catch (reason) {
      setError(errorText(reason))
    }
  }

  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {canPublish ? (
        <Card>
          <CardHeader>
            <CardTitle>{latest ? 'Publicar nuevo PDF' : 'Adjuntar manual del cliente'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(event) => void submit(event)} className="space-y-3">
              <div>
                <Label htmlFor={`${id}-pdf`} className={FIELD_LABEL}>
                  Manual en PDF
                </Label>
                <Input
                  id={`${id}-pdf`}
                  type="file"
                  accept=".pdf,application/pdf"
                  required
                  onChange={(event) => {
                    setPdf(event.target.files?.[0] ?? null)
                    setSelected(null)
                    setReadError('')
                  }}
                />
                <p className="text-muted-foreground text-xs">
                  Máximo 10 MB. Se conserva el documento tal como lo subes.
                </p>
              </div>
              {pdf ? <p className="text-sm">Archivo seleccionado: {pdf.name}</p> : null}
              {error ? (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
              {notice ? (
                <p role="status" className="text-sm">
                  {notice}
                </p>
              ) : null}
              {latest && latest.version !== baseVersion ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setBaseVersion(latest.version)
                    setNotice('Se ha actualizado la versión de referencia sin borrar tus cambios.')
                  }}
                >
                  Revisar y publicar sobre v{latest.version}
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={
                  publish.isPending || !pdf || (latest ? latest.version !== baseVersion : false)
                }
              >
                {publish.isPending ? 'Publicando…' : 'Publicar PDF'}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Vista previa</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {versions.length ? (
            <div className="space-y-1">
              <Label htmlFor={`${id}-version`} className={FIELD_LABEL}>
                Versión
              </Label>
              <select
                id={`${id}-version`}
                value={selected ?? ''}
                className="border-input bg-background w-full rounded-md border p-2 text-sm"
                onChange={(event) =>
                  setSelected(event.target.value ? Number(event.target.value) : null)
                }
              >
                <option value="">Última publicada</option>
                {versions.map((version) => (
                  <option key={version.version} value={version.version}>
                    v{version.version} · {when(version.created_at)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {isDraftPreview && pdf ? (
            <div className="space-y-2">
              <p>{pdf.name}</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setReadError('')
                  void validateClientManualPdf(pdf)
                    .then(() => saveClientManualPdf(pdf, titleFromFile(pdf)))
                    .catch((reason: unknown) => setReadError(errorText(reason)))
                }}
              >
                Descargar borrador
              </Button>
            </div>
          ) : visible && publishedPdf ? (
            <div className="space-y-2">
              <dl className="space-y-1 text-sm">
                <div>
                  <dt className="text-muted-foreground inline">Nombre: </dt>
                  <dd className="inline font-medium break-words">{visible.title}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Versión: </dt>
                  <dd className="inline">v{visible.version}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Publicado: </dt>
                  <dd className="inline">{when(visible.created_at)}</dd>
                </div>
              </dl>
              <Button
                type="button"
                variant="outline"
                disabled={reading}
                onClick={() => void openPublishedPdf(publishedPdf, visible.title)}
              >
                {reading ? 'Descargando…' : 'Descargar PDF'}
              </Button>
            </div>
          ) : visible ? (
            <article className="space-y-3">
              <dl className="space-y-1 text-sm">
                <div>
                  <dt className="text-muted-foreground inline">Nombre: </dt>
                  <dd className="inline font-medium break-words">
                    {renderClientManual(visible.title, previewValues)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Versión: </dt>
                  <dd className="inline">v{visible.version}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Publicado: </dt>
                  <dd className="inline">{when(visible.created_at)}</dd>
                </div>
              </dl>
              <p className="text-sm break-words whitespace-pre-wrap">
                {renderClientManual(visible.body, previewValues)}
              </p>
            </article>
          ) : (
            <p className="text-muted-foreground text-sm">Todavía no hay un manual publicado.</p>
          )}
          {readError ? (
            <p role="alert" className="text-destructive text-sm">
              {readError}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
