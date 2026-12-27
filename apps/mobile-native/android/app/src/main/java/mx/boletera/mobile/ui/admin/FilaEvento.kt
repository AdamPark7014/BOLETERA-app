package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.etiquetaEstadoEvento
import mx.boletera.mobile.data.ritmoSeDice
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio

/**
 * Un evento con todo lo que Hoy y Eventos enseñan: la lista de eventos (aforo, foto, sede) unida con su
 * ritmo de venta. Los dos lugares usan la misma pieza y la misma cuenta, así un evento dice lo mismo
 * en las dos pestañas (antes salía 43 % en una y 44 % en otra).
 */
internal data class EventoVista(
    val id: String,
    val titulo: String,
    val imagen: String?,
    val empieza: String?,
    val estado: String,
    val lugar: String,
    val vendidos: Int,
    val capacidad: Int,
    /** null = no hay ritmo para este evento (ya pasó, o no se pudo leer). */
    val ritmo: RitmoEvento?,
    /** Zona del evento (IANA): su hora y su «hoy / mañana» se dicen en ella, no en la del teléfono. null = Ciudad de México. */
    val zona: String? = null,
) {
    val porcentaje: Int get() = FormatoEquipo.porcentaje(vendidos, capacidad)
    val avance: Float get() = if (capacidad <= 0) 0f else (vendidos.toFloat() / capacidad).coerceIn(0f, 1f)
    val riesgo: Riesgo? get() = ritmo?.riesgo
    val terminado: Boolean get() = estado == "COMPLETED" || estado == "CANCELLED"

    /** Se vendió todo el aforo. */
    val agotado: Boolean get() = capacidad > 0 && vendidos >= capacidad

    /** ¿El ritmo compara algo? Sin meta de fecha (esperado 0 %), agotado o terminado no: ni «Esperado 0 %» ni «Al corriente». */
    val ritmoDice: Boolean get() = ritmo != null && ritmoSeDice(ritmo.ritmoEsperado, terminado, vendidos, capacidad)
    val esperado: Float? get() = ritmo?.takeIf { ritmoDice }?.ritmoEsperado?.toFloat()
    val esperadoPct: Int? get() = ritmo?.takeIf { ritmoDice }?.let { FormatoEquipo.porcentaje(it.ritmoEsperado * 100.0) }

    /** Va al corriente y además 5 puntos o más por delante de lo que pide la fecha. */
    val adelantado: Boolean
        get() = riesgo == Riesgo.AL_CORRIENTE && esperado?.let { Math.round((avance - it) * 100f) >= ADELANTO_MINIMO } == true
}

/** Cuántos puntos del aforo por delante del ritmo esperado hacen falta para decir «Adelantado». */
internal const val ADELANTO_MINIMO = 5

/** Une los eventos con su ritmo, en el orden de `base`: la lista de eventos o la del ritmo. */
internal fun eventosDeLista(eventos: List<EventoLista>, ritmo: List<RitmoEvento>): List<EventoVista> {
    val porId = ritmo.associateBy { it.id }
    return eventos.map { e ->
        EventoVista(e.id, e.titulo, e.imagen, e.empieza, e.estado, e.lugar, e.vendidos, porId[e.id]?.capacidad ?: e.capacidad, porId[e.id], e.zona)
    }
}

/** Los eventos del ritmo (los que vienen, por fecha) con la foto y el aforo de la lista cuando ya llegó. */
internal fun eventosDeRitmo(ritmo: List<RitmoEvento>, eventos: List<EventoLista>): List<EventoVista> {
    val porId = eventos.associateBy { it.id }
    return ritmo.map { r ->
        val e = porId[r.id]
        EventoVista(
            id = r.id,
            titulo = e?.titulo ?: r.titulo,
            imagen = e?.imagen,
            empieza = e?.empieza ?: r.empieza,
            estado = e?.estado ?: r.estado,
            lugar = e?.lugar.orEmpty(),
            vendidos = e?.vendidos ?: r.vendidos,
            capacidad = r.capacidad,
            ritmo = r,
            zona = e?.zona,
        )
    }
}

