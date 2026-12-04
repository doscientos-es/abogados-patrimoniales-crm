import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type * as FacturacionApplication from '@/features/facturacion/application'

import { MatterEconomyPanel } from './matter-economy-panel'

const query = vi.hoisted(() => ({ run: vi.fn(), refetch: vi.fn() }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: ComponentProps<'a'> & { to: string }) => (
    <a href={to} {...props}>
      {children ?? 'Facturación'}
    </a>
  ),
}))
vi.mock('@/features/facturacion/application', async (original) => ({
  ...(await original<typeof FacturacionApplication>()),
  useMatterEconomy: query.run,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ficha económica compartida', () => {
  it('muestra la versión aceptada y señala que la provisión ya forma parte del total', () => {
    query.run.mockReturnValue({
      isSuccess: true,
      data: {
        quote_accepted: true,
        quote_cents: 70000,
        quote_reference: 'PRE-1',
        quote_version: 1,
        collected_cents: 20000,
        receipts_cents: 10000,
        non_eur_invoices: false,
        invoices: [],
        invoice_count: 0,
      },
    })
    render(<MatterEconomyPanel scope="onboarding" id="onb-a" firmId="firm-a" />)
    expect(query.run).toHaveBeenCalledWith('firm-a', 'onboarding', 'onb-a')
    expect(screen.getByText('Presupuesto aceptado')).toBeTruthy()
    expect(screen.getByText('PRE-1 · v1')).toBeTruthy()
    expect(screen.getByText('De ese total, provisión recibida')).toBeTruthy()
    expect(screen.getByText(/200,00/)).toBeTruthy()
  })

  it('oculta también los importes de caché cuando falla la consulta', () => {
    query.run.mockReturnValue({
      isError: true,
      refetch: query.refetch,
      data: { quote_cents: 0, collected_cents: 3500, invoices: [] },
    })
    render(<MatterEconomyPanel scope="case" id="case-a" firmId="firm-a" />)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByText(/0,00|35,00/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(query.refetch).toHaveBeenCalledOnce()
  })
})
