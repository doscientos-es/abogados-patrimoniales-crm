import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClientManualRow } from '@/shared/infrastructure/supabase'

import { ClientManualSettings } from './client-manual-settings'

const mocks = vi.hoisted(() => ({
  queryResult: { data: [] as ClientManualRow[], error: null as unknown },
  rpc: vi.fn(),
  upload: vi.fn(),
}))

vi.mock('@/shared/infrastructure/supabase', () => ({
  getSupabaseBrowserClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => Promise.resolve(mocks.queryResult),
          }),
        }),
      }),
    }),
    storage: { from: () => ({ upload: mocks.upload }) },
    rpc: mocks.rpc,
  }),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
})

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
}

function renderSettings(versions: ClientManualRow[]) {
  mocks.queryResult = { data: versions, error: null }
  return render(<ClientManualSettings firmId="firma" canPublish />, { wrapper })
}

const pdfVersion = {
  firm_id: 'firma',
  version: 1,
  title: 'Manual del cliente',
  body: 'Manual adjunto en PDF.',
  pdf_path: 'firma/abc.pdf',
  office_phone: '',
  office_email: '',
  created_by: 'u1',
  created_at: '2026-12-09T10:00:00Z',
} as ClientManualRow

describe('ClientManualSettings simplificado', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
    mocks.upload.mockReset()
    vi.stubGlobal('crypto', { randomUUID: () => 'test-uuid' })
    mocks.rpc.mockResolvedValue({ data: { ...pdfVersion, version: 2 }, error: null })
    mocks.upload.mockResolvedValue({ error: null })
  })

  it('sin manual publicado muestra el estado vacío y solo el adjunto', async () => {
    renderSettings([])
    expect(await screen.findByText('Todavía no hay un manual publicado.')).toBeTruthy()
    expect(screen.getByText('Adjuntar manual del cliente')).toBeTruthy()
    expect(screen.queryByText(/Texto personalizable/i)).toBeNull()
    expect(screen.queryByLabelText(/Contenido/i)).toBeNull()
    expect(screen.queryByLabelText(/Teléfono del despacho/i)).toBeNull()
    expect(screen.queryByLabelText(/Correo del despacho/i)).toBeNull()
    expect(screen.queryByText(/registrar su entrega/i)).toBeNull()
    expect(screen.getByRole('button', { name: 'Publicar PDF' })).toBeTruthy()
  })

  it('muestra los metadatos del PDF vigente y permite descargarlo', async () => {
    renderSettings([pdfVersion])
    expect(await screen.findByText('Manual del cliente')).toBeTruthy()
    expect(screen.getByText('v1')).toBeTruthy()
    expect(screen.getByText('9/12/2026')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Descargar PDF' })).toBeTruthy()
    expect(screen.queryByText(/Texto personalizable/i)).toBeNull()
  })

  it('publica el PDF con el título del nombre del archivo', async () => {
    renderSettings([])
    await screen.findByText('Adjuntar manual del cliente')
    const file = new File(['%PDF-1.4 contenido'], 'manual.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(screen.getByLabelText(/Manual en PDF/i), {
      target: { files: [file] },
    })
    const publish = screen.getByRole('button', { name: 'Publicar PDF' })
    await waitFor(() => expect((publish as HTMLButtonElement).disabled).toBe(false))
    const form = publish.closest('form')
    if (!form) throw new Error('Formulario de publicación no encontrado')
    fireEvent.submit(form)
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1))
    expect(mocks.upload).toHaveBeenCalledWith('firma/test-uuid.pdf', file, {
      contentType: 'application/pdf',
      upsert: false,
    })
    expect(mocks.rpc).toHaveBeenCalledWith('crm_publish_client_manual_pdf', {
      target_firm_id: 'firma',
      expected_version: 0,
      new_title: 'manual',
      new_pdf_path: 'firma/test-uuid.pdf',
    })
  })
})
