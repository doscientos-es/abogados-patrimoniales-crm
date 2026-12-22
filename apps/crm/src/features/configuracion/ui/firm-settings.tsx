import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, KeyRound, LoaderCircle, MapPin, Save, UserRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { UserAvatar } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { FIELD_BOX, FIELD_LABEL } from '@/components/ui/field-styles'
import { Input } from '@/components/ui/input'
import { SectionCard } from '@/components/ui/section-card'
import { Textarea } from '@/components/ui/textarea'
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs'
import { requestPasswordReset, useActiveMembership, useAuthSession } from '@/features/auth'
import {
  visibleSettingsTabs,
  type SettingsTab,
} from '@/features/configuracion/application/settings-tabs'
import { DocumentTypesCatalog } from '@/features/configuracion/ui/document-types-catalog'
import { QuoteCatalogAdmin } from '@/features/crm/ui/quote-catalog-admin'
import { PersonalGmailCard } from '@/features/gmail'
import {
  getSupabaseBrowserClient,
  type FirmSettingsRow,
  type MemberRole,
  type MemberStatus,
} from '@/shared/infrastructure/supabase'

import { CalendarSettings } from './calendar-settings'
import { CatalogsSettings } from './catalogs-settings'
import { ChangelogSettings } from './changelog-settings'
import { ClientManualSettings } from './client-manual-settings'
import { DriveSettings } from './drive-settings'
import { JudicialCourtsCatalog } from './judicial-courts-catalog'
import { TeamAccess } from './team-access'

type FirmForm = Pick<
  FirmSettingsRow,
  'legal_name' | 'tax_id' | 'address' | 'professional_registration'
> & { name: string }

type ConfigurationData = {
  firm: { id: string; name: string }
  settings: FirmSettingsRow | null
  profile: { id: string; display_name: string }
  members: Array<{
    userId: string
    role: MemberRole
    status: MemberStatus
    displayName: string
  }>
}

const EMPTY_SETTINGS: Omit<FirmSettingsRow, 'firm_id' | 'created_at' | 'updated_at'> = {
  legal_name: '',
  tax_id: '',
  address: '',
  professional_registration: '',
}

function useConfigurationData(firmId: string | undefined, userId: string | undefined) {
  return useQuery({
    queryKey: ['crm', 'firm-configuration', firmId, userId],
    enabled: Boolean(firmId && userId),
    queryFn: async (): Promise<ConfigurationData> => {
      const client = getSupabaseBrowserClient()
      if (!client || !firmId || !userId) throw new Error('No se ha podido cargar la configuración.')

      const [firmResult, settingsResult, profileResult, membersResult] = await Promise.all([
        client.from('crm_firms').select('id, name').eq('id', firmId).single(),
        client.from('crm_firm_settings').select('*').eq('firm_id', firmId).maybeSingle(),
        client.from('crm_profiles').select('id, display_name').eq('id', userId).single(),
        client
          .from('crm_firm_members')
          .select('user_id, role, status')
          .eq('firm_id', firmId)
          .order('created_at'),
      ])

      const error =
        firmResult.error ?? settingsResult.error ?? profileResult.error ?? membersResult.error
      if (error || !firmResult.data || !profileResult.data)
        throw error ?? new Error('No se ha podido cargar la configuración.')

      const members = membersResult.data ?? []
      const memberIds = members.map((member) => member.user_id)
      const profilesResult = memberIds.length
        ? await client.from('crm_profiles').select('id, display_name').in('id', memberIds)
        : { data: [], error: null }
      if (profilesResult.error) throw profilesResult.error

      const names = new Map(
        (profilesResult.data ?? []).map((profile) => [profile.id, profile.display_name]),
      )
      return {
        firm: firmResult.data,
        settings: settingsResult.data,
        profile: profileResult.data,
        members: members.map((member) => ({
          userId: member.user_id,
          role: member.role,
          status: member.status,
          displayName: names.get(member.user_id) || 'Usuario sin nombre visible',
        })),
      }
    },
  })
}

