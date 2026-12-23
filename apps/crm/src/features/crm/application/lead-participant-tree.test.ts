import { describe, expect, it } from 'vitest'

import {
  addLeadTreeParticipant,
  readDeceasedFromLeadSnapshot,
  readLeadTreeParticipants,
} from './lead-participant-tree'

describe('datos del causante al trasladar el lead', () => {
  it('conserva los datos al reabrir el lead y al leer su copia en el expediente', () => {
    const details = addLeadTreeParticipant(
      {},
      {
        expedienteId: 'lead-1',
        contactoId: 'contact-1',
        nombre: 'Persona ficticia',
        rol: 'Causante',
        confidencialidad: 'Normal',
        datosCausante: { fechaFallecimiento: '2026-07-14', vecindadCivil: 'Catalana' },
      },
      'participant-1',
      '2026-12-01',
    )
    const persisted = JSON.parse(JSON.stringify(details))
    expect(readLeadTreeParticipants(persisted, 'lead-1')).toHaveLength(1)
    expect(readDeceasedFromLeadSnapshot(persisted, 'contact-1')).toEqual({
      nombre: 'Persona ficticia',
      fechaFallecimiento: '2026-07-14',
      vecindadCivil: 'Catalana',
    })
    expect(readDeceasedFromLeadSnapshot(persisted, 'different-contact')).toBeNull()
  })

  it('does not choose a deceased person when multiple historical links disagree', () => {
    expect(
      readDeceasedFromLeadSnapshot(
        {
          otrosIntervinientes: [
            { contactoId: 'one', rol: 'Causante', datosCausante: { vecindadCivil: 'Catalana' } },
            { contactoId: 'two', rol: 'Causante', datosCausante: { vecindadCivil: 'Común' } },
          ],
        },
        null,
      ),
    ).toBeNull()
  })
})
