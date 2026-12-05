import { Suspense, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  FilePen,
  FileStack,
  Building2, CalendarDays, ChevronsUpDown, FolderClosed, House, LibraryBig, LogOut, Menu, Palette, PenLine, CreditCard, TriangleAlert, Users,
} from 'lucide-react'
import { Apariencia } from '@/components/apariencia'
import { Cargando } from '@/components/cargando'
import { Logo } from '@/components/logo'
import { NOMBRE_ASISTENTE, Papiniano } from '@/components/papiniano'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Progress } from '@/components/ui/progress'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { aplicarConsentimientoAds } from '@/lib/pixel'
import { useSesion } from '@/lib/sesion'
import { iniciales, NOMBRE_APP } from '@/lib/tema'
import type { Perfil } from '@/lib/tipos'
import { cn } from '@/lib/utils'

interface Sala {
  ruta: string
  nombre: string
  icono: React.ComponentType<{ className?: string }>
  pronto?: boolean
}

/** Las salas del despacho. «Escritos de Gregorio» (las plantillas de Redacción) solo sale en las cuentas con plantillas. */
function useSalas(): Sala[] {
  const { perfil } = useSesion()
  return [
    { ruta: '/', nombre: 'Escritorio', icono: House },
    { ruta: '/papiniano', nombre: NOMBRE_ASISTENTE, icono: Papiniano },
    { ruta: '/modelos', nombre: 'Modelos', icono: FileStack },
    { ruta: '/redactar', nombre: 'Redacción', icono: FilePen },
    { ruta: '/expedientes', nombre: 'Expedientes', icono: FolderClosed },
    { ruta: '/agenda', nombre: 'Agenda', icono: CalendarDays },
    { ruta: '/biblioteca', nombre: 'Biblioteca', icono: LibraryBig },
    ...(perfil.plantillas ? [{ ruta: '/redaccion', nombre: 'Escritos de Gregorio', icono: PenLine }] : []),
  ]
}

function MenuSalas({ alElegir }: { alElegir?: () => void }) {
  const salas = useSalas()
  return (
    <nav aria-label="Salas del despacho" className="flex flex-col gap-1">
      {salas.map(({ ruta, nombre, icono: Icono, pronto }) => (
        <NavLink
          key={ruta}
          to={ruta}
          end={ruta === '/'}
          onClick={alElegir}
          className={({ isActive }) =>
            cn(
              'flex h-11 items-center gap-3 rounded-lg px-3 text-[0.98rem] transition-colors',
              isActive
                ? 'bg-sidebar-primary font-bold text-sidebar-primary-foreground'
                : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
            )
          }
        >
          <Icono className="size-[1.15rem] shrink-0" />
          <span className="flex-1">{nombre}</span>
          {pronto && <span className="text-[0.78rem] italic opacity-80">Pronto</span>}
        </NavLink>
      ))}
    </nav>
  )
}

/**
 * En la prueba gratis: los días que quedan y cuánto lleva de las consultas de hoy. En el plan Aspirante, solo lo de hoy.
 * Se muestra en porcentaje y no el número de consultas, para que se sienta como uso justo y no como un contador;
 * desde el 80 % avisa que le quedan pocas, para que el máximo no le llegue de sorpresa.
 */
function CajaPrueba() {
  const { perfil } = useSesion()
  const limite = perfil.prueba ?? perfil.basico
  if (!limite) return null
  const { preguntas_hoy, tope } = limite
  const usado = tope ? Math.min(100, Math.round((preguntas_hoy / tope) * 100)) : 0
  const aviso = usado >= 100 ? 'Ya usó las de hoy. Mañana sigue.' : usado >= 80 ? 'Le quedan pocas por hoy.' : null
  return (
    <div className="space-y-2 border-t border-sidebar-border px-2.5 pt-4">
      <p className="text-[0.8rem] font-bold tracking-wide text-nav-sub">{perfil.prueba ? 'PRUEBA GRATIS' : 'PLAN ASPIRANTE'}</p>
      {perfil.prueba && (
        <p className="font-heading text-xl text-sobre-panel">
          Quedan {perfil.prueba.dias} día{perfil.prueba.dias === 1 ? '' : 's'}
        </p>
      )}
      <p className="flex items-baseline justify-between gap-2 text-[0.9rem] text-nav-sub">
        <span>Consultas de hoy</span>
        <span className="font-bold text-sobre-panel tabular-nums">{usado}%</span>
      </p>
      <Progress
        value={usado}
        className={cn('h-1.5 bg-sidebar-accent', aviso ? '[&>*]:bg-[#E2C29B]' : '[&>*]:bg-nav-linea')}
        aria-label={`Consultas de hoy: ${usado} por ciento usado`}
      />
      {aviso && <p className="text-[0.88rem] font-bold text-[#E2C29B]">{aviso}</p>}
    </div>
  )
}

