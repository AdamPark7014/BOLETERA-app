package mx.boletera.mobile.ui.comprador

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.TopBarBT
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum

/*
 * Piezas de la interfaz del comprador sobre la base común (`ui/comun`): botón de 56 dp con radio 14,
 * campo de 56 dp con radio 14, chips de 48 dp con radio 20 y título de 28 sp. Los botones y el título son
 * los de `BotonBT` y `TopBarBT`; aquí solo se les pone el nombre que ya usan las pantallas del comprador.
 *
 * Todo el texto sale de la escala de `Tipo` (12, 14, 16, 20, 24, 28, 48) y de la familia Archivo. Con letra
 * grande el texto se reacomoda (más renglones, piezas apiladas) y nunca se corta un precio ni una fecha.
 */

object MedidasComprador {
    /** Margen lateral común a los cinco perfiles (`Esp.Margen`, 16 dp). */
    val MargenH = Esp.Margen
    val RadioBoton = Radio.Boton
    val AltoBoton = Alto.Boton
    val AltoCampo = Alto.Campo
    val RadioChip = Radio.Chip
    val FondoTarjeta = Color(0xFF141414)
    val BordeTarjeta = Color(0xFF2A2A2A)
    val BordeChip = Color(0xFF3A3A3A)
    val BordeBarra = Color(0xFF1F1F1F)
    val FondoBarra = Color(0xFF0D0D0D)
}

/* ── Botones y título: los de la base común ── */

@Composable
fun BotonPrimario(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    cargando: Boolean = false,
    icono: ImageVector? = null,
    anchoCompleto: Boolean = true,
) {
    BotonBT(texto, onClick, modifier, EstiloBoton.Primario, cargando = cargando, habilitado = enabled, icono = icono, anchoCompleto = anchoCompleto)
}

@Composable
fun BotonSecundario(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    icono: ImageVector? = null,
    anchoCompleto: Boolean = true,
) {
    BotonBT(texto, onClick, modifier, EstiloBoton.Secundario, habilitado = enabled, icono = icono, anchoCompleto = anchoCompleto)
}

/**
 * Título de pantalla: flecha de 48 dp (si hay a dónde volver), título en Archivo de 28 sp y subtítulo de 14 sp.
 * Las raíces de pestaña (Buscar, Boletos) no llevan flecha. `compacto` lo pone todo en un renglón de 48 dp
 * (teclado abierto o teléfono horizontal).
 */
@Composable
fun BarraTitulo(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    onVolver: (() -> Unit)? = null,
    compacto: Boolean = false,
    acciones: @Composable RowScope.() -> Unit = {},
) {
    TopBarBT(titulo, modifier, subtitulo = subtitulo, onAtras = onVolver, compacto = compacto, acciones = acciones)
}

/* ── Chips ── */

/** Chip de 48 dp (el alto táctil completo). Activo = relleno crema. */
@Composable
fun ChipBT(texto: String, activo: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val forma = RoundedCornerShape(MedidasComprador.RadioChip)
    Box(
        modifier
            .heightIn(min = Alto.Toque)
            .clip(forma)
            .then(
                if (activo) Modifier.background(Marca.Tinta)
                else Modifier.border(BorderStroke(1.dp, MedidasComprador.BordeChip), forma),
            )
            .selectable(selected = activo, role = Role.Tab, onClick = onClick)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            texto,
            color = if (activo) Marca.Negro else Marca.Tinta,
            style = if (activo) Tipo.Secundario.seminegrita() else Tipo.Secundario,
            maxLines = 1,
        )
    }
}

