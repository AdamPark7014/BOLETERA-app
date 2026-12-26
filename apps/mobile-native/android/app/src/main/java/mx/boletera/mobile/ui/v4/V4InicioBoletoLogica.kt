package mx.boletera.mobile.ui.v4

import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.ZonaDelEvento

/*
 * Lógica pura del Inicio con boleto (maqueta 47): la cuenta regresiva, en qué momento está la función, qué accesos lleva, cuál es
 * el evento principal cuando hay dos el mismo día y cómo se compone la imagen según el arte que haya. Se prueba en la JVM. Las
 * reglas de negocio (qué boleto sirve, si se puede transferir) siguen viniendo del API y de la cartera guardada.
 */

/** En qué punto de la función está el boleto principal. */
enum class V4Momento {
    /** Falta más de lo que queda del día de la función. */
    ANTES,

    /** La función es hoy (día del recinto) y todavía no empieza. */
    HOY,

    /** Ya empezó y no ha terminado. */
    EN_CURSO,
}

/** Una celda de la cuenta regresiva: «7» sobre «días». */
data class V4Celda(val valor: String, val rotulo: String)

/**
 * Lo que dice la cuenta. `celdas` va de días a minutos (3 celdas), de horas a minutos (2) o solo minutos (1); en curso no hay celdas
 * y `enCurso` trae la frase de la celda ancha («Empezó hace 1 h 12 min»).
 */
data class V4CuentaRegresiva(
    val momento: V4Momento,
    val celdas: List<V4Celda>,
    val enCurso: String?,
    /** La frase para el lector de pantalla: «Faltan 7 días, 11 horas y 19 minutos». */
    val descripcion: String,
)

/** Cómo se arma la parte de arriba de la tarjeta según el arte del evento. */
enum class V4ModoDeImagen {
    /** Foto vertical con punto focal: va a la derecha, con el título a la izquierda y fuera de la cara. */
    RETRATO,

    /** Solo un cartel vertical: cartel chico a la izquierda y el título a su derecha. */
    CARTEL,

    /** Foto horizontal (un recinto): banda arriba y el título debajo. */
    BANDA,

    /** Sin imagen: el tile de la categoría y el título. */
    TILE,
}

/** Los accesos de debajo de la tarjeta. */
enum class V4Acceso { MIS_BOLETOS, COMO_LLEGAR, CALENDARIO, TRANSFERIR }

object V4InicioBoletoLogica {
    private const val MINUTO_MS = 60_000L
    private const val DIA_MS = 24L * 60 * MINUTO_MS

    /** Todos los recintos de hoy están en México; si el API manda la zona del recinto (`timezone`), se usa en su lugar. */
    val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")

    /** La zona del recinto si es un nombre que el teléfono conoce; si no, la Ciudad de México. */
    fun zonaDe(id: String?): TimeZone = ZonaDelEvento.zona(id)

    /** Número de día de calendario (desde 1970) de ese instante en esa zona. */
    private fun diaDeCalendario(ms: Long, zona: TimeZone): Long = Math.floorDiv(ms + zona.getOffset(ms), DIA_MS)

    /** Días de calendario entre hoy y el día de la función en el recinto (0 = hoy, 1 = mañana, negativo = ya pasó el día). */
    fun diasHasta(inicioMs: Long, ahoraMs: Long, zona: TimeZone = ZONA_MX): Int =
        (diaDeCalendario(inicioMs, zona) - diaDeCalendario(ahoraMs, zona)).toInt()

    /** ¿Los dos instantes caen el mismo día de calendario en el recinto? */
    fun mismoDia(aMs: Long, bMs: Long, zona: TimeZone = ZONA_MX): Boolean = diaDeCalendario(aMs, zona) == diaDeCalendario(bMs, zona)

