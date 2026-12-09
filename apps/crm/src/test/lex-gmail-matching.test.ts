import { describe, expect, it } from 'vitest'

import {
  type GmailCandidate,
  type GmailContactMatch,
  type GmailMatchingInput,
  normalizeGmailMatchingAddress,
  resolveGmailMatch,
} from '../../../../supabase/functions/_shared/lex-gmail-matching'

const mailbox = 'staff@example.test'
const external = 'office+probate@example.test'
const teammate = 'teammate@example.test'

function candidate(id: string, extra?: Partial<GmailCandidate>): GmailCandidate {
  return { id, firmId: 'firm-1', visibility: 'available', ...extra }
}

function directory(
  cases: readonly GmailCandidate[] = [candidate('case-1')],
  leads: readonly GmailCandidate[] = [],
): readonly GmailContactMatch[] {
  return [{ email: external, contact: candidate('contact-1'), cases, openLeads: leads }]
}

const input = (changes?: Partial<GmailMatchingInput>): GmailMatchingInput => ({
  firmId: 'firm-1',
  mailboxEmail: mailbox,
  verifiedInternalEmails: [teammate],
  direction: 'received',
  headers: { from: [' Office+Probate@Example.Test '], toCc: [mailbox, teammate], complete: true },
  directory: { coverage: 'complete', matches: directory() },
  conversation: 'standalone',
  personalOrUnclassifiable: false,
  ...changes,
})

describe('verified exact mailbox identity', () => {
  it('only trims and folds case; dots and tags remain significant', () => {
    expect(normalizeGmailMatchingAddress(' A.DD+Tax@EXAMPLE.TEST ')).toBe('a.dd+tax@example.test')
    expect(
      resolveGmailMatch(
        input({ headers: { from: ['office@example.test'], toCc: [mailbox], complete: true } }),
      ),
    ).toEqual({ action: 'review' })
  })

  it.each([
    'Office <x@example.test>',
    'a@example.test, b@example.test',
    'a..b@example.test',
    'a@-example.test',
    'a@example',
    '\u212Aelvin@example.test',
    'a@exämple.test',
    'x@example.test\nBcc: other@example.test',
  ])('does not silently match an unsupported or unparsed address: %s', (email) => {
    expect(normalizeGmailMatchingAddress(email)).toBeNull()
  })
})

