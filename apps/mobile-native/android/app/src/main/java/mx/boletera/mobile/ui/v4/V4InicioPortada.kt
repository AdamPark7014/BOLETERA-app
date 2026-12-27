package mx.boletera.mobile.ui.v4

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.etiquetaUrgencia
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.lugarDeTarjeta
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.textoCantidadBoletos
import mx.boletera.mobile.ui.comun.PlacaMarca

/*
 * La portada de Inicio en el teléfono (diseño aprobado por Adam el 25-12-2026): los destacados a sangre, uno por página, con su
 * foto grande, el precio y «Ver lugares»; encima, el logo y la ciudad; abajo, montado sobre el borde, tu próximo boleto.
 */

/** Lo que el boleto se monta sobre la foto. */
private val MONTADO = 46.dp

/** Negro con una gota de champaña: la luz del boleto. */
private val TintaCalida = lerp(V4Negro, V4Oro.C700, 0.20f)

private val VelosDePortada = Brush.verticalGradient(
    0f to V4Negro.copy(alpha = 0.60f),
    0.20f to V4Negro.copy(alpha = 0f),
    0.44f to V4Negro.copy(alpha = 0f),
    0.72f to V4Negro.copy(alpha = 0.79f),
    1f to V4Negro.copy(alpha = 0.95f),
)

/** El alto de la foto: deja ver el boleto y el principio de lo que sigue en cualquier teléfono. */
internal fun v4AltoDePortada(altoPantallaDp: Int, letraGrande: Boolean): Dp =
    if (letraGrande) 640.dp else (altoPantallaDp - 216).coerceIn(500, 640).dp

@Composable
internal fun V4PortadaDeInicio(
    destacados: List<EventoCard>,
    guardados: Set<String>,
    ciudad: String?,
    alto: Dp,
    /** Lo que mide la barra de estado: el logo y la ciudad van debajo de ella. */
    arriba: Dp,
    ahora: Long,
    onCiudad: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
    /** El evento que está a la vista (para el crédito de su foto). */
    onPagina: (EventoCard) -> Unit,
    modifier: Modifier = Modifier,
    /** Tu próximo boleto, montado sobre el borde de la foto. */
    boleto: (@Composable () -> Unit)? = null,
) {
    val paginas = rememberPagerState { destacados.size }
    LaunchedEffect(paginas.currentPage, destacados) { destacados.getOrNull(paginas.currentPage)?.let(onPagina) }
    val pie = if (boleto != null) MONTADO + 18.dp else 22.dp
    Column(modifier.fillMaxWidth()) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(alto)
                .clip(RoundedCornerShape(bottomStart = 40.dp, bottomEnd = 40.dp))
                .background(V4Negro),
        ) {
            HorizontalPager(paginas, Modifier.fillMaxSize(), key = { destacados[it].id }) { i ->
                val e = destacados[i]
                V4LaminaDePortada(
                    e = e,
                    guardado = e.id in guardados,
                    ahora = ahora,
                    abajo = pie + if (destacados.size > 1) 24.dp else 0.dp,
                    onAbrir = { onAbrir(e) },
                    onGuardar = { onGuardar(e) },
                )
            }
            Row(
                Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = arriba + 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                PlacaMarca(ancho = 48.dp)
                V4CiudadSobreFoto(ciudad, onCiudad)
            }
            if (destacados.size > 1) {
                Row(
                    Modifier.align(Alignment.BottomStart).padding(start = 22.dp, bottom = pie).clearAndSetSemantics {},
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    destacados.indices.forEach { i ->
                        val activa = i == paginas.currentPage
                        val ancho by animateDpAsState(if (activa) 24.dp else 7.dp, label = "punto")
                        val color by animateColorAsState(if (activa) V4Oro.C300 else Color.White.copy(alpha = 0.4f), label = "punto-color")
                        Box(Modifier.size(ancho, 7.dp).clip(CircleShape).background(color))
                    }
                }
            }
        }
        // El boleto sube MONTADO sobre la foto y crece hacia abajo: con letra grande nunca tapa el botón de la portada.
        if (boleto != null) Box(
            Modifier
                .layout { medible, limites ->
                    val pieza = medible.measure(limites)
                    val sube = MONTADO.roundToPx()
                    layout(pieza.width, (pieza.height - sube).coerceAtLeast(0)) { pieza.place(0, -sube) }
                }
                .padding(horizontal = 16.dp),
        ) { boleto() }
    }
}

