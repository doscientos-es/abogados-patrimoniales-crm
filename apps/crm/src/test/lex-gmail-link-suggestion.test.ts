import { describe, expect, it, vi } from 'vitest'

import {
  GmailSuggestionProviderError,
  suggestGmailLink,
} from '../../../../supabase/functions/_shared/lex-gmail-link-suggestion.ts'

const id = '18bc000abc'
const firmId = 'test-firm'
const mailbox = {
  firmId,
  userId: 'test-user',
  email: 'mailbox@example.test',
  accessToken: 'mock-token',
}
const email = 'contact@example.test'
const participant = { id: 'contact-1', firmId, visibility: 'available' as const }
const visible = { id: 'visible-case', firmId, visibility: 'available' as const }
const blocked = { id: 'never-return', firmId, visibility: 'blocked' as const }
const success = { action: 'review', suggestedTarget: { id: visible.id, kind: 'case' } }
const review = { action: 'review' }

function providerMessage({
  messageId = id,
  labels = ['INBOX'],
  from = `"Somebody, Test" <${email}>`,
  to = mailbox.email,
  extra = [],
}: {
  messageId?: string
  labels?: string[]
  from?: string
  to?: string
  extra?: { name: string; value: string }[]
} = {}) {
  return {
    id: messageId,
    labelIds: labels,
    payload: {
      headers: [{ name: 'From', value: from }, { name: 'To', value: to }, ...extra],
    },
  }
}

function ports(
  message: unknown = providerMessage(),
  cases = [visible] as (typeof visible | typeof blocked)[],
) {
  return {
    mailbox,
    fetcher: vi.fn<typeof fetch>(async () => Response.json(message)),
    findDirectory: vi.fn(async () => ({
      coverage: 'complete' as const,
      matches: [{ email, contact: participant, cases, openLeads: [] }],
    })),
    isStillPermitted: vi.fn(async () => true),
  }
}

describe('suggest one Gmail link from server-owned metadata', () => {
  it('fetches exactly the chosen message with the owner token and only address metadata', async () => {
    const deps = ports()
    expect(await suggestGmailLink(id, deps)).toEqual(success)
    const call = deps.fetcher.mock.calls[0]
    if (!call) throw new Error('Expected Google metadata request')
    const [url, options] = call
    if (!(url instanceof URL)) throw new Error('Expected an absolute metadata URL')
    expect(url.href).toContain(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?`)
    const params = url.searchParams
    expect(params.get('format')).toBe('metadata')
    expect(params.get('fields')).toBe('id,labelIds,payload(headers(name,value))')
    expect(params.getAll('metadataHeaders')).toEqual(['From', 'To', 'Cc', 'Reply-To', 'Bcc'])
    expect(options).toMatchObject({
      redirect: 'error',
      headers: { Authorization: 'Bearer mock-token' },
    })
    expect(deps.findDirectory).toHaveBeenCalledWith({ firmId, userId: mailbox.userId }, [email])
    expect(deps.isStillPermitted).toHaveBeenCalledOnce()
  })

  it('suggests from a sent message only with the connected email as sender', async () => {
    const deps = ports(providerMessage({ labels: ['SENT'], from: mailbox.email, to: email }))
    expect(await suggestGmailLink(id, deps)).toEqual(success)
    const spoof = ports(providerMessage({ labels: ['SENT'], from: email, to: mailbox.email }))
    expect(await suggestGmailLink(id, spoof)).toEqual(review)
    expect(spoof.findDirectory).not.toHaveBeenCalled()
  })

  it.each([
    { labels: ['INBOX', 'DRAFT'] },
    { labels: ['INBOX', 'TRASH'] },
    { labels: ['SPAM'] },
    { messageId: 'provider-returned-some-other-message' },
    { to: email },
    { to: `${mailbox.email}, group: other@example.test;` },
    { extra: [{ name: 'From', value: email }] },
    { extra: [{ name: 'Bcc', value: 'hidden@example.test' }] },
    { extra: [{ name: 'Reply-To', value: 'forward@example.test' }] },
  ])('does not even query CRM for unsupported or inconsistent metadata %j', async (input) => {
    const deps = ports(providerMessage(input))
    expect(await suggestGmailLink(id, deps)).toEqual(review)
    expect(deps.findDirectory).not.toHaveBeenCalled()
  })

  it('rejects unusable ids without contacting Gmail or CRM', async () => {
    const deps = ports()
    for (const bad of [false, null, '', 'users/other/messages', 'message?format=raw'])
      expect(await suggestGmailLink(bad, deps)).toEqual(review)
    expect(deps.fetcher).not.toHaveBeenCalled()
    expect(deps.findDirectory).not.toHaveBeenCalled()
  })

  it('treats a nonexistent or other mailbox message as generic review', async () => {
    const deps = ports()
    deps.fetcher.mockResolvedValue(new Response(null, { status: 404 }))
    expect(await suggestGmailLink(id, deps)).toEqual(review)
    expect(deps.findDirectory).not.toHaveBeenCalled()
  })

  it('returns no hidden case, count or reason when an invisible candidate is present', async () => {
    const deps = ports(providerMessage(), [visible, blocked])
    expect(await suggestGmailLink(id, deps)).toEqual(review)
    expect(deps.isStillPermitted).not.toHaveBeenCalled()
  })

  it('never folds matching domains or ignores an unknown addressee', async () => {
    const deps = ports(providerMessage({ to: `${mailbox.email}, partner@example.test` }))
    expect(await suggestGmailLink(id, deps)).toEqual(review)
    expect(deps.findDirectory).toHaveBeenCalledWith({ firmId, userId: mailbox.userId }, [
      email,
      'partner@example.test',
    ])
  })

  it('drops a suggestion if the caller loses access or changes mailbox during discovery', async () => {
    const deps = ports()
    deps.isStillPermitted.mockResolvedValue(false)
    expect(await suggestGmailLink(id, deps)).toEqual(review)
  })

  it('returns only an operational authorization error, not Google error details', async () => {
    const deps = ports()
    deps.fetcher.mockResolvedValue(new Response('provider details', { status: 401 }))
    await expect(suggestGmailLink(id, deps)).rejects.toEqual(
      new GmailSuggestionProviderError('authorization'),
    )
    expect(deps.findDirectory).not.toHaveBeenCalled()
  })
})
