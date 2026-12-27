package mx.boletera.mobile.data

import mx.boletera.mobile.crypto.RotatingTicketCode
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Puerta SIN SEÑAL: la lista de boletos del evento se descarga al teléfono mientras hay red y, si la
 * señal cae, la puerta sigue validando ahí mismo; los escaneos hechos sin red se guardan en una cola
 * que se manda al servidor en cuanto vuelve la señal.
 *
 * QUÉ GARANTIZA LA VALIDACIÓN LOCAL (lo mismo que la taquilla web, apps/taquilla/lib/manifest.ts):
 *  - Pertenencia: el boleto estaba en la lista del evento al descargarla.
 *  - Boleto regalado o vendido ANTES de la descarga: la lista trae sus claves que ya no abren (`rk`) y el QR del dueño
 *    anterior se rechaza. Si cambió de dueño después de bajarla, el teléfono no lo sabe hasta volver a bajarla.
 *  - Estado al descargar (S sin usar, U ya usado) y duplicados en ESTE teléfono (entró, salió, volvió a entrar).
 *
 * QUÉ NO GARANTIZA (y la pantalla lo dice, no lo esconde):
 *  - La firma rotativa del QR, salvo el día del evento. El API entrega la clave por boleto (campo `k` de cada
 *    entrada, `?keys=1`) SOLO a la puerta de la organización dueña, el día de la función y mientras no esté
 *    cancelada (decisión de Adam, 13-12-2026). Con la clave, `ValidadorLocal` comprueba la firma del QR con
 *    `RotatingTicketCode.sign` (ventana actual y anterior). Sin ella, solo la lista.
 *    La clave es la credencial de entrada de ese boleto: vive solo en `noBackupFilesDir`, nunca se escribe en
 *    un registro, y se borra al cerrar la función, al vencer (`expiresAt`), al cerrar sesión o eliminar la cuenta
 *    (`MotivoBorrado`).
 *  - Cancelaciones o reembolsos posteriores a la descarga.
 *  - Duplicados de OTRA puerta que también esté sin señal: aparecen como «conflictos» al sincronizar.
 *  - El código escrito a mano: la lista lleva ids de boleto, no los códigos impresos.
 */

// ───────────────────────── Lista del evento ─────────────────────────

data class EntradaManifiesto(
    val id: String,
    /** true = ya estaba usado ('U') al descargar la lista. */
    val usado: Boolean,
    /** Huella del servidor: se conserva para conciliar, no se verifica aquí. */
    val huella: String,
    /** Clave de firma del boleto (`k`), solo el día del evento y a la puerta de la organización. Es un secreto. */
    val claveFirma: String? = null,
    /** Claves anteriores (`rk`) de un boleto que cambió de dueño: ya no abren, solo sirven para rechazar. */
    val revocadas: List<String> = emptyList(),
) {
    /** La clave nunca sale en un `toString` (ni en un registro de errores). */
    override fun toString() = "EntradaManifiesto(id=$id, usado=$usado, clave=${if (claveFirma != null) "•••" else "no"})"
}

/** `keys` de la respuesta del manifiesto (solo viene con `?keys=1`). */
data class ClavesManifiesto(
    /** Las entradas de esta página traen `k`. */
    val incluidas: Boolean,
    /** Cuándo vencen (`expiresAt`), en ms. Sin esto una clave no se guarda. */
    val vencenMs: Long?,
    /** `NOT_EVENT_DAY`, `EVENT_CANCELLED` u `OTHER_ORGANIZATION` cuando `incluidas` es falso. */
    val motivo: String?,
)

data class PaginaManifiesto(
    val eventId: String,
    val emitido: String?,
    val entradas: List<EntradaManifiesto>,
    val siguiente: String?,
    val firma: String,
    /** null = la respuesta no trae `keys` (API viejo o no se pidieron). */
    val claves: ClavesManifiesto? = null,
)

/**
 * `GET access/events/:id/manifest?keys=1` →
 * `{ v, eventId, issuedAt, entries:[{id,st,h,k?,rk?}], nextCursor, signature, keys:{included,expiresAt,reason?} }`.
 */
internal fun parsePaginaManifiesto(raw: String): PaginaManifiesto {
    val o = JSONObject(raw)
    val arr = o.optJSONArray("entries") ?: JSONArray()
    val entradas = (0 until arr.length()).mapNotNull { i ->
        val e = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = e.optStringOrNull("id") ?: return@mapNotNull null
        EntradaManifiesto(
            id = id,
            usado = e.optString("st").uppercase() == "U",
            huella = e.optString("h"),
            claveFirma = e.optStringOrNull("k"),
            revocadas = e.optJSONArray("rk")?.let { rk ->
                (0 until rk.length()).map { rk.optString(it) }.filter { it.isNotBlank() }
            }.orEmpty(),
        )
    }
    return PaginaManifiesto(
        eventId = o.optString("eventId"),
        emitido = o.optStringOrNull("issuedAt"),
        entradas = entradas,
        siguiente = o.optStringOrNull("nextCursor"),
        firma = o.optString("signature"),
        claves = o.optJSONObject("keys")?.let { k ->
            ClavesManifiesto(
                incluidas = k.optBoolean("included", false),
                vencenMs = milisDeIso(k.optStringOrNull("expiresAt")),
                motivo = k.optStringOrNull("reason"),
            )
        },
    )
}

