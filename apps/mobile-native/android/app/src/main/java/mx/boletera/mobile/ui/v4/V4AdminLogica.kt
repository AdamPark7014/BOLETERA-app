package mx.boletera.mobile.ui.v4

import java.util.Locale
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.SeccionDeOrdenes
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.ui.admin.EtiquetaEvento
import mx.boletera.mobile.ui.admin.TonoEtiqueta

/*
 * Lógica pura del admin v4 (sin Compose, para probarla en la JVM): textos de las cabeceras, tonos, cifras compactas y proporciones.
 * Los datos y las reglas de negocio son los de siempre (API y `data/`); aquí solo se decide cómo se dicen.
 */

/** «Mariana» de «Mariana López»; null si no hay nombre. */
internal fun v4PrimerNombre(nombre: String?): String? =
    nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }

/** «Hola, Mariana»; sin nombre, «Hoy». */
internal fun v4TituloDeHoy(nombre: String?): String = v4PrimerNombre(nombre)?.let { "Hola, $it" } ?: "Hoy"

/** «Black Ticket · sábado 20 de febrero»: la organización y la fecha; sin organización, solo la fecha. */
internal fun v4SubtituloDeHoy(organizacion: String?, fecha: String): String =
    listOfNotNull(organizacion?.trim()?.takeIf { it.isNotBlank() }, fecha.trim().takeIf { it.isNotBlank() }).joinToString(" · ")

/**
 * El color de la píldora de un evento: Atrasado en rojo, Al corriente en azul, Adelantado o Agotado en verde, Vigilar en ámbar,
 * Borrador o Terminado en neutro (la maqueta 30).
 */
internal fun v4TonoDeEtiqueta(e: EtiquetaEvento): V4Tono = when (e.tono) {
    TonoEtiqueta.EXITO -> if (e.texto == Riesgo.AL_CORRIENTE.etiqueta) V4Tono.Info else V4Tono.Ok
    TonoEtiqueta.AVISO -> V4Tono.Atencion
    TonoEtiqueta.PELIGRO -> V4Tono.Error
    TonoEtiqueta.SUAVE -> V4Tono.Neutro
}

/** Un matiz estable (0 a 359) sacado de un texto: el color del avatar de una orden sin foto, siempre el mismo para el mismo evento. */
internal fun v4MatizDe(clave: String): Float = ((clave.hashCode().toLong() and 0x7fffffffL) % 360L).toFloat()

/**
 * Dinero corto para el eje de una gráfica: «$850», «$12.5 k», «$242 k», «$1.3 M». Sin decimales cuando ya son tres cifras.
 */
internal fun v4DineroCompacto(valor: Double): String {
    val v = if (valor.isNaN()) 0.0 else valor
    val a = kotlin.math.abs(v)
    val signo = if (v < 0) "−" else ""
    return when {
        a >= 1_000_000.0 -> signo + "$" + numeroCompacto(a / 1_000_000.0) + " M"
        a >= 1_000.0 -> signo + "$" + numeroCompacto(a / 1_000.0) + " k"
        else -> signo + "$" + Math.round(a).toString()
    }
}

private fun numeroCompacto(n: Double): String =
    if (n >= 100.0) Math.round(n).toString() else String.format(Locale.US, "%.1f", n).removeSuffix(".0")

/** «7.1 %» con menos de 10, «64 %» con 10 o más; null si no hay base (no se divide entre cero). */
internal fun v4PorcentajeDe(parte: Int, base: Int): String? {
    if (base <= 0) return null
    val pct = parte * 100.0 / base
    return if (pct < 10.0) String.format(Locale.US, "%.1f", pct) + " %" else Math.round(pct).toString() + " %"
}

/** Cuánto mide una barra de embudo frente a la primera (0 a 1), con un mínimo para que una barra con datos no desaparezca. */
internal fun v4AnchoDeEmbudo(valor: Int, primero: Int, minimo: Float = 0.06f): Float {
    if (primero <= 0 || valor <= 0) return 0f
    return (valor.toFloat() / primero).coerceIn(minimo, 1f)
}

/** Lo que dice la orden de cuándo fue: «hoy 9:36 p. m.», «ayer 9:36 p. m.» o la fecha corta del resto. */
internal fun v4CuandoDeOrden(creada: String?, ahora: Long): String {
    val ms = FormatoEquipo.parseInstante(creada) ?: return ""
    val dias = (FormatoEquipo.diaDelCalendarioMx(ahora) - FormatoEquipo.diaDelCalendarioMx(ms)).toInt()
    return when (dias) {
        0 -> "hoy " + FormatoEquipo.horaMx(ms)
        1 -> "ayer " + FormatoEquipo.horaMx(ms)
        else -> FormatoEquipo.fechaEvento(creada)
    }
}

/** Lo que lee el lector de pantalla de un anillo de avance: «72 % vendido, esperado por la fecha 68 %». */
internal fun v4DescripcionDeAnillo(pct: Int, rotulo: String, esperadoPct: Int?): String =
    "$pct % $rotulo" + (esperadoPct?.let { ", esperado por la fecha $it %" } ?: "")

/** Las secciones de Órdenes que se enseñan en el segmentado de arriba (las del rol), con sus palabras. */
internal fun v4EtiquetasDeSecciones(secciones: List<SeccionDeOrdenes>): List<String> = secciones.map { it.etiqueta }

/** Cuántas columnas caben en un teléfono según el ancho: las cifras de abajo de Hoy van en tres hasta 340 dp y apiladas más angostas. */
internal fun v4ColumnasDeCifras(anchoDp: Int, letraGrande: Boolean): Int = if (letraGrande || anchoDp < 340) 1 else 3

/** «▲ 12 %» → (SUBE, «12 %»); «▼ 8 %» → (BAJA, «8 %»); lo demás («Antes: $60», «Sin ventas antes») → (IGUAL, tal cual). El glifo va como ícono aparte. */
internal fun v4SeparaCambio(texto: String): Pair<SentidoDelta, String> = when {
    texto.startsWith("▲") -> SentidoDelta.SUBE to texto.removePrefix("▲").trim()
    texto.startsWith("▼") -> SentidoDelta.BAJA to texto.removePrefix("▼").trim()
    else -> SentidoDelta.IGUAL to texto
}

/**
 * Una fila de «Por atender» dice «3 reembolsos por aprobar»: la cuenta pasa a una insignia a la derecha y el título queda «Reembolsos
 * por aprobar». Si el título no empieza con la cuenta (una alerta de inventario) se deja igual y sin insignia.
 */
internal fun v4TituloSinCuenta(titulo: String, cantidad: Int): Pair<String, Int?> {
    val prefijo = "$cantidad "
    if (cantidad > 0 && titulo.startsWith(prefijo) && titulo.length > prefijo.length) {
        return titulo.removePrefix(prefijo).replaceFirstChar { it.uppercase() } to cantidad
    }
    return titulo to null
}

/** El módulo (ícono) de cada fila de «Por atender», por su clave. */
internal fun v4ModuloDeAtencion(clave: String): String = when (clave) {
    "sin-emitir" -> "a_sinboletos"
    "disputas" -> "a_contracargos"
    "reembolsos" -> "a_reembolsos"
    "trabados" -> "a_atorados"
    else -> "eventos"
}

/** El canal de la orden que corresponde a cada grupo de Hoy; «otros» junta varios y no abre una lista sola. */
internal fun v4CanalDeOrden(clave: String): String? = when (clave) {
    "web" -> "WEB"
    "app" -> "MOBILE"
    "taquilla" -> "TAQUILLA"
    else -> null
}
