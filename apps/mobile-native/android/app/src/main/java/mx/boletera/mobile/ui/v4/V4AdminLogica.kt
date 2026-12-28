package mx.boletera.mobile.ui.v4

import java.util.Locale
import mx.boletera.mobile.data.PREFIJO_COBRO_DUPLICADO
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ListaDePublicacion
import mx.boletera.mobile.data.PuntoDePublicacion
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.SeccionDeOrdenes
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.data.arregloDelPunto
import java.text.Normalizer
import mx.boletera.mobile.data.separarPorFecha
import mx.boletera.mobile.ui.admin.EtiquetaEvento
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.TonoEtiqueta

/*
 * Lógica pura del admin v4 (sin Compose, para probarla en la JVM): textos de las cabeceras, tonos, cifras compactas y proporciones.
 * Los datos y las reglas de negocio son los de siempre (API y `data/`); aquí solo se decide cómo se dicen.
 */

/** «Mariana» de «Mariana López»; null si no hay nombre. */
internal fun v4PrimerNombre(nombre: String?): String? =
    nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }

/** «Hola, Mariana»; sin nombre, «Hoy». */
internal fun v4TituloDeHoy(nombre: String?): String = v4PrimerNombre(nombre)?.let { "Hola, $it" } ?: "Hoy"

/** «Black Ticket · sábado 20 de febrero»: la organización y la fecha; sin organización, solo la fecha. */
internal fun v4SubtituloDeHoy(organizacion: String?, fecha: String): String =
    listOfNotNull(organizacion?.trim()?.takeIf { it.isNotBlank() }, fecha.trim().takeIf { it.isNotBlank() }).joinToString(" · ")

/**
 * El color de la píldora de un evento: Atrasado en rojo, Al corriente en azul, Adelantado o Agotado en verde, Vigilar en ámbar,
 * Borrador o Terminado en neutro (la maqueta 30).
 */
internal fun v4TonoDeEtiqueta(e: EtiquetaEvento): V4Tono = when (e.tono) {
    TonoEtiqueta.EXITO -> if (e.texto == Riesgo.AL_CORRIENTE.etiqueta) V4Tono.Info else V4Tono.Ok
    TonoEtiqueta.AVISO -> V4Tono.Atencion
    TonoEtiqueta.PELIGRO -> V4Tono.Error
    TonoEtiqueta.SUAVE -> V4Tono.Neutro
}

/** Un matiz estable (0 a 359) sacado de un texto: el color del avatar de una orden sin foto, siempre el mismo para el mismo evento. */
internal fun v4MatizDe(clave: String): Float = ((clave.hashCode().toLong() and Int.MAX_VALUE.toLong()) % 360L).toFloat()

/**
 * Dinero corto para el eje de una gráfica: «$850», «$12.5 k», «$242 k», «$1.3 M». Sin decimales cuando ya son tres cifras.
 */
internal fun v4DineroCompacto(valor: Double): String {
    val v = if (valor.isNaN()) 0.0 else valor
    val a = kotlin.math.abs(v)
    val signo = if (v < 0) "−" else ""
    return when {
        a >= 1_000_000.0 -> signo + "$" + numeroCompacto(a / 1_000_000.0) + " M"
        a >= 1_000.0 -> signo + "$" + numeroCompacto(a / 1_000.0) + " k"
        else -> signo + "$" + Math.round(a).toString()
    }
}

private fun numeroCompacto(n: Double): String =
    if (n >= 100.0) Math.round(n).toString() else String.format(Locale.US, "%.1f", n).removeSuffix(".0")

/** «7.1 %» con menos de 10, «64 %» con 10 o más; null si no hay base (no se divide entre cero). */
internal fun v4PorcentajeDe(parte: Int, base: Int): String? {
    if (base <= 0) return null
    val pct = parte * 100.0 / base
    return if (pct < 10.0) String.format(Locale.US, "%.1f", pct) + " %" else Math.round(pct).toString() + " %"
}

/** Cuánto mide una barra de embudo frente a la primera (0 a 1), con un mínimo para que una barra con datos no desaparezca. */
internal fun v4AnchoDeEmbudo(valor: Int, primero: Int, minimo: Float = 0.06f): Float {
    if (primero <= 0 || valor <= 0) return 0f
    return (valor.toFloat() / primero).coerceIn(minimo, 1f)
}

