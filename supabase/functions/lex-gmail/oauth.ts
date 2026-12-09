const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token'
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke'
const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs'
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const TOKEN_VALUE = /^[\x21-\x7e]{1,4096}$/
const GMAIL_ID = /^[\da-z_-]{1,128}$/i
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const googleIssuers = new Set(['https://accounts.google.com', 'accounts.google.com'])

export type GmailConfig = Readonly<{
  clientId: string
  clientSecret: string
  firmId: string
  staffDomain: string
  appOrigin: string
  redirectUri: string
  key: Uint8Array<ArrayBuffer>
}>

type ReadEnv = (name: string) => string
type EndpointMode = 'hosted' | 'local'
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const localGateways = new Set([
  'http://kong:8000',
  'http://localhost:54321',
  'http://127.0.0.1:54321',
  'http://[::1]:54321',
])
const callbackPath = '/functions/v1/lex-gmail'

function endpointMode(env: ReadEnv, project: string): EndpointMode | null {
  try {
    const gateway = new URL(project)
    if (gateway.protocol === 'https:' && !loopbackHosts.has(gateway.hostname)) return 'hosted'
    // The local Docker gateway is different from the URL the browser and Google use.
    // A configured development flag cannot make a hosted project accept loopback.
    if (
      env('LEX_GMAIL_LOCAL_DEV') === 'true' &&
      !env('DENO_DEPLOYMENT_ID') &&
      !env('SB_REGION') &&
      localGateways.has(gateway.origin) &&
      gateway.href === gateway.origin + '/'
    )
      return 'local'
  } catch {
    // Invalid project URL leaves the integration disabled.
  }
  return null
}

function browserEndpoint(url: URL, mode: EndpointMode | null) {
  if (mode === 'local')
    return loopbackHosts.has(url.hostname) && ['http:', 'https:'].includes(url.protocol)
  const hostname = url.hostname.replace(/\.$/, '')
  return (
    mode === 'hosted' &&
    url.protocol === 'https:' &&
    !loopbackHosts.has(hostname) &&
    !hostname.endsWith('.localhost')
  )
}

export function readGmailAppOrigin(env: ReadEnv, projectUrl: string) {
  try {
    const raw = env('LEX_GMAIL_APP_ORIGIN')
    const app = new URL(raw)
    if (
      browserEndpoint(app, endpointMode(env, projectUrl)) &&
      (raw === app.origin || raw === app.origin + '/')
    )
      return app.origin
  } catch {
    // Invalid app origin leaves the integration disabled.
  }
  return null
}

export function readGmailConfig(env: ReadEnv, projectUrl: string): GmailConfig | null {
  const clientId = env('LEX_GMAIL_CLIENT_ID')
  const clientSecret = env('LEX_GMAIL_CLIENT_SECRET')
  const firmId = env('LEX_GMAIL_FIRM_ID')
  const staffDomain = env('LEX_GMAIL_STAFF_DOMAIN').toLowerCase()
  try {
    const appOrigin = readGmailAppOrigin(env, projectUrl)
    const configuredRedirect = env('LEX_GMAIL_REDIRECT_URI')
    const redirect = new URL(configuredRedirect)
    const key = fromBase64Url(env('LEX_GMAIL_ENCRYPTION_KEY'))
    if (
      !/^[\da-z_-]+\.apps\.googleusercontent\.com$/i.test(clientId) ||
      !TOKEN_VALUE.test(clientSecret) ||
      !UUID.test(firmId) ||
      !/^[a-z\d-]+(?:\.[a-z\d-]+)+$/.test(staffDomain) ||
      key.byteLength !== 32 ||
      !appOrigin ||
      !browserEndpoint(redirect, endpointMode(env, projectUrl)) ||
      configuredRedirect !== redirect.origin + callbackPath
    )
      return null
    return {
      clientId,
      clientSecret,
      firmId,
      staffDomain,
      appOrigin,
      redirectUri: redirect.href,
      key,
    }
  } catch {
    return null
  }
}

