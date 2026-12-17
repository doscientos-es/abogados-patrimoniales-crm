import { pathToFileURL } from 'node:url'

const scope = 'cases:read'
const tools = ['lex_get_case', 'lex_search_cases']
const protectedPath = '/.well-known/oauth-protected-resource/mcp'

function requireCheck(ok, message) {
  if (!ok) throw new Error(message)
}

export async function verifyLexChatGptEndpoint(endpoint, fetcher = fetch) {
  const url = new URL(endpoint)
  requireCheck(
    url.protocol === 'https:' &&
      url.pathname === '/mcp' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    'Indica la URL HTTPS exacta del Worker, terminada en /mcp.',
  )
  const { origin } = url
  const get = (path, init = {}) =>
    fetcher(new URL(path, origin), {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
  const json = async (path, init) => {
    const response = await get(path, init)
    requireCheck(response.ok, `Respuesta HTTP ${response.status} en ${path}.`)
    return response.json()
  }
  const rpc = (method, params = {}) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const health = await get('/healthz')
  requireCheck(health.ok, 'Worker o pasarela no disponible.')
  // The gateway serves a local 204; discovery below must still reach a live OAuth Worker.
  if (health.status !== 204)
    requireCheck((await health.json()).ok === true, 'Worker no disponible.')
  const resource = await json(protectedPath)
  requireCheck(
    resource.resource === url.href &&
      JSON.stringify(resource.authorization_servers) === JSON.stringify([origin]) &&
      JSON.stringify(resource.scopes_supported) === JSON.stringify([scope]),
    'Los metadatos de recurso no corresponden al Worker y permiso de lectura previstos.',
  )
  const oauth = await json('/.well-known/oauth-authorization-server')
  requireCheck(
    oauth.issuer === origin &&
      oauth.authorization_endpoint === origin + '/authorize' &&
      oauth.token_endpoint === origin + '/token' &&
      oauth.client_id_metadata_document_supported === true &&
      oauth.code_challenge_methods_supported?.includes('S256') === true,
    'Los metadatos OAuth no coinciden con el origen, CIMD y PKCE esperados.',
  )
  const listing = await json('/mcp', rpc('tools/list'))
  const listed = listing?.result?.tools
  requireCheck(
    Array.isArray(listed) &&
      JSON.stringify(listed.map((tool) => tool.name).sort((a, b) => a.localeCompare(b))) ===
        JSON.stringify(tools) &&
      listed.every(
        (tool) =>
          JSON.stringify(tool.securitySchemes) ===
          JSON.stringify([{ type: 'oauth2', scopes: [scope] }]),
      ),
    'El catálogo no se limita a las dos herramientas OAuth de lectura previstas.',
  )
  for (const name of tools) {
    const denied = await get('/mcp', rpc('tools/call', { name }))
    requireCheck(
      denied.status === 401 &&
        denied.headers.get('www-authenticate')?.includes(origin + protectedPath),
      `La herramienta ${name} no devuelve el desafío OAuth previsto sin sesión.`,
    )
    await denied.body?.cancel()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyLexChatGptEndpoint(process.argv[2] ?? '')
    console.log(
      'Endpoint listo para una prueba privada de conexión. Falta iniciar sesión y probar renovación y revocación en ChatGPT.',
    )
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'La comprobación no se pudo completar.')
    process.exitCode = 1
  }
}
