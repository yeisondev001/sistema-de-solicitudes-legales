import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { vistaPagina } from '@/lib/pixel'

/** PageView del Meta Pixel en cada cambio de ruta (es una SPA). Va una vez, dentro del Router. */
export default function PixelRutas() {
  const { pathname } = useLocation()
  useEffect(() => {
    vistaPagina(pathname)
  }, [pathname])
  return null
}
