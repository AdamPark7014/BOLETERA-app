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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.semantics.heading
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
import mx.boletera.mobile.ui.Bt
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.BtTamano
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.BotonCartel
import mx.boletera.mobile.ui.comun.Ph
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
    val RadioBoton = BtRadio.Pill
    val AltoBoton = BtTamano.Boton
    val AltoCampo = Alto.Campo
    val RadioChip = BtRadio.Pill

    // Superficies del tema vivo (Noche o Marfil): nada de colores escritos a mano.
    val FondoTarjeta: Color get() = Bt.colores.surface2
    val BordeTarjeta: Color get() = Bt.colores.line
    val BordeChip: Color get() = Bt.colores.controlLine
    val BordeBarra: Color get() = Bt.colores.hairline
    val FondoBarra: Color get() = Bt.colores.glass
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

/**
 * Chip de 40 dp (zona táctil de 48). Seleccionado = lavado dorado + filo dorado + letra gold-soft: ya no es lo más
 * brillante de la pantalla (SISTEMA-V2 §3.4).
 */
@Composable
fun ChipBT(texto: String, activo: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Box(
        modifier
            .heightIn(min = Alto.Toque)
            .selectable(selected = activo, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .heightIn(min = BtTamano.Chip)
                .clip(forma)
                .background(if (activo) bt.goldWash else bt.surface2)
                .border(BorderStroke(if (activo) 1.dp else 1.dp, if (activo) bt.gold else bt.line), forma)
                .padding(horizontal = Esp.M),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                texto,
                color = if (activo) bt.goldText else bt.text1,
                style = if (activo) Tipo.Secundario.seminegrita() else Tipo.Secundario.copy(fontWeight = FontWeight.Medium),
                maxLines = 1,
            )
        }
    }
}

/** Chip dorado que se puede quitar con la ×. */
@Composable
fun ChipQuitable(texto: String, onQuitar: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        Modifier
            .heightIn(min = Alto.Toque)
            .semantics(mergeDescendants = true) { contentDescription = "$texto. Quitar" }
            .clickable(role = Role.Button, onClickLabel = "Quitar $texto", onClick = onQuitar),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .heightIn(min = BtTamano.Chip)
                .clip(forma)
                .background(bt.goldWash)
                .border(BorderStroke(1.dp, bt.gold), forma)
                .padding(start = Esp.M, end = Esp.S + Esp.Mini),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(texto, color = bt.goldText, style = Tipo.Secundario.seminegrita(), maxLines = 2)
            Spacer(Modifier.width(Esp.S))
            Icon(Ph.X, contentDescription = null, tint = bt.goldText, modifier = Modifier.size(16.dp))
        }
    }
}

/** Etiqueta chica sin acción: urgencia, estado, tipo de boleto. */
@Composable
fun Insignia(texto: String, fondo: Color, tinta: Color, modifier: Modifier = Modifier) {
    Text(
        texto,
        modifier = modifier
            .clip(RoundedCornerShape(BtRadio.Xs))
            .background(fondo)
            .padding(horizontal = Esp.S, vertical = Esp.Mini),
        color = tinta,
        style = Tipo.Etiqueta.tnum().negrita(),
        maxLines = 1,
    )
}

/** Fecha en vidrio sobre el cartel: «8» y «ENE» (44 dp, esquina de 12). Siempre letra clara: va sobre una foto. */
@Composable
fun InsigniaFecha(iso: String?, modifier: Modifier = Modifier) {
    val f = diaYMes(iso) ?: return
    Column(
        modifier
            .size(44.dp)
            .clip(RoundedCornerShape(BtRadio.Sm))
            .background(Bt.colores.scrim.copy(alpha = 0.50f))
            .border(1.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(BtRadio.Sm)),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            f.first,
            style = BtLetra.Figure.estilo.copy(fontSize = 18.sp, lineHeight = 18.sp),
            color = Color.White,
        )
        Text(
            f.second.uppercase(),
            style = BtLetra.Overline.estilo.copy(fontSize = 10.sp, lineHeight = 12.sp),
            color = Color.White,
        )
    }
}

/* ── Tarjetas de evento (Inicio y Buscar) ── */