export function asStaffEmail(value: unknown, domain: string) {
  if (
    typeof value !== 'string' ||
    value.length > 254 ||
    !/^[^\s@]+@[^\s@]+$/.test(value) ||
    value.split('@')[1]?.toLowerCase() !== domain
  )
    return null
  return value.toLowerCase()
}

export function base64Url(input: Uint8Array) {
  return btoa(String.fromCharCode(...input))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

function fromBase64Url(value: string) {
  if (!/^[\da-z_-]+$/i.test(value)) throw new Error('Invalid OAuth value')
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
}

export const randomValue = () => base64Url(crypto.getRandomValues(new Uint8Array(32)))
export const digestValue = async (value: string) =>
  base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
export const isStateValue = (value: string | null): value is string =>
  /^[\da-z_-]{43}$/i.test(value ?? '')

async function aesKey(config: GmailConfig) {
  return crypto.subtle.importKey('raw', config.key, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export const verifierContext = (firm: string, user: string, hash: string) => [
  'lex-gmail',
  'pkce',
  firm,
  user,
  hash,
]
export const tokenContext = (firm: string, user: string, sub: string) => [
  'lex-gmail',
  'refresh',
  firm,
  user,
  sub,
]

export async function encryptValue(config: GmailConfig, value: string, context: string[]) {
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(JSON.stringify(context)) },
    await aesKey(config),
    encoder.encode(value),
  )
  return `v1.${base64Url(nonce)}.${base64Url(new Uint8Array(ciphertext))}`
}

export async function decryptValue(config: GmailConfig, value: string, context: string[]) {
  const [version, nonce, ciphertext, ...extra] = value.split('.')
  if (version !== 'v1' || !nonce || !ciphertext || extra.length || value.length > 8000)
    throw new Error('Invalid stored credential')
  return decoder.decode(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64Url(nonce),
        additionalData: encoder.encode(JSON.stringify(context)),
      },
      await aesKey(config),
      fromBase64Url(ciphertext),
    ),
  )
}

export function googleAuthorizationUrl(
  config: GmailConfig,
  email: string,
  state: string,
  nonce: string,
  challenge: string,
) {
  const url = new URL(GOOGLE_AUTH)
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: `openid email ${GMAIL_SCOPE}`,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'false',
    login_hint: email,
    hd: config.staffDomain,
  }).toString()
  return url.href
}

export class GoogleFailure extends Error {
  constructor(public readonly kind: 'authorization' | 'provider') {
    super(kind)
  }
}

type Fetcher = typeof fetch

async function tokenRequest(
  config: GmailConfig,
  payload: Record<string, string>,
  fetcher: Fetcher,
) {
  const response = await fetcher(GOOGLE_TOKEN, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...payload,
    }),
    signal: AbortSignal.timeout(7000),
  })
  const data = (await response.json()) as {
    error?: unknown
    access_token?: unknown
    refresh_token?: unknown
    id_token?: unknown
    scope?: unknown
  }
  if (!response.ok)
    throw new GoogleFailure(data.error === 'invalid_grant' ? 'authorization' : 'provider')
  if (typeof data.access_token !== 'string' || !TOKEN_VALUE.test(data.access_token))
    throw new GoogleFailure('provider')
  return data as typeof data & { access_token: string }
}

type GoogleKey = JsonWebKey & { kid?: string }
type KeySource = (kid: string) => Promise<GoogleKey | undefined>

async function fetchGoogleKey(kid: string, fetcher: Fetcher) {
  const res = await fetcher(GOOGLE_JWKS, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    cache: 'no-store',
  })
  if (!res.ok) throw new GoogleFailure('provider')
  const data = (await res.json()) as { keys?: GoogleKey[] }
  return data.keys?.find((key) => key.kid === kid)
}

