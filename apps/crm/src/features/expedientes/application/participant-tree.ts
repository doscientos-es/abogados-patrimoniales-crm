import {
  PARTICIPANT_SIDES,
  PARTY_SIDES,
  SIDE_LABELS,
  type ParticipantSide,
} from './participant-sides'

export function additionalParticipantRoles(details: unknown): string[] {
  if (!details || typeof details !== 'object' || !('rolesAdicionales' in details)) return []
  return Array.isArray(details.rolesAdicionales)
    ? details.rolesAdicionales.filter(
        (role): role is string => typeof role === 'string' && Boolean(role.trim()),
      )
    : []
}

// Proyección pura del árbol de intervinientes por bandos. No lee ni escribe datos.

export type TreeInput = {
  id: string
  lado?: ParticipantSide | null | undefined
  parteRepresentadaId?: string | null | undefined
  remitidoAId?: string | null | undefined
  titularId?: string | null | undefined
  miembroId?: string | null | undefined
  esPrincipal?: boolean | undefined
  orden: number
  creadoEn: string
}

/** Un profesional de la parte (`professional`) o un contacto interno heredado (`contact`). */
export type TreeChild<T> = { row: T; kind: 'professional' | 'contact'; contacts: T[] }
export type TreeRoot<T> = { row: T; children: TreeChild<T>[] }
export type TreeBranch<T> = { side: ParticipantSide; label: string; roots: TreeRoot<T>[] }

export type ParticipantTree<T> = {
  branches: TreeBranch<T>[]
  /** Vínculos anteriores sin bando: se muestran aparte hasta ubicarlos a mano. */
  pending: TreeRoot<T>[]
  /** Vínculos visibles en las cuatro ramas, con el principal una sola vez. */
  total: number
  pendingTotal: number
}

/** Desempate determinista: orden → creadoEn → id. */
export function compareParticipants(a: TreeInput, b: TreeInput): number {
  return a.orden - b.orden || a.creadoEn.localeCompare(b.creadoEn) || a.id.localeCompare(b.id)
}

const sorted = <T extends TreeInput>(rows: readonly T[]) => [...rows].sort(compareParticipants)

/** Vínculo heredado del contacto principal, anterior al esquema por bandos. */
export function findPrincipalRow<T extends TreeInput & { contactoId: string | null; rol: string }>(
  rows: readonly T[],
  principalContactId: string,
): T | undefined {
  return (
    rows.find((row) => row.esPrincipal) ??
    sorted(rows).find(
      (row) =>
        !row.lado &&
        !row.titularId &&
        row.contactoId === principalContactId &&
        /cliente|principal/i.test(row.rol),
    )
  )
}

/** Vínculos visibles bajo una raíz: ella, sus profesionales y sus contactos. */
export const rootSize = <T>(root: TreeRoot<T>) =>
  1 + root.children.reduce((sum, child) => sum + 1 + child.contacts.length, 0)

export function buildParticipantTree<T extends TreeInput>(
  rows: readonly T[],
  principalRowId: string | null,
): ParticipantTree<T> {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const contacts = new Map<string, T[]>()
  const professionals = new Map<string, T[]>()
  const roots: T[] = []
  const sideOf = (row: T): ParticipantSide | null =>
    row.esPrincipal || row.id === principalRowId
      ? 'ours'
      : (row.lado ?? (row.miembroId && !row.titularId ? 'general' : null))
  for (const row of sorted(rows)) {
    const parent = row.parteRepresentadaId ?? row.titularId
    if (!parent || !byId.has(parent)) {
      roots.push(row)
      continue
    }
    const group = row.parteRepresentadaId ? professionals : contacts
    const siblings = group.get(parent) ?? []
    siblings.push(row)
    group.set(parent, siblings)
  }
  const nodeOf = (row: T): TreeRoot<T> => ({
    row,
    children: [
      ...(professionals.get(row.id) ?? []).map((child): TreeChild<T> => ({
        row: child,
        kind: 'professional',
        contacts: contacts.get(child.id) ?? [],
      })),
      ...(contacts.get(row.id) ?? []).map((child): TreeChild<T> => ({
        row: child,
        kind: 'contact',
        contacts: [],
      })),
    ],
  })

  const principalFirst = (a: T, b: T) =>
    Number(b.id === principalRowId || Boolean(b.esPrincipal)) -
      Number(a.id === principalRowId || Boolean(a.esPrincipal)) || compareParticipants(a, b)
  const branches = PARTICIPANT_SIDES.map((side) => ({
    side,
    label: SIDE_LABELS[side],
    roots: roots
      .filter((row) => sideOf(row) === side)
      .sort(principalFirst)
      .map(nodeOf),
  }))
  const pending = sorted(roots.filter((row) => sideOf(row) === null)).map(nodeOf)
  return {
    branches,
    pending,
    total: branches.reduce((sum, b) => sum + b.roots.reduce((s, root) => s + rootSize(root), 0), 0),
    pendingTotal: pending.reduce((sum, root) => sum + rootSize(root), 0),
  }
}

