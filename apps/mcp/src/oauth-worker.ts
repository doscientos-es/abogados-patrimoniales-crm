import { timingSafeEqual } from 'node:crypto'

import OAuthProvider, {
  GrantType,
  OAuthError,
  type OAuthHelpers,
  type OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider'
import { z } from 'zod'

import {
  createOAuthReadGateway,
  createPilotCaseGateway,
} from './infrastructure/oauth/case-gateway.ts'
import { createCrmGateway } from './infrastructure/oauth/crm-gateway.ts'
import {
  accessAuthorization,
  accessSchema,
  authorizeParamsAllowed,
  bearerFrom,
  boundedText,
  callback,
  challenge,
  clientId,
  consentApi,
  consentPage,
  createGrant,
  crmAccessAuthorization,
  grantSchema,
  maxSeconds,
  metadataPath,
  readConfig,
  redeemGrant,
  refreshFingerprint,
  rightCallback,
  secondsRemaining,
  tokenClientAllowed,
  type PilotConfig,
  type PilotEnv,
} from './infrastructure/oauth/pilot.ts'
import { createMcpHttpHandler } from './infrastructure/server/http-handler.ts'

type Env = PilotEnv & {
  OAUTH_PROVIDER?: OAuthHelpers
  LEX_OAUTH_GATEWAY_ORIGIN?: string
  LEX_OAUTH_GATEWAY_SECRET?: string
  OAUTH_KV: unknown
  MCP_RATE_LIMITER: { limit: (options: { key: string }) => Promise<{ success: boolean }> }
}

function json(data: unknown, status = 200, extra?: HeadersInit) {
  const headers = new Headers(extra)
  headers.set('Cache-Control', 'no-store')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('X-Content-Type-Options', 'nosniff')
  return Response.json(data, { status, headers })
}

const consentInput = z.discriminatedUnion('decision', [
  z
    .object({
      decision: z.literal('approve'),
      firmId: z.uuid(),
      handle: z.string(),
      approveCrm: z.literal(true).optional(),
      approveFiles: z.literal(true).optional(),
    })
    .strict(),
  z.object({ decision: z.literal('deny'), handle: z.string() }).strict(),
])

function corsHeaders(app: string) {
  return {
    'Access-Control-Allow-Origin': app,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    Vary: 'Origin',
  }
}

async function consentHandler(request: Request, env: Env, config: PilotConfig) {
  const oauth = env.OAUTH_PROVIDER
  const url = new URL(request.url)
  if (!oauth) return json({ error: 'unavailable' }, 503)
  if (url.pathname === '/authorize' && request.method === 'GET') {
    // Limit CIMD lookup to the known exact OpenAI document before the provider may fetch it.
    if (!authorizeParamsAllowed(url.searchParams, config))
      return json({ error: 'invalid_oauth_request' }, 400)
    try {
      const auth = await oauth.parseAuthRequest(request)
      if (auth.scope.some((entry) => entry !== config.scope))
        return json({ error: 'invalid_scope' }, 400)
      const consent = await oauth.beginConsent(auth)
      const target = new URL(consentPage, config.app)
      target.searchParams.set('handle', consent.handle)
      if (config.crm) target.searchParams.set('access', config.files ? 'crm-files' : 'crm')
      consent.headers.set('Location', target.href)
      consent.headers.set('Cache-Control', 'no-store')
      consent.headers.set('Referrer-Policy', 'no-referrer')
      return new Response(null, { status: 303, headers: consent.headers })
    } catch {
      return json({ error: 'invalid_oauth_request' }, 400)
    }
  }

  if (url.pathname !== consentApi) return json({ error: 'not_found' }, 404)
  if (request.headers.get('Origin') !== config.app) return json({ error: 'invalid_origin' }, 403)
  const cors = corsHeaders(config.app)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json')
    return json({ error: 'invalid_content_type' }, 400, cors)

  try {
    const body = await boundedText(request)
    const input = consentInput.safeParse(body ? JSON.parse(body) : undefined)
    if (!input.success || !/^[A-Za-z0-9._~-]{16,200}$/.test(input.data.handle)) {
      return json({ error: 'invalid_consent' }, 400, cors)
    }
    const { handle } = input.data
    if (input.data.decision === 'deny') {
      const denied = await oauth.denyConsent(request, handle)
      const redirectTo = denied.headers.get('Location')
      if (!redirectTo || !rightCallback(redirectTo))
        return json({ error: 'invalid_consent' }, 400, cors)
      denied.headers.delete('Location')
      Object.entries(cors).forEach(([key, value]) => denied.headers.set(key, value))
      return json({ redirectTo }, 200, denied.headers)
    }

    if (
      config.crm !== (input.data.approveCrm === true) ||
      config.files !== (input.data.approveFiles === true)
    )
      return json({ error: 'invalid_consent' }, 400, cors)

    const upstream = bearerFrom(request.headers)
    if (!upstream) return json({ error: 'sign_in_required' }, 401, cors)
    if (input.data.firmId !== config.firmId) return json({ error: 'firm_access_denied' }, 403, cors)
    // Consume the CSRF-bound handle before minting the internal credential.
    const approved = await oauth.approveConsent(request, handle)
    if (
      approved.request.clientId !== clientId ||
      approved.request.redirectUri !== callback ||
      approved.request.resource !== config.resource ||
      approved.request.scope.some((entry) => entry !== config.scope)
    ) {
      return json({ error: 'invalid_consent' }, 400, cors)
    }

    const grant = await createGrant(config, input.data.firmId, upstream)
    if (!grant) return json({ error: 'firm_access_denied' }, 403, cors)
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: grant.userId,
      metadata: {},
      scope: [config.scope],
      props: grant,
      revokeExistingGrants: true,
    })
    if (!rightCallback(redirectTo)) return json({ error: 'invalid_consent' }, 400, cors)
    Object.entries(cors).forEach(([key, value]) => approved.headers.set(key, value))
    return json({ redirectTo }, 200, approved.headers)
  } catch {
    // No browser JWT, LEX key, OAuth code, input, or upstream status body is logged.
    return json({ error: 'consent_expired_or_unavailable' }, 400, cors)
  }
}

