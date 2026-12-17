import { z } from 'zod'

import type { McpReadGateway, McpReadResult } from '../../domain/contracts.ts'
import { rpcRequest, scope, type PilotConfig } from './pilot.ts'

export const referencePattern = '^AP_[0-9]{1,10}$'
const caseReference = new RegExp(referencePattern)
const caseRow = z.object({
  id: z.uuid(),
  reference: z.string().regex(caseReference),
  general_status: z.string(),
  updated_at: z.iso.datetime({ offset: true }),
})
const resultPage = z.object({
  items: z.array(caseRow).max(50),
  nextOffset: z.number().int().min(0).max(10050).nullable(),
})
const resultDetail = z.object({ record: caseRow.nullable() })
const identity = z.object({ userId: z.uuid(), firmId: z.uuid(), scopes: z.array(z.string()) })
const canonicalStatus = new Map([
  ['active', 'active'],
  ['activo', 'active'],
  ['closed', 'closed'],
  ['cerrado', 'closed'],
  ['archived', 'archived'],
  ['archivado', 'archived'],
])
const result = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.record(z.string(), z.unknown()) }),
  z.object({
    ok: z.literal(false),
    error: z.enum(['unauthorized', 'forbidden', 'rate_limited', 'invalid_arguments']),
  }),
])

export function createOAuthReadGateway(config: PilotConfig): McpReadGateway {
  return {
    async read(access, operation, args) {
      const response = await rpcRequest(config, 'crm_mcp_oauth_read', {
        p_access: access,
        p_operation: operation,
        p_args: args,
      })
      if (!response.ok) throw new Error('MCP OAuth read unavailable')
      return result.parse(await response.json())
    },
    async saveDraft() {
      return forbidden
    },
  }
}

const forbidden: McpReadResult = { ok: false, error: 'forbidden' }

/** Do not pass narrative fields across the Worker’s OAuth boundary. */
export function createPilotCaseGateway(
  upstream: McpReadGateway,
  appOrigin: string,
  grant?: { readonly userId: string; readonly firmId: string },
): McpReadGateway {
  function project(row: z.infer<typeof caseRow>) {
    return {
      id: row.id,
      reference: row.reference,
      status: canonicalStatus.get(row.general_status.trim().toLowerCase()) ?? null,
      updated_at: row.updated_at,
      url: new URL('/expedientes/' + row.id, appOrigin).href,
    }
  }

  return {
    async read(key, operation, args) {
      if (!grant) return forbidden
      if (operation === 'lex_whoami') {
        const result = await upstream.read(key, operation, args)
        if (!result.ok) return result
        const data = identity.parse(result.data)
        if (
          data.userId !== grant.userId ||
          data.firmId !== grant.firmId ||
          data.scopes.length !== 1 ||
          data.scopes[0] !== scope
        )
          return forbidden
        return { ok: true, data: { scopes: [scope] } }
      }
      if (operation === 'lex_search_cases') {
        const query = args['query']
        if (typeof query !== 'string' || (query !== '' && !caseReference.test(query))) {
          return { ok: false, error: 'invalid_arguments' }
        }
        const result = await upstream.read(key, operation, args)
        if (!result.ok) return result
        const data = resultPage.parse(result.data)
        return { ok: true, data: { items: data.items.map(project), nextOffset: data.nextOffset } }
      }
      if (operation === 'lex_get_case') {
        const result = await upstream.read(key, operation, args)
        if (!result.ok) return result
        const data = resultDetail.parse(result.data)
        return { ok: true, data: { record: data.record ? project(data.record) : null } }
      }
      return forbidden
    },
    async saveDraft() {
      return forbidden
    },
  }
}
