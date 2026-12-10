import { useState } from 'react'
import { CalendarCheck, Loader2, Mic, Square, Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type ErrorApi } from '@/lib/api'
import { useDictado } from '@/lib/dictado'
import { cuando, cuandoEs, hoyIso } from '@/lib/fechas'
import type { Expediente, FechaPuesta } from '@/lib/tipos'

interface Resultado {
  expediente: Expediente
  puestas: FechaPuesta[]
  resumen: string
  pendientes: string[]
  omitidas: string[]
}

/** Lo que Papiniano puso en la agenda: cada fecha, con su aviso si hay que verificarla */
function FechasPuestas({ fechas }: { fechas: FechaPuesta[] }) {
  return (
    <ul className="space-y-1.5">
      {fechas.map((f) => (
        <li key={f.id} className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-papel px-3 py-2 text-[0.95rem] text-ink">
          <CalendarCheck className="size-4 shrink-0 self-center text-marca-texto" />
          <span className="font-bold">{cuandoEs(f.fecha)}</span>
          <span>{f.titulo}</span>
          {f.verificar && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FBEFD5] px-2 py-0.5 text-[0.78rem] font-bold text-[#8A5A00]">
              <TriangleAlert className="size-3.5" /> Verifique la fecha
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * «Reporte de audiencia» dentro de un expediente: el abogado cuenta (hablando o escribiendo) qué pasó; Papiniano
 * guarda el reporte en el expediente y pone en la agenda la próxima audiencia y los plazos, ya enlazados a él.
 */
export function DialogoReporte({ expediente, alCerrar, alGuardar }: {
  expediente: Expediente
  alCerrar: () => void
  alGuardar: (x: Expediente) => void
}) {
  const [texto, setTexto] = useState('')
  const [dia, setDia] = useState(hoyIso())
  const [enviando, setEnviando] = useState(false)
  const [listo, setListo] = useState<Resultado | null>(null)
  const dictado = useDictado(
    (frase) => setTexto((t) => (t.trim() ? `${t.trimEnd()} ${frase}` : frase)),
    (mensaje) => toast.error(mensaje),
  )

  async function enviar() {
    if (enviando) return
    if (dictado.escuchando) dictado.alternar()
    setEnviando(true)
    try {
      const r = await api.post<Resultado>(`/api/expedientes/${expediente.id}/reporte-audiencia`, { texto, fecha: dia })
      alGuardar(r.expediente)
      setListo(r)
    } catch (e) {
      toast.error((e as ErrorApi).message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(a) => !a && !enviando && alCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl font-medium">
            {listo ? 'Reporte guardado' : 'Reporte de audiencia'}
          </DialogTitle>
          <DialogDescription>
            {listo
              ? 'Quedó en este expediente. Esto es lo que Papiniano puso en su agenda:'
              : 'Cuente qué pasó, como se lo contaría a un colega: si se aplazó y para cuándo, qué plazos le dieron, qué quedó pendiente. Puede hablarlo con el micrófono. Los nombres no se envían a la IA.'}
          </DialogDescription>
        </DialogHeader>

        {listo ? (
          <div className="space-y-4">
            <p className="text-ink">{listo.resumen}</p>
            {listo.puestas.length ? (
              <FechasPuestas fechas={listo.puestas} />
            ) : (
              <p className="rounded-lg bg-papel px-3 py-2 text-ink-soft">No encontré fechas ni plazos que poner en la agenda.</p>
            )}
            {listo.puestas.some((f) => f.verificar) && (
              <p className="text-[0.9rem] text-ink-soft">
                Los plazos en días los conté desde la audiencia. Cómo se cuentan (días francos, hábiles…) depende del caso:
                confirme cada fecha marcada «Verifique la fecha». Puede cambiarla o quitarla en la agenda.
              </p>
            )}
            {listo.omitidas.length > 0 && (
              <p className="rounded-lg bg-[#FBEFD5] px-3 py-2 text-[0.92rem] text-[#8A5A00]">
                No pude poner en la agenda: {listo.omitidas.join('; ')}. Agréguelo a mano si hace falta.
              </p>
            )}
            {listo.pendientes.length > 0 && (
              <div>
                <p className="mb-1 font-bold text-ink">Quedó pendiente</p>
                <ul className="list-disc space-y-0.5 pl-5 text-ink">
                  {listo.pendientes.map((p) => <li key={p}>{p}</li>)}
                </ul>
              </div>
            )}
            <Button className="h-11 w-full" onClick={alCerrar}>Listo</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="dia-audiencia">Día de la audiencia</Label>
              <Input id="dia-audiencia" type="date" value={dia} onChange={(e) => setDia(e.target.value)} className="h-11 sm:w-48" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reporte-texto">¿Qué pasó?</Label>
              <Textarea
                id="reporte-texto"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={7}
                disabled={enviando}
                placeholder="Ej.: Se aplazó para el 15 de marzo a las 9 de la mañana para citar al testigo. Se cerró la fase de prueba y nos dieron 10 días para depositar el inventario. Queda pendiente el certificado…"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {dictado.disponible && (
                <Button type="button" variant={dictado.escuchando ? 'default' : 'outline'} className="h-11 border-regla" disabled={enviando} onClick={dictado.alternar}>
                  {dictado.escuchando ? <><Square /> Dejar de escuchar</> : <><Mic /> Hablar</>}
                </Button>
              )}
              <Button type="button" className="h-11 flex-1" disabled={enviando || texto.trim().length < 25} onClick={enviar}>
                {enviando ? <><Loader2 className="animate-spin" /> Leyendo su reporte…</> : 'Guardar y poner en la agenda'}
              </Button>
            </div>
            {!dictado.disponible && (
              <p className="text-[0.88rem] text-ink-soft">Este navegador no tiene dictado por voz: escríbalo, o use Chrome para hablarlo.</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Los reportes de audiencia guardados en el expediente, con lo que cada uno puso en la agenda */
export function ReportesGuardados({ x, alCambiar }: { x: Expediente; alCambiar: (x: Expediente) => void }) {
  const vivas = new Set(x.fechas.map((f) => f.id))
  async function borrar(id: number) {
    try {
      alCambiar(await api.borrar<Expediente>(`/api/expedientes/${x.id}/reportes/${id}`))
    } catch (e) {
      toast.error((e as ErrorApi).message)
    }
  }
  return (
    <div className="space-y-3">
      {x.reportes.map((r) => {
        const fechas = r.fechas.filter((f) => vivas.has(f.id))
        return (
          <article key={r.id} className="space-y-2.5 rounded-xl border border-papel-borde bg-papel p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[0.85rem] text-ink-soft">
                {cuando(r.creado)}{r.autor?.trim() ? ` · ${r.autor}` : ''}
              </p>
              <button
                type="button"
                onClick={() => borrar(r.id)}
                aria-label="Borrar este reporte"
                title="Borrar este reporte (las fechas de la agenda se quedan)"
                className="-m-2 rounded-full p-2 text-ink-soft hover:bg-muted"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            <p className="text-ink">{r.resumen || r.texto}</p>
            {fechas.length > 0 && <FechasPuestas fechas={fechas} />}
            {r.pendientes.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-[0.95rem] text-ink">
                {r.pendientes.map((p) => <li key={p}>Pendiente: {p}</li>)}
              </ul>
            )}
          </article>
        )
      })}
    </div>
  )
}
