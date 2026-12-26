package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Varias fechas de un mismo evento (`events/schedule/series/…`):
 *  - POST   series/from-event {eventId}              junta un evento suelto con sus futuras fechas; devuelve `seriesId`
 *  - GET    series/:id                               el evento con todas sus fechas
 *  - POST   series/:id/dates {sourceEventId, dates}  fechas nuevas en borrador, copia de una que ya existe
 *  - PATCH  series/:id/dates/:eventId                una sola fecha: hora, puertas, visible u oculta
 *  - POST   series/:id/dates/:eventId/detach · DELETE series/:id/dates/:eventId (solo un borrador sin compras)
 *  - POST   payments/events/:eventId/reschedule      con compras, mover la fecha es reprogramar: avisa por correo a cada comprador
 * Las horas viajan como hora de pared del recinto («2027-02-27T20:30»), salvo reprogramar, que pide el instante.
 */

private fun JSONObject.txt(k: String): String = if (isNull(k)) "" else optString(k, "").trim()

/** El color del estado de una fecha; la pantalla lo pasa a su paleta. */
enum class TonoDeFecha { BIEN, AVISO, MAL, NEUTRO }

data class EstadoDeFecha(val texto: String, val tono: TonoDeFecha)

data class FechaDeSerie(
    /** El id del evento de esta fecha. */
    val id: String,
    val titulo: String,
    /** DRAFT, SCHEDULED, LIVE, COMPLETED o CANCELLED. */
    val estado: String,
    val inicioIso: String,
    val puertasIso: String,
    val zonaHoraria: String,
    val aforo: Int,
    val vendidos: Int,
    val ordenes: Int,
    /** DRAFT, ANNOUNCED, PRESALE, ON_SALE, PAUSED, CLOSED, CANCELLED o PAST. */
    val venta: String,
    val seCompra: Boolean,
    val reprogramada: Boolean,
    val oculta: Boolean,
    val agotada: Boolean,
    val recintoNombre: String,
) {
    val inicioLocal: String get() = FechaLocal.deIsoUtc(inicioIso, zonaHoraria).orEmpty()
    val puertasLocal: String get() = FechaLocal.deIsoUtc(puertasIso, zonaHoraria).orEmpty()
    val cancelada: Boolean get() = estado == "CANCELLED"

    /** La misma vara del panel: con una orden, mover la fecha es reprogramar. */
    val tieneCompras: Boolean get() = ordenes > 0 || vendidos > 0

    /** Solo se borra un borrador que nadie compró; lo demás se cancela. */
    val seQuita: Boolean get() = estado == "DRAFT" && !tieneCompras

    fun yaPaso(ahoraMs: Long): Boolean = (FormatoEquipo.parseInstante(inicioIso) ?: Long.MAX_VALUE) < ahoraMs

    fun seEdita(ahoraMs: Long): Boolean = !cancelada && !yaPaso(ahoraMs)

    /** El estado en una palabra, con las mismas reglas que el panel (`series/_lib/dates.ts`). */
    fun estadoVisible(ahoraMs: Long): EstadoDeFecha = when {
        cancelada -> EstadoDeFecha("Cancelada", TonoDeFecha.MAL)
        yaPaso(ahoraMs) -> EstadoDeFecha("Ya pasó", TonoDeFecha.NEUTRO)
        estado == "DRAFT" -> EstadoDeFecha("Borrador", TonoDeFecha.NEUTRO)
        oculta -> EstadoDeFecha("Oculta", TonoDeFecha.AVISO)
        agotada -> EstadoDeFecha("Agotada", TonoDeFecha.MAL)
        else -> EstadoDeFecha(
            when (venta) {
                "ANNOUNCED" -> "Anunciada"
                "PRESALE" -> "Preventa"
                "ON_SALE" -> "En venta"
                "PAUSED" -> "Pausada"
                "CLOSED" -> "Venta cerrada"
                else -> "Programada"
            },
            if (seCompra) TonoDeFecha.BIEN else TonoDeFecha.NEUTRO,
        )
    }
}

data class SerieDeFechas(val id: String, val nombre: String, val fechas: List<FechaDeSerie>) {
    fun porVenir(ahoraMs: Long): List<FechaDeSerie> = fechas.filter { !it.yaPaso(ahoraMs) }

    /** Lo más reciente primero. */
    fun anteriores(ahoraMs: Long): List<FechaDeSerie> = fechas.filter { it.yaPaso(ahoraMs) }.reversed()

