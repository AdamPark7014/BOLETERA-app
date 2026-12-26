package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.textoCuentaRegresiva
import mx.boletera.mobile.ui.comprador.GrupoBoletos
import mx.boletera.mobile.ui.comprador.eventoYaPaso
import mx.boletera.mobile.ui.comprador.resumenDeGrupo
import mx.boletera.mobile.ui.comprador.textoCantidadBoletos

/*
 * Lógica pura de Boletos v4 (maqueta 12): qué chip lleva cada evento y qué lee el lector de pantalla. De dónde salen los boletos, cómo
 * se agrupan y se ordenan (`agruparBoletos`) y qué pasa al tocar un evento son los de siempre; esto solo decide lo que se escribe.
 */

/** Cómo se pinta el chip de la tarjeta: la cuenta de días (azul, con punto), un aviso (ámbar) o algo malo (rojo). */
enum class V4TonoChipDeEvento { Dias, Aviso, Malo }

/** El chip que acompaña a un evento de la lista: lo que cambió (cancelado, nueva fecha) manda sobre la cuenta de días. */
data class V4ChipDeEvento(val texto: String, val tono: V4TonoChipDeEvento)

object V4BoletosLogica {
    /** Más allá de esto la fecha ya dice todo y «En 400 días» solo estorba (igual que en el iPhone). */
    const val MAXIMO_DE_DIAS = 60

    /** Las dos pestañas de la lista, con su cuenta: «Próximos 2», «Pasados 12»; sin cuenta cuando no hay ninguno. */
    fun pestanas(proximos: Int, pasados: Int): List<String> =
        listOf("Próximos" to proximos, "Pasados" to pasados).map { (nombre, n) -> if (n > 0) "$nombre $n" else nombre }

    /** El renglón de abajo de la tarjeta: «Fila C, 7 y 8» si todos son de una fila numerada; si no, «2 boletos». */
    fun lugares(boletos: List<WalletTicket>): String {
        val fila = boletos.firstOrNull()?.row?.trim().orEmpty()
        val asientos = V4InicioBoletoLogica.lugares(boletos)
        return if (asientos != null && fila.isNotEmpty()) "Fila $fila, $asientos" else textoCantidadBoletos(boletos.size)
    }

    /**
     * La cuenta dentro del boleto. De dos días en adelante son los mismos días de calendario del recinto que [etiquetaDeDias] («En 3
     * días» en la lista, «Faltan 3 días» aquí); hoy y mañana se cuentan en horas. Null si ya empezó o no trae fecha.
     */
    fun cuentaDelBoleto(inicio: String?, ahora: Long, zona: String? = null): String? {
        val empieza = FormatoEquipo.parseInstante(inicio) ?: return null
        val dias = FormatoEquipo.diasDeCalendarioHasta(inicio, ahora, zona) ?: return null
        return if (dias >= 2) "Faltan $dias días" else textoCuentaRegresiva(empieza - ahora)
    }

    /** «Hoy», «Mañana», «En 7 días»; null si el evento ya pasó, no trae fecha o falta mucho. Días de calendario de México. */
    fun etiquetaDeDias(inicio: String?, ahora: Long, zona: String? = null): String? {
        val dias = FormatoEquipo.diasDeCalendarioHasta(inicio, ahora, zona) ?: return null
        if (eventoYaPaso(inicio, ahora)) return null
        if (dias < 0 || dias > MAXIMO_DE_DIAS) return null
        return when (dias) {
            0 -> "Hoy"
            1 -> "Mañana"
            else -> "En $dias días"
        }
    }

    /**
     * El chip de la tarjeta. Un evento cancelado o con nueva fecha lo dice aunque ya haya pasado; la cuenta de días solo en los
     * próximos.
     */
    fun chip(evento: WalletEvent, pasado: Boolean, ahora: Long): V4ChipDeEvento? {
        if (evento.cancelado) return V4ChipDeEvento("Cancelado", V4TonoChipDeEvento.Malo)
        if (evento.reprogramado) return V4ChipDeEvento("Nueva fecha", V4TonoChipDeEvento.Aviso)
        if (pasado) return null
        val texto = etiquetaDeDias(evento.startsAt, ahora, evento.timezone) ?: return null
        return V4ChipDeEvento(texto, V4TonoChipDeEvento.Dias)
    }

    /**
     * El texto del cuándo de la tarjeta: «sáb 27 feb · 21:00» (24 h, hora del recinto) y « · hora de Cancún» si no es la de Ciudad de
     * México; vacío si el evento no trae fecha.
     */
    fun cuando(inicio: String?, zona: String? = null): String = V4EventoLogica.diaYHora24(inicio, zona)

    /** Lo que lee TalkBack de una tarjeta: título, cuándo, dónde, el chip y cuántos boletos (y de qué zona). */
    fun etiquetaAccesible(grupo: GrupoBoletos, chip: V4ChipDeEvento?, estadoDePasado: String?): String {
        val e = grupo.evento
        val partes = mutableListOf(e.title)
        cuando(e.startsAt, e.timezone).takeIf { it.isNotEmpty() }?.let { partes += it }
        e.venue?.takeIf { it.isNotBlank() }?.let { partes += it }
        chip?.let { partes += it.texto }
        estadoDePasado?.let { partes += it }
        partes += resumenDeGrupo(grupo)
        return partes.joinToString(", ")
    }
}
