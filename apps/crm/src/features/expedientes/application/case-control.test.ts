import { describe, expect, it } from 'vitest'

import {
  caseAlerts,
  caseControlColumn,
  caseDependency,
  caseNextAction,
  casePhaseLabel,
  casePhaseForColumn,
  relativeDays,
} from './case-control'

const expediente = (overrides = {}) =>
  ({
    id: 'case-1',
    referencia: 'AP_11',
    contactoPrincipalId: 'contact-1',
    oportunidadId: null,
    titulo: 'Compraventa',
    area: '',
    tipoAsunto: '',
    naturaleza: 'Extrajudicial',
    estadoGeneral: 'active',
    fase: 'intake',
    estadoOperativo: 'pending',
    prioridad: 'Media',
    asignadoId: 'user-1',
    fechaApertura: '2026-01-01',
    fechaCierre: null,
    proximaAccion: '',
    dondeEstamos: '',
    version: 1,
    actualizadoEn: '2026-01-01T10:00:00Z',
    ...overrides,
  }) as never

describe('case control workflow', () => {
  it('normalizes legacy and operational phases into control board columns', () => {
    expect(caseControlColumn(expediente())).toBe('diagnosis')
    expect(caseControlColumn(expediente({ fase: 'Preparación y primeras actuaciones' }))).toBe(
      'preparation',
    )
    expect(caseControlColumn(expediente({ fase: 'Propuesta o borrador' }))).toBe('proposal')
    expect(casePhaseForColumn('in_progress')).toBe('En curso')
    expect(casePhaseLabel('intake')).toBe('Inicio')
  })

  it('labels dependencies and reports stale, unvalidated, and overdue case work', () => {
    const now = Date.parse('2026-09-07T12:00:00Z')
    const alerts = caseAlerts(
      expediente(),
      [
        {
          expedienteId: 'case-1',
          tipo: 'Plazo',
          validacion: 'Propuesto',
          estado: 'Pendiente',
          titulo: 'Contestación',
          venceEn: '2026-09-06T09:00:00Z',
        },
      ] as never,
      [],
      now,
    )
    expect(caseDependency('pending')).toBe('Debemos actuar nosotros')
    expect(alerts).toEqual(
      expect.arrayContaining([
        'Sin actuaciones registradas en más de 15 días',
        'Fecha sin validar: Contestación',
        'Tarea vencida: Contestación',
      ]),
    )
  })

  it('keeps completed proposed deadlines visible until their validation is resolved', () => {
    const now = Date.parse('2026-09-07T12:00:00Z')
    const deadline = {
      expedienteId: 'case-1',
      tipo: 'Plazo',
      estado: 'Completada',
      validacion: 'Propuesto',
      titulo: 'Contestación',
      venceEn: '2026-09-06T09:00:00Z',
    }
    const alerts = caseAlerts(expediente(), [deadline] as never, [], now)

    expect(alerts).toContain('Fecha sin validar: Contestación')
    expect(alerts).not.toContain('Tarea vencida: Contestación')
    expect(
      caseAlerts(expediente(), [{ ...deadline, validacion: 'Validado' }] as never, [], now),
    ).not.toContain('Fecha sin validar: Contestación')
  })

  it('pauses inactivity only while a manual review is due and at most for 30 days', () => {
    const alert = 'Sin actuaciones registradas en más de 15 días'
    const waiting = {
      expedienteId: 'case-1',
      tipo: 'Tarea',
      estado: 'En espera',
      esperaDesde: '2026-08-15T12:00:00Z',
      revisarEn: '2026-08-31T12:00:00Z',
    }
    const alertsAt = (date: string, review = waiting.revisarEn) =>
      caseAlerts(expediente(), [{ ...waiting, revisarEn: review }] as never, [], Date.parse(date))
    expect(alertsAt('2026-08-30T12:00:00Z')).not.toContain(alert)
    expect(alertsAt('2026-08-31T12:00:00Z')).toContain(alert)
    expect(alertsAt('2026-09-13T12:00:00Z', '2026-12-01T12:00:00Z')).not.toContain(alert)
    expect(alertsAt('2026-09-14T12:00:00Z', '2026-12-01T12:00:00Z')).toContain(alert)
  })

  it('does not flag a newly opened case without activities as inactive', () => {
    const now = Date.parse('2026-09-07T12:00:00Z')
    const alerts = caseAlerts(expediente({ fechaApertura: '2026-09-07' }), [], [], now)

    expect(alerts).not.toContain('Sin actuaciones registradas en más de 15 días')
  })

  it('flags a case once when its active next action is cancelled or blocked', () => {
    const marked = {
      expedienteId: 'case-1',
      esSiguienteAccion: true,
      estado: 'Pendiente',
      bloqueada: false,
      lineaId: 'line-1',
    }
    const rootAction = { ...marked, lineaId: null }
    expect(caseNextAction([marked, rootAction] as never, 'case-1')).toBe(rootAction)
    expect(caseAlerts(expediente(), [marked] as never, [])).not.toContain('Sin siguiente acción')
    expect(
      caseAlerts(
        expediente(),
        [
          { ...rootAction, estado: 'Cancelada' },
          { ...marked, bloqueada: true },
        ] as never,
        [],
      ).filter((item) => item === 'Sin siguiente acción'),
    ).toHaveLength(1)
    expect(caseAlerts(expediente({ estadoGeneral: 'Cerrado' }), [], [])).not.toContain(
      'Sin siguiente acción',
    )
  })

  it('formats past, current, and future movement dates', () => {
    const now = Date.parse('2026-09-07T12:00:00Z')
    expect(relativeDays('2026-09-06T12:00:00Z', now)).toBe('hace 1 día')
    expect(relativeDays('2026-09-07T12:00:00Z', now)).toBe('hoy')
    expect(relativeDays('2026-09-09T12:00:00Z', now)).toBe('dentro de 2 días')
  })

  it('compares calendar dates instead of rounding elapsed hours', () => {
    const lateToday = new Date(2026, 10, 24, 22, 48).getTime()
    expect(relativeDays('2026-11-24', lateToday)).toBe('hoy')
    expect(relativeDays('2026-11-23', lateToday)).toBe('hace 1 día')
    expect(relativeDays('2026-11-25', lateToday)).toBe('mañana')
    expect(relativeDays('invalid', lateToday)).toBe('sin fecha')
  })
})