export async function verifyGoogleIdentity(
  idToken: string,
  expected: { clientId: string; email: string; domain: string; nonce: string },
  getKey: KeySource,
  now = Math.floor(Date.now() / 1000),
) {
  if (idToken.length > 12000) throw new GoogleFailure('authorization')
  const [header, payload, signature, ...rest] = idToken.split('.')
  if (!header || !payload || !signature || rest.length) throw new GoogleFailure('authorization')
  const guard = JSON.parse(decoder.decode(fromBase64Url(header))) as {
    alg?: unknown
    kid?: unknown
  }
  if (
    guard.alg !== 'RS256' ||
    typeof guard.kid !== 'string' ||
    !/^[a-z\d_-]{1,128}$/i.test(guard.kid)
  )
    throw new GoogleFailure('authorization')
  const jwk = await getKey(guard.kid)
  if (jwk?.kty !== 'RSA' || (jwk.alg && jwk.alg !== 'RS256'))
    throw new GoogleFailure('authorization')
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  if (
    !(await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      fromBase64Url(signature),
      encoder.encode(`${header}.${payload}`),
    ))
  )
    throw new GoogleFailure('authorization')
  const claims = JSON.parse(decoder.decode(fromBase64Url(payload))) as Record<string, unknown>
  const email = asStaffEmail(claims['email'], expected.domain)
  if (
    typeof claims['iss'] !== 'string' ||
    !googleIssuers.has(claims['iss']) ||
    claims['aud'] !== expected.clientId ||
    (claims['azp'] != null && claims['azp'] !== expected.clientId) ||
    typeof claims['exp'] !== 'number' ||
    claims['exp'] <= now ||
    typeof claims['iat'] !== 'number' ||
    claims['iat'] < now - 900 ||
    claims['iat'] > now + 60 ||
    claims['nonce'] !== expected.nonce ||
    claims['hd'] !== expected.domain ||
    claims['email_verified'] !== true ||
    email !== expected.email ||
    typeof claims['sub'] !== 'string' ||
    !/^[\da-z_-]{1,128}$/i.test(claims['sub'])
  )
    throw new GoogleFailure('authorization')
  return { sub: claims['sub'], email }
}

export async function exchangeGoogleCode(
  config: GmailConfig,
  transaction: { code: string; verifier: string; nonce: string; email: string },
  fetcher: Fetcher = fetch,
) {
  if (!TOKEN_VALUE.test(transaction.code)) throw new GoogleFailure('authorization')
  const data = await tokenRequest(
    config,
    {
      grant_type: 'authorization_code',
      redirect_uri: config.redirectUri,
      code: transaction.code,
      code_verifier: transaction.verifier,
    },
    fetcher,
  )
  const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/) : []
  const allowed = new Set([
    GMAIL_SCOPE,
    'openid',
    'email',
    'https://www.googleapis.com/auth/userinfo.email',
  ])
  if (
    !scopes.includes(GMAIL_SCOPE) ||
    scopes.some((scope) => !allowed.has(scope)) ||
    typeof data.refresh_token !== 'string' ||
    !TOKEN_VALUE.test(data.refresh_token) ||
    typeof data.id_token !== 'string'
  )
    throw new GoogleFailure('authorization')
  const identity = await verifyGoogleIdentity(
    data.id_token,
    {
      clientId: config.clientId,
      email: transaction.email,
      domain: config.staffDomain,
      nonce: transaction.nonce,
    },
    (kid) => fetchGoogleKey(kid, fetcher),
  )
  return { ...identity, refreshToken: data.refresh_token }
}

export async function refreshGoogleToken(
  config: GmailConfig,
  refreshToken: string,
  fetcher: Fetcher = fetch,
) {
  return (
    await tokenRequest(
      config,
      { grant_type: 'refresh_token', refresh_token: refreshToken },
      fetcher,
    )
  ).access_token
}

export async function revokeGoogleToken(refreshToken: string, fetcher: Fetcher = fetch) {
  const result = await fetcher(GOOGLE_REVOKE, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5500),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: refreshToken }),
  })
  return result.ok
}

