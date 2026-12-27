import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { PanelLeft } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { AppSidebar } from '@/components/app-sidebar'
import { Button } from '@/components/ui/button'
import { SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { AccessGate } from '@/features/auth'
import { GlobalSearch, GlobalSearchTrigger } from '@/features/search'
import { useIsMobile } from '@/hooks/use-mobile'

import { MobileNavigation } from '../app/ui/mobile-navigation'

import appCss from '../styles.css?url'

const PUBLIC_LEGAL_PATHS = new Set(['/condiciones', '/privacidad', '/cookies', '/terminos'])

function isPublicPage(pathname: string) {
  return PUBLIC_LEGAL_PATHS.has(pathname) || /^\/aceptar\/[^/]+$/.test(pathname)
}

function NavigationProgress() {
  const isNavigating = useRouterState({ select: (state) => state.status === 'pending' })

  return (
    <>
      <div
        aria-hidden="true"
        className={`bg-primary absolute inset-x-0 top-0 z-20 h-0.5 origin-left transition-[opacity,transform] duration-200 motion-reduce:transition-none ${
          isNavigating ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
        }`}
      />
      <output aria-atomic="true" aria-live="polite" className="sr-only">
        {isNavigating ? 'Cargando la nueva página' : ''}
      </output>
    </>
  )
}

function NotFoundComponent() {
  return (
    <div className="bg-background flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-foreground font-serif text-7xl font-bold">404</h1>
        <h2 className="text-foreground mt-4 text-xl font-semibold text-balance">
          Página no encontrada
        </h2>
        <p className="text-muted-foreground mt-2 text-sm">
          La dirección solicitada no existe o ya no está disponible.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium transition-colors"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  )
}

function ErrorComponent({ reset }: { reset: () => void }) {
  const router = useRouter()

  return (
    <div className="bg-background flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-foreground text-xl font-semibold tracking-tight text-balance">
          Esta página no se ha cargado
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">Puedes reintentar o volver al inicio.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              void router.invalidate()
              reset()
            }}
            className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium transition-colors"
          >
            Reintentar
          </button>
          <a
            href="/"
            className="border-input bg-background text-foreground hover:bg-accent inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium transition-colors"
          >
            Ir al inicio
          </a>
        </div>
      </div>
    </div>
  )
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'LEX — Gestión integral del despacho' },
      {
        name: 'description',
        content: 'Gestión integral de clientes, expedientes y actividad del despacho.',
      },
      { name: 'robots', content: 'noindex, nofollow, noarchive' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Geist:wght@100..900&display=swap',
      },
      { rel: 'icon', href: '/logo-lex.svg', type: 'image/svg+xml' },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'apple-touch-icon', href: '/icons/lex-180.png' },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
})

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const previousPathname = useRef(pathname)

  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    // Keep errors, warnings, loading states and actionable messages visible.
    for (const notification of toast.getToasts()) {
      if (
        'type' in notification &&
        notification.type === 'success' &&
        !notification.action &&
        !notification.cancel
      ) {
        toast.dismiss(notification.id)
      }
    }
  }, [pathname])

  return (
    <QueryClientProvider client={queryClient}>
      {isPublicPage(pathname) ? (
        <Outlet />
      ) : (
        <AccessGate>
          <AuthenticatedRoot />
        </AccessGate>
      )}
      <Toaster position="top-right" closeButton />
    </QueryClientProvider>
  )
}

function AuthenticatedRoot() {
  const [desktopOpen, setDesktopOpen] = useState(true)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const isMobile = useIsMobile()
  const mainRef = useRef<HTMLElement>(null)
  const mobileTriggerRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (isMobile && mobileOpen) closeButtonRef.current?.focus()
  }, [isMobile, mobileOpen])

  useEffect(() => {
    if (!isMobile || !mobileOpen) return
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!document.getElementById('navegacion-principal')?.contains(event.target as Node)) return
      setMobileOpen(false)
      mobileTriggerRef.current?.focus()
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [isMobile, mobileOpen])

  const closeMobile = () => {
    setMobileOpen(false)
    mobileTriggerRef.current?.focus()
  }
  // Si ya se está en Inicio el enlace no navega: al menos vuelve arriba.
  const scrollToTop = () => mainRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' })
  const openSearch = () => {
    if (isMobile && mobileOpen) closeMobile()
    setSearchOpen(true)
  }

  return (
    <SidebarProvider className="app-shell h-dvh min-h-0 overflow-hidden">
      <div className="bg-background flex h-full min-h-0 w-full overflow-hidden">
        {mobileOpen && isMobile ? (
          <button
            type="button"
            aria-label="Cerrar navegación"
            className="fixed inset-0 z-30 bg-black/40 md:hidden"
            onClick={closeMobile}
          />
        ) : null}
        <AppSidebar
          open={!isMobile || mobileOpen}
          collapsed={!isMobile && !desktopOpen}
          isMobile={isMobile}
          onClose={() => (isMobile ? closeMobile() : setDesktopOpen((open) => !open))}
          onNavigate={() => {
            if (isMobile) closeMobile()
          }}
          onLogoClick={scrollToTop}
          closeButtonRef={closeButtonRef}
        />
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="border-border bg-card flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:px-8 lg:px-12">
            <Button
              ref={mobileTriggerRef}
              aria-label="Mostrar navegación"
              aria-controls="navegacion-principal"
              aria-expanded={mobileOpen}
              className="app-mobile-header size-10! shrink-0 sm:-ml-2"
              size="icon"
              title="Mostrar navegación"
              variant="ghost"
              onClick={() => setMobileOpen(true)}
            >
              <PanelLeft className="size-5" />
            </Button>
            {/* En móvil el buscador ya está en la barra de abajo. */}
            <div className="hidden min-w-0 flex-1 md:flex">
              <GlobalSearchTrigger variant="header" onOpen={openSearch} />
            </div>
            <Link
              to="/"
              aria-label="LEX.EUS · Inicio"
              onClick={scrollToTop}
              className="focus-visible:ring-ring active:bg-muted ml-auto flex h-10 items-center gap-2 rounded-lg px-2 outline-none focus-visible:ring-2 md:hidden"
            >
              <span className="font-serif text-sm leading-tight font-semibold tracking-wide">
                LEX.EUS
              </span>
              <img
                src="/logo-lex.svg"
                alt=""
                className="size-7 shrink-0 object-contain dark:brightness-0 dark:invert"
              />
            </Link>
          </header>
          <NavigationProgress />
          <main
            ref={mainRef}
            className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6 lg:px-12 lg:py-8"
          >
            {/* Required: nested routes render here. */}
            <Outlet />
          </main>
          <MobileNavigation searchOpen={searchOpen} onOpenSearch={openSearch} />
        </div>
      </div>
      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </SidebarProvider>
  )
}
