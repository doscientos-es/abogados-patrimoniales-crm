import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'

import { RecipientsPicker } from './recipients-picker'

const members = [
  { id: 'u1', nombre: 'Igor Godoy' },
  { id: 'u2', nombre: 'Elixabet' },
]

function Harness() {
  const [value, setValue] = useState<string[]>([])
  return (
    <RecipientsPicker
      currentUser={{ id: 'me', nombre: 'Sergio' }}
      members={members}
      value={value}
      onChange={setValue}
    />
  )
}

afterEach(cleanup)

it('añade personas desde el buscador y permite quitarlas', async () => {
  render(<Harness />)
  expect(screen.getByText('Sergio (tú)')).toBeTruthy()
  expect(screen.getByText('Todo el despacho')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Quitar a/ })).toBeNull()

  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Destinatarios' })
  const add = async (search: string, name: string) => {
    act(() => input.focus())
    fireEvent.change(input, { target: { value: search } })
    fireEvent.click(await screen.findByRole('option', { name }))
  }
  await add('igor', 'Igor Godoy')
  expect(input.value).toBe('')
  expect(screen.queryByRole('option', { name: 'Igor Godoy' })).toBeNull()
  await add('eli', 'Elixabet')
  expect(input.value).toBe('')
  expect(screen.getByText('No queda nadie por añadir.')).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input.getAttribute('aria-expanded')).toBe('false')
  expect(screen.getAllByRole('listitem')).toHaveLength(3)
  expect(screen.queryByText('Todo el despacho')).toBeNull()
  expect(screen.queryByRole('button', { name: /Quitar a Sergio/ })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Quitar a Igor Godoy' }))
  expect(screen.queryByRole('button', { name: 'Quitar a Igor Godoy' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Quitar a Elixabet' })).toBeTruthy()
})
