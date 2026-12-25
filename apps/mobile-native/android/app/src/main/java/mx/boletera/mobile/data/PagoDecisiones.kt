package mx.boletera.mobile.data

import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale

/*
 * Las decisiones del pago, sin pantalla: qué llave de idempotencia lleva el pedido, cuándo se puede tocar «Pagar», qué se le dice a la
 * persona cuando algo falla (apartado vencido, tarjeta rechazada, sin señal), qué pasa al volver del banco y cómo se lee un cupón.
 * La pantalla solo las usa; así cada decisión tiene su prueba (PagoDecisionesTest). La regla de dinero vive en el API.
 */

/* ── Un pedido, una llave ── */

/**
 * Todo lo que, si cambia, tiene que producir otra orden (mismo criterio que `checkoutFingerprint` de la web): los lugares apartados
 * (sin importar el orden), el método, los meses, el cupón, los tipos de comprador y el correo. Con el correo adentro, corregir una
 * letra después de una falla no devuelve la orden anterior con el correo equivocado.
 */
fun huellaDePedido(
    eventId: String,
    holdIds: List<String>,
    metodo: String,
    cuotas: Int?,
    codigoPromo: String?,
    tipos: List<BuyerTypeLine>,
    correo: String,
): String {
    val tiposTexto = tipos.filter { it.quantity > 0 }.map { "${it.offerId}:${it.buyerTypeId}:${it.quantity}" }.sorted().joinToString(",")
    return listOf(
        eventId,
        holdIds.sorted().joinToString(","),
        metodo,
        if (metodo == "CARD" && cuotas != null && cuotas > 1) cuotas.toString() else "",
        codigoPromo?.trim()?.uppercase(Locale.ROOT).orEmpty(),
        tiposTexto,
        correo.trim().lowercase(Locale.ROOT),
    ).joinToString("|")
}

/**
 * Llave de idempotencia estable para esa huella. El API responde a una llave repetida devolviendo la orden ya creada en vez de volver
 * a cobrar: con una llave nueva en cada toque (como era), un reintento tras una falla de señal a medio cobro creaba otra orden.
 */
fun llaveDePedido(huella: String): String {
    val resumen = MessageDigest.getInstance("SHA-256").digest(huella.toByteArray(Charsets.UTF_8))
    return "ord-" + resumen.joinToString("") { "%02x".format(it) }.take(40)
}

/* ── El botón de pagar ── */

/** ¿Se puede tocar «Pagar»? Un solo lugar decide, y la pantalla solo lo lee. */
fun puedePagar(
    ocupado: Boolean,
    apartadoVencido: Boolean,
    calculandoTotal: Boolean,
    avisoDeTipos: String?,
    cotizacionFallida: Boolean,
    nombre: String,
    correo: String,
): Boolean = !ocupado && !apartadoVencido && !calculandoTotal && avisoDeTipos == null && !cotizacionFallida &&
    nombre.isNotBlank() && correoPlausible(correo)

/**
 * ¿Un error de cotización frena el pago? Con tipos de comprador elegidos sí (el total sería otro). Con un cupón aplicado también:
 * el total que se ve incluiría un descuento que el servidor no confirmó. Sin tipos ni cupón, el total estimado basta.
 */
fun cotizacionImpideElPago(errorCotizacion: String?, seleccion: Map<String, Int>, codigo: String?): Boolean =
    errorCotizacion != null && (seleccion.isNotEmpty() || !codigo.isNullOrBlank())

/* ── Cupón aplicado: el total lo dice el servidor ── */

const val AVISO_CODIGO_SIN_DESCUENTO = "Ese código no descuenta nada en esta compra, así que lo quitamos. El total es el normal."

/**
 * El servidor ignora en silencio un código que no descuenta (de otra organización, bajo su monto mínimo, vencido a media compra):
 * la cotización llega sin descuento. Con un cupón aplicado y descuento cero no se presume «aplicado»; se quita y se avisa.
 */
fun codigoSinEfecto(codigo: String?, descuento: Double): Boolean = !codigo.isNullOrBlank() && descuento <= 0.0

/**
 * El texto de error de un pago que no se pudo crear. Sin señal, sesión vencida y servidor caído salen de [textoDeFalla]; si el
 * servidor da su propio motivo en español se muestra tal cual, y lo que [avisoDeFalloDePago] sabe leer aunque venga en inglés
 * («Invalid or expired holds» = el apartado venció) se conserva para que siga llevando a «Elegir lugares de nuevo».
 */
fun textoDeFalloDePago(e: Throwable?): String {
    val crudo = (e as? ApiException)?.message
    if (e is ApiException && causaDeFalla(e) == CausaDeFalla.OTRA && crudo != null) {
        val causa = avisoDeFalloDePago(crudo)?.causa
        if (causa == CausaDePago.APARTADO_VENCIDO || causa == CausaDePago.TARJETA_RECHAZADA) return crudo
    }
    return textoDeFalla(e, "completar el pago")
}

