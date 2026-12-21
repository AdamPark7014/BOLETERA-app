package mx.boletera.mobile.ui.v4

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.etiquetaEstadoEvento
import mx.boletera.mobile.ui.admin.EtiquetaEvento
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.TonoEtiqueta
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.etiquetaDeEvento
import mx.boletera.mobile.ui.admin.notaDeDinero
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * El evento por dentro, diseño v4 (maqueta 31-evento-resumen): cabecera de arte con el artista a la derecha y el título a la
 * izquierda (nunca texto sobre la cara), pestañas en pastilla y, en Resumen, la tarjeta oscura con los boletos vendidos, el anillo
 * contra lo que pide la fecha y tres cifras. Las demás pestañas (Zonas, Días, Dinero, Gestionar) siguen con su contenido.
 */

/** Un tile de color con un glifo blanco: el módulo de una cifra o de una fila (verde Disponibles, ámbar Apartados, azul Cobrado…). */
@Composable
internal fun V4TileDeGlifo(@DrawableRes glifo: Int, color: Color, modifier: Modifier = Modifier, tam: Dp = 40.dp) {
    val forma = RoundedCornerShape(tam * 0.28f)
    Box(
        modifier
            .size(tam)
            .clip(forma)
            .background(Brush.verticalGradient(listOf(lerp(color, Color.White, 0.16f), color))),
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, Color.White, tam = tam * 0.56f)
    }
}

/** Píldora de estado sobre una foto o una tarjeta oscura: punto y palabra del tono, fondo sólido (foto) o translúcido (tarjeta). */
@Composable
internal fun V4PildoraSobreOscuro(texto: String, tono: V4Tono, solida: Boolean, modifier: Modifier = Modifier) {
    val (fondo, letra) = when (tono) {
        V4Tono.Ok -> if (solida) Color(0xFF30C75E) to Color(0xFF042B12) else Color(0xFF30C75E).copy(alpha = 0.18f) to Color(0xFF4FE283)
        V4Tono.Info -> if (solida) Color(0xFF8DB3FF) to Color(0xFF0A1C3D) else Color(0xFF8DB3FF).copy(alpha = 0.18f) to Color(0xFF9CC0FF)
        V4Tono.Atencion -> if (solida) Color(0xFFF5B83D) to Color(0xFF3A2500) else Color(0xFFF5B83D).copy(alpha = 0.18f) to Color(0xFFFFCB6B)
        V4Tono.Error -> if (solida) Color(0xFFFF6B5E) to Color(0xFF3A0B07) else Color(0xFFFF6B5E).copy(alpha = 0.18f) to Color(0xFFFF9B8F)
        V4Tono.Neutro -> if (solida) Color.White.copy(alpha = 0.22f) to Color.White else Color.White.copy(alpha = 0.12f) to Color.White.copy(alpha = 0.85f)
    }
    Row(
        modifier.clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 14.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(letra))
        Spacer(Modifier.width(8.dp))
        Text(texto, color = letra, style = V4Letra.LabelStrong, maxLines = 2)
    }
}

private fun tonoDeEstadoEvento(estado: String): V4Tono = when (estado) {
    "LIVE", "SCHEDULED" -> V4Tono.Ok
    "CANCELLED" -> V4Tono.Error
    "RESCHEDULED" -> V4Tono.Atencion
    else -> V4Tono.Neutro
}

/**
 * La cabecera de arte: la foto del evento a la derecha con la cara libre, un fondo oscuro que la funde con la columna del texto a
 * la izquierda (volver, estado, título, cuándo y dónde). Con letra enorme el texto crece hacia abajo y la foto se queda de fondo.
 */
