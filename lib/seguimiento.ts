// Segundo toque de prospección: el email de seguimiento a empresas que
// recibieron el primero y no han contestado.
//
// La app es la ÚNICA fuente del texto: el worker no tiene plantilla. Al
// encolar, la API renderiza cada mensaje con `renderSeguimiento()` y lo mete en
// los params del job; el worker envía exactamente eso (más el pie legal y el
// enlace de baja, que añade él). Así lo que Eric revisa en el panel es,
// palabra por palabra, lo que sale.
//
// Texto aprobado el 17/12/2026 (vault: oficina/borradores/
// 2026-12-17-identikglobal-email-seguimiento-empresas.md), con un cambio
// pedido por Eric: el primer email ya puede mencionar "cantidades pequeñas"
// (va en la propuesta de valor del prompt), así que la frase ya no se presenta
// como novedad ("quizá no te dije") sino con "Por si te sirve".

import { Prisma } from "@/app/generated/prisma/client"
import { prisma } from "@/lib/prisma"

/** Días mínimos desde el primer email antes de ofrecer el seguimiento. */
export const DIAS_ESPERA_SEGUIMIENTO = 5

/**
 * Antigüedad máxima del primer email. El texto dice "te escribí hace unos
 * días": a quien se escribió hace meses (envíos de julio-septiembre) no le
 * cuadra, así que esos no entran en este seguimiento.
 */
export const DIAS_MAX_SEGUIMIENTO = 14

/** Ventana de envío: martes a jueves, 8:00-12:00, hora de Madrid. */
export const VENTANA_ENVIO_TEXTO = "martes a jueves, de 8:00 a 12:00 (hora de Madrid)"
const DIAS_VENTANA = new Set(["Tue", "Wed", "Thu"])
const HORA_INICIO = 8
const HORA_FIN = 12

export function enVentanaEnvio(ahora: Date = new Date()): boolean {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(ahora)
  const dia = partes.find((p) => p.type === "weekday")?.value ?? ""
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? -1)
  return DIAS_VENTANA.has(dia) && hora >= HORA_INICIO && hora < HORA_FIN
}

/**
 * Nombre de empresa presentable para el saludo y el asunto. Los nombres de
 * Google Maps vienen a veces con coletillas ("Limpiezas Sol - Limpieza de
 * oficinas | Barcelona"): se corta en el primer separador.
 */
export function nombreEmpresa(nombre: string): string {
  const limpio = nombre.replace(/\s+/g, " ").trim()
  const primero = limpio.split(/\s+[|·–—-]\s+/)[0]?.trim() ?? ""
  return primero.length >= 3 ? primero : limpio
}

export type VarianteAsunto = "A" | "B"

/** Reparto A/B determinista por id: el mismo lead siempre recibe el mismo asunto. */
export function varianteAsunto(leadId: number): VarianteAsunto {
  return leadId % 2 === 0 ? "A" : "B"
}

export function renderSeguimiento(lead: { id: number; name: string }): {
  subject: string
  body: string
  variante: VarianteAsunto
} {
  const empresa = nombreEmpresa(lead.name)
  const variante = varianteAsunto(lead.id)
  const subject =
    variante === "A"
      ? `${empresa}: ¿cuántas prendas necesitarías?`
      : `Sobre lo que te escribí de ${empresa}`

  const body = [
    `Hola, ${empresa}:`,
    "",
    "Te escribí hace unos días y no quiero que se quede perdido.",
    "",
    "Por si te sirve: trabajamos pedidos desde cantidades pequeñas, así que no hace falta " +
      "un volumen grande para empezar. Y si quieres arrancar el año con la ropa ya resuelta, " +
      "es buen momento para planificarlo.",
    "",
    "¿Cuántas prendas necesitarías, más o menos? Con una cifra aproximada te paso una propuesta.",
    "",
    "Un saludo,",
    "",
    "Eric Martínez",
    "Identikglobal",
    "comercial@identikglobal.com",
  ].join("\n")

  return { subject, body, variante }
}

export type CandidatoSeguimiento = {
  id: number
  name: string
  email: string
  city: string | null
  category: string | null
  segment: string
  primerEnvio: Date
}

/**
 * Leads que pueden recibir el seguimiento, con la fecha de su primer email.
 *
 * Misma regla que `seguimiento.py::SQL_CANDIDATOS` en el worker (que vuelve a
 * comprobarla lead a lead justo antes de enviar; esta es la que ve Eric):
 * - solo empresas: fuera Campaña Septiembre (colegios/equipos), campaign NULL
 * - estado 'contactado': ni respondió, ni reunión, ni descartado
 * - email no suprimido (bajas, rebotes, quejas) ni inválido
 * - su primer email no rebotó ni fue marcado como spam
 * - todavía no ha recibido el seguimiento
 *
 * El plazo (5 a 14 días) se filtra fuera, para poder enseñar también los que
 * aún no han llegado a los 5 días.
 */
export async function candidatosSeguimiento(leadIds?: number[]): Promise<CandidatoSeguimiento[]> {
  const filtroIds =
    leadIds && leadIds.length > 0
      ? Prisma.sql`AND l.id IN (${Prisma.join(leadIds)})`
      : Prisma.empty

  const filas = await prisma.$queryRaw<
    {
      id: number
      name: string
      email: string
      city: string | null
      category: string | null
      segment: string
      primer_envio: Date
    }[]
  >`
    SELECT l.id, l.name, l.email, l.city, l.category, l.segment, p.primer_envio
    FROM prospect_leads l
    JOIN (
      SELECT lead_id, MIN(sent_at) AS primer_envio
      FROM prospect_send_logs
      WHERE success AND kind = 'inicial'
      GROUP BY lead_id
    ) p ON p.lead_id = l.id
    WHERE l.campaign IS NULL
      AND l.status = 'contactado'
      AND l.email IS NOT NULL
      AND l.email_status <> 'invalido'
      AND NOT EXISTS (
        SELECT 1 FROM prospect_suppressions s WHERE lower(s.email) = lower(l.email)
      )
      AND NOT EXISTS (
        SELECT 1 FROM prospect_send_logs g
        WHERE g.lead_id = l.id AND g.kind = 'seguimiento' AND g.success
      )
      AND NOT EXISTS (
        SELECT 1 FROM prospect_send_logs b
        WHERE b.lead_id = l.id AND b.delivery_status IN ('rebotado', 'spam')
      )
      ${filtroIds}
    ORDER BY p.primer_envio ASC, l.id ASC
  `

  return filas.map((f) => ({
    id: f.id,
    name: f.name,
    email: f.email,
    city: f.city,
    category: f.category,
    segment: f.segment,
    primerEnvio: f.primer_envio,
  }))
}

const DIA_MS = 24 * 60 * 60 * 1000

/** Días completos desde el primer email. */
export function diasDesde(fecha: Date, ahora: Date = new Date()): number {
  return Math.floor((ahora.getTime() - fecha.getTime()) / DIA_MS)
}

export function estadoPlazo(
  primerEnvio: Date,
  ahora: Date = new Date()
): "listo" | "pronto" | "caducado" {
  const dias = diasDesde(primerEnvio, ahora)
  if (dias < DIAS_ESPERA_SEGUIMIENTO) return "pronto"
  if (dias > DIAS_MAX_SEGUIMIENTO) return "caducado"
  return "listo"
}
