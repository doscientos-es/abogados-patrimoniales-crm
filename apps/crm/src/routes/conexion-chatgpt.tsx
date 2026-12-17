import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import { chatGptRedirect, lexMcpOrigin, validConsentHandle } from '@/features/conexion-chatgpt'
import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

export const Route = createFileRoute('/conexion-chatgpt')({
  validateSearch: (search: Record<string, unknown>) => ({
    handle: validConsentHandle(search['handle']) ? search['handle'] : undefined,
  }),
  head: () => ({
    meta: [{ title: 'Autorizar ChatGPT — LEX' }, { name: 'referrer', content: 'no-referrer' }],
  }),
  component: ChatGptConsent,
})

function ChatGptConsent() {
  const { handle } = Route.useSearch()
  const origin = lexMcpOrigin(import.meta.env['VITE_LEX_MCP_ORIGIN'])
  const session = useAuthSession()
  const membership = useActiveMembership(origin && handle ? session.user?.id : undefined)
  const firmId = membership.data?.firmId
  const firmQuery = useQuery({
    queryKey: ['chatgpt-consent-firm', session.user?.id, firmId],
    enabled: Boolean(origin && handle && firmId),
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) return null
      const { data, error } = await client
        .from('crm_firms')
        .select('name')
        .eq('id', firmId)
        .single()
      if (error) throw error
      return data.name
    },
  })
  const submitting = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const decide = async (approve: boolean) => {
    if (!origin || !handle || submitting.current || (approve && (!firmId || !firmQuery.data)))
      return
    submitting.current = true
    setPending(true)
    setError('')
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (approve) {
        const client = getSupabaseBrowserClient()
        const current = await client?.auth.getSession()
        const access = current?.data.session
        if (!access || current.error || access.user.id !== session.user?.id)
          throw new Error('No current LEX session')
        headers.set('Authorization', 'Bearer ' + access.access_token)
      }
      const response = await fetch(origin + '/consent', {
        method: 'POST',
        headers,
        credentials: 'include',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify(
          approve ? { decision: 'approve', handle, firmId } : { decision: 'deny', handle },
        ),
      })
      if (!response.ok) throw new Error('Consent failed')
      const body: unknown = await response.json()
      const redirect =
        body && typeof body === 'object' && 'redirectTo' in body
          ? chatGptRedirect(body.redirectTo)
          : null
      if (!redirect) throw new Error('Invalid callback')
      window.location.replace(redirect)
    } catch {
      setError('No se pudo completar la conexión. Vuelve a iniciarla desde ChatGPT.')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-4 rounded-lg border p-5 sm:p-7">
      <h1 className="text-xl font-semibold">Autorizar ChatGPT</h1>
      {!origin || !handle ? (
        <p>Esta conexión no está habilitada o el enlace no es válido. Iníciala desde ChatGPT.</p>
      ) : (
        <>
          {!firmQuery.data && (
            <output className="block">
              {session.status === 'loading' ||
              (session.user && membership.isPending) ||
              (firmId && firmQuery.isPending)
                ? 'Comprobando el acceso al despacho…'
                : 'No se pudo comprobar el acceso a un despacho activo.'}
            </output>
          )}
          {firmQuery.data && (
            <>
              <p>
                Conectas el despacho <strong>{firmQuery.data}</strong> como {session.user?.email}.
              </p>
              <p className="text-muted-foreground text-sm">
                ChatGPT podrá buscar y leer los expedientes que ya puedes consultar en LEX, durante
                un máximo de 15 minutos. No podrá abrir documentos ni realizar cambios. Lo
                consultado podrá aparecer en tu conversación de ChatGPT.
              </p>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={pending || !firmQuery.data}
              onClick={() => void decide(true)}
            >
              {pending ? 'Conectando…' : 'Autorizar solo lectura'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => void decide(false)}
            >
              Cancelar
            </Button>
          </div>
        </>
      )}
    </main>
  )
}
