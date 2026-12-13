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

/** Convierte cualquier falla de red o de lectura en algo que la pantalla sabe enseñar. */
fun clasificarError(e: Throwable): ErrorEquipo = when (e) {
    is ApiException -> when {
        e.code == 401 -> ErrorEquipo.SinSesion
        e.code == 403 -> ErrorEquipo.SinPermiso
        e.code == 0 -> ErrorEquipo.SinSenal
        e.code == 400 && e.message.contains("organizationId", ignoreCase = true) ->
            ErrorEquipo.Otro("Tu cuenta no tiene una organización asignada.")
        // El texto del servidor en 404 y 5xx suele ser técnico y en inglés: se cambia por uno claro.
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

    /** «$48,250» o, con decimales, «$1,234.50». Siempre pesos mexicanos. */
    fun pesos(valor: Double, decimales: Int = 0): String {
        val f = NumberFormat.getCurrencyInstance(LOCALE)
        f.currency = Currency.getInstance("MXN")
        f.minimumFractionDigits = decimales
        f.maximumFractionDigits = decimales
        return f.format(valor)
    }

    /** «1,234». */
    fun entero(n: Int): String = NumberFormat.getIntegerInstance(LOCALE).format(n)

    /** Porcentaje entero de `parte` sobre `total`; 0 si no hay total. */
    fun porcentaje(parte: Int, total: Int): Int =
        if (total <= 0) 0 else (parte * 100.0 / total).roundToInt()

    /** «▲ 12 %» o «▼ 8 %»; null cuando no hay con qué comparar. */
    fun variacion(pct: Double?): String? {
        if (pct == null) return null
        val flecha = if (pct >= 0) "▲" else "▼"
        return "$flecha ${abs(pct).roundToInt()} %"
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
    fun inicioDelDiaMx(ahora: Long): String {
        val c = Calendar.getInstance(zona())
        c.timeInMillis = ahora
        c.set(Calendar.HOUR_OF_DAY, 0)
        c.set(Calendar.MINUTE, 0)
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        return isoUtc(c.timeInMillis)
    }

    /** «2026-12-12»: el día en la Ciudad de México (no el de UTC). */
    fun fechaIsoDelDiaMx(ms: Long): String = formato("yyyy-MM-dd", zona()).format(ms)

    /** Hora (0 a 23) en la Ciudad de México. */
    fun horaDelDiaMx(ms: Long): Int {
        val c = Calendar.getInstance(zona())
        c.timeInMillis = ms
        return c.get(Calendar.HOUR_OF_DAY)
    }

    /** «14:32» en hora de México. */
    fun horaMx(ms: Long): String = formato("HH:mm", zona()).format(ms)

    /** «14:32» en el reloj del teléfono: para «actualizado a las…», que se compara con tu reloj. */
    fun horaLocal(ms: Long): String = formato("HH:mm", TimeZone.getDefault()).format(ms)

    private fun sinPuntos(s: String) = s.replace(".", "")

    /** «sáb 14 dic · 20:00» en hora de México; vacío si no hay fecha. */
    fun fechaEvento(iso: String?): String {
        val ms = parseInstante(iso) ?: return ""
        return sinPuntos(formato("EEE d MMM '·' HH:mm", zona()).format(ms))
    }

    /** Día y mes por separado para el cuadrito de fecha: «14» y «DIC». */
    fun diaYMes(iso: String?): Pair<String, String>? {
        val ms = parseInstante(iso) ?: return null
        val dia = formato("d", zona()).format(ms)
        val mes = sinPuntos(formato("MMM", zona()).format(ms)).uppercase(LOCALE)
        return dia to mes
    }

    /** De «2026-12-12» (día de México que manda el API) a «vie 12 dic». */
    fun diaCorto(dia: String): String {
        val utc = TimeZone.getTimeZone("UTC")
        val f = formato("yyyy-MM-dd", utc)
        val fecha = runCatching { f.parse(dia.take(10)) }.getOrNull() ?: return dia
        return sinPuntos(formato("EEE d MMM", utc).format(fecha))
    }

    /** «hoy», «mañana» o «en 3 días». */
    fun cuandoEmpieza(dias: Int): String = when {
        dias <= 0 -> "hoy"
        dias == 1 -> "mañana"
        else -> "en $dias días"
    }
}
