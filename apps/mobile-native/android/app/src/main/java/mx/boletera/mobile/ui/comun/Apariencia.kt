package mx.boletera.mobile.ui.comun

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** Cómo quiere ver la app quien la usa. Solo cuenta en las pieles que traen claro y oscuro. */
enum class ModoApariencia(val etiqueta: String, val clave: String) {
    AUTOMATICO("Automática", "auto"),
    CLARO("Clara", "claro"),
    OSCURO("Oscura", "oscuro"),
    ;

    companion object {
        fun deClave(clave: String?): ModoApariencia = entries.firstOrNull { it.clave == clave } ?: AUTOMATICO
    }
}

/**
 * Preferencia de apariencia, guardada en SharedPreferences normales (no es un secreto).
 * `modo` es estado de Compose: al cambiarlo, el tema de cada perfil se recompone solo.
 *
 * Qué pieles tienen las dos variantes lo decide `Pieles.tieneVariantes`: hoy solo el Admin
 * (claro y oscuro). Comprador, promotor, taquilla y puerta son fijas por diseño.
 */
object Apariencia {
    private const val ARCHIVO = "boletera_preferencias"
    private const val CLAVE = "apariencia"

    var modo by mutableStateOf(ModoApariencia.AUTOMATICO)
        private set

    /** Se llama una vez, en `MainActivity.onCreate`, antes de pintar. */
    fun iniciar(contexto: Context) {
        modo = ModoApariencia.deClave(
            contexto.applicationContext.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE).getString(CLAVE, null),
        )
    }

    fun elegir(contexto: Context, nuevo: ModoApariencia) {
        contexto.applicationContext.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE)
            .edit().putString(CLAVE, nuevo.clave).apply()
        modo = nuevo
    }

    /** ¿Se ve oscuro ahora? `sistemaOscuro` es el modo del teléfono, para el modo Automático. */
    fun resolverOscuro(sistemaOscuro: Boolean): Boolean = when (modo) {
        ModoApariencia.AUTOMATICO -> sistemaOscuro
        ModoApariencia.CLARO -> false
        ModoApariencia.OSCURO -> true
    }
}
