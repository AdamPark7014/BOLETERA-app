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
    ) : ResultadoPuerta()

    /** El boleto NO pasa y se explica por qué, en palabras. */
    data class Rechazo(
        val titulo: String,
        val detalle: String,
        val consejo: String? = null,
        val codigo: String? = null,
        val yaEntro: Boolean = false,
        val sinRed: Boolean = false,
    ) : ResultadoPuerta()

    /** La falla no es del boleto (sin señal, sin permiso): se puede volver a intentar. */
    data class Aviso(val titulo: String, val detalle: String, val tipo: TipoErrorPersonal) : ResultadoPuerta()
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
    return ResultadoPuerta.Pase(accion, t.boletoDe())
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
        e.code == 401 -> ResultadoPuerta.Aviso("SESIÓN VENCIDA", MENSAJE_SESION_VENCIDA, TipoErrorPersonal.SESION_VENCIDA)
        e.code == 403 -> ResultadoPuerta.Aviso("SIN PERMISO", MENSAJE_SIN_PERMISO, TipoErrorPersonal.SIN_PERMISO)
        e.code == 0 || e.code == 503 || e.code == 429 || e.code >= 500 -> {
            val err = errorParaPersonal(e)
            ResultadoPuerta.Aviso("NO SE PUDO VALIDAR", err.mensaje + " El boleto no se marcó.", err.tipo)
        }
        codigo == "TICKET_ALREADY_SCANNED" || e.code == 409 -> {
            val cuando = haceCuanto(cuerpo?.optStringOrNull("firstScanAt"), ahoraMs)
            ResultadoPuerta.Rechazo(
                titulo = "YA ENTRÓ",
                detalle = if (cuando != null) "Este boleto ya se usó $cuando." else "Este boleto ya se usó.",
                consejo = "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                codigo = codigoBoleto,
                yaEntro = true,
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
            val puerta = cuerpo?.optStringOrNull("correctGateLabel")
            ResultadoPuerta.Rechazo(
                titulo = "PUERTA INCORRECTA",
                detalle = if (puerta != null) "Este boleto entra por la puerta $puerta." else "Este boleto entra por otra puerta.",
                consejo = "No se marcó como usado.",
                codigo = codigoBoleto,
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
internal fun cuerpoDeEscaneo(texto: String, eventId: String, modo: ModoPuerta): JSONObject {
    val limpio = texto.trim()
    val o = JSONObject()
    if (esPayloadQr(limpio)) o.put("qrPayload", limpio) else o.put("ticketCode", limpio)
    return o.put("eventId", eventId).put("mode", modo.api).put("channel", "MOBILE")
}

/**
 * La cámara lee el mismo QR muchas veces por segundo: el mismo código no se manda de nuevo
 * durante la ventana (3 s por omisión). Uno distinto pasa de inmediato.
 */
class AntirrebotePuerta(private val ventanaMs: Long = 3000) {
    private var codigo: String? = null
    private var desde = 0L

    fun permite(texto: String, ahoraMs: Long): Boolean {
        if (texto == codigo && ahoraMs - desde < ventanaMs) return false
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

data class PuertaPorPuerta(val nombre: String, val entraron: Int, val salieron: Int, val dentro: Int)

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
            )
        },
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
    val movimiento: String? get() = textoDeMovimiento(estado, entroEn, puertaDeEntrada, ultimoMovimiento)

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
 * «Entró a las 7:42 p. m. por Puerta Norte». Si el último movimiento fue una salida: «Salió a las 9:10 p. m. por Puerta Sur».
 * Solo habla de boletos que ya se usaron (`USED`); con un boleto sin usar no hay nada que contar.
 */
internal fun textoDeMovimiento(estado: String, entroEn: String?, puertaDeEntrada: String?, ultimo: MovimientoDeBoleto?): String? {
    if (!estado.equals("USED", ignoreCase = true)) return null
    fun frase(verbo: String, iso: String?, puerta: String?): String? {
        val hora = horaCorta(iso).takeIf { it.isNotBlank() }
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

    suspend fun escanear(texto: String, eventId: String, modo: ModoPuerta): ResultadoPuerta {
        // El API (19-12-2026) rechaza un `ticketCode` que no sea texto o pase de 64 caracteres: no se manda y se dice en la puerta.
        if (!esPayloadQr(texto) && texto.trim().length > LARGO_MAXIMO_CODIGO_ESCRITO) return codigoEscritoInvalido()
        return escanearEnElServidor(texto, eventId, modo)
    }

    private suspend fun escanearEnElServidor(texto: String, eventId: String, modo: ModoPuerta): ResultadoPuerta =
        try {
            interpretarEscaneo(api.post("access/scan", cuerpoDeEscaneo(texto, eventId, modo)))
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

    suspend fun admitirManual(
        eventId: String,
        ticketId: String,
        nombreConfirmado: String,
        modo: ModoPuerta,
    ): ResultadoPuerta =
        try {
            val cuerpo = JSONObject()
                .put("ticketId", ticketId)
                .put("confirmedName", nombreConfirmado.trim())
                .put("mode", modo.api)
                .put("channel", "MOBILE")
            interpretarEscaneo(api.post("access/events/${urlSegura(eventId)}/manual-admit", cuerpo))
        } catch (e: ApiException) {
            interpretarErrorEscaneo(e)
        } catch (e: java.io.IOException) {
            interpretarErrorEscaneo(e)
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

    /** Eliminar la cuenta: la función, el modo y las cifras que tenía esta persona. */
    fun olvidar(userId: String) {
        val editor = prefs.edit().remove("eventId:$userId").remove("modo:$userId").remove("funcion:$userId")
        prefs.all.keys.filter { it.startsWith("cont:$userId:") }.forEach { editor.remove(it) }
        editor.apply()
    }
}