// ───────────────────────── La etiqueta de cada evento ─────────────────────────

/** De qué color va la etiqueta: el mismo semáforo en todas las pantallas. */
internal enum class TonoEtiqueta { EXITO, AVISO, PELIGRO, SUAVE }

internal data class EtiquetaEvento(val texto: String, val tono: TonoEtiqueta)

private fun tonoDeRiesgo(r: Riesgo): TonoEtiqueta = when (r) {
    Riesgo.AL_CORRIENTE -> TonoEtiqueta.EXITO
    Riesgo.VIGILAR -> TonoEtiqueta.AVISO
    Riesgo.EN_RIESGO -> TonoEtiqueta.PELIGRO
}

private fun tonoDeEstado(estado: String): TonoEtiqueta = when (estado) {
    "LIVE", "SCHEDULED" -> TonoEtiqueta.EXITO
    "CANCELLED" -> TonoEtiqueta.PELIGRO
    "RESCHEDULED" -> TonoEtiqueta.AVISO
    else -> TonoEtiqueta.SUAVE
}

/**
 * La palabra que acompaña a cada evento. Manda el estado cuando el evento no está a la venta («Borrador»,
 * «Terminado»: un borrador no va «al corriente»), luego «Agotado», luego «Adelantado» o el semáforo del ritmo. Sin una sola venta
 * no hay verde ni azul: a un día o menos de la función ya va atrasado. Mismas palabras y cortes que el panel (`ritmoDe`).
 * null = no hay nada que decir (a la venta y sin ritmo que comparar).
 */
internal fun etiquetaDeEvento(e: EventoVista, ahora: Long = System.currentTimeMillis()): EtiquetaEvento? = when {
    e.estado == "DRAFT" || e.terminado || e.estado == "RESCHEDULED" ->
        EtiquetaEvento(etiquetaEstadoEvento(e.estado), tonoDeEstado(e.estado))
    e.agotado -> EtiquetaEvento("Agotado", TonoEtiqueta.EXITO)
    e.ritmo != null && e.capacidad > 0 && e.vendidos <= 0 ->
        if ((FormatoEquipo.diasDeCalendarioHasta(e.empieza, ahora) ?: Int.MAX_VALUE) <= 1) {
            EtiquetaEvento(Riesgo.EN_RIESGO.etiqueta, TonoEtiqueta.PELIGRO)
        } else {
            EtiquetaEvento("Sin ventas aún", TonoEtiqueta.SUAVE)
        }
    e.ritmo != null && e.capacidad > 0 && !e.ritmoDice -> EtiquetaEvento("En venta", TonoEtiqueta.SUAVE)
    e.adelantado -> EtiquetaEvento("Adelantado", TonoEtiqueta.EXITO)
    e.riesgo != null && e.ritmoDice -> EtiquetaEvento(e.riesgo!!.etiqueta, tonoDeRiesgo(e.riesgo!!))
    e.estado != "SCHEDULED" -> EtiquetaEvento(etiquetaEstadoEvento(e.estado), tonoDeEstado(e.estado))
    else -> null
}

@Composable
private fun colorDeTono(t: TonoEtiqueta): Color {
    val piel = LocalPiel.current
    return when (t) {
        TonoEtiqueta.EXITO -> piel.exito
        TonoEtiqueta.AVISO -> piel.aviso
        TonoEtiqueta.PELIGRO -> piel.peligro
        TonoEtiqueta.SUAVE -> piel.tintaSuave
    }
}

// ───────────────────────── Texto sin cortes feos ─────────────────────────

private const val ESPACIO_FIJO = ' '

/**
 * Une trozos con « · » de modo que un renglón solo se parta ENTRE trozos: «en 5 días» nunca deja «días» solo
 * y el punto no abre un renglón. Es para fechas y horas, que son cortas.
 */
internal fun unirSinPartir(partes: List<String>): String =
    partes.map { it.trim() }.filter { it.isNotEmpty() }.joinToString("$ESPACIO_FIJO· ") { it.replace(' ', ESPACIO_FIJO) }