function mcpHandler(config: PilotConfig, grant?: { userId: string; firmId: string }) {
  const gateway = config.crm
    ? createCrmGateway(config, grant)
    : createPilotCaseGateway(createOAuthReadGateway(config), config.app, grant)
  return createMcpHttpHandler(gateway, config.resource, {
    challenge: challenge(config),
    scope: config.scope,
    files: config.files,
    internalAuthorization: config.crm ? crmAccessAuthorization : accessAuthorization,
  })
}

function createProvider(config: PilotConfig, refreshHash: string | null) {
  const options: OAuthProviderOptions<Env> = {
    apiRoute: '/mcp',
    apiHandler: {
      async fetch(request: Request, _env: Env, ctx: { props?: unknown }) {
        const grant = accessSchema.safeParse(ctx.props)
        if (
          !grant.success ||
          grant.data.firmId !== config.firmId ||
          secondsRemaining(grant.data.expiresAt) <= 0
        ) {
          return json({ error: 'invalid_token' }, 401, { 'WWW-Authenticate': challenge(config) })
        }
        const headers = new Headers(request.headers)
        headers.set('Authorization', 'Bearer ' + grant.data.access)
        return mcpHandler(config, grant.data)(new Request(request, { headers }))
      },
    },
    defaultHandler: { fetch: (request: Request, env: Env) => consentHandler(request, env, config) },
    authorizeEndpoint: config.mcp + '/authorize',
    tokenEndpoint: config.mcp + '/token',
    clientIdMetadataDocumentEnabled: true,
    resourceMetadata: { resource: config.resource, resource_name: 'LEX' },
    scopesSupported: [config.scope],
    accessTokenTTL: maxSeconds,
    refreshTokenTTL: config.days * 86_400,
    onError: () => undefined,
    async tokenExchangeCallback({
      props,
      clientId: client,
      userId,
      grantType,
      resource,
      requestedScope,
    }) {
      const grant = grantSchema.safeParse(props)
      if (
        client !== clientId ||
        (grantType !== GrantType.AUTHORIZATION_CODE && grantType !== GrantType.REFRESH_TOKEN) ||
        (grantType === GrantType.REFRESH_TOKEN) !== (refreshHash !== null) ||
        resource !== config.resource ||
        requestedScope.length !== 1 ||
        requestedScope[0] !== config.scope ||
        !grant.success ||
        grant.data.firmId !== config.firmId ||
        grant.data.userId !== userId
      ) {
        throw new OAuthError('invalid_grant', { description: 'Start a new LEX connection.' })
      }
      const grantLifetime = secondsRemaining(grant.data.expiresAt)
      if (grantLifetime < 60)
        throw new OAuthError('invalid_grant', { description: 'Start a new LEX connection.' })
      const access = await redeemGrant(config, grant.data, refreshHash).catch(() => {
        throw new OAuthError('temporarily_unavailable', { description: 'Try again later.' })
      })
      const accessTokenTTL = Math.min(maxSeconds, access ? secondsRemaining(access.expiresAt) : 0)
      if (!access || accessTokenTTL < 60)
        throw new OAuthError('invalid_grant', { description: 'Start a new LEX connection.' })
      return { accessTokenTTL, refreshTokenTTL: grantLifetime, accessTokenProps: access }
    },
  }
  return new OAuthProvider<Env>(options)
}