/** Lo que dice la orden de cuándo fue: «hoy 9:36 p. m.», «ayer 9:36 p. m.» o la fecha corta del resto. */
internal fun v4CuandoDeOrden(creada: String?, ahora: Long): String {
    val ms = FormatoEquipo.parseInstante(creada) ?: return ""
    val dias = (FormatoEquipo.diaDelCalendarioMx(ahora) - FormatoEquipo.diaDelCalendarioMx(ms)).toInt()
    return when (dias) {
        0 -> "hoy " + FormatoEquipo.horaMx24(ms)
        1 -> "ayer " + FormatoEquipo.horaMx24(ms)
        else -> FormatoEquipo.fechaEvento24(creada)
    }
}

/** Lo que lee el lector de pantalla de un anillo de avance: «72 % vendido, esperado por la fecha 68 %». */
internal fun v4DescripcionDeAnillo(pct: Int, rotulo: String, esperadoPct: Int?): String =
    "$pct % $rotulo" + (esperadoPct?.let { ", esperado por la fecha $it %" } ?: "")

/** Las secciones de Órdenes que se enseñan en el segmentado de arriba (las del rol), con sus palabras. */
internal fun v4EtiquetasDeSecciones(secciones: List<SeccionDeOrdenes>): List<String> = secciones.map { it.etiqueta }

/** Cuántas columnas caben en un teléfono según el ancho: las cifras de abajo de Hoy van en tres hasta 340 dp y apiladas más angostas. */
internal fun v4ColumnasDeCifras(anchoDp: Int, letraGrande: Boolean): Int = if (letraGrande || anchoDp < 340) 1 else 3

/** «▲ 12 %» → (SUBE, «12 %»); «▼ 8 %» → (BAJA, «8 %»); lo demás («Antes: $60», «Sin ventas antes») → (IGUAL, tal cual). El glifo va como ícono aparte. */
internal fun v4SeparaCambio(texto: String): Pair<SentidoDelta, String> = when {
    texto.startsWith("▲") -> SentidoDelta.SUBE to texto.removePrefix("▲").trim()
    texto.startsWith("▼") -> SentidoDelta.BAJA to texto.removePrefix("▼").trim()
    else -> SentidoDelta.IGUAL to texto
}

/**
 * Una fila de «Por atender» dice «3 reembolsos por aprobar»: la cuenta pasa a una insignia a la derecha y el título queda «Reembolsos
 * por aprobar». Si el título no empieza con la cuenta (una alerta de inventario) se deja igual y sin insignia.
 */
internal fun v4TituloSinCuenta(titulo: String, cantidad: Int): Pair<String, Int?> {
    val prefijo = "$cantidad "
    if (cantidad > 0 && titulo.startsWith(prefijo) && titulo.length > prefijo.length) {
        return titulo.removePrefix(prefijo).replaceFirstChar { it.uppercase() } to cantidad
    }
    return titulo to null
}

/**
 * El ícono 3D de módulo (`v5_mod_<clave>`) de una fila de gestión, de perfil o de organización, por su título. `null` = esa fila no
 * tiene ícono propio en el paquete y se queda con su tile de color con glifo. Lo peligroso (Cancelar evento…) no pasa por aquí.
 */
internal fun v4ClaveDeModuloDeFila(titulo: String): String? {
    val t = titulo.trim().lowercase(java.util.Locale.ROOT)
    return when {
        t == "admin" -> "reportes"
        t == "promotor" || t == "promotores" -> "promotor"
        t == "taquilla" -> "taquilla"
        t == "puerta" -> "puerta"
        t == "comprador" -> "boletos"
        t == "equipo" -> "equipo"
        "recintos" in t -> "recintos"
        t == "calendario" -> "calendario"
        t == "compradores" -> "compradores"
        t == "marca" -> "arte"
        t == "abonos" -> "abonos"
        t == "cambiar de perfil" -> "mas"
        "cupon" in t -> "cupones"
        "reembolsos" in t -> "reembolsos"
        "liquidaciones" in t || "estado de cuenta" in t -> "liquidaciones"
        "meta de ventas" in t -> "reportes"
        "operación de venta" in t -> "vender"
        t == "acceso en vivo" -> "puerta"
        "cortesías" in t -> "cortesia"
        t == "reventa" -> "reventa"
        t == "lista de espera" -> "a_atorados"
        "avísame" in t -> "recordatorios"
        t == "exportar" -> "entregar"
        "editar evento" in t -> "eventos"
        "revisar y publicar" in t -> "ordenes"
        "duplicar" in t -> "calendario"
        t == "fechas" -> "agregar_calendario"
        // Las del Perfil del equipo, los mismos dibujos que iPhone.
        t == "sala" || t == "escribir a soporte" -> "soporte"
        t == "escribir por whatsapp" -> "ayuda"
        t == "accesos" || t == "baja de esta cuenta" -> "equipo"
        t == "facturación" || t == "términos de uso" -> "ordenes"
        t == "aviso de privacidad" -> "seguridad"
        t == "apariencia" -> "apariencia"
        t == "notificaciones" -> "recordatorios"
        else -> null
    }
}

