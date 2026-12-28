const quoteMarkers =
  /\[(?:presupuesto-lead|envio-presupuesto|seguimiento-presupuesto|modificacion-presupuesto):[0-9a-fA-F-]{8,}:v\d+\]/g

export function visibleTaskDescription(description: string | null | undefined): string {
  const value = description ?? ''
  const visible = value.replace(quoteMarkers, '')
  return visible === value ? value : visible.trim()
}

export function restoreTaskDescriptionMarkers(original: string, description: string): string {
  const markers = original.match(quoteMarkers)
  if (!markers) return description
  if (description === visibleTaskDescription(original)) return original
  return [...markers, description].filter(Boolean).join('\n')
}
