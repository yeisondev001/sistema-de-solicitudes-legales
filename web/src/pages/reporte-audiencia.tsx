import { useEffect, useState } from 'react'
import { Mic, Search } from 'lucide-react'
import { toast } from 'sonner'
import { AccesosDirectos } from '@/components/acceso-directo'
import { SinExpedientes } from '@/components/agenda'
import { Cargando } from '@/components/cargando'
import { TituloSala } from '@/components/oficina'
import { DialogoReporte } from '@/components/reporte-audiencia'
import { Seccion } from '@/components/seccion'
import { api, type ErrorApi } from '@/lib/api'
import { cuandoEs, diasPara } from '@/lib/fechas'
import { useSesion } from '@/lib/sesion'
import { useTitulo } from '@/lib/titulo'
import type { Expediente, ExpedienteResumen } from '@/lib/tipos'

const normal = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/**
 * La pantalla del acceso directo: elegir el expediente y contar qué pasó en la audiencia, hablando. Primero salen los
 * que tienen una audiencia cerca (hoy o los últimos días), después los que se tocaron último.
 */
export default function ReporteAudiencia() {
  const { perfil } = useSesion()
  useTitulo('Reporte de audiencia')
  const [lista, setLista] = useState<ExpedienteResumen[] | null>(null)
  const [buscar, setBuscar] = useState('')
  const [abierto, setAbierto] = useState<Expediente | null>(null)

  useEffect(() => {
    if (!perfil.propios) return
    api
      .get<ExpedienteResumen[]>('/api/expedientes')
      .then(setLista)
      .catch((e: ErrorApi) => {
        toast.error(e.message)
        setLista([])
      })
  }, [perfil.propios])

  async function elegir(x: ExpedienteResumen) {
    try {
      setAbierto(await api.get<Expediente>(`/api/expedientes/${x.id}`))
    } catch (e) {
      toast.error((e as ErrorApi).message)
    }
  }

  if (!perfil.propios)
    return (
      <div className="mx-auto max-w-[900px] px-4 py-6 md:px-8">
        <TituloSala titulo="Reporte de audiencia" />
        <SinExpedientes sala="El reporte de audiencia" />
      </div>
    )

  const palabras = normal(buscar).split(/\s+/).filter(Boolean)
  const cercania = (x: ExpedienteResumen) => {
    const p = x.proxima
    if (!p || p.tipo !== 'audiencia') return 9999
    const d = diasPara(p.fecha)
    return d >= -1 ? d : 9998
  }
  const vistos = (lista ?? [])
    .filter((x) => x.estado === 'activo')
    .filter((x) => palabras.every((w) => normal([x.cliente, x.asunto, x.numero, x.tribunal].join(' ')).includes(w)))
    .sort((a, b) => cercania(a) - cercania(b) || b.actualizado - a.actualizado)

  return (
    <div className="mx-auto max-w-[900px] px-4 py-6 md:px-8 md:py-8">
      <TituloSala titulo="Reporte de audiencia" sub="Elija el expediente y cuente qué pasó. Papiniano lo guarda y pone las fechas en su agenda." />

      <label className="mb-4 flex h-12 items-center gap-2.5 rounded-lg border border-regla bg-card px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <Search className="size-[1.1rem] shrink-0 text-ink-soft" />
        <span className="sr-only">Buscar expediente</span>
        <input
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar por cliente, número o tribunal…"
          className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-soft"
        />
      </label>

      {lista === null ? (
        <Cargando renglones={4} que="Cargando sus expedientes" />
      ) : vistos.length ? (
        <ul className="space-y-2.5">
          {vistos.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                onClick={() => elegir(x)}
                className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-papel-borde bg-card px-4 py-3 text-left hover:border-marca"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-ink">{x.cliente}</span>
                  <span className="block truncate text-[0.9rem] text-ink-soft">
                    {[x.asunto, x.tribunal].filter(Boolean).join(' · ')}
                  </span>
                  {x.proxima?.tipo === 'audiencia' && (
                    <span className="mt-0.5 block text-[0.85rem] font-bold text-marca-texto">Audiencia: {cuandoEs(x.proxima.fecha)}</span>
                  )}
                </span>
                <Mic className="size-5 shrink-0 text-marca-texto" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Seccion titulo={lista.length ? 'No encontré ese expediente' : 'Todavía no tiene expedientes'}>
          <p className="text-ink-soft">
            {lista.length ? 'Pruebe con otro nombre o número.' : 'Cree el expediente del caso en «Expedientes» y vuelva aquí después de la audiencia.'}
          </p>
        </Seccion>
      )}

      <div className="mt-8">
        <AccesosDirectos />
      </div>

      {abierto && <DialogoReporte expediente={abierto} alCerrar={() => setAbierto(null)} alGuardar={setAbierto} />}
    </div>
  )
}
