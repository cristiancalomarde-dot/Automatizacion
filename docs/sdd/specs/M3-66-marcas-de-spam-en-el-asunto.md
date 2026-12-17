# M3-66 · Las marcas del filtro de spam no esconden el "Re:"

**Depende de:** M3-65. Pedida por el owner el 2026-12-17. El filtro de Ferozo antepone marcas al asunto
(`****SPAM**** [POSIBLE MALWARE] Re: NEW BOOKING: NL1604100 - …`). `esRespuesta` solo mira el comienzo del asunto, así que
esa respuesta de Kilroy (uid 18286, inbox, 2026-12-16) se tomó como original con "NEW BOOKING": la IA leyó el hilo de un
viaje a medida y creó 14 reservas (una por servicio). Otra respuesta igual (uid 1436, spam) creó una 15.ª vacía.

## 1. Qué pasa
- Antes de decidir si un asunto es respuesta, se quitan del comienzo las marcas de los filtros, repetidas y en cualquier
  orden: `****SPAM****` (cualquier cantidad de asteriscos, sin importar mayúsculas) y cualquier `[…]` (ej. `[POSIBLE MALWARE]`,
  `[SPAM]`, `[EXTERNAL]`). Una sola función (`sinMarcasDeFiltro`) la usan los dos `esRespuesta`
  (`src/lib/reservas/respuestas.ts` y `src/lib/reservas/reenvio-del-equipo.ts`).
- Con eso, el mail de NL1604100 es una respuesta, su número no es de una reserva cargada y se saltea sin IA
  (`respuesta_sin_reserva`), como cualquier respuesta a un viaje a medida.
- Lo demás no cambia: el asunto guardado queda como llegó; un original con marcas ("****SPAM**** NEW BOOKING: …") sigue siendo
  original.

## 2. Qué tiene que hacer (y cómo comprobamos cada cosa)

| # | Qué hace | Cómo se comprueba |
|---|---|---|
| 1 | `****SPAM**** [POSIBLE MALWARE] Re: NEW BOOKING: NL1604100 - …` es respuesta | test unitario de `esRespuesta` (los dos módulos) |
| 2 | `[SPAM] RE: …`, `[EXTERNAL] Fwd: …` son respuesta; `****SPAM**** NEW BOOKING: …` no lo es | test unitario |
| 3 | `decidirEntrada` con el asunto real de NL1604100 de Kilroy y sin reservas cargadas → no se lee (`respuesta_sin_reserva`) | test de `filtro-entrada` |
| 4 | Lo que ya estaba no cambia | suite de `src` por tandas; tests de `respuestas`, `filtro-entrada`, `reenvio-del-equipo`, `lectura-sales` |

## 3. Qué queda afuera
- Las 15 reservas de NL1604100: se descartan con un script aparte que corre el owner (el equipo la hace fuera de la app).
- Leer viajes a medida de Kilroy.
