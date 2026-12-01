# M3-65 · El reenvío del equipo entra como la agencia original

**Depende de:** M3-64. Pedida por el owner el 2026-12-01. Journaway manda algunas reservas sin copia a sales@. El owner
las reenvía a sales@ desde su casilla, pero la lectura (M2-07) decide la agencia solo por el remitente del sobre:
`@hitravel.com.ar` no es agencia y el mail se saltea sin bajarse ni dejar rastro (#10). Hoy hay 2 reenvíos así sin leer.
El owner quiere usarlo también como forma de "pasar a mano" cualquier reserva al sistema.

## 1. Qué pasa
- **Reenviadores del equipo**, por ahora dos direcciones exactas: `ccalomarde@hitravel.com.ar` y
  `operaciones3@hitravel.com.ar` (constante en código, `REENVIADORES_DEL_EQUIPO` en `src/lib/reservas/agencias.ts`). Ninguna
  otra dirección de `hitravel.com.ar` cuenta.
- En la corrida de sales@ (`src/lib/lectura-sales/corrida.ts`), un sobre de un reenviador **no se descarta**: se baja su
  cuerpo (como Kilroy/Journaway sin asunto, la decisión es con el cuerpo).
- Con el cuerpo, se buscan los encabezados copiados (`encabezadosCopiados` de `leer-archivo.ts`: "De:/From: … Asunto:/Subject:"
  y "El …, X escribió:"). El **primero cuya dirección es de una agencia** (`agenciaDelRemitente` ≠ desconocida) es el original.
- Si hay original: la entrada pasa a tener **el remitente de la agencia** (su dirección), **el asunto del encabezado copiado**
  (si no tiene, el del reenvío sin "RV:/RE:/FW:/Fwd:/TR:/WG:" adelante) y `agencia` = esa agencia. Desde ahí sigue el circuito de
  siempre: `decidirEntrada` con ese remitente y asunto, `procesarMail`, reservas sin marca de prueba. La fecha, la huella y el
  Message-ID siguen siendo los del reenvío (así no se vuelve a procesar).
- Si no hay ningún encabezado de agencia: se saltea, sin IA y sin rastro, como hoy.
- **Corrección 2026-12-01 (en seco sobre la casilla real):** operaciones3@ responde a las agencias con copia a sales@
  (13 de 18 mails del equipo en 7 días eran "RE: NEW BOOKING …", "RE: de-DE Activity Booking …") y el citado trae el
  encabezado de la agencia. **Un mail del equipo cuyo asunto (el del sobre) empieza con una marca de respuesta — `RE:`,
  `AW:`, `SV:`, `Antw:`, `R:`, sin importar mayúsculas — es una respuesta, no un reenvío: se saltea en el sobre, sin bajar
  el cuerpo ni dejar rastro.** Reenvío = asunto con `RV:/FW:/Fwd:/TR:/WG:` adelante o sin prefijo (el owner a veces
  reescribe el asunto, ej. "Program Booking / Client Thüner / ID 68771043909 // SPAP05").
- Cualquier agencia del CSV (Kilroy, Journaway, TourRadar, Adventure360…) con sus mismas reglas (Jysk se registra sin leer).
  Una agencia que no está en `data/agencias.csv` (por ejemplo Tourhub, todavía no cargada) no se reconoce: se saltea.
- `--solo-listar`: el reenvío aparece como "leer" con motivo "Reenvío del equipo: se decide con el cuerpo".

## 2. Qué tiene que hacer (y cómo comprobamos cada cosa)

| # | Qué hace | Cómo se comprueba |
|---|---|---|
| 1 | **Un reenvío de ccalomarde@ de un mail de Journaway** (encabezado Outlook "De: … <x@journaway.com>") se lee como Journaway, con el asunto original, y crea la reserva | test de `corrida` con casilla falsa (M3-65) |
| 2 | **Lo mismo desde operaciones3@**, y con encabezado en inglés ("From:/Subject:") y Gmail ("---------- Forwarded message") | test de la función pura que arma la entrada del reenvío |
| 3 | **Otro `@hitravel.com.ar` (ej. sales@, operations@) sigue salteado** sin bajar el cuerpo | test de `corrida` |
| 4 | **Un reenvío sin encabezado de agencia** se saltea sin IA y sin dejar fila en `mail_recibido` | test de `corrida` |
| 5 | **El reenvío ya procesado no se vuelve a procesar** (huella / UID del reenvío) | test de `corrida` |
| 5b | **Una respuesta del equipo ("RE: NEW BOOKING DK…", "AW: …") se saltea en el sobre** sin bajar el cuerpo; "RV: …" y un asunto sin prefijo siguen entrando | test unitario + test de `corrida` |
| 6 | **Lo que ya estaba no cambia** | suite de `src` por tandas; tests de `lectura-sales`, `filtro-entrada`, `agencias` |

## 3. Qué queda afuera
- Tourhub como agencia (remitentes, reglas de lectura): pieza aparte cuando el owner tenga un mail real.
- Cambiar quién "escribió" a la hora de responderle a la agencia (M3-37 está en pausa).
- Más reenviadores: se suman a la constante cuando el owner lo pida.
