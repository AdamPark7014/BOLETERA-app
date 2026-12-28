package mx.boletera.mobile.ui.comprador

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.data.conPunto
import mx.boletera.mobile.data.VentaReventa
import mx.boletera.mobile.ui.CifraPerfil
import mx.boletera.mobile.ui.v4.V4EventoLogica
import java.text.Normalizer
import java.util.Calendar
import java.util.TimeZone

/**
 * Lógica de pantalla del comprador que no necesita Compose: precios, zonas por nivel, carriles de
 * Inicio, filtros de Buscar y boletos agrupados por evento. Vive aparte para probarla en la JVM.
 * (Ronda 2 del capataz: números 29, 33 a 38, 39 a 41, 45, 47, 49 y 50 del informe.)
 */

private val ZONA_MEXICO: TimeZone = TimeZone.getTimeZone("America/Mexico_City")
private const val DIA_MS = 24L * 60 * 60 * 1000

private fun sinAcentos(s: String): String =
    Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")

/* ── Precios: un solo formateador para toda la interfaz del comprador ── */

/** La regla de montos del sistema v4, igual que en iOS (`Formato.precio`): «$983», «$982.80», «$1,965.60». Centavos solo si los hay. */
fun precio(valor: Double): String = FormatoEquipo.pesos(valor)

/* ── Lugar ── */

/** «Arena Ciudad de México» → «Arena CDMX»: cabe en una línea de tarjeta. */
fun recintoCorto(recinto: String?): String? =
    recinto?.trim()?.takeIf { it.isNotEmpty() }?.replace("Ciudad de México", "CDMX", ignoreCase = true)

/** Dónde, en una línea: «4 fechas» si el evento tiene varias; si no, el recinto o la ciudad. */
fun lugarDeTarjeta(e: EventoCard): String? =
    if (e.fechas > 1) "${e.fechas} fechas"
    else recintoCorto(e.recinto) ?: e.ciudad?.takeIf { it.isNotBlank() }

/** «Arena CDMX · desde $983», «4 fechas · desde $983», «Arena CDMX · Agotado» o solo lo que haya. */
fun lugarYPrecio(e: EventoCard): String = listOfNotNull(
    lugarDeTarjeta(e),
    if (e.agotado) "Agotado" else e.precioDesde?.let { "desde ${precio(it)}" },
).joinToString(" · ")

/* ── Saludo ── */

private val PALABRAS_DE_ROL = setOf(
    "comprador", "compradora", "cliente", "usuario", "usuaria", "admin", "administrador", "administradora",
    "promotor", "promotora", "taquilla", "taquillero", "scanner", "puerta", "demo", "invitado", "invitada",
    "customer", "user",
)

/** El primer nombre de la persona; null cuando lo que hay es un rol («Comprador», «Admin»), nunca el nombre. */
fun nombreParaSaludo(nombre: String?): String? {
    val n = nombre?.trim()?.split(' ')?.firstOrNull { it.isNotBlank() } ?: return null
    return if (sinAcentos(n).lowercase() in PALABRAS_DE_ROL) null else n
}

/** «Hola, Ana» con nombre; si no hay nombre real, un saludo que no inventa uno. */
fun saludo(nombre: String?): String =
    nombreParaSaludo(nombre)?.let { "Hola, $it" } ?: "Hola, ¿qué vemos hoy?"

/* ── Etiquetas de urgencia del cartel ── */

/**
 * Lo que apura al comprador: la venta que abre pronto, que ya se agotó, que es hoy o mañana o esta semana.
 * Null cuando no hay nada que apurar (el evento está lejos).
 */
