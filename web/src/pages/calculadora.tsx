import { useEffect, useMemo, useState } from 'react'
import { Campo, ENTRADA, SELECT } from '@/components/agenda'
import { PreguntasFrecuentes } from '@/components/preguntas'
import { Antetitulo, AvisoTerminos, CabeceraPublica, EmpieceGratis, PiePublico } from '@/components/publico'
import { Input } from '@/components/ui/input'
import { hoyIso } from '@/lib/fechas'
import {
  calcular,
  filasDeSalario,
  MOTIVOS,
  mesesDeSalario,
  pesos,
  tiempoBonito,
  tiempoEntre,
  type Jornada,
  type Motivo,
  type Periodo,
} from '@/lib/prestaciones'
import { NOMBRE_APP } from '@/lib/tema'
import { useTitulo } from '@/lib/titulo'

/**
 * Calculadora pública de prestaciones laborales (/calculadora-prestaciones-laborales): gratis y sin cuenta, para traer
 * visitas desde Google. Calcula en el navegador con el mismo método de la calculadora del Ministerio de Trabajo
 * (lib/prestaciones.ts), más el motivo de salida. El título y la descripción para Google los pone también el servidor
 * (servidor.PAGINAS_PUBLICAS).
 */

const numero = (texto: string) => Number(texto.replace(/[^\d.]/g, '')) || 0

const PERIODOS: { valor: Periodo; texto: string; corto: string }[] = [
  { valor: 'mes', texto: 'al mes', corto: 'mensual' },
  { valor: 'quincena', texto: 'por quincena', corto: 'quincenal' },
  { valor: 'semana', texto: 'por semana', corto: 'semanal' },
  { valor: 'dia', texto: 'por día', corto: 'diario' },
]

