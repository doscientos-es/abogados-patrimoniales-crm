import { z } from 'zod'

import type { McpScope } from '../domain/contracts.ts'
import {
  caseBoardPhases,
  crmActionInputs,
  crmActionRequirements,
} from '../domain/crm-action-contract.ts'
import { MCP_TOOLS, tool } from './tools.ts'

const countLeads = tool(
  'lex_count_leads',
  'Contar leads no archivados del despacho y los asignados a mi cuenta, con desglose por fase.',
  'leads:read',
  z.strictObject({}),
  {},
)

const prepareEdit = tool(
  'lex_prepare_edit',
  'Preparar un cambio en un lead, contacto o expediente. Consulta la ficha para obtener su versión. Devuelve un enlace para revisar y confirmar el cambio en LEX. La fase mueve el expediente a la columna elegida.',
  null,
  crmActionInputs.prepareEdit,
  {
    subject: { type: 'string', enum: ['lead', 'contact', 'case'] },
    id: { type: 'string', format: 'uuid' },
    expectedVersion: { type: 'integer', minimum: 1, maximum: 2147483647 },
    changes: {
      type: 'object',
      minProperties: 1,
      additionalProperties: false,
      properties: {
        title: { type: 'string', maxLength: 240 },
        description: { type: 'string', maxLength: 4000 },
        email: { type: 'string', format: 'email', maxLength: 254 },
        phone: { type: 'string', maxLength: 32 },
        nextAction: { type: 'string', maxLength: 4000 },
        phase: { type: 'string', enum: caseBoardPhases },
      },
    },
  },
  ['subject', 'id', 'expectedVersion', 'changes'],
  false,
)

const linkedDocuments = tool(
  'lex_list_linked_documents',
  'Consultar metadatos de documentos vinculados explícitamente a un expediente, contacto o tarea.',
  'documents:read',
  crmActionInputs.documents,
  {
    subject: { type: 'string', enum: ['contact', 'case', 'task'] },
    id: { type: 'string', format: 'uuid' },
    limit: { type: 'integer', minimum: 1, maximum: 25, default: 15 },
    offset: { type: 'integer', minimum: 0, maximum: 10000, default: 0 },
  },
  ['subject', 'id'],
)

const attachmentProperties = {
  download_url: { type: 'string', maxLength: 8192 },
  file_id: { type: 'string', maxLength: 166 },
  mime_type: { type: 'string', maxLength: 160 },
  file_name: { type: 'string', maxLength: 500 },
}

export const importFile = tool(
  'lex_upload_case_document',
  'Adjuntar un archivo subido en este chat a un expediente autorizado. Consulta primero el expediente para confirmar el destino. Admite PDF, DOCX, XLSX, JPG y PNG hasta 25 MB. El documento se guarda como confidencial.',
  'documents:write',
  z.strictObject({
    caseId: z.uuid(),
    file: z.strictObject({
      download_url: z.string().url().max(8192),
      file_id: z.string().regex(/^file[-_][A-Za-z0-9_-]{1,160}$/),
      mime_type: z.string().max(160).optional(),
      file_name: z.string().max(500).optional(),
    }),
  }),
  {
    caseId: { type: 'string', format: 'uuid' },
    file: {
      type: 'object',
      properties: attachmentProperties,
      required: ['download_url', 'file_id'],
      additionalProperties: false,
    },
  },
  ['caseId', 'file'],
  false,
  { 'openai/fileParams': ['file'] },
)

export const crmTools = [
  ...MCP_TOOLS.filter(({ name }) => /^lex_(search|get)_/.test(name)),
  countLeads,
  linkedDocuments,
  {
    ...prepareEdit,
    definition: {
      ...prepareEdit.definition,
      annotations: { ...prepareEdit.definition.annotations, idempotentHint: false },
    },
  },
]

export function crmToolAllowed(
  name: string,
  args: Record<string, unknown>,
  scopes: readonly McpScope[],
) {
  if (name === prepareEdit.name || name === linkedDocuments.name) {
    const subject = z.enum(['lead', 'contact', 'case', 'task']).safeParse(args['subject'])
    if (!subject.success) return false
    const required = crmActionRequirements(
      subject.data,
      name === prepareEdit.name ? 'write' : 'documents',
    )
    return required?.every((entry) => scopes.includes(entry)) ?? false
  }
  return true
}