type GmailPayload = {
  filename?: unknown
  mimeType?: unknown
  headers?: { name?: unknown; value?: unknown }[]
  parts?: GmailPayload[]
}
type GmailMessage = {
  id?: unknown
  threadId?: unknown
  internalDate?: unknown
  snippet?: unknown
  labelIds?: unknown
  payload?: GmailPayload
}
const boundedText = (value: unknown, length: number) =>
  typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .trim()
        .slice(0, length)
    : ''
const gmailId = (value: unknown): value is string =>
  typeof value === 'string' && GMAIL_ID.test(value)
function hasAttachment(part: GmailPayload | undefined, depth = 0): boolean {
  if (!part || depth > 3) return false
  return (
    (typeof part.filename === 'string' &&
      part.filename.length > 0 &&
      !part.headers?.some(
        (h) =>
          boundedText(h.name, 32).toLowerCase() === 'content-disposition' &&
          boundedText(h.value, 32).toLowerCase().startsWith('inline'),
      )) ||
    Boolean(part.parts?.slice(0, 40).some((child) => hasAttachment(child, depth + 1)))
  )
}
export function normalizeGmailMessage(message: GmailMessage, mailbox: string) {
  if (
    !gmailId(message.id) ||
    !gmailId(message.threadId) ||
    !Array.isArray(message.labelIds) ||
    !message.labelIds.includes('INBOX') ||
    message.labelIds.some((l) => ['SPAM', 'TRASH', 'DRAFT'].includes(l))
  )
    return null
  const received = new Date(Number(message.internalDate))
  if (!message.internalDate || !Number.isFinite(received.getTime())) return null
  const header = (name: string, limit: number) =>
    boundedText(
      message.payload?.headers?.find((h) => boundedText(h.name, 32).toLowerCase() === name)?.value,
      limit,
    )
  return {
    id: message.id,
    threadId: message.threadId,
    receivedAt: received.toISOString(),
    from: header('from', 200),
    subject: header('subject', 240),
    snippet: boundedText(message.snippet, 180),
    hasAttachment: hasAttachment(message.payload),
    url: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(mailbox)}#all/${message.threadId}`,
  }
}

export async function readGmailInbox(
  mailbox: string,
  accessToken: string,
  fetcher: Fetcher = fetch,
) {
  const base = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
  const headers = { Authorization: `Bearer ${accessToken}` }
  const opts = { headers, signal: AbortSignal.timeout(9000), redirect: 'error' } as const
  const query = new URLSearchParams({
    labelIds: 'INBOX',
    q: 'newer_than:30d',
    maxResults: '10',
    fields: 'messages(id)',
  })
  const list = await fetcher(`${base}?${query}`, opts)
  if (!list.ok) throw new GoogleFailure(list.status === 401 ? 'authorization' : 'provider')
  const result = (await list.json()) as { messages?: { id?: unknown }[] }
  const ids = [
    ...new Set(
      (result.messages ?? [])
        .slice(0, 10)
        .map((m) => m.id)
        .filter(gmailId),
    ),
  ]
  // METADATA does not promise a snippet or MIME parts. Ask only for a
  // projected FULL response without any body.data, attachment bytes or raw field.
  const part = 'filename,mimeType,headers(name,value)'
  const metadata = new URLSearchParams({
    format: 'full',
    fields: `id,threadId,labelIds,internalDate,snippet,payload(${part},parts(${part},parts(${part},parts(${part}))))`,
  })
  const messages = await Promise.all(
    ids.map(async (id) => {
      const detail = await fetcher(`${base}/${id}?${metadata}`, opts)
      if (detail.status === 404) return null
      if (!detail.ok) throw new GoogleFailure(detail.status === 401 ? 'authorization' : 'provider')
      return normalizeGmailMessage((await detail.json()) as GmailMessage, mailbox)
    }),
  )
  return messages
    .filter((row) => row !== null)
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
}
