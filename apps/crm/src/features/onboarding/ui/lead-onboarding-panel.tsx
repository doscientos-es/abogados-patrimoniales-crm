import { Link } from '@tanstack/react-router'

import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { OportunidadPersistida } from '@/features/crm'
import { useOnboardingDelLead } from '@/features/onboarding/infrastructure/supabase-onboardings'

import { HITO_ONBOARDING_LABEL, hitoOnboarding } from '../application/onboarding-workflow'

export function LeadOnboardingPanel({
  firmId,
  opportunity,
}: {
  firmId: string
  opportunity: Pick<OportunidadPersistida, 'id' | 'fase' | 'archivadoEn'>
}) {
  const onboarding = useOnboardingDelLead(firmId, opportunity.id)
  const item = onboarding.data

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
            <Link to="/onboarding" search={{ abrir: item.id }} className={buttonVariants()}>
              Abrir onboarding
            </Link>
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
