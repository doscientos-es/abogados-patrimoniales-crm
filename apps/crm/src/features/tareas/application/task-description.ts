const quoteMarkers = /\[(?:presupuesto-lead|envio-presupuesto):[0-9a-fA-F-]{8,}:v\d+\]/g

export function visibleTaskDescription(description: string): string {
  const visible = description.replace(quoteMarkers, '')
  return visible === description ? description : visible.trim()
}

export function restoreTaskDescriptionMarkers(original: string, description: string): string {
  const markers = original.match(quoteMarkers)
  if (!markers) return description
  if (description === visibleTaskDescription(original)) return original
  return [...markers, description].filter(Boolean).join('\n')
}