/** El ícono 3D de cada fila de «Editar evento», los mismos que iPhone y que «Gestionar»; null = el tile de color (Cancelar). */
internal fun v4ModuloDeEdicion(titulo: String): String? = when (titulo) {
    "Datos" -> "eventos"
    "Fechas" -> "agregar_calendario"
    "Horarios" -> "a_atorados"
    "Políticas" -> "seguridad"
    "Arte del evento" -> "arte"
    "Mapa del recinto" -> "recintos"
    "Zonas y precios" -> "cupones"
    "Fases de venta" -> "boletos"
    "Tipos de comprador" -> "compradores"
    "Canales de venta" -> "taquilla"
    "Artistas" -> "musica"
    "Duplicar evento" -> "calendario"
    else -> null
}

/** El matiz (0 a 360) de las iniciales de cada rol del equipo: el mismo rol, el mismo color en toda la lista. */
internal fun v4MatizDeRol(rol: String): Float = when (rol.uppercase(java.util.Locale.ROOT)) {
    "SUPER_ADMIN", "ADMIN" -> 12f
    "PROMOTER" -> 220f
    "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN" -> 295f
    "SCANNER" -> 265f
    "CUSTOMER" -> 150f
    "VENUE_MANAGER" -> 40f
    "FINANCE" -> 185f
    "SUPPORT" -> 330f
    else -> v4MatizDe(rol)
}

/** El módulo que da color al círculo de cada persona del equipo: el de su trabajo. */
internal fun v4ModuloDeRol(rol: String): String = when (rol.uppercase(java.util.Locale.ROOT)) {
    "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN" -> "taquilla"
    "SCANNER" -> "puerta"
    "PROMOTER" -> "promotor"
    "VENUE_MANAGER" -> "recintos"
    "FINANCE" -> "reportes"
    "SUPPORT" -> "transferencias"
    "CUSTOMER" -> "compradores"
    else -> "equipo"
}

/** El módulo (ícono) de cada fila de «Por atender», por su clave. */
internal fun v4ModuloDeAtencion(clave: String): String = when (clave) {
    "sin-emitir" -> "a_sinboletos"
    "disputas" -> "a_contracargos"
    "reembolsos" -> "a_reembolsos"
    "trabados" -> "a_atorados"
    else -> if (clave.startsWith(PREFIJO_COBRO_DUPLICADO)) "a_reembolsos" else "eventos"
}

/**
 * El glifo y el color de la fila de «Por atender»: cada tipo de pendiente tiene su propio color (dinero en el aire en coral,
 * reembolsos en ámbar…); una alerta de inventario toma el coral si es crítica y el ámbar si no. Nunca un cuadro gris.
 */
internal fun v4TileDeAtencion(clave: String, critica: Boolean): Pair<Int, androidx.compose.ui.graphics.Color> = when (clave) {
    "sin-emitir" -> V4Gl.TicketFill to V4Modulos.Coral
    "disputas" -> V4AdminGl.OctagonoRelleno to V4Modulos.Magenta
    "reembolsos" -> V4AdminGl.ReembolsoNegrita to V4Modulos.Ambar
    "trabados" -> V4AdminGl.EsperaRelleno to V4Modulos.Violeta
    "atrasados" -> V4AdminGl.TendenciaBaja to V4Modulos.Azul
    else -> if (clave.startsWith(PREFIJO_COBRO_DUPLICADO)) {
        V4AdminGl.ReembolsoNegrita to V4Modulos.Coral
    } else {
        V4Gl.TicketFill to if (critica) V4Modulos.Coral else V4Modulos.Ambar
    }
}

