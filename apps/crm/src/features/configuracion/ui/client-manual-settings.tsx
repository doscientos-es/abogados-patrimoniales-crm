import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { getSupabaseBrowserClient, type ClientManualRow } from '@/shared/infrastructure/supabase'

import { CLIENT_MANUAL_FIELDS, renderClientManual } from '../application/client-manual'
import {
  CLIENT_MANUAL_PDF_BUCKET,
  downloadClientManualPdf,
  saveClientManualPdf,
  validateClientManualPdf,
} from '../application/client-manual-pdf'

const fields = CLIENT_MANUAL_FIELDS.map((key) => `{${key}}`).join(' · ')
const when = (date: string) => new Date(date).toLocaleDateString('es-ES')

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'No se pudo completar la operación.'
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
    <ManualForm key={firmId} firmId={firmId} versions={versions.data} canPublish={canPublish} />
  )
}

const blank = { title: '', body: '', office_phone: '', office_email: '' }

function ManualForm({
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
  const [draft, setDraft] = useState(latest ?? blank)
  const [selected, setSelected] = useState<number | null>(null)
  const [mode, setMode] = useState<'text' | 'pdf'>(latest?.pdf_path ? 'pdf' : 'text')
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
      if (mode === 'pdf') {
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
          new_title: draft.title,
          new_pdf_path: path,
        })
        if (result.error) throw new Error(result.error.message)
        return result.data
      }
      const result = await client.rpc('crm_publish_client_manual', {
        target_firm_id: firmId,
        expected_version: baseVersion,
        new_title: draft.title,
        new_body: draft.body,
        new_office_phone: draft.office_phone,
        new_office_email: draft.office_email,
      })
      if (result.error) throw new Error(result.error.message)
      return result.data
    },
    onSuccess: async (saved) => {
      setBaseVersion(saved.version)
      setDraft(saved)
      setPdf(null)
      setUploaded(null)
      setSelected(saved.version)
      setNotice(`Versión ${saved.version} publicada.`)
      await queryClient.invalidateQueries({ queryKey: ['client-manual', firmId] })
    },
  })

  const historic = versions.find((version) => version.version === selected)
  const visible = historic ?? (canPublish ? draft : (latest ?? blank))
  const previewValues = {
    cliente: 'Cliente de ejemplo',
    asunto: 'Asunto de ejemplo',
    referencia: 'ONB-EJEMPLO',
    abogado_asignado: 'Abogada de ejemplo',
    telefono_despacho: visible.office_phone,
    email_despacho: visible.office_email,
  }

  const publishedPdf = historic?.pdf_path ?? (historic ? null : latest?.pdf_path)
  const isDraftPreview = canPublish && !historic && selected === null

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
    <div className="grid gap-4 lg:grid-cols-2">
      {canPublish ? (
        <Card>
          <CardHeader>
            <CardTitle>{latest ? 'Publicar nueva versión' : 'Crear manual del cliente'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(event) => void submit(event)} className="space-y-3">
              <div>
                <Label htmlFor={`${id}-title`}>Título</Label>
                <Input
                  id={`${id}-title`}
                  required
                  maxLength={120}
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                />
              </div>
              <div>
                <Label htmlFor={`${id}-format`}>Formato</Label>
                <select
                  id={`${id}-format`}
                  className="border-input bg-background w-full rounded-md border p-2 text-sm"
                  value={mode}
                  onChange={(event) => {
                    setMode(event.target.value === 'pdf' ? 'pdf' : 'text')
                    setSelected(null)
                  }}
                >
                  <option value="text">Texto personalizable</option>
                  <option value="pdf">PDF del despacho</option>
                </select>
              </div>
              {mode === 'pdf' ? (
                <div>
                  <Label htmlFor={`${id}-pdf`}>Manual en PDF</Label>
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
              ) : (
                <>
                  <div>
                    <Label htmlFor={`${id}-body`}>Contenido</Label>
                    <Textarea
                      id={`${id}-body`}
                      required
                      maxLength={20000}
                      rows={10}
                      value={draft.body}
                      aria-describedby={`${id}-fields`}
                      onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                    />
                    <p id={`${id}-fields`} className="text-muted-foreground text-xs">
                      {fields}
                    </p>
                  </div>
                  <div>
                    <Label htmlFor={`${id}-phone`}>Teléfono del despacho</Label>
                    <Input
                      id={`${id}-phone`}
                      type="tel"
                      maxLength={64}
                      value={draft.office_phone}
                      onChange={(event) => setDraft({ ...draft, office_phone: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor={`${id}-email`}>Correo del despacho</Label>
                    <Input
                      id={`${id}-email`}
                      type="email"
                      maxLength={254}
                      value={draft.office_email}
                      onChange={(event) => setDraft({ ...draft, office_email: event.target.value })}
                    />
                  </div>
                </>
              )}
              {!latest ? (
                <p className="text-muted-foreground text-sm">
                  Al publicar la primera versión, también habrá que registrar su entrega en las
                  incorporaciones con provisión que aún no tengan expediente.
                </p>
              ) : null}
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
                disabled={publish.isPending || (latest ? latest.version !== baseVersion : false)}
              >
                {publish.isPending ? 'Publicando…' : 'Publicar manual'}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Vista previa e histórico</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {versions.length ? (
            <div className="space-y-1">
              <Label htmlFor={`${id}-version`}>Versión</Label>
              <select
                id={`${id}-version`}
                value={selected ?? ''}
                className="border-input bg-background w-full rounded-md border p-2 text-sm"
                onChange={(event) =>
                  setSelected(event.target.value ? Number(event.target.value) : null)
                }
              >
                <option value="">{canPublish ? 'Borrador actual' : 'Última publicada'}</option>
                {versions.map((version) => (
                  <option key={version.version} value={version.version}>
                    v{version.version} · {when(version.created_at)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {isDraftPreview && mode === 'pdf' ? (
            <div className="space-y-2">
              <p>{pdf?.name ?? 'Selecciona un PDF para revisarlo sin publicarlo.'}</p>
              {pdf ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setReadError('')
                    void validateClientManualPdf(pdf)
                      .then(() => saveClientManualPdf(pdf, draft.title))
                      .catch((reason: unknown) => setReadError(errorText(reason)))
                  }}
                >
                  Descargar borrador
                </Button>
              ) : null}
            </div>
          ) : !isDraftPreview && publishedPdf ? (
            <div className="space-y-2">
              <h3 className="font-semibold">{visible.title}</h3>
              <Button
                type="button"
                variant="outline"
                disabled={reading}
                onClick={() => void openPublishedPdf(publishedPdf, visible.title)}
              >
                {reading ? 'Descargando…' : 'Descargar PDF'}
              </Button>
            </div>
          ) : visible.title || visible.body ? (
            <article className="space-y-3">
              <h3 className="font-semibold break-words">
                {renderClientManual(visible.title, previewValues)}
              </h3>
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
