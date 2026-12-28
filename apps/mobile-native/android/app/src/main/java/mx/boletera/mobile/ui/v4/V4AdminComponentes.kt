package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comprador.letraGrande
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.cos
import kotlin.math.sin
import mx.boletera.mobile.R
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.PestanaAdmin
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.etiquetaDeEvento
import mx.boletera.mobile.ui.admin.lugarCorto
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * Piezas del admin v4 (Black Ticket · sistema v4, 21-12-2026): cabecera de pantalla, buscador y filtros en pastilla, anillo de
 * avance con la marca del ritmo esperado, dona, avatar de iniciales, cartel con fecha (sin texto sobre la cara), barra
 * inferior del admin y estados. Los colores salen de `LocalV4`/`LocalV4Tinte`; nada de cifras ni reglas propias.
 */

/** Glifos de línea que el admin necesita y la base v4 todavía no trae (Phosphor 2.1.1, MIT; `res/drawable/v4a_gl_*`). */
internal object V4AdminGl {
    val MasLinea: Int get() = R.drawable.v4a_gl_squares_four_regular
    val MasRelleno: Int get() = R.drawable.v4a_gl_squares_four_fill
    val EventosLinea: Int get() = R.drawable.v4a_gl_calendar_star_regular
    val EventosRelleno: Int get() = R.drawable.v4a_gl_calendar_star_fill
    val OrdenesLinea: Int get() = R.drawable.v4a_gl_receipt_regular
    val OrdenesRelleno: Int get() = R.drawable.v4a_gl_receipt_fill
    val ReportesLinea: Int get() = R.drawable.v4a_gl_chart_bar_regular
    val ReportesRelleno: Int get() = R.drawable.v4a_gl_chart_bar_fill
    val Calendario: Int get() = R.drawable.v4a_gl_calendar_dots_regular
    val Web: Int get() = R.drawable.v4a_gl_globe_regular
    val App: Int get() = R.drawable.v4a_gl_device_mobile_regular
    val Taquilla: Int get() = R.drawable.v4a_gl_storefront_regular
    val Promotor: Int get() = R.drawable.v4a_gl_megaphone_regular
    val Cortesia: Int get() = R.drawable.v4a_gl_gift_regular
    val TendenciaBaja: Int get() = R.drawable.v4a_gl_trend_down_bold
    val Candado: Int get() = R.drawable.v4a_gl_lock_regular
    val Embudo: Int get() = R.drawable.v4a_gl_funnel_regular
    val PuertaRelleno: Int get() = R.drawable.v4a_gl_door_fill
    val Dolar: Int get() = R.drawable.v4a_gl_currency_dollar_bold
    val OctagonoRelleno: Int get() = R.drawable.v4a_gl_warning_octagon_fill
    val Difundir: Int get() = R.drawable.v4a_gl_broadcast_regular
    val Copiar: Int get() = R.drawable.v4a_gl_copy_regular
    val Prohibir: Int get() = R.drawable.v4a_gl_prohibit_regular
    val Imagen: Int get() = R.drawable.v4a_gl_image_regular
    val Artista: Int get() = R.drawable.v4a_gl_microphone_stage_regular
    val Compradores: Int get() = R.drawable.v4a_gl_users_three_regular
    val Etiqueta: Int get() = R.drawable.v4a_gl_tag_regular
    val Documento: Int get() = R.drawable.v4a_gl_file_text_regular
    val Escudo: Int get() = R.drawable.v4a_gl_shield_check_regular
    val Rayo: Int get() = R.drawable.v4a_gl_lightning_regular
    val Datos: Int get() = R.drawable.v4a_gl_note_pencil_regular
    val Canales: Int get() = R.drawable.v4a_gl_share_network_regular
    val Palomita: Int get() = R.drawable.v4a_gl_check_bold
    val Boleto: Int get() = R.drawable.v4a_gl_ticket_regular
    val Reloj: Int get() = R.drawable.v4a_gl_clock_regular
    val Sello: Int get() = R.drawable.v4a_gl_seal_check_fill
    val Ajustes: Int get() = R.drawable.v4a_gl_sliders_horizontal_regular
    val Pin: Int get() = R.drawable.v4a_gl_map_pin_regular
    val AvisoRelleno: Int get() = R.drawable.v4a_gl_warning_fill

