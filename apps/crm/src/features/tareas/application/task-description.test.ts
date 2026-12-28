import { describe, expect, it } from 'vitest'

import {
  marcadorModificacion,
  marcadorSeguimiento,
  tareaSeguimientoInput,
} from '@/features/crm/application/quote-acceptance'
import { leerMarcador, marcadorRevision } from '@/features/crm/application/quote-editor'
import { leerMarcadorEnvio, marcadorEnvio } from '@/features/crm/application/quote-send-task'

import { restoreTaskDescriptionMarkers, visibleTaskDescription } from './task-description'

describe('descripción de las tareas de presupuesto', () => {
  const leadId = '11111111-2222-3333-4444-555555555555'

  it.each([
    [marcadorRevision, leerMarcador],
    [marcadorEnvio, leerMarcadorEnvio],
  ])('oculta el código y conserva el vínculo al editar', (markerFor, readMarker) => {
    const original = markerFor(leadId, 2) + '\nRevisar el presupuesto.'
    expect(visibleTaskDescription(original)).toBe('Revisar el presupuesto.')
    expect(restoreTaskDescriptionMarkers(original, 'Revisar el presupuesto.')).toBe(original)
    const edited = restoreTaskDescriptionMarkers(original, 'Revisar hoy.')
    expect(visibleTaskDescription(edited)).toBe('Revisar hoy.')
    expect(readMarker(edited)).toEqual({ leadId, version: 2 })
  })

  it.each([marcadorSeguimiento, marcadorModificacion])(
    'oculta el código de seguimiento y lo conserva al editar',
    (markerFor) => {
      const marker = markerFor(leadId, 2)
      const original = marker + '\nLlamar al cliente.'
      expect(visibleTaskDescription(original)).toBe('Llamar al cliente.')
      expect(restoreTaskDescriptionMarkers(original, 'Llamar al cliente.')).toBe(original)
      expect(restoreTaskDescriptionMarkers(original, 'Llamar hoy.')).toBe(marker + '\nLlamar hoy.')
    },
  )

  it('muestra sin código la tarea que se crea al enviar un presupuesto', () => {
    const { descripcion } = tareaSeguimientoInput({
      leadId,
      referencia: 'PR-2026-0001',
      version: 1,
      cliente: 'Cliente Ficticio',
      asignadoId: 'user-1',
      venceEn: null,
    })
    expect(descripcion).toContain(marcadorSeguimiento(leadId, 1))
    expect(visibleTaskDescription(descripcion)).toMatch(/^Presupuesto PR-2026-0001 · v1 enviado/)
  })

  it('conserva el texto de una tarea normal', () => {
    const description = '  Consultar con el equipo.'
    expect(visibleTaskDescription(description)).toBe(description)
    expect(restoreTaskDescriptionMarkers(description, '')).toBe('')
  })

  it('tolera tareas sin descripción', () => {
    expect(visibleTaskDescription(undefined)).toBe('')
    expect(visibleTaskDescription(null)).toBe('')
  })
})
