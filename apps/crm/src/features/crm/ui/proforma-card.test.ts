import { expect, it } from 'vitest'

import { nuevaProforma } from '@/features/crm/application/proforma'

import { proformaHtml } from './proforma-card'

it('usa la identidad del presupuesto en el documento y en la vista previa de la proforma', () => {
  const proforma = nuevaProforma({
    presupuestoReferencia: 'PR-FICTICIO',
    version: 1,
    presBaseCents: 50000,
    presTotalCents: 60500,
    hoy: '2026-12-23',
    por: null,
  })
  const issuer = {
    legal_name: 'Despacho ficticio & asociados',
    tax_id: 'NIF-PRUEBA',
    address: 'Dirección ficticia',
    professional_registration: '',
  }
  for (const standalone of [true, false]) {
    const html = proformaHtml(
      proforma,
      { nombre: 'Cliente ficticio', email: '' },
      'Asunto',
      standalone,
      issuer,
    )
    expect(html).toContain('Despacho ficticio &amp; asociados')
    expect(html).toContain('NIF: NIF-PRUEBA')
    expect(html).toContain('Dirección ficticia')
  }
  expect(
    proformaHtml(proforma, { nombre: 'Cliente ficticio', email: '' }, 'Asunto', true),
  ).not.toContain('NIF:')
})