fun etiquetaUrgencia(e: EventoCard, ahora: Long): String? {
    etiquetaVenta(e.ventaAbre, ahora, e.zonaHoraria)?.let { return it }
    if (e.agotado) return "Agotado"
    val ms = FormatoEquipo.parseInstante(e.inicio) ?: return null
    if (eventoYaPaso(e.inicio, ahora)) return null
    // «Hoy» y «mañana» se cuentan en el recinto: a las 23:00 en Tijuana ya es otro día en Ciudad de México.
    val hoy = ZonaDelEvento.diaIso(ahora, e.zonaHoraria)
    val dia = ZonaDelEvento.diaIso(ms, e.zonaHoraria)
    return when {
        dia == hoy -> "Hoy ${V4EventoLogica.hora24(e.inicio, e.zonaHoraria)}"
        dia == ZonaDelEvento.diaIso(ahora + DIA_MS, e.zonaHoraria) -> "Mañana ${V4EventoLogica.hora24(e.inicio, e.zonaHoraria)}"
        esDeEstaSemana(e.inicio, ahora) -> "Esta semana"
        else -> null
    }
}

/* ── Inicio: destacados y carriles distintos ── */

/** Hasta `max` eventos para el carrusel grande: con cartel y boletos primero, en el orden de fechas. */
fun elegirDestacados(eventos: List<EventoCard>, max: Int = 5): List<EventoCard> {
    val conCartel = eventos.filter { !it.agotado && !it.imagen.isNullOrBlank() }
    val base = if (conCartel.size >= 3) conCartel else conCartel + eventos.filter { it !in conCartel && !it.agotado }
    return base.ifEmpty { eventos }.take(max)
}

data class Carril(val clave: String, val titulo: String, val eventos: List<EventoCard>)

/**
 * Carriles de Inicio sin repetir nada: cada evento sale en un solo lugar. `yaMostrados` son los
 * destacados del carrusel grande. Orden: esta semana, preventas, una por categoría (con 2 o más
 * eventos) y lo que sobre en «Más para ti».
 */
fun armarCarriles(eventos: List<EventoCard>, ahora: Long, yaMostrados: Set<String>): List<Carril> {
    val vistos = yaMostrados.toMutableSet()
    val carriles = mutableListOf<Carril>()
    fun tomar(clave: String, titulo: String, minimo: Int = 1, pred: (EventoCard) -> Boolean) {
        val lista = eventos.filter { it.id !in vistos && pred(it) }
        if (lista.size >= minimo) {
            carriles += Carril(clave, titulo, lista)
            vistos += lista.map { it.id }
        }
    }
    tomar("semana", "Esta semana") { esDeEstaSemana(it.inicio, ahora) }
    tomar("preventa", "Preventas") { etiquetaVenta(it.ventaAbre, ahora) != null }
    for (cat in Categorias.presentes(eventos)) {
        tomar("cat-$cat", Categorias.etiqueta(cat), minimo = 2) { it.categoria.equals(cat, ignoreCase = true) }
    }
    tomar("mas", if (carriles.isEmpty()) "Próximos eventos" else "Más para ti") { true }
    return carriles
}

/* ── Buscar: filtros de fecha, precio y ciudad ── */

enum class FiltroFecha(val etiqueta: String) {
    CUALQUIERA("Cualquier fecha"), HOY("Hoy"), SEMANA("Esta semana"), FIN_DE_SEMANA("Este fin de semana"), MES("Este mes"),
}

enum class FiltroPrecio(val etiqueta: String, val minimo: Double?, val maximo: Double?) {
    CUALQUIERA("Cualquier precio", null, null),
    HASTA_500("Hasta \$500", null, 500.0),
    DE_500_A_1000("De \$500 a \$1,000", 500.0, 1000.0),
    MAS_DE_1000("Más de \$1,000", 1000.0, null),
}

data class FiltrosBusqueda(
    val fecha: FiltroFecha = FiltroFecha.CUALQUIERA,
    val precio: FiltroPrecio = FiltroPrecio.CUALQUIERA,
    val ciudad: String? = null,
) {
    val activos: Int
        get() = listOf(fecha != FiltroFecha.CUALQUIERA, precio != FiltroPrecio.CUALQUIERA, ciudad != null).count { it }
}

