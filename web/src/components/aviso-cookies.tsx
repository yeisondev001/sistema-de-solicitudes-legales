import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { AVISO_COOKIES, cargarClarity, decision, detenerClarity, guardarDecision } from '@/lib/medicion'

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
    if (v === 'si') cargarClarity()
    else detenerClarity(true)
    setAbierto(false)
  }

  return (
    <section
      aria-label="Aviso de cookies"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-papel-borde bg-card p-4 shadow-lg sm:inset-x-6 sm:bottom-6 sm:p-5"
    >
      <p className="text-[0.95rem] leading-relaxed text-ink">
        Para mejorar estas páginas usamos Microsoft Clarity, que registra de forma anónima cómo se navegan (clics y
        desplazamiento). Usa cookies y tapa lo que usted escribe. No se usa dentro de la app.{' '}
        <Link to="/privacidad" className="font-bold text-marca-texto underline-offset-2 hover:underline">
          Más información
        </Link>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" className="h-11 flex-1 border-regla px-5 text-ink" onClick={() => responder('si')}>
          Aceptar
        </Button>
        <Button variant="outline" className="h-11 flex-1 border-regla px-5 text-ink" onClick={() => responder('no')}>
          No, gracias
        </Button>
      </div>
    </section>
  )
}
