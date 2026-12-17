import { PopoverContent, PopoverTrigger } from '@doscientos/ui'
import { ArrowLeft, Eye, EyeOff, LoaderCircle, Lock, LogIn, LogOut, Mail } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { toast } from 'sonner'

import { UserAvatar } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import {
  signInWithPassword,
  signOut,
  updatePassword,
  requestPasswordReset,
  useAuthSession,
} from '../application/auth-session'
import { MEMBER_ROLE_LABELS } from '../application/member-role-labels'
import { useActiveMembership } from '../application/membership'

type PasswordFlow = 'invite' | 'recovery'

function getPasswordFlowFromHash(): PasswordFlow | null {
  if (typeof window === 'undefined') return null
  const type = new URLSearchParams(window.location.hash.slice(1)).get('type')
  return type === 'invite' || type === 'recovery' ? type : null
}

function passwordUpdateErrorMessage(error: unknown, flow: PasswordFlow): string {
  const fallback =
    flow === 'invite'
      ? 'No se ha podido crear la contraseña. Solicita un nuevo enlace.'
      : 'No se ha podido restablecer la contraseña. Solicita un nuevo enlace.'
  if (!(error instanceof Error)) return fallback

  const message = error.message.toLowerCase()
  if (/session|token|jwt|expired|unauthorized/.test(message))
    return 'El enlace ha caducado o ya se ha utilizado. Solicita uno nuevo.'
  if (/different from the old|same password/.test(message))
    return 'La nueva contraseña debe ser distinta de la anterior.'
  if (/password.*(length|character|weak)|weak password/.test(message))
    return 'La contraseña no cumple los requisitos de seguridad.'
  return fallback
}

export function AccessGate({ children }: { children: ReactNode }) {
  const session = useAuthSession()
  const membership = useActiveMembership(session.user?.id)
  const [passwordFlow, setPasswordFlow] = useState<PasswordFlow | null>(getPasswordFlowFromHash)
  const [completingPasswordFlow, setCompletingPasswordFlow] = useState(false)

  if (session.status === 'unconfigured') return <ConfigurationRequired />
  if (session.status === 'loading')
    return (
      <Centered>
        <LoaderCircle className="h-5 w-5 animate-spin" />
      </Centered>
    )
  if (session.status === 'signed-out') return <SignInForm />
  if (passwordFlow) {
    if (completingPasswordFlow)
      return (
        <Centered>
          <LoaderCircle className="h-5 w-5 animate-spin" />
        </Centered>
      )
    return (
      <SetAuthPassword
        flow={passwordFlow}
        onComplete={() => {
          setCompletingPasswordFlow(true)
          window.history.replaceState({}, document.title, window.location.pathname)
          void membership.refetch().finally(() => {
            setPasswordFlow(null)
            setCompletingPasswordFlow(false)
          })
        }}
      />
    )
  }
  if (membership.isLoading)
    return (
      <Centered>
        <LoaderCircle className="h-5 w-5 animate-spin" />
      </Centered>
    )
  if (membership.isError)
    return (
      <Centered>
        <p>No se ha podido comprobar tu acceso. Inténtalo de nuevo.</p>
      </Centered>
    )
  if (!membership.data) return <InvitationRequired />
  return <>{children}</>
}

