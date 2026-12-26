package mx.boletera.mobile.ui.v4

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import mx.boletera.mobile.ui.mapa.tramoDe
import mx.boletera.mobile.ui.mapa.tramosDePrecio
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.ui.comprador.etiquetaDeZona
import mx.boletera.mobile.ui.comprador.NivelZonas
import mx.boletera.mobile.ui.comprador.diasParaEvento
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.mapa.AsientoElegido

/*
 * Lógica pura de la ficha del evento v4 (sin pantalla): se prueba en la JVM. Lo que se decide aquí es qué se enseña y con qué
 * texto; los precios, la disponibilidad y las reglas de compra siguen viniendo del API tal cual.
 */

/** Un renglón de la franja de precios de la ficha: «Platea baja · $1,674.00 · 39 libres». */
data class V4NivelDePrecio(
    val nombre: String,
    /** Lo más barato del nivel, con cargos e impuestos. */
    val desde: Double,
    /** Boletos que quedan en el nivel; null si el API no manda la cuenta de alguna de sus zonas. */
    val libres: Int?,
    val agotado: Boolean,
    /** Qué tan lleno va la barra (0 a 1): lo que queda frente al nivel con más lugares. 0 si no se conoce. */
    val proporcion: Float,
    /** Posición en la rampa de color de las zonas del plano: 0 = lo más caro, 1 = lo más barato. La misma que usa el plano. */
    val posicionEnRampa: Float,
)

object V4EventoLogica {
    private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

    /**
     * «Sábado 27 de febrero 2027» (el día del recinto; `zona` = su `timezone`, null = Ciudad de México); vacío si el evento no trae
     * fecha.
     */
    fun fechaLarga(inicio: String?, zona: String? = null): String {
        val ms = FormatoEquipo.parseInstante(inicio) ?: return ""
        return SimpleDateFormat("EEEE d 'de' MMMM yyyy", LOCALE_MX).also { it.timeZone = ZonaDelEvento.zona(zona) }.format(ms).replaceFirstChar { it.uppercase() }
    }