    // Rellenos para los tiles de color de «Editar evento» (el glifo blanco va lleno sobre el color del módulo).
    val DatosRelleno: Int get() = R.drawable.v4a_gl_note_pencil_fill
    val RelojRelleno: Int get() = R.drawable.v4a_gl_clock_fill
    val EscudoRelleno: Int get() = R.drawable.v4a_gl_shield_check_fill
    val ImagenRelleno: Int get() = R.drawable.v4a_gl_image_fill
    val MapaRelleno: Int get() = R.drawable.v4a_gl_map_trifold_fill
    val EtiquetaRelleno: Int get() = R.drawable.v4a_gl_tag_fill
    val FasesRelleno: Int get() = R.drawable.v4a_gl_calendar_check_fill
    val CompradoresRelleno: Int get() = R.drawable.v4a_gl_users_three_fill
    val CanalesRelleno: Int get() = R.drawable.v4a_gl_storefront_fill
    val ArtistaRelleno: Int get() = R.drawable.v4a_gl_microphone_stage_fill
    val CopiarRelleno: Int get() = R.drawable.v4a_gl_copy_fill
    val ProhibirNegrita: Int get() = R.drawable.v4a_gl_prohibit_bold

    // Rellenos de «Gestionar», «Detalle de orden», «Hoy» y «Perfil».
    val SobreRelleno: Int get() = R.drawable.v4a_gl_envelope_simple_fill
    val TelefonoRelleno: Int get() = R.drawable.v4a_gl_phone_call_fill
    val DifundirRelleno: Int get() = R.drawable.v4a_gl_broadcast_fill
    val AjustesRelleno: Int get() = R.drawable.v4a_gl_gear_six_fill
    val RayoRelleno: Int get() = R.drawable.v4a_gl_lightning_fill
    val MetaRelleno: Int get() = R.drawable.v4a_gl_target_fill
    val EsperaRelleno: Int get() = R.drawable.v4a_gl_hourglass_medium_fill
    val DocumentoRelleno: Int get() = R.drawable.v4a_gl_file_text_fill
    val CuponRelleno: Int get() = R.drawable.v4a_gl_seal_percent_fill
    val ExportarRelleno: Int get() = R.drawable.v4a_gl_export_fill
    val PastelRelleno: Int get() = R.drawable.v4a_gl_chart_pie_slice_fill
    val MonedasRelleno: Int get() = R.drawable.v4a_gl_coins_fill
    val ReembolsoNegrita: Int get() = R.drawable.v4a_gl_arrow_counter_clockwise_bold
}

// ───────────────────────── Navegación ─────────────────────────

internal fun v4RutaDePestana(pestana: Int): String = when (pestana) {
    PestanaAdmin.HOY -> "hoy"
    PestanaAdmin.EVENTOS -> "eventos"
    PestanaAdmin.ORDENES -> "ordenes"
    PestanaAdmin.REPORTES -> "reportes"
    else -> "mas"
}

internal fun v4PestanaDeRuta(ruta: String): Int = when (ruta) {
    "hoy" -> PestanaAdmin.HOY
    "eventos" -> PestanaAdmin.EVENTOS
    "ordenes" -> PestanaAdmin.ORDENES
    "reportes" -> PestanaAdmin.REPORTES
    else -> PestanaAdmin.PERFIL
}

