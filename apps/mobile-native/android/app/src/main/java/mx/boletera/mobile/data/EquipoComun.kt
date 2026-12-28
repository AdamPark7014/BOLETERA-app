package mx.boletera.mobile.data

import org.json.JSONException
import java.io.IOException
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Currency
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Por qué falló una llamada, ya dicho en palabras para la pantalla.
 * Lo comparten las interfaces de admin y de promotor.
 */
sealed class ErrorEquipo(val mensaje: String) {
    /** 403: el API no deja a esta cuenta ver esto. Nunca se muestra como error técnico. */
    object SinPermiso : ErrorEquipo("Tu cuenta no tiene permiso para esto")

    /** 401: el token ya no vale. La app cierra la sesión y vuelve a Entrar. */
    object SinSesion : ErrorEquipo("Tu sesión venció. Vuelve a entrar.")

    /** No hubo red: se deja a la vista lo último que sí llegó. */
    object SinSenal : ErrorEquipo("Sin señal. Revisa tu conexión e inténtalo de nuevo.")

    class Otro(texto: String) : ErrorEquipo(texto)
}

/**
 * Estados que se pueden forzar SOLO en la versión de depuración, para revisar con capturas lo que casi nunca se ve:
 * la pantalla cargando, sin señal, sesión vencida, sin permiso y error del servidor. Se piden con el archivo
 * `simular-estado.txt` de la carpeta de la app (ver `AdminApp`); en la versión de tienda no se lee nada.
 */
enum class EstadoSimulado { CARGANDO, SIN_SENAL, SESION_VENCIDA, SIN_PERMISO, ERROR }

/** Lee el texto del archivo de simulación; null (nada que simular) si está vacío o no se entiende. */
fun leerEstadoSimulado(texto: String?): EstadoSimulado? = when (texto?.trim()?.lowercase()?.replace('_', '-')) {
    "cargando" -> EstadoSimulado.CARGANDO
    "sin-senal", "sin-señal", "offline" -> EstadoSimulado.SIN_SENAL
    "sesion", "sesion-vencida", "sesión" -> EstadoSimulado.SESION_VENCIDA
    "permiso", "sin-permiso" -> EstadoSimulado.SIN_PERMISO
    "error" -> EstadoSimulado.ERROR
    else -> null
}

/** Convierte cualquier falla de red o de lectura en algo que la pantalla sabe enseñar. */
fun clasificarError(e: Throwable): ErrorEquipo = when (e) {
    is ApiException -> when {
        e.esSesionVencida -> ErrorEquipo.SinSesion
        e.esSinPermiso -> ErrorEquipo.SinPermiso
        e.code == 0 -> ErrorEquipo.SinSenal
        e.code == 400 && e.message.contains("organizationId", ignoreCase = true) ->
            ErrorEquipo.Otro("Tu cuenta no tiene una organización asignada.")
        // El texto del servidor en 404 y 5xx suele ser técnico y en inglés: se cambia por uno claro.
        rutaInexistente(e) -> ErrorEquipo.Otro(FUNCION_QUE_FALTA)
        e.code == 404 -> ErrorEquipo.Otro("No encontramos eso. Puede que ya no exista.")
        e.code in 500..599 -> ErrorEquipo.Otro("El servidor no responde. Inténtalo en un momento.")
        else -> ErrorEquipo.Otro(e.message)
    }
    is IOException -> ErrorEquipo.SinSenal
    is JSONException -> ErrorEquipo.Otro("No entendimos la respuesta del servidor. Inténtalo de nuevo.")
    else -> ErrorEquipo.Otro("No se pudo cargar. Inténtalo de nuevo.")
}

/**
 * Números, dinero y fechas de las interfaces del equipo, siempre en es-MX y hora de
 * Ciudad de México (la misma zona que usa el API para «hoy» y «ventas por día»).
 * Usa SimpleDateFormat y no java.time: la app llega a Android 7 (API 24).
 */
