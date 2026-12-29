import { errorMessage } from '@/shared/lib/error-message'

export const MARGINAL_NOTE_TITLE_MAX = 240
export const MARGINAL_NOTE_CONTENT_MAX = 20000

/** Una versión de una nota marginal; la hoja muestra la última y el historial, todas. */
export type NotaMarginal = {
  id: string
  version: number
  expedienteId: string
  titulo: string
  contenido: string
  documentoOrigenId: string | null
  autorId: string
  creadaEn: string
  modificadaPorId: string
  modificadaEn: string
}

export type DocumentoOrigen = {
  id: string
  nombre: string
  storagePath: string
  mimeType: string
}

export type BorradorNotaMarginal = {
  notaId: string
  /** Versión sobre la que se empezó a escribir; 0 en una nota nueva. */
  versionBase: number
  titulo: string
  contenido: string
  documentoOrigenId: string | null
}

export type GuardarNotaMarginalInput = {
  expedienteId: string
  notaId: string
  versionEsperada: number
  titulo: string
  contenido: string
  documentoOrigenId: string | null
}

/** Misma regla que `crm_save_marginal_note`: autoría, o propietario/administrador. */
export function puedeEditarNotaMarginal(
  nota: Pick<NotaMarginal, 'autorId'>,
  usuarioId: string | undefined,
  rol: string | undefined,
) {
  return Boolean(usuarioId) && (nota.autorId === usuarioId || rol === 'owner' || rol === 'admin')
}

export function borradorCoincide(borrador: BorradorNotaMarginal, nota: NotaMarginal) {
  return (
    borrador.titulo.trim() === nota.titulo &&
    borrador.contenido.trim() === nota.contenido &&
    borrador.documentoOrigenId === nota.documentoOrigenId
  )
}

/** Cerrar la hoja solo conserva el borrador si hay algo escrito que se perdería. */
export function borradorSinCambios(borrador: BorradorNotaMarginal, nota: NotaMarginal | undefined) {
  return nota
    ? borradorCoincide(borrador, nota)
    : !borrador.titulo.trim() && !borrador.contenido.trim() && !borrador.documentoOrigenId
}

/** Los códigos propios de la función traen un mensaje legible; el resto (red, etc.) no. */
export function mensajeErrorNotaMarginal(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  const reason = ['42501', '22023', '40001'].includes(code)
    ? errorMessage(error, 'No se pudo guardar la nota.')
    : 'No se pudo guardar la nota. Revisa la conexión y vuelve a intentarlo.'
  return `${reason.replace(/\.?$/, '.')} Tu texto sigue aquí.`
}
