import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { SEGMENTS, MAX_SCRAPE_LIMIT, normalizarLeadIds } from "@/lib/prospeccion"
import {
  VENTANA_ENVIO_TEXTO,
  candidatosSeguimiento,
  enVentanaEnvio,
  estadoPlazo,
  renderSeguimiento,
} from "@/lib/seguimiento"
import type { Prisma } from "@/app/generated/prisma/client"

async function requireAdmin() {
  const session = await auth()
  const role = (session?.user as { role?: string })?.role
  return role === "ADMIN"
}

const JOB_TYPES = new Set([
  "scrape",
  "scrape_intent",
  "enrich",
  "filter",
  "verify",
  "generate",
  "send",
  "send_followup",
])

export async function GET() {
  if (!(await requireAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const jobs = await prisma.prospectJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
  })
  return NextResponse.json(jobs)
}

export async function POST(req: NextRequest) {
  if (!(await requireAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const body = await req.json()
  const { type, params } = body as { type: string; params?: Record<string, unknown> }
  const jsonParams = (params ?? {}) as Prisma.InputJsonValue

  // "qualify" es un atajo: encadena enrich → filter → verify → generate
  if (type === "qualify") {
    const chain = ["enrich", "filter", "verify", "generate"]
    const jobs = []
    for (const t of chain) {
      jobs.push(
        await prisma.prospectJob.create({
          data: { type: t, params: jsonParams },
        })
      )
    }
    return NextResponse.json(jobs, { status: 201 })
  }

  if (!JOB_TYPES.has(type))
    return NextResponse.json({ error: "Tipo de job inválido" }, { status: 400 })

  if (type === "send_followup") return encolarSeguimiento(params)

  // Validación específica del scrape
  if (type === "scrape") {
    const p = (params ?? {}) as { keyword?: string; city?: string; limit?: number; segment?: string }
    if (!p.keyword?.trim() || !p.city?.trim())
      return NextResponse.json({ error: "keyword y city son obligatorios" }, { status: 400 })
    if (!p.segment || !(p.segment in SEGMENTS))
      return NextResponse.json({ error: "Segmento inválido" }, { status: 400 })
    p.limit = Math.min(Math.max(1, Number(p.limit) || 15), MAX_SCRAPE_LIMIT)
  }

  // Validación del envío selectivo (ver CONTRATO_ENVIO_SELECTIVO.md).
  //
  // El worker interpreta "leadIds presente pero vacío" como "no enviar a nadie",
  // deliberadamente. Aquí cortamos antes: si la selección no deja ningún id
  // válido devolvemos 400 y no creamos el job, en vez de encolar uno que no
  // haría nada. La clave solo viaja si tiene contenido.
  let leadIdsLimpios: number[] | null = null
  if (type === "send") {
    const bruto = (params ?? {} as Record<string, unknown>).leadIds

    if (bruto !== undefined && bruto !== null) {
      const r = normalizarLeadIds(bruto)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
      leadIdsLimpios = r.ids
    }
  }
  const envioSelectivo = leadIdsLimpios !== null

  // Evitar duplicados en cola.
  //
  // Para `send` se relaja: encadenar varias tandas dirigidas es un uso legítimo,
  // así que se permite si el job nuevo es selectivo Y todos los que ya están en
  // cola también lo son. Cualquier envío masivo (sin leadIds) sigue bloqueando,
  // porque barrería igualmente a los leads que se acaban de seleccionar.
  const activos = await prisma.prospectJob.findMany({
    where: { type, status: { in: ["pending", "running"] } },
    select: { params: true },
  })

  if (activos.length > 0 && type !== "scrape") {
    const permitido =
      type === "send" &&
      envioSelectivo &&
      activos.every((j) => {
        const ids = (j.params as { leadIds?: unknown } | null)?.leadIds
        return Array.isArray(ids) && ids.length > 0
      })

    if (!permitido)
      return NextResponse.json(
        {
          error:
            type === "send"
              ? "Ya hay un envío en cola. Espera a que termine, o lanza tandas seleccionando leads concretos."
              : `Ya hay un job "${type}" en cola o ejecutándose`,
        },
        { status: 409 }
      )
  }

  // Se construyen explícitamente: los ids que se guardan son siempre los ya
  // normalizados, sin depender de que una mutación anterior se haya reflejado.
  const paramsFinales = {
    ...((params ?? {}) as Record<string, unknown>),
    ...(leadIdsLimpios ? { leadIds: leadIdsLimpios } : {}),
  } as Prisma.InputJsonValue

  const job = await prisma.prospectJob.create({
    data: { type, params: paramsFinales },
  })

  return NextResponse.json(job, { status: 201 })
}

/**
 * Segundo toque (email de seguimiento). Siempre selectivo: el panel manda los
 * ids que Eric ha revisado, nunca "todos".
 *
 * El texto lo renderiza AQUÍ el servidor con la misma función que la vista
 * previa del panel, y viaja en `params.mensajes`: el cliente no puede colar
 * texto propio, y el worker envía exactamente lo que se revisó. El worker
 * vuelve a comprobar cada lead (respondió, baja, plazo, ventana) justo antes
 * de enviarle.
 */
async function encolarSeguimiento(params: Record<string, unknown> | undefined) {
  if (!enVentanaEnvio())
    return NextResponse.json(
      { error: `El seguimiento solo se envía ${VENTANA_ENVIO_TEXTO}.` },
      { status: 409 }
    )

  const r = normalizarLeadIds(params?.leadIds)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })

  const activos = await prisma.prospectJob.count({
    where: { type: "send_followup", status: { in: ["pending", "running"] } },
  })
  if (activos > 0)
    return NextResponse.json(
      { error: "Ya hay un envío de seguimientos en cola. Espera a que termine." },
      { status: 409 }
    )

  const ahora = new Date()
  const candidatos = (await candidatosSeguimiento(r.ids)).filter(
    (c) => estadoPlazo(c.primerEnvio, ahora) === "listo"
  )
  if (candidatos.length === 0)
    return NextResponse.json(
      { error: "Ninguno de los seleccionados puede recibir ya el seguimiento." },
      { status: 400 }
    )

  // Se respeta el orden en que llegan los ids (el del panel).
  const porId = new Map(candidatos.map((c) => [c.id, c]))
  const mensajes = r.ids
    .map((id) => porId.get(id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => {
      const { subject, body, variante } = renderSeguimiento(c)
      return { leadId: c.id, subject, body, variante }
    })

  const job = await prisma.prospectJob.create({
    data: {
      type: "send_followup",
      params: { leadIds: mensajes.map((m) => m.leadId), mensajes } as Prisma.InputJsonValue,
    },
  })
  return NextResponse.json(job, { status: 201 })
}
