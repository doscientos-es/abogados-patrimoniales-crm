import { z } from 'zod'

export const scope = 'cases:read'
export const consentPage = '/conexion-chatgpt'
export const consentApi = '/consent'
export const metadataPath = '/.well-known/oauth-protected-resource/mcp'
export const maxSeconds = 15 * 60
export const clientId = 'https://chatgpt.com/oauth/client.json'
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'

const uuid = z.uuid()
const upstreamToken = /^Bearer ([A-Za-z0-9._~-]{1,9000})$/i
const internalKey = /^lex_mcp_[0-9a-f]{64}$/

export const grantSchema = z.object({
  userId: uuid,
  firmId: uuid,
  key: z.string().regex(internalKey),
  expiresAt: z.number().int().positive(),
})

export type PilotEnv = {
  LEX_OAUTH_ENABLED?: string
  LEX_OAUTH_MCP_ORIGIN?: string
  LEX_OAUTH_APP_ORIGIN?: string
  LEX_OAUTH_PILOT_FIRM_ID?: string
  SUPABASE_URL?: string
  SUPABASE_PUBLISHABLE_KEY?: string
}

function origin(value: string | undefined) {
  try {
    if (!value) return null
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === value ? url.origin : null
  } catch {
    return null
  }
}

export function readConfig(env: PilotEnv) {
  const mcp = origin(env.LEX_OAUTH_MCP_ORIGIN)
  const app = origin(env.LEX_OAUTH_APP_ORIGIN)
  const db = origin(env.SUPABASE_URL)
  const firmId = uuid.safeParse(env.LEX_OAUTH_PILOT_FIRM_ID)
  const publicKey = env.SUPABASE_PUBLISHABLE_KEY
  if (
    env.LEX_OAUTH_ENABLED !== 'true' ||
    !mcp ||
    !app ||
    !db ||
    mcp === app ||
    !firmId.success ||
    !publicKey?.startsWith('sb_publishable_')
  ) {
    return null
  }
  return { mcp, app, db, firmId: firmId.data, publicKey, resource: mcp + '/mcp' }
}

export type PilotConfig = NonNullable<ReturnType<typeof readConfig>>

export function rightCallback(redirect: string) {
  try {
    const url = new URL(redirect)
    return url.origin + url.pathname === callback && !url.hash && !url.username && !url.password
  } catch {
    return false
  }
}

export function bearerFrom(headers: Headers) {
  return upstreamToken.exec(headers.get('Authorization') ?? '')?.[1]
}

export function challenge(config: PilotConfig) {
  return `Bearer resource_metadata="${config.mcp}${metadataPath}", scope="${scope}"`
}

export function exactParam(params: URLSearchParams, name: string, value: string) {
  const values = params.getAll(name)
  return values.length === 1 && values[0] === value
}

export function authorizeParamsAllowed(params: URLSearchParams, config: PilotConfig) {
  return (
    exactParam(params, 'client_id', clientId) &&
    exactParam(params, 'redirect_uri', callback) &&
    exactParam(params, 'response_type', 'code') &&
    exactParam(params, 'code_challenge_method', 'S256') &&
    exactParam(params, 'resource', config.resource) &&
    params.getAll('state').length === 1 &&
    z.string().min(1).max(2048).safeParse(params.get('state')).success &&
    params.getAll('code_challenge').length === 1 &&
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .safeParse(params.get('code_challenge')).success &&
    (params.getAll('scope').length === 0 || exactParam(params, 'scope', scope))
  )
}

export function tokenClientAllowed(form: URLSearchParams, config: PilotConfig) {
  if (
    !exactParam(form, 'resource', config.resource) ||
    !exactParam(form, 'grant_type', 'authorization_code')
  ) {
    return false
  }
  if (form.has('client_id')) return exactParam(form, 'client_id', clientId)

  // This is a fetch-safety prefilter only: the provider verifies the real signed assertion.
  const assertions = form.getAll('client_assertion')
  const payload = assertions[0]?.split('.')[1]
  if (assertions.length !== 1 || !payload) return false
  try {
    const parsed: unknown = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')))
    return Boolean(
      parsed && typeof parsed === 'object' && 'iss' in parsed && parsed.iss === clientId,
    )
  } catch {
    return false
  }
}

export async function boundedText(request: Request, maxBytes = 16_384): Promise<string | null> {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let bytes = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) return text + decoder.decode()
      bytes += part.value.byteLength
      if (bytes > maxBytes) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(part.value, { stream: true })
    }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export function secondsRemaining(expiresAt: number, now = Date.now()) {
  return Math.max(0, Math.min(maxSeconds, Math.floor((expiresAt - now) / 1000)))
}

/** Keep only a 15-minute, cases-only LEX key. The browser’s session is never stored in the grant. */
export async function createGrant(
  config: PilotConfig,
  firmId: string,
  accessToken: string,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
) {
  if (firmId !== config.firmId) return null
  const headers = { apikey: config.publicKey, Authorization: `Bearer ${accessToken}` }
  const user = await fetcher(config.db + '/auth/v1/user', {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  })
  if (!user.ok) return null
  const identity = z.object({ id: uuid }).safeParse(await user.json())
  if (!identity.success) return null
  const requestedExpiry = now + maxSeconds * 1000
  const created = await fetcher(config.db + '/rest/v1/rpc/crm_mcp_create_key', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_firm_id: firmId,
      p_label: 'ChatGPT · piloto de solo lectura',
      p_scopes: [scope],
      p_expires_at: new Date(requestedExpiry).toISOString(),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  })
  if (!created.ok) return null
  const result = z
    .object({ token: z.string().regex(internalKey), expiresAt: z.iso.datetime({ offset: true }) })
    .safeParse(await created.json())
  if (!result.success) return null
  const expiresAt = Math.min(requestedExpiry, Date.parse(result.data.expiresAt))
  if (secondsRemaining(expiresAt, now) < 60) return null
  return { userId: identity.data.id, firmId, key: result.data.token, expiresAt }
}