    /** Las que cuentan para el total: una cancelada ya devolvió sus boletos. */
    private val vivas: List<FechaDeSerie> get() = fechas.filter { !it.cancelada }
    val vendidos: Int get() = vivas.sumOf { it.vendidos }
    val aforo: Int get() = vivas.sumOf { it.aforo }
    val cuantas: Int get() = vivas.size

    /** La fecha de la que se copia al agregar: la última que no se canceló (la misma que usaría el servidor). */
    val paraCopiar: FechaDeSerie? get() = vivas.lastOrNull() ?: fechas.lastOrNull()
}

fun parseSerieDeFechas(raw: String): SerieDeFechas = serieDe(JSONObject(raw))

/** La respuesta de agregar fechas: la serie viene dentro de `series`. */
fun parseFechasAgregadas(raw: String): SerieDeFechas = JSONObject(raw).let { serieDe(it.optJSONObject("series") ?: it) }

fun parseIdDeSerie(raw: String): String = JSONObject(raw).txt("seriesId")

/** A cuántos compradores se avisó al reprogramar. */
fun parseAvisados(raw: String): Int = JSONObject(raw).optInt("ordersNotified", 0)

private fun serieDe(o: JSONObject): SerieDeFechas {
    val eventos = o.optJSONArray("events") ?: JSONArray()
    val fechas = (0 until eventos.length()).mapNotNull { eventos.optJSONObject(it) }.map { e ->
        val conteo = e.optJSONObject("counts")
        val venta = e.optJSONObject("sale")
        val recinto = e.optJSONObject("venue")
        val zonas = e.optJSONArray("zones") ?: JSONArray()
        val libres = (0 until zonas.length()).mapNotNull { zonas.optJSONObject(it) }.map { it.optInt("remaining", 0) }
        FechaDeSerie(
            id = e.txt("id"),
            titulo = e.txt("title"),
            estado = e.txt("status"),
            inicioIso = e.txt("startsAt"),
            puertasIso = e.txt("doorsAt"),
            zonaHoraria = AdminFechaZona.idDelEvento(e.txt("timezone"), recinto?.txt("timezone")),
            aforo = e.optInt("totalCapacity", 0),
            vendidos = conteo?.optInt("sold", 0) ?: 0,
            ordenes = conteo?.optInt("orders", 0) ?: 0,
            venta = venta?.txt("state").orEmpty(),
            seCompra = venta?.optBoolean("canPurchase", false) ?: false,
            reprogramada = e.txt("rescheduledFrom").isNotEmpty(),
            oculta = e.optBoolean("hidden", false),
            agotada = e.optBoolean("hasSeatMap", false) && libres.isNotEmpty() && libres.all { it <= 0 },
            recintoNombre = recinto?.txt("name").orEmpty(),
        )
    }.sortedBy { FormatoEquipo.parseInstante(it.inicioIso) ?: Long.MAX_VALUE }
    return SerieDeFechas(o.txt("id"), o.txt("name"), fechas)
}

// ───────────────────────── Cambiar una fecha ─────────────────────────

data class FechaParaGuardar(val inicio: String, val puertas: String, val oculta: Boolean, val motivo: String = "")

fun fechaParaEditar(f: FechaDeSerie) = FechaParaGuardar(f.inicioLocal, f.puertasLocal, f.oculta)

/** Minutos de reloj entre dos horas locales; null si alguna no es una fecha. */
private fun minutosEntre(desde: String, hasta: String): Int? {
    val a = FormatoEquipo.parseInstante("$desde:00") ?: return null
    val b = FormatoEquipo.parseInstante("$hasta:00") ?: return null
    return ((b - a) / 60_000L).toInt()
}

/** Al mover el inicio, las puertas se recorren lo mismo: quien edita ve la hora que va a quedar. */
fun conInicio(g: FechaParaGuardar, nuevo: String): FechaParaGuardar {
    val minutos = minutosEntre(g.inicio, nuevo)
    val puertas = if (minutos == null || g.puertas.isBlank()) g.puertas else FechaLocal.sumarMinutos(g.puertas, minutos) ?: g.puertas
    return g.copy(inicio = nuevo, puertas = puertas)
}

/** Mover una fecha que ya tiene compras: avisa a los compradores y pide motivo. */
fun esReprogramar(f: FechaDeSerie, g: FechaParaGuardar): Boolean = f.tieneCompras && g.inicio != f.inicioLocal

