package mx.boletera.mobile.data

/**
 * Cómo se llama el aparato en los textos: «este teléfono» o, en una tableta, «este aparato». Las dos palabras son del mismo género,
 * así que la frase no cambia. Lo fija `MainActivity` al abrir (lado menor de 600 dp o más = tableta); sin fijar dice «teléfono».
 */
object Aparato {
    @Volatile
    var esTableta: Boolean = false

    val nombre: String get() = if (esTableta) "aparato" else "teléfono"
}
