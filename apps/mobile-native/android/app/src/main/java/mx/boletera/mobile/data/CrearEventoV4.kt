package mx.boletera.mobile.data

import org.json.JSONObject

/*
 * Lógica pura de las pantallas v4 de «Crear evento» (maquetas 110 a 121 y 136): qué dice la tarjeta del arte, cómo se resume
 * un mapa o las zonas y cuál zona se abre sola. Vive en `data` y sin Compose para probarla en la JVM.
 */

/** Cómo va el arte del evento mientras se revisa el borrador. Nunca se inventa una imagen que el API no mandó. */
enum class EstadoDelArte {
    /** El API ya mandó `artwork`: se enseña el cartel y los tamaños. */
    LISTO,

    /** La persona subió su cartel: es el arte, se enseña tal cual lo subió. */
    CARTEL_PROPIO,

    /** Todavía no hay arte: el servidor lo arma al crear el evento (con el título, la fecha y el recinto). */
    SE_ARMA_AL_CREAR,
}

fun estadoDelArteDelBorrador(b: BorradorDeEvento, hayCartel: Boolean): EstadoDelArte = when {
    b.arte != null -> EstadoDelArte.LISTO
    hayCartel -> EstadoDelArte.CARTEL_PROPIO
    else -> EstadoDelArte.SE_ARMA_AL_CREAR
}

/** «Listo · 7 tamaños» (o «Listo · 1 tamaño»). */
fun textoDeTamanosDeArte(arte: ArteEvento): String {
    val n = arte.variantes.size
    return "Listo · " + if (n == 1) "1 tamaño" else "$n tamaños"
}

/** `GET events/:id/artwork` → `{ "artwork": {…} | null }`. Null si el evento aún no tiene arte. */
fun parseArteDeEventoAdmin(raw: String): ArteEvento? =
    runCatching { parseArteEvento(JSONObject(raw).optJSONObject("artwork")) }.getOrNull()

/** El estado del primer mapa del recinto, en palabras de la lista de «Evento creado». */
fun etiquetaDelEstadoDelMapa(tieneMapa: Boolean, estado: String?): String = when {
    !tieneMapa -> "Sin mapa"
    estado == "PUBLISHED" -> "Publicado"
    estado == "REVIEW" -> "En revisión"
    estado == "DRAFT" -> "Borrador"
    else -> "Con mapa"
}

/** «5 zonas · 5,634 lugares»: lo que quedó guardado en el evento. */
fun resumenDeZonasCreadas(zonas: Int, cupo: Int): String {
    val z = if (zonas == 1) "1 zona" else "$zonas zonas"
    return if (cupo > 0) "$z · ${textoDeCupoDeZona(cupo)}" else z
}

/** «409 lugares» o «Sin cupo» en la fila de una zona recogida. */
fun textoDeCupoDeZona(cupo: Int?): String = when {
    cupo == null || cupo <= 0 -> "Sin cupo"
    cupo == 1 -> "1 lugar"
    else -> "${FormatoEquipo.entero(cupo)} lugares"
}

/** «$2,450» o «Sin precio». */
fun textoDePrecioDeZona(precio: Double): String = if (precio > 0) Dinero.pesosAuto(precio) else "Sin precio"

/** La zona que se abre sola para llenarla: la primera con nombre, precio o cupo sin poner. -1 si todas están completas. */
fun primeraZonaIncompleta(zonas: List<ZonaDeBorrador>): Int =
    zonas.indexOfFirst { it.nombre.isBlank() || it.precio <= 0.0 || (it.cupo ?: 0) <= 0 }

/** ¿Un dato que la IA dejó en duda (deducido o que no venía) se marca en ámbar para que la persona lo revise? */
fun datoEnDuda(dato: DatoConOrigen?): Boolean = dato != null && (dato.origen == "deducido" || dato.origen == "falta")