/** Las pestañas del admin con sus glifos v4, en el orden que el rol puede abrir: Hoy · Eventos · Ventas · Reportes · Módulos. */
internal fun v4PestanasDeAdmin(pestanas: List<Int>): List<V4Pestana> = pestanas.map { p ->
    when (p) {
        PestanaAdmin.HOY -> V4Pestana("hoy", "Hoy", V4Gl.House, V4Gl.HouseFill)
        PestanaAdmin.EVENTOS -> V4Pestana("eventos", "Eventos", V4AdminGl.EventosLinea, V4AdminGl.EventosRelleno, modulo = "eventos")
        PestanaAdmin.ORDENES -> V4Pestana("ordenes", "Ventas", V4AdminGl.OrdenesLinea, V4AdminGl.OrdenesRelleno, modulo = "ordenes")
        PestanaAdmin.REPORTES -> V4Pestana("reportes", "Reportes", V4AdminGl.ReportesLinea, V4AdminGl.ReportesRelleno, modulo = "reportes")
        else -> V4Pestana("mas", "Módulos", V4AdminGl.MasLinea, V4AdminGl.MasRelleno, modulo = "equipo")
    }
}

/** La barra flotante del admin sobre el fondo de la pantalla (para que la franja de alrededor no muestre otro color). */
@Composable
internal fun V4BarraDeAdmin(pestanas: List<V4Pestana>, actual: String, fondo: Color, onIr: (String) -> Unit) {
    V4Piel {
        Box(
            Modifier
                .fillMaxWidth()
                // Lo que se desplaza no se corta en línea recta sobre la barra: se desvanece hacia el fondo en los 36 dp de arriba.
                .drawBehind {
                    val alto = 36.dp.toPx()
                    drawRect(
                        brush = Brush.verticalGradient(listOf(fondo.copy(alpha = 0f), fondo), startY = -alto, endY = 0f),
                        topLeft = Offset(0f, -alto),
                        size = Size(size.width, alto),
                    )
                }
                .background(fondo),
        ) {
            V4BarraInferior(pestanas, actual, onIr)
        }
    }
}

// ───────────────────────── Cabecera, buscador y filtros ─────────────────────────

/** Título grande de una pestaña con sus acciones a la derecha (botones redondos de 48 dp) y, debajo, una línea de contexto. */
@Composable
internal fun V4AdminCabecera(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    acciones: @Composable RowScope.() -> Unit = {},
) {
    val c = LocalV4.current
    Row(modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                titulo,
                color = c.tx,
                style = V4Letra.Title,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            if (subtitulo != null) {
                Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Row(Modifier.padding(start = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, content = acciones)
    }
}

/**
 * La fila de fichas de filtro que corre de lado. Si hay más fichas de las que caben (una columna de lista a la mitad de una tableta),
 * la orilla deja ver media ficha y se desvanece: así se nota que se desliza y ninguna queda cortada a secas.
 */
@Composable
internal fun V4FilaDeFiltros(modifier: Modifier = Modifier, contenido: LazyListScope.() -> Unit) {
    val c = LocalV4.current
    val estado = rememberLazyListState()
    val bano = rememberV4Bano(c.bg)
    val fondo = bano.en(with(LocalDensity.current) { 24.dp.toPx() })
    Box(modifier.fillMaxWidth().then(bano.siSeMueve)) {
        LazyRow(
            Modifier.fillMaxWidth(),
            state = estado,
            contentPadding = PaddingValues(horizontal = V4Dim.Pad),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            content = contenido,
        )
        if (estado.canScrollForward) {
            Box(
                Modifier
                    .align(Alignment.CenterEnd)
                    .width(48.dp)
                    .height(48.dp)
                    .background(Brush.horizontalGradient(listOf(fondo.copy(alpha = 0f), fondo))),
            )
        }
        if (estado.canScrollBackward) {
            Box(
                Modifier
                    .align(Alignment.CenterStart)
                    .width(24.dp)
                    .height(48.dp)
                    .background(Brush.horizontalGradient(listOf(fondo, fondo.copy(alpha = 0f)))),
            )
        }
    }
}

/** El botón negro «+ Crear» de la cabecera de Eventos (48 dp de alto). */
@Composable
internal fun V4BotonCrear(texto: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(c.ink)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        V4Icono(V4Gl.Plus, c.onInk, tam = 16.dp)
        Spacer(Modifier.width(8.dp))
        Text(texto, color = c.onInk, style = V4Letra.LabelStrong.copy(fontSize = 15.sp), maxLines = 1)
    }
}

/** El campo de búsqueda en pastilla: lupa, texto y una equis para borrar. Alto mínimo 52 dp. */
@Composable
internal fun V4CampoBusqueda(
    valor: String,
    onCambio: (String) -> Unit,
    pista: String,
    modifier: Modifier = Modifier,
    enfoque: FocusRequester? = null,
    onBuscar: () -> Unit = {},
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(28.dp)
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .v4Sombra(1, forma)
            .clip(forma)
            .background(c.card)
            .then(if (c.oscuro) Modifier.border(1.dp, c.line2, forma) else Modifier)
            .padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(V4Gl.LupaRegular, c.tx3, tam = 20.dp)
        Spacer(Modifier.width(10.dp))
        Box(Modifier.weight(1f).heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
            if (valor.isEmpty()) {
                Text(pista, color = c.tx3, style = V4Letra.Body, maxLines = if (letraGrande()) 2 else 1, overflow = TextOverflow.Ellipsis)
            }
            BasicTextField(
                value = valor,
                onValueChange = onCambio,
                singleLine = true,
                textStyle = V4Letra.Body.copy(color = c.tx),
                cursorBrush = SolidColor(c.tx),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { onBuscar() }),
                modifier = Modifier.fillMaxWidth().then(if (enfoque != null) Modifier.focusRequester(enfoque) else Modifier),
            )
        }
        if (valor.isNotEmpty()) {
            Box(
                Modifier
                    .size(V4Dim.Tap)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClickLabel = "Borrar lo escrito", onClick = { onCambio("") }),
                contentAlignment = Alignment.Center,
            ) { V4Icono(V4Gl.X, c.tx2, tam = 16.dp) }
        }
    }
}

