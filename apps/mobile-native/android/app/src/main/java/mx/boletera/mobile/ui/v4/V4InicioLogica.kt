package mx.boletera.mobile.ui.v4

import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.esMarcaDeAdmisionGeneral
import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.agruparBoletos
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.etiquetaDeZona
import mx.boletera.mobile.ui.comprador.diasParaEvento
import mx.boletera.mobile.ui.comprador.esDeEstaSemana
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.recintoCorto

/*
 * Lógica pura de Inicio v4 (sin pantalla): se prueba en la JVM. Misma que `V4InicioLogica.swift` de iPhone, para que las dos
 * apps digan lo mismo. Las reglas de negocio siguen viniendo del API; aquí solo se decide qué se enseña y con qué texto.
 */

/** «Tu próximo evento»: el evento más cercano del que la cuenta tiene boletos vigentes. */
data class V4ProximoEvento(
    val eventoId: String,
    val titulo: String,
    val inicio: String?,
    val recinto: String?,
    /** Boletos vigentes de ese evento. */
    val boletos: Int,
    /** «Platea baja · Fila F», «3 zonas», «Admisión general». */
    val ubicacion: String,
    /** Días de calendario de México hasta el evento (0 = hoy). */
    val dias: Int?,
    /** El primer boleto que se puede mostrar en la puerta: lo abre «Abrir QR». */
    val ticketId: String,
    /** Cuándo empieza, en milisegundos; con él se calcula la cuenta regresiva en el teléfono. */
    val inicioMs: Long? = null,
    /** El evento cambió de fecha (y sigue en pie): la tarjeta lo dice. */
    val reprogramado: Boolean = false,
    /** Ese primer boleto se puede transferir (sirve y el evento sigue en pie). */
    val transferible: Boolean = false,
    /** Zona del recinto si se conoce; null = Ciudad de México. */
    val zonaHoraria: String? = null,
    /** Imagen y arte que trae la cartera (sirven sin señal, cuando la cartelera no bajó). */
    val imagen: String? = null,
    val arte: ArteEvento? = null,
    /** «11 y 12»: los asientos, si todos son de una fila numerada; null en piso o con varias filas. */
    val lugares: String? = null,
) {
    val esHoy: Boolean get() = dias == 0

    /** El pie de la tarjeta: «Platea baja · Fila F · 11 y 12». */
    val detalleDelPie: String get() = listOfNotNull(ubicacion.takeIf { it.isNotEmpty() }, lugares).joinToString(" · ")
}

/** Lo que va en la franja horizontal y en la lista de abajo. */
data class V4SeccionesInicio(
    /** «Esta semana» (eventos de los próximos 7 días) o «Próximos eventos» si esta semana no hay. */
    val tituloFranja: String,
    val franja: List<EventoCard>,
    /** El resto, sin repetir los de la franja. */
    val resto: List<EventoCard>,
    /** La franja es «Esta semana»: «Ver todo» pone ese filtro. */
    val esSemana: Boolean,
)

object V4InicioLogica {
    /** Cuántos eventos caben en la franja horizontal. */
    const val MAXIMO_FRANJA = 8

    private val DIA_CON_HORA = Regex("^(Hoy|Mañana) \\d{2}:\\d{2}$")

    /** «Mañana 20:00» se queda en «Mañana» (la hora ya va en el renglón de abajo); una venta que abre conserva la suya. */
    fun urgenciaSinHora(texto: String): String = DIA_CON_HORA.find(texto)?.groupValues?.get(1) ?: texto

    private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")
    private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")

    /** El evento más próximo del que la cuenta tiene boletos que aún sirven (nunca uno cancelado o ya pasado). */
    fun proximoEvento(carteras: List<Wallet>, ahora: Long): V4ProximoEvento? = proximosEventos(carteras, ahora).firstOrNull()

    /**
     * Todos los eventos con boletos que aún sirven (ni cancelados ni pasados), del que empieza antes al que empieza después. Con dos
     * el mismo día, el Inicio elige el principal entre ellos (`V4InicioBoletoLogica.elegirPrincipal`).
     */
    fun proximosEventos(carteras: List<Wallet>, ahora: Long): List<V4ProximoEvento> {
        val lista = mutableListOf<V4ProximoEvento>()
        for (grupo in agruparBoletos(carteras, ahora)) {
            if (grupo.pasado || grupo.evento.cancelado) continue
            val vigentes = grupo.boletos.map { it.boleto }.filter { it.esUtilizable }
            if (vigentes.isEmpty()) continue
            val inicioMs = FormatoEquipo.parseInstante(grupo.evento.startsAt)
            val zona = V4InicioBoletoLogica.zonaDe(grupo.evento.timezone)
            lista += V4ProximoEvento(
                eventoId = grupo.evento.id,
                titulo = grupo.evento.title,
                inicio = grupo.evento.startsAt,
                recinto = recintoCorto(grupo.evento.venue),
                boletos = vigentes.size,
                ubicacion = ubicacion(vigentes),
                dias = if (inicioMs != null) V4InicioBoletoLogica.diasHasta(inicioMs, ahora, zona) else diasParaEvento(grupo.evento.startsAt, ahora, grupo.evento.timezone),
                ticketId = vigentes.first().id,
                inicioMs = inicioMs,
                zonaHoraria = grupo.evento.timezone,
                reprogramado = grupo.evento.reprogramado,
                // Lo mismo que decide el botón «Transferir» del boleto: sirve y el evento sigue en pie; ya empezada la función no se ofrece.
                transferible = vigentes.first().esUtilizable && !grupo.evento.cancelado && (inicioMs == null || inicioMs > ahora),
                imagen = grupo.evento.image,
                arte = grupo.evento.arte,
                lugares = V4InicioBoletoLogica.lugares(vigentes),
            )
        }
        // El orden por fecha de verdad (la lista agrupada ordena por el texto de la fecha); a igual hora, el orden de las compras.
        return lista.sortedBy { it.inicioMs ?: Long.MAX_VALUE }
    }