function Cuenta({ abrirApariencia }: { abrirApariencia: () => void }) {
  const { perfil, salir, cambiarPerfil } = useSesion()
  const navegar = useNavigate()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sobre-panel text-[0.9rem] font-bold text-panel">
          {iniciales(perfil.nombre)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold text-sobre-panel">{perfil.nombre}</span>
          <span className="block truncate text-[0.85rem] text-nav-sub">{perfil.oficina?.nombre ?? 'Mi cuenta · Apariencia'}</span>
        </span>
        <ChevronsUpDown className="size-4 text-nav-sub" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        <DropdownMenuLabel className="font-normal text-muted-foreground">
          {perfil.email || perfil.usuario}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {perfil.oficina && (
          <DropdownMenuItem onSelect={() => navegar('/oficina')} className="h-10 text-[0.95rem]">
            <Building2 /> Mi oficina
          </DropdownMenuItem>
        )}
        {(!perfil.oficina || perfil.oficina.es_dueno) && !perfil.es_admin && (
          <DropdownMenuItem onSelect={() => navegar('/plan')} className="h-10 text-[0.95rem]">
            <CreditCard /> Mi plan
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={abrirApariencia} className="h-10 text-[0.95rem]">
          <Palette /> Apariencia
        </DropdownMenuItem>
        {/* Ley 172-13: las promociones solo con su permiso, y las puede quitar cuando quiera */}
        <DropdownMenuCheckboxItem
          checked={perfil.promociones}
          onSelect={(ev) => ev.preventDefault()}
          onCheckedChange={(acepta) => {
            api
              .post<Perfil>('/api/promociones', { acepta })
              .then((p) => {
                cambiarPerfil(p)
                toast.success(acepta ? 'Le enviaremos novedades y promociones.' : 'Ya no le enviaremos promociones.')
              })
              .catch(() => toast.error('No se pudo guardar. Intente en un momento.'))
          }}
          className="h-10 text-[0.95rem]"
        >
          Recibir promociones
        </DropdownMenuCheckboxItem>
        {/* Ley 172-13: las cookies de publicidad (Meta) solo con su permiso, y las puede quitar cuando quiera. Cada abogado
            decide por su cuenta; el administrador no la ve, porque su cuenta nunca se mide (App.tsx) */}
        {!perfil.es_admin && (
          <DropdownMenuCheckboxItem
            checked={perfil.consentimiento_ads === true}
            onSelect={(ev) => ev.preventDefault()}
            onCheckedChange={(acepta) => {
              api
                .post<Perfil>('/api/consentimiento-ads', { acepta })
                .then((p) => {
                  cambiarPerfil(p)
                  aplicarConsentimientoAds(acepta)
                  toast.success(acepta ? 'Medimos los anuncios con Meta.' : 'Ya no se manda nada a Meta.')
                })
                .catch(() => toast.error('No se pudo guardar. Intente en un momento.'))
            }}
            className="h-10 text-[0.95rem]"
          >
            Cookies de publicidad
          </DropdownMenuCheckboxItem>
        )}
        {perfil.es_admin && (
          <DropdownMenuItem onSelect={() => navegar('/usuarios')} className="h-10 text-[0.95rem]">
            <Users /> Administrar usuarios
          </DropdownMenuItem>
        )}
        {perfil.es_admin && (
          <DropdownMenuItem onSelect={() => navegar('/errores')} className="h-10 text-[0.95rem]">
            <TriangleAlert /> Errores del sistema
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={salir} className="h-10 text-[0.95rem]">
          <LogOut /> Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Lateral({ alElegir, abrirApariencia }: { alElegir?: () => void; abrirApariencia: () => void }) {
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto bg-sidebar p-4">
      <div className="px-1 pt-1">
        <Logo enPanel />
      </div>
      <MenuSalas alElegir={alElegir} />
      <div className="mt-auto space-y-3">
        <CajaPrueba />
        <Cuenta abrirApariencia={abrirApariencia} />
      </div>
    </div>
  )
}

/** La oficina: el menú de salas a la izquierda (en el celular, en un panel) y la sala abierta. */
export function Oficina() {
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [apariencia, setApariencia] = useState(false)
  const { pathname } = useLocation()
  // Papiniano usa todo el alto para la conversación; las demás salas se desplazan
  const conversacion = pathname.startsWith('/papiniano')
  // cada sala abre desde arriba
  const contenido = useRef<HTMLElement>(null)
  useEffect(() => {
    // con llaves: en los navegadores nuevos scrollTo devuelve una promesa, y un efecto no puede devolver nada
    contenido.current?.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="flex h-dvh flex-col bg-background lg:flex-row">
      <aside className="hidden w-64 shrink-0 lg:block">
        <Lateral abrirApariencia={() => setApariencia(true)} />
      </aside>

      <header className="flex items-center justify-between bg-sidebar px-3 py-2 lg:hidden">
        <Logo enPanel />
        <Sheet open={menuAbierto} onOpenChange={setMenuAbierto}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon-grande" className="text-sobre-panel hover:bg-sidebar-accent hover:text-sobre-panel" aria-label="Abrir el menú">
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[18rem] border-none p-0 [&>button]:text-sobre-panel">
            <SheetTitle className="sr-only">Menú</SheetTitle>
            <SheetDescription className="sr-only">Las salas del despacho y su cuenta</SheetDescription>
            <Lateral
              alElegir={() => setMenuAbierto(false)}
              abrirApariencia={() => {
                setMenuAbierto(false)
                setApariencia(true)
              }}
            />
          </SheetContent>
        </Sheet>
      </header>

      <main ref={contenido} className={cn('min-h-0 min-w-0 flex-1', conversacion ? 'flex flex-col' : 'overflow-y-auto')}>
        <Suspense fallback={<div className="p-8"><Cargando /></div>}>
          <Outlet />
        </Suspense>
      </main>

      <Apariencia abierta={apariencia} alCambiar={setApariencia} />
    </div>
  )
}

/** Encabezado de cada sala: ruta, título y una línea de qué se hace allí */
export function TituloSala({ titulo, sub, children }: { titulo: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <p className="text-[0.8rem] text-pista">{NOMBRE_APP} › {titulo}</p>
        <h1 className="font-heading text-3xl font-medium text-ink md:text-[2.1rem]">{titulo}</h1>
        {sub && <p className="text-[0.95rem] text-ink-soft">{sub}</p>}
      </div>
      {children}
    </div>
  )
}
