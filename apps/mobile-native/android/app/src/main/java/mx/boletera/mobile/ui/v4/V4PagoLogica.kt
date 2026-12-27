package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comun.sinConectores
import java.time.Instant
import java.util.Locale

/** Una línea del desglose del total: «Cargo por servicio · $300.00». */
data class V4PagoLinea(val titulo: String, val valor: String, val descuento: Boolean = false)

/** Lo que dice la pastilla de arriba a la derecha del Pago. */
sealed interface V4PagoReloj {
    /** Sin cuenta atrás (no hay hora de vencimiento). */
    data object Oculto : V4PagoReloj

    data class Corriendo(val segundos: Int) : V4PagoReloj

    data object Vencido : V4PagoReloj
}

/**
 * Lógica pura del Pago v4 (la misma de iPhone, `V4PagoLogica`): textos, planes a meses, desglose y cuenta atrás. Nada de dinero
 * se calcula aquí salvo la cuota mensual de los meses sin intereses (el total del servidor entre los meses). Se prueba en la JVM.
 */
object V4PagoLogica {

    /** Con menos de este tiempo la cuenta atrás se pone roja. */
    const val SEGUNDOS_POR_VENCER = 120

    /** Las iniciales del círculo del comprador: «Ana López Pérez» → «AL». Sin nombre, la inicial del correo; sin nada, vacío. */
    fun iniciales(nombre: String, correo: String): String {
        val palabras = nombre.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        // Los conectores no cuentan, igual que en el Perfil: «Comprador de Prueba» es CP en las dos pantallas.
        val letras = sinConectores(palabras).take(2).mapNotNull { it.firstOrNull() }
        if (letras.isNotEmpty()) return letras.joinToString("").uppercase()
        val primera = correo.trim().firstOrNull() ?: return ""
        return primera.toString().uppercase()
    }

    /** Cuánto del anillo queda lleno: lo que resta entre lo más alto que se vio (al abrir el pago). */
    fun fraccion(segundos: Int, maximo: Int): Float {
        if (maximo <= 0) return 0f
        return (segundos.toFloat() / maximo.toFloat()).coerceIn(0f, 1f)
    }

    /** ¿Ya va a vencer? Con menos de dos minutos la pastilla se pone roja. */
    fun porVencer(segundos: Int): Boolean = segundos < SEGUNDOS_POR_VENCER

    /** La pastilla del reloj: sin hora de vencimiento no hay cuenta atrás; vencido dice «Venció». */
    fun reloj(segundos: Int?, vencido: Boolean): V4PagoReloj = when {
        vencido -> V4PagoReloj.Vencido
        segundos != null -> V4PagoReloj.Corriendo(segundos)
        else -> V4PagoReloj.Oculto
    }

    /** Segundos que faltan para [iso] (0 si ya pasó); null si no hay hora o no se puede leer. */
    fun segundosHasta(iso: String?, ahoraMs: Long): Int? {
        if (iso.isNullOrBlank()) return null
        val fin = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return null
        return ((fin - ahoraMs) / 1000).toInt().coerceAtLeast(0)
    }

    /** «9:40», «14:45», «0:05». */
    fun mmSs(segundos: Int): String {
        val s = segundos.coerceAtLeast(0)
        return String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    }

    /** Los planes a la vista: «1 pago» siempre primero (es el único modo de volver de un plan a meses) y los demás de menor a mayor. */
    fun planes(configurados: List<Int>): List<Int> {
        val salida = mutableListOf(1)
        configurados.sorted().forEach { if (it > 1 && it !in salida) salida.add(it) }
        return salida
    }

    fun etiquetaDePlan(meses: Int): String = if (meses <= 1) "1 pago" else "$meses meses"

    /** Lo que se paga cada mes: el total del servidor entre los meses (1 pago es el total). */
    fun cuota(total: Double, meses: Int): Double = if (meses <= 1) total else total / meses

    fun nombreDeMetodo(metodo: String): String = when (metodo.uppercase()) {
        "CARD" -> "Tarjeta"
        "SPEI" -> "Transferencia SPEI"
        "OXXO" -> "Efectivo en OXXO"
        else -> metodo
    }

    fun detalleDeMetodo(metodo: String): String =
        if (metodo.uppercase() == "CARD") "Pagas en la página de tu banco" else "Te damos una referencia"

    /** La clave del ícono v5 del método (`v5_mod_<clave>`). */
    fun claveDeIcono(metodo: String): String = when (metodo.uppercase()) {
        "SPEI" -> "spei"
        "OXXO" -> "oxxo"
        else -> "tarjeta"
    }

    /** «2 boletos · Platea baja», o solo «2 boletos» si no se sabe la zona. */
    fun resumenDeBoletos(cantidad: Int, zona: String): String {
        val n = cantidad.coerceAtLeast(1)
        val boletos = if (n == 1) "1 boleto" else "$n boletos"
        return if (zona.isBlank()) boletos else "$boletos · ${zona.trim()}"
    }

    /**
     * El desglose que manda el servidor: boletos, cargo por servicio, IVA y descuento. Las líneas en cero no se dibujan.
     * [precio] da formato de pesos; así se prueba sin Android.
     */
    fun desglose(
        boletos: String,
        subtotal: Double,
        cargos: Double,
        impuestos: Double,
        descuento: Double,
        precio: (Double) -> String,
    ): List<V4PagoLinea> {
        val lineas = mutableListOf(V4PagoLinea(boletos, precio(subtotal)))
        if (cargos > 0) lineas.add(V4PagoLinea("Cargo por servicio", precio(cargos)))
        if (impuestos > 0) lineas.add(V4PagoLinea("IVA", precio(impuestos)))
        if (descuento > 0) lineas.add(V4PagoLinea("Descuento aplicado", "−" + precio(descuento), descuento = true))
        return lineas
    }

    /** El botón principal según lo que pasa (mismos textos de siempre). */
    fun textoDelBoton(procesando: Boolean, calculando: Boolean, vencido: Boolean, metodo: String, total: String): String = when {
        procesando -> "Procesando…"
        calculando -> "Calculando el total…"
        vencido -> "El apartado venció"
        metodo.uppercase() == "CARD" -> "Pagar $total"
        else -> "Generar referencia"
    }

    /**
     * Por qué el botón está apagado, dicho en la línea de arriba: solo cuando el motivo no se ve ya en otra parte de la pantalla.
     * Null si se puede pagar o si el motivo ya está a la vista (el aviso de tipos y el error de cotización tienen su propio lugar).
     */
    fun motivoDelBloqueo(vencido: Boolean, calculando: Boolean, faltanDatos: Boolean): String? = when {
        vencido -> "El apartado venció. Vuelve al evento para elegir otra vez."
        calculando -> null
        faltanDatos -> "Escribe tu nombre y un correo válido para continuar."
        else -> null
    }

    /** Con qué se va a pagar, dicho antes del botón: «Pagas con tarjeta · 6 meses sin intereses». */
    fun resumenDePago(metodo: String, mensualidades: Int): String = when (metodo.uppercase()) {
        "CARD" -> if (mensualidades > 1) "Pagas con tarjeta · $mensualidades meses sin intereses" else "Pagas con tarjeta"
        "SPEI" -> "Pagas con transferencia SPEI"
        "OXXO" -> "Pagas en efectivo en OXXO"
        else -> "Pagas con $metodo"
    }
}
