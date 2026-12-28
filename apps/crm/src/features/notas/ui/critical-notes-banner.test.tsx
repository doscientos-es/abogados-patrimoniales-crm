import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
  }: {
    children: ReactNode
    to: string
    search: { nota: string }
  }) => <a href={`${to}?nota=${search.nota}`}>{children}</a>,
}))

import { CriticalNotesBanner, criticalNotesForContext } from './critical-notes-banner'

afterEach(cleanup)

const contactNote = {
  id: 'one',
  scope: 'person',
  origin_id: 'contact-1',
  contactIds: [],
  case_id: null,
  opportunity_id: null,
  critical: true,
  status: 'active',
  title: 'Advertencia de prueba',
  content: 'Contenido ficticio',
} as const

it('propaga advertencias activas sin heredar notas de otro expediente o lead', () => {
  const first = { ...contactNote, contactIds: [] }
  const notes = [
    first,
    { ...first, id: 'two', critical: false },
    { ...first, id: 'three', status: 'archived' as const },
    { ...first, id: 'four', case_id: 'unrelated-case', contactIds: ['contact-1'] },
    { ...first, id: 'five', opportunity_id: 'unrelated-lead' },
    { ...first, id: 'six', scope: 'opportunity' as const, origin_id: 'lead-1' },
  ]
  expect(criticalNotesForContext(notes, { contactId: 'contact-1' }).map((note) => note.id)).toEqual(
    ['one'],
  )
  expect(
    criticalNotesForContext(notes, {
      contactId: 'contact-1',
      leadId: 'lead-1',
      caseId: 'case-1',
    }).map((note) => note.id),
  ).toEqual(['one', 'six'])
  render(<CriticalNotesBanner notes={notes} contactId="contact-1" leadId="lead-1" />)
  expect(screen.getByRole('alert', { name: 'Advertencias críticas' })).toBeTruthy()
  expect(screen.getAllByText('Contenido ficticio')).toHaveLength(2)
  expect(
    screen
      .getAllByRole('link', { name: 'Ver nota: Advertencia de prueba' })
      .map((link) => link.getAttribute('href')),
  ).toEqual(['/notas?nota=one', '/notas?nota=six'])
})
