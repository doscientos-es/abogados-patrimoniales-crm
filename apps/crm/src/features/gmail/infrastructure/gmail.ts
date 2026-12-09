import { FunctionsHttpError } from '@supabase/supabase-js'
import { z } from 'zod'

import { getSupabaseBrowserClient } from '@/shared/infrastructure/supabase'

const messages = z
  .array(
    z.object({
      id: z.string(),
      threadId: z.string(),
      receivedAt: z.iso.datetime(),
      from: z.string(),
      subject: z.string(),
      snippet: z.string(),
      hasAttachment: z.boolean(),
      url: z
        .string()
        .refine((value) => value.startsWith('https://mail.google.com/mail/u/?authuser=')),
    }),
  )
  .max(10)

const result = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('connected'),
    email: z.string(),
    messages,
    refreshedAt: z.iso.datetime(),
  }),
  z.object({
    state: z.literal('authorize'),
    url: z
      .string()
      .refine((url) => url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')),
  }),
  z.object({ state: z.literal('connection-ready'), email: z.string() }),
  z.object({ state: z.literal('not-connected'), revoked: z.boolean().optional() }),
  z.object({ state: z.literal('reconnect') }),
  z.object({ state: z.literal('forbidden') }),
  z.object({ state: z.literal('unavailable') }),
])

export type Preview = z.infer<typeof result>
type Action = 'status' | 'inbox' | 'begin' | 'disconnect'

export async function callPersonalGmail(
  firmId: string,
  action: Action,
  signal?: AbortSignal,
): Promise<Preview> {
  const client = getSupabaseBrowserClient()
  if (!client) return { state: 'unavailable' }
  const { data, error } = await client.functions.invoke('lex-gmail', {
    body: { action, firmId },
    ...(signal ? { signal } : {}),
  })
  let raw: unknown = data
  if (error instanceof FunctionsHttpError && error.context instanceof Response) {
    try {
      raw = await error.context.json()
    } catch {
      return { state: 'unavailable' }
    }
  } else if (error) {
    return { state: 'unavailable' }
  }
  const parsed = result.safeParse(raw)
  return parsed.success ? parsed.data : { state: 'unavailable' }
}