/**
 * «Desde $982.80» o «Agotado», sin cortar nunca la cifra: puede ocupar dos renglones y la tarjeta crece con la letra
 * grande. El precio va en blanco (text1): si todo es oro, nada es acción (SISTEMA-V2 §4).
 */
@Composable
fun PrecioDesde(e: EventoCard, modifier: Modifier = Modifier) {
    val texto = if (e.agotado) "Agotado" else e.precioDesde?.let { "Desde ${precio(it)}" } ?: return
    Text(
        texto,
        modifier = modifier,
        color = if (e.agotado) Marca.Aviso else Marca.Tinta,
        style = Tipo.Secundario.tnum().seminegrita(),
        maxLines = 2,
    )
}

/** Tarjeta de carril: cartel 3:4 con la fecha en vidrio, título, lugar corto y «Desde $…» en blanco. */
@Composable
fun TarjetaCarrusel(e: EventoCard, onClick: () -> Unit, ancho: Dp? = null, guardado: Boolean = false, onGuardar: (() -> Unit)? = null) {
    val escala = escalaDeLetra()
    val grande = letraGrande()
    val a = ancho ?: Adaptable.anchoCartel(anchoDePantallaDp())
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    Column(
        Modifier
            .width(a)
            .clip(RoundedCornerShape(BtRadio.Md))
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick),
    ) {
        Box {
            CartelEvento(
                e.imagen, tinta,
                Modifier.fillMaxWidth().height(a * 4f / 3f).clip(RoundedCornerShape(BtRadio.Md)),
                anchoPx = 480,
                titulo = e.titulo,
            )
            InsigniaFecha(e.inicio, Modifier.align(Alignment.TopStart).padding(Esp.S))
            // El corazón guarda el evento en la cuenta sin abrir la ficha (48 dp táctiles; el dorado dice «ya está guardado»).
            if (onGuardar != null) {
                BotonCartel(
                    if (guardado) Ph.HeartFill else Ph.Heart,
                    if (guardado) "Quitar ${e.titulo} de guardados" else "Guardar ${e.titulo}",
                    onGuardar,
                    modifier = Modifier.align(Alignment.TopEnd),
                    tinta = if (guardado) Marca.Dorado else Color.White,
                )
            }
        }
        Text(
            e.titulo,
            modifier = Modifier.padding(top = Esp.S),
            color = Marca.Tinta,
            style = BtLetra.BodyStrong.estilo,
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
            .clip(RoundedCornerShape(BtRadio.Md))
            .background(MedidasComprador.FondoTarjeta)
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick)
            .padding(Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CartelEvento(e.imagen, tinta, Modifier.size(80.dp).clip(RoundedCornerShape(BtRadio.Sm)), anchoPx = 320)
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini / 2)) {
            Text(
                e.titulo,
                color = Marca.Tinta,
                style = Tipo.Cuerpo.seminegrita(),
                maxLines = if (grande) 3 else 1,
                overflow = TextOverflow.Ellipsis,
            )
            val cuando = diaYHora(e.inicio, e.zonaHoraria)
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
                        withStyle(SpanStyle(color = if (e.agotado) Marca.Aviso else Marca.Tinta, fontWeight = FontWeight.SemiBold)) {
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
fun CarruselEventos(
    eventos: List<EventoCard>,
    onAbrir: (EventoCard) -> Unit,
    contentPadding: PaddingValues = PaddingValues(horizontal = MedidasComprador.MargenH),
    guardados: Set<String> = emptySet(),
    onGuardar: ((EventoCard) -> Unit)? = null,
) {
    LazyRow(contentPadding = contentPadding, horizontalArrangement = Arrangement.spacedBy(Esp.M - Esp.Mini)) {
        items(eventos, key = { it.id }) { e ->
            TarjetaCarrusel(e, onClick = { onAbrir(e) }, guardado = e.id in guardados, onGuardar = onGuardar?.let { g -> { g(e) } })
        }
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
            .clip(RoundedCornerShape(BtRadio.Md))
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

/**
 * El vacío de una lista («Aún no guardas eventos», «Aún no tienes compras»…): un solo patrón para todas las pantallas del comprador.
 * Círculo con el ícono de la sección, título, una frase que dice qué pasará aquí y UNA salida. Es para lo que todavía no hay; un
 * error con «Reintentar» sigue siendo [MensajeEstado]. Con `enPantalla` se centra en lo que queda de pantalla (listas que no
 * scrollean); si no, queda arriba con aire, para ir dentro de una página con otras cosas.
 */
@Composable
fun EstadoVacio(
    icono: ImageVector,
    titulo: String,
    detalle: String,
    modifier: Modifier = Modifier,
    boton: String? = null,
    onBoton: () -> Unit = {},
    enPantalla: Boolean = false,
) {
    val bt = LocalBt.current
    Column(
        modifier
            .fillMaxWidth()
            .then(if (enPantalla) Modifier.fillMaxSize().padding(bottom = Esp.XXL) else Modifier.padding(top = Esp.XL, bottom = Esp.L))
            .padding(horizontal = Adaptable.Margen),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = if (enPantalla) Arrangement.Center else Arrangement.Top,
    ) {
        Box(
            Modifier.size(88.dp).background(bt.goldWash, androidx.compose.foundation.shape.CircleShape),
            contentAlignment = Alignment.Center,
        ) { Icon(icono, contentDescription = null, tint = bt.goldText, modifier = Modifier.size(40.dp)) }
        Spacer(Modifier.height(Esp.L))
        Text(titulo, style = BtLetra.Title.estilo, color = bt.text1, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
        Text(
            detalle,
            style = BtLetra.Body.estilo,
            color = bt.text2,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = Esp.S),
        )
        if (boton != null) {
            Spacer(Modifier.height(Esp.L))
            BotonBT(boton, onClick = onBoton, estilo = EstiloBoton.Primario, anchoCompleto = false)
        }
    }
}

/* ── Esqueletos con brillo ── */

private val BaseEsqueleto: Color get() = Bt.colores.surface2
private val BrilloEsqueleto: Color get() = Bt.colores.surface4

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
    val a = Adaptable.anchoCartel(anchoDePantallaDp())
    Column(Modifier.semantics { contentDescription = "Cargando eventos" }) {
        if (titulo) {
            CajaEsqueleto(Modifier.padding(start = MedidasComprador.MargenH, top = Esp.M, bottom = Esp.S + Esp.Mini).width(140.dp).height(20.dp), radio = 6.dp)
        }
        Row(Modifier.padding(horizontal = MedidasComprador.MargenH), horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
            repeat(3) {
                Column(Modifier.width(a)) {
                    CajaEsqueleto(Modifier.fillMaxWidth().height(a * 4f / 3f), radio = 16.dp)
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
 * «Próximos | Pasados», «Mejor lugar | Lugar libre en la zona»: control segmentado en pastilla; la opción activa lleva el
 * pulgar `surface4` (en Marfil, blanco con sombra suave). Alto mínimo de 48 dp: con letra grande el texto baja a dos
 * renglones y el control crece, no corta.
 */
@Composable
fun Segmentado(opciones: List<String>, elegida: Int, onElegir: (Int) -> Unit, modifier: Modifier = Modifier) {
    // Letra con tope de 1.3 (capataz r3, B-03): con 2.0 «Mis ventas» se partía en «Mis / ventas» dentro de su tercio.
    ConLetraAcotada { SegmentadoInterno(opciones, elegida, onElegir, modifier) }
}

@Composable
private fun SegmentadoInterno(opciones: List<String>, elegida: Int, onElegir: (Int) -> Unit, modifier: Modifier) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = Alto.Toque)
            .height(IntrinsicSize.Min)
            .clip(forma)
            .background(if (bt.oscuro) bt.surface2 else bt.surface3)
            .border(1.dp, if (bt.oscuro) bt.line else Color.Transparent, forma)
            .padding(3.dp),
    ) {
        opciones.forEachIndexed { i, texto ->
            val activa = i == elegida
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .heightIn(min = Alto.Toque - 6.dp)
                    .clip(forma)
                    .background(if (activa) (if (bt.oscuro) bt.surface4 else bt.surface2) else Color.Transparent)
                    .selectable(selected = activa, role = Role.Tab, onClick = { onElegir(i) }),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    texto,
                    color = if (activa) bt.text1 else bt.text2,
                    style = Tipo.Secundario.seminegrita(),
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    modifier = Modifier.padding(horizontal = Esp.S, vertical = Esp.Mini),
                )
            }
        }
    }
}
