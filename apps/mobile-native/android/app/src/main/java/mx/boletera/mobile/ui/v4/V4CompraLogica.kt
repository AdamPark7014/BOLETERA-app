package mx.boletera.mobile.ui.v4

/**
 * Lógica pura de la Compra terminada v4 (la misma de iPhone, `V4CompraLogica`): qué dice la tarjeta negra con lo que ya trae la
 * compra. Nada se calcula ni se inventa; se prueba en la JVM.
 */
object V4CompraLogica {

    private val SOLO_CANTIDAD = Regex("^\\d+\\s+lugar(es)?$", RegexOption.IGNORE_CASE)

    /**
     * Los lugares tal como llegan del apartado («F 11, F 12»). En admisión general el apartado solo dice cuántos («2 lugares»): no hay
     * asientos que enseñar y la celda no se dibuja. Null si no hay nada que decir.
     */
    fun lugares(resumenDelApartado: String): String? {
        val t = resumenDelApartado.trim()
        if (t.isEmpty()) return null
        if (SOLO_CANTIDAD.matches(t)) return null
        if (t.equals("Tus boletos", ignoreCase = true)) return null
        return t
    }

    /** El titular de lo comprado: quien paga (los boletos nacen a su nombre). Sin nombre, el correo. */
    fun titular(nombre: String?, correo: String?): String {
        val n = nombre?.trim().orEmpty()
        return if (n.isNotEmpty()) n else correo?.trim().orEmpty()
    }

    /** «2 boletos»; null si no se sabe cuántos. */
    fun cantidad(boletos: Int): String? = if (boletos <= 0) null else V4PagoLogica.resumenDeBoletos(boletos, "")

    /** «Te mandamos el recibo a ana@correo.com.»; null sin correo. */
    fun recibo(correo: String?): String? {
        val c = correo?.trim().orEmpty()
        return if (c.isEmpty()) null else "Te mandamos el recibo a $c."
    }
}
