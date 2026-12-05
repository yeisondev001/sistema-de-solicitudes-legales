import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, Check, CircleCheck, Copy, ExternalLink, Loader2, RefreshCw, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { ENTRADA } from '@/components/agenda'
import { Cargando } from '@/components/cargando'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api, type ErrorApi } from '@/lib/api'
import { useSesion } from '@/lib/sesion'
import { cn } from '@/lib/utils'

// la página de Google Calendar donde se pega el enlace («Agregar calendario» → «Desde URL»)
const GOOGLE = 'https://calendar.google.com/calendar/u/0/r/settings/addbyurl'

/** Su agenda conectada a su Google Calendar, al momento (calendario_google.py). «disponible» false: todavía no se ofrece */
type EstadoGoogle = { disponible: false } | { disponible: true; conectado: boolean; mias: boolean; error: string | null }

/**
 * Ver la agenda en el calendario de su celular o computadora.
 *
 * - **Google Calendar, al momento** (calendario_google.py), cuando ya se ofrece: toca «Conectar con Google Calendar», da
 *   el permiso en Google y Papiniano le crea un calendario aparte, «Papiniano», donde cada cambio llega en segundos.
 * - **Con el enlace secreto** (calendario.py): se suscribe una vez y su calendario lo vuelve a leer solo, cada tanto. El
 *   de Apple (webcal:// abre «Suscribirse» en el iPhone o la Mac), Outlook u otro (copiar el enlace) y, mientras no se
 *   ofrezca la conexión al momento, también Google (se pega el enlace en su página, desde una computadora).
 *
 * Es de una sola vía: se dice, para que cambie las fechas aquí. En una oficina elige si van solo las que lleva él o
 * todas.
 */
