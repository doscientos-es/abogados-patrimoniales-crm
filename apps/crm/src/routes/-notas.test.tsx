import { cleanup, render, screen } from '@testing-library/react'
import { Suspense, type ComponentType, type ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ search: {} as { nota?: string }, notes: [] as object[] }))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal()),
  createFileRoute: () => (options: object) => ({ ...options, useSearch: () => mocks.search }),
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode
    to: string
    params?: { id: string }
  }) => <a href={params ? to.replace('$id', params.id) : to}>{children}</a>,
}))
vi.mock('@/features/auth', () => ({
  useAuthSession: () => ({ status: 'signed-in', user: { id: 'user-1' } }),
  useActiveMembership: () => ({ data: { firmId: 'firm-1' }, isPending: false }),
}))
vi.mock('@/features/contactos', () => ({ useContactos: () => ({ data: [] }) }))
vi.mock('@/features/crm', () => ({
  useMiembrosDespacho: () => ({ data: [] }),
  useOportunidades: () => ({ data: [] }),
}))
vi.mock('@/features/expedientes', () => ({ useExpedientesPersistentes: () => ({ data: [] }) }))
vi.mock('@/features/notas/infrastructure/supabase-notas', () => ({
  notaDesdeRemota: (note: object) => note,
  useNotasRemotas: () => ({ data: mocks.notes }),
  useGuardarNota: () => ({}),
  useActualizarEstadoNota: () => ({}),
  useConfirmarLectura: () => ({}),
  useConvertirNotaEnTarea: () => ({}),
}))

import { Route } from './notas'

const NotesPage = (
  Route as unknown as { component: ComponentType & { preload: () => Promise<unknown> } }
).component
const renderPage = () =>
  render(
    <Suspense>
      <NotesPage />
    </Suspense>,
  )

const note = (id: string, titulo: string) => ({
  id,
  titulo,
  contenido: 'Contenido ficticio',
  ambito: 'persona',
  estado: 'activa',
  status: 'active',
  autor: 'Autora de prueba',
  origen: { id: 'origin-1', etiqueta: 'PRUEBA UNO' },
  created_at: '2026-12-28T08:00:00Z',
  acknowledgedUserIds: [],
  contactos: [],
  disparadores: [],
  usuariosAutorizados: [],
  historial: [],
  events: [],
  title: titulo,
  content: 'Contenido ficticio',
  contactIds: [],
  confirmaciones: [],
  autorizados: [],
  conversiones: [],
})

// La ruta carga su componente en diferido.
beforeAll(() => NotesPage.preload())

afterEach(() => {
  cleanup()
  mocks.search = {}
})

describe('nota abierta desde una advertencia crítica', () => {
  it('muestra solo la nota de origen y permite volver a todas', async () => {
    mocks.notes = [note('one', 'Nota crítica'), note('two', 'Otra nota')]
    mocks.search = { nota: 'one' }
    renderPage()
    expect(await screen.findByText('Nota crítica')).toBeTruthy()
    expect(screen.queryByText('Otra nota')).toBeNull()
    expect(screen.getByRole('link', { name: 'Ver todas las notas' }).getAttribute('href')).toBe(
      '/notas',
    )
    expect(screen.getByRole('link', { name: 'Ver contacto' }).getAttribute('href')).toBe(
      '/contactos/origin-1',
    )
  })

  it.each([
    ['oportunidad', 'Ver lead', '/oportunidades/origin-1'],
    ['expediente', 'Ver expediente', '/expedientes/origin-1'],
  ])('lleva a la ficha de origen de una nota de %s', async (ambito, name, href) => {
    mocks.notes = [{ ...note('one', 'Nota crítica'), ambito }]
    mocks.search = { nota: 'one' }
    renderPage()
    expect((await screen.findByRole('link', { name })).getAttribute('href')).toBe(href)
  })

  it('no revela nada si la nota no llega porque falta permiso', async () => {
    mocks.notes = [note('two', 'Otra nota')]
    mocks.search = { nota: 'one' }
    renderPage()
    expect(
      await screen.findByText('Esta nota ya no existe o no tienes permiso para verla.'),
    ).toBeTruthy()
    expect(screen.queryByText('Otra nota')).toBeNull()
  })

  it('sin nota indicada mantiene el listado completo', async () => {
    mocks.notes = [note('one', 'Nota crítica'), note('two', 'Otra nota')]
    renderPage()
    expect(await screen.findByText('Nota crítica')).toBeTruthy()
    expect(screen.getByText('Otra nota')).toBeTruthy()
  })
})