/** Vínculo heredado «Causante»: ahora el causante vive en Datos del expediente. */
export const isLegacyDeceased = (row: TreeInput & { rol: string; tipo?: string | undefined }) =>
  !row.lado &&
  !row.titularId &&
  [row.rol, row.tipo].some((role) => role?.trim().toLowerCase() === 'causante')

/** Flechas solo cuando hay un movimiento válido; un grupo de una sola fila no muestra ninguna. */
export function movability(count: number, index: number) {
  return { up: count > 1 && index > 0, down: count > 1 && index < count - 1 }
}

/** Partes de una rama a las que se puede colgar un profesional. */
export function partyOptions<T extends TreeInput>(
  tree: ParticipantTree<T>,
  side: ParticipantSide,
  excludeId?: string,
): T[] {
  if (!PARTY_SIDES.includes(side)) return []
  const branch = tree.branches.find((b) => b.side === side)
  return (branch?.roots ?? []).map((root) => root.row).filter((row) => row.id !== excludeId)
}

/** Profesionales originales a los que otra parte puede remitir («mismo que…»). */
export function sharedCandidates<T extends TreeInput & { claveTipo?: string | null | undefined }>(
  tree: ParticipantTree<T>,
  roleKey: string,
  parentId: string | null,
  excludeId?: string,
): T[] {
  return tree.branches
    .flatMap((branch) => branch.roots)
    .flatMap((root) => root.children.filter((c) => c.kind === 'professional').map((c) => c.row))
    .filter(
      (row) =>
        row.claveTipo === roleKey &&
        !row.remitidoAId &&
        row.id !== excludeId &&
        row.parteRepresentadaId !== parentId,
    )
}

export type RemovalImpact<T> = {
  children: T[]
  contacts: T[]
  linked: T[]
  /** Contactos que solo se retiran si también se retiran sus profesionales. */
  contactsOfProfessionals: T[]
  /** Partes de la misma rama a las que se pueden trasladar los profesionales. */
  destinations: T[]
}

export function removalImpact<T extends TreeInput>(
  rows: readonly T[],
  tree: ParticipantTree<T>,
  target: T,
): RemovalImpact<T> {
  const children = sorted(rows.filter((r) => r.parteRepresentadaId === target.id))
  const contacts = sorted(rows.filter((r) => r.titularId === target.id))
  const childIds = new Set(children.map((c) => c.id))
  const linked = rows.filter(
    (r) => r.remitidoAId && (r.remitidoAId === target.id || childIds.has(r.remitidoAId)),
  )
  const blocked = new Set(
    linked
      .filter((r) => r.remitidoAId && childIds.has(r.remitidoAId))
      .map((r) => r.parteRepresentadaId),
  )
  const side = target.lado
  const destinations = side
    ? partyOptions(tree, side, target.id).filter((row) => !blocked.has(row.id))
    : []
  const retiredProfessionals = new Set([...childIds, ...linked.map((row) => row.id)])
  const contactsOfProfessionals = sorted(
    rows.filter((row) => row.titularId && retiredProfessionals.has(row.titularId)),
  )
  return { children, contacts, linked, destinations, contactsOfProfessionals }
}
