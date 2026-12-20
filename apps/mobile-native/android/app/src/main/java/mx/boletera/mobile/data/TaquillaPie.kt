package mx.boletera.mobile.data

/**
 * Qué muestra el pie fijo de Vender (SISTEMA-V2 §4.7, taquilla): con el total listo, dos botones, «Efectivo» y «Tarjeta»
 * (el método se elige afuera, así un toque abre la hoja de cobro ya en ese método). En cualquier otro estado hay UN solo
 * botón que dice por qué no se puede cobrar o qué hacer (elegir zona, esperar, calcular otra vez, registrar la cortesía).
 * Función pura: se prueba en la JVM.
 */
sealed interface PieDeVender {
    /** Total listo: «Efectivo» y «Tarjeta». La tarjeta se apaga sin señal (la terminal y el servidor la necesitan). */
    data class Metodos(val total: Double, val tarjetaDisponible: Boolean) : PieDeVender

    /** Un solo botón: `reintentar` lo vuelve a calcular; `cortesia` abre la hoja para registrar la cortesía. */
    data class Unica(val texto: String, val habilitado: Boolean, val reintentar: Boolean = false, val cortesia: Boolean = false) : PieDeVender
}

fun pieDeVender(
    hayZona: Boolean,
    avisoDeTipos: Boolean,
    cotizando: Boolean,
    fallo: Boolean,
    cortesia: Boolean,
    total: Double?,
    enLinea: Boolean,
    /** El total es una estimación (sin señal): solo efectivo. */
    estimado: Boolean,
    /** Sin señal, pero con un total ya calculado y una venta que sí puede guardarse (efectivo, sin descuentos). */
    sinSenalOk: Boolean,
): PieDeVender {
    val sePuedeCobrar = enLinea || estimado || sinSenalOk
    return when {
        !hayZona -> PieDeVender.Unica("Elige una zona", habilitado = false)
        avisoDeTipos -> PieDeVender.Unica("Revisa los descuentos", habilitado = false)
        cotizando -> PieDeVender.Unica("Calculando…", habilitado = false)
        fallo -> PieDeVender.Unica("Calcular el total otra vez", habilitado = true, reintentar = true)
        !sePuedeCobrar -> PieDeVender.Unica(VentaSinSenal.PIE_REINTENTANDO, habilitado = false)
        cortesia && total != null -> PieDeVender.Unica("Registrar cortesía", habilitado = true, cortesia = true)
        total != null -> PieDeVender.Metodos(total, tarjetaDisponible = enLinea && !estimado)
        else -> PieDeVender.Unica("Cobrar", habilitado = false)
    }
}

/** «2 boletos · General»: lo que se vende, en voz baja, junto al total del pie. */
fun resumenDelPie(cantidad: Int, zona: String?): String {
    val boletos = "$cantidad ${if (cantidad == 1) "boleto" else "boletos"}"
    return if (zona.isNullOrBlank()) boletos else "$boletos · ${zona.trim()}"
}