/** Día de la semana del instante en la zona del recinto (`timezone` del evento; null = Ciudad de México). */
private fun diaDeSemanaMx(ms: Long, zona: String? = null): Int =
    Calendar.getInstance(ZonaDelEvento.zona(zona)).also { it.timeInMillis = ms }.get(Calendar.DAY_OF_WEEK)

private fun mesMx(ms: Long, zona: String? = null): String = ZonaDelEvento.diaIso(ms, zona).take(7)

fun aplicarFiltrosBusqueda(eventos: List<EventoCard>, f: FiltrosBusqueda, ahora: Long): List<EventoCard> =
    eventos.filter { e ->
        val ms = FormatoEquipo.parseInstante(e.inicio)
        val fechaOk = when (f.fecha) {
            FiltroFecha.CUALQUIERA -> true
            // «Hoy», el fin de semana y el mes se cuentan en el recinto: lo mismo que dice la tarjeta del evento.
            FiltroFecha.HOY -> ms != null && !eventoYaPaso(e.inicio, ahora) &&
                ZonaDelEvento.diaIso(ms, e.zonaHoraria) == ZonaDelEvento.diaIso(ahora, e.zonaHoraria)
            FiltroFecha.SEMANA -> esDeEstaSemana(e.inicio, ahora)
            FiltroFecha.FIN_DE_SEMANA -> ms != null && esDeEstaSemana(e.inicio, ahora) &&
                diaDeSemanaMx(ms, e.zonaHoraria) in listOf(Calendar.FRIDAY, Calendar.SATURDAY, Calendar.SUNDAY)
            FiltroFecha.MES -> ms != null && !eventoYaPaso(e.inicio, ahora) && mesMx(ms, e.zonaHoraria) == mesMx(ahora, e.zonaHoraria)
        }
        val p = e.precioDesde
        val precioOk = f.precio == FiltroPrecio.CUALQUIERA ||
            (p != null && (f.precio.minimo == null || p >= f.precio.minimo) && (f.precio.maximo == null || p <= f.precio.maximo))
        val ciudadOk = f.ciudad == null || mismaCiudad(e.ciudad, f.ciudad)
        fechaOk && precioOk && ciudadOk
    }

/**
 * Quita de la búsqueda lo que dice un chip («Rock», «sábado 12»). Si el texto del chip no está tal cual
 * en lo escrito, se limpia toda la búsqueda: es lo único que no deja un resultado engañoso.
 */
fun quitarChip(consulta: String, chip: String): String {
    val c = consulta.trim()
    val q = chip.trim()
    val i = if (q.isEmpty()) -1 else c.indexOf(q, ignoreCase = true)
    if (i < 0) return ""
    return (c.substring(0, i) + " " + c.substring(i + q.length))
        .replace(Regex("\\s+"), " ").trim().trim(',', ' ')
}

/** Búsquedas recientes: la última arriba, sin repetir y con tope. */
fun recientesCon(lista: List<String>, nueva: String, maximo: Int = 5): List<String> =
    (listOf(nueva.trim()) + lista).filter { it.isNotBlank() }.distinctBy { it.lowercase() }.take(maximo)

/* ── Ficha: zonas por nivel, sin claves internas ── */

data class ZonaVista(
    val oferta: OfferCard,
    val nivel: String,
    /** Lo que distingue la zona dentro del nivel («301», «108»); vacío si el nivel es una sola zona. */
    val detalle: String,
    val visibilidadLimitada: Boolean,
) {
    /** «Sección 301», «Pista General»: lo que se lee en la fila (nombre de negocio, no el identificador de la zona). */
    val rotulo: String
        get() = when {
            detalle.isBlank() -> nivel
            detalle.matches(Regex("\\d+[A-Za-z]?")) -> "Sección $detalle"
            else -> detalle
        }
}

