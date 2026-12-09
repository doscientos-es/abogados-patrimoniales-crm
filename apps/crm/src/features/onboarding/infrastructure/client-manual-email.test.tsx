import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useEnviarManualCliente } from './client-manual-email'

const mockInvoke = vi.fn()
const mockRpc = vi.fn()

vi.mock('@/shared/infrastructure/supabase', () => ({
  getSupabaseBrowserClient: () => ({ functions: { invoke: mockInvoke }, rpc: mockRpc }),
}))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
}

const todayMadrid = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date())

describe('useEnviarManualCliente', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
    mockRpc.mockReset()
    mockInvoke.mockResolvedValue({
      data: { status: 'sent', manualVersion: 1, recipient: 'cliente@test.invalid' },
      error: null,
    })
    mockRpc.mockResolvedValue({ data: { id: 'onb', version: 2 }, error: null })
  })

  it('envía el PDF y registra la entrega por email con la fecha de hoy', async () => {
    const { result } = renderHook(() => useEnviarManualCliente('firma'), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ onboardingId: 'onb', onboardingVersion: 3 })
    })
    expect(mockInvoke).toHaveBeenCalledWith('send-client-manual', {
      body: { onboardingId: 'onb', onboardingVersion: 3 },
    })
    expect(mockRpc).toHaveBeenCalledWith('crm_record_client_manual_delivery', {
      target_onboarding_id: 'onb',
      target_expected_version: 3,
      manual_version: 1,
      delivered_on: todayMadrid(),
      delivery_channel: 'email',
    })
    await waitFor(() => expect(result.current.data?.status).toBe('sent'))
  })

  it('no registra la entrega si el envío falla', async () => {
    mockInvoke.mockResolvedValue({ data: { status: 'unavailable' }, error: null })
    const { result } = renderHook(() => useEnviarManualCliente('firma'), { wrapper })
    await expect(
      act(async () => {
        await result.current.mutateAsync({ onboardingId: 'onb', onboardingVersion: 3 })
      }),
    ).rejects.toThrow('No se pudo enviar el manual.')
    expect(mockRpc).not.toHaveBeenCalled()
  })

  it('avisa si el email se envió pero la entrega no quedó registrada', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'fallo de registro' } })
    const { result } = renderHook(() => useEnviarManualCliente('firma'), { wrapper })
    await expect(
      act(async () => {
        await result.current.mutateAsync({ onboardingId: 'onb', onboardingVersion: 3 })
      }),
    ).rejects.toThrow('El email se envió, pero no se pudo registrar la entrega.')
    expect(mockInvoke).toHaveBeenCalledTimes(1)
  })
})
