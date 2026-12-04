import type {
  CaseNature,
  InvoicePaymentRow,
  Json,
  OpportunityPriority,
} from '@/shared/infrastructure/supabase'

export type FaseOnboarding = 'proforma' | 'payment' | 'formal_start' | 'completed'
export type ModalidadInicio = 'pending' | 'in_person' | 'video_call' | 'phone_call'

export type DatosCobroProvisiones = {
  importe: number
  metodo: InvoicePaymentRow['payment_method']
  referencia: string
}

export type OnboardingPersistido = {
  id: string
  referencia: string
  contactoId: string
  oportunidadId: string | null
  expedienteId: string | null
  asunto: string
  fase: FaseOnboarding
  cambioFase: string
  presupuestoReferencia: string | null
  importePresupuesto: number | null
  proformaEnviada: string | null
  pagoConfirmado: string | null
  inicioProgramado: string | null
  inicioRealizado: string | null
  responsableId: string | null
  receptorTraspasoId?: string | null
  recibiFirmadoEn?: string | null
  siguienteAccion: string
  modalidad: ModalidadInicio
  version: number
}

export type EventoOnboardingPersistido = {
  id: string
  onboardingId: string
  tipo: string
  datos: Json
  actorId: string | null
  creadoEn: string
}

export type CrearOnboardingInput = {
  contactoId: string
  oportunidadId: string
  asunto: string
  presupuestoReferencia: string
  importePresupuesto: number | null
  responsableId: string | null
  proformaEnviada: string | null
  siguienteAccion: string
}

export type AbrirExpedienteDesdeOnboardingInput = {
  onboardingId: string
  versionEsperada: number
  titulo: string
  area: string
  tipoAsunto: string
  naturaleza: CaseNature
  prioridad: OpportunityPriority
  responsableId: string | null
  siguienteAccion: string
  dondeEstamos: string
}
