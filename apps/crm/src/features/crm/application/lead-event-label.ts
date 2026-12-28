import type { Json } from '@/shared/infrastructure/supabase'

import { OPPORTUNITY_STAGE_LABELS } from './opportunity-stages'

const EVENT_LABELS: Readonly<Record<string, string>> = {
  created: 'Lead creado',
  updated: 'Datos del lead actualizados',
  archived: 'Lead archivado',
  qualification_updated: 'Cualificación actualizada',
  engagement_updated: 'Seguimiento de contratación actualizado',
  lead_viability_changed: 'Viabilidad del lead actualizada',
  quote_revision_requested: 'Cambios solicitados en el presupuesto',
  acceptance_recorded: 'Aceptación del presupuesto registrada',
  acceptance_link_created: 'Enlace de aceptación creado',
  acceptance_link_revoked: 'Enlace de aceptación anulado',
}

const text = (value: Json | undefined) => (typeof value === 'string' ? value.trim() : '')
const withDetail = (label: string, separator: string, detail: string) =>
  detail ? `${label}${separator}${detail}` : label

function stageLabel(value: Json | undefined) {
  const stage = text(value)
  return Object.hasOwn(OPPORTUNITY_STAGE_LABELS, stage)
    ? OPPORTUNITY_STAGE_LABELS[stage as keyof typeof OPPORTUNITY_STAGE_LABELS]
    : 'Sin identificar'
}

/** Texto visible de un evento del lead. El `event_type` original sigue en la base de datos. */
export function leadEventLabel(type: string, payload: Json): string {
  const details = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  switch (type) {
    case 'communication_logged':
      return withDetail('Comunicación', ' · ', text(details['summary']))
    case 'stage_changed':
      return `Fase: ${stageLabel(details['from'])} → ${stageLabel(details['to'])}`
    case 'quote_approval_recorded':
      return withDetail('Presupuesto validado', ' por ', text(details['reviewer']))
    case 'quote_sent_recorded':
      return withDetail('Presupuesto marcado como enviado', ' · ', text(details['recipient']))
    case 'acceptance_email_verified':
      return withDetail('Correo de aceptación verificado', ' · ', text(details['email']))
    default:
      return Object.hasOwn(EVENT_LABELS, type)
        ? (EVENT_LABELS[type] ?? 'Actividad del lead')
        : 'Actividad del lead'
  }
}