object FormatoEquipo {
    private val LOCALE: Locale = Locale.forLanguageTag("es-MX")
    private const val ZONA_ID = "America/Mexico_City"

    private fun zona(): TimeZone = TimeZone.getTimeZone(ZONA_ID)

    private fun formato(patron: String, zona: TimeZone): SimpleDateFormat =
        SimpleDateFormat(patron, LOCALE).also { it.timeZone = zona }

    /**
     * Una sola regla para el dinero en toda la interfaz del equipo: «$1,600» si son pesos exactos y
     * «$1,234.50» si lleva centavos. Pasar `decimales` fuerza esa cantidad (solo para columnas contables).
     * Siempre pesos mexicanos.
     */
    fun pesos(valor: Double, decimales: Int? = null): String =
        if (decimales == null) Dinero.pesosAuto(valor) else Dinero.pesos(valor, decimales)

    /** «1,234». */
    fun entero(n: Int): String = NumberFormat.getIntegerInstance(LOCALE).format(n)

    /**
     * LA función de porcentaje de la app: entero redondeado (nunca truncado), 0 si no hay total.
     * Hoy, Eventos y el detalle la usan igual, así un mismo evento no sale 43 % en una pestaña y 44 % en otra.
     */
    fun porcentaje(parte: Int, total: Int): Int =
        if (total <= 0) 0 else porcentaje(parte * 100.0 / total)

    /** El mismo redondeo para un porcentaje que ya viene calculado (0 a 100). */
    fun porcentaje(pct: Double): Int = if (pct.isNaN()) 0 else pct.roundToInt().coerceIn(0, 100)

    /** «42 %» con el espacio fino de la maqueta. */
    fun pctTexto(pct: Int): String = "$pct %"

    /** Como [pctTexto] pero con ventas y menos de 1 % dice «<1 %»: «0 %» con 69 boletos vendidos parecía un error (PR-A4-07). */
    fun pctSuave(parte: Int, total: Int): String {
        val pct = porcentaje(parte, total)
        return if (parte > 0 && pct == 0) "<1 %" else pctTexto(pct)
    }

    /** «▲ 12 %» o «▼ 8 %»; null cuando no hay con qué comparar. Más de 999 % se dice «más de 999 %» (capataz r3, A3-M1: «▲ 606153 %»). */
    fun variacion(pct: Double?): String? {
        if (pct == null) return null
        val flecha = if (pct >= 0) "▲" else "▼"
        val n = abs(pct).roundToInt()
        return if (n > 999) "$flecha más de 999 %" else "$flecha $n %"
    }

    /** «1 boleto» / «3 boletos». */
    fun boletos(n: Int): String = if (n == 1) "1 boleto" else "${entero(n)} boletos"

    /** Instante ISO («2026-12-31T02:00:00.000Z») a milisegundos; null si no se entiende. */
    fun parseInstante(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        val limpio = iso.trim().removeSuffix("Z")
        for (patron in listOf("yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss")) {
            val f = formato(patron, TimeZone.getTimeZone("UTC"))
            f.isLenient = false
            val fecha = runCatching { f.parse(limpio) }.getOrNull()
            if (fecha != null) return fecha.time
        }
        return null
    }

    /** Milisegundos a ISO en UTC, como lo pide el API en `from` y `to`. */
    fun isoUtc(ms: Long): String =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            .also { it.timeZone = TimeZone.getTimeZone("UTC") }
            .format(ms)

    /** Las 00:00 de hoy en la Ciudad de México, en ISO UTC. */
    fun inicioDelDiaMx(ahora: Long): String = isoUtc(inicioDelDiaMxMs(ahora))

    /** Las 00:00 en la Ciudad de México de hace `diasAtras` días (0 = hoy), en milisegundos. */
    fun inicioDelDiaMxMs(ahora: Long, diasAtras: Int = 0): Long {
        val c = Calendar.getInstance(zona())
        c.timeInMillis = ahora
        c.add(Calendar.DAY_OF_YEAR, -diasAtras)
        c.set(Calendar.HOUR_OF_DAY, 0)
        c.set(Calendar.MINUTE, 0)
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        return c.timeInMillis
    }

