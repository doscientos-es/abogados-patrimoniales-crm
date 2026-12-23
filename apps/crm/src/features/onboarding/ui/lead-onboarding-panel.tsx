import { DropdownMenu, DropdownMenuItem } from '@doscientos/ui'
import { Link } from '@tanstack/react-router'
import { Mail, MoreHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { OportunidadPersistida } from '@/features/crm'
import {
  useEnviarManualCliente,
  useEventosOnboarding,
  useManualVigente,
  useOnboardingDelLead,
} from '@/features/onboarding'
import type { OnboardingPersistido } from '@/features/onboarding/application/onboarding-types'

import {
  datosEntregaManual,
  HITO_ONBOARDING_LABEL,
  hitoOnboarding,
} from '../application/onboarding-workflow'
import { OnboardingPage } from './onboarding-page'

export function LeadOnboardingPanel({
  firmId,
  opportunity,
  contactEmail,
  contactName,
  proformaAction,
}: {
  firmId: string
  opportunity: Pick<OportunidadPersistida, 'id' | 'fase' | 'archivadoEn'>
  contactEmail?: string | null
  contactName?: string | null
  proformaAction: ReactNode
}) {
  const onboarding = useOnboardingDelLead(firmId, opportunity.id)
  const item = onboarding.data

  if (item && !opportunity.archivadoEn) {
    return (
      <OnboardingPage
        abrir={item.id}
        leadActions={{
          proforma: proformaAction,
          manual: (
            <ManualDelClienteSection
              firmId={firmId}
              onboarding={item}
              contactEmail={contactEmail}
              contactName={contactName}
            />
          ),
        }}
      />
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Onboarding del cliente</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {onboarding.isPending ? (
          <p role="status" className="text-muted-foreground text-sm">
            Cargando onboarding…
          </p>
        ) : onboarding.isError ? (
          <>
            <p role="alert" className="text-sm">
              No se pudo consultar el onboarding.
            </p>
            <Button variant="outline" onClick={() => void onboarding.refetch()}>
              Reintentar
            </Button>
          </>
        ) : item ? (
          <>
            <p className="text-muted-foreground text-sm">{item.referencia}</p>
            <p className="text-sm font-medium">{HITO_ONBOARDING_LABEL[hitoOnboarding(item)]}</p>
          </>
        ) : opportunity.fase === 'won' && !opportunity.archivadoEn ? (
          <>
            <p className="text-muted-foreground text-sm">
              El presupuesto está aceptado, pero este lead todavía no tiene onboarding.
            </p>
            <Link to="/onboarding" className={buttonVariants({ variant: 'outline' })}>
              Ir a Onboarding
            </Link>
          </>
        ) : (
          <p className="text-muted-foreground text-sm">
            {opportunity.archivadoEn
              ? 'Este lead archivado no tiene onboarding.'
              : 'El onboarding estará disponible cuando se acepte el presupuesto.'}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function entregaField(entrega: ReturnType<typeof datosEntregaManual>, key: string) {
  if (!entrega || typeof entrega !== 'object' || Array.isArray(entrega)) return null
  const value = entrega[key]
  return typeof value === 'string' ? value : null
}

/** CTA de envío del PDF vigente por email, o reenvío en menú una vez enviado. */
function ManualDelClienteSection({
  firmId,
  onboarding,
  contactEmail,
  contactName,
}: {
  firmId: string
  onboarding: OnboardingPersistido
  contactEmail?: string | null | undefined
  contactName?: string | null | undefined
}) {
  const manual = useManualVigente(firmId)
  const eventos = useEventosOnboarding(firmId)
  const enviar = useEnviarManualCliente(firmId)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const entrega = datosEntregaManual(
    (eventos.data ?? []).filter((event) => event.onboardingId === onboarding.id),
  )
  const hasPdf = Boolean(manual.data?.pdf_path)
  const canSend =
    Boolean(onboarding.recibiFirmadoEn) &&
    !onboarding.expedienteId &&
    hasPdf &&
    Boolean(contactEmail)
  const disabledReason = !onboarding.recibiFirmadoEn
    ? 'El manual se envía después de firmar el RECIBÍ.'
    : onboarding.expedienteId
      ? 'El expediente ya está abierto.'
      : !hasPdf
        ? 'Todavía no hay un PDF del manual publicado en Ajustes.'
        : !contactEmail
          ? 'El cliente no tiene un email registrado.'
          : null

  if (manual.isPending || eventos.isPending) {
    return (
      <p className="text-muted-foreground border-t pt-3 text-sm">Cargando manual del cliente…</p>
    )
  }
  if (manual.isError || eventos.isError) return null

  const handleEnviar = () => {
    enviar.mutate(
      { onboardingId: onboarding.id, onboardingVersion: onboarding.version },
      {
        onSuccess: (sent) => {
          setConfirmOpen(false)
          toast.success(`Manual enviado a ${sent.recipient}.`)
        },
        onError: (error) => {
          toast.error(error instanceof Error ? error.message : 'No se pudo enviar el manual.')
        },
      },
    )
  }

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-sm font-medium">Manual del cliente</p>
      {entrega ? (
        <>
          <p className="text-muted-foreground text-sm">
            Enviado
            {entregaField(entrega, 'delivered_on')
              ? ` el ${entregaField(entrega, 'delivered_on')}`
              : ''}
            {entregaField(entrega, 'delivery_channel')
              ? ` por ${entregaField(entrega, 'delivery_channel')}`
              : ''}
            .
          </p>
          <DropdownMenu
            trigger={
              <Button type="button" variant="outline" size="sm">
                <MoreHorizontal aria-hidden="true" /> Más opciones
              </Button>
            }
            placement="bottom start"
            className="min-w-60"
          >
            <DropdownMenuItem
              textValue="Reenviar manual de cliente"
              isDisabled={!canSend}
              onAction={() => setConfirmOpen(true)}
            >
              <Mail className="h-4 w-4" aria-hidden="true" /> Reenviar manual de cliente
            </DropdownMenuItem>
          </DropdownMenu>
        </>
      ) : (
        <Button
          type="button"
          onClick={() => setConfirmOpen(true)}
          disabled={!canSend || enviar.isPending}
        >
          <Mail className="h-4 w-4" aria-hidden="true" /> Enviar manual de cliente
        </Button>
      )}
      {disabledReason ? <p className="text-muted-foreground text-sm">{disabledReason}</p> : null}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {entrega ? 'Reenviar manual de cliente' : 'Enviar manual de cliente'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Se enviará el PDF vigente del manual por email a {contactEmail}
              {contactName ? ` (${contactName})` : ''}. La entrega quedará registrada en el
              onboarding.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={enviar.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleEnviar} disabled={enviar.isPending}>
              {enviar.isPending ? 'Enviando…' : 'Enviar manual'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
