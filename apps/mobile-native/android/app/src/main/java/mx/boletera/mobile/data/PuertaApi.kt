package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/*
 * Puerta: escanear boletos en el acceso.
 * Rutas reales en apps/api/src/modules/access/access.controller.ts. El API decide si el boleto pasa;
 * aquí solo se traduce su respuesta a palabras claras para quien está en la puerta.
 */

enum class ModoPuerta(val api: String, val etiqueta: String) {
    ENTRADA("ENTRY", "Entrada"),
    SALIDA("EXIT", "Salida"),
}

enum class AccionPuerta(val titulo: String) {
    ENTRADA("PASE"),
    SALIDA("SALIDA"),
    REINGRESO("REINGRESO"),
}

/** Lo que el API devuelve de un boleto leído (`buildTicketPayload`). */
data class PuertaBoleto(
    val codigo: String,
    val seccion: String?,
    val fila: String?,
    val asiento: String?,
    val funcion: String?,
    val titular: String?,
    val tipo: String?,
    val tipoComprador: String?,
    /** Lo que la puerta debe revisar antes de dejar pasar («Credencial INAPAM vigente»). */
    val nota: String?,
    /** Id del boleto, si el servidor lo manda con el escaneo: con él se puede deshacer la entrada sin buscarlo. */
    val id: String? = null,
) {
    /** «Sección A · Fila 3 · Asiento 12», o «Entrada general». */
    val lugar: String
        get() {
            val partes = listOfNotNull(
                seccion?.takeIf { it.isNotBlank() }?.let { "Sección $it" },
                fila?.takeIf { it.isNotBlank() }?.let { "Fila $it" },
                asiento?.takeIf { it.isNotBlank() }?.let { "Asiento $it" },
            )
            return if (partes.isEmpty()) "Entrada general" else partes.joinToString(" · ")
        }
}

/** Un «revisa» que resuelve una persona: la puerta no deja pasar sola, pero quien está ahí puede hacerlo. */
sealed class DecisionPersonal {
    /** Sin señal: se anota en el teléfono como «dejado pasar a mano» y sube al volver la señal. */
    data class SinRed(val ticketId: String, val firma: String?) : DecisionPersonal()

    /** En línea: se vuelve a mandar el mismo código, ya confirmado. */
    object EnLinea : DecisionPersonal()
}

sealed class ResultadoPuerta {
    /** El boleto pasa (entrada, salida o reingreso). */
    data class Pase(
        val accion: AccionPuerta,
        val boleto: PuertaBoleto,
        /** Se validó en el teléfono con la lista descargada (no hubo señal). */
        val sinRed: Boolean = false,
        /** Sin señal, ¿se comprobó la firma del QR? Sí cuando la lista trae la clave del boleto (día del evento). */
        val firmaVerificada: Boolean = false,
        /** Sin señal: cuándo se descargó la lista con la que se validó (ms). Se enseña como «lista de las 18:42». */
        val listaMs: Long? = null,
        /** Id del boleto (el QR sin señal lo trae; con señal, solo si el servidor lo manda): sirve para deshacer la entrada. */
        val ticketId: String? = null,
        /** El personal lo dejó pasar a mano, sin señal. */
        val aMano: Boolean = false,
    ) : ResultadoPuerta()

    /** El boleto NO pasa y se explica por qué, en palabras. */
    data class Rechazo(
        val titulo: String,
        val detalle: String,
        val consejo: String? = null,
        val codigo: String? = null,
        val yaEntro: Boolean = false,
        val sinRed: Boolean = false,
        /** YA ENTRÓ: cuándo fue el primer escaneo (ISO) y por qué puerta (id y, ya resuelto, nombre). */
        val primerEscaneoIso: String? = null,
        val primeraPuertaId: String? = null,
        val primeraPuerta: String? = null,
        /** PUERTA EQUIVOCADA: la puerta por la que sí entra este boleto. */
        val puertaCorrecta: String? = null,
        /**
         * De quién es el boleto y dónde se sienta, si el servidor lo manda con el rechazo (`ticket`, desde a986ca40: PUERTA EQUIVOCADA y
         * YA ENTRÓ). Un servidor anterior no lo manda: queda null y el veredicto se ve como siempre, solo con el motivo.
         */
        val boleto: PuertaBoleto? = null,
        /** «Dejar pasar a mano» se ofrece cuando no es null. */
        val decidir: DecisionPersonal? = null,
    ) : ResultadoPuerta()

    /**
     * La falla no es del boleto (sin señal, sin permiso): se puede volver a intentar. `servidor` = el servidor no pudo contestar
     * (5xx, saturado, demasiados intentos): con la lista en el teléfono se sigue validando ahí, como si no hubiera señal.
     */
    data class Aviso(
        val titulo: String,
        val detalle: String,
        val tipo: TipoErrorPersonal,
        val servidor: Boolean = false,
    ) : ResultadoPuerta() {
        /** ¿Se puede seguir validando con la lista del teléfono? Sin señal o con el servidor caído, sí. */
        val sePuedeValidarEnElTelefono: Boolean get() = tipo == TipoErrorPersonal.SIN_SENAL || servidor
    }
}

private fun JSONObject.boletoDe(): PuertaBoleto = PuertaBoleto(
    codigo = optString("code"),
    seccion = optStringOrNull("section"),
    fila = optStringOrNull("row"),
    asiento = optStringOrNull("seatNumber"),
    funcion = optStringOrNull("eventTitle"),
    titular = optStringOrNull("holderName"),
    tipo = optStringOrNull("ticketType"),
    tipoComprador = optStringOrNull("buyerType"),
    nota = optStringOrNull("doorNote"),
    id = optStringOrNull("id") ?: optStringOrNull("ticketId"),
)

