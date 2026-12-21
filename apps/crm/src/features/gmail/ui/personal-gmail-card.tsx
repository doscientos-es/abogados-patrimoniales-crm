import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Mail, Paperclip, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import { callPersonalGmail } from '../application/inbox'

const dateFormatter = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' })
const oauthMessages = {
  connected: 'Gmail conectado.',
  cancelled: 'No se ha conectado Gmail.',
  failed: 'No se ha podido conectar Gmail. Comprueba que has elegido tu cuenta del despacho.',
} as const

type PersonalGmailCardProps = {
  firmId: string
  userId: string
  view?: 'inbox' | 'connection'
}

export function PersonalGmailCard({ firmId, userId, view = 'inbox' }: PersonalGmailCardProps) {
  // Gating has no secrets; OAuth secrets and enablement are separate on the server.
  if (import.meta.env['VITE_LEX_GMAIL_ENABLED'] !== 'true') return null
  return (
    <PersonalGmailContent
      key={`${firmId}:${userId}:${view}`}
      firmId={firmId}
      userId={userId}
      showInbox={view === 'inbox'}
    />
  )
}

function PersonalGmailContent({
  firmId,
  userId,
  showInbox,
}: Pick<PersonalGmailCardProps, 'firmId' | 'userId'> & { showInbox: boolean }) {
  const queryClient = useQueryClient()
  const queryKey = ['lex', 'gmail', 'preview', firmId, userId] as const
  const connectionKey = ['lex', 'gmail', 'connection', firmId, userId] as const
  const [notice, setNotice] = useState<string>(() => {
    if (typeof window === 'undefined') return ''
    const result = new URLSearchParams(window.location.search).get('gmail')
    return result === 'connected' || result === 'cancelled' || result === 'failed'
      ? oauthMessages[result]
      : ''
  })
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const connection = useQuery({
    queryKey: connectionKey,
    queryFn: ({ signal }) => callPersonalGmail(firmId, 'status', signal),
    staleTime: 90_000,
    gcTime: 0,
    retry: false,
  })
  const connectionReady = connection.data?.state === 'connection-ready'
  const readInbox = showInbox && connectionReady
  const inbox = useQuery({
    enabled: readInbox,
    queryKey,
    queryFn: ({ signal }) => callPersonalGmail(firmId, 'inbox', signal),
    staleTime: 90_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  useEffect(() => {
    const url = new URL(window.location.href)
    const result = url.searchParams.get('gmail')
    if (result !== 'connected' && result !== 'cancelled' && result !== 'failed') return
    url.searchParams.delete('gmail')
    window.history.replaceState(window.history.state, '', url.href)
  }, [])
  const begin = useMutation({
    mutationFn: () => callPersonalGmail(firmId, 'begin'),
    onSuccess: (value) => {
      if (value.state === 'authorize') window.location.assign(value.url)
      else setNotice('No ha sido posible abrir Google. Vuelve a intentarlo.')
    },
    onError: () => setNotice('No ha sido posible abrir Google. Vuelve a intentarlo.'),
  })
  const disconnect = useMutation({
    mutationFn: () => callPersonalGmail(firmId, 'disconnect'),
    onSuccess: async (value) => {
      setConfirmDisconnect(false)
      if (value.state !== 'not-connected') {
        setNotice('No se ha podido desconectar Gmail. Vuelve a intentarlo.')
        return
      }
      await Promise.all([
        queryClient.cancelQueries({ queryKey, exact: true }),
        queryClient.cancelQueries({ queryKey: connectionKey, exact: true }),
      ])
      queryClient.setQueryData(connectionKey, value)
      queryClient.setQueryData(queryKey, value)
      setNotice(
        value.revoked === false
          ? 'Desconectado de LEX. Si quieres retirar el permiso en Google, hazlo en las conexiones de tu cuenta.'
          : 'Gmail desconectado.',
      )
    },
    onError: () => setNotice('No se ha podido desconectar Gmail. Vuelve a intentarlo.'),
  })

  const status = readInbox ? inbox.data : connection.data
  const loading = connection.isPending || (readInbox && inbox.isPending)
  const canDisconnect = connectionReady || connection.data?.state === 'reconnect'
  function retry() {
    if (readInbox) void inbox.refetch()
    else void connection.refetch()
  }
  const canConnect =
    status?.state === 'not-connected' ||
    status?.state === 'reconnect' ||
    (!showInbox && status?.state === 'connection-ready')
  const reconnect = status?.state === 'reconnect' || status?.state === 'connection-ready'
  // En Inicio la tarjeta solo aparece si hay correos recientes o si Google pide reconectar.
  // Sin correos (bandeja vacía, sin conexión, cargando o con error) no se muestra nada:
  // la conexión se gestiona desde Configuración → Conexiones.
  const hasMessages = status?.state === 'connected' && status.messages.length > 0
  const mustReconnect = status?.state === 'reconnect'
  if (showInbox && !hasMessages && !mustReconnect && !confirmDisconnect) return null
  return (
    <Card className={showInbox ? undefined : 'border-border/80 shadow-sm'}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className={showInbox ? 'size-4' : 'text-primary size-4'} aria-hidden="true" />
            {showInbox ? 'Correo reciente' : 'Gmail'}
          </CardTitle>
          {!showInbox ? (
            <CardDescription className="mt-1">
              Conexión personal y de solo lectura. Solo tú verás tus correos en Inicio.
            </CardDescription>
          ) : null}
        </div>
        {showInbox && status?.state === 'connected' ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={inbox.isFetching || disconnect.isPending}
            onClick={() => void inbox.refetch()}
          >
            <RefreshCw className="size-4" aria-hidden="true" /> Actualizar
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {notice ? <output className="text-muted-foreground block text-sm">{notice}</output> : null}
        {loading ? (
          <output className="text-muted-foreground block text-sm">Comprobando Gmail…</output>
        ) : null}
        {!showInbox && status?.state === 'connection-ready' ? (
          <p className="text-muted-foreground text-sm break-words">
            Conectado como {status.email}.
          </p>
        ) : null}
        {canConnect && !confirmDisconnect ? (
          <div className="space-y-2">
            {status?.state === 'reconnect' ? (
              <p className="text-muted-foreground text-sm">
                Google necesita renovar el permiso de lectura.
              </p>
            ) : status?.state === 'not-connected' ? (
              <p className="text-muted-foreground text-sm">
                {showInbox
                  ? 'Conecta tu correo corporativo. Solo tú verás esta bandeja.'
                  : 'Usa la misma cuenta del despacho con la que accedes a LEX.'}
              </p>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                begin.isPending || disconnect.isPending || begin.data?.state === 'authorize'
              }
              onClick={() => {
                setNotice('')
                begin.mutate()
              }}
            >
              {reconnect ? 'Reconectar Gmail' : 'Conectar Gmail'}
            </Button>
          </div>
        ) : null}
        {status?.state === 'forbidden' ? (
          <p className="text-muted-foreground text-sm">Usa la cuenta autorizada del despacho.</p>
        ) : null}
        {status?.state === 'unavailable' || connection.isError || (readInbox && inbox.isError) ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-muted-foreground text-sm">No se ha podido consultar Gmail.</p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={inbox.isFetching || connection.isFetching}
              onClick={retry}
            >
              Reintentar
            </Button>
          </div>
        ) : null}
        {showInbox && status?.state === 'connected' ? (
          <>
            {status.messages.length ? (
              <ul className="divide-border divide-y">
                {status.messages.map((message) => (
                  <li key={message.id} className="min-w-0 py-2.5">
                    <a
                      className="hover:bg-muted focus-visible:ring-ring flex min-w-0 items-center gap-3 rounded-sm p-1 focus-visible:ring-2"
                      href={message.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir en Gmail: ${message.subject || 'Sin asunto'}`}
                    >
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate text-sm font-medium">
                          {message.subject || 'Sin asunto'}
                        </span>
                        <span className="text-muted-foreground truncate text-xs">
                          {message.from || 'Remitente no disponible'}
                          {message.snippet ? ` · ${message.snippet}` : ''}
                        </span>
                      </span>
                      <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs">
                        {message.hasAttachment ? (
                          <Paperclip className="size-3.5" aria-label="Adjuntos" />
                        ) : null}
                        <time dateTime={message.receivedAt} className="hidden sm:inline">
                          {dateFormatter.format(new Date(message.receivedAt))}
                        </time>
                        <ArrowUpRight className="size-4" aria-hidden="true" />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">
                No hay mensajes recientes en la bandeja de entrada.
              </p>
            )}
            <p className="text-muted-foreground text-xs break-words">
              {status.email} · Actualizado a las{' '}
              {new Intl.DateTimeFormat('es-ES', { timeStyle: 'short' }).format(
                new Date(status.refreshedAt),
              )}
            </p>
          </>
        ) : null}
        {canDisconnect ? (
          confirmDisconnect ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-muted-foreground text-sm">
                Retirarás el acceso de LEX a tu buzón.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disconnect.isPending}
                onClick={() => disconnect.mutate()}
              >
                Confirmar desconexión
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disconnect.isPending}
                onClick={() => setConfirmDisconnect(false)}
              >
                Cancelar
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={begin.isPending || begin.data?.state === 'authorize'}
              onClick={() => setConfirmDisconnect(true)}
            >
              Desconectar Gmail
            </Button>
          )
        ) : null}
      </CardContent>
    </Card>
  )
}