export function ConectarCalendario({ alCerrar }: { alCerrar: () => void }) {
  const { perfil } = useSesion()
  const [enlace, setEnlace] = useState<string | null>(null)
  const [google, setGoogle] = useState<EstadoGoogle | null>(null)
  const [mias, setMias] = useState(true)
  const [porCambiar, setPorCambiar] = useState(false)
  const [cambiando, setCambiando] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const casilla = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api
      .post<{ enlace: string }>('/api/calendario', { cambiar: false })
      .then((r) => setEnlace(r.enlace))
      .catch((e: ErrorApi) => {
        toast.error(e.message)
        alCerrar()
      })
    api
      .get<EstadoGoogle>('/api/calendario/google')
      .then((g) => {
        setGoogle(g)
        if (g.disponible && g.conectado) setMias(g.mias)
      })
      .catch(() => setGoogle({ disponible: false }))
  }, [alCerrar])

  const suyo = enlace && (perfil.oficina && mias ? `${enlace}?mias=1` : enlace)
  const conectado = !!google?.disponible && google.conectado

  /** Copia el enlace; si el navegador no deja, lo deja marcado en la casilla para copiarlo a mano */
  async function copiar() {
    if (!suyo) return false
    try {
      await navigator.clipboard.writeText(suyo)
      setCopiado(true)
      return true
    } catch {
      casilla.current?.select()
      toast('Copie el enlace de la casilla: manténgalo apretado y toque «Copiar».')
      return false
    }
  }

  async function cambiar() {
    setCambiando(true)
    try {
      const r = await api.post<{ enlace: string }>('/api/calendario', { cambiar: true })
      setEnlace(r.enlace)
      setCopiado(false)
      setPorCambiar(false)
      toast.success('Listo: el enlace anterior ya no funciona. Conecte su calendario otra vez con este.')
    } catch (e) {
      toast.error((e as ErrorApi).message)
    } finally {
      setCambiando(false)
    }
  }

  function elegir(v: boolean) {
    setMias(v)
    setCopiado(false)
    // conectado a Google: se vuelve a pasar todo con lo que eligió
    if (conectado && google?.disponible && v !== google.mias)
      api
        .post<EstadoGoogle>('/api/calendario/google/pasar', { mias: v })
        .then((g) => {
          setGoogle(g)
          toast.success('Listo. En un minuto lo ve así en su Google Calendar.')
        })
        .catch((e: ErrorApi) => toast.error(e.message))
  }

  return (
    <Dialog open onOpenChange={(a) => !a && alCerrar()}>
      <DialogContent className="flex max-h-[92dvh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl font-medium">Vea su agenda en su calendario</DialogTitle>
          <DialogDescription className="text-[0.95rem] leading-relaxed">
            Sus audiencias, plazos y reuniones aparecen solas en el calendario de su celular o su computadora. Lo que
            agregue o cambie aquí, llega allá.
          </DialogDescription>
        </DialogHeader>

        {!suyo || !google ? (
          <Cargando renglones={4} que="Preparando su calendario" />
        ) : (
          <div className="-mx-1 min-h-0 flex-1 space-y-5 overflow-y-auto px-1 pb-1 text-[0.95rem] leading-relaxed text-ink">
            {perfil.oficina && (
              <fieldset>
                <legend className="mb-1.5 text-[0.9rem] text-ink-soft">Qué fechas van a su calendario</legend>
                <div className="grid grid-cols-2 gap-2">
                  {([[true, 'Las que llevo yo'], [false, 'Todas las de la oficina']] as const).map(([v, texto]) => (
                    <button
                      key={texto}
                      type="button"
                      aria-pressed={mias === v}
                      onClick={() => elegir(v)}
                      className={cn(
                        'min-h-11 rounded-lg border px-3 text-[0.95rem]',
                        mias === v ? 'border-panel bg-panel font-bold text-sobre-panel' : 'border-regla bg-card text-ink hover:bg-muted',
                      )}
                    >
                      {texto}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {google.disponible ? (
              <GoogleAlMomento estado={google} mias={mias} cambio={setGoogle} />
            ) : (
              <Paso titulo="Google Calendar (Gmail y Android)">
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Toque el botón: se copia su enlace y se abre Google Calendar.</li>
                  <li>Pegue el enlace en «URL del calendario» y toque «Agregar calendario».</li>
                </ol>
                <Button
                  size="grande"
                  className="w-full sm:w-auto"
                  onClick={async () => {
                    await copiar()
                    window.open(GOOGLE, '_blank', 'noopener')
                  }}
                >
                  <ExternalLink /> Copiar y abrir Google Calendar
                </Button>
                <p className="text-[0.88rem] text-ink-soft">
                  Hágalo desde una computadora: la app de Google Calendar del celular no tiene esa opción. Después le
                  sale solo en el celular (si no lo ve, en la app: Configuración → Papiniano → Sincronizar).
                </p>
              </Paso>
            )}

            <Paso titulo="iPhone, iPad o Mac">
              <p>Abra esta pantalla en su iPhone o su Mac, toque el botón y después «Suscribirse».</p>
              <Button asChild size="grande" variant="outline" className="w-full border-regla sm:w-auto">
                <a href={suyo.replace(/^https?:/, 'webcal:')}>
                  <Smartphone /> Agregar al calendario de Apple
                </a>
              </Button>
            </Paso>

            <Paso titulo="Outlook u otro calendario">
              <p>Copie el enlace. En Outlook: «Agregar calendario» → «Suscribirse desde la web» y péguelo.</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={casilla}
                  readOnly
                  value={suyo}
                  aria-label="Enlace de su agenda"
                  onFocus={(e) => e.currentTarget.select()}
                  className={cn(ENTRADA, 'font-mono text-[0.85rem] md:text-[0.85rem]')}
                />
                <Button size="grande" variant="outline" className="shrink-0 border-regla" onClick={copiar}>
                  {copiado ? <Check /> : <Copy />} {copiado ? 'Copiado' : 'Copiar el enlace'}
                </Button>
              </div>
            </Paso>

            <div className="space-y-2 rounded-xl bg-muted/60 p-4 text-[0.9rem] text-ink-soft">
              <p>
                <b className="text-ink">Se cambia aquí.</b> Allá se ve, pero para cambiar una fecha hágalo en
                Papiniano. {google.disponible ? 'Con el enlace (iPhone, Outlook)' : 'Con el enlace'}, los cambios pueden
                tardar unas horas en verse allá{google.disponible ? '' : ' (en Google y Outlook, hasta un día)'}.
              </p>
              <p>
                <b className="text-ink">Es solo suyo.</b> Allá se ve el título, la hora, el lugar, el cliente del
                expediente y las notas. Quien tenga el enlace ve su agenda: no lo comparta.
              </p>
              {porCambiar ? (
                <div className="space-y-2 pt-1">
                  <p className="text-ink">
                    El enlace de ahora dejará de funcionar y tendrá que conectar su calendario otra vez. ¿Lo cambia?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="grande" variant="peligro" disabled={cambiando} onClick={cambiar}>
                      {cambiando && <Loader2 className="animate-spin" />} Sí, cambiar el enlace
                    </Button>
                    <Button size="grande" variant="outline" className="border-regla" onClick={() => setPorCambiar(false)}>
                      No
                    </Button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setPorCambiar(true)} className="min-h-11 font-bold text-marca-texto underline-offset-4 hover:underline">
                  ¿Lo compartió por error? Cambiar el enlace
                </button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * La conexión al momento con Google Calendar: conectar (lo manda a Google a dar el permiso y vuelve a la Agenda), y ya
 * conectado, volver a pasar todo o desconectar (se borra el calendario «Papiniano» de su Google).
 */
function GoogleAlMomento({
  estado,
  mias,
  cambio,
}: {
  estado: Extract<EstadoGoogle, { disponible: true }>
  mias: boolean
  cambio: (g: EstadoGoogle) => void
}) {
  const { perfil } = useSesion()
  const [yendo, setYendo] = useState(false)
  const [pasando, setPasando] = useState(false)
  const [porQuitar, setPorQuitar] = useState(false)
  const [quitando, setQuitando] = useState(false)

  function conectar() {
    setYendo(true)
    window.location.assign(`/api/calendario/google/conectar?mias=${perfil.oficina && !mias ? 0 : 1}`)
  }

  async function pasar() {
    setPasando(true)
    try {
      cambio(await api.post<EstadoGoogle>('/api/calendario/google/pasar', {}))
      toast.success('Se está pasando su agenda. En un minuto la ve en su Google Calendar.')
    } catch (e) {
      toast.error((e as ErrorApi).message)
    } finally {
      setPasando(false)
    }
  }

  async function desconectar() {
    setQuitando(true)
    try {
      await api.borrar('/api/calendario/google')
      cambio({ disponible: true, conectado: false, mias: true, error: null })
      setPorQuitar(false)
      toast.success('Listo: se quitó el calendario «Papiniano» de su Google. Sus fechas siguen aquí.')
    } catch (e) {
      toast.error((e as ErrorApi).message)
    } finally {
      setQuitando(false)
    }
  }

  if (!estado.conectado)
    return (
      <Paso titulo="Google Calendar (Gmail y Android)">
        <p>
          Toque el botón, elija su cuenta de Google y dele permiso. Papiniano pone sus fechas en un calendario aparte,
          «Papiniano», dentro de su Google Calendar, con aviso un día antes y una hora antes.
        </p>
        <Button size="grande" className="w-full sm:w-auto" disabled={yendo} onClick={conectar}>
          {yendo ? <Loader2 className="animate-spin" /> : <CalendarCheck />} Conectar con Google Calendar
        </Button>
        {estado.error && (
          <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-[0.9rem] text-destructive">
            {estado.error}
          </p>
        )}
        <p className="text-[0.88rem] text-ink-soft">
          Lo que agregue, cambie o borre aquí llega allá en segundos, también a su celular. Papiniano solo usa ese
          calendario: no ve sus otras citas.
        </p>
      </Paso>
    )

  return (
    <Paso titulo="Google Calendar (Gmail y Android)">
      <p className="flex items-start gap-2 font-bold">
        <CircleCheck className="mt-0.5 size-5 shrink-0 text-marca-texto" aria-hidden />
        Conectado. Sus fechas están en el calendario «Papiniano» de su Google Calendar.
      </p>
      {estado.error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-[0.9rem] text-destructive">
          {estado.error}
        </p>
      )}
      {porQuitar ? (
        <div className="space-y-2">
          <p>Se borra el calendario «Papiniano» de su Google Calendar. Sus fechas siguen aquí. ¿Lo desconecta?</p>
          <div className="flex flex-wrap gap-2">
            <Button size="grande" variant="peligro" disabled={quitando} onClick={desconectar}>
              {quitando && <Loader2 className="animate-spin" />} Sí, desconectar
            </Button>
            <Button size="grande" variant="outline" className="border-regla" onClick={() => setPorQuitar(false)}>
              No
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="grande" variant="outline" className="border-regla" disabled={pasando} onClick={pasar}>
            {pasando ? <Loader2 className="animate-spin" /> : <RefreshCw />} Volver a pasar todo
          </Button>
          <Button size="grande" variant="outline" className="border-regla" onClick={() => setPorQuitar(true)}>
            Desconectar
          </Button>
        </div>
      )}
    </Paso>
  )
}

function Paso({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5 rounded-xl border border-papel-borde p-4">
      <h3 className="font-heading text-[1.15rem] font-medium">{titulo}</h3>
      {children}
    </section>
  )
}
