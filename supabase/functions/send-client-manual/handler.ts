import { buildClientManualEmail } from './email.ts'

export type PreparedManualSend = {
  recipient: string
  clientName: string
  lawyerName: string
  manualTitle: string
  manualVersion: number
  pdfPath: string
}

export type ManualEmailMessage = {
  to: string
  subject: string
  html: string
  text: string
  pdf: { filename: string; bytes: Uint8Array }
}

export type SendClientManualDeps = {
  prepare: (input: {
    onboardingId: string
    onboardingVersion: number
  }) => Promise<PreparedManualSend | null>
  download: (pdfPath: string) => Promise<{ bytes: Uint8Array } | null>
  send: (message: ManualEmailMessage) => Promise<boolean>
}

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
}

const uuidPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function handleClientManualSendRequest(
  request: Request,
  deps: SendClientManualDeps,
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers })
  const reply = (body: Record<string, unknown>) => new Response(JSON.stringify(body), { headers })
  if (Number(request.headers.get('content-length') ?? 0) > 4096) return reply({ status: 'invalid' })
  try {
    const text = await request.text()
    if (text.length > 4096) return reply({ status: 'invalid' })
    const body = JSON.parse(text) as {
      onboardingId?: unknown
      onboardingVersion?: unknown
    } | null
    const onboardingId = body?.onboardingId
    const onboardingVersion = body?.onboardingVersion
    if (
      typeof onboardingId !== 'string' ||
      !uuidPattern.test(onboardingId) ||
      typeof onboardingVersion !== 'number' ||
      !Number.isInteger(onboardingVersion) ||
      onboardingVersion < 0
    ) {
      return reply({ status: 'invalid' })
    }
    const prepared = await deps.prepare({ onboardingId, onboardingVersion })
    if (!prepared || !emailPattern.test(prepared.recipient)) return reply({ status: 'unavailable' })
    const pdf = await deps.download(prepared.pdfPath)
    if (!pdf) return reply({ status: 'unavailable' })
    const email = buildClientManualEmail({
      clientName: prepared.clientName,
      lawyerName: prepared.lawyerName,
      manualTitle: prepared.manualTitle,
    })
    const sent = await deps.send({
      to: prepared.recipient,
      subject: email.subject,
      html: email.html,
      text: email.text,
      pdf: { filename: 'Manual del cliente.pdf', bytes: pdf.bytes },
    })
    if (!sent) return reply({ status: 'unavailable' })
    return reply({
      status: 'sent',
      manualVersion: prepared.manualVersion,
      recipient: prepared.recipient,
    })
  } catch {
    return reply({ status: 'unavailable' })
  }
}
