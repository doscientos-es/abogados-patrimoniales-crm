import { z } from 'zod'

export const crmActionScopes = [
  'leads:read',
  'contacts:read',
  'cases:read',
  'documents:read',
  'leads:write',
  'contacts:write',
  'cases:write',
] as const

export type CrmActionScope = (typeof crmActionScopes)[number]
type Subject = 'lead' | 'contact' | 'case'

const scopes = {
  lead: { read: 'leads:read', write: 'leads:write' },
  contact: { read: 'contacts:read', write: 'contacts:write' },
  case: { read: 'cases:read', write: 'cases:write' },
} as const satisfies Record<Subject, Record<'read' | 'write', CrmActionScope>>

export const caseBoardPhases = [
  'Diagnóstico – Objetivos – Estrategia',
  'Revisión y decisión',
  'Preparación y primeras actuaciones',
  'En curso',
  'Propuesta o borrador',
] as const

const uuid = z.uuid()
const title = z.string().trim().min(1).max(240)
const note = z.string().trim().max(4000)
const nonempty = (fields: object) => Object.keys(fields).length > 0
const editBase = {
  id: uuid,
  expectedVersion: z.number().int().positive().max(2_147_483_647),
}
const prepareEdit = z.discriminatedUnion('subject', [
  z.strictObject({
    ...editBase,
    subject: z.literal('lead'),
    changes: z
      .strictObject({ title: title.optional(), description: note.optional() })
      .refine(nonempty),
  }),
  z.strictObject({
    ...editBase,
    subject: z.literal('contact'),
    changes: z
      .strictObject({
        email: z.string().trim().max(254).pipe(z.email()).optional(),
        phone: z
          .string()
          .trim()
          .min(5)
          .max(32)
          .regex(/^[+0-9(). -]+$/)
          .optional(),
      })
      .refine(nonempty),
  }),
  z.strictObject({
    ...editBase,
    subject: z.literal('case'),
    changes: z
      .strictObject({
        title: title.optional(),
        nextAction: note.optional(),
        phase: z.enum(caseBoardPhases).optional(),
      })
      .refine(nonempty),
  }),
])
const approvedEdit = z.strictObject({ approvalId: uuid })
const documents = z.strictObject({
  subject: z.enum(['contact', 'case', 'task']),
  id: uuid,
  offset: z.number().int().min(0).max(10_000).default(0),
  limit: z.number().int().min(1).max(25).default(15),
})

export const crmActionInputs = {
  prepareEdit,
  approvedEdit,
  documents,
} as const

/** Needed in addition to fresh database authorization, never in place of it. */
export function crmActionRequirements(
  subject: Subject | 'task',
  action: 'read' | 'documents' | 'write',
): readonly CrmActionScope[] | null {
  if (subject === 'task' && action !== 'documents') return null
  const permissions = scopes[subject === 'task' ? 'case' : subject]
  if (action === 'documents') return [permissions.read, 'documents:read']
  if (action === 'write') return [permissions.read, permissions.write]
  return [permissions.read]
}

export function consentCoversCrmAction(
  consent: readonly CrmActionScope[],
  required: readonly CrmActionScope[] | null,
) {
  return required !== null && required.every((permission) => consent.includes(permission))
}