/**
 * El candado de un cobro a la vez (paridad con `lib/tienda/candado.ts` de la web). Vive en el ViewModel, no en la pantalla: así
 * lo respetan los toques simultáneos, un giro o cambio de tema que recrea la actividad y la app que vuelve de segundo plano.
 * [tomar] es atómico: de varios toques a la vez gana uno solo. Si el cobro falla se [soltar]; si la orden se creó se queda puesto
 * (la pantalla ya pasó a la compra terminada o al banco) hasta que se aparta de nuevo, que es salir de la pantalla de pago.
 */
class CandadoDePago {
    private val puesto = java.util.concurrent.atomic.AtomicBoolean(false)

    fun tomar(): Boolean = puesto.compareAndSet(false, true)

    fun soltar() = puesto.set(false)

    val estaPuesto: Boolean get() = puesto.get()
}

/** Un toque a menos de [ventanaMs] del anterior es un doble toque: no se manda otra vez. */
fun toqueRepetido(ahoraMs: Long, ultimoToqueMs: Long?, ventanaMs: Long = 2_000L): Boolean =
    ultimoToqueMs != null && ahoraMs - ultimoToqueMs in 0 until ventanaMs

/* ── Cuando el pago falla ── */

enum class CausaDePago { APARTADO_VENCIDO, TARJETA_RECHAZADA, SIN_SENAL, SESION, LUGARES_EN_OTRA_ORDEN, COMPRA_EN_CURSO, COMPRA_EN_PROCESO, TOTAL_CAMBIO, APARTADO_NO_VALIDO, APARTADO_NO_VALIDO_REPETIDO, OTRA }

/**
 * Lo que se le dice a la persona y qué sigue. `elegirDeNuevo` = el camino es volver a elegir lugares, no reintentar;
 * `continuarCompra` = una compra propia sigue en curso y se retoma; `soloAviso` = no es una falla (el total cambió): se ve en
 * amarillo y el mismo botón de pagar confirma.
 */
data class AvisoDePago(val causa: CausaDePago, val titulo: String, val detalle: String, val publicIdDeCompra: String? = null) {
    val elegirDeNuevo: Boolean
        get() = causa == CausaDePago.APARTADO_VENCIDO || causa == CausaDePago.LUGARES_EN_OTRA_ORDEN ||
            causa == CausaDePago.APARTADO_NO_VALIDO || causa == CausaDePago.APARTADO_NO_VALIDO_REPETIDO
    val continuarCompra: Boolean get() = causa == CausaDePago.COMPRA_EN_CURSO
    val soloAviso: Boolean get() = causa == CausaDePago.TOTAL_CAMBIO

    /** Un intento anterior sigue en curso y pudo cobrar: se manda a revisar, nunca a la pantalla de pago ni a elegir lugares. */
    val compraEnProceso: Boolean get() = causa == CausaDePago.COMPRA_EN_PROCESO

    /** Botón principal de «compra en proceso»: la orden si se conoce, si no Mis boletos. */
    val etiquetaRevisar: String get() = if (publicIdDeCompra != null) "Ver mi compra" else "Ir a Mis boletos"

    /** Botón secundario: repite el pago con la misma llave de idempotencia (no crea otra orden). */
    val etiquetaOtraVez: String get() = "Revisar otra vez"

    /** El texto del botón que lleva a elegir lugares. */
    val etiquetaElegir: String
        get() = when (causa) {
            CausaDePago.LUGARES_EN_OTRA_ORDEN -> "Elegir otros lugares"
            CausaDePago.APARTADO_NO_VALIDO -> "Elegir otra vez"
            CausaDePago.APARTADO_NO_VALIDO_REPETIDO -> "Volver al evento"
            else -> "Elegir lugares de nuevo"
        }
}

/**
 * El aviso de un 409 con código estable. Mismos textos que la web (`api-errors.ts`): una compra propia en curso se continúa; si los
 * lugares son de alguien más se eligen otros; si el total cambió se enseña el antes y el ahora y se pide tocar Pagar otra vez.
 */
