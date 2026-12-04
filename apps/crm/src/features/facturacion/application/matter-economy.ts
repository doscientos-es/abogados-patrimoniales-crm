import { z } from 'zod'

export type MatterEconomyScope = 'lead' | 'onboarding' | 'case'

const cents = z.number().int()
const invoice = z.object({
  id: z.uuid(),
  reference: z.string(),
  status: z.enum([
    'draft',
    'issued',
    'partially_paid',
    'paid',
    'overdue',
    'cancelled',
    'written_off',
  ]),
  kind: z.enum(['standard', 'credit_note']),
  date: z.iso.date(),
  total_cents: cents,
  currency: z.string().regex(/^[A-Z]{3}$/),
})

export const matterEconomySchema = z.object({
  quote_cents: cents.nullable(),
  quote_reference: z.string().nullable(),
  quote_version: z.number().int().positive().nullable(),
  quote_accepted: z.boolean(),
  receipts_cents: cents,
  collected_cents: cents,
  non_eur_invoices: z.boolean(),
  invoice_count: z.number().int().nonnegative(),
  invoices: z.array(invoice),
})

export const matterEconomyKey = (firmId: string | undefined) => ['matter-economy', firmId] as const