/** Chip dorado que se puede quitar con la ×. */
@Composable
fun ChipQuitable(texto: String, onQuitar: () -> Unit) {
    Row(
        Modifier
            .heightIn(min = Alto.Toque)
            .clip(RoundedCornerShape(MedidasComprador.RadioChip))
            .background(Marca.Dorado.copy(alpha = 0.22f))
            .semantics(mergeDescendants = true) { contentDescription = "$texto. Quitar" }
            .clickable(role = Role.Button, onClickLabel = "Quitar $texto", onClick = onQuitar)
            .padding(start = Esp.M, end = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(texto, color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita(), maxLines = 2)
        Spacer(Modifier.width(Esp.S))
        Icon(Icons.Filled.Close, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(16.dp))
    }
}

/** Etiqueta chica sin acción: urgencia, estado, tipo de boleto. */
@Composable
fun Insignia(texto: String, fondo: Color, tinta: Color, modifier: Modifier = Modifier) {
    Text(
        texto,
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(fondo)
            .padding(horizontal = Esp.S, vertical = Esp.Mini),
        color = tinta,
        style = Tipo.Etiqueta.tnum().negrita(),
        maxLines = 1,
    )
}

/** Fecha en insignia sobre el cartel: «14» y «DIC». */
@Composable
fun InsigniaFecha(iso: String?, modifier: Modifier = Modifier) {
    val f = diaYMes(iso) ?: return
    Column(
        modifier
            .clip(RoundedCornerShape(10.dp))
            .background(Color.Black.copy(alpha = 0.74f))
            .padding(horizontal = Esp.S, vertical = Esp.Mini),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            f.first,
            style = Tipo.Subtitulo.tnum().copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold, lineHeight = 22.sp),
            color = Marca.Tinta,
        )
        Text(
            f.second,
            style = Tipo.Etiqueta.negrita().copy(letterSpacing = 1.sp, lineHeight = 14.sp),
            color = Marca.DoradoSuave,
        )
    }
}

/* ── Tarjetas de evento (Inicio y Buscar) ── */

/**
 * «desde $982.80» o «Agotado», sin cortar nunca la cifra: puede ocupar dos renglones («desde» y el
 * precio) y la tarjeta crece con la letra grande.
 */
@Composable
fun PrecioDesde(e: EventoCard, modifier: Modifier = Modifier) {
    val texto = if (e.agotado) "Agotado" else e.precioDesde?.let { "desde ${precio(it)}" } ?: return
    Text(
        texto,
        modifier = modifier,
        color = if (e.agotado) Marca.Aviso else Marca.DoradoSuave,
        style = Tipo.Secundario.tnum().seminegrita(),
        maxLines = 2,
    )
}

/** Tarjeta de carril: cartel con la fecha en insignia, título, lugar corto y precio. */
@Composable
fun TarjetaCarrusel(e: EventoCard, onClick: () -> Unit, ancho: Dp? = null) {
    val escala = escalaDeLetra()
    val grande = letraGrande()
    val a = ancho ?: Adaptable.anchoTarjeta(escala, anchoDePantallaDp())
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    Column(
        Modifier
            .width(a)
            .clip(RoundedCornerShape(14.dp))
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick),
    ) {
        Box {
            CartelEvento(
                e.imagen, tinta,
                Modifier.fillMaxWidth().height(a * 0.65f).clip(RoundedCornerShape(14.dp)),
                anchoPx = 480,
            )
            InsigniaFecha(e.inicio, Modifier.align(Alignment.TopStart).padding(Esp.S))
        }
        Text(
            e.titulo,
            modifier = Modifier.padding(top = Esp.S),
            color = Marca.Tinta,
            style = Tipo.Cuerpo.seminegrita(),
            maxLines = if (grande) 3 else 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            lugarDeTarjeta(e).orEmpty(),
            modifier = Modifier.padding(top = Esp.Mini),
            color = Marca.TintaSuave,
            style = Tipo.Secundario,
            maxLines = if (grande) 3 else 1,
            overflow = TextOverflow.Ellipsis,
        )
        PrecioDesde(e, Modifier.padding(top = Esp.Mini, bottom = Esp.Mini))
    }
}