/** El canal de la orden que corresponde a cada grupo de Hoy; «otros» junta varios y no abre una lista sola. */
internal fun v4CanalDeOrden(clave: String): String? = when (clave) {
    "web" -> "WEB"
    "app" -> "MOBILE"
    "taquilla" -> "TAQUILLA"
    else -> null
}

// ───────────────────────── Lista de eventos ─────────────────────────

/** Los cuatro filtros de la lista de Eventos. */
internal enum class V4VistaDeEventos(val etiqueta: String) {
    TODOS("Todos"),
    PROXIMOS("Próximos"),
    ATRASADOS("Atrasados"),
    PASADOS("Pasados"),
}

/** Lo que enseña la lista de Eventos ya separado: los que vienen (a la venta), los borradores (aparte) y los pasados. */
internal data class V4ListaDeEventos(
    val proximos: List<EventoVista>,
    val borradores: List<EventoVista>,
    val pasados: List<EventoVista>,
) {
    val vacia: Boolean get() = proximos.isEmpty() && borradores.isEmpty() && pasados.isEmpty()
}

private fun sinAcentos(s: String): String =
    Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

/**
 * Busca por título o sede (sin acentos ni mayúsculas) y separa por fecha: un borrador no está a la venta y va aparte; «Atrasados»
 * solo deja los que van en riesgo; «Pasados» solo los que ya fueron. Es la misma regla que tenía la lista anterior.
 */
/** Cuántos pasados se ven en «Todos» antes de «Ver los N»: lo que importa ahí es lo que viene. */
internal const val V4_PASADOS_EN_TODOS = 6

/** Los pasados que se pintan: en «Todos» solo los más recientes; al buscar o en su propio filtro, completos. */
internal fun <T> v4PasadosALaVista(pasados: List<T>, vista: V4VistaDeEventos, texto: String): List<T> =
    if (vista == V4VistaDeEventos.TODOS && texto.isBlank()) pasados.take(V4_PASADOS_EN_TODOS) else pasados

internal fun v4FiltrarEventos(todos: List<EventoVista>, texto: String, vista: V4VistaDeEventos, ahora: Long): V4ListaDeEventos {
    val q = sinAcentos(texto.trim())
    val buscados = if (q.isEmpty()) todos else todos.filter { sinAcentos(it.titulo).contains(q) || sinAcentos(it.lugar).contains(q) }
    val (proximosYBorradores, pasados) = separarPorFecha(buscados, ahora, { it.empieza }, { it.terminado })
    val borradores = proximosYBorradores.filter { it.estado == "DRAFT" }
    val proximos = proximosYBorradores.filter { it.estado != "DRAFT" }
    return V4ListaDeEventos(
        proximos = when (vista) {
            V4VistaDeEventos.TODOS, V4VistaDeEventos.PROXIMOS -> proximos
            V4VistaDeEventos.ATRASADOS -> proximos.filter { it.riesgo == Riesgo.EN_RIESGO }
            V4VistaDeEventos.PASADOS -> emptyList()
        },
        borradores = if (vista == V4VistaDeEventos.TODOS || vista == V4VistaDeEventos.PROXIMOS) borradores else emptyList(),
        pasados = if (vista == V4VistaDeEventos.TODOS || vista == V4VistaDeEventos.PASADOS) pasados else emptyList(),
    )
}

// ───────────────────────── Órdenes ─────────────────────────

/** El color de la píldora de una orden: Completada en verde, Pendiente de pago o reembolso parcial en ámbar, cobrado sin boleto o fallida en rojo. */
internal fun v4TonoDeOrden(estado: String, devuelta: Boolean = false): V4Tono = if (devuelta) V4Tono.Neutro else when (estado) {
    "COMPLETED" -> V4Tono.Ok
    "PENDING", "PARTIALLY_REFUNDED" -> V4Tono.Atencion
    "PENDING_REFUND", "FAILED", "CANCELLED" -> V4Tono.Error
    else -> V4Tono.Neutro
}

