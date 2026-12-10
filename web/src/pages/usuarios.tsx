import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Download, ExternalLink, Loader2, Search, Trash2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Cargando } from '@/components/cargando'
import { TituloSala } from '@/components/oficina'
import { Seccion } from '@/components/seccion'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ErrorApi } from '@/lib/api'
import { useSesion } from '@/lib/sesion'
import type { OficinaAdmin, ResumenUsuarios, Usuario } from '@/lib/tipos'

const PLANES = ['beta', 'prueba', 'basico', 'activo', 'vencido'] as const
// los asientos de una oficina: uno por abogado, el dueño incluido. El Buffet es para 10; más, por acuerdo
// aparte (de 10 a 30, como en cuentas.py)
const ASIENTOS = Array.from({ length: 21 }, (_, i) => i + 10)
const casilla = 'size-[1.15rem] accent-[var(--t-accent)]'
const DIA = 86400

const FILTROS = [
  ['todos', 'Todos'],
  ['prueba', 'En prueba'],
  ['por_vencer', 'Prueba por vencer'],
  ['prueba_vencida', 'Prueba vencida'],
  ['pagando', 'Pagando'],
  ['sin_consultas', 'Sin consultas'],
  ['inactivos', 'Inactivos'],
] as const
type Filtro = (typeof FILTROS)[number][0]

function pasaFiltro(u: Usuario, f: Filtro) {
  switch (f) {
    case 'prueba': return u.estado === 'prueba'
    case 'por_vencer': return u.estado === 'prueba' && (u.dias_prueba ?? 99) <= 2
    case 'prueba_vencida': return u.estado === 'prueba_vencida'
    case 'pagando': return (u.estado === 'aspirante' || u.estado === 'abogado') && u.activo
    case 'sin_consultas': return !u.es_admin && (u.preguntas ?? 0) === 0
    case 'inactivos': return !u.activo
    default: return true
  }
}

const fechaCorta = (s?: number | null) =>
  s ? new Date(s * 1000).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

function hace(s?: number | null) {
  if (!s) return 'nunca'
  const d = Math.floor((Date.now() / 1000 - s) / DIA)
  if (d <= 0) return 'hoy'
  if (d === 1) return 'ayer'
  if (d < 30) return `hace ${d} días`
  return fechaCorta(s)
}

function textoPrueba(u: Usuario) {
  const d = u.dias_prueba
  if (d == null) return ''
  if (d > 0) return `Prueba gratis: ${d === 1 ? 'le queda 1 día' : `le quedan ${d} días`}`
  if (d === 0) return 'La prueba gratis venció hoy'
  return `La prueba gratis venció hace ${-d} ${d === -1 ? 'día' : 'días'}`
}

// los paneles de afuera: se abren en otra pestaña (se entra con la cuenta de siempre; aquí no se guarda ninguna clave)
const PANELES = [
  ['Cloudflare (visitas y análisis)', 'https://dash.cloudflare.com/'],
  ['Render (registros del servidor)', 'https://dashboard.render.com/'],
  ['Sentry (errores de las pantallas)', 'https://sentry.io/'],
  ['Microsoft Clarity (cómo usan la página)', 'https://clarity.microsoft.com/'],
  ['Neon (base de datos)', 'https://console.neon.tech/'],
  ['Polar (pagos)', 'https://polar.sh/dashboard'],
  ['Meta (Pixel y anuncios)', 'https://business.facebook.com/events_manager2/'],
] as const

interface ErrorResumen { id: number; fecha: number; metodo: string; ruta: string; tipo: string; resuelto?: number | null }