/** `POST access/scan` y `manual-admit` con éxito: `{ success, action, ticket }`. */
internal fun interpretarEscaneo(raw: String): ResultadoPuerta {
    val o = runCatching { JSONObject(raw) }.getOrNull()
        ?: return ResultadoPuerta.Aviso("NO SE ENTENDIÓ", "El servidor respondió algo raro. Vuelve a escanear.", TipoErrorPersonal.OTRO)
    val accion = when (o.optString("action").uppercase()) {
        "EXIT" -> AccionPuerta.SALIDA
        "REENTRY" -> AccionPuerta.REINGRESO
        else -> AccionPuerta.ENTRADA
    }
    val t = o.optJSONObject("ticket") ?: JSONObject()
    val boleto = t.boletoDe()
    return ResultadoPuerta.Pase(accion, boleto, ticketId = boleto.id)
}

/**
 * Traduce un error del API al veredicto de la puerta. El cuerpo trae `code` (WRONG_EVENT,
 * TICKET_ALREADY_SCANNED…); sin él se decide por el estado HTTP y por el texto en inglés del servidor.
 */
fun interpretarErrorEscaneo(e: Throwable, ahoraMs: Long = System.currentTimeMillis()): ResultadoPuerta {
    if (e !is ApiException) {
        val err = errorParaPersonal(e)
        return ResultadoPuerta.Aviso(
            if (err.sinSenal) "SIN SEÑAL" else "NO SE PUDO VALIDAR",
            if (err.sinSenal) "No se pudo validar el boleto. No se marcó. Vuelve a escanear." else err.mensaje,
            err.tipo,
        )
    }
    val cuerpo = runCatching { JSONObject(e.body.orEmpty()) }.getOrNull()
    val codigo = cuerpo?.optStringOrNull("code")
    val codigoBoleto = cuerpo?.optStringOrNull("ticketCode")
    val mensaje = cuerpo?.optStringOrNull("message") ?: e.message
    return when {
        e.esSesionVencida -> ResultadoPuerta.Aviso("SESIÓN VENCIDA", MENSAJE_SESION_VENCIDA, TipoErrorPersonal.SESION_VENCIDA)
        e.esSinPermiso -> ResultadoPuerta.Aviso("SIN PERMISO", MENSAJE_SIN_PERMISO, TipoErrorPersonal.SIN_PERMISO)
        e.code == 0 || e.code == 503 || e.code == 429 || e.code >= 500 -> {
            val err = errorParaPersonal(e)
            // 429 y 5xx: el servidor no contestó a tiempo. No es del boleto; la puerta sigue con la lista del teléfono.
            ResultadoPuerta.Aviso("NO SE PUDO VALIDAR", err.mensaje + " El boleto no se marcó.", err.tipo, servidor = e.code != 0)
        }
        codigo == "TICKET_ENTERED_UNVERIFIED" -> ResultadoPuerta.Rechazo(
            titulo = "REVISA",
            detalle = mensaje,
            consejo = "No se ha marcado como usado.",
            codigo = codigoBoleto,
            primeraPuertaId = cuerpo?.optStringOrNull("firstScanZoneId"),
            boleto = cuerpo?.optJSONObject("ticket")?.boletoDe(),
            decidir = DecisionPersonal.EnLinea,
        )
        codigo == "TICKET_ALREADY_SCANNED" || e.code == 409 -> {
            val cuando = haceCuanto(cuerpo?.optStringOrNull("firstScanAt"), ahoraMs)
            ResultadoPuerta.Rechazo(
                titulo = "YA ENTRÓ",
                detalle = if (cuando != null) "Este boleto ya se usó $cuando." else "Este boleto ya se usó.",
                consejo = "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                codigo = codigoBoleto,
                yaEntro = true,
                primerEscaneoIso = cuerpo?.optStringOrNull("firstScanAt"),
                primeraPuertaId = cuerpo?.optStringOrNull("firstScanZoneId"),
                boleto = cuerpo?.optJSONObject("ticket")?.boletoDe(),
            )
        }
        codigo == "WRONG_EVENT" -> {
            val otra = cuerpo?.optStringOrNull("ticketEventTitle")
            ResultadoPuerta.Rechazo(
                titulo = "OTRA FUNCIÓN",
                detalle = if (otra != null) "Este boleto es de «$otra»." else "Este boleto es de otra función.",
                consejo = "No se marcó como usado. Indica al portador su fecha o su puerta.",
                codigo = codigoBoleto,
            )
        }
        codigo == "WRONG_GATE" -> {
            // El API responde esto cuando el escaneo manda `zoneId` (la puerta que eligió el portero): el boleto es bueno, pero esa
            // puerta no es la suya. No se marcó nada: se manda a la correcta.
            val puerta = cuerpo?.optStringOrNull("correctGateLabel")
            ResultadoPuerta.Rechazo(
                titulo = "PUERTA EQUIVOCADA",
                detalle = if (puerta != null) "Este boleto entra por la puerta $puerta." else "Este boleto entra por otra puerta.",
                consejo = if (puerta != null) "Mándalo a la puerta $puerta. No se marcó como usado." else "No se marcó como usado. Mándalo a otra puerta.",
                codigo = codigoBoleto,
                puertaCorrecta = puerta,
                boleto = cuerpo?.optJSONObject("ticket")?.boletoDe(),
            )
        }
        codigo == "NOT_INSIDE" -> ResultadoPuerta.Rechazo(
            titulo = "NO ESTÁ DENTRO",
            detalle = "Este boleto no está dentro del recinto, no se puede registrar su salida.",
            codigo = codigoBoleto,
        )
        codigo == "CONFIRMED_NAME_MISMATCH" -> ResultadoPuerta.Rechazo(
            titulo = "NO COINCIDE",
            detalle = "El nombre que escribiste no coincide con el del titular.",
            consejo = "Pide su identificación y escríbelo como aparece en el boleto.",
        )
        e.code == 404 -> ResultadoPuerta.Rechazo(
            titulo = "NO EXISTE",
            detalle = "Ese código no existe en el sistema.",
            consejo = "Posible boleto falso o mal escrito.",
        )
        mensaje.contains("Invalid or expired QR", ignoreCase = true) -> ResultadoPuerta.Rechazo(
            titulo = "QR VENCIDO O FALSO",
            detalle = "El código venció o fue alterado.",
            consejo = "Pide que abra su boleto de nuevo en su app, o que lo descargue otra vez.",
        )
        mensaje.contains("ticketCode inv", ignoreCase = true) -> codigoEscritoInvalido()
        mensaje.contains("Malformed QR", ignoreCase = true) -> ResultadoPuerta.Rechazo(
            titulo = "NO ES UN BOLETO",
            detalle = "Ese código no es un boleto de Black Ticket.",
        )
        mensaje.contains("not valid for entry", ignoreCase = true) -> ResultadoPuerta.Rechazo(
            titulo = "BOLETO NO VÁLIDO",
            detalle = "El boleto está cancelado, reembolsado o ya se transfirió.",
            consejo = "Que el portador revise su boleto actual en su app.",
        )
        mensaje.contains("Unknown access zone", ignoreCase = true) -> ResultadoPuerta.Aviso(
            "REVISA LA PUERTA",
            "La puerta configurada no existe. El boleto no se marcó.",
            TipoErrorPersonal.OTRO,
        )
        else -> ResultadoPuerta.Rechazo(
            titulo = "NO VÁLIDO",
            detalle = if (parecenEspanol(mensaje)) mensaje else "No se pudo validar este boleto.",
            consejo = "Cancelado, reembolsado, transferido o QR alterado.",
        )
    }
}

