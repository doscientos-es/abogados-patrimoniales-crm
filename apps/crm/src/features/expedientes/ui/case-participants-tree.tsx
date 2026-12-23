import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  IdCard,
  Pencil,
  Plus,
  UserPlus,
  X,
  CalendarCheck,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useCrearContacto, type ContactoPersistido } from '@/features/contactos'
import { nombreCompletoContacto } from '@/features/crm/application/contact-autocomplete'
import type { MiembroDespacho } from '@/features/crm/application/opportunity-types'
import { useParticipantRoles } from '@/features/expedientes'
import type {
  ActualizarParticipanteInput,
  CrearParticipanteInput,
  GuardarCausanteInput,
  GuardarIntervinienteInput,
  ParticipantePersistido,
  QuitarIntervinienteInput,
} from '@/features/expedientes/application/case-types'
import {
  PARTICIPANT_TYPES,
  reorderParticipants,
} from '@/features/expedientes/application/participant-groups'
import {
  PARTY_SIDES,
  type ParticipantSide,
} from '@/features/expedientes/application/participant-sides'
import {
  buildParticipantTree,
  findPrincipalRow,
  additionalParticipantRoles,
  isLegacyDeceased,
  movability,
  partyOptions,
  removalImpact,
  rootSize,
  sharedCandidates,
} from '@/features/expedientes/application/participant-tree'

import { CaseDeceasedTransferDialog } from './case-deceased-transfer-dialog'
import {
  CaseParticipantDialog,
  type InterventionInitial,
  type InterventionValues,
  type TreeDialogConfig,
} from './case-participant-dialog'
import { CaseParticipantRemovalDialog } from './case-participant-removal-dialog'
import { BranchSection, RootList, type RowContext } from './case-participants-branch'
import {
  IconAction,
  PersonDataDialog,
  VIRTUAL_PREFIX,
  normalise,
  type Row,
} from './case-participants-groups'

type DialogState =
  | { mode: 'create' }
  | { mode: 'edit'; row: Row }
  | { mode: 'link'; party: Row; side: ParticipantSide }
  | { mode: 'contact'; titular: Row }
  | { mode: 'edit-contact'; row: Row; titular: Row }

type MoveInput = { expedienteId: string; participanteId: string; direccion: 'up' | 'down' }

export type CaseParticipantsTreeProps = {
  firmId: string | undefined
  expedienteId: string
  expedienteVersion: number
  causanteId: string | null
  principalId: string
  clienteNombre: string
  participantes: ParticipantePersistido[]
  contactos: ContactoPersistido[]
  miembros: MiembroDespacho[]
  pending: boolean
  onSaveParticipant: (input: GuardarIntervinienteInput) => Promise<unknown>
  onMoveParticipant: (input: MoveInput) => Promise<unknown>
  onRemoveParticipant: (input: QuitarIntervinienteInput) => Promise<unknown>
  onEnsurePrincipal: (input: { expedienteId: string; nombrePrincipal: string }) => Promise<string>
  onTransferDeceased: (input: GuardarCausanteInput) => Promise<unknown>
  /** Contactos internos heredados (cuelgan por `titularId`, sin bando). */
  onCreateContactParticipant: (input: CrearParticipanteInput) => Promise<string>
  onUpdateContactParticipant: (input: ActualizarParticipanteInput) => Promise<unknown>
  onReorderContactParticipants: (input: {
    expedienteId: string
    cambios: Array<{ id: string; orden: number; detalles?: ParticipantePersistido['detalles'] }>
  }) => Promise<unknown>
}

/**
 * Intervinientes del expediente por bandos: Nuestra parte, Parte contraria, Otros interesados y
 * Generales. Los vínculos anteriores sin rama se muestran aparte hasta ubicarlos a mano.
 */