data class NivelZonas(val nombre: String, val zonas: List<ZonaVista>) {
    private val vendibles get() = zonas.filter { !it.oferta.agotada }
    val agotado: Boolean get() = vendibles.isEmpty()
    val desde: Double get() = (vendibles.ifEmpty { zonas }).minOf { it.oferta.allInPrice }
    val hasta: Double get() = (vendibles.ifEmpty { zonas }).maxOf { it.oferta.allInPrice }
    /** Cuántas zonas del nivel todavía tienen boletos. */
    val disponibles: Int get() = vendibles.size
    /** Un nivel con una sola zona sin detalle se pinta como una fila y no como carpeta. */
    val esUnaZona: Boolean get() = zonas.size == 1 && zonas[0].detalle.isBlank()

    /**
     * Veinte zonas numeradas que cuestan lo mismo no se listan en veinte filas idénticas: al abrir el
     * nivel se enseñan como rejilla de números (301, 302…), y el precio queda en el resumen del nivel.
     */
    val comoRejilla: Boolean
        get() = zonas.size > UMBRAL_REJILLA &&
            zonas.all { it.detalle.matches(Regex("\\d+[A-Za-z]?")) } &&
            zonas.map { it.oferta.allInPrice }.distinct().size == 1

    companion object {
        const val UMBRAL_REJILLA = 6
    }
}

/**
 * Resumen de un nivel cerrado: «20 secciones · desde $982.80», «1 sección · $982.80» o «Agotado».
 * Con él el nivel se entiende sin abrirlo (el título «Nivel 300» va aparte, encima).
 */
fun resumenNivel(n: NivelZonas): String {
    if (n.agotado) return "Agotado"
    val cuantas = n.disponibles
    return if (cuantas == 1) "1 sección · ${precio(n.desde)}" else "$cuantas secciones · desde ${precio(n.desde)}"
}

/** «Nivel 300 · 20 secciones · desde $982.80»: lo que lee un lector de pantalla al llegar a la fila. */
fun descripcionNivel(n: NivelZonas): String = "${n.nombre} · ${resumenNivel(n)}"

/** Lo que va en la etiqueta de una zona dentro de la rejilla de un nivel: «301». */
fun etiquetaRejilla(z: ZonaVista): String = z.detalle.ifBlank { z.nivel }

/**
 * Dirección sin repetir la ciudad: muchas direcciones ya la traen al final («…, Monterrey, N. L.») y el
 * dato de la ciudad se volvía a agregar («…, Monterrey, N. L., Monterrey»).
 */
fun direccionSinRepetir(direccion: String?, ciudad: String?): String? {
    val d = direccion?.trim()?.takeIf { it.isNotEmpty() }
    val c = ciudad?.trim()?.takeIf { it.isNotEmpty() }
    if (d == null) return c
    if (c == null) return d
    return if (sinAcentos(d).lowercase().contains(sinAcentos(c).lowercase())) d else "$d, $c"
}

/**
 * Lee el nombre que manda el API («Nivel 300 · 301 · Visibilidad limitada», «Platea Preferente 108»,
 * «Pista General») y lo parte en nivel y zona. La clave interna (`zone`, «vl-n300-301») no se usa.
 */
fun interpretarZona(o: OfferCard): ZonaVista {
    val partes = o.name.split('·').map { it.trim() }.filter { it.isNotEmpty() }
    val limitada = partes.any { sinAcentos(it).lowercase().contains("visibilidad limitada") }
    val nucleo = partes.filterNot { sinAcentos(it).lowercase().contains("visibilidad limitada") }
    val (nivel, detalle) = when {
        nucleo.isEmpty() -> o.name.trim().ifEmpty { "Zona" } to ""
        nucleo.size >= 2 -> nucleo[0] to nucleo.drop(1).joinToString(" · ")
        else -> {
            val m = Regex("^(.*?)\\s+(\\d+[A-Za-z]?)$").find(nucleo[0])
            if (m != null && m.groupValues[1].isNotBlank()) m.groupValues[1] to m.groupValues[2] else nucleo[0] to ""
        }
    }
    return ZonaVista(o, nivel, detalle, limitada)
}