/** Errores de las últimas 24 horas (los mismos de «Errores del sistema») y enlaces a los otros paneles. */
function Salud() {
  const [errores, setErrores] = useState<ErrorResumen[] | null>(null)
  useEffect(() => {
    api.get<ErrorResumen[]>('/api/errores').then(setErrores).catch(() => setErrores([]))
  }, [])
  const ahora = Date.now() / 1000
  const recientes = (errores ?? []).filter((e) => ahora - e.fecha < DIA)
  const abiertos = recientes.filter((e) => !e.resuelto)
  return (
    <Seccion titulo="Salud del sistema">
      {errores === null ? (
        <Cargando que="Revisando errores" />
      ) : (
        <p className={`rounded-lg border px-4 py-3 font-medium ${
          abiertos.length ? 'border-red-300 bg-red-50 text-red-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900'
        }`}>
          {recientes.length === 0
            ? 'Sin errores en las últimas 24 horas.'
            : `${recientes.length} ${recientes.length === 1 ? 'error' : 'errores'} en las últimas 24 horas (${abiertos.length} sin resolver).`}
        </p>
      )}
      {recientes.length > 0 && (
        <ul className="mt-3 space-y-1 text-[0.92rem] text-ink-soft">
          {recientes.slice(0, 5).map((e) => (
            <li key={e.id}>
              {new Date(e.fecha * 1000).toLocaleString('es-DO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {' · '}<span className="text-ink">{e.tipo}</span> en {e.metodo} {e.ruta}{e.resuelto ? ' · ya resuelto' : ''}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3">
        <Link to="/errores" className="font-medium text-ink underline">Ver todos los errores con detalle</Link>
      </p>
      <h3 className="mt-5 mb-2 font-semibold text-ink">Tus otros paneles</h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {PANELES.map(([nombre, url]) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-between rounded-lg border border-papel-borde bg-background px-4 py-2.5 text-[0.93rem] text-ink hover:bg-card">
              {nombre} <ExternalLink className="size-4 shrink-0 text-ink-soft" />
            </a>
          </li>
        ))}
      </ul>
    </Seccion>
  )
}

/** Administrar usuarios (solo administradores): plan, correo de Google, activo, plantillas y oficina. */
export default function Usuarios() {
  const { perfil } = useSesion()
  const [lista, setLista] = useState<Usuario[] | null>(null)
  const [oficinas, setOficinas] = useState<OficinaAdmin[]>([])
  const [error, setError] = useState('')
  const [resumen, setResumen] = useState<ResumenUsuarios | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [buscar, setBuscar] = useState('')

  const cargar = useCallback(() => {
    api.get<ResumenUsuarios>('/api/usuarios/resumen').then(setResumen).catch(() => {})
    api.get<Usuario[]>('/api/usuarios').then(setLista).catch((e: ErrorApi) => setError(e.message))
    api.get<OficinaAdmin[]>('/api/oficinas').then(setOficinas).catch(() => {})
  }, [])
  useEffect(cargar, [cargar])

  async function cambiar(
    u: Usuario,
    cambio: Partial<Pick<Usuario, 'plan' | 'email' | 'activo' | 'plantillas' | 'oficina_id' | 'no_contactar'>>,
    aviso?: string,
  ) {
    try {
      await api.patch(`/api/usuarios/${u.id}`, cambio)
      if (aviso) toast.success(aviso)
      cargar()
    } catch (e) {
      toast.error((e as ErrorApi).message)
      cargar()
    }
  }

  const q = buscar.trim().toLowerCase()
  const visibles = (lista ?? [])
    .filter((u) => pasaFiltro(u, filtro))
    .filter((u) => !q || `${u.nombre} ${u.usuario} ${u.email}`.toLowerCase().includes(q))
    .sort((a, b) => b.id - a.id)

  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <TituloSala titulo="Usuarios" sub="Quién entra al despacho, con qué plan y qué ve.">
        {/* los correos que aceptaron promociones, para subirlos a Brevo o Mailchimp (el enlace de baja lo pone ese servicio) */}
        <Button variant="outline" asChild>
          <a href="/api/usuarios/promociones.csv" download>
            <Download /> Correos para promociones
          </a>
        </Button>
      </TituloSala>
      <div className="space-y-5">
        {resumen && (
          <Seccion titulo="Resumen">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                [resumen.total, 'Registrados'],
                [resumen.nuevos_7d, 'Nuevos en 7 días'],
                [resumen.nuevos_hoy, 'Nuevos hoy'],
                [resumen.activos_7d, 'Entraron en 7 días'],
                [resumen.en_prueba, 'En prueba gratis'],
                [resumen.prueba_por_vencer, 'Prueba vence en 2 días o menos'],
                [resumen.prueba_vencida, 'Prueba vencida'],
                [resumen.pagando, 'Pagando'],
              ].map(([n, etiqueta]) => (
                <div key={etiqueta} className="rounded-lg border border-papel-borde bg-background px-4 py-3">
                  <dd className="text-2xl font-semibold text-ink">{n}</dd>
                  <dt className="text-[0.9rem] text-ink-soft">{etiqueta}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[0.92rem] text-ink-soft">
              {resumen.sin_consultas} registrados todavía no han hecho ninguna consulta. {resumen.nuevos_30d} se registraron en los últimos 30 días.
              {Object.keys(resumen.origen).length > 0 &&
                ` Llegaron por: ${Object.entries(resumen.origen).map(([k, n]) => `${k} ${n}`).join(' · ')}.`}
            </p>
          </Seccion>
        )}
        <Salud />
        <Seccion titulo="Cuentas">
          <div className="mb-4 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-soft" />
              <Input
                value={buscar}
                onChange={(e) => setBuscar(e.target.value)}
                placeholder="Buscar por nombre, usuario o correo"
                aria-label="Buscar cuentas"
                className="h-11 bg-background pl-9 text-[0.95rem] md:text-[0.95rem]"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {FILTROS.map(([clave, etiqueta]) => (
                <button
                  key={clave}
                  type="button"
                  onClick={() => setFiltro(clave)}
                  aria-pressed={filtro === clave}
                  className={`h-9 rounded-full border px-3.5 text-[0.9rem] ${
                    filtro === clave
                      ? 'border-transparent bg-[var(--t-panel-ink)] text-[var(--t-on-panel)]'
                      : 'border-papel-borde bg-background text-ink'
                  }`}
                >
                  {etiqueta}
                </button>
              ))}
            </div>
            {lista && <p className="text-[0.9rem] text-ink-soft">Mostrando {visibles.length} de {lista.length}.</p>}
          </div>
          {error ? (
            <p className="text-destructive">{error}</p>
          ) : !lista ? (
            <Cargando que="Cargando las cuentas" />
          ) : (
            <ul>
              {visibles.map((u) => {
                const propia = u.id === perfil.id
                return (
                  <li key={u.id} className="space-y-3 border-b border-papel-borde py-4 first:pt-0 last:border-b-0 last:pb-0">
                    <p className="text-ink">
                      <strong>{u.nombre || u.usuario}</strong>
                      <span className="text-ink-soft">
                        {' '}· {u.usuario} · N.º {u.id}{u.es_admin ? ' · admin' : ''}
                        {u.oficina && ` · en ${u.oficina} (vale el plan de la oficina)`}
                        {u.origen && ` · llegó por ${u.origen}`}
                      </span>
                    </p>
                    <p className="text-[0.92rem] text-ink-soft">
                      Registrado {fechaCorta(u.creado)} · Último acceso: {hace(u.ultimo_acceso)} · {u.preguntas ?? 0}{' '}
                      {u.preguntas === 1 ? 'consulta' : 'consultas'}
                      {textoPrueba(u) && (
                        <>
                          {' · '}
                          <span className={u.estado === 'prueba_vencida' || (u.dias_prueba ?? 9) <= 2 ? 'font-medium text-destructive' : 'text-ink'}>
                            {textoPrueba(u)}
                          </span>
                          {u.prueba_hasta ? ` (hasta el ${fechaCorta(u.prueba_hasta)})` : ''}
                        </>
                      )}
                    </p>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <select
                        value={u.plan}
                        disabled={propia}
                        aria-label={`Plan de ${u.usuario}`}
                        onChange={(e) => cambiar(u, { plan: e.target.value as Usuario['plan'] })}
                        className="h-11 rounded-lg border border-input bg-background px-3 text-[0.95rem] text-ink disabled:opacity-60"
                      >
                        {PLANES.map((p) => (
                          <option key={p} value={p}>{p === 'basico' ? 'aspirante' : p}</option>
                        ))}
                      </select>
                      <Input
                        defaultValue={u.email}
                        key={`${u.id}-${u.email}`}
                        placeholder="correo de Google"
                        aria-label={`Correo de Google de ${u.usuario}`}
                        className="h-11 bg-background sm:flex-1 text-[0.95rem] md:text-[0.95rem]"
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        onBlur={(e) => {
                          const nuevo = e.target.value.trim().toLowerCase()
                          if (nuevo !== u.email)
                            cambiar(u, { email: nuevo }, nuevo ? 'Correo guardado: con él puede entrar con Google a esta misma cuenta.' : 'Correo quitado.')
                        }}
                      />
                      <label className="flex items-center gap-2 text-[0.95rem] text-ink">
                        <input
                          type="checkbox"
                          className={casilla}
                          checked={u.activo}
                          disabled={propia}
                          onChange={(e) => cambiar(u, { activo: e.target.checked })}
                        />
                        Activo
                      </label>
                    </div>
                    {oficinas.length > 0 && (
                      <select
                        value={u.oficina_id ?? ''}
                        aria-label={`Oficina de ${u.usuario}`}
                        onChange={(e) =>
                          cambiar(
                            u,
                            { oficina_id: e.target.value ? Number(e.target.value) : null },
                            e.target.value ? 'Listo: ya está en la oficina.' : 'Listo: ya no está en ninguna oficina.',
                          )
                        }
                        className="h-11 w-full rounded-lg border border-input bg-background px-3 text-[0.95rem] text-ink sm:w-auto"
                      >
                        <option value="">Sin oficina</option>
                        {oficinas.map((o) => (
                          <option key={o.id} value={o.id}>{o.nombre}</option>
                        ))}
                      </select>
                    )}
                    <label className="flex items-center gap-2 text-[0.95rem] text-ink">
                      <input
                        type="checkbox"
                        className={casilla}
                        checked={u.plantillas}
                        onChange={(e) => cambiar(u, { plantillas: e.target.checked }, 'Listo: se aplica cuando esa persona vuelva a entrar.')}
                      />
                      Ve las plantillas de solicitudes
                    </label>
                    <label className="flex items-center gap-2 text-[0.95rem] text-ink">
                      <input
                        type="checkbox"
                        className={casilla}
                        checked={!!u.no_contactar}
                        onChange={(e) =>
                          cambiar(
                            u,
                            { no_contactar: e.target.checked },
                            e.target.checked ? 'Listo: no se le escribirá más.' : 'Listo: se le puede volver a escribir.',
                          )
                        }
                      />
                      No contactar (pidió que no le escriban)
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </Seccion>
        <Oficinas oficinas={oficinas} usuarios={lista ?? []} alCambiar={cargar} />
        <NuevoUsuario alCrear={cargar} />
      </div>
    </div>
  )
}

function NuevoUsuario({ alCrear }: { alCrear: () => void }) {
  const vacio = { usuario: '', nombre: '', clave: '', email: '', es_admin: false, plantillas: false }
  const [f, setF] = useState(vacio)
  const [creando, setCreando] = useState(false)

  async function crear(e: FormEvent) {
    e.preventDefault()
    setCreando(true)
    try {
      await api.post('/api/usuarios', f)
      toast.success(`Usuario «${f.usuario.trim().toLowerCase()}» creado.`)
      setF(vacio)
      alCrear()
    } catch (ex) {
      toast.error((ex as ErrorApi).message)
    } finally {
      setCreando(false)
    }
  }

  const campo = (clave: 'usuario' | 'nombre' | 'clave' | 'email', etiqueta: string, tipo = 'text') => (
    <div className="flex-1 space-y-1.5">
      <Label htmlFor={`nuevo-${clave}`} className="text-[0.9rem] text-ink-soft">{etiqueta}</Label>
      <Input
        id={`nuevo-${clave}`}
        type={tipo}
        autoComplete={tipo === 'password' ? 'new-password' : 'off'}
        value={f[clave]}
        onChange={(e) => setF({ ...f, [clave]: e.target.value })}
        className="h-11 bg-background text-base md:text-base"
      />
    </div>
  )

  return (
    <Seccion titulo="Nuevo usuario">
      <form onSubmit={crear} className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row">
          {campo('usuario', 'Usuario')}
          {campo('nombre', 'Nombre')}
        </div>
        <div className="flex flex-col gap-4 sm:flex-row">
          {campo('clave', 'Contraseña', 'password')}
          {campo('email', 'Correo de Google (opcional)', 'email')}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-[0.95rem] text-ink">
            <input type="checkbox" className={casilla} checked={f.es_admin} onChange={(e) => setF({ ...f, es_admin: e.target.checked })} />
            Administrador
          </label>
          <label className="flex items-center gap-2 text-[0.95rem] text-ink">
            <input type="checkbox" className={casilla} checked={f.plantillas} onChange={(e) => setF({ ...f, plantillas: e.target.checked })} />
            Ve las plantillas de solicitudes
          </label>
        </div>
        <Button type="submit" size="grande" disabled={creando}>
          {creando ? <Loader2 className="animate-spin" /> : <UserPlus />} Crear usuario
        </Button>
      </form>
    </Seccion>
  )
}

/** Las oficinas del plan Buffet: su dueño, cuántos abogados tiene y su plan, que vale para todos ellos */
function Oficinas({ oficinas, usuarios, alCambiar }: { oficinas: OficinaAdmin[]; usuarios: Usuario[]; alCambiar: () => void }) {
  const [nombre, setNombre] = useState('')
  const [dueno, setDueno] = useState('')
  const [asientos, setAsientos] = useState(10)
  const [creando, setCreando] = useState(false)
  const [porBorrar, setPorBorrar] = useState<OficinaAdmin | null>(null)
  const libres = usuarios.filter((u) => !u.oficina_id)

  async function hacer(accion: () => Promise<unknown>, aviso: string) {
    try {
      await accion()
      toast.success(aviso)
    } catch (e) {
      toast.error((e as ErrorApi).message)
    }
    alCambiar()
  }

  async function crear(e: FormEvent) {
    e.preventDefault()
    setCreando(true)
    await hacer(() => api.post('/api/oficinas', { nombre, dueno_id: Number(dueno), asientos }), `Oficina «${nombre.trim()}» creada.`)
    setNombre('')
    setDueno('')
    setAsientos(4)
    setCreando(false)
  }

  return (
    <Seccion titulo="Oficinas (plan Buffet)">
      {oficinas.length ? (
        <ul className="mb-5">
          {oficinas.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 border-b border-papel-borde py-3 first:pt-0 last:border-b-0">
              <Building2 className="size-5 shrink-0 text-marca-texto" />
              <p className="min-w-0 flex-1 text-ink">
                <strong>{o.nombre}</strong>
                <span className="text-ink-soft"> · dueño: {o.dueno} · {o.abogados} abogado{o.abogados === 1 ? '' : 's'}</span>
              </p>
              <select
                value={o.asientos}
                aria-label={`Asientos de ${o.nombre}`}
                title="Asientos que paga (uno por abogado)"
                onChange={(e) => hacer(() => api.patch(`/api/oficinas/${o.id}`, { asientos: Number(e.target.value) }), 'Asientos cambiados.')}
                className="h-11 rounded-lg border border-input bg-background px-3 text-[0.95rem] text-ink"
              >
                {ASIENTOS.map((n) => (
                  <option key={n} value={n}>{n} asientos</option>
                ))}
              </select>
              <select
                value={o.plan}
                aria-label={`Plan de ${o.nombre}`}
                onChange={(e) => hacer(() => api.patch(`/api/oficinas/${o.id}`, { plan: e.target.value }), 'Plan de la oficina cambiado.')}
                className="h-11 rounded-lg border border-input bg-background px-3 text-[0.95rem] text-ink"
              >
                <option value="activo">activo</option>
                <option value="vencido">vencido</option>
              </select>
              <Button
                variant="ghost"
                size="icon-grande"
                className="text-ink-soft"
                aria-label={`Borrar ${o.nombre}`}
                title="Borrar la oficina"
                onClick={() => setPorBorrar(o)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-5 text-ink-soft">Todavía no hay oficinas.</p>
      )}
      <form onSubmit={crear} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="oficina-nombre" className="text-[0.9rem] text-ink-soft">Nombre de la oficina</Label>
          <Input id="oficina-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} className="h-11 bg-background text-base md:text-base" />
        </div>
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="oficina-dueno" className="text-[0.9rem] text-ink-soft">Dueño (una cuenta que ya existe)</Label>
          <select
            id="oficina-dueno"
            value={dueno}
            onChange={(e) => setDueno(e.target.value)}
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-[0.95rem] text-ink"
          >
            <option value="">Elegir…</option>
            {libres.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre || u.usuario}
                {u.email ? ` (${u.email})` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="oficina-asientos" className="text-[0.9rem] text-ink-soft">Asientos</Label>
          <select
            id="oficina-asientos"
            value={asientos}
            onChange={(e) => setAsientos(Number(e.target.value))}
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-[0.95rem] text-ink"
          >
            {ASIENTOS.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <Button type="submit" size="grande" disabled={creando || !nombre.trim() || !dueno}>
          {creando ? <Loader2 className="animate-spin" /> : <Building2 />} Crear oficina
        </Button>
      </form>
      <p className="mt-3 text-[0.9rem] text-ink-soft">
        El dueño agrega a sus abogados desde «Mi oficina» con el correo de cada uno, hasta llenar los asientos (él
        ocupa uno; el Buffet es para 10, y más solo por acuerdo aparte). Mientras la oficina esté activa, cada uno
        usa Papiniano con los topes del plan Abogado; si la pone vencida, ninguno puede entrar.
      </p>

      <AlertDialog open={Boolean(porBorrar)} onOpenChange={(a) => !a && setPorBorrar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading text-xl font-medium">¿Borrar {porBorrar?.nombre}?</AlertDialogTitle>
            <AlertDialogDescription>
              Cada abogado sigue con su cuenta y todo lo suyo, pero con el plan que tenía su cuenta antes de entrar (si
              era una prueba vencida, ya no podrá entrar). Sus modelos dejan de estar compartidos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="grande">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="peligro"
              size="grande"
              onClick={() => porBorrar && hacer(() => api.borrar(`/api/oficinas/${porBorrar.id}`), 'Oficina borrada.')}
            >
              <Trash2 /> Sí, borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Seccion>
  )
}
