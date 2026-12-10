import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AvisoNavegador } from '@/components/aviso-navegador'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { anotarCanal } from '@/lib/canal'
import { seguirEnElNavegador } from '@/lib/navegador'
import { escucharInstalacion } from '@/lib/instalar'
import { iniciarPixel } from '@/lib/pixel'
import PixelRutas from './PixelRutas.tsx'
import App from './App.tsx'
import './index.css'

// después de una actualización de la página, quien la tenía abierta pide un archivo viejo que ya no existe («Importing a
// module script failed»): se recarga una sola vez para traer la versión nueva (si vuelve a fallar a los 30 s, no insiste)
function recargarPorVersionNueva() {
  try {
    const antes = Number(sessionStorage.getItem('recarga_version') || 0)
    if (Date.now() - antes < 30000) return
    sessionStorage.setItem('recarga_version', String(Date.now()))
  } catch {
    // sin almacenamiento: se recarga igual, una vez por carga de la página
  }
  location.reload()
}
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault()
  recargarPorVersionNueva()
})
window.addEventListener('unhandledrejection', (e) => {
  if (/Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(String(e.reason?.message ?? e.reason)))
    recargarPorVersionNueva()
})

// de dónde llegó la visita (lib/canal.ts): se anota antes de que la app cambie la dirección
anotarCanal()

// llegó a Chrome o Safari desde el aviso del navegador de Instagram (lib/navegador.ts): sigue directo a escoger su Gmail
seguirEnElNavegador()

// avisos de errores (Sentry, ver lib/avisos.ts): solo en la página de verdad, no en las pruebas en la computadora
if (location.hostname === 'papinianord.com') {
  import('@/lib/avisos').then((m) => m.iniciarAvisos()).catch(() => {})
}

// Meta Pixel (lib/pixel.ts): solo si la persona lo aceptó en el aviso de cookies y solo en papinianord.com
iniciarPixel()

// «Poner acceso directo» (lib/instalar.ts): el aviso del navegador llega temprano y se guarda
escucharInstalacion()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <TooltipProvider delayDuration={300}>
        <PixelRutas />
        <App />
        <Toaster position="bottom-center" richColors={false} />
        <AvisoNavegador />
      </TooltipProvider>
    </BrowserRouter>
  </StrictMode>,
)
