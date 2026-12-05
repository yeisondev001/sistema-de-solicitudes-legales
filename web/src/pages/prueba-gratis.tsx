import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, Smartphone, X } from 'lucide-react'
import { AvisoTerminos, CabeceraPublica, EmpieceGratis, Antetitulo } from '@/components/publico'
import { InterruptorCiclo } from '@/components/tarjeta-plan'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { VideoPapiniano } from '@/components/video-papiniano'
import { api } from '@/lib/api'
import { abrirAvisoCookies, decision } from '@/lib/medicion'
import { entrarConGoogle } from '@/lib/navegador'
import PREGUNTAS from '@/lib/preguntas.json'
import { NOMBRE_APP } from '@/lib/tema'
import type { Entrada } from '@/lib/tipos'
import { useTitulo } from '@/lib/titulo'
import { cn } from '@/lib/utils'
import { planes, PRUEBA_INICIAL } from '@/pages/inicio'

/**
 * /prueba-gratis: la página APARTE a donde llegan los anuncios de Meta y los mensajes de Instagram. La portada
 * (pages/inicio.tsx) no se toca: esta tiene un solo trabajo, que el abogado empiece su prueba gratis o elija su plan.
 *
 * Corta a propósito (el dueño: «la landing no puede ser tan larga»): unas 7 pantallas en el celular, donde la ven casi
 * todos, dentro del navegador de Instagram.
 *   1. Arriba, el problema, la promesa y el botón (cabe en la primera pantalla aunque el aviso de cookies tape el pie).
 *   2. Un solo problema y su solución (lo pidió el dueño): el tiempo que se le va buscando sentencias y redactando
 *      (hoy / con Papiniano), Papiniano trabajando (primero en un monitor y después en un celular: «Y también lo puede
 *      hacer desde su celular») y el remate: usted se dedica a lo que de verdad importa, su cliente y su caso.
 *   3. Lo que dicen los colegas: un carrusel que se mueve solo (uno a la vista, con flechas y puntos).
 *   4. Los planes, en tres filas: tocar una lleva a escoger su Gmail y de ahí a pagar.
 *   5. Tres dudas y el cierre con los 3 pasos.
 * Sin menú ni enlaces que lo saquen. Lo que se promete es solo lo que la app hace de verdad; la garantía es la de
 * /reembolso (el primer pago, dentro de 7 días). Dentro de Instagram Google no deja entrar: «Empiece gratis» abre el
 * aviso para seguir en Chrome o Safari (lib/navegador.ts).
 */

// un solo problema (el tiempo que se le va buscando y redactando) y Papiniano como la solución; lo demás que hace
// (prestaciones, regalía, expedientes) está en la portada
const HOY = 'Horas buscando en el Boletín Judicial la sentencia que aplica, y el escrito empezado en blanco.'
const CON_PAPINIANO = 'La sentencia en minutos, con su página para comprobarla, y el escrito listo en Word.'

// para quién es cada plan, en una línea (lo largo está en la portada)
const PARA: Record<string, string> = {
  Aspirante: 'Para consultar de vez en cuando.',
  Abogado: 'Para el que litiga y redacta cada semana.',
  Buffet: 'Para oficinas de hasta 10 abogados.',
}

/**
 * Abogados que usaron Papiniano y le dieron permiso al dueño para salir aquí (dic 2026). Cada texto tiene que ser lo que
 * esa persona de verdad opina, aprobado por ella: si pide cambiar algo, se cambia aquí; si retira el permiso, se quita.
 * Sin testimonios, la sección y el enlace de arriba no salen.
 */
