import { describe, expect, it } from 'vitest'

import { renderClientManual } from './client-manual'

describe('personalizar el manual del cliente', () => {
  it('sustituye los campos conocidos sin reinterpretar el texto del cliente', () => {
    const rendered = renderClientManual('Hola {cliente} · {asunto} · {email_despacho}', {
      cliente: 'Ana {asunto}',
      asunto: 'Herencia',
      referencia: 'ONB-1',
      abogado_asignado: 'Persona ficticia',
      telefono_despacho: '',
      email_despacho: 'test@example.invalid',
    })
    expect(rendered).toBe('Hola Ana {asunto} · Herencia · test@example.invalid')
  })
})
