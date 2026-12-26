package mx.boletera.mobile.ui.v4

/**
 * Lógica pura del Perfil v4 (la misma de iPhone, `V4PerfilLogica` y los subtítulos de `CompradorRaizView`): qué carteles lleva la
 * cabecera y qué dice cada acceso. Nada se calcula con dinero; se prueba en la JVM.
 */
object V4PerfilLogica {

    /** Cuántos carteles caben en la cabecera. */
    const val MAXIMO_DE_CARTELES = 4

    /** Los eventos que ponen cartel: los primeros que traen imagen (en el orden de la cartelera), hasta [MAXIMO_DE_CARTELES]. */
    fun indicesDeCarteles(traeImagen: List<Boolean>): List<Int> =
        traeImagen.withIndex().filter { it.value }.map { it.index }.take(MAXIMO_DE_CARTELES)

    /** Reventa: cuántos anuncios siguen activos; sin ninguno no se dice nada. */
    fun anuncios(activos: Int): String? = when {
        activos <= 0 -> null
        activos == 1 -> "1 publicado"
        else -> "$activos publicados"
    }

    /** El celular de la cuenta como se enseña: «+52 222 555 0148». Sin diez dígitos se deja tal cual. */
    fun celular(crudo: String?): String? {
        val t = crudo?.trim().orEmpty()
        if (t.isEmpty()) return null
        val digitos = t.filter { it.isDigit() }
        if (digitos.length < 10) return t
        val n = digitos.takeLast(10)
        return "+52 ${n.substring(0, 3)} ${n.substring(3, 6)} ${n.substring(6)}"
    }
}