/** Lo que se decide al terminar de bajar la lista: ¿se guardan las claves y hasta cuándo? */
data class DecisionClaves(
    val guardar: Boolean,
    val vencenMs: Long?,
    /** Por qué no hay claves (para el aviso de la puerta); null si las hay o el API no dijo. */
    val motivo: String?,
)

/**
 * Las claves solo se guardan si la PRIMERA página dijo `included` con un `expiresAt` que entendemos y que todavía
 * no pasa, y NINGUNA otra página lo contradijo. Si no, la lista se guarda sin ninguna `k` (aunque algunas
 * entradas la trajeran): una clave sin hora de borrado no se queda en el teléfono.
 */
fun decidirClaves(paginas: List<ClavesManifiesto?>, ahoraMs: Long): DecisionClaves {
    val primera = paginas.firstOrNull()
    if (primera == null || !primera.incluidas) {
        return DecisionClaves(false, null, primera?.motivo)
    }
    if (paginas.any { it == null || !it.incluidas }) {
        return DecisionClaves(false, null, paginas.firstOrNull { it != null && !it.incluidas }?.motivo)
    }
    val vence = primera.vencenMs
    if (vence == null || vence <= ahoraMs) return DecisionClaves(false, null, null)
    return DecisionClaves(true, vence, null)
}

/** El aviso discreto de la puerta cuando la lista bajó sin claves. null = no hay nada que decir. */
fun avisoDeClaves(motivo: String?): String? = when (motivo?.uppercase()) {
    "NOT_EVENT_DAY" -> "Las claves se descargan el día del evento."
    "EVENT_CANCELLED" -> "Esta función está cancelada: no se descargaron claves."
    "OTHER_ORGANIZATION" -> "Esta función es de otra organización: no se descargaron claves."
    else -> null
}

data class MetaManifiesto(
    val eventId: String,
    val emitido: String?,
    val descargadoMs: Long,
    val total: Int,
    val completo: Boolean,
    /** Cuándo hay que borrar la lista y sus claves (`expiresAt`). null = esta lista no trae claves. */
    val clavesVencenMs: Long? = null,
    /** Por qué la lista bajó sin claves (`reason` del API), para el aviso. */
    val sinClavesMotivo: String? = null,
) {
    val conClaves: Boolean get() = clavesVencenMs != null

    /** ¿Ya pasó la hora de borrar las claves? */
    fun clavesVencidas(ahoraMs: Long): Boolean = clavesVencenMs?.let { ahoraMs >= it } ?: false

    fun toJson(): String = JSONObject()
        .put("eventId", eventId)
        .put("emitido", emitido ?: JSONObject.NULL)
        .put("descargadoMs", descargadoMs)
        .put("total", total)
        .put("completo", completo)
        .put("clavesVencenMs", clavesVencenMs ?: JSONObject.NULL)
        .put("sinClavesMotivo", sinClavesMotivo ?: JSONObject.NULL)
        .toString()

    companion object {
        fun deJson(raw: String): MetaManifiesto? = runCatching {
            val o = JSONObject(raw)
            MetaManifiesto(
                eventId = o.getString("eventId"),
                emitido = o.optStringOrNull("emitido"),
                descargadoMs = o.optLong("descargadoMs", 0L),
                total = o.optInt("total", 0),
                completo = o.optBoolean("completo", false),
                clavesVencenMs = if (o.has("clavesVencenMs") && !o.isNull("clavesVencenMs")) o.getLong("clavesVencenMs") else null,
                sinClavesMotivo = o.optStringOrNull("sinClavesMotivo"),
            )
        }.getOrNull()
    }
}

/**
 * Cuánto esperar antes de volver a mirar el reloj para borrar las claves. Nunca más de un minuto: `delay` no
 * cuenta el tiempo con el teléfono dormido, así que se compara contra la hora real en tramos cortos.
 * 0 = ya venció.
 */
fun esperaHastaVencer(ahoraMs: Long, vencenMs: Long, tramoMaxMs: Long = 60_000L): Long =
    (vencenMs - ahoraMs).coerceIn(0L, tramoMaxMs)

// ───────────────────────── Escaneos hechos sin señal ─────────────────────────

