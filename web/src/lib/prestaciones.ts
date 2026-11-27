/**
 * Prestaciones laborales con las reglas fijas del Código de Trabajo, para la calculadora pública.
 * Son las MISMAS reglas de jurisprudencia/prestaciones.py (la que usa Papiniano por dentro): si cambia una, cambiar
 * la otra. Aquí se calcula en el navegador, sin llamar al servidor.
 *
 *   salario mensual  el PROMEDIO de los salarios del último año, o de la fracción de año que duró (art. 85); sin horas
 *                    extra. Si el salario cambió, cada salario pesa por los días que se ganó
 *   salario diario   salario mensual / 23.83 (el que usa el Ministerio de Trabajo), redondeado a centavos
 *   preaviso   76    3 a 6 meses: 7 días; más de 6 meses hasta 1 año: 14; más de 1 año: 28
 *   cesantía   80    3 a 6 meses: 6 días; 6 meses a 1 año: 13; 1 a 5 años: 21 por año; 5 años o más: 23 por año;
 *                    la fracción de año mayor de 3 meses: 6 días (hasta 6 meses) o 13 (más de 6)
 *   vacaciones 180   escala del art. 180 sobre los meses del año en curso (más de 5 meses: 6 días … más de 11: 12)
 *   Navidad    219   la duodécima parte de lo ganado en el año calendario (con los salarios que de verdad cobró)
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

export type Periodo = 'mes' | 'quincena' | 'semana'

/** Un salario que el trabajador ganó antes del actual, desde una fecha (vacía: desde que entró) */
export interface SalarioAnterior {
  salario: number // en el mismo período (mes, quincena o semana) que el salario actual
  desde: string // AAAA-MM-DD, o '' si lo ganaba desde que entró
}

export interface Datos {
  salario: number // el salario actual (el último), en el período
  periodo: Periodo
  entrada: string // AAAA-MM-DD
  salida: string // AAAA-MM-DD
  tomoVacaciones: boolean // ya disfrutó las vacaciones del año en curso
  motivo?: Motivo // cómo terminó el contrato; sin ponerlo, desahucio
  /** si el salario cambió: desde cuándo gana el actual, y lo que ganaba antes. Sin esto, el salario fue siempre el mismo */
  cambios?: { actualDesde: string; anteriores: SalarioAnterior[] }
}

export interface Fila {
  concepto: string
  articulo: string
  dias: string
  monto: number
}

export interface Calculo {
  /** la base del preaviso, la cesantía y las vacaciones: el promedio mensual del último año (art. 85) */
  mensual: number
  /** el salario actual, al mes (igual a `mensual` si el salario no cambió en el último año) */
  actual: number
  /** el salario cambió dentro del último año: la base es un promedio */
  promediado: boolean
  /** lo ganado en el año calendario hasta la salida (la regalía es su doceava parte, art. 219) */
  ganadoEnElAnio: number
  diario: number
  meses: number // tiempo trabajado, en meses con fracción
  anios: number
  resto: number // meses después de los años cumplidos
  filas: Fila[]
  total: number
  sinPreaviso: boolean // menos de 3 meses
  mesesDelAnio: number
  vacacionesUltimoAnio: number // días del último año cumplido, por si no las disfrutó (arts. 177 y 182)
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

/** La misma fecha n meses después (el 31 de enero + 1 mes es el 28 o 29 de febrero) */
function sumarMeses(f: Date, n: number) {
  const total = f.getUTCMonth() + n
  const anio = f.getUTCFullYear() + Math.floor(total / 12)
  const mes = ((total % 12) + 12) % 12
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return new Date(Date.UTC(anio, mes, Math.min(f.getUTCDate(), ultimo)))
}

/** Tiempo trabajado en meses: los meses completos más los días que sobran, a 30 por mes */
export function mesesEntre(entrada: string, salida: string) {
  const a = fecha(entrada)
  const b = fecha(salida)
  if (!(b > a)) return 0
  let meses = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth())
  if (sumarMeses(a, meses) > b) meses--
  const dias = (b.getTime() - sumarMeses(a, meses).getTime()) / 86_400_000
  return meses + dias / 30
}

function escalaVacaciones(meses: number) {
  for (const [limite, dias] of [[11, 12], [10, 11], [9, 10], [8, 9], [7, 8], [6, 7], [5, 6]])
    if (meses > limite) return dias
  return 0
}

export function mensualDe(salario: number, periodo: Periodo) {
  return periodo === 'quincena' ? salario * 2 : periodo === 'semana' ? salario * 4.33 : salario
}

const DIA = 86_400_000

/** Los tramos del salario, al mes, de la entrada a la salida. Sin cambios, uno solo con el salario actual. Un salario
 *  anterior sin fecha corre desde la entrada; si el primero empieza después de entrar, se supone que ya lo ganaba. */
function tramosDeSalario(d: Datos, actual: number, entrada: Date, salida: Date) {
  const c = d.cambios
  const desdeActual = c?.actualDesde ? fecha(c.actualDesde) : null
  if (!c || !desdeActual || !(desdeActual > entrada) || !(desdeActual < salida)) return [{ desde: entrada, hasta: salida, mensual: actual }]
  const lista = c.anteriores
    .filter((a) => a.salario > 0)
    .map((a) => ({ desde: a.desde ? fecha(a.desde) : entrada, mensual: mensualDe(a.salario, d.periodo) }))
    .filter((a) => a.desde < desdeActual)
  lista.push({ desde: desdeActual, mensual: actual })
  lista.sort((x, y) => x.desde.getTime() - y.desde.getTime())
  if (lista.length === 1) return [{ desde: entrada, hasta: salida, mensual: actual }]
  lista[0].desde = entrada
  return lista.map((t, i) => ({
    desde: t.desde < entrada ? entrada : t.desde,
    hasta: i + 1 < lista.length ? lista[i + 1].desde : salida,
    mensual: t.mensual,
  }))
}