/** Chip de filtro con flechita (Estado ⌄, Canal ⌄…): apagado dice qué se puede filtrar, prendido (negro con champaña) el valor elegido. */
@Composable
internal fun V4ChipFiltro(
    texto: String,
    activo: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    desplegable: Boolean = false,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val pintada = v4ModuloQuePinta()
    val letra = if (!activo) c.tx else if (pintada != null) Color.White else c.onInk
    Box(
        modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .selectable(selected = activo, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier
                .heightIn(min = 40.dp)
                .clip(forma)
                .then(if (activo && pintada != null) Modifier.background(v4Degradado(pintada)) else Modifier.background(if (activo) c.ink else c.card))
                .then(if (!activo) Modifier.border(1.dp, c.line2, forma) else Modifier)
                .padding(horizontal = if (desplegable) 12.dp else 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(texto, color = letra, style = V4Letra.LabelStrong, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (desplegable) {
                Spacer(Modifier.width(6.dp))
                V4Icono(V4Gl.CaretDown, if (activo) letra else c.tx3, tam = 12.dp)
            }
        }
    }
}

// ───────────────────────── Anillo, dona y avatar ─────────────────────────

/**
 * Anillo de avance: pista tenue, arco del color del evento con punta redonda y, si se pasa `esperado` (0 a 1), una marca radial
 * en el punto donde la fecha dice que debería ir. El centro lo pone quien lo usa.
 */
@Composable
internal fun V4AnilloMeta(
    progreso: Float,
    arco: Color,
    pista: Color,
    marca: Color,
    descripcion: String,
    modifier: Modifier = Modifier,
    tam: Dp = 70.dp,
    grosor: Dp = 7.dp,
    esperado: Float? = null,
    centro: @Composable BoxScope.() -> Unit = {},
) {
    Box(
        modifier.size(tam).semantics(mergeDescendants = true) { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val g = grosor.toPx()
            val lado = size.minDimension - g
            val arriba = Offset(g / 2f, g / 2f)
            val caja = Size(lado, lado)
            drawArc(pista, 0f, 360f, false, arriba, caja, style = Stroke(width = g))
            val barrido = 360f * progreso.coerceIn(0f, 1f)
            if (barrido > 0f) {
                drawArc(arco, -90f, barrido, false, arriba, caja, style = Stroke(width = g, cap = StrokeCap.Round))
            }
            if (esperado != null) {
                val angulo = Math.toRadians(-90.0 + 360.0 * esperado.coerceIn(0f, 1f).toDouble())
                val r = lado / 2f
                val cx = size.width / 2f
                val cy = size.height / 2f
                val adentro = r - g * 0.8f
                val afuera = r + g * 0.8f
                drawLine(
                    marca,
                    Offset(cx + (adentro * cos(angulo)).toFloat(), cy + (adentro * sin(angulo)).toFloat()),
                    Offset(cx + (afuera * cos(angulo)).toFloat(), cy + (afuera * sin(angulo)).toFloat()),
                    strokeWidth = 2.5.dp.toPx(),
                    cap = StrokeCap.Round,
                )
            }
        }
        centro()
    }
}

/** Dona de reparto: una parte por color, con un hueco de 3° entre partes; el centro lo pone quien la usa. */
@Composable
internal fun V4Dona(
    partes: List<Pair<Float, Color>>,
    pista: Color,
    descripcion: String,
    modifier: Modifier = Modifier,
    tam: Dp = 132.dp,
    grosor: Dp = 18.dp,
    centro: @Composable BoxScope.() -> Unit = {},
) {
    Box(
        modifier.size(tam).semantics(mergeDescendants = true) { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val g = grosor.toPx()
            val lado = size.minDimension - g
            val arriba = Offset(g / 2f, g / 2f)
            val caja = Size(lado, lado)
            drawArc(pista, 0f, 360f, false, arriba, caja, style = Stroke(width = g))
            val total = partes.sumOf { it.first.coerceAtLeast(0f).toDouble() }.toFloat()
            if (total > 0f) {
                var inicio = -90f
                val hueco = if (partes.count { it.first > 0f } > 1) 3f else 0f
                partes.forEach { (valor, color) ->
                    val barrido = 360f * valor.coerceAtLeast(0f) / total
                    if (barrido > 0f) {
                        drawArc(color, inicio + hueco / 2f, (barrido - hueco).coerceAtLeast(0.5f), false, arriba, caja, style = Stroke(width = g))
                    }
                    inicio += barrido
                }
            }
        }
        centro()
    }
}

/** Círculo con las iniciales de una persona: neutro para quien compró, o del color de `modulo` cuando dice algo (su trabajo en el equipo). */
@Composable
internal fun V4AvatarIniciales(
    iniciales: String,
    @Suppress("UNUSED_PARAMETER") matiz: Float,
    modifier: Modifier = Modifier,
    tam: Dp = 44.dp,
    modulo: String? = null,
) {
    val c = LocalV4.current
    // No crecen con la letra del teléfono: el círculo mide lo mismo y «MO» se quedaba en «M».
    val letra = with(LocalDensity.current) { (tam * 0.36f).toSp() }
    val renglon = with(LocalDensity.current) { (tam * 0.42f).toSp() }
    val fondo = if (modulo == null) Modifier.background(c.bg2) else Modifier.background(v4Degradado(modulo))
    Box(modifier.size(tam).clip(CircleShape).then(fondo), contentAlignment = Alignment.Center) {
        Text(
            iniciales,
            color = if (modulo == null) c.tx else Color.White,
            style = V4Letra.FigS.copy(fontSize = letra, lineHeight = renglon),
            maxLines = 1,
        )
    }
}

// ───────────────────────── Cartel con fecha ─────────────────────────

/**
 * El cartel del evento con su fecha en una franja negra ABAJO («25» y «FEB» en champaña): la cara del artista queda libre, nunca
 * hay texto encima. Sin imagen, o si no baja, el degradado del evento con el ícono 3D de Eventos.
 */
@Composable
internal fun V4PosterConFecha(
    url: String?,
    titulo: String,
    empieza: String?,
    modifier: Modifier = Modifier,
    ancho: Dp = 84.dp,
    alto: Dp = 112.dp,
    /** Zona del evento: el día de la etiqueta es el de allá, no el del teléfono. null = Ciudad de México. */
    zona: String? = null,
) {
    val forma = RoundedCornerShape(14.dp)
    val diaMes = FormatoEquipo.diaYMes(empieza, AdminFechaZona.idDelEvento(zona, null))
    Box(modifier.size(ancho, alto).clip(forma).background(V4Negro)) {
        V4ImagenEvento(
            url, titulo, Modifier.fillMaxSize(), anchoPx = 360, tituloDeRespaldo = false,
            respaldo = { V4IconoModulo("eventos", Modifier.padding(bottom = if (diaMes != null) 18.dp else 0.dp), tam = minOf(ancho, alto) * 0.56f) },
        )
        if (diaMes != null) V4LetraTopada {
            Row(
                Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color.Black.copy(alpha = 0.88f))
                    .padding(vertical = 4.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(diaMes.first, color = Color.White, style = V4Letra.FigS.copy(fontSize = 16.sp, lineHeight = 18.sp), maxLines = 1)
                Spacer(Modifier.width(4.dp))
                Text(diaMes.second, color = V4Oro.C300, style = V4Letra.Tab, maxLines = 1)
            }
        }
    }
}

// ───────────────────────── Tarjeta de evento (Hoy y Eventos) ─────────────────────────

/** Proporciona el tinte de un evento a lo que va dentro: el matiz se lee de su cartel (38, el champaña, mientras llega o si es gris). */
@Composable
internal fun V4ConTinteDeEvento(imagen: String?, contenido: @Composable (V4Tinte) -> Unit) {
    val c = LocalV4.current
    val matiz = rememberMatizDeArte(imagen)
    val tinte = remember(matiz, c.oscuro) { V4Tinte.de(matiz ?: V4Tinte.MATIZ_RESPALDO, c.oscuro) }
    CompositionLocalProvider(LocalV4Tinte provides tinte) { contenido(tinte) }
}

/**
 * Evento de la lista: cartel con fecha, título, cuándo, sede, estado en píldora y, a la derecha, el anillo de avance con la marca
 * del ritmo esperado y «vendidos/aforo». Con letra enorme el anillo baja debajo del texto.
 */
@Composable
internal fun V4TarjetaEventoAdmin(
    e: EventoVista,
    ahora: Long,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    resaltada: Boolean = false,
) {
    val c = LocalV4.current
    val etiqueta = etiquetaDeEvento(e)
    val letraEnorme = LocalDensity.current.fontScale > 1.3f
    val cuando = AdminFechaZona.fechaConNota(e.empieza, e.zona)
    val lugar = lugarCorto(e.lugar)
    V4ConTinteDeEvento(e.imagen) { _ ->
        V4Tarjeta(
            modifier = modifier.then(if (resaltada) Modifier.border(2.dp, c.goldText, RoundedCornerShape(V4Dim.RLg)) else Modifier),
            onClick = onClick,
            etiquetaDeToque = "Abrir ${e.titulo}",
        ) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(14.dp),
                verticalAlignment = Alignment.Top,
            ) {
                V4PosterConFecha(e.imagen, e.titulo, e.empieza, zona = e.zona)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(e.titulo, color = c.tx, style = V4Letra.Strong.copy(fontSize = 17.sp, lineHeight = 22.sp), maxLines = 3, overflow = TextOverflow.Ellipsis)
                    if (cuando.isNotBlank()) Text(cuando, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (lugar.isNotBlank()) Text(lugar, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (etiqueta != null) {
                        Spacer(Modifier.height(2.dp))
                        V4Insignia(etiqueta.texto, v4TonoDeEtiqueta(etiqueta))
                    }
                    if (letraEnorme && e.capacidad > 0) {
                        Spacer(Modifier.height(6.dp))
                        AnilloDeEvento(e)
                    }
                }
                if (!letraEnorme && e.capacidad > 0) {
                    Spacer(Modifier.width(10.dp))
                    AnilloDeEvento(e)
                }
            }
        }
    }
}

/** El anillo dice cómo va: verde al corriente, ámbar si se atrasa, rojo si urge; sin ritmo que comparar, el violeta de Eventos. */
@Composable
private fun colorDelAnillo(e: EventoVista): Color {
    val tono = etiquetaDeEvento(e)?.let { v4TonoDeEtiqueta(it) } ?: return V4Modulos.Violeta
    return when (tono) {
        V4Tono.Ok, V4Tono.Info -> V4Modulos.Esmeralda
        V4Tono.Atencion -> V4Modulos.Ambar
        V4Tono.Error -> LocalV4.current.bad
        V4Tono.Neutro -> V4Modulos.Violeta
    }
}

@Composable
private fun AnilloDeEvento(e: EventoVista) {
    val c = LocalV4.current
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        V4AnilloMeta(
            progreso = e.avance,
            arco = colorDelAnillo(e),
            pista = if (c.oscuro) Color.White.copy(alpha = 0.12f) else Color.Black.copy(alpha = 0.07f),
            marca = c.tx,
            descripcion = v4DescripcionDeAnillo(e.porcentaje, "vendido", e.esperadoPct),
            tam = 70.dp,
            grosor = 9.dp,
            esperado = e.esperado,
        ) {
            TextoQueSeEncoge("${e.porcentaje} %", V4Letra.FigS.copy(fontSize = 16.sp, lineHeight = 20.sp), c.tx, Modifier.padding(horizontal = 9.dp))
        }
        Spacer(Modifier.height(4.dp))
        Text(
            "${FormatoEquipo.entero(e.vendidos)}/${FormatoEquipo.entero(e.capacidad)}",
            color = c.tx3,
            style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"),
            maxLines = 1,
        )
    }
}

