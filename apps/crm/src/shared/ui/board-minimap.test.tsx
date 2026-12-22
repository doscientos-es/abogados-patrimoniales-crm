import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { BoardScroller } from './board-scroller'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const board = (
  <BoardScroller label="Leads">
    <div>
      <section data-board-column="Entrada" data-board-count={2} />
      <section data-board-column="Ganado" data-board-count={0} />
    </div>
  </BoardScroller>
)

it('salta a la columna pulsada en la miniatura', () => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return new DOMRect(this.dataset['boardColumn'] === 'Ganado' ? 300 : 0, 0, 300, 100)
    },
  )
  const scrollBy = vi.fn()
  HTMLElement.prototype.scrollBy = scrollBy
  render(board)

  expect(screen.getByRole('navigation', { name: 'Columnas de Leads' })).toBeTruthy()
  const first = screen.getByRole('button', { name: 'Ir a Entrada (2)' })
  expect(first.getAttribute('aria-current')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Ir a Ganado (0)' }))
  expect(scrollBy).toHaveBeenCalledWith({ left: 300, behavior: 'smooth' })
})

it('no muestra la miniatura si el tablero cabe entero', () => {
  render(board)
  expect(screen.queryByRole('navigation')).toBeNull()
})