const TESTIMONIOS: { nombre: string; texto: string }[] = [
  {
    nombre: 'Lic. Rojas',
    texto:
      'Antes se me iba la tarde buscando jurisprudencia. Ahora le pregunto a Papiniano y en un momento tengo la sentencia, con la página para citarla. Me ahorra muchísimo tiempo.',
  },
  {
    nombre: 'Lic. De León',
    texto:
      'Lo que más me gusta es que cada cita me abre la página del Boletín. No tengo que creerle a ciegas: lo compruebo ahí mismo.',
  },
  {
    nombre: 'Lic. Fuentes',
    texto: 'Es fantástico. Me redactó el escrito con las citas del caso y me lo bajé en Word. Le hice mis ajustes y listo.',
  },
  {
    nombre: 'Lic. Maldonado',
    texto:
      'Ya no empiezo los escritos en blanco. Papiniano me adelanta la búsqueda y el borrador, y yo me dedico a lo que importa: el caso.',
  },
]

const inicial = (nombre: string) => nombre.replace(/^Lic(da)?\.\s*/, '').charAt(0)

const PASOS = [
  'Entre con su Gmail, sin tarjeta.',
  'Pregúntele por el caso que tiene hoy.',
  'Toque la cita para comprobarla y pídale el escrito.',
]

// las dudas que más pesan antes de empezar (el texto se escribe en lib/preguntas.json)
const PREGUNTAS_AQUI = [
  '¿Qué pasa cuando termina la prueba gratis?',
  '¿Se puede equivocar?',
  '¿De dónde salen las sentencias y las leyes?',
]

type Prueba = typeof PRUEBA_INICIAL

const ANIO = new Date().getFullYear()

// el mismo aire en todas las secciones: menos en el celular, donde cada píxel de alto es más página que bajar
const SECCION = 'mx-auto max-w-[1240px] px-5 py-10 md:px-6 md:py-20'