/** Las partes de la línea de abajo de una orden («Web · hoy 9:36 p. m. · 2 boletos»): las que no hay no dejan puntos sueltos. */
internal fun v4LineaDeOrden(canal: String, cuando: String, boletos: String?): List<String> =
    listOf(canal, cuando, boletos.orEmpty()).map { it.trim() }.filter { it.isNotEmpty() }

// ───────────────────────── Reportes ─────────────────────────

/** «46 %» de una parte del reparto; «<1 %» cuando hubo ventas pero no llegan a 1 %, para no decir «0 %» de algo que existe. */
internal fun v4TextoDePorcentaje(porcentaje: Double, valor: Double): String {
    val pct = Math.round(porcentaje).toInt()
    return if (valor > 0.0 && pct == 0) "<1 %" else FormatoEquipo.pctTexto(pct)
}

/** Cuánto va de una meta (0 a 1); null si el evento no tiene meta (o es cero): no se pinta un anillo sin sentido. */
internal fun v4ProgresoDeMeta(valor: Double, meta: Double?): Float? {
    if (meta == null || meta <= 0.0) return null
    return (valor / meta).coerceIn(0.0, 1.0).toFloat()
}

// ───────────────────────── Editar y publicar un evento ─────────────────────────

/** «Faltan 2 cosas para publicar» en un borrador; «Faltan 3 cosas por corregir» en un evento ya publicado (el mismo texto que iPhone). */
internal fun v4CosasPorCorregir(faltan: Int, publicado: Boolean): String {
    val n = maxOf(0, faltan)
    val cosas = if (n == 1) "1 cosa" else "$n cosas"
    val verbo = if (n == 1) "Falta" else "Faltan"
    return "$verbo $cosas ${if (publicado) "por corregir" else "para publicar"}"
}

/** El título de la tarjeta de publicación: lo que falta; si no falta nada, el resumen de siempre («Todo listo para publicar»). */
internal fun v4TitularDeRevision(lista: ListaDePublicacion, borrador: Boolean): String =
    if (!lista.listo) v4CosasPorCorregir(maxOf(lista.bloqueos, 1), publicado = !borrador) else lista.resumen

/** «7/9» en el anillo de la tarjeta de publicación. */
internal fun v4TextoDelAnillo(lista: ListaDePublicacion): String = "${maxOf(lista.cumplidos, 0)}/${maxOf(lista.total, 0)}"

/** Cuánto de la lista está en orden, de 0 a 1 (el arco del anillo y la barra de la hoja). */
internal fun v4ParteCumplida(lista: ListaDePublicacion): Float =
    if (lista.total <= 0) 0f else (lista.cumplidos.toFloat() / lista.total).coerceIn(0f, 1f)

/** «7 de 9 puntos en orden». */
internal fun v4TextoDelAvance(lista: ListaDePublicacion): String = "${lista.cumplidos} de ${lista.total} puntos en orden"

/** Los números que trae un texto, en orden: «Canales: 80 % (debe ser 100 %)» → «80», «100». */
internal fun v4NumerosDeTexto(texto: String): List<String> {
    val salida = mutableListOf<String>()
    val actual = StringBuilder()
    fun cerrar() {
        val limpio = actual.toString().trim('.', ',')
        if (limpio.isNotEmpty()) salida.add(limpio)
        actual.clear()
    }
    for (ch in texto) {
        val esDigito = ch in '0'..'9'
        if (esDigito || ((ch == '.' || ch == ',') && actual.isNotEmpty())) actual.append(ch) else cerrar()
    }
    cerrar()
    return salida
}

/**
 * La línea roja de una fila de «Editar evento» («Falta la ventana de venta», «Suman 80 %, deben sumar 100 %»): sale del punto de la
 * lista de comprobación que bloquea; null si el punto no bloquea. Es el mensaje del servidor sin el paréntesis ni lo que sigue.
 */