/** Fila de resultado: título, «Lun 14 dic · 20:00» y «Arena CDMX · desde $983». Nada se corta con letra grande. */
@Composable
fun FilaEvento(e: EventoCard, onClick: () -> Unit) {
    val grande = letraGrande()
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MedidasComprador.FondoTarjeta)
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick)
            .padding(Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CartelEvento(e.imagen, tinta, Modifier.size(80.dp).clip(RoundedCornerShape(12.dp)), anchoPx = 320)
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini / 2)) {
            Text(
                e.titulo,
                color = Marca.Tinta,
                style = Tipo.Cuerpo.seminegrita(),
                maxLines = if (grande) 3 else 1,
                overflow = TextOverflow.Ellipsis,
            )
            val cuando = diaYHora(e.inicio)
            if (cuando.isNotEmpty()) {
                Text(cuando, color = Marca.TintaSuave, style = Tipo.Secundario.tnum(), maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            val recinto = lugarDeTarjeta(e)
            // «desde $983» lleva espacio duro: si no cabe en el renglón baja entero, nunca se parte ni se pierde.
            val precioTxt = if (e.agotado) "Agotado" else e.precioDesde?.let { "desde ${precio(it)}" }
            // Con letra grande el lugar y el precio van en renglones propios: ya no queda un «·» colgando al final de
            // «Arena CDMX ·» (COMP-A4-12).
            val separar = grande
            Text(
                buildAnnotatedString {
                    if (recinto != null) append(recinto)
                    if (recinto != null && precioTxt != null) append(if (separar) "\n" else " · ")
                    if (precioTxt != null) {
                        withStyle(SpanStyle(color = if (e.agotado) Marca.Aviso else Marca.DoradoSuave, fontWeight = FontWeight.SemiBold)) {
                            append(precioTxt)
                        }
                    }
                },
                color = Marca.TintaSuave,
                style = Tipo.Secundario.tnum(),
                maxLines = 4,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun CarruselEventos(eventos: List<EventoCard>, onAbrir: (EventoCard) -> Unit, contentPadding: PaddingValues = PaddingValues(horizontal = MedidasComprador.MargenH)) {
    LazyRow(contentPadding = contentPadding, horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
        items(eventos, key = { it.id }) { e -> TarjetaCarrusel(e, onClick = { onAbrir(e) }) }
    }
}

/* ── Mensajes de estado: vacío y error con salida ── */

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MensajeEstado(
    titulo: String,
    detalle: String,
    modifier: Modifier = Modifier,
    boton: String? = null,
    onBoton: () -> Unit = {},
    botonExtra: String? = null,
    onBotonExtra: () -> Unit = {},
) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MedidasComprador.FondoTarjeta)
            .padding(Esp.M + Esp.Mini),
        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
    ) {
        Text(titulo, color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita())
        Text(detalle, color = Marca.TintaSuave, style = Tipo.Secundario)
        if (boton != null || botonExtra != null) {
            Spacer(Modifier.height(Esp.Mini))
            // Con letra grande los botones bajan a otro renglón en vez de salirse de la tarjeta.
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                if (boton != null) BotonSecundario(boton, onBoton, anchoCompleto = false)
                if (botonExtra != null) BotonSecundario(botonExtra, onBotonExtra, anchoCompleto = false)
            }
        }
    }
}

/* ── Esqueletos con brillo ── */

private val BaseEsqueleto = Color(0xFF161616)
private val BrilloEsqueleto = Color(0xFF262626)

@Composable
private fun rememberDesplazamientoBrillo(): Float {
    val t = rememberInfiniteTransition(label = "brillo")
    val x by t.animateFloat(
        initialValue = -1f,
        targetValue = 2f,
        animationSpec = infiniteRepeatable(tween(1300, easing = LinearEasing), RepeatMode.Restart),
        label = "brillo-x",
    )
    return x
}

/** Fondo gris que pasa un destello de lado a lado: así se ve lo que está por llegar. */
fun Modifier.shimmer(radio: Dp = 12.dp): Modifier = composed {
    val x = rememberDesplazamientoBrillo()
    Modifier
        .clip(RoundedCornerShape(radio))
        .drawBehind {
            val w = size.width.coerceAtLeast(1f)
            drawRect(BaseEsqueleto)
            drawRect(
                Brush.linearGradient(
                    colors = listOf(Color.Transparent, BrilloEsqueleto, Color.Transparent),
                    start = Offset(x * w, 0f),
                    end = Offset(x * w + w * 0.8f, size.height),
                ),
            )
        }
}

