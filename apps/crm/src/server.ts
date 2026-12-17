import { lexMcpOrigin } from './features/conexion-chatgpt'
import './lib/error-capture'
import { renderErrorPage } from './lib/error-page'

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response
}

const PUBLIC_LEGAL_PATHS = new Set(['/condiciones', '/privacidad', '/cookies', '/terminos'])

let serverEntryPromise: Promise<ServerEntry> | undefined

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import('@tanstack/react-start/server-entry').then(
      (m) => (m.default ?? m) as ServerEntry,
    )
  }
  return serverEntryPromise
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) return response

  const body = await response.clone().text()
  if (!isH3SwallowedErrorBody(body)) return response

  return new Response(renderErrorPage(), {
    status: 500,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]'])

function localSupabaseOrigins(requestUrl: URL) {
  // Do not widen the published CSP, even if the build was given a loopback URL by mistake.
  if (
    !import.meta.env.DEV ||
    requestUrl.protocol !== 'http:' ||
    !localHosts.has(requestUrl.hostname)
  )
    return null
  const configured: unknown = import.meta.env['VITE_SUPABASE_URL']
  if (typeof configured !== 'string') return null
  try {
    const url = new URL(configured)
    if (
      url.protocol === 'http:' &&
      localHosts.has(url.hostname) &&
      url.port === '54321' &&
      (configured === url.origin || configured === url.origin + '/')
    )
      return { http: url.origin, websocket: 'ws://' + url.host }
  } catch {
    // Leave the standard CSP in place for an invalid development URL.
  }
  return null
}

function withPrivateAppHeaders(response: Response, request: Request): Response {
  const headers = new Headers(response.headers)
  const requestUrl = new URL(request.url)
  const localSupabase = localSupabaseOrigins(requestUrl)
  const isMcpConsent = requestUrl.pathname === '/conexion-chatgpt'
  const mcpOrigin = isMcpConsent ? lexMcpOrigin(import.meta.env['VITE_LEX_MCP_ORIGIN']) : null
  headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' https://*.supabase.co data: blob:" +
        (localSupabase ? ' ' + localSupabase.http : ''),
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.zippopotam.us" +
        (localSupabase ? ' ' + localSupabase.http + ' ' + localSupabase.websocket : '') +
        (mcpOrigin ? ' ' + mcpOrigin : ''),
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      ...(localSupabase ? [] : ['upgrade-insecure-requests']),
    ].join('; '),
  )
  headers.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=(), payment=()')
  headers.set('Referrer-Policy', isMcpConsent ? 'no-referrer' : 'strict-origin-when-cross-origin')
  if (isMcpConsent) headers.set('Cache-Control', 'private, no-store')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  if (PUBLIC_LEGAL_PATHS.has(requestUrl.pathname)) {
    headers.delete('X-Robots-Tag')
  } else {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
  }

  if (requestUrl.protocol === 'https:') {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown }
    return payload.unhandled === true && payload.message === 'HTTPError'
  } catch {
    return false
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      // MCP runs in apps/mcp; this entry point only serves the web application.
      const handler = await getServerEntry()
      const response = await handler.fetch(request, env, ctx)
      return withPrivateAppHeaders(await normalizeCatastrophicSsrResponse(response), request)
    } catch {
      return withPrivateAppHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
        request,
      )
    }
  },
}