    /**
     * La cuenta regresiva de una función. Los números son tiempo real que falta (también si cambia el horario de verano entre hoy y la
     * función), no una resta de fechas; lo que depende de la zona del recinto es solo si la función es «hoy».
     */
    fun cuenta(inicioMs: Long, ahoraMs: Long, zona: TimeZone = ZONA_MX): V4CuentaRegresiva {
        val resta = inicioMs - ahoraMs
        if (resta <= 0L) {
            val minutos = (-resta) / MINUTO_MS
            val frase = if (minutos < 1) "Empezó ahora" else "Empezó hace ${duracionCorta(minutos)}"
            return V4CuentaRegresiva(V4Momento.EN_CURSO, emptyList(), frase, frase)
        }
        val total = resta / MINUTO_MS
        val dias = total / 1440
        val horas = (total % 1440) / 60
        val minutos = total % 60
        val momento = if (diasHasta(inicioMs, ahoraMs, zona) == 0) V4Momento.HOY else V4Momento.ANTES
        val celdas = when {
            dias >= 1 -> listOf(
                V4Celda(dias.toString(), if (dias == 1L) "día" else "días"),
                V4Celda(horas.toString(), if (horas == 1L) "hora" else "horas"),
                V4Celda(minutos.toString(), "min"),
            )
            horas >= 1 -> listOf(
                V4Celda(horas.toString(), if (horas == 1L) "hora" else "horas"),
                V4Celda(minutos.toString(), "min"),
            )
            total < 1 -> listOf(V4Celda("<1", "min"))
            else -> listOf(V4Celda(minutos.toString(), "min"))
        }
        val partes = buildList {
            if (dias >= 1) add(plural(dias, "día", "días"))
            if (dias >= 1 || horas >= 1) add(plural(horas, "hora", "horas"))
            add(if (total < 1) "menos de un minuto" else plural(minutos, "minuto", "minutos"))
        }
        val unidas = if (partes.size == 1) partes[0] else partes.dropLast(1).joinToString(", ") + " y " + partes.last()
        // Igual que iPhone: con menos de un minuto no se dice «Faltan menos de…» sino «Empieza en menos de un minuto».
        val frase = if (total < 1 && dias < 1 && horas < 1) "Empieza en menos de un minuto" else "Faltan $unidas"
        return V4CuentaRegresiva(momento, celdas, null, frase)
    }

    /** «1 h 12 min», «45 min», «2 h». */
    fun duracionCorta(minutos: Long): String {
        val h = minutos / 60
        val m = minutos % 60
        return when {
            h == 0L -> "$m min"
            m == 0L -> "$h h"
            else -> "$h h $m min"
        }
    }

    private fun plural(n: Long, uno: String, varios: String) = "$n ${if (n == 1L) uno else varios}"

    /** Cuánto esperar para que cambie el minuto en pantalla: se actualiza una vez por minuto, justo al cambiar, y nunca en segundo plano. */
    fun msHastaElSiguienteMinuto(ahoraMs: Long): Long = MINUTO_MS - Math.floorMod(ahoraMs, MINUTO_MS) + 250L

    /** El sobretítulo de la tarjeta según el momento. «Tu boleto de hoy» es el texto de siempre del Inicio. */
    fun sobretitulo(momento: V4Momento): String = when (momento) {
        V4Momento.ANTES -> "Tu próximo evento"
        V4Momento.HOY -> "Tu boleto de hoy"
        V4Momento.EN_CURSO -> "En curso"
    }

    /**
     * Los accesos y su orden. Hoy lleva primero «Cómo llegar». Ya empezada la función solo quedan Mis boletos y Cómo llegar. Transferir
     * se oculta cuando ese boleto no se puede transferir (no es de los que sirven, el evento se canceló o ya empezó).
     */
    fun accesos(momento: V4Momento, transferible: Boolean, hayLugar: Boolean = true): List<V4Acceso> {
        val lista = when (momento) {
            V4Momento.ANTES -> listOf(V4Acceso.MIS_BOLETOS, V4Acceso.COMO_LLEGAR, V4Acceso.CALENDARIO) + transferirSi(transferible)
            V4Momento.HOY -> listOf(V4Acceso.COMO_LLEGAR, V4Acceso.MIS_BOLETOS, V4Acceso.CALENDARIO) + transferirSi(transferible)
            V4Momento.EN_CURSO -> listOf(V4Acceso.MIS_BOLETOS, V4Acceso.COMO_LLEGAR)
        }
        // Sin lugar al que llevar no sale «Cómo llegar» (igual que iPhone).
        return if (hayLugar) lista else lista.filter { it != V4Acceso.COMO_LLEGAR }
    }

