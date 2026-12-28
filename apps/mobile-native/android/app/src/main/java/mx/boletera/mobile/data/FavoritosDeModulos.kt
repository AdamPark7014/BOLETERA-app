package mx.boletera.mobile.data

import android.content.Context
import java.text.Normalizer

/** Los favoritos de «Módulos» y su buscador: lógica pura, gemela de `Data/FavoritosDeModulos.swift` en iPhone. */
object FavoritosDeModulos {
    /** Cuatro caben arriba sin empujar «Todos» fuera de la pantalla. */
    const val MAXIMO = 4

    /** Con tan pocos módulos no hay nada que escoger ni que buscar: van todos en grande. */
    fun sonPocos(cuantos: Int): Boolean = cuantos <= MAXIMO

    /** Lo guardado que este rol todavía puede abrir. `null` = nunca eligió: van los primeros de su lista. */
    fun elegidos(guardados: List<String>?, disponibles: List<String>): List<String> =
        (guardados?.filter { it in disponibles }?.distinct() ?: disponibles).take(MAXIMO)

    /** Un toque al editar: lo quita, o lo agrega si todavía cabe. */
    fun alternar(id: String, actuales: List<String>): List<String> = when {
        id in actuales -> actuales - id
        actuales.size < MAXIMO -> actuales + id
        else -> actuales
    }

    /** «facturacion» encuentra «Facturación»: sin acentos ni mayúsculas. */
    fun coincide(nombre: String, texto: String): Boolean = plano(nombre).contains(plano(texto))

    private val ACENTOS = Regex("\\p{Mn}+")
    private fun plano(t: String) = Normalizer.normalize(t.trim().lowercase(), Normalizer.Form.NFD).replace(ACENTOS, "")

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences("boletera_modulos", Context.MODE_PRIVATE)

    // Por cuenta: en un teléfono compartido cada quien conserva los suyos.
    fun leer(c: Context, cuenta: String): List<String>? =
        prefs(c).getString("favoritos.$cuenta", null)?.split(',')?.filter { it.isNotEmpty() }

    fun guardar(c: Context, cuenta: String, ids: List<String>) {
        prefs(c).edit().putString("favoritos.$cuenta", ids.joinToString(",")).apply()
    }
}
