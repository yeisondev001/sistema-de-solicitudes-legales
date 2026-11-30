/**
 * Prestaciones laborales para la calculadora pública, con el MISMO método de la calculadora oficial del Ministerio de
 * Trabajo (calculo.mt.gob.do): mismos datos, mismos factores, mismas escalas y mismo redondeo, para que el resultado
 * coincida al centavo con el del Ministerio. Lo único propio es el motivo de salida (qué corresponde en cada caso).
 * jurisprudencia/prestaciones.py (la que usa Papiniano por dentro) sigue las mismas reglas: si cambia una, cambiar la
 * otra. Aquí se calcula en el navegador, sin llamar al servidor.
 *
 *   tiempo      años, meses y días entre la entrada y la salida, contados como el Ministerio
 *   salarios    los del último año, mes por mes, con sus comisiones (con menos de un año, los meses que trabajó);
 *               el promedio es la suma entre 12 (o entre los meses trabajados) (art. 85)
 *   factores    salario diario = salario del período ÷ 23.83 (mes), 11.91 (quincena), 5.5 (semana) o 1 (día); en
 *               jornada intermitente, ÷ 26, 13, 6 o 1. Al mes: × 1, 2, 4.3333 o 23.83 (26 si es intermitente)
 *   preaviso   76    meses completos: 3 o más, 7 días; 6 o más, 14; 12 o más, 28. Cero si la empresa ya le dio el preaviso
 *   cesantía   80    1 a 5 años: 21 días por año; 5 años o más: 23 por año; la fracción de 3 meses o más suma 6 días,
 *                    y la de 6 meses o más, 13. Lo trabajado antes del 17 de junio de 1992 (el Código anterior): 15 días
 *                    por año
 *   vacaciones 177, 180, 182   si no tomó las del último año: 14 días (18 con 5 años o más; menos de un año, la escala
 *                    del art. 180). Si ya las tomó: la escala del art. 180 sobre los meses del año en curso (5 meses: 6
 *                    días … 11 meses: 12). Se pagan con el último salario del mes
 *   Navidad    219, 220   el promedio mensual por los meses y días trabajados en el año calendario, entre 12
 *
 * Según cómo terminó el contrato (verificado contra el Código de Trabajo, leyes/codigo-de-trabajo.pdf):
 *   desahucio del empleador (arts. 75 y 80)         preaviso + cesantía + vacaciones + Navidad
 *   despido injustificado (art. 95)                 lo mismo, y un tribunal puede sumar los salarios desde la demanda
 *                                                   hasta la sentencia, sin pasar de 6 meses (art. 95, ord. 3)
 *   dimisión justificada (arts. 97 y 101)           las mismas indemnizaciones del art. 95
 *   despido justificado (arts. 87 y 88)             solo vacaciones y Navidad
 *   dimisión injustificada (art. 102)               solo vacaciones y Navidad; el trabajador puede deber el preaviso
 *   renuncia sin causa (desahucio del trabajador)   solo vacaciones y Navidad; si no avisa, deberá el preaviso (art. 79)
 *   abandono (art. 88, ord. 11)                     faltar 2 días seguidos o 2 en un mes sin permiso es causa de despido:
 *                                                   solo vacaciones y Navidad, pero si el empleador no comunica el despido
 *                                                   en 48 horas (art. 91) se reputa sin justa causa (arts. 93 y 95)
 *   mutuo acuerdo (art. 68, ord. 1)                 termina sin responsabilidad: solo vacaciones y Navidad
 *   Navidad se paga «sea cual fuere la causa de la resolución» (art. 220).
 */

export type Motivo =
  | 'desahucio'
  | 'injustificado'
  | 'justificado'
  | 'dimision_justificada'
  | 'dimision_injustificada'
  | 'renuncia'
  | 'abandono'
  | 'mutuo_acuerdo'

