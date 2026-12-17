import { NextResponse } from "next/server"
import { auth } from "@/auth"
import {
  DIAS_ESPERA_SEGUIMIENTO,
  DIAS_MAX_SEGUIMIENTO,
  VENTANA_ENVIO_TEXTO,
  candidatosSeguimiento,
  diasDesde,
  enVentanaEnvio,
  estadoPlazo,
  renderSeguimiento,
} from "@/lib/seguimiento"

async function requireAdmin() {
  const session = await auth()
  const role = (session?.user as { role?: string })?.role
  return role === "ADMIN"
}

/**
 * Lista para revisar el segundo toque: quién está listo (con el texto exacto
 * que recibirá), quién llega pronto a los 5 días y cuántos quedan fuera por
 * antigüedad. No encola nada: el envío siempre lo pulsa Eric.
 */
export async function GET() {
  if (!(await requireAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const ahora = new Date()
  const candidatos = await candidatosSeguimiento()

  const listos = []
  const pronto = []
  let caducados = 0

  for (const c of candidatos) {
    const estado = estadoPlazo(c.primerEnvio, ahora)
    const dias = diasDesde(c.primerEnvio, ahora)
    if (estado === "caducado") {
      caducados++
    } else if (estado === "pronto") {
      pronto.push({
        id: c.id,
        name: c.name,
        email: c.email,
        city: c.city,
        primerEnvio: c.primerEnvio.toISOString(),
        diasRestantes: DIAS_ESPERA_SEGUIMIENTO - dias,
      })
    } else {
      const { subject, body, variante } = renderSeguimiento(c)
      listos.push({
        id: c.id,
        name: c.name,
        email: c.email,
        city: c.city,
        category: c.category,
        primerEnvio: c.primerEnvio.toISOString(),
        dias,
        subject,
        body,
        variante,
      })
    }
  }

  return NextResponse.json({
    ventanaAbierta: enVentanaEnvio(ahora),
    ventanaTexto: VENTANA_ENVIO_TEXTO,
    diasEspera: DIAS_ESPERA_SEGUIMIENTO,
    diasMax: DIAS_MAX_SEGUIMIENTO,
    listos,
    pronto,
    caducados,
  })
}
