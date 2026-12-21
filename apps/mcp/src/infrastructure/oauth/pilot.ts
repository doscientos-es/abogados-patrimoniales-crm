import { z } from 'zod'

export const scope = 'cases:read'
export const crmScope = 'crm:operate'
export const consentPage = '/conexion-chatgpt'
export const consentApi = '/consent'
export const metadataPath = '/.well-known/oauth-protected-resource/mcp'
export const maxSeconds = 15 * 60
export const clientId = 'https://chatgpt.com/oauth/client.json'
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'

const uuid = z.uuid()
const upstreamToken = /^Bearer ([A-Za-z0-9._~-]{1,9000})$/i
const leaseToken = /^lex_(?:crm_)?oauth_lease_[0-9a-f]{64}$/
export const accessAuthorization = /^Bearer (lex_oauth_access_[0-9a-f]{64})$/
export const crmAccessAuthorization = /^Bearer (lex_crm_oauth_access_[0-9a-f]{64})$/
const accessToken = /^lex_(?:crm_)?oauth_access_[0-9a-f]{64}$/
export const maxLeaseDays = 30

export const grantSchema = z.object({
  userId: uuid,
  firmId: uuid,
  lease: z.string().regex(leaseToken),
  expiresAt: z.number().int().positive(),
})
export const accessSchema = grantSchema.omit({ lease: true }).extend({
  access: z.string().regex(accessToken),
})

export type PilotEnv = {
  LEX_OAUTH_ENABLED?: string
  LEX_OAUTH_CRM_ENABLED?: string
  LEX_OAUTH_FILES_ENABLED?: string
  LEX_OAUTH_MCP_ORIGIN?: string
  LEX_OAUTH_APP_ORIGIN?: string
  LEX_OAUTH_PILOT_FIRM_ID?: string
  LEX_OAUTH_ISSUER_SECRET?: string
  LEX_OAUTH_CONSENT_DAYS?: string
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
  const issuer = env.LEX_OAUTH_ISSUER_SECRET
  const days = Number(env.LEX_OAUTH_CONSENT_DAYS ?? maxLeaseDays)
  if (
    env.LEX_OAUTH_ENABLED !== 'true' ||
    !mcp ||
    !app ||
    !db ||
    mcp === app ||
    !firmId.success ||
    !publicKey?.startsWith('sb_publishable_') ||
    !issuer ||
    !/^[0-9a-f]{64}$/.test(issuer) ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > maxLeaseDays
  ) {
    return null
  }
  const crm = env.LEX_OAUTH_CRM_ENABLED === 'true'
  const files = crm && env.LEX_OAUTH_FILES_ENABLED === 'true'
  const negotiatedScope: typeof crmScope | typeof scope = crm ? crmScope : scope
  return {
    mcp,
    app,
    db,
    firmId: firmId.data,
    publicKey,
    issuer,
    days,
    crm,
    files,
    scope: negotiatedScope,
    resource: mcp + '/mcp',
  } as const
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
  return `Bearer resource_metadata="${config.mcp}${metadataPath}", scope="${config.scope}"`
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
    (params.getAll('scope').length === 0 || exactParam(params, 'scope', config.scope))
  )
}

export function tokenClientAllowed(form: URLSearchParams, config: PilotConfig) {
  const code = exactParam(form, 'grant_type', 'authorization_code')
  const refresh = exactParam(form, 'grant_type', 'refresh_token')
  if (
    (!code && !refresh) ||
    (code && !exactParam(form, 'redirect_uri', callback)) ||
    ((!refresh || form.has('resource')) && !exactParam(form, 'resource', config.resource)) ||
    (form.has('scope') && !exactParam(form, 'scope', config.scope))
  )
    return false
  if (refresh && (form.getAll('refresh_token').length !== 1 || !form.get('refresh_token'))) {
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
  return Math.max(0, Math.floor((expiresAt - now) / 1000))
}

export async function refreshFingerprint(raw: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function rpcRequest(config: PilotConfig, rpc: string, args: object, bearer?: string) {
  return fetch(config.db + '/rest/v1/rpc/' + rpc, {
    method: 'POST',
    headers: {
      apikey: config.publicKey,
      ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
    // Manual redirects work on the deployed Worker compatibility date; callers reject non-2xx.
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  })
}

/** Only an independent consent lease is encrypted into the OAuth grant. No browser JWT is stored. */
export async function createGrant(config: PilotConfig, firmId: string, accessToken: string) {
  if (firmId !== config.firmId) return null
  const user = await fetch(config.db + '/auth/v1/user', {
    headers: { apikey: config.publicKey, Authorization: 'Bearer ' + accessToken },
    // Manual redirects work on the deployed Worker compatibility date; callers reject non-2xx.
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  })
  if (!user.ok) return null
  const identity = z.object({ id: uuid }).safeParse(await user.json())
  if (!identity.success) return null
  const created = await rpcRequest(
    config,
    config.crm ? 'crm_mcp_oauth_create_crm_lease' : 'crm_mcp_oauth_create_lease',
    {
      p_firm_id: firmId,
      p_issuer: config.issuer,
      p_days: config.days,
      ...(config.crm ? { p_include_files: config.files } : {}),
    },
    accessToken,
  )
  if (!created.ok) return null
  const result = z
    .object({ lease: z.string().regex(leaseToken), expiresAt: z.iso.datetime({ offset: true }) })
    .safeParse(await created.json())
  if (!result.success) return null
  const expiresAt = Date.parse(result.data.expiresAt)
  if (secondsRemaining(expiresAt) < 60) return null
  return { userId: identity.data.id, firmId, lease: result.data.lease, expiresAt }
}

/** Short-lived read capability, separate from the grant's exchange-only credential. */
export async function redeemGrant(
  config: PilotConfig,
  grant: z.infer<typeof grantSchema>,
  refreshHash: string | null,
) {
  const response = await rpcRequest(
    config,
    config.crm ? 'crm_mcp_oauth_exchange_crm' : 'crm_mcp_oauth_exchange',
    {
      p_lease: grant.lease,
      p_issuer: config.issuer,
      p_user_id: grant.userId,
      p_firm_id: grant.firmId,
      p_refresh_hash: refreshHash,
    },
  )
  if (!response.ok) throw new Error('Consent validation unavailable')
  const result: unknown = await response.json()
  if (result === null) return null
  const body = z
    .object({ access: z.string().regex(accessToken), expiresAt: z.iso.datetime({ offset: true }) })
    .parse(result)
  return {
    userId: grant.userId,
    firmId: grant.firmId,
    access: body.access,
    expiresAt: Math.min(grant.expiresAt, Date.parse(body.expiresAt)),
  }
}