describe('Gmail case matching', () => {
  it('suggests a single active case by default without linking or exposing contact data', () => {
    expect(resolveGmailMatch(input())).toEqual({
      action: 'review',
      suggestedTarget: { kind: 'case', id: 'case-1' },
    })
  })

  it('requires explicit firm approval and a verified standalone/consistent message to auto-link', () => {
    expect(resolveGmailMatch(input({ automaticLinking: 'approved' }))).toEqual({
      action: 'auto-link',
      target: { kind: 'case', id: 'case-1' },
    })
    expect(
      resolveGmailMatch(input({ automaticLinking: 'approved', conversation: 'unknown' })),
    ).toEqual({ action: 'review', suggestedTarget: { kind: 'case', id: 'case-1' } })
    expect(
      resolveGmailMatch(input({ automaticLinking: 'approved', conversation: 'mixed' })),
    ).toEqual({ action: 'review' })
  })

  it('resolves the external recipients of a sent email, ignoring only verified internal users', () => {
    expect(
      resolveGmailMatch(
        input({
          direction: 'sent',
          automaticLinking: 'approved',
          headers: { from: [mailbox], toCc: [external, teammate], complete: true },
        }),
      ),
    ).toEqual({ action: 'auto-link', target: { kind: 'case', id: 'case-1' } })
    expect(
      resolveGmailMatch(
        input({
          direction: 'sent',
          automaticLinking: 'approved',
          headers: { from: [teammate], toCc: [external], complete: true },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('does not treat an unknown same-domain Cc as a trusted internal user', () => {
    expect(
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          headers: { from: [external], toCc: [mailbox, 'other@example.test'], complete: true },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('does not auto-link to either of two distinct identities in outbound To/Cc', () => {
    const another = 'lawyer@example.test'
    expect(
      resolveGmailMatch(
        input({
          direction: 'sent',
          automaticLinking: 'approved',
          headers: { from: [mailbox], toCc: [external, another], complete: true },
          directory: {
            coverage: 'complete',
            matches: [
              ...directory(),
              { email: another, contact: candidate('contact-2'), cases: [], openLeads: [] },
            ],
          },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('also detects another external participant in a received message', () => {
    const another = 'office+other@example.test'
    expect(
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          headers: { from: [external], toCc: [mailbox, another], complete: true },
          directory: {
            coverage: 'complete',
            matches: [
              ...directory(),
              {
                email: another,
                contact: candidate('contact-2'),
                cases: [candidate('case-2')],
                openLeads: [],
              },
            ],
          },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('does not infer identity or share using a conflicting Reply-To', () => {
    expect(
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          headers: {
            from: [external],
            toCc: [mailbox],
            replyTo: ['different@example.test'],
            complete: true,
          },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('stays generic for an incomplete directory, partial headers or unclassifiable message', () => {
    for (const candidate of [
      input({ directory: { coverage: 'incomplete', matches: directory() } }),
      input({ headers: { ...input().headers, complete: false } }),
      input({ personalOrUnclassifiable: true }),
      input({ headers: { ...input().headers, toCc: [] } }),
    ]) {
      expect(resolveGmailMatch({ ...candidate, automaticLinking: 'approved' })).toEqual({
        action: 'review',
      })
    }
  })

  it('compares contact uniqueness before reviewing the destination; duplicate hidden contacts do not leak', () => {
    expect(
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          directory: {
            coverage: 'complete',
            matches: [
              ...directory(),
              {
                email: external,
                contact: candidate('hidden-identity', { visibility: 'blocked' }),
                cases: [candidate('hidden-case')],
                openLeads: [],
              },
            ],
          },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('never narrows a visible and blocked case to the visible one, or falls back to lead/contact', () => {
    for (const cases of [
      [candidate('case-1'), candidate('unauthorized-case', { visibility: 'blocked' })],
      [candidate('archived-case', { visibility: 'blocked' })],
    ]) {
      expect(
        resolveGmailMatch(
          input({
            automaticLinking: 'approved',
            directory: { coverage: 'complete', matches: directory(cases, [candidate('lead-1')]) },
          }),
        ),
      ).toEqual({ action: 'review' })
    }
  })

  it('never exposes a cross-firm candidate even if an adapter unexpectedly returns it', () => {
    expect(
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          directory: {
            coverage: 'complete',
            matches: directory(
              [candidate('never-leak', { firmId: 'wrong-firm' })],
              [candidate('lead-1')],
            ),
          },
        }),
      ),
    ).toEqual({ action: 'review' })
  })
  it('does not treat duplicate join rows as distinct or ignore conflicting ACL facts', () => {
    expect(
      resolveGmailMatch(
        input({
          directory: {
            coverage: 'complete',
            matches: directory([candidate('case-1'), candidate('case-1')]),
          },
        }),
      ),
    ).toEqual({ action: 'review', suggestedTarget: { kind: 'case', id: 'case-1' } })
    expect(
      resolveGmailMatch(
        input({
          directory: {
            coverage: 'complete',
            matches: directory([
              candidate('case-1'),
              candidate('case-1', { visibility: 'blocked' }),
            ]),
          },
        }),
      ),
    ).toEqual({ action: 'review' })
  })

  it('suggests the most recent owner activity across visible cases but never auto-links by recency', () => {
    expect(
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          directory: {
            coverage: 'complete',
            matches: directory([
              candidate('case-2', { lastVisibleActivityAt: '2026-12-06T16:00:00Z' }),
              candidate('case-1', { lastOwnActivityAt: '2026-12-02T16:00:00Z' }),
            ]),
          },
        }),
      ),
    ).toEqual({ action: 'review', suggestedTarget: { kind: 'case', id: 'case-1' } })
  })

  it('uses broader visible recency only when the owner has none; never breaks ties by query order', () => {
    const latest = '2026-12-06T16:00:00Z'
    const resolve = (cases: GmailCandidate[]) =>
      resolveGmailMatch(input({ directory: { coverage: 'complete', matches: directory(cases) } }))
    expect(
      resolve([
        candidate('case-1', { lastVisibleActivityAt: latest }),
        candidate('case-2', { lastVisibleActivityAt: '2026-12-01T13:00:00Z' }),
      ]),
    ).toEqual({ action: 'review', suggestedTarget: { kind: 'case', id: 'case-1' } })
    expect(
      resolve([
        candidate('case-1', { lastOwnActivityAt: latest, lastVisibleActivityAt: latest }),
        candidate('case-2', { lastOwnActivityAt: '2026-12-06T17:00:00+01:00' }),
      ]),
    ).toEqual({ action: 'review' })
    expect(resolve([candidate('case-1'), candidate('case-2')])).toEqual({ action: 'review' })
  })

  it('prefers a unique open lead if there is no case; only suggests contact as the last option', () => {
    const resolve = (leads: GmailCandidate[]) =>
      resolveGmailMatch(
        input({
          automaticLinking: 'approved',
          directory: { coverage: 'complete', matches: directory([], leads) },
        }),
      )
    expect(resolve([candidate('lead-1')])).toEqual({
      action: 'auto-link',
      target: { kind: 'lead', id: 'lead-1' },
    })
    expect(resolve([])).toEqual({
      action: 'review',
      suggestedTarget: { kind: 'contact', id: 'contact-1' },
    })
    expect(resolve([candidate('lead-1'), candidate('lead-2')])).toEqual({ action: 'review' })
    expect(resolve([candidate('hidden-lead', { visibility: 'blocked' })])).toEqual({
      action: 'review',
    })
  })
})