/** El código escrito de un boleto mide a lo más 64 caracteres (el API lo exige desde el 19-12-2026). */
internal const val LARGO_MAXIMO_CODIGO_ESCRITO = 64

internal fun codigoEscritoInvalido(): ResultadoPuerta = ResultadoPuerta.Rechazo(
    titulo = "NO ES UN BOLETO",
    detalle = "Ese código no es un boleto de Black Ticket.",
    consejo = "Escríbelo de nuevo tal como viene en el boleto, o busca a la persona por su nombre.",
)

/** QR de Black Ticket = JSON `{v,t,e,s}`. Cualquier otro texto se manda como código escrito del boleto. */
fun esPayloadQr(texto: String): Boolean = texto.trim().startsWith("{")

/** Cuerpo de `POST access/scan`. */
internal fun cuerpoDeEscaneo(
    texto: String,
    eventId: String,
    modo: ModoPuerta,
    zoneId: String? = null,
    confirmarSinComprobar: Boolean = false,
): JSONObject {
    val limpio = texto.trim()
    val o = JSONObject()
    if (esPayloadQr(limpio)) o.put("qrPayload", limpio) else o.put("ticketCode", limpio)
    o.put("eventId", eventId).put("mode", modo.api).put("channel", "MOBILE")
    // La puerta que eligió quien escanea: el API rechaza (WRONG_GATE) el boleto que no entra por ahí y cuenta por puerta.
    if (!zoneId.isNullOrBlank()) o.put("zoneId", zoneId)
    if (confirmarSinComprobar) o.put("confirmUnverified", true)
    return o
}

/**
 * La cámara lee el mismo QR muchas veces por segundo: el mismo código no se manda de nuevo
 * durante la ventana (3 s por omisión). Uno distinto pasa de inmediato.
 */
class AntirrebotePuerta(private val ventanaMs: Long = 3000, private val renovarAlVerlo: Boolean = false) {
    private var codigo: String? = null
    private var desde = 0L

    /**
     * Con `renovarAlVerlo` (escáner continuo) un código que SIGUE a la vista no cuenta como lectura nueva: la ventana se renueva con
     * cada cuadro, y solo cuando sale de la vista `ventanaMs` se puede leer otra vez. Sin esto, un QR que se queda 4 s frente a la
     * cámara daba «PASE» y luego «YA ENTRÓ» al mismo boleto.
     */
    fun permite(texto: String, ahoraMs: Long): Boolean {
        if (texto == codigo && ahoraMs - desde < ventanaMs) {
            if (renovarAlVerlo) desde = ahoraMs
            return false
        }
        codigo = texto
        desde = ahoraMs
        return true
    }

    /** Tras una falla de señal el boleto no se marcó: se puede volver a leer ya. */
    fun olvidar() {
        codigo = null
    }
}

// ───────────────────────── En vivo ─────────────────────────

/** Una fila de `byGate`: `id` es la zona de acceso (null = «Sin puerta asignada») y `rebotes` los boletos de puerta equivocada. */
data class PuertaPorPuerta(
    val nombre: String,
    val entraron: Int,
    val salieron: Int,
    val dentro: Int,
    val id: String? = null,
    val rebotes: Int = 0,
)

data class PuertaEnVivo(
    val entraron: Int,
    val esperados: Int,
    val faltan: Int,
    /** Aforo dentro ahora: entradas − salidas. */
    val dentro: Int,
    val salieron: Int,
    val ultimosDiezMin: Int,
    /** Entradas por minuto en los últimos 10 min, del más viejo al más nuevo. */
    val porMinuto: List<Int>,
    val porPuerta: List<PuertaPorPuerta>,
    /** `wrongGateTotal`: boletos que llegaron a la puerta equivocada en toda la función. */
    val rebotesTotal: Int = 0,
)

