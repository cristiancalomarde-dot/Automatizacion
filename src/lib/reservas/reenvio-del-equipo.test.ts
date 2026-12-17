// @vitest-environment node
import { describe, expect, it } from "vitest";
import { esReenviadorDelEquipo, REENVIADORES_DEL_EQUIPO } from "./agencias";
import { asuntoSinPrefijos, entradaDelReenvio, esRespuesta } from "./reenvio-del-equipo";
import type { MailEntrada } from "./tipos";

// Spec M3-65: el reenvío del equipo entra como la agencia original (fila 2).

const reenvio = (o: Partial<MailEntrada>): MailEntrada => ({
  origen: "imap",
  carpeta: "inbox",
  imapUidvalidity: 7,
  imapUid: 42,
  messageId: "<reenvio-1@hitravel.com.ar>",
  huella: "reenvio-1@hitravel.com.ar",
  remitente: "ccalomarde@hitravel.com.ar",
  remitenteNombre: "Cristian",
  asunto: "RV: de-DE Activity Booking / Client Ejemplo / ID 65612345678",
  fechaMail: "2026-12-01T12:00:00.000Z",
  cuerpoTexto: "",
  dePrueba: false,
  ...o,
});

const OUTLOOK = [
  "Te lo paso para que entre.",
  "",
  "De: Agente Ejemplo von journaway <de@journaway.com>",
  "Enviado el: lunes, 30 de noviembre de 2026 10:15",
  "Para: Operaciones <operations@hitravel.com.ar>",
  "Asunto: de-DE Activity Booking / Client Ejemplo / ID 65612345678",
  "",
  "Dear partner, please book the following services.",
].join("\n");

const INGLES = [
  "From: Agente Ejemplo <de@journaway.com>",
  "Sent: Monday, 30 November 2026 10:15 AM",
  "To: operations@hitravel.com.ar",
  "Subject: Program Booking / Client Ejemplo / ID 65612345678",
  "",
  "Please book.",
].join("\n");

const GMAIL = [
  "",
  "---------- Forwarded message ---------",
  "From: TourRadar <system@sent-via.netsuite.com>",
  "Date: Mon, Nov 30, 2026 at 10:15 AM",
  "Subject: Booking Statement 123 - 456 - vendorbill",
  "To: <operations@hitravel.com.ar>",
  "",
  "See attached.",
].join("\n");

describe("REENVIADORES_DEL_EQUIPO", () => {
  it("son exactamente ccalomarde@ y operaciones3@; ninguna otra dirección de hitravel.com.ar cuenta", () => {
    expect([...REENVIADORES_DEL_EQUIPO].sort()).toEqual(["ccalomarde@hitravel.com.ar", "operaciones3@hitravel.com.ar"]);
    expect(esReenviadorDelEquipo("ccalomarde@hitravel.com.ar")).toBe(true);
    expect(esReenviadorDelEquipo("Cristian <CCalomarde@hitravel.com.ar>")).toBe(true);
    expect(esReenviadorDelEquipo("operaciones3@hitravel.com.ar")).toBe(true);
    for (const otra of ["sales@hitravel.com.ar", "operations@hitravel.com.ar", "ccalomarde@otro.com", "", "x"]) {
      expect(esReenviadorDelEquipo(otra), otra).toBe(false);
    }
  });
});

describe("asuntoSinPrefijos", () => {
  it("saca RV:/RE:/FW:/Fwd:/TR:/WG: de adelante (también encadenados)", () => {
    expect(asuntoSinPrefijos("RV: Booking X")).toBe("Booking X");
    expect(asuntoSinPrefijos("Fwd: RE: fw: Booking X")).toBe("Booking X");
    expect(asuntoSinPrefijos("TR: WG: Booking X")).toBe("Booking X");
    expect(asuntoSinPrefijos("Booking RE: X")).toBe("Booking RE: X");
    expect(asuntoSinPrefijos(null)).toBeNull();
    expect(asuntoSinPrefijos("RV: ")).toBeNull();
  });
});