/** Un escaneo validado en el teléfono. `ms` es la hora real del escaneo (el servidor la respeta al sincronizar). */
data class EscaneoLocal(
    val ms: Long,
    val ticketId: String,
    val modo: ModoPuerta,
    val zoneId: String? = null,
    /** Firma del QR leído: con ella el servidor reconoce, al sincronizar, el QR de quien ya no es el dueño. */
    val firma: String? = null,
    /** El personal de la puerta lo dejó pasar a mano. */
    val manual: Boolean = false,
    /** La firma se comprobó (con la clave) o lo comprobó el servidor: su repetido es «YA ENTRÓ». */
    val comprobado: Boolean = false,
) {
    /** Una línea: `ms|ticketId|E|zona|firma|marca` (M = dejado pasar a mano, V = comprobado). Los ids no llevan `|`. */
    fun enLinea(): String = "$ms|$ticketId|${if (modo == ModoPuerta.ENTRADA) "E" else "S"}|${zoneId.orEmpty()}" +
        (if (firma != null || manual || comprobado) "|${firma.orEmpty()}" else "") +
        (if (manual) "|M" else if (comprobado) "|V" else "")

    companion object {
        /** Lo que el servidor admitió con señal: va al registro (no a la cola) para que sin red se sepa que ya pasó. */
        fun conSenal(ticketId: String, accion: AccionPuerta, ms: Long, zoneId: String?): EscaneoLocal =
            EscaneoLocal(ms, ticketId, if (accion == AccionPuerta.SALIDA) ModoPuerta.SALIDA else ModoPuerta.ENTRADA, zoneId, comprobado = true)

        fun deLinea(linea: String): EscaneoLocal? {
            val p = linea.trim().split('|')
            if (p.size < 3) return null
            val ms = p[0].toLongOrNull() ?: return null
            if (p[1].isBlank()) return null
            val modo = when (p[2]) {
                "E" -> ModoPuerta.ENTRADA
                "S" -> ModoPuerta.SALIDA
                else -> return null
            }
            return EscaneoLocal(
                ms, p[1], modo,
                p.getOrNull(3)?.takeIf { it.isNotBlank() },
                p.getOrNull(4)?.takeIf { it.isNotBlank() },
                manual = p.getOrNull(5) == "M",
                comprobado = p.getOrNull(5) == "V",
            )
        }
    }
}

/** La forma de la firma que pone la app del comprador. */
private val FIRMA_V2 = Regex("v2\\.[0-9a-f]{32}")

private val ISO_UTC = ThreadLocal.withInitial {
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
}

internal fun isoDeMs(ms: Long): String = ISO_UTC.get()!!.format(java.util.Date(ms))

/** Cuerpo de `POST access/scans/sync` para un lote (máximo 500 por llamada: el servidor lo exige). */
internal fun cuerpoDeSincronizacion(lote: List<EscaneoLocal>): JSONObject {
    val arr = JSONArray()
    lote.forEach { e ->
        val o = JSONObject()
            .put("ticketId", e.ticketId)
            .put("scannedAt", isoDeMs(e.ms))
            .put("mode", e.modo.api)
        e.zoneId?.let { o.put("zoneId", it) }
        e.firma?.let { o.put("signature", it) }
        if (e.manual) o.put("manual", true)
        arr.put(o)
    }
    return JSONObject().put("channel", "MOBILE").put("scans", arr)
}

const val LOTE_MAXIMO_SYNC = 500

internal fun partirEnLotes(cola: List<EscaneoLocal>, tamano: Int = LOTE_MAXIMO_SYNC): List<List<EscaneoLocal>> =
    cola.chunked(tamano.coerceAtLeast(1))

/** Un boleto escaneado también en otra puerta mientras había corte: se enseña para que supervisión lo revise. */
data class ConflictoSync(val ticketId: String, val primerEscaneo: String?, val primerEscaneoPor: String?)

data class ResultadoSync(val aceptados: Int, val conflictos: List<ConflictoSync>, val rechazados: Int)

/** `{ received, accepted:[...], conflicts:[...], rejected:[...] }`. */
internal fun parseResultadoSync(raw: String): ResultadoSync {
    val o = JSONObject(raw)
    val conf = o.optJSONArray("conflicts") ?: JSONArray()
    return ResultadoSync(
        aceptados = o.optJSONArray("accepted")?.length() ?: 0,
        conflictos = (0 until conf.length()).mapNotNull { i ->
            val c = conf.optJSONObject(i) ?: return@mapNotNull null
            ConflictoSync(
                ticketId = c.optString("ticketId"),
                primerEscaneo = c.optStringOrNull("firstScanAt"),
                primerEscaneoPor = c.optStringOrNull("firstScanBy"),
            )
        },
        rechazados = o.optJSONArray("rejected")?.length() ?: 0,
    )
}

// ───────────────────────── Validación en el teléfono ─────────────────────────

/** Lo que dice el QR leído: `{"v":2,"t":<boleto>,"e":<evento>,"s":"v2.<firma>"}`. */
data class QrLeido(val ticketId: String, val eventId: String, val firma: String)

internal fun leerQr(texto: String): QrLeido? {
    if (!esPayloadQr(texto)) return null
    val o = runCatching { JSONObject(texto.trim()) }.getOrNull() ?: return null
    val t = o.optStringOrNull("t") ?: return null
    val e = o.optStringOrNull("e") ?: return null
    return QrLeido(t, e, o.optString("s"))
}

/** Resultado de validar en el teléfono; `escaneo` es lo que hay que guardar en la cola (null si no pasó). */
data class ValidacionLocal(val resultado: ResultadoPuerta, val escaneo: EscaneoLocal?)

/**
 * Valida un QR contra la lista descargada y contra lo que ya se escaneó en este teléfono.
 * No toca archivos ni red: el que lo usa guarda `escaneo` en la cola.
 */
