// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import {
  asStaffEmail,
  base64Url,
  decryptValue,
  digestValue,
  encryptValue,
  GMAIL_SCOPE,
  googleAuthorizationUrl,
  normalizeGmailMessage,
  readGmailAppOrigin,
  readGmailConfig,
  readGmailInbox,
  tokenContext,
  verifyGoogleIdentity,
  verifierContext,
} from '../../../../../../supabase/functions/lex-gmail/oauth'

const vars: Record<string, string> = {
  LEX_GMAIL_CLIENT_ID: 'test-app.apps.googleusercontent.com',
  LEX_GMAIL_CLIENT_SECRET: 'example-only',
  LEX_GMAIL_FIRM_ID: '10000000-0000-4000-8000-000000000001',
  LEX_GMAIL_STAFF_DOMAIN: 'despacho.test',
  LEX_GMAIL_APP_ORIGIN: 'https://lex.test',
  LEX_GMAIL_REDIRECT_URI: 'https://api.lex.test/functions/v1/lex-gmail',
  LEX_GMAIL_ENCRYPTION_KEY: base64Url(new Uint8Array(32).fill(13)),
}
const configured = readGmailConfig((name) => vars[name] ?? '', 'https://api.lex.test')
if (!configured) throw new Error('Invalid synthetic Gmail configuration')
const config = configured
function requestUrl(value: RequestInfo | URL | undefined) {
  if (typeof value === 'string') return new URL(value)
  if (value instanceof URL) return value
  if (value instanceof Request) return new URL(value.url)
  throw new Error('Missing fixture URL')
}
const inboxEmail = 'ejemplo@despacho.test'
const member = '20000000-0000-4000-8000-000000000001'
const browserTokenHash = 'state-hash'
const sample = {
  id: 'm1',
  threadId: 't1',
  labelIds: ['INBOX'],
  internalDate: '1780000000000',
  snippet: 'Ejemplo',
  payload: {
    headers: [
      { name: 'Subject', value: 'Consulta' },
      { name: 'From', value: 'Cliente ficticio' },
    ],
  },
}

describe('Separación del Gmail local y alojado', () => {
  const localVars = {
    ...vars,
    LEX_GMAIL_LOCAL_DEV: 'true',
    LEX_GMAIL_APP_ORIGIN: 'http://127.0.0.1:8080',
    LEX_GMAIL_REDIRECT_URI: 'http://127.0.0.1:54321/functions/v1/lex-gmail',
  }
  const env = (overrides: Record<string, string> = {}) => {
    const values: Record<string, string> = { ...localVars, ...overrides }
    return (name: string) => values[name] ?? ''
  }
  const gateway = 'http://kong:8000'

  it('solo permite HTTP en loopback con opt-in desde el runtime de desarrollo', () => {
    const local = readGmailConfig(env(), gateway)
    expect(local).toMatchObject({
      appOrigin: localVars.LEX_GMAIL_APP_ORIGIN,
      redirectUri: localVars.LEX_GMAIL_REDIRECT_URI,
    })
    expect(readGmailConfig(env(), 'http://127.0.0.1:54321')).toEqual(local)
    expect(readGmailConfig(env({ LEX_GMAIL_LOCAL_DEV: '' }), gateway)).toBeNull()
    expect(readGmailConfig(env(), 'http://192.168.1.2:54321')).toBeNull()
    expect(readGmailConfig(env(), 'http://kong:8001')).toBeNull()
    expect(readGmailConfig(env({ LEX_GMAIL_STAFF_DOMAIN: '' }), gateway)).toBeNull()
  })

  it('no abre CORS ni acepta callbacks locales en una función alojada', () => {
    for (const project of ['https://project.supabase.co', 'https://api.lex.test']) {
      expect(readGmailConfig(env(), project)).toBeNull()
      expect(readGmailAppOrigin(env(), project)).toBeNull()
    }
    for (const name of ['DENO_DEPLOYMENT_ID', 'SB_REGION']) {
      const hosted = env({ [name]: 'hosted' })
      expect(readGmailConfig(hosted, gateway)).toBeNull()
      expect(readGmailAppOrigin(hosted, gateway)).toBeNull()
    }
    expect(
      readGmailAppOrigin(
        env({ LEX_GMAIL_APP_ORIGIN: 'https://localhost:8080' }),
        'https://api.lex.test',
      ),
    ).toBeNull()
    expect(readGmailConfig((name) => vars[name] ?? '', 'https://api.lex.test')).toEqual(config)
  })

  it('rechaza LAN, dominios que aparentan ser loopback y URLs con ruta o parámetros ajenos', () => {
    expect(
      readGmailAppOrigin(env({ LEX_GMAIL_APP_ORIGIN: 'http://127.0.0.1.nip.io:8080' }), gateway),
    ).toBeNull()
    expect(
      readGmailAppOrigin(
        env({ LEX_GMAIL_APP_ORIGIN: 'http://127.0.0.1:8080/?next=other' }),
        gateway,
      ),
    ).toBeNull()
    for (const badRedirect of [
      'http://192.168.1.2:54321/functions/v1/lex-gmail',
      'https://api.lex.test/functions/v1/lex-gmail',
      'http://127.0.0.1:54321/functions/v1/lex-gmail?target=other',
      'http://127.0.0.1:54321/functions/v1/other',
    ])
      expect(readGmailConfig(env({ LEX_GMAIL_REDIRECT_URI: badRedirect }), gateway)).toBeNull()
  })
})

