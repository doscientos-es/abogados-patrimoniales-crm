import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const mutateAsync = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('@/features/notas', () => ({
  useActualizarEstadoNota: () => ({ isPending: false, mutateAsync }),
}))

import type { NotaInterna } from '../application/note-types'
import { InternalNoteSticker } from './internal-note-sticker'

const note = {
  id: 'note-1',
  ambito: 'persona',
  titulo: 'Cena',
  contenido: 'Hoy',
  autor: 'Ana',
  creada: 'Hoy',
  destacada: true,
} as NotaInterna

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('marca y desmarca la nota como destacada', () => {
  const { rerender } = render(<InternalNoteSticker note={note} firmId="firm-1" />)
  fireEvent.click(screen.getByRole('button', { name: 'Quitar destacada' }))
  expect(mutateAsync).toHaveBeenLastCalledWith(
    expect.objectContaining({ noteId: 'note-1', highlighted: false }),
  )
  rerender(<InternalNoteSticker note={{ ...note, destacada: false }} firmId="firm-1" />)
  fireEvent.click(screen.getByRole('button', { name: 'Destacar nota' }))
  expect(mutateAsync).toHaveBeenLastCalledWith(
    expect.objectContaining({ noteId: 'note-1', highlighted: true }),
  )
})

it('pide confirmación antes de eliminar la nota', async () => {
  render(<InternalNoteSticker note={note} firmId="firm-1" />)
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar nota' }))
  let dialog = await screen.findByRole('alertdialog')
  expect(mutateAsync).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(mutateAsync).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Eliminar nota' }))
  dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar nota' }))
  expect(mutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({ noteId: 'note-1', status: 'archived' }),
  )
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})
