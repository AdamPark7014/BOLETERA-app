package mx.boletera.mobile.ui.v4

import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import mx.boletera.mobile.ui.comprador.EventoCard

/**
 * Los gustos de la persona, guardados solo en este teléfono y por cuenta: quien entre después con otra no ve los de la anterior. Van
 * en las preferencias del comprador, que `LimpiezaLocal` borra enteras al eliminar la cuenta.
 */
class V4GustosTienda(private val prefs: SharedPreferences) {
    private var clave: String? = null
    private val _gustos = MutableStateFlow<V4Gustos?>(null)

    /** null mientras no se sabe de qué cuenta son. */
    val gustos: StateFlow<V4Gustos?> = _gustos

    fun abrir(usuario: String?) {
        val nueva = "gustos_${usuario ?: "invitado"}"
        if (nueva == clave) return
        clave = nueva
        _gustos.value = V4GustosLogica.deTexto(prefs.getString(nueva, null))
    }

    fun cambiar(cambio: (V4Gustos) -> V4Gustos) {
        val k = clave ?: return
        val nuevo = cambio(_gustos.value ?: return)
        _gustos.value = nuevo
        prefs.edit().putString(k, V4GustosLogica.aTexto(nuevo)).apply()
    }

    fun visto(e: EventoCard, ahora: Long) = cambiar { V4GustosLogica.conVisto(it, e, ahora) }

    /** Vuelve a cero sin preguntar otra vez «¿Qué te gusta ver?». Boletos, guardados y a quién sigue no se tocan. */
    fun borrar() = cambiar { V4Gustos(encendidas = it.encendidas, apagadas = it.apagadas, preguntado = true) }
}