    /** «21:00»: la hora en 24 h del recinto (la hora de toda la app, decisión del 21-12-2026); vacío si no hay fecha. */
    fun hora24(inicio: String?, zona: String? = null): String {
        val ms = FormatoEquipo.parseInstante(inicio) ?: return ""
        val c = Calendar.getInstance(ZonaDelEvento.zona(zona), Locale.US)
        c.timeInMillis = ms
        return String.format(Locale.US, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    /** «21:00 h», como en la maqueta de la ficha. */
    fun hora24h(inicio: String?, zona: String? = null): String = hora24(inicio, zona).let { if (it.isEmpty()) it else "$it h" }

    /** «Sáb 27 feb · 21:00» (el día corto del comprador y la hora en 24 h) y « · hora de Cancún» si no es la de Ciudad de México. */
    fun diaYHora24(inicio: String?, zona: String? = null): String {
        val d = diaLargo(inicio, zona)
        return if (d.isEmpty()) "" else listOfNotNull("$d · ${hora24(inicio, zona)}", etiquetaDeZona(inicio, zona)).joinToString(" · ")
    }

    /**
     * «21:00 h · hoy», «21:00 h · mañana» o solo «21:00 h»: los días que faltan los dice la cuenta regresiva de arriba, que descuenta
     * horas («8 días 20 horas») y con «en 9 días» al lado parecía un error. Si el recinto no está en la hora de Ciudad de México lo dice
     * después de la hora: «21:00 h · hora de Cancún · mañana».
     */
    fun horaYProximidad(inicio: String?, ahora: Long, zona: String? = null): String {
        val hora = listOfNotNull(hora24h(inicio, zona).takeIf { it.isNotEmpty() }, etiquetaDeZona(inicio, zona)).joinToString(" · ")
        if (hora.isEmpty()) return ""
        val dias = diasParaEvento(inicio, ahora, zona) ?: return hora
        val cuando = when {
            dias == 0 -> "hoy"
            dias == 1 -> "mañana"
            else -> null
        }
        return if (cuando == null) hora else "$hora · $cuando"
    }

    /**
     * Los niveles de precio de la ficha, de lo más caro a lo más barato (como en el plano). Un nivel agotado se queda en la franja
     * con su leyenda: así se ve que existía.
     */
    fun nivelesDePrecio(niveles: List<NivelZonas>): List<V4NivelDePrecio> {
        if (niveles.isEmpty()) return emptyList()
        val ordenados = niveles.sortedByDescending { it.desde }
        val libresPorNivel = ordenados.map { n ->
            val vivas = n.zonas.map { it.oferta }.filter { !it.agotada }
            if (vivas.isEmpty()) 0
            else if (vivas.any { it.remainingQuantity == null }) null
            else vivas.sumOf { it.remainingQuantity ?: 0 }
        }
        val mayor = libresPorNivel.filterNotNull().maxOrNull() ?: 0
        // Los mismos tramos con que el plano reparte sus colores: solo los precios que todavía se venden.
        val tramos = tramosDePrecio(niveles.flatMap { n -> n.zonas.map { it.oferta } }.filter { !it.agotada }.map { it.allInPrice })
        return ordenados.mapIndexed { i, n ->
            val libres = libresPorNivel[i]
            V4NivelDePrecio(
                nombre = n.nombre,
                desde = n.desde,
                libres = libres,
                agotado = n.agotado,
                proporcion = if (libres == null || mayor <= 0 || libres <= 0) 0f else (libres.toFloat() / mayor).coerceIn(0.04f, 1f),
                posicionEnRampa = if (tramos.size <= 1) 0.5f else (tramos.size - 1 - tramoDe(tramos, n.desde)).toFloat() / (tramos.size - 1),
            )
        }
    }

    /** «39 libres», «1 libre», «Agotado», o vacío si no se sabe. */
    fun textoDeLibres(n: V4NivelDePrecio): String = when {
        n.agotado -> "Agotado"
        n.libres == null -> ""
        n.libres == 1 -> "1 libre"
        else -> "${mx.boletera.mobile.data.miles(n.libres)} libres"
    }

    /** Con menos de estos lugares se dice «Quedan 81», en dorado. */
    private const val POCOS = 100

    fun quedanPocos(n: V4NivelDePrecio): Boolean = !n.agotado && n.libres != null && n.libres in 1 until POCOS

    /** El renglón de una zona en la ficha: «Quedan 81», «Queda 1», «1,240 libres» o «Agotado». */
    fun textoDeDisponibles(n: V4NivelDePrecio): String = when {
        !quedanPocos(n) -> textoDeLibres(n)
        n.libres == 1 -> "Queda 1"
        else -> "Quedan ${n.libres}"
    }

    /**
     * Lo que dice la hoja de Elegir lugares de los asientos elegidos: «Fila F · Asientos 11 y 12», «Palco 3 · Fila A · Asiento 7».
     * Los números van de menor a mayor; con asientos de varias filas, cada fila va con los suyos.
     */
    fun textoDeAsientos(asientos: List<AsientoElegido>): String {
        if (asientos.isEmpty()) return ""
        return asientos.groupBy { it.palco to it.fila }.entries.joinToString(" · ") { (clave, lista) ->
            val (palco, fila) = clave
            val numeros = lista.map { it.numero }.sortedWith(compareBy({ it.toIntOrNull() ?: Int.MAX_VALUE }, { it }))
            val cabeza = listOfNotNull(
                palco.takeIf { it > 0 }?.let { "Palco $it" },
                fila.takeIf { it.isNotBlank() }?.let { "Fila $it" },
            ).joinToString(" · ")
            val cuales = when (numeros.size) {
                1 -> "Asiento ${numeros[0]}"
                2 -> "Asientos ${numeros[0]} y ${numeros[1]}"
                else -> "Asientos " + numeros.dropLast(1).joinToString(", ") + " y " + numeros.last()
            }
            if (cabeza.isEmpty()) cuales else "$cabeza · $cuales"
        }
    }
}
