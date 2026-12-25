package mx.boletera.mobile.ui.v4

import java.text.SimpleDateFormat
import java.util.Locale
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Guardado
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.data.estadoDeGuardado
import mx.boletera.mobile.ui.comprador.precio

/*
 * Lógica pura de «Guardados» (láminas 147 y 148): qué chip lleva cada tarjeta. Se prueba en la JVM. Todo sale de lo que manda el
 * API (lista de guardados y ficha pública del evento); aquí no se calcula ningún precio ni se inventa un estado: sin ficha no hay chip.
 */

/** El color del chip: champaña (la venta aún no abre), azul (precio), gris (ya no hay o ya pasó) o rojo (cancelado). */
enum class V4TonoDeChip { ORO, PRECIO, GRIS, ERROR }

data class V4ChipDeGuardado(val texto: String, val tono: V4TonoDeChip)

object V4GuardadosLogica {
    private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

    /** Cuántas fichas se piden como mucho por visita: la ficha trae el mapa del recinto y puede pesar. */
    const val TOPE_DE_FICHAS = 12

    /** ¿Ya no hay nada que hacer con este evento? (cancelado o ya pasó): su cartel se ve apagado. */
    fun apagado(g: Guardado, ahora: Long): Boolean = estadoDeGuardado(g, ahora, FormatoEquipo.parseInstante(g.inicio)) != null

    /** Los eventos cuya ficha hace falta para saber su chip, en el orden de la lista. */
    fun fichasPorPedir(items: List<Guardado>, ahora: Long): List<Guardado> =
        items.filter { !it.conDecision && !apagado(it, ahora) }.take(TOPE_DE_FICHAS)

    /**
     * Un solo chip por tarjeta, lo que sirve para decidir: «Cancelado» y «Ya pasó» (las reglas de siempre), «Abre lun 22 feb · 10:00»,
     * «Agotado» (con « · en lista» solo si la persona se apuntó a la lista de espera) o «Desde $812.00» (precio final del API).
     */
    fun chip(g: Guardado, ficha: CatalogEvent?, ahora: Long, enListaDeEspera: Boolean = false): V4ChipDeGuardado? {
        estadoDeGuardado(g, ahora, FormatoEquipo.parseInstante(g.inicio))?.let {
            return V4ChipDeGuardado(it, if (g.cancelado) V4TonoDeChip.ERROR else V4TonoDeChip.GRIS)
        }
        if (g.conDecision) {
            abreVenta(g.ventaAbre, ahora, g.timezone)?.let { return V4ChipDeGuardado(it, V4TonoDeChip.ORO) }
            if (g.agotado == true) return V4ChipDeGuardado(if (enListaDeEspera) "Agotado · en lista" else "Agotado", V4TonoDeChip.GRIS)
            return g.precioDesde?.takeIf { it > 0 }?.let { V4ChipDeGuardado("Desde ${precio(it)}", V4TonoDeChip.PRECIO) }
        }
        if (ficha == null) return null
        abreVenta(ficha.salesStartAt, ahora, ficha.timezone ?: g.timezone)?.let { return V4ChipDeGuardado(it, V4TonoDeChip.ORO) }
        if (ficha.offers.isNotEmpty() && ficha.offers.all { it.agotada }) {
            return V4ChipDeGuardado(if (enListaDeEspera) "Agotado · en lista" else "Agotado", V4TonoDeChip.GRIS)
        }
        return ficha.minPriceAllIn.takeIf { it > 0 }?.let { V4ChipDeGuardado("Desde ${precio(it)}", V4TonoDeChip.PRECIO) }
    }

    /**
     * «Abre lun 22 feb · 10:00» (o «hoy» / «mañana»), en la hora del recinto y en 24 h; « · hora de Cancún» si no es la de Ciudad de
     * México. Null si la venta ya abrió o el evento no la tiene programada.
     */
    fun abreVenta(salesStartAt: String?, ahora: Long, zona: String? = null): String? {
        val ms = FormatoEquipo.parseInstante(salesStartAt) ?: return null
        if (ms <= ahora) return null
        val huso = ZonaDelEvento.zona(zona)
        val dia = when (V4InicioBoletoLogica.diasHasta(ms, ahora, huso)) {
            0 -> "hoy"
            1 -> "mañana"
            else -> SimpleDateFormat("EEE d MMM", LOCALE_MX).also { it.timeZone = huso }.format(ms).lowercase(LOCALE_MX).replace(".", "")
        }
        return listOfNotNull("Abre $dia · ${V4EventoLogica.hora24(salesStartAt, zona)}", ZonaDelEvento.etiqueta(zona, ms)).joinToString(" · ")
    }
}
