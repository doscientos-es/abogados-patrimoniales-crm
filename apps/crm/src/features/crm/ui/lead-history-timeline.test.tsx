import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { LeadHistoryTimeline } from './lead-workspace'

afterEach(cleanup)

it('traduce el histórico sin cambiar el orden, las fechas ni los autores', () => {
  const event = (id: string, tipo: string, datos: Record<string, string>, creadoEn: string) => ({
    id,
    tipo,
    datos,
    creadoEn,
    autorId: id === '3' ? null : 'user-1',
  })
  const events = [
    event('1', 'lead_viability_changed', {}, '2026-12-28T08:58:00Z'),
    event('2', 'stage_changed', { from: 'engagement', to: 'won' }, '2026-12-21T09:00:00Z'),
    event('3', 'legacy_internal_event', {}, '2026-09-01T09:00:00Z'),
  ]
  const { container } = render(
    <LeadHistoryTimeline
      events={events}
      loading={false}
      memberNames={new Map([['user-1', 'Ana']])}
    />,
  )

  const rows = screen.getAllByRole('listitem').map((row) => ({
    fecha: row.querySelector('time')?.getAttribute('datetime'),
    textos: within(row)
      .getAllByText(/.+/, { selector: 'p' })
      .map((item) => item.textContent),
  }))
  expect(rows).toEqual([
    { fecha: events[0]?.creadoEn, textos: ['Viabilidad del lead actualizada', 'Ana'] },
    { fecha: events[1]?.creadoEn, textos: ['Fase: Enviado al cliente → Aceptado', 'Ana'] },
    { fecha: events[2]?.creadoEn, textos: ['Actividad del lead', 'Sistema'] },
  ])
  expect(container.textContent).not.toMatch(/viability|engagement|legacy|_/)
})