class ValidadorLocal(
    private val eventId: String,
    private val lista: Map<String, EntradaManifiesto>,
    /** La puerta por omisión de los escaneos; `validar` puede pasar otra (la que la persona eligió después de abrir la función). */
    private val zoneId: String? = null,
    /** Cuándo se descargó esta lista (ms): el PASE sin señal dice «lista de las 18:42». */
    private val listaMs: Long? = null,
) {
    /** Último escaneo local de cada boleto (el que manda sobre el estado de la lista). */
    private val ultimo = HashMap<String, EscaneoLocal>()

    fun aplicar(previos: List<EscaneoLocal>) {
        previos.sortedBy { it.ms }.forEach { ultimo[it.ticketId] = it }
    }

    val tamano: Int get() = lista.size

    /**
     * Deshacer una entrada que todavía no llegó al servidor: el boleto vuelve a lo que decía lo último que quedó anotado
     * (`ultimoRestante`, o la lista si no queda nada). La cola y el registro del disco los arregla `AlmacenSinRed.quitarUltimaEntrada`.
     */
    fun restaurar(ticketId: String, ultimoRestante: EscaneoLocal?) {
        if (ultimoRestante == null) ultimo.remove(ticketId) else ultimo[ticketId] = ultimoRestante
    }

    /** `puertaId` es la puerta elegida: queda anotada en el escaneo y viaja al servidor al sincronizar (`scans/sync` acepta `zoneId`). */
    fun validar(texto: String, modo: ModoPuerta, ahoraMs: Long, puertaId: String? = zoneId): ValidacionLocal {
        val qr = leerQr(texto)
            ?: return ValidacionLocal(
                ResultadoPuerta.Aviso(
                    "SIN SEÑAL",
                    "Sin señal solo se pueden validar boletos con QR. El código escrito se valida cuando regrese la señal.",
                    TipoErrorPersonal.SIN_SENAL,
                ),
                null,
            )
        if (qr.eventId != eventId) {
            return ValidacionLocal(
                ResultadoPuerta.Rechazo(
                    titulo = "OTRA FUNCIÓN",
                    detalle = "Este boleto es de otra función.",
                    consejo = "No se marcó como usado. Indica al portador su fecha o su puerta.",
                    codigo = qr.ticketId,
                    sinRed = true,
                ),
                null,
            )
        }
        val entrada = lista[qr.ticketId]
            ?: return ValidacionLocal(
                ResultadoPuerta.Rechazo(
                    titulo = "NO ESTÁ EN LA LISTA",
                    detalle = "Este boleto no está en la lista del ${Aparato.nombre}.",
                    consejo = "Puede ser una compra posterior a la descarga o un QR falso. Revisa con supervisión.",
                    codigo = qr.ticketId,
                    sinRed = true,
                ),
                null,
            )

        // ¿Lo firmó la clave vigente? null = la lista no la trae y aquí no se puede saber.
        val vigente = entrada.claveFirma?.let { firmaCorrecta(it, qr, ahoraMs) }

        // El QR de quien regaló o vendió el boleto: se reconoce aunque la lista no traiga la clave vigente. De un boleto
        // que cambió de dueño tampoco pasa un QR sin firma. Con la firma vigente correcta no hace falta buscar.
        if (entrada.revocadas.isNotEmpty() && vigente != true &&
            (!FIRMA_V2.matches(qr.firma) || firmaRevocada(entrada.revocadas, qr, ahoraMs))
        ) {
            return ValidacionLocal(
                ResultadoPuerta.Rechazo(
                    titulo = "BOLETO TRANSFERIDO",
                    detalle = "Este código es de antes de que el boleto cambiara de dueño.",
                    consejo = "No se marcó como usado. Entra quien lo recibió, con el boleto abierto en su app.",
                    codigo = qr.ticketId,
                    sinRed = true,
                ),
                null,
            )
        }
        // La firma que viaja al servidor con el escaneo (solo si tiene la forma de una firma).
        val firma = qr.firma.takeIf { it.length <= 64 && '|' !in it && it.isNotBlank() }

        // Si la lista trae la clave de firma del boleto, la firma del QR sí se comprueba aquí.
        if (vigente == false) {
            return ValidacionLocal(
                ResultadoPuerta.Rechazo(
                    titulo = "QR VENCIDO O FALSO",
                    detalle = "El código venció o fue alterado.",
                    consejo = "Pide que abra su boleto de nuevo en su app.",
                    codigo = qr.ticketId,
                    sinRed = true,
                ),
                null,
            )
        }
        val firmaVerificada = vigente == true

        val previo = ultimo[qr.ticketId]
        // ¿Está dentro? Lo escaneado aquí manda; si no hay nada, lo que decía la lista.
        val estaDentro = when {
            previo != null -> previo.modo == ModoPuerta.ENTRADA
            else -> entrada.usado
        }
        val yaSalioAqui = previo != null && previo.modo == ModoPuerta.SALIDA

        return when (modo) {
            ModoPuerta.ENTRADA -> {
                // Si la primera pasada fue sin comprobar (pudo ser un QR falso), el repetido no se rechaza solo; y sin la clave,
                // un boleto que cambió de dueño no pasa solo. Decide una persona.
                // Una lista que ya lo trae usado manda sobre lo anotado aquí sin comprobar (igual que en la web).
                if (previo != null && previo.modo == ModoPuerta.ENTRADA && !previo.comprobado && !entrada.usado) {
                    ValidacionLocal(repetidoSinComprobar(qr.ticketId, previo, firma, ahoraMs), null)
                } else if (vigente == null && previo == null && !entrada.usado && entrada.revocadas.isNotEmpty()) {
                    ValidacionLocal(
                        ResultadoPuerta.Rechazo(
                            titulo = "SIN COMPROBAR",
                            detalle = "Este boleto cambió de dueño. Revisa su app o espera la red.",
                            consejo = "No ha entrado. Solo si lo ves en su app, déjalo pasar a mano.",
                            codigo = qr.ticketId,
                            sinRed = true,
                            decidir = DecisionPersonal.SinRed(qr.ticketId, firma),
                        ),
                        null,
                    )
                } else if (estaDentro) {
                    ValidacionLocal(
                        ResultadoPuerta.Rechazo(
                            titulo = "YA ENTRÓ",
                            detalle = if (previo != null) {
                                "Este boleto ya entró ${haceCuanto(isoDeMs(previo.ms), ahoraMs) ?: "hace un momento"}, en este ${Aparato.nombre}."
                            } else {
                                "Este boleto ya estaba usado al descargar la lista."
                            },
                            consejo = "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                            codigo = qr.ticketId,
                            yaEntro = true,
                            sinRed = true,
                            // Cuándo y por dónde: solo se sabe si entró en este teléfono; lo que decía la lista no trae la hora.
                            primerEscaneoIso = previo?.let { isoDeMs(it.ms) },
                            primeraPuertaId = previo?.zoneId,
                        ),
                        null,
                    )
                } else {
                    val e = EscaneoLocal(ahoraMs, qr.ticketId, ModoPuerta.ENTRADA, puertaId, firma, comprobado = firmaVerificada)
                    ultimo[qr.ticketId] = e
                    ValidacionLocal(
                        ResultadoPuerta.Pase(
                            if (yaSalioAqui) AccionPuerta.REINGRESO else AccionPuerta.ENTRADA,
                            boletoSinDatos(qr.ticketId),
                            sinRed = true,
                            firmaVerificada = firmaVerificada,
                            listaMs = listaMs,
                            ticketId = qr.ticketId,
                        ),
                        e,
                    )
                }
            }
            ModoPuerta.SALIDA -> {
                if (!estaDentro) {
                    ValidacionLocal(
                        ResultadoPuerta.Rechazo(
                            titulo = "NO ESTÁ DENTRO",
                            detalle = "Este boleto no está dentro del recinto, no se puede registrar su salida.",
                            codigo = qr.ticketId,
                            sinRed = true,
                        ),
                        null,
                    )
                } else {
                    val e = EscaneoLocal(ahoraMs, qr.ticketId, ModoPuerta.SALIDA, puertaId, firma, comprobado = firmaVerificada)
                    ultimo[qr.ticketId] = e
                    ValidacionLocal(
                        ResultadoPuerta.Pase(
                            AccionPuerta.SALIDA,
                            boletoSinDatos(qr.ticketId),
                            sinRed = true,
                            firmaVerificada = firmaVerificada,
                            listaMs = listaMs,
                            ticketId = qr.ticketId,
                        ),
                        e,
                    )
                }
            }
        }
    }

    private fun repetidoSinComprobar(ticketId: String, previo: EscaneoLocal, firma: String?, ahoraMs: Long): ResultadoPuerta {
        val cuando = haceCuanto(isoDeMs(previo.ms), ahoraMs) ?: "hace un momento"
        return ResultadoPuerta.Rechazo(
            titulo = if (previo.manual) "YA SE DEJÓ PASAR A MANO" else "REVISA",
            detalle = if (previo.manual) {
                "Se dejó pasar a mano $cuando, en este ${Aparato.nombre}."
            } else {
                "Ya entró una vez sin comprobar, $cuando. Revisa al cliente y decide."
            },
            consejo = if (previo.manual) "Llama a supervisión." else "No se ha vuelto a marcar.",
            codigo = ticketId,
            yaEntro = true,
            sinRed = true,
            primerEscaneoIso = isoDeMs(previo.ms),
            primeraPuertaId = previo.zoneId,
            decidir = if (previo.manual) null else DecisionPersonal.SinRed(ticketId, firma),
        )
    }

    /** «Dejar pasar a mano», ya confirmado: queda anotado con hora y puerta; el nombre lo pone la sesión al sincronizar. */
    fun dejarPasar(ticketId: String, firma: String?, ahoraMs: Long, puertaId: String? = zoneId): ValidacionLocal {
        val e = EscaneoLocal(ahoraMs, ticketId, ModoPuerta.ENTRADA, puertaId, firma, manual = true)
        ultimo[ticketId] = e
        return ValidacionLocal(
            ResultadoPuerta.Pase(
                AccionPuerta.ENTRADA,
                boletoSinDatos(ticketId),
                sinRed = true,
                listaMs = listaMs,
                ticketId = ticketId,
                aMano = true,
            ),
            e,
        )
    }

    /** La firma del QR vale en la ventana de 15 s actual y en la anterior (igual que el servidor). */
    private fun firmaCorrecta(clave: String, qr: QrLeido, ahoraMs: Long): Boolean {
        val dada = qr.firma.removePrefix("v2.")
        val ventana = RotatingTicketCode.windowAt(ahoraMs)
        return listOf(ventana, ventana - 1).any { w ->
            runCatching { RotatingTicketCode.sign(clave, qr.ticketId, qr.eventId, w) }.getOrNull() == dada
        }
    }

    /** Una hora hacia atrás (capturas) y dos minutos adelante, como el servidor. */
    private fun firmaRevocada(claves: List<String>, qr: QrLeido, ahoraMs: Long): Boolean {
        val dada = qr.firma.removePrefix("v2.")
        if (dada.length != 32) return false
        val ventana = RotatingTicketCode.windowAt(ahoraMs)
        return claves.any { clave ->
            // Un día hacia atrás (capturas) y dos minutos adelante, como el servidor.
            (ventana + 8 downTo ventana - 5760).any { w ->
                runCatching { RotatingTicketCode.sign(clave, qr.ticketId, qr.eventId, w) }.getOrNull() == dada
            }
        }
    }

    /** Sin señal no hay nombre ni asiento: solo se sabe el id del boleto, escrito en el formato legible `BT-XXXXXX`. */
    private fun boletoSinDatos(ticketId: String) = PuertaBoleto(
        codigo = codigoLegible(ticketId),
        seccion = null,
        fila = null,
        asiento = null,
        funcion = null,
        titular = null,
        tipo = null,
        tipoComprador = null,
        nota = null,
    )
}

