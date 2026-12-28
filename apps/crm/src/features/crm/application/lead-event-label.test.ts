import { describe, expect, it } from 'vitest'

import { leadEventLabel } from './lead-event-label'
import { OPPORTUNITY_STAGE_LABELS, OPPORTUNITY_STAGES } from './opportunity-stages'

describe('textos del histórico del lead', () => {
  it.each([
    ['created', 'Lead creado'],
    ['updated', 'Datos del lead actualizados'],
    ['archived', 'Lead archivado'],
    ['qualification_updated', 'Cualificación actualizada'],
    ['engagement_updated', 'Seguimiento de contratación actualizado'],
    ['lead_viability_changed', 'Viabilidad del lead actualizada'],
    ['quote_revision_requested', 'Cambios solicitados en el presupuesto'],
    ['acceptance_recorded', 'Aceptación del presupuesto registrada'],
    ['acceptance_link_created', 'Enlace de aceptación creado'],
    ['acceptance_link_revoked', 'Enlace de aceptación anulado'],
  ])('traduce %s', (type, label) => {
    expect(leadEventLabel(type, {})).toBe(label)
  })

  it('nombra todas las fases como el resto del CRM', () => {
    expect(leadEventLabel('stage_changed', { from: 'engagement', to: 'won' })).toBe(
      'Fase: Enviado al cliente → Aceptado',
    )
    for (const stage of OPPORTUNITY_STAGES) {
      expect(leadEventLabel('stage_changed', { from: stage, to: 'lost' })).toBe(
        `Fase: ${OPPORTUNITY_STAGE_LABELS[stage]} → Cerrado / Perdido`,
      )
    }
  })

  it('conserva los datos que acompañan a cada evento', () => {
    expect(leadEventLabel('communication_logged', { summary: 'Llamada breve' })).toBe(
      'Comunicación · Llamada breve',
    )
    expect(leadEventLabel('quote_approval_recorded', { reviewer: 'Ana' })).toBe(
      'Presupuesto validado por Ana',
    )
    expect(leadEventLabel('quote_sent_recorded', { recipient: 'a@example.test' })).toBe(
      'Presupuesto marcado como enviado · a@example.test',
    )
    expect(leadEventLabel('acceptance_email_verified', { email: 'a@example.test' })).toBe(
      'Correo de aceptación verificado · a@example.test',
    )
  })

  it('muestra un texto legible en registros antiguos o incompletos', () => {
    expect(leadEventLabel('legacy_internal_event', {})).toBe('Actividad del lead')
    expect(leadEventLabel('constructor', null)).toBe('Actividad del lead')
    expect(leadEventLabel('stage_changed', { from: 'old_stage', to: 'won' })).toBe(
      'Fase: Sin identificar → Aceptado',
    )
    expect(leadEventLabel('quote_approval_recorded', null)).toBe('Presupuesto validado')
  })
})