describe('OAuth personal de Gmail', () => {
  it('solo solicita lectura y ata el flujo al callback configurado, nonce y PKCE', async () => {
    const challenge = await digestValue('one-time-verifier')
    const url = new URL(
      googleAuthorizationUrl(config, inboxEmail, 'example-state', 'example-nonce', challenge),
    )
    expect(url.origin).toBe('https://accounts.google.com')
    expect(url.searchParams.get('scope')).toBe(`openid email ${GMAIL_SCOPE}`)
    expect(url.searchParams.get('redirect_uri')).toBe(vars['LEX_GMAIL_REDIRECT_URI'])
    expect(url.searchParams.get('code_challenge')).toBe(challenge)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('nonce')).toBe('example-nonce')
    expect(asStaffEmail('EJEMPLO@DESPACHO.TEST', 'despacho.test')).toBe(inboxEmail)
    expect(asStaffEmail('ejemplo@despacho.test.evil.test', 'despacho.test')).toBeNull()
  })

  it('no acepta una ruta de callback ni un origen de retorno arbitrarios', () => {
    expect(
      readGmailConfig(
        (name) =>
          name === 'LEX_GMAIL_REDIRECT_URI'
            ? 'https://api.lex.test/functions/v1/lex-gmail?target=unsafe'
            : (vars[name] ?? ''),
        'https://api.lex.test',
      ),
    ).toBeNull()
    expect(
      readGmailConfig(
        (name) =>
          name === 'LEX_GMAIL_APP_ORIGIN' ? 'https://lex.test/redirect' : (vars[name] ?? ''),
        'https://api.lex.test',
      ),
    ).toBeNull()
  })

  it('cifra con AAD ligada al despacho, persona, cuenta y finalidad', async () => {
    const scope = tokenContext(config.firmId, member, 'google-sub')
    const encrypted = await encryptValue(config, 'synthetic-refresh-token', scope)
    expect(encrypted).not.toContain('synthetic-refresh-token')
    expect(await decryptValue(config, encrypted, scope)).toBe('synthetic-refresh-token')
    await expect(
      decryptValue(config, encrypted, tokenContext(config.firmId, member, 'other')),
    ).rejects.toThrow()
    await expect(
      decryptValue(config, encrypted, verifierContext(config.firmId, member, browserTokenHash)),
    ).rejects.toThrow()
    await expect(
      decryptValue(
        config,
        encrypted,
        tokenContext(config.firmId, crypto.randomUUID(), 'google-sub'),
      ),
    ).rejects.toThrow()
  })

  it('exige firma real, dominio verificado, sujeto, cuenta, audiencia y nonce', async () => {
    const key = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )
    const jwk = await crypto.subtle.exportKey('jwk', key.publicKey)
    const encode = (value: object) => base64Url(new TextEncoder().encode(JSON.stringify(value)))
    const claims = {
      iss: 'https://accounts.google.com',
      aud: config.clientId,
      sub: 'synthetic-sub',
      email: inboxEmail,
      email_verified: true,
      hd: config.staffDomain,
      nonce: 'one-time-nonce',
      iat: 1000,
      exp: 1400,
    }
    const sign = async (value: object) => {
      const body = `${encode({ alg: 'RS256', kid: 'test-signing-key' })}.${encode(value)}`
      const signed = await crypto.subtle.sign(
        'RSASSA-PKCS1-v1_5',
        key.privateKey,
        new TextEncoder().encode(body),
      )
      return `${body}.${base64Url(new Uint8Array(signed))}`
    }
    const verify = (token: string) =>
      verifyGoogleIdentity(
        token,
        {
          clientId: config.clientId,
          email: inboxEmail,
          domain: config.staffDomain,
          nonce: claims.nonce,
        },
        async () => jwk,
        1100,
      )
    const valid = await sign(claims)
    await expect(verify(valid)).resolves.toEqual({ sub: claims.sub, email: claims.email })
    for (const patch of [
      { hd: 'otro.test' },
      { hd: undefined },
      { email_verified: false },
      { nonce: 'wrong' },
      { aud: 'other-client' },
      { azp: 'other-client' },
      { exp: 1099 },
      { email: 'otro@despacho.test' },
    ]) {
      await expect(verify(await sign({ ...claims, ...patch }))).rejects.toThrow()
    }
    const [header, , signature] = valid.split('.')
    await expect(
      verify(`${header}.${encode({ ...claims, sub: 'modified' })}.${signature}`),
    ).rejects.toThrow()
  })
})