// ───────────────────────── Estados ─────────────────────────

/** Error de una lectura con su palabra y «Reintentar» (el 403 no tiene qué reintentar: solo se explica). */
@Composable
internal fun V4ErrorAdmin(error: ErrorEquipo, onReintentar: (() -> Unit)?, modifier: Modifier = Modifier) {
    val sinPermiso = error is ErrorEquipo.SinPermiso
    val sinSenal = error is ErrorEquipo.SinSenal
    V4Estado(
        glifo = when {
            sinPermiso -> V4AdminGl.Candado
            sinSenal -> V4Gl.WifiSlash
            else -> V4Gl.WarningCircleFill
        },
        titulo = when {
            sinPermiso -> error.mensaje
            sinSenal -> "Sin señal"
            else -> "No se pudo cargar"
        },
        detalle = when {
            sinPermiso -> "Si crees que es un error, avisa a quien administra tu cuenta."
            sinSenal -> "Revisa tu conexión e inténtalo de nuevo."
            else -> error.mensaje
        },
        modifier = modifier,
        boton = if (!sinPermiso && onReintentar != null) "Reintentar" else null,
        onBoton = onReintentar,
        tono = if (sinSenal || sinPermiso) V4Tono.Atencion else V4Tono.Error,
    )
}

/** Franja ámbar: el último refresco falló y lo que se ve es de antes. */
@Composable
internal fun V4AvisoDeActualizacion(error: ErrorEquipo, actualizadoMs: Long, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val hora = FormatoEquipo.horaLocal24(actualizadoMs)
    val texto = when (error) {
        is ErrorEquipo.SinSenal -> "Sin señal. Mostrando lo último de las $hora."
        is ErrorEquipo.SinPermiso, is ErrorEquipo.SinSesion -> error.mensaje
        else -> "No se pudo actualizar. Mostrando lo último de las $hora."
    }
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RSm)).background(c.warnBg).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(V4Gl.WifiSlash, c.warn, tam = 18.dp)
        Spacer(Modifier.width(10.dp))
        Text(texto, color = c.warn, style = V4Letra.Label)
    }
}