/** Igual, pero cada trozo sí puede partirse por sus espacios («Arena Monterrey · Monterrey»): los nombres pueden ser largos. */
internal fun unirLugares(partes: List<String>): String =
    partes.map { it.trim() }.filter { it.isNotEmpty() }.joinToString("$ESPACIO_FIJO· ")

/** Pega la última palabra a la anterior: «Función 2» no deja el «2» solo en el renglón de abajo. */
internal fun sinHuerfano(texto: String): String {
    val t = texto.trim()
    val i = t.lastIndexOf(' ')
    return if (i <= 0) t else t.substring(0, i) + ESPACIO_FIJO + t.substring(i + 1)
}

/** «dom 13 dic · 20:00 · Hora de Cancún · en 5 días», con cortes solo entre trozos; en la zona del evento (la nota solo si no es la de Ciudad de México). */
internal fun textoCuando(empieza: String?, ahora: Long, zona: String? = null): String {
    val fecha = AdminFechaZona.fechaConNota(empieza, zona).split(" · ")
    return unirSinPartir(fecha + AdminFechaZona.cuandoEs(empieza, ahora, zona))
}

private val CIUDAD_DE_MEXICO_AL_FINAL = Regex("·[\\s\u00A0]*Ciudad[\\s\u00A0]de[\\s\u00A0]México$")

/** Como [textoLugar], con la ciudad en «CDMX» para que quepa en un renglón; el nombre del recinto no se toca. */
internal fun lugarCorto(lugar: String): String = textoLugar(lugar).replace(CIUDAD_DE_MEXICO_AL_FINAL, "· CDMX")

/** «Arena Monterrey · Monterrey»: la sede y la ciudad, partibles solo entre una y otra o por sus espacios. */
internal fun textoLugar(lugar: String): String {
    val partes = lugar.split(" · ").map { it.trim() }.filter { it.isNotEmpty() }
    // Un trozo ya contenido en otro no se repite: «Arena Ciudad de México · Ciudad de México» → «Arena Ciudad de México»
    // (ADM-A4-14). Si dos son iguales, queda el primero.
    val claves = partes.map(::claveDeLugar)
    val unicas = partes.filterIndexed { i, _ ->
        claves.indices.none { j -> j != i && claves[j].contains(claves[i]) && (claves[j].length > claves[i].length || j < i) }
    }
    return unirLugares(unicas)
}

