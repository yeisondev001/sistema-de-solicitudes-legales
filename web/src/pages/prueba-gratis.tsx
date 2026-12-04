import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Calculator, Check, FileText, FolderClosed, MessagesSquare, ShieldCheck, Ticket, X, type LucideIcon } from 'lucide-react'
import { Papiniano } from '@/components/papiniano'
import { AvisoTerminos, CabeceraPublica, EmpieceGratis, Antetitulo } from '@/components/publico'
import { claseBotonPlan, InterruptorCiclo, TarjetaPlan } from '@/components/tarjeta-plan'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { VideoPapiniano } from '@/components/video-papiniano'
import { api } from '@/lib/api'
import { urlGoogle } from '@/lib/canal'
import { abrirAvisoCookies, decision } from '@/lib/medicion'
import PREGUNTAS from '@/lib/preguntas.json'
import { NOMBRE_APP } from '@/lib/tema'
import type { Entrada } from '@/lib/tipos'
import { useTitulo } from '@/lib/titulo'
import { planes, PRUEBA_INICIAL } from '@/pages/inicio'

/**
 * /prueba-gratis: la página a donde llegan los anuncios y los mensajes de Instagram. Tiene un solo trabajo: que el
 * abogado empiece su prueba gratis o elija su plan. Por eso no lleva el menú ni el pie con enlaces de la portada: todo
 * lleva a «Empiece gratis» (directo a escoger su Gmail) o a pagar un plan. Lo que se dice aquí es solo lo que la app
 * hace de verdad (ver la portada, pages/inicio.tsx); la garantía es la de /reembolso (el primer pago, dentro de 7 días).
 */

const LO_QUE_TRAE = [
  'Sentencias de la Suprema Corte, con la página del Boletín Judicial',
  'Leyes dominicanas, con el nuevo Código Penal',
  'Escritos en Word, listos para revisar',
  'Prestaciones y regalía con las fórmulas del Código de Trabajo',
]

const PASOS: [string, string][] = [
  ['Entre con su Gmail', 'Un toque y ya está dentro. Sin formularios y sin tarjeta.'],
  ['Pregúntele por el caso que tiene hoy', 'En sus palabras: un plazo, un artículo, una sentencia que recuerda a medias.'],
  ['Verifique y redacte', 'Toque la cita y se abre la página del PDF oficial. Pídale el escrito y descárguelo en Word.'],
]

const RESUELVE: { icono: LucideIcon; titulo: string; texto: string; nota?: string }[] = [
  {
    icono: MessagesSquare,
    titulo: 'Pregunte',
    texto: 'Le contesta con la jurisprudencia de la Suprema Corte y la ley que aplica, y le dice de dónde sacó cada cosa.',
  },
  {
    icono: FileText,
    titulo: 'Redacte',
    texto: 'Le redacta el escrito al lado de la conversación, con esas mismas citas, y se lo descarga en Word.',
  },
  {
    icono: Calculator,
    titulo: 'Calcule',
    texto: 'Prestaciones laborales y regalía pascual con las fórmulas fijas del Código de Trabajo, no con la IA.',
  },
  {
    icono: FolderClosed,
    titulo: 'Organice',
    texto: 'Una carpeta por caso, con sus documentos, y la agenda de audiencias y plazos.',
    nota: 'En los planes Abogado y Buffet, y en la prueba gratis.',
  },
]

/** Frente a un chat de IA general: solo diferencias ciertas y que el abogado puede comprobar (las mismas de la portada) */
const DIFERENCIAS: [string, string, string][] = [
  ['Sentencias que no existen', 'Puede inventar números de sentencia y fechas que parecen reales.', 'Cita lo que encontró en las fuentes, y usted lo verifica en un toque.'],
  ['De dónde sale cada cosa', 'No le abre la página de la fuente oficial.', 'Cada cita abre la página del PDF oficial, ahí mismo.'],
  ['La ley que aplica', 'Puede mezclar leyes de otros países.', 'Solo derecho dominicano, con el nuevo Código Penal.'],
]