export const MOTIVOS: { valor: Motivo; texto: string; ayuda: string }[] = [
  {
    valor: 'desahucio',
    texto: 'La empresa terminó el contrato sin acusar al trabajador de nada',
    ayuda: 'Se llama desahucio: la empresa decide terminar el contrato sin alegar ninguna falta. Es el caso más común.',
  },
  {
    valor: 'injustificado',
    texto: 'La empresa lo despidió por una falta que no se pudo probar',
    ayuda: 'Despido injustificado: la empresa dijo que hubo una falta (por ejemplo, ausencias o robo), pero no logró demostrarla.',
  },
  {
    valor: 'justificado',
    texto: 'La empresa lo despidió por una falta que sí se probó',
    ayuda: 'Despido justificado: la falta está en la lista del art. 88 y la empresa la demostró. Es lo que decide, al final, un tribunal.',
  },
  {
    valor: 'dimision_justificada',
    texto: 'El trabajador renunció por una falta de la empresa (por ejemplo, no pagarle)',
    ayuda: 'Dimisión justificada: el trabajador se va por una causa del art. 97, como falta de pago del salario, y la prueba.',
  },
  {
    valor: 'dimision_injustificada',
    texto: 'El trabajador renunció culpando a la empresa, pero no pudo probarlo',
    ayuda: 'Dimisión injustificada: el trabajador alegó una causa del art. 97, pero un tribunal decide que no la demostró.',
  },
  {
    valor: 'renuncia',
    texto: 'El trabajador renunció por su cuenta, sin culpar a la empresa',
    ayuda: 'Renuncia sin causa: el trabajador decide irse sin alegar ninguna falta de la empresa.',
  },
  {
    valor: 'abandono',
    texto: 'El trabajador dejó de ir al trabajo (abandono)',
    ayuda: 'Faltar dos días seguidos, o dos días en un mismo mes, sin permiso y sin avisar la causa es motivo de despido (art. 88, ordinal 11). El contrato no termina solo: la empresa tiene que despedirlo y comunicarlo.',
  },
  {
    valor: 'mutuo_acuerdo',
    texto: 'La empresa y el trabajador acordaron terminar el contrato',
    ayuda: 'Mutuo acuerdo: el contrato termina sin responsabilidad para ninguna de las dos partes (art. 68, ordinal 1).',
  },
]

export const DIAS_MES = 23.83

export type Periodo = 'mes' | 'quincena' | 'semana' | 'dia'
/** Ordinaria: hasta 8 horas al día y 44 a la semana (art. 147). Intermitente: la de los trabajos intermitentes */
export type Jornada = 'ordinaria' | 'intermitente'

// los factores de la calculadora del Ministerio
const DIVISOR: Record<Jornada, Record<Periodo, number>> = {
  ordinaria: { mes: 23.83, quincena: 11.91, semana: 5.5, dia: 1 },
  intermitente: { mes: 26, quincena: 13, semana: 6, dia: 1 },
}
const AL_MES: Record<Periodo, number> = { mes: 1, quincena: 2, semana: 4.3333, dia: 0 } // «dia»: los días del mes
const DIAS_DEL_MES: Record<Jornada, number> = { ordinaria: 23.83, intermitente: 26 }

/** Lo que cobró en un mes: salario y comisiones, en el período en que cobra */
export interface MesSalario {
  salario: number
  comision: number
}

export interface Datos {
  entrada: string // AAAA-MM-DD
  salida: string // AAAA-MM-DD
  periodo: Periodo
  jornada: Jornada
  /** los salarios de los meses que cuentan (ver filasDeSalario), del más viejo al más reciente */
  salarios: MesSalario[]
  /** la empresa le dio el preaviso (le avisó con el tiempo del art. 76): no se paga */
  preavisado: boolean
  /** ya tomó las vacaciones del último año */
  tomoVacaciones: boolean
  /** ya le pagaron la regalía pascual de este año */
  navidadPagada: boolean
  motivo?: Motivo // cómo terminó el contrato; sin ponerlo, desahucio
}

export interface Fila {
  concepto: string
  articulo: string
  dias: string
  monto: number
}

