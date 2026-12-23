import { describe, expect, it } from 'vitest'

import { validateSpanishDocument, validContactEmail } from './contact-validation'

describe('validación de datos de contacto', () => {
  it('comprueba DNI, NIE y CIF sin rechazar documentos extranjeros', () => {
    expect(validateSpanishDocument('12345678Z')).toBeNull()
    expect(validateSpanishDocument('12.345.678-z')).toBeNull()
    expect(validateSpanishDocument('12345Z')?.blocking).toBe(true)
    expect(validateSpanishDocument('12345678A')?.message).toMatch(/DNI o NIE/)
    expect(validateSpanishDocument('X1234567L')).toBeNull()
    expect(validateSpanishDocument('X1234567A')?.message).toMatch(/DNI o NIE/)
    expect(validateSpanishDocument('B12345674')).toBeNull()
    expect(validateSpanishDocument('B12345678')?.message).toMatch(/CIF/)
    expect(validateSpanishDocument('FR12345678901')).toBeNull()
  })

  it('avisa de documentos probablemente incompletos sin hacerlos obligatorios', () => {
    expect(validateSpanishDocument('78882')?.message).toMatch(/parece incompleto/)
    expect(validateSpanishDocument('X1234567')?.message).toMatch(/parece incompleto/)
    expect(validateSpanishDocument('FR12345678901')).toBeNull()
    expect(validateSpanishDocument('')).toBeNull()
  })

  it('exige dominio y TLD si se introduce un correo', () => {
    expect(validContactEmail('')).toBe(true)
    expect(validContactEmail('ana@ejemplo.es')).toBe(true)
    expect(validContactEmail('ana@ejemplo')).toBe(false)
    expect(validContactEmail('ana@ejemplo.')).toBe(false)
    expect(validContactEmail('ana@@ejemplo.es')).toBe(false)
  })
})
