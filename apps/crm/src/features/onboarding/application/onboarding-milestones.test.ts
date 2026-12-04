import { describe, expect, it } from 'vitest'

import { estadoBienvenida, hitoOnboarding, resumenOnboarding } from './onboarding-workflow'

const base = {
  expedienteId: null,
  cambioFase: '2026-09-01',
  proformaEnviada: null,
  pagoConfirmado: null,
}
const proforma = { ...base, proformaEnviada: '2026-09-01' }
const pago = { ...proforma, pagoConfirmado: '2026-09-02' }
const firmado = { ...pago, recibiFirmadoEn: '2026-09-03' }

describe('hitos operativos del onboarding', () => {
  it('separa la proforma del cobro hasta que constan ambos', () => {
    expect(resumenOnboarding(base, 'not_required')).toMatchObject({
      columna: 'proforma',
      hitos: { proforma: 'actual', pago: 'pendiente' },
    })
    expect(resumenOnboarding(proforma, 'not_required')).toMatchObject({
      columna: 'pago',
      hitos: { proforma: 'realizado', pago: 'actual' },
    })
    expect(hitoOnboarding(pago)).toBe('pago_sin_expediente')
    expect(resumenOnboarding(pago, 'pending')).toMatchObject({
      columna: 'traspaso',
      siguiente: 'Preparar el traspaso',
      hitos: { pago: 'realizado', traspaso: 'actual' },
    })
    expect(
      resumenOnboarding({ ...pago, receptorTraspasoId: 'receptor' }, 'pending').siguiente,
    ).toBe('Firmar RECIBÍ')
  })

  it('ubica el manual entre el RECIBÍ y el expediente y no presume constancia', () => {
    expect(resumenOnboarding(firmado, 'pending')).toMatchObject({
      columna: 'bienvenida',
      hitos: { traspaso: 'realizado', bienvenida: 'actual', expediente: 'pendiente' },
    })
    expect(resumenOnboarding(firmado, 'error')).toMatchObject({
      columna: 'bienvenida',
      siguiente: 'Reintentar la comprobación del manual',
    })
    expect(resumenOnboarding(firmado, 'loading').columna).toBe('bienvenida')
    expect(resumenOnboarding(firmado, 'delivered')).toMatchObject({
      columna: 'expediente',
      siguiente: 'Abrir expediente',
      hitos: { bienvenida: 'realizado', expediente: 'actual' },
    })
    expect(resumenOnboarding(firmado, 'not_required')).toMatchObject({
      columna: 'expediente',
      hitos: { bienvenida: 'no_aplica' },
    })
  })

  it('no archiva una excepción con provisión pendiente ni inventa hitos previos', () => {
    const item = { ...proforma, expedienteId: 'case-1' }
    expect(resumenOnboarding(item, 'not_required', new Date('2026-10-10T12:00:00'))).toMatchObject({
      columna: 'expediente',
      siguiente: 'Confirmar el pago pendiente',
      cobroPendiente: true,
      hitos: {
        pago: 'actual',
        traspaso: 'pendiente',
        bienvenida: 'pendiente',
        expediente: 'realizado',
      },
    })
    expect(hitoOnboarding(item)).toBe('expediente_sin_pago')
  })

  it('mantiene los expedientes pagados recientes y pliega los antiguos', () => {
    const item = { ...pago, expedienteId: 'case-1' }
    expect(resumenOnboarding(item, 'pending', new Date('2026-09-10T12:00:00'))).toMatchObject({
      columna: 'expediente',
      siguiente: 'Revisar el arranque en el expediente',
    })
    expect(resumenOnboarding(item, 'pending', new Date('2026-10-10T12:00:00'))).toMatchObject({
      columna: 'completados',
      siguiente: null,
      hitos: { expediente: 'realizado', traspaso: 'pendiente' },
    })
  })

  it('distingue confirmar que no hay manual de no poder comprobarlo', () => {
    expect(estadoBienvenida('loading', false, false)).toBe('loading')
    expect(estadoBienvenida('error', false, true)).toBe('error')
    expect(estadoBienvenida('ready', true, true)).toBe('delivered')
    expect(estadoBienvenida('ready', true, false)).toBe('pending')
    expect(estadoBienvenida('ready', false, false)).toBe('not_required')
  })
})