/** El salario mensual promedio entre dos fechas, pesado por los días de cada tramo; null si no hay días */
function promedioEntre(tramos: { desde: Date; hasta: Date; mensual: number }[], a: Date, b: Date) {
  let dias = 0
  let suma = 0
  for (const t of tramos) {
    const d = (Math.min(t.hasta.getTime(), b.getTime()) - Math.max(t.desde.getTime(), a.getTime())) / DIA
    if (d > 0) {
      dias += d
      suma += d * t.mensual
    }
  }
  return dias > 0 ? suma / dias : null
}

/** null si faltan datos o no cuadran */
export function calcular(d: Datos): Calculo | null {
  const actual = mensualDe(d.salario, d.periodo)
  const meses = d.entrada && d.salida ? mesesEntre(d.entrada, d.salida) : 0
  if (!(actual > 0) || !(meses > 0)) return null

  // art. 85: el preaviso y la cesantía se calculan con el promedio de los salarios del último año (o de la fracción
  // de año que duró el contrato). Con el mismo salario todo el año, el promedio es ese salario.
  const tramos = tramosDeSalario(d, actual, fecha(d.entrada), fecha(d.salida))
  const haceUnAnio = sumarMeses(fecha(d.salida), -12)
  const desdeUltimoAnio = haceUnAnio > fecha(d.entrada) ? haceUnAnio : fecha(d.entrada)
  const mensual = Math.round((promedioEntre(tramos, desdeUltimoAnio, fecha(d.salida)) ?? actual) * 100) / 100
  const promediado = Math.abs(mensual - actual) >= 0.01

  const diario = Math.round((mensual / DIAS_MES) * 100) / 100
  const anios = Math.floor(meses / 12)
  const resto = meses - 12 * anios

  let preaviso = 0
  let cesantia = 0
  if (meses >= 3) {
    preaviso = meses <= 6 ? 7 : meses <= 12 ? 14 : 28
    if (meses < 12) cesantia = meses <= 6 ? 6 : 13
    else cesantia = anios * (anios >= 5 ? 23 : 21) + (resto <= 3 ? 0 : resto <= 6 ? 6 : 13)
  }
  const motivo: Motivo = d.motivo ?? 'desahucio'
  // el trabajador cobra preaviso y cesantía cuando termina por el empleador sin causa probada o por una dimisión justificada
  const pagaIndemnizacion = motivo === 'desahucio' || motivo === 'injustificado' || motivo === 'dimision_justificada'
  const preavisoTeorico = preaviso * (Math.round((mensual / DIAS_MES) * 100) / 100)
  const cesantiaTeorica = cesantia * (Math.round((mensual / DIAS_MES) * 100) / 100)
  if (!pagaIndemnizacion) {
    preaviso = 0
    cesantia = 0
  }
  const vacaciones = d.tomoVacaciones ? 0 : escalaVacaciones(meses < 12 ? meses : resto)
  const salida = fecha(d.salida)
  const mesesDelAnio = Math.min(meses, salida.getUTCMonth() + salida.getUTCDate() / 30)
  // art. 219: la regalía es la doceava parte de lo ganado en el año calendario: con los salarios que de verdad cobró
  const primeroDeEnero = new Date(Date.UTC(salida.getUTCFullYear(), 0, 1))
  const desdeEnero = primeroDeEnero > fecha(d.entrada) ? primeroDeEnero : fecha(d.entrada)
  const ganadoEnElAnio = (promedioEntre(tramos, desdeEnero, salida) ?? actual) * mesesDelAnio
  const navidad = ganadoEnElAnio / 12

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
      ...(pagaIndemnizacion ? { articulo: base ? `${base} (remite al art. 76)` : 'art. 76', dias: `${preaviso} días` } : noCorresponde('art. 76')),
      monto: preaviso * diario,
    },
    {
      concepto: 'Auxilio de cesantía',
      ...(pagaIndemnizacion ? { articulo: base ? `${base} (remite al art. 80)` : 'art. 80', dias: `${cesantia} días` } : noCorresponde('art. 80')),
      monto: cesantia * diario,
    },
    { concepto: 'Vacaciones no disfrutadas', articulo: 'arts. 177, 180 y 182', dias: `${vacaciones} días`, monto: vacaciones * diario },
    {
      concepto: 'Regalía pascual (salario de Navidad)',
      articulo: 'arts. 219 y 220',
      dias: promediado
        ? `${pesos(ganadoEnElAnio)} ganados en el año ÷ 12`
        : `${Number(mesesDelAnio.toFixed(1))} de 12 meses`,
      monto: navidad,
    },
  ]
  return {
    mensual,
    actual,
    promediado,
    ganadoEnElAnio,
    diario,
    meses,
    anios,
    resto,
    filas,
    total: filas.reduce((s, f) => s + f.monto, 0),
    sinPreaviso: meses < 3,
    mesesDelAnio,
    vacacionesUltimoAnio: meses >= 12 ? (anios >= 5 ? 18 : 14) : 0,
    motivo,
    notasMotivo,
    posibles,
    pagaIndemnizacion,
  }
}

export const pesos = (x: number) =>
  'RD$ ' + x.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "2 años y 3.5 meses" */
export function tiempoBonito(anios: number, resto: number) {
  const m = Number(resto.toFixed(1))
  const meses = `${m} ${m === 1 ? 'mes' : 'meses'}`
  if (!anios) return meses
  return `${anios} ${anios === 1 ? 'año' : 'años'}${m ? ` y ${meses}` : ''}`
}
