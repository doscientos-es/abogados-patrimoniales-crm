import { useMutation, useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { useAuthSession } from '@/features/auth'
import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

const previewSchema = z.object({
  subject: z.enum(['lead', 'contact', 'case']),
  recordId: z.uuid(),
  recordTitle: z.string(),
  changes: z.record(z.string(), z.object({ before: z.string().nullable(), after: z.string() })),
})

const labels: Record<string, string> = {
  title: 'Asunto',
  description: 'Descripción',
  email: 'Correo',
  phone: 'Teléfono',
  phase: 'Fase',
  nextAction: 'Próxima acción',
}
const recordPrefixes = { lead: '/oportunidades/', contact: '/contactos/', case: '/expedientes/' }

export function ChatGptEditReview({ reviewId }: { reviewId: string }) {
  const session = useAuthSession()
  const preview = useQuery({
    queryKey: ['chatgpt-edit-review', session.user?.id, reviewId],
    enabled: Boolean(session.user),
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('Can’t connect to LEX')
      const { data, error } = await client.rpc('crm_mcp_get_reviewed_edit', {
        p_review_id: reviewId,
      })
      if (error) throw error
      return previewSchema.parse(data)
    },
  })
  const apply = useMutation({
    mutationFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('Can’t connect to LEX')
      const { error } = await client.rpc('crm_mcp_apply_reviewed_edit', { p_review_id: reviewId })
      if (error) throw error
    },
  })
  const info = preview.data
  return (
    <main className="mx-auto max-w-xl space-y-4 rounded-lg border p-5 sm:p-7">
      <h1 className="text-xl font-semibold">Revisar cambio de ChatGPT</h1>
      {apply.isSuccess ? (
        <output>Cambio aplicado.</output>
      ) : preview.isError || (session.status !== 'loading' && !session.user) ? (
        <p role="alert">
          La revisión ya no está disponible. Si la ficha ha cambiado, pide una nueva propuesta en
          ChatGPT.
        </p>
      ) : !info ? (
        <output>Cargando la revisión…</output>
      ) : (
        <>
          <p className="font-medium break-words">{info.recordTitle}</p>
          <dl className="divide-border divide-y rounded-lg border px-4">
            {Object.entries(info.changes).map(([field, change]) => (
              <div key={field} className="space-y-2 py-3">
                <dt className="font-medium">{labels[field] ?? field}</dt>
                <dd className="grid gap-2 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-muted-foreground">Antes</p>
                    <p className="break-words whitespace-pre-wrap">{change.before || 'Vacío'}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-muted-foreground">Después</p>
                    <p className="break-words whitespace-pre-wrap">{change.after || 'Vacío'}</p>
                  </div>
                </dd>
              </div>
            ))}
          </dl>
          {apply.isError && (
            <p role="alert">
              El cambio no se ha aplicado. Vuelve a abrir la revisión o solicita una nueva desde
              ChatGPT.
            </p>
          )}
          <Button
            type="button"
            disabled={apply.isPending || apply.isError}
            onClick={() => apply.mutate()}
          >
            {apply.isPending ? 'Aplicando…' : 'Confirmar cambio'}
          </Button>
        </>
      )}
      {info && (
        <a className="block text-sm underline" href={recordPrefixes[info.subject] + info.recordId}>
          Abrir ficha en LEX
        </a>
      )}
    </main>
  )
}
