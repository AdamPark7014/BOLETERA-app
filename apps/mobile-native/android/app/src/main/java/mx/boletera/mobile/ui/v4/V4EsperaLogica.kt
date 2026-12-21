package mx.boletera.mobile.ui.v4

/** Lógica pura del aviso de la lista de espera v4 (88 y 89): se prueba en la JVM. */
object V4EsperaLogica {
    /** Lo que dura el apartado desde que se avisa: 60 minutos. El anillo se vacía en ese tiempo. */
    const val DURACION_S = 60 * 60

    /** Con menos de 2 minutos el anillo y la cifra pasan a rojo (igual que la web). */
    const val AVISO_S = 120

    /** Cuánto del anillo queda lleno: 1 con la hora completa, 0 al terminar; sin hora del API no se inventa un reloj (0). */
    fun fraccion(segundos: Int?): Float = if (segundos == null) 0f else segundos.coerceIn(0, DURACION_S).toFloat() / DURACION_S

    fun enRojo(segundos: Int?): Boolean = segundos != null && segundos < AVISO_S

    /** «1 boleto · Precio original $502.20»; sin precio del API, «Al precio original del evento». */
    fun lineaDeBoletos(cantidad: Int, precioTexto: String?): String {
        val n = cantidad.coerceAtLeast(1)
        val boletos = if (n == 1) "1 boleto" else "$n boletos"
        return "$boletos · " + (precioTexto?.let { "Precio original $it" } ?: "Al precio original del evento")
    }
}
