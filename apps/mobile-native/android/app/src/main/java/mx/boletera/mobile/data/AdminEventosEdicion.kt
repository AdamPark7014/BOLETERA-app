package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale

/*
 * M-EVENTOS (Android) · editar, publicar, duplicar y cancelar un evento.
 *  - GET   events/manage/:id/hub                   el evento con sus zonas (offers) y su inventario
 *  - PATCH events/manage/:id                       solo lo que cambió: datos, horarios o políticas
 *  - PUT   events/manage/:id/offers/:offerId       nombre, precio y si está a la venta, por zona
 *  - GET/POST/PUT/DELETE events/manage/:id/sale-phases[/:phaseId]   fases de venta
 *  - GET   events/manage/:id/publish-validation    la lista de comprobación (bloqueos y avisos)
 *  - POST  events/manage/:id/sync-capacity         iguala el cupo al mapa
 *  - PUT   events/manage/:id/channels              reparto de la venta entre web, taquilla y API (suma 100)
 *  - POST  events/:id/publish                      publica (mapa, zonas y boletos); responde 400 con `blockers` si falta algo
 *  - POST  events/manage/:id/duplicate             {startDate, title?} → un borrador nuevo con fecha nueva
 *  - POST  payments/events/:id/cancel              {reason, attributable, justification?, dryRun} → proyecta o cancela y reembolsa
 *  - GET   artists · GET/PUT events/manage/:id/artists · GET/POST/PATCH/DELETE events/manage/:id/buyer-types[/:typeId]
 * Las horas del evento viajan en UTC; en pantalla se piensan en la hora del recinto (ver [FechaLocal]).
 */

