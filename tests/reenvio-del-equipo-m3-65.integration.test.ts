// @vitest-environment node
//
// Spec M3-65 — el reenvío del equipo entra como la agencia original. La lectura
// de sales@ (M2-07) con una casilla IMAP FALSA, contra la BASE DE PRUEBAS y con
// la IA FALSA (no gasta). Filas 1, 3, 4, 5 y 5b.
//
// Lo que crea la lectura nace real (#11 de M2-07): al terminar se le pone la
// marca de prueba y se borra solo eso (registro-de-prueba.ts).
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RegistroUsoIA } from "@/lib/ia/techo-gasto";
import { abrirCasillaImap } from "@/lib/lectura-sales/casilla";
import { leerSales } from "@/lib/lectura-sales/corrida";
import { respuestaCon } from "@/lib/reservas/__fixtures__/cargar";
import { cargarDependenciasReservas, type DependenciasReservas } from "@/lib/reservas/emparejar/reservas-del-mail";
import { leerMailConIA, type ClienteMensajesIA } from "@/lib/reservas/extraer";
import { fichaIAJournaway, textoJournaway } from "./fixtures/journaway/fichas";
import { tomarBloqueoDatosDePrueba } from "./helpers/bloqueo-datos-de-prueba";
import { credencialesSupabaseDisponibles } from "./helpers/entorno-supabase";
import { comandosDeEscritura, crearImapFalso, emlSintetico, type ImapFalso } from "./helpers/imap-falso";
import { crearRegistroDePrueba } from "./helpers/registro-de-prueba";

const registro = crearRegistroDePrueba();
const DIA = 86_400_000;
const USUARIO = "sales@falso.test";
const CLAVE = `clave-falsa-${randomUUID()}`;
/** Un ID de Journaway (11 dígitos) único por corrida del test. */
const ID_JW = `658${String(Date.now()).slice(-8)}`;
const ASUNTO_JW = `de-DE Activity Booking / Client Ejemplo / ID ${ID_JW}`;

const registroMes = (): RegistroUsoIA => ({ gastoDelMes: async () => 0, sumar: async () => {} });

function iaFalsa() {
  const create = vi.fn(async () => respuestaCon({ ...fichaIAJournaway("B"), numero_reserva: { valor: `ID ${ID_JW}`, confianza: 1 } }));
  return { cliente: { messages: { create } } as unknown as ClienteMensajesIA, create };
}

/** El reenvío de Outlook: la nota del equipo, el encabezado copiado y el mail de Journaway. */
const cuerpoReenvio = [
  "Este no vino con copia a sales@, lo paso.",
  "",
  "De: Agente Ejemplo von journaway <de@journaway.com>",
  "Enviado el: lunes, 30 de noviembre de 2026 10:15",
  "Para: Operaciones <operations@hitravel.com.ar>",
  `Asunto: ${ASUNTO_JW}`,
  "",
  textoJournaway("B").split("\n\n").slice(1).join("\n\n"),
]
  .join("\n")
  .replace(/\n/g, "\r\n");

