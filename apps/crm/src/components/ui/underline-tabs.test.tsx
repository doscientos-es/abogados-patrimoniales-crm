import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const mobile = vi.hoisted(() => ({ value: true }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }))

import { UnderlineTabs } from './underline-tabs'

afterEach(() => {
  cleanup()
  mobile.value = true
})

const items = [
  { id: 'a', label: 'Resumen' },
  { id: 'b', label: 'Datos generales' },
  { id: 'c', label: 'Perfil' },
  { id: 'd', label: 'Notas', count: 2 },
]

it('usa un desplegable en móvil cuando las pestañas no caben', () => {
  const onChange = vi.fn()
  render(<UnderlineTabs ariaLabel="Secciones" items={items} value="a" onChange={onChange} />)
  expect(screen.queryByRole('tab')).toBeNull()
  expect(screen.getByRole('option', { name: 'Notas (2)' })).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox', { name: 'Secciones' }), { target: { value: 'd' } })
  expect(onChange).toHaveBeenCalledWith('d')
})

it('mantiene las pestañas en escritorio y cuando son pocas', () => {
  const { unmount } = render(
    <UnderlineTabs items={items.slice(0, 3)} value="a" onChange={vi.fn()} />,
  )
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  unmount()
  mobile.value = false
  render(<UnderlineTabs items={items} value="a" onChange={vi.fn()} />)
  expect(screen.getAllByRole('tab')).toHaveLength(4)
})
