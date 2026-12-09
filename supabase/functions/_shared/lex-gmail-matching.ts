export type GmailTarget = Readonly<{
  kind: 'case' | 'lead' | 'contact'
  id: string
}>

/**
 * Server-only input. A "blocked" record still participates in ambiguity checks; never pass
 * names, legal content or a reason for blocking to the matcher or return it to the caller.
 */
export type GmailCandidate = Readonly<{
  firmId: string
  id: string
  visibility: 'available' | 'blocked'
  /** Last authenticated mailbox owner's authored case act or confirmed communication. */
  lastOwnActivityAt?: string | null
  /** Last visible authored case act or communication, never the case row's updated_at. */
  lastVisibleActivityAt?: string | null
}>

export type GmailContactMatch = Readonly<{
  /** A verified exact address from a trusted CRM contact, not a Google-supplied name. */
  email: string
  contact: GmailCandidate
  cases: readonly GmailCandidate[]
  /** Only genuinely open leads; inaccessible open leads still appear as blocked. */
  openLeads: readonly GmailCandidate[]
}>

export type GmailMatchingInput = Readonly<{
  /** Actor's verified firm, not a browser-supplied tenant id. */
  firmId: string
  /**
   * Parsed Gmail header addr-specs only (no display names, Bcc, body text or guesses).
   * A header that does not fully parse must be passed as incomplete, never filtered silently.
   */
  headers: Readonly<{
    complete: boolean
    from: readonly string[]
    toCc: readonly string[]
    replyTo?: readonly string[]
  }>
  direction: 'received' | 'sent'
  mailboxEmail: string
  /** Exact verified internal addresses; a matching domain alone is not a trusted identity. */
  verifiedInternalEmails: readonly string[]
  conversation: 'standalone' | 'consistent' | 'unknown' | 'mixed'
  personalOrUnclassifiable: boolean
  directory: Readonly<{
    /** An unfiltered search inside the current firm, even for an ACL-restricted record. */
    coverage: 'complete' | 'incomplete'
    matches: readonly GmailContactMatch[]
  }>
  /** Load from the firm's server-side policy. Unset means strictly preview only. */
  automaticLinking?: 'approved'
}>

/** The only safe-to-return projection. Never include a hidden ID, count, reason or status. */
export type GmailMatchDecision =
  | { action: 'review'; suggestedTarget?: GmailTarget }
  | { action: 'auto-link'; target: GmailTarget }

const review = (): GmailMatchDecision => ({ action: 'review' })
const suggest = (target: GmailTarget): GmailMatchDecision => ({
  action: 'review',
  suggestedTarget: target,
})

/**
 * Conservative subset of already parsed RFC addr-specs. Unsupported forms remain private.
 * Do not change aliases, plus tags, dots or domains. Never use it to parse raw Gmail headers.
 */
export function normalizeGmailMatchingAddress(input: string): string | null {
  const ascii = input.trim()
  if (!/^[\x21-\x7e]+$/.test(ascii)) return null
  const value = ascii.toLowerCase()
  if (value.length > 254) return null
  const parts = value.split('@')
  const [local = '', domain = ''] = parts
  if (
    parts.length !== 2 ||
    local.length > 64 ||
    !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)
  )
    return null
  const labels = domain.split('.')
  if (
    labels.length < 2 ||
    labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    return null
  return value
}

function normalizeAll(values: readonly string[]): Set<string> | null {
  const output = new Set<string>()
  for (const value of values) {
    const normalized = normalizeGmailMatchingAddress(value)
    if (!normalized) return null
    output.add(normalized)
  }
  return output
}

function activityTime(value: string | null | undefined): number {
  const result = value ? Date.parse(value) : NaN
  return Number.isFinite(result) ? result : -Infinity
}

function freshest(
  records: readonly GmailCandidate[],
  property: 'lastOwnActivityAt' | 'lastVisibleActivityAt',
): { record: GmailCandidate | undefined; hasEvidence: boolean } {
  let latest = -Infinity
  let record: GmailCandidate | undefined
  for (const candidate of records) {
    const time = activityTime(candidate[property])
    if (time > latest) {
      latest = time
      record = candidate
    } else if (time === latest) {
      record = undefined
    }
  }
  return { record, hasEvidence: Number.isFinite(latest) }
}

function sameCandidate(a: GmailCandidate, b: GmailCandidate): boolean {
  return (
    a.firmId === b.firmId &&
    a.visibility === b.visibility &&
    activityTime(a.lastOwnActivityAt) === activityTime(b.lastOwnActivityAt) &&
    activityTime(a.lastVisibleActivityAt) === activityTime(b.lastVisibleActivityAt)
  )
}