/** `GET access/events/:id/live`. */
internal fun parsePuertaEnVivo(raw: String): PuertaEnVivo {
    val o = JSONObject(raw)
    val minutos = o.optJSONArray("perMinute")
    val puertas = o.optJSONArray("byGate")
    return PuertaEnVivo(
        entraron = o.optInt("admitted", 0),
        esperados = o.optInt("expected", 0),
        faltan = o.optInt("remaining", 0),
        dentro = o.optInt("insideNow", 0),
        salieron = o.optInt("exited", 0),
        ultimosDiezMin = o.optInt("lastTenMinutes", 0),
        porMinuto = if (minutos == null) emptyList() else (0 until minutos.length()).map { minutos.optInt(it, 0) },
        porPuerta = if (puertas == null) emptyList()
        else (0 until puertas.length()).mapNotNull { i ->
            val p = puertas.optJSONObject(i) ?: return@mapNotNull null
            PuertaPorPuerta(
                nombre = p.optStringOrNull("name") ?: "Puerta",
                entraron = p.optInt("admitted", 0),
                salieron = p.optInt("exited", 0),
                dentro = p.optInt("inside", 0),
                id = p.optStringOrNull("zoneId"),
                rebotes = p.optInt("wrongGate", 0),
            )
        },
        rebotesTotal = o.optInt("wrongGateTotal", 0),
    )
}

// ───────────────────────── Búsqueda manual ─────────────────────────

data class PuertaBoletoBuscado(
    val id: String,
    val codigo: String,
    val titular: String?,
    val correo: String?,
    val seccion: String?,
    val fila: String?,
    val asiento: String?,
    val estado: String,
    val tipo: String?,
    val nota: String?,
    /** Cuándo entró por primera vez (ISO) y por qué puerta; vacíos si aún no entra o el servidor no los manda (19-12-2026). */
    val entroEn: String? = null,
    val puertaDeEntrada: String? = null,
    /** Último movimiento del boleto: «ENTRY» o «EXIT», cuándo (ISO) y por qué puerta. */
    val ultimoMovimiento: MovimientoDeBoleto? = null,
) {
    /**
     * «Entró a las 7:42 p. m. por Puerta Norte» o «Salió a las 9:10 p. m. por Puerta Sur»: lo que el portero necesita para
     * decidir con «ya entró» sin adivinar. Sin datos del servidor, `null` (la pastilla «Ya entró» ya lo dice).
     */
    val movimiento: String? get() = movimientoEn(null)

    /** Igual que [movimiento], con la hora en la zona del recinto de la función (null = México). */
    fun movimientoEn(zona: String?): String? = textoDeMovimiento(estado, entroEn, puertaDeEntrada, ultimoMovimiento, zona)

    /** El API compara este nombre (sin mayúsculas) con lo que escribe quien está en la puerta. */
    val nombreParaConfirmar: String get() = titular.orEmpty()

    /** Tipo, sección, fila y asiento sin repetir el tipo y sin partir «Asiento 2» (PU-A4-07). */
    val descripcion: String get() = descripcionDeBoleto(tipo, seccion, fila, asiento)

    val lugar: String
        get() {
            val partes = listOfNotNull(
                seccion?.takeIf { it.isNotBlank() }?.let { "Sección $it" },
                fila?.takeIf { it.isNotBlank() }?.let { "Fila $it" },
                asiento?.takeIf { it.isNotBlank() }?.let { "Asiento $it" },
            )
            return if (partes.isEmpty()) "Entrada general" else partes.joinToString(" · ")
        }

    /** ¿Este boleto puede pasar en el modo dado? Entrada: solo si no se ha usado. Salida: solo si ya entró. */
    fun puedePasar(modo: ModoPuerta): Boolean = when (estado.uppercase()) {
        "SOLD" -> modo == ModoPuerta.ENTRADA
        "USED" -> modo == ModoPuerta.SALIDA
        else -> false
    }

    /** Texto del botón cuando NO puede pasar: dice por qué en una palabra. */
    fun motivoDeBloqueo(modo: ModoPuerta): String = when (estado.uppercase()) {
        "USED" -> if (modo == ModoPuerta.ENTRADA) "Ya entró" else "Registrar salida"
        "RESOLD" -> "Revendido: no pasa"
        "SOLD" -> if (modo == ModoPuerta.SALIDA) "Todavía no entra" else "Dejar pasar"
        else -> "No válido"
    }

    /** Estado del boleto en palabras de la puerta. */
    val estadoLegible: String
        get() = when (estado.uppercase()) {
            "SOLD" -> "Sin usar"
            "USED" -> "Ya entró"
            "RESOLD" -> "Revendido"
            else -> "Revisar"
        }
}

/** Último escaneo exitoso de un boleto (`lastScan` del lookup). */
data class MovimientoDeBoleto(val accion: String, val cuando: String?, val puerta: String?) {
    val esSalida: Boolean get() = accion.equals("EXIT", ignoreCase = true)
}

/**
 * «Entró a las 19:42 por Puerta Norte». Si el último movimiento fue una salida: «Salió a las 21:10 por Puerta Sur».
 * Solo habla de boletos que ya se usaron (`USED`); con un boleto sin usar no hay nada que contar.
 */
