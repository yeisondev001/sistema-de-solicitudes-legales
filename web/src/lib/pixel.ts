/**
 * Meta Pixel (conjunto de datos «papinianord»): mide qué anuncios de Instagram/Facebook traen cuentas y pagos.
 *
 * Reglas (Ley 172-13):
 * - Solo si la persona lo acepta en el aviso de cookies (el Pixel pone cookies). Sin respuesta o con «No», no se carga.
 * - Solo en papinianord.com: en las pruebas en la computadora no se manda nada.
 * - Sin «configuración automática» de Meta (no lee formularios ni botones): solo los eventos que se mandan aquí.
 * - Nunca se manda nada de casos, consultas, expedientes ni escritos. PageView solo en las páginas públicas.
 * - El pago (Purchase) lo manda el servidor desde el aviso de Polar (pagos.py), no este archivo.
 */
import { decision, guardarDecision } from '@/lib/medicion'

const PIXEL_ID = '1677872747208779'
const COOKIE_NUEVO = 'pixel_nuevo'

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue?: unknown[]
  push?: unknown
  loaded?: boolean
  version?: string
}
type Ventana = Window & { fbq?: Fbq; _fbq?: Fbq }

let cargado = false

// las pantallas de la cuenta: sus direcciones llevan números de conversación o de expediente, no se mandan a Meta
const PRIVADAS = ['/papiniano', '/redactar', '/redaccion', '/expedientes', '/agenda', '/biblioteca', '/modelos', '/oficina', '/usuarios', '/errores']

const esProduccion = () => location.hostname === 'papinianord.com'

/** Carga el Pixel (el arranque que da Meta). Solo en papinianord.com y solo si la persona dijo «Aceptar». */
export function cargarPixel() {
  if (cargado || !esProduccion() || decision() !== 'si') return
  cargado = true
  const w = window as unknown as Ventana
  if (!w.fbq) {
    const n = function (...args: unknown[]) {
      if (n.callMethod) n.callMethod(...args)
      else n.queue!.push(args)
    } as Fbq
    w.fbq = n
    if (!w._fbq) w._fbq = n
    n.push = n
    n.loaded = true
    n.version = '2.0'
    n.queue = []
    const s = document.createElement('script')
    s.async = true
    s.src = 'https://connect.facebook.net/en_US/fbevents.js'
    document.head.appendChild(s)
  }
  w.fbq!('set', 'autoConfig', false, PIXEL_ID)
  w.fbq!('init', PIXEL_ID)
}

/** Dijo «No» (o cambió su respuesta): se deja de mandar y se borran las cookies del Pixel. */
export function detenerPixel() {
  cargado = false
  for (const c of ['_fbp', '_fbc']) {
    for (const dominio of ['', '; domain=.papinianord.com', '; domain=papinianord.com']) {
      document.cookie = `${c}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${dominio}`
    }
  }
}

export function track(evento: string, datos?: Record<string, unknown>, eventID?: string) {
  const w = window as unknown as Ventana
  if (!cargado || !w.fbq) return
  w.fbq('track', evento, datos ?? {}, eventID ? { eventID } : undefined)
}

/** PageView en cada cambio de ruta, solo en las páginas públicas. */
export function vistaPagina(pathname: string) {
  if (PRIVADAS.some((p) => pathname === p || pathname.startsWith(p + '/'))) return
  track('PageView')
}

/**
 * Cuenta recién creada con Google: el servidor deja la cookie «pixel_nuevo» con el número de la cuenta (nada
 * personal). Se manda el registro una sola vez y la cookie se borra, aunque la persona no haya aceptado el Pixel.
 */
export function registroNuevo() {
  const m = document.cookie.match(new RegExp('(?:^|; )' + COOKIE_NUEVO + '=([0-9]+)'))
  if (!m) return
  document.cookie = `${COOKIE_NUEVO}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  track('CompleteRegistration', {}, 'registro_' + m[1])
  track('StartTrial', { value: 0, currency: 'USD', predicted_ltv: 29 }, 'trial_' + m[1])
}

/** La persona cambió su respuesta en su cuenta («Cookies de publicidad»): vale igual que en el aviso de cookies. */
export function aplicarConsentimientoAds(acepta: boolean) {
  guardarDecision(acepta ? 'si' : 'no')
  if (acepta) cargarPixel()
  else detenerPixel()
}

/** Al abrir la app: si ya aceptó antes, carga el Pixel y anota el registro nuevo si lo hay. */
export function iniciarPixel() {
  cargarPixel()
  registroNuevo()
}
