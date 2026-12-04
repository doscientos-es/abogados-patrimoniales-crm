import { Link } from '@tanstack/react-router'

import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ESTADO_FACTURA_LABEL,
  TIPO_FACTURA_LABEL,
  useMatterEconomy,
  type MatterEconomyScope,
} from '@/features/facturacion/application'

function euro(cents: number, currency = 'EUR') {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(cents / 100)
}

function date(value: string) {
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeZone: 'UTC' }).format(
    new Date(value),
  )
}

export function MatterEconomyPanel({
  firmId,
  scope,
  id,
  showInvoices = true,
}: {
  firmId: string
  scope: MatterEconomyScope
  id: string
  showInvoices?: boolean
}) {
  const overview = useMatterEconomy(firmId, scope, id)
  const data = overview.isError ? null : overview.data

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ficha económica</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {overview.isPending ? (
          <p role="status" className="text-sm">
            Cargando importes…
          </p>
        ) : null}
        {overview.isError ? (
          <div className="space-y-2">
            <p role="alert" className="text-destructive text-sm">
              No se pudo cargar la ficha económica.
            </p>
            <Button type="button" variant="outline" onClick={() => void overview.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : null}
        {overview.isSuccess && !data ? (
          <p className="text-muted-foreground text-sm">Ficha económica no disponible.</p>
        ) : null}
        {data ? (
          <>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">
                  {data.quote_accepted ? 'Presupuesto aceptado' : 'Presupuesto enviado'}
                </dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {data.quote_cents === null ? 'No consta importe' : euro(data.quote_cents)}
                </dd>
                {data.quote_reference || data.quote_version ? (
                  <dd className="text-muted-foreground">
                    {[data.quote_reference, data.quote_version && `v${data.quote_version}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                ) : null}
              </div>
              <div>
                <dt className="text-muted-foreground">Cobros registrados en euros</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {euro(data.collected_cents)}
                </dd>
              </div>
              {data.receipts_cents > 0 ? (
                <div>
                  <dt className="text-muted-foreground">De ese total, provisión recibida</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">
                    {euro(data.receipts_cents)}
                  </dd>
                </div>
              ) : null}
            </dl>
            {data.non_eur_invoices ? (
              <p className="text-muted-foreground text-sm">
                Los cobros en otras monedas no se suman al total en euros.
              </p>
            ) : null}
            {showInvoices && data.invoices.length ? (
              <div className="space-y-2 border-t pt-3">
                <h3 className="text-sm font-semibold">Facturas del asunto</h3>
                <ul className="divide-y">
                  {data.invoices.map((bill) => (
                    <li
                      key={bill.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium break-words">
                          {bill.status === 'draft'
                            ? 'Borrador de factura'
                            : bill.reference || TIPO_FACTURA_LABEL[bill.kind]}
                        </p>
                        <p className="text-muted-foreground">
                          {date(bill.date)} · {ESTADO_FACTURA_LABEL[bill.status]}
                        </p>
                      </div>
                      <span className="shrink-0 tabular-nums">
                        {euro(bill.total_cents, bill.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
                {data.invoice_count > data.invoices.length ? (
                  <p className="text-muted-foreground text-sm">Se muestran las 30 más recientes.</p>
                ) : null}
                <Link
                  to="/facturacion"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  Abrir facturación
                </Link>
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}