private fun JSONObject.txt(k: String): String = if (isNull(k)) "" else optString(k, "").trim()
private fun JSONObject.numOrNull(k: String): Double? = if (isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
private fun JSONObject.entOrNull(k: String): Int? = numOrNull(k)?.toInt()
private fun JSONObject.siNo(k: String, siFalta: Boolean): Boolean = if (isNull(k)) siFalta else optBoolean(k, siFalta)
private fun JSONArray?.lista(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONArray?.textos(): List<String> = if (this == null) emptyList() else (0 until length()).mapNotNull { i -> optString(i, "").trim().takeIf { it.isNotEmpty() } }
private fun arregloDeRespuesta(raw: String): JSONArray {
    val limpio = raw.trim()
    if (limpio.startsWith("[")) return JSONArray(limpio)
    val o = JSONObject(limpio)
    return o.optJSONArray("data") ?: o.optJSONArray("items") ?: JSONArray()
}

/** Un valor opcional de JSON: el texto si lo hay y `null` de JSON si no (así el servidor borra el dato). */
private fun valorONulo(texto: String?): Any = texto?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL

// ───────────────────────── El evento para editarlo ─────────────────────────

data class ZonaEditable(
    val id: String,
    val nombre: String,
    /** La clave de la zona (`luneta-vip-der`); sirve de apoyo cuando el nombre se repite. */
    val clave: String,
    val precio: Double,
    val cupo: Int,
    val restantes: Int,
    val vendidos: Int,
    val aLaVenta: Boolean,
)

data class PoliticasDeEvento(
    /** Tope del precio de reventa como múltiplo del original (1.2 = 120 %); null = sin tope propio. */
    val reventaMaxima: Double? = null,
    val limiteDeReventa: String = "",
    val limiteDeReembolso: String = "",
    val limiteDeTransferencia: String = "",
    val edadMinima: Int? = null,
    val boletoDesdeEdad: Int? = null,
    /** Condiciones de reembolso tal como las lee el comprador; vacío = la frase general. */
    val condicionesDeReembolso: String = "",
)

data class EventoEditable(
    val id: String,
    val titulo: String,
    val descripcion: String,
    val imagen: String?,
    val portada: String?,
    val categoria: String,
    val clasificacion: String,
    val recintoId: String,
    val recintoNombre: String,
    val zonaHoraria: String,
    /** DRAFT, SCHEDULED, LIVE, COMPLETED, CANCELLED o RESCHEDULED. */
    val estado: String,
    val inicioIso: String,
    val finIso: String,
    val puertasIso: String,
    val abreVentaIso: String,
    val cierraVentaIso: String,
    val aforo: Int,
    val permiteReventa: Boolean,
    val permiteTransferir: Boolean,
    val reembolsable: Boolean,
    val politicas: PoliticasDeEvento,
    val explicacionDelAforo: String,
    val zonas: List<ZonaEditable>,
    /** Boletos publicados, vendidos y apartados (del inventario del evento). */
    val boletos: Int,
    val vendidos: Int,
    val apartados: Int,
    val canales: CanalesDeVenta?,
    val ordenes: Int,
    /** La zona del recinto (`venue.timezone`), para avisar si la hora del evento está en otra zona. Vacía si el API no la trae. */
    val zonaDelRecinto: String = "",
    /** Las demás fechas del mismo evento cuelgan de esta serie; null = evento de una sola fecha. */
    val serieId: String? = null,
) {
    /** Un evento cancelado o terminado ya no se edita. */
    val sePuedeEditar: Boolean get() = estado != "CANCELLED" && estado != "COMPLETED"

    /** Con compras no se mueve el día ni el recinto por edición directa: eso es reprogramar. */
    val tieneCompras: Boolean get() = ordenes > 0 || vendidos > 0

    val esBorrador: Boolean get() = estado == "DRAFT"

    val inicioLocal: String get() = FechaLocal.deIsoUtc(inicioIso, zonaHoraria).orEmpty()
    val finLocal: String get() = FechaLocal.deIsoUtc(finIso, zonaHoraria).orEmpty()
    val puertasLocal: String get() = FechaLocal.deIsoUtc(puertasIso, zonaHoraria).orEmpty()
    val abreVentaLocal: String get() = FechaLocal.deIsoUtc(abreVentaIso, zonaHoraria).orEmpty()
    val cierraVentaLocal: String get() = FechaLocal.deIsoUtc(cierraVentaIso, zonaHoraria).orEmpty()

    /** «Hora de Cancún» junto a las horas del evento; null si su zona marca lo mismo que Ciudad de México. */
    val notaDeZona: String? get() = AdminFechaZona.notaDeIso(zonaHoraria, inicioIso)

    /** El aviso de que la zona guardada en el evento no equivale a la de su recinto; null si coinciden o no hay con qué comparar. */
    val avisoDeZona: String?
        get() = AdminFechaZona.aviso(zonaHoraria, zonaDelRecinto, FormatoEquipo.parseInstante(inicioIso))
}

fun etiquetaDeEstadoDeEvento(estado: String?): String = when (estado) {
    "DRAFT" -> "Borrador"
    "SCHEDULED" -> "En venta"
    "LIVE" -> "En vivo"
    "COMPLETED" -> "Terminado"
    "CANCELLED" -> "Cancelado"
    "RESCHEDULED" -> "Reprogramado"
    else -> estado?.takeIf { it.isNotBlank() } ?: "Sin estado"
}

fun parseEventoEditable(raw: String): EventoEditable {
    val h = JSONObject(raw)
    val e = h.optJSONObject("event") ?: JSONObject()
    val meta = e.optJSONObject("metadata")
    val pol = meta?.optJSONObject("eventPolicies")
    val inv = h.optJSONObject("inventory")
    val recinto = e.optJSONObject("venue")
    val conteo = e.optJSONObject("_count")
    return EventoEditable(
        id = e.txt("id"),
        titulo = e.txt("title"),
        descripcion = if (e.isNull("description")) "" else e.optString("description", ""),
        imagen = e.txt("image").ifBlank { null },
        portada = e.txt("bannerImage").ifBlank { null },
        categoria = e.txt("category").ifBlank { "OTHER" },
        clasificacion = e.txt("rating"),
        recintoId = e.txt("venueId").ifBlank { recinto?.txt("id").orEmpty() },
        recintoNombre = recinto?.txt("name").orEmpty(),
        // La zona del evento; si falta o no existe, la de su recinto; si tampoco, Ciudad de México (nunca la del teléfono).
        zonaHoraria = AdminFechaZona.idDelEvento(e.txt("timezone"), recinto?.txt("timezone")),
        estado = e.txt("status"),
        inicioIso = e.txt("startsAt"),
        finIso = e.txt("endsAt"),
        puertasIso = e.txt("doorsAt"),
        abreVentaIso = e.txt("salesStartAt"),
        cierraVentaIso = e.txt("salesEndAt"),
        aforo = e.entOrNull("totalCapacity") ?: 0,
        permiteReventa = e.siNo("allowResale", true),
        permiteTransferir = e.siNo("transferAllowed", true),
        reembolsable = e.siNo("refundable", true),
        politicas = PoliticasDeEvento(
            reventaMaxima = pol?.numOrNull("resaleMaxPercent"),
            limiteDeReventa = pol?.txt("resaleDeadline").orEmpty(),
            limiteDeReembolso = pol?.txt("refundDeadline").orEmpty(),
            limiteDeTransferencia = pol?.txt("transferDeadline").orEmpty(),
            edadMinima = pol?.entOrNull("minAge"),
            boletoDesdeEdad = pol?.entOrNull("ticketFromAge"),
            condicionesDeReembolso = meta?.txt("cancellationPolicy").orEmpty(),
        ),
        explicacionDelAforo = meta?.txt("capacityExplanation").orEmpty(),
        zonas = e.optJSONArray("offers").lista().map { z ->
            ZonaEditable(
                id = z.txt("id"),
                nombre = z.txt("name"),
                clave = z.txt("zone"),
                precio = z.numOrNull("basePrice") ?: 0.0,
                cupo = z.entOrNull("totalQuantity") ?: 0,
                restantes = z.entOrNull("remainingQuantity") ?: 0,
                vendidos = z.entOrNull("soldQuantity") ?: 0,
                aLaVenta = z.siNo("isAvailable", true),
            )
        },
        boletos = inv?.entOrNull("total") ?: 0,
        vendidos = inv?.entOrNull("sold") ?: 0,
        apartados = inv?.entOrNull("held") ?: 0,
        canales = parseRepartoDeCanales(meta),
        ordenes = conteo?.entOrNull("orders") ?: 0,
        zonaDelRecinto = recinto?.txt("timezone").orEmpty(),
        serieId = e.txt("seriesId").ifBlank { null },
    )
}

// ───────────────────────── Guardar por secciones ─────────────────────────

/** Los datos del evento tal como están en las cajas de la pantalla. */
data class DatosParaGuardar(
    val titulo: String,
    val descripcion: String,
    val categoria: String,
    val clasificacion: String,
    val recintoId: String,
    val aforo: String,
    val explicacionDelAforo: String,
)

/** Qué le falta a la sección «Datos»; vacío = se puede guardar. */
fun faltasDeDatos(d: DatosParaGuardar): Map<String, String> {
    val faltas = linkedMapOf<String, String>()
    if (d.titulo.trim().length < 3) faltas["titulo"] = "El título necesita al menos 3 letras."
    if (d.recintoId.isBlank()) faltas["recinto"] = "Elige un recinto."
    val aforo = d.aforo.trim().toIntOrNull()
    if (aforo == null || aforo <= 0) faltas["aforo"] = "Escribe un cupo mayor que cero."
    val explicacion = d.explicacionDelAforo.trim()
    if (explicacion.isNotEmpty() && explicacion.length < 20) faltas["explicacion"] = "La explicación necesita al menos 20 letras."
    return faltas
}

/** El PATCH de «Datos»: solo lo que cambió respecto del evento abierto (el recinto solo si se cambió). */
fun cuerpoDeDatos(actual: EventoEditable, d: DatosParaGuardar): JSONObject {
    val o = JSONObject()
    if (d.titulo.trim() != actual.titulo) o.put("title", d.titulo.trim())
    if (d.descripcion != actual.descripcion) o.put("description", d.descripcion.trim())
    if (d.categoria != actual.categoria) o.put("category", d.categoria)
    if (d.clasificacion.trim() != actual.clasificacion) o.put("rating", valorONulo(d.clasificacion))
    if (d.recintoId != actual.recintoId && d.recintoId.isNotBlank()) o.put("venueId", d.recintoId)
    val aforo = d.aforo.trim().toIntOrNull()
    if (aforo != null && aforo != actual.aforo) o.put("totalCapacity", aforo)
    if (d.explicacionDelAforo.trim() != actual.explicacionDelAforo.trim()) o.put("capacityExplanation", valorONulo(d.explicacionDelAforo))
    return o
}

/** Los horarios en la hora local del recinto («2027-03-14T20:00»); vacío = sin ese horario. */
data class HorariosParaGuardar(val inicio: String, val fin: String, val puertas: String, val abreVenta: String, val cierraVenta: String)

fun faltasDeHorarios(h: HorariosParaGuardar): Map<String, String> {
    val faltas = linkedMapOf<String, String>()
    if (!FechaLocal.esValida(h.inicio)) {
        faltas["inicio"] = "Indica el día y la hora de inicio."
        return faltas
    }
    fun mal(campo: String, texto: String): Boolean {
        if (texto.isBlank()) return false
        if (!FechaLocal.esValida(texto)) {
            faltas[campo] = "No es una fecha válida."
            return true
        }
        return false
    }
    if (!mal("fin", h.fin) && h.fin.isNotBlank() && h.fin <= h.inicio) faltas["fin"] = "El fin tiene que ser después del inicio."
    if (!mal("puertas", h.puertas) && h.puertas.isNotBlank() && h.puertas > h.inicio) faltas["puertas"] = "Las puertas abren antes de que empiece."
    val malAbre = mal("abreVenta", h.abreVenta)
    val malCierra = mal("cierraVenta", h.cierraVenta)
    if (!malAbre && !malCierra && h.abreVenta.isNotBlank() && h.cierraVenta.isNotBlank() && h.cierraVenta <= h.abreVenta) {
        faltas["cierraVenta"] = "La venta no puede cerrar antes de abrir."
    }
    if (!malCierra && h.cierraVenta.isNotBlank() && h.cierraVenta > h.inicio) {
        faltas["cierraVenta"] = "La venta no puede cerrar después de que empiece el evento (para vender en puerta usa una fase «Puerta»)."
    }
    return faltas
}

/** El PATCH de «Horarios»: solo lo que cambió, convertido a UTC con la zona del recinto. */
fun cuerpoDeHorarios(actual: EventoEditable, h: HorariosParaGuardar): JSONObject {
    val z = actual.zonaHoraria
    val o = JSONObject()
    fun cambia(nuevo: String, anterior: String) = nuevo.trim() != anterior.trim()
    if (cambia(h.inicio, actual.inicioLocal)) o.put("startDate", FechaLocal.aIsoUtc(h.inicio, z) ?: return o)
    if (cambia(h.fin, actual.finLocal)) o.put("endDate", FechaLocal.aIsoUtc(h.fin, z) ?: JSONObject.NULL)
    if (cambia(h.puertas, actual.puertasLocal)) o.put("doorsAt", FechaLocal.aIsoUtc(h.puertas, z) ?: JSONObject.NULL)
    if (cambia(h.abreVenta, actual.abreVentaLocal)) o.put("salesStartAt", FechaLocal.aIsoUtc(h.abreVenta, z) ?: JSONObject.NULL)
    if (cambia(h.cierraVenta, actual.cierraVentaLocal)) o.put("salesEndAt", FechaLocal.aIsoUtc(h.cierraVenta, z) ?: JSONObject.NULL)
    return o
}

/** Las políticas en las cajas de la pantalla (los límites en hora local del recinto). */
data class PoliticasParaGuardar(
    val permiteReventa: Boolean,
    val permiteTransferir: Boolean,
    val reembolsable: Boolean,
    /** Tope de reventa en porcentaje del precio original (120 = hasta 120 %); vacío = sin tope propio. */
    val reventaMaximaPct: String,
    val limiteDeReventa: String,
    val limiteDeReembolso: String,
    val limiteDeTransferencia: String,
    val edadMinima: String,
    val boletoDesdeEdad: String,
    val condicionesDeReembolso: String = "",
)

/** Los mismos límites del API (`policies.refundTerms`). */
val LETRAS_DE_CONDICIONES = 20..1500

/** El tope de reventa se guarda como múltiplo (1.2) y se le enseña a la persona como porcentaje (120 %). */
fun reventaComoPorcentaje(multiplo: Double?): String = multiplo?.let { FormatoNumero.sinCerosDeMas(it * 100) } ?: ""

object FormatoNumero {
    /** 120.0 → «120»; 12.5 → «12.5». */
    fun sinCerosDeMas(n: Double): String =
        if (n == Math.rint(n)) n.toLong().toString() else String.format(Locale.US, "%.2f", n).trimEnd('0').trimEnd('.')

    /** Lee un número que la persona escribió con coma o con punto; null si no es un número. */
    fun leer(texto: String): Double? = texto.trim().replace(',', '.').toDoubleOrNull()?.takeIf { !it.isNaN() && !it.isInfinite() }
}

/** [condicionesGuardadas]: unas condiciones que no se tocaron no se revisan ni se mandan, aunque sean de antes del límite. */
fun faltasDePoliticas(p: PoliticasParaGuardar, condicionesGuardadas: String = ""): Map<String, String> {
    val faltas = linkedMapOf<String, String>()
    val condiciones = p.condicionesDeReembolso.trim()
    if (condiciones.isNotEmpty() && condiciones != condicionesGuardadas.trim() && condiciones.length !in LETRAS_DE_CONDICIONES) {
        faltas["condicionesDeReembolso"] = "Van de 20 a 1,500 letras. Vacío = se quitan."
    }
    if (p.reventaMaximaPct.isNotBlank()) {
        val pct = FormatoNumero.leer(p.reventaMaximaPct)
        // El servidor acepta un múltiplo de 0.01 a 5: de 1 % a 500 %.
        if (pct == null || pct < 1.0 || pct > 500.0) faltas["reventa"] = "El tope de reventa va de 1 % a 500 % del precio original."
    }
    for ((campo, valor, nombre) in listOf(Triple("edadMinima", p.edadMinima, "La edad mínima"), Triple("boletoDesdeEdad", p.boletoDesdeEdad, "La edad desde la que se paga boleto"))) {
        if (valor.isBlank()) continue
        val n = valor.trim().toIntOrNull()
        if (n == null || n !in 0..99) faltas[campo] = "$nombre va de 0 a 99 años."
    }
    for ((campo, valor) in listOf("limiteDeReventa" to p.limiteDeReventa, "limiteDeReembolso" to p.limiteDeReembolso, "limiteDeTransferencia" to p.limiteDeTransferencia)) {
        if (valor.isNotBlank() && !FechaLocal.esValida(valor)) faltas[campo] = "No es una fecha válida."
    }
    return faltas
}

/** El PATCH de «Políticas»: los tres interruptores y el bloque `policies` completo (vacío = se borra ese dato). */
fun cuerpoDePoliticas(actual: EventoEditable, p: PoliticasParaGuardar): JSONObject {
    val z = actual.zonaHoraria
    fun fecha(local: String): Any = FechaLocal.aIsoUtc(local, z) ?: JSONObject.NULL
    fun edad(texto: String): Any = texto.trim().toIntOrNull() ?: JSONObject.NULL
    val politicas = JSONObject()
        .put("resaleMaxPercent", FormatoNumero.leer(p.reventaMaximaPct)?.let { it / 100.0 } ?: JSONObject.NULL)
        .put("resaleDeadline", fecha(p.limiteDeReventa))
        .put("refundDeadline", fecha(p.limiteDeReembolso))
        .put("transferDeadline", fecha(p.limiteDeTransferencia))
        .put("minAge", edad(p.edadMinima))
        .put("ticketFromAge", edad(p.boletoDesdeEdad))
    val condiciones = p.condicionesDeReembolso.trim()
    if (condiciones != actual.politicas.condicionesDeReembolso.trim()) {
        politicas.put("refundTerms", condiciones.ifEmpty { JSONObject.NULL })
    }
    return JSONObject()
        .put("allowResale", p.permiteReventa)
        .put("transferAllowed", p.permiteTransferir)
        .put("refundable", p.reembolsable)
        .put("policies", politicas)
}

/** Las políticas con las que se abre la sección, con sus fechas ya en la hora local del recinto. */
fun politicasParaEditar(e: EventoEditable): PoliticasParaGuardar {
    val z = e.zonaHoraria
    return PoliticasParaGuardar(
        permiteReventa = e.permiteReventa,
        permiteTransferir = e.permiteTransferir,
        reembolsable = e.reembolsable,
        reventaMaximaPct = reventaComoPorcentaje(e.politicas.reventaMaxima),
        limiteDeReventa = FechaLocal.deIsoUtc(e.politicas.limiteDeReventa, z).orEmpty(),
        limiteDeReembolso = FechaLocal.deIsoUtc(e.politicas.limiteDeReembolso, z).orEmpty(),
        limiteDeTransferencia = FechaLocal.deIsoUtc(e.politicas.limiteDeTransferencia, z).orEmpty(),
        edadMinima = e.politicas.edadMinima?.toString().orEmpty(),
        boletoDesdeEdad = e.politicas.boletoDesdeEdad?.toString().orEmpty(),
        condicionesDeReembolso = e.politicas.condicionesDeReembolso,
    )
}

// ───────────────────────── Zonas y precios ─────────────────────────

data class ZonaParaGuardar(val nombre: String, val precio: String, val aLaVenta: Boolean)

fun faltaDeZona(z: ZonaParaGuardar): String? {
    if (z.nombre.trim().isEmpty()) return "Ponle nombre a la zona."
    val precio = FormatoNumero.leer(z.precio)
    if (precio == null || precio <= 0.0) return "Escribe un precio mayor que cero."
    return null
}

/** El PUT de una zona: solo lo que cambió; vacío = no hay nada que guardar. */
fun cuerpoDeZona(actual: ZonaEditable, z: ZonaParaGuardar): JSONObject {
    val o = JSONObject()
    if (z.nombre.trim() != actual.nombre) o.put("name", z.nombre.trim())
    val precio = FormatoNumero.leer(z.precio)
    if (precio != null && precio != actual.precio) o.put("basePrice", precio)
    if (z.aLaVenta != actual.aLaVenta) o.put("isAvailable", z.aLaVenta)
    return o
}

/** Cada cambio en palabras, para confirmarlo antes y enseñarlo después: «VIP: $1,800 → $2,000». */
fun cambiosDeZona(actual: ZonaEditable, z: ZonaParaGuardar): List<String> {
    val cambios = mutableListOf<String>()
    val nombre = z.nombre.trim()
    if (nombre != actual.nombre) cambios += "Nombre: ${actual.nombre} → $nombre"
    val precio = FormatoNumero.leer(z.precio)
    if (precio != null && precio != actual.precio) cambios += "Precio de $nombre: ${FormatoEquipo.pesos(actual.precio)} → ${FormatoEquipo.pesos(precio)}"
    if (z.aLaVenta != actual.aLaVenta) cambios += "$nombre: ${if (z.aLaVenta) "vuelve a la venta" else "se pausa la venta"}"
    return cambios
}

// ───────────────────────── Fases de venta ─────────────────────────

/** Los tipos de fase que entiende el servidor, con su nombre para la persona. */
val TIPOS_DE_FASE: List<Pair<String, String>> = listOf(
    "PRESALE" to "Preventa",
    "MEMBERS" to "Socios",
    "PUBLIC" to "Público",
    "LAST_MINUTE" to "Último momento",
    "DOOR" to "Puerta",
)

fun etiquetaDeTipoDeFase(tipo: String?): String = TIPOS_DE_FASE.firstOrNull { it.first == tipo }?.second ?: (tipo ?: "Fase")

fun etiquetaDeEstadoDeFase(estado: String?): String = when (estado) {
    "SCHEDULED" -> "Programada"
    "ACTIVE" -> "Activa"
    "ENDED" -> "Terminada"
    "CANCELLED" -> "Cancelada"
    else -> estado.orEmpty()
}

data class FaseDeVenta(
    val id: String,
    val nombre: String,
    val tipo: String,
    val codigo: String,
    val abreIso: String,
    val cierraIso: String,
    val estado: String,
    val descuento: Double?,
    val maximoPorOrden: Int?,
    val notas: String,
)

data class VentanaDeVenta(val permitida: Boolean, val mensaje: String)

data class FasesDeVenta(val fases: List<FaseDeVenta>, val ventana: VentanaDeVenta?)

fun parseFases(raw: String): FasesDeVenta {
    val o = JSONObject(raw)
    val v = o.optJSONObject("window")
    return FasesDeVenta(
        fases = o.optJSONArray("phases").lista().map { f ->
            FaseDeVenta(
                id = f.txt("id"),
                nombre = f.txt("name"),
                tipo = f.txt("kind").ifBlank { "PUBLIC" },
                codigo = f.txt("code"),
                abreIso = f.txt("startsAt"),
                cierraIso = f.txt("endsAt"),
                estado = f.txt("status"),
                descuento = f.numOrNull("discountPercent"),
                maximoPorOrden = f.entOrNull("maxPerOrder"),
                notas = f.txt("notes"),
            )
        },
        ventana = v?.let { VentanaDeVenta(it.siNo("allowed", true), it.txt("message")) },
    )
}

data class FaseParaGuardar(
    val nombre: String,
    val tipo: String,
    val codigo: String,
    /** Hora local del recinto. */
    val abre: String,
    val cierra: String,
    val descuentoPct: String,
    val maximoPorOrden: String,
    val notas: String,
)

/** Qué le falta a una fase; vacío = se puede guardar. `inicioDelEvento` es la hora local del evento (las fases no cierran después, salvo «Puerta»). */
fun faltasDeFase(f: FaseParaGuardar, inicioDelEvento: String): Map<String, String> {
    val faltas = linkedMapOf<String, String>()
    if (f.nombre.trim().isEmpty()) faltas["nombre"] = "Ponle nombre a la fase."
    val abreBien = FechaLocal.esValida(f.abre)
    val cierraBien = FechaLocal.esValida(f.cierra)
    if (!abreBien) faltas["abre"] = "Indica cuándo abre."
    if (!cierraBien) faltas["cierra"] = "Indica cuándo cierra."
    if (abreBien && cierraBien) {
        if (f.cierra <= f.abre) faltas["cierra"] = "La fase tiene que cerrar después de abrir."
        else if (f.tipo != "DOOR" && FechaLocal.esValida(inicioDelEvento) && f.cierra > inicioDelEvento) {
            faltas["cierra"] = "La venta no puede cerrar después de que empiece el evento; solo la fase «Puerta»."
        }
    }
    if (f.descuentoPct.isNotBlank()) {
        val d = FormatoNumero.leer(f.descuentoPct)
        if (d == null || d < 0.0 || d > 100.0) faltas["descuento"] = "El descuento va de 0 a 100 %."
    }
    if (f.maximoPorOrden.isNotBlank()) {
        val m = f.maximoPorOrden.trim().toIntOrNull()
        if (m == null || m < 1 || m > 50) faltas["maximo"] = "El máximo por compra va de 1 a 50."
    }
    return faltas
}

/** El cuerpo para crear o cambiar una fase; las horas locales del recinto pasan a UTC. */
fun cuerpoDeFase(f: FaseParaGuardar, zonaId: String): JSONObject {
    val o = JSONObject()
        .put("name", f.nombre.trim())
        .put("kind", f.tipo)
        .put("code", valorONulo(f.codigo))
        .put("startsAt", FechaLocal.aIsoUtc(f.abre, zonaId) ?: "")
        .put("endsAt", FechaLocal.aIsoUtc(f.cierra, zonaId) ?: "")
        .put("notes", valorONulo(f.notas))
    FormatoNumero.leer(f.descuentoPct)?.let { o.put("discountPercent", it) }
    f.maximoPorOrden.trim().toIntOrNull()?.let { o.put("maxPerOrder", it) }
    return o
}

fun faseParaEditar(f: FaseDeVenta, zonaId: String): FaseParaGuardar = FaseParaGuardar(
    nombre = f.nombre,
    tipo = f.tipo,
    codigo = f.codigo,
    abre = FechaLocal.deIsoUtc(f.abreIso, zonaId).orEmpty(),
    cierra = FechaLocal.deIsoUtc(f.cierraIso, zonaId).orEmpty(),
    descuentoPct = f.descuento?.let { FormatoNumero.sinCerosDeMas(it) }.orEmpty(),
    maximoPorOrden = f.maximoPorOrden?.toString().orEmpty(),
    notas = f.notas,
)

// ───────────────────────── Publicar ─────────────────────────

data class AccionDePublicacion(val id: String, val etiqueta: String)

data class PuntoDePublicacion(
    val id: String,
    val titulo: String,
    /** `ok`, `warning` o `blocker`. */
    val estado: String,
    val mensaje: String,
    val detalle: String,
    val accion: AccionDePublicacion?,
) {
    val bloquea: Boolean get() = estado == "blocker"
    val avisa: Boolean get() = estado == "warning"
}

data class ListaDePublicacion(
    val listo: Boolean,
    val total: Int,
    val cumplidos: Int,
    val avisos: Int,
    val bloqueos: Int,
    val puntos: List<PuntoDePublicacion>,
) {
    /** Primero lo que bloquea, luego los avisos y al final lo que ya está listo. */
    val ordenados: List<PuntoDePublicacion>
        get() = puntos.sortedBy { if (it.bloquea) 0 else if (it.avisa) 1 else 2 }

    val resumen: String
        get() = when {
            !listo -> if (bloqueos == 1) "Falta 1 cosa para publicar" else "Faltan $bloqueos cosas para publicar"
            avisos > 0 -> if (avisos == 1) "Listo para publicar · 1 aviso" else "Listo para publicar · $avisos avisos"
            else -> "Todo listo para publicar"
        }
}

fun parseListaDePublicacion(raw: String): ListaDePublicacion {
    val o = JSONObject(raw)
    val p = o.optJSONObject("progress")
    val puntos = o.optJSONArray("checks").lista().map { c ->
        val a = c.optJSONObject("action")
        PuntoDePublicacion(
            id = c.txt("id"),
            titulo = c.txt("label"),
            estado = c.txt("status").ifBlank { "ok" },
            mensaje = c.txt("message"),
            detalle = c.txt("detail"),
            accion = a?.let { AccionDePublicacion(it.txt("id"), it.txt("label")) },
        )
    }
    return ListaDePublicacion(
        listo = o.siNo("ready", puntos.none { it.bloquea }),
        total = p?.entOrNull("total") ?: puntos.size,
        cumplidos = p?.entOrNull("passed") ?: puntos.count { it.estado == "ok" },
        avisos = p?.entOrNull("warnings") ?: puntos.count { it.avisa },
        bloqueos = p?.entOrNull("blockers") ?: puntos.count { it.bloquea },
        puntos = puntos,
    )
}

/** Qué pantalla de la edición arregla cada punto de la lista. */
enum class ArregloDePublicacion { HORARIOS, CANALES, POSTER, ZONAS, DATOS, IGUALAR_AFORO, MAPA, NINGUNO }

fun arregloDelPunto(p: PuntoDePublicacion): ArregloDePublicacion = when {
    p.accion?.id == "sync_capacity" -> ArregloDePublicacion.IGUALAR_AFORO
    p.accion?.id == "edit_sales" || p.id == "sales_window" -> ArregloDePublicacion.HORARIOS
    p.accion?.id == "edit_image" || p.id == "images" -> ArregloDePublicacion.POSTER
    p.id == "channels" -> ArregloDePublicacion.CANALES
    p.id == "offers" -> ArregloDePublicacion.ZONAS
    p.id == "venue" -> ArregloDePublicacion.DATOS
    p.id == "map" || p.id == "inventory" -> ArregloDePublicacion.MAPA
    else -> ArregloDePublicacion.NINGUNO
}

/** Lo que un 400 de «publicar» dice que falta: los mensajes de `blockers`; vacío si el cuerpo no trae esa lista. */
fun bloqueosDeUnRechazo(cuerpo: String?): List<String> {
    if (cuerpo.isNullOrBlank()) return emptyList()
    return runCatching {
        JSONObject(cuerpo).optJSONArray("blockers").lista().map { it.txt("message") }.filter { it.isNotBlank() }
    }.getOrDefault(emptyList())
}

data class EventoPublicado(val butacas: Int, val secciones: Int)

fun parseEventoPublicado(raw: String): EventoPublicado {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return EventoPublicado(0, 0)
    return EventoPublicado(o.entOrNull("totalSeats") ?: 0, o.entOrNull("sections") ?: 0)
}

// ───────────────────────── Canales de venta ─────────────────────────

/** El reparto de la venta, en porcentaje, entre web (con la app), taquilla y API de socios. Tiene que sumar 100. */
data class CanalesDeVenta(val web: Int, val taquilla: Int, val api: Int) {
    val total: Int get() = web + taquilla + api
    val suma100: Boolean get() = total == 100

    /** «Web 70 % · Taquilla 30 %». */
    val texto: String
        get() = listOf("Web y app" to web, "Taquilla" to taquilla, "API" to api).filter { it.second > 0 }.joinToString(" · ") { "${it.first} ${it.second} %" }
}

/** Los repartos más usados, para elegir de un toque. */
val REPARTOS_DE_CANALES: List<Pair<String, CanalesDeVenta>> = listOf(
    "Solo web y app" to CanalesDeVenta(100, 0, 0),
    "Web y taquilla" to CanalesDeVenta(70, 30, 0),
    "Web, taquilla y socios" to CanalesDeVenta(60, 30, 10),
)

/** Lee el reparto guardado en la `metadata` del evento (`channelAllocation` o `channels`); null si no hay. */
fun parseRepartoDeCanales(meta: JSONObject?): CanalesDeVenta? {
    val c = meta?.optJSONObject("channelAllocation") ?: meta?.optJSONObject("channels") ?: return null
    fun parte(k: String): Int {
        val p = c.optJSONObject(k) ?: return 0
        if (!p.siNo("enabled", true)) return 0
        return p.entOrNull("allocation") ?: 0
    }
    return CanalesDeVenta(parte("web"), parte("taquilla"), parte("api"))
}

fun cuerpoDeCanales(c: CanalesDeVenta): JSONObject {
    fun parte(n: Int) = JSONObject().put("enabled", n > 0).put("allocation", n)
    return JSONObject().put("web", parte(c.web)).put("taquilla", parte(c.taquilla)).put("api", parte(c.api))
}

// ───────────────────────── Duplicar ─────────────────────────

/** Qué le falta a «Duplicar»: la fecha nueva (que no haya pasado) y un título de 3 letras si se cambia. */
fun faltaDeDuplicado(inicio: String, titulo: String, ahoraLocal: String): String? = when {
    !FechaLocal.esValida(inicio) -> "Elige el día y la hora de la copia."
    inicio < ahoraLocal -> "La copia no puede ser en una fecha que ya pasó."
    titulo.isNotBlank() && titulo.trim().length < 3 -> "El título necesita al menos 3 letras."
    else -> null
}

fun cuerpoDeDuplicado(inicio: String, titulo: String, zonaId: String): JSONObject {
    val o = JSONObject().put("startDate", FechaLocal.aIsoUtc(inicio, zonaId) ?: "")
    if (titulo.isNotBlank()) o.put("title", titulo.trim())
    return o
}

/** El título que se propone para la copia. */
fun tituloDeCopia(titulo: String): String = if (titulo.endsWith("(copia)")) titulo else "$titulo (copia)"

fun parseIdDeRespuesta(raw: String): String = JSONObject(raw).txt("id")

// ───────────────────────── Cancelar ─────────────────────────

/** Lo que pasaría si se cancela: cuántas órdenes, cuánto se devuelve y cuánta bonificación (LFPC art. 92 Bis). */
data class ProyeccionDeCancelacion(
    val titulo: String,
    val ordenes: Int,
    val aDevolver: Double,
    val bonificacion: Double,
    val total: Double,
    /** 0.20 = 20 %; 0 cuando la cancelación no es imputable al organizador. */
    val tasaDeBonificacion: Double,
)

data class ResultadoDeCancelacion(
    val titulo: String,
    val ordenes: Int,
    val reembolsadas: Int,
    val devuelto: Double,
    val bonificacion: Double,
    /** Órdenes que no se pudieron reembolsar, con el motivo. */
    val fallidas: List<String>,
)

private fun JSONObject.dinero(k: String): Double = optString(k, "").toDoubleOrNull() ?: numOrNull(k) ?: 0.0

fun parseProyeccionDeCancelacion(raw: String): ProyeccionDeCancelacion {
    val o = JSONObject(raw)
    return ProyeccionDeCancelacion(
        titulo = o.txt("eventTitle"),
        ordenes = o.entOrNull("ordersAffected") ?: 0,
        aDevolver = o.dinero("refundableTotal"),
        bonificacion = o.dinero("compensationTotal"),
        total = o.dinero("grandTotal"),
        tasaDeBonificacion = o.numOrNull("compensationRate") ?: 0.0,
    )
}

fun parseResultadoDeCancelacion(raw: String): ResultadoDeCancelacion {
    val o = JSONObject(raw)
    return ResultadoDeCancelacion(
        titulo = o.txt("eventTitle"),
        ordenes = o.entOrNull("ordersAffected") ?: 0,
        reembolsadas = o.entOrNull("ordersRefunded") ?: 0,
        devuelto = o.dinero("refundedTotal"),
        bonificacion = o.dinero("compensationTotal"),
        fallidas = o.optJSONArray("failed").lista().map { f -> "${f.txt("publicId")}: ${f.txt("error")}" },
    )
}

/**
 * El cuerpo de la cancelación. `dryRun = true` solo calcula el impacto y no mueve un peso: es lo primero que se pide y el
 * servidor lo toma por omisión; cancelar de verdad exige `dryRun = false` a propósito.
 */
fun cuerpoDeCancelacion(motivo: String, imputable: Boolean, justificacion: String, dryRun: Boolean): JSONObject {
    val o = JSONObject().put("reason", motivo.trim()).put("attributable", imputable).put("dryRun", dryRun)
    if (justificacion.isNotBlank()) o.put("justification", justificacion.trim())
    return o
}

/** Qué le falta para calcular el impacto; null = se puede pedir. */
fun faltaParaProyectarCancelacion(motivo: String, imputable: Boolean?, justificacion: String): String? = when {
    motivo.trim().length < 10 -> "Cuenta por qué se cancela (al menos 10 letras). Se le dice a los compradores."
    imputable == null -> "Elige si la cancelación es por causa del organizador o por causa ajena."
    imputable == false && justificacion.trim().length < 10 -> "Explica la causa ajena (al menos 10 letras): un aviso, un permiso, el clima."
    else -> null
}

private fun sinAcentosDeNombre(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "")

/** ¿Escribió el nombre del evento? Sin importar mayúsculas, acentos ni espacios de más. */
fun confirmaElNombre(escrito: String, titulo: String): Boolean {
    fun limpio(s: String) = sinAcentosDeNombre(s).trim().replace(Regex("\\s+"), " ").lowercase(Locale.ROOT)
    return titulo.isNotBlank() && limpio(escrito) == limpio(titulo)
}

// ───────────────────────── Artistas ─────────────────────────

data class ArtistaDeCatalogo(val id: String, val nombre: String, val imagen: String?, val genero: String)

fun parseArtistas(raw: String): List<ArtistaDeCatalogo> = arregloDeRespuesta(raw).lista().mapNotNull { a ->
    val id = a.txt("id").ifBlank { return@mapNotNull null }
    ArtistaDeCatalogo(id, a.txt("name"), a.txt("image").ifBlank { null }, a.txt("genre"))
}

/** Quién se presenta, en el orden del cartel: `HEADLINER` (estelar) o `SUPPORT` (abridor). */
data class ArtistaDelEvento(val artistaId: String, val nombre: String, val imagen: String?, val papel: String)

const val MAXIMO_DE_ARTISTAS = 30

fun etiquetaDePapel(papel: String?): String = if (papel == "HEADLINER") "Estelar" else "Abridor"

fun parseArtistasDelEvento(raw: String): List<ArtistaDelEvento> =
    arregloDeRespuesta(raw).lista().sortedBy { it.optInt("sortOrder", 0) }.map { f ->
        val a = f.optJSONObject("artist")
        ArtistaDelEvento(
            artistaId = f.txt("artistId").ifBlank { a?.txt("id").orEmpty() },
            nombre = a?.txt("name").orEmpty(),
            imagen = a?.txt("image")?.ifBlank { null },
            papel = f.txt("role").ifBlank { "SUPPORT" },
        )
    }

/** El PUT lleva la lista completa y en orden: el orden del arreglo es el orden en cartel. */
fun cuerpoDeArtistas(lista: List<ArtistaDelEvento>): JSONObject =
    JSONObject().put("artists", JSONArray(lista.map { JSONObject().put("artistId", it.artistaId).put("role", it.papel) }))

/** Agrega un artista al final; el primero es estelar y los demás abridores. Sin repetir ni pasar de 30. */
fun conArtista(lista: List<ArtistaDelEvento>, a: ArtistaDeCatalogo): List<ArtistaDelEvento> {
    if (lista.size >= MAXIMO_DE_ARTISTAS || lista.any { it.artistaId == a.id }) return lista
    return lista + ArtistaDelEvento(a.id, a.nombre, a.imagen, if (lista.isEmpty()) "HEADLINER" else "SUPPORT")
}

/** Sube (`paso = -1`) o baja (`paso = 1`) a un artista en el cartel. */
fun moverArtista(lista: List<ArtistaDelEvento>, indice: Int, paso: Int): List<ArtistaDelEvento> {
    val destino = indice + paso
    if (indice !in lista.indices || destino !in lista.indices) return lista
    val m = lista.toMutableList()
    val sacado = m.removeAt(indice)
    m.add(destino, sacado)
    return m
}

// ───────────────────────── Tipos de comprador ─────────────────────────

/** Niño, INAPAM, estudiante…: un descuento por zona, con su nota para la puerta. */
data class TipoDeComprador(
    val id: String,
    val nombre: String,
    val descuento: Int,
    /** Las zonas a las que aplica; vacío = todas. */
    val zonas: List<String>,
    val maximoPorCompra: Int?,
    val soloConGeneral: Boolean,
    val notaDePuerta: String,
    val activo: Boolean,
    val vendidos: Int,
    val tieneOrdenes: Boolean,
)

fun parseTiposDeComprador(raw: String): List<TipoDeComprador> = arregloDeRespuesta(raw).lista().map { t ->
    TipoDeComprador(
        id = t.txt("id"),
        nombre = t.txt("name"),
        descuento = t.entOrNull("discountPercent") ?: 0,
        zonas = t.optJSONArray("offerIds").textos(),
        maximoPorCompra = t.entOrNull("maxPerOrder"),
        soloConGeneral = t.siNo("requiresGeneral", false),
        notaDePuerta = t.txt("doorNote"),
        activo = t.siNo("isActive", true),
        vendidos = t.entOrNull("soldTickets") ?: 0,
        tieneOrdenes = t.siNo("hasOrders", false),
    )
}

data class TipoParaGuardar(
    val nombre: String,
    val descuentoPct: String,
    val zonas: List<String>,
    val maximoPorCompra: String,
    val soloConGeneral: Boolean,
    val notaDePuerta: String,
    val activo: Boolean,
)

fun faltasDeTipo(t: TipoParaGuardar): Map<String, String> {
    val faltas = linkedMapOf<String, String>()
    val nombre = t.nombre.trim()
    if (nombre.length < 2 || nombre.length > 40) faltas["nombre"] = "El nombre va de 2 a 40 letras (por ejemplo «Niño» o «INAPAM»)."
    val d = t.descuentoPct.trim().toIntOrNull()
    if (d == null || d < 1 || d > 100) faltas["descuento"] = "El descuento es un porcentaje entero de 1 a 100."
    if (t.maximoPorCompra.isNotBlank()) {
        val m = t.maximoPorCompra.trim().toIntOrNull()
        if (m == null || m < 1 || m > 50) faltas["maximo"] = "El máximo por compra va de 1 a 50, o déjalo vacío."
    }
    if (t.notaDePuerta.trim().length > 120) faltas["nota"] = "La nota para la puerta cabe en 120 letras."
    return faltas
}

fun cuerpoDeTipo(t: TipoParaGuardar): JSONObject = JSONObject()
    .put("name", t.nombre.trim())
    .put("discountPercent", t.descuentoPct.trim().toIntOrNull() ?: 0)
    .put("offerIds", JSONArray(t.zonas))
    .put("maxPerOrder", t.maximoPorCompra.trim().toIntOrNull() ?: JSONObject.NULL)
    .put("requiresGeneral", t.soloConGeneral)
    .put("doorNote", valorONulo(t.notaDePuerta))
    .put("isActive", t.activo)

fun tipoParaEditar(t: TipoDeComprador) = TipoParaGuardar(
    nombre = t.nombre,
    descuentoPct = t.descuento.toString(),
    zonas = t.zonas,
    maximoPorCompra = t.maximoPorCompra?.toString().orEmpty(),
    soloConGeneral = t.soloConGeneral,
    notaDePuerta = t.notaDePuerta,
    activo = t.activo,
)