/** El lado de una zona: «Luneta Derecha», «Balcón Superior Central». */
private val LADO_DE_ZONA = Regex("\\s+(central|centro|derech[oa]|izquierd[oa]|norte|sur|oriente|poniente)$", RegexOption.IGNORE_CASE)

/**
 * Junta los lados de una misma zona cuando cuestan lo mismo, como en la web (`juntarLados`): «Luneta Central, Derecha e Izquierda» a un
 * solo precio es un nivel, «Luneta», y el lado se elige adentro. Con otro precio, o si el lado ya trae secciones, se quedan separadas.
 */
private fun juntarLados(zonas: List<ZonaVista>): List<ZonaVista> {
    val porNivel = zonas.groupBy { it.nivel }
    val seJuntan = porNivel.keys.groupBy { it.replace(LADO_DE_ZONA, "") }.filterValues { lados ->
        val suyas = lados.flatMap { porNivel.getValue(it) }
        lados.size > 1 && suyas.size == lados.size && suyas.all { it.detalle.isBlank() } && suyas.map { it.oferta.allInPrice }.distinct().size == 1
    }
    return zonas.map { z ->
        val base = z.nivel.replace(LADO_DE_ZONA, "")
        if (base in seJuntan && base != z.nivel) z.copy(nivel = base, detalle = z.nivel.substring(base.length).trim())
        else z
    }
}

/** Niveles del más barato al más caro; dentro de cada uno, las zonas por precio y luego por número. */
fun agruparZonas(ofertas: List<OfferCard>): List<NivelZonas> =
    juntarLados(ofertas.map { interpretarZona(it) })
        .groupBy { it.nivel }
        .map { (nivel, zonas) ->
            NivelZonas(
                nivel,
                zonas.sortedWith(
                    compareBy<ZonaVista> { it.oferta.allInPrice }
                        .thenBy { it.detalle.filter { c -> c.isDigit() }.toIntOrNull() ?: Int.MAX_VALUE }
                        .thenBy { it.detalle },
                ),
            )
        }
        .sortedWith(compareBy<NivelZonas> { it.agotado }.thenBy { it.desde }.thenBy { it.nombre })

/** «96 disponibles» / «1 disponible»; null si el API no manda cuántos quedan o ya no hay. */
fun textoDisponibles(o: OfferCard): String? {
    if (o.agotada) return null
    val n = o.remainingQuantity ?: return null
    return if (n == 1) "1 disponible" else "${mx.boletera.mobile.data.miles(n)} disponibles"
}

/** «Agotada» o «Últimos 12»; null cuando hay de sobra (no se enseñan cifras grandes). */
fun etiquetaDisponibilidad(o: OfferCard): String? {
    if (o.agotada) return "Agotada"
    val resta = o.remainingQuantity ?: return null
    return if (resta <= 20) "Últimos $resta" else null
}

/** Tope de boletos por compra: 8, lo que pida la zona y lo que quede. */
fun maximoBoletos(o: OfferCard?): Int =
    listOfNotNull(8, o?.maxPerOrder, o?.remainingQuantity).min().coerceAtLeast(1)

/** «Comprar · 2 boletos · $1,965.60»: el único botón principal de la ficha. */
fun textoComprar(cantidad: Int, total: Double): String =
    "Comprar · ${FormatoEquipo.boletos(cantidad)} · ${precio(total)}"

/** Líneas del desglose de la compra: lo que se paga, de qué se compone y el total. */
fun lineasDesglose(o: OfferCard, cantidad: Int): List<Pair<String, String>> {
    val d = o.desglose
    val total = (d?.total ?: o.allInPrice) * cantidad
    if (d == null) return listOf("${FormatoEquipo.boletos(cantidad)} × ${precio(o.allInPrice)}" to precio(total))
    return buildList {
        add("${FormatoEquipo.boletos(cantidad)} × ${precio(d.base)}" to precio(d.base * cantidad))
        if (d.fees > 0) add("Cargo por servicio" to precio(d.fees * cantidad))
        if (d.taxes > 0) add("IVA" to precio(d.taxes * cantidad))
        add("Total" to precio(total))
    }
}