// ───────────────────────── Archivos en el teléfono ─────────────────────────

/** Por qué se borra la lista (y con ella las claves) de una función. */
enum class MotivoBorrado {
    /** La persona cerró la función (cambiar de función). Antes se manda la cola al servidor. */
    CERRAR_FUNCION,

    /** Llegó la hora `expiresAt` de las claves. */
    VENCIMIENTO,
    CERRAR_SESION,

    /** Se eliminó la cuenta: se va TODO, también lo que no se alcanzó a sincronizar (ya no hay a quién mandarlo). */
    ELIMINAR_CUENTA,

    /** Se eligió o se descargó OTRA función. */
    OTRA_FUNCION,

    /** Llegó una descarga nueva sin claves: la lista anterior (con claves) no se queda. */
    DESCARGA_SIN_CLAVES,
}

/** Archivos de la lista y de las claves de una función: `k` solo vive en `lista.txt` (y en su temporal). */
private val ARCHIVOS_DE_LISTA = setOf("lista.txt", "lista.tmp", "meta.json")

/**
 * Qué archivos se borran. La lista y las claves SIEMPRE. `cola.log` y `registro.log` (los escaneos hechos sin
 * señal y quién está dentro) solo si la cola ya se sincronizó: si no, siguen ahí hasta que lleguen al servidor.
 * Con la cuenta eliminada se va todo.
 */
