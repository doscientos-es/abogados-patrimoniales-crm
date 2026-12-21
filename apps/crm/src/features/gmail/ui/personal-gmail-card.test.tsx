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
  it('no muestra la tarjeta en Inicio si Gmail no puede devolver mensajes', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockImplementation(async (_firm, action) => {
      if (action === 'status') return { state: 'connection-ready', email: 'persona@despacho.test' }
      return { state: 'unavailable' }
    })
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <PersonalGmailCard firmId="firm" userId="author" />
      </QueryClientProvider>,
    )
    await waitFor(() =>
      expect(callPersonalGmail).toHaveBeenCalledWith('firm', 'inbox', expect.anything()),
    )
    await waitFor(() => expect(container.innerHTML).toBe(''))
    expect(screen.queryByText('No se ha podido consultar Gmail.')).toBeNull()
  })

  it('muestra los correos recientes en Inicio cuando los hay', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockImplementation(async (_firm, action) => {
      if (action === 'status') return { state: 'connection-ready', email: 'persona@despacho.test' }
      return {
        state: 'connected',
        email: 'persona@despacho.test',
        refreshedAt: '2026-12-21T09:00:00.000Z',
        messages: [
          {
            id: 'm1',
            threadId: 't1',
            subject: 'Escritura firmada',
            from: 'Notaría',
            snippet: '',
            receivedAt: '2026-12-21T08:30:00.000Z',
            hasAttachment: false,
            url: 'https://mail.google.com/',
          },
        ],
      }
    })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PersonalGmailCard firmId="firm" userId="author" />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Correo reciente')).toBeTruthy()
    expect(screen.getByText('Escritura firmada')).toBeTruthy()
  })

  it('no muestra la tarjeta en Inicio si no hay correos', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockImplementation(async (_firm, action) => {
      if (action === 'status') return { state: 'connection-ready', email: 'persona@despacho.test' }
      return {
        state: 'connected',
        email: 'persona@despacho.test',
        refreshedAt: '2026-12-21T09:00:00.000Z',
        messages: [],
      }
    })
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <PersonalGmailCard firmId="firm" userId="author" />
      </QueryClientProvider>,
    )
    await waitFor(() =>
      expect(callPersonalGmail).toHaveBeenCalledWith('firm', 'inbox', expect.anything()),
    )
    await waitFor(() => expect(container.innerHTML).toBe(''))
    expect(screen.queryByText('Correo reciente')).toBeNull()
  })

  it('no muestra la tarjeta en Inicio si Gmail no está conectado', async () => {
    vi.stubEnv('VITE_LEX_GMAIL_ENABLED', 'true')
    vi.mocked(callPersonalGmail).mockResolvedValue({ state: 'not-connected' })
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <PersonalGmailCard firmId="firm" userId="author" />
      </QueryClientProvider>,
    )
    await waitFor(() =>
      expect(callPersonalGmail).toHaveBeenCalledWith('firm', 'status', expect.anything()),
    )
    expect(container.innerHTML).toBe('')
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