export function CaseParticipantsTree(props: CaseParticipantsTreeProps) {
  const { firmId, expedienteId, principalId, clienteNombre, participantes, contactos, miembros } =
    props
  const createContact = useCrearContacto(firmId)
  const roles = useParticipantRoles(firmId)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [viewing, setViewing] = useState<Row | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [transferring, setTransferring] = useState<Row | null>(null)

  const contactsById = useMemo(() => new Map(contactos.map((c) => [c.id, c])), [contactos])
  const membersById = useMemo(() => new Map(miembros.map((m) => [m.id, m])), [miembros])

  const rows = useMemo(() => {
    const list = participantes.map((p) => normalise(p, principalId, roles.data ?? []))
    if (!findPrincipalRow(list, principalId) && principalId)
      list.unshift({
        id: `${VIRTUAL_PREFIX}${principalId}`,
        expedienteId,
        contactoId: principalId,
        nombre: clienteNombre,
        rol: 'Cliente',
        confidencialidad: 'Normal',
        orden: -1,
        creadoEn: '',
        tipoResuelto: 'Cliente',
        virtual: true,
        lado: 'ours',
        claveTipo: 'cliente',
      })
    return list
  }, [participantes, principalId, clienteNombre, expedienteId, roles.data])

  const principalRow = findPrincipalRow(rows, principalId)
  const tree = useMemo(
    () => buildParticipantTree(rows, principalRow?.id ?? null),
    [rows, principalRow?.id],
  )
  const isPrincipal = (row: Row) => row.id === principalRow?.id
  const sideOfRoot = useMemo(
    () =>
      new Map(tree.branches.flatMap((b) => b.roots.map((root) => [root.row.id, b.side] as const))),
    [tree],
  )
  const pendingIds = useMemo(() => new Set(tree.pending.map((root) => root.row.id)), [tree])
  const visibleBranches = tree.branches.filter((b) => b.roots.length || b.side === 'ours')
  const busy = props.pending || createContact.isPending

  const displayName = (r: Row) =>
    (r.miembroId ? membersById.get(r.miembroId)?.nombre : undefined) ??
    (r.contactoId
      ? nombreCompletoContacto(contactsById.get(r.contactoId)) || undefined
      : undefined) ??
    r.nombre

  /** Convierte el principal virtual en una intervención real (idempotente en servidor). */
  const materialise = async (r: Row): Promise<Row> => {
    if (!r.virtual && (!isPrincipal(r) || r.esPrincipal)) return r
    const id = await props.onEnsurePrincipal({
      expedienteId,
      nombrePrincipal: displayName(r),
    })
    return { ...r, id, virtual: false }
  }

  const treeConfig = (
    initialSide: ParticipantSide,
    extra: Partial<TreeDialogConfig> = {},
  ): TreeDialogConfig => ({
    initialSide,
    parties: (side, excludeId) =>
      partyOptions(tree, side, excludeId).map((row) => ({ id: row.id, label: displayName(row) })),
    sharedOptions: (roleKey, parentId) =>
      sharedCandidates(tree, roleKey, parentId, extra.editingId).map((row) => ({
        id: row.id,
        label: `${displayName(row)} · ${displayName(rows.find((r) => r.id === row.parteRepresentadaId) ?? row)}`,
      })),
    ...extra,
  })

  const save = async (values: InterventionValues) => {
    if (!dialog) return
    const nombre = values.miembro?.nombre ?? values.contacto?.nombre ?? ''
    const contactoId = values.contacto?.id ?? null
    const miembroId = values.miembro?.id ?? null
    if (dialog.mode === 'contact') {
      const titular = await materialise(dialog.titular)
      const siblings = rows.filter((r) => r.titularId === titular.id)
      await props.onCreateContactParticipant({
        expedienteId,
        contactoId,
        miembroId,
        nombre,
        rol: values.tipo,
        confidencialidad: 'Normal',
        ref: values.ref,
        descripcion: values.descripcion,
        orden: siblings.reduce((max, r) => Math.max(max, r.orden), 0) + 10,
        titularId: titular.id,
      })
      toast.success(`Contacto añadido a ${displayName(titular)}.`)
      return
    }
    if (dialog.mode === 'edit-contact') {
      await props.onUpdateContactParticipant({
        id: dialog.row.id,
        expedienteId,
        contactoId,
        miembroId,
        nombre,
        rol: values.tipo,
        ref: values.ref,
        descripcion: values.descripcion,
        detallesActuales: dialog.row.detalles ?? {},
      })
      toast.success('Intervención actualizada.')
      return
    }
    if (!values.lado) throw new Error('Selecciona la rama del interviniente.')
    const isPrincipalParent = Boolean(values.padreId && values.padreId === principalRow?.id)
    const target = dialog.mode === 'edit' ? await materialise(dialog.row) : null
    await props.onSaveParticipant({
      expedienteId,
      participanteId: target?.id ?? null,
      lado: values.lado,
      claveTipo: values.claveTipo ?? null,
      rol: values.tipo,
      contactoId,
      miembroId,
      nombre,
      ref: values.ref,
      descripcion: values.descripcion,
      padreId: isPrincipalParent ? null : (values.padreId ?? null),
      colgarDelPrincipal: isPrincipalParent,
      remitidoAId: values.remitidoAId ?? null,
      nombrePrincipal: clienteNombre,
    })
    toast.success(
      target ? 'Intervención actualizada.' : `${nombre || 'Profesional'} añadido al expediente.`,
    )
  }

  const move = async (row: Row, direction: 'up' | 'down') => {
    try {
      if (row.lado) {
        await props.onMoveParticipant({
          expedienteId,
          participanteId: row.id,
          direccion: direction,
        })
        return
      }
      const siblings = rows.filter((r) => r.titularId === row.titularId)
      const changes = reorderParticipants(siblings, row.id, direction)
      if (changes.length)
        await props.onReorderContactParticipants({
          expedienteId,
          cambios: changes.map((c) => ({
            ...c,
            detalles: siblings.find((s) => s.id === c.id)?.detalles,
          })),
        })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo reordenar.')
    }
  }

  const confirmRemove = async (
    choice: Pick<
      QuitarIntervinienteInput,
      'estrategiaHijos' | 'destinoPadreId' | 'retirarRemitidos'
    >,
  ) => {
    if (!removing) return
    try {
      const destination = choice.destinoPadreId
        ? rows.find((row) => row.id === choice.destinoPadreId)
        : undefined
      const parent = destination ? await materialise(destination) : null
      await props.onRemoveParticipant({
        expedienteId,
        participanteId: removing.id,
        ...choice,
        destinoPadreId: parent?.id ?? choice.destinoPadreId,
      })
      toast.success('Quitado del expediente. La persona sigue en Contactos.')
      setRemoving(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo quitar.')
    }
  }

  const transferDeceased = async (date: string | null) => {
    if (!transferring?.contactoId) return
    try {
      await props.onTransferDeceased({
        expedienteId,
        versionEsperada: props.expedienteVersion,
        contactoId: transferring.contactoId,
        fecha: date,
        origenParticipanteId: transferring.id,
      })
      toast.success('Causante trasladado a Datos del expediente.')
      setTransferring(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo trasladar.')
    }
  }

  const deceasedBlock = (row: Row) =>
    props.causanteId && props.causanteId !== row.contactoId
      ? 'El expediente ya tiene otro causante. Revísalo antes de trasladar.'
      : rows.filter(isLegacyDeceased).length > 1
        ? 'Hay más de un vínculo «Causante». Revisa cuál corresponde antes de trasladar.'
        : null

  const actions = (r: Row, ctx: RowContext) => {
    const arrows =
      r.lado || r.titularId ? movability(ctx.count, ctx.index) : { up: false, down: false }
    const titular = ctx.kind === 'contact' ? rows.find((x) => x.id === r.titularId) : undefined
    const side = sideOfRoot.get(r.id)
    return (
      <div className="flex max-w-full flex-wrap items-center gap-0.5">
        <IconAction label="Datos del interviniente" onClick={() => setViewing(r)}>
          <IdCard className="size-4" />
        </IconAction>
        <IconAction
          label={pendingIds.has(r.id) && !r.miembroId ? 'Ubicar' : 'Editar intervención'}
          onClick={() =>
            setDialog(
              titular ? { mode: 'edit-contact', row: r, titular } : { mode: 'edit', row: r },
            )
          }
        >
          <Pencil className="size-4" />
        </IconAction>
        {!r.virtual && !ctx.principal ? (
          <IconAction label="Quitar del expediente" onClick={() => setRemoving(r)}>
            <X className="size-4" />
          </IconAction>
        ) : null}
        {ctx.kind === 'root' && side && PARTY_SIDES.includes(side) ? (
          <IconAction
            label="Vincular profesional"
            onClick={() => setDialog({ mode: 'link', party: r, side })}
          >
            <Briefcase className="size-4" />
          </IconAction>
        ) : null}
        {ctx.kind !== 'contact' ? (
          <IconAction
            label="Añadir contacto"
            onClick={() => setDialog({ mode: 'contact', titular: r })}
          >
            <UserPlus className="size-4" />
          </IconAction>
        ) : null}
        {isLegacyDeceased(r) && r.contactoId ? (
          <IconAction label="Trasladar a Datos del expediente" onClick={() => setTransferring(r)}>
            <CalendarCheck className="size-4" />
          </IconAction>
        ) : null}
        {arrows.up ? (
          <IconAction label="Mover arriba" disabled={busy} onClick={() => void move(r, 'up')}>
            <ArrowUp className="size-4" />
          </IconAction>
        ) : null}
        {arrows.down ? (
          <IconAction label="Mover abajo" disabled={busy} onClick={() => void move(r, 'down')}>
            <ArrowDown className="size-4" />
          </IconAction>
        ) : null}
      </div>
    )
  }

  const render = {
    nameOf: displayName,
    isPrincipal,
    actions,
    note: (r: Row) => {
      const additional = additionalParticipantRoles(r.detalles)
      if (additional.length) return `También consta como ${additional.join(', ')}`
      const original = r.remitidoAId ? rows.find((x) => x.id === r.remitidoAId) : undefined
      const party = original?.parteRepresentadaId
        ? rows.find((x) => x.id === original.parteRepresentadaId)
        : undefined
      return original && party ? `Misma persona que en ${displayName(party)}` : null
    },
  }

  const sideOfRow = (row: Row): ParticipantSide | null =>
    row.lado ?? (isPrincipal(row) ? 'ours' : row.miembroId && !row.titularId ? 'general' : null)

  const dialogInitial: InterventionInitial | null =
    dialog?.mode === 'edit' || dialog?.mode === 'edit-contact'
      ? {
          tipo: dialog.row.tipoResuelto,
          contactoId: dialog.row.contactoId,
          miembroId: dialog.row.miembroId ?? null,
          ref: dialog.row.ref ?? '',
          descripcion: dialog.row.descripcion ?? '',
          lado: dialog.mode === 'edit' ? sideOfRow(dialog.row) : null,
          padreId: dialog.row.parteRepresentadaId ?? null,
          remitidoAId: dialog.row.remitidoAId ?? null,
        }
      : null
  const dialogConfig: TreeDialogConfig | undefined =
    dialog?.mode === 'create'
      ? treeConfig('ours')
      : dialog?.mode === 'edit'
        ? treeConfig(sideOfRow(dialog.row) ?? 'ours', {
            editingId: dialog.row.id,
            lock: isPrincipal(dialog.row),
          })
        : dialog?.mode === 'link'
          ? treeConfig(dialog.side, { initialParentId: dialog.party.id, lock: true })
          : undefined
  const dialogTitular =
    dialog?.mode === 'contact' || dialog?.mode === 'edit-contact'
      ? displayName(dialog.titular)
      : null
  const impact = removing ? removalImpact(rows, tree, removing) : null

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          Intervinientes
          <span className="text-muted-foreground ml-2 text-sm font-normal">{tree.total}</span>
          {tree.pendingTotal ? (
            <span className="text-muted-foreground ml-2 text-xs font-normal">
              · {tree.pendingTotal} por ubicar
            </span>
          ) : null}
        </h2>
        <Button
          size="sm"
          disabled={roles.isPending || roles.isError}
          onClick={() => setDialog({ mode: 'create' })}
        >
          <Plus className="size-4" /> Añadir interviniente
        </Button>
      </div>
      {roles.isError ? (
        <p role="alert" className="text-destructive text-sm">
          No se pudieron cargar los roles.{' '}
          <button type="button" className="underline" onClick={() => void roles.refetch()}>
            Reintentar
          </button>
        </p>
      ) : null}

      <div className="min-w-0 divide-y rounded-lg border" aria-label="Implicados">
        {visibleBranches.map((branch) => (
          <BranchSection
            key={branch.side}
            branch={branch}
            count={branch.roots.reduce((sum, root) => sum + rootSize(root), 0)}
            render={render}
          />
        ))}
        {tree.pending.length ? (
          <section aria-label="Pendientes de ubicar" className="px-3 py-2">
            <h3 className="mb-1 text-sm font-semibold">Pendientes de ubicar</h3>
            <p className="text-muted-foreground mb-1 text-xs">
              Vínculos anteriores sin rama. Usa «Ubicar» para clasificarlos; no se mueven solos.
            </p>
            <RootList roots={tree.pending} render={render} />
          </section>
        ) : null}
      </div>

      <CaseParticipantDialog
        firmId={firmId}
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        titular={dialogTitular}
        initial={dialogInitial}
        contactos={contactos}
        miembros={miembros}
        roles={roles.data ?? PARTICIPANT_TYPES}
        excludedContactIds={rows.map((r) => r.contactoId).filter((v): v is string => Boolean(v))}
        pending={busy || roles.isPending || roles.isError}
        tree={dialogConfig}
        onSubmit={save}
        onCreateContact={(input) => createContact.mutateAsync(input)}
      />
      <PersonDataDialog
        row={viewing}
        contacto={viewing?.contactoId ? contactsById.get(viewing.contactoId) : undefined}
        miembro={viewing?.miembroId ? membersById.get(viewing.miembroId) : undefined}
        onClose={() => setViewing(null)}
      />
      {impact ? (
        <CaseParticipantRemovalDialog
          target={removing}
          impact={impact}
          nameOf={displayName}
          pending={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={(choice) => void confirmRemove(choice)}
        />
      ) : null}
      <CaseDeceasedTransferDialog
        open={transferring !== null}
        name={transferring ? displayName(transferring) : ''}
        pending={busy}
        blockedReason={transferring ? deceasedBlock(transferring) : null}
        onCancel={() => setTransferring(null)}
        onConfirm={(date) => void transferDeceased(date)}
      />
    </div>
  )
}
