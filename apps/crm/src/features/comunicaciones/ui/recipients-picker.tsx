import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@doscientos/ui'
import { Search, UsersRound, X } from 'lucide-react'
import { useState } from 'react'

import { cn } from '@/lib/utils'
import { UserAvatar } from '@/shared/ui/common'

type Recipient = { id: string; nombre: string }

const CHIP = 'flex min-h-8 max-w-full items-center gap-2 rounded-full border py-1 pl-1.5 text-sm'

const normalize = (value: string) =>
  value
    .trim()
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** Buscador de destinatarios: la lista sigue abierta para añadir a varias personas seguidas. */
export function RecipientsPicker({
  currentUser,
  members,
  value,
  onChange,
}: {
  /** Quien escribe: siempre ve el mensaje, así que su etiqueta no se puede quitar. */
  currentUser?: Recipient | undefined
  members: Recipient[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const selected = value.flatMap((id) => members.find((member) => member.id === id) ?? [])
  const available = members.filter((member) => !value.includes(member.id))
  const query = normalize(search)
  const options = available.filter((member) => normalize(member.nombre).includes(query))

  return (
    <div className="space-y-2">
      <ul aria-label="Personas que verán el mensaje" className="flex flex-wrap gap-2">
        {currentUser ? (
          <li className={cn(CHIP, 'bg-muted pr-3')}>
            <span aria-hidden="true" className="contents">
              <UserAvatar name={currentUser.nombre} seed={currentUser.id} size="xs" />
            </span>
            <span className="truncate">{currentUser.nombre} (tú)</span>
          </li>
        ) : null}
        {selected.length ? (
          selected.map((member) => (
            <li key={member.id} className={cn(CHIP, 'bg-card pr-1')}>
              <span aria-hidden="true" className="contents">
                <UserAvatar name={member.nombre} seed={member.id} size="xs" />
              </span>
              <span className="truncate">{member.nombre}</span>
              <button
                type="button"
                aria-label={`Quitar a ${member.nombre}`}
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring grid size-6 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2"
                onClick={() => onChange(value.filter((id) => id !== member.id))}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))
        ) : (
          // Sin destinatarios el mensaje es para todo el equipo: que se vea antes de enviarlo.
          <li className={cn(CHIP, 'bg-muted pr-3')}>
            <span className="grid size-6 shrink-0 place-items-center" aria-hidden="true">
              <UsersRound className="size-4" />
            </span>
            Todo el despacho
          </li>
        )}
      </ul>
      <Combobox
        aria-label="Destinatarios"
        className="relative w-full sm:w-80!"
        menuTrigger="focus"
        allowsEmptyCollection
        inputValue={search}
        items={options}
        selectedKey={null}
        onInputChange={setSearch}
        onSelectionChange={(key) => {
          if (key === null) return
          setSearch('')
          onChange([...value, String(key)])
        }}
        onOpenChange={(open) => {
          if (!open) setSearch('')
        }}
      >
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <ComboboxInput placeholder="Buscar y añadir personas…" className="h-10! pl-9!" />
        <ComboboxContent>
          <ComboboxList<Recipient>
            emptyState={
              <p className="text-muted-foreground px-2 py-2 text-sm">
                {available.length ? 'Nadie con ese nombre.' : 'No queda nadie por añadir.'}
              </p>
            }
          >
            {(member) => (
              <ComboboxItem
                id={member.id}
                textValue={member.nombre}
                className="justify-start gap-2.5"
              >
                <span aria-hidden="true" className="contents">
                  <UserAvatar name={member.nombre} seed={member.id} size="xs" />
                </span>
                <span className="truncate">{member.nombre}</span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  )
}
