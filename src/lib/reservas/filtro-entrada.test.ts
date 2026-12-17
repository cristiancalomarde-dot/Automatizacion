import { describe, expect, it, vi } from "vitest";
import { AGENCIAS_QUE_SE_LEEN, decidirEntrada, TEXTO_SALTEO } from "./filtro-entrada";
import type { ReservaParaRespuesta } from "./respuestas";

/**
 * Qué mails pasan a la IA (spec M2-06 fila 3 y plan M2 §3, owner 2026-10-13
 * y 2026-10-14). Lo usan el modo prueba y la lectura de sales@ (M2-07). Datos
 * inventados.
 */

const ESPERA = "Falta el vuelo de llegada a Calama (CJC) para el traslado de OD030";
const reserva = (c: Partial<ReservaParaRespuesta> = {}): ReservaParaRespuesta => ({
  id: "r1",
  agencia: "Kilroy",
  booking_id: "DK0000077",
  estado: "para_revision",
  motivos_revision: [ESPERA],
  de_prueba: true,
  ...c,
});

const sinReservas = () => vi.fn(async () => [] as ReservaParaRespuesta[]);

describe("decidirEntrada", () => {
  it("las agencias que se leen hoy: Kilroy, TourRadar y Journaway (M2-09)", () => {
    expect([...AGENCIAS_QUE_SE_LEEN].sort()).toEqual(["Journaway", "Kilroy", "TourRadar"]);
  });

  it("un mail original de Kilroy o TourRadar se lee, sin consultar la base", async () => {
    const buscar = sinReservas();
    for (const [remitente, asunto] of [
      ["testtown@kilroy.dk", "DK0000042/abcd - Overland - KILROY booking request"],
      ["system@sent-via.netsuite.com", "Booking Statement 0000042 - 00000042 - vendorbill"],
      ["KILROY UK <travels@kilroy.co.uk>", "NEW BOOKING: UK0000042 - Inventado x1 - Iguazu Falls"],
      ["testtown@kilroy.dk", "dk0000042/abcd - overland - kilroy BOOKING request"],
    ]) {
      expect(await decidirEntrada({ remitente, asunto }, { buscarReservas: buscar, dePrueba: true })).toMatchObject({
        leer: true,
        motivo: "original",
      });
    }
    expect(buscar).not.toHaveBeenCalled();
  });

  describe("Kilroy (owner 2026-10-15): reserva nueva solo con 'NEW BOOKING' o 'KILROY booking request' en el asunto", () => {
    it("un pedido de cotización (cualquier formato, aun con un número adelante) no se lee: se registra, sin IA", async () => {
      for (const asunto of ["New request 6-days Buenos Aires + Uruguay 00736078 - Inventada", "KILROY - Madidi National Park", "NL0000077 - quote Patagonia 2 pax"]) {
        const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto }, { buscarReservas: sinReservas(), dePrueba: true });
        expect(d, asunto).toEqual({ leer: false, agencia: "Kilroy", motivo: "pedido_cotizacion", registrar: true });
      }
      expect(TEXTO_SALTEO.pedido_cotizacion).toBe("Es un pedido de cotización, no una reserva (por ahora no se lee)");
    });

    it("un original que nombra una reserva ya cargada (cambio, cancelación, vuelo) sigue entrando", async () => {
      const buscar = vi.fn(async () => [reserva({ estado: "recibida", motivos_revision: [] })]);
      const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto: "DK0000077" }, { buscarReservas: buscar, dePrueba: true });
      expect(d).toEqual({ leer: true, agencia: "Kilroy", motivo: "original", reservaIds: [] });
      expect(buscar).toHaveBeenCalledWith("DK0000077", "Kilroy");
    });

    it("el número de una reserva del otro modo (real/prueba) no cuenta", async () => {
      const buscar = vi.fn(async () => [reserva({ de_prueba: false })]);
      const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto: "NEW FLIGHT: DK0000077" }, { buscarReservas: buscar, dePrueba: true });
      expect(d).toMatchObject({ leer: false, motivo: "pedido_cotizacion" });
    });

    it("una copia sin asunto (un .docx sin encabezado) se decide por el cuerpo", async () => {
      const si = await decidirEntrada({ remitente: "oslo@kilroy.no", asunto: null, cuerpoTexto: "NEW BOOKING\nTour name: X" }, { buscarReservas: sinReservas(), dePrueba: true });
      expect(si).toMatchObject({ leer: true });
      const no = await decidirEntrada({ remitente: "oslo@kilroy.no", asunto: null, cuerpoTexto: "Could you quote a tour?" }, { buscarReservas: sinReservas(), dePrueba: true });
      expect(no).toMatchObject({ leer: false, motivo: "pedido_cotizacion" });
    });
  });

  describe("TourRadar (owner 2026-10-16): se lee solo el statement en PDF", () => {
    it("el mail 'BOOKING CONFIRMED' de tourradar.com (o un subdominio) no se lee: se registra, sin IA ni base", async () => {
      for (const [remitente, asunto] of [
        ["TourRadar <explore@mail.tourradar.com>", "BOOKING CONFIRMED - Booking #0000042"],
        ["msg@notify.tourradar.com", "New booking #0000042 is confirmed"],
        ["bookings@tourradar.com", "Booking confirmed"],
      ]) {
        const buscar = sinReservas();
        const d = await decidirEntrada({ remitente, asunto }, { buscarReservas: buscar, dePrueba: true });
        expect(d, remitente).toEqual({ leer: false, agencia: "TourRadar", motivo: "tourradar_solo_statement", registrar: true });
        expect(buscar).not.toHaveBeenCalled();
      }
      expect(TEXTO_SALTEO.tourradar_solo_statement).toBe(
        "De TourRadar se lee solo el estado de cuenta en PDF; este mail se registra sin leer",
      );
    });

    it("el statement (system@sent-via.netsuite.com) se sigue leyendo", async () => {
      const d = await decidirEntrada(
        { remitente: "TourRadar Finance <system@sent-via.netsuite.com>", asunto: "Booking Statement 0000042 - 00000042 - vendorcredit" },
        { buscarReservas: sinReservas(), dePrueba: true },
      );
      expect(d).toEqual({ leer: true, agencia: "TourRadar", motivo: "original", reservaIds: [] });
    });

    it("un segundo statement del mismo número (reserva ya cargada) se sigue leyendo", async () => {
      const buscar = vi.fn(async () => [reserva({ agencia: "TourRadar", booking_id: "0000042", avisos_vuelo: [ESPERA] })]);
      const d = await decidirEntrada(
        { remitente: "system@sent-via.netsuite.com", asunto: "Booking Statement 0000042 - 00000043 - vendorbill" },
        { buscarReservas: buscar, dePrueba: true },
      );
      expect(d).toEqual({ leer: true, agencia: "TourRadar", motivo: "original", reservaIds: [] });
    });

    it("owner 2026-10-16: una respuesta de TourRadar no se lee buscando vuelos, aunque la reserva espere el vuelo (van a mano, M4)", async () => {
      for (const asunto of ["Re: BOOKING CONFIRMED - Booking #0000042", "RE: Flight details 0000042", "Fwd: Re: Booking 0000042"]) {
        const buscar = vi.fn(async () => [reserva({ agencia: "TourRadar", booking_id: "0000042", avisos_vuelo: [ESPERA] })]);
        const d = await decidirEntrada({ remitente: "TourRadar <explore@mail.tourradar.com>", asunto }, { buscarReservas: buscar, dePrueba: true });
        expect(d, asunto).toEqual({ leer: false, agencia: "TourRadar", motivo: "tourradar_respuesta", registrar: false });
        expect(buscar).not.toHaveBeenCalled();
      }
      expect(TEXTO_SALTEO.tourradar_respuesta).toBe(
        "Es una respuesta de TourRadar: sus vuelos se cargan a mano, no se leen de los mails",
      );
    });
  });

  it("los pedidos a proveedores (HI Travel o un proveedor) no son de agencia", async () => {
    for (const remitente of ["operations@hitravel.com.ar", "reservas@proveedor-inventado.com.ar", ""]) {
      const d = await decidirEntrada({ remitente, asunto: "Reserva x4" }, { buscarReservas: sinReservas(), dePrueba: true });
      expect(d).toEqual({ leer: false, agencia: null, motivo: "no_es_agencia", registrar: false });
    }
    expect(TEXTO_SALTEO.no_es_agencia).toBe("No es un mail de agencia");
  });

  describe("Journaway (M2-09)", () => {
    it("un pedido de reserva original se lee: 'Program Booking', 'Activity Booking', 'Transfer + Activity Booking'", async () => {
      const buscar = sinReservas();
      for (const [remitente, asunto] of [
        ["operations@journaway.com", "Program Booking / Client Inventado / ID 65600000001"],
        ["Lea von journaway <de@journaway.com>", "de-DE Activity Booking / Client Inventado / ID 65600000002"],
        ["de@journaway.com", "de-DE Transfer + Activity Booking / Client Inventado / ID 65600000003"],
        ["otra@journaway.com", "program booking / client inventado / id 65600000004"],
      ]) {
        expect(await decidirEntrada({ remitente, asunto }, { buscarReservas: buscar, dePrueba: false })).toEqual({
          leer: true,
          agencia: "Journaway",
          motivo: "original",
          reservaIds: [],
        });
      }
      expect(buscar).not.toHaveBeenCalled();
    });

    it("sin asunto (una copia .docx del modo prueba), se mira el cuerpo: 'please book as follows'", async () => {
      const d = await decidirEntrada(
        { remitente: "de@journaway.com", asunto: null, cuerpoTexto: "Dear Team,\n\nplease book as follows and as per agreed rates" },
        { buscarReservas: sinReservas(), dePrueba: true },
      );
      expect(d).toMatchObject({ leer: true, agencia: "Journaway", motivo: "original" });
    });

    it("owner 2026-10-17: 'book' en el asunto, o 'please book' en el cuerpo aunque el asunto no diga booking", async () => {
      for (const m of [
        { remitente: "de@journaway.com", asunto: "Please book / Client Inventado / ID 65600000005" },
        { remitente: "de@journaway.com", asunto: "Neue Anfrage Client Inventado", cuerpoTexto: "Dear Team, please book as follows:" },
      ]) {
        expect(await decidirEntrada(m, { buscarReservas: sinReservas(), dePrueba: false })).toMatchObject({ leer: true, motivo: "original" });
      }
    });

    it("owner 2026-10-17: una cancelación se lee aunque la reserva no esté cargada", async () => {
      for (const m of [
        { remitente: "operations@journaway.com", asunto: "Cancellation / Client Inventado / ID 65600000009" },
        { remitente: "operations@journaway.com", asunto: "Please cancel Client Inventado" },
        { remitente: "de@journaway.com", asunto: "Stornierung / Client Inventado / ID 65600000010" },
        { remitente: "de@journaway.com", asunto: null, cuerpoTexto: "Dear Team, the client cancelled the trip." },
      ]) {
        expect(await decidirEntrada(m, { buscarReservas: sinReservas(), dePrueba: false })).toMatchObject({ leer: true, motivo: "original" });
      }
    });

    it("con asunto, 'cancellation' solo en el cuerpo (ej. 'free cancellation' de un boletín) no alcanza", async () => {
      const d = await decidirEntrada(
        { remitente: "newsletter@journaway.com", asunto: "Neue Reiseideen", cuerpoTexto: "Jetzt buchen mit free cancellation!" },
        { buscarReservas: sinReservas(), dePrueba: false },
      );
      expect(d).toMatchObject({ leer: false, motivo: "journaway_no_es_reserva" });
    });

    it("un original que no es un pedido de reserva se registra sin IA y sin reserva", async () => {
      const d = await decidirEntrada(
        { remitente: "newsletter@journaway.com", asunto: "Unsere Reiseideen für den Herbst", cuerpoTexto: "Hallo!" },
        { buscarReservas: sinReservas(), dePrueba: false },
      );
      expect(d).toEqual({ leer: false, agencia: "Journaway", motivo: "journaway_no_es_reserva", registrar: true });
      expect(TEXTO_SALTEO.journaway_no_es_reserva).toMatch(/De Journaway se leen solo los pedidos de reserva/);
    });

    it("un original que nombra una reserva ya cargada (cambio, cancelación) sigue por M2-04", async () => {
      const buscar = vi.fn(async () => [reserva({ agencia: "Journaway", booking_id: "65600000001", de_prueba: false, motivos_revision: [], estado: "recibida" })]);
      const d = await decidirEntrada(
        { remitente: "operations@journaway.com", asunto: "Cancellation / Client Inventado / ID 65600000001" },
        { buscarReservas: buscar, dePrueba: false },
      );
      expect(d).toMatchObject({ leer: true, agencia: "Journaway", motivo: "original" });
    });

    it("una respuesta ('RE: …') no se lee si la reserva no espera un vuelo, como en las demás agencias", async () => {
      const buscar = vi.fn(async () => [reserva({ agencia: "Journaway", booking_id: "65600000001", estado: "recibida", motivos_revision: [] })]);
      const d = await decidirEntrada(
        { remitente: "operations@journaway.com", asunto: "RE: Program Booking / Client Inventado / ID 65600000001" },
        { buscarReservas: buscar, dePrueba: true },
      );
      expect(d).toMatchObject({ leer: false, agencia: "Journaway", motivo: "respuesta_no_espera_vuelo" });
    });
  });

  it("Jysk no se lee, ni siquiera un original; el mail se registra (sin IA)", async () => {
    const d = await decidirEntrada(
      { remitente: "someone@jr.dk", asunto: "JY0000001 - Buenos Aires - 2 pax" },
      { buscarReservas: sinReservas(), dePrueba: true },
    );
    expect(d).toEqual({ leer: false, agencia: "Jysk", motivo: "jysk_no_se_lee", registrar: true });
  });

  it("una respuesta sin número de una reserva cargada no se lee", async () => {
    const buscar = sinReservas();
    const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto: "Re: Pax Inventado UK0000099" }, { buscarReservas: buscar, dePrueba: true });
    expect(d).toMatchObject({ leer: false, agencia: "Kilroy", motivo: "respuesta_sin_reserva" });
    expect(buscar).toHaveBeenCalledWith("Re: Pax Inventado UK0000099", "Kilroy");
  });

  it("una respuesta con marcas del filtro de spam y sin reserva cargada no se lee (M3-66, NL1604100)", async () => {
    const asunto = "****SPAM**** [POSIBLE MALWARE] Re: NEW BOOKING: NL1604100 - Ronald Robertus Huikeshoven x2";
    const d = await decidirEntrada({ remitente: "atde@kilroytravel.nl", asunto }, { buscarReservas: sinReservas(), dePrueba: false });
    expect(d).toMatchObject({ leer: false, agencia: "Kilroy", motivo: "respuesta_sin_reserva" });
  });

  it("una respuesta con la reserva cargada pero sin esperar vuelo no se lee", async () => {
    const buscar = vi.fn(async () => [reserva({ estado: "recibida", motivos_revision: [] })]);
    const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto: "Sv: Sv: RV: DK0000077 - Inventado" }, { buscarReservas: buscar, dePrueba: true });
    expect(d).toMatchObject({ leer: false, motivo: "respuesta_no_espera_vuelo" });
  });

  it("la excepción: 'Re: NEW FLIGHT' de una reserva que espera el vuelo se lee", async () => {
    const buscar = vi.fn(async () => [reserva()]);
    const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto: "Re: NEW FLIGHT: DK0000077 /emri - Overland" }, { buscarReservas: buscar, dePrueba: true });
    expect(d).toEqual({ leer: true, agencia: "Kilroy", motivo: "espera_vuelo", reservaIds: ["r1"] });
  });

  it("prueba y real no se mezclan: una reserva real no habilita leer la respuesta de una corrida de prueba", async () => {
    const buscar = vi.fn(async () => [reserva({ de_prueba: false })]);
    const d = await decidirEntrada({ remitente: "testtown@kilroy.dk", asunto: "Re: NEW FLIGHT: DK0000077" }, { buscarReservas: buscar, dePrueba: true });
    expect(d).toMatchObject({ leer: false, motivo: "respuesta_sin_reserva" });
  });
});
