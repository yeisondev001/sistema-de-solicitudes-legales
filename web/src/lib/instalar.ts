import { useEffect, useState } from 'react'

/**
 * «Poner acceso directo»: instalar Papiniano en la pantalla de inicio del celular. El navegador avisa con
 * «beforeinstallprompt» (Chrome, Android, computadora) y el abogado siempre tiene que aceptar; el iPhone no
 * tiene ese aviso y solo se puede hacer a mano desde «Compartir», así que ahí se muestra la guía.
 */
interface AvisoDeInstalar extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let guardado: AvisoDeInstalar | null = null
const oyentes = new Set<() => void>()

/** Se llama una sola vez al arrancar la app: el aviso llega temprano y no hay que perderlo */
export function escucharInstalacion() {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    guardado = e as AvisoDeInstalar
    oyentes.forEach((f) => f())
  })
  window.addEventListener('appinstalled', () => {
    guardado = null
    oyentes.forEach((f) => f())
  })
  // el archivo que permite instalar (no guarda nada del abogado)
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
  }
}

const abierta = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true)

const enIphone = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

export function useAccesoDirecto() {
  const [, repintar] = useState(0)
  useEffect(() => {
    const f = () => repintar((n) => n + 1)
    oyentes.add(f)
    return () => {
      oyentes.delete(f)
    }
  }, [])
  return {
    /** ya la abrió desde el icono: no hace falta ofrecerlo */
    instalada: abierta(),
    /** el navegador puede instalarla con un toque */
    conAviso: guardado !== null,
    iphone: enIphone(),
    /** true si aceptó */
    async instalar(): Promise<boolean> {
      if (!guardado) return false
      const aviso = guardado
      await aviso.prompt()
      const { outcome } = await aviso.userChoice
      if (outcome === 'accepted') guardado = null
      return outcome === 'accepted'
    },
  }
}
