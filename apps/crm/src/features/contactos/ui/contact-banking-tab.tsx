import { Eye, EyeOff, Plus, ShieldCheck } from 'lucide-react'
import { useRef, useState, type ComponentProps, type FormEvent } from 'react'
import { toast } from 'sonner'

import { PendingPanel } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  downloadContactMandate,
  uploadContactDocument,
  useAttachContactBankMandate,
  useContactBankAccounts,
  useContactMandateDocuments,
  useReplaceContactBankAccount,
  type ContactBankAccountInput,
} from '@/features/contactos'
import { useMiembrosDespacho } from '@/features/crm'
import type { ContactBankAccountRow, MemberRole } from '@/shared/infrastructure/supabase'

const MANDATE_LABELS: Record<ContactBankAccountRow['mandate_status'], string> = {
  current: 'Firmado y vigente',
  pending: 'Pendiente',
  revoked: 'Revocado',
  not_applicable: 'No aplicable',
}

type MandatePdf = { id: string; name: string; original_name: string; storage_path: string }

function BankMandate({
  account,
  documents,
  firmId,
  contactId,
  refresh,
}: {
  account: ContactBankAccountRow
  documents: MandatePdf[]
  firmId: string
  contactId: string
  refresh: () => void
}) {
  const attachment = useAttachContactBankMandate(firmId, contactId)
  const [documentId, setDocumentId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const linked = documents.find((document) => document.id === account.mandate_document_id)
  const label = account.valid_until ? 'Cuenta archivada' : 'Cuenta vigente'
  const fieldId = 'bank-mandate-' + account.id

  async function attach() {
    if (uploading || attachment.isPending || (!documentId && !file)) return
    setUploading(true)
    try {
      let selectedId = documentId
      if (!selectedId && file) {
        if (file.type !== 'application/pdf')
          throw new Error('Selecciona el mandato firmado en PDF.')
        const uploaded = await uploadContactDocument({
          firmId,
          contactId,
          file,
          name: 'Mandato SEPA firmado',
          type: 'other',
          signedOn: account.sepa_signed_on,
        })
        selectedId = uploaded.id
        setDocumentId(selectedId)
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
        refresh()
      }
      await attachment.mutateAsync({ accountId: account.id, documentId: selectedId })
      toast.success('Mandato vinculado a la cuenta.')
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'No se pudo vincular el PDF del mandato.',
      )
    } finally {
      setUploading(false)
    }
  }

  if (account.mandate_document_id) {
    return linked ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          void downloadContactMandate(linked).catch(() =>
            toast.error('No se pudo descargar el mandato.'),
          )
        }
      >
        Descargar mandato SEPA
      </Button>
    ) : (
      <p className="text-muted-foreground text-xs">Mandato SEPA vinculado</p>
    )
  }
  if (account.mandate_status !== 'current' && account.mandate_status !== 'revoked') return null

  return (
    <fieldset className="space-y-2 sm:col-span-full" disabled={uploading || attachment.isPending}>
      <legend className="text-sm font-medium">Mandato SEPA firmado</legend>
      <Label htmlFor={fieldId}>{label} · PDF de archivos del contacto</Label>
      <select
        id={fieldId}
        value={documentId}
        onChange={(event) => {
          setDocumentId(event.target.value)
          setFile(null)
          if (fileInput.current) fileInput.current.value = ''
        }}
        className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
      >
        <option value="">Elegir un PDF existente</option>
        {documents.map((document) => (
          <option key={document.id} value={document.id}>
            {document.name} · {document.original_name}
          </option>
        ))}
      </select>
      <Label htmlFor={fieldId + '-upload'}>O subir un PDF</Label>
      <Input
        ref={fileInput}
        id={fieldId + '-upload'}
        type="file"
        accept="application/pdf"
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null)
          setDocumentId('')
        }}
      />
      <Button type="button" size="sm" disabled={!documentId && !file} onClick={() => void attach()}>
        {uploading || attachment.isPending ? 'Vinculando…' : 'Vincular mandato'}
      </Button>
    </fieldset>
  )
}

