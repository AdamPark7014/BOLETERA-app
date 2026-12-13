package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.etiquetaEstadoEvento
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
) {
    val porcentaje: Int get() = FormatoEquipo.porcentaje(vendidos, capacidad)
    val avance: Float get() = if (capacidad <= 0) 0f else (vendidos.toFloat() / capacidad).coerceIn(0f, 1f)
    val riesgo: Riesgo? get() = ritmo?.riesgo
    val esperado: Float? get() = ritmo?.ritmoEsperado?.toFloat()
    val esperadoPct: Int? get() = ritmo?.let { FormatoEquipo.porcentaje(it.ritmoEsperado * 100.0) }
    val terminado: Boolean get() = estado == "COMPLETED" || estado == "CANCELLED"
}

/** Une los eventos con su ritmo, en el orden de `base`: la lista de eventos o la del ritmo. */
internal fun eventosDeLista(eventos: List<EventoLista>, ritmo: List<RitmoEvento>): List<EventoVista> {
    val porId = ritmo.associateBy { it.id }
    return eventos.map { e ->
        EventoVista(e.id, e.titulo, e.imagen, e.empieza, e.estado, e.lugar, e.vendidos, e.capacidad, porId[e.id])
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
            capacidad = e?.capacidad ?: r.capacidad,
            ritmo = r,
        )
    }
}

/**
 * La tarjeta de un evento: foto, título (hasta 2 líneas), cuándo, avance a todo el ancho con la marca del
 * ritmo esperado, aforo y el semáforo en palabras. Toda la tarjeta es tocable.
 */
@Composable
internal fun TarjetaEvento(
    e: EventoVista,
    ahora: Long,
    mostrarLugar: Boolean,
    onClick: () -> Unit,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val color = e.riesgo?.let { colorDeRiesgo(it) } ?: MoradoEventos
    // Con la letra grande (accesibilidad) el semáforo no cabe al lado del texto: baja debajo de la sede,
    // a la derecha solo queda la cifra, y fecha y sede se parten en renglones enteros (sin «·» colgando).
    val letraGrande = LocalDensity.current.fontScale > 1.15f
    val partesCuando = listOf(FormatoEquipo.fechaEvento(e.empieza), FormatoEquipo.cuandoEmpieza(e.empieza, ahora))
        .filter { it.isNotBlank() }
    val partesLugar = if (letraGrande) e.lugar.split(" · ").filter { it.isNotBlank() } else listOf(e.lugar).filter { it.isNotBlank() }
    val r = e.riesgo
    val etiqueta: (@Composable () -> Unit)? = when {
        r != null && !e.terminado -> {{ EtiquetaDeRiesgo(r) }}
        e.terminado || e.estado != "SCHEDULED" -> {{ Etiquetita(etiquetaEstadoEvento(e.estado), colorDeEstado(e.estado)) }}
        else -> null
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(Esp.M),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            MiniaturaEvento(e.imagen, e.titulo)
            Spacer(Modifier.width(Esp.M))
            Column(Modifier.weight(1f)) {
                Texto(e.titulo, peso = FontWeight.SemiBold, maxLineas = 2)
                if (letraGrande) {
                    partesCuando.forEach { Texto(it, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2) }
                } else if (partesCuando.isNotEmpty()) {
                    Texto(partesCuando.joinToString(" · "), tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                }
                if (mostrarLugar) partesLugar.forEach { Texto(it, tam = 14.sp, color = piel.tintaSuave, maxLineas = if (letraGrande) 2 else 1) }
                if (letraGrande && etiqueta != null) {
                    Spacer(Modifier.height(Esp.Mini))
                    etiqueta()
                }
            }
            Spacer(Modifier.width(Esp.S))
            Column(horizontalAlignment = Alignment.End) {
                Cifra(FormatoEquipo.pctTexto(e.porcentaje), 24.sp, color)
                if (!letraGrande && etiqueta != null) etiqueta()
            }
        }
        Spacer(Modifier.height(Esp.S + 4.dp))
        BarraRitmo(e.avance, if (e.terminado) null else e.esperado, color)
        Spacer(Modifier.height(Esp.Mini))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Texto(
                "${FormatoEquipo.entero(e.vendidos)} de ${FormatoEquipo.entero(e.capacidad)} boletos",
                tam = 14.sp,
                color = piel.tintaSuave,
                maxLineas = 1,
                tabular = true,
            )
            val esperado = e.esperadoPct
            if (esperado != null && !e.terminado) {
                Texto("Esperado ${FormatoEquipo.pctTexto(esperado)}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 1, tabular = true)
            }
        }
    }
}
