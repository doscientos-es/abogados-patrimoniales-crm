import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type {
  DocumentoOrigen,
  GuardarNotaMarginalInput,
  NotaMarginal,
} from '@/features/expedientes/application/marginal-notes'
import { getSupabaseBrowserClient, type MarginalNoteRow } from '@/shared/infrastructure/supabase'

const notaFromRow = (row: MarginalNoteRow): NotaMarginal => ({
  id: row.note_id,
  version: row.version,
  expedienteId: row.case_id,
  titulo: row.title,
  contenido: row.content,
  documentoOrigenId: row.source_document_id,
  autorId: row.created_by,
  creadaEn: row.created_at,
  modificadaPorId: row.changed_by,
  modificadaEn: row.changed_at,
})

const queryKey = (firmId: string | undefined, caseId: string) => [
  'expedientes',
  firmId,
  caseId,
  'notas-marginales',
]

/** Versión actual de cada nota que el usuario puede consultar en el expediente. */
export function useNotasMarginales(firmId: string | undefined, caseId: string) {
  return useQuery({
    queryKey: queryKey(firmId, caseId),
    enabled: Boolean(firmId && caseId),
    queryFn: async (): Promise<NotaMarginal[]> => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con LEX.')
      const { data, error } = await client
        .from('crm_marginal_notes')
        .select('*')
        .eq('case_id', caseId)
        .order('created_at', { ascending: false })
        .order('note_id')
      if (error) throw error
      return data.map(notaFromRow)
    },
  })
}

export function useVersionesNotaMarginal(
  firmId: string | undefined,
  caseId: string,
  noteId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...queryKey(firmId, caseId), 'versiones', noteId],
    enabled: Boolean(firmId && caseId && noteId) && enabled,
    queryFn: async (): Promise<NotaMarginal[]> => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con LEX.')
      const { data, error } = await client
        .from('crm_marginal_note_versions')
        .select('*')
        .eq('case_id', caseId)
        .eq('note_id', noteId)
        .order('version', { ascending: false })
      if (error) throw error
      return data.map(notaFromRow)
    },
  })
}

/** Incluye versiones anteriores y archivadas: una nota puede citar un documento ya sustituido. */
export function useDocumentosOrigenNotas(
  firmId: string | undefined,
  caseId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...queryKey(firmId, caseId), 'documentos'],
    enabled: Boolean(firmId && caseId) && enabled,
    queryFn: async (): Promise<DocumentoOrigen[]> => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) throw new Error('No hay conexión con LEX.')
      const { data, error } = await client
        .from('crm_case_documents')
        .select('id, original_name, storage_path, mime_type')
        .eq('firm_id', firmId)
        .eq('case_id', caseId)
      if (error) throw error
      return data.map((row) => ({
        id: row.id,
        nombre: row.original_name,
        storagePath: row.storage_path,
        mimeType: row.mime_type,
      }))
    },
  })
}

export function useGuardarNotaMarginal(firmId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: GuardarNotaMarginalInput) => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) throw new Error('No hay un despacho activo.')
      const { error } = await client.rpc('crm_save_marginal_note', {
        p_case_id: input.expedienteId,
        p_note_id: input.notaId,
        p_expected_version: input.versionEsperada,
        p_title: input.titulo.trim(),
        p_content: input.contenido.trim(),
        p_source_document_id: input.documentoOrigenId,
      })
      if (error) throw error
    },
    // También tras un error: puede ser que otra persona haya guardado antes.
    onSettled: (_data, _error, input) => {
      void queryClient.invalidateQueries({ queryKey: queryKey(firmId, input.expedienteId) })
    },
  })
}
