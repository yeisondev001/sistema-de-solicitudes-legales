/**
 * Microsoft Clarity (cuenta de soportepapiniano@gmail.com, proyecto «Papiniano (páginas públicas)»): grabaciones y
 * mapas de calor de lo que hacen los visitantes ANTES de tener cuenta (portada, calculadoras, blog, planes, entrar),
 * para mejorar esas páginas.
 *
 * Reglas (Ley 172-13):
 * - Solo si la persona lo acepta en el aviso de cookies (Clarity pone cookies). Sin respuesta o con «No», no se carga.
 * - Solo sin sesión: a quien tiene cuenta nunca se le graba. Si entra a su cuenta, se detiene en ese momento.
 * - Clarity tapa lo que la persona escribe (modo «Balanced» en su configuración).
 * - Solo en papinianord.com: en las pruebas en la computadora no se manda nada.
 */
const PROYECTO = 'zkr6rcow9t'
const CLAVE = 'papiniano_medicion'
export const AVISO_COOKIES = 'papiniano:aviso-cookies'

type Decision = 'si' | 'no'
type Clarity = ((...args: unknown[]) => void) & { q?: unknown[] }

export function decision(): Decision | null {
  try {
    const v = localStorage.getItem(CLAVE)
    return v === 'si' || v === 'no' ? v : null
  } catch {
    return null
  }
}

export function guardarDecision(v: Decision) {
  try {
    localStorage.setItem(CLAVE, v)
  } catch {
    // sin almacenamiento: vale para esta visita
  }
}

let cargado = false

export function cargarClarity() {
  if (cargado || location.hostname !== 'papinianord.com') return
  cargado = true
  const w = window as unknown as { clarity?: Clarity }
  // el mismo arranque que da Clarity: guarda los pedidos hasta que llega su archivo
  w.clarity =
    w.clarity ||
    function (this: unknown) {
      // eslint-disable-next-line prefer-rest-params
      ;(w.clarity!.q = w.clarity!.q || []).push(arguments)
    }
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.clarity.ms/tag/${PROYECTO}`
  document.head.appendChild(s)
}

/** Deja de grabar (entró a su cuenta o dijo que no). Con «borrar», quita además las cookies de Clarity. */
export function detenerClarity(borrar = false) {
  const w = window as unknown as { clarity?: Clarity }
  if (cargado && typeof w.clarity === 'function') w.clarity('stop')
  if (borrar) {
    for (const c of ['_clck', '_clsk', 'CLID', 'ANONCHK', 'MR', 'MUID', 'SM']) {
      for (const dominio of ['', '; domain=.papinianord.com', '; domain=papinianord.com']) {
        document.cookie = `${c}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${dominio}`
      }
    }
  }
}

/** «Preferencias de cookies» del pie: vuelve a mostrar el aviso para cambiar la respuesta. */
export function abrirAvisoCookies() {
  window.dispatchEvent(new Event(AVISO_COOKIES))
}