fun faltasDeFecha(f: FechaDeSerie, g: FechaParaGuardar, ahoraMs: Long): Map<String, String> {
    val faltas = linkedMapOf<String, String>()
    if (!FechaLocal.esValida(g.inicio)) {
        faltas["inicio"] = "Indica el día y la hora."
        return faltas
    }
    if (g.inicio != f.inicioLocal && g.inicio <= FechaLocal.ahoraEn(ahoraMs, f.zonaHoraria)) faltas["inicio"] = "Esa fecha ya pasó."
    if (g.puertas.isNotBlank() && g.puertas > g.inicio) faltas["puertas"] = "Las puertas abren antes de que empiece."
    if (esReprogramar(f, g) && g.motivo.trim().length < 10) faltas["motivo"] = "Escribe el motivo: lo lee quien compró. Mínimo 10 letras."
    return faltas
}

/**
 * El PATCH de una fecha: solo lo que cambió. Al reprogramar, la hora no va aquí (se manda aparte, con su aviso) y el servidor recorre
 * las puertas lo mismo que el inicio: por eso se mandan descontadas, para que al final queden en la hora que se eligió.
 */
fun cuerpoDeFecha(f: FechaDeSerie, g: FechaParaGuardar): JSONObject {
    val o = JSONObject()
    val reprogramar = esReprogramar(f, g)
    if (!reprogramar && g.inicio != f.inicioLocal) o.put("startLocal", g.inicio)
    val puertas = if (reprogramar && g.puertas.isNotBlank()) {
        minutosEntre(g.inicio, f.inicioLocal)?.let { FechaLocal.sumarMinutos(g.puertas, it) } ?: g.puertas
    } else {
        g.puertas
    }
    val seRecorrenSolas = !reprogramar && g.puertas.isNotBlank() && g.puertas == conInicio(fechaParaEditar(f), g.inicio).puertas
    if (puertas != f.puertasLocal && !seRecorrenSolas) o.put("doorsLocal", puertas.ifBlank { null } ?: JSONObject.NULL)
    if (g.oculta != f.oculta) o.put("hidden", g.oculta)
    return o
}

fun cuerpoDeReprogramar(f: FechaDeSerie, g: FechaParaGuardar): JSONObject = JSONObject()
    .put("newStartsAt", FechaLocal.aIsoUtc(g.inicio, f.zonaHoraria).orEmpty())
    .put("reason", g.motivo.trim())

// ───────────────────────── Agregar fechas ─────────────────────────

/** La primera fecha que se propone: una semana después de la que se copia; vacía si eso ya pasó. */
fun fechaSugerida(copia: FechaDeSerie?, ahoraMs: Long): String {
    if (copia == null) return ""
    val siguiente = FechaLocal.sumarDias(copia.inicioLocal, 7).orEmpty()
    return if (siguiente > FechaLocal.ahoraEn(ahoraMs, copia.zonaHoraria)) siguiente else ""
}

/** Qué le falta a cada renglón (por posición); vacío = se pueden agregar. */
fun faltasDeFechasNuevas(fechas: List<String>, zonaHoraria: String, ahoraMs: Long): Map<Int, String> {
    val ahora = FechaLocal.ahoraEn(ahoraMs, zonaHoraria)
    val faltas = linkedMapOf<Int, String>()
    fechas.forEachIndexed { i, f ->
        when {
            !FechaLocal.esValida(f) -> faltas[i] = "Indica el día y la hora."
            f <= ahora -> faltas[i] = "Esa fecha ya pasó."
            fechas.indexOf(f) < i -> faltas[i] = "Esta fecha está repetida."
        }
    }
    return faltas
}

fun cuerpoDeFechasNuevas(copiaDe: String?, fechas: List<String>, deTodosModos: Boolean): JSONObject {
    val o = JSONObject().put("dates", JSONArray(fechas.map { JSONObject().put("startLocal", it) }))
    if (!copiaDe.isNullOrBlank()) o.put("sourceEventId", copiaDe)
    if (deTodosModos) o.put("force", true)
    return o
}

/** El servidor avisa que el recinto ya tiene algo a esa hora: se puede guardar de todos modos. */
fun esChoqueDeRecinto(mensaje: String?): Boolean = mensaje?.contains("ocupado", ignoreCase = true) == true
