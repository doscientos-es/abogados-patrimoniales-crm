import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

import { handleClientManualSendRequest, type PreparedManualSend } from './handler.ts'

// Mismo bucket que apps/crm/src/features/configuracion/application/client-manual-pdf.ts.
// Se duplica aquí porque el despliegue de la función no empaqueta imports fuera de su carpeta.
const CLIENT_MANUAL_PDF_BUCKET = 'crm-client-manuals'

const env = (key: string) => Deno.env.get(key)?.trim() ?? ''

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function asPrepared(value: unknown): PreparedManualSend | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const data = value as Record<string, unknown>
  const recipient = data['contact_email']
  const clientName = data['contact_name']
  const lawyerName = data['lawyer_name']
  const manualTitle = data['manual_title']
  const manualVersion = data['manual_version']
  const pdfPath = data['pdf_path']
  if (
    typeof recipient !== 'string' ||
    typeof clientName !== 'string' ||
    typeof lawyerName !== 'string' ||
    typeof manualTitle !== 'string' ||
    typeof manualVersion !== 'number' ||
    typeof pdfPath !== 'string'
  ) {
    return null
  }
  return { recipient, clientName, lawyerName, manualTitle, manualVersion, pdfPath }
}

Deno.serve(async (request) => {
  const url = env('SUPABASE_URL')
  const anonKey = env('SUPABASE_ANON_KEY')
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
  const resendKey = env('RESEND_API_KEY')
  const resendFrom = env('RESEND_FROM_EMAIL')
  if (!url || !anonKey || !serviceKey || !resendKey || !resendFrom) {
    return new Response(JSON.stringify({ status: 'unavailable' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })
  }
  const bearer = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1]
  if (!bearer) {
    return new Response(JSON.stringify({ status: 'unavailable' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })
  }
  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${bearer}` } },
  })
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return handleClientManualSendRequest(request, {
    prepare: async ({ onboardingId, onboardingVersion }) => {
      const { data, error } = await userClient.rpc('crm_prepare_client_manual_send', {
        target_onboarding_id: onboardingId,
        target_expected_version: onboardingVersion,
      })
      if (error) return null
      return asPrepared(data)
    },
    download: async (pdfPath) => {
      const { data, error } = await admin.storage.from(CLIENT_MANUAL_PDF_BUCKET).download(pdfPath)
      if (error || !data) return null
      return { bytes: new Uint8Array(await data.arrayBuffer()) }
    },
    send: async (message) => {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          attachments: [{ filename: message.pdf.filename, content: toBase64(message.pdf.bytes) }],
        }),
        signal: AbortSignal.timeout(15000),
      })
      return response.ok
    },
  })
})
