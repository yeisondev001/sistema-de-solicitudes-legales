import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { AVISO_COOKIES, cargarClarity, decision, detenerClarity, guardarDecision } from '@/lib/medicion'
import { cargarPixel, detenerPixel, vistaPagina } from '@/lib/pixel'

/**
 * El aviso de cookies de las páginas públicas (solo sin sesión, ver lib/medicion.ts). Las dos respuestas son un solo
 * clic, del mismo tamaño y sin nada marcado de antemano (Ley 172-13: el permiso tiene que ser libre). Al salir (la persona entró a su cuenta), Clarity se detiene.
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
    // una franja ancha y bien visible, con el beneficio dicho claro. Los detalles (Clarity, Meta, qué se tapa, que no
    // se usa dentro de la cuenta) están en «Más información». Aceptar y No tienen el mismo tamaño y los dos son un solo clic.
    <section
      role="dialog"
      aria-label="Aviso de cookies"
      className="fixed inset-x-0 bottom-0 z-50 border-t-2 border-[var(--t-accent)] bg-card px-4 py-4 shadow-[0_-8px_30px_rgba(0,0,0,0.18)] sm:px-6"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <p className="min-w-0 flex-1 text-[1rem] leading-snug text-ink">
          <strong>Usamos cookies para mejorar Papiniano y medir nuestros anuncios.</strong> Nunca usamos tus casos
          ni documentos.{' '}
          <Link to="/privacidad" className="text-marca-texto underline underline-offset-2">
            Más información
          </Link>
        </p>
        <div className="grid shrink-0 grid-cols-2 gap-3 sm:w-72">
          <Button className="h-12 px-4 text-[1rem] font-semibold" onClick={() => responder('si')}>
            Sí, acepto
          </Button>
          <Button variant="outline" className="h-12 border-regla px-4 text-[1rem] text-ink" onClick={() => responder('no')}>
            No, gracias
          </Button>
        </div>
      </div>
    </section>
  )
}
