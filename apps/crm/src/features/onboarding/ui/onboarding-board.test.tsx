import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { AnchorHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const navigate = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    search: _search,
    children,
    ...props
  }: { to: string; search?: unknown } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigate,
}))

import { resumenOnboarding } from '../application/onboarding-workflow'
import { OnboardingBoard } from './onboarding-board'

const item = {
  id: 'onb-1',
  referencia: 'ONB-001',
  asunto: 'Herencia familiar',
  expedienteId: null,
  cambioFase: '2026-12-20T10:00:00Z',
  proformaEnviada: true,
  pagoConfirmado: false,
  receptorTraspasoId: null,
  recibiFirmadoEn: null,
}

const tarjeta = {
  item: item as never,
  cliente: 'Elena Vargas',
  responsable: undefined,
  resumen: resumenOnboarding(item as never, 'pending'),
}

const columna = (nombre: string) => {
  const section = screen.getByRole('region', { name: nombre })
  if (!section) throw new Error(`No se encontró la columna ${nombre}.`)
  return section
}

describe('OnboardingBoard', () => {
  afterEach(() => {
    cleanup()
    navigate.mockReset()
  })

  it('opens the onboarding when its card is dropped on the next milestone', () => {
    render(<OnboardingBoard tarjetas={[tarjeta]} loading={false} showCompleted={false} />)

    const card = screen.getByRole('article', { name: 'ONB-001' })
    expect(card.getAttribute('draggable')).toBe('true')
    const dataTransfer = { effectAllowed: '', getData: vi.fn(() => 'onb-1'), setData: vi.fn() }
    fireEvent.dragStart(card, { dataTransfer })

    expect(columna('Traspaso').className).toContain('ring-2')
    expect(columna('Bienvenida').className).not.toContain('ring-2')
    expect(columna('Pago').className).not.toContain('ring-2')

    fireEvent.drop(columna('Bienvenida'), { dataTransfer })
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.dragStart(card, { dataTransfer })
    fireEvent.drop(columna('Traspaso'), { dataTransfer })
    expect(navigate).toHaveBeenCalledWith({ to: '/onboarding', search: { abrir: 'onb-1' } })
  })
})
