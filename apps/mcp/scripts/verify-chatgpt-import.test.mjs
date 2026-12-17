import assert from 'node:assert/strict'
import { test } from 'node:test'

import { verifyLexChatGptEndpoint } from './verify-chatgpt-import.mjs'

const origin = 'https://mcp-staging.lex.test'
const endpoint = origin + '/mcp'
const scope = 'cases:read'
const protectedPath = '/.well-known/oauth-protected-resource/mcp'
const fake =
  (failure, gateway = false) =>
  async (url, init) => {
    assert.equal(init.redirect, 'error')
    assert.equal(url.origin, origin)
    if (url.pathname === '/healthz')
      return gateway ? new Response(null, { status: 204 }) : Response.json({ ok: true })
    if (url.pathname === protectedPath && failure === 'disabled')
      return new Response(null, { status: 404 })
    if (url.pathname === protectedPath)
      return Response.json({
        resource: endpoint,
        authorization_servers: [origin],
        scopes_supported: [scope],
      })
    if (url.pathname === '/.well-known/oauth-authorization-server')
      return Response.json({
        issuer: origin,
        authorization_endpoint: origin + '/authorize',
        token_endpoint: origin + '/token',
        client_id_metadata_document_supported: failure !== 'cimd',
        code_challenge_methods_supported: ['S256'],
      })
    const { method, params } = JSON.parse(init.body)
    if (method === 'tools/list')
      return Response.json({
        result: {
          tools: [
            'lex_search_cases',
            'lex_get_case',
            ...(failure === 'extra' ? ['lex_export_cases'] : []),
          ].map((name) => ({ name, securitySchemes: [{ type: 'oauth2', scopes: [scope] }] })),
        },
      })
    assert.equal(method, 'tools/call')
    return failure === params.name
      ? Response.json({})
      : Response.json(
          {},
          {
            status: 401,
            headers: { 'WWW-Authenticate': `Bearer resource_metadata="${origin + protectedPath}"` },
          },
        )
  }

test('acepta los metadatos correctos y comprueba las dos herramientas sin sesión', async () => {
  await verifyLexChatGptEndpoint(endpoint, fake())
})
test('rechaza URL no HTTPS o con credenciales, herramientas extra y metadatos incorrectos', async () => {
  for (const invalid of [
    'http://example.test/mcp',
    'https://example.test/mcp?token=fixture',
    'https://user@example.test/mcp',
  ])
    await assert.rejects(verifyLexChatGptEndpoint(invalid, fake()), /HTTPS/)
  await assert.rejects(verifyLexChatGptEndpoint(endpoint, fake('extra')), /catálogo/)
  await assert.rejects(verifyLexChatGptEndpoint(endpoint, fake('cimd')), /metadatos OAuth/)
})
test('rechaza una herramienta que responde sin exigir OAuth', async () => {
  await assert.rejects(verifyLexChatGptEndpoint(endpoint, fake('lex_get_case')), /desafío OAuth/)
})

test('acepta la salud 204 de la pasarela y exige igualmente OAuth', async () => {
  await verifyLexChatGptEndpoint(endpoint, fake(undefined, true))
  await assert.rejects(
    verifyLexChatGptEndpoint(endpoint, fake('disabled', true)),
    /HTTP 404.*oauth-protected-resource/,
  )
  await assert.rejects(verifyLexChatGptEndpoint(endpoint, fake('lex_get_case', true)), /OAuth/)
})
