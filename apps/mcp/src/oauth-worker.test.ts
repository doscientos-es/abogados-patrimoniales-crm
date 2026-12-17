import { afterEach, describe, expect, it, vi } from 'vitest'

import { callback, clientId, maxSeconds } from './infrastructure/oauth/pilot.ts'
import worker from './oauth-worker.ts'

// The provider uses WorkerEntrypoint only as a type guard here; OAuth code still runs unmocked.
vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class WorkerEntrypoint {} }))
vi.hoisted(() => {
  vi.stubGlobal('Cloudflare', { compatibilityFlags: { global_fetch_strictly_public: true } })
})

const mcp = 'https://mcp.lex.example'
const app = 'https://lex.example'
const db = 'https://database.example'
const jwksUrl = 'https://chatgpt.com/oauth/jwks.json'
const firm = '00000000-0000-4000-8000-000000000001'
const otherFirm = '00000000-0000-4000-8000-000000000002'
const actor = '00000000-0000-4000-8000-000000000003'
const own = '00000000-0000-4000-8000-000000000004'
const otherCase = '00000000-0000-4000-8000-000000000005'
const foreign = '00000000-0000-4000-8000-000000000006'
const caseRow = {
  id: own,
  reference: 'AP_901',
  general_status: 'active',
  updated_at: '2026-12-17T10:00:00+00:00',
  title: 'Private fixture title',
  next_action: 'Private fixture next action',
  current_position: 'Private fixture current position',
  assigned_to: actor,
  original_name: 'hidden-fixture.pdf',
}

const upstream = 'synthetic-only.lex.session'
const key = 'lex_oauth_access_' + 'a'.repeat(64)
const lease = 'lex_oauth_lease_' + 'b'.repeat(64)
const issuer = 'c'.repeat(64)
const verifier = 'x'.repeat(43)

function mockKv() {
  const values = new Map<string, string>()
  return {
    values,
    async get(k: string, opts?: { type?: string }) {
      const value = values.get(k)
      if (!value) return null
      return opts?.type === 'json' ? JSON.parse(value) : value
    },
    async put(k: string, value: string) {
      values.set(k, value)
    },
    async delete(k: string) {
      values.delete(k)
    },
    async list({ prefix = '' } = {}) {
      return {
        keys: [...values.keys()]
          .filter((name) => name.startsWith(prefix))
          .map((name) => ({ name })),
        list_complete: true,
      }
    },
  }
}

