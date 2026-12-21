package mx.boletera.mobile.ui.v4

/**
 * Lógica pura del Perfil v4 (la misma de iPhone, `V4PerfilLogica` y los subtítulos de `CompradorRaizView`): qué carteles lleva la
 * cabecera, cuándo las barras del sistema van claras y qué dice cada fila. Nada se calcula con dinero; se prueba en la JVM.
 */
object V4PerfilLogica {

    /** Cuántos carteles caben en la cabecera. */
    const val MAXIMO_DE_CARTELES = 4

    /** Los eventos que ponen cartel: los primeros que traen imagen (en el orden de la cartelera), hasta [MAXIMO_DE_CARTELES]. */
    fun indicesDeCarteles(traeImagen: List<Boolean>): List<Int> =
        traeImagen.withIndex().filter { it.value }.map { it.index }.take(MAXIMO_DE_CARTELES)

    /**
     * Mientras la cabecera negra siga bajo la barra de estado, la hora y la batería van en blanco aunque el tema sea Marfil.
     * `bajoDeLaCabeceraPx` es dónde termina la cabecera contando desde arriba de la pantalla; `umbralPx`, la altura de la barra de estado
     * más un poco (iPhone usa 64).
     */
    fun cabeceraALaVista(bajoDeLaCabeceraPx: Float, umbralPx: Float): Boolean = bajoDeLaCabeceraPx > umbralPx

    /** «Guardados»: lo que hay con corazón, dicho en una frase. `null` = todavía no llega la cuenta. */
    fun subtituloDeGuardados(guardados: Int?): String = when {
        guardados == null || guardados <= 0 -> "Los eventos que te interesan"
        guardados == 1 -> "1 evento con corazón"
        else -> "$guardados eventos con corazón"
    }

    /** «Mis ventas en reventa»: cuántos anuncios siguen activos. */
    fun subtituloDeVentas(activas: Int): String = when {
        activas <= 0 -> "Boletos que pusiste a la venta"
        activas == 1 -> "1 anuncio activo"
        else -> "$activas anuncios activos"
    }

    /** «Recordatorios»: encendidos o apagados. */
    fun subtituloDeRecordatorios(activos: Boolean): String =
        if (activos) "Un día y dos horas antes de tus eventos" else "Apagados"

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
