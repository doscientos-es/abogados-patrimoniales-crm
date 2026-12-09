import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.112.4'

import {
  asStaffEmail,
  decryptValue,
  digestValue,
  GoogleFailure,
  refreshGoogleToken,
  tokenContext,
  type GmailConfig,
} from './oauth.ts'

export class MailboxFailure extends Error {
  constructor(public readonly kind: 'forbidden' | 'provider' | 'not-connected' | 'reconnect') {
    super(kind)
  }
}

export type GmailMember = Readonly<{ firmId: string; userId: string; email: string }>
export type GmailConnection = Readonly<{ email: string; sub: string; token: string }>

export async function assertActiveGmailMember(admin: SupabaseClient, member: GmailMember) {
  const { data, error } = await admin
    .from('crm_firm_members')
    .select('user_id')
    .eq('firm_id', member.firmId)
    .eq('user_id', member.userId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw new MailboxFailure('provider')
  if (!data) throw new MailboxFailure('forbidden')
}

export async function requireGmailMember(
  config: GmailConfig,
  admin: SupabaseClient,
  bearer: string,
): Promise<GmailMember> {
  const { data, error } = await admin.auth.getUser(bearer)
  const user = data?.user
  if (error || !user || !user.email_confirmed_at) throw new MailboxFailure('forbidden')
  const email = asStaffEmail(user.email, config.staffDomain)
  if (!email) throw new MailboxFailure('forbidden')
  const member = { firmId: config.firmId, userId: user.id, email }
  await assertActiveGmailMember(admin, member)
  return member
}

export function asConnection(data: unknown): GmailConnection | null {
  if (typeof data !== 'object' || data === null) return null
  const record = data as Record<string, unknown>
  return typeof record.email === 'string' &&
    typeof record.sub === 'string' &&
    typeof record.token === 'string'
    ? { email: record.email, sub: record.sub, token: record.token }
    : null
}

export async function getMailboxConnection(admin: SupabaseClient, member: GmailMember) {
  const result = await admin.rpc('lex_gmail_connection', {
    target_firm: member.firmId,
    target_user: member.userId,
  })
  if (result.error) throw new MailboxFailure('provider')
  return asConnection(result.data)
}

/** Server-only adapter for future personal mailbox actions; never return its value to clients. */
export async function getMailboxAccessToken(
  config: GmailConfig,
  admin: SupabaseClient,
  member: GmailMember,
) {
  if (member.firmId !== config.firmId) throw new MailboxFailure('forbidden')
  const connection = await getMailboxConnection(admin, member)
  if (!connection) throw new MailboxFailure('not-connected')
  if (connection.email !== member.email) throw new MailboxFailure('reconnect')
  let refresh: string
  try {
    refresh = await decryptValue(
      config,
      connection.token,
      tokenContext(member.firmId, member.userId, connection.sub),
    )
  } catch {
    throw new MailboxFailure('reconnect')
  }
  try {
    const accessToken = await refreshGoogleToken(config, refresh)
    return {
      accessToken,
      email: connection.email,
      connectionTag: await digestValue(connection.token),
    }
  } catch (error) {
    if (error instanceof GoogleFailure && error.kind === 'authorization')
      throw new MailboxFailure('reconnect')
    throw new MailboxFailure('provider')
  }
}
