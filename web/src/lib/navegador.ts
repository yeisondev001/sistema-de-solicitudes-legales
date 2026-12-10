import { canal, deAnuncio, urlGoogle } from '@/lib/canal'

/**
 * Los navegadores de adentro de las apps (Instagram, Facebook, TikTok…). Google no deja entrar con su cuenta desde ahí
 * («Error 403: disallowed_useragent»: es su política para todos los navegadores incrustados), y casi todos los que
 * llegan de los anuncios de Meta están en uno. Por eso, ahí «Empiece gratis» no va a Google: abre un aviso
 * (components/aviso-navegador.tsx) que le pide abrir la página en Chrome o Safari, donde sigue sola hasta Google.
 */

/** La app en cuyo navegador está la página (para nombrarla en el aviso), o null si es un navegador de verdad. */
export function appDeAdentro(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): string | null {
  if (/Instagram/i.test(ua)) return 'Instagram'
  if (/\bBarcelona\b/.test(ua)) return 'Threads'
  if (/Messenger|FB_IAB\/Orca|FBAN\/Messenger/i.test(ua)) return 'Messenger'
  if (/FBAN|FBAV|FB_IAB|FB4A|FBIOS/i.test(ua)) return 'Facebook'
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok'
  if (/LinkedInApp/i.test(ua)) return 'LinkedIn'
  if (/Snapchat/i.test(ua)) return 'Snapchat'
  // otros navegadores incrustados: en Android llevan «; wv)»; en el iPhone, Safari y los demás navegadores dicen «Safari/»
  if (/; wv\)/.test(ua) || (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua))) return 'esta app'
  return null
}

export const esAndroid = () => /Android/i.test(navigator.userAgent)

type PlanElegido = { plan: string; ciclo: 'mensual' | 'anual' }

/**
 * Esta misma página, con lo que iba a hacer (entrar con Google y, si eligió uno, el plan) y el canal de la visita:
 * al abrirla en el navegador sigue sola hasta Google (seguirEnElNavegador) y la cuenta queda con su canal.
 */
export function direccionParaSeguir(plan?: PlanElegido): string {
  // si ya lo había elegido antes (en /entrar?plan=…), también se lleva
  if (!plan) {
    try {
      plan = JSON.parse(sessionStorage.getItem('plan_elegido') ?? 'null') ?? undefined
    } catch {
      plan = undefined
    }
  }
  const u = new URL(location.href)
  u.hash = ''
  u.searchParams.set('seguir', 'google')
  if (plan) {
    u.searchParams.set('plan', plan.plan)
    u.searchParams.set('ciclo', plan.ciclo)
  }
  const c = canal()
  if (c && !u.searchParams.has('utm_source')) u.searchParams.set('canal', c)
  if (deAnuncio()) u.searchParams.set('anuncio', '1')
  return u.toString()
}

/** Abrir la dirección en Chrome desde el navegador de una app de Android (si no hay Chrome, se queda aquí). */
export function direccionChrome(url: string): string {
  const u = new URL(url)
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`
}

/**
 * Al llegar al navegador de verdad con ?seguir=google (desde el aviso): va directo a escoger su Gmail, con el plan si
 * eligió uno. Devuelve true si se fue a Google. En el navegador de la app no hace nada (ahí Google no deja entrar).
 */
export function seguirEnElNavegador(): boolean {
  try {
    const q = new URLSearchParams(location.search)
    if (q.get('seguir') !== 'google' || appDeAdentro()) return false
    const plan = q.get('plan')
    if (plan === 'aspirante' || plan === 'abogado' || plan === 'buffet') {
      sessionStorage.setItem('plan_elegido', JSON.stringify({ plan, ciclo: q.get('ciclo') === 'anual' ? 'anual' : 'mensual' }))
    }
    // si vuelve atrás desde Google, que encuentre la página sin el ?seguir (si no, lo mandaría otra vez)
    for (const k of ['seguir', 'plan', 'ciclo', 'canal']) q.delete(k)
    const resto = q.toString()
    history.replaceState(null, '', location.pathname + (resto ? `?${resto}` : ''))
    location.replace(urlGoogle())
    return true
  } catch {
    return false
  }
}

const EVENTO = 'papiniano:abrir-fuera'

/**
 * Entrar con Google (o elegir un plan y entrar): en un navegador de verdad va a Google; en el de una app abre el aviso
 * para seguir en Chrome o Safari. Devuelve true si abrió el aviso (para no seguir el enlace).
 */
export function entrarConGoogle(plan?: PlanElegido): boolean {
  if (appDeAdentro()) {
    window.dispatchEvent(new CustomEvent<PlanElegido | undefined>(EVENTO, { detail: plan }))
    return true
  }
  if (plan) {
    try {
      sessionStorage.setItem('plan_elegido', JSON.stringify(plan))
    } catch {
      // sin almacenamiento: entra igual y elige el plan en «Mi plan»
    }
    window.location.href = urlGoogle()
  }
  return false
}

export function alPedirAbrirFuera(fn: (plan?: PlanElegido) => void) {
  const oir = (e: Event) => fn((e as CustomEvent<PlanElegido | undefined>).detail)
  window.addEventListener(EVENTO, oir)
  return () => window.removeEventListener(EVENTO, oir)
}