/* ── Boletos: agrupados por evento, como en Wallet ── */

data class BoletoDeEvento(val cartera: Wallet, val boleto: WalletTicket)

data class GrupoBoletos(val evento: WalletEvent, val boletos: List<BoletoDeEvento>, val pasado: Boolean)

/**
 * Un grupo por evento (aunque los boletos vengan de la cuenta y de una orden guardada) y sin repetir
 * ningún boleto. Próximos por fecha ascendente y pasados al final, los más recientes primero.
 */
fun agruparBoletos(carteras: List<Wallet>, ahora: Long): List<GrupoBoletos> {
    val vistos = HashSet<String>()
    val porEvento = LinkedHashMap<String, MutableList<BoletoDeEvento>>()
    val eventos = LinkedHashMap<String, WalletEvent>()
    for (w in carteras) for (t in w.tickets) {
        if (!vistos.add(t.id)) continue
        eventos.putIfAbsent(w.event.id, w.event)
        porEvento.getOrPut(w.event.id) { mutableListOf() } += BoletoDeEvento(w, t)
    }
    val grupos = porEvento.map { (id, lista) ->
        val ev = eventos.getValue(id)
        GrupoBoletos(ev, lista, eventoYaPaso(ev.startsAt, ahora))
    }
    return grupos.filter { !it.pasado }.sortedBy { it.evento.startsAt ?: "9999" } +
        grupos.filter { it.pasado }.sortedByDescending { it.evento.startsAt ?: "" }
}

/** Boletos vigentes cuyo evento es hoy (día del recinto) y todavía no termina: el atajo de Inicio. */
fun boletosDeHoy(carteras: List<Wallet>, ahora: Long): List<BoletoDeEvento> {
    return agruparBoletos(carteras, ahora).filter { g ->
        val zona = g.evento.timezone
        !g.pasado && !g.evento.cancelado &&
            FormatoEquipo.parseInstante(g.evento.startsAt)?.let { ZonaDelEvento.diaIso(it, zona) == ZonaDelEvento.diaIso(ahora, zona) } == true
    }.flatMap { g -> g.boletos.filter { it.boleto.esUtilizable } }
}

/**
 * «Boleto 2» o «Boleto 2 de 3»: lo que la persona entiende. El código largo («BLT-D899…») no le dice
 * nada; sigue visible solo bajo el QR para leerlo en la puerta.
 */
fun etiquetaBoleto(indice: Int, total: Int): String =
    if (total > 1) "Boleto $indice de $total" else "Tu boleto"

/**
 * «#D899» para cada boleto, sacado de su código («BLT-D899F81A…»). Crece de 4 en 4 caracteres hasta que
 * ningún boleto del grupo se parezca a otro.
 */
fun numerosDeBoleto(codigos: List<String>): List<String> {
    fun corto(c: String, n: Int) = "#" + c.substringAfter('-').take(n).uppercase()
    var n = 4
    while (n < 12 && codigos.map { corto(it, n) }.distinct().size < codigos.distinct().size) n += 2
    return codigos.map { corto(it, n) }
}

/* ── Contraste (WCAG): para comprobar que lo que se dibuja se lee ── */

private fun luminanciaRelativa(c: Color): Double {
    fun canal(v: Int): Double {
        val x = v / 255.0
        return if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4)
    }
    val argb = c.toArgb()
    return 0.2126 * canal((argb shr 16) and 0xFF) + 0.7152 * canal((argb shr 8) and 0xFF) + 0.0722 * canal(argb and 0xFF)
}

