import { Link, useRouterState } from '@tanstack/react-router'
import {
  Briefcase,
  CalendarDays,
  CheckSquare,
  Contact,
  FileText,
  Activity,
  BellRing,
  Scale,
  Gauge,
  Handshake,
  ChartNoAxesCombined,
  MessageSquareText,
  PanelLeft,
  Receipt,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react'
import type { RefObject } from 'react'

import { Button } from '@/components/ui/button'
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { AccountMenu } from '@/features/auth'
import { TaskNotificationsBell } from '@/features/tareas/ui/task-notifications-bell'
import { cn } from '@/lib/utils'

const general = [
  { title: 'Inicio', url: '/', icon: Gauge },
  { title: 'Alertas y control', url: '/alertas', icon: BellRing },
  { title: 'Informes', url: '/informes', icon: ChartNoAxesCombined },
  { title: 'CRM', url: '/crm', icon: Sparkles },
] as const

const comercial = [
  { title: 'Contactos', url: '/contactos', icon: Contact },
  { title: 'Leads', url: '/oportunidades', icon: Target },
  { title: 'Onboarding', url: '/onboarding', icon: Handshake },
] as const

const operativa = [
  { title: 'Expedientes', url: '/expedientes', icon: Briefcase },
  { title: 'Actuaciones', url: '/actuaciones', icon: Activity },
  { title: 'Ejecuciones', url: '/ejecuciones', icon: Scale },
  { title: 'Tareas', url: '/tareas', icon: CheckSquare },
] as const

const gestion = [
  { title: 'Documentos', url: '/documentos', icon: FileText },
  { title: 'Comunicaciones', url: '/comunicaciones', icon: MessageSquareText },
  { title: 'Facturación y cobros', url: '/facturacion', icon: Receipt },
] as const

const sistema = [{ title: 'Configuración', url: '/configuracion', icon: Settings }] as const

export function AppSidebar({
  open,
  collapsed,
  isMobile,
  onClose,
  onNavigate,
  closeButtonRef,
}: {
  open: boolean
  collapsed: boolean
  isMobile: boolean
  onClose: () => void
  onNavigate: () => void
  closeButtonRef: RefObject<HTMLButtonElement | null>
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const active = (url: string) =>
    url === '/' ? pathname === '/' : pathname === url || pathname.startsWith(`${url}/`)
  const toggleLabel = isMobile
    ? 'Ocultar navegación'
    : collapsed
      ? 'Expandir navegación'
      : 'Contraer navegación'

  const groups = [
    { label: 'Visión general', items: general },
    { label: 'Comercial', items: comercial },
    { label: 'Operativa', items: operativa },
    { label: 'Gestión', items: gestion },
    { label: 'Sistema', items: sistema },
  ] as const

  return (
    <aside
      id="navegacion-principal"
      aria-hidden={!open}
      aria-label="Navegación principal"
      inert={!open || undefined}
      data-collapsed={collapsed}
      className={cn(
        'app-sidebar bg-sidebar text-sidebar-foreground border-sidebar-border/70 flex h-full shrink-0 overflow-hidden border-r shadow-[8px_0_28px_-20px_rgba(0,0,0,0.45)] transition-[width,border-color] duration-200 ease-linear motion-reduce:transition-none',
        !open ? 'w-0 border-r-0' : collapsed ? 'w-[4.5rem]' : 'w-(--sidebar-width)',
      )}
    >
      <div className="flex h-full min-w-0 flex-1 flex-col">
        <SidebarHeader
          className={cn(
            'border-sidebar-foreground/10 shrink-0 justify-center border-b px-3',
            collapsed ? 'py-3' : 'h-14 py-0',
          )}
        >
          <div className={cn('flex items-center gap-0.5', collapsed && 'flex-col gap-1')}>
            <Link
              to="/"
              aria-label="LEX.EUS · Inicio"
              className={cn(
                'focus-visible:ring-sidebar-ring flex min-w-0 items-center gap-3 rounded-xl outline-none focus-visible:ring-2',
                collapsed ? 'justify-center' : 'flex-1 px-1 py-1',
              )}
              onClick={onNavigate}
            >
              <img
                src="/logo-lex.svg"
                alt=""
                className="size-8 shrink-0 object-contain brightness-0 invert"
              />
              {!collapsed ? (
                <span className="text-sidebar-foreground min-w-0 truncate font-serif text-lg leading-tight font-semibold tracking-wide">
                  LEX.EUS
                </span>
              ) : null}
            </Link>
            <Button
              ref={closeButtonRef}
              aria-label={toggleLabel}
              aria-expanded={isMobile ? open : !collapsed}
              aria-controls="navegacion-principal"
              title={toggleLabel}
              variant="ghost"
              size="icon"
              className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-expanded:text-sidebar-foreground/70 aria-expanded:hover:bg-sidebar-accent aria-expanded:hover:text-sidebar-accent-foreground size-9 shrink-0 rounded-lg aria-expanded:bg-transparent"
              onClick={onClose}
            >
              <PanelLeft className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </SidebarHeader>

        <SidebarContent className="[scrollbar-width:none] gap-0 py-2 [&::-webkit-scrollbar]:hidden">
          <nav aria-label="Secciones">
            {groups.map((g, index) => (
              <SidebarGroup
                key={g.label}
                className={cn('px-3 py-0.5', index > 0 && 'mt-3', collapsed && 'py-1.5')}
              >
                <SidebarGroupLabel
                  className={cn(
                    'text-sidebar-foreground/50 h-6 px-3 text-[10px] font-semibold tracking-[0.12em] uppercase',
                    collapsed && 'sr-only',
                  )}
                >
                  {g.label}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu className="gap-0.5">
                    {g.items.map((item) => (
                      <SidebarMenuItem key={item.url}>
                        <SidebarMenuButton
                          asChild
                          isActive={active(item.url)}
                          className={cn(
                            'text-sidebar-foreground/75 hover:text-sidebar-foreground h-8 rounded-lg text-[13px] transition-colors hover:bg-white/6 motion-reduce:transition-none',
                            'data-[active=true]:bg-white/12 data-[active=true]:font-medium data-[active=true]:text-white',
                            '[&>svg]:text-sidebar-foreground/60 data-[active=true]:[&>svg]:text-sky-300',
                            collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                          )}
                        >
                          <Link
                            to={item.url}
                            onClick={onNavigate}
                            aria-current={active(item.url) ? 'page' : undefined}
                            title={collapsed ? item.title : undefined}
                          >
                            <item.icon />
                            <span className={collapsed ? 'sr-only' : undefined}>{item.title}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
          </nav>
        </SidebarContent>
        <SidebarFooter className="border-sidebar-foreground/10 shrink-0 gap-1.5 border-t bg-black/10 px-3 py-2">
          <div className={cn('flex items-center gap-0.5 px-1', collapsed && 'flex-col')}>
            <Link
              to="/calendario"
              aria-label="Abrir calendario"
              title="Abrir calendario"
              onClick={onNavigate}
              className="text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring inline-flex size-8 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-2"
            >
              <CalendarDays className="size-4" aria-hidden="true" />
            </Link>
            <TaskNotificationsBell onNavigate={onNavigate} />
          </div>
          <AccountMenu compact={collapsed} />
        </SidebarFooter>
      </div>
    </aside>
  )
}
