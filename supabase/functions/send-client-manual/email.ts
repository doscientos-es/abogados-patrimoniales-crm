// Email de bienvenida con el Manual del cliente adjunto. HTML y texto plano con el
// branding del manual: cabecera azul oscuro, acentos burdeos y firma del despacho.
// No depende de Deno: se puede probar con vitest como cualquier módulo TS.
export type ClientManualEmailInput = {
  clientName: string
  lawyerName: string
  manualTitle: string
}

export const CLIENT_MANUAL_EMAIL_SUBJECT =
  'Bienvenid@ a Abogados Patrimoniales — Manual del cliente'

const OFFICE_PHONE = '944029988'
const OFFICE_EMAIL = 'info@abogadospatrimoniales.es'
const OFFICE_WEB = 'www.abogadospatrimoniales.com'

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function buildClientManualEmail(input: ClientManualEmailInput): {
  subject: string
  html: string
  text: string
} {
  const clientName = input.clientName.trim() || 'Cliente'
  const lawyerName = input.lawyerName.trim() || 'Abogado responsable'
  const manualTitle = input.manualTitle.trim() || 'Manual del cliente'
  const subject = CLIENT_MANUAL_EMAIL_SUBJECT
  const html = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:Arial,Helvetica,sans-serif;color:#222222;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:8px;overflow:hidden;">
<tr><td style="background-color:#0e0ea6;padding:28px 32px;">
<p style="margin:0;color:#ffffff;font-size:22px;letter-spacing:1px;">&#8962; abogados patrimoniales</p>
<p style="margin:8px 0 0;color:#d6d6ff;font-size:13px;">Especialistas en proteger tu patrimonio.</p>
</td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 16px;font-size:20px;color:#0e0ea6;">Bienvenid@ a nuestro despacho jurídico</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Hola, ${escapeHtml(clientName)}.</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Gracias por confiar en nosotros. Esta guía te explicará de manera sencilla cómo trabajaremos juntos para defender tus intereses legales.</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Te adjuntamos el <strong>${escapeHtml(manualTitle)}</strong>. Priorizamos la solución extrajudicial y acudimos a juicio solo cuando es estrictamente necesario.</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6;">Tu abogado/a asignado/a es <strong>${escapeHtml(lawyerName)}</strong>.</p>
<p style="margin:0;border-left:3px solid #a4133c;padding-left:12px;font-size:14px;line-height:1.7;color:#444444;">Teléfono: ${OFFICE_PHONE}<br>Correo: ${OFFICE_EMAIL}<br>Web: ${OFFICE_WEB}<br>Bilbao Centro: Barroeta Aldamar, 7<br>Barrio Rekalde: Ciudadela, 3</p>
</td></tr>
<tr><td style="background-color:#f4f4f7;padding:16px 32px;">
<p style="margin:0;font-size:12px;color:#777777;">Abogados Patrimoniales · Si no esperabas este correo, ignóralo.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
  const text = `Bienvenid@ a nuestro despacho jurídico

Hola, ${clientName}.

Gracias por confiar en nosotros. Esta guía te explicará de manera sencilla cómo trabajaremos juntos para defender tus intereses legales.

Te adjuntamos el ${manualTitle}. Priorizamos la solución extrajudicial y acudimos a juicio solo cuando es estrictamente necesario.

Tu abogado/a asignado/a es ${lawyerName}.

Teléfono: ${OFFICE_PHONE}
Correo: ${OFFICE_EMAIL}
Web: ${OFFICE_WEB}
Bilbao Centro: Barroeta Aldamar, 7
Barrio Rekalde: Ciudadela, 3

Abogados Patrimoniales`
  return { subject, html, text }
}
