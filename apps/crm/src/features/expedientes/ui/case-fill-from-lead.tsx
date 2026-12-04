import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useCompletarDesdeLead, useVistaCompletarDesdeLead } from '@/features/expedientes'

export function CaseFillFromLead({
  firmId,
  caseId,
  enabled,
}: {
  firmId: string
  caseId: string
  enabled: boolean
}) {
  const preview = useVistaCompletarDesdeLead(firmId, caseId, enabled)
  const complete = useCompletarDesdeLead(firmId, caseId)
  const [feedback, setFeedback] = useState('')
  const plan = preview.data
  if (!enabled) return null
  if (preview.isError) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
        No se pudo comprobar si faltan datos del lead.
        <Button type="button" variant="ghost" size="sm" onClick={() => void preview.refetch()}>
          Reintentar
        </Button>
      </div>
    )
  }
  if (!plan && !feedback) return null
  return (
    <div className="border-border flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
      {plan ? (
        <>
          <div className="space-y-1">
            <p className="font-medium">Faltan datos que ya constan en el lead</p>
            <p className="text-muted-foreground">
              {[
                plan.area ? `Materia: ${plan.area}` : null,
                plan.lineCount === 1
                  ? '1 línea del presupuesto aceptado'
                  : plan.lineCount > 1
                    ? `${plan.lineCount} líneas del presupuesto aceptado`
                    : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={complete.isPending || preview.isFetching}
            onClick={() => {
              setFeedback('')
              void complete.mutateAsync(plan.token).then(
                (changes) =>
                  toast.success(
                    changes ? 'Expediente completado.' : 'No quedan datos por completar.',
                  ),
                (error: unknown) =>
                  setFeedback(
                    error instanceof Error ? error.message : 'No se pudo completar el expediente.',
                  ),
              )
            }}
          >
            {complete.isPending ? 'Completando…' : 'Completar desde el Lead'}
          </Button>
        </>
      ) : null}
      {feedback ? (
        <p className="text-destructive w-full" role="alert">
          {feedback}
        </p>
      ) : null}
    </div>
  )
}