export interface Tiempo {
  anios: number
  meses: number
  dias: number
}

export interface Calculo {
  tiempo: Tiempo
  /** la suma de los salarios y comisiones de los meses que cuentan */
  suma: number
  /** el salario promedio, al mes (art. 85) */
  mensual: number
  /** el salario promedio, por día: la base del preaviso y la cesantía */
  diario: number
  /** el último salario del mes, por día: la base de las vacaciones */
  diarioUltimo: number
  filas: Fila[]
  /** preaviso, cesantía y vacaciones, sin la regalía */
  subtotal: number
  total: number
  sinPreaviso: boolean // menos de 3 meses
  motivo: Motivo
  /** lo que este motivo explica: por qué no corresponde algo, plazos y riesgos */
  notasMotivo: string[]
  /** montos posibles que NO suman al total (dependen de un tribunal o de lo que el trabajador deba) */
  posibles: { concepto: string; articulo: string; texto: string; monto: number }[]
  /** preaviso y cesantía corresponden al trabajador con este motivo */
  pagaIndemnizacion: boolean
}

const fecha = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d))
}

/** Los días del mes (1 a 12), como los cuenta el Ministerio (bisiesto: el año divisible entre 4) */
function diasDelMes(mes: number, anio: number) {
  if (mes === 2) return anio % 4 === 0 ? 29 : 28
  return [4, 6, 9, 11].includes(mes) ? 30 : 31
}

/** Años, meses y días entre dos fechas, contados igual que en la calculadora del Ministerio */
function diferencia(a: Date, b: Date): Tiempo {
  const anioA = a.getUTCFullYear()
  const mesA = a.getUTCMonth()
  const diaA = a.getUTCDate()
  let anioB = b.getUTCFullYear()
  let mesB = b.getUTCMonth()
  let diaB = b.getUTCDate()
  if (diaB < diaA) {
    diaB += diasDelMes(mesA + 1, anioB)
    mesB -= 1
  }
  if (mesB < mesA) {
    mesB += 12
    anioB -= 1
  }
  return { anios: anioB - anioA, meses: mesB - mesA, dias: diaB - diaA }
}

/** El día después de la salida: el Ministerio cuenta el día de la salida como trabajado */
function finDe(salida: string) {
  const f = fecha(salida)
  return new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate() + 1))
}

/** Tiempo trabajado, con el día de la salida incluido; null si las fechas faltan o están al revés */
export function tiempoEntre(entrada: string, salida: string): Tiempo | null {
  if (!entrada || !salida || salida < entrada) return null
  return diferencia(fecha(entrada), finDe(salida))
}

/** Cuántos meses de salario cuentan para el promedio: los 12 del último año, o los meses completos que trabajó */
export function filasDeSalario(t: Tiempo) {
  return t.anios > 0 ? 12 : Math.max(1, t.meses)
}

/** El nombre de cada mes que cuenta («nov. 2025»), del más viejo al más reciente (el último es el de la salida) */
export function mesesDeSalario(salida: string, cuantos: number) {
  const f = fecha(salida)
  return Array.from({ length: cuantos }, (_, i) => {
    const d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() - (cuantos - 1 - i), 1))
    return d.toLocaleDateString('es-DO', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  })
}

/** La misma fecha n meses después (el 31 de enero + 1 mes es el 28 o 29 de febrero) */
function sumarMeses(f: Date, n: number) {
  const total = f.getUTCMonth() + n
  const anio = f.getUTCFullYear() + Math.floor(total / 12)
  const mes = ((total % 12) + 12) % 12
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return new Date(Date.UTC(anio, mes, Math.min(f.getUTCDate(), ultimo)))
}

/** Tiempo trabajado en meses: los meses completos más los días que sobran, a 30 por mes (lo usa la calculadora de
 *  regalía, que no cambia con el método del Ministerio) */