describe("entradaDelReenvio (fila 2)", () => {
  it("Outlook en castellano desde ccalomarde@: remitente, asunto y agencia de Journaway; huella, Message-ID, UID y fecha del reenvío", () => {
    const e = reenvio({ cuerpoTexto: OUTLOOK });
    const r = entradaDelReenvio(e);
    expect(r).toMatchObject({
      remitente: "de@journaway.com",
      remitenteNombre: "Agente Ejemplo von journaway",
      asunto: "de-DE Activity Booking / Client Ejemplo / ID 65612345678",
      agencia: "Journaway",
      messageId: e.messageId,
      huella: e.huella,
      imapUid: 42,
      imapUidvalidity: 7,
      carpeta: "inbox",
      fechaMail: e.fechaMail,
      cuerpoTexto: OUTLOOK,
      dePrueba: false,
    });
  });

  it("desde operaciones3@ con encabezado en inglés (From:/Subject:)", () => {
    const r = entradaDelReenvio(reenvio({ remitente: "operaciones3@hitravel.com.ar", asunto: "FW: algo", cuerpoTexto: INGLES }));
    expect(r).toMatchObject({ remitente: "de@journaway.com", asunto: "Program Booking / Client Ejemplo / ID 65612345678", agencia: "Journaway" });
  });

  it("reenvío de Gmail ('---------- Forwarded message'): cualquier agencia del CSV, con su remitente exacto", () => {
    const r = entradaDelReenvio(reenvio({ asunto: "Fwd: Booking Statement 123 - 456 - vendorbill", cuerpoTexto: GMAIL }));
    expect(r).toMatchObject({ remitente: "system@sent-via.netsuite.com", asunto: "Booking Statement 123 - 456 - vendorbill", agencia: "TourRadar" });
  });

  it("el primer encabezado de agencia manda: los del equipo de más arriba no cuentan", () => {
    const cuerpo = ["De: Operaciones <operations@hitravel.com.ar>", "Asunto: RV: x", "", OUTLOOK].join("\n");
    expect(entradaDelReenvio(reenvio({ cuerpoTexto: cuerpo }))?.remitente).toBe("de@journaway.com");
  });

  it("'El …, X escribió:' sin asunto: el asunto es el del reenvío sin el prefijo", () => {
    const cuerpo = ["mirá", "", "El lun, 30 nov 2026 a las 10:15, de@journaway.com escribió:", "> please book"].join("\n");
    const r = entradaDelReenvio(reenvio({ asunto: "RV: RE: de-DE Activity Booking / ID 65612345678", cuerpoTexto: cuerpo }));
    expect(r).toMatchObject({ remitente: "de@journaway.com", asunto: "de-DE Activity Booking / ID 65612345678", agencia: "Journaway" });
  });

  it("sin texto plano, mira el HTML", () => {
    const html = "<div>Hola</div><div><b>De:</b> Agente &lt;de@journaway.com&gt;<br><b>Asunto:</b> Booking ID 65612345678</div>";
    const r = entradaDelReenvio(reenvio({ cuerpoTexto: null, cuerpoHtml: html }));
    expect(r).toMatchObject({ remitente: "de@journaway.com", asunto: "Booking ID 65612345678", agencia: "Journaway" });
  });

  it("sin encabezado de agencia (o de una agencia que no está en el CSV, como Tourhub): null", () => {
    expect(entradaDelReenvio(reenvio({ cuerpoTexto: "sin encabezados" }))).toBeNull();
    expect(entradaDelReenvio(reenvio({ cuerpoTexto: "De: Tourhub <bookings@tourhub.co>\nAsunto: Booking 1" }))).toBeNull();
    expect(entradaDelReenvio(reenvio({ cuerpoTexto: null, cuerpoHtml: null }))).toBeNull();
  });
});

// Corrección 2026-12-01 (fila 5b): operaciones3@ responde a las agencias con copia a sales@; el citado trae
// el encabezado de la agencia. Una respuesta no es un reenvío.
describe("esRespuesta (fila 5b)", () => {
  it("asuntos reales de respuestas del equipo: RE:/AW:/SV:/Antw:/R:, sin importar mayúsculas ni espacios", () => {
    for (const asunto of [
      "RE: NEW BOOKING DK1603233/emoe - Ejemplo - KILROY booking request",
      "RE: de-DE Activity Booking / Client Noell / ID 68537027513",
      "RE: TOP URGENT/ Client Wagner / ID 58163799921",
      "Re: algo",
      "re:algo",
      "  RE : algo",
      "AW: Program Booking / Client X / ID 1",
      "SV: Booking",
      "Antw: Booking",
      "R: Booking",
      "RE: RV: Booking",
    ]) {
      expect(esRespuesta(asunto), asunto).toBe(true);
    }
  });

  it("reenvíos y asuntos sin prefijo no son respuesta; 'RV:' tampoco, ni palabras que empiezan con 're'", () => {
    for (const asunto of [
      "Program Booking / Client Thüner / ID 68771043909 // SPAP05",
      "RV: CONSULTA Booking / Client Ejemplo",
      "RV: RE: de-DE Activity Booking / ID 65612345678",
      "FW: Booking",
      "Fwd: Booking",
      "TR: Booking",
      "WG: Booking",
      "Reserva: Booking",
      "Request: Booking",
      "Rv: algo",
      "Booking RE: X",
      "",
      null,
      undefined,
    ]) {
      expect(esRespuesta(asunto), String(asunto)).toBe(false);
    }
  });

  it("las marcas del filtro de spam no esconden la respuesta (M3-66)", () => {
    expect(esRespuesta("****SPAM**** [POSIBLE MALWARE] Re: NEW BOOKING: NL1604100 - Ronald Robertus Huikeshoven x2")).toBe(true);
    expect(esRespuesta("[SPAM] RE: Booking")).toBe(true);
    expect(esRespuesta("****SPAM**** NEW BOOKING: NL0000042")).toBe(false);
    expect(esRespuesta("[EXTERNAL] RV: Booking")).toBe(false);
  });

  it("por defensa, entradaDelReenvio devuelve null si el asunto del sobre es una respuesta", () => {
    expect(entradaDelReenvio(reenvio({ asunto: "RE: de-DE Activity Booking / Client Noell / ID 68537027513", cuerpoTexto: OUTLOOK }))).toBeNull();
    expect(entradaDelReenvio(reenvio({ asunto: "Program Booking / Client Thüner / ID 68771043909 // SPAP05", cuerpoTexto: OUTLOOK }))?.agencia).toBe(
      "Journaway",
    );
  });
});
