import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  getSupabaseBrowserClient,
  type ContactBankAccountRow,
  type Json,
} from '@/shared/infrastructure/supabase'

export type ContactBankAccountInput = {
  holder: string
  tax_id: string
  iban: string
  bank_name: string
  bic: string
  sepa_mandate: boolean
  sepa_signed_on: string | null
  mandate_status: ContactBankAccountRow['mandate_status']
  observations: string
}

export function useContactBankAccounts(
  firmId: string | undefined,
  contactId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['crm', 'contact-bank-accounts', firmId, contactId],
    enabled: Boolean(firmId && contactId && enabled),
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) return []
      const { data, error } = await client
        .from('crm_contact_bank_accounts')
        .select('*')
        .eq('firm_id', firmId)
        .eq('contact_id', contactId)
        .order('valid_from', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return data
    },
  })
}

export function useReplaceContactBankAccount(firmId: string | undefined, contactId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (bankData: ContactBankAccountInput) => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId) throw new Error('No hay un despacho activo.')
      const { data, error } = await client.rpc('crm_replace_contact_bank_account', {
        target_firm_id: firmId,
        target_contact_id: contactId,
        bank_data: bankData as unknown as Json,
      })
      if (error) throw error
      return data
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['crm', 'contact-bank-accounts', firmId, contactId],
      }),
  })
}

export function useContactMandateDocuments(firmId: string, contactId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['contact-documents', firmId, contactId, 'mandate-pdfs'],
    enabled,
    queryFn: async () => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con la base de datos.')
      const { data, error } = await client
        .from('crm_contact_documents')
        .select('id, name, original_name, storage_path')
        .eq('firm_id', firmId)
        .eq('contact_id', contactId)
        .eq('mime_type', 'application/pdf')
        .order('created_at', { ascending: false })
      if (error) throw error
      return data
    },
  })
}

export function useAttachContactBankMandate(firmId: string, contactId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ accountId, documentId }: { accountId: string; documentId: string }) => {
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('No hay conexión con la base de datos.')
      const { data, error } = await client.rpc('crm_attach_contact_bank_mandate', {
        target_account_id: accountId,
        target_document_id: documentId,
      })
      if (error) throw error
      return data
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['crm', 'contact-bank-accounts', firmId, contactId],
      }),
  })
}

export async function downloadContactMandate(document: {
  storage_path: string
  original_name: string
}) {
  const client = getSupabaseBrowserClient()
  if (!client) throw new Error('No hay conexión con la base de datos.')
  const { data, error } = await client.storage
    .from('contact-documents')
    .createSignedUrl(document.storage_path, 60, { download: document.original_name })
  if (error || !data?.signedUrl) throw new Error('No se pudo descargar el mandato.')
  const link = window.document.createElement('a')
  link.href = data.signedUrl
  link.click()
}