/** Razón de contraste entre dos colores, de 1 (iguales) a 21 (negro contra blanco). */
fun contrasteRelativo(a: Color, b: Color): Double {
    val la = luminanciaRelativa(a)
    val lb = luminanciaRelativa(b)
    return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
}


/* ── Perfil: las cifras de quien compra ── */

/** Eventos ya pasados a los que la persona sí entró: alguno de sus boletos se escaneó en la puerta. */
fun eventosAsistidos(carteras: List<Wallet>, ahora: Long): Int =
    agruparBoletos(carteras, ahora).count { g -> g.pasado && g.boletos.any { it.boleto.status.equals("USED", ignoreCase = true) } }

/** Anuncios propios que siguen publicados (todavía no se venden ni se quitan). */
fun ventasActivas(ventas: List<VentaReventa>): Int =
    ventas.count { it.estado.trim().uppercase() in setOf("ACTIVE", "LISTED", "OPEN", "") }

private fun plural(n: Int, uno: String, varios: String) = if (n == 1) uno else varios

/**
 * Hasta tres cifras para el encabezado del Perfil, y solo las que tienen datos: un «0» no le dice nada a
 * una persona nueva. Sin ninguna, el Perfil no pinta la tarjeta de cifras.
 */
fun cifrasComprador(carteras: List<Wallet>, ahora: Long, ventasActivas: Int): List<CifraPerfil> {
    val proximos = boletosProximos(carteras, ahora)
    val asistidos = eventosAsistidos(carteras, ahora)
    return buildList {
        if (proximos > 0) add(CifraPerfil("$proximos", plural(proximos, "Boleto próximo", "Boletos próximos")))
        if (asistidos > 0) add(CifraPerfil("$asistidos", plural(asistidos, "Evento asistido", "Eventos asistidos")))
        if (ventasActivas > 0) add(CifraPerfil("$ventasActivas", plural(ventasActivas, "Venta activa", "Ventas activas")))
    }
}

/* ── Boletos v2: héroe del próximo evento, filas y pasados (SISTEMA-V2 «Boletos») ── */

private fun diaDeEpoca(iso: String): Long {
    val (a, m, d) = iso.split('-').map { it.toInt() }
    val c = java.util.GregorianCalendar(TimeZone.getTimeZone("UTC"))
    c.clear()
    c.set(a, m - 1, d)
    return c.timeInMillis / DIA_MS
}

/** Días de calendario del recinto (México si no se sabe) que faltan para el evento: 0 = hoy, 1 = mañana, negativo = ya fue. Null sin fecha. */
fun diasParaEvento(iso: String?, ahora: Long, zona: String? = null): Int? {
    val ms = FormatoEquipo.parseInstante(iso) ?: return null
    return (diaDeEpoca(ZonaDelEvento.diaIso(ms, zona)) - diaDeEpoca(ZonaDelEvento.diaIso(ahora, zona))).toInt()
}

/** El chip del héroe: «HOY · 8:00 P. M.», «MAÑANA · 8:00 P. M.» o «EN 12 DÍAS». Null si el evento no trae fecha. */
fun etiquetaProximidad(iso: String?, ahora: Long, zona: String? = null): String? {
    val d = diasParaEvento(iso, ahora, zona) ?: return null
    val hora = horaDe(iso, zona).uppercase()
    return when {
        d <= 0 -> "HOY · $hora"
        d == 1 -> "MAÑANA · $hora"
        else -> "EN $d DÍAS"
    }
}

/** «2 boletos» o «1 boleto». */
fun textoCantidadBoletos(n: Int): String = if (n == 1) "1 boleto" else "$n boletos"

/** «2 boletos · Pista General»: la zona si todos son de la misma; «N zonas» si no hay una sola; sin zona, solo la cantidad. */
fun resumenDeGrupo(grupo: GrupoBoletos): String {
    val zonas = grupo.boletos.mapNotNull { it.boleto.section?.trim()?.takeIf { s -> s.isNotEmpty() } }.distinct()
    val cuantos = textoCantidadBoletos(grupo.boletos.size)
    return when {
        zonas.isEmpty() -> cuantos
        zonas.size == 1 -> "$cuantos · ${zonas.first()}"
        else -> "$cuantos · ${zonas.size} zonas"
    }
}

