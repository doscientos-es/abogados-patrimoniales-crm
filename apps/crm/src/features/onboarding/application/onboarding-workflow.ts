import type {
  EventoOnboardingPersistido,
  FaseOnboarding,
  ModalidadInicio,
  OnboardingPersistido,
} from './onboarding-types'

export const FASES_ONBOARDING: readonly FaseOnboarding[] = [
  'proforma',
  'payment',
  'formal_start',
  'completed',
]

export const FASE_ONBOARDING_LABEL: Record<FaseOnboarding, string> = {
  proforma: 'Proforma enviada',
  payment: 'Pago confirmado',
  formal_start: 'Inicio formal con el cliente',
  completed: 'Completado',
}

export const PROXIMO_PASO: Record<FaseOnboarding, string> = {
  proforma: 'Comprobar el pago',
  payment: 'Contactar con el cliente para el inicio formal',
  formal_start: 'Realizar y documentar el inicio formal',
  completed: 'Abrir expediente',
}

export const MODALIDAD_LABEL: Record<ModalidadInicio, string> = {
  pending: 'Por decidir',
  in_person: 'Presencial',
  video_call: 'Videollamada',
  phone_call: 'Llamada telefónica',
}

export const DIAS_EXPEDIENTE_RECIENTE = 15
export const HITOS_TABLERO = ['proforma', 'pago', 'traspaso', 'bienvenida', 'expediente'] as const
export type HitoTablero = (typeof HITOS_TABLERO)[number]
export type ColumnaOnboarding = HitoTablero | 'completados'

export const COLUMNA_ONBOARDING_LABEL: Record<ColumnaOnboarding, string> = {
  proforma: 'Proforma',
  pago: 'Pago',
  traspaso: 'Traspaso',
  bienvenida: 'Bienvenida',
  expediente: 'Expediente',
  completados: 'Completados',
}

export type EstadoBienvenida = 'loading' | 'error' | 'pending' | 'delivered' | 'missing'
export type EstadoHitoTablero = 'realizado' | 'actual' | 'pendiente' | 'no_aplica'

type DatosTablero = Pick<
  OnboardingPersistido,
  | 'expedienteId'
  | 'cambioFase'
  | 'proformaEnviada'
  | 'pagoConfirmado'
  | 'receptorTraspasoId'
  | 'recibiFirmadoEn'
>

export function resumenOnboarding(
  item: DatosTablero,
  bienvenida: EstadoBienvenida,
  ahora = new Date(),
): {
  columna: ColumnaOnboarding
  siguiente: string | null
  hitos: Record<HitoTablero, EstadoHitoTablero>
  cobroPendiente: boolean
} {
  const cobroPendiente = Boolean(item.expedienteId && !item.pagoConfirmado)
  const hitos: Record<HitoTablero, EstadoHitoTablero> = {
    proforma: item.proformaEnviada ? 'realizado' : 'pendiente',
    pago: item.pagoConfirmado ? 'realizado' : 'pendiente',
    traspaso: item.recibiFirmadoEn ? 'realizado' : 'pendiente',
    bienvenida:
      bienvenida === 'delivered'
        ? 'realizado'
        : bienvenida === 'missing' && item.recibiFirmadoEn && item.expedienteId
          ? 'no_aplica'
          : 'pendiente',
    expediente: item.expedienteId ? 'realizado' : 'pendiente',
  }

  if (item.expedienteId) {
    // Una apertura histórica o por excepción no prueba que hubiese traspaso ni manual.
    const dias = diasEnFase(item.cambioFase, ahora)
    const completado = !cobroPendiente && dias !== null && dias > DIAS_EXPEDIENTE_RECIENTE
    if (cobroPendiente) hitos.pago = 'actual'
    return {
      columna: completado ? 'completados' : 'expediente',
      siguiente: cobroPendiente
        ? 'Confirmar el pago pendiente'
        : completado
          ? null
          : 'Revisar el arranque en el expediente',
      hitos,
      cobroPendiente,
    }
  }

  let columna: HitoTablero
  let siguiente: string
  if (!item.pagoConfirmado) {
    columna = item.proformaEnviada ? 'pago' : 'proforma'
    siguiente = item.proformaEnviada
      ? 'Confirmar el pago'
      : 'Preparar y registrar el envío de la proforma'
  } else if (!item.recibiFirmadoEn) {
    columna = 'traspaso'
    siguiente = item.receptorTraspasoId ? 'Firmar RECIBÍ' : 'Preparar el traspaso'
  } else if (bienvenida !== 'delivered') {
    columna = 'bienvenida'
    siguiente =
      bienvenida === 'error'
        ? 'Reintentar la comprobación del manual'
        : bienvenida === 'loading'
          ? 'Comprobando el manual…'
          : bienvenida === 'missing'
            ? 'Publicar el manual del cliente'
            : 'Entregar el manual del cliente'
  } else {
    columna = 'expediente'
    siguiente = 'Abrir expediente'
  }
  hitos[columna] = 'actual'
  return { columna, siguiente, hitos, cobroPendiente }
}

export function datosEntregaManual(eventos: EventoOnboardingPersistido[]) {
  const datos = eventos.find((event) => event.tipo === 'manual_delivery_recorded')?.datos
  return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : null
}

export function estadoBienvenida(
  estado: 'loading' | 'error' | 'ready',
  hayManual: boolean,
  hayEntrega: boolean,
): EstadoBienvenida {
  if (estado !== 'ready') return estado
  if (hayEntrega) return 'delivered'
  return hayManual ? 'pending' : 'missing'
}

export type HitoOnboarding =
  | 'proforma_pendiente'
  | 'esperando_pago'
  | 'pago_sin_expediente'
  | 'expediente_sin_pago'
  | 'expediente_abierto'

export const HITO_ONBOARDING_LABEL: Record<HitoOnboarding, string> = {
  proforma_pendiente: 'Proforma por enviar',
  esperando_pago: 'Esperando pago',
  pago_sin_expediente: 'Pago cotejado',
  expediente_sin_pago: 'Cobro pendiente · Autorizado sin provisión',
  expediente_abierto: 'Expediente abierto',
}

export function hitoOnboarding(
  item: Pick<OnboardingPersistido, 'expedienteId' | 'pagoConfirmado' | 'proformaEnviada'>,
): HitoOnboarding {
  if (item.expedienteId) return item.pagoConfirmado ? 'expediente_abierto' : 'expediente_sin_pago'
  if (item.pagoConfirmado) return 'pago_sin_expediente'
  if (!item.proformaEnviada) return 'proforma_pendiente'
  return 'esperando_pago'
}

export function esOnboardingActivo(item: Pick<OnboardingPersistido, 'fase'>) {
  return item.fase !== 'completed'
}

export function diasEnFase(fecha: string, ahora = new Date()) {
  const inicio = new Date(`${fecha}T00:00:00`)
  if (Number.isNaN(inicio.getTime())) return null
  return Math.max(0, Math.floor((ahora.getTime() - inicio.getTime()) / 86_400_000))
}
