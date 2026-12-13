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
 *  - Estado al descargar (S sin usar, U ya usado) y duplicados en ESTE teléfono (entró, salió, volvió a entrar).
 *
 * QUÉ NO GARANTIZA (y la pantalla lo dice, no lo esconde):
 *  - La firma rotativa del QR. La lista del servidor trae id, estado y una huella, pero NO la clave por boleto
 *    con la que se firma el QR (el secreto maestro no sale del servidor). Si algún día la lista trae esa clave
 *    (campo `k` de cada entrada), `ValidadorLocal` ya la usa con `RotatingTicketCode.sign` (ventana actual y
 *    anterior) y entonces SÍ se verifica la firma sin red. Es una decisión de seguridad de Adam: ver informe.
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
    /** Clave de firma del boleto, si el servidor algún día la entrega (hoy no). */
    val claveFirma: String? = null,
)

data class PaginaManifiesto(
    val eventId: String,
    val emitido: String?,
    val entradas: List<EntradaManifiesto>,
    val siguiente: String?,
    val firma: String,
)

/** `GET access/events/:id/manifest` → `{ v, eventId, issuedAt, entries:[{id,st,h,k?}], nextCursor, signature }`. */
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
        )
    }
    return PaginaManifiesto(
        eventId = o.optString("eventId"),
        emitido = o.optStringOrNull("issuedAt"),
        entradas = entradas,
        siguiente = o.optStringOrNull("nextCursor"),
        firma = o.optString("signature"),
    )
}

data class MetaManifiesto(
    val eventId: String,
    val emitido: String?,
    val descargadoMs: Long,
    val total: Int,
    val completo: Boolean,
) {
    fun toJson(): String = JSONObject()
        .put("eventId", eventId)
        .put("emitido", emitido ?: JSONObject.NULL)
        .put("descargadoMs", descargadoMs)
        .put("total", total)
        .put("completo", completo)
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
            )
        }.getOrNull()
    }
}

// ───────────────────────── Escaneos hechos sin señal ─────────────────────────