export function AccountMenu({ compact = false }: { compact?: boolean } = {}) {
  const session = useAuthSession()
  const membership = useActiveMembership(
    session.status === 'signed-in' ? session.user.id : undefined,
  )
  const [sending, setSending] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [password, setPassword] = useState('')

  if (session.status !== 'signed-in') return null

  const email = session.user.email ?? 'Cuenta sin correo'
  const displayName = session.user.displayName ?? email.split('@')[0] ?? 'Cuenta'
  const role = membership.data ? MEMBER_ROLE_LABELS[membership.data.role] : 'Usuario'

  return (
    <PopoverTrigger>
      <Button
        aria-label="Abrir menú de cuenta"
        title={compact ? 'Abrir menú de cuenta' : undefined}
        className={cn(
          'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-accent-foreground h-12 w-full min-w-0 gap-3 rounded-xl px-2 text-left',
          compact ? 'justify-center' : 'justify-start',
        )}
        variant="ghost"
      >
        <UserAvatar name={displayName} seed={session.user.id || email} size="sm" />
        {!compact ? (
          <>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm font-semibold" title={displayName}>
                {displayName}
              </span>
              <span className="text-sidebar-foreground/55 truncate text-xs font-normal">
                {role}
              </span>
            </span>
          </>
        ) : null}
      </Button>
      <PopoverContent
        placement={compact ? 'right bottom' : 'top'}
        offset={8}
        className={cn(
          'bg-sidebar text-sidebar-foreground border-sidebar-border p-1.5 shadow-xl shadow-black/40',
          compact ? 'w-64' : 'w-(--trigger-width)',
        )}
      >
        <p className="text-sidebar-foreground/60 truncate border-b border-white/10 px-2.5 pt-1.5 pb-2.5 text-sm">
          {email}
        </p>
        <Button
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground mt-1 h-9 w-full justify-start gap-2.5 px-2.5 font-normal"
          size="sm"
          variant="ghost"
          onClick={() => setShowPassword((open) => !open)}
        >
          <Lock className="h-4 w-4" /> Cambiar contraseña
        </Button>
        {showPassword ? (
          <form
            className="space-y-2 px-2 py-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (password.length < 8) {
                toast.error('La contraseña debe tener al menos ocho caracteres.')
                return
              }
              setSending(true)
              void updatePassword(password)
                .then(() => {
                  setPassword('')
                  setShowPassword(false)
                  toast.success('Contraseña actualizada.')
                })
                .catch(() => toast.error('No se ha podido actualizar la contraseña.'))
                .finally(() => setSending(false))
            }}
          >
            <Input
              autoComplete="new-password"
              minLength={8}
              required
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Nueva contraseña"
              className="text-sidebar-foreground placeholder:text-sidebar-foreground/40 border-white/10 bg-white/5"
            />
            <Button className="w-full" disabled={sending} size="sm" type="submit">
              Guardar contraseña
            </Button>
          </form>
        ) : null}
        <Button
          className="h-9 w-full justify-start gap-2.5 px-2.5 font-normal text-red-300 hover:bg-red-500/15 hover:text-red-200"
          disabled={sending}
          size="sm"
          variant="ghost"
          onClick={() => {
            setSending(true)
            void signOut()
              .catch(() => toast.error('No se ha podido cerrar la sesión.'))
              .finally(() => setSending(false))
          }}
        >
          <LogOut className="h-4 w-4" />
          {sending ? 'Cerrando sesión…' : 'Cerrar sesión'}
        </Button>
      </PopoverContent>
    </PopoverTrigger>
  )
}