    /** «Platea baja · Fila F»; con boletos de varias zonas, «3 zonas»; sin fila de verdad, «Admisión general». */
    fun ubicacion(boletos: List<WalletTicket>): String {
        val primero = boletos.firstOrNull() ?: return ""
        val secciones = boletos.mapNotNull { it.section?.trim()?.takeIf { s -> s.isNotEmpty() } }.toSet()
        if (secciones.size > 1) return "${secciones.size} zonas"
        val partes = mutableListOf<String>()
        // «General» + «Admisión general» dice lo mismo dos veces: la zona solo va si dice algo.
        primero.section?.trim()?.takeIf { it.isNotEmpty() && !(esFilaDeAdmisionGeneral(primero.row) && esMarcaDeAdmisionGeneral(it)) }?.let { partes += it }
        if (esFilaDeAdmisionGeneral(primero.row)) {
            partes += "Admisión general"
        } else {
            val filas = boletos.mapNotNull { it.row?.trim()?.takeIf { f -> f.isNotEmpty() } }.toSet()
            if (filas.size == 1) partes += "Fila ${filas.first()}" else if (filas.size > 1) partes += "Varias filas"
        }
        return if (partes.isEmpty()) "Admisión general" else partes.joinToString(" · ")
    }

    /** Un boleto de piso no trae fila, o trae una marca («GA», «General», «-»). */
    fun esFilaDeAdmisionGeneral(fila: String?): Boolean {
        val f = fila?.trim()?.lowercase(LOCALE_MX).orEmpty()
        return f.isEmpty() || f == "-" || f == "ga" || f == "general" || f == "n/a"
    }

    /** Cuánto del anillo se llena: de vacío a lleno en la última de 30 días; hoy, completo. */
    fun progresoDelAnillo(dias: Int?): Float {
        if (dias == null) return 0f
        val ventana = 30f
        return (1f - maxOf(0, dias) / ventana).coerceIn(0.06f, 1f)
    }

    /** El número grande y su rótulo: «7 · días», «1 · día», «Hoy · 9:00 p. m.». */
    fun textoDelAnillo(dias: Int?, hora: String): Pair<String, String> {
        if (dias == null) return "" to ""
        if (dias <= 0) return "Hoy" to hora
        return dias.toString() to (if (dias == 1) "día" else "días")
    }

    /** «sábado 20 de febrero» (día de la Ciudad de México). */
    fun fechaDeHoy(ahora: Long): String =
        SimpleDateFormat("EEEE d 'de' MMMM", LOCALE_MX).also { it.timeZone = ZONA_MX }.format(ahora)

    /** «sáb 27 feb · 21:00» en minúsculas como en el diseño y, si el recinto no está en la hora de Ciudad de México, « · hora de Cancún». */
    fun fechaDelEvento(inicio: String?, zona: String? = null): String {
        val dia = diaLargo(inicio, zona)
        if (dia.isEmpty()) return ""
        val base = "$dia · ${V4EventoLogica.hora24(inicio, zona)}".lowercase(LOCALE_MX)
        return listOfNotNull(base, etiquetaDeZona(inicio, zona)).joinToString(" · ")
    }

    /** La hora sola, para el anillo del día del evento. */
    fun horaDelEvento(inicio: String?, zona: String? = null): String = V4EventoLogica.hora24(inicio, zona)

    /** Franja horizontal y lista: «Esta semana» si hay eventos en los próximos 7 días; si no, «Próximos eventos». */
    fun secciones(base: List<EventoCard>, ahora: Long): V4SeccionesInicio {
        val semana = base.filter { esDeEstaSemana(it.inicio, ahora) }
        val franja = (if (semana.isEmpty()) base else semana).take(MAXIMO_FRANJA)
        val ids = franja.map { it.id }.toSet()
        return V4SeccionesInicio(
            tituloFranja = if (semana.isEmpty()) "Próximos eventos" else "Esta semana",
            franja = franja,
            resto = base.filter { it.id !in ids },
            esSemana = semana.isNotEmpty(),
        )
    }

    /**
     * Los módulos de categoría que de verdad tiene la cartelera, en el orden del diseño (Música, Deportes, Teatro, Comedia,
     * Festivales, Familiar, Conferencias, Arte) y «Otros» al final solo si hay eventos así. Dos claves del API que son el mismo
     * módulo (COMEDY y STANDUP) cuentan una vez.
     */
    fun modulosPresentes(eventos: List<EventoCard>): List<String> {
        val presentes = eventos.map { V4Mod.categoria(it.categoria).id }.toSet()
        return V4Mod.CATEGORIAS_INICIO.filter { it in presentes } + (if ("otros" in presentes) listOf("otros") else emptyList())
    }

    /** Los eventos de un módulo de categoría. */
    fun delModulo(eventos: List<EventoCard>, moduloId: String): List<EventoCard> =
        eventos.filter { V4Mod.categoria(it.categoria).id == moduloId }

    /** ¿Hay un día, mes y año en el texto? Usado por las pruebas para no depender de la hora del equipo. */
    internal fun instante(iso: String?): Long? = FormatoEquipo.parseInstante(iso)
}