/** Un escaneo validado en el teléfono. `ms` es la hora real del escaneo (el servidor la respeta al sincronizar). */
data class EscaneoLocal(
    val ms: Long,
    val ticketId: String,
    val modo: ModoPuerta,
    val zoneId: String? = null,
) {
    /** Una línea de texto: `ms|ticketId|E|zona`. Los ids de boleto no llevan `|`. */
    fun enLinea(): String = "$ms|$ticketId|${if (modo == ModoPuerta.ENTRADA) "E" else "S"}|${zoneId.orEmpty()}"

    companion object {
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
            return EscaneoLocal(ms, p[1], modo, p.getOrNull(3)?.takeIf { it.isNotBlank() })
        }
    }
}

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
    private val zoneId: String? = null,
) {
    /** Último escaneo local de cada boleto (el que manda sobre el estado de la lista). */
    private val ultimo = HashMap<String, EscaneoLocal>()

    fun aplicar(previos: List<EscaneoLocal>) {
        previos.sortedBy { it.ms }.forEach { ultimo[it.ticketId] = it }
    }

    val tamano: Int get() = lista.size

    fun validar(texto: String, modo: ModoPuerta, ahoraMs: Long): ValidacionLocal {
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
                    detalle = "Este boleto no está en la lista del teléfono.",
                    consejo = "Puede ser una compra posterior a la descarga o un QR falso. Revisa con supervisión.",
                    codigo = qr.ticketId,
                    sinRed = true,
                ),
                null,
            )

        // Si la lista trae la clave de firma del boleto, la firma del QR sí se comprueba aquí.
        val firmaVerificada = entrada.claveFirma?.let { clave ->
            if (!firmaCorrecta(clave, qr, ahoraMs)) {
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
            true
        } ?: false

        val previo = ultimo[qr.ticketId]
        // ¿Está dentro? Lo escaneado aquí manda; si no hay nada, lo que decía la lista.
        val estaDentro = when {
            previo != null -> previo.modo == ModoPuerta.ENTRADA
            else -> entrada.usado
        }
        val yaSalioAqui = previo != null && previo.modo == ModoPuerta.SALIDA

        return when (modo) {
            ModoPuerta.ENTRADA -> {
                if (estaDentro) {
                    ValidacionLocal(
                        ResultadoPuerta.Rechazo(
                            titulo = "YA ENTRÓ",
                            detalle = if (previo != null) {
                                "Este boleto ya entró ${haceCuanto(isoDeMs(previo.ms), ahoraMs) ?: "hace un momento"}, en este teléfono."
                            } else {
                                "Este boleto ya estaba usado al descargar la lista."
                            },
                            consejo = "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                            codigo = qr.ticketId,
                            yaEntro = true,
                            sinRed = true,
                        ),
                        null,
                    )
                } else {
                    val e = EscaneoLocal(ahoraMs, qr.ticketId, ModoPuerta.ENTRADA, zoneId)
                    ultimo[qr.ticketId] = e
                    ValidacionLocal(
                        ResultadoPuerta.Pase(
                            if (yaSalioAqui) AccionPuerta.REINGRESO else AccionPuerta.ENTRADA,
                            boletoSinDatos(qr.ticketId),
                            sinRed = true,
                            firmaVerificada = firmaVerificada,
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
                    val e = EscaneoLocal(ahoraMs, qr.ticketId, ModoPuerta.SALIDA, zoneId)
                    ultimo[qr.ticketId] = e
                    ValidacionLocal(
                        ResultadoPuerta.Pase(AccionPuerta.SALIDA, boletoSinDatos(qr.ticketId), sinRed = true, firmaVerificada = firmaVerificada),
                        e,
                    )
                }
            }
        }
    }

    /** La firma del QR vale en la ventana de 15 s actual y en la anterior (igual que el servidor). */
    private fun firmaCorrecta(clave: String, qr: QrLeido, ahoraMs: Long): Boolean {
        val dada = qr.firma.removePrefix("v2.")
        val ventana = RotatingTicketCode.windowAt(ahoraMs)
        return listOf(ventana, ventana - 1).any { w ->
            runCatching { RotatingTicketCode.sign(clave, qr.ticketId, qr.eventId, w) }.getOrNull() == dada
        }
    }

    /** Sin señal no hay nombre ni asiento: solo se sabe el id del boleto. */
    private fun boletoSinDatos(ticketId: String) = PuertaBoleto(
        codigo = ticketId.takeLast(8),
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

/**
 * Lista y cola de una función, en archivos de texto del almacenamiento privado de la app.
 * Se escribe a un archivo temporal y se renombra: un corte de luz no deja una lista a medias.
 */
class AlmacenSinRed(private val carpeta: File) {

    private fun archivo(nombre: String) = File(carpeta, nombre).also { carpeta.mkdirs() }

    fun guardarLista(entradas: Sequence<EntradaManifiesto>, meta: MetaManifiesto) {
        val tmp = archivo("lista.tmp")
        tmp.bufferedWriter().use { w ->
            entradas.forEach { e ->
                w.write("${e.id}|${if (e.usado) "U" else "S"}|${e.huella}")
                if (e.claveFirma != null) w.write("|${e.claveFirma}")
                w.newLine()
            }
        }
        val destino = archivo("lista.txt")
        if (destino.exists()) destino.delete()
        tmp.renameTo(destino)
        archivo("meta.json").writeText(meta.toJson())
    }

    fun meta(): MetaManifiesto? = archivo("meta.json").takeIf { it.exists() }?.readText()?.let(MetaManifiesto::deJson)

    fun cargarLista(): Map<String, EntradaManifiesto> {
        val f = archivo("lista.txt")
        if (!f.exists()) return emptyMap()
        val mapa = HashMap<String, EntradaManifiesto>()
        f.bufferedReader().useLines { lineas ->
            lineas.forEach { l ->
                val p = l.split('|')
                if (p.size >= 2 && p[0].isNotBlank()) {
                    mapa[p[0]] = EntradaManifiesto(p[0], p[1] == "U", p.getOrNull(2).orEmpty(), p.getOrNull(3)?.takeIf { it.isNotBlank() })
                }
            }
        }
        return mapa
    }

    /** Guarda un escaneo en el registro (para recordar quién está dentro) y en la cola (para mandarlo al servidor). */
    @Synchronized
    fun anotar(e: EscaneoLocal) {
        archivo("registro.log").appendText(e.enLinea() + "\n")
        archivo("cola.log").appendText(e.enLinea() + "\n")
    }

    fun registro(): List<EscaneoLocal> = leerLineas("registro.log")

    fun cola(): List<EscaneoLocal> = leerLineas("cola.log")

    /** Quita de la cola los primeros `n` escaneos (los que el servidor ya recibió). */
    @Synchronized
    fun quitarDeCola(n: Int) {
        val resto = cola().drop(n)
        val f = archivo("cola.log")
        if (resto.isEmpty()) f.delete() else f.writeText(resto.joinToString("\n", postfix = "\n") { it.enLinea() })
    }

    /** Tras una lista nueva y una cola vacía, lo escaneado antes ya está en la lista. */
    @Synchronized
    fun reiniciarRegistro() {
        archivo("registro.log").delete()
    }

    fun anotarConflictos(conflictos: List<ConflictoSync>) {
        if (conflictos.isEmpty()) return
        val f = archivo("conflictos.log")
        f.appendText(conflictos.joinToString("") { "${it.ticketId}|${it.primerEscaneo.orEmpty()}|${it.primerEscaneoPor.orEmpty()}\n" })
    }

    fun conflictos(): List<ConflictoSync> {
        val f = archivo("conflictos.log")
        if (!f.exists()) return emptyList()
        return f.readLines().mapNotNull { l ->
            val p = l.split('|')
            if (p[0].isBlank()) null else ConflictoSync(p[0], p.getOrNull(1)?.takeIf { it.isNotBlank() }, p.getOrNull(2)?.takeIf { it.isNotBlank() })
        }
    }

    fun limpiarConflictos() {
        archivo("conflictos.log").delete()
    }

    private fun leerLineas(nombre: String): List<EscaneoLocal> {
        val f = archivo(nombre)
        if (!f.exists()) return emptyList()
        return f.readLines().mapNotNull(EscaneoLocal::deLinea)
    }
}

/** Cifras con coma de millar: 12345 → «12,345». */
fun miles(n: Int): String = String.format(Locale.US, "%,d", n)
