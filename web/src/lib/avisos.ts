import * as Sentry from '@sentry/react'

/**
 * Avisos de errores en las pantallas (Sentry, cuenta de soportepapiniano@gmail.com): si una pantalla se rompe en el
 * navegador de un abogado, llega un correo con dónde falló. Complementa el panel «Errores del sistema», que solo ve
 * lo que falla en el servidor.
 *
 * Cuidado con los datos (Ley 172-13): nunca sale lo que el abogado escribe o sube. Sin grabación de pantalla, sin
 * medir velocidad, sin la consola (puede tener texto de un caso), sin lo que se teclea y sin la parte «?…» de las
 * direcciones (puede llevar una búsqueda). Solo el error, la pantalla (la dirección sin «?») y el navegador.
 * Se carga aparte (import dinámico desde main.tsx) para no hacer más pesada la primera carga.
 */
const DSN = 'https://08589592936dc750ade335dd314c6a19@o4512509703487488.ingest.us.sentry.io/4512509711220736'

const sinConsulta = (url: unknown) => (typeof url === 'string' ? url.split('?')[0].split('#')[0] : url)

export function iniciarAvisos() {
  Sentry.init({
    dsn: DSN,
    environment: 'produccion',
    // nada de datos personales ni de lo que viaja en los pedidos
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    // sin «BrowserSession»: no hace falta contar sesiones, solo saber de los errores
    integrations: (porDefecto) => porDefecto.filter((i) => i.name !== 'BrowserSession'),
    beforeBreadcrumb(miga) {
      if (miga.category === 'console' || miga.category === 'ui.input') return null
      if (miga.data) {
        for (const clave of ['url', 'from', 'to']) {
          if (clave in miga.data) miga.data[clave] = sinConsulta(miga.data[clave])
        }
      }
      return miga
    },
    beforeSend(evento) {
      if (evento.request) {
        evento.request.url = sinConsulta(evento.request.url) as string | undefined
        delete evento.request.query_string
        delete evento.request.cookies
        delete evento.request.data
      }
      return evento
    },
  })
}

/**
 * Quién tuvo el error: solo el número interno de la cuenta (nunca nombre, usuario ni correo; esos no salen de Papiniano).
 * Ese número se busca en el panel «Usuarios» (sale como «N.º 57») para saber a quién escribirle.
 */
export function anotarUsuario(id: number | null) {
  Sentry.setUser(id ? { id: String(id) } : null)
}
