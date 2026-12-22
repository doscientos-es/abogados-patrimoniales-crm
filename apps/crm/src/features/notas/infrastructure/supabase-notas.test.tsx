import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/shared/infrastructure/supabase', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }))

import { useActualizarEstadoNota, type NotaRemota } from './supabase-notas'

const queryKey = ['crm', 'notes', 'firm-1']

it('destaca la nota al instante y la restaura si el servidor falla', async () => {
  const client = new QueryClient()
  client.setQueryData(queryKey, [{ id: 'note-1', highlighted: false, critical: false }])
  const highlighted = () => client.getQueryData<NotaRemota[]>(queryKey)?.[0]?.highlighted
  let answer: (value: { error: Error | null }) => void = () => undefined
  rpc.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const { result } = renderHook(() => useActualizarEstadoNota('firm-1'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })

  act(() =>
    result.current.mutate({ noteId: 'note-1', highlighted: true, eventType: 'highlighted' }),
  )
  await waitFor(() => expect(rpc).toHaveBeenCalled())
  expect(highlighted()).toBe(true)

  answer({ error: new Error('Sin conexión') })
  await waitFor(() => expect(result.current.isError).toBe(true))
  expect(highlighted()).toBe(false)
})