/** Una página: la foto entera del evento y, abajo, su nombre, cuándo y dónde, el precio, el corazón y «Ver lugares». */
@Composable
private fun V4LaminaDePortada(e: EventoCard, guardado: Boolean, ahora: Long, abajo: Dp, onAbrir: () -> Unit, onGuardar: () -> Unit) {
    val cuando = listOfNotNull(
        V4EventoLogica.diaYHora24(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() },
        lugarDeTarjeta(e),
    ).joinToString(" · ")
    Box(Modifier.fillMaxSize().clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onAbrir)) {
        V4ImagenEvento(
            url = e.imagen,
            titulo = e.titulo,
            modifier = Modifier.fillMaxSize(),
            arte = e.arte,
            uso = UsoArte.TELEFONO,
            anchoPx = 1080,
            tituloDeRespaldo = false,
        )
        Box(Modifier.fillMaxSize().background(VelosDePortada))
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start = 22.dp, end = 22.dp, bottom = abajo),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // «Mañana», sin la hora: el renglón del día y la hora va justo debajo del título.
            etiquetaUrgencia(e, ahora)?.let(V4InicioLogica::urgenciaSinHora)?.let { Text(it, color = V4Oro.C300, style = V4Letra.LabelStrong, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            Text(
                e.titulo,
                color = Color.White,
                style = V4Letra.Display,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            if (cuando.isNotEmpty()) {
                Text(cuando, color = Color.White.copy(alpha = 0.87f), style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            val precioYCorazon: @Composable (Modifier) -> Unit = { m ->
                Row(m, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(Modifier.weight(1f)) {
                        if (e.agotado) {
                            Text("Agotado", color = Color.White, style = V4Letra.FigM, maxLines = 1)
                        } else e.precioDesde?.let {
                            Text("desde", color = Color.White.copy(alpha = 0.87f), style = V4Letra.Label, maxLines = 1)
                            Text(precio(it), color = Color.White, style = V4Letra.FigM.copy(fontSize = 24.sp, lineHeight = 28.sp), maxLines = 1, softWrap = false)
                        }
                    }
                    V4BotonIcono(
                        if (guardado) V4Gl.HeartFill else V4Gl.Heart,
                        if (guardado) "Quitar de guardados" else "Guardar evento",
                        onGuardar,
                        sobreArte = true,
                        tam = 48.dp,
                    )
                }
            }
            val boton = if (e.agotado) "Ver evento" else "Ver lugares"
            // Con letra grande el botón baja a su propio renglón: al lado del precio no cabría.
            if (letraGrande()) {
                precioYCorazon(Modifier.fillMaxWidth())
                V4Boton(boton, onAbrir, estilo = V4EstiloBoton.Champana)
            } else {
                Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    precioYCorazon(Modifier.weight(1f))
                    V4Boton(boton, onAbrir, estilo = V4EstiloBoton.Champana, anchoCompleto = false, alto = 54.dp)
                }
            }
        }
    }
}

@Composable
private fun V4CiudadSobreFoto(ciudad: String?, onClick: () -> Unit) {
    val forma = RoundedCornerShape(24.dp)
    Row(
        Modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(V4Negro.copy(alpha = 0.55f))
            .border(1.dp, Color.White.copy(alpha = 0.14f), forma)
            .clickable(role = Role.Button, onClickLabel = "Elegir ciudad", onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        V4Icono(V4Gl.MapPinFill, Color.White, tam = 18.dp)
        Text(
            ciudad ?: "Todas las ciudades",
            color = Color.White,
            style = V4Letra.Strong,
            maxLines = if (letraGrande()) 2 else 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        V4Icono(V4Gl.CaretDown, Color.White, tam = 14.dp)
    }
}

/* ── Tu próximo boleto ── */

/** El boleto negro con su talón: foto, cuándo, nombre y cuántos boletos; «Abrir QR» lleva directo al código. */
@Composable
internal fun V4BoletoEnInicio(
    p: V4ProximoEvento,
    ahora: Long,
    imagen: String?,
    arte: ArteEvento?,
    onAbrirQr: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val cuando = V4InicioBoletoLogica.renglonDeCuando(p, ahora)
    val detalle = listOfNotNull(p.recinto?.takeIf { it.isNotBlank() }, textoCantidadBoletos(p.boletos)).joinToString(" · ")
    val forma = RoundedCornerShape(26.dp)
    Row(
        modifier
            .fillMaxWidth()
            .shadow(16.dp, forma, clip = false)
            // Las dos muescas del talón recortan la tarjeta: se ve lo que hay detrás, sea foto o fondo.
            .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
            .drawWithContent {
                drawContent()
                val x = size.width - 100.dp.toPx()
                drawCircle(Color.Black, 9.dp.toPx(), Offset(x, 0f), blendMode = BlendMode.Clear)
                drawCircle(Color.Black, 9.dp.toPx(), Offset(x, size.height), blendMode = BlendMode.Clear)
            }
            .clip(forma)
            .background(Brush.horizontalGradient(listOf(TintaCalida, V4Negro)))
            .border(1.dp, V4Oro.C400.copy(alpha = 0.3f), forma)
            .clickable(role = Role.Button, onClickLabel = "Abrir el QR de ${p.titulo}", onClick = onAbrirQr)
            .heightIn(min = 104.dp)
            .height(IntrinsicSize.Min),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(12.dp))
        V4ImagenEvento(
            url = imagen,
            titulo = p.titulo,
            modifier = Modifier.size(72.dp, 80.dp).clip(RoundedCornerShape(16.dp)),
            arte = arte,
            uso = UsoArte.TARJETA,
            anchoPx = 240,
            tituloDeRespaldo = false,
        )
        Column(Modifier.weight(1f).padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (cuando.isNotEmpty()) Text(cuando, color = V4Oro.C300, style = V4Letra.LabelStrong, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(p.titulo, color = Color.White, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(detalle, color = Color.White.copy(alpha = 0.78f), style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Canvas(Modifier.width(1.5.dp).fillMaxHeight().padding(vertical = 14.dp)) {
            drawLine(
                Color.White.copy(alpha = 0.25f),
                Offset(size.width / 2, 0f),
                Offset(size.width / 2, size.height),
                strokeWidth = size.width,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx())),
            )
        }
        Column(
            Modifier.width(98.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            V4Icono(V4Gl.QrCode, V4Oro.C300, tam = 34.dp)
            Text("Abrir QR", color = V4Oro.C300, style = V4Letra.MetaStrong, textAlign = TextAlign.Center, maxLines = 2)
        }
    }
}

/* ── Tarjeta de cartel ── */

/** Cartel grande con el día en su cuadro, el corazón y, debajo, el nombre, el lugar y el precio. */
@Composable
internal fun V4TarjetaDeCartel(
    e: EventoCard,
    guardado: Boolean,
    onClick: () -> Unit,
    onGuardar: () -> Unit,
    modifier: Modifier = Modifier,
    alto: Dp = 296.dp,
    /** «Para ti»: el motivo, arriba del nombre, y el botón de opciones de la tarjeta. */
    motivo: String? = null,
    onOpciones: (() -> Unit)? = null,
) {
    val c = LocalV4.current
    V4CartelConPie(
        titulo = e.titulo,
        imagen = e.imagen,
        arte = e.arte,
        fecha = diaYMes(e.inicio, e.zonaHoraria),
        guardado = guardado,
        apagado = e.agotado,
        onClick = onClick,
        onGuardar = onGuardar,
        modifier = modifier,
        alto = alto,
        motivo = motivo,
        onOpciones = onOpciones,
    ) {
        lugarDeTarjeta(e)?.let { Text(it, color = c.tx2, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal), maxLines = 1, overflow = TextOverflow.Ellipsis) }
        if (e.agotado) {
            Text("Agotado", color = c.warn, style = V4Letra.LabelStrong, maxLines = 1)
        } else e.precioDesde?.let {
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("desde", color = c.tx2, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal), maxLines = 1, modifier = Modifier.alignByBaseline())
                Text(precio(it), color = c.tx, style = V4Letra.FigS.copy(fontSize = 16.sp, lineHeight = 20.sp), maxLines = 1, softWrap = false, modifier = Modifier.alignByBaseline())
            }
        }
    }
}

/** La foto con su fecha y su corazón, el nombre debajo y lo que cada pantalla ponga al pie. La usan Inicio, Buscar y Guardados. */
@Composable
internal fun V4CartelConPie(
    titulo: String,
    imagen: String?,
    arte: ArteEvento?,
    fecha: Pair<String, String>?,
    guardado: Boolean,
    apagado: Boolean,
    onClick: () -> Unit,
    onGuardar: () -> Unit,
    modifier: Modifier = Modifier,
    alto: Dp = 212.dp,
    motivo: String? = null,
    onOpciones: (() -> Unit)? = null,
    pie: @Composable () -> Unit,
) {
    val c = LocalV4.current
    Column(modifier.v4Pulsable(onClick, "Ver $titulo")) {
        Box(Modifier.fillMaxWidth().height(alto).clip(RoundedCornerShape(26.dp))) {
            V4ImagenEvento(
                url = imagen,
                titulo = titulo,
                modifier = Modifier.fillMaxSize().alpha(if (apagado) 0.55f else 1f),
                arte = arte,
                uso = UsoArte.TARJETA,
                anchoPx = 700,
                foco = BiasAlignment(0f, -0.5f),
            )
            if (fecha != null) V4CuadroDeFecha(fecha, Modifier.align(Alignment.TopStart).padding(12.dp))
            V4BotonIcono(
                if (guardado) V4Gl.HeartFill else V4Gl.Heart,
                if (guardado) "Quitar $titulo de guardados" else "Guardar $titulo",
                onGuardar,
                Modifier.align(Alignment.TopEnd).padding(8.dp),
                sobreArte = true,
                tam = 46.dp,
            )
        }
        Column(Modifier.padding(start = 4.dp, end = 4.dp, top = 11.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (onOpciones == null) {
                if (motivo != null) Text(motivo, color = c.goldText, style = V4Letra.LabelStrong, maxLines = if (letraGrande()) 3 else 1, overflow = TextOverflow.Ellipsis)
                Text(titulo, color = c.tx, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
            } else {
                Row(verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        if (motivo != null) Text(motivo, color = c.goldText, style = V4Letra.LabelStrong, maxLines = if (letraGrande()) 3 else 1, overflow = TextOverflow.Ellipsis)
                        Text(titulo, color = c.tx, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Box(
                        Modifier.size(V4Dim.Tap).clip(CircleShape).clickable(role = Role.Button, onClickLabel = "Opciones de $titulo", onClick = onOpciones)
                            .semantics { contentDescription = "Opciones de $titulo" },
                        contentAlignment = Alignment.Center,
                    ) { V4Icono(V4Gl.DotsThree, c.tx2) }
                }
            }
            pie()
        }
    }
}

/** Cuántos carteles caben por renglón: dos en el teléfono, tres en tableta y uno con la letra más grande. */
@Composable
internal fun v4CartelesPorRenglon(): Int = when {
    LocalDensity.current.fontScale >= 1.5f -> 1
    v4Forma().esTableta || v4Forma().acostada -> 3
    else -> 2
}

/** Un renglón de la cuadrícula: los carteles que toquen y, si faltan, su hueco (para que ninguno se estire). */
@Composable
internal fun <T> V4RenglonDeCarteles(renglon: List<T>, porRenglon: Int, cartel: @Composable (T, Modifier) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        renglon.forEach { cartel(it, Modifier.weight(1f)) }
        repeat(porRenglon - renglon.size) { Spacer(Modifier.weight(1f)) }
    }
}

/** «5 mar» en un cuadro claro sobre la foto. */
@Composable
internal fun V4CuadroDeFecha(fecha: Pair<String, String>, modifier: Modifier = Modifier) = V4LetraTopada {
    Column(
        modifier
            .width(50.dp)
            .clip(RoundedCornerShape(15.dp))
            .background(Color.White.copy(alpha = 0.94f))
            .padding(top = 6.dp, bottom = 7.dp)
            .semantics(mergeDescendants = true) { contentDescription = "${fecha.first} ${fecha.second.lowercase()}" },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(fecha.first, color = V4Negro, style = V4Letra.FigM.copy(lineHeight = 23.sp), maxLines = 1)
        Text(fecha.second.lowercase(), color = V4Negro, style = V4Letra.MetaStrong.copy(lineHeight = 15.sp), maxLines = 1)
    }
}