// las preguntas de la portada que más pesan antes de empezar (el texto se escribe en lib/preguntas.json)
const PREGUNTAS_AQUI = [
  '¿Qué pasa cuando termina la prueba gratis?',
  '¿Cómo se paga y cómo cancelo?',
  '¿De dónde salen las sentencias y las leyes?',
  '¿Se puede equivocar?',
  '¿Papiniano reemplaza al abogado?',
  '¿Funciona en el celular?',
]

type Prueba = typeof PRUEBA_INICIAL

const ANIO = new Date().getFullYear()

/** «Elegir plan»: se recuerda el plan y va directo a escoger su Gmail; al volver, la app lo lleva a pagarlo (App.tsx) */
function elegirPlan(plan: string, anual: boolean) {
  try {
    sessionStorage.setItem('plan_elegido', JSON.stringify({ plan, ciclo: anual ? 'anual' : 'mensual' }))
  } catch {
    // sin almacenamiento: entra igual y elige el plan en «Mi plan»
  }
  window.location.href = urlGoogle()
}

export default function PruebaGratis() {
  useTitulo('Pruébelo 5 días gratis · Papiniano, asistente jurídico para abogados dominicanos')
  const [prueba, setPrueba] = useState(PRUEBA_INICIAL)
  const [anual, setAnual] = useState(false)
  useEffect(() => {
    api
      .get<Entrada>('/api/entrada')
      .then((d) => setPrueba({ dias: d.dias_prueba, preguntas: d.preguntas_prueba }))
      .catch(() => {})
  }, [])

  const botonPrincipal = useRef<HTMLDivElement>(null)
  const cierre = useRef<HTMLElement>(null)
  const barra = useBarraFija(botonPrincipal, cierre)

  return (
    <div className="min-h-dvh bg-background text-ink">
      <CabeceraPublica conMenu={false} />

      <main>
        {/* arriba: qué es, para quién, el botón y, al lado (abajo en el celular), Papiniano por dentro */}
        <section className="mx-auto grid max-w-[1240px] items-center gap-10 px-5 pt-6 pb-14 md:px-6 md:pt-16 md:pb-20 lg:grid-cols-[0.9fr_1.1fr] lg:gap-10">
          <div className="space-y-5 md:space-y-6">
            <h1 className="space-y-3 md:space-y-4">
              <span className="block text-[0.8rem] font-bold tracking-[0.14em] text-roble md:text-sm">PARA ABOGADOS DE REPÚBLICA DOMINICANA</span>
              <span className="block font-heading text-[2.05rem] leading-[1.08] font-medium tracking-tight md:text-[3.4rem]">
                La ley y la sentencia de su caso, en lo que se toma un café.
              </span>
            </h1>
            <p className="max-w-[34rem] leading-relaxed text-ink-soft md:text-lg">
              Pregúntele a Papiniano como a un colega: le responde con la jurisprudencia y la ley dominicana, le abre la
              página exacta de cada cita y le redacta el escrito.
            </p>
            {/* el botón va antes de la lista: en el celular tiene que verse sin bajar */}
            <div ref={botonPrincipal} className="space-y-2.5">
              <BotonGoogle grande />
              <p className="text-[0.95rem] font-bold text-ink">
                {prueba.dias} días gratis · Sin tarjeta · Al terminar no se le cobra nada
              </p>
              <p className="text-[0.85rem] text-ink-soft"><AvisoTerminos /></p>
            </div>
            <ul className="space-y-2 border-t border-papel-borde pt-5">
              {LO_QUE_TRAE.map((x) => (
                <li key={x} className="flex gap-2.5 text-[1.02rem]">
                  <Check className="mt-1 size-5 shrink-0 text-marca-texto" aria-hidden />
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <div className="min-[1500px]:-mr-24">
            <VideoPapiniano />
          </div>
        </section>

        {/* los 5 días, paso a paso: que sepa qué va a pasar después de tocar el botón */}
        <section className="border-y border-papel-borde bg-card">
          <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-18">
            <Encabezado antetitulo="ASÍ EMPIEZA" titulo={`Sus ${prueba.dias} días gratis, en tres pasos.`} />
            <ol className="grid gap-5 md:grid-cols-3">
              {PASOS.map(([titulo, texto], i) => (
                <li key={titulo} className="flex gap-4 rounded-xl border border-papel-borde bg-background p-6">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-boton font-bold text-sobre-boton">{i + 1}</span>
                  <span className="space-y-1">
                    <span className="block font-heading text-[1.25rem] font-semibold">{titulo}</span>
                    <span className="block leading-relaxed text-ink-soft">{texto}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <BotonGoogle />
              <span className="text-[0.95rem] text-ink-soft">Con todo incluido durante la prueba.</span>
            </div>
          </div>
        </section>

        {/* lo que le resuelve */}
        <section className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-18">
          <Encabezado antetitulo="LO QUE LE RESUELVE" titulo="Una oficina digital que trabaja con usted." />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {RESUELVE.map(({ icono: Icono, titulo, texto, nota }) => (
              <div key={titulo} className="flex flex-col gap-3 rounded-xl border border-papel-borde bg-card p-6">
                <span className="flex size-11 items-center justify-center rounded-[9px] bg-panel text-[#F1E8DA]">
                  <Icono className="size-[22px]" aria-hidden />
                </span>
                <h3 className="font-heading text-[1.4rem] font-semibold">{titulo}</h3>
                <p className="leading-relaxed text-ink-soft">{texto}</p>
                {nota && <p className="mt-auto border-t border-papel-borde pt-3 text-[0.9rem] text-ink-soft">{nota}</p>}
              </div>
            ))}
          </div>
        </section>

        {/* frente a un chat de IA general */}
        <section className="border-y border-papel-borde bg-card">
          <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-18">
            <Encabezado antetitulo="¿Y POR QUÉ NO UN CHAT DE IA CUALQUIERA?" titulo="Un chat general responde de memoria. Papiniano le enseña la fuente." />
            <div className="overflow-hidden rounded-2xl border border-papel-borde bg-background">
              <div className="hidden grid-cols-[1fr_1.3fr_1.3fr] border-b border-papel-borde font-bold md:grid">
                <span />
                <span className="px-5 py-4 text-ink-soft">Un chat de IA general</span>
                <span className="flex items-center gap-2.5 bg-marca/5 px-5 py-4 text-marca-texto">
                  <Papiniano className="size-7" decorativo /> Papiniano
                </span>
              </div>
              {DIFERENCIAS.map(([tema, general, nuestro]) => (
                <div key={tema} className="grid gap-3 border-b border-papel-borde px-5 py-5 last:border-0 md:grid-cols-[1fr_1.3fr_1.3fr] md:gap-0 md:p-0">
                  <p className="font-heading text-[1.15rem] font-semibold md:px-5 md:py-5">{tema}</p>
                  <p className="flex gap-2.5 text-ink-soft md:px-5 md:py-5">
                    <X className="mt-1 size-4 shrink-0" aria-hidden />
                    <span><span className="font-bold md:sr-only">Un chat general: </span>{general}</span>
                  </p>
                  <p className="flex gap-2.5 text-ink md:bg-marca/5 md:px-5 md:py-5">
                    <Check className="mt-1 size-4 shrink-0 text-marca-texto" aria-hidden />
                    <span><span className="font-bold md:sr-only">Papiniano: </span>{nuestro}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* los planes, para el que ya quiere pagar: elegir uno lleva a escoger su Gmail y de ahí a pagar */}
        <Planes prueba={prueba} anual={anual} setAnual={setAnual} />

        {/* preguntas antes de empezar */}
        <section className="mx-auto grid max-w-[1240px] gap-9 px-5 py-14 md:px-6 md:py-18 lg:grid-cols-[1fr_1.6fr]">
          <div className="space-y-3">
            <Encabezado antetitulo="ANTES DE EMPEZAR" titulo="Lo que preguntan los abogados." />
            <p className="text-ink-soft">
              ¿Otra duda? Escríbanos a{' '}
              <a href="mailto:soportepapiniano@gmail.com" className="font-bold text-marca-texto hover:underline">soportepapiniano@gmail.com</a>.
            </p>
          </div>
          <Accordion type="single" collapsible className="rounded-2xl border border-papel-borde bg-card px-5 md:px-6">
            {preguntas(prueba).map(([p, r]) => (
              <AccordionItem key={p} value={p} className="border-papel-borde">
                <AccordionTrigger className="py-5 text-left text-[1.05rem] font-bold text-ink hover:no-underline">{p}</AccordionTrigger>
                <AccordionContent className="pb-5 text-base leading-relaxed text-ink-soft">{r}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>

        {/* el último empujón */}
        <section ref={cierre} className="px-5 pb-16 md:px-6 md:pb-20">
          <div className="relative mx-auto max-w-[1240px] overflow-hidden rounded-2xl bg-panel px-7 py-12 text-sobre-panel md:px-12 md:py-16">
            <img src="/entrada.webp" alt="" loading="lazy" className="entrada-foto absolute inset-0 size-full object-cover object-[50%_45%]" />
            <div className="entrada-tono absolute inset-0" />
            <div className="inicio-cierre-sombra absolute inset-0" />
            <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="space-y-2">
                <h2 className="font-heading text-[2rem] leading-tight font-medium md:text-[2.4rem]">Pruébelo con el caso que tiene hoy.</h2>
                <p className="text-[1.05rem] text-nav">{prueba.dias} días gratis. Sin tarjeta. Entra con su cuenta de Gmail.</p>
                <p className="text-[0.9rem] text-nav"><AvisoTerminos /></p>
              </div>
              <EmpieceGratis className="inline-flex w-full shrink-0 items-center justify-center gap-3 rounded-lg bg-card px-5 py-4 text-[1.05rem] font-bold whitespace-nowrap text-marca-texto hover:bg-background md:w-auto md:px-6">
                <img src="/google_g.svg" alt="" className="size-5" />
                Empiece gratis con su Gmail
              </EmpieceGratis>
            </div>
          </div>
        </section>
      </main>

      {/* el pie, corto: sin enlaces que lo saquen de aquí, solo lo legal */}
      <footer className="border-t border-papel-borde bg-card pb-24 md:pb-0">
        <p className="mx-auto flex max-w-[1240px] flex-wrap gap-x-4 gap-y-2 px-5 py-6 text-[0.88rem] text-ink-soft md:px-6">
          <span>© {ANIO} {NOMBRE_APP} · Hecho en República Dominicana</span>
          <Link to="/terminos" className="underline-offset-2 hover:underline">Términos</Link>
          <Link to="/privacidad" className="underline-offset-2 hover:underline">Privacidad</Link>
          <Link to="/reembolso" className="underline-offset-2 hover:underline">Reembolso</Link>
          <Link to="/contacto" className="underline-offset-2 hover:underline">Contacto</Link>
          <button type="button" onClick={abrirAvisoCookies} className="underline-offset-2 hover:underline">Preferencias de cookies</button>
        </p>
      </footer>

      {/* en el celular, cuando el botón de arriba ya no se ve: el botón queda siempre a mano abajo */}
      <div
        inert={!barra}
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-papel-borde bg-card/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.25)] backdrop-blur transition-transform duration-300 md:hidden ${barra ? 'translate-y-0' : 'pointer-events-none translate-y-full'}`}
      >
        <EmpieceGratis className="flex w-full items-center justify-center gap-3 rounded-lg bg-boton px-5 py-3.5 text-[1.05rem] font-bold text-sobre-boton">
          <img src="/google_g.svg" alt="" className="size-5 rounded-full bg-white p-0.5" />
          Empiece gratis · Sin tarjeta
        </EmpieceGratis>
      </div>
    </div>
  )
}

/** El botón principal: va directo a escoger su Gmail (con el canal de la visita) */
function BotonGoogle({ grande = false }: { grande?: boolean }) {
  return (
    <EmpieceGratis
      className={`inline-flex items-center justify-center gap-3 rounded-lg bg-boton font-bold text-sobre-boton hover:bg-boton/90 ${grande ? 'w-full px-4 py-4 text-[1.05rem] whitespace-nowrap sm:w-auto sm:px-7 sm:text-[1.1rem]' : 'px-6 py-3.5 text-[1.05rem]'}`}
    >
      <img src="/google_g.svg" alt="" className="size-6 rounded-full bg-white p-0.5" />
      Empiece gratis con su Gmail
    </EmpieceGratis>
  )
}

function Planes({ prueba, anual, setAnual }: { prueba: Prueba; anual: boolean; setAnual: (v: boolean) => void }) {
  return (
    <section className="bg-panel text-sobre-panel">
      <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-18">
        <div className="space-y-3">
          <Encabezado antetitulo="PLANES" titulo="¿Ya lo quiere? Elija su plan." claro />
          <p className="text-[1.05rem] text-[#E2C9A8]">
            Pague cada mes o cada año y cancele cuando quiera, sin permanencia. O empiece con los {prueba.dias} días gratis
            y elija al terminar.
          </p>
        </div>
        <InterruptorCiclo anual={anual} setAnual={setAnual} />
        <div className="grid gap-5 md:grid-cols-3">
          {planes(prueba).map((p) => (
            // en el celular el plan Abogado (el más elegido) va primero; en la computadora, en el medio
            <div key={p.nombre} className={`flex flex-col [&>div]:flex-1 ${p.destacado ? 'order-first md:order-none' : ''}`}>
            <TarjetaPlan
              p={p}
              anual={anual}
              accion={
                <>
                  <button type="button" onClick={() => elegirPlan(p.nombre.toLowerCase(), anual)} className={claseBotonPlan(p.destacado)}>
                    {p.boton}
                  </button>
                  {p.destacado && (
                    <EmpieceGratis className="-mt-1 text-center text-[0.92rem] text-[#E2C9A8] underline hover:text-white">
                      o pruebe {prueba.dias} días gratis, sin tarjeta
                    </EmpieceGratis>
                  )}
                </>
              }
            />
            </div>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <p className="flex gap-3 rounded-xl border border-[#6B5442] p-5 text-[#F1E8DA]">
            <ShieldCheck className="mt-0.5 size-6 shrink-0 text-[#E2C29B]" aria-hidden />
            <span>
              <strong className="block text-white">Si no le sirve, le devolvemos su primer pago</strong>
              Pídalo dentro de los 7 días siguientes, escribiéndonos.{' '}
              <Link to="/reembolso" className="underline hover:text-white">Ver la política de reembolso</Link>.
            </span>
          </p>
          <p className="flex gap-3 rounded-xl border border-[#6B5442] p-5 text-[#F1E8DA]">
            <Ticket className="mt-0.5 size-6 shrink-0 text-[#E2C29B]" aria-hidden />
            <span>
              <strong className="block text-white">¿Tiene un cupón?</strong>
              Lo escribe al momento de pagar. Pago seguro con tarjeta a través de Polar.
            </span>
          </p>
        </div>
      </div>
    </section>
  )
}

function Encabezado({ antetitulo, titulo, claro = false }: { antetitulo: string; titulo: string; claro?: boolean }) {
  return (
    <div className="max-w-[760px] space-y-2.5">
      <Antetitulo claro={claro}>{antetitulo}</Antetitulo>
      <h2 className="font-heading text-[1.9rem] leading-tight font-medium md:text-[2.5rem]">{titulo}</h2>
    </div>
  )
}

const preguntas = (p: Prueba): [string, string][] =>
  PREGUNTAS.inicio
    .filter(({ p: pregunta }) => PREGUNTAS_AQUI.includes(pregunta))
    .sort((a, b) => PREGUNTAS_AQUI.indexOf(a.p) - PREGUNTAS_AQUI.indexOf(b.p))
    .map(({ p: pregunta, r }) => [pregunta, r.replaceAll('{dias}', String(p.dias))])

/**
 * La barra de abajo (solo celular): aparece cuando el botón de arriba ya salió de la pantalla y se esconde al llegar al
 * cierre (que ya tiene su botón). Mientras el aviso de cookies está abierto no sale, para no taparlo.
 */
function useBarraFija(arriba: React.RefObject<HTMLElement | null>, abajo: React.RefObject<HTMLElement | null>) {
  const [paso, setPaso] = useState(false)
  const [alFinal, setAlFinal] = useState(false)
  const [, setVuelta] = useState(0)
  useEffect(() => {
    if (!arriba.current || !abajo.current) return
    const mirador = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.target === arriba.current) setPaso(!e.isIntersecting && e.boundingClientRect.top < 0)
        else setAlFinal(e.isIntersecting)
      }
      setVuelta((n) => n + 1) // vuelve a mirar si ya contestó el aviso de cookies
    })
    mirador.observe(arriba.current)
    mirador.observe(abajo.current)
    return () => mirador.disconnect()
  }, [arriba, abajo])
  return paso && !alFinal && decision() !== null
}