    /** El mismo instante de hace `diasAtras` días en la Ciudad de México («ayer a esta hora»). */
    fun mismaHoraHaceMx(ahora: Long, diasAtras: Int): Long {
        val c = Calendar.getInstance(zona())
        c.timeInMillis = ahora
        c.add(Calendar.DAY_OF_YEAR, -diasAtras)
        return c.timeInMillis
    }

    /** Número de día del calendario de México: dos instantes del mismo día dan el mismo número. */
    fun diaDelCalendarioMx(ms: Long): Long = Math.floorDiv(ms + zona().getOffset(ms), 86_400_000L)

    /** «sábado»: el nombre del día de la semana en México. */
    fun nombreDiaMx(ms: Long): String = formato("EEEE", zona()).format(ms)

    /** «domingo 13 de diciembre»: la fecha de hoy para el encabezado. */
    fun fechaLargaMx(ms: Long): String = formato("EEEE d 'de' MMMM", zona()).format(ms)

    /** «dom 13 dic · 11:05»: cuándo pasó algo (una orden) en hora de México; vacío si no hay fecha. */
    fun fechaHora(iso: String?): String = fechaEvento(iso)

    /** «2026-12-12»: el día en la Ciudad de México (no el de UTC). */
    fun fechaIsoDelDiaMx(ms: Long): String = formato("yyyy-MM-dd", zona()).format(ms)

    /** Hora (0 a 23) en la Ciudad de México. */
    fun horaDelDiaMx(ms: Long): Int {
        val c = Calendar.getInstance(zona())
        c.timeInMillis = ms
        return c.get(Calendar.HOUR_OF_DAY)
    }

    /** «14:32» en hora de México. */
    fun horaMx(ms: Long): String = Hora12.formato(ms, zona())

    /** La zona de todas las horas del equipo (eventos, órdenes, puerta, «actualizado»): México, no la del teléfono. */
    fun zonaMx(): TimeZone = zona()

    /**
     * «14:32» para «actualizado a las…». Va en hora de México, igual que las horas de las órdenes y de los eventos de la misma
     * pantalla (antes iba en la del teléfono y no coincidían). Si el teléfono está en otra zona, lo dice: «14:32 (hora de CDMX)».
     */
    fun horaLocal(ms: Long): String {
        val mx = zona()
        val hora = Hora12.formato(ms, mx)
        return if (TimeZone.getDefault().getOffset(ms) == mx.getOffset(ms)) hora else "$hora (hora de CDMX)"
    }

    // ───────── La hora en 24 h («21:41», «sáb 14 dic · 20:00»), la misma de `Hora12`. ─────────

    /** «14:32» en hora de México (24 h, con cero a la izquierda). */
    fun horaMx24(ms: Long): String = hora24(ms, zona())

    /** «14:32» para «actualizado a las…»; si el teléfono está en otra zona lo dice: «14:32 (hora de CDMX)». */
    fun horaLocal24(ms: Long): String {
        val mx = zona()
        val hora = hora24(ms, mx)
        return if (TimeZone.getDefault().getOffset(ms) == mx.getOffset(ms)) hora else "$hora (hora de CDMX)"
    }

    /** «sáb 14 dic · 20:00» en hora de México (24 h), o en la zona del recinto si se da `zonaId`; vacío si no hay fecha. */
    fun fechaEvento24(iso: String?, zonaId: String? = null): String {
        val ms = parseInstante(iso) ?: return ""
        val z = if (zonaId == null) zona() else ZonaDelEvento.zona(zonaId)
        return sinPuntos(formato("EEE d MMM '·'", z).format(ms)) + " " + hora24(ms, z)
    }

    /** Igual, con «· hora de Cancún» solo si el reloj del recinto no es el de Ciudad de México (Monterrey y Mérida no lo llevan). */
    fun fechaEvento24ConZona(iso: String?, zonaId: String?): String {
        val base = fechaEvento24(iso, zonaId)
        val nota = parseInstante(iso)?.let { ZonaDelEvento.etiqueta(zonaId, it) }
        return if (base.isEmpty() || nota == null) base else "$base · $nota"
    }