internal fun textoDeMovimiento(
    estado: String,
    entroEn: String?,
    puertaDeEntrada: String?,
    ultimo: MovimientoDeBoleto?,
    zona: String? = null,
): String? {
    if (!estado.equals("USED", ignoreCase = true)) return null
    fun frase(verbo: String, iso: String?, puerta: String?): String? {
        val hora = milisDeIso(iso)?.let { Hora12.formato24(it, ZonaDelEvento.zona(zona)) }
        val donde = puerta?.trim()?.takeIf { it.isNotEmpty() }?.let { " por $it" }.orEmpty()
        return when {
            hora != null -> "$verbo a las $hora$donde"
            donde.isNotEmpty() -> "$verbo$donde"
            else -> null
        }
    }
    if (ultimo != null && ultimo.esSalida) return frase("Salió", ultimo.cuando, ultimo.puerta)
    return frase("Entró", entroEn ?: ultimo?.cuando, puertaDeEntrada ?: ultimo?.puerta)
}

/** `GET access/events/:id/lookup?q=` → `{ tickets: [...] }`. */
internal fun parsePuertaBusqueda(raw: String): List<PuertaBoletoBuscado> {
    val arr: JSONArray = runCatching { JSONObject(raw).optJSONArray("tickets") }.getOrNull() ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val t = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = t.optStringOrNull("id") ?: return@mapNotNull null
        PuertaBoletoBuscado(
            id = id,
            codigo = t.optString("code"),
            titular = t.optStringOrNull("holderName") ?: t.optStringOrNull("buyerName"),
            correo = t.optStringOrNull("buyerEmail"),
            seccion = t.optStringOrNull("section"),
            fila = t.optStringOrNull("row"),
            asiento = t.optStringOrNull("seatNumber"),
            estado = t.optString("status"),
            tipo = t.optStringOrNull("ticketType"),
            nota = t.optStringOrNull("doorNote"),
            entroEn = t.optStringOrNull("enteredAt"),
            puertaDeEntrada = t.optStringOrNull("enteredGate"),
            ultimoMovimiento = t.optJSONObject("lastScan")?.let { m ->
                MovimientoDeBoleto(m.optString("action"), m.optStringOrNull("at"), m.optStringOrNull("gate"))
            },
        )
    }
}

// ───────────────────────── Llamadas ─────────────────────────

class PuertaApi(private val api: ApiClient) {

    /** Mismas funciones que vende la taquilla de la organización (`GET taquilla/events`). */
    suspend fun funciones(): List<PosFuncion> = funcionesParaHoy(parsePosFunciones(api.get("taquilla/events")))

    /** `zoneId` es la puerta que eligió quien escanea («mi puerta»): sin ella el API no puede decir PUERTA EQUIVOCADA. */
    suspend fun escanear(
        texto: String,
        eventId: String,
        modo: ModoPuerta,
        zoneId: String? = null,
        confirmarSinComprobar: Boolean = false,
    ): ResultadoPuerta {
        // El API (19-12-2026) rechaza un `ticketCode` que no sea texto o pase de 64 caracteres: no se manda y se dice en la puerta.
        if (!esPayloadQr(texto) && texto.trim().length > LARGO_MAXIMO_CODIGO_ESCRITO) return codigoEscritoInvalido()
        return escanearEnElServidor(texto, eventId, modo, zoneId, confirmarSinComprobar)
    }

    private suspend fun escanearEnElServidor(
        texto: String,
        eventId: String,
        modo: ModoPuerta,
        zoneId: String?,
        confirmarSinComprobar: Boolean,
    ): ResultadoPuerta =
        try {
            // Un 503 no se reintenta 4 veces con la fila esperando, y una conexión que se corta no se reenvía sola: el servidor pudo haber
            // marcado el boleto y el segundo envío saldría como «YA ENTRÓ». La puerta sigue con la lista del teléfono.
            val cuerpo = cuerpoDeEscaneo(texto, eventId, modo, zoneId, confirmarSinComprobar)
            interpretarEscaneo(api.post("access/scan", cuerpo, reintentar503 = false, sinReintentoDeRed = true))
        } catch (e: ApiException) {
            interpretarErrorEscaneo(e)
        } catch (e: java.io.IOException) {
            interpretarErrorEscaneo(e)
        }

    /**
     * Una página de la lista del evento para validar sin señal (hasta 2,000 boletos por página).
     * Se pide con `keys=1`: el día del evento y a la puerta de la organización dueña, cada entrada trae `k`, la
     * clave de firma del boleto (un secreto). `keys` de la primera página dice si vinieron y hasta cuándo valen.
     */
    suspend fun paginaDeLista(eventId: String, cursor: String?): PaginaManifiesto {
        val qs = StringBuilder("limit=2000&keys=1")
        if (!cursor.isNullOrBlank()) qs.append("&cursor=").append(urlSegura(cursor))
        val raw = api.get("access/events/${urlSegura(eventId)}/manifest?$qs")
        // Un JSON roto NO se propaga tal cual: el mensaje de `JSONException` trae el texto completo (y con él las claves).
        return try {
            parsePaginaManifiesto(raw)
        } catch (_: Exception) {
            throw IllegalStateException("La lista de la puerta llegó incompleta. Inténtalo de nuevo.")
        }
    }

    /** Manda al servidor lo escaneado sin señal. Un lote por llamada (máximo 500). */
    suspend fun sincronizar(lote: List<EscaneoLocal>): ResultadoSync =
        parseResultadoSync(api.post("access/scans/sync", cuerpoDeSincronizacion(lote)))

    suspend fun enVivo(eventId: String): PuertaEnVivo =
        parsePuertaEnVivo(api.get("access/events/${urlSegura(eventId)}/live"))

    suspend fun buscar(eventId: String, q: String): List<PuertaBoletoBuscado> =
        parsePuertaBusqueda(api.get("access/events/${urlSegura(eventId)}/lookup?q=${urlSegura(q.trim())}"))