function SignInForm() {
  const [mode, setMode] = useState<'signin' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [sending, setSending] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSending(true)
    const action =
      mode === 'reset'
        ? requestPasswordReset(email.trim()).then(() =>
            toast.success('Te hemos enviado un enlace para restablecer la contraseña.'),
          )
        : signInWithPassword(email.trim(), password)
    void action
      .catch(() =>
        toast.error(
          mode === 'reset'
            ? 'No se pudo enviar el enlace. Comprueba el correo.'
            : 'Correo o contraseña no válidos.',
        ),
      )
      .finally(() => setSending(false))
  }
  return (
    <AuthShell>
      <CardHeader className="p-6 pb-3 sm:p-7 sm:pb-3">
        <span className="text-muted-foreground/80 mb-3 inline-flex items-center gap-1 text-[11px]">
          <Lock className="h-3 w-3" /> Área privada del despacho
        </span>
        <CardTitle className="font-serif text-xl text-balance">
          {mode === 'reset' ? 'Recupera tu acceso' : 'Bienvenido a LEX'}
        </CardTitle>
        <CardDescription className="mt-2 leading-5 text-pretty">
          {mode === 'reset'
            ? 'Te enviaremos un enlace seguro a tu correo profesional.'
            : 'Inicia sesión con tu correo profesional para continuar donde lo dejaste.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-6 pt-2 sm:p-7 sm:pt-2">
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium" htmlFor="sign-in-email">
              Correo profesional
            </label>
            <div className="relative">
              <Mail className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
              <Input
                id="sign-in-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@despacho.es"
                className="h-10 pl-9!"
              />
            </div>
          </div>
          {mode === 'signin' ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <label className="block text-sm font-medium" htmlFor="sign-in-password">
                  Contraseña
                </label>
                <button
                  className="text-primary text-xs font-medium hover:underline"
                  type="button"
                  onClick={() => setMode('reset')}
                >
                  ¿Has olvidado tu contraseña?
                </button>
              </div>
              <PasswordInput
                id="sign-in-password"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                visible={showPassword}
                onToggle={() => setShowPassword((visible) => !visible)}
                placeholder="Tu contraseña"
                leadingIcon={<Lock className="h-4 w-4" />}
              />
            </div>
          ) : null}
          <Button className="h-10 w-full" disabled={sending} type="submit">
            {sending ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : mode === 'reset' ? (
              <Mail className="h-4 w-4" />
            ) : (
              <LogIn className="h-4 w-4" />
            )}
            {sending ? 'Procesando…' : mode === 'reset' ? 'Enviar enlace' : 'Entrar en el despacho'}
          </Button>
        </form>
        {mode === 'reset' ? (
          <div className="mt-6 text-center text-sm">
            <button
              className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5"
              type="button"
              onClick={() => setMode('signin')}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Volver al acceso
            </button>
          </div>
        ) : null}

        <p className="text-muted-foreground/70 mt-5 text-center text-[11px]">
          ¿Sin acceso? Solicita una invitación al administrador.
        </p>
      </CardContent>
    </AuthShell>
  )
}

