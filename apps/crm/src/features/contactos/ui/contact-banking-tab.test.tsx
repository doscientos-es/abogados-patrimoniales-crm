import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  accounts: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}))

vi.mock('@/features/contactos', () => ({
  useContactBankAccounts: () => ({ data: mocks.accounts(), isPending: false, isError: false }),
  useReplaceContactBankAccount: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
}))
vi.mock('@/features/crm', () => ({
  useMiembrosDespacho: () => ({ data: [{ id: 'editor', nombre: 'Editora de prueba' }] }),
}))

import { ContactBankingTab } from './contact-banking-tab'

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.mutateAsync.mockResolvedValue(undefined)
  mocks.accounts.mockReturnValue([])
})

function renderBankingTab() {
  const memberRole = 'lawyer' as const
  render(<ContactBankingTab firmId="firm-1" contactId="contact-1" role={memberRole} />)
}

describe('ContactBankingTab', () => {
  it('keeps the bank account form hidden until the CTA opens its dialog', () => {
    renderBankingTab()

    expect(screen.queryByLabelText('Titular')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))

    expect(screen.getByRole('dialog', { name: 'Nuevos datos bancarios' })).toBeTruthy()
    expect(screen.getByLabelText('Titular')).toBeTruthy()
  })

  it('saves the new account from the dialog and closes it', async () => {
    renderBankingTab()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'Lucía Pérez' } })
    fireEvent.change(screen.getByLabelText('IBAN'), {
      target: { value: 'ES12 3456 7890 1234 56' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cuenta', exact: true }))

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ holder: 'Lucía Pérez', iban: 'ES1234567890123456' }),
      ),
    )
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Cuenta bancaria guardada.')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('rejects IBANs outside the supported length before calling persistence', async () => {
    renderBankingTab()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'Lucía Pérez' } })
    const iban = screen.getByLabelText('IBAN') as HTMLInputElement
    fireEvent.change(iban, { target: { value: 'ES123' } })

    fireEvent.submit(iban.closest('form') as HTMLFormElement)
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
    expect(mocks.toastError).toHaveBeenCalledWith(
      'El IBAN debe tener entre 15 y 34 caracteres, sin contar espacios.',
    )
  })

  it('accepts a lenient BIC (spaces, lowercase) and normalizes it', async () => {
    renderBankingTab()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'Lucía Pérez' } })
    fireEvent.change(screen.getByLabelText('IBAN'), { target: { value: 'ES1234567890123456' } })
    fireEvent.change(screen.getByLabelText('BIC / SWIFT'), { target: { value: 'caix es bb' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cuenta', exact: true }))

    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ bic: 'CAIXESBB' })),
    )
  })

  it('rejects a BIC with an invalid length before calling persistence', () => {
    renderBankingTab()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'Lucía Pérez' } })
    fireEvent.change(screen.getByLabelText('IBAN'), { target: { value: 'ES1234567890123456' } })
    const bic = screen.getByLabelText('BIC / SWIFT')
    fireEvent.change(bic, { target: { value: '1234' } })
    fireEvent.submit(bic.closest('form') as HTMLFormElement)

    expect(mocks.mutateAsync).not.toHaveBeenCalled()
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('BIC'))
  })

  it('translates the bank RPC invalid-IBAN error', async () => {
    mocks.mutateAsync.mockRejectedValueOnce({ message: 'IBAN is invalid' })
    renderBankingTab()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'Lucía Pérez' } })
    fireEvent.change(screen.getByLabelText('IBAN'), { target: { value: 'ES1234567890123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cuenta', exact: true }))

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        'El IBAN debe tener entre 15 y 34 caracteres, sin contar espacios.',
      ),
    )
    expect(screen.getByRole('dialog', { name: 'Nuevos datos bancarios' })).toBeTruthy()
  })

  it('deriva la firma y limpia la fecha cuando el mandato vuelve a pendiente', async () => {
    renderBankingTab()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevos datos bancarios' }))
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'Titular ficticio' } })
    fireEvent.change(screen.getByLabelText('IBAN'), { target: { value: 'XX00000000000001' } })
    const status = screen.getByLabelText('Estado del mandato')
    fireEvent.change(status, { target: { value: 'current' } })
    fireEvent.change(screen.getByLabelText('Fecha del mandato SEPA'), {
      target: { value: '2026-01-02' },
    })
    fireEvent.change(status, { target: { value: 'pending' } })
    expect(screen.queryByLabelText('Fecha del mandato SEPA')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cuenta', exact: true }))
    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          mandate_status: 'pending',
          sepa_mandate: false,
          sepa_signed_on: null,
        }),
      ),
    )
  })

  it('muestra la auditoría histórica y mantiene oculto el número completo de cuenta', () => {
    mocks.accounts.mockReturnValue([
      {
        id: 'archive',
        holder: 'Titular ficticio',
        bank_name: 'Banco ficticio',
        iban: 'XX00000000000001',
        bic: 'FAKEXX00',
        mandate_status: 'pending',
        sepa_mandate: true,
        sepa_signed_on: null,
        valid_from: '2026-01-01',
        valid_until: '2026-02-01',
        created_at: '2026-01-01T10:00:00Z',
        created_by: 'editor',
        archived_at: '2026-02-01T11:00:00Z',
        archived_by: 'editor',
      },
    ])
    renderBankingTab()
    expect(screen.getByText('Requiere revisión')).toBeTruthy()
    expect(screen.getByText(/Cuenta archivada ·/)).toBeTruthy()
    expect(screen.getAllByText(/Editora de prueba/)).toHaveLength(2)
    expect(screen.queryByText(/XX00000000000001/)).toBeNull()
  })
})
