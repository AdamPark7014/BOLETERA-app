package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONObject

/*
 * Un cobro que se mandó y no se supo en qué quedó. Si el cajero cambia la venta, la nueva lleva otra clave: se le dicen al
 * servidor las anteriores (`ventasSinRespuesta`) y él aclara cada una antes de cobrar otra.
 */

/** El 409 que dice en qué quedó una venta anterior. `clave`: la que ya tiene respuesta (null = sigue en proceso). */
data class VentaAnterior(val aviso: String, val clave: String?)

const val CIERRA_ESTE_COBRO = "Si es otra venta, cierra este cobro y vuelve a abrirlo."

fun ventaAnteriorDe(e: Throwable): VentaAnterior? {
    val api = e as? ApiException ?: return null
    if (api.code != 409) return null
    val datos = runCatching { JSONObject(api.body.orEmpty()) }.getOrNull() ?: return null
    return when (datos.optString("code")) {
        "VENTA_ANTERIOR_EN_PROCESO" -> VentaAnterior(api.message, null)
        "VENTA_ANTERIOR_REGISTRADA", "VENTA_ANTERIOR_POR_DEVOLVER" ->
            VentaAnterior("${api.message} $CIERRA_ESTE_COBRO", datos.optString("clientSaleId").ifBlank { null })
        else -> null
    }
}

interface AlmacenDeAnteriores {
    fun leer(): Set<String>
    fun escribir(claves: Set<String>)
}

/** De cada cajero: se escribe con `commit` para que sobreviva si el sistema mata la app a medio cobro. */
class AlmacenPrefsDeAnteriores(context: Context, private val usuario: String) : AlmacenDeAnteriores {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla_anteriores", Context.MODE_PRIVATE)
    override fun leer(): Set<String> = prefs.getStringSet(usuario, null).orEmpty().toSet()
    override fun escribir(claves: Set<String>) {
        prefs.edit().putStringSet(usuario, claves).commit()
    }
}

class VentasSinRespuesta(private val almacen: AlmacenDeAnteriores) {
    private var claves: Set<String> = almacen.leer()

    /** Ya se le dijo al cajero en qué quedaron: se olvidan al cerrar ese cobro, no antes. */
    private var dichas: Set<String> = emptySet()

    /** Se manda un cobro: hasta que haya respuesta no se sabe en qué quedó. */
    fun enviar(clave: String) = guardar(claves + clave)

    fun aclarar(resueltas: Collection<String>) {
        dichas = dichas - resueltas.toSet()
        guardar(claves - resueltas.toSet())
    }

    /** Las que faltan por aclarar, sin la de esta venta. */
    fun menos(actual: String?): List<String> = (claves - setOfNotNull(actual)).toList()

    fun decir(clave: String) {
        dichas = dichas + clave
    }

    /** Las que se olvidaron. */
    fun olvidarDichas(): Set<String> = dichas.also { aclarar(it) }

    private fun guardar(nuevas: Set<String>) {
        if (nuevas == claves) return
        claves = nuevas
        almacen.escribir(nuevas)
    }
}
