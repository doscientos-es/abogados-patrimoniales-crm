import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  Pagination,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@doscientos/ui'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  ArrowDownUp,
  Columns3,
  Copy,
  Eye,
  FilePlus2,
  MoreHorizontal,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { PendingPanel, SectionHeader } from '@/components/common'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useActiveMembership, useAuthSession } from '@/features/auth'
import {
  SATISFACTION_LEVELS,
  useActualizarEstadoContacto,
  useContactosPaginados,
  useEliminarContacto,
  useOrígenesContacto,
  type ContactoPersistido,
  type SatisfactionLevel,
} from '@/features/contactos'
import {
  CONTACT_OPTIONAL_COLUMNS,
  useContactTableColumns,
} from '@/features/contactos/ui/contact-table-columns'
import { SatisfactionMeter } from '@/features/contactos/ui/satisfaction-meter'

export const Route = createFileRoute('/contactos/')({
  head: () => ({
    meta: [
      { title: 'Contactos — LEX' },
      { name: 'description', content: 'Contactos persistentes del despacho.' },
      { name: 'robots', content: 'noindex, nofollow, noarchive' },
    ],
  }),
  component: ContactosPage,
})

type ActiveFilter = {
  label: string
  value: string
  onRemove: () => void
}

function ContactosPage() {
  const navigate = useNavigate()
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const columns = useContactTableColumns(session.user?.id)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const [relationship, setRelationship] = useState('all')
  const [nature, setNature] = useState('all')
  const [status, setStatus] = useState('all')
  const [source, setSource] = useState('all')
  const [satisfaction, setSatisfaction] = useState<'all' | SatisfactionLevel>('all')
  const [sortBy, setSortBy] = useState('name')
  const [page, setPage] = useState(1)
  const [contactToDelete, setContactToDelete] = useState<ContactoPersistido | null>(null)
  const pageSize = 10
  const contacts = useContactosPaginados(firmId, {
    query: debouncedQuery,
    archived,
    relationship,
    nature,
    status,
    source,
    satisfaction,
    sortBy,
    page,
    pageSize,
  })
  const sources = useOrígenesContacto(firmId)
  const updateStatus = useActualizarEstadoContacto(firmId)
  const deleteContact = useEliminarContacto(firmId)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 180)
    return () => window.clearTimeout(timer)
  }, [query])

  const totalContacts = contacts.data?.count ?? 0
  const pageCount = Math.max(1, Math.ceil(totalContacts / pageSize))
  const currentPage = Math.min(page, pageCount)
  const firstVisibleContact = (currentPage - 1) * pageSize

  const activeFilters = [
    relationship !== 'all' && {
      label: 'Relación',
      value: relationship,
      onRemove: () => {
        setRelationship('all')
        setPage(1)
      },
    },
    nature !== 'all' && {
      label: 'Naturaleza',
      value: nature,
      onRemove: () => {
        setNature('all')
        setPage(1)
      },
    },
    status !== 'all' && {
      label: 'Estado',
      value: status,
      onRemove: () => {
        setStatus('all')
        setPage(1)
      },
    },
    source !== 'all' && {
      label: 'Origen',
      value: source,
      onRemove: () => {
        setSource('all')
        setPage(1)
      },
    },
    satisfaction !== 'all' && {
      label: 'Satisfacción',
      value: satisfaction,
      onRemove: () => {
        setSatisfaction('all')
        setPage(1)
      },
    },
  ].filter((filter): filter is ActiveFilter => Boolean(filter))
  const activeFilterCount = activeFilters.length
  const clearFilters = () => {
    setRelationship('all')
    setNature('all')
    setStatus('all')
    setSource('all')
    setSatisfaction('all')
    setPage(1)
  }
  const changeSort = (value: string) => {
    setSortBy(value)
    setPage(1)
  }
  const copyReference = async (reference: string | undefined) => {
    if (!reference) return
    try {
      await navigator.clipboard.writeText(reference)
      toast.success('Referencia copiada.')
    } catch {
      toast.error('No se pudo copiar la referencia.')
    }
  }

  if (session.status === 'loading' || membership.isPending || contacts.isPending)
    return <PendingPanel title="Cargando contactos" description="Consultando el despacho…" />
  if (session.status !== 'signed-in' || !firmId)
    return (
      <PendingPanel
        title="Contactos no disponibles"
        description="Necesitas una sesión y una membresía activa."
      />
    )
  if (contacts.isError)
    return (
      <PendingPanel
        title="No se pudieron cargar los contactos"
        description="Reintenta en unos instantes."
      />
    )

  const changeStatus = async (id: string, status: 'active' | 'archived') => {
    try {
      await updateStatus.mutateAsync({ id, status })
      toast.success(status === 'archived' ? 'Contacto archivado.' : 'Contacto restaurado.')
    } catch {
      toast.error('No se pudo actualizar el contacto.')
    }
  }

  const confirmDelete = async () => {
    if (!contactToDelete) return
    try {
      await deleteContact.mutateAsync({ id: contactToDelete.id })
      toast.success('Contacto eliminado.')
      setContactToDelete(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el contacto.')
    }
  }

  return (
    <main className="space-y-5">
      <SectionHeader
        title="Contactos"
        actions={
          <Link to="/contactos/nuevo" className={buttonVariants({ size: 'sm' })}>
            <FilePlus2 className="h-4 w-4" /> Nuevo contacto
          </Link>
        }
      />
      <div>
        <div className="border-border/60 flex items-center gap-1 border-b">
          <button
            type="button"
            aria-pressed={!archived}
            onClick={() => {
              setArchived(false)
              setPage(1)
            }}
            className={tabClass(!archived)}
          >
            Activos
          </button>
          <button
            type="button"
            aria-pressed={archived}
            onClick={() => {
              setArchived(true)
              setPage(1)
            }}
            className={tabClass(archived)}
          >
            Archivados
          </button>
        </div>
        <div className="space-y-2 py-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_auto_12rem] sm:items-center">
            <label htmlFor="contact-search" className="relative min-w-0">
              <span className="sr-only">Buscar contactos</span>
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 z-10 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                id="contact-search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setPage(1)
                }}
                placeholder="Buscar nombre, NIF, teléfono o correo…"
                className="border-border/80 bg-muted/20 focus-visible:bg-background relative z-0 h-9 !pl-10 shadow-none"
              />
            </label>
            <div className="min-w-0">
              <PopoverTrigger>
                <Button
                  className="border-border/80 bg-background hover:bg-muted/60 relative h-9 px-3 font-normal shadow-none max-sm:w-9 max-sm:px-0!"
                  size="sm"
                  variant="outline"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span className="max-sm:sr-only">Filtros</span>
                  {activeFilterCount ? (
                    <span className="bg-primary text-primary-foreground flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums max-sm:absolute max-sm:-top-1.5 max-sm:-right-1.5">
                      {activeFilterCount}
                    </span>
                  ) : null}
                </Button>
                <PopoverContent
                  placement="bottom end"
                  className="border-border/80 w-[min(25rem,calc(100vw-2rem))] rounded-xl p-0 shadow-lg"
                >
                  <div className="border-border flex items-center justify-between border-b px-4 py-3">
                    <p className="text-sm font-semibold">Filtros</p>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {activeFilterCount ? `${activeFilterCount} activos` : 'Sin filtros'}
                    </span>
                  </div>
                  <div className="grid gap-4 p-4 sm:grid-cols-2">
                    <FilterField label="Relación">
                      <ContactFilter
                        label="Filtrar por relación"
                        value={relationship}
                        onValueChange={(value) => {
                          setRelationship(value)
                          setPage(1)
                        }}
                        triggerClassName="h-9 w-full border-border/80 bg-muted/20 shadow-none"
                      >
                        <SelectItem id="all">Toda relación</SelectItem>
                        <SelectItem id="Lead">Lead</SelectItem>
                        <SelectItem id="Cliente">Cliente</SelectItem>
                        <SelectItem id="Profesional / colaborador">
                          Profesional / colaborador
                        </SelectItem>
                        <SelectItem id="Tercero">Tercero</SelectItem>
                        <SelectItem id="Contraparte">Contraparte</SelectItem>
                        <SelectItem id="Proveedor">Proveedor</SelectItem>
                      </ContactFilter>
                    </FilterField>
                    <FilterField label="Naturaleza">
                      <ContactFilter
                        label="Filtrar por naturaleza"
                        value={nature}
                        onValueChange={(value) => {
                          setNature(value)
                          setPage(1)
                        }}
                        triggerClassName="h-9 w-full border-border/80 bg-muted/20 shadow-none"
                      >
                        <SelectItem id="all">Toda naturaleza</SelectItem>
                        <SelectItem id="Persona física">Persona física</SelectItem>
                        <SelectItem id="Persona jurídica">Persona jurídica</SelectItem>
                        <SelectItem id="Órgano judicial">Órgano judicial</SelectItem>
                        <SelectItem id="Público">Público</SelectItem>
                      </ContactFilter>
                    </FilterField>
                    <FilterField label="Estado">
                      <ContactFilter
                        label="Filtrar por estado"
                        value={status}
                        onValueChange={(value) => {
                          setStatus(value)
                          setPage(1)
                        }}
                        triggerClassName="h-9 w-full border-border/80 bg-muted/20 shadow-none"
                      >
                        <SelectItem id="all">Todos los estados</SelectItem>
                        <SelectItem id="Activo">Activo</SelectItem>
                        <SelectItem id="Inactivo">Inactivo</SelectItem>
                        <SelectItem id="Archivado">Archivado</SelectItem>
                      </ContactFilter>
                    </FilterField>
                    <FilterField label="Origen">
                      <ContactFilter
                        label="Filtrar por origen"
                        value={source}
                        onValueChange={(value) => {
                          setSource(value)
                          setPage(1)
                        }}
                        triggerClassName="h-9 w-full border-border/80 bg-muted/20 shadow-none"
                      >
                        <SelectItem id="all">Todos los orígenes</SelectItem>
                        {(sources.data ?? []).map((item) => (
                          <SelectItem key={item} id={item}>
                            {item}
                          </SelectItem>
                        ))}
                      </ContactFilter>
                    </FilterField>
                    <FilterField label="Satisfacción">
                      <ContactFilter
                        label="Filtrar por satisfacción"
                        value={satisfaction}
                        onValueChange={(value) => {
                          setSatisfaction(value as SatisfactionLevel | 'all')
                          setPage(1)
                        }}
                        triggerClassName="h-9 w-full border-border/80 bg-muted/20 shadow-none"
                      >
                        <SelectItem id="all">Todos los niveles</SelectItem>
                        {SATISFACTION_LEVELS.map((level) => (
                          <SelectItem key={level} id={level}>
                            {level}
                          </SelectItem>
                        ))}
                      </ContactFilter>
                    </FilterField>
                  </div>
                  {activeFilterCount ? (
                    <div className="border-border border-t px-4 py-2.5">
                      <Button
                        className="text-muted-foreground hover:text-foreground h-8 w-full"
                        size="sm"
                        variant="ghost"
                        onClick={clearFilters}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" /> Restablecer filtros
                      </Button>
                    </div>
                  ) : null}
                </PopoverContent>
              </PopoverTrigger>
            </div>
            <div className="min-w-0 max-sm:col-span-2">
              <ContactFilter
                label="Ordenar contactos"
                value={sortBy}
                onValueChange={changeSort}
                leadingIcon={<ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />}
                triggerClassName="h-9 w-full border-border/80 bg-background font-normal shadow-none hover:bg-muted/60"
              >
                <SelectItem id="name">Nombre</SelectItem>
                <SelectItem id="relationship">Relación</SelectItem>
                <SelectItem id="created">Fecha de alta</SelectItem>
                <SelectItem id="modified">Última modificación</SelectItem>
              </ContactFilter>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-muted-foreground text-xs">
              {totalContacts} {totalContacts === 1 ? 'contacto' : 'contactos'} en la vista actual
            </p>
            {activeFilters.length ? (
              <>
                <span className="bg-border h-3 w-px" aria-hidden="true" />
                {activeFilters.map((filter) => (
                  <button
                    key={filter.label}
                    type="button"
                    onClick={filter.onRemove}
                    className="border-border bg-muted/35 hover:bg-muted inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-1.5 text-xs transition-colors"
                    aria-label={`Quitar filtro ${filter.label}: ${filter.value}`}
                  >
                    <span className="text-muted-foreground">{filter.label}:</span>
                    <span className="max-w-32 truncate font-medium">{filter.value}</span>
                    <X className="text-muted-foreground h-3 w-3 shrink-0" aria-hidden="true" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-muted-foreground hover:text-foreground h-6 px-1 text-xs transition-colors"
                >
                  Limpiar todo
                </button>
              </>
            ) : null}
          </div>
        </div>
        <div className="border-border/60 bg-card overflow-hidden rounded-xl border">
          <Table className="stack-table">
            <TableHeader>
              <TableRow className="bg-muted/20 hover:bg-muted/20">
                {columns.isVisible('reference') ? (
                  <TableHead className="min-w-28 pl-3">Referencia</TableHead>
                ) : null}
                <SortableTableHead
                  label="Contacto"
                  sortValue="name"
                  currentSort={sortBy}
                  onSort={changeSort}
                  className="min-w-56"
                />
                {columns.isVisible('relationship') ? (
                  <SortableTableHead
                    label="Relación"
                    sortValue="relationship"
                    currentSort={sortBy}
                    onSort={changeSort}
                    className="min-w-36"
                  />
                ) : null}
                {columns.isVisible('nature') ? (
                  <TableHead className="min-w-30">Naturaleza</TableHead>
                ) : null}
                {columns.isVisible('primaryContact') ? (
                  <TableHead className="min-w-44">Contacto principal</TableHead>
                ) : null}
                {columns.isVisible('source') ? (
                  <TableHead className="min-w-28">Origen</TableHead>
                ) : null}
                {columns.isVisible('satisfaction') ? (
                  <TableHead className="min-w-24">Satisfacción</TableHead>
                ) : null}
                {columns.isVisible('documents') ? (
                  <TableHead className="min-w-28">Documentación</TableHead>
                ) : null}
                {columns.isVisible('status') ? (
                  <TableHead className="min-w-24">Estado</TableHead>
                ) : null}
                {columns.isVisible('modified') ? (
                  <SortableTableHead
                    label="Modificado"
                    sortValue="modified"
                    currentSort={sortBy}
                    onSort={changeSort}
                    className="min-w-28"
                  />
                ) : null}
                <TableHead className="border-border/60 bg-card sticky right-0 z-20 w-12 border-l px-2 text-right">
                  <span className="sr-only">Acciones</span>
                  <PopoverTrigger>
                    <Button
                      aria-label={
                        columns.hidden.length
                          ? `Columnas visibles (${columns.hidden.length} ocultas)`
                          : 'Columnas visibles'
                      }
                      title="Columnas visibles"
                      className="relative"
                      size="icon-sm"
                      variant="ghost"
                    >
                      <Columns3 className="h-4 w-4" aria-hidden="true" />
                      {columns.hidden.length ? (
                        <span
                          className="bg-primary absolute top-1 right-1 size-1.5 rounded-full"
                          aria-hidden="true"
                        />
                      ) : null}
                    </Button>
                    <PopoverContent placement="bottom end" className="w-64 rounded-xl p-0">
                      <div className="border-border flex items-center justify-between border-b px-4 py-3">
                        <p className="text-sm font-semibold">Columnas visibles</p>
                        <button
                          type="button"
                          className="text-primary text-xs font-medium hover:underline disabled:opacity-50"
                          disabled={!columns.hidden.length}
                          onClick={() => {
                            if (!columns.reset())
                              toast.error('No se pudo guardar la vista en este navegador.')
                          }}
                        >
                          Restablecer
                        </button>
                      </div>
                      <div className="space-y-1 p-2">
                        {CONTACT_OPTIONAL_COLUMNS.map((column) => (
                          <label
                            key={column.id}
                            className="hover:bg-muted/60 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                          >
                            <input
                              type="checkbox"
                              className="accent-primary size-4"
                              checked={columns.isVisible(column.id)}
                              onChange={() => {
                                if (!columns.toggle(column.id))
                                  toast.error('No se pudo guardar la vista en este navegador.')
                              }}
                            />
                            {column.label}
                          </label>
                        ))}
                      </div>
                      <p className="text-muted-foreground border-border border-t px-4 py-2.5 text-xs">
                        Contacto y acciones siempre visibles. Solo en este navegador.
                      </p>
                    </PopoverContent>
                  </PopoverTrigger>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(contacts.data?.contacts ?? []).map((contact) => (
                <TableRow key={contact.id} className="contact-table-row h-16">
                  {columns.isVisible('reference') ? (
                    <TableCell data-label="Referencia" className="pl-3">
                      {contact.referencia ? (
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-primary focus-visible:ring-ring inline-flex items-center gap-1.5 rounded font-mono text-xs outline-none focus-visible:ring-2"
                          aria-label={`Copiar referencia ${contact.referencia}`}
                          title="Copiar referencia"
                          onClick={() => void copyReference(contact.referencia)}
                        >
                          {contact.referencia}
                          <Copy className="size-3" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  ) : null}
                  <TableCell data-cell="main">
                    <Link
                      to="/contactos/$id"
                      params={{ id: contact.id }}
                      className="focus-visible:ring-ring flex max-w-60 items-center gap-2.5 rounded-md outline-none focus-visible:ring-2"
                    >
                      <ContactAvatar name={displayName(contact)} />
                      <div className="min-w-0">
                        <span className="hover:text-primary block max-w-52 truncate text-sm font-medium hover:underline">
                          {displayName(contact)}
                        </span>
                        <p className="text-muted-foreground mt-0.5 max-w-52 truncate text-xs">
                          {contact.nif || contact.email || contact.telefono || 'Sin identificador'}
                        </p>
                      </div>
                    </Link>
                  </TableCell>
                  {columns.isVisible('relationship') ? (
                    <TableCell data-label="Relación">
                      <RelationshipBadge value={contact.relacion} />
                    </TableCell>
                  ) : null}
                  {columns.isVisible('nature') ? (
                    <TableCell data-label="Naturaleza" className="text-muted-foreground text-xs">
                      {contact.tipoPersona}
                    </TableCell>
                  ) : null}
                  {columns.isVisible('primaryContact') ? (
                    <TableCell data-label="Contacto principal">
                      <div className="min-w-0">
                        <p className="max-w-40 truncate text-xs">{primaryContact(contact)}</p>
                        {contact.cargoContacto ? (
                          <p className="text-muted-foreground max-w-40 truncate text-xs">
                            {contact.cargoContacto}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                  {columns.isVisible('source') ? (
                    <TableCell data-label="Origen" className="text-muted-foreground text-xs">
                      {contact.origen || '—'}
                    </TableCell>
                  ) : null}
                  {columns.isVisible('satisfaction') ? (
                    <TableCell data-label="Satisfacción">
                      <SatisfactionMeter value={contact.profile.satisfaction} showLabel={false} />
                    </TableCell>
                  ) : null}
                  {columns.isVisible('documents') ? (
                    <TableCell data-label="Documentación">
                      <MissingData label="Sin datos" />
                    </TableCell>
                  ) : null}
                  {columns.isVisible('status') ? (
                    <TableCell data-label="Estado">
                      <ContactStatus value={contact.estado} />
                    </TableCell>
                  ) : null}
                  {columns.isVisible('modified') ? (
                    <TableCell
                      data-label="Modificado"
                      className="text-muted-foreground text-xs tabular-nums"
                    >
                      {contact.modificado}
                    </TableCell>
                  ) : null}
                  <TableCell
                    data-cell="corner"
                    className="contact-table-actions border-border/60 sticky right-0 z-10 border-l px-2"
                  >
                    <div className="flex justify-end">
                      <DropdownMenu
                        trigger={
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="hover:bg-transparent"
                            aria-label={`Abrir acciones de ${displayName(contact)}`}
                            title="Acciones"
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        }
                        placement="bottom end"
                        className="w-52"
                      >
                        <DropdownMenuLabel>Acciones de contacto</DropdownMenuLabel>
                        <DropdownMenuItem
                          textValue="Ver ficha"
                          onAction={() => {
                            void navigate({ to: '/contactos/$id', params: { id: contact.id } })
                          }}
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" /> Ver ficha
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          textValue="Editar ficha"
                          onAction={() => {
                            void navigate({
                              to: '/contactos/$id',
                              params: { id: contact.id },
                              hash: 'datos-generales',
                            })
                          }}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" /> Editar ficha
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          textValue={archived ? 'Restaurar contacto' : 'Archivar contacto'}
                          isDisabled={updateStatus.isPending || deleteContact.isPending}
                          onAction={() =>
                            void changeStatus(contact.id, archived ? 'active' : 'archived')
                          }
                        >
                          {archived ? (
                            <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Archive className="h-4 w-4" aria-hidden="true" />
                          )}
                          {archived ? 'Restaurar contacto' : 'Archivar contacto'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          textValue="Eliminar contacto"
                          variant="destructive"
                          isDisabled={updateStatus.isPending || deleteContact.isPending}
                          onAction={() => setContactToDelete(contact)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" /> Eliminar contacto
                        </DropdownMenuItem>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {totalContacts ? (
            <div className="border-border/80 flex flex-col gap-2 border-t px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted-foreground text-xs tabular-nums">
                Mostrando {firstVisibleContact + 1}–
                {Math.min(firstVisibleContact + pageSize, totalContacts)} de {totalContacts}
              </p>
              <Pagination
                page={currentPage}
                pageCount={pageCount}
                onPageChange={setPage}
                ariaLabel="Paginación de contactos"
                siblingCount={1}
              />
            </div>
          ) : null}
          {!totalContacts ? (
            <div className="py-14 text-center">
              <p className="text-sm font-medium">No hay contactos con estos criterios</p>
              <p className="text-muted-foreground mt-1 text-xs">
                Ajusta los filtros o realiza una nueva búsqueda.
              </p>
            </div>
          ) : null}
        </div>
      </div>
      <AlertDialog
        open={contactToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleteContact.isPending) setContactToDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar contacto</AlertDialogTitle>
            <AlertDialogDescription>
              {contactToDelete
                ? `Vas a eliminar definitivamente la ficha de “${displayName(contactToDelete)}”. Esta acción no se puede deshacer.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteContact.isPending}>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={!contactToDelete || deleteContact.isPending}
              onClick={() => void confirmDelete()}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {deleteContact.isPending ? 'Eliminando…' : 'Eliminar contacto'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

function SortableTableHead({
  label,
  sortValue,
  currentSort,
  onSort,
  className,
}: {
  label: string
  sortValue: string
  currentSort: string
  onSort: (value: string) => void
  className: string
}) {
  const active = currentSort === sortValue
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={() => onSort(sortValue)}
        className={`hover:text-foreground flex h-8 items-center gap-1 text-xs font-medium transition-colors ${
          active ? 'text-primary' : 'text-muted-foreground'
        }`}
        aria-label={`Ordenar por ${label}`}
      >
        {label}
        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
      </button>
    </TableHead>
  )
}

function ContactFilter({
  label,
  value,
  onValueChange,
  triggerClassName,
  leadingIcon,
  children,
}: {
  label: string
  value: string
  onValueChange: (value: string) => void
  triggerClassName: string
  leadingIcon?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Select
      aria-label={label}
      value={value}
      onChange={(selected) => {
        if (typeof selected === 'string') onValueChange(selected)
      }}
    >
      <SelectTrigger aria-label={label} className={triggerClassName}>
        {leadingIcon ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="text-muted-foreground shrink-0">{leadingIcon}</span>
            <SelectValue />
          </div>
        ) : (
          <SelectValue />
        )}
      </SelectTrigger>
      <SelectContent>
        <SelectList>{children}</SelectList>
      </SelectContent>
    </Select>
  )
}

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-muted-foreground text-[11px] font-medium tracking-wide">{label}</p>
      {children}
    </div>
  )
}

function RelationshipBadge({ value }: { value: string }) {
  return <Badge variant="secondary">{value}</Badge>
}

function ContactStatus({ value }: { value: string }) {
  const tones: Record<string, string> = {
    Activo: 'border-success/30 bg-success/10 text-success',
    Inactivo: 'border-warning/30 bg-warning/10 text-warning-foreground',
    Archivado: 'border-border bg-secondary text-secondary-foreground',
  }
  return <Badge className={tones[value]}>{value}</Badge>
}

function MissingData({ label }: { label: string }) {
  return <span className="text-muted-foreground text-xs">{label}</span>
}

function ContactAvatar({ name }: { name: string }) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  return (
    <span
      className="bg-muted text-muted-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
      aria-hidden="true"
    >
      {initials || '—'}
    </span>
  )
}

function primaryContact(contact: { personaContacto?: string; telefono: string; email: string }) {
  return contact.personaContacto || contact.telefono || contact.email || '—'
}

function tabClass(active: boolean) {
  return `border-b-2 px-3 pb-2 text-sm font-medium transition-colors ${
    active
      ? 'border-primary text-primary'
      : 'border-transparent text-muted-foreground hover:text-foreground'
  }`
}

function displayName(contact: { nombre: string; apellidos?: string; razonSocial?: string }) {
  return contact.razonSocial || `${contact.nombre} ${contact.apellidos ?? ''}`.trim()
}
