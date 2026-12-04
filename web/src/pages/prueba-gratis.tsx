import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  Check,
  Clock,
  FileText,
  Quote,
  Scale,
  Search,
  ShieldCheck,
  Ticket,
  TriangleAlert,
  UserCheck,
  X,
  type LucideIcon,
} from 'lucide-react'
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
 * /prueba-gratis: la página a donde llegan los anuncios de Meta y los mensajes de Instagram. Tiene un solo trabajo: que
 * el abogado empiece su prueba gratis o elija su plan. No repite la portada: habla del abogado (las horas que pierde
 * buscando sentencias, leyes y haciendo escritos) y de cómo Papiniano se lo resuelve. Sin menú ni pie con enlaces: todo
 * lleva a «Empiece gratis» (directo a escoger su Gmail) o a pagar un plan. Lo que se promete es solo lo que la app hace
 * de verdad (ver la portada, pages/inicio.tsx); la garantía es la de /reembolso (el primer pago, dentro de 7 días).
 */

// lo que le pasa hoy al abogado, dicho como él lo vive
const DOLORES: { icono: LucideIcon; texto: string }[] = [
  { icono: Search, texto: 'Se le va la tarde entre boletines y buscadores para encontrar una sentencia que apoye su caso.' },
  { icono: BookOpen, texto: 'Cuando por fin la encuentra, todavía le falta dar con la página exacta para poder citarla.' },
  { icono: Scale, texto: 'Antes de citar un artículo revisa la ley otra vez, y ahora también el nuevo Código Penal.' },
  { icono: FileText, texto: 'Cada escrito empieza en blanco, o copiando uno viejo y cambiándole los nombres.' },
  { icono: TriangleAlert, texto: 'Y si le pregunta a un chat de IA cualquiera, le puede inventar una sentencia que no existe.' },
]

// cada dolor de arriba, resuelto: [tema, antes, con Papiniano]
const AHORA: [string, string, string][] = [
  [
    'Buscar la jurisprudencia',
    'Horas entre boletines y buscadores.',
    'Le cuenta el caso como a un colega y le contesta con la jurisprudencia de la Suprema Corte que aplica.',
  ],
  [
    'Citar la página',
    'Dar con ella a mano.',
    'Cada cita trae su página del Boletín Judicial: la toca y se abre el PDF oficial, ahí mismo.',
  ],
  ['Dar con la ley', 'Revisar el texto una y otra vez.', 'Le contesta con la ley dominicana que aplica, incluido el nuevo Código Penal.'],
  [
    'Hacer el escrito',
    'La hoja en blanco.',
    'Se lo redacta con esas mismas citas y se lo descarga en Word, listo para que usted lo revise.',
  ],
  [
    'Confiar en la respuesta',
    'Una IA que puede inventar.',
    'Responde con lo que encontró en las fuentes y le enseña de dónde lo sacó: usted lo comprueba en un toque.',
  ],
]

const GANA: { icono: LucideIcon; titulo: string; texto: string }[] = [
  {
    icono: Clock,
    titulo: 'Su tiempo, de vuelta',
    texto: 'Las horas que se le iban buscando ahora son para sus clientes, sus audiencias o su casa.',
  },
  {
    icono: ShieldCheck,
    titulo: 'Escritos con respaldo',
    texto: 'Cada argumento con la sentencia y la ley que lo sostienen, y la página para comprobarlo.',
  },
  { icono: UserCheck, titulo: 'El criterio sigue siendo suyo', texto: 'Papiniano busca, lee y redacta. Usted revisa, decide y firma.' },
]

