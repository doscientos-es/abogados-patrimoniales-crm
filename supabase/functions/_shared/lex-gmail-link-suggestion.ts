import {
  type GmailMatchDecision,
  type GmailMatchingInput,
  type GmailTarget,
  normalizeGmailMatchingAddress,
  resolveGmailMatch,
} from './lex-gmail-matching.ts'

const MESSAGE_ID = /^[a-zA-Z0-9_-]{1,128}$/
const FIELDS = ['From', 'To', 'Cc', 'Reply-To', 'Bcc']
const PRIVATE_REVIEW = { action: 'review' } as const

export type GmailSuggestion = Extract<GmailMatchDecision, { action: 'review' }>
type MessageHeaders = GmailMatchingInput['headers']
export type GmailSuggestionMailbox = Readonly<{
  firmId: string
  userId: string
  email: string
  accessToken: string
}>
type Directory = GmailMatchingInput['directory']

export class GmailSuggestionProviderError extends Error {
  constructor(public readonly kind: 'authorization' | 'provider') {
    super(kind)
  }
}

const object = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

function parseAddressList(value: string): string[] | null {
  if (!value || value.length > 3000 || /[\u0000-\u001f\u007f]/.test(value)) return null
  const parts: string[] = []
  let quoted = false
  let escaped = false
  let start = 0
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (escaped) escaped = false
    else if (char === '\\' && quoted) escaped = true
    else if (char === '"') quoted = !quoted
    else if (char === ',' && !quoted) {
      parts.push(value.slice(start, i).trim())
      start = i + 1
    }
  }
  if (quoted || escaped || parts.length > 19) return null
  parts.push(value.slice(start).trim())
  const addresses: string[] = []
  for (const part of parts) {
    // Deliberate subset: reject groups/comments, embedded angle brackets, obsolete syntax,
    // incomplete delivery aliases and unsupported quoted local parts, rather than strip them.
    const angle = part.match(/^((?:"(?:[^"\\]|\\.)*"|[^"<>:;()@])*)<([^<>]+)>$/u)
    const email = normalizeGmailMatchingAddress(angle?.[2] ?? part)
    if (!email) return null
    addresses.push(email)
  }
  return addresses
}

function decodeMessage(
  value: unknown,
  expectedId: string,
): { headers: MessageHeaders; direction: GmailMatchingInput['direction'] } | null {
  const message = object(value)
  if (message?.['id'] !== expectedId || !Array.isArray(message['labelIds'])) return null
  if (message['labelIds'].some((label) => ['SPAM', 'TRASH', 'DRAFT'].includes(label))) return null
  const sent = message['labelIds'].includes('SENT')
  if (!sent && !message['labelIds'].includes('INBOX')) return null
  const rows = object(message['payload'])?.['headers']
  if (!Array.isArray(rows) || rows.length > 20) return null
  const seen = new Map<string, string[]>()
  for (const raw of rows) {
    const row = object(raw)
    if (typeof row?.['name'] !== 'string' || typeof row['value'] !== 'string') return null
    const name = row['name'].toLowerCase()
    if (!FIELDS.some((field) => field.toLowerCase() === name)) continue
    // Do not inspect Bcc identities or treat a partly visible envelope as complete.
    if (name === 'bcc' || seen.has(name)) return null
    const parsed = parseAddressList(row['value'])
    if (!parsed) return null
    seen.set(name, parsed)
  }
  const from = seen.get('from') ?? []
  const toCc = [...(seen.get('to') ?? []), ...(seen.get('cc') ?? [])]
  if (from.length !== 1 || !toCc.length) return null
  return {
    direction: sent ? 'sent' : 'received',
    headers: { complete: true, from, toCc, replyTo: seen.get('reply-to') ?? [] },
  }
}

type GmailSuggestionPorts = Readonly<{
  /** Trusted owner-authenticated server capability; never constructed from a client body. */
  mailbox: GmailSuggestionMailbox
  /** One snapshot, complete before ACL filtering; never available to a client. */
  findDirectory: (
    member: Pick<GmailSuggestionMailbox, 'firmId' | 'userId'>,
    addresses: readonly string[],
  ) => Promise<Directory>
  /** Re-check both connection and member; apply CRM authorization again to the target. */
  isStillPermitted: (target: GmailTarget) => Promise<boolean>
  fetcher?: typeof fetch
}>

/**
 * One-message, preview-only composition. Input can only name a message in the authenticated
 * mailbox. No content/subject/thread/attach/write route and no automatic-link policy.
 */
export async function suggestGmailLink(
  messageId: unknown,
  ports: GmailSuggestionPorts,
): Promise<GmailSuggestion> {
  const { mailbox } = ports
  const ownAddress = normalizeGmailMatchingAddress(mailbox.email)
  if (typeof messageId !== 'string' || !MESSAGE_ID.test(messageId) || !ownAddress)
    return PRIVATE_REVIEW

  const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}`)
  url.searchParams.set('format', 'metadata')
  url.searchParams.set('fields', 'id,labelIds,payload(headers(name,value))')
  for (const field of FIELDS) url.searchParams.append('metadataHeaders', field)
  const response = await (ports.fetcher ?? fetch)(url, {
    headers: { Authorization: `Bearer ${mailbox.accessToken}` },
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  })
  if (response.status === 404) return PRIVATE_REVIEW
  if (!response.ok)
    throw new GmailSuggestionProviderError(response.status === 401 ? 'authorization' : 'provider')
  const message = decodeMessage(await response.json(), messageId)
  if (!message) return PRIVATE_REVIEW
  const sender = message.headers.from[0]
  if (
    !sender ||
    message.headers.replyTo?.some((address) => address !== sender) ||
    (message.direction === 'received'
      ? sender === ownAddress || !message.headers.toCc.includes(ownAddress)
      : sender !== ownAddress)
  )
    return PRIVATE_REVIEW

  // Only the mailbox's OAuth identity is internal until the directory also has a vetted
  // Workspace identity source. Another staff address in Cc is not skipped by domain alone.
  const addresses = [
    ...new Set([sender, ...message.headers.toCc].filter((address) => address !== ownAddress)),
  ].sort()
  if (!addresses.length || addresses.length > 10) return PRIVATE_REVIEW
  const directory = await ports.findDirectory(
    { firmId: mailbox.firmId, userId: mailbox.userId },
    addresses,
  )
  const decision = resolveGmailMatch({
    firmId: mailbox.firmId,
    mailboxEmail: ownAddress,
    headers: message.headers,
    direction: message.direction,
    verifiedInternalEmails: [],
    conversation: 'unknown',
    personalOrUnclassifiable: false,
    directory,
  })
  if (
    decision.action !== 'review' ||
    !decision.suggestedTarget ||
    !(await ports.isStillPermitted(decision.suggestedTarget))
  )
    return PRIVATE_REVIEW
  return decision
}
