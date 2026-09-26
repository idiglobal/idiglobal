import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { parseUnsubscribeToken } from "@/lib/unsubscribe"
import { CheckCircle, XCircle, MailX } from "lucide-react"

export const metadata = { title: "Baja de comunicaciones — Identikglobal" }

// La baja NO se ejecuta al abrir el enlace, sino al pulsar el boton. Las
// pasarelas de seguridad corporativas (antivirus de correo, Safe Links) siguen
// todos los enlaces del email para escanearlos, y con la baja en el GET daban
// de baja solas a leads que nunca lo pidieron: dos direcciones de @l-h.cat se
// dieron de baja con 2 segundos de diferencia, 25 min despues del envio.
// Un POST no lo disparan, y un clic de mas sigue cumpliendo la LSSI art. 21.
async function confirmarBaja(formData: FormData) {
  "use server"

  const token = String(formData.get("token") ?? "")
  const leadId = parseUnsubscribeToken(token)
  if (!leadId) redirect(`/baja/${encodeURIComponent(token)}`)

  const lead = await prisma.prospectLead.findUnique({ where: { id: leadId } })
  if (lead?.email) {
    const email = lead.email.trim().toLowerCase()
    await prisma.$transaction(async (tx) => {
      await tx.prospectSuppression.upsert({
        where: { email },
        update: {},
        create: { email, reason: "baja", note: `Baja vía enlace, lead #${leadId}` },
      })
      await tx.prospectLead.update({
        where: { id: leadId },
        data: { status: "descartado" },
      })
    })
  }

  redirect(`/baja/${encodeURIComponent(token)}?hecho=1`)
}

export default async function BajaPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ hecho?: string }>
}) {
  const { token } = await params
  const { hecho } = await searchParams
  const leadId = parseUnsubscribeToken(token)

  // Si ya estaba suprimida, se le dice y no se le pide confirmar otra vez
  let yaDeBaja = false
  if (leadId) {
    const lead = await prisma.prospectLead.findUnique({ where: { id: leadId } })
    if (lead?.email) {
      const existe = await prisma.prospectSuppression.findUnique({
        where: { email: lead.email.trim().toLowerCase() },
      })
      yaDeBaja = existe !== null
    }
  }

  const confirmada = Boolean(hecho) || yaDeBaja

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center shadow-sm">
        {!leadId ? (
          <>
            <XCircle size={44} className="mx-auto mb-4 text-slate-300" />
            <h1 className="text-lg font-semibold text-slate-900 mb-2">Enlace no válido</h1>
            <p className="text-sm text-slate-500">
              Este enlace de baja no es válido o ha caducado. Si quieres dejar de recibir
              emails, responde al último correo con la palabra BAJA.
            </p>
          </>
        ) : confirmada ? (
          <>
            <CheckCircle size={44} className="mx-auto mb-4 text-teal-500" />
            <h1 className="text-lg font-semibold text-slate-900 mb-2">Baja confirmada</h1>
            <p className="text-sm text-slate-500">
              No volverás a recibir comunicaciones comerciales de Identikglobal en esta
              dirección de correo. Disculpa las molestias.
            </p>
          </>
        ) : (
          <>
            <MailX size={44} className="mx-auto mb-4 text-slate-400" />
            <h1 className="text-lg font-semibold text-slate-900 mb-2">
              ¿Quieres darte de baja?
            </h1>
            <p className="text-sm text-slate-500 mb-6">
              Pulsa el botón y dejarás de recibir comunicaciones comerciales de
              Identikglobal en esta dirección de correo.
            </p>
            <form action={confirmarBaja}>
              <input type="hidden" name="token" value={token} />
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-700"
              >
                Confirmar baja
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