function setup(signedClient = false) {
  const pair = signedClient
    ? crypto.subtle.generateKey(
        {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: 2048,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        },
        true,
        ['sign', 'verify'],
      )
    : null
  const keyId = 'synthetic-chatgpt-signing-key'
  function encode(value: unknown) {
    return Buffer.from(JSON.stringify(value)).toString('base64url')
  }

  const kv = mockKv()
  const env = {
    OAUTH_KV: kv,
    MCP_RATE_LIMITER: { limit: async () => ({ success: true }) },
    LEX_OAUTH_ENABLED: 'true',
    LEX_OAUTH_MCP_ORIGIN: mcp,
    LEX_OAUTH_APP_ORIGIN: app,
    LEX_OAUTH_PILOT_FIRM_ID: firm,
    LEX_OAUTH_ISSUER_SECRET: issuer,
    SUPABASE_URL: db,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic-only',
  }
  let revoked = false
  let assigned = true
  let mints = 0
  const consumed = new Set()
  const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.href === clientId) {
      return Response.json({
        client_id: clientId,
        client_name: 'Synthetic ChatGPT fixture',
        redirect_uris: [callback],
        token_endpoint_auth_method: pair ? 'private_key_jwt' : 'none',
        ...(pair
          ? {
              token_endpoint_auth_signing_alg: 'RS256',
              token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
              jwks_uri: jwksUrl,
            }
          : {}),
        grant_types: [
          'authorization_code',
          'refresh_token',
          'urn:ietf:params:oauth:grant-type:jwt-bearer',
        ],
        response_types: ['code'],
      })
    }
    if (url.href === jwksUrl && pair) {
      return Response.json({
        keys: [
          {
            ...(await crypto.subtle.exportKey('jwk', (await pair).publicKey)),
            alg: 'RS256',
            use: 'sig',
            kid: keyId,
          },
        ],
      })
    }
    if (url.origin !== db) throw new Error('Unmocked network request')
    // Cloudflare before 2026-12-22 rejects redirect: 'error' before making the request.
    expect(request.redirect).toBe('manual')
    if (url.pathname === '/auth/v1/user') {
      return request.headers.get('authorization') === 'Bearer ' + upstream
        ? Response.json({ id: actor })
        : Response.json({}, { status: 401 })
    }
    const inputBody = (await request.json()) as Record<string, unknown>
    if (url.pathname === '/rest/v1/rpc/crm_mcp_oauth_create_lease') {
      if (
        request.headers.get('authorization') !== 'Bearer ' + upstream ||
        inputBody['p_firm_id'] !== firm ||
        inputBody['p_issuer'] !== issuer ||
        inputBody['p_days'] !== 30
      )
        return Response.json({}, { status: 403 })
      mints++
      return Response.json({
        lease,
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      })
    }
    if (url.pathname === '/rest/v1/rpc/crm_mcp_oauth_exchange') {
      expect(request.headers.has('authorization')).toBe(false)
      if (
        revoked ||
        inputBody['p_lease'] !== lease ||
        inputBody['p_issuer'] !== issuer ||
        inputBody['p_user_id'] !== actor ||
        inputBody['p_firm_id'] !== firm
      ) {
        return Response.json(null)
      }
      const fingerprint = inputBody['p_refresh_hash']
      expect(
        fingerprint === null ||
          (typeof fingerprint === 'string' && /^[0-9a-f]{64}$/.test(fingerprint)),
      ).toBe(true)
      if (consumed.has(fingerprint)) {
        revoked = true
        return Response.json(null)
      }
      consumed.add(fingerprint)
      return Response.json({
        access: key,
        expiresAt: new Date(Date.now() + maxSeconds * 1000).toISOString(),
      })
    }
    if (url.pathname !== '/rest/v1/rpc/crm_mcp_oauth_read') throw new Error('Unexpected RPC')
    expect(request.headers.has('authorization')).toBe(false)
    if (revoked || inputBody['p_access'] !== key)
      return Response.json({ ok: false, error: 'unauthorized' })
    if (inputBody['p_operation'] === 'lex_whoami')
      return Response.json({
        ok: true,
        data: { userId: actor, firmId: firm, scopes: ['cases:read'] },
      })
    if (inputBody['p_operation'] === 'lex_search_cases') {
      return Response.json({
        ok: true,
        data: { items: assigned ? [caseRow] : [], nextOffset: null },
      })
    }
    if (inputBody['p_operation'] === 'lex_get_case') {
      const arguments_ = inputBody['p_args'] as Record<string, unknown>
      return Response.json({
        ok: true,
        data: { record: assigned && arguments_['id'] === own ? caseRow : null },
      })
    }
    throw new Error('Unexpected operation')
  })
  vi.stubGlobal('Cloudflare', { compatibilityFlags: { global_fetch_strictly_public: true } })
  vi.stubGlobal('fetch', mockFetch)
  const ctx = {
    waitUntil: () => undefined,
    passThroughOnException: () => undefined,
  } as unknown as Parameters<typeof worker.fetch>[2]
  const request = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(mcp + path, init), env, ctx)
  const authorize = async (extra: Record<string, string> = {}) => {
    const challenge = Buffer.from(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
    ).toString('base64url')
    return request(
      '/authorize?' +
        new URLSearchParams({
          client_id: clientId,
          response_type: 'code',
          redirect_uri: callback,
          state: 'test-state',
          scope: 'cases:read',
          resource: mcp + '/mcp',
          code_challenge_method: 'S256',
          code_challenge: challenge,
          ...extra,
        }),
    )
  }
  const tokenRequest = async (body: Record<string, string>) => {
    const form = new URLSearchParams(body)
    if (!pair) {
      form.set('client_id', clientId)
    } else {
      const now = Math.floor(Date.now() / 1000)
      const content =
        encode({ alg: 'RS256', kid: keyId }) +
        '.' +
        encode({
          iss: clientId,
          sub: clientId,
          aud: mcp + '/token',
          iat: now,
          exp: now + 60,
          jti: crypto.randomUUID(),
        })
      const signature = await crypto.subtle.sign(
        { name: 'RSASSA-PKCS1-v1_5' },
        (await pair).privateKey,
        new TextEncoder().encode(content),
      )
      form.set('client_assertion_type', 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer')
      form.set('client_assertion', content + '.' + Buffer.from(signature).toString('base64url'))
    }
    return request('/token', { method: 'POST', body: form })
  }
  const exchange = (code: string, extra: Record<string, string> = {}) =>
    tokenRequest({
      grant_type: 'authorization_code',
      redirect_uri: callback,
      code_verifier: verifier,
      resource: mcp + '/mcp',
      code,
      ...extra,
    })
  const refresh = (refreshToken: string, extra: Record<string, string> = {}) =>
    tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken, ...extra })
  const postConsent = (
    handle: string,
    cookie: string,
    firmId = firm,
    origin = app,
    jwt = upstream,
  ) =>
    request('/consent', {
      method: 'POST',
      headers: {
        origin,
        cookie,
        'content-type': 'application/json',
        authorization: 'Bearer ' + jwt,
      },
      body: JSON.stringify({ decision: 'approve', handle, firmId }),
    })
  const rpc = (method: string, params = {}, token?: string) =>
    request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  return {
    kv,
    env,
    ctx,
    request,
    authorize,
    exchange,
    refresh,
    postConsent,
    rpc,
    mockFetch,
    revoke: () => {
      revoked = true
    },
    mintCount: () => mints,
    removeAssignment: () => {
      assigned = false
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('LEX private ChatGPT OAuth pilot', () => {
  it('keeps canonical metadata and token requests behind the authenticated gateway', async () => {
    const { env, ctx, mockFetch } = setup()
    const upstream = 'https://worker.example'
    const gate = 'f'.repeat(64)
    const proxiable = {
      ...env,
      LEX_OAUTH_GATEWAY_ORIGIN: upstream,
      LEX_OAUTH_GATEWAY_SECRET: gate,
    }
    const resource = '/.well-known/oauth-protected-resource/mcp'
    const call = (origin: string, value?: string) =>
      worker.fetch(
        new Request(origin + resource, {
          headers: value ? { 'X-Lex-Gateway-Secret': value } : {},
        }),
        proxiable,
        ctx,
      )
    expect((await call(upstream)).status).toBe(404)
    expect((await call(upstream, 'a'.repeat(64))).status).toBe(404)
    expect((await call(mcp, gate)).status).toBe(404)
    expect(await (await call(upstream, gate)).json()).toMatchObject({
      resource: mcp + '/mcp',
      authorization_servers: [mcp],
    })
    expect(
      await (
        await worker.fetch(
          new Request(upstream + '/.well-known/oauth-authorization-server', {
            headers: { 'X-Lex-Gateway-Secret': gate },
          }),
          proxiable,
          ctx,
        )
      ).json(),
    ).toMatchObject({ issuer: mcp, token_endpoint: mcp + '/token' })
    const tokenFailure = await worker.fetch(
      new Request(upstream + '/token', {
        method: 'POST',
        headers: {
          'X-Lex-Gateway-Secret': gate,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=unauthorized_fixture',
      }),
      proxiable,
      ctx,
    )
    expect(tokenFailure.status).toBe(401)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('is disabled by default; anonymous tool discovery reads no LEX data', async () => {
    const { env, ctx, rpc, request, mockFetch } = setup()
    const off = await worker.fetch(
      new Request(mcp + '/healthz'),
      { ...env, LEX_OAUTH_ENABLED: '' },
      ctx,
    )
    expect(off.status).toBe(404)
    const protectedResource = await request('/.well-known/oauth-protected-resource/mcp')
    expect(await protectedResource.json()).toMatchObject({
      resource: mcp + '/mcp',
      authorization_servers: [mcp],
      scopes_supported: ['cases:read'],
    })
    expect(await (await request('/.well-known/oauth-authorization-server')).json()).toMatchObject({
      issuer: mcp,
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
    })
    const found = await rpc('tools/list')
    const body = (await found.json()) as {
      result: { tools: { name: string; securitySchemes: unknown }[] }
    }
    expect(body.result.tools.map((tool) => tool.name)).toEqual(['lex_search_cases', 'lex_get_case'])
    expect(body.result.tools[0]?.securitySchemes).toEqual([
      { type: 'oauth2', scopes: ['cases:read'] },
    ])
    const denied = await rpc('tools/call', { name: 'lex_search_cases' })
    expect(denied.status).toBe(401)
    expect(denied.headers.get('www-authenticate')).toContain(
      mcp + '/.well-known/oauth-protected-resource/mcp',
    )
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('accepts a pinned CIMD client’s signed private_key_jwt and verifies PKCE', async () => {
    const { authorize, postConsent, exchange, refresh } = setup(true)
    const beginning = await authorize()
    expect(beginning.status).toBe(303)
    const handle = new URL(beginning.headers.get('location') ?? '').searchParams.get('handle') ?? ''
    const cookie = (beginning.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const consent = await postConsent(handle, cookie)
    expect(consent.status).toBe(200)
    const body = (await consent.json()) as { redirectTo: string }
    const code = new URL(body.redirectTo).searchParams.get('code') ?? ''
    expect((await exchange(code, { code_verifier: 'y'.repeat(43) })).status).toBe(400)
    const response = await exchange(code)
    expect(response.status).toBe(200)
    const { refresh_token } = (await response.json()) as { refresh_token: string }
    expect((await refresh(refresh_token)).status).toBe(200)
  })

  it('rotates on refresh without any upstream session; a provider-accepted replay revokes consent', async () => {
    const { authorize, postConsent, exchange, refresh, rpc, mockFetch, kv } = setup(true)
    const beginning = await authorize()
    const handle = new URL(beginning.headers.get('location') ?? '').searchParams.get('handle') ?? ''
    const cookie = (beginning.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const consent = await postConsent(handle, cookie)
    const { redirectTo } = (await consent.json()) as { redirectTo: string }
    const code = new URL(redirectTo).searchParams.get('code') ?? ''
    const initial = await exchange(code)
    expect(initial.status).toBe(200)
    const first = (await initial.json()) as { refresh_token: string; access_token: string }
    expect(await (await refresh(first.refresh_token, { resource: mcp + '/other' })).json()).toEqual(
      { error: 'invalid_client' },
    )
    expect((await refresh(first.refresh_token, { scope: 'documents:read' })).status).toBe(401)
    const grantEntry = [...kv.values.keys()].find((key) => key.startsWith('grant:')) ?? ''
    const absolute = (JSON.parse(kv.values.get(grantEntry) ?? '') as { expiresAt: number })
      .expiresAt
    expect(absolute - Math.floor(Date.now() / 1000)).toBeGreaterThan(29 * 86_400)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.now() + (maxSeconds + 1) * 1000))
    expect((await rpc('tools/call', { name: 'lex_search_cases' }, first.access_token)).status).toBe(
      401,
    )
    mockFetch.mockClear()
    const refreshed = await refresh(first.refresh_token)
    expect(refreshed.status).toBe(200)
    const second = (await refreshed.json()) as typeof first & {
      expires_in: number
      resource: string
    }
    expect(second.refresh_token).not.toBe(first.refresh_token)
    expect(second.access_token).not.toBe(first.access_token)
    expect(second.expires_in).toBeLessThanOrEqual(maxSeconds)
    expect(second.resource).toBe(mcp + '/mcp')
    expect((JSON.parse(kv.values.get(grantEntry) ?? '') as { expiresAt: number }).expiresAt).toBe(
      absolute,
    )
    expect(JSON.stringify([...kv.values.values()])).not.toContain(lease)
    const fetched = mockFetch.mock.calls.map(([input]) => new Request(input).url)
    expect(fetched).not.toContain(db + '/auth/v1/user')
    expect(fetched).not.toContain(db + '/rest/v1/rpc/crm_mcp_oauth_create_lease')
    expect(
      (await rpc('tools/call', { name: 'lex_search_cases' }, second.access_token)).status,
    ).toBe(200)
    const replay = await refresh(first.refresh_token)
    expect(replay.status).toBe(400)
    expect(await replay.json()).toMatchObject({ error: 'invalid_grant' })
    expect(
      (await rpc('tools/call', { name: 'lex_search_cases' }, second.access_token)).status,
    ).toBe(401)
    expect((await refresh(second.refresh_token)).status).toBe(400)
  })

  it('performs the consent + PKCE exchange and never grants another firm, writes, or upstream credentials', async () => {
    const {
      kv,
      authorize,
      exchange,
      postConsent,
      rpc,
      revoke,
      mintCount,
      mockFetch,
      removeAssignment,
    } = setup()
    for (const bad of [
      { redirect_uri: 'https://chatgpt.com.evil.example/callback' },
      { client_id: 'https://untrusted.example/client.json' },
      { code_challenge_method: 'plain' },
      { resource: mcp + '/other' },
      { scope: 'documents:read' },
      { state: '' },
    ])
      expect((await authorize(bad)).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()

    const beginning = await authorize()
    expect(beginning.status).toBe(303)
    const target = new URL(beginning.headers.get('location') ?? '')
    expect(target.origin + target.pathname).toBe(app + '/conexion-chatgpt')
    const handle = target.searchParams.get('handle') ?? ''
    const cookie = (beginning.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    expect(cookie).toBeTruthy()

    expect((await postConsent(handle, cookie, firm, 'https://evil.example')).status).toBe(403)
    expect((await postConsent(handle, cookie, otherFirm)).status).toBe(403)
    expect((await postConsent(handle, '', firm)).status).toBe(400)
    expect(mintCount()).toBe(0)
    const consent = await postConsent(handle, cookie)
    expect(consent.status).toBe(200)
    expect((await postConsent(handle, cookie)).status).toBe(400)
    expect(mintCount()).toBe(1)
    const consentBody = (await consent.json()) as { redirectTo: string }
    const returned = new URL(consentBody.redirectTo)
    expect(returned.origin + returned.pathname).toBe(callback)
    expect(returned.searchParams.get('state')).toBe('test-state')
    const code = returned.searchParams.get('code') ?? ''

    expect((await exchange(code, { resource: 'https://elsewhere.example/mcp' })).status).toBe(401)
    expect((await exchange(code, { code_verifier: 'y'.repeat(43) })).status).toBe(400)
    const tokenResponse = await exchange(code)
    expect(tokenResponse.status).toBe(200)
    const tokens = (await tokenResponse.json()) as Record<string, unknown>
    expect(tokens['expires_in']).toBeGreaterThan(0)
    expect(tokens['expires_in']).toBeLessThanOrEqual(maxSeconds)
    expect(tokens['refresh_token']).toEqual(expect.any(String))
    expect(JSON.stringify(tokens)).not.toContain(lease)
    expect(JSON.stringify([...kv.values.values()])).not.toContain(lease)
    expect(JSON.stringify(tokens)).not.toContain(upstream)
    expect(JSON.stringify(tokens)).not.toContain(key)
    expect(JSON.stringify([...kv.values.values()])).not.toContain(upstream)
    expect(JSON.stringify([...kv.values.values()])).not.toContain(key)
    const access = String(tokens['access_token'])

    const result = await rpc('tools/call', { name: 'lex_search_cases' }, access)
    expect(result.status).toBe(200)
    const projection = {
      id: own,
      reference: 'AP_901',
      status: 'active',
      updated_at: caseRow.updated_at,
      url: app + '/expedientes/' + own,
    }
    const resultBody = (await result.json()) as {
      result: { structuredContent: unknown; content: unknown }
    }
    expect(resultBody.result.structuredContent).toEqual({ items: [projection], nextOffset: null })
    expect(JSON.stringify(resultBody.result.content)).not.toMatch(/Private fixture|hidden-fixture/)
    const detail = await rpc('tools/call', { name: 'lex_get_case', arguments: { id: own } }, access)
    expect(await detail.json()).toMatchObject({
      result: { structuredContent: { record: projection } },
    })
    for (const id of [otherCase, foreign]) {
      const invisible = await rpc('tools/call', { name: 'lex_get_case', arguments: { id } }, access)
      expect(await invisible.json()).toMatchObject({
        result: { structuredContent: { record: null } },
      })
    }
    const invalidSearch = await rpc(
      'tools/call',
      { name: 'lex_search_cases', arguments: { query: 'Private fixture' } },
      access,
    )
    expect(invalidSearch.status).toBe(400)
    expect((await rpc('tools/call', { name: 'lex_save_internal_draft' }, access)).status).toBe(403)
    expect((await rpc('tools/call', { name: 'lex_list_case_documents' }, access)).status).toBe(403)
    removeAssignment()
    const unassigned = await rpc(
      'tools/call',
      { name: 'lex_get_case', arguments: { id: own } },
      access,
    )
    expect(await unassigned.json()).toMatchObject({
      result: { structuredContent: { record: null } },
    })
    revoke()
    expect((await rpc('tools/call', { name: 'lex_search_cases' }, access)).status).toBe(401)
    expect((await exchange(code)).status).toBe(400)
  })
})