/** Elegir un plan: se recuerda el plan y va directo a escoger su Gmail; al volver, la app lo lleva a pagarlo (App.tsx) */
function elegirPlan(plan: string, anual: boolean) {
  entrarConGoogle({ plan, ciclo: anual ? 'anual' : 'mensual' })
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
        {/* arriba: el problema del abogado y la solución en una frase. En el celular el botón queda en la primera
            pantalla, por encima del aviso de cookies (que sale abajo al llegar) */}
        <section className="bg-panel text-sobre-panel">
          <div className="mx-auto max-w-[920px] px-5 pt-6 pb-9 md:px-6 md:pt-20 md:pb-20 md:text-center">
            <p className="text-[0.8rem] font-bold tracking-[0.14em] text-[#E2C29B] md:text-sm">PARA ABOGADOS DOMINICANOS</p>
            <h1 className="mt-2.5 font-heading text-[1.85rem] leading-[1.1] font-medium tracking-tight text-balance text-white min-[400px]:text-[2rem] md:mt-5 md:text-[3.6rem]">
              Deje de perder la tarde buscando sentencias y armando escritos.
            </h1>
            <p className="mt-3 text-[1.02rem] leading-normal text-[#F1E8DA] md:mx-auto md:mt-6 md:max-w-[42rem] md:text-lg md:leading-relaxed">
              Cuéntele el caso a Papiniano: le busca la jurisprudencia y la ley dominicana que aplican, le enseña la página
              exacta de cada cita y le redacta el escrito en Word.
            </p>
            <div ref={botonPrincipal} className="mt-5 md:mt-8">
              <BotonGoogle grande dorado />
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[0.95rem] font-bold text-white md:justify-center">
                {[`${prueba.dias} días gratis`, 'Sin tarjeta', 'Al terminar no se le cobra'].map((x) => (
                  <li key={x} className="flex items-center gap-1.5">
                    <Check className="size-4 shrink-0 text-[#E2C29B]" strokeWidth={3} aria-hidden />
                    {x}
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 text-[0.85rem] text-[#E2C9A8]"><AvisoTerminos /></p>
            </div>
            {/* prueba social pegada al botón: lleva a lo que dicen los colegas */}
            {TESTIMONIOS.length > 0 && (
              <a href="#testimonios" className="group mt-6 flex items-center gap-3 md:justify-center">
                <span className="flex -space-x-2" aria-hidden>
                  {TESTIMONIOS.map((t) => (
                    <span
                      key={t.nombre}
                      className="flex size-8 items-center justify-center rounded-full bg-[#F1E8DA] font-heading text-[0.95rem] font-semibold text-panel ring-2 ring-panel"
                    >
                      {inicial(t.nombre)}
                    </span>
                  ))}
                </span>
                <span className="text-[0.95rem] text-[#F1E8DA] underline decoration-[#E2C29B]/60 underline-offset-4 group-hover:text-white">
                  Lea lo que dicen {TESTIMONIOS.length} colegas que ya lo usaron
                </span>
              </a>
            )}
          </div>
        </section>

        {/* el problema → Papiniano lo resuelve y le ahorra el tiempo (verlo trabajar: primero en el monitor de la
            oficina y después en el celular) → usted se dedica a lo que de verdad importa */}
        <section className="border-b border-papel-borde bg-card">
          <div className={cn(SECCION, 'space-y-6 md:space-y-10')}>
            <Encabezado antetitulo="ASÍ LE AHORRA TIEMPO" titulo="Lo que hoy le toma una tarde, Papiniano lo hace en minutos." />
            <div className="grid overflow-hidden rounded-xl border border-papel-borde text-[1rem] leading-snug md:grid-cols-2 md:text-[1.1rem]">
              <p className="flex gap-3 bg-background px-4 py-3.5 text-ink-soft md:px-6 md:py-5">
                <X className="mt-0.5 size-5 shrink-0" strokeWidth={2.5} aria-hidden />
                <span><b className="text-ink">Hoy:</b> {HOY}</span>
              </p>
              <p className="flex gap-3 border-t border-papel-borde bg-marca/10 px-4 py-3.5 md:border-t-0 md:border-l md:px-6 md:py-5">
                <Check className="mt-0.5 size-5 shrink-0 text-marca-texto" strokeWidth={2.5} aria-hidden />
                <span><b>Con Papiniano:</b> {CON_PAPINIANO}</span>
              </p>
            </div>
            <div className="grid gap-5 md:grid-cols-[1fr_auto] md:items-end md:gap-10">
              <Monitor />
              <div className="space-y-3">
                <p className="mx-auto max-w-[290px] text-center text-[1.02rem] leading-snug font-bold text-balance md:max-w-[250px] lg:max-w-[270px]">
                  <Smartphone className="mr-1 inline-block size-5 align-[-0.25em] text-marca-texto" aria-hidden />
                  Y también lo puede hacer desde su celular.
                </p>
                <Telefono />
              </div>
            </div>
            <p className="mx-auto max-w-[38rem] pt-2 text-center font-heading text-[1.4rem] leading-snug font-medium text-balance md:text-[2rem]">
              Y usted se dedica a lo que de verdad importa: <span className="text-marca-texto">su cliente y su caso.</span>
            </p>
          </div>
        </section>

        {/* lo que dicen los colegas que ya lo usaron (un carrusel: los cuatro seguidos eran dos pantallas en el celular) */}
        {TESTIMONIOS.length > 0 && <Testimonios />}

        {/* los planes, para el que ya quiere pagar: tocar uno lleva a escoger su Gmail y de ahí a pagar */}
        <Planes anual={anual} setAnual={setAnual} prueba={prueba} />

        {/* las dudas antes de empezar */}
        <section className={cn(SECCION, 'grid gap-5 md:gap-9 lg:grid-cols-[1fr_1.6fr]')}>
          <Encabezado antetitulo="ANTES DE EMPEZAR" titulo="Lo que preguntan los abogados." />
          <div className="space-y-3">
            <Accordion type="single" collapsible className="rounded-2xl border border-papel-borde bg-card px-4 md:px-6">
              {preguntas(prueba).map(([p, r]) => (
                <AccordionItem key={p} value={p} className="border-papel-borde">
                  <AccordionTrigger className="py-4 text-left text-[1.05rem] font-bold text-ink hover:no-underline md:py-5">{p}</AccordionTrigger>
                  <AccordionContent className="pb-5 text-base leading-relaxed text-ink-soft">{r}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
            <p className="text-[0.95rem] text-ink-soft">
              ¿Otra duda? Escríbanos a{' '}
              <a href="mailto:soportepapiniano@gmail.com" className="font-bold break-all text-marca-texto hover:underline">soportepapiniano@gmail.com</a>.
            </p>
          </div>
        </section>

        {/* el último empujón, con lo que pasa después de tocar el botón */}
        <section ref={cierre} className="px-3 pb-10 min-[400px]:px-5 md:px-6 md:pb-20">
          <div className="mx-auto grid max-w-[1240px] gap-6 rounded-2xl bg-boton px-5 py-8 text-sobre-boton md:grid-cols-[1.2fr_1fr] md:items-center md:gap-12 md:px-12 md:py-14">
            <div>
              <h2 className="font-heading text-[1.7rem] leading-tight font-medium text-balance md:text-[2.4rem]">
                Pruébelo hoy con el caso que tiene en la mesa.
              </h2>
              <ol className="mt-5 space-y-3">
                {PASOS.map((paso, i) => (
                  <li key={paso} className="flex items-start gap-3 text-[1.02rem] leading-snug font-bold md:text-[1.1rem]">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#F1E8DA] text-[0.9rem] font-bold text-[#7A1F2B]">
                      {i + 1}
                    </span>
                    <span className="pt-0.5">{paso}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <BotonGoogle grande dorado />
              <p className="mt-3 font-bold">{prueba.dias} días gratis, con todo incluido. Al terminar no se le cobra.</p>
              <p className="mt-1.5 text-[0.88rem] opacity-80"><AvisoTerminos /></p>
            </div>
          </div>
        </section>
      </main>

      {/* el pie, corto: sin enlaces que lo saquen de aquí, solo lo legal (abajo, espacio para la barra fija del celular) */}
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

/**
 * El botón principal: va directo a escoger su Gmail (con el canal de la visita). Dorado sobre los fondos oscuros.
 * «grande» ocupa todo el ancho en el celular (más fácil de tocar con el pulgar).
 */
function BotonGoogle({ grande = false, dorado = false }: { grande?: boolean; dorado?: boolean }) {
  const color = dorado ? 'bg-[#E2C29B] text-[#3E2C20] hover:bg-[#EBD2B0]' : 'bg-boton text-sobre-boton hover:bg-boton/90'
  const tamano = grande
    ? 'w-full px-4 py-4 text-[1rem] min-[360px]:text-[1.05rem] sm:w-auto sm:px-7 sm:text-[1.1rem]'
    : 'px-6 py-3.5 text-[1.05rem]'
  return (
    <EmpieceGratis className={`inline-flex items-center justify-center gap-2.5 rounded-lg font-bold ${color} ${tamano}`}>
      <img src="/google_g.svg" alt="" className="size-6 shrink-0 rounded-full bg-white p-0.5" />
      Empiece gratis con su Gmail
    </EmpieceGratis>
  )
}

/**
 * Los planes, en tres filas cortas (en la computadora, lado a lado): el nombre, el precio, para quién es y la
 * diferencia que más pesa (expedientes y agenda). Toda la fila se toca. Lo que incluye cada uno, en detalle, está en
 * la portada; aquí basta para decidir.
 */
function Planes({ prueba, anual, setAnual }: { prueba: Prueba; anual: boolean; setAnual: (v: boolean) => void }) {
  return (
    <section className="bg-panel text-sobre-panel">
      <div className={cn(SECCION, 'space-y-5 md:space-y-8')}>
        <Encabezado antetitulo="CUANDO TERMINE LA PRUEBA" titulo="Siga con el plan que le sirva." claro />
        <InterruptorCiclo anual={anual} setAnual={setAnual} />
        <ul className="grid gap-3 md:grid-cols-3 md:gap-5">
          {planes(prueba).map((p) => (
            <li key={p.nombre}>
              <button
                type="button"
                onClick={() => elegirPlan(p.nombre.toLowerCase(), anual)}
                className={cn(
                  'flex h-full w-full flex-col gap-2 rounded-xl p-4 text-left transition-colors md:p-6',
                  p.destacado ? 'border-2 border-[#F1E8DA] bg-[#4A3527] hover:bg-[#553D2D]' : 'border border-[#6B5442] hover:bg-white/5',
                )}
              >
                <span className="flex w-full items-baseline justify-between gap-3">
                  <span className="font-heading text-[1.4rem] font-medium">{p.nombre}</span>
                  <span className="shrink-0 text-[1.3rem] font-bold">
                    US${anual && p.anual ? p.anual : p.mensual}
                    <span className="text-[0.9rem] font-normal text-[#E2C9A8]">{anual && p.anual ? '/año' : '/mes'}</span>
                  </span>
                </span>
                {p.destacado && (
                  <span className="self-start rounded bg-[#F1E8DA] px-2 py-0.5 text-[0.8rem] font-bold tracking-[0.1em] text-[#7A1F2B]">
                    EL MÁS ELEGIDO
                  </span>
                )}
                <span className="text-[0.98rem] leading-snug text-[#F1E8DA]">{PARA[p.nombre] ?? p.para}</span>
                <span className="mt-auto flex w-full items-center justify-between gap-3">
                  <span className={cn('flex items-center gap-2 text-[0.95rem] font-bold', p.tiene ? 'text-[#F1E8DA]' : 'text-[#E2C9A8]')}>
                    {p.tiene ? <Check className="size-4 shrink-0 text-[#E2C29B]" aria-hidden /> : <X className="size-4 shrink-0" aria-hidden />}
                    {p.tiene ? 'Con expedientes y agenda' : 'Sin expedientes ni agenda'}
                  </span>
                  {!p.destacado && (
                    <span className="flex shrink-0 items-center font-bold text-[#E2C29B]">
                      Elegir <ChevronRight className="size-5" aria-hidden />
                    </span>
                  )}
                </span>
                {p.destacado && (
                  <span className="mt-1 flex items-center justify-between rounded-lg bg-[#7A1F2B] px-4 py-3 font-bold text-white">
                    {p.boton}
                    <ChevronRight className="size-5 shrink-0" aria-hidden />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        <p className="text-[0.95rem] leading-relaxed text-[#E2C9A8]">
          Sin permanencia: cancele cuando quiera. Si no le sirve, le devolvemos el primer pago dentro de 7 días (
          <Link to="/reembolso" className="underline hover:text-white">ver cómo</Link>). ¿Tiene un cupón? Lo escribe al pagar.
        </p>
      </div>
    </section>
  )
}

/**
 * Lo que dicen los colegas, en un carrusel que se mueve solo (en el celular y en la computadora): un testimonio a la
 * vista, todos del mismo alto, y debajo las flechas y un punto por testimonio (el del que se ve, alargado y en vino).
 * Pasa al siguiente cada 6 s mientras está en pantalla, y después del último vuelve al primero. Con el mouse encima se
 * queda quieto (para leerlo) y sigue al quitarlo. Si la persona lo pasa ella (con el dedo, las flechas o los puntos),
 * espera un rato para dejarla leer y sigue solo.
 */
function Testimonios() {
  const total = TESTIMONIOS.length
  const { lista, actual, ir, esperar, gestos, mouse } = useCarrusel(total)
  const tocar = (i: number) => {
    esperar()
    ir((i + total) % total)
  }
  return (
    <section id="testimonios" className={cn(SECCION, 'scroll-mt-20 space-y-5 md:space-y-9')}>
      <Encabezado antetitulo="LO QUE DICEN LOS ABOGADOS" titulo="Colegas que ya lo usaron." />
      <div className="space-y-3 md:max-w-[760px]" {...mouse}>
        <div
          ref={lista}
          role="region"
          aria-roledescription="carrusel"
          aria-label="Testimonios"
          tabIndex={0}
          {...gestos}
          className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none] md:mx-0 md:scroll-px-0 md:px-0 [&::-webkit-scrollbar]:hidden"
        >
          {TESTIMONIOS.map((t, i) => (
            <figure
              key={t.nombre}
              role="group"
              aria-roledescription="testimonio"
              aria-label={`${i + 1} de ${total}`}
              className="flex w-full shrink-0 snap-start snap-always flex-col gap-4 rounded-2xl border border-papel-borde bg-card p-5 md:p-7"
            >
              <blockquote className="font-heading text-[1.05rem] leading-relaxed md:text-[1.2rem]">“{t.texto}”</blockquote>
              <figcaption className="mt-auto flex items-center gap-3">
                <span aria-hidden className="flex size-9 items-center justify-center rounded-full bg-panel font-heading font-semibold text-sobre-panel md:size-10">
                  {inicial(t.nombre)}
                </span>
                <span className="font-bold">{t.nombre}</span>
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <Flecha atras onClick={() => tocar(actual - 1)} />
          <div className="flex items-center">
            {TESTIMONIOS.map((t, i) => (
              <button
                key={t.nombre}
                type="button"
                aria-label={`Ver el testimonio ${i + 1} de ${total}`}
                aria-current={i === actual ? 'true' : undefined}
                onClick={() => tocar(i)}
                className="flex h-11 w-9 items-center justify-center"
              >
                <span
                  className={cn(
                    'h-2.5 rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none',
                    i === actual ? 'w-7 bg-marca' : 'w-2.5 bg-ink/30',
                  )}
                />
              </button>
            ))}
          </div>
          <Flecha onClick={() => tocar(actual + 1)} />
        </div>
      </div>
    </section>
  )
}

function Flecha({ atras = false, onClick }: { atras?: boolean; onClick: () => void }) {
  const Icono = atras ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      aria-label={atras ? 'Testimonio anterior' : 'Testimonio siguiente'}
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-full border border-papel-borde bg-card text-ink"
    >
      <Icono className="size-5" aria-hidden />
    </button>
  )
}

const PASA_CADA_MS = 6000
const ESPERA_SI_LO_TOCA_MS = 12000
const quieto = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * El carrusel sobre el desplazamiento de lado del navegador (sin librerías: la página de los anuncios tiene que abrir
 * rápido): cuál se ve sale de cuánto se desplazó, e `ir` lo lleva a uno. Pasa solo mientras está en pantalla; con la
 * preferencia de «reducir movimiento» también pasa, pero salta sin deslizarse. `esperar` lo deja quieto un rato (la
 * persona lo está pasando ella) y `mouse` lo deja quieto mientras el mouse está encima (solo el mouse: en el celular,
 * un toque dejaría «encima» pegado hasta tocar en otro lado).
 *
 * Bajar la página con el dedo o la rueda del mouse encima del carrusel no cuenta como tocarlo: solo un gesto de lado.
 * (Antes cualquier toque lo dejaba quieto para siempre, y como casi todos bajan con el dedo encima, no se movía.)
 */
function useCarrusel(total: number) {
  const lista = useRef<HTMLDivElement>(null)
  const dedo = useRef<{ x: number; y: number } | null>(null)
  const [actual, setActual] = useState(0)
  const [aLaVista, setALaVista] = useState(false)
  const [tocado, setTocado] = useState(0)   // cuándo lo pasó la persona por última vez
  const [encima, setEncima] = useState(false)   // el mouse está encima

  // lo que avanza el desplazamiento de un testimonio al siguiente (su ancho más el espacio entre los dos)
  const paso = (l: HTMLElement) => {
    const [a, b] = l.children as unknown as HTMLElement[]
    return b ? b.offsetLeft - a.offsetLeft : l.clientWidth
  }

  const ir = useCallback((i: number) => {
    const l = lista.current
    if (l) l.scrollTo({ left: i * paso(l), behavior: quieto() ? 'auto' : 'smooth' })
  }, [])

  const esperar = useCallback(() => setTocado(Date.now()), [])

  useEffect(() => {
    if (!lista.current) return
    const mirador = new IntersectionObserver(([e]) => setALaVista(e.isIntersecting), { threshold: 0.6 })
    mirador.observe(lista.current)
    return () => mirador.disconnect()
  }, [])

  useEffect(() => {
    if (!aLaVista || encima) return
    const espera = Math.max(PASA_CADA_MS, tocado + ESPERA_SI_LO_TOCA_MS - Date.now())
    const t = setTimeout(() => ir((actual + 1) % total), espera)
    return () => clearTimeout(t)
  }, [aLaVista, encima, actual, tocado, total, ir])

  const gestos = {
    onScroll: () => {
      const l = lista.current
      if (l) setActual(Math.min(total - 1, Math.max(0, Math.round(l.scrollLeft / paso(l)))))
    },
    onTouchStart: (e: React.TouchEvent) => {
      dedo.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    },
    onTouchMove: (e: React.TouchEvent) => {
      const d = dedo.current
      if (d && Math.abs(e.touches[0].clientX - d.x) > Math.abs(e.touches[0].clientY - d.y) + 4) {
        dedo.current = null
        esperar()
      }
    },
    onWheel: (e: React.WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) esperar()
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') esperar()
    },
  }

  const mouse = {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && setEncima(true),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === 'mouse' && setEncima(false),
  }

  return { lista, actual, ir, esperar, gestos, mouse }
}

function Encabezado({ antetitulo, titulo, claro = false }: { antetitulo: string; titulo: string; claro?: boolean }) {
  return (
    <div className="max-w-[760px] space-y-2">
      <Antetitulo claro={claro}>{antetitulo}</Antetitulo>
      <h2 className="font-heading text-[1.7rem] leading-tight font-medium text-balance md:text-[2.5rem]">{titulo}</h2>
    </div>
  )
}

// el marco oscuro del monitor y del teléfono dibujados (madera muy oscura, para que no se vea negro de catálogo)
const MARCO = 'bg-[#231a14] shadow-[0_40px_80px_-30px_rgb(40_25_15/0.45)]'
const SIN_MARCO = 'rounded-none border-0 shadow-none'

/** La demostración dentro de un monitor de oficina: la app como se ve en la computadora */
function Monitor() {
  return (
    <div className="w-full">
      <div className={cn(MARCO, 'rounded-xl p-1.5 md:rounded-2xl md:p-2.5')}>
        <VideoPapiniano className={cn(SIN_MARCO, 'rounded-md md:rounded-lg')} />
      </div>
      {/* el pie del monitor */}
      <div aria-hidden className="mx-auto h-4 w-[16%] bg-[#3a2c22] [clip-path:polygon(14%_0,86%_0,100%_100%,0_100%)] md:h-8" />
      <div aria-hidden className="mx-auto h-1.5 w-[32%] rounded-full bg-[#4a3a2e] md:h-2" />
    </div>
  )
}

/** La misma demostración dentro de un teléfono: la app como se ve en el celular */
function Telefono() {
  return (
    <div className={cn(MARCO, 'mx-auto w-[min(290px,100%)] rounded-[2.4rem] p-2 md:w-[250px] lg:w-[270px]')}>
      <div className="overflow-hidden rounded-[1.9rem] bg-background">
        {/* la barra de arriba del teléfono: la hora, la cámara y la batería */}
        <div aria-hidden className="relative flex h-7 items-center justify-between px-6 text-[0.72rem] font-bold text-ink">
          <span>9:41</span>
          <span className="absolute top-1.5 left-1/2 h-4 w-16 -translate-x-1/2 rounded-full bg-[#231a14]" />
          <span className="flex h-2.5 w-5 rounded-[3px] border border-ink/70 p-px">
            <span className="w-3/4 rounded-[1px] bg-ink/70" />
          </span>
        </div>
        <VideoPapiniano formato="celular" className={SIN_MARCO} />
      </div>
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
