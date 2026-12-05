/**
 * De dónde llegó la visita (Instagram, Google, WhatsApp…), para saber qué canal trae abogados que crean su cuenta.
 * Se anota una vez por pestaña, al llegar: la etiqueta del enlace (?utm_source=instagram&utm_campaign=regalia) o, si
 * no trae, la página de donde vino. Va en sessionStorage (se borra al cerrar la pestaña, sin cookies) y el botón
 * «Continuar con Google» lo lleva al servidor, que lo guarda en la cuenta solo cuando la crea. Nada personal: solo el
 * nombre del canal.
 */
const CLAVE = 'papiniano_canal'
// si llegó por un anuncio: el enlace del anuncio trae utm_medium=anuncio (lo pone el dueño en el Administrador de
// anuncios de Meta). Solo se anota el sí. El fbclid no sirve para esto (Instagram y Facebook lo ponen en todos los
// enlaces, no solo en los anuncios) y nunca se lee ni se guarda
const ANUNCIO = 'papiniano_anuncio'
const MEDIOS_DE_ANUNCIO = ['anuncio', 'anuncios', 'ads', 'paid', 'paid_social', 'paidsocial', 'cpc']

// la página de donde vino → el nombre del canal
const SITIOS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'facebook'],
  [/(^|\.)whatsapp\.com$|(^|\.)wa\.me$/, 'whatsapp'],
  [/(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/, 'linkedin'],
  [/(^|\.)t\.co$|(^|\.)x\.com$|(^|\.)twitter\.com$/, 'x'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'youtube'],
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$/, 'chatgpt'],
  [/(^|\.)perplexity\.ai$/, 'perplexity'],
  [/(^|\.)gemini\.google\.com$/, 'gemini'],
  [/(^|\.)claude\.ai$/, 'claude'],
  [/(^|\.)google\.[a-z.]+$/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
]

const limpio = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

export function anotarCanal() {
  try {
    const p = new URLSearchParams(location.search)
    // «anuncio=1»: lo pasa el navegador de Instagram o Facebook al abrir la página en el navegador de verdad
    if (MEDIOS_DE_ANUNCIO.includes(limpio(p.get('utm_medium') || '')) || p.get('anuncio') === '1')
      sessionStorage.setItem(ANUNCIO, '1')
    if (sessionStorage.getItem(CLAVE)) return
    // viene del navegador de Instagram o Facebook (lib/navegador.ts), que lo pasa ya anotado: «ig · tier-list»
    const pasado = (p.get('canal') || '').toLowerCase().replace(/[^a-z0-9_· -]/g, '').slice(0, 60).trim()
    if (pasado) return sessionStorage.setItem(CLAVE, pasado)
    let fuente = limpio(p.get('utm_source') || '')
    const campana = limpio(p.get('utm_campaign') || '')
    if (!fuente && document.referrer) {
      const host = new URL(document.referrer).hostname
      if (host && host !== location.hostname) fuente = SITIOS.find(([r]) => r.test(host))?.[1] ?? limpio(host)
    }
    sessionStorage.setItem(CLAVE, [fuente || 'directo', campana].filter(Boolean).join(' · '))
  } catch {
    // sin almacenamiento o con una dirección rara: no se anota nada
  }
}

export function canal(): string {
  try {
    return sessionStorage.getItem(CLAVE) ?? ''
  } catch {
    return ''
  }
}

export function deAnuncio(): boolean {
  try {
    return sessionStorage.getItem(ANUNCIO) === '1'
  } catch {
    return false
  }
}

/** Entrar con Google, llevando de dónde llegó la visita y si fue por un anuncio (se guarda solo si la cuenta es nueva). */
export function urlGoogle(): string {
  const c = canal()
  const partes = [c && `canal=${encodeURIComponent(c)}`, deAnuncio() && 'anuncio=1'].filter(Boolean)
  return partes.length ? `/api/google?${partes.join('&')}` : '/api/google'
}
