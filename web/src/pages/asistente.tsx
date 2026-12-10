import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Tabs as TabsPrimitive } from 'radix-ui'
import {
  FilePen, FileStack, FileUp, FolderClosed, History, Loader2, MessageSquarePlus, Paperclip, Plus, SendHorizontal, Trash2, Volume2, VolumeX, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { ElegirExpediente, type Caso } from '@/components/elegir-expediente'
import { guardarDatosDelEscrito, PanelEscrito } from '@/components/escrito'
import { GaleriaModelos, VistaModelo } from '@/components/modelos'
import { SubirModelo, type Borrador } from '@/components/mis-modelos'
import { NOMBRE_ASISTENTE, Papiniano } from '@/components/papiniano'
import { Burbuja, BurbujaUsuario } from '@/components/respuesta'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { api, ErrorApi, leerParaRedactar, mejorarEscrito, preguntarAlAsistente, sugerirModelosParaBorrador, type DocumentoLeido } from '@/lib/api'
import { hablar, useVozAutomatica } from '@/lib/dictado'
import { pideEscrito, titulo as tituloDelEscrito } from '@/lib/escrito'
import { useAncho } from '@/lib/pantalla'
import { useSesion } from '@/lib/sesion'
import type { Conversacion, Escrito, Expediente, Modelo, Turno } from '@/lib/tipos'
import { cn } from '@/lib/utils'

const EJEMPLOS = [
  '¿Qué pasa si se aprobó un deslinde sin citar a los colindantes?',
  '¿Cuándo caduca el recurso de casación?',
  'Me despidieron sin pagarme las prestaciones, ¿qué dice la Suprema?',
  'Calcule las prestaciones de un despido sin causa: salario de RD$50,000 al mes, 3 años y 4 meses trabajados.',
  'Redácteme una instancia en solicitud de aprobación de trabajos de deslinde.',
]

/** Desde este ancho el escrito va al lado de la conversación; más angosto, en su propia pestaña */
const ANCHO_LADO_A_LADO = 1200
const MAX_MB_ESCRITO = 20

/**
 * Lo que el abogado corrige a mano en el escrito se guarda en este equipo mientras no lo guarde: si cambia
 * de pestaña, de conversación o de sala, al volver lo encuentra como lo dejó.
 */
const claveCorreccion = (usuario: number, conv: number) => `papiniano.correccion.${usuario}.${conv}`

function leerCorreccion(usuario: number, conv: number): string | null {
  try {
    return localStorage.getItem(claveCorreccion(usuario, conv))
  } catch {
    return null
  }
}

function guardarCorreccion(usuario: number, conv: number, texto: string | null) {
  try {
    if (texto === null) localStorage.removeItem(claveCorreccion(usuario, conv))
    else localStorage.setItem(claveCorreccion(usuario, conv), texto)
  } catch {
    // sin almacenamiento: la corrección queda mientras la página esté abierta
  }
}

const PESTANAS = [
  ['conversacion', 'Conversación'],
  ['escrito', 'Escrito'],
] as const

/**
 * La consulta es una conversación: cada mensaje del abogado y cada respuesta (con las fuentes que usó)
 * se guardan en la base, así las vuelve a abrir desde la lista (/papiniano/:id).
 * Si le pide un escrito, Papiniano lo escribe en una hoja al lado y lo va cambiando según se le pida.
 * Si hay modelos para ese escrito, primero los ofrece; al elegir uno lo pone en la hoja y pide los datos.
 */
export default function Asistente() {
  const { id } = useParams()
  const convId = id ? Number(id) : null
  const navegar = useNavigate()
  const { perfil, refrescar } = useSesion()
  // «Consultar a Papiniano sobre este caso»: la conversación nueva queda guardada en ese expediente
  const [params] = useSearchParams()
  const desdeCaso = convId === null ? Number(params.get('expediente')) || null : null
  const [caso, setCaso] = useState<Caso | null>(null)
  const [elegirCaso, setElegirCaso] = useState(false)

  const [mensajes, setMensajes] = useState<Turno[]>([])
  const [pendiente, setPendiente] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [texto, setTexto] = useState('')
  const [lista, setLista] = useState<Conversacion[]>([])
  const [listaAbierta, setListaAbierta] = useState(false)
  const [porBorrar, setPorBorrar] = useState<Conversacion | null>(null)
  const [escrito, setEscrito] = useState<Escrito | null>(null)
  const [escribiendo, setEscribiendo] = useState(false)
  const [correccion, setCorreccionEstado] = useState<string | null>(null)
  // en pantalla angosta se ve la conversación o el escrito; en ancha, el escrito se puede ocultar
  const [vista, setVista] = useState<'conversacion' | 'escrito'>('conversacion')
  const [oculto, setOculto] = useState(false)
  // «Hacer un escrito» (o pidió uno con palabras): la hoja se abre al lado antes de que haya escrito
  const [hojaPedida, setHojaPedida] = useState(false)
  const [pulso, setPulso] = useState(0)
  const [galeria, setGaleria] = useState(false)
  const [viendo, setViendo] = useState<Modelo | null>(null)
  // «Guardar como modelo»: el escrito de la hoja, listo para revisar y guardar
  const [modeloNuevo, setModeloNuevo] = useState<Borrador | null>(null)
  const [espaciosModelos, setEspaciosModelos] = useState<{ quedan: number; limite: number } | null>(null)
  const [catalogoModelos, setCatalogoModelos] = useState<{ grupos: Record<string, string>; materias: Record<string, string> }>({
    grupos: {}, materias: {},
  })

  async function guardarComoModelo(texto: string) {
    try {
      const c = await api.get<{ propios: unknown[]; limite: number; grupos: Record<string, string>; materias: Record<string, string> }>('/api/modelos')
      const quedan = c.limite - c.propios.length
      if (quedan <= 0) {
        toast.error(`Ya tiene ${c.limite} modelos. Borre alguno en «Modelos» para guardar otro.`)
        return
      }
      setEspaciosModelos({ quedan, limite: c.limite })
      setCatalogoModelos({ grupos: c.grupos, materias: c.materias })
      setModeloNuevo({ nombre: tituloDelEscrito(texto).slice(0, 120), grupo: '', materia: '', texto })
    } catch (e) {
      toast.error((e as ErrorApi).message)
    }
  }
  // el escrito que arrastró para que Papiniano se lo mejore (ya sin los datos de las personas)
  const [adjunto, setAdjunto] = useState<DocumentoLeido | null>(null)
  // el borrador ya enviado que espera que el abogado escoja el modelo (o ninguno)
  const [eligiendo, setEligiendo] = useState<{ doc: DocumentoLeido; indicaciones: string } | null>(null)
  const [verOculto, setVerOculto] = useState(false)
  const [leyendoAdjunto, setLeyendoAdjunto] = useState(false)
  const [arrastrando, setArrastrando] = useState(false)
  const campoArchivo = useRef<HTMLInputElement>(null)
  // la conversación donde se acaba de poner un modelo: su hoja abre los datos por llenar
  const [datosPara, setDatosPara] = useState<number | null | undefined>(undefined)
  const ancha = useAncho(ANCHO_LADO_A_LADO)
  // encendida, Papiniano lee en voz alta cada respuesta nueva
  const voz = useVozAutomatica()

  // la conversación abierta (la respuesta puede llegar después de cambiar de dirección)
  const convActual = useRef(convId)
  useEffect(() => {
    convActual.current = convId
  }, [convId])
  // la última conversación que se pintó: así no se vuelve a leer la que se acaba de crear
  const anterior = useRef<number | null | undefined>(undefined)
  const fin = useRef<HTMLDivElement>(null)
  const caja = useRef<HTMLTextAreaElement>(null)

  const cargarLista = useCallback(() => {
    api.get<Conversacion[]>('/api/conversaciones').then(setLista).catch(() => {})
  }, [])
  useEffect(cargarLista, [cargarLista])

  function setCorreccion(t: string | null) {
    setCorreccionEstado(t)
    if (convId) guardarCorreccion(perfil.id, convId, t)
  }

  useEffect(() => {
    if (anterior.current === convId) return
    anterior.current = convId
    setVista('conversacion')
    setHojaPedida(false)
    if (convId === null) {
      setMensajes([])
      setEscrito(null)
      setCorreccionEstado(null)
      return
    }
    setCargando(true)
    api
      .get<{ mensajes: Turno[]; escrito: Escrito | null; expediente: Caso | null }>(`/api/conversaciones/${convId}`)
      .then((r) => {
        setMensajes(r.mensajes)
        setEscrito(r.escrito)
        setCaso(r.expediente ?? null)
        setCorreccionEstado(r.escrito ? leerCorreccion(perfil.id, convId) : null)
      })
      .catch((e: ErrorApi) => {
        toast.error(e.message)
        navegar('/papiniano', { replace: true })
      })
      .finally(() => setCargando(false))
  }, [convId, navegar, perfil.id])

  useEffect(() => {
    if (convId !== null) return
    if (!desdeCaso || !perfil.propios) {
      setCaso(null)
      return
    }
    api
      .get<Expediente>(`/api/expedientes/${desdeCaso}`)
      .then((x) => setCaso({ id: x.id, cliente: x.cliente }))
      .catch(() => setCaso(null))
  }, [convId, desdeCaso, perfil.propios])

  useEffect(() => {
    fin.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [mensajes, pendiente])

  function verEscrito(mostrarCambio = false) {
    setOculto(false)
    setVista('escrito')
    if (mostrarCambio) setPulso((n) => n + 1)
  }

  /** modelo: el que eligió para el escrito, o «ninguno» si lo quiere sin modelo */
  async function enviar(q: string, modelo?: string) {
    q = q.trim()
    if (q.length < 2 || pendiente || correccion !== null) return
    const desde = convActual.current
    setTexto('')
    setMensajes((m) => [...m, { rol: 'usuario', texto: q }])
    setPendiente('Pensando…')
    // pidió un escrito con palabras («hágame una instancia…»): la hoja se abre ya, sin esperar la respuesta
    const abrioHoja = !escrito && !modelo && pideEscrito(q)
    if (abrioHoja) {
      setHojaPedida(true)
      verEscrito()
    }
    try {
      const r = await preguntarAlAsistente(
        q,
        desde,
        (avance, enEscrito) => {
          setPendiente(avance)
          if (enEscrito && convActual.current === desde) {
            setEscribiendo(true)
            verEscrito()
          }
        },
        modelo,
        desde === null ? caso?.id : undefined,
      )
      setMensajes((m) => [...m, r.turno])
      if (voz.encendida && r.turno.texto) hablar(r.turno.texto)
      if (convActual.current === desde) {
        if (r.escrito) setEscrito(r.escrito)
        if (r.turno.pedir_datos) {
          setDatosPara(r.conv_id ?? desde)
          verEscrito()
        }
        // la hoja abierta sin escrito sigue abierta si le ofreció modelos; si contestó otra cosa, se cierra
        const ofreceModelos = Boolean(r.turno.modelos?.length)
        if (!r.escrito && !ofreceModelos) setHojaPedida(false)
        // en el celular se muestra donde quedó la respuesta: el escrito si lo cambió; si no, la conversación
        if (!ancha) setVista(r.escrito ? 'escrito' : 'conversacion')
      }
      if (r.conv_id && r.conv_id !== convActual.current) {
        anterior.current = r.conv_id
        navegar(`/papiniano/${r.conv_id}`, { replace: true })
      }
      cargarLista()
      refrescar() // el contador de consultas de la prueba
    } catch (e) {
      setMensajes((m) => [...m, { rol: 'asistente', texto: (e as ErrorApi).message }])
      if (abrioHoja) setHojaPedida(false)
    } finally {
      setPendiente(null)
      setEscribiendo(false)
    }
  }

  function usarModelo(m: Modelo) {
    setGaleria(false)
    setViendo(null)
    enviar(`Usar el modelo «${m.nombre}»`, m.clave)
  }

  // eligió un modelo en la sala «Modelos»: se abre una conversación nueva con ese modelo en la hoja.
  // Se borra de la dirección enseguida, así al volver atrás o recargar no se usa otra vez.
  const ubicacion = useLocation()
  const modeloElegido = (ubicacion.state as { modelo?: { clave: string; nombre: string } } | null)?.modelo
  const modeloUsado = useRef<string | null>(null)
  useEffect(() => {
    if (!modeloElegido || convId !== null || modeloUsado.current === modeloElegido.clave) return
    modeloUsado.current = modeloElegido.clave
    navegar('/papiniano', { replace: true, state: null })
    enviar(`Usar el modelo «${modeloElegido.nombre}»`, modeloElegido.clave)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeloElegido, convId])

  const ocupado = Boolean(pendiente) || correccion !== null
  const accionesModelos = {
    ocupado,
    alVer: setViendo,
    alUsar: (m: Modelo) => (eligiendo ? mejorar(eligiendo.indicaciones, m.clave, eligiendo.doc) : usarModelo(m)),
    alUsarExacto: (m: Modelo) => eligiendo && mejorar(eligiendo.indicaciones, `exacto:${m.clave}`, eligiendo.doc),
    alSinModelo: (pedido: string) => (eligiendo ? mejorar(eligiendo.indicaciones, 'ninguno', eligiendo.doc) : enviar(pedido, 'ninguno')),
  }

  /** Lee el Word o PDF que arrastró (o eligió) y le quita los datos de las personas; no usa la IA todavía */
  async function adjuntar(archivo: File | undefined) {
    if (!archivo || ocupado || leyendoAdjunto) return
    if (!/\.(pdf|docx)$/i.test(archivo.name)) {
      toast.error('Suba su escrito en Word (.docx) o en PDF. Si es un .doc, ábralo en Word y guárdelo como .docx.')
      return
    }
    if (archivo.size > MAX_MB_ESCRITO * 1024 * 1024) {
      toast.error(`«${archivo.name}» pesa más de ${MAX_MB_ESCRITO} MB.`)
      return
    }
    setLeyendoAdjunto(true)
    try {
      setAdjunto(await leerParaRedactar(archivo))
    } catch (e) {
      toast.error((e as ErrorApi).message)
    } finally {
      setLeyendoAdjunto(false)
    }
  }

  /** Papiniano mejora el escrito adjunto y lo deja en la hoja de una conversación nueva (su borrador queda en «Deshacer») */
  async function mejorar(indicaciones: string, modelo?: string, escrito?: DocumentoLeido) {
    const doc = escrito ?? adjunto
    if (!doc || pendiente) return
    setAdjunto(null)
    setEligiendo(null)
    setTexto('')
    if (!escrito) setMensajes((m) => [...m, { rol: 'usuario', texto: textoDelPedido(doc, indicaciones) }])
    else setMensajes((m) => [...m, { rol: 'usuario', texto: modelo?.startsWith('exacto:') ? 'Déjelo exactamente como el modelo.' : modelo && modelo !== 'ninguno' ? 'Combínelo con ese modelo.' : 'Sin modelo, con mi formato.' }])
    setPendiente('Leyendo su escrito…')
    try {
      const r = await mejorarEscrito({ texto: doc.texto, nombre: doc.nombre, indicaciones, modelo }, setPendiente)
      // los nombres y cédulas que se quitaron quedan en este equipo y se vuelven a poner al descargar
      guardarDatosDelEscrito(perfil.id, r.conv_id, { ...doc.mapa, ...(r.mapa ?? {}) })
      cargarLista()
      refrescar()
      navegar(`/papiniano/${r.conv_id}`, { replace: true })
    } catch (e) {
      setMensajes((m) => [...m, { rol: 'asistente', texto: (e as ErrorApi).message }])
      setAdjunto(doc)   // no pierde el escrito: puede intentarlo otra vez
    } finally {
      setPendiente(null)
    }
  }

  const textoDelPedido = (doc: DocumentoLeido, indicaciones: string) =>
    `Mejorar mi escrito «${doc.nombre}»${indicaciones ? `\n\n${indicaciones}` : ''}`

  /** Con el escrito adjunto, primero Papiniano propone el modelo que más se parece y el abogado lo confirma con un clic */
  async function proponerModelo(indicaciones: string) {
    const doc = adjunto
    if (!doc || pendiente) return
    setAdjunto(null)
    setTexto('')
    setMensajes((m) => [...m, { rol: 'usuario', texto: textoDelPedido(doc, indicaciones) }])
    setPendiente('Leyendo su escrito…')
    let sugeridos: Modelo[] = []
    try {
      sugeridos = (await sugerirModelosParaBorrador({ texto: doc.texto, nombre: doc.nombre, indicaciones })).modelos
    } catch {
      /* sin sugerencia: se mejora con su propio formato */
    }
    setPendiente(null)
    if (!sugeridos.length) {
      mejorar(indicaciones, undefined, doc)
      return
    }
    setEligiendo({ doc, indicaciones })
    setMensajes((m) => [
      ...m,
      {
        rol: 'asistente',
        modelos: sugeridos,
        pedido: 'borrador',
        texto:
          (sugeridos.length === 1
            ? 'Leí su escrito y hay un modelo que se parece. ¿Lo combino con ese modelo?'
            : `Leí su escrito y hay ${sugeridos.length} modelos que se parecen. ¿Lo acomodo con uno?`) +
          ' El modelo es una guía: conservo lo que usted escribió y le agrego lo que le falta. Si prefiere, lo dejo exactamente como el modelo o lo mejoro con su propio formato.',
      },
    ])
  }

  /** Enter o el botón: si hay un escrito adjunto se propone el modelo; si no, es una consulta */
  function mandar() {
    if (adjunto) proponerModelo(texto.trim())
    else enviar(texto)
  }

  async function borrar(c: Conversacion) {
    try {
      await api.borrar(`/api/conversaciones/${c.id}`)
      guardarCorreccion(perfil.id, c.id, null)
      toast.success('Conversación borrada.')
      if (c.id === convId) navegar('/papiniano')
      cargarLista()
    } catch (e) {
      toast.error((e as ErrorApi).message)
    }
  }

  const hayEscrito = Boolean(escrito) || escribiendo || hojaPedida
  const alLado = hayEscrito && ancha && !oculto
  // le acaba de ofrecer modelos: la hoja vacía le dice que elija uno en la conversación
  const ofrecioModelos = Boolean(mensajes.at(-1)?.modelos?.length)

  /** «Hacer un escrito»: abre la hoja al lado y deja la caja lista para decir cuál */
  function hacerEscrito() {
    if (escrito || escribiendo) {
      verEscrito()
      return
    }
    setHojaPedida(true)
    verEscrito()
    if (!texto.trim()) setTexto('Redácteme ')
    // en el celular la caja queda debajo de la hoja: se enfoca igual para que escriba enseguida
    setTimeout(() => {
      const c = caja.current
      if (!c) return
      c.focus()
      c.setSelectionRange(c.value.length, c.value.length)
    })
  }

  // ya dijo qué escrito quiere y Papiniano lo está leyendo: la hoja no le vuelve a preguntar
  const invitacion = pendiente ? (
    <div className="hoja space-y-5 px-6 py-8 @2xl:px-14 @2xl:py-14">
      <p className="flex items-center gap-2 text-ink">
        <Loader2 className="size-4 animate-spin text-marca-texto" /> Un momento: Papiniano está leyendo su pedido…
      </p>
      <div className="space-y-4" aria-hidden>
        {[40, 100, 92, 97, 60].map((w, i) => (
          <div key={i} className="h-3.5 animate-pulse rounded bg-neutral-200" style={{ width: `${w}%` }} />
        ))}
      </div>
    </div>
  ) : (
    <div className={cn('hoja space-y-5 px-6 py-8 @2xl:px-14 @2xl:py-14')}>
      <p className="font-heading text-xl font-medium text-ink">
        {ofrecioModelos ? 'Elija un modelo en la conversación' : '¿Qué escrito necesita?'}
      </p>
      <p className="text-ink">
        {ofrecioModelos
          ? 'Toque «Usar este modelo» en uno de los que le ofrecí y lo pongo aquí, con los datos por llenar. Si prefiere, pídamelo sin modelo y lo redacto yo.'
          : 'Dígamelo abajo, con sus palabras: qué escrito es y de qué se trata. Por ejemplo, «Redácteme una demanda laboral por despido injustificado». Si tengo un modelo para eso se lo ofrezco; si no, lo redacto aquí y usted me dice qué cambiar.'}
      </p>
      <p className="text-[0.92rem] text-ink-soft">
        No escriba nombres ni cédulas del cliente: al final los pone en «Datos por llenar» y no pasan por la IA.
      </p>
      {!ofrecioModelos && (
        <Button variant="outline" className="h-11 border-regla text-ink" onClick={() => setGaleria(true)}>
          <FileStack className="text-marca-texto" /> Ver los modelos de escritos
        </Button>
      )}
    </div>
  )
  const conPestanas = hayEscrito && !ancha
  const enEscrito = conPestanas && vista === 'escrito'
  // la respuesta que hizo el último cambio al escrito: su botón lleva a ese cambio
  const ultimoCambio = mensajes.findLastIndex((t) => t.escrito)
  // el último aviso de normas derogadas, mientras el abogado no haya decidido
  const ultimoAviso = mensajes.findLastIndex((t) => t.rol === 'asistente' && t.texto.includes('El escrito cita normas derogadas'))
  const [avisoAtendido, setAvisoAtendido] = useState<string | null>(null)

  const panel = (
    <PanelEscrito
      key={convId ?? 'nueva'}
      escrito={escrito}
      convId={convId}
      usuarioId={perfil.id}
      trabajando={escribiendo}
      borrador={correccion}
      setBorrador={setCorreccion}
      alCambiar={setEscrito}
      // la hoja vacía (todavía sin escrito) se cierra del todo; con escrito, solo se oculta
      alOcultar={ancha ? () => (escrito || escribiendo ? setOculto(true) : setHojaPedida(false)) : undefined}
      invitacion={invitacion}
      compacto={!ancha}
      pulso={pulso}
      pedirDatos={datosPara !== undefined && datosPara === convId}
      alPedirDatos={() => setDatosPara(undefined)}
      alGuardarModelo={perfil.propios ? guardarComoModelo : undefined}
    />
  )

  const conversacion = (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 md:px-8">
        {cargando ? (
          <p className="flex items-center gap-2 text-ink-soft">
            <Loader2 className="size-4 animate-spin" /> Abriendo la conversación…
          </p>
        ) : mensajes.length ? (
          mensajes.map((t, n) =>
            t.rol === 'usuario' ? (
              <BurbujaUsuario key={n} texto={t.texto} />
            ) : (
              <Burbuja
                key={n}
                turno={t}
                esUltimoCambio={n === ultimoCambio}
                derogadas={
                  n === ultimoAviso && n === mensajes.length - 1 && avisoAtendido !== `${convId}-${n}`
                    ? {
                        ocupado: escribiendo || Boolean(pendiente),
                        alCambiar: () => {
                          setAvisoAtendido(`${convId}-${n}`)
                          enviar('Sí, cambie las citas derogadas por las vigentes.')
                        },
                        alDejar: () => setAvisoAtendido(`${convId}-${n}`),
                      }
                    : undefined
                }
                modelos={accionesModelos}
                alVerEscrito={escrito && (!alLado || n === ultimoCambio) ? () => verEscrito(n === ultimoCambio) : undefined}
              />
            ),
          )
        ) : (
          <>
            <Burbuja
              turno={{
                rol: 'asistente',
                texto:
                  // el plan Aspirante no sube documentos propios: el saludo no los ofrece
                  `Hola. Soy ${NOMBRE_ASISTENTE}, su asistente de jurisprudencia: busco en las sentencias de la Suprema Corte (Boletín Judicial), ` +
                  (perfil.propios ? 'en las leyes y reglamentos y en sus documentos, ' : 'y en las leyes y reglamentos, ') +
                  'y le doy mi análisis con las citas para que las verifique. ' +
                  'También le redacto instancias y otros escritos aquí al lado: usted me dice qué cambiar y lo descarga en Word o PDF.' +
                  '\n\nPuede empezar con una de estas:',
              }}
            />
            <div className="-mt-2 flex flex-wrap gap-2">
              {EJEMPLOS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => enviar(e)}
                  className="rounded-2xl border border-regla bg-card px-4 py-2.5 text-left text-[0.92rem] text-ink transition-colors hover:border-marca hover:text-marca-texto"
                >
                  {e}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11 border-regla text-ink" onClick={() => campoArchivo.current?.click()}>
                <Paperclip className="text-marca-texto" /> Mejorar un escrito mío
              </Button>
              <Button variant="outline" className="h-11 border-regla text-ink" onClick={() => setGaleria(true)}>
                <FileStack className="text-marca-texto" /> Ver los modelos de escritos
              </Button>
            </div>
            <p className="-mt-3 text-[0.88rem] text-ink-soft">
              También puede arrastrar aquí su borrador en Word o PDF y pedirme que lo mejore.
            </p>
          </>
        )}
        {pendiente && (
          <p className="flex items-center gap-2.5 text-[0.92rem] text-ink-soft italic" aria-live="polite">
            <Loader2 className="size-4 animate-spin text-marca-texto" /> {pendiente}
          </p>
        )}
        <div ref={fin} />
      </div>
    </div>
  )

  const nuevaConversacion = () => {
    setListaAbierta(false)
    navegar('/papiniano')
  }
  const sinNueva = !mensajes.length || Boolean(pendiente)

  const listaConversaciones = (
    <div className="flex flex-col gap-0.5">
      {lista.length ? (
        lista.map((c) => (
          <div
            key={c.id}
            className={cn(
              'group flex items-center gap-1 rounded-lg pr-1 transition-colors',
              c.id === convId ? 'bg-muted' : 'hover:bg-muted/60',
            )}
          >
            {/* el recorte a dos renglones va en el texto, no en el botón: con el relleno del botón el tercer
                renglón se asomaba encima de la conversación de abajo */}
            <button
              type="button"
              disabled={Boolean(pendiente)}
              onClick={() => {
                setListaAbierta(false)
                navegar(`/papiniano/${c.id}`)
              }}
              title={c.titulo}
              className={cn('min-w-0 flex-1 px-3 py-2.5 text-left text-[0.92rem] leading-snug text-ink', c.id === convId && 'font-bold')}
            >
              <span className="line-clamp-2 break-words">{c.titulo}</span>
            </button>
            <Button
              variant="ghost"
              size="icon-grande"
              className="text-ink-soft opacity-70 group-hover:opacity-100"
              aria-label={`Borrar «${c.titulo}»`}
              onClick={() => setPorBorrar(c)}
            >
              <Trash2 />
            </Button>
          </div>
        ))
      ) : (
        <p className="px-3 py-2 text-[0.9rem] text-ink-soft italic">Aquí aparecerán sus conversaciones.</p>
      )}
    </div>
  )

  // con el escrito al lado la columna de la conversación es angosta: los botones quedan solo con su ícono
  const etiqueta = alLado ? 'sr-only' : 'sr-only sm:not-sr-only'
  // en el celular cada herramienta lleva una palabra corta debajo del ícono: el público no adivina íconos solos
  const enCelular = 'max-sm:h-14 max-sm:flex-col max-sm:gap-1 max-sm:px-1'
  const corto = 'text-[0.72rem] leading-none font-normal sm:hidden'

  return (
    <div
      className="relative flex min-h-0 flex-1"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setArrastrando(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setArrastrando(false)
        adjuntar(e.dataTransfer.files[0])
      }}
    >
      {arrastrando && (
        <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-marca bg-background/90 px-6 text-center">
          <FileUp className="size-12 text-marca-texto" />
          <p className="font-heading text-2xl text-ink">Suelte aquí su escrito</p>
          <p className="text-ink-soft">Word o PDF. Papiniano se lo mejora con las leyes y sentencias de la biblioteca.</p>
        </div>
      )}
      <aside className={cn('hidden w-72 shrink-0 flex-col border-r border-papel-borde bg-card/40', !alLado && 'xl:flex')}>
        <div className="flex items-center justify-between gap-2 pt-4 pr-2 pb-2 pl-5">
          <p className="text-[0.85rem] font-bold tracking-wide text-ink-soft">CONVERSACIONES</p>
          <Button
            variant="ghost"
            size="icon-grande"
            className="text-marca-texto"
            disabled={sinNueva}
            onClick={nuevaConversacion}
            aria-label="Nueva conversación"
            title="Nueva conversación"
          >
            <Plus />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">{listaConversaciones}</div>
      </aside>

      <div className={cn('flex min-w-0 flex-1 flex-col', alLado && 'max-w-[34rem] min-w-[22rem] basis-[38%]')}>
        {/* en el celular, mirando el escrito, el encabezado se esconde para que la hoja tenga lugar */}
        {!enEscrito && (
          // en el celular la barra de arriba ya dice «Papiniano»: aquí van solo las herramientas, repartidas a lo ancho
          <div className="flex items-center justify-between gap-3 border-b border-papel-borde px-2 py-2 md:px-8 md:py-3">
            <h1 className="sr-only md:hidden">{NOMBRE_ASISTENTE}</h1>
            <div className="hidden min-w-0 items-center gap-3 md:flex">
              <Papiniano className="size-11 shrink-0" decorativo />
              <div className="min-w-0">
                <h1 className="truncate font-heading text-2xl font-medium text-ink">{NOMBRE_ASISTENTE}</h1>
                {!alLado && (
                  <p className="hidden text-[0.88rem] text-ink-soft xl:line-clamp-2">
                    Su asistente. Pregúntele como a un colega; cada respuesta cita sus fuentes.
                  </p>
                )}
              </div>
            </div>
            <div className="flex w-full shrink-0 justify-around gap-1 md:w-auto md:justify-end">
              {hayEscrito && ancha && oculto && (
                <Button variant="ghost" className="h-11 min-w-11 text-ink-soft" onClick={() => verEscrito()} title="Ver el escrito">
                  <FilePen /> <span className={etiqueta}>Ver el escrito</span>
                </Button>
              )}
              {voz.disponible && (
                <Button
                  variant="ghost"
                  className={cn('h-11 min-w-11', enCelular, voz.encendida ? 'text-marca-texto' : 'text-ink-soft')}
                  onClick={voz.alternar}
                  aria-pressed={voz.encendida}
                  title={voz.encendida ? 'Papiniano lee cada respuesta en voz alta. Toque para apagarlo.' : 'Que Papiniano me lea cada respuesta en voz alta'}
                >
                  {voz.encendida ? <Volume2 /> : <VolumeX />} <span className={etiqueta}>{voz.encendida ? 'Voz encendida' : 'Voz'}</span>
                  <span aria-hidden className={corto}>Voz</span>
                </Button>
              )}
              <Button variant="ghost" className={cn('h-11 min-w-11 text-ink-soft', enCelular)} onClick={() => setGaleria(true)} title="Modelos de escritos">
                <FileStack /> <span className={etiqueta}>Modelos</span>
                <span aria-hidden className={corto}>Modelos</span>
              </Button>
              {perfil.propios && (
                <Button
                  variant="ghost"
                  className={cn('h-11 min-w-11', enCelular, caso ? 'text-marca-texto' : 'text-ink-soft')}
                  onClick={() => setElegirCaso(true)}
                  title="Guardar en un expediente"
                >
                  <FolderClosed /> <span className={etiqueta}>Expediente</span>
                  <span aria-hidden className={corto}>Expediente</span>
                </Button>
              )}
              <Button
                variant="ghost"
                className={cn('h-11 min-w-11 text-ink-soft', enCelular, !alLado && 'xl:hidden')}
                onClick={() => setListaAbierta(true)}
                title="Conversaciones"
              >
                <History /> <span className={etiqueta}>Conversaciones</span>
                <span aria-hidden className={corto}>Historial</span>
              </Button>
              <Button
                variant="ghost"
                className={cn('h-11 min-w-11 text-ink-soft', enCelular)}
                disabled={!mensajes.length || Boolean(pendiente)}
                onClick={() => navegar('/papiniano')}
                title="Nueva conversación"
              >
                <MessageSquarePlus /> <span className={etiqueta}>Nueva conversación</span>
                <span aria-hidden className={corto}>Nueva</span>
              </Button>
            </div>
          </div>
        )}

        {caso && !enEscrito && (
          <p className="flex items-center gap-2 border-b border-papel-borde bg-muted/40 px-4 py-2 text-[0.92rem] text-ink-soft md:px-8">
            <FolderClosed className="size-4 shrink-0 text-marca-texto" />
            <span className="min-w-0 truncate">
              {convId === null ? 'Esta consulta quedará en el expediente de ' : 'Guardada en el expediente de '}
              <Link to={`/expedientes/${caso.id}`} className="font-bold text-marca-texto hover:underline">{caso.cliente}</Link>
            </span>
          </p>
        )}

        {conPestanas ? (
          <TabsPrimitive.Root
            value={vista}
            onValueChange={(v) => setVista(v as typeof vista)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsPrimitive.List aria-label="Qué ver" className="flex gap-2 border-b border-papel-borde px-4 py-2">
              {PESTANAS.map(([v, nombre]) => (
                <TabsPrimitive.Trigger
                  key={v}
                  value={v}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-regla bg-card text-[0.95rem] text-ink transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=active]:border-marca data-[state=active]:bg-marca data-[state=active]:font-bold data-[state=active]:text-sobre-boton"
                >
                  {nombre}
                  {v === 'escrito' && escribiendo && <Loader2 className="size-4 animate-spin" />}
                </TabsPrimitive.Trigger>
              ))}
            </TabsPrimitive.List>
            <TabsPrimitive.Content value="conversacion" className="flex min-h-0 flex-1 flex-col outline-none">
              {conversacion}
            </TabsPrimitive.Content>
            <TabsPrimitive.Content value="escrito" className="flex min-h-0 flex-1 flex-col outline-none">
              {panel}
            </TabsPrimitive.Content>
          </TabsPrimitive.Root>
        ) : (
          conversacion
        )}

        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            mandar()
          }}
          className="border-t border-papel-borde bg-background"
        >
          <div className="mx-auto max-w-3xl px-4 pt-3 pb-2 md:px-8">
            {(adjunto || leyendoAdjunto) && (
              <p className="mb-2 flex items-center gap-2 rounded-xl border border-regla bg-card px-3 py-2 text-[0.92rem] text-ink">
                {leyendoAdjunto ? (
                  <>
                    <Loader2 className="size-4 shrink-0 animate-spin text-marca-texto" /> Leyendo su escrito…
                  </>
                ) : (
                  <>
                    <Paperclip className="size-4 shrink-0 text-marca-texto" />
                    <span className="min-w-0 flex-1 truncate">{adjunto?.nombre}</span>
                    <button
                      type="button"
                      onClick={() => setVerOculto(true)}
                      className="shrink-0 rounded-md px-2 py-1 text-[0.85rem] font-bold text-marca-texto hover:bg-muted"
                    >
                      Revisar lo que se envía
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjunto(null)}
                      aria-label="Quitar el escrito"
                      className="rounded-full p-1 text-ink-soft hover:bg-muted"
                    >
                      <X className="size-4" />
                    </button>
                  </>
                )}
              </p>
            )}
            <div className="flex items-end gap-2">
              <input
                ref={campoArchivo}
                type="file"
                hidden
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => {
                  adjuntar(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-grande"
                className="shrink-0 rounded-full text-ink-soft"
                disabled={ocupado || leyendoAdjunto}
                onClick={() => campoArchivo.current?.click()}
                aria-label="Adjuntar mi escrito para que Papiniano lo mejore"
                title="Adjuntar mi escrito (Word o PDF) para que Papiniano lo mejore"
              >
                <Paperclip />
              </Button>
              <Textarea
                ref={caja}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => {
                  // Enter manda; Mayús+Enter baja de renglón
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    mandar()
                  }
                }}
                placeholder={
                  adjunto
                    ? '¿Qué quiere que mejore? (opcional)'
                    : escrito
                      ? 'Pídale un cambio al escrito o haga una consulta…'
                      : 'Escriba su consulta…'
                }
                aria-label="Su consulta"
                rows={1}
                className="max-h-48 min-h-12 resize-none rounded-3xl bg-card px-5 py-3 text-base md:text-base"
              />
              <Button
                type="submit"
                size="icon-grande"
                className="shrink-0 rounded-full"
                disabled={Boolean(pendiente) || correccion !== null || leyendoAdjunto}
                aria-label="Enviar"
              >
                <SendHorizontal />
              </Button>
            </div>
            {/* el público no sabe que Papiniano redacta: se lo dice un botón al lado de la caja */}
            {!hayEscrito && (
              <Button
                type="button"
                variant="outline"
                className="mt-2 h-11 border-regla text-ink"
                disabled={Boolean(pendiente)}
                onClick={hacerEscrito}
              >
                <FilePen className="text-marca-texto" /> Hacer un escrito
              </Button>
            )}
            <p className="mt-2 text-[0.8rem] text-ink-soft italic">
              {correccion !== null
                ? 'Guarde o cancele la corrección a mano para pedirle cambios a Papiniano.'
                : adjunto
                  ? 'Los nombres, cédulas y domicilios de su escrito no se mandan a la IA: van como datos por llenar.'
                : enEscrito
                  ? 'No escriba aquí nombres ni cédulas del cliente: van en «Por llenar».'
                  : 'Herramienta de apoyo: verifique cada cita en la fuente antes de usarla. No escriba datos personales de clientes en la consulta.'}
            </p>
          </div>
        </form>
      </div>

      {alLado && <div className="flex min-w-0 flex-1 flex-col border-l border-papel-borde">{panel}</div>}

      <GaleriaModelos abierto={galeria} alCerrar={() => setGaleria(false)} alUsar={usarModelo} ocupado={ocupado} />
      <VistaModelo key={viendo?.clave} modelo={viendo} ocupado={ocupado} alCerrar={() => setViendo(null)} alUsar={usarModelo} />

      <Sheet open={listaAbierta} onOpenChange={setListaAbierta}>
        <SheetContent side="right" className="w-[20rem] overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="font-heading text-xl font-medium">Conversaciones</SheetTitle>
            <SheetDescription>Toque una para abrirla.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-2">
            <Button variant="outline" className="h-11 w-full border-regla text-ink" disabled={sinNueva} onClick={nuevaConversacion}>
              <Plus className="text-marca-texto" /> Nueva conversación
            </Button>
          </div>
          <div className="px-2 pb-6">{listaConversaciones}</div>
        </SheetContent>
      </Sheet>

      {elegirCaso && (
        <ElegirExpediente
          convId={convId}
          actual={caso}
          alCerrar={() => setElegirCaso(false)}
          alElegir={(c) => {
            setCaso(c)
            setElegirCaso(false)
          }}
        />
      )}

      <Dialog open={verOculto && Boolean(adjunto)} onOpenChange={setVerOculto}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-medium">Lo que se envía a Papiniano</DialogTitle>
            <DialogDescription>
              {Object.keys(adjunto?.cuenta ?? {}).length
                ? `Oculté: ${Object.entries(adjunto?.cuenta ?? {}).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ')}. `
                : 'No encontré datos personales que ocultar. '}
              Revise el texto: si ve un nombre, una empresa o un número de expediente sin ocultar, quite el archivo y
              corríjalo en su Word antes de subirlo. Los hechos, fechas y montos sí se envían.
            </DialogDescription>
          </DialogHeader>
          <pre className="whitespace-pre-wrap rounded-lg border border-regla bg-card p-3 font-sans text-[0.92rem] text-ink">
            {adjunto?.texto}
          </pre>
        </DialogContent>
      </Dialog>

      {modeloNuevo && (
        <SubirModelo
          borrador={modeloNuevo}
          grupos={catalogoModelos.grupos}
          materias={catalogoModelos.materias}
          aviso={espaciosModelos ? `Le quedan ${espaciosModelos.quedan} de ${espaciosModelos.limite} espacios para modelos.` : undefined}
          alCerrar={() => setModeloNuevo(null)}
          alGuardar={() => {
            setModeloNuevo(null)
            const q = (espaciosModelos?.quedan ?? 1) - 1
            toast.success(`Guardado en «Mis modelos». Le quedan ${q} espacios.`)
          }}
        />
      )}

      <AlertDialog open={Boolean(porBorrar)} onOpenChange={(abierto) => !abierto && setPorBorrar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading text-xl font-medium">¿Borrar la conversación?</AlertDialogTitle>
            <AlertDialogDescription>
              «{porBorrar?.titulo}»{porBorrar && porBorrar.id === convId && escrito ? ', con su escrito' : ''}. Esta
              acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="grande">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="peligro"
              size="grande"
              onClick={() => porBorrar && borrar(porBorrar)}
            >
              <Trash2 /> Sí, borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
