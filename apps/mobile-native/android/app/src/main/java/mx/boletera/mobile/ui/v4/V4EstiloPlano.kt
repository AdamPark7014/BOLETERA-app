package mx.boletera.mobile.ui.v4

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import mx.boletera.mobile.ui.mapa.CapaPlano
import mx.boletera.mobile.ui.mapa.EstiloPlano

/*
 * La piel v4 del plano de Elegir lugares: del fondo de la pantalla (Marfil o Noche) y del color del evento salen todos los colores
 * del plano, para que el recinto se vea del mismo mundo que la pantalla y no como un lienzo negro pegado encima. Nada se escribe
 * a mano: todo es de `V4Colores`, `V4Tinte` y `V4Oro`.
 */

private fun Color.argb(): Long = toArgb().toUInt().toLong()

/** La piel del plano para esta apariencia, este evento y esta capa («Precio» u «Ocupación»). */
fun v4EstiloPlano(c: V4Colores, t: V4Tinte, capa: CapaPlano): EstiloPlano = EstiloPlano(
    oscuro = c.oscuro,
    capa = capa,
    fondo = c.bg.argb(),
    fondoSuave = c.card.argb(),
    rampa = t.rampa.map { it.argb() },
    hayLugares = c.ok.argb(),
    quedanPocos = c.warn.argb(),
    casiLleno = c.bad.argb(),
    sinDato = c.seatOff.argb(),
    agotada = c.bg2.argb(),
    agotadaBorde = c.seatOff.argb(),
    sinVenta = c.bg2.argb(),
    ocupado = c.seatOff.argb(),
    ocupadoMarca = c.tx3.argb(),
    apartado = (if (c.oscuro) V4Oro.C700 else V4Oro.C200).argb(),
    aro = (if (c.oscuro) V4Oro.C300 else V4Oro.C400).argb(),
    elegidoCara = (if (c.oscuro) V4Oro.C300 else V4Negro).argb(),
    elegidoTinta = (if (c.oscuro) V4Negro else V4Oro.C200).argb(),
    fila = c.tx3.argb(),
    pildora = c.ink.argb(),
    pildoraTinta = c.onInk.argb(),
    pildoraElegida = V4Oro.C200.argb(),
    pildoraElegidaTinta = V4Negro.argb(),
    vidrio = c.glass.argb(),
    vidrioLinea = c.line2.argb(),
    tintaControl = c.tx.argb(),
    sombra = if (c.oscuro) 0.50f else 0.10f,
    mezcla = if (c.oscuro) 0.80f else 0.92f,
)
