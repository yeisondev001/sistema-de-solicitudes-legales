import PREGUNTAS from '@/lib/preguntas.json'

type Pagina = 'calculadora-regalia-pascual' | 'calculadora-prestaciones-laborales'

/**
 * Las preguntas frecuentes de una calculadora, con las palabras con que la gente las hace. El mismo texto lo pone el
 * servidor para Google y las IA (y en la ficha FAQPage): lib/preguntas.json es el único lugar donde se escriben.
 */
export function PreguntasFrecuentes({ pagina }: { pagina: Pagina }) {
  return (
    <section className="lectura mt-12 max-w-[760px] text-[1.02rem]" aria-labelledby={`preguntas-${pagina}`}>
      <h2 id={`preguntas-${pagina}`} className="text-[1.45rem]">Preguntas frecuentes</h2>
      {PREGUNTAS[pagina].map(({ p, r }) => (
        <div key={p}>
          <h3 className="mt-6 text-[1.1rem]">{p}</h3>
          <p>{r}</p>
        </div>
      ))}
    </section>
  )
}
