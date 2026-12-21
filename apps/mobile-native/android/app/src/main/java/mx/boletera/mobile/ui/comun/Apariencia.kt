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
 * `Pieles.tieneVariantes`: todos menos la Puerta, que siempre va en Noche. La Taquilla es la excepción de omisión: arranca en
 * Marfil (rediseño aprobado 20-12-2026) y solo cambia si quien la usa eligió la apariencia a mano (`eligioAMano`).
 */
object Apariencia {
    private const val ARCHIVO = "boletera_preferencias"
    private const val CLAVE = "apariencia"

    var modo by mutableStateOf(ModoApariencia.OSCURO)
        private set

    /** ¿Esta persona eligió la apariencia a mano alguna vez? Sin elección, la Taquilla se ve en Marfil y los demás en Noche. */
    var eligioAMano by mutableStateOf(false)
        private set

    /** Se llama una vez, en `MainActivity.onCreate`, antes de pintar. */
    fun iniciar(contexto: Context) {
        val guardada = contexto.applicationContext.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE).getString(CLAVE, null)
        eligioAMano = guardada != null && ModoApariencia.entries.any { it.clave == guardada }
        modo = ModoApariencia.deClave(guardada, porOmision = ModoApariencia.OSCURO)
    }

    fun elegir(contexto: Context, nuevo: ModoApariencia) {
        contexto.applicationContext.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE)
            .edit().putString(CLAVE, nuevo.clave).apply()
        modo = nuevo
        eligioAMano = true
    }

    /** ¿Se ve oscuro ahora? `sistemaOscuro` es el modo del teléfono, para el modo Automático. */
    fun resolverOscuro(sistemaOscuro: Boolean): Boolean = resolverOscuro(sistemaOscuro, claroPorOmision = false)

    /**
     * Igual, pero con `claroPorOmision` (Taquilla): si la persona no ha elegido apariencia, claro. Quien ya eligió a mano la conserva,
     * sea Oscura, Clara o Automática.
     */
    fun resolverOscuro(sistemaOscuro: Boolean, claroPorOmision: Boolean, automaticoPorOmision: Boolean = false): Boolean = when {
        claroPorOmision && !eligioAMano -> false
        // Comprador: sin elección, la del teléfono (maqueta del Perfil: «Apariencia · Automática»).
        automaticoPorOmision && !eligioAMano -> sistemaOscuro
        else -> when (modo) {
            ModoApariencia.AUTOMATICO -> sistemaOscuro
            ModoApariencia.CLARO -> false
            ModoApariencia.OSCURO -> true
        }
    }

    /** El modo que la persona VE (el de la fila «Apariencia»): para la Taquilla sin elección, «Clara». */
    fun modoVisible(claroPorOmision: Boolean, automaticoPorOmision: Boolean = false): ModoApariencia = when {
        claroPorOmision && !eligioAMano -> ModoApariencia.CLARO
        automaticoPorOmision && !eligioAMano -> ModoApariencia.AUTOMATICO
        else -> modo
    }
}
