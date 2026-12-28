package mx.boletera.mobile.data

import okio.ByteString.Companion.decodeBase64
import org.json.JSONArray
import org.json.JSONObject

// Imprimir boletos desde el teléfono en una impresora térmica de la misma red. El servidor arma los bytes para cada modelo
// (`taquilla/impresion`); el teléfono solo los lleva a la impresora (`ImpresoraRed`) y avisa cómo acabó.

/** Una impresora dada de alta en la organización. */
data class Impresora(
    val id: String,
    val nombre: String,
    val ubicacion: String?,
    val host: String,
    val puerto: Int,
    val perfil: String,
    val activa: Boolean,
    val predeterminada: Boolean,
    val ultimoError: String?,
) {
    /** El 9100 es el de siempre: solo se enseña cuando es otro. */
    val direccion: String get() = if (puerto == PUERTO_DE_IMPRESORA) host else "$host:$puerto"
}

/** Un tipo de impresora del catálogo del servidor. */
data class TipoDeImpresora(val clave: String, val nombre: String)

enum class TipoDeImpresion { BOLETOS, RECIBO, PRUEBA }

/** Lo que contesta el servidor al pedir una impresión. `datos` es null si ese papel ya salió (o pudo salir). */
class TrabajoDeImpresion(
    val id: String,
    val estado: String,
    /** 0 = original; de 1 en adelante, reimpresión. */
    val copia: Int,
    val boletos: Int,
    val host: String?,
    val puerto: Int,
    val consultaEstado: Boolean,
    val datos: ByteArray?,
    /** Se devuelve al avisar: un «no salió» atrasado no tapa el intento siguiente. */
    val intento: Int = 1,
)

const val PUERTO_DE_IMPRESORA = 9100

/** Quién da de alta o cambia impresoras: los mismos roles que acepta el servidor. */
fun puedeAdministrarImpresoras(rol: String?): Boolean =
    rol?.uppercase() in setOf("TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "ADMIN", "SUPER_ADMIN")

/** «192.168.1.50» o «192.168.1.50:9101» → dirección y puerto. Null si no se entiende; que sea de la red local lo decide el servidor. */
fun leerDireccionDeImpresora(texto: String): Pair<String, Int>? {
    val partes = texto.trim().split(':')
    val host = partes.first()
    if (partes.size > 2 || host.isEmpty() || host.any { it.isWhitespace() || it == '/' }) return null
    val puerto = if (partes.size == 1) PUERTO_DE_IMPRESORA else partes[1].toIntOrNull() ?: return null
    return if (puerto in 1..65535) host to puerto else null
}

private fun JSONObject.textoONull(clave: String): String? =
    if (isNull(clave)) null else optString(clave).takeIf { it.isNotBlank() }

private fun leerImpresora(o: JSONObject) = Impresora(
    id = o.getString("id"),
    nombre = o.getString("nombre"),
    ubicacion = o.textoONull("ubicacion"),
    host = o.getString("host"),
    puerto = o.optInt("puerto", PUERTO_DE_IMPRESORA),
    perfil = o.optString("perfil"),
    activa = o.optBoolean("activa", true),
    predeterminada = o.optBoolean("predeterminada"),
    ultimoError = o.textoONull("ultimoError"),
)

internal fun leerImpresoras(raw: String): List<Impresora> =
    JSONArray(raw).let { a -> List(a.length()) { leerImpresora(a.getJSONObject(it)) } }

internal fun leerTrabajoDeImpresion(raw: String): TrabajoDeImpresion {
    val o = JSONObject(raw)
    val impresora = o.optJSONObject("impresora")
    return TrabajoDeImpresion(
        id = o.getString("id"),
        estado = o.optString("estado"),
        copia = o.optInt("copia"),
        boletos = o.optInt("boletos"),
        host = impresora?.textoONull("host"),
        puerto = impresora?.optInt("puerto", PUERTO_DE_IMPRESORA) ?: PUERTO_DE_IMPRESORA,
        consultaEstado = o.optBoolean("consultaEstado"),
        datos = o.textoONull("datos")?.let { it.decodeBase64()?.toByteArray() },
        intento = o.optInt("intento", 1),
    )
}

/** Lo que `ImpresionEstado` necesita del servidor (aparte para probarlo sin red). */
interface ServidorDeImpresion {
    suspend fun impresoras(): List<Impresora>
    suspend fun tipos(): List<TipoDeImpresora>
    suspend fun guardar(id: String?, nombre: String, host: String, puerto: Int, perfil: String): Impresora
    suspend fun hacerPredeterminada(id: String)
    suspend fun quitar(id: String)
    suspend fun preparar(llave: String, tipo: TipoDeImpresion, impresoraId: String, orderId: String?): TrabajoDeImpresion
    suspend fun avisar(trabajo: TrabajoDeImpresion, resultado: ResultadoDeImpresion)

    /** Cuántas veces salió ya el papel de esta venta (o pudo salir). */
    suspend fun vecesImpresa(orderId: String): Int
}

class ImpresionApi(private val api: ApiClient) : ServidorDeImpresion {
    private val base = "taquilla/impresion"

    override suspend fun impresoras() = leerImpresoras(api.get("$base/impresoras"))

    override suspend fun tipos(): List<TipoDeImpresora> = JSONArray(api.get("$base/perfiles")).let { a ->
        List(a.length()) { a.getJSONObject(it).let { o -> TipoDeImpresora(o.getString("clave"), o.getString("nombre")) } }
    }

    override suspend fun guardar(id: String?, nombre: String, host: String, puerto: Int, perfil: String): Impresora {
        val cuerpo = JSONObject().put("nombre", nombre).put("host", host).put("puerto", puerto).put("perfil", perfil)
        val raw = if (id == null) api.post("$base/impresoras", cuerpo) else api.patch("$base/impresoras/$id", cuerpo)
        return leerImpresora(JSONObject(raw))
    }

    override suspend fun hacerPredeterminada(id: String) {
        api.patch("$base/impresoras/$id", JSONObject().put("predeterminada", true))
    }

    override suspend fun quitar(id: String) {
        api.delete("$base/impresoras/$id")
    }

    override suspend fun preparar(llave: String, tipo: TipoDeImpresion, impresoraId: String, orderId: String?): TrabajoDeImpresion {
        val cuerpo = JSONObject().put("llave", llave).put("tipo", tipo.name).put("impresoraId", impresoraId)
        orderId?.let { cuerpo.put("orderId", it) }
        return leerTrabajoDeImpresion(api.post("$base/trabajos", cuerpo))
    }

    override suspend fun avisar(trabajo: TrabajoDeImpresion, resultado: ResultadoDeImpresion) {
        val cuerpo = JSONObject().put("estado", resultado.estado).put("intento", trabajo.intento)
        resultado.detalle?.let { cuerpo.put("detalle", it.take(200)) }
        api.post("$base/trabajos/${trabajo.id}/resultado", cuerpo)
    }

    override suspend fun vecesImpresa(orderId: String): Int =
        JSONArray(api.get("$base/trabajos?orderId=$orderId")).let { a ->
            (0 until a.length()).count {
                val o = a.getJSONObject(it)
                o.optString("tipo") == "BOLETOS" && o.optString("estado") != "FALLO"
            }
        }
}
