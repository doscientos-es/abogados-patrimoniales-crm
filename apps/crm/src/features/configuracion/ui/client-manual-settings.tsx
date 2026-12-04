import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { getSupabaseBrowserClient, type ClientManualRow } from '@/shared/infrastructure/supabase'

import { CLIENT_MANUAL_FIELDS, renderClientManual } from '../application/client-manual'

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
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const queryClient = useQueryClient()
  const publish = useMutation({
    mutationFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con el despacho.')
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
      setSelected(null)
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
          {visible.title || visible.body ? (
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
        </CardContent>
      </Card>
    </div>
  )
}
