"use client"

import { useMemo, useState } from "react"
import { AlertTriangle, ChevronDown, ChevronRight, Clock, Loader2, Mail, Send } from "lucide-react"
import { MAX_LEAD_IDS } from "@/lib/prospeccion"

export type SeguimientoListo = {
  id: number
  name: string
  email: string
  city: string | null
  category: string | null
  primerEnvio: string
  dias: number
  subject: string
  body: string
  variante: "A" | "B"
}

export type SeguimientosData = {
  ventanaAbierta: boolean
  ventanaTexto: string
  diasEspera: number
  diasMax: number
  listos: SeguimientoListo[]
  pronto: {
    id: number
    name: string
    email: string
    city: string | null
    primerEnvio: string
    diasRestantes: number
  }[]
  caducados: number
}

type Quota = { sentToday: number; remaining: number; max: number }

function fecha(iso: string) {
  return new Date(iso).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" })
}

/**
 * Revisión del segundo toque. Nada se envía solo: aquí se ve a quién le toca y
 * el texto exacto que recibirá cada uno, y el envío lo pulsa Eric.
 */
export function SeguimientosTab({
  data,
  quota,
  busy,
  onEnviar,
}: {
  data: SeguimientosData | null
  quota: Quota
  busy: boolean
  onEnviar: (leadIds: number[]) => Promise<boolean>
}) {
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set())
  const [abierto, setAbierto] = useState<number | null>(null)
  const [confirmar, setConfirmar] = useState(false)

  const listos = useMemo(() => data?.listos ?? [], [data])
  // La selección puede quedar vieja tras un refresco: se poda contra los listos.
  const seleccionados = useMemo(() => listos.filter((l) => seleccion.has(l.id)), [listos, seleccion])
  const aEnviar = Math.min(seleccionados.length, quota.remaining, MAX_LEAD_IDS)

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-400">
        <Loader2 size={20} className="mx-auto mb-2 animate-spin" />
        Cargando seguimientos…
      </div>
    )
  }

  function alternar(id: number) {
    setSeleccion((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function enviar() {
    const ids = seleccionados.slice(0, aEnviar).map((l) => l.id)
    if (ids.length === 0) return
    setConfirmar(false)
    const ok = await onEnviar(ids)
    if (ok) setSeleccion(new Set())
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 bg-sky-50 border border-sky-200 rounded-xl px-4 py-3">
        <Mail size={18} className="text-sky-600 shrink-0 mt-0.5" />
        <div className="text-sm text-sky-900 leading-relaxed space-y-1">
          <p>
            Segundo email a <strong>empresas</strong> que recibieron el primero hace entre{" "}
            {data.diasEspera} y {data.diasMax} días y siguen en «Contactado». Colegios y equipos
            (Campaña Septiembre), bajas, rebotes y quien ya lo recibió quedan fuera. Lleva el
            mismo pie legal y enlace de baja que el primero.
          </p>
          <p className="text-sky-800">
            <strong>Ojo:</strong> el sistema no lee tu bandeja de entrada. Si alguien te ha
            contestado, márcalo como «Respondió» en el Pipeline antes de enviar.
          </p>
        </div>
      </div>

      <div
        className={`flex items-center gap-2 text-sm px-4 py-2.5 rounded-lg border ${
          data.ventanaAbierta
            ? "bg-teal-50 border-teal-200 text-teal-700"
            : "bg-amber-50 border-amber-200 text-amber-800"
        }`}
      >
        <Clock size={15} className="shrink-0" />
        {data.ventanaAbierta
          ? `Ventana de envío abierta (${data.ventanaTexto}).`
          : `Fuera de la ventana de envío: solo se envía ${data.ventanaTexto}. Puedes revisar, pero no enviar.`}
      </div>

      {listos.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Mail size={32} className="mx-auto mb-3 text-slate-200" />
          <p className="text-sm text-slate-400">Ahora mismo nadie está listo para el seguimiento.</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
            <span className="text-sm font-medium text-slate-700">
              Listos para el seguimiento ({listos.length})
            </span>
            <button
              onClick={() => setSeleccion(new Set(listos.map((l) => l.id)))}
              className="ml-auto text-xs font-medium text-teal-700 hover:underline"
            >
              Seleccionar todos
            </button>
            {seleccion.size > 0 && (
              <button
                onClick={() => setSeleccion(new Set())}
                className="text-xs font-medium text-slate-500 hover:underline"
              >
                Quitar selección
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-50">
            {listos.map((l) => (
              <div key={l.id}>
                <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={seleccion.has(l.id)}
                    onChange={() => alternar(l.id)}
                    className="h-4 w-4 accent-teal-600 shrink-0"
                    aria-label={`Seleccionar ${l.name}`}
                  />
                  <button
                    onClick={() => setAbierto(abierto === l.id ? null : l.id)}
                    className="flex-1 min-w-0 flex items-center gap-2 text-left"
                  >
                    {abierto === l.id ? (
                      <ChevronDown size={14} className="text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight size={14} className="text-slate-400 shrink-0" />
                    )}
                    <span className="min-w-0">
                      <span className="block text-sm text-slate-800 truncate">{l.name}</span>
                      <span className="block text-xs text-slate-400 truncate">
                        {l.email}
                        {l.city ? ` · ${l.city}` : ""} · primer email el {fecha(l.primerEnvio)} (hace{" "}
                        {l.dias} días) · asunto {l.variante}
                      </span>
                    </span>
                  </button>
                </div>
                {abierto === l.id && (
                  <div className="px-4 sm:px-11 pb-4">
                    <div className="border border-slate-200 rounded-lg bg-slate-50 p-3 text-sm">
                      <p className="text-slate-500 text-xs mb-1">Asunto</p>
                      <p className="font-medium text-slate-800 mb-3">{l.subject}</p>
                      <p className="whitespace-pre-line text-slate-700 leading-relaxed">{l.body}</p>
                      <p className="mt-3 text-xs text-slate-400 italic">
                        + pie legal y enlace de baja, añadidos por el sistema al enviar
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-t border-slate-100 bg-slate-50">
            <span className="text-xs text-slate-500">
              {seleccionados.length} seleccionado{seleccionados.length !== 1 ? "s" : ""} · cuota de
              hoy {quota.sentToday}/{quota.max} (compartida con los primeros emails)
            </span>
            {confirmar ? (
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs text-slate-600">
                  ¿Enviar {aEnviar} correo{aEnviar !== 1 ? "s" : ""} reales?
                </span>
                <button
                  onClick={() => setConfirmar(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-white"
                >
                  Cancelar
                </button>
                <button
                  onClick={enviar}
                  disabled={busy}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg disabled:opacity-50"
                >
                  Sí, enviar {aEnviar}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmar(true)}
                disabled={!data.ventanaAbierta || aEnviar === 0 || busy}
                className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg disabled:opacity-50"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                Enviar seguimiento
              </button>
            )}
          </div>
          {seleccionados.length > aEnviar && (
            <p className="flex items-center gap-1.5 px-4 pb-3 bg-slate-50 text-xs text-amber-700">
              <AlertTriangle size={13} />
              Solo caben {aEnviar} en la cuota de hoy; el resto queda para otro día.
            </p>
          )}
        </div>
      )}

      {data.pronto.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <p className="px-4 py-3 border-b border-slate-100 text-sm font-medium text-slate-700">
            Próximamente ({data.pronto.length})
          </p>
          <div className="divide-y divide-slate-50">
            {data.pronto.map((p) => (
              <div key={p.id} className="px-4 py-2 text-sm flex items-center gap-2">
                <span className="flex-1 min-w-0 truncate text-slate-700">{p.name}</span>
                <span className="text-xs text-slate-400 shrink-0">
                  primer email el {fecha(p.primerEnvio)} · faltan {p.diasRestantes} día
                  {p.diasRestantes !== 1 ? "s" : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.caducados > 0 && (
        <p className="text-xs text-slate-400">
          {data.caducados} empresa{data.caducados !== 1 ? "s" : ""} contactada
          {data.caducados !== 1 ? "s" : ""} hace más de {data.diasMax} días no entra
          {data.caducados !== 1 ? "n" : ""}: el texto dice «te escribí hace unos días» y no les
          cuadraría.
        </p>
      )}
    </div>
  )
}