/** Minúsculas y sin acentos, para comparar nombres de sede y ciudad. */
internal fun claveDeLugar(texto: String): String =
    java.text.Normalizer.normalize(texto.lowercase(), java.text.Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").trim()

/** Los valores a partir de los cuales la tarjeta cambia de acomodo. */
internal const val LETRA_GRANDE = 1.15f
internal const val ANCHO_MINIMO_LADO_A_LADO_DP = 340f

/**
 * ¿La cifra del porcentaje baja debajo del texto? Pasa con letra grande (la cifra y el título no caben
 * juntos) o con una tarjeta angosta (teléfono chico o panel de tableta). Con esto el título y la sede
 * siempre tienen prioridad sobre el porcentaje y la etiqueta.
 */
internal fun tarjetaApilada(fontScale: Float, anchoTarjetaDp: Float): Boolean =
    fontScale > LETRA_GRANDE || anchoTarjetaDp < ANCHO_MINIMO_LADO_A_LADO_DP

/**
 * La tarjeta de un evento: póster (3:4, con la fecha), título, cuándo y dónde, el porcentaje, la barra de avance con la marca del
 * ritmo esperado, aforo y la etiqueta. Toda la tarjeta es tocable.
 *
 * Acomodo: el título y la sede mandan. Con espacio, el porcentaje va a la derecha del título y la etiqueta
 * abajo, junto a «Esperado»; sin espacio (letra grande o tarjeta angosta) el porcentaje y la etiqueta bajan
 * juntos arriba de la barra, y lo de abajo se parte en renglones enteros en vez de cortarse.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TarjetaEvento(
    e: EventoVista,
    ahora: Long,
    mostrarLugar: Boolean,
    resaltada: Boolean = false,
    /** La alerta de arriba ya habla de este evento: el chip no se repite debajo (ADM-A4-07). */
    sinEtiqueta: Boolean = false,
    onClick: () -> Unit,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val etiqueta = if (sinEtiqueta) null else etiquetaDeEvento(e)
    // Sin ritmo que comparar la barra va neutra (el morado no significaba nada); agotado va en verde.
    val colorBarra = when {
        e.agotado -> piel.exito
        e.riesgo != null -> colorDeRiesgo(e.riesgo!!)
        else -> piel.tintaSuave
    }
    // La cifra grande va con el tono oscurecido: el ámbar y el verde puros no llegaban a 4.5:1 sobre blanco.
    val colorCifra = if (e.agotado || e.riesgo != null) colorDeTextoSobreTinte(colorBarra, piel.oscura) else piel.tinta
    val escala = LocalDensity.current.fontScale
    val cuando = textoCuando(e.empieza, ahora, e.zona)
    val lugar = textoLugar(e.lugar)
    val esperado = e.esperadoPct?.takeIf { !e.terminado }

    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val apilada = tarjetaApilada(escala, maxWidth.value)
        Column(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .background(piel.superficie, forma)
                .border(if (resaltada) 2.dp else 1.dp, if (resaltada) piel.tinta else piel.borde, forma)
                .clickable(role = Role.Button, onClick = onClick)
                .padding(Esp.M),
        ) {
            Row(verticalAlignment = Alignment.Top) {
                PosterDeEvento(e.imagen, e.titulo, e.empieza, zona = e.zona)
                Spacer(Modifier.width(Esp.M))
                Column(Modifier.weight(1f)) {
                    Texto(sinHuerfano(e.titulo), peso = FontWeight.SemiBold, maxLineas = if (apilada) 4 else 2)
                    if (cuando.isNotBlank()) Texto(cuando, tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
                    if (mostrarLugar && lugar.isNotBlank()) Texto(lugar, tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
                }
                if (!apilada) {
                    Spacer(Modifier.width(Esp.S))
                    Cifra(FormatoEquipo.pctTexto(e.porcentaje), 24.sp, colorCifra)
                }
            }
            if (apilada) {
                Spacer(Modifier.height(Esp.S))
                FlowRow(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                    verticalArrangement = Arrangement.spacedBy(Esp.Mini),
                ) {
                    val centro = Modifier.align(Alignment.CenterVertically)
                    Cifra(FormatoEquipo.pctTexto(e.porcentaje), 24.sp, colorCifra, centro)
                    if (etiqueta != null) Etiquetita(etiqueta.texto, colorDeTono(etiqueta.tono), centro)
                }
            }
            Spacer(Modifier.height(Esp.S + 4.dp))
            BarraRitmo(e.avance, if (e.terminado) null else e.esperado, colorBarra)
            Spacer(Modifier.height(Esp.Mini))
            // Lo de abajo se acomoda solo: si no cabe en un renglón, cada dato pasa al siguiente entero.
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(Esp.Mini),
            ) {
                Texto(
                    "${FormatoEquipo.entero(e.vendidos)} de ${FormatoEquipo.entero(e.capacidad)} boletos",
                    Modifier.align(Alignment.CenterVertically),
                    tam = 14.sp,
                    color = piel.tintaSuave,
                    maxLineas = 2,
                    tabular = true,
                )
                val etiquetaAbajo = if (apilada) null else etiqueta
                if (esperado != null || etiquetaAbajo != null) {
                    Row(Modifier.align(Alignment.CenterVertically), verticalAlignment = Alignment.CenterVertically) {
                        if (esperado != null) {
                            Texto("Esperado ${FormatoEquipo.pctTexto(esperado)}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 1, tabular = true)
                        }
                        if (esperado != null && etiquetaAbajo != null) Spacer(Modifier.width(Esp.S))
                        if (etiquetaAbajo != null) Etiquetita(etiquetaAbajo.texto, colorDeTono(etiquetaAbajo.tono))
                    }
                }
            }
        }
    }
}
