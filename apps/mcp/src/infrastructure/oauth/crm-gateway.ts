import { z } from 'zod'

import type { McpReadGateway, McpReadResult } from '../../domain/contracts.ts'
import { rpcRequest, type PilotConfig } from './pilot.ts'

const resultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.record(z.string(), z.unknown()) }),
  z.object({
    ok: z.literal(false),
    error: z.enum(['unauthorized', 'forbidden', 'rate_limited', 'invalid_arguments']),
  }),
])
const grantIdentity = z.object({ userId: z.uuid(), firmId: z.uuid(), scopes: z.array(z.string()) })
const forbidden: McpReadResult = { ok: false, error: 'forbidden' }

export function createCrmGateway(
  config: PilotConfig,
  grant?: { readonly userId: string; readonly firmId: string },
): McpReadGateway {
  async function readRpc(rpc: string, params: object) {
    const response = await rpcRequest(config, rpc, params)
    if (!response.ok) throw new Error('LEX CRM read unavailable')
    return resultSchema.parse(await response.json())
  }

  return {
    async read(access, operation, args) {
      if (!grant) return forbidden
      if (operation === 'lex_whoami') {
        const result = await readRpc('crm_mcp_oauth_crm_identity', { p_access: access })
        if (!result.ok) return result
        const data = grantIdentity.parse(result.data)
        if (data.firmId !== grant.firmId || data.userId !== grant.userId) return forbidden
        return { ok: true, data: { scopes: data.scopes } }
      }
      if (operation === 'lex_count_leads') {
        return readRpc('crm_mcp_oauth_count_leads', { p_access: access })
      }
      if (operation === 'lex_upload_case_document') {
        if (!config.files) return forbidden
        const response = await fetch(config.db + '/functions/v1/lex-mcp-file-import', {
          method: 'POST',
          headers: {
            apikey: config.publicKey,
            Authorization: 'Bearer ' + access,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(args),
          redirect: 'manual',
          signal: AbortSignal.timeout(60000),
        })
        if (response.status === 401) return { ok: false, error: 'unauthorized' }
        if (response.status === 403) return forbidden
        if (response.status === 429) return { ok: false, error: 'rate_limited' }
        if (response.status === 400) return { ok: false, error: 'invalid_arguments' }
        if (!response.ok) throw new Error('LEX attachment import unavailable')
        const data = z
          .object({ documentId: z.uuid(), caseId: z.uuid(), status: z.literal('uploaded') })
          .parse(await response.json())
        if (data.caseId !== args['caseId']) throw new Error('Unexpected attachment destination')
        return {
          ok: true,
          data: { ...data, url: new URL('/expedientes/' + data.caseId, config.app).href },
        }
      }
      if (operation === 'lex_prepare_edit') {
        const response = await rpcRequest(config, 'crm_mcp_oauth_prepare_edit', {
          p_access: access,
          p_subject: args['subject'],
          p_record_id: args['id'],
          p_version: args['expectedVersion'],
          p_changes: args['changes'],
        })
        if (!response.ok) {
          const error = z.object({ code: z.string() }).parse(await response.json())
          if (error.code === 'LM401') return { ok: false, error: 'unauthorized' }
          if (error.code === 'LM429') return { ok: false, error: 'rate_limited' }
          if (error.code === 'LM403' || error.code === '42501') return forbidden
          if (error.code === '22023') return { ok: false, error: 'invalid_arguments' }
          if (error.code === '40001') {
            return {
              ok: true,
              data: {
                status: 'version_changed',
                message: 'Vuelve a consultar la ficha para preparar el cambio.',
              },
            }
          }
          throw new Error('LEX review unavailable')
        }
        const data = z
          .object({
            approvalId: z.uuid(),
            expiresAt: z.iso.datetime({ offset: true }),
          })
          .parse(await response.json())
        const url = new URL('/conexion-chatgpt', config.app)
        url.searchParams.set('review', data.approvalId)
        return { ok: true, data: { ...data, status: 'pending_review', url: url.href } }
      }
      return readRpc('crm_mcp_oauth_crm_read', {
        p_access: access,
        p_operation: operation,
        p_args: args,
      })
    },
    async saveDraft() {
      return forbidden
    },
  }
}
