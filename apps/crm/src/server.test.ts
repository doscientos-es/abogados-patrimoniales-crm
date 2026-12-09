import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-start/server-entry', () => ({
  default: { fetch: () => new Response('ok') },
}))

import server from './server'

describe('cabeceras de seguridad', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('permite consultar únicamente el servicio postal configurado sin abrir connect-src', async () => {
    const response = await server.fetch(
      new Request('https://example.test/contactos/nuevo'),
      null,
      null,
    )
    const policy = response.headers.get('content-security-policy') ?? ''
    const connectSrc = policy.split('; ').find((directive) => directive.startsWith('connect-src '))
    expect(connectSrc).toBe(
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.zippopotam.us",
    )
    expect(policy).toContain("default-src 'self'")
  })

  it('permite el gateway loopback de Supabase solo en el servidor local de Vite', async () => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321')
    const request = new Request('http://127.0.0.1:8080/')
    const policy = (await server.fetch(request, null, null)).headers.get('content-security-policy')
    expect(policy).toContain('http://127.0.0.1:54321 ws://127.0.0.1:54321')
    expect(policy).not.toContain('upgrade-insecure-requests')

    const hosted = new Request('https://nuestro.example.test/')
    const hostedPolicy = (await server.fetch(hosted, null, null)).headers.get(
      'content-security-policy',
    )
    expect(hostedPolicy).not.toContain('127.0.0.1')
    expect(hostedPolicy).toContain('upgrade-insecure-requests')

    vi.stubEnv('DEV', false)
    const builtPolicy = (await server.fetch(request, null, null)).headers.get(
      'content-security-policy',
    )
    expect(builtPolicy).not.toContain('127.0.0.1')
    expect(builtPolicy).toContain('upgrade-insecure-requests')
  })

  it('no abre la política de red a un gateway HTTP que no sea local', async () => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_SUPABASE_URL', 'http://192.168.1.2:54321')
    const request = new Request('http://127.0.0.1:8080/')
    const policy = (await server.fetch(request, null, null)).headers.get('content-security-policy')
    expect(policy).not.toContain('192.168.1.2')
    expect(policy).toContain('upgrade-insecure-requests')
  })
})
