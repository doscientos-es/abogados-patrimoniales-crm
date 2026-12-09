import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

export const CLIENT_MANUAL_PDF_MAX_SIZE = 10 * 1024 * 1024
export const CLIENT_MANUAL_PDF_BUCKET = 'crm-client-manuals'

export async function validateClientManualPdf(file: File) {
  if (file.size > CLIENT_MANUAL_PDF_MAX_SIZE) {
    throw new Error('El PDF pesa más de 10 MB. Comprímelo e inténtalo de nuevo.')
  }
  if ((await file.slice(0, 5).text()) !== '%PDF-') {
    throw new Error('Selecciona un documento PDF válido.')
  }
}

export function saveClientManualPdf(blob: Blob, title: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Manual del cliente'}.pdf`
  link.click()
  // Keep the object URL alive while the browser starts saving the file.
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export async function downloadClientManualPdf(path: string, title: string) {
  const client = getSupabaseBrowserClient()
  if (!client) throw new Error('No hay conexión con el despacho.')
  const { data, error } = await client.storage.from(CLIENT_MANUAL_PDF_BUCKET).download(path)
  if (error || !data) throw new Error('No se pudo descargar el manual. Inténtalo de nuevo.')
  saveClientManualPdf(data, title)
}