function mandateLabel(account: ContactBankAccountRow) {
  const { mandate_status: status, sepa_mandate: signed, sepa_signed_on: signedOn } = account
  if (
    (status === 'current' && !signed) ||
    (['pending', 'not_applicable'].includes(status) && (signed || signedOn))
  ) {
    return 'Requiere revisión'
  }
  return MANDATE_LABELS[status]
}

export function ContactBankingTab({
  firmId,
  contactId,
  role,
  contactHolder,
}: {
  firmId: string
  contactId: string
  role: MemberRole | undefined
  contactHolder?: { name: string; taxId?: string | null }
}) {
  const authorized = role === 'owner' || role === 'admin' || role === 'lawyer'
  const accounts = useContactBankAccounts(firmId, contactId, authorized)
  const mandateDocuments = useContactMandateDocuments(
    firmId,
    contactId,
    authorized &&
      Boolean(
        accounts.data?.some(
          ({ mandate_status }) => mandate_status === 'current' || mandate_status === 'revoked',
        ),
      ),
  )
  const mandateFor = (account: ContactBankAccountRow) => (
    <BankMandate
      account={account}
      documents={mandateDocuments.data ?? []}
      firmId={firmId}
      contactId={contactId}
      refresh={() => void mandateDocuments.refetch()}
    />
  )
  const members = useMiembrosDespacho(authorized ? firmId : undefined)
  const replace = useReplaceContactBankAccount(firmId, contactId)
  const [showIban, setShowIban] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<ContactBankAccountInput>(emptyAccount())

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const iban = form.iban.replace(/\s/g, '').toUpperCase()
    if (iban.length < 15 || iban.length > 34 || !/^[A-Z0-9]+$/.test(iban)) {
      toast.error('El IBAN debe tener entre 15 y 34 caracteres, sin contar espacios.')
      return
    }
    const bic = form.bic.replace(/[\s-]/g, '').toUpperCase()
    if (bic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic)) {
      toast.error('El BIC / SWIFT debe tener 8 u 11 letras o números (puedes dejarlo vacío).')
      return
    }

    try {
      await replace.mutateAsync({ ...form, holder: form.holder.trim(), iban, bic })
      toast.success(
        current
          ? 'Cuenta guardada. La cuenta anterior queda en el histórico.'
          : 'Cuenta bancaria guardada.',
      )
      setForm(emptyAccount())
      setShowForm(false)
      setShowIban(false)
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : typeof error === 'object' && error !== null && 'message' in error
            ? error.message
            : undefined
      toast.error(
        typeof message === 'string' && message.includes('IBAN is invalid')
          ? 'El IBAN debe tener entre 15 y 34 caracteres, sin contar espacios.'
          : error instanceof Error
            ? error.message
            : 'No se pudieron guardar los datos bancarios.',
      )
    }
  }

  if (!authorized)
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Acceso restringido</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground text-sm">
          Los datos bancarios solo están disponibles para los perfiles autorizados del despacho.
        </CardContent>
      </Card>
    )
  if (accounts.isPending)
    return (
      <PendingPanel
        title="Cargando datos bancarios"
        description="Consultando el registro seguro…"
      />
    )
  if (accounts.isError)
    return (
      <PendingPanel
        title="No se pudieron cargar los datos bancarios"
        description="Revisa el acceso o vuelve a intentarlo."
      />
    )

  const current = (accounts.data ?? []).find((account) => !account.valid_until)
  const historic = (accounts.data ?? []).filter((account) => Boolean(account.valid_until))
  const changes = (accounts.data ?? [])
    .flatMap((account) => [
      {
        key: `${account.id}-created`,
        action: 'Alta de cuenta',
        account,
        at: account.created_at,
        actor: account.created_by,
      },
      ...(account.archived_at
        ? [
            {
              key: `${account.id}-archived`,
              action: 'Cuenta archivada',
              account,
              at: account.archived_at,
              actor: account.archived_by,
            },
          ]
        : []),
    ])
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  return (
    <section className="space-y-4" aria-label="Datos bancarios">
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <Card className="border-warning/50 bg-warning/5">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Cuenta bancaria vigente
              </CardTitle>
              <p className="text-muted-foreground mt-1 text-xs">
                Visibles solo para perfiles autorizados. Al registrar una cuenta nueva, la anterior
                pasa al histórico.
              </p>
            </div>
            <DialogTrigger asChild>
              <Button type="button" size="sm">
                <Plus className="h-4 w-4" aria-hidden="true" /> Nuevos datos bancarios
              </Button>
            </DialogTrigger>
          </CardHeader>
          <CardContent className="space-y-4">
            {current ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Value label="Titular de la cuenta" value={current.holder} />
                <Value label="NIF del titular" value={current.tax_id} />
                <div>
                  <p className="text-muted-foreground text-xs">Número de cuenta / IBAN</p>
                  <div className="bg-background mt-1 flex min-h-10 items-center justify-between rounded-md border px-3 py-2">
                    <span className="font-mono text-xs">
                      {showIban ? current.iban : maskIban(current.iban)}
                    </span>
                    <button
                      type="button"
                      aria-label={showIban ? 'Ocultar IBAN' : 'Mostrar IBAN'}
                      onClick={() => setShowIban((visible) => !visible)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {showIban ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <Value label="Entidad bancaria" value={current.bank_name} />
                <Value label="Código BIC / SWIFT" value={current.bic} />
                <Value label="Vigente desde" value={formatDate(current.valid_from)} />
                <Value
                  label="Fecha del mandato"
                  value={current.sepa_signed_on ? formatDate(current.sepa_signed_on) : ''}
                />
                <div>
                  <p className="text-muted-foreground text-xs">Estado del mandato</p>
                  <Badge variant="outline" className="mt-1">
                    {mandateLabel(current)}
                  </Badge>
                </div>
                {mandateFor(current)}
                {current.observations ? (
                  <Value label="Observaciones bancarias" value={current.observations} wide />
                ) : null}
              </div>
            ) : (
              <p className="text-muted-foreground rounded-md border border-dashed p-4 text-sm">
                No hay datos bancarios vigentes registrados.
              </p>
            )}
          </CardContent>
        </Card>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nuevos datos bancarios</DialogTitle>
            <DialogDescription>
              {current
                ? 'Al guardar, estos datos quedarán vigentes y la cuenta actual pasará al histórico.'
                : 'Al guardar, esta quedará como la primera cuenta bancaria vigente.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            {contactHolder?.name && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setForm((draft) => ({
                    ...draft,
                    holder: contactHolder.name,
                    tax_id: contactHolder.taxId ?? '',
                  }))
                }
              >
                Usar nombre y NIF del contacto
              </Button>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field
                label="Titular"
                name="bank-holder"
                value={form.holder}
                required
                maxLength={240}
                autoComplete="name"
                onChange={(holder) =>
                  setForm((draft) => ({
                    ...draft,
                    holder,
                    tax_id:
                      draft.holder === contactHolder?.name &&
                      draft.tax_id === contactHolder?.taxId &&
                      holder !== contactHolder?.name
                        ? ''
                        : draft.tax_id,
                  }))
                }
              />
              <Field
                label="NIF del titular"
                name="bank-tax-id"
                value={form.tax_id}
                autoComplete="off"
                onChange={(tax_id) => setForm({ ...form, tax_id })}
              />
              <Field
                label="IBAN"
                name="bank-iban"
                value={form.iban}
                required
                autoComplete="off"
                autoCapitalize="characters"
                inputMode="text"
                onChange={(iban) => setForm({ ...form, iban })}
              />
              <Field
                label="Entidad"
                name="bank-name"
                value={form.bank_name}
                autoComplete="off"
                onChange={(bank_name) => setForm({ ...form, bank_name })}
              />
              <Field
                label="BIC / SWIFT"
                name="bank-bic"
                value={form.bic}
                maxLength={20}
                autoComplete="off"
                autoCapitalize="characters"
                inputMode="text"
                onChange={(bic) => setForm({ ...form, bic })}
              />
              {['current', 'revoked'].includes(form.mandate_status) ? (
                <Field
                  label="Fecha del mandato SEPA"
                  name="bank-sepa-date"
                  value={form.sepa_signed_on ?? ''}
                  type="date"
                  onChange={(sepa_signed_on) =>
                    setForm((draft) => ({ ...draft, sepa_signed_on: sepa_signed_on || null }))
                  }
                />
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="bank-mandate-status">Estado del mandato</Label>
                <select
                  id="bank-mandate-status"
                  value={form.mandate_status}
                  onChange={(event) => {
                    const status = event.target.value as ContactBankAccountInput['mandate_status']
                    setForm((draft) => ({
                      ...draft,
                      mandate_status: status,
                      sepa_mandate: status === 'current',
                      sepa_signed_on:
                        status === 'current' || status === 'revoked' ? draft.sepa_signed_on : null,
                    }))
                  }}
                  className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
                >
                  {Object.entries(MANDATE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <Label htmlFor="bank-observations">Observaciones</Label>
                <Textarea
                  id="bank-observations"
                  value={form.observations}
                  onChange={(event) => setForm({ ...form, observations: event.target.value })}
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={replace.isPending}
                onClick={() => setShowForm(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={replace.isPending || !form.holder.trim() || !form.iban.trim()}
              >
                {replace.isPending
                  ? 'Guardando…'
                  : current
                    ? 'Guardar y archivar la cuenta anterior'
                    : 'Guardar cuenta'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico de cuentas</CardTitle>
          <p className="text-muted-foreground text-xs">
            Las cuentas anteriores se conservan para mantener la trazabilidad.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {historic.length ? (
            historic.map((account) => (
              <div
                key={account.id}
                className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-4"
              >
                <span>{account.holder}</span>
                <span>{maskIban(account.iban)}</span>
                <span>{account.bank_name || '—'}</span>
                <span className="text-muted-foreground">
                  {formatDate(account.valid_from)} –{' '}
                  {account.valid_until ? formatDate(account.valid_until) : 'Actual'}
                </span>
                <Value label="Mandato SEPA" value={mandateLabel(account)} />
                <Value
                  label="Fecha del mandato"
                  value={account.sepa_signed_on ? formatDate(account.sepa_signed_on) : ''}
                />
                <Value label="BIC / SWIFT" value={account.bic} />
                {mandateFor(account)}
              </div>
            ))
          ) : (
            <p className="text-muted-foreground text-sm">Sin cuentas anteriores registradas.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registro de cambios</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground text-sm">
          {changes.length ? (
            <ul className="space-y-2">
              {changes.map(({ key, action, account, at, actor }) => (
                <li key={key} className="rounded-md border p-3">
                  <p>
                    {action} · {maskIban(account.iban)}
                  </p>
                  <p>
                    {new Intl.DateTimeFormat('es-ES', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(at))}
                    {' · '}
                    {members.data?.find((member) => member.id === actor)?.nombre ??
                      actor ??
                      'Autor no registrado'}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            'Sin cambios registrados.'
          )}
        </CardContent>
      </Card>
    </section>
  )
}

type FieldProps = {
  label: string
  name: string
  value: string
  onChange: (value: string) => void
} & Pick<
  ComponentProps<typeof Input>,
  | 'autoCapitalize'
  | 'autoComplete'
  | 'inputMode'
  | 'maxLength'
  | 'pattern'
  | 'required'
  | 'title'
  | 'type'
>

function Field({
  label,
  name,
  value,
  type = 'text',
  required = false,
  onChange,
  ...inputProps
}: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        type={type}
        value={value}
        required={required}
        onChange={(event) => onChange(event.target.value)}
        {...inputProps}
      />
    </div>
  )
}

function Value({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2 lg:col-span-3' : ''}>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="mt-1 text-sm">{value || '—'}</p>
    </div>
  )
}

function emptyAccount(): ContactBankAccountInput {
  return {
    holder: '',
    tax_id: '',
    iban: '',
    bank_name: '',
    bic: '',
    sepa_mandate: false,
    sepa_signed_on: null,
    mandate_status: 'pending',
    observations: '',
  }
}

function maskIban(value: string) {
  const compact = value.replace(/\s/g, '')
  return compact.length < 8
    ? '••••'
    : `${compact.slice(0, 4)} ${'•'.repeat(Math.min(12, compact.length - 8))} ${compact.slice(-4)}`
}

function formatDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(date)
}