/**
 * Abogados que usaron Papiniano y le dieron permiso al dueño para salir aquí (dic 2026). Cada texto tiene que ser lo que
 * esa persona de verdad opina, aprobado por ella: si pide cambiar algo, se cambia aquí; si retira el permiso, se quita.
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

const PASOS: [string, string][] = [
  ['Entre con su Gmail', 'Un toque y ya está dentro. Sin formularios y sin tarjeta.'],
  ['Pregúntele por el caso que tiene hoy', 'En sus palabras: un plazo, un artículo, una sentencia que recuerda a medias.'],
  ['Verifique y redacte', 'Toque la cita y se abre la página del PDF oficial. Pídale el escrito y descárguelo en Word.'],
]

// las preguntas de la portada que más pesan antes de empezar (el texto se escribe en lib/preguntas.json)
const PREGUNTAS_AQUI = [
  '¿Papiniano reemplaza al abogado?',
  '¿Se puede equivocar?',
  '¿De dónde salen las sentencias y las leyes?',
  '¿Qué pasa cuando termina la prueba gratis?',
  '¿Cómo se paga y cómo cancelo?',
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
        {/* arriba: el problema del abogado y la solución en una frase, con el botón a la vista sin bajar */}
        <section className="bg-panel text-sobre-panel">
          <div className="mx-auto max-w-[920px] px-5 pt-8 pb-12 md:px-6 md:pt-20 md:pb-20 md:text-center">
            <p className="text-[0.8rem] font-bold tracking-[0.14em] text-[#E2C29B] md:text-sm">PARA ABOGADOS DOMINICANOS</p>
            <h1 className="mt-3 font-heading text-[2.1rem] leading-[1.08] font-medium tracking-tight text-white md:mt-5 md:text-[3.6rem]">
              Deje de perder la tarde buscando sentencias y armando escritos.
            </h1>
            <p className="mt-4 text-[1.05rem] leading-relaxed text-[#F1E8DA] md:mx-auto md:mt-6 md:max-w-[42rem] md:text-lg">
              Cuéntele el caso a Papiniano. Él le busca la jurisprudencia y la ley dominicana que aplican, le enseña la página
              exacta de cada cita y le redacta el escrito en Word. Usted revisa y firma.
            </p>
            <div ref={botonPrincipal} className="mt-6 space-y-2.5 md:mt-8">
              <BotonGoogle grande dorado />
              <p className="text-[0.95rem] font-bold text-white">{prueba.dias} días gratis · Sin tarjeta · Al terminar no se le cobra nada</p>
              <p className="text-[0.85rem] text-[#E2C9A8]"><AvisoTerminos /></p>
            </div>
          </div>
        </section>

        {/* el problema: lo que le pasa hoy */}
        <section className="mx-auto max-w-[1240px] px-5 py-14 md:px-6 md:py-20">
          <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
            <div className="lg:sticky lg:top-24 lg:self-start">
              <Encabezado antetitulo="¿LE SUENA?" titulo="Así se le va el día a muchos abogados." />
            </div>
            <ul className="space-y-3">
              {DOLORES.map(({ icono: Icono, texto }) => (
                <li key={texto} className="flex items-start gap-4 rounded-xl border border-papel-borde bg-card p-5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-marca/10 text-marca-texto">
                    <Icono className="size-5" aria-hidden />
                  </span>
                  <span className="pt-1.5 text-[1.05rem] leading-relaxed">{texto}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-10 max-w-[900px] border-l-4 border-marca pl-5 font-heading text-[1.5rem] leading-snug md:mt-14 md:text-[1.9rem]">
            Todo ese tiempo nadie se lo paga. Y mientras tanto, el plazo sigue corriendo.
          </p>
        </section>

        {/* la solución: cada dolor de arriba, resuelto, y Papiniano trabajando al lado */}
        <section className="border-y border-papel-borde bg-card">
          <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-20">
            <Encabezado antetitulo="CON PAPINIANO" titulo="Usted pregunta. Papiniano busca, cita y redacta." />
            <div className="grid gap-9 lg:grid-cols-[1fr_1fr] lg:items-start lg:gap-10">
              <div className="space-y-3">
                <ul className="space-y-3">
                  {AHORA.map(([tema, antes, ahora]) => (
                    <li key={tema} className="rounded-xl border border-papel-borde bg-background p-5">
                      <p className="font-heading text-[1.2rem] font-semibold">{tema}</p>
                      <p className="mt-2 flex gap-2.5 text-[0.95rem] text-ink-soft">
                        <X className="mt-1 size-4 shrink-0" aria-hidden />
                        <span><span className="font-bold">Antes:</span> {antes}</span>
                      </p>
                      <p className="mt-1.5 flex gap-2.5">
                        <Check className="mt-1 size-4 shrink-0 text-marca-texto" aria-hidden />
                        <span><span className="font-bold text-marca-texto">Ahora:</span> {ahora}</span>
                      </p>
                    </li>
                  ))}
                </ul>
                <p className="rounded-xl bg-marca/5 p-5 leading-relaxed">
                  <strong>Y además:</strong> le calcula prestaciones laborales y regalía pascual con las fórmulas del Código de
                  Trabajo y, en los planes Abogado y Buffet (y en la prueba), le organiza una carpeta por caso y la agenda de
                  audiencias y plazos.
                </p>
              </div>
              <div className="space-y-3 lg:sticky lg:top-24">
                <p className="font-bold">Así se ve por dentro:</p>
                <VideoPapiniano />
              </div>
            </div>
          </div>
        </section>

        {/* lo que gana el abogado */}
        <section className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-20">
          <Encabezado antetitulo="LO QUE USTED GANA" titulo="Menos horas buscando. Más tiempo para ejercer." />
          <div className="grid gap-5 md:grid-cols-3">
            {GANA.map(({ icono: Icono, titulo, texto }) => (
              <div key={titulo} className="flex flex-col gap-3 rounded-xl border border-papel-borde bg-card p-6">
                <span className="flex size-11 items-center justify-center rounded-[9px] bg-panel text-[#F1E8DA]">
                  <Icono className="size-[22px]" aria-hidden />
                </span>
                <h3 className="font-heading text-[1.4rem] font-semibold">{titulo}</h3>
                <p className="leading-relaxed text-ink-soft">{texto}</p>
              </div>
            ))}
          </div>
        </section>

        {/* lo que dicen los colegas que ya lo usaron */}
        <section className="border-y border-papel-borde bg-card">
          <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-20">
            <Encabezado antetitulo="LO QUE DICEN LOS ABOGADOS" titulo="Colegas que ya lo usaron." />
            <div className="grid gap-5 md:grid-cols-2">
              {TESTIMONIOS.map((t) => (
                <figure key={t.nombre} className="flex flex-col gap-4 rounded-2xl border border-papel-borde bg-background p-6 md:p-7">
                  <Quote className="size-7 text-marca-texto opacity-40" aria-hidden />
                  <blockquote className="font-heading text-[1.15rem] leading-relaxed md:text-[1.2rem]">“{t.texto}”</blockquote>
                  <figcaption className="mt-auto flex items-center gap-3 pt-1">
                    <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-panel font-heading font-semibold text-sobre-panel">
                      {t.nombre.replace(/^Lic(da)?\.\s*/, '').charAt(0)}
                    </span>
                    <span className="font-bold">{t.nombre}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* los 5 días, paso a paso: que sepa qué va a pasar después de tocar el botón */}
        <section className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-20">
          <Encabezado antetitulo={`SUS ${prueba.dias} DÍAS GRATIS`} titulo="Pruébelo hoy con el caso que tiene en la mesa." />
          <ol className="grid gap-5 md:grid-cols-3">
            {PASOS.map(([titulo, texto], i) => (
              <li key={titulo} className="flex gap-4 rounded-xl border border-papel-borde bg-card p-6">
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
        </section>

        {/* los planes, para el que ya quiere pagar: elegir uno lleva a escoger su Gmail y de ahí a pagar */}
        <Planes prueba={prueba} anual={anual} setAnual={setAnual} />

        {/* las dudas antes de empezar */}
        <section className="mx-auto grid max-w-[1240px] gap-9 px-5 py-14 md:px-6 md:py-20 lg:grid-cols-[1fr_1.6fr]">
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
          <div className="mx-auto flex max-w-[1240px] flex-col items-start justify-between gap-6 rounded-2xl bg-boton px-7 py-12 text-sobre-boton md:flex-row md:items-center md:px-12 md:py-16">
            <div className="space-y-2">
              <h2 className="font-heading text-[2rem] leading-tight font-medium md:text-[2.4rem]">Su próximo caso, sin perder la tarde buscando.</h2>
              <p className="text-[1.05rem] opacity-90">{prueba.dias} días gratis. Sin tarjeta. Entra con su cuenta de Gmail.</p>
              <p className="text-[0.9rem] opacity-80"><AvisoTerminos /></p>
            </div>
            <div className="w-full shrink-0 md:w-auto">
              <BotonGoogle grande dorado />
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

/** El botón principal: va directo a escoger su Gmail (con el canal de la visita). Dorado sobre los fondos oscuros. */
function BotonGoogle({ grande = false, dorado = false }: { grande?: boolean; dorado?: boolean }) {
  const color = dorado ? 'bg-[#E2C29B] text-[#3E2C20] hover:bg-[#EBD2B0]' : 'bg-boton text-sobre-boton hover:bg-boton/90'
  const tamano = grande
    ? 'w-full px-4 py-4 text-[1.05rem] whitespace-nowrap sm:w-auto sm:px-7 sm:text-[1.1rem]'
    : 'px-6 py-3.5 text-[1.05rem]'
  return (
    <EmpieceGratis className={`inline-flex items-center justify-center gap-3 rounded-lg font-bold ${color} ${tamano}`}>
      <img src="/google_g.svg" alt="" className="size-6 rounded-full bg-white p-0.5" />
      Empiece gratis con su Gmail
    </EmpieceGratis>
  )
}

function Planes({ prueba, anual, setAnual }: { prueba: Prueba; anual: boolean; setAnual: (v: boolean) => void }) {
  return (
    <section className="bg-panel text-sobre-panel">
      <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-14 md:px-6 md:py-20">
        <div className="space-y-3">
          <Encabezado antetitulo="CUANDO TERMINE LA PRUEBA" titulo="Si le ahorra tiempo, quédese con el plan que le sirva." claro />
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