export default function Calculadora() {
  useTitulo(`Calculadora de prestaciones laborales RD · ${NOMBRE_APP}`)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  const [motivo, setMotivo] = useState<Motivo>('desahucio')
  const [entrada, setEntrada] = useState('')
  const [salida, setSalida] = useState(hoyIso())
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [jornada, setJornada] = useState<Jornada>('ordinaria')
  const [salario, setSalario] = useState('')
  const [comision, setComision] = useState('')
  // art. 85: si el salario o las comisiones cambiaron, se pone mes por mes, como en la calculadora del Ministerio
  const [porMes, setPorMes] = useState(false)
  const [meses, setMeses] = useState<{ salario: string; comision: string }[]>([])
  // la fila que se está llenando: solo esa muestra «Copiar este mes a los siguientes», como en la del Ministerio
  const [filaActiva, setFilaActiva] = useState(0)
  const [preavisado, setPreavisado] = useState(false)
  // se pregunta con Sí o No; mientras no conteste, se supone que sí, como en la calculadora del Ministerio, y se avisa
  const [tomoVacaciones, setTomoVacaciones] = useState<boolean | null>(null)
  const [navidadPagada, setNavidadPagada] = useState(false)

  const tiempo = tiempoEntre(entrada, salida)
  const cuantos = tiempo ? filasDeSalario(tiempo) : 12
  const nombres = salida ? mesesDeSalario(salida, cuantos) : []
  // la tabla mes por mes empieza con el salario de arriba en todos los meses
  const abrirPorMes = (si: boolean) => {
    if (si) setMeses(Array.from({ length: 12 }, () => ({ salario, comision })))
    setPorMes(si)
  }
  const ponerMes = (i: number, campo: 'salario' | 'comision', valor: string) =>
    setMeses((lista) => lista.map((m, j) => (j === i ? { ...m, [campo]: valor } : m)))
  const copiarATodos = (i: number) => setMeses((lista) => lista.map((m, j) => (j > i ? { ...lista[i] } : m)))

  const calculo = useMemo(() => {
    const salarios = porMes
      ? meses.slice(0, cuantos).map((m) => ({ salario: numero(m.salario), comision: numero(m.comision) }))
      : Array.from({ length: cuantos }, () => ({ salario: numero(salario), comision: numero(comision) }))
    return calcular({ entrada, salida, periodo, jornada, salarios, preavisado, tomoVacaciones: tomoVacaciones ?? true, navidadPagada, motivo })
  }, [entrada, salida, periodo, jornada, salario, comision, porMes, meses, cuantos, preavisado, tomoVacaciones, navidadPagada, motivo])
  const enPeriodo = PERIODOS.find((p) => p.valor === periodo)?.texto ?? 'al mes'
  const fechasAlReves = Boolean(entrada && salida && salida < entrada)
  const pagaIndemnizacion = motivo === 'desahucio' || motivo === 'injustificado' || motivo === 'dimision_justificada'

  return (
    <div className="min-h-dvh bg-background text-ink">
      <CabeceraPublica />
      <main className="mx-auto max-w-[1100px] px-5 py-10 md:px-6 md:py-14">
        <div className="max-w-[760px] space-y-3">
          <Antetitulo>GRATIS · CÓDIGO DE TRABAJO DOMINICANO</Antetitulo>
          <h1 className="font-heading text-[2.3rem] leading-tight font-medium md:text-[2.8rem]">
            Calculadora de prestaciones laborales
          </h1>
          <p className="text-[1.1rem] leading-relaxed text-ink-soft">
            Calcule el preaviso, la cesantía, las vacaciones y la regalía pascual (salario de Navidad) de un trabajador
            despedido, desahuciado o que renunció, con las fórmulas del Código de Trabajo de la República Dominicana. Escoja
            cómo terminó el contrato: lo que corresponde cambia en cada caso.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          {/* los datos */}
          <form
            aria-label="Datos del trabajador"
            onSubmit={(e) => e.preventDefault()}
            className="space-y-5 rounded-2xl border border-papel-borde bg-card p-6 md:p-7"
          >
            <Campo id="calc-motivo" etiqueta="Motivo de salida: ¿cómo terminó el contrato?">
              <select id="calc-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value as Motivo)} className={SELECT + ' w-full'}>
                {MOTIVOS.map((m) => (
                  <option key={m.valor} value={m.valor}>{m.texto}</option>
                ))}
              </select>
              <p className="mt-2 text-[0.88rem] leading-relaxed text-ink-soft">{MOTIVOS.find((m) => m.valor === motivo)?.ayuda}</p>
            </Campo>
            <Campo id="calc-entrada" etiqueta="Fecha en que empezó a trabajar">
              <Input id="calc-entrada" type="date" value={entrada} max={salida || undefined} onChange={(e) => setEntrada(e.target.value)} className={ENTRADA} />
            </Campo>
            <Campo id="calc-salida" etiqueta="Último día de trabajo">
              <Input id="calc-salida" type="date" value={salida} onChange={(e) => setSalida(e.target.value)} className={ENTRADA} />
            </Campo>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {!porMes && (
                <Campo id="calc-salario" etiqueta="Salario">
                  <Input
                    id="calc-salario"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Ej.: 45,000"
                    value={salario}
                    onChange={(e) => setSalario(e.target.value)}
                    className={ENTRADA}
                  />
                </Campo>
              )}
              <Campo id="calc-periodo" etiqueta="Cada cuánto cobra">
                <select id="calc-periodo" value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} className={SELECT}>
                  {PERIODOS.map((p) => (
                    <option key={p.valor} value={p.valor}>{p.texto}</option>
                  ))}
                </select>
              </Campo>
            </div>
            {!porMes && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Campo id="calc-comision" etiqueta={`Comisiones ${enPeriodo} (si cobra)`}>
                  <Input
                    id="calc-comision"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={comision}
                    onChange={(e) => setComision(e.target.value)}
                    className={ENTRADA}
                  />
                </Campo>
              </div>
            )}
            <label className="flex cursor-pointer items-start gap-3 text-[1rem]">
              <input
                type="checkbox"
                checked={porMes}
                onChange={(e) => abrirPorMes(e.target.checked)}
                className="mt-1 size-5 shrink-0 accent-[var(--color-marca)]"
              />
              <span>
                El salario o las comisiones cambiaron en el último año
                <span className="block text-[0.88rem] text-ink-soft">Póngalos mes por mes: se calcula con el promedio (art. 85).</span>
              </span>
            </label>
            {porMes && (
              <div className="space-y-2 rounded-xl border border-papel-borde bg-background p-3 sm:p-4">
                <div className="grid grid-cols-[4.5rem_1fr_1fr] gap-2 text-[0.85rem] font-semibold text-ink-soft">
                  <span>Mes</span>
                  <span>Salario</span>
                  <span>Comisiones</span>
                </div>
                {meses.slice(0, cuantos).map((m, i) => (
                  <div key={i} className="grid grid-cols-[4.5rem_1fr_1fr] items-center gap-2">
                    <span className="text-[0.9rem] text-ink-soft">{nombres[i] ?? `Mes ${i + 1}`}</span>
                    <Input
                      aria-label={`Salario de ${nombres[i] ?? `mes ${i + 1}`}`}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      value={m.salario}
                      onChange={(e) => ponerMes(i, 'salario', e.target.value)}
                      onFocus={() => setFilaActiva(i)}
                      className={ENTRADA}
                    />
                    <Input
                      aria-label={`Comisiones de ${nombres[i] ?? `mes ${i + 1}`}`}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      value={m.comision}
                      onChange={(e) => ponerMes(i, 'comision', e.target.value)}
                      onFocus={() => setFilaActiva(i)}
                      className={ENTRADA}
                    />
                    {i === filaActiva && i < cuantos - 1 && (m.salario || m.comision) && (
                      <button
                        type="button"
                        onClick={() => copiarATodos(i)}
                        className="col-start-2 col-end-4 min-h-9 justify-self-start text-[0.85rem] font-semibold text-marca-texto underline"
                      >
                        Copiar este mes a los siguientes
                      </button>
                    )}
                  </div>
                ))}
                <p className="pt-1 text-[0.85rem] leading-relaxed text-ink-soft">
                  {tiempo && tiempo.anios === 0
                    ? `Trabajó menos de un año: cuentan los ${cuantos} ${cuantos === 1 ? 'mes' : 'meses'} completos.`
                    : 'Los 12 meses del último año, del más viejo al más reciente.'}{' '}
                  Montos {enPeriodo}.
                </p>
              </div>
            )}
            {pagaIndemnizacion && (
              <label className="flex cursor-pointer items-start gap-3 text-[1rem]">
                <input
                  type="checkbox"
                  checked={preavisado}
                  onChange={(e) => setPreavisado(e.target.checked)}
                  className="mt-1 size-5 shrink-0 accent-[var(--color-marca)]"
                />
                <span>
                  La empresa le dio el preaviso
                  <span className="block text-[0.88rem] text-ink-soft">Le avisó con tiempo y siguió trabajando esos días: el preaviso no se paga.</span>
                </span>
              </label>
            )}
            <fieldset className="space-y-2">
              <legend className="text-[1rem] font-semibold">¿Tomó las vacaciones del último año?</legend>
              <div className="flex gap-3">
                {([['Sí', true], ['No', false]] as const).map(([texto, valor]) => (
                  <label
                    key={texto}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-5 text-[1rem] ${
                      tomoVacaciones === valor ? 'border-marca bg-papel font-semibold' : 'border-pista/80 bg-card'
                    }`}
                  >
                    <input
                      type="radio"
                      name="calc-vacaciones"
                      checked={tomoVacaciones === valor}
                      onChange={() => setTomoVacaciones(valor)}
                      className="size-5 accent-[var(--color-marca)]"
                    />
                    {texto}
                  </label>
                ))}
              </div>
              <p className="text-[0.88rem] leading-relaxed text-ink-soft">
                Si las tomó, se pagan las del año en curso. Si no, las del último año: 14 días (18 con 5 años o más).
              </p>
            </fieldset>
            <label className="flex cursor-pointer items-start gap-3 text-[1rem]">
              <input
                type="checkbox"
                checked={navidadPagada}
                onChange={(e) => setNavidadPagada(e.target.checked)}
                className="mt-1 size-5 shrink-0 accent-[var(--color-marca)]"
              />
              Ya le pagaron la regalía pascual de este año
            </label>
            <p className="text-[0.88rem] leading-relaxed text-ink-soft">
              No sume las horas extra: el Código no las cuenta para estos cálculos (arts. 85 y 219).
            </p>
            {/* lo que casi nadie necesita: la jornada intermitente */}
            <details className="rounded-xl border border-papel-borde bg-background px-4 py-2">
              <summary className="min-h-10 cursor-pointer content-center font-semibold text-marca-texto">Más opciones</summary>
              <label className="mt-2 mb-2 flex cursor-pointer items-start gap-3 text-[1rem]">
                <input
                  type="checkbox"
                  checked={jornada === 'intermitente'}
                  onChange={(e) => setJornada(e.target.checked ? 'intermitente' : 'ordinaria')}
                  className="mt-1 size-5 shrink-0 accent-[var(--color-marca)]"
                />
                <span>
                  Trabaja en jornada intermitente
                  <span className="block text-[0.88rem] leading-relaxed text-ink-soft">
                    Trabajos que no son continuos, con tiempos de espera: el salario diario se saca entre 26 días en vez de
                    23.83. La jornada ordinaria, la de casi todos, es de hasta 8 horas al día y 44 a la semana (art. 147).
                  </span>
                </span>
              </label>
            </details>
          </form>

          {/* el resultado */}
          <section aria-live="polite" aria-label="Resultado" className="rounded-2xl border border-papel-borde bg-papel p-5 md:p-7">
            {!calculo ? (
              <p className="py-10 text-center text-[1.05rem] text-ink-soft">
                {fechasAlReves
                  ? 'El último día de trabajo debe ser después de la fecha en que empezó.'
                  : 'Ponga las dos fechas y el salario para ver el cálculo.'}
              </p>
            ) : (
              <div className="space-y-5">
                <dl className="grid gap-x-6 gap-y-2 text-[0.98rem] sm:grid-cols-2">
                  <div>
                    <dt className="text-ink-soft">Tiempo trabajado</dt>
                    <dd className="font-bold">{tiempoBonito(calculo.tiempo)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">Salario promedio mensual (art. 85)</dt>
                    <dd className="font-bold">{pesos(calculo.mensual)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">Salario promedio diario</dt>
                    <dd className="font-bold">{pesos(calculo.diario)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">Suma de los salarios</dt>
                    <dd className="font-bold">{pesos(calculo.suma)}</dd>
                  </div>
                </dl>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[0.98rem]">
                    <thead>
                      <tr className="border-b border-regla text-[0.85rem] text-ink-soft">
                        <th className="py-2 pr-3 font-semibold">Concepto</th>
                        <th className="py-2 text-right font-semibold">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calculo.filas.map((f) => (
                        <tr key={f.concepto} className="border-b border-papel-borde">
                          <td className="py-2.5 pr-3">
                            {f.concepto}
                            {/* los días van debajo y no en otra columna: así la tabla cabe en el celular */}
                            <span className="block text-[0.85rem] text-ink-soft">
                              {f.dias} · {f.articulo}
                            </span>
                          </td>
                          <td className="py-2.5 text-right align-top whitespace-nowrap tabular-nums">{pesos(f.monto)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-b border-papel-borde">
                        <td className="py-2.5 pr-3 text-ink-soft">Subtotal, sin la regalía</td>
                        <td className="py-2.5 text-right whitespace-nowrap tabular-nums text-ink-soft">{pesos(calculo.subtotal)}</td>
                      </tr>
                      <tr>
                        <td className="pt-4 text-[1.1rem] font-bold">Total</td>
                        <td className="pt-4 text-right font-heading text-[1.3rem] font-semibold sm:text-[1.6rem] whitespace-nowrap text-marca-texto tabular-nums">
                          {pesos(calculo.total)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <ul className="list-disc space-y-1.5 pl-5 text-[0.9rem] leading-relaxed text-ink-soft">
                  {tomoVacaciones === null && (
                    <li className="font-semibold text-aviso-texto">
                      Se supuso que ya tomó las vacaciones del último año. Si no las tomó, marque «No» arriba: cambian.
                    </li>
                  )}
                  {calculo.notasMotivo.map((n) => <li key={n}>{n}</li>)}
                  {calculo.pagaIndemnizacion && calculo.sinPreaviso && <li>Con menos de 3 meses de trabajo no corresponden preaviso ni cesantía (arts. 76 y 80).</li>}
                  {calculo.pagaIndemnizacion && (
                    <li>
                      El preaviso y la cesantía se pagan dentro de 10 días. Si no, el empleador debe además un día de salario
                      ({pesos(calculo.diario)}) por cada día de retraso (art. 86).
                    </li>
                  )}
                  <li>
                    Las vacaciones se pagan con el último salario del mes ({pesos(calculo.diarioUltimo)} por día); lo demás, con el
                    promedio. El tiempo incluye el último día de trabajo.
                  </li>
                  <li>
                    La regalía pascual (salario de Navidad) no puede pasar de cinco salarios mínimos (art. 219). ¿Solo la
                    regalía? Use la{' '}
                    <a href="/calculadora-regalia-pascual" className="font-semibold text-marca-texto underline">calculadora de regalía pascual</a>.
                  </li>
                  <li>
                    {calculo.motivo === 'desahucio'
                      ? 'No incluye la indemnización del art. 95 (hasta 6 meses de salario, solo si un tribunal declara injustificado un despido) ni la participación en los beneficios de la empresa.'
                      : 'No incluye la participación en los beneficios de la empresa.'}
                  </li>
                </ul>
                {calculo.posibles.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-dashed border-regla bg-card p-4">
                    <p className="text-[0.85rem] font-bold tracking-[0.1em] text-ink-soft">POSIBLE, NO ESTÁ SUMADO AL TOTAL</p>
                    {calculo.posibles.map((p) => (
                      <div key={p.concepto} className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-bold">{p.concepto}</p>
                          <p className="text-[0.88rem] leading-relaxed text-ink-soft">{p.articulo} · {p.texto}</p>
                        </div>
                        <p className="shrink-0 tabular-nums whitespace-nowrap">{p.monto > 0 ? (calculo.motivo === 'injustificado' || calculo.motivo === 'dimision_justificada' ? 'hasta ' : '') + pesos(p.monto) : ''}</p>
                      </div>
                    ))}
                  </div>
                )}
                <p className="border-t border-papel-borde pt-4 text-[0.85rem] text-ink-soft">
                  Cálculo orientativo con el mismo método de la calculadora del Ministerio de Trabajo (no es un servicio del
                  Ministerio). No sustituye la asesoría de un abogado.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* para el abogado que llega buscando la calculadora */}
        <section className="mt-12 flex flex-col items-start justify-between gap-5 rounded-2xl bg-panel px-7 py-8 text-sobre-panel md:flex-row md:items-center md:px-10">
          <div className="max-w-[620px] space-y-2">
            <h2 className="font-heading text-[1.6rem] leading-tight font-medium">¿Es abogado?</h2>
            <p className="text-[1.02rem] text-nav">
              {NOMBRE_APP} hace este cálculo dentro de la conversación, le busca las sentencias de la Suprema Corte sobre el
              caso y le redacta el escrito en Word.
            </p>
            <p className="text-[0.9rem] text-nav"><AvisoTerminos /></p>
          </div>
          <EmpieceGratis className="shrink-0 rounded-lg bg-card px-6 py-4 text-[1.05rem] font-bold text-marca-texto hover:bg-background">
            Pruébelo 5 días gratis
          </EmpieceGratis>
        </section>

        {/* la explicación: para quien quiere entender el cálculo, y para que Google sepa de qué trata la página */}
        <article className="lectura mt-14 max-w-[760px] text-[1.02rem] [&_h2]:mt-10 [&_h2]:text-[1.45rem] [&_h3]:mt-6 [&_h3]:text-[1.15rem]">
          <h2>Cómo se calculan las prestaciones laborales en República Dominicana</h2>
          <p>
            Cuando el empleador termina un contrato por tiempo indefinido sin una causa justificada (desahucio o despido
            injustificado), el trabajador tiene derecho al preaviso y al auxilio de cesantía, además de las vacaciones que
            no disfrutó y la parte que le toca de la regalía pascual. Todo se calcula a partir del salario diario.
          </p>
          <p>
            Esta calculadora usa el mismo método de la calculadora del Ministerio de Trabajo: los mismos datos, los mismos
            factores y el mismo redondeo. El tiempo trabajado se cuenta en años, meses y días, con el último día de trabajo
            incluido.
          </p>
          <h3>Qué salario se usa (art. 85)</h3>
          <p>
            El promedio de lo que el trabajador ganó en el último año del contrato, salario y comisiones, mes por mes: se
            suman los 12 meses y se divide entre 12. Si trabajó menos de un año, se suman los meses completos que trabajó y
            se divide entre esos meses. Las horas extra no se suman.
          </p>
          <h3>Salario diario</h3>
          <p>
            Es el salario promedio dividido entre 23.83 si cobra al mes, entre 11.91 si cobra por quincena y entre 5.5 si
            cobra por semana. En jornada intermitente, entre 26, 13 y 6. Para llevarlo al mes, la quincena se multiplica por
            2 y la semana por 4.3333.
          </p>
          <h3>Preaviso (art. 76)</h3>
          <p>
            Con 3 meses de trabajo o más, 7 días de salario; con 6 meses o más, 14 días; con un año o más, 28 días. Si la
            empresa le dio el preaviso y el trabajador siguió trabajando esos días, no se paga.
          </p>
          <h3>Auxilio de cesantía (art. 80)</h3>
          <p>
            De uno a cinco años, 21 días por cada año; con cinco años o más, 23 días por cada año. Lo que pasa de los años
            completos suma 6 días si son 3 meses o más, y 13 días si son 6 meses o más. Lo trabajado antes del 17 de junio
            de 1992, cuando entró en vigor el Código actual, se paga a 15 días por año, como decía el Código anterior.
          </p>
          <h3>Vacaciones (arts. 177, 180 y 182)</h3>
          <p>
            Si el trabajador no tomó las vacaciones del último año, se pagan: 14 días, o 18 con cinco años o más de trabajo.
            Si ya las tomó, se pagan las del año en curso con la escala del art. 180: con 5 meses, 6 días; con 6, 7 días; y
            así hasta 12 días con 11 meses. Se pagan con el último salario del mes.
          </p>
          <h3>Regalía pascual o salario de Navidad (arts. 219 y 220)</h3>
          <p>
            La regalía pascual, que el Código llama salario de Navidad, es la duodécima parte del salario del año. Si el
            contrato termina antes de diciembre, se paga la parte de los meses y días trabajados en el año, con el salario
            promedio.
          </p>
          <h3>Según el motivo de salida</h3>
          <ul>
            <li><strong>Desahucio</strong> (la empresa termina el contrato sin alegar falta): preaviso, cesantía, vacaciones y regalía (arts. 75, 76 y 80).</li>
            <li><strong>Despido injustificado</strong> (la empresa no prueba la falta): lo mismo, y un tribunal puede sumar hasta 6 meses de salario (art. 95).</li>
            <li><strong>Despido justificado</strong> (la falta del art. 88 se probó): solo vacaciones y regalía.</li>
            <li><strong>Dimisión justificada</strong> (el trabajador se va por una falta de la empresa del art. 97 y la prueba): las mismas indemnizaciones del despido injustificado (art. 101).</li>
            <li><strong>Dimisión injustificada</strong>: solo vacaciones y regalía, y el trabajador puede deber el preaviso a la empresa (art. 102).</li>
            <li><strong>Renuncia</strong> sin culpar a la empresa: solo vacaciones y regalía; si no dio el preaviso, puede deberlo (art. 79).</li>
            <li><strong>Abandono</strong> (faltar dos días seguidos o dos en un mes sin permiso): es causa de despido (art. 88, ord. 11), pero la empresa debe comunicar el despido en 48 horas (art. 91); si no, se reputa sin justa causa (art. 93).</li>
            <li><strong>Mutuo acuerdo</strong>: termina sin responsabilidad para nadie (art. 68); solo vacaciones y regalía, salvo que acuerden otra cosa.</li>
          </ul>
          <p>
            La regalía pascual se paga sea cual sea el motivo de salida (art. 220).
          </p>
          <h3>Cuándo cambia el cálculo</h3>
          <p>
            Este cálculo es para contratos por tiempo indefinido. Si el contrato era por cierto tiempo o para una obra, o
            si el caso está en un tribunal, el monto puede ser otro: consulte a un abogado.
          </p>
        </article>
        <PreguntasFrecuentes pagina="calculadora-prestaciones-laborales" />
      </main>
      <PiePublico />
    </div>
  )
}
