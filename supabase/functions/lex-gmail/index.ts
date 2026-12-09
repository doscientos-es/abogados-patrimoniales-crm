import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.112.4'

import {
  asConnection,
  assertActiveGmailMember,
  getMailboxAccessToken,
  getMailboxConnection,
  MailboxFailure,
  requireGmailMember,
} from './mailbox.ts'
import {
  asStaffEmail,
  decryptValue,
  digestValue,
  encryptValue,
  exchangeGoogleCode,
  GoogleFailure,
  googleAuthorizationUrl,
  isStateValue,
  randomValue,
  readGmailConfig,
  readGmailInbox,
  revokeGoogleToken,
  tokenContext,
  verifierContext,
  type GmailConfig,
} from './oauth.ts'

const env = (key: string) => Deno.env.get(key)?.trim() ?? ''
const replyHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Origin',
}

function callbackRedirect(config: GmailConfig, status: 'connected' | 'cancelled' | 'failed') {
  const target = new URL(config.appOrigin)
  target.searchParams.set('gmail', status)
  return new Response(null, { status: 303, headers: { ...replyHeaders, Location: target.href } })
}

async function completeCallback(
  config: GmailConfig,
  admin: SupabaseClient,
  query: URLSearchParams,
) {
  const fail = () => callbackRedirect(config, 'failed')
  const state = query.get('state')
  if (!isStateValue(state)) return fail()
  try {
    const hash = await digestValue(state)
    const claim = await admin.rpc('lex_gmail_claim', {
      target_firm: config.firmId,
      target_hash: hash,
    })
    const record = claim.data as null | {
      user_id: string
      email: string
      nonce: string
      verifier: string
    }
    if (claim.error || !record) return fail()
    if (query.get('error') === 'access_denied') return callbackRedirect(config, 'cancelled')
    const code = query.get('code')
    if (!code || !record.email || !record.user_id || !record.verifier || !record.nonce)
      return fail()
    const { data, error } = await admin.auth.admin.getUserById(record.user_id)
    if (
      error ||
      !data.user?.email_confirmed_at ||
      asStaffEmail(data.user.email, config.staffDomain) !== record.email
    )
      return fail()
    const member = { firmId: config.firmId, userId: record.user_id, email: record.email }
    const verifier = await decryptValue(
      config,
      record.verifier,
      verifierContext(member.firmId, member.userId, hash),
    )
    const result = await exchangeGoogleCode(config, {
      code,
      verifier,
      nonce: record.nonce,
      email: member.email,
    })
    const token = await encryptValue(
      config,
      result.refreshToken,
      tokenContext(member.firmId, member.userId, result.sub),
    )
    const saved = await admin.rpc('lex_gmail_complete', {
      target_firm: config.firmId,
      target_user: member.userId,
      target_hash: hash,
      target_email: result.email,
      target_sub: result.sub,
      target_token: token,
    })
    // Another begin/disconnect or disabled membership invalidates the closing transaction.
    return saved.error || saved.data !== true ? fail() : callbackRedirect(config, 'connected')
  } catch {
    return fail()
  }
}

Deno.serve(async (req) => {
  const projectUrl = env('SUPABASE_URL')
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
  const config = readGmailConfig(env, projectUrl)
  const origin = req.headers.get('origin')
  const allowedOrigin = origin !== null && origin === config?.appOrigin
  // No Gmail credentials or responses go to other origins. An unconfigured project
  // remains off. Allow only the configured UI origin to read that status.
  let disabledOrigin = ''
  if (!config) {
    try {
      const expected = new URL(env('LEX_GMAIL_APP_ORIGIN'))
      if (expected.protocol === 'https:' && origin === expected.origin) disabledOrigin = origin
    } catch {
      /* not configured */
    }
  }
  const headers =
    allowedOrigin || disabledOrigin
      ? {
          ...replyHeaders,
          'Access-Control-Allow-Origin': origin ?? '',
          'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
        }
      : replyHeaders
  const json = (body: Record<string, unknown>, status = 200) =>
    Response.json(body, { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (!config || !serviceKey) return json({ state: 'unavailable' }, 503)
  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  if (req.method === 'GET') return completeCallback(config, admin, new URL(req.url).searchParams)
  if (req.method !== 'POST') return json({ state: 'unavailable' }, 405)
  if (!allowedOrigin) return json({ state: 'forbidden' }, 403)
  const bearer = req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1]
  if (!bearer) return json({ state: 'forbidden' }, 401)

  try {
    const body = (await req.json()) as { action?: unknown; firmId?: unknown }
    if (!body || body.firmId !== config.firmId) return json({ state: 'forbidden' }, 403)
    const member = await requireGmailMember(config, admin, bearer)
    const selector = { target_firm: config.firmId, target_user: member.userId }

    switch (body.action) {
      case 'status': {
        const connection = await getMailboxConnection(admin, member)
        if (!connection) return json({ state: 'not-connected' })
        return json(
          connection.email === member.email
            ? { state: 'connection-ready', email: connection.email }
            : { state: 'reconnect' },
        )
      }
      case 'begin': {
        const [state, nonce, verifier] = [randomValue(), randomValue(), randomValue()]
        const [hash, challenge] = await Promise.all([digestValue(state), digestValue(verifier)])
        const encrypted = await encryptValue(
          config,
          verifier,
          verifierContext(member.firmId, member.userId, hash),
        )
        const operation = await admin.rpc('lex_gmail_begin', {
          ...selector,
          target_email: member.email,
          target_hash: hash,
          target_nonce: nonce,
          target_verifier: encrypted,
        })
        if (operation.error || operation.data !== true) return json({ state: 'unavailable' }, 503)
        return json({
          state: 'authorize',
          url: googleAuthorizationUrl(config, member.email, state, nonce, challenge),
        })
      }
      case 'inbox': {
        const mailbox = await getMailboxAccessToken(config, admin, member)
        const messages = await readGmailInbox(mailbox.email, mailbox.accessToken)
        await assertActiveGmailMember(admin, member)
        const current = await getMailboxConnection(admin, member)
        if (
          !current ||
          current.email !== mailbox.email ||
          (await digestValue(current.token)) !== mailbox.connectionTag
        )
          return json({ state: 'not-connected' })
        return json({
          state: 'connected',
          email: mailbox.email,
          messages,
          refreshedAt: new Date().toISOString(),
        })
      }
      case 'disconnect': {
        const removed = await admin.rpc('lex_gmail_disconnect', selector)
        if (removed.error) return json({ state: 'unavailable' }, 503)
        const connection = asConnection(removed.data)
        if (!connection) return json({ state: 'not-connected', revoked: true })
        let revoked = false
        try {
          const token = await decryptValue(
            config,
            connection.token,
            tokenContext(member.firmId, member.userId, connection.sub),
          )
          revoked = await revokeGoogleToken(token)
        } catch {
          /* Local deletion happened first; do not restore credentials. */
        }
        return json({ state: 'not-connected', revoked })
      }
      default:
        return json({ state: 'unavailable' }, 400)
    }
  } catch (error) {
    if (error instanceof MailboxFailure) {
      if (error.kind === 'forbidden') return json({ state: 'forbidden' }, 403)
      if (error.kind !== 'provider') return json({ state: error.kind })
    }
    if (error instanceof GoogleFailure && error.kind === 'authorization')
      return json({ state: 'reconnect' })
    return json({ state: 'unavailable' }, 503)
  }
})