    /** `GET access/events/:id/gates`: las puertas de la función para elegir «mi puerta». */
    suspend fun puertas(eventId: String): PuertasDelEvento =
        parsePuertas(api.get("access/events/${urlSegura(eventId)}/gates"))

    /** `POST access/events/:id/undo-entry { ticketId }`: el boleto vuelve a quedar sin usar. Nunca lanza: devuelve qué pasó. */
    suspend fun deshacerEntrada(eventId: String, ticketId: String, motivo: String? = null): ResultadoDeshacer =
        try {
            interpretarDeshacer(api.post("access/events/${urlSegura(eventId)}/undo-entry", cuerpoDeDeshacer(ticketId, motivo)))
        } catch (e: ApiException) {
            interpretarErrorDeshacer(e)
        } catch (e: java.io.IOException) {
            interpretarErrorDeshacer(e)
        }

    suspend fun admitirManual(
        eventId: String,
        ticketId: String,
        nombreConfirmado: String,
        modo: ModoPuerta,
        zoneId: String? = null,
    ): ResultadoPuerta =
        try {
            val cuerpo = JSONObject()
                .put("ticketId", ticketId)
                .put("confirmedName", nombreConfirmado.trim())
                .put("mode", modo.api)
                .put("channel", "MOBILE")
            if (!zoneId.isNullOrBlank()) cuerpo.put("zoneId", zoneId)
            // El API no devuelve el id del boleto en el pase, pero aquí ya se sabe: queda para deshacer la entrada.
            interpretarEscaneo(api.post("access/events/${urlSegura(eventId)}/manual-admit", cuerpo)).conTicketId(ticketId)
        } catch (e: ApiException) {
            interpretarErrorEscaneo(e)
        } catch (e: java.io.IOException) {
            interpretarErrorEscaneo(e)
        }
}

/** Pone el id del boleto a un pase que no lo trae (la admisión a mano ya lo sabe). */
internal fun ResultadoPuerta.conTicketId(id: String): ResultadoPuerta =
    if (this is ResultadoPuerta.Pase && ticketId == null) copy(ticketId = id) else this

// ───────────────────────── Mi puerta (P1) ─────────────────────────

/** Una puerta de la función (`gates[]` de `GET access/events/:id/gates`). */
data class PuertaDeEntrada(
    val id: String,
    val nombre: String,
    /** El letrero que usa la regla del evento; sin regla, el nombre. */
    val etiqueta: String,
    val capacidad: Int? = null,
    val zonas: List<String> = emptyList(),
    val tiposDeBoleto: List<String> = emptyList(),
    val secciones: List<String> = emptyList(),
) {
    val titulo: String get() = etiqueta.ifBlank { nombre }

    /** Para quien elige: qué boletos entran por ahí («Oro · Platino»); null si la puerta no tiene regla. */
    val reglaEnPalabras: String?
        get() = (zonas + secciones + tiposDeBoleto).filter { it.isNotBlank() }.distinct().joinToString(" · ").ifEmpty { null }
}

data class PuertasDelEvento(
    /** El evento tiene reglas por puerta: entonces mandar `zoneId` hace que el API rechace el boleto de otra puerta. */
    val hayReglas: Boolean,
    val puertas: List<PuertaDeEntrada>,
) {
    fun porId(id: String?): PuertaDeEntrada? = id?.let { i -> puertas.firstOrNull { it.id == i } }

    /** El nombre que se enseña de una puerta por su id (YA ENTRÓ dice por cuál puerta entró). */
    fun nombreDe(id: String?): String? = porId(id)?.titulo
}

private fun JSONObject.listaDeTextos(clave: String): List<String> {
    val a = optJSONArray(clave) ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.optString(it).trim().takeIf { t -> t.isNotEmpty() } }
}

/** `{ eventId, gateRules, gates:[{id,name,slug,capacity,label,allowedZones,allowedTicketTypes,allowedSections}] }`. */
internal fun parsePuertas(raw: String): PuertasDelEvento {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return PuertasDelEvento(false, emptyList())
    val arr = o.optJSONArray("gates") ?: JSONArray()
    val puertas = (0 until arr.length()).mapNotNull { i ->
        val g = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = g.optStringOrNull("id") ?: return@mapNotNull null
        val nombre = g.optStringOrNull("name") ?: g.optStringOrNull("label") ?: "Puerta"
        PuertaDeEntrada(
            id = id,
            nombre = nombre,
            etiqueta = g.optStringOrNull("label") ?: nombre,
            capacidad = if (g.has("capacity") && !g.isNull("capacity")) g.optInt("capacity") else null,
            zonas = g.listaDeTextos("allowedZones"),
            tiposDeBoleto = g.listaDeTextos("allowedTicketTypes"),
            secciones = g.listaDeTextos("allowedSections"),
        )
    }
    return PuertasDelEvento(o.optBoolean("gateRules", false), puertas)
}

/** La puerta que eligió esta persona; `id` null = «sin puerta» (se mandó a escanear sin zoneId). */
data class PuertaElegida(val id: String?, val nombre: String) {
    fun enLinea(): String = "${id.orEmpty()}\u001F$nombre"

    companion object {
        fun deLinea(linea: String?): PuertaElegida? {
            val p = linea?.split('\u001F') ?: return null
            if (p.size < 2 || p[1].isBlank()) return null
            return PuertaElegida(p[0].takeIf { it.isNotBlank() }, p[1])
        }

        val SinPuerta = PuertaElegida(null, "Sin puerta")
    }
}

/** Cuándo se pregunta «¿por qué puerta entras?». */
object ReglasMiPuerta {
    /** Con una sola puerta no hay nada que elegir: es esa. */
    fun automatica(p: PuertasDelEvento): PuertaElegida? =
        p.puertas.singleOrNull()?.let { PuertaElegida(it.id, it.titulo) }