internal fun v4AvisoDeUnPunto(p: PuntoDePublicacion): String? {
    if (!p.bloquea) return null
    val mensaje = p.mensaje.trim()
    if (p.id == "channels") {
        val corte = mensaje.indexOf("debe ser")
        if (corte >= 0) {
            val actual = v4NumerosDeTexto(mensaje.substring(0, corte)).lastOrNull()
            val esperado = v4NumerosDeTexto(mensaje.substring(corte + "debe ser".length)).firstOrNull()
            if (actual != null && esperado != null) return "Suman $actual %, deben sumar $esperado %"
        }
    }
    var corto = mensaje
    val parentesis = corto.indexOf(" (")
    if (parentesis >= 0) corto = corto.substring(0, parentesis)
    val punto = corto.indexOf(". ")
    if (punto >= 0) corto = corto.substring(0, punto)
    corto = corto.trim('.', ' ', '\n', '\t', '\r')
    return corto.ifEmpty { p.titulo }
}

/** El aviso de la fila que arregla `arreglo`: el del primer punto que bloquea y lleva a esa hoja; null si no hay lista o nada bloquea. */
internal fun v4AvisoParaArreglo(arreglo: ArregloDePublicacion, lista: ListaDePublicacion?): String? =
    lista?.ordenados?.firstOrNull { it.bloquea && arregloDelPunto(it) == arreglo }?.let { v4AvisoDeUnPunto(it) }

/** «sáb 14 mar · 20:30» (24 h); con año si no es el de este año. Vacío si el texto no es «AAAA-MM-DDTHH:mm». */
internal fun v4FechaDelEncabezado(local: String, anioActual: Int): String {
    val m = FechaLocal.partes(local) ?: return ""
    val dia = FechaLocal.etiquetaDelDia(local) + if (m.anio != anioActual) " ${m.anio}" else ""
    return "$dia · " + String.format(Locale.US, "%02d:%02d", m.hora, m.minuto)
}

/** Lo que dice la hoja de publicar de un evento que ya salió: «N lugares en M secciones ya se pueden vender.». */
internal fun v4TextoDePublicado(butacas: Int, secciones: Int): String {
    if (butacas <= 0) return "Ya se puede comprar."
    val lugares = if (butacas == 1) "1 lugar" else "${FormatoEquipo.entero(butacas)} lugares"
    val verbo = if (butacas == 1) "se puede" else "se pueden"
    if (secciones <= 0) return "$lugares ya $verbo vender."
    val partes = if (secciones == 1) "1 sección" else "${FormatoEquipo.entero(secciones)} secciones"
    return "$lugares en $partes ya $verbo vender."
}

/** Lo que se dice junto a «Publicar evento» mientras no se puede; null = se puede. Sin lista todavía, que se espere. */
internal fun v4FaltaParaPublicar(lista: ListaDePublicacion?): String? {
    if (lista == null) return "Estoy revisando el evento. Espera un momento."
    if (lista.listo) return null
    val faltan = maxOf(lista.bloqueos, 1)
    return if (faltan == 1) "Antes de publicar falta resolver 1 cosa de la lista." else "Antes de publicar faltan $faltan cosas de la lista."
}

/** El texto del botón que arregla un punto de la lista de publicación. */
internal fun v4TextoDelArreglo(a: ArregloDePublicacion, p: PuntoDePublicacion): String = when (a) {
    ArregloDePublicacion.HORARIOS -> "Completar los horarios"
    ArregloDePublicacion.CANALES -> "Repartir los canales"
    ArregloDePublicacion.POSTER -> "Agregar el arte"
    ArregloDePublicacion.ZONAS -> "Revisar las zonas"
    ArregloDePublicacion.DATOS -> "Revisar los datos"
    ArregloDePublicacion.IGUALAR_AFORO -> p.accion?.etiqueta?.takeIf { it.isNotBlank() } ?: "Igualar el cupo al mapa"
    ArregloDePublicacion.MAPA -> "Ver el mapa del recinto"
    ArregloDePublicacion.NINGUNO -> ""
}

/**
 * Une con espacios duros lo que va dentro de cada tramo separado por « · » («en 20 días», «Ciudad de México»), para que un texto que
 * no cabe en un renglón se parta solo después de los puntos medios: ni «días» solo abajo, ni un renglón que empiece con «·».
 */
internal fun v4SinPartirTramos(texto: String): String = texto.split(" · ").joinToString("\u00A0· ") { it.replace(' ', '\u00A0') }

/** El punto medio se queda al final del renglón: ninguno empieza con «· ». Lo demás se parte como siempre. */
internal fun String.sinPuntoAlInicio(): String = replace(" · ", "\u00A0· ")
