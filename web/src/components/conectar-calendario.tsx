import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, Loader2, Smartphone } from 'lucide-react'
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

/**
 * Ver la agenda en el calendario de su celular o computadora (calendario.py). Se suscribe una vez a su enlace secreto
 * y su calendario lo vuelve a leer solo: Google Calendar (se pega el enlace en su página, mejor desde una computadora:
 * la app del celular no tiene esa opción), el de Apple (webcal:// abre «Suscribirse» en el iPhone o la Mac) y Outlook u
 * otro (copiar el enlace). Es de una sola vía y tarda en llegar: se dice, para que no confíe en una fecha vieja.
 * En una oficina elige si van solo las que lleva él o todas.
 */
export function ConectarCalendario({ alCerrar }: { alCerrar: () => void }) {
  const { perfil } = useSesion()
  const [enlace, setEnlace] = useState<string | null>(null)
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
  }, [alCerrar])

  const suyo = enlace && (perfil.oficina && mias ? `${enlace}?mias=1` : enlace)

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

        {!suyo ? (
          <Cargando renglones={4} que="Preparando su enlace" />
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
                      onClick={() => {
                        setMias(v)
                        setCopiado(false)
                      }}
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
                Hágalo desde una computadora: la app de Google Calendar del celular no tiene esa opción. Después le sale
                solo en el celular (si no lo ve, en la app: Configuración → Papiniano → Sincronizar).
              </p>
            </Paso>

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
                <b className="text-ink">Tarda en llegar.</b> Los cambios pueden tardar unas horas en verse allá (en Google
                y Outlook, hasta un día). Para cambiar una fecha, hágalo aquí en Papiniano: allá se ve, pero no se cambia.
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

function Paso({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5 rounded-xl border border-papel-borde p-4">
      <h3 className="font-heading text-[1.15rem] font-medium">{titulo}</h3>
      {children}
    </section>
  )
}
