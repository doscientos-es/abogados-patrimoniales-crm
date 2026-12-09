import { describe, expect, it } from 'vitest'

import { CLIENT_MANUAL_PDF_MAX_SIZE, validateClientManualPdf } from './client-manual-pdf'

describe('validateClientManualPdf', () => {
  it('accepts a PDF by its actual header even if the OS does not set a MIME type', async () => {
    await expect(
      validateClientManualPdf(new File(['%PDF-1.6\n'], 'manual.pdf')),
    ).resolves.toBeUndefined()
  })

  it('rejects a different document renamed to PDF', async () => {
    await expect(
      validateClientManualPdf(new File(['<html>'], 'manual.pdf', { type: 'application/pdf' })),
    ).rejects.toThrow('PDF válido')
  })

  it('reports the bucket size limit before attempting upload', async () => {
    await expect(
      validateClientManualPdf(
        new File([new Uint8Array(CLIENT_MANUAL_PDF_MAX_SIZE + 1)], 'manual.pdf'),
      ),
    ).rejects.toThrow('10 MB')
  })
})