/** Lo que dice la fila de un evento pasado: «Asististe» si algún boleto se usó, «No usado» si no. */
fun estadoDePasado(grupo: GrupoBoletos): String =
    if (grupo.boletos.any { it.boleto.status.equals("USED", ignoreCase = true) }) "Asististe" else "No usado"

/** ¿Algún boleto vigente (que aún sirve para entrar)? Sin esto el héroe no ofrece «Mostrar QR». */
fun hayBoletoUtilizable(grupo: GrupoBoletos): Boolean = grupo.boletos.any { it.boleto.esUtilizable }

/** Primer boleto que se puede mostrar en la puerta (o el primero si ninguno): lo que abre «Mostrar QR». */
fun boletoParaMostrar(grupo: GrupoBoletos): BoletoDeEvento = grupo.boletos.firstOrNull { it.boleto.esUtilizable } ?: grupo.boletos.first()

/* ── Perfil del comprador ── */

private val MESES_CORTOS = listOf("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")

/** «dic 2026» (mes en México) a partir de la fecha de alta; null si el API aún no la dio. */
fun miembroDesde(creadaIso: String?): String? {
    val ms = FormatoEquipo.parseInstante(creadaIso) ?: return null
    val (anio, mes) = FormatoEquipo.fechaIsoDelDiaMx(ms).split("-").map { it.toInt() }
    return "${MESES_CORTOS[mes - 1]} $anio"
}

/** Cómo entra esta cuenta, dicho para una persona: lo que muestra la fila «Cómo entras». */
fun descripcionDeAcceso(metodo: String?): String = when (metodo) {
    "code" -> "Código por correo"
    "google" -> "Google"
    "password" -> "Contraseña"
    else -> "Correo"
}

/**
 * Número (0 a 5) que escoge el color del avatar a partir del nombre: la misma persona siempre tiene el mismo color y
 * dos personas distintas rara vez comparten. Sin nombre, 0.
 */
fun semillaDeAvatar(nombre: String?, correo: String?): Int {
    val base = (nombre?.takeIf { it.isNotBlank() } ?: correo ?: "").trim().lowercase()
    if (base.isEmpty()) return 0
    var h = 7
    for (c in base) h = (h * 31 + c.code) and Int.MAX_VALUE
    return h % 6
}


/* ── Avisos del evento: cancelado y reprogramado (API 6ca7af58, `event.notice`) ── */

/** Lo que se le dice a la persona cuando su evento cambió: una frase corta de título y el detalle. null = nada que avisar. */
data class AvisoDeEvento(val titulo: String, val detalle: String, val cancelado: Boolean)

fun avisoDeEvento(e: WalletEvent): AvisoDeEvento? = when {
    e.cancelado -> AvisoDeEvento(
        titulo = "Evento cancelado",
        detalle = listOfNotNull(
            e.cancellationReason?.trim()?.takeIf { it.isNotEmpty() }?.let { conPunto(it) },
            "Tu boleto ya no sirve para entrar. Revisa tu correo para ver tu reembolso.",
        ).joinToString(" "),
        cancelado = true,
    )
    e.reprogramado -> AvisoDeEvento(
        titulo = "Nueva fecha",
        detalle = listOfNotNull(
            diaYHora(e.startsAt, e.timezone).takeIf { it.isNotEmpty() }?.let { conPunto("Ahora: $it") },
            diaYHora(e.rescheduledFrom, e.timezone).takeIf { it.isNotEmpty() }?.let { conPunto("Antes: $it") },
            "Tu boleto sigue valiendo.",
        ).joinToString(" "),
        cancelado = false,
    )
    else -> null
}