/** Título de una sección con su cuenta a la derecha («6 pendientes», «3 eventos»): el mismo ritmo que `V4Seccion`. */
@Composable
internal fun V4SeccionConCuenta(titulo: String, cuenta: String?, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
        Text(
            titulo,
            color = c.tx,
            style = V4Letra.Section,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        if (!cuenta.isNullOrBlank()) {
            Spacer(Modifier.width(12.dp))
            Text(cuenta, color = c.tx3, style = V4Letra.LabelStrong.copy(fontFeatureSettings = "tnum"), maxLines = 1, textAlign = TextAlign.End)
        }
    }
}

/** Glifo de un canal de venta de la orden (Web, App, Taquilla, Promotor, Cortesía). */
@DrawableRes
internal fun v4GlifoDeCanal(canal: String): Int = when (canal.uppercase()) {
    "WEB" -> V4AdminGl.Web
    "MOBILE", "APP" -> V4AdminGl.App
    "TAQUILLA", "BOX_OFFICE", "POS" -> V4AdminGl.Taquilla
    "PROMOTER", "PROMOTOR" -> V4AdminGl.Promotor
    "COURTESY", "CORTESIA" -> V4AdminGl.Cortesia
    else -> V4AdminGl.Web
}

// ───────────────────────── Barra de pantalla ─────────────────────────

