import { useEffect, useRef } from 'react'

/**
 * Vuelve a pedir lo que muestra la pantalla: al volver a ella (cambiar de pestaña o de app) y cada minuto mientras
 * está a la vista. Así las fechas que se agregan desde otro equipo o por un reporte de audiencia aparecen solas.
 */
export function useRefresco(refrescar: () => void, cadaMs = 60_000) {
  const ultima = useRef(refrescar)
  useEffect(() => {
    ultima.current = refrescar
  })
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible') ultima.current()
    }
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('focus', alVolver)
    const reloj = window.setInterval(alVolver, cadaMs)
    return () => {
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('focus', alVolver)
      window.clearInterval(reloj)
    }
  }, [cadaMs])
}