const TAB_ITEMS: Array<UnderlineTabItem<SettingsTab>> = [
  { id: 'firm', label: 'Despacho' },
  { id: 'profile', label: 'Mi perfil' },
  { id: 'team', label: 'Equipo' },
  { id: 'catalogs', label: 'Catálogos' },
  { id: 'services', label: 'Servicios' },
  { id: 'blocks', label: 'Bloques del encargo' },
  { id: 'quoteTemplates', label: 'Plantillas · Presupuestos' },
  { id: 'clientManual', label: 'Manual del cliente' },
  { id: 'drive', label: 'Conexiones' },
  { id: 'changelog', label: 'Novedades' },
]

export function FirmSettings({
  activeTab,
  onSelectTab,
}: {
  activeTab?: SettingsTab | undefined
  onSelectTab?: ((tab: SettingsTab) => void) | undefined
} = {}) {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const firmId = membership.data?.firmId
  const userId = session.user?.id
  const configuration = useConfigurationData(firmId, userId)
  const queryClient = useQueryClient()
  const [firmDraft, setFirmDraft] = useState<FirmForm | null>(null)
  const [profileDraft, setProfileDraft] = useState<string | null>(null)
  const [localTab, setLocalTab] = useState<SettingsTab>('firm')
  const setTab = onSelectTab ?? setLocalTab

  const invalidate = () => {
    return queryClient.invalidateQueries({
      queryKey: ['crm', 'firm-configuration', firmId, userId],
    })
  }

  const saveFirm = useMutation({
    mutationFn: async (firmForm: FirmForm) => {
      if (!firmId) throw new Error('No se ha identificado el despacho.')
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('Supabase no está configurado en este entorno.')
      const { error } = await client.rpc('crm_save_firm_settings', {
        target_firm_id: firmId,
        new_firm_name: firmForm.name.trim(),
        new_legal_name: firmForm.legal_name.trim(),
        new_tax_id: firmForm.tax_id.trim(),
        new_address: firmForm.address.trim(),
        new_professional_registration: firmForm.professional_registration.trim(),
      })
      if (error) throw error
    },
    onSuccess: () => {
      setFirmDraft(null)
      void invalidate()
      void queryClient.invalidateQueries({ queryKey: ['crm', 'firm-name', firmId] })
      void queryClient.invalidateQueries({ queryKey: ['crm', 'quote-firm-details', firmId] })
      toast.success('Datos del despacho guardados.')
    },
    onError: () => toast.error('No se han podido guardar los datos del despacho.'),
  })

  const saveProfile = useMutation({
    mutationFn: async (profileName: string) => {
      if (!userId) throw new Error('No se ha identificado tu sesión.')
      const displayName = profileName.trim()
      if (displayName.length < 2) throw new Error('Indica un nombre de al menos dos caracteres.')
      const client = getSupabaseBrowserClient()
      if (!client) throw new Error('Supabase no está configurado en este entorno.')
      const [profileResult, authResult] = await Promise.all([
        client.from('crm_profiles').update({ display_name: displayName }).eq('id', userId),
        client.auth.updateUser({ data: { display_name: displayName } }),
      ])
      if (profileResult.error) throw profileResult.error
      if (authResult.error) throw authResult.error
    },
    onSuccess: () => {
      setProfileDraft(null)
      void invalidate()
      toast.success('Perfil actualizado.')
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'No se ha podido guardar el perfil.'),
  })

  if (configuration.isLoading || membership.isLoading) {
    return (
      <Card>
        <CardContent className="text-muted-foreground flex items-center gap-2 py-8 text-sm">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Cargando configuración…
        </CardContent>
      </Card>
    )
  }

  if (configuration.isError || !configuration.data) {
    return (
      <Card>
        <CardContent className="py-8 text-sm">
          <p className="font-medium">No se ha podido cargar la configuración.</p>
          <Button
            className="mt-3"
            size="sm"
            variant="outline"
            onClick={() => void configuration.refetch()}
          >
            Reintentar
          </Button>
        </CardContent>
      </Card>
    )
  }

  const canEditFirm = membership.data?.role === 'owner' || membership.data?.role === 'admin'
  const gmailEnabled = import.meta.env['VITE_LEX_GMAIL_ENABLED'] === 'true'
  const visibleTabs = visibleSettingsTabs(membership.data?.role, gmailEnabled)
  const requestedTab = activeTab ?? localTab
  // Un enlace directo a una sección que no le corresponde lleva a su perfil.
  const tab = visibleTabs.includes(requestedTab) ? requestedTab : 'profile'
  const firmForm: FirmForm = firmDraft ?? {
    name: configuration.data.firm.name,
    ...(configuration.data.settings ?? EMPTY_SETTINGS),
  }
  const profileName = profileDraft ?? configuration.data.profile.display_name
  const profileEmail = session.user?.email ?? 'Sin correo disponible'
  const updateFirmField = (field: keyof FirmForm, value: string) =>
    setFirmDraft({ ...firmForm, [field]: value })

  return (
    <div className="compact-sections space-y-4">
      <UnderlineTabs
        ariaLabel="Secciones de configuración"
        items={TAB_ITEMS.filter(({ id }) => visibleTabs.includes(id))}
        value={tab}
        onChange={setTab}
      />

      {tab === 'services' ? <QuoteCatalogAdmin kind="services" /> : null}
      {tab === 'blocks' ? <QuoteCatalogAdmin kind="blocks" /> : null}
      {tab === 'quoteTemplates' ? <QuoteCatalogAdmin kind="templates" /> : null}
      {tab === 'clientManual' && firmId ? (
        <ClientManualSettings firmId={firmId} canPublish={canEditFirm} />
      ) : null}

      {tab === 'firm' ? (
        <form
          className="grid gap-3 xl:grid-cols-2!"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault()
            if (canEditFirm) saveFirm.mutate(firmForm)
          }}
        >
          <SectionCard icon={Building2} title="Datos del despacho">
            <div className="grid gap-3 sm:grid-cols-2!">
              <Field label="Nombre comercial" required>
                <Input
                  className={FIELD_BOX}
                  disabled={!canEditFirm}
                  maxLength={160}
                  minLength={2}
                  required
                  value={firmForm.name}
                  onChange={(event) => updateFirmField('name', event.target.value)}
                />
              </Field>
              <Field label="Razón social">
                <Input
                  className={FIELD_BOX}
                  disabled={!canEditFirm}
                  maxLength={240}
                  value={firmForm.legal_name}
                  onChange={(event) => updateFirmField('legal_name', event.target.value)}
                />
              </Field>
              <Field label="NIF">
                <Input
                  className={FIELD_BOX}
                  disabled={!canEditFirm}
                  maxLength={40}
                  value={firmForm.tax_id}
                  onChange={(event) => updateFirmField('tax_id', event.target.value)}
                />
              </Field>
              <Field label="Colegiación o referencia profesional">
                <Input
                  className={FIELD_BOX}
                  disabled={!canEditFirm}
                  maxLength={240}
                  value={firmForm.professional_registration}
                  onChange={(event) =>
                    updateFirmField('professional_registration', event.target.value)
                  }
                />
              </Field>
            </div>
          </SectionCard>
          <SectionCard icon={MapPin} title="Domicilio">
            <Field label="Domicilio profesional">
              <Textarea
                disabled={!canEditFirm}
                maxLength={500}
                rows={3}
                className="bg-muted/30! text-[13px]!"
                value={firmForm.address}
                onChange={(event) => updateFirmField('address', event.target.value)}
              />
            </Field>
          </SectionCard>
          <div className="flex flex-wrap items-center justify-between gap-3 xl:col-span-2!">
            <p className="text-muted-foreground text-xs">
              {canEditFirm
                ? 'Los cambios se guardan para todos los miembros del despacho.'
                : 'Solo propietarios y administradores pueden editar estos datos.'}
            </p>
            {canEditFirm ? (
              <Button disabled={saveFirm.isPending} type="submit">
                <Save className="h-4 w-4" />
                {saveFirm.isPending ? 'Guardando…' : 'Guardar datos del despacho'}
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}

      {tab === 'profile' ? (
        <div className="grid gap-3 xl:grid-cols-2!">
          <SectionCard
            icon={UserRound}
            title="Mi perfil"
            action={
              <UserAvatar name={profileName} seed={session.user?.id ?? profileEmail} size="sm" />
            }
          >
            <form
              className="space-y-3"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault()
                saveProfile.mutate(profileName)
              }}
            >
              <div className="grid items-start gap-3 sm:grid-cols-2!">
                <Field label="Nombre visible" required>
                  <Input
                    className={FIELD_BOX}
                    maxLength={160}
                    minLength={2}
                    required
                    value={profileName}
                    onChange={(event) => setProfileDraft(event.target.value)}
                  />
                </Field>
                <Field label="Correo profesional">
                  <Input className={FIELD_BOX} value={profileEmail} disabled readOnly />
                  <span className="text-muted-foreground block text-xs font-normal">
                    El correo de acceso no se puede cambiar desde la aplicación.
                  </span>
                </Field>
              </div>
              <div className="flex justify-end">
                <Button disabled={saveProfile.isPending} type="submit">
                  <Save className="h-4 w-4" />
                  {saveProfile.isPending ? 'Guardando…' : 'Guardar cambios'}
                </Button>
              </div>
            </form>
          </SectionCard>
          <SectionCard icon={KeyRound} title="Contraseña">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted-foreground text-sm">
                Te enviaremos un enlace a tu correo para cambiarla.
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={saveProfile.isPending}
                onClick={() => {
                  if (!profileEmail || profileEmail === 'Sin correo disponible') return
                  void requestPasswordReset(profileEmail)
                    .then(() =>
                      toast.success('Te hemos enviado un enlace para cambiar la contraseña.'),
                    )
                    .catch(() => toast.error('No se ha podido enviar el enlace de cambio.'))
                }}
              >
                Cambiar contraseña
              </Button>
            </div>
          </SectionCard>
        </div>
      ) : null}

      {tab === 'team' ? (
        <TeamAccess
          actorRole={membership.data?.role ?? 'paralegal'}
          actorUserId={session.user?.id ?? ''}
          firmId={firmId ?? ''}
          members={configuration.data.members}
          onChanged={() => void invalidate()}
        />
      ) : null}

      {tab === 'catalogs' ? (
        <div className="grid gap-3">
          <CatalogsSettings
            firmId={firmId ?? ''}
            actorRole={membership.data?.role ?? 'paralegal'}
          />
          {canEditFirm ? (
            <>
              <DocumentTypesCatalog firmId={firmId ?? ''} canManage />
              <JudicialCourtsCatalog firmId={firmId ?? ''} canManage />
            </>
          ) : null}
        </div>
      ) : null}

      {tab === 'drive' ? (
        <div className="grid gap-3">
          {canEditFirm ? (
            <>
              <DriveSettings
                actorRole={membership.data?.role ?? 'paralegal'}
                firmId={firmId ?? ''}
              />
              <CalendarSettings
                actorRole={membership.data?.role ?? 'paralegal'}
                firmId={firmId ?? ''}
              />
            </>
          ) : null}
          {firmId && userId ? (
            <PersonalGmailCard firmId={firmId} userId={userId} view="connection" />
          ) : null}
        </div>
      ) : null}

      {tab === 'changelog' ? <ChangelogSettings /> : null}
    </div>
  )
}

function Field({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <label className="block space-y-1">
      <span className={FIELD_LABEL}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </span>
      {children}
    </label>
  )
}