fun avisoDeConflicto(c: ConflictoDeOrden, dinero: (Double) -> String): AvisoDePago = when (c) {
    is ConflictoDeOrden.LugaresEnOtraOrden ->
        if (c.retomar != null) {
            AvisoDePago(CausaDePago.COMPRA_EN_CURSO, "Ya tienes una compra en proceso", "Continúa con ella para no perder tus lugares.")
        } else {
            AvisoDePago(CausaDePago.LUGARES_EN_OTRA_ORDEN, "Alguien más está comprando estos lugares", "Elige otros para continuar.")
        }
    is ConflictoDeOrden.CompraEnProceso ->
        AvisoDePago(CausaDePago.COMPRA_EN_PROCESO, "Tu compra sigue en proceso", TEXTO_COMPRA_EN_PROCESO, c.publicId)
    is ConflictoDeOrden.TotalCambio ->
        AvisoDePago(
            CausaDePago.TOTAL_CAMBIO,
            "El total cambió",
            "De ${dinero(c.esperado)} a ${dinero(c.total)}. Toca Pagar otra vez para confirmar.",
        )
    is ConflictoDeOrden.ApartadoNoValido ->
        if (c.repetido) {
            AvisoDePago(
                CausaDePago.APARTADO_NO_VALIDO_REPETIDO,
                "Sigue sin poder cobrarse",
                "Soltamos los lugares apartados y no se hizo ningún cargo. Vuelve al evento e inténtalo en unos minutos.",
            )
        } else {
            AvisoDePago(
                CausaDePago.APARTADO_NO_VALIDO,
                "Hay que elegir tus lugares otra vez",
                "Ese apartado no vale para esta compra. No se hizo ningún cargo.",
            )
        }
}

/**
 * Clasifica el texto de error que dejó el intento de pago. Los mensajes del API a veces llegan en inglés («Invalid or expired
 * holds»): aquí se vuelven una frase en español con el siguiente paso. Sin error no hay aviso.
 */
fun avisoDeFalloDePago(error: String?): AvisoDePago? {
    val texto = error?.trim().orEmpty()
    if (texto.isEmpty()) return null
    val m = texto.lowercase(Locale.ROOT)
    return when {
        // La sesión primero: «Tu sesión venció» también trae «venci».
        "sesión" in m || "sesion" in m || "inicia sesi" in m ->
            AvisoDePago(CausaDePago.SESION, "Tu sesión venció", "Vuelve a entrar para terminar tu compra.")
        "hold" in m || "venci" in m || "expir" in m || "liber" in m || "apartado" in m ->
            AvisoDePago(
                CausaDePago.APARTADO_VENCIDO,
                "Tu apartado venció",
                "Los lugares ya se liberaron. Elígelos de nuevo para pagar.",
            )
        "rechaz" in m || "declin" in m || "fondos" in m || "card" in m && "denied" in m ->
            AvisoDePago(
                CausaDePago.TARJETA_RECHAZADA,
                "El banco no aceptó la tarjeta",
                // Sin «no se hizo ningún cargo»: el texto del error no confirma el estado de la orden.
                "Prueba con otra tarjeta o paga con transferencia SPEI.",
            )
        "sin conexi" in m || "sin señal" in m || "unable to resolve" in m || "timeout" in m || "timed out" in m ||
            "failed to connect" in m || "network" in m || "unreachable" in m ->
            AvisoDePago(
                CausaDePago.SIN_SENAL,
                "Sin señal",
                "No sabemos si tu pedido llegó. Revisa tu conexión y toca Pagar otra vez: no se cobra dos veces.",
            )
        esTextoTecnico(texto) ->
            AvisoDePago(CausaDePago.OTRA, "No pudimos crear tu pedido", "Inténtalo de nuevo en un momento.")
        else -> AvisoDePago(CausaDePago.OTRA, "No pudimos crear tu pedido", conPunto(texto))
    }
}

/* ── Al volver del banco ── */

/** Cómo va el pedido, según `GET orders/:publicId/status`. */
enum class EstadoDePedido { PENDIENTE, PAGADO, RECHAZADO, VENCIDO, EN_REVISION, REEMBOLSADO, DESCONOCIDO }

fun estadoDePedido(status: String?): EstadoDePedido = when (status?.trim()?.uppercase(Locale.ROOT)) {
    "PENDING" -> EstadoDePedido.PENDIENTE
    "COMPLETED" -> EstadoDePedido.PAGADO
    "FAILED" -> EstadoDePedido.RECHAZADO
    "CANCELLED" -> EstadoDePedido.VENCIDO
    "PENDING_REFUND" -> EstadoDePedido.EN_REVISION
    "REFUNDED", "PARTIALLY_REFUNDED" -> EstadoDePedido.REEMBOLSADO
    else -> EstadoDePedido.DESCONOCIDO
}

fun parseEstadoDePedido(raw: String): EstadoDePedido =
    estadoDePedido(runCatching { JSONObject(raw).optString("status") }.getOrNull())

/** Lo que enseña la confirmación al volver del banco (o mientras se espera la transferencia). */
enum class SiguientePaso { NINGUNO, VER_BOLETOS, OTRA_TARJETA, ELEGIR_DE_NUEVO }

data class VistaDePago(val titulo: String, val detalle: String, val paso: SiguientePaso, val sigueEsperando: Boolean)