@Composable
internal fun V4CabeceraDeEvento(
    titulo: String,
    cuando: String,
    lugar: String,
    imagen: String?,
    estado: String?,
    mostrarVolver: Boolean,
    volverA: String,
    onVolver: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val t = LocalV4Tinte.current
    val forma = RoundedCornerShape(30.dp)
    val fondo = lerp(Color(0xFF07080C), t.evDeep, 0.30f)
    Box(modifier.fillMaxWidth().clip(forma).background(fondo)) {
        Box(Modifier.matchParentSize()) {
            V4ImagenEvento(
                imagen, titulo,
                Modifier.align(Alignment.CenterEnd).fillMaxHeight().fillMaxWidth(0.64f),
                anchoPx = 900, tituloDeRespaldo = false,
            )
            // El fondo se funde con la foto de izquierda a derecha: el texto vive sobre el oscuro y la cara queda limpia.
            Box(
                Modifier.matchParentSize().background(
                    Brush.horizontalGradient(0f to fondo, 0.34f to fondo, 0.60f to fondo.copy(alpha = 0.55f), 0.80f to Color.Transparent),
                ),
            )
            // Un velo abajo para que la fecha y la sede se lean aunque la foto sea clara.
            Box(
                Modifier.matchParentSize().background(
                    Brush.verticalGradient(0.50f to Color.Transparent, 1f to fondo.copy(alpha = 0.78f)),
                ),
            )
        }
        Column(
            Modifier.fillMaxWidth().heightIn(min = 250.dp).padding(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            if (mostrarVolver) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver a $volverA", onVolver, sobreArte = true, tam = 48.dp)
            } else {
                Spacer(Modifier.height(1.dp))
            }
            Column(Modifier.widthIn(max = 230.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (estado != null) V4PildoraSobreOscuro(etiquetaEstadoEvento(estado), tonoDeEstadoEvento(estado), solida = true)
                Text(
                    titulo,
                    color = Color.White,
                    style = V4Letra.Title.copy(fontSize = 30.sp, lineHeight = 34.sp),
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                if (cuando.isNotBlank()) Text(cuando, color = Color.White.copy(alpha = 0.92f), style = V4Letra.LabelStrong, maxLines = 3)
                if (lugar.isNotBlank()) Text(lugar, color = Color.White.copy(alpha = 0.78f), style = V4Letra.Label, maxLines = 3)
            }
        }
    }
}

/** Las pestañas del evento en pastilla, en una fila que corre de lado: Resumen · Zonas · Días · Dinero · Gestionar. */
@Composable
internal fun V4PestanasDeEvento(etiquetas: List<String>, activa: Int, onElegir: (Int) -> Unit, modifier: Modifier = Modifier) {
    androidx.compose.foundation.lazy.LazyRow(
        modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = V4Dim.Pad),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        androidx.compose.foundation.lazy.itemsIndexed(etiquetas) { i, e ->
            V4ChipFiltro(e, activo = i == activa, onClick = { onElegir(i) })
        }
    }
}

/**
 * La pestaña Resumen: la tarjeta oscura de boletos vendidos (cifra, anillo, ritmo esperado y «Ver N órdenes»), tres cifras
 * (Disponibles, Apartados si hay, Ya entraron) y lo cobrado por órdenes si hay órdenes. Las reglas de cada cifra son las de siempre.
 */
@Composable
internal fun V4ResumenDeEvento(r: ResumenEvento, ritmo: RitmoEvento?, onVerOrdenes: () -> Unit) {
    val c = LocalV4.current
    val tx = r.totales
    val letraEnorme = LocalDensity.current.fontScale > 1.3f
    val ev = remember(r, ritmo) {
        EventoVista(r.id, r.titulo, r.imagen, r.empieza, r.estado, r.lugar, tx.vendidos, tx.capacidad, ritmo)
    }
    // La tarjeta es oscura en Marfil y en Noche; su acento es el color del evento en su versión brillante.
    val matiz = LocalV4Tinte.current.matiz
    val tinte = remember(matiz) { V4Tinte.de(matiz, oscuro = true) }
    val etiqueta = etiquetaDeEvento(ev)?.takeIf { it.texto != etiquetaEstadoEvento(r.estado) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TarjetaDeBoletos(r, ev, etiqueta, tinte, letraEnorme, onVerOrdenes)
        val tiles = buildList {
            add(Triple("Disponibles", FormatoEquipo.entero(tx.disponibles), Triple(V4Gl.TicketFill, V4Modulos.Esmeralda, "")))
            if (tx.retenidos > 0) add(Triple("Apartados", FormatoEquipo.entero(tx.retenidos), Triple(V4Gl.Clock, V4Modulos.Ambar, "En compra, todavía sin pagar")))
            add(Triple("Ya entraron", FormatoEquipo.entero(tx.adentro), Triple(V4AdminGl.PuertaRelleno, V4Modulos.Violeta, "")))
        }
        if (letraEnorme) {
            tiles.forEach { (nombre, cifra, g) ->
                V4Tarjeta(relleno = PaddingValues(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        V4TileDeGlifo(g.first, g.second)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(nombre, color = c.tx2, style = V4Letra.Label)
                            Text(cifra, color = c.tx, style = V4Letra.FigM, maxLines = 1)
                        }
                    }
                }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                tiles.forEach { (nombre, cifra, g) ->
                    V4Tarjeta(Modifier.weight(1f), relleno = PaddingValues(14.dp)) {
                        V4TileDeGlifo(g.first, g.second)
                        Spacer(Modifier.height(12.dp))
                        Text(nombre, color = c.tx2, style = V4Letra.Label, maxLines = 2)
                        TextoQueSeEncoge(cifra, V4Letra.FigM, c.tx)
                    }
                }
            }
        }
        // Sin órdenes no hay cifra que poner en «Cobrado»: solo la frase de abajo, una vez.
        if (tx.ordenes > 0) {
            V4Tarjeta(relleno = PaddingValues(horizontal = 16.dp, vertical = 16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    V4TileDeGlifo(V4AdminGl.Dolar, V4Modulos.Azul, tam = 48.dp)
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f)) {
                        Text("Cobrado por órdenes", color = c.tx2, style = V4Letra.Label)
                        TextoQueSeEncoge(v4Pesos(tx.ingresoBoletos), V4Letra.FigL, c.tx)
                    }
                }
            }
        }
        notaDeDinero(r)?.let { Text(it, color = c.tx3, style = V4Letra.Meta, modifier = Modifier.padding(horizontal = 4.dp)) }
    }
}

