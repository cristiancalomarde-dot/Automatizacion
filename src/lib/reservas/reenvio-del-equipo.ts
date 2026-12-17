import { encabezadosCopiados } from "@/lib/modo-prueba/leer-archivo";
import { AGENCIA_DESCONOCIDA, agenciaDelRemitente } from "./agencias";
import { htmlATexto } from "./html-a-texto";
import { sinMarcasDeFiltro } from "./respuestas";
import type { MailEntrada } from "./tipos";

/**
 * M3-65: un mail que el equipo reenvía a sales@ (`REENVIADORES_DEL_EQUIPO`)
 * entra como el de la agencia original. Con el cuerpo del reenvío se buscan
 * los encabezados copiados ("De: … Asunto: …", "From: … Subject: …",
 * "El …, X escribió:"); el primero cuya dirección es de una agencia del CSV es
 * el original. La entrada pasa a tener su remitente, su asunto (si el
 * encabezado no lo trae, el del reenvío sin "RV:/RE:/FW:/Fwd:/TR:/WG:") y su
 * agencia. La fecha, la huella, el Message-ID y el UID siguen siendo los del
 * reenvío: así no se vuelve a procesar. Sin encabezado de agencia: null.
 */

const PREFIJOS = /^(?:\s*(?:rv|re|fw|fwd|tr|wg)\s*:\s*)+/i;

export function asuntoSinPrefijos(asunto: string | null | undefined): string | null {
  return asunto?.replace(PREFIJOS, "").trim() || null;
}

/**
 * Corrección 2026-12-01 (fila 5b): el equipo responde a las agencias con copia
 * a sales@ y el citado trae el encabezado de la agencia. Un asunto que empieza
 * con una marca de respuesta (RE:/AW:/SV:/Antw:/R:) es una respuesta, no un
 * reenvío. "RV:" es reenvío (no respuesta); "Reserva:" no es "RE:". Las marcas
 * del filtro de spam del comienzo no cuentan (M3-66, `sinMarcasDeFiltro`).
 */
const RESPUESTA = /^\s*(?:re|aw|sv|antw|r)\s*:/i;

export function esRespuesta(asunto: string | null | undefined): boolean {
  return !!asunto && RESPUESTA.test(sinMarcasDeFiltro(asunto));
}

export function entradaDelReenvio(e: MailEntrada): MailEntrada | null {
  if (esRespuesta(e.asunto)) return null;
  const texto = e.cuerpoTexto?.trim() ? e.cuerpoTexto : e.cuerpoHtml ? htmlATexto(e.cuerpoHtml) : "";
  for (const enc of encabezadosCopiados(texto)) {
    if (!enc.direccion) continue;
    const agencia = agenciaDelRemitente(enc.direccion);
    if (agencia === AGENCIA_DESCONOCIDA) continue;
    const nombre = enc.remitente.replace(/\[mailto:[^\]]*\]|<[^>]*>/g, "").replace(/\s+en nombre de.*$/i, "").trim();
    return {
      ...e,
      remitente: enc.direccion,
      remitenteNombre: nombre && nombre.toLowerCase() !== enc.direccion ? nombre : null,
      asunto: enc.asunto ?? asuntoSinPrefijos(e.asunto),
      agencia,
    };
  }
  return null;
}
