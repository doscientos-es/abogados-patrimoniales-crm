import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { readLeadTreeParticipants } from '@/features/crm/application/lead-participant-tree'
import type { OportunidadPersistida } from '@/features/crm/application/opportunity-types'
import { getSupabaseBrowserClient, type CaseRow } from '@/shared/infrastructure/supabase'

type VisibleCase = Pick<CaseRow, 'id' | 'reference' | 'primary_contact_id' | 'deceased_contact_id'>
const MATCH_LIMIT = 100

export async function searchVisibleConflictMatches(firmId: string, contactIds: string[]) {
  const client = getSupabaseBrowserClient()
  if (!client) throw new Error('No hay conexión con el despacho.')
  const cases = () =>
    client
      .from('crm_cases')
      .select('id, reference, primary_contact_id, deceased_contact_id')
      .eq('firm_id', firmId)
  const [primary, deceased, linked] = await Promise.all([
    cases()
      .in('primary_contact_id', contactIds)
      .order('id')
      .limit(MATCH_LIMIT + 1),
    cases()
      .in('deceased_contact_id', contactIds)
      .order('id')
      .limit(MATCH_LIMIT + 1),
    client
      .from('crm_case_participants')
      .select('case_id, contact_id')
      .eq('firm_id', firmId)
      .eq('confidentiality', 'normal')
      .is('details->>retiradoEn', null)
      .in('contact_id', contactIds)
      .order('id')
      .limit(MATCH_LIMIT + 1),
  ])
  if (primary.error || deceased.error || linked.error)
    throw new Error('No se pudo completar la búsqueda.')
  const caseIds = [...new Set(linked.data.slice(0, MATCH_LIMIT).map((row) => row.case_id))]
  const visible = caseIds.length ? await cases().in('id', caseIds) : { data: [], error: null }
  if (visible.error) throw new Error('No se pudo comprobar el acceso a los expedientes.')
  const matches = new Map<string, { reference: string; reasons: Map<string, Set<string>> }>()
  const add = (row: VisibleCase, contactId: string, reason: string) => {
    const match = matches.get(row.id) ?? {
      reference: row.reference,
      reasons: new Map<string, Set<string>>(),
    }
    const reasons = match.reasons.get(contactId) ?? new Set<string>()
    reasons.add(reason)
    match.reasons.set(contactId, reasons)
    matches.set(row.id, match)
  }
  for (const row of primary.data.slice(0, MATCH_LIMIT))
    add(row, row.primary_contact_id, 'contacto principal')
  for (const row of deceased.data.slice(0, MATCH_LIMIT)) {
    if (row.deceased_contact_id) add(row, row.deceased_contact_id, 'causante')
  }
  const visibleById = new Map((visible.data ?? []).map((row) => [row.id, row]))
  for (const link of linked.data.slice(0, MATCH_LIMIT)) {
    const row = visibleById.get(link.case_id)
    if (row && link.contact_id) add(row, link.contact_id, 'interviniente')
  }
  return {
    matches,
    truncated: [primary.data, deceased.data, linked.data].some((rows) => rows.length > MATCH_LIMIT),
  }
}

export function LeadConflictMatches({
  firmId,
  opportunity,
}: {
  firmId: string
  opportunity: OportunidadPersistida
}) {
  const participants = readLeadTreeParticipants(opportunity.detalles, opportunity.id)
  const names = new Map<string, string>([[opportunity.contactoId, 'Contacto principal']])
  for (const participant of participants) {
    if (participant.contactoId && !names.has(participant.contactoId))
      names.set(participant.contactoId, participant.nombre)
  }
  const search = useMutation({
    mutationFn: () => searchVisibleConflictMatches(firmId, [...names.keys()].filter(Boolean)),
  })

  return (
    <div className="space-y-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={search.isPending}
        onClick={() => search.mutate()}
      >
        {search.isPending ? 'Buscando…' : 'Buscar coincidencias en expedientes'}
      </Button>
      {participants.some((participant) => !participant.contactoId && !participant.miembroId) ? (
        <p className="text-muted-foreground text-xs">
          Revisa manualmente los intervinientes sin contacto vinculado.
        </p>
      ) : null}
      {search.isError ? (
        <p role="alert" className="text-destructive text-sm">
          No se pudo buscar. Reintenta o comprueba los expedientes manualmente.
        </p>
      ) : null}
      {search.data && !search.isPending ? (
        <div role="status" className="text-sm">
          {search.data.matches.size ? (
            <ul className="list-disc space-y-1 pl-5">
              {[...search.data.matches].map(([id, match]) => (
                <li key={id}>
                  <Link to="/expedientes/$id" params={{ id }} className="underline">
                    {match.reference}
                  </Link>
                  {' · '}
                  {[...match.reasons]
                    .map(
                      ([contactId, reasons]) =>
                        `${names.get(contactId)} (${[...reasons].join(', ')})`,
                    )
                    .join(' · ')}
                </li>
              ))}
            </ul>
          ) : (
            <p>No hay coincidencias por contacto en los expedientes consultados.</p>
          )}
          {search.data.truncated ? (
            <p>Hay más coincidencias de las que se muestran. Completa la revisión manualmente.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