    /** Con dos o más puertas y sin elegir, se pregunta una vez por función. */
    fun debePreguntar(p: PuertasDelEvento, guardada: PuertaElegida?): Boolean = guardada == null && p.puertas.size >= 2

    /**
     * Si el evento tiene reglas por puerta, no elegir deja pasar boletos de otra puerta sin avisar: la hoja no se puede omitir.
     * Sin reglas, elegir solo sirve para los conteos por puerta, y se puede dejar para después.
     */
    fun sePuedeOmitir(p: PuertasDelEvento): Boolean = !p.hayReglas

    /** Si la puerta guardada ya no existe en la lista (se quitó o cambió el recinto), se vuelve a preguntar. */
    fun vigente(p: PuertasDelEvento, guardada: PuertaElegida?): PuertaElegida? =
        when {
            guardada == null -> null
            guardada.id == null -> guardada
            p.puertas.isEmpty() -> guardada
            p.porId(guardada.id) != null -> guardada.copy(nombre = p.nombreDe(guardada.id) ?: guardada.nombre)
            else -> null
        }
}

// ───────────────────────── Deshacer (P4) ─────────────────────────

sealed class ResultadoDeshacer {
    /** El API deshizo la entrada: el boleto quedó `estado` (SOLD si era la primera entrada; USED si era un reingreso). */
    data class Hecho(val ticketId: String, val codigo: String?, val estado: String?, val eraReingreso: Boolean) : ResultadoDeshacer()

    /** El API dijo que no se puede (pasaron los 10 min, otra persona la marcó, ya se había deshecho): se dice con sus palabras. */
    data class NoSePuede(val mensaje: String) : ResultadoDeshacer()

    /** La falla no es del boleto (sin señal, sesión): se puede volver a intentar. */
    data class Aviso(val mensaje: String, val tipo: TipoErrorPersonal) : ResultadoDeshacer()
}

internal fun cuerpoDeDeshacer(ticketId: String, motivo: String? = null): JSONObject =
    JSONObject().put("ticketId", ticketId).also { o -> motivo?.trim()?.takeIf { it.isNotEmpty() }?.let { o.put("reason", it.take(200)) } }

/** `{ ok, ticketId, ticketCode, status, undone: 'ENTRY' | 'REENTRY' }`. */
internal fun interpretarDeshacer(raw: String): ResultadoDeshacer {
    val o = runCatching { JSONObject(raw) }.getOrNull()
        ?: return ResultadoDeshacer.Aviso("El servidor respondió algo raro. Revisa el boleto antes de seguir.", TipoErrorPersonal.OTRO)
    if (o.has("ok") && !o.optBoolean("ok", true)) {
        return ResultadoDeshacer.NoSePuede("No se pudo deshacer la entrada.")
    }
    return ResultadoDeshacer.Hecho(
        ticketId = o.optString("ticketId"),
        codigo = o.optStringOrNull("ticketCode"),
        estado = o.optStringOrNull("status"),
        eraReingreso = o.optString("undone").equals("REENTRY", ignoreCase = true),
    )
}

internal fun interpretarErrorDeshacer(e: Throwable): ResultadoDeshacer {
    if (e !is ApiException) {
        val err = errorParaPersonal(e)
        return ResultadoDeshacer.Aviso(err.mensaje, err.tipo)
    }
    val cuerpo = runCatching { JSONObject(e.body.orEmpty()) }.getOrNull()
    val mensaje = cuerpo?.optStringOrNull("message")?.takeIf { parecenEspanol(it) }
    return when {
        e.esSesionVencida -> ResultadoDeshacer.Aviso(MENSAJE_SESION_VENCIDA, TipoErrorPersonal.SESION_VENCIDA)
        e.esSinPermiso -> ResultadoDeshacer.NoSePuede(mensaje ?: "Solo quien marcó la entrada, o un administrador, puede deshacerla.")
        e.code == 404 -> ResultadoDeshacer.NoSePuede(mensaje ?: "No se encontró ese boleto en esta función.")
        e.code == 409 -> ResultadoDeshacer.NoSePuede(mensaje ?: "Ya no se puede deshacer esta entrada. Pide a un supervisor que la revise.")
        e.code == 0 || e.code == 429 || e.code >= 500 -> {
            val err = errorParaPersonal(e)
            ResultadoDeshacer.Aviso(err.mensaje + " No se deshizo nada.", err.tipo)
        }
        else -> ResultadoDeshacer.NoSePuede(mensaje ?: "No se pudo deshacer la entrada.")
    }
}

/**
 * Los boletos de una misma persona en la búsqueda manual (capataz r3, PU-G4): «Ana García Ruiz · 5 boletos · 2 ya
 * entraron · 3 sin usar». Con un grupo, el portero confirma la identificación UNA vez y deja pasar a todos los que
 * faltan (4 toques en vez de 15). Sin titular no se agrupa: cada boleto sin nombre es su propio grupo.
 */
data class GrupoDeBusqueda(val titular: String?, val correo: String?, val boletos: List<PuertaBoletoBuscado>) {
    val yaEntraron: Int get() = boletos.count { it.estado.uppercase() == "USED" }
    val sinUsar: Int get() = boletos.count { it.estado.uppercase() == "SOLD" }

    /** Los que pueden pasar en este modo (en Salida, los que ya entraron). */
    fun quePasan(modo: ModoPuerta): List<PuertaBoletoBuscado> = boletos.filter { it.puedePasar(modo) }