@Composable
private fun TarjetaDeBoletos(
    r: ResumenEvento,
    ev: EventoVista,
    etiqueta: EtiquetaEvento?,
    tinte: V4Tinte,
    letraEnorme: Boolean,
    onVerOrdenes: () -> Unit,
) {
    val t = r.totales
    val forma = RoundedCornerShape(V4Dim.RXl)
    val negro = Color(0xFF0A0A0D)
    val champana = V4Oro.C300
    val atrasada = ev.ritmo?.takeIf { it.enAlerta && ev.ritmoDice && it.puntosDeAtraso > 0 }
    val porcentaje = t.porcentajeVendido
    Column(
        Modifier
            .fillMaxWidth()
            .v4Sombra(2, forma)
            .clip(forma)
            .background(negro)
            .drawBehind {
                drawRect(
                    Brush.radialGradient(
                        listOf(tinte.evDeep.copy(alpha = 0.85f), Color.Transparent),
                        center = Offset(size.width, 0f),
                        radius = size.width * 0.95f,
                    ),
                )
            }
            .border(1.dp, champana.copy(alpha = 0.22f), forma)
            .padding(22.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Boletos vendidos", color = champana, style = V4Letra.LabelStrong.copy(fontSize = 15.sp), modifier = Modifier.weight(1f), maxLines = 2)
            if (etiqueta != null) {
                Spacer(Modifier.width(8.dp))
                V4PildoraSobreOscuro(etiqueta.texto, v4TonoDeEtiqueta(etiqueta), solida = false)
            }
        }
        Spacer(Modifier.height(14.dp))
        val anillo: @Composable () -> Unit = {
            V4AnilloMeta(
                progreso = ev.avance,
                arco = tinte.ev,
                pista = Color.White.copy(alpha = 0.12f),
                marca = Color.White,
                descripcion = v4DescripcionDeAnillo(porcentaje, "vendido", ev.esperadoPct),
                tam = 112.dp,
                grosor = 12.dp,
                esperado = ev.esperado,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text("$porcentaje", color = Color.White, style = V4Letra.FigL.copy(fontSize = 30.sp, lineHeight = 34.sp), maxLines = 1)
                        Text(" %", color = Color.White.copy(alpha = 0.8f), style = V4Letra.LabelStrong, modifier = Modifier.padding(bottom = 4.dp), maxLines = 1)
                    }
                    Text("vendido", color = Color.White.copy(alpha = 0.7f), style = V4Letra.Meta, maxLines = 1)
                }
            }
        }
        val cifra: @Composable (Modifier) -> Unit = { m ->
            Column(m) {
                TextoQueSeEncoge(FormatoEquipo.entero(t.vendidos), V4Letra.FigXl.copy(fontSize = 58.sp, lineHeight = 62.sp), Color.White)
                Text("de ${FormatoEquipo.entero(t.capacidad)} del aforo", color = Color.White.copy(alpha = 0.72f), style = V4Letra.Body)
            }
        }
        if (letraEnorme) {
            cifra(Modifier.fillMaxWidth())
            Spacer(Modifier.height(16.dp))
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { anillo() }
        } else {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                cifra(Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                anillo()
            }
        }
        if (ev.ritmoDice && ev.esperadoPct != null) {
            Spacer(Modifier.height(16.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(width = 3.dp, height = 18.dp).clip(RoundedCornerShape(2.dp)).background(Color.White))
                Spacer(Modifier.width(12.dp))
                Text(
                    "Esperado por la fecha: ${FormatoEquipo.pctTexto(ev.esperadoPct!!)}",
                    color = Color.White.copy(alpha = 0.86f),
                    style = V4Letra.Label.copy(fontFeatureSettings = "tnum"),
                )
            }
        }
        // «Al corriente» ya lo dice la etiqueta de arriba: la frase solo habla cuando hay atraso que explicar.
        if (atrasada != null) {
            Text(
                "Va ${atrasada.puntosDeAtraso} puntos abajo del ritmo esperado por la fecha.",
                color = Color.White,
                style = V4Letra.Label,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
        // El camino a las órdenes de este evento va junto al avance: no hay que bajar hasta el final.
        if (t.ordenes > 0) {
            Spacer(Modifier.height(18.dp))
            V4Boton("Ver ${cuantos(t.ordenes, "orden", "órdenes")}", onVerOrdenes, estilo = V4EstiloBoton.Champana)
        }
    }
}