fun vistaDePago(estado: EstadoDePedido, conBanco: Boolean, conReferencia: Boolean = !conBanco): VistaDePago = when (estado) {
    EstadoDePedido.PAGADO -> VistaDePago("¡Pago recibido!", "Tus boletos ya están en Mis boletos.", SiguientePaso.VER_BOLETOS, false)
    EstadoDePedido.RECHAZADO -> VistaDePago(
        "El banco no aceptó el pago",
        "No se hizo ningún cargo. Prueba con otra tarjeta mientras tus lugares siguen apartados.",
        SiguientePaso.OTRA_TARJETA,
        false,
    )
    EstadoDePedido.VENCIDO -> VistaDePago(
        "Tu apartado venció",
        "Los lugares ya se liberaron. Elígelos de nuevo para comprar.",
        SiguientePaso.ELEGIR_DE_NUEVO,
        false,
    )
    EstadoDePedido.EN_REVISION -> VistaDePago(
        "Recibimos tu pago fuera de tiempo",
        "Los lugares ya no estaban apartados. Te devolvemos el dinero; revisa Mis compras.",
        SiguientePaso.VER_BOLETOS,
        false,
    )
    EstadoDePedido.REEMBOLSADO -> VistaDePago("Pedido reembolsado", "El dinero va de regreso a tu forma de pago.", SiguientePaso.VER_BOLETOS, false)
    EstadoDePedido.PENDIENTE, EstadoDePedido.DESCONOCIDO -> when {
        conBanco -> VistaDePago(
            "Termina el pago en tu banco",
            "Te abrimos el banco. Cuando termines, aquí te avisamos si pasó.",
            SiguientePaso.VER_BOLETOS,
            true,
        )
        conReferencia -> VistaDePago(
            "Pedido creado",
            "Paga con la referencia de abajo. En cuanto se acredite, tus boletos aparecen en Mis boletos.",
            SiguientePaso.VER_BOLETOS,
            true,
        )
        else -> VistaDePago(
            "Confirmando tu pedido",
            "Un momento: en cuanto se confirme, tus boletos aparecen en Mis boletos.",
            SiguientePaso.VER_BOLETOS,
            true,
        )
    }
}

/** Cuántas veces y cada cuánto se pregunta: 4 s durante 10 minutos (el apartado dura menos que eso). */
const val PAGO_SEGUNDOS_ENTRE_CONSULTAS = 4
const val PAGO_CONSULTAS_MAXIMAS = 150

fun debeSeguirConsultando(estado: EstadoDePedido, consultasHechas: Int): Boolean =
    consultasHechas < PAGO_CONSULTAS_MAXIMAS && (estado == EstadoDePedido.PENDIENTE || estado == EstadoDePedido.DESCONOCIDO)

/* ── Cupón ── */

/** Lo que dice el servidor de un código: `POST campaigns/validate-code` → `{ valid, reason }`. */
sealed interface ResultadoDeCodigo {
    data class Aplicado(val codigo: String) : ResultadoDeCodigo
    data class NoAplica(val motivo: String) : ResultadoDeCodigo
}

const val MOTIVO_DE_CODIGO_POR_OMISION = "Ese código no existe o no aplica a esta función."

/** Mismo texto que la tienda web: el motivo del servidor con punto, salvo el genérico «Código inválido». */
fun motivoDeCodigo(razon: String?): String {
    val r = razon?.trim().orEmpty()
    return if (r.isEmpty() || r.equals("Código inválido", ignoreCase = true)) MOTIVO_DE_CODIGO_POR_OMISION else conPunto(r)
}

/**
 * `respuestaOk` es el 2xx del servidor. Un 200 con `valid:false` (código falso o vencido) NO es «aplicado»: la web lo cobraba como
 * bueno hasta la auditoría del 20-12.
 */
fun leerValidacionDeCodigo(codigo: String, respuestaOk: Boolean, cuerpo: String?): ResultadoDeCodigo {
    val o = runCatching { JSONObject(cuerpo.orEmpty()) }.getOrNull()
    val valido = respuestaOk && (o == null || !o.has("valid") || o.optBoolean("valid", true))
    return if (valido) ResultadoDeCodigo.Aplicado(codigo.trim().uppercase(Locale.ROOT))
    else ResultadoDeCodigo.NoAplica(motivoDeCodigo(o?.optString("reason")))
}

/**
 * El texto de un error listo para enseñarse: con punto final y sin lo que un servidor manda por omisión («Internal Server Error»,
 * una lista de validaciones). null si no hay error. Para los lugares donde un error del servidor se pinta tal cual.
 */
fun fraseSegura(error: String?, queSeIntentaba: String = "completar eso"): String? {
    val t = error?.trim().orEmpty()
    if (t.isEmpty()) return null
    return if (esTextoTecnico(t)) "No pudimos $queSeIntentaba. Inténtalo de nuevo en un momento." else conPunto(t)
}