type Context = Parameters<OAuthProvider<Env>['fetch']>[2]

export default {
  async fetch(request: Request, env: Env, ctx: Context) {
    const config = readConfig(env)
    if (!config) return json({ error: 'not_found' }, 404)
    const incoming = new URL(request.url)
    const gatewayOrigin = env.LEX_OAUTH_GATEWAY_ORIGIN
    const gatewaySecret = env.LEX_OAUTH_GATEWAY_SECRET
    if (gatewayOrigin !== undefined || gatewaySecret !== undefined) {
      const provided = request.headers.get('X-Lex-Gateway-Secret') ?? ''
      if (
        !gatewayOrigin ||
        gatewayOrigin !== incoming.origin ||
        gatewayOrigin === config.mcp ||
        !gatewaySecret ||
        !/^[0-9a-f]{64}$/.test(gatewaySecret) ||
        !/^[0-9a-f]{64}$/.test(provided) ||
        !timingSafeEqual(Buffer.from(provided), Buffer.from(gatewaySecret))
      ) {
        return json({ error: 'not_found' }, 404)
      }
      const headers = new Headers(request.headers)
      headers.delete('X-Lex-Gateway-Secret')
      const external = new URL(config.mcp)
      external.pathname = incoming.pathname
      external.search = incoming.search
      request = new Request(external, new Request(request, { headers }))
    } else if (incoming.origin !== config.mcp) {
      return json({ error: 'not_found' }, 404)
    }
    const url = new URL(request.url)
    if (url.pathname === '/healthz' && request.method === 'GET') return json({ ok: true })

    try {
      const rate = await env.MCP_RATE_LIMITER.limit({
        key: request.headers.get('CF-Connecting-IP') || 'unknown',
      })
      if (!rate.success) return json({ error: 'rate_limit' }, 429, { 'Retry-After': '60' })

      if (url.pathname === metadataPath && request.method === 'GET') {
        return json({
          resource: config.resource,
          authorization_servers: [config.mcp],
          scopes_supported: [config.scope],
          resource_name: 'LEX',
        })
      }

      if (url.pathname === '/mcp' && !request.headers.has('Authorization')) {
        // Only static metadata is available before authorization; no data calls run.
        return mcpHandler(config)(request)
      }

      let refreshHash: string | null = null
      if (url.pathname === '/token' && request.method === 'POST') {
        if (
          request.headers.has('Authorization') ||
          request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded'
        ) {
          return json({ error: 'invalid_client' }, 401)
        }
        const form = await boundedText(request.clone())
        const parameters = new URLSearchParams(form ?? '')
        if (!form || !tokenClientAllowed(parameters, config))
          return json({ error: 'invalid_client' }, 401)
        const refresh = parameters.get('refresh_token')
        if (parameters.get('grant_type') === 'refresh_token' && refresh) {
          refreshHash = await refreshFingerprint(refresh)
        }
      }

      if (
        ![
          '/authorize',
          '/token',
          '/mcp',
          consentApi,
          '/.well-known/oauth-authorization-server',
        ].includes(url.pathname)
      ) {
        return json({ error: 'not_found' }, 404)
      }
      const response = await createProvider(config, refreshHash).fetch(request, env, ctx)
      if (url.pathname === '/mcp' && response.status === 401) {
        const headers = new Headers(response.headers)
        headers.set('WWW-Authenticate', challenge(config))
        headers.set('Cache-Control', 'no-store')
        return new Response(response.body, { status: response.status, headers })
      }
      return response
    } catch {
      return json({ error: 'service_unavailable' }, 503)
    }
  },
}
