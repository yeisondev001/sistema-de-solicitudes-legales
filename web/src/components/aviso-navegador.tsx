import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp, Copy, ExternalLink } from 'lucide-react'
import { alPedirAbrirFuera, appDeAdentro, direccionChrome, direccionParaSeguir, esAndroid } from '@/lib/navegador'

/**
 * El aviso para seguir en Chrome o Safari: sale al tocar «Empiece gratis» (o elegir un plan) dentro del navegador de
 * Instagram, Facebook u otra app, porque ahí Google no deja entrar (lib/navegador.ts). Mientras está abierto, la
 * dirección de la pestaña lleva ?seguir=google: así, «Abrir en el navegador externo» del menú de la app abre la página
 * que sigue sola hasta escoger su Gmail. En Android, además, un botón la abre directo en Chrome.
 * Para abogados poco técnicos: pasos cortos, numerados, y una flecha hacia el menú de la app.
 */
export function AvisoNavegador() {
  const [destino, setDestino] = useState<string | null>(null)
  const [copiado, setCopiado] = useState<'si' | 'no' | null>(null)
  const antes = useRef('')
  const primero = useRef<HTMLHeadingElement>(null)

  // al cerrar, la dirección vuelve a ser la de antes (sin el ?seguir)
  const cerrar = useCallback(() => {
    history.replaceState(history.state, '', antes.current)
    setDestino(null)
  }, [])

  useEffect(
    () =>
      alPedirAbrirFuera((plan) => {
        antes.current = location.pathname + location.search + location.hash
        const url = direccionParaSeguir(plan)
        history.replaceState(history.state, '', url)
        setCopiado(null)
        setDestino(url)
      }),
    [],
  )

  useEffect(() => {
    if (!destino) return
    primero.current?.focus()
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && cerrar()
    document.addEventListener('keydown', tecla)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', tecla)
      document.body.style.overflow = ''
    }
  }, [destino, cerrar])

  if (!destino) return null
  const app = appDeAdentro() ?? 'esta app'
  const android = esAndroid()
  const navegador = android ? 'Chrome' : 'Safari'

  async function copiar() {
    try {
      await navigator.clipboard.writeText(destino!)
      setCopiado('si')
    } catch {
      setCopiado('no')
    }
  }

  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-[rgb(20_14_10/0.6)]" onClick={cerrar} aria-hidden />
      {/* el menú de la app (··· o ⋮) queda arriba a la derecha, fuera de la página: la flecha lo señala */}
      <div aria-hidden className="pointer-events-none absolute top-2 right-3 flex flex-col items-end text-white">
        <ArrowUp className="aviso-flecha size-9" strokeWidth={2.5} />
        <span className="mt-1 rounded-lg bg-white px-3 py-1.5 text-[0.95rem] font-bold text-ink shadow-lg">
          Toque {android ? '⋮' : '···'} aquí arriba
        </span>
      </div>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="aviso-navegador-titulo"
        className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-card px-5 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink shadow-2xl"
      >
        <h2 id="aviso-navegador-titulo" ref={primero} tabIndex={-1} className="font-heading text-[1.45rem] leading-tight font-medium outline-none">
          Un paso más: ábralo en {navegador}
        </h2>
        <p className="mt-2 text-[1.02rem] leading-relaxed text-ink-soft">
          Google no deja entrar con su Gmail desde el navegador de {app}. Ábralo en {navegador} y ahí sigue solo.
        </p>

        {android && (
          <a
            href={direccionChrome(destino)}
            className="mt-5 flex w-full items-center justify-center gap-2.5 rounded-lg bg-boton px-4 py-4 text-[1.05rem] font-bold text-sobre-boton"
          >
            <ExternalLink className="size-5" aria-hidden /> Abrir en Chrome
          </a>
        )}

        <p className="mt-5 text-[0.95rem] font-bold">{android ? '¿No se abrió? Hágalo así:' : 'Así de fácil:'}</p>
        <ol className="mt-2.5 space-y-2.5">
          {[
            `Toque los tres puntitos ${android ? '⋮' : '···'} de arriba a la derecha.`,
            `Elija «Abrir en el navegador externo» (o «Abrir en ${navegador}»).`,
            'Se abre Google para que escoja su Gmail. Listo.',
          ].map((paso, i) => (
            <li key={paso} className="flex items-start gap-3 text-[1.02rem] leading-snug">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-panel text-[0.9rem] font-bold text-sobre-panel">
                {i + 1}
              </span>
              <span className="pt-0.5">{paso}</span>
            </li>
          ))}
        </ol>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={copiar}
            className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-regla bg-background px-4 py-3.5 font-bold"
          >
            <Copy className="size-5" aria-hidden /> Copiar el enlace
          </button>
          <p role="status" className="text-center text-[0.95rem] text-ink-soft empty:hidden">
            {copiado === 'si' && `Copiado. Abra ${navegador}, toque la barra de arriba y péguelo.`}
            {copiado === 'no' && 'No se pudo copiar. Mantenga el dedo sobre el enlace y elija «Copiar»:'}
          </p>
          {copiado === 'no' && <p className="rounded-md bg-background p-3 text-[0.9rem] break-all select-all">{destino}</p>}
          <button type="button" onClick={cerrar} className="w-full py-3 text-[1rem] font-bold text-ink-soft underline underline-offset-2">
            Cerrar
          </button>
        </div>
      </section>
    </div>
  )
}
