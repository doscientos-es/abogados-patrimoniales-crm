import { expect, it, vi } from 'vitest'

import { searchVisibleConflictMatches } from './lead-conflict-matches'

const mocks = vi.hoisted(() => ({ filter: vi.fn(), from: vi.fn() }))
vi.mock('@/shared/infrastructure/supabase', () => ({
  getSupabaseBrowserClient: () => ({ from: mocks.from }),
}))

it('matches participants against accessible cases and omits any link whose case is unavailable', async () => {
  const publicCase = {
    id: 'visible-case',
    reference: 'EXP-01',
    primary_contact_id: 'contact-1',
    deceased_contact_id: null,
  }
  mocks.from.mockImplementation((table: string) => {
    let rows: unknown[] = []
    const query = {
      select: () => query,
      eq: (field: string, value: string) => {
        mocks.filter(table, field, value)
        return query
      },
      is: () => query,
      in: (field: string, values: string[]) => {
        mocks.filter(table, field, values)
        if (field === 'contact_id') {
          rows = [
            { case_id: publicCase.id, contact_id: 'contact-2' },
            { case_id: 'unavailable-case', contact_id: 'contact-2' },
          ]
        } else if (field === 'id' || field === 'primary_contact_id') {
          rows = [publicCase]
        }
        return query
      },
      order: () => query,
      limit: () => Promise.resolve({ data: rows, error: null }),
      then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(resolve),
    }
    return query
  })

  const result = await searchVisibleConflictMatches('firm-1', ['contact-1', 'contact-2'])
  expect([...result.matches.keys()]).toEqual([publicCase.id])
  expect(result.matches.get(publicCase.id)?.reasons).toEqual(
    new Map([
      ['contact-1', new Set(['contacto principal'])],
      ['contact-2', new Set(['interviniente'])],
    ]),
  )
  expect(mocks.filter).toHaveBeenCalledWith('crm_case_participants', 'firm_id', 'firm-1')
  expect(mocks.filter).toHaveBeenCalledWith('crm_case_participants', 'confidentiality', 'normal')
})
