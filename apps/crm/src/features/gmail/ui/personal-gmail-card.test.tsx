import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { callPersonalGmail } from '../application/inbox'
import { PersonalGmailCard } from './personal-gmail-card'

vi.mock('../application/inbox', () => ({ callPersonalGmail: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllEnvs()
})

describe('Conexión personal de Gmail', () => {
  it('permite desconectar aunque Gmail no pueda devolver mensajes', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockImplementation(async (_firm, action) => {
      if (action === 'status') return { state: 'connection-ready', email: 'persona@despacho.test' }
      if (action === 'disconnect') return { state: 'not-connected', revoked: false }
      return { state: 'unavailable' }
    })
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <PersonalGmailCard firmId="firm" userId="author" />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('No se ha podido consultar Gmail.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Desconectar Gmail' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desconexión' }))
    await waitFor(() => expect(callPersonalGmail).toHaveBeenCalledWith('firm', 'disconnect'))
    expect(await screen.findByText('Conectar Gmail', { selector: 'button' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Desconectar Gmail' })).toBeNull()
  })
})
