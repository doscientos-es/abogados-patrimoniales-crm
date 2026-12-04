import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  preview: vi.fn(),
  complete: vi.fn(),
}))
vi.mock('@/features/expedientes', () => ({
  useVistaCompletarDesdeLead: mocks.preview,
  useCompletarDesdeLead: () => ({ mutateAsync: mocks.complete, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }))

import { CaseFillFromLead } from './case-fill-from-lead'

afterEach(cleanup)
beforeEach(() => {
  vi.resetAllMocks()
  mocks.preview.mockReturnValue({
    data: { token: 'preview-1', area: 'Arrendamientos', lineCount: 1 },
  })
})

describe('Completar expediente desde el Lead', () => {
  it('solo guarda tras confirmación y usa el token del plan comprobado', async () => {
    mocks.complete.mockResolvedValue({ lineCount: 1 })
    render(<CaseFillFromLead firmId="firm" caseId="case" enabled />)
    expect(
      screen.getByText('Materia: Arrendamientos · 1 línea del presupuesto aceptado'),
    ).toBeTruthy()
    expect(mocks.complete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Completar desde el Lead' }))
    await waitFor(() => expect(mocks.complete).toHaveBeenCalledWith('preview-1'))
  })

  it('no propone completar un expediente sin datos verificables', () => {
    mocks.preview.mockReturnValue({ data: null })
    render(<CaseFillFromLead firmId="firm" caseId="case" enabled />)
    expect(screen.queryByRole('button', { name: 'Completar desde el Lead' })).toBeNull()
  })

  it('informa si el plan deja de ser válido', async () => {
    mocks.complete.mockRejectedValue(new Error('El expediente cambió.'))
    render(<CaseFillFromLead firmId="firm" caseId="case" enabled />)
    fireEvent.click(screen.getByRole('button', { name: 'Completar desde el Lead' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('El expediente cambió.'))
  })
})