    /** «5 boletos · 2 ya entraron · 3 sin usar»: solo lo que tiene algo que decir. */
    val resumen: String
        get() = buildList {
            add(if (boletos.size == 1) "1 boleto" else "${boletos.size} boletos")
            if (yaEntraron > 0) add(if (yaEntraron == 1) "1 ya entró" else "$yaEntraron ya entraron")
            if (sinUsar > 0) add(if (sinUsar == 1) "1 sin usar" else "$sinUsar sin usar")
        }.joinToString(" · ")
}

/** Agrupa por titular y correo (sin distinguir mayúsculas), en el orden en que aparece cada persona. */
fun agruparPorTitular(lista: List<PuertaBoletoBuscado>): List<GrupoDeBusqueda> {
    val grupos = LinkedHashMap<String, MutableList<PuertaBoletoBuscado>>()
    lista.forEach { b ->
        val nombre = b.titular?.trim()?.lowercase().orEmpty()
        val clave = if (nombre.isEmpty()) "sin:${b.id}" else "$nombre|${b.correo?.trim()?.lowercase().orEmpty()}"
        grupos.getOrPut(clave) { mutableListOf() }.add(b)
    }
    return grupos.values.map { g -> GrupoDeBusqueda(g.first().titular, g.firstNotNullOfOrNull { it.correo }, g.toList()) }
}

/** Evento y modo de esta puerta: identificadores, no secretos. Por cuenta. */
class PuertaLocal(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_puerta", Context.MODE_PRIVATE)

    fun eventoElegido(userId: String): String? =
        prefs.getString("eventId:$userId", null)?.takeIf { it.isNotBlank() }

    fun guardarEvento(userId: String, eventId: String?) {
        prefs.edit().apply { if (eventId == null) remove("eventId:$userId") else putString("eventId:$userId", eventId) }.apply()
    }

    fun modo(userId: String): ModoPuerta =
        runCatching { ModoPuerta.valueOf(prefs.getString("modo:$userId", null) ?: "") }.getOrDefault(ModoPuerta.ENTRADA)

    fun guardarModo(userId: String, modo: ModoPuerta) {
        prefs.edit().putString("modo:$userId", modo.name).apply()
    }

    /** La función elegida con su nombre: así se sabe cuál es aunque no haya señal para pedir la lista de funciones. */
    fun funcionRecordada(userId: String): FuncionRecordada? = FuncionRecordada.deLinea(prefs.getString("funcion:$userId", null))

    fun guardarFuncionRecordada(userId: String, funcion: FuncionRecordada?) {
        prefs.edit().apply { if (funcion == null) remove("funcion:$userId") else putString("funcion:$userId", funcion.enLinea()) }.apply()
    }

    /** Las cifras de la sesión de esa función (escaneos, entradas, salidas, rechazos y el aforo conocido). */
    fun contadores(userId: String, eventId: String): ContadoresPuerta =
        ContadoresPuerta.deLinea(prefs.getString("cont:$userId:$eventId", null))

    fun guardarContadores(userId: String, eventId: String, c: ContadoresPuerta) {
        prefs.edit().putString("cont:$userId:$eventId", c.enLinea()).apply()
    }

    /** «Mi puerta» de esta persona en esta función (se pregunta una vez). */
    fun puertaElegida(userId: String, eventId: String): PuertaElegida? =
        PuertaElegida.deLinea(prefs.getString("puerta:$userId:$eventId", null))

    fun guardarPuertaElegida(userId: String, eventId: String, puerta: PuertaElegida?) {
        prefs.edit().apply { if (puerta == null) remove("puerta:$userId:$eventId") else putString("puerta:$userId:$eventId", puerta.enLinea()) }.apply()
    }

    /** Las puertas de la función tal como las dijo el API la última vez: sin señal se sigue sabiendo cuáles son. */
    fun puertasConocidas(userId: String, eventId: String): PuertasDelEvento? {
        val lineas = prefs.getString("puertas:$userId:$eventId", null)?.split('\n')?.filter { it.isNotBlank() } ?: return null
        if (lineas.isEmpty()) return null
        val puertas = lineas.drop(1).mapNotNull { l ->
            val p = l.split('\u001F')
            if (p.size < 3 || p[0].isBlank()) null else PuertaDeEntrada(p[0], p[1], p[2], p.getOrNull(3)?.toIntOrNull())
        }
        return PuertasDelEvento(lineas.first() == "R1", puertas)
    }

    fun guardarPuertasConocidas(userId: String, eventId: String, p: PuertasDelEvento) {
        val texto = (listOf(if (p.hayReglas) "R1" else "R0") + p.puertas.map { listOf(it.id, it.nombre, it.etiqueta, it.capacidad?.toString().orEmpty()).joinToString("\u001F") })
            .joinToString("\n")
        prefs.edit().putString("puertas:$userId:$eventId", texto).apply()
    }

    /** Teléfono de supervisión de este aparato (para «Llamar a supervisión»). Es de la persona que opera la puerta, no un secreto. */
    fun telefonoDeSupervision(userId: String): String? = prefs.getString("supervision:$userId", null)?.takeIf { it.isNotBlank() }

    fun guardarTelefonoDeSupervision(userId: String, telefono: String?) {
        prefs.edit().apply { if (telefono.isNullOrBlank()) remove("supervision:$userId") else putString("supervision:$userId", telefono.trim()) }.apply()
    }

    /** Eliminar la cuenta: la función, el modo, las cifras y la puerta que tenía esta persona. */
    fun olvidar(userId: String) {
        val editor = prefs.edit().remove("eventId:$userId").remove("modo:$userId").remove("funcion:$userId").remove("supervision:$userId")
        prefs.all.keys.filter {
            it.startsWith("cont:$userId:") || it.startsWith("puerta:$userId:") || it.startsWith("puertas:$userId:")
        }.forEach { editor.remove(it) }
        editor.apply()
    }
}
