import { createServer } from 'node:http'

const paths = new Map([
  ['/mcp', ['GET', 'POST', 'DELETE', 'OPTIONS']],
  ['/authorize', ['GET']],
  ['/token', ['POST']],
  ['/consent', ['POST', 'OPTIONS']],
  ['/.well-known/oauth-authorization-server', ['GET']],
  ['/.well-known/oauth-protected-resource/mcp', ['GET']],
])

const requestHeaders = [
  'accept',
  'authorization',
  'content-type',
  'cookie',
  'origin',
  'access-control-request-headers',
  'access-control-request-method',
  'mcp-protocol-version',
  'mcp-session-id',
  'last-event-id',
]
const responseHeaders = [
  'access-control-allow-origin',
  'access-control-allow-credentials',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-expose-headers',
  'content-type',
  'location',
  'vary',
  'www-authenticate',
  'retry-after',
  'mcp-session-id',
]
const limit = 64 * 1024

export function createGatewayHandler({ upstream, host, secret, fetchImpl = fetch }) {
  const origin = new URL(upstream)
  if (origin.protocol !== 'https:' || origin.origin !== upstream || !/^[0-9a-f]{64}$/.test(secret))
    throw new Error('Invalid gateway configuration')

  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const end = (status) => {
      res.statusCode = status
      res.end()
    }
    // Readiness while the custom hostname is not yet attached.
    if (req.method === 'GET' && req.url === '/healthz') return end(204)
    if (req.headers.host !== host || !req.url?.startsWith('/') || req.url.startsWith('//'))
      return end(404)

    const queryAt = req.url.indexOf('?')
    const path = queryAt < 0 ? req.url : req.url.slice(0, queryAt)
    const methods = paths.get(path)
    if (!methods) return end(404)
    if (!methods.includes(req.method)) return end(405)
    if (req.url.length > 12_288 || Number(req.headers['content-length'] || 0) > limit)
      return end(413)

    let length = 0
    const chunks = []
    try {
      if (req.method === 'POST') {
        for await (const chunk of req) {
          length += chunk.length
          if (length > limit) return end(413)
          chunks.push(chunk)
        }
      }
      const headers = new Headers()
      for (const name of requestHeaders) {
        const value = req.headers[name]
        if (typeof value === 'string') headers.set(name, value)
      }
      headers.set('X-Lex-Gateway-Secret', secret)
      const target = new URL(origin)
      target.pathname = path
      if (queryAt >= 0) target.search = req.url.slice(queryAt)
      const result = await fetchImpl(target, {
        method: req.method,
        headers,
        body: req.method === 'POST' ? Buffer.concat(chunks, length) : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(12_000),
      })
      const body = await result.bytes()
      if (body.length > limit) return end(502)
      for (const name of responseHeaders) {
        const value = result.headers.get(name)
        if (value) res.setHeader(name, value)
      }
      const cookies = result.headers.getSetCookie()
      if (cookies.length) res.setHeader('Set-Cookie', cookies)
      res.statusCode = result.status
      res.end(body)
    } catch {
      // Do not log request URLs, headers, cookies, tokens or upstream errors.
      end(502)
    }
  }
}

export function createGateway(config) {
  return createServer(createGatewayHandler(config))
}
