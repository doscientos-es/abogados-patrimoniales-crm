import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { buttonVariants } from '@/components/ui/button'
import { useContactos } from '@/features/contactos'
import { useActualizarDetallesOportunidad, useMiembrosDespacho } from '@/features/crm'
import { nombreCompletoContacto } from '@/features/crm/application/contact-autocomplete'
import {
  addLeadTreeParticipant,
  readLeadTreeParticipants,
  removeLeadTreeParticipants,
  reorderLeadTreeParticipants,
  updateLeadTreeParticipant,
} from '@/features/crm/application/lead-participant-tree'
import type { OportunidadPersistida } from '@/features/crm/application/opportunity-types'
import { useExpedientePersistente, useParticipantesPersistentes } from '@/features/expedientes'
import { additionalParticipantRoles } from '@/features/expedientes/application/participant-tree'
import { CaseParticipantsPanel } from '@/features/expedientes/ui/case-participants-groups'
import type { Json } from '@/shared/infrastructure/supabase'

/** Lead participants box: the same tree as the case, saved in the Lead itself. */
export function LeadParticipantsTree({
  firmId,
  opportunity,
  clienteNombre,
  currentUserId,
}: {
  firmId: string
  opportunity: OportunidadPersistida
  clienteNombre: string
  currentUserId: string | null
}) {
  const contacts = useContactos(firmId)
  const members = useMiembrosDespacho(firmId)
  const save = useActualizarDetallesOportunidad(firmId)
  const [pending, setPending] = useState(false)

  // Keep the latest saved version so several writes in a row do not conflict.
  const latest = useRef({ detalles: opportunity.detalles, version: opportunity.version })
  if (opportunity.version > latest.current.version) {
    latest.current = { detalles: opportunity.detalles, version: opportunity.version }
  }

  const write = async (change: (details: Json) => Json) => {
    setPending(true)
    try {
      const saved = await save.mutateAsync({
        id: opportunity.id,
        versionEsperada: latest.current.version,
        detalles: change(latest.current.detalles) as OportunidadPersistida['detalles'],
      })
      latest.current = { detalles: saved.detalles, version: saved.version }
    } finally {
      setPending(false)
    }
  }

  return (
    <section
      id="intervinientes"
      aria-label="Intervinientes"
      className="bg-card scroll-mt-4 rounded-lg border p-3"
    >
      <CaseParticipantsPanel
        firmId={firmId}
        expedienteId={opportunity.id}
        principalId={opportunity.contactoId}
        clienteNombre={clienteNombre}
        participantes={readLeadTreeParticipants(opportunity.detalles, opportunity.id)}
        contactos={contacts.data ?? []}
        miembros={members.data ?? []}
        currentUserId={currentUserId}
        pending={pending}
        captureDeceasedDetails
        onCreateParticipant={async (input) => {
          const id = crypto.randomUUID()
          await write((details) =>
            addLeadTreeParticipant(details, input, id, new Date().toISOString()),
          )
          return id
        }}
        onUpdateParticipant={(input) =>
          write((details) => updateLeadTreeParticipant(details, input))
        }
        onRemoveParticipant={({ rows }) =>
          write((details) =>
            removeLeadTreeParticipants(
              details,
              rows.map((row) => row.id),
            ),
          )
        }
        onReorderParticipants={({ cambios }) =>
          write((details) => reorderLeadTreeParticipants(details, cambios))
        }
      />
    </section>
  )
}

export function LinkedCaseParticipants({ firmId, caseId }: { firmId: string; caseId: string }) {
  const expediente = useExpedientePersistente(firmId, caseId)
  const participants = useParticipantesPersistentes(firmId, caseId)
  const contacts = useContactos(firmId)
  const rows = participants.data ?? []
  const name = (id: string | null) =>
    nombreCompletoContacto(contacts.data?.find((contact) => contact.id === id))

  return (
    <section
      id="intervinientes"
      aria-label="Intervinientes"
      className="bg-card scroll-mt-4 space-y-3 rounded-lg border p-3"
    >
      <h2 className="text-base font-semibold">Intervinientes</h2>
      {expediente.isPending || participants.isPending ? (
        <p role="status" className="text-muted-foreground text-sm">
          Cargando intervinientes del expediente…
        </p>
      ) : expediente.isError || participants.isError || !expediente.data ? (
        <p role="status" className="text-muted-foreground text-sm">
          No se pueden consultar los intervinientes del expediente.
        </p>
      ) : (
        <>
          <ul className="space-y-1.5 text-sm">
            {!rows.some(
              (row) => row.contactoId === expediente.data?.contactoPrincipalId && !row.titularId,
            ) ? (
              <li>
                {name(expediente.data.contactoPrincipalId) || 'Contacto principal'}{' '}
                <span className="text-muted-foreground">· Cliente</span>
              </li>
            ) : null}
            {rows.map((row) => (
              <li key={row.id}>
                {name(row.contactoId) || row.nombre}{' '}
                <span className="text-muted-foreground">
                  · {[row.rol, ...additionalParticipantRoles(row.detalles)].join(' · ')}
                </span>
              </li>
            ))}
            {expediente.data.causanteId &&
            !rows.some(
              (row) =>
                row.contactoId === expediente.data?.causanteId &&
                row.rol.toLowerCase() === 'causante',
            ) ? (
              <li>
                {name(expediente.data.causanteId) || 'Causante'}
                {name(expediente.data.causanteId) ? (
                  <span className="text-muted-foreground"> · Causante</span>
                ) : null}
              </li>
            ) : null}
          </ul>
          <Link
            to="/expedientes/$id"
            params={{ id: caseId }}
            hash="intervinientes"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Ver y editar en el expediente
          </Link>
        </>
      )}
    </section>
  )
}