    private fun transferirSi(transferible: Boolean) = if (transferible) listOf(V4Acceso.TRANSFERIR) else emptyList()

    /**
     * Cómo se compone la imagen. El tipo del arte (`artwork.source.kind`) dice qué es: una foto de persona (`commons`, `deezer`,
     * `itunes`) va a la derecha con su punto focal; un cartel del promotor se queda como cartel (tiene texto: nunca se desvanece);
     * la foto de un recinto va en banda; sin imagen, el tile de la categoría. Un evento sin `artwork` pero con imagen se trata como
     * cartel, igual que en el Inicio de antes.
     */
    fun modoDeImagen(arte: ArteEvento?, imagen: String?): V4ModoDeImagen {
        val hayImagen = !imagen.isNullOrBlank()
        if (arte == null) return if (hayImagen) V4ModoDeImagen.CARTEL else V4ModoDeImagen.TILE
        val tipo = arte.tipo.trim().lowercase()
        // El cartel tipográfico es un relleno del API, no una imagen del evento: va el tile de la categoría (igual que iPhone).
        if (tipo == "tipografia") return V4ModoDeImagen.TILE
        // Un cartel con texto horneado nunca se desvanece ni se tapa: queda entero.
        if (arte.conTexto || tipo == "promotor") return V4ModoDeImagen.CARTEL
        val hayBanda = arte.archivo(UsoArte.WEB) != null || arte.archivo(UsoArte.BANNER) != null || arte.archivo(UsoArte.TABLETA) != null
        if (tipo == "recinto") return if (hayBanda) V4ModoDeImagen.BANDA else if (hayImagen) V4ModoDeImagen.CARTEL else V4ModoDeImagen.TILE
        if (arte.archivo(UsoArte.CARTEL) != null || arte.archivo(UsoArte.TELEFONO) != null || arte.archivo(UsoArte.TARJETA) != null) return V4ModoDeImagen.RETRATO
        return if (hayBanda) V4ModoDeImagen.BANDA else if (hayImagen) V4ModoDeImagen.CARTEL else V4ModoDeImagen.TILE
    }

    /**
     * El evento principal cuando hay varios con boleto: el más cercano en hora (antes o después de ahora). Un empate se queda con el
     * primero de la lista (el orden en que llegaron las compras).
     */
    fun elegirPrincipal(eventos: List<V4ProximoEvento>, ahoraMs: Long): V4ProximoEvento? =
        eventos.filter { it.inicioMs != null }.minByOrNull { abs(it.inicioMs!! - ahoraMs) } ?: eventos.firstOrNull()

    /** Los otros eventos que caen el mismo día que el principal, del más temprano al más tarde. */
    fun delMismoDia(principal: V4ProximoEvento, eventos: List<V4ProximoEvento>, zona: TimeZone = ZONA_MX): List<V4ProximoEvento> {
        val inicio = principal.inicioMs ?: return emptyList()
        return eventos.filter { it.eventoId != principal.eventoId && it.inicioMs != null && mismoDia(it.inicioMs, inicio, zona) }
            .sortedBy { it.inicioMs }
    }

    /** El rótulo de la tarjeta compacta, como en iPhone: «Más tarde hoy», «También hoy», «Más tarde ese día» o «Ese mismo día». */
    fun rotuloDelOtro(principal: V4ProximoEvento, otro: V4ProximoEvento, ahoraMs: Long, zona: TimeZone = ZONA_MX): String {
        val hoy = principal.inicioMs?.let { diasHasta(it, ahoraMs, zona) == 0 } == true
        val masTarde = (otro.inicioMs ?: Long.MAX_VALUE) > (principal.inicioMs ?: Long.MIN_VALUE)
        return when {
            hoy && masTarde -> "Más tarde hoy"
            hoy -> "También hoy"
            masTarde -> "Más tarde ese día"
            else -> "Ese mismo día"
        }
    }

