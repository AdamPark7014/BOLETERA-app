package mx.boletera.mobile.ui.comun

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** Cómo quiere ver la app quien la usa: Automática (la del teléfono), Clara (Marfil) u Oscura (Noche). */
enum class ModoApariencia(val etiqueta: String, val clave: String) {
    AUTOMATICO("Automática", "auto"),
    CLARO("Clara", "claro"),
    OSCURO("Oscura", "oscuro"),
    ;

    companion object {
        fun deClave(clave: String?, porOmision: ModoApariencia = AUTOMATICO): ModoApariencia =
            entries.firstOrNull { it.clave == clave } ?: porOmision
    }
}

/**
 * Preferencia de apariencia, guardada en SharedPreferences normales (no es un secreto).
 * `modo` es estado de Compose: al cambiarlo, el tema de cada perfil se recompone solo.
 *
 * Noche (oscuro) es el de omisión: es la marca (SISTEMA-V2 §2). Quién admite Marfil lo decide
 * `Pieles.tieneVariantes`: todos menos el quiosco (Taquilla y Puerta), que siempre va en Noche.
 */
object Apariencia {
    private const val ARCHIVO = "boletera_preferencias"
    private const val CLAVE = "apariencia"

    var modo by mutableStateOf(ModoApariencia.OSCURO)
        private set

    /** Se llama una vez, en `MainActivity.onCreate`, antes de pintar. */
    fun iniciar(contexto: Context) {
        modo = ModoApariencia.deClave(
            contexto.applicationContext.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE).getString(CLAVE, null),
            porOmision = ModoApariencia.OSCURO,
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