export function mesesEntre(entrada: string, salida: string) {
  const a = fecha(entrada)
  const b = fecha(salida)
  if (!(b > a)) return 0
  let meses = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth())
  if (sumarMeses(a, meses) > b) meses--
  const dias = (b.getTime() - sumarMeses(a, meses).getTime()) / 86_400_000
  return meses + dias / 30
}

/** El salario del período, al mes (lo usa la calculadora de regalía) */
export function mensualDe(salario: number, periodo: Periodo) {
  return periodo === 'quincena' ? salario * 2 : periodo === 'semana' ? salario * 4.33 : periodo === 'dia' ? salario * DIAS_MES : salario
}

const centavos = (x: number) => Math.round(x * 100) / 100

/** Días de vacaciones con la escala del art. 180 (5 meses: 6 días … 11 meses: 12) */
function escalaVacaciones(meses: number) {
  return meses >= 5 ? Math.min(meses, 11) + 1 : 0
}

/** Cesantía en días: lo de antes del 17 de junio de 1992 a 15 días por año (Código anterior) y lo de después con el art. 80 */
function diasDeCesantia(entrada: Date, salida: Date, t: Tiempo) {
  const codigoNuevo = new Date(Date.UTC(1992, 5, 17))
  let antes = 0
  let despues: Tiempo = t
  if (entrada < codigoNuevo) {
    const viejo = diferencia(entrada, codigoNuevo)
    despues = diferencia(codigoNuevo, salida)
    if (viejo.anios > 0) antes = 15 * viejo.anios
    if (viejo.dias + despues.dias >= 30) despues.meses += 1
    if (despues.meses + viejo.meses >= 12) {
      despues.meses = despues.meses + viejo.meses - 12
      despues.anios += 1
    }
  }
  let nuevo = despues.anios >= 5 ? 23 * despues.anios : despues.anios >= 1 ? 21 * despues.anios : 0
  nuevo += despues.meses >= 6 ? 13 : despues.meses >= 3 ? 6 : 0
  return { antes, nuevo }
}

