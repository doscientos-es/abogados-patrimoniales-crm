import { describe, expect, it, vi } from 'vitest'

import { buildClientManualEmail } from '../../../../supabase/functions/send-client-manual/email'
import { handleClientManualSendRequest } from '../../../../supabase/functions/send-client-manual/handler'

const onboardingId = '11111111-2222-3333-4444-555555555555'
const request = (body: unknown) =>
  new Request('https://example.test', { method: 'POST', body: JSON.stringify(body) })

const prepared = {
  recipient: 'cliente@example.test',
  clientName: 'Cliente de pruebas',
  lawyerName: 'Abogada de pruebas',
  manualTitle: 'Manual del cliente',
  manualVersion: 1,
  pdfPath: 'firma/manual.pdf',
}

const deps = () => ({
  prepare: vi.fn().mockResolvedValue(prepared),
  download: vi.fn().mockResolvedValue({ bytes: new Uint8Array([37, 80, 68, 70]) }),
  send: vi.fn().mockResolvedValue(true),
})

describe('envío del manual del cliente por email', () => {
  it('envía el PDF vigente con el email de bienvenida y registra el destinatario', async () => {
    const d = deps()
    const response = await handleClientManualSendRequest(
      request({ onboardingId, onboardingVersion: 3 }),
      d,
    )
    expect(d.prepare).toHaveBeenCalledWith({ onboardingId, onboardingVersion: 3 })
    expect(d.download).toHaveBeenCalledWith('firma/manual.pdf')
    expect(d.send).toHaveBeenCalledTimes(1)
    const message = d.send.mock.calls[0]?.[0]
    expect(message?.to).toBe('cliente@example.test')
    expect(message?.subject).toContain('Manual del cliente')
    expect(message?.html).toContain('Bienvenid@ a nuestro despacho jurídico')
    expect(message?.html).toContain('944029988')
    expect(message?.html).toContain('info@abogadospatrimoniales.es')
    expect(message?.html).toContain('Barroeta Aldamar, 7')
    expect(message?.pdf.filename).toBe('Manual del cliente.pdf')
    expect(await response.json()).toEqual({
      status: 'sent',
      manualVersion: 1,
      recipient: 'cliente@example.test',
    })
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('rechaza identificadores inválidos sin preparar el envío', async () => {
    const d = deps()
    expect(
      await (
        await handleClientManualSendRequest(
          request({ onboardingId: 'no-uuid', onboardingVersion: 3 }),
          d,
        )
      ).json(),
    ).toEqual({ status: 'invalid' })
    expect(d.prepare).not.toHaveBeenCalled()
    expect(d.send).not.toHaveBeenCalled()
  })

  it('no envía si la preparación, la descarga o el proveedor fallan', async () => {
    const noPrepare = deps()
    noPrepare.prepare.mockResolvedValue(null)
    expect(
      await (
        await handleClientManualSendRequest(
          request({ onboardingId, onboardingVersion: 3 }),
          noPrepare,
        )
      ).json(),
    ).toEqual({ status: 'unavailable' })
    expect(noPrepare.send).not.toHaveBeenCalled()

    const noDownload = deps()
    noDownload.download.mockResolvedValue(null)
    expect(
      await (
        await handleClientManualSendRequest(
          request({ onboardingId, onboardingVersion: 3 }),
          noDownload,
        )
      ).json(),
    ).toEqual({ status: 'unavailable' })
    expect(noDownload.send).not.toHaveBeenCalled()

    const noSend = deps()
    noSend.send.mockResolvedValue(false)
    expect(
      await (
        await handleClientManualSendRequest(request({ onboardingId, onboardingVersion: 3 }), noSend)
      ).json(),
    ).toEqual({ status: 'unavailable' })
  })
})

describe('email de bienvenida del manual', () => {
  it('usa el branding del manual y escapa los datos del cliente', () => {
    const email = buildClientManualEmail({
      clientName: 'Ana <script>',
      lawyerName: 'Abogada de pruebas',
      manualTitle: 'Manual del cliente',
    })
    expect(email.subject).toContain('Abogados Patrimoniales')
    expect(email.html).toContain('#0e0ea6')
    expect(email.html).toContain('#a4133c')
    expect(email.html).toContain('abogados patrimoniales')
    expect(email.html).toContain('Ana &lt;script&gt;')
    expect(email.html).not.toContain('<script>')
    expect(email.text).toContain('www.abogadospatrimoniales.com')
    expect(email.text).toContain('Ciudadela, 3')
  })
})