fun archivosPorBorrar(motivo: MotivoBorrado, colaSincronizada: Boolean): Set<String> = when {
    motivo == MotivoBorrado.ELIMINAR_CUENTA -> ARCHIVOS_DE_LISTA + setOf("cola.log", "registro.log", "conflictos.log")
    colaSincronizada -> ARCHIVOS_DE_LISTA + setOf("cola.log", "registro.log")
    else -> ARCHIVOS_DE_LISTA
}

/**
 * Lo del registro que una lista nueva todavía no refleja y por eso no se olvida: las salidas (la lista solo dice
 * usado o no), lo que entró sin comprobar o a mano (no queda usado en el servidor) y lo admitido mientras bajaba.
 */
fun registroQueSigueValiendo(
    registro: List<EscaneoLocal>,
    lista: Map<String, EntradaManifiesto>,
    inicioDescargaMs: Long,
): List<EscaneoLocal> {
    val ultimo = registro.associateBy { it.ticketId }
    val siguen = ultimo.values.filter { e ->
        val boleto = lista[e.ticketId] ?: return@filter false
        e.modo == ModoPuerta.SALIDA || (!boleto.usado && (!e.comprobado || e.ms >= inicioDescargaMs))
    }.mapTo(HashSet()) { it.ticketId }
    return registro.filter { it.ticketId in siguen }
}

/**
 * Lista y cola de una función, en archivos de texto del almacenamiento privado de la app
 * (`noBackupFilesDir`: no entra en copias de seguridad ni en la transferencia a otro teléfono).
 * Se escribe a un archivo temporal y se renombra: un corte de luz no deja una lista a medias.
 * Leer nunca crea carpetas; borrar deja la carpeta limpia si se queda vacía.
 */
class AlmacenSinRed(private val carpeta: File) {

    private companion object {
        /**
         * Un solo candado para todas las instancias: la pantalla y la descarga de la lista crean cada una la suya, y
         * `@Synchronized` (candado por instancia) dejaba que reescribir el registro pisara lo anotado mientras tanto.
         */
        val CANDADO = Any()
    }

    private fun archivo(nombre: String) = File(carpeta, nombre).also { carpeta.mkdirs() }

    private fun existente(nombre: String) = File(carpeta, nombre)