/**
 * La barra de las pantallas de ui/admin que no son una pestaña (Crear evento, Recintos, Calendario, Conciliación…): la flecha de
 * 48 dp arriba (si hay a dónde volver) con las acciones a la derecha y debajo el título en letra de títulos v4, con un subtítulo
 * opcional. Es `TopBarBT` con la letra del sistema nuevo; no pone el margen de la barra de estado (lo hace el Scaffold).
 * Con `compacto` (teclado abierto) todo cabe en un renglón.
 */
@Composable
internal fun V4BarraAdmin(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    onAtras: (() -> Unit)? = null,
    compacto: Boolean = false,
    margen: Dp = V4Dim.Pad,
    /** La pantalla se cierra en vez de volver un paso (Evento creado): la flecha es una X que dice «Cerrar». */
    cerrar: Boolean = false,
    /** Espacio de más debajo del título (con los 4 dp de la barra): lo que sigue no queda pegado a él. */
    aire: Dp = 0.dp,
    acciones: @Composable RowScope.() -> Unit = {},
) = V4Piel {
    val c = LocalV4.current
    // Teléfono acostado: el título grande se llevaba un tercio del alto; va en el renglón de «Volver».
    val enRenglon = compacto || (onAtras != null && androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 480)
    val glifoAtras = if (cerrar) V4Gl.X else V4Gl.CaretLeft
    val textoAtras = if (cerrar) "Cerrar" else "Volver"
    // Con letra enorme el título baja a un segundo renglón antes que cortarse («Abonos y memb…»).
    val enDosRenglones = !enRenglon && androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f
    val titular: @Composable (Modifier) -> Unit = { m ->
        if (enDosRenglones) Text(
            titulo, color = c.tx, style = V4Letra.Title, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = m.semantics { heading() },
        ) else TextoQueSeEncoge(
            titulo,
            style = if (enRenglon) V4Letra.Section else V4Letra.Title,
            color = c.tx,
            modifier = m.semantics { heading() },
        )
    }
    if (enRenglon) {
        Row(
            modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = margen),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onAtras != null) {
                V4BotonIcono(glifoAtras, textoAtras, onAtras, tam = 48.dp)
                Spacer(Modifier.width(12.dp))
            }
            titular(Modifier.weight(1f))
            acciones()
        }
    } else {
        Column(modifier.fillMaxWidth().padding(horizontal = margen), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (onAtras != null) {
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    V4BotonIcono(glifoAtras, textoAtras, onAtras, tam = 48.dp)
                    Spacer(Modifier.weight(1f))
                    acciones()
                }
                // El título respira bajo el botón de volver: salía pegado a él.
                Spacer(Modifier.height(8.dp))
            } else {
                Spacer(Modifier.height(V4Dim.Pad))
            }
            // Dentro de un módulo, su ícono 3D acompaña al título.
            val icono = if (onAtras != null) v4ModuloQuePinta() else null
            Row(Modifier.fillMaxWidth(), verticalAlignment = if (icono != null) Alignment.CenterVertically else Alignment.Top) {
                if (icono != null) {
                    V4IconoModulo(icono, tam = 52.dp)
                    Spacer(Modifier.width(12.dp))
                }
                Column(Modifier.weight(1f)) {
                    titular(Modifier.fillMaxWidth())
                    if (!subtitulo.isNullOrBlank()) Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                if (onAtras == null) acciones()
            }
            if (aire > 0.dp) Spacer(Modifier.height(aire))
        }
    }
}
