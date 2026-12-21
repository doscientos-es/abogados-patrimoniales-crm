import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.112.4'

import {
  CASE_DOCUMENT_MIME,
  MAX_CASE_DOCUMENT_BYTES,
} from '../../../apps/crm/src/features/expedientes/application/case-document-rules.ts'

const accessPattern = /^Bearer (lex_crm_oauth_access_[0-9a-f]{64})$/
const uuidPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const fileIdPattern = /^file[-_][A-Za-z0-9_-]{1,160}$/
const fileExtensions: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
}

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

function statusFor(error: { code?: string }) {
  switch (error.code) {
    case 'LM401':
      return 401
    case '42501':
    case 'LM403':
      return 403
    case 'LM429':
      return 429
    case '22023':
      return 400
    default:
      return 503
  }
}

async function readBytes(response: Request | Response, limit: number) {
  const size = Number(response.headers.get('Content-Length'))
  if (size > limit || !response.body) return null
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      length += part.value.byteLength
      if (length > limit) {
        await reader.cancel()
        return null
      }
      chunks.push(part.value)
    }
  } finally {
    reader.releaseLock()
  }
  if (!length) return null
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function allowedUrl(value: string) {
  const url = new URL(value)
  const origins = (Deno.env.get('LEX_CHATGPT_FILE_ORIGINS') ?? '')
    .split(',')
    .map((entry) => entry.trim())
  const openAiDomain = ['openai.com', 'oaiusercontent.com', 'chatgpt.com'].some(
    (domain) => url.hostname === domain || url.hostname.endsWith('.' + domain),
  )
  if (
    url.protocol !== 'https:' ||
    !openAiDomain ||
    !origins.includes(url.origin) ||
    url.username ||
    url.password ||
    url.hash
  )
    return null
  return url
}

function matchesFile(bytes: Uint8Array, mime: string) {
  const startsWith = (signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte)
  if (mime === 'application/pdf') return startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])
  if (mime === 'image/png') return startsWith([137, 80, 78, 71, 13, 10, 26, 10])
  if (mime === 'image/jpeg') return startsWith([0xff, 0xd8, 0xff])
  return startsWith([0x50, 0x4b, 0x03, 0x04])
}

export async function handleFileImport(request: Request) {
  if (Deno.env.get('LEX_MCP_FILE_IMPORT_ENABLED') !== 'true')
    return respond({ error: 'unavailable' }, 404)
  if (request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405)
  const access = accessPattern.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!access) return respond({ error: 'unauthorized' }, 401)

  let input: Record<string, unknown>
  try {
    const bytes = await readBytes(request, 16384)
    const parsed: unknown = bytes
      ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      : null
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return respond({ error: 'invalid_attachment' }, 400)
    input = parsed as Record<string, unknown>
  } catch {
    return respond({ error: 'invalid_attachment' }, 400)
  }
  const caseId = input.caseId
  const file = input.file as Record<string, unknown> | null
  if (
    typeof caseId !== 'string' ||
    !uuidPattern.test(caseId) ||
    !file ||
    typeof file.file_id !== 'string' ||
    !fileIdPattern.test(file.file_id) ||
    typeof file.download_url !== 'string' ||
    file.download_url.length > 8192
  ) {
    return respond({ error: 'invalid_attachment' }, 400)
  }

  let source: URL | null
  try {
    source = allowedUrl(file.download_url)
  } catch {
    source = null
  }
  if (!source) return respond({ error: 'invalid_attachment_origin' }, 400)

  try {
    const db = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!db || !serviceKey) return respond({ error: 'unavailable' }, 503)
    const supabase = createClient(db, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20000) }),
      },
    })
    const actor = { p_access: access, p_case: caseId }
    const authorized = await supabase.rpc('crm_mcp_check_case_upload', actor)
    if (authorized.error)
      return respond({ error: 'upload_unavailable' }, statusFor(authorized.error))
    if (authorized.data !== true) return respond({ error: 'upload_unavailable' }, 403)

    const attachment = await fetch(source, {
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    })
    if (!attachment.ok) return respond({ error: 'attachment_unavailable' }, 400)
    const remoteMime = attachment.headers.get('Content-Type')?.split(';')[0]?.trim()
    const mime =
      remoteMime && remoteMime !== 'application/octet-stream' ? remoteMime : file.mime_type
    if (
      typeof mime !== 'string' ||
      !CASE_DOCUMENT_MIME.includes(mime) ||
      (typeof file.mime_type === 'string' && file.mime_type !== mime)
    ) {
      await attachment.body?.cancel()
      return respond({ error: 'unsupported_file_type' }, 400)
    }
    const bytes = await readBytes(attachment, MAX_CASE_DOCUMENT_BYTES)
    if (!bytes || !matchesFile(bytes, mime)) return respond({ error: 'invalid_attachment' }, 400)
    const hash = await checksum(bytes)
    const suppliedName =
      typeof file.file_name === 'string'
        ? file.file_name
            .replaceAll(/[\p{Cc}\\/]/gu, '_')
            .trim()
            .slice(0, 200)
        : ''
    const prepared = await supabase.rpc('crm_mcp_prepare_case_upload', {
      ...actor,
      p_file_id: file.file_id,
      p_name: suppliedName || 'Documento.' + fileExtensions[mime],
      p_mime: mime,
      p_size: bytes.byteLength,
      p_checksum: hash,
    })
    if (prepared.error) return respond({ error: 'upload_unavailable' }, statusFor(prepared.error))
    const { documentId, path, uploaded } = prepared.data as {
      documentId: string
      path: string
      uploaded: boolean
    }
    if (uploaded) return respond({ documentId, caseId, status: 'uploaded' })

    const bucket = supabase.storage.from('case-documents')
    const upload = await bucket.upload(path, bytes, { contentType: mime, upsert: false })
    if (upload.error) {
      // A retry can recover a storage write that completed before the DB finalized.
      const { data: existing, error } = await bucket.download(path)
      const prior =
        !error && existing?.size === bytes.byteLength ? await existing.arrayBuffer() : null
      if (!prior || (await checksum(new Uint8Array(prior))) !== hash) {
        return respond({ error: 'upload_unavailable' }, 503)
      }
    }
    const finished = await supabase.rpc('crm_mcp_finish_case_upload', {
      ...actor,
      p_document: documentId,
      p_checksum: hash,
    })
    if (finished.error || finished.data !== true) {
      return respond(
        { error: 'upload_unavailable' },
        finished.error ? statusFor(finished.error) : 503,
      )
    }
    return respond({ documentId, caseId, status: 'uploaded' })
  } catch {
    return respond({ error: 'upload_unavailable' }, 503)
  }
}
