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

describe('Gmail en Configuración → Conexiones', () => {
  function renderConnection(client = new QueryClient()) {
    return render(
      <QueryClientProvider client={client}>
        <PersonalGmailCard firmId="firm" userId="author" view="connection" />
      </QueryClientProvider>,
    )
  }

  it('muestra la conexión personal activa sin consultar ni renderizar la bandeja', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockResolvedValue({
      state: 'connection-ready',
      email: 'persona@despacho.test',
    })
    const client = new QueryClient()
    client.setQueryData(['lex', 'gmail', 'preview', 'firm', 'author'], {
      state: 'connected',
      email: 'persona@despacho.test',
      messages: [{ id: 'opaque', subject: 'Contenido privado de prueba' }],
    })
    renderConnection(client)
    expect(await screen.findByText('Conectado como persona@despacho.test.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reconectar Gmail' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Desconectar Gmail' })).toBeTruthy()
    expect(screen.queryByText('Contenido privado de prueba')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Actualizar' })).toBeNull()
    expect(vi.mocked(callPersonalGmail).mock.calls.map(([, action]) => action)).toEqual(['status'])
  })

  it('permite conectar desde ajustes y pide confirmación antes de desconectar', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockImplementation(async (_firm, action) => {
      if (action === 'status') return { state: 'connection-ready', email: 'persona@despacho.test' }
      if (action === 'disconnect') return { state: 'not-connected', revoked: true }
      return { state: 'unavailable' }
    })
    renderConnection()
    fireEvent.click(await screen.findByRole('button', { name: 'Desconectar Gmail' }))
    const confirm = screen.getByRole('button', { name: 'Confirmar desconexión' })
    expect(vi.mocked(callPersonalGmail).mock.calls.map(([, action]) => action)).toEqual(['status'])
    fireEvent.click(confirm)
    const connect = await screen.findByRole('button', { name: 'Conectar Gmail' })
    fireEvent.click(connect)
    await waitFor(() => expect(callPersonalGmail).toHaveBeenCalledWith('firm', 'begin'))
    expect(
      await screen.findByText('No ha sido posible abrir Google. Vuelve a intentarlo.'),
    ).toBeTruthy()
    expect(vi.mocked(callPersonalGmail).mock.calls.map(([, action]) => action)).toEqual([
      'status',
      'disconnect',
      'begin',
    ])
  })

  it('mantiene los permisos y la bandera de activación en Ajustes', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'false')
    const disabled = renderConnection()
    expect(disabled.container.textContent).toBe('')
    expect(callPersonalGmail).not.toHaveBeenCalled()
    disabled.unmount()

    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockResolvedValue({ state: 'forbidden' })
    renderConnection()
    expect(await screen.findByText('Usa la cuenta autorizada del despacho.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /conectar/i })).toBeNull()
  })
})