    /**
     * Guarda la lista. Las claves (`k`) solo se escriben si `meta` trae su hora de vencimiento: una clave sin hora
     * de borrado no se guarda. Si algo falla a medias, el temporal (que puede tener claves) no se queda.
     */
    fun guardarLista(entradas: Sequence<EntradaManifiesto>, meta: MetaManifiesto) {
        val tmp = archivo("lista.tmp")
        try {
            tmp.bufferedWriter().use { w ->
                entradas.forEach { e ->
                    w.write("${e.id}|${if (e.usado) "U" else "S"}|${e.huella}")
                    val clave = e.claveFirma?.takeIf { meta.conClaves }
                    if (clave != null || e.revocadas.isNotEmpty()) w.write("|${clave.orEmpty()}")
                    if (e.revocadas.isNotEmpty()) w.write("|${e.revocadas.joinToString(",")}")
                    w.newLine()
                }
            }
            // El vencimiento queda escrito ANTES de que la lista con claves esté en su lugar: un corte a medias
            // nunca deja claves sin hora de borrado.
            val metaTmp = archivo("meta.tmp")
            metaTmp.writeText(meta.toJson())
            val destinoMeta = archivo("meta.json")
            if (destinoMeta.exists()) destinoMeta.delete()
            metaTmp.renameTo(destinoMeta)
            val destino = archivo("lista.txt")
            if (destino.exists()) destino.delete()
            tmp.renameTo(destino)
        } catch (e: Throwable) {
            tmp.delete()
            File(carpeta, "meta.tmp").delete()
            throw e
        }
    }

    fun meta(): MetaManifiesto? = existente("meta.json").takeIf { it.exists() }?.readText()?.let(MetaManifiesto::deJson)

    fun cargarLista(): Map<String, EntradaManifiesto> {
        val f = existente("lista.txt")
        if (!f.exists()) return emptyMap()
        val mapa = HashMap<String, EntradaManifiesto>()
        f.bufferedReader().useLines { lineas ->
            lineas.forEach { l ->
                val p = l.split('|')
                if (p.size >= 2 && p[0].isNotBlank()) {
                    mapa[p[0]] = EntradaManifiesto(
                        p[0], p[1] == "U", p.getOrNull(2).orEmpty(), p.getOrNull(3)?.takeIf { it.isNotBlank() },
                        p.getOrNull(4)?.split(',')?.filter { it.isNotBlank() }.orEmpty(),
                    )
                }
            }
        }
        return mapa
    }

    /** ¿Hay una lista guardada? */
    fun hayLista(): Boolean = existente("lista.txt").exists()

    /**
     * Borra la lista y las claves por `motivo`, y devuelve qué archivos quitó. `cola.log` y `registro.log` se
     * quitan solo si la cola ya está vacía (ver `archivosPorBorrar`).
     */
    fun borrar(motivo: MotivoBorrado): Set<String> = synchronized(CANDADO) {
        val quitar = archivosPorBorrar(motivo, colaSincronizada = cola().isEmpty())
        val quitados = quitar.filter { File(carpeta, it).delete() }.toSet()
        // Una carpeta que quedó vacía no se deja (ni la de la función ni sus archivos temporales sueltos).
        File(carpeta, "meta.tmp").delete()
        if (carpeta.isDirectory && carpeta.list().isNullOrEmpty()) carpeta.delete()
        quitados
    }

    /**
     * Revisa lo guardado y borra lo que no debe quedarse: claves vencidas, o una lista sin su `meta.json`
     * (no se sabría cuándo borrarla). Devuelve true si borró.
     */
    fun sanear(ahoraMs: Long): Boolean {
        if (!hayLista() && !existente("lista.tmp").exists()) return false
        val m = meta()
        val sobra = m == null || m.clavesVencidas(ahoraMs)
        if (!sobra) return false
        borrar(if (m == null) MotivoBorrado.CERRAR_SESION else MotivoBorrado.VENCIMIENTO)
        return true
    }

    /** Guarda un escaneo en el registro (para recordar quién está dentro) y en la cola (para mandarlo al servidor). */
    fun anotar(e: EscaneoLocal) {
        synchronized(CANDADO) {
            archivo("registro.log").appendText(e.enLinea() + "\n")
            archivo("cola.log").appendText(e.enLinea() + "\n")
        }
    }

    /** Con el candado: nunca se lee a media reescritura (deshacer e instalar lista vacían el archivo antes de escribirlo). */
    fun registro(): List<EscaneoLocal> = synchronized(CANDADO) { leerLineas("registro.log") }

    /** Lo admitido con señal: solo se recuerda, el servidor ya lo tiene. */
    fun anotarSoloRegistro(e: EscaneoLocal) {
        synchronized(CANDADO) { archivo("registro.log").appendText(e.enLinea() + "\n") }
    }

    /** Se deshizo en el servidor: ese boleto ya no cuenta como «dentro» en este teléfono. */
    fun olvidarEntrada(ticketId: String) {
        synchronized(CANDADO) {
            val todas = registro()
            val i = todas.indexOfLast { it.ticketId == ticketId && it.modo == ModoPuerta.ENTRADA }
            if (i < 0) return
            val resto = todas.filterIndexed { j, _ -> j != i }
            val f = existente("registro.log")
            if (resto.isEmpty()) f.delete() else f.writeText(resto.joinToString("\n", postfix = "\n") { it.enLinea() })
        }
    }

    fun cola(): List<EscaneoLocal> = leerLineas("cola.log")

