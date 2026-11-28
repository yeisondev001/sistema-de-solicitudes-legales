import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import App from './App.tsx'
import './index.css'

// avisos de errores (Sentry, ver lib/avisos.ts): solo en la página de verdad, no en las pruebas en la computadora
if (location.hostname === 'papinianord.com') {
  import('@/lib/avisos').then((m) => m.iniciarAvisos()).catch(() => {})
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <TooltipProvider delayDuration={300}>
        <App />
        <Toaster position="bottom-center" richColors={false} />
      </TooltipProvider>
    </BrowserRouter>
  </StrictMode>,
)
