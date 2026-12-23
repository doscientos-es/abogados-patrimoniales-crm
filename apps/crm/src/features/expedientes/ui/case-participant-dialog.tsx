import { Link } from '@tanstack/react-router'
import { AlertTriangle, Search, UserPlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  useContactPhoneCandidates,
  type ContactoPersistido,
  type NuevoContactoInput,
} from '@/features/contactos'
import { findContactPhoneDuplicates } from '@/features/contactos/application/contact-phone-duplicates'
import { nombreCompletoContacto } from '@/features/crm/application/contact-autocomplete'
import type { MiembroDespacho } from '@/features/crm/application/opportunity-types'
import type { DatosCausante } from '@/features/expedientes/application/case-types'
import {
  INTERNAL_CONTACT_ROLE,
  PARTICIPANT_TYPES,
  possibleDuplicates,
} from '@/features/expedientes/application/participant-groups'
import {
  PARTICIPANT_SIDES,
  PARTY_SIDES,
  RESPONSABLE_LABEL,
  ROLE_DEFINITIONS,
  SIDE_LABELS,
  roleOptionsFor,
  type ParticipantSide,
} from '@/features/expedientes/application/participant-sides'

const selectClass =
  'border-input bg-background h-9 w-full rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export type InterventionValues = {
  tipo: string
  contacto: ContactoPersistido | null
  miembro: MiembroDespacho | null
  ref: string
  descripcion: string
  datosCausante?: DatosCausante
  /** Solo en modo árbol por bandos. */
  lado?: ParticipantSide
  claveTipo?: string | null
  /** Parte de la que cuelga; nulo si es una parte o la rama no admite padre. */
  padreId?: string | null
  /** Profesional original al que remite («mismo que…»); no se crea otro contacto. */
  remitidoAId?: string | null
}

export type InterventionInitial = {
  tipo: string
  contactoId: string | null
  miembroId: string | null
  ref: string
  descripcion: string
  datosCausante?: DatosCausante | undefined
  lado?: ParticipantSide | null | undefined
  padreId?: string | null | undefined
  remitidoAId?: string | null | undefined
}

type Option = { id: string; label: string }

/** Activa el modo árbol: Rama → Cuelga de → Tipo → Implicado → Ref. */
export type TreeDialogConfig = {
  initialSide: ParticipantSide
  initialParentId?: string | undefined
  /** «Vincular profesional»: rama y parte fijas. */
  lock?: boolean
  parties: (side: ParticipantSide, excludeId?: string) => Option[]
  sharedOptions: (roleKey: string, parentId: string | null) => Option[]
  /** Id de la fila editada, para no ofrecerla como su propio padre o remisión. */
  editingId?: string | undefined
}

function relationFor(tipo: string): NuevoContactoInput['relacion'] {
  if (tipo === 'Cliente') return 'Cliente'
  if (tipo === 'Contrario' || tipo === 'Colitigante') return 'Contraparte'
  if (['Letrado', 'Procurador', 'Notario', 'Perito', 'Profesional', 'Colaborador'].includes(tipo))
    return 'Profesional / colaborador'
  return 'Tercero'
}

const emptyPerson = {
  tipo: 'Persona física' as NuevoContactoInput['tipoPersona'],
  nombre: '',
  apellidos: '',
  razonSocial: '',
  documento: '',
  telefono: '',
  email: '',
}

/**
 * Alta/edición de una intervención (modelo «Implicados»). En modo `titular`
 * es un contacto subordinado vinculado al titular.
 */
