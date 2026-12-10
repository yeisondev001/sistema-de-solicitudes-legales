import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Mic, Share, SquarePlus, Smartphone, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAccesoDirecto } from '@/lib/instalar'

/**
 * «Poner acceso directo»: deja el icono «Reporte de audiencia» en la pantalla de inicio del celular. Desde otra
 * pantalla lleva a la del reporte (se carga completa, para que el navegador lea el icono correcto); ahí un toque abre
 * el aviso del navegador y el abogado acepta. En iPhone se muestra la guía (Apple no deja hacerlo con un botón).
 */
export function BotonAccesoDirecto({ tipo = 'reporte', className }: { tipo?: 'papiniano' | 'reporte'; className?: string }) {
  const a = useAccesoDirecto()
  const [guia, setGuia] = useState(false)
  if (a.instalada) return null
  const reporte = tipo === 'reporte'
  const nombre = reporte ? 'Reporte de audiencia' : 'Papiniano'

  async function tocar() {
    // cada icono se instala desde su propia pantalla: el navegador lee el icono y el nombre de la página que está abierta
    const aqui = window.location.pathname === '/reporte-audiencia'
    if (reporte !== aqui) {
      window.location.assign(reporte ? '/reporte-audiencia?instalar=1' : '/?instalar=1')
      return
    }
    if (a.conAviso) {
      if (await a.instalar()) toast.success(`Listo: el icono «${nombre}» quedó en su pantalla de inicio.`)
      return
    }
    setGuia(true)
  }

  return (
    <>
      <Button type="button" variant="outline" className={className ?? 'h-11 border-regla'} onClick={tocar}>
        {reporte ? <Mic /> : <Smartphone />} {reporte ? 'Acceso directo: Reporte de audiencia' : 'Acceso directo: Papiniano'}
      </Button>
      <Dialog open={guia} onOpenChange={setGuia}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl font-medium">Acceso directo en su celular</DialogTitle>
            <DialogDescription>
              {a.iphone
                ? 'En el iPhone se hace en dos pasos, desde Safari:'
                : 'Su navegador no me deja ponerlo con un toque. Hágalo desde su menú:'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 rounded-xl bg-papel p-3">
            <img
              src={reporte ? '/apple-touch-icon-reporte.png' : '/apple-touch-icon.png'}
              alt=""
              className="size-14 rounded-xl"
            />
            <p className="text-[0.95rem] text-ink">
              Así se verá su icono, con el nombre <strong>«{reporte ? 'Reporte de audiencia' : 'Papiniano'}»</strong>.{' '}
              {reporte ? 'Al tocarlo abre directo el reporte de audiencia.' : 'Al tocarlo abre el inicio de Papiniano.'}
            </p>
          </div>
          {a.iphone ? (
            <ol className="space-y-3 text-ink">
              <li className="flex items-start gap-3">
                <Share className="mt-0.5 size-5 shrink-0 text-marca-texto" />
                <span>
                  Sin salir de esta pantalla, toque <strong>Compartir</strong>, el cuadrito con la flecha hacia arriba, abajo en
                  Safari.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <SquarePlus className="mt-0.5 size-5 shrink-0 text-marca-texto" />
                <span>Elija <strong>«Añadir a pantalla de inicio»</strong> y toque <strong>Añadir</strong>.</span>
              </li>
            </ol>
          ) : (
            <p className="text-ink">
              Abra el menú del navegador (los tres puntos) y toque <strong>«Instalar aplicación»</strong> o{' '}
              <strong>«Añadir a la pantalla de inicio»</strong>. Si usa Chrome en Android, es lo más fácil.
            </p>
          )}
          <p className="text-[0.9rem] text-ink-soft">
            {reporte
              ? 'El icono abre directo la pantalla del reporte de audiencia.'
              : 'El icono de Papiniano abre el inicio.'}{' '}
            La primera vez tendrá que entrar con su cuenta.
          </p>
          <Button className="h-11" onClick={() => setGuia(false)}>Entendido</Button>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Los dos accesos directos juntos: el de Papiniano (abre el inicio) y el del reporte de audiencia (con su propio icono) */
export function AccesosDirectos() {
  const a = useAccesoDirecto()
  if (a.instalada) return null
  return (
    <section className="rounded-2xl border border-papel-borde bg-card p-5 md:p-6">
      <h2 className="font-heading text-[1.35rem] font-medium text-ink">Acceso directo en su celular</h2>
      <p className="mt-1 mb-4 text-ink-soft">
        Ponga un icono en la pantalla de inicio: uno abre Papiniano y el otro lo lleva directo a contar lo que pasó en una
        audiencia. Usted siempre tiene que aceptar.
      </p>
      <div className="flex flex-wrap gap-2.5">
        <BotonAccesoDirecto tipo="papiniano" />
        <BotonAccesoDirecto tipo="reporte" />
      </div>
    </section>
  )
}

/**
 * Cuadro fijo que sale al llegar con «?instalar=1» (el abogado tocó un botón de «Acceso directo» y la pantalla cambió):
 * le dice qué toca ahora, con el icono y el nombre a la vista, para que vea que el botón sí hizo algo.
 * En Android/Chrome lleva el botón «Instalar»; en iPhone, los dos pasos de Compartir.
 */
export function AvisoInstalar() {
  const { pathname, search } = useLocation()
  const navegar = useNavigate()
  const a = useAccesoDirecto()
  const [cerrado, setCerrado] = useState(false)
  const pedido = new URLSearchParams(search).get('instalar') === '1'
  useEffect(() => setCerrado(false), [pathname, pedido])
  if (!pedido || cerrado || a.instalada) return null
  const reporte = pathname === '/reporte-audiencia'
  const nombre = reporte ? 'Reporte de audiencia' : 'Papiniano'

  function cerrar() {
    setCerrado(true)
    navegar(pathname, { replace: true })   // quita «?instalar=1» para que no vuelva a salir al recargar
  }
  async function instalar() {
    if (await a.instalar()) toast.success(`Listo: el icono «${nombre}» quedó en su pantalla de inicio.`)
    cerrar()
  }

  return (
    <div
      role="dialog"
      aria-label="Poner acceso directo"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-2xl border border-papel-borde bg-card p-4 shadow-xl"
    >
      <button type="button" onClick={cerrar} aria-label="Cerrar" className="absolute top-2 right-2 rounded-md p-1.5 text-ink-soft">
        <X className="size-5" />
      </button>
      <div className="flex items-center gap-3 pr-6">
        <img src={reporte ? '/apple-touch-icon-reporte.png' : '/apple-touch-icon.png'} alt="" className="size-14 rounded-xl" />
        <p className="text-ink">
          Ya está en <strong>{nombre}</strong>. {a.conAviso
            ? 'Toque «Instalar» y el icono queda en su pantalla de inicio.'
            : a.iphone
              ? 'Ahora toque Compartir y luego «Añadir a pantalla de inicio».'
              : 'Abra el menú del navegador (los tres puntos) y toque «Instalar aplicación» o «Añadir a la pantalla de inicio».'}
        </p>
      </div>
      {a.conAviso ? (
        <Button className="mt-3 h-11 w-full" onClick={instalar}>Instalar «{nombre}»</Button>
      ) : a.iphone ? (
        <ol className="mt-3 space-y-2 text-ink">
          <li className="flex items-start gap-3">
            <Share className="mt-0.5 size-5 shrink-0 text-marca-texto" />
            <span>Toque <strong>Compartir</strong> (el cuadrito con la flecha), abajo en Safari.</span>
          </li>
          <li className="flex items-start gap-3">
            <SquarePlus className="mt-0.5 size-5 shrink-0 text-marca-texto" />
            <span>Elija <strong>«Añadir a pantalla de inicio»</strong> y toque <strong>Añadir</strong>.</span>
          </li>
        </ol>
      ) : null}
    </div>
  )
}
