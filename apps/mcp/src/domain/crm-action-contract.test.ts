import { describe, expect, it } from 'vitest'

import {
  consentCoversCrmAction,
  crmActionInputs,
  crmActionRequirements,
} from './crm-action-contract.ts'

const id = 'bf14b0c9-82d4-4833-b7bf-3b1b960ca915'

describe('LEX expanded CRM access contracts', () => {
  it('does not expand a legacy cases:read consent', () => {
    const old = ['cases:read'] as const
    expect(consentCoversCrmAction(old, crmActionRequirements('case', 'read'))).toBe(true)
    for (const entity of ['lead', 'contact', 'case', 'task'] as const) {
      expect(consentCoversCrmAction(old, crmActionRequirements(entity, 'documents'))).toBe(false)
      expect(consentCoversCrmAction(old, crmActionRequirements(entity, 'write'))).toBe(false)
    }
  })

  it('requires both scopes, including the underlying entity for documents', () => {
    expect(
      consentCoversCrmAction(['contacts:write'], crmActionRequirements('contact', 'write')),
    ).toBe(false)
    expect(
      consentCoversCrmAction(
        ['contacts:read', 'contacts:write'],
        crmActionRequirements('contact', 'write'),
      ),
    ).toBe(true)
    expect(
      consentCoversCrmAction(
        ['documents:read', 'cases:read'],
        crmActionRequirements('lead', 'documents'),
      ),
    ).toBe(false)
    expect(
      consentCoversCrmAction(
        ['documents:read', 'cases:read'],
        crmActionRequirements('task', 'documents'),
      ),
    ).toBe(true)
  })

  it('accepts versioned basic edits without normalizing unrelated data', () => {
    expect(
      crmActionInputs.prepareEdit.parse({
        subject: 'contact',
        id,
        expectedVersion: 3,
        changes: { email: '  fixture@example.test  ' },
      }),
    ).toEqual({
      subject: 'contact',
      id,
      expectedVersion: 3,
      changes: { email: 'fixture@example.test' },
    })
    expect(
      crmActionInputs.prepareEdit.safeParse({
        subject: 'case',
        id,
        expectedVersion: 8,
        changes: { nextAction: 'Revisar el expediente de prueba' },
      }).success,
    ).toBe(true)
  })

  it('rejects empty or arbitrary patches, forged identity and unsafe selectors', () => {
    const base = { subject: 'lead', id, expectedVersion: 7 }
    for (const extra of [
      { changes: {} },
      { changes: { role: 'owner' } },
      { changes: { assignedTo: id } },
      { changes: { title: '' } },
      { changes: { title: 'Prueba' }, firmId: id },
      { changes: { title: 'Prueba' }, expectedVersion: 0 },
    ])
      expect(crmActionInputs.prepareEdit.safeParse({ ...base, ...extra }).success).toBe(false)
    expect(crmActionInputs.documents.safeParse({ subject: 'case', id, limit: 26 }).success).toBe(
      false,
    )
    expect(
      crmActionInputs.documents.safeParse({ subject: 'case', id, url: 'https://example.test' })
        .success,
    ).toBe(false)
  })

  it('does not accept an edited payload, a task write or a confirmation claimed by the model', () => {
    expect(crmActionInputs.approvedEdit.safeParse({ approvalId: id }).success).toBe(true)
    expect(
      crmActionInputs.approvedEdit.safeParse({ approvalId: id, confirmed: true }).success,
    ).toBe(false)
    expect(
      crmActionInputs.approvedEdit.safeParse({ approvalId: id, changes: { title: 'Otro' } })
        .success,
    ).toBe(false)
    expect(crmActionRequirements('task', 'write')).toBeNull()
  })
})