    /** «dom 13 dic · 11:05»: cuándo pasó algo (una orden) en hora de México, en 24 h; vacío si no hay fecha. */
    fun fechaHora24(iso: String?): String = fechaEvento24(iso)

    private fun hora24(ms: Long, zona: TimeZone): String {
        val c = Calendar.getInstance(zona, LOCALE)
        c.timeInMillis = ms
        return String.format(LOCALE, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    private fun sinPuntos(s: String) = s.replace(".", "")

    /** «sáb 14 dic · 20:00» en hora de México; vacío si no hay fecha. */
    fun fechaEvento(iso: String?): String {
        val ms = parseInstante(iso) ?: return ""
        return sinPuntos(formato("EEE d MMM '·'", zona()).format(ms)) + " " + Hora12.formato(ms, zona())
    }

    /** Día y mes por separado para el cuadrito de fecha: «14» y «DIC». */
    fun diaYMes(iso: String?, zonaId: String? = null): Pair<String, String>? {
        val ms = parseInstante(iso) ?: return null
        val z = if (zonaId == null) zona() else ZonaDelEvento.zona(zonaId)
        val dia = formato("d", z).format(ms)
        val mes = sinPuntos(formato("MMM", z).format(ms)).uppercase(LOCALE)
        return dia to mes
    }

    /** «Diciembre 2026»: el mes de un instante en hora de México (o en la zona del recinto si se da `zonaId`), con mayúscula; vacío si no hay fecha. */
    fun mesYAnio(iso: String?, zonaId: String? = null): String {
        val ms = parseInstante(iso) ?: return ""
        val z = if (zonaId == null) zona() else ZonaDelEvento.zona(zonaId)
        return formato("MMMM yyyy", z).format(ms).replaceFirstChar { it.uppercase(LOCALE) }
    }

    /** De «2026-12-12» (día de México que manda el API) a «vie 12 dic». */
    fun diaCorto(dia: String): String {
        val utc = TimeZone.getTimeZone("UTC")
        val f = formato("yyyy-MM-dd", utc)
        val fecha = runCatching { f.parse(dia.take(10)) }.getOrNull() ?: return dia
        return sinPuntos(formato("EEE d MMM", utc).format(fecha))
    }

    /** «hoy», «mañana» o «en 3 días» a partir de días de calendario ya contados. */
    fun cuandoEmpieza(dias: Int): String = when {
        dias == 0 -> "hoy"
        dias == 1 -> "mañana"
        dias == -1 -> "ayer"
        dias < -1 -> "hace ${-dias} días"
        else -> "en $dias días"
    }

    /**
     * Días de calendario de México entre `ahora` y el inicio del evento (0 = hoy, 1 = mañana).
     * Se restan fechas, no bloques de 24 h: un evento de hoy a las 20:00 es «hoy» desde las 00:01.
     */
    fun diasDeCalendarioHasta(iso: String?, ahora: Long, zonaId: String? = null): Int? {
        val ms = parseInstante(iso) ?: return null
        if (zonaId == null) return (diaDelCalendarioMx(ms) - diaDelCalendarioMx(ahora)).toInt()
        // El calendario del recinto (`timezone` del evento): a las 23:00 en Tijuana ya es «mañana» en Ciudad de México.
        val z = ZonaDelEvento.zona(zonaId)
        return (Math.floorDiv(ms + z.getOffset(ms), 86_400_000L) - Math.floorDiv(ahora + z.getOffset(ahora), 86_400_000L)).toInt()
    }

    /** «hoy», «mañana», «en 2 días» según el calendario de México; vacío si no hay fecha. */
    fun cuandoEmpieza(iso: String?, ahora: Long, zonaId: String? = null): String =
        diasDeCalendarioHasta(iso, ahora, zonaId)?.let { cuandoEmpieza(it) } ?: ""
}