export function CaseParticipantDialog({
  firmId,
  open,
  onOpenChange,
  titular,
  initial,
  contactos,
  miembros,
  roles = PARTICIPANT_TYPES,
  excludedContactIds,
  pending,
  tree,
  captureDeceasedDetails = false,
  onSubmit,
  onCreateContact,
}: {
  firmId: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Nombre del titular cuando se añade un contacto subordinado. */
  titular?: string | null
  initial?: InterventionInitial | null
  contactos: ContactoPersistido[]
  miembros: MiembroDespacho[]
  roles?: readonly string[]
  excludedContactIds?: string[]
  pending: boolean
  tree?: TreeDialogConfig | undefined
  captureDeceasedDetails?: boolean | undefined
  onSubmit: (values: InterventionValues) => Promise<unknown>
  onCreateContact: (input: NuevoContactoInput) => Promise<ContactoPersistido>
}) {
  const subordinate = Boolean(titular)
  const [side, setSide] = useState<ParticipantSide | ''>('')
  const [parentId, setParentId] = useState('')
  const [sharedId, setSharedId] = useState('')
  const [tipo, setTipo] = useState<string>('Cliente')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ContactoPersistido | null>(null)
  const [miembroId, setMiembroId] = useState('')
  const [creating, setCreating] = useState(false)
  const [nuevo, setNuevo] = useState(emptyPerson)
  const [ref, setRef] = useState('')
  const [description, setDescription] = useState('')
  const [deathDate, setDeathDate] = useState('')
  const [civilNeighbourhood, setCivilNeighbourhood] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmedPhones, setConfirmedPhones] = useState<string[]>([])
  const phoneCandidates = useContactPhoneCandidates(open && creating ? firmId : undefined)
  const phoneDuplicates = findContactPhoneDuplicates(phoneCandidates.data ?? [], [nuevo.telefono])

  const treeSide = tree ? side : ''
  const hangsFromParty = Boolean(parentId)
  const treeTypes = useMemo(() => {
    if (!tree || !treeSide) return []
    const labels = roleOptionsFor(treeSide, hangsFromParty).map((role) => role.label)
    if (treeSide === 'general') labels.push(RESPONSABLE_LABEL)
    return labels
  }, [tree, treeSide, hangsFromParty])
  const parties = useMemo(
    () => (tree && treeSide ? tree.parties(treeSide, tree.editingId) : []),
    [tree, treeSide],
  )
  const roleKey =
    ROLE_DEFINITIONS.find(
      (role) => role.label.toLocaleLowerCase('es') === tipo.toLocaleLowerCase('es'),
    )?.key ?? null
  const sharedChoices =
    tree && roleKey && hangsFromParty ? tree.sharedOptions(roleKey, parentId || null) : []

  useEffect(() => {
    if (!open) return
    setSide(tree ? (initial ? (initial.lado ?? '') : tree.initialSide) : '')
    const startParent = initial?.padreId ?? tree?.initialParentId ?? ''
    setParentId(startParent)
    setSharedId(initial?.remitidoAId ?? '')
    setTipo(
      initial?.tipo ??
        (tree
          ? (roleOptionsFor(tree.initialSide, Boolean(startParent))[0]?.label ?? '')
          : subordinate
            ? INTERNAL_CONTACT_ROLE
            : (roles.find((role) => role.toLocaleLowerCase('es') === 'cliente') ?? roles[0] ?? '')),
    )
    setSelected(contactos.find((c) => c.id === initial?.contactoId) ?? null)
    setMiembroId(initial?.miembroId ?? '')
    setRef(initial?.ref ?? '')
    setDescription(initial?.descripcion ?? '')
    setDeathDate(initial?.datosCausante?.fechaFallecimiento ?? '')
    setCivilNeighbourhood(initial?.datosCausante?.vecindadCivil ?? '')
    setQuery('')
    setCreating(false)
    setNuevo(emptyPerson)
    setConfirmedPhones([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const isResponsable = !subordinate && tipo.toLocaleLowerCase('es') === 'responsable'
  const isDeceased =
    captureDeceasedDetails && !subordinate && tipo.toLocaleLowerCase('es') === 'causante'
  const options = Array.from(
    new Set([
      ...(subordinate ? [INTERNAL_CONTACT_ROLE] : []),
      ...(tree ? treeTypes : roles),
      ...(captureDeceasedDetails && !subordinate ? ['Causante'] : []),
      tipo,
    ]),
  )
  const usesShared = Boolean(tree && sharedId && hangsFromParty)

  // Cambiar rama o padre limpia las selecciones que dejan de ser compatibles.
  const changeSide = (next: ParticipantSide | '') => {
    setSide(next)
    setParentId('')
    setSharedId('')
    if (next) setTipo(roleOptionsFor(next, false)[0]?.label ?? '')
  }
  const changeParent = (next: string) => {
    setParentId(next)
    setSharedId('')
    if (side) setTipo(roleOptionsFor(side, Boolean(next))[0]?.label ?? '')
  }
  const treeValues = (): Partial<InterventionValues> =>
    tree && side
      ? {
          lado: side,
          claveTipo: roleKey,
          padreId: parentId || null,
          remitidoAId: usesShared ? sharedId : null,
        }
      : {}
  const excluded = useMemo(() => new Set(excludedContactIds ?? []), [excludedContactIds])
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return contactos
      .filter((c) =>
        [nombreCompletoContacto(c), c.nif, c.referencia, c.email, c.telefono]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q)),
      )
      .slice(0, 8)
  }, [contactos, query])
  const duplicates = creating ? possibleDuplicates(contactos, nuevo.documento, nuevo.email) : []

  const submit = async () => {
    if (busy || pending) return
    setBusy(true)
    try {
      if (tree && !side) return void toast.error('Selecciona la rama del interviniente.')
      if (isResponsable) {
        const miembro = miembros.find((m) => m.id === miembroId) ?? null
        if (!miembro) return void toast.error('Selecciona un profesional del despacho.')
        await onSubmit({
          tipo,
          contacto: null,
          miembro,
          ref,
          descripcion: description,
          ...treeValues(),
        })
      } else if (usesShared) {
        await onSubmit({
          tipo,
          contacto: null,
          miembro: null,
          ref,
          descripcion: description,
          ...treeValues(),
        })
      } else {
        let contacto = selected
        if (creating) {
          const fisica = nuevo.tipo === 'Persona física'
          if (fisica ? !nuevo.nombre.trim() : !nuevo.razonSocial.trim())
            return void toast.error(fisica ? 'Indica el nombre.' : 'Indica la razón social.')
          if (nuevo.telefono.trim()) {
            const refreshed = await phoneCandidates.refetch()
            if (refreshed.isError || !refreshed.data)
              throw new Error('No se pudieron comprobar los teléfonos. Inténtalo de nuevo.')
            const latest = findContactPhoneDuplicates(refreshed.data, [nuevo.telefono])
            if (latest.some((contact) => !confirmedPhones.includes(contact.id))) {
              setConfirmedPhones([])
              return void toast.error(
                'Revisa los contactos con el mismo teléfono y confirma si quieres continuar.',
              )
            }
          }
          contacto = await onCreateContact({
            tipoPersona: nuevo.tipo,
            relacion: relationFor(tipo),
            valores: {
              nombre: fisica ? nuevo.nombre : '',
              primerApellido: fisica ? nuevo.apellidos : '',
              razonSocial: fisica ? '' : nuevo.razonSocial,
              documento: nuevo.documento,
              telefono: nuevo.telefono,
              email: nuevo.email,
              origen: 'Expediente',
            },
          })
          // Regresa al flujo con la persona recién creada seleccionada.
          setSelected(contacto)
          setCreating(false)
        }
        if (!contacto) return void toast.error('Selecciona una persona o crea una nueva.')
        await onSubmit({
          tipo,
          contacto,
          miembro: null,
          ref,
          descripcion: description,
          ...treeValues(),
          ...(isDeceased
            ? {
                datosCausante: {
                  fechaFallecimiento: deathDate,
                  vecindadCivil: civilNeighbourhood.trim(),
                },
              }
            : {}),
        })
      }
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar.')
    } finally {
      setBusy(false)
    }
  }

  const title = subordinate
    ? `Contacto de: ${titular}`
    : initial
      ? 'Editar intervención'
      : tree?.lock
        ? 'Vincular profesional'
        : 'Añadir interviniente'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {subordinate
              ? 'Persona que actúa en nombre del interviniente en este expediente.'
              : 'La persona se guarda una sola vez en Contactos; aquí se define su papel en este expediente.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {tree ? (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="p-side">Rama</Label>
                <select
                  id="p-side"
                  className={selectClass}
                  value={side}
                  disabled={tree.lock}
                  onChange={(e) => changeSide(e.target.value as ParticipantSide | '')}
                >
                  {side ? null : <option value="">Selecciona…</option>}
                  {PARTICIPANT_SIDES.map((value) => (
                    <option key={value} value={value}>
                      {SIDE_LABELS[value]}
                    </option>
                  ))}
                </select>
              </div>
              {side && PARTY_SIDES.includes(side) ? (
                <div className="grid gap-1.5">
                  <Label htmlFor="p-parent">Cuelga de</Label>
                  <select
                    id="p-parent"
                    className={selectClass}
                    value={parentId}
                    disabled={tree.lock}
                    onChange={(e) => changeParent(e.target.value)}
                  >
                    <option value="">Es una parte</option>
                    {parties.map((party) => (
                      <option key={party.id} value={party.id}>
                        {party.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="p-tipo">Tipo</Label>
            <select
              id="p-tipo"
              className={selectClass}
              value={tipo}
              onChange={(e) => {
                setTipo(e.target.value)
                setSharedId('')
              }}
            >
              {options.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </div>

          {tree && hangsFromParty && !isResponsable && sharedChoices.length ? (
            <div className="grid gap-1.5">
              <Label htmlFor="p-shared">¿Es el mismo profesional que otro ya vinculado?</Label>
              <select
                id="p-shared"
                className={selectClass}
                value={sharedId}
                onChange={(e) => setSharedId(e.target.value)}
              >
                <option value="">No, es otra persona</option>
                {sharedChoices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </select>
              <p className="text-muted-foreground text-xs">
                Se vincula la misma persona; no se crea otro contacto.
              </p>
            </div>
          ) : null}

          {usesShared ? null : isResponsable ? (
            <div className="grid gap-1.5">
              <Label htmlFor="p-miembro">Implicado (profesional del despacho)</Label>
              <select
                id="p-miembro"
                className={selectClass}
                value={miembroId}
                onChange={(e) => setMiembroId(e.target.value)}
              >
                <option value="">Selecciona…</option>
                {miembros.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombre}
                  </option>
                ))}
              </select>
              <p className="text-muted-foreground text-xs">
                No cambia el abogado responsable ni los traspasos del expediente.
              </p>
            </div>
          ) : !creating ? (
            <div className="grid gap-1.5">
              <Label htmlFor="p-search">Implicado</Label>
              {selected ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <div className="min-w-0 break-words">
                    <p className="font-medium">{nombreCompletoContacto(selected)}</p>
                    <p className="text-muted-foreground text-xs">
                      {[selected.referencia, selected.nif, selected.telefono, selected.email]
                        .filter(Boolean)
                        .join(' · ') || 'Sin datos de contacto'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to="/contactos/$id"
                      params={{ id: selected.id }}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline"
                    >
                      Ficha completa
                    </Link>
                    <Link
                      to="/contactos/$id"
                      params={{ id: selected.id }}
                      search={{ tab: 'general' }}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline"
                    >
                      Editar contacto
                    </Link>
                    <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                      Cambiar
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                    />
                    <Input
                      id="p-search"
                      className="!pl-10"
                      placeholder="Buscar en Contactos: nombre, NIF, referencia, teléfono o email"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  {query.trim() ? (
                    <div className="max-h-56 overflow-y-auto rounded-md border">
                      {results.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="hover:bg-muted flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-sm last:border-b-0"
                          onClick={() => setSelected(c)}
                        >
                          <span>
                            <span className="font-medium">{nombreCompletoContacto(c)}</span>
                            <span className="text-muted-foreground block text-xs">
                              {[c.referencia, c.nif, c.relacion].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          {excluded.has(c.id) ? (
                            <span className="text-muted-foreground text-xs">
                              Ya en el expediente
                            </span>
                          ) : null}
                        </button>
                      ))}
                      {!results.length ? (
                        <p className="text-muted-foreground px-3 py-2 text-sm">
                          Sin coincidencias.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="justify-self-start"
                    onClick={() => {
                      setCreating(true)
                      setNuevo({ ...emptyPerson, nombre: query.trim() })
                    }}
                  >
                    <UserPlus className="size-4" /> Crear persona
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="grid gap-3 rounded-md border p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Nueva persona en Contactos</p>
                <Button variant="ghost" size="sm" onClick={() => setCreating(false)}>
                  Buscar existente
                </Button>
              </div>
              <p className="text-sm">
                Si necesitas más datos, puedes{' '}
                <Link
                  to="/contactos/nuevo"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline"
                >
                  abrir la ficha completa en otra pestaña
                </Link>{' '}
                y después seleccionar el contacto aquí.
              </p>
              <select
                aria-label="Tipo de persona"
                className={selectClass}
                value={nuevo.tipo}
                onChange={(e) =>
                  setNuevo({ ...nuevo, tipo: e.target.value as NuevoContactoInput['tipoPersona'] })
                }
              >
                <option>Persona física</option>
                <option>Persona jurídica</option>
                <option>Órgano judicial</option>
                <option>Público</option>
              </select>
              {nuevo.tipo === 'Persona física' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    aria-label="Nombre"
                    placeholder="Nombre *"
                    value={nuevo.nombre}
                    onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
                  />
                  <Input
                    aria-label="Apellidos"
                    placeholder="Apellidos"
                    value={nuevo.apellidos}
                    onChange={(e) => setNuevo({ ...nuevo, apellidos: e.target.value })}
                  />
                </div>
              ) : (
                <Input
                  aria-label="Razón social"
                  placeholder="Razón social / denominación *"
                  value={nuevo.razonSocial}
                  onChange={(e) => setNuevo({ ...nuevo, razonSocial: e.target.value })}
                />
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <Input
                  aria-label="NIF"
                  placeholder="NIF / CIF"
                  value={nuevo.documento}
                  onChange={(e) => setNuevo({ ...nuevo, documento: e.target.value })}
                />
                <Input
                  aria-label="Teléfono"
                  placeholder="Teléfono"
                  value={nuevo.telefono}
                  onChange={(e) => {
                    setNuevo({ ...nuevo, telefono: e.target.value })
                    setConfirmedPhones([])
                  }}
                />
                <Input
                  aria-label="Email"
                  placeholder="Email"
                  type="email"
                  value={nuevo.email}
                  onChange={(e) => setNuevo({ ...nuevo, email: e.target.value })}
                />
              </div>
              {phoneDuplicates.length > 0 && (
                <div
                  className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
                  aria-live="polite"
                >
                  <p>Este teléfono ya aparece en:</p>
                  <ul>
                    {phoneDuplicates.map((contact) => (
                      <li key={contact.id}>
                        <Link
                          to="/contactos/$id"
                          params={{ id: contact.id }}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          {contact.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={phoneDuplicates.every((contact) =>
                        confirmedPhones.includes(contact.id),
                      )}
                      onChange={(event) =>
                        setConfirmedPhones(
                          event.target.checked ? phoneDuplicates.map((contact) => contact.id) : [],
                        )
                      }
                      className="mt-1"
                    />
                    <span>
                      He revisado las coincidencias y quiero crear el contacto igualmente.
                    </span>
                  </label>
                </div>
              )}
              {duplicates.length ? (
                <div className="border-warning/40 bg-warning/10 grid gap-2 rounded-md border p-2 text-sm">
                  <p className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="size-4" /> Posible duplicado en Contactos
                  </p>
                  {duplicates.slice(0, 3).map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2">
                      <span>
                        {c.nombre}
                        <span className="text-muted-foreground">
                          {' '}
                          · {[c.nif, c.email].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelected(c)
                          setCreating(false)
                        }}
                      >
                        Usar esta
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )}

          {isDeceased ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="p-death-date">Fecha de fallecimiento</Label>
                <Input
                  id="p-death-date"
                  type="date"
                  value={deathDate}
                  onChange={(e) => setDeathDate(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="p-civil-neighbourhood">Vecindad civil</Label>
                <Input
                  id="p-civil-neighbourhood"
                  maxLength={160}
                  value={civilNeighbourhood}
                  onChange={(e) => setCivilNeighbourhood(e.target.value)}
                />
              </div>
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="p-ref">Ref.</Label>
            <Input
              id="p-ref"
              placeholder="Referencia propia del interviniente (nº colegiado, su ref. de asunto…)"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          </div>
          {tree ? (
            <div className="grid gap-1.5">
              <Label htmlFor="p-description">Descripción (opcional)</Label>
              <textarea
                id="p-description"
                className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                rows={2}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          ) : null}
        </div>
        <DialogFooter className="border-t-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={
              busy ||
              pending ||
              !tipo ||
              Boolean(tree && !side) ||
              (!isResponsable && !usesShared && !selected && !creating)
            }
          >
            {creating ? 'Crear persona y guardar' : 'Guardar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