    private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

    /** «sáb 27 feb · 21:00» en la zona del recinto y en minúsculas, como en la maqueta; vacío sin fecha. */
    fun fechaYHora(inicioMs: Long?, zona: TimeZone = ZONA_MX): String {
        if (inicioMs == null) return ""
        val dia = SimpleDateFormat("EEE d MMM", LOCALE_MX).also { it.timeZone = zona }.format(inicioMs).lowercase(LOCALE_MX).replace(".", "")
        val hora = SimpleDateFormat("HH:mm", LOCALE_MX).also { it.timeZone = zona }.format(inicioMs)
        return "$dia · $hora"
    }

    /** El renglón dorado del boleto en Inicio: «Hoy · 20:00», «Mañana · 20:00», «Lun 28 dic · 20:00» o «En curso». */
    fun renglonDeCuando(p: V4ProximoEvento, ahoraMs: Long): String {
        val inicio = p.inicioMs ?: return ""
        if (inicio <= ahoraMs) return "En curso"
        val completo = fechaYHoraEn(inicio, p.zonaHoraria)
        val dia = when (diasHasta(inicio, ahoraMs, zonaDe(p.zonaHoraria))) {
            0 -> "Hoy"
            1 -> "Mañana"
            else -> return completo.replaceFirstChar { it.uppercase(LOCALE_MX) }
        }
        return "$dia · " + completo.substringAfter(" · ")
    }

    /** Lo mismo desde el texto ISO que trae la cartelera. */
    fun fechaYHora(inicioIso: String?, zona: TimeZone = ZONA_MX): String = fechaYHora(FormatoEquipo.parseInstante(inicioIso), zona)

    /**
     * «sáb 27 feb · 21:00» en la hora del recinto (`zonaId` = su `timezone`) y, solo si esa hora no es la de Ciudad de México,
     * « · hora de Cancún».
     */
    fun fechaYHoraEn(inicioMs: Long?, zonaId: String?): String {
        val base = fechaYHora(inicioMs, ZonaDelEvento.zona(zonaId))
        val etiqueta = inicioMs?.let { ZonaDelEvento.etiqueta(zonaId, it) }
        return if (base.isEmpty() || etiqueta == null) base else "$base · $etiqueta"
    }

    fun fechaYHoraEn(inicioIso: String?, zonaId: String?): String = fechaYHoraEn(FormatoEquipo.parseInstante(inicioIso), zonaId)

    /**
     * Los asientos del pie: «11», «11 y 12», «11, 12 y 13». Null sin asientos numerados de verdad (piso, o algún boleto sin número) o con
     * boletos de varias filas.
     */
    fun lugares(boletos: List<WalletTicket>): String? {
        if (boletos.isEmpty()) return null
        if (boletos.any { V4InicioLogica.esFilaDeAdmisionGeneral(it.row) }) return null
        val filas = boletos.mapNotNull { it.row?.trim()?.takeIf { f -> f.isNotEmpty() } }.toSet()
        if (filas.size != 1) return null
        val numeros = boletos.mapNotNull { it.seatNumber?.trim()?.takeIf { n -> n.isNotEmpty() } }
        if (numeros.size != boletos.size) return null
        val ordenados = if (numeros.all { it.toIntOrNull() != null }) numeros.sortedBy { it.toInt() } else numeros.sorted()
        return listaConY(ordenados)
    }

    fun listaConY(elementos: List<String>): String = when (elementos.size) {
        0 -> ""
        1 -> elementos[0]
        2 -> elementos[0] + " y " + elementos[1]
        else -> elementos.dropLast(1).joinToString(", ") + " y " + elementos.last()
    }
}