    /** Quita de la cola los primeros `n` escaneos (los que el servidor ya recibió). */
    fun quitarDeCola(n: Int) {
        synchronized(CANDADO) {
            val resto = cola().drop(n)
            val f = existente("cola.log")
            if (resto.isEmpty()) f.delete() else f.writeText(resto.joinToString("\n", postfix = "\n") { it.enLinea() })
        }
    }

    /**
     * Deshacer una entrada hecha sin señal que todavía no se envió: se quita de la cola y del registro la ÚLTIMA entrada de ese
     * boleto. Devuelve true si estaba en la cola; si ya se envió (o no hay), hay que deshacerla en el servidor.
     */
    fun quitarUltimaEntrada(ticketId: String): Boolean = synchronized(CANDADO) {
        fun sinLaUltima(nombre: String): Boolean {
            val todas = leerLineas(nombre)
            val i = todas.indexOfLast { it.ticketId == ticketId && it.modo == ModoPuerta.ENTRADA }
            if (i < 0) return false
            val resto = todas.filterIndexed { j, _ -> j != i }
            val f = existente(nombre)
            if (resto.isEmpty()) f.delete() else f.writeText(resto.joinToString("\n", postfix = "\n") { it.enLinea() })
            return true
        }
        val enCola = sinLaUltima("cola.log")
        if (enCola) sinLaUltima("registro.log")
        enCola
    }

    /**
     * Instala una lista recién bajada y devuelve el registro que sigue valiendo (ver `registroQueSigueValiendo`).
     * Una descarga sin claves no deja en pie la lista anterior, que pudo traerlas.
     */
    fun instalarLista(entradas: List<EntradaManifiesto>, meta: MetaManifiesto, conClaves: Boolean, inicioDescargaMs: Long): List<EscaneoLocal> = synchronized(CANDADO) {
        // Se lee antes de borrar: una descarga sin claves se lleva el archivo del registro si no hay cola.
        val siguen = registroQueSigueValiendo(registro(), entradas.associateBy { it.id }, inicioDescargaMs)
        if (!conClaves) borrar(MotivoBorrado.DESCARGA_SIN_CLAVES)
        guardarLista(entradas.asSequence(), meta)
        val f = archivo("registro.log")
        if (siguen.isEmpty()) f.delete() else f.writeText(siguen.joinToString("\n", postfix = "\n") { it.enLinea() })
        siguen
    }

    fun anotarConflictos(conflictos: List<ConflictoSync>) {
        if (conflictos.isEmpty()) return
        val f = archivo("conflictos.log")
        f.appendText(conflictos.joinToString("") { "${it.ticketId}|${it.primerEscaneo.orEmpty()}|${it.primerEscaneoPor.orEmpty()}\n" })
    }

    fun conflictos(): List<ConflictoSync> {
        val f = existente("conflictos.log")
        if (!f.exists()) return emptyList()
        return f.readLines().mapNotNull { l ->
            val p = l.split('|')
            if (p[0].isBlank()) null else ConflictoSync(p[0], p.getOrNull(1)?.takeIf { it.isNotBlank() }, p.getOrNull(2)?.takeIf { it.isNotBlank() })
        }
    }

    fun limpiarConflictos() {
        existente("conflictos.log").delete()
    }

    private fun leerLineas(nombre: String): List<EscaneoLocal> {
        val f = existente(nombre)
        if (!f.exists()) return emptyList()
        return f.readLines().mapNotNull(EscaneoLocal::deLinea)
    }
}

/**
 * Lo que se borra fuera de una función concreta: todas las carpetas `raíz/<usuario>/<función>`.
 * La raíz es `noBackupFilesDir/puerta-sinred`.
 */
object BorradoPuerta {
    const val CARPETA = "puerta-sinred"

    fun raiz(base: File): File = File(base, CARPETA)

    /** Las carpetas de función de un usuario (o de todos si `usuario` es null). */
    private fun funciones(raiz: File, usuario: String?): List<File> {
        val usuarios = if (usuario != null) listOf(File(raiz, usuario)) else raiz.listFiles()?.toList().orEmpty()
        return usuarios.filter { it.isDirectory }.flatMap { u -> u.listFiles()?.filter { it.isDirectory }.orEmpty() }
    }

    /**
     * Al abrir la app y al reanudar: borra las claves vencidas de CUALQUIER usuario y las listas que quedaron sin
     * `meta.json`. Devuelve cuántas funciones limpió.
     */
    fun barrerVencidas(raiz: File, ahoraMs: Long): Int =
        funciones(raiz, null).count { AlmacenSinRed(it).sanear(ahoraMs) }

    /** Cerrar sesión: la lista y las claves de todas las funciones de ese usuario (la cola sin sincronizar se queda). */
    fun cerrarSesion(raiz: File, usuario: String?) {
        if (usuario == null) return
        funciones(raiz, usuario).forEach { AlmacenSinRed(it).borrar(MotivoBorrado.CERRAR_SESION) }
    }

    /** Eliminar la cuenta: la carpeta completa del usuario. */
    fun eliminarCuenta(raiz: File, usuario: String?) {
        if (usuario.isNullOrBlank()) return
        File(raiz, usuario).deleteRecursively()
    }
}

/** Cifras con coma de millar: 12345 → «12,345». */
fun miles(n: Int): String = String.format(Locale.US, "%,d", n)