@Composable
fun CajaEsqueleto(modifier: Modifier = Modifier, radio: Dp = 12.dp) {
    Box(modifier.shimmer(radio))
}

/** Un carril de tres tarjetas que todavía no llegan. */
@Composable
fun EsqueletoCarril(titulo: Boolean = true) {
    val a = Adaptable.anchoTarjeta(escalaDeLetra(), anchoDePantallaDp())
    Column(Modifier.semantics { contentDescription = "Cargando eventos" }) {
        if (titulo) {
            CajaEsqueleto(Modifier.padding(start = MedidasComprador.MargenH, top = Esp.M, bottom = Esp.S + Esp.Mini).width(140.dp).height(20.dp), radio = 6.dp)
        }
        Row(Modifier.padding(horizontal = MedidasComprador.MargenH), horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
            repeat(3) {
                Column(Modifier.width(a)) {
                    CajaEsqueleto(Modifier.fillMaxWidth().height(a * 0.65f), radio = 14.dp)
                    CajaEsqueleto(Modifier.padding(top = Esp.S).width(120.dp).height(14.dp), radio = 5.dp)
                    CajaEsqueleto(Modifier.padding(top = Esp.S).width(80.dp).height(12.dp), radio = 5.dp)
                }
            }
        }
    }
}

/** Filas de resultado que todavía no llegan. */
@Composable
fun EsqueletoFilas(cuantas: Int = 4, modifier: Modifier = Modifier) {
    Column(modifier.semantics { contentDescription = "Cargando" }, verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
        repeat(cuantas) {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MedidasComprador.FondoTarjeta).padding(Esp.S + Esp.Mini),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CajaEsqueleto(Modifier.size(80.dp), radio = 12.dp)
                Spacer(Modifier.width(Esp.S + Esp.Mini))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    CajaEsqueleto(Modifier.fillMaxWidth(0.8f).height(16.dp), radio = 5.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.5f).height(12.dp), radio = 5.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.65f).height(12.dp), radio = 5.dp)
                }
            }
        }
    }
}

/* ── Control segmentado: dos o tres opciones, una activa ── */

/**
 * «Próximos | Pasados», «Mejor lugar | Lugar libre en la zona»: la activa va rellena en crema.
 * Alto mínimo de 48 dp: con letra grande el texto baja a dos renglones y el control crece, no corta.
 */
@Composable
fun Segmentado(opciones: List<String>, elegida: Int, onElegir: (Int) -> Unit, modifier: Modifier = Modifier) {
    // Letra con tope de 1.3 (capataz r3, B-03): con 2.0 «Mis ventas» se partía en «Mis / ventas» dentro de su tercio.
    ConLetraAcotada { SegmentadoInterno(opciones, elegida, onElegir, modifier) }
}

@Composable
private fun SegmentadoInterno(opciones: List<String>, elegida: Int, onElegir: (Int) -> Unit, modifier: Modifier) {
    Row(
        modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = Alto.Toque)
            .height(IntrinsicSize.Min)
            .clip(RoundedCornerShape(MedidasComprador.RadioBoton))
            .background(MedidasComprador.FondoTarjeta)
            .border(1.dp, MedidasComprador.BordeTarjeta, RoundedCornerShape(MedidasComprador.RadioBoton))
            .padding(3.dp),
    ) {
        opciones.forEachIndexed { i, texto ->
            val activa = i == elegida
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .heightIn(min = Alto.Toque - 6.dp)
                    .clip(RoundedCornerShape(MedidasComprador.RadioBoton - 3.dp))
                    .background(if (activa) Marca.Tinta else Color.Transparent)
                    .selectable(selected = activa, role = Role.Tab, onClick = { onElegir(i) }),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    texto,
                    color = if (activa) Marca.Negro else Marca.Tinta,
                    style = if (activa) Tipo.Secundario.negrita() else Tipo.Secundario,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    modifier = Modifier.padding(horizontal = Esp.S, vertical = Esp.Mini),
                )
            }
        }
    }
}