/** null si faltan datos o no cuadran */
export function calcular(d: Datos): Calculo | null {
  const tiempo = tiempoEntre(d.entrada, d.salida)
  if (!tiempo) return null
  const cuantos = filasDeSalario(tiempo)
  const meses = d.salarios.slice(-cuantos)
  // un mes sin salario no cuenta, aunque tenga comisión (así lo hace el Ministerio)
  const totales = meses.map((m) => (m.salario > 0 ? m.salario + (m.comision || 0) : 0))
  const suma = totales.reduce((s, x) => s + x, 0)
  if (!(suma > 0)) return null

  const promedioPeriodo = suma / cuantos
  const divisor = DIVISOR[d.jornada][d.periodo]
  const diasMes = DIAS_DEL_MES[d.jornada]
  const mensual = promedioPeriodo * (d.periodo === 'dia' ? diasMes : AL_MES[d.periodo])
  const diario = promedioPeriodo / divisor
  const ultimo = totales[totales.length - 1] ?? 0
  const diarioUltimo = ultimo / divisor
  const mesesTotales = tiempo.anios * 12 + tiempo.meses

  const motivo: Motivo = d.motivo ?? 'desahucio'
  // el trabajador cobra preaviso y cesantía cuando termina por el empleador sin causa probada o por una dimisión justificada
  const pagaIndemnizacion = motivo === 'desahucio' || motivo === 'injustificado' || motivo === 'dimision_justificada'

  const diasPreaviso = mesesTotales >= 12 ? 28 : mesesTotales >= 6 ? 14 : mesesTotales >= 3 ? 7 : 0
  const preavisoTeorico = centavos(diasPreaviso * diario)
  const cesantiaDias = diasDeCesantia(fecha(d.entrada), finDe(d.salida), tiempo)
  const cesantiaTeorica = centavos(cesantiaDias.antes * diario) + centavos(cesantiaDias.nuevo * diario)
  const preaviso = pagaIndemnizacion && !d.preavisado ? preavisoTeorico : 0
  const cesantiaAntes = pagaIndemnizacion ? centavos(cesantiaDias.antes * diario) : 0
  const cesantia = pagaIndemnizacion ? centavos(cesantiaDias.nuevo * diario) : 0

  // vacaciones: si ya tomó las del último año, la proporción del año en curso; si no, las del último año
  const diasVacaciones = d.tomoVacaciones
    ? escalaVacaciones(tiempo.meses)
    : mesesTotales >= 60
      ? 18
      : mesesTotales >= 12
        ? 14
        : escalaVacaciones(mesesTotales)
  const vacaciones = centavos(diasVacaciones * diarioUltimo)

  // Navidad: desde el 1 de enero del año de la salida (o desde la entrada, si entró ese año). Como el Ministerio, cuenta
  // hasta el día después de la salida
  const salida = finDe(d.salida)
  const entrada = fecha(d.entrada)
  const desde =
    entrada.getUTCFullYear() !== salida.getUTCFullYear()
      ? salida.getUTCDate() === 1 && salida.getUTCMonth() === 0
        ? entrada
        : new Date(Date.UTC(salida.getUTCFullYear(), 0, 1))
      : entrada
  const enElAnio = diferencia(desde, salida)
  const navidad = d.navidadPagada
    ? 0
    : enElAnio.anios > 0
      ? mensual
      : (enElAnio.meses * mensual +
          enElAnio.dias * (diasMes / diasDelMes(salida.getUTCMonth() + 1, salida.getUTCFullYear())) * diario) /
        12

  const base = motivo === 'injustificado' ? 'art. 95' : motivo === 'dimision_justificada' ? 'art. 101' : null
  const noCorresponde = (articulo: string) => ({ dias: 'no corresponde', articulo })
  const notasMotivo: string[] = []
  const posibles: Calculo['posibles'] = []
  if (motivo === 'injustificado' || motivo === 'dimision_justificada') {
    posibles.push({
      concepto: 'Salarios desde la demanda hasta la sentencia',
      articulo: 'art. 95, ord. 3',
      texto: 'Si el caso llega a un tribunal y el empleador no prueba la causa, se suma el salario de ese tiempo, hasta un máximo de 6 meses.',
      monto: 6 * mensual,
    })
  }
  if (motivo === 'justificado')
    notasMotivo.push(
      'Con un despido justificado no corresponden preaviso ni cesantía. Pero la causa debe estar en el art. 88 y la prueba la tiene el empleador: si no la prueba, el despido es injustificado y sí se paga (arts. 87 y 95).',
    )
  if (motivo === 'dimision_justificada')
    notasMotivo.push(
      'Para que la dimisión sea justificada, la causa debe estar en el art. 97, se debe renunciar dentro de 15 días de que nació el derecho (art. 98) y comunicarla en 48 horas al empleador y al Departamento de Trabajo (art. 100). Si un tribunal la declara justificada, corresponden las mismas indemnizaciones del art. 95 (art. 101).',
    )
  if (motivo === 'dimision_injustificada') {
    notasMotivo.push('Con una dimisión injustificada no corresponden preaviso ni cesantía.')
    posibles.push({
      concepto: 'Lo que el trabajador puede deber al empleador',
      articulo: 'art. 102',
      texto: 'Si un tribunal declara injustificada la dimisión, condena al trabajador a pagar al empleador una indemnización igual al preaviso.',
      monto: preavisoTeorico,
    })
  }
  if (motivo === 'renuncia') {
    notasMotivo.push(
      'Quien renuncia sin causa no cobra preaviso ni cesantía: la cesantía es solo cuando el empleador ejerce el desahucio (art. 80).',
    )
    posibles.push({
      concepto: 'Si no dio el preaviso',
      articulo: 'arts. 75 a 79',
      texto: 'Quien renuncia debe avisar con el mismo plazo del preaviso; si no, el empleador puede reclamarle una indemnización equivalente.',
      monto: preavisoTeorico,
    })
  }
  if (motivo === 'abandono') {
    notasMotivo.push(
      'Faltar sin permiso dos días seguidos, o dos días en un mismo mes, es causa de despido justificado (art. 88, ord. 11): no corresponden preaviso ni cesantía.',
      'Pero el contrato no termina solo: el empleador debe despedir y comunicar el despido, con su causa, en 48 horas al trabajador y al Departamento de Trabajo (art. 91). Si no lo comunica a tiempo, el despido se reputa sin justa causa (art. 93).',
      'Si el trabajador tuvo una causa justa para faltar, debía avisarla al empleador dentro de 24 horas (art. 58).',
    )
    if (preavisoTeorico + cesantiaTeorica > 0)
      posibles.push({
        concepto: 'Si la empresa no comunicó el despido en 48 horas',
        articulo: 'arts. 91, 93 y 95',
        texto: 'El despido se reputa sin justa causa: corresponden el preaviso y la cesantía, y un tribunal puede sumar los salarios desde la demanda hasta la sentencia, hasta 6 meses.',
        monto: preavisoTeorico + cesantiaTeorica,
      })
  }
  if (motivo === 'mutuo_acuerdo')
    notasMotivo.push(
      'Por mutuo acuerdo el contrato termina sin responsabilidad para ninguna de las partes (art. 68, ord. 1): no corresponden preaviso ni cesantía, salvo que el acuerdo diga otra cosa. Las vacaciones no disfrutadas (art. 182) y la regalía pascual (art. 220) sí se pagan.',
    )

  const filas: Fila[] = [
    {
      concepto: 'Preaviso',
      ...(!pagaIndemnizacion
        ? noCorresponde('art. 76')
        : {
            articulo: base ? `${base} (remite al art. 76)` : 'art. 76',
            dias: d.preavisado ? 'ya se lo dieron' : `${diasPreaviso} días`,
          }),
      monto: preaviso,
    },
  ]
  if (cesantiaDias.antes > 0)
    filas.push({
      concepto: 'Auxilio de cesantía, antes de junio de 1992',
      ...(pagaIndemnizacion ? { articulo: 'Código de Trabajo anterior', dias: `${cesantiaDias.antes} días` } : noCorresponde('art. 80')),
      monto: cesantiaAntes,
    })
  filas.push(
    {
      concepto: cesantiaDias.antes > 0 ? 'Auxilio de cesantía, desde junio de 1992' : 'Auxilio de cesantía',
      ...(pagaIndemnizacion ? { articulo: base ? `${base} (remite al art. 80)` : 'art. 80', dias: `${cesantiaDias.nuevo} días` } : noCorresponde('art. 80')),
      monto: cesantia,
    },
    {
      concepto: d.tomoVacaciones ? 'Vacaciones del año en curso' : 'Vacaciones no disfrutadas',
      articulo: 'arts. 177, 180 y 182',
      dias: `${diasVacaciones} días`,
      monto: vacaciones,
    },
    {
      concepto: 'Regalía pascual (salario de Navidad)',
      articulo: 'arts. 219 y 220',
      dias: d.navidadPagada ? 'ya se la pagaron' : enElAnio.anios > 0 ? 'el año completo' : tiempoBonito(enElAnio),
      monto: navidad,
    },
  )
  const subtotal = preaviso + cesantiaAntes + cesantia + vacaciones
  return {
    tiempo,
    suma,
    mensual,
    diario,
    diarioUltimo,
    filas,
    subtotal,
    total: subtotal + navidad,
    sinPreaviso: mesesTotales < 3,
    motivo,
    notasMotivo,
    posibles,
    pagaIndemnizacion,
  }
}

export const pesos = (x: number) =>
  'RD$ ' + x.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** «2 años, 7 meses y 14 días» */
export function tiempoBonito(t: Tiempo) {
  const partes = [
    t.anios ? plural(t.anios, 'año', 'años') : '',
    t.meses ? plural(t.meses, 'mes', 'meses') : '',
    t.dias ? plural(t.dias, 'día', 'días') : '',
  ].filter(Boolean)
  if (!partes.length) return '0 días'
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
}