function SetAuthPassword({ flow, onComplete }: { flow: PasswordFlow; onComplete: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [sending, setSending] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (password.length < 8) {
      toast.error('La contraseña debe tener al menos ocho caracteres.')
      return
    }
    if (password !== confirmation) {
      toast.error('Las contraseñas no coinciden.')
      return
    }
    setSending(true)
    void updatePassword(password)
      .then(() => {
        toast.success(
          flow === 'invite'
            ? 'Contraseña creada. Ya puedes empezar a trabajar en LEX.'
            : 'Contraseña restablecida correctamente.',
        )
        onComplete()
      })
      .catch((error: unknown) => toast.error(passwordUpdateErrorMessage(error, flow)))
      .finally(() => setSending(false))
  }
  return (
    <AuthShell>
      <CardHeader className="p-6 pb-3 sm:p-7 sm:pb-3">
        <span className="text-muted-foreground/80 mb-3 inline-flex items-center gap-1 text-[11px]">
          <Lock className="h-3 w-3" /> Área privada del despacho
        </span>
        <CardTitle className="font-serif text-xl text-balance">
          {flow === 'invite' ? 'Crea tu contraseña' : 'Restablece tu contraseña'}
        </CardTitle>
        <CardDescription className="mt-2 leading-5 text-pretty">
          {flow === 'invite'
            ? 'Tu invitación está lista. Define una contraseña para acceder al espacio de trabajo del despacho.'
            : 'Elige una contraseña nueva para recuperar el acceso a LEX.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-6 pt-2 sm:p-7 sm:pt-2">
        <form className="space-y-4" onSubmit={submit}>
          <label className="block space-y-1.5" htmlFor="auth-password">
            <span className="text-sm font-medium">Contraseña</span>
            <PasswordInput
              id="auth-password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
              visible={showPassword}
              onToggle={() => setShowPassword((visible) => !visible)}
              placeholder="Mínimo 8 caracteres"
              minLength={8}
              leadingIcon={<Lock className="h-4 w-4" />}
            />
          </label>
          <label className="block space-y-1.5" htmlFor="auth-password-confirmation">
            <span className="text-sm font-medium">Repite la contraseña</span>
            <PasswordInput
              id="auth-password-confirmation"
              autoComplete="new-password"
              value={confirmation}
              onChange={setConfirmation}
              visible={showConfirmation}
              onToggle={() => setShowConfirmation((visible) => !visible)}
              placeholder="Vuelve a escribirla"
              minLength={8}
              leadingIcon={<Lock className="h-4 w-4" />}
            />
          </label>
          <Button className="h-10 w-full" disabled={sending} type="submit">
            {sending ? 'Guardando…' : flow === 'invite' ? 'Entrar en LEX' : 'Guardar contraseña'}
          </Button>
        </form>
        <p className="text-muted-foreground/70 mt-5 text-center text-[11px]">
          Usa al menos 8 caracteres. Evita reutilizar contraseñas de otros servicios.
        </p>
      </CardContent>
    </AuthShell>
  )
}

function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth-login-page flex min-h-screen flex-col items-center justify-center gap-6 p-4 sm:p-8">
      <div aria-hidden="true" className="auth-login-grid" />
      <div aria-hidden="true" className="auth-login-glow auth-login-glow-one" />
      <div aria-hidden="true" className="auth-login-glow auth-login-glow-two" />
      <div className="relative z-10 flex flex-col items-center gap-2 text-white">
        <img
          src="/logo-lex.svg"
          alt="LEX"
          className="h-12 w-12 object-contain brightness-0 invert"
        />
      </div>
      <Card className="auth-login-panel bg-card/95 relative z-10 w-full max-w-sm rounded-2xl border border-white/10 backdrop-blur-sm">
        {children}
      </Card>
      <nav
        aria-label="Información legal"
        className="relative z-10 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-white/55"
      >
        <span>© {new Date().getFullYear()} LEX</span>
        <a className="hover:text-white" href="/privacidad">
          Privacidad
        </a>
        <a className="hover:text-white" href="/terminos">
          Términos
        </a>
        <a className="hover:text-white" href="/cookies">
          Cookies
        </a>
      </nav>
    </div>
  )
}

function PasswordInput({
  id,
  value,
  onChange,
  onToggle,
  visible,
  autoComplete,
  placeholder,
  minLength,
  leadingIcon,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  onToggle: () => void
  visible: boolean
  autoComplete: string
  placeholder: string
  minLength?: number
  leadingIcon?: ReactNode
}) {
  return (
    <div className="relative">
      {leadingIcon ? (
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
          {leadingIcon}
        </span>
      ) : null}
      <Input
        id={id}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        minLength={minLength}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={cn('pr-11!', leadingIcon && 'h-10 pl-9!')}
      />
      <button
        type="button"
        onClick={onToggle}
        aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        aria-pressed={visible}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

function InvitationRequired() {
  return (
    <Centered>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-balance">Acceso pendiente de invitación</CardTitle>
          <CardDescription className="text-pretty">
            Tu cuenta no tiene acceso a ningún despacho. Solicita una invitación a un administrador.
          </CardDescription>
        </CardHeader>
      </Card>
    </Centered>
  )
}

function ConfigurationRequired() {
  return (
    <Centered>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-balance">Entorno pendiente de configurar</CardTitle>
          <CardDescription className="text-pretty">
            Configura el servicio de acceso para habilitar el acceso seguro.
          </CardDescription>
        </CardHeader>
      </Card>
    </Centered>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="bg-background text-muted-foreground flex min-h-screen items-center justify-center p-4 text-center text-sm">
      {children}
    </div>
  )
}