describe('Vista privada de recibidos', () => {
  it('no exporta el cuerpo ni permite direcciones Gmail no válidas', () => {
    const row = normalizeGmailMessage(sample, inboxEmail)
    expect(row).toMatchObject({
      threadId: 't1',
      subject: 'Consulta',
      url: 'https://mail.google.com/mail/u/?authuser=ejemplo%40despacho.test#all/t1',
    })
    expect(row).not.toHaveProperty('payload')
    expect(
      normalizeGmailMessage({ ...sample, labelIds: ['INBOX', 'TRASH'] }, inboxEmail),
    ).toBeNull()
    expect(normalizeGmailMessage({ ...sample, labelIds: ['SENT'] }, inboxEmail)).toBeNull()
    expect(normalizeGmailMessage({ ...sample, threadId: '../../escape' }, inboxEmail)).toBeNull()
  })

  it('pide solo la entrada de los últimos treinta días, metadatos de diez como máximo, y omite los borrados', async () => {
    const reply = (data: unknown, status = 200) => Response.json(data, { status })
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        reply({
          messages: Array.from({ length: 14 }, (_, i) => ({ id: `m${i}` })),
        }),
      )
      .mockImplementation(async (input) => {
        const url = requestUrl(input)
        const id = url.pathname.split('/').at(-1)
        return id === 'm9' ? reply({}, 404) : reply({ ...sample, id })
      })
    const result = await readGmailInbox(inboxEmail, 'synthetic-access-token', fetcher)
    const url = requestUrl(fetcher.mock.calls[0]?.[0])
    expect(url.searchParams.get('labelIds')).toBe('INBOX')
    expect(url.searchParams.get('q')).toBe('newer_than:30d')
    for (const [detail, opts] of fetcher.mock.calls.slice(1)) {
      const params = requestUrl(detail).searchParams
      expect(params.get('format')).toBe('full')
      expect(params.get('fields')).toContain('snippet')
      expect(params.get('fields')).not.toMatch(/body|raw|attachmentId/)
      expect(opts?.redirect).toBe('error')
    }
    expect(fetcher).toHaveBeenCalledTimes(11)
    expect(result).toHaveLength(9)
  })
})