/** Dedupe duplicate join rows, but fail closed on conflicting data rather than choosing an ACL. */
function dedupeCandidates(candidates: readonly GmailCandidate[]): GmailCandidate[] | null {
  const unique = new Map<string, GmailCandidate>()
  for (const item of candidates) {
    if (!item.id) return null
    const existing = unique.get(item.id)
    if (existing && !sameCandidate(existing, item)) return null
    unique.set(item.id, item)
  }
  return [...unique.values()]
}

export function resolveGmailMatch(input: GmailMatchingInput): GmailMatchDecision {
  if (
    !input.firmId ||
    !input.headers.complete ||
    input.headers.from.length !== 1 ||
    input.directory.coverage !== 'complete' ||
    input.personalOrUnclassifiable ||
    input.conversation === 'mixed'
  )
    return review()

  const mailbox = normalizeGmailMatchingAddress(input.mailboxEmail)
  const internal = normalizeAll(input.verifiedInternalEmails)
  const from = normalizeAll(input.headers.from)
  const toCc = normalizeAll(input.headers.toCc)
  const replyTo = normalizeAll(input.headers.replyTo ?? [])
  if (!mailbox || !internal || !from || !toCc || !replyTo || from.size !== 1) return review()
  const sender = from.values().next().value
  if (!sender || [...replyTo].some((address) => address !== sender)) return review()
  internal.add(mailbox)

  const fromExternal = !internal.has(sender)
  if (input.direction === 'received' ? !fromExternal : sender !== mailbox) return review()
  // An inbound message must actually be addressed to this mailbox (no Bcc/headerless
  // forwarding). The other external participants must not point to different identities.
  if (input.direction === 'received' && !toCc.has(mailbox)) return review()
  const externalRecipients = [...toCc].filter((address) => !internal.has(address))
  const primary = input.direction === 'received' ? [sender] : externalRecipients
  if (!primary.length) return review()
  const participants = new Set([...primary, ...externalRecipients])

  const index = new Map<string, GmailContactMatch[]>()
  for (const match of input.directory.matches) {
    const email = normalizeGmailMatchingAddress(match.email)
    if (!email || !participants.has(email)) continue
    const matches = index.get(email) ?? []
    matches.push(match)
    index.set(email, matches)
  }

  const related: GmailContactMatch[] = []
  let contactId: string | undefined
  for (const email of participants) {
    const matches = index.get(email)
    if (!matches?.length) return review()
    for (const match of matches) {
      if (
        !match.contact.id ||
        match.contact.firmId !== input.firmId ||
        match.contact.visibility !== 'available'
      )
        return review()
      if (contactId !== undefined && contactId !== match.contact.id) return review()
      contactId = match.contact.id
      related.push(match)
    }
  }
  if (!contactId) return review()

  // Association checks use the unfiltered directory; an inaccessible or archived higher
  // priority association does not fall back to a visible lead/contact or narrow the choice.
  const cases = dedupeCandidates(related.flatMap((entry) => entry.cases))
  if (
    !cases ||
    cases.some(
      (candidate) => candidate.firmId !== input.firmId || candidate.visibility !== 'available',
    )
  )
    return review()

  // Only fully checked conversations can share automatically. Unknown threads can show a
  // permitted suggestion, without implying coverage of the rest of the Gmail thread.
  const canAutoLink =
    input.automaticLinking === 'approved' &&
    (input.conversation === 'standalone' || input.conversation === 'consistent')
  const matchTarget = (target: GmailTarget): GmailMatchDecision =>
    canAutoLink ? { action: 'auto-link', target } : suggest(target)

  if (cases.length === 1 && cases[0]) return matchTarget({ kind: 'case', id: cases[0].id })
  if (cases.length > 1) {
    const own = freshest(cases, 'lastOwnActivityAt')
    const pick = own.hasEvidence ? own.record : freshest(cases, 'lastVisibleActivityAt').record
    return pick ? suggest({ kind: 'case', id: pick.id }) : review()
  }

  const leads = dedupeCandidates(related.flatMap((entry) => entry.openLeads))
  if (
    !leads ||
    leads.some((lead) => lead.firmId !== input.firmId || lead.visibility !== 'available') ||
    leads.length > 1
  )
    return review()
  if (leads[0]) return matchTarget({ kind: 'lead', id: leads[0].id })
  return suggest({ kind: 'contact', id: contactId })
}
