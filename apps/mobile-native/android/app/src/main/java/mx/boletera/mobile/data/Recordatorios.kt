package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Recordatorios de eventos (alarmas locales, sin servidor ni internet): uno un día antes y otro dos horas antes de cada evento
 * del que la persona tiene boleto. Esta parte es el plan y los textos (puro, con pruebas); el teléfono los programa en
 * `avisos/Recordatorios.kt`.
 */

private const val HORA_MS = 60 * 60_000L

enum class TipoDeRecordatorio(val anticipacionMs: Long, val clave: Int) {
    UnDiaAntes(24 * HORA_MS, 1),
    DosHorasAntes(2 * HORA_MS, 2),
}

/** Un evento del que se recuerda algo: los datos mínimos para programar y para escribir el aviso, sin guardar boletos ni claves. */
data class EventoRecordable(
    val id: String,
    val titulo: String,
    val inicioMs: Long,
    val recinto: String?,
    /** `timezone` (IANA) del evento: la hora del aviso es la de su recinto, no la del teléfono; null = Ciudad de México. */
    val zona: String? = null,
)

/**
 * La hora que dice el aviso: «8:00 p. m.» en la hora del recinto y, si esa hora no es la de Ciudad de México, «8:00 p. m. (hora de
 * Cancún)». Con el teléfono en otra ciudad, la hora del recinto es la que aparece en el boleto y en la puerta.
 */
fun horaDelAviso(inicioMs: Long, zona: String?): String {
    val hora = Hora12.formato(inicioMs, ZonaDelEvento.zona(zona))
    val etiqueta = ZonaDelEvento.etiqueta(zona, inicioMs)
    return if (etiqueta == null) hora else "$hora ($etiqueta)"
}

data class Recordatorio(val evento: EventoRecordable, val tipo: TipoDeRecordatorio, val cuandoMs: Long) {
    /** Un número estable por evento y tipo: reprogramar lo reemplaza en vez de duplicarlo. */
    val codigo: Int get() = 31 * evento.id.hashCode() + tipo.clave
}

/** Los recordatorios que todavía están por venir. Un evento que ya empezó o uno cuyo momento ya pasó no se programa. */
fun planDeRecordatorios(eventos: List<EventoRecordable>, ahora: Long): List<Recordatorio> =
    eventos
        .filter { it.inicioMs > ahora }
        .flatMap { e -> TipoDeRecordatorio.entries.map { t -> Recordatorio(e, t, e.inicioMs - t.anticipacionMs) } }
        .filter { it.cuandoMs > ahora }
        .sortedBy { it.cuandoMs }

/** (título, texto) de la notificación. `hora` llega escrita («8:00 p. m.») porque el formato es de la pantalla. */
fun textoDeRecordatorio(r: Recordatorio, hora: String): Pair<String, String> {
    val lugar = r.evento.recinto?.takeIf { it.isNotBlank() }?.let { " en $it" }.orEmpty()
    return when (r.tipo) {
        TipoDeRecordatorio.UnDiaAntes ->
            "Mañana: ${r.evento.titulo}" to "Empieza a las $hora$lugar. Tu boleto ya está en la app y funciona sin señal."
        TipoDeRecordatorio.DosHorasAntes ->
            "En 2 horas: ${r.evento.titulo}" to "Sal con tiempo$lugar. Abre la app y ten tu boleto a la mano."
    }
}

/** La lista de eventos tal como se guarda en el teléfono (para reprogramar al reiniciar sin abrir la app). */
fun eventosAJson(eventos: List<EventoRecordable>): String = JSONArray().also { a ->
    eventos.forEach { e ->
        a.put(
            JSONObject().put("id", e.id).put("titulo", e.titulo).put("inicio", e.inicioMs).put("recinto", e.recinto ?: JSONObject.NULL)
                .put("zona", e.zona ?: JSONObject.NULL),
        )
    }
}.toString()

fun eventosDeJson(raw: String?): List<EventoRecordable> {
    val a = runCatching { JSONArray(raw ?: "[]") }.getOrNull() ?: return emptyList()
    return (0 until a.length()).mapNotNull { i ->
        val o = a.optJSONObject(i) ?: return@mapNotNull null
        val id = o.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
        EventoRecordable(id, o.optString("titulo"), o.optLong("inicio"), o.optStringOrNull("recinto"), o.optStringOrNull("zona"))
    }
}

/**
 * De la cartera a la lista de eventos por recordar: solo los que tienen al menos un boleto vigente, no están cancelados y
 * empiezan después de `ahora`.
 */
fun eventosRecordables(carteras: List<Wallet>, ahora: Long): List<EventoRecordable> =
    carteras
        .filter { w -> !w.event.cancelado && w.tickets.any { it.esUtilizable } }
        .mapNotNull { w ->
            val inicio = FormatoEquipo.parseInstante(w.event.startsAt) ?: return@mapNotNull null
            if (inicio <= ahora) null else EventoRecordable(w.event.id, w.event.title, inicio, w.event.venue, w.event.timezone)
        }
        .distinctBy { it.id }
