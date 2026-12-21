package mx.boletera.mobile.data

import java.util.TimeZone

/**
 * La hora de un evento en Administración se dice en la zona del EVENTO, nunca en la del teléfono (quien revisa desde Madrid o Tijuana
 * un show de Cancún lee y guarda lo que marca el reloj de Cancún). Es la gemela de `eventTimeZone`, `zoneNote` y `zoneMismatch` de
 * `packages/shared/src/event-time.ts` y de `AdminEvFecha` en iPhone:
 *  - la zona es la de `Event.timezone`; solo si falta o no es válida, la de `venue.timezone`; si tampoco, Ciudad de México;
 *  - junto a la hora va «Hora de Cancún» únicamente cuando esa zona no marca lo mismo que Ciudad de México (lo decide
 *    [ZonaDelEvento.etiqueta], por el desfase y no por el nombre);
 *  - si la zona del evento no equivale a la de su recinto, al editar se avisa.
 * Todo lo demás (desfase, nombre de la ciudad) sale de [ZonaDelEvento]: aquí no hay otra cuenta de zonas.
 */
object AdminFechaZona {
    private val idsConocidos: Set<String> by lazy { TimeZone.getAvailableIDs().toSet() }

    private fun valida(id: String?): String? = id?.trim()?.takeIf { it.isNotEmpty() && it in idsConocidos }

    /** La zona de un evento: la suya; si falta o no existe, la de su recinto; si tampoco, la de Ciudad de México. */
    fun idDelEvento(zonaDelEvento: String?, zonaDelRecinto: String?): String =
        valida(zonaDelEvento) ?: valida(zonaDelRecinto) ?: ZonaDelEvento.CDMX

    /** «Hora de Cancún» junto a una hora de esa zona en ese instante; null si marca lo mismo que Ciudad de México. */
    fun nota(zonaId: String?, ms: Long?): String? {
        val m = ms ?: System.currentTimeMillis()
        return ZonaDelEvento.etiqueta(zonaId, m)?.replaceFirstChar { it.uppercase() }
    }

    /** La misma nota para el instante ISO de una fecha del evento. */
    fun notaDeIso(zonaId: String?, iso: String?): String? = nota(zonaId, FormatoEquipo.parseInstante(iso))

    /** La misma nota para una fecha local («AAAA-MM-DDTHH:mm») del recinto; sin fecha, la de hoy. */
    fun notaDeLocal(zonaId: String?, local: String?): String? =
        nota(zonaId, FechaLocal.aIsoUtc(local, zonaId)?.let { FormatoEquipo.parseInstante(it) })

    /** «sáb 14 dic · 20:00» en la hora del evento y, si no es la de Ciudad de México, «· Hora de Cancún». Vacío sin fecha. */
    fun fechaConNota(iso: String?, zonaId: String?): String {
        val base = FormatoEquipo.fechaEvento24(iso, idDelEvento(zonaId, null))
        val nota = notaDeIso(zonaId, iso)
        return if (base.isEmpty() || nota == null) base else "$base · $nota"
    }

    /** «hoy», «mañana», «en 3 días» por día de calendario de la zona del evento; vacío sin fecha. */
    fun cuandoEs(iso: String?, ahoraMs: Long, zonaId: String?): String =
        FormatoEquipo.cuandoEmpieza(iso, ahoraMs, idDelEvento(zonaId, null))

    /**
     * El aviso al editar cuando la zona guardada en el evento NO equivale a la de su recinto (Ciudad de México y Monterrey sí
     * equivalen): se compara el desfase el día del evento y medio año después. null si no hay nada que revisar.
     */
    fun aviso(zonaDelEvento: String?, zonaDelRecinto: String?, inicioMs: Long?): String? {
        val propia = valida(zonaDelEvento) ?: return null
        val delRecinto = valida(zonaDelRecinto) ?: return null
        if (propia == delRecinto) return null
        val a = TimeZone.getTimeZone(propia)
        val b = TimeZone.getTimeZone(delRecinto)
        val empieza = inicioMs ?: System.currentTimeMillis()
        val despues = empieza + 183L * 24 * 60 * 60 * 1000
        if (a.getOffset(empieza) == b.getOffset(empieza) && a.getOffset(despues) == b.getOffset(despues)) return null
        return "La hora está en zona de ${etiquetaDeZona(propia)} y el recinto es de ${etiquetaDeZona(delRecinto)}. Revísala."
    }

    /** «México» para la zona de la plataforma; para las demás, su ciudad («Cancún»). */
    private fun etiquetaDeZona(id: String): String = if (id == ZonaDelEvento.CDMX) "México" else ZonaDelEvento.ciudad(id)
}
