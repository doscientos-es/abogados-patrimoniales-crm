export const CLIENT_MANUAL_FIELDS = [
  'cliente',
  'asunto',
  'referencia',
  'abogado_asignado',
  'telefono_despacho',
  'email_despacho',
] as const

export type ClientManualField = (typeof CLIENT_MANUAL_FIELDS)[number]

export function renderClientManual(template: string, values: Record<ClientManualField, string>) {
  return template.replace(/\{([a-z_]+)\}/g, (original: string, field: string) =>
    Object.hasOwn(values, field) ? values[field as ClientManualField] : original,
  )
}