(credencialesSupabaseDisponibles() ? describe : describe.skip)(
  "M3-65 — el reenvío del equipo entra como la agencia original (casilla falsa, base de pruebas, IA falsa)",
  { timeout: 240_000 },
  () => {
    let admin: SupabaseClient;
    let soltarBloqueo: () => void;
    let deps: DependenciasReservas;
    let falso: ImapFalso;
    const corridas: string[] = [];
    const guardados: string[] = [];
    const ids = {
      reenvio: `<m3-65-${randomUUID()}@hitravel.com.ar>`,
      sinAgencia: `<m3-65-${randomUUID()}@hitravel.com.ar>`,
      respuesta: `<m3-65-${randomUUID()}@hitravel.com.ar>`,
    };
    const uids = { reenvio: 0, equipo: 0, sinAgencia: 0, respuesta: 0 };

    const correr = async (ia: ReturnType<typeof iaFalsa>) => {
      const resumen = await leerSales({
        admin,
        origen: "manual",
        casilla: () => abrirCasillaImap({ host: "127.0.0.1", puerto: falso.puerto, seguro: false, usuario: USUARIO, clave: CLAVE, esperaMs: 3_000 }),
        registroUso: registroMes(),
        alcance: () => guardados,
        alGuardar: (id) => {
          guardados.push(id);
          registro.mail(id);
        },
        leer: (mail, ctx) => leerMailConIA(mail, { cliente: ia.cliente, registro: ctx.registro, mes: "2026-12", mailRecibidoId: ctx.mailRecibidoId }),
        deps: () => deps,
      });
      if (resumen.id) corridas.push(resumen.id);
      return resumen;
    };

    beforeAll(async () => {
      soltarBloqueo = await tomarBloqueoDatosDePrueba();
      admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      deps = await cargarDependenciasReservas(admin);
      if (!deps.journaway?.catalogo.paquetes.some((p) => p.codigo === "SPAP05")) {
        throw new Error("La base de pruebas no tiene el catálogo de Journaway (M2-08): correr importar:journaway en pruebas.");
      }
      falso = await crearImapFalso({ usuario: USUARIO, clave: CLAVE, carpetas: [{ path: "INBOX" }, { path: "INBOX.spam" }] });
      const fecha = new Date(Date.now() - DIA);
      uids.reenvio = falso.agregar("INBOX", {
        fuente: emlSintetico({ de: "Cristian <ccalomarde@hitravel.com.ar>", asunto: `RV: ${ASUNTO_JW}`, fecha, messageId: ids.reenvio, cuerpo: cuerpoReenvio }),
        fecha,
      });
      uids.equipo = falso.agregar("INBOX", {
        fuente: emlSintetico({ de: "Operaciones <operations@hitravel.com.ar>", asunto: `RV: ${ASUNTO_JW}`, fecha, cuerpo: cuerpoReenvio }),
        fecha,
      });
      uids.sinAgencia = falso.agregar("INBOX", {
        fuente: emlSintetico({
          de: "operaciones3@hitravel.com.ar",
          asunto: "RV: algo interno",
          fecha,
          messageId: ids.sinAgencia,
          cuerpo: "De: Proveedor <reservas@proveedor-ejemplo.com>\r\nAsunto: Confirmación\r\n\r\nConfirmado.",
        }),
        fecha,
      });
      // Fila 5b: operaciones3@ responde a Kilroy con copia a sales@; el citado trae el encabezado de Kilroy.
      uids.respuesta = falso.agregar("INBOX", {
        fuente: emlSintetico({
          de: "operaciones3@hitravel.com.ar",
          asunto: "RE: NEW BOOKING DK1603233/emoe - Ejemplo - KILROY booking request",
          fecha,
          messageId: ids.respuesta,
          cuerpo: [
            "Hola, confirmado.",
            "",
            "De: Kilroy Ejemplo <aarhus@kilroy.dk>",
            "Enviado el: lunes, 30 de noviembre de 2026 09:00",
            "Para: operaciones3@hitravel.com.ar",
            "CC: sales@hitravel.com.ar",
            "Asunto: NEW BOOKING DK1603233/emoe - Ejemplo - KILROY booking request",
            "",
            "Please book the following services.",
          ].join("\r\n"),
        }),
        fecha,
      });
    }, 420_000);

    afterAll(async () => {
      try {
        if (registro.mails.length) {
          const { data } = await admin.from("reserva").select("id").in("mail_recibido_id", [...registro.mails]);
          const reservas = (data ?? []).map((r) => r.id);
          if (reservas.length) await admin.from("reserva").update({ de_prueba: true }).in("id", reservas);
          await admin.from("mail_recibido").update({ de_prueba: true }).in("id", [...registro.mails]);
        }
        await registro.limpiar(admin);
        if (corridas.length) await admin.from("lectura_casilla").delete().in("id", corridas);
        await falso?.detener();
      } finally {
        soltarBloqueo?.();
      }
    }, 120_000);

    it("filas 1, 3 y 4: el reenvío de ccalomarde@ se lee como Journaway y crea la reserva; operations@ no se baja; sin agencia no deja rastro", async () => {
      const ia = iaFalsa();
      const resumen = await correr(ia);
      expect(comandosDeEscritura(falso.comandos)).toEqual([]);

      // Fila 3: operations@ ni se baja. Fila 4: el reenvío sin agencia se baja, pero no gasta IA ni se guarda.
      // Fila 5b: la respuesta "RE: NEW BOOKING …" de operaciones3@ ni se baja, ni se lista, ni deja fila.
      expect(falso.cuerposPedidos.map((x) => x.uid).sort()).toEqual([uids.reenvio, uids.sinAgencia].sort());
      expect(ia.create).toHaveBeenCalledTimes(1);
      expect(guardados).toHaveLength(1);
      const { data: sinRastro } = await admin.from("mail_recibido").select("id").in("message_id", [ids.sinAgencia, ids.respuesta]);
      expect(sinRastro).toEqual([]);
      expect(resumen.listado.filter((i) => i.agencia === "Kilroy")).toEqual([]);

      expect(resumen.listado.filter((i) => i.motivo === "Reenvío del equipo: se decide con el cuerpo")).toHaveLength(2);
      expect(resumen).toMatchObject({ procesados: 1, reservas_nuevas: 1, errores: [] });

      // Fila 1: el mail guardado es el de Journaway, con el asunto original; Message-ID y UID del reenvío.
      const { data: mail } = await admin.from("mail_recibido").select("*").eq("id", guardados[0]).single();
      expect(mail).toMatchObject({
        remitente: "de@journaway.com",
        agencia: "Journaway",
        asunto: ASUNTO_JW,
        message_id: ids.reenvio,
        imap_uid: uids.reenvio,
        estado_lectura: "procesado",
      });
      const { data: reservas } = await admin.from("reserva").select("agencia,booking_id,estado,de_prueba").eq("mail_recibido_id", guardados[0]);
      expect(reservas).toEqual([{ agencia: "Journaway", booking_id: ID_JW, estado: "recibida", de_prueba: false }]);
    });

    it("fila 5: en la corrida siguiente el reenvío ya procesado no se vuelve a leer", async () => {
      const ia = iaFalsa();
      const pedidosAntes = falso.cuerposPedidos.length;
      const resumen = await correr(ia);
      expect(ia.create).not.toHaveBeenCalled();
      expect(guardados).toHaveLength(1);
      expect(resumen.listado.filter((i) => i.accion === "ya_procesado")).toHaveLength(1);
      // Solo se vuelve a bajar el reenvío sin agencia (no dejó rastro).
      expect(falso.cuerposPedidos.slice(pedidosAntes).map((x) => x.uid)).toEqual([uids.sinAgencia]);
    });
  },
);
