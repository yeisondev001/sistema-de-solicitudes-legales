import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { AVISO_COOKIES, cargarClarity, decision, detenerClarity, guardarDecision } from '@/lib/medicion'
import { cargarPixel, detenerPixel, vistaPagina } from '@/lib/pixel'

/**
 * El aviso de cookies de las páginas públicas (solo sin sesión, ver lib/medicion.ts). Las dos respuestas pesan lo
 * mismo: aceptar no es más fácil que decir que no. Al salir (la persona entró a su cuenta), Clarity se detiene.
 */
export function AvisoCookies() {
  const [abierto, setAbierto] = useState(() => decision() === null)

  useEffect(() => {
    if (decision() === 'si') cargarClarity()
    const reabrir = () => setAbierto(true)
    window.addEventListener(AVISO_COOKIES, reabrir)
    return () => {
      window.removeEventListener(AVISO_COOKIES, reabrir)
      detenerClarity()
    }
  }, [])

  if (!abierto) return null

  function responder(v: 'si' | 'no') {
    guardarDecision(v)
    if (v === 'si') {
      cargarClarity()
      cargarPixel()
      vistaPagina(location.pathname)
    } else {
      detenerClarity(true)
      detenerPixel()
    }
    setAbierto(false)
  }

  return (
    // corto a propósito: los detalles (Clarity, qué se tapa, que no se usa en la app) están en «Más información»
    <section
      aria-label="Aviso de cookies"
      className="fixed inset-x-3 bottom-3 z-50 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-papel-borde bg-card px-4 py-3 shadow-lg sm:right-auto sm:left-5 sm:max-w-md"
    >
      <p className="min-w-0 flex-1 basis-56 text-[0.92rem] text-ink">
        Usamos cookies para mejorar esta página y medir nuestros anuncios.{' '}
        <Link to="/privacidad" className="text-marca-texto underline underline-offset-2">
          Más información
        </Link>
      </p>
      <div className="flex gap-2">
        <Button variant="outline" className="h-10 border-regla px-4 text-ink" onClick={() => responder('si')}>
          Aceptar
        </Button>
        <Button variant="outline" className="h-10 border-regla px-4 text-ink" onClick={() => responder('no')}>
          No
        </Button>
      </div>
    </section>
  )
}
