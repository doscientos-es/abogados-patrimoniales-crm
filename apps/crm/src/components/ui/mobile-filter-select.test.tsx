import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { MobileFilterSelect } from './mobile-filter-select'

it('muestra todas las opciones y avisa de la elegida', () => {
  const onChange = vi.fn()
  const options = [
    ['all', 'Todas'],
    ['case', 'De expedientes'],
  ] as const
  render(<MobileFilterSelect label="Vista" value="all" options={options} onChange={onChange} />)
  const select = screen.getByRole('combobox', { name: 'Vista' })
  expect(select.querySelectorAll('option')).toHaveLength(2)
  fireEvent.change(select, { target: { value: 'case' } })
  expect(onChange).toHaveBeenCalledWith('case')
})
