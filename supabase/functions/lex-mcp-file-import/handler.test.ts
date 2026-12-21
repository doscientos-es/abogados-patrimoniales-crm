import { handleFileImport } from './handler.ts'

const db = 'https://db.example.test'
const source = 'https://files.oaiusercontent.com'
const caseId = '00000000-0000-4000-8000-000000000001'
const documentId = '00000000-0000-4000-8000-000000000002'
const path = [caseId, documentId, '1'].join('/')
const access = 'lex_crm_oauth_access_' + '1'.repeat(64)

function request(origin = source) {
  return new Request('https://edge.example.test', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + access },
    body: JSON.stringify({
      caseId,
      file: {
        file_id: 'file_fixture',
        download_url: origin + '/fixture',
        mime_type: 'application/pdf',
        file_name: 'fixture.pdf',
      },
    }),
  })
}

async function runWithFetch(fetchFixture: typeof fetch, action: () => Promise<void>) {
  const savedFetch = globalThis.fetch
  const environment = {
    LEX_MCP_FILE_IMPORT_ENABLED: 'true',
    LEX_CHATGPT_FILE_ORIGINS: source,
    SUPABASE_URL: db,
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-role',
  }
  const original = Object.fromEntries(
    Object.keys(environment).map((key) => [key, Deno.env.get(key)]),
  )
  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value)
    globalThis.fetch = fetchFixture
    await action()
  } finally {
    globalThis.fetch = savedFetch
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) Deno.env.delete(key)
      else Deno.env.set(key, value)
    }
  }
}

function equal(actual: unknown, expected: unknown) {
  if (!Object.is(actual, expected))
    throw new Error('Expected ' + String(expected) + ', received ' + String(actual))
}

Deno.test('Rejects an unconfigured attachment origin before making requests', async () => {
  await runWithFetch(
    async () => {
      throw new Error('Unexpected request')
    },
    async () => {
      equal((await handleFileImport(request('https://another.oaiusercontent.com'))).status, 400)
    },
  )
})

Deno.test('Checks the exact case before downloading a ChatGPT attachment', async () => {
  let requests = 0
  await runWithFetch(
    async (input, init) => {
      const req = new Request(input, init)
      requests++
      equal(req.url, db + '/rest/v1/rpc/crm_mcp_check_case_upload')
      return Response.json({ code: '42501' }, { status: 403 })
    },
    async () => {
      equal((await handleFileImport(request())).status, 403)
    },
  )
  equal(requests, 1)
})

Deno.test('Imports an attachment into the reserved case path and returns its document ID', async () => {
  const pdf = '%PDF-1.0\nfixture'
  let stored = ''
  let reservedChecksum = ''
  await runWithFetch(
    async (input, init) => {
      const req = new Request(input, init)
      const url = new URL(req.url)
      if (url.origin === source) {
        equal(req.redirect, 'manual')
        equal(req.headers.get('authorization'), null)
        return new Response(pdf, { headers: { 'Content-Type': 'application/pdf' } })
      }
      equal(url.origin, db)
      if (url.pathname === '/rest/v1/rpc/crm_mcp_check_case_upload') {
        const body = await req.json()
        equal(body.p_case, caseId)
        equal(body.p_access, access)
        return Response.json(true)
      }
      if (url.pathname === '/rest/v1/rpc/crm_mcp_prepare_case_upload') {
        const body = await req.json()
        equal(body.p_size, pdf.length)
        equal(body.p_file_id, 'file_fixture')
        reservedChecksum = body.p_checksum
        return Response.json({ documentId, path, uploaded: false })
      }
      if (url.pathname === '/storage/v1/object/case-documents/' + path) {
        equal(req.headers.get('x-upsert'), 'false')
        stored = await req.text()
        return Response.json({ Key: path })
      }
      if (url.pathname === '/rest/v1/rpc/crm_mcp_finish_case_upload') {
        const body = await req.json()
        equal(stored, pdf)
        equal(body.p_document, documentId)
        equal(body.p_checksum, reservedChecksum)
        return Response.json(true)
      }
      throw new Error('Unexpected fixture request')
    },
    async () => {
      const response = await handleFileImport(request())
      equal(response.status, 200)
      equal((await response.json()).documentId, documentId)
    },
  )
})
