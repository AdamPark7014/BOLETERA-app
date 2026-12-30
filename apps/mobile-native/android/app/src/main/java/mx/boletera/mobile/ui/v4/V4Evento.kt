package mx.boletera.mobile.ui.v4

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.FechaEvento
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.ui.comprador.NivelZonas
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.direccionSinRepetir
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * Ficha del evento, diseño v4 (maqueta 02, aprobada por Adam el 21-12-2026): el arte del evento a sangre con volver, guardar y
 * compartir; la categoría y la edad; el nombre; una tarjeta con cuándo y dónde; «Elige tu lugar» con el recinto (Plano o 3D) y los
 * precios por nivel con cuántos lugares quedan; y abajo una barra flotante con «desde · precio final» y «Elegir lugares».
 *
 * Es solo la pantalla: quien la llama (`EventDetailScreen`) conserva el estado y las reglas de compra (zona, cantidad, código,
 * apartado, lista de espera, reventa). Aquí no se inventa ningún dato: lo que el API no manda no se dibuja.
 */

/** Lo que la barra de abajo enseña cuando ya hay una zona elegida: el resumen, el desglose y el único botón de comprar. */
class V4Compra(
    val texto: String,
    val resumen: String,
    val lineas: List<Pair<String, String>>,
    val error: String?,
    val habilitado: Boolean,
    val cargando: Boolean,
    val onComprar: () -> Unit,
)

/** La ficha en una sola columna (teléfono y tableta vertical). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun V4FichaEvento(
    event: CatalogEvent,
    niveles: List<NivelZonas>,
    ahora: Long,
    guardado: Boolean,
    agotado: Boolean,
    /** «Elegir lugares» / el botón de la barra: abre el mapa completo. */
    onElegirLugares: () -> Unit,
    /** Con zona elegida la barra pasa a ser la de compra. */
    compra: V4Compra?,
    /** Lo más barato que se puede comprar, con cargos e impuestos; null si ya no hay. */
    desde: Double?,
    onVolver: () -> Unit,
    onGuardar: () -> Unit,
    onCompartir: () -> Unit,
    onCalendario: () -> Unit,
    onComoLlegar: () -> Unit,
    onFecha: (String) -> Unit,
    onArtista: (String) -> Unit,
    hayPuntosVenta: Boolean,
    onPuntosVenta: () -> Unit,
    onWhatsapp: () -> Unit,
    onReventa: () -> Unit,
    onEspera: () -> Unit,
    /** Hay recinto en 3D que ofrecer, y si la vista previa va en 3D (el plano es lo de siempre). */
    hay3D: Boolean,
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    /** El recinto en 3D dentro de la tarjeta (el alto lo fija la ficha); null si no hay. */
    vista3D: (@Composable (alto: Dp) -> Unit)?,
    /** «La venta abre mañana 11:00 a. m.» con su aviso, mientras la venta no abre; null si no aplica. */
    avisoVentaProxima: (@Composable () -> Unit)?,
    /** «Seguir el recinto»; null si el recinto no tiene página. */
    seguirRecinto: (@Composable () -> Unit)?,
    /** Evento sin mapa del recinto: las zonas y la cantidad (las piezas de siempre) van en «Elige tu zona» en lugar del plano. */
    contenidoSinMapa: (@Composable ColumnScope.() -> Unit)? = null,
    /** Ya está en la lista de espera de este evento: en lugar de «Agotado» se dice que quedó apuntado (maqueta 87). */
    esperaUnida: Boolean = false,
) {
    // Tableta y teléfono acostado: el reparto de las maquetas 91 (la columna de siempre es la del teléfono vertical).
    val formaDePantalla = v4Forma()
    if (formaDePantalla != V4Forma.TELEFONO) {
        V4FichaAncha(
            forma = formaDePantalla,
            event = event,
            niveles = niveles,
            ahora = ahora,
            guardado = guardado,
            agotado = agotado,
            onElegirLugares = onElegirLugares,
            compra = compra,
            desde = desde,
            onVolver = onVolver,
            onGuardar = onGuardar,
            onCompartir = onCompartir,
            onCalendario = onCalendario,
            onComoLlegar = onComoLlegar,
            onFecha = onFecha,
            onArtista = onArtista,
            hayPuntosVenta = hayPuntosVenta,
            onPuntosVenta = onPuntosVenta,
            onWhatsapp = onWhatsapp,
            onReventa = onReventa,
            onEspera = onEspera,
            hay3D = hay3D,
            en3D = en3D,
            onEn3D = onEn3D,
            vista3D = vista3D,
            avisoVentaProxima = avisoVentaProxima,
            seguirRecinto = seguirRecinto,
            contenidoSinMapa = contenidoSinMapa,
            esperaUnida = esperaUnida,
        )
        return
    }
    val matiz = rememberMatizDelEvento(event.arte, event.image)
    // La foto manda: casi dos tercios de la pantalla, y la tarjeta de fecha y recinto se asoma debajo.
    val altoArte = (LocalConfiguration.current.screenHeightDp * 0.62f).coerceIn(440f, 596f).dp
    val desplazamiento = rememberScrollState()
    val densidad = LocalDensity.current
    // El encabezado (volver, nombre, guardar, compartir) es de cristal sobre el arte y se vuelve sólido al subirlo: nada pasa por
    // debajo del reloj ni de la señal. Los íconos de la barra de estado van en claro mientras se ve el arte oscuro de arriba.
    val limite = with(densidad) { (altoArte - 120.dp).toPx() }
    val ventana = with(densidad) { 72.dp.toPx() }
    val sobreArte by remember(desplazamiento, limite, ventana) { derivedStateOf { desplazamiento.value < limite - ventana / 2f } }
    // Entra o sale completo: ligado al dedo se quedaba a medias, gris y con el nombre ilegible, si la ficha se detenía ahí.
    val solidez = animateFloatAsState(if (sobreArte) 0f else 1f, tween(180), label = "v4-encabezado")
    val progreso = { solidez.value }
    // Fondo neutro del sistema: el color del evento va solo en los acentos (nada de fondos teñidos que se ven sucios).
    V4Tema(matiz = matiz, barrasClaras = sobreArte, conLavado = false) {
        val c = LocalV4.current
        var altoBarraPx by remember { mutableIntStateOf(0) }
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().verticalScroll(desplazamiento)) {
                V4CabeceraDeArte(event, altoArte, ahora)

                Column(
                    Modifier.fillMaxWidth().v4Solape(SOLAPE_DE_FICHA).padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
                ) {
                    V4CuandoYDonde(event, ahora, onCalendario, onComoLlegar, seguirRecinto)

                    if (event.fechas.size > 1) V4EligeFecha(event.fechas, event.id, onFecha)

                    when {
                        agotado && avisoVentaProxima != null -> avisoVentaProxima()
                        agotado -> if (esperaUnida) V4EsperaUnida() else V4Agotado(onEspera)
                        contenidoSinMapa != null -> V4EligeTuZona(contenidoSinMapa)
                        else -> V4EligeTuLugar(
                            niveles = niveles,
                            hay3D = hay3D,
                            en3D = en3D,
                            onEn3D = onEn3D,
                            vista3D = vista3D,
                            onElegirLugares = onElegirLugares,
                        )
                    }

                    if (event.allowResale) V4TarjetaDeReventa(onReventa)

                    V4MasDelEvento(event, hayPuntosVenta, onPuntosVenta, onArtista, onWhatsapp)

                    // El crédito del arte va siempre a la vista (≥ 12 sp) y, si trae enlace, lo abre.
                    event.arte?.takeIf { it.tieneCredito }?.let { arte ->
                        V4CreditoDeFoto(arte, "Imagen", Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), Modifier.padding(vertical = 14.dp))
                    }
                }
                // Lo que mide la barra de abajo: el último contenido nunca queda debajo de ella.
                Spacer(Modifier.height(with(densidad) { altoBarraPx.toDp() } + 16.dp))
            }

            V4EncabezadoDeLaFicha(
                titulo = event.title,
                guardado = guardado,
                progreso = progreso,
                velo = { (desplazamiento.value / densidad.density - 40f).div(120f).coerceIn(0f, 1f) },
                sobreArte = sobreArte,
                onVolver = onVolver,
                onGuardar = onGuardar,
                onCompartir = onCompartir,
                modifier = Modifier.align(Alignment.TopCenter),
            )

            // Sin mapa no hay «Elegir lugares» que abrir: la barra solo sale cuando ya hay una zona elegida y se puede comprar.
            val hayBarra = if (contenidoSinMapa != null) compra != null else (!agotado || compra != null)
            if (hayBarra) {
                // Velo hasta el borde de abajo: lo que se desplaza no se asoma entre la barra flotante y la barra de gestos.
                Box(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(with(densidad) { altoBarraPx.toDp() } + 28.dp)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, c.bg.copy(alpha = 0.94f), c.bg))),
                )
            }
            if (!hayBarra && desplazamiento.canScrollForward) V4DesvanecidoAbajo(c.bg)
            V4BarraDeLaFicha(
                desde = desde,
                compra = compra,
                onElegirLugares = onElegirLugares,
                modifier = Modifier.align(Alignment.BottomCenter).onSizeChanged { altoBarraPx = it.height },
                visible = hayBarra,
            )
        }
    }
}

/** Margen negativo: sube el contenido sobre el borde inferior del arte (donde el lavado lo funde con el fondo). */
private fun Modifier.v4Solape(arriba: Dp): Modifier = layout { medible, restricciones ->
    val pieza = medible.measure(restricciones)
    val solape = arriba.roundToPx().coerceAtMost(pieza.height)
    layout(pieza.width, pieza.height - solape) { pieza.placeRelative(0, -solape) }
}

/* ── Arte a sangre ── */

/** Lo que la tarjeta de fecha y recinto se monta sobre la foto. */
private val SOLAPE_DE_FICHA = 38.dp

/** La foto entera del evento con su nombre, la gira, de qué es y cuánto falta. Crece si el nombre es largo o la letra grande. */
@Composable
private fun V4CabeceraDeArte(event: CatalogEvent, alto: Dp, ahora: Long) {
    val partes = remember(event.title) { V4BoletoLogica.partirTitulo(event.title) }
    val ahoraViva by rememberAhoraViva()
    val inicio = remember(event.startsAt) { FormatoEquipo.parseInstante(event.startsAt) }
    // La cuenta corre sola; `ahora` manda si va adelante (pruebas y vistas previas).
    val momento = maxOf(ahora, ahoraViva)
    val cuenta = inicio?.takeIf { it > momento }?.let { V4InicioBoletoLogica.cuenta(it, momento, V4InicioBoletoLogica.zonaDe(event.timezone)) }
    val deQue = listOfNotNull(
        event.category?.takeIf { it.isNotBlank() }?.let { V4Mod.categoria(it).nombre },
        event.ageSummary?.takeIf { it.isNotBlank() && it.length <= 26 },
    ).joinToString(" · ")
    Box(Modifier.fillMaxWidth().heightIn(min = alto).background(V4Negro)) {
        V4ImagenEvento(
            url = event.image,
            titulo = event.title,
            modifier = Modifier.matchParentSize(),
            arte = event.arte,
            uso = UsoArte.TELEFONO,
            anchoPx = 1080,
            tituloDeRespaldo = false,
        )
        // Los botones de cristal y la hora se leen arriba, y el nombre abajo, sobre cualquier foto; en medio la foto queda limpia.
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(
                    0f to V4Negro.copy(alpha = 0.60f),
                    0.22f to V4Negro.copy(alpha = 0f),
                    0.36f to V4Negro.copy(alpha = 0f),
                    // Donde va la categoría: sobre un arte claro (naranja, blanco) el champaña no se leía.
                    0.58f to V4Negro.copy(alpha = 0.62f),
                    0.76f to V4Negro.copy(alpha = 0.88f),
                    1f to V4Negro,
                ),
            ),
        )
        Column(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                // Arriba, lo que ocupan los botones; abajo, lo que tapa la tarjeta.
                .padding(start = 22.dp, end = 22.dp, top = 140.dp, bottom = SOLAPE_DE_FICHA + 22.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (deQue.isNotEmpty()) Text(deQue, color = V4Oro.C300, style = V4Letra.LabelStrong, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                partes.first,
                color = Color.White,
                style = if (partes.first.length <= 24) V4Letra.Display.copy(fontSize = 46.sp, lineHeight = 46.sp) else V4Letra.Display,
                maxLines = 5,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            partes.second?.let { Text(it, color = Color.White.copy(alpha = 0.87f), style = V4Letra.Body.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 3, overflow = TextOverflow.Ellipsis) }
            if (cuenta != null) V4CuentaEnCeldas(cuenta, Modifier.padding(top = 6.dp))
        }
    }
}

/**
 * Volver, el nombre, guardar y compartir. Sobre el arte son botones de cristal sin fondo; al desplazarse la ficha, el encabezado se
 * llena con el fondo de la pantalla y el nombre aparece: el contenido nunca pasa por debajo del reloj ni de la señal.
 */
@Composable
private fun V4EncabezadoDeLaFicha(
    titulo: String,
    guardado: Boolean,
    progreso: () -> Float,
    velo: () -> Float,
    sobreArte: Boolean,
    onVolver: () -> Unit,
    onGuardar: () -> Unit,
    onCompartir: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    Column(
        modifier
            .fillMaxWidth()
            .drawBehind {
                // Al subir la foto, su título pasa por debajo de la hora y los botones: un velo negro lo apaga hasta que el encabezado es sólido.
                val alto = size.height * 1.2f
                drawRect(
                    Brush.verticalGradient(0f to V4Negro, 0.8f to V4Negro, 1f to Color.Transparent, endY = alto),
                    size = size.copy(height = alto),
                    alpha = velo() * (1f - progreso()),
                )
                // Mientras cambia de negro a claro el fondo sigue tapando: la cuenta regresiva se leía a través del encabezado.
                if (progreso() > 0f) drawRect(V4Negro, alpha = velo())
                drawRect(c.bg, alpha = progreso())
            }
            .statusBarsPadding(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, sobreArte = sobreArte)
            // Con letra grande el nombre no cabe en un renglón («Concierto de …»): va en dos, con la letra acotada para que
            // la barra no crezca y los botones queden en su sitio.
            val grande = letraGrande()
            ConLetraAcotada(if (grande) 1.15f else Float.MAX_VALUE) {
                Text(
                    titulo,
                    color = c.tx,
                    style = V4Letra.Strong,
                    maxLines = if (grande) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(horizontal = 12.dp).graphicsLayer { alpha = progreso() },
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                V4BotonIcono(
                    if (guardado) V4Gl.HeartFill else V4Gl.Heart,
                    if (guardado) "Quitar de guardados" else "Guardar el evento",
                    onGuardar,
                    sobreArte = sobreArte,
                    tinte = if (guardado) Color.hsl(352f, 0.86f, 0.66f) else null,
                )
                V4BotonIcono(V4Gl.Export, "Compartir", onCompartir, sobreArte = sobreArte)
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).graphicsLayer { alpha = progreso() }.background(c.line))
    }
}

/* ── Fechas ── */

/** «Elige tu fecha»: cada función en una tarjeta que se desliza de lado; la que se ve ahora lleva el color del evento y no se toca. */
@Composable
private fun V4EligeFecha(fechas: List<FechaEvento>, actualId: String, onFecha: (String) -> Unit) {
    val c = LocalV4.current
    // Entrando por la tercera fecha, esa queda a la vista: la fila se recorre hasta la tarjeta actual cuando ya tiene medida.
    val desplazamiento = rememberScrollState()
    var xActual by remember(actualId) { mutableStateOf<Int?>(null) }
    val maximo = desplazamiento.maxValue
    LaunchedEffect(xActual, maximo) {
        val x = xActual ?: return@LaunchedEffect
        if (maximo > 0 && desplazamiento.value == 0) desplazamiento.scrollTo(minOf(x, maximo))
    }
    Column {
        V4Seccion("Elige tu fecha")
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        Row(
            Modifier.fillMaxWidth().horizontalScroll(desplazamiento).height(IntrinsicSize.Max),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            fechas.forEach { f ->
                val actual = f.id == actualId
                val forma = RoundedCornerShape(V4Dim.RMd)
                Column(
                    Modifier
                        .widthIn(min = 150.dp, max = 260.dp)
                        .fillMaxHeight()
                        .heightIn(min = V4Dim.Tap)
                        .then(if (actual) Modifier.onGloballyPositioned { xActual = it.positionInParent().x.toInt() } else Modifier)
                        .clip(forma)
                        .background(if (actual) V4Oro.C500.copy(alpha = 0.16f) else c.card)
                        .border(if (actual) 2.dp else 1.dp, if (actual) V4Oro.C500 else c.line2, forma)
                        .selectable(selected = actual, role = Role.Tab, onClick = { if (!actual) onFecha(f.slug) })
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(V4EventoLogica.diaYHora24(f.inicio, f.timezone), color = if (f.agotada) c.tx3 else c.tx, style = V4Letra.Strong, maxLines = 2)
                    val lugar = listOfNotNull(f.recinto, f.ciudad).joinToString(", ")
                    if (lugar.isNotEmpty()) Text(lugar, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val nota = if (f.agotada) "Agotado" else f.marca
                    if (nota != null) Text(nota, color = if (f.agotada) c.tx3 else c.warn, style = V4Letra.MetaStrong, maxLines = 1)
                }
            }
        }
    }
}

/* ── Cuándo y dónde ── */

/** Dos filas en una tarjeta: la fecha con su hora y «Añadir al calendario», y el recinto con «Cómo llegar». */
@Composable
private fun V4CuandoYDonde(
    event: CatalogEvent,
    ahora: Long,
    onCalendario: () -> Unit,
    onComoLlegar: () -> Unit,
    seguirRecinto: (@Composable () -> Unit)?,
    /** En pantalla ancha, la fecha y el recinto van lado a lado en la misma tarjeta. */
    enFila: Boolean = false,
) {
    val c = LocalV4.current
    val fecha = V4EventoLogica.fechaLarga(event.startsAt, event.timezone)
    val hayLugar = event.venueName != null || event.city != null
    if (fecha.isEmpty() && !hayLugar) return
    val filaDeFecha: @Composable (Modifier) -> Unit = { m ->
        V4Fila(
            titulo = fecha,
            modifier = m,
            subtitulo = V4EventoLogica.horaYProximidad(event.startsAt, ahora, event.timezone).ifEmpty { null },
            modulo = "calendario",
            tamIcono = 48.dp,
            fin = { V4AccionCircular(V4Gl.CalendarPlus, "Añadir al calendario", onCalendario) },
        )
    }
    // El renglón del recinto abre su página (próximos eventos, taquilla, 3D); «Cómo llegar» sigue siendo su botón.
    val abrirRecinto = LocalAbrirRecinto.current
    val slugDelRecinto = event.venueSlug?.takeIf { it.isNotBlank() }
    val filaDeLugar: @Composable (Modifier, Boolean) -> Unit = { m, conLinea ->
        V4Fila(
            titulo = event.venueName ?: event.city.orEmpty(),
            modifier = m,
            subtitulo = direccionSinRepetir(event.venueAddress, event.city.takeIf { event.venueName != null }),
            modulo = "recintos",
            tamIcono = 48.dp,
            conLinea = conLinea,
            onClick = if (abrirRecinto != null && slugDelRecinto != null) ({ abrirRecinto(slugDelRecinto) }) else null,
            fin = { V4AccionCircular(V4Gl.NavigationFill, "Cómo llegar", onComoLlegar) },
            // «Seguir» dentro de la fila del recinto, pegado a su dirección, y no colgando debajo de ella.
            abajo = seguirRecinto?.let { seguir -> { Box(Modifier.padding(top = 6.dp)) { seguir() } } },
        )
    }
    V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl) {
        if (enFila && fecha.isNotEmpty() && hayLugar) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                filaDeFecha(Modifier.weight(1f))
                Box(Modifier.width(1.dp).height(48.dp).background(c.line))
                filaDeLugar(Modifier.weight(1f), false)
            }
        } else {
            if (fecha.isNotEmpty()) filaDeFecha(Modifier)
            if (hayLugar) filaDeLugar(Modifier, fecha.isNotEmpty())
        }
    }
}

/** Botón redondo neutro: zona táctil de 48 dp. */
@Composable
private fun V4AccionCircular(@DrawableRes glifo: Int, descripcion: String, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(V4Dim.Tap)
            .clip(CircleShape)
            .background(c.bg2)
            .clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, c.tx, tam = 22.dp)
    }
}

/* ── Elige tu lugar ── */

/**
 * El recinto (Plano o 3D) y debajo los precios por nivel con cuántos lugares quedan. El plano de la ficha es una vista previa: un
 * toque abre el mapa completo para elegir. El 3D se carga solo cuando la persona lo pide (es lo más pesado de la pantalla).
 */
@Composable
private fun V4EligeTuLugar(
    niveles: List<NivelZonas>,
    hay3D: Boolean,
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    vista3D: (@Composable (alto: Dp) -> Unit)?,
    onElegirLugares: () -> Unit,
) {
    val franja = remember(niveles) { V4EventoLogica.nivelesDePrecio(niveles) }
    Column {
        V4Seccion("Elige tu lugar", accion = "Mapa completo", glifoAccion = V4Gl.ArrowsOut, colorAccion = LocalV4.current.goldText, onAccion = onElegirLugares)
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl) {
            // El selector va FUERA del dibujo: nunca tapa el recinto.
            if (hay3D && vista3D != null) {
                V4Segmentado(
                    opciones = listOf("Plano", "3D"),
                    indice = if (en3D) 1 else 0,
                    onElegir = { onEn3D(it == 1) },
                    modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 10.dp).widthIn(max = 200.dp),
                )
            }
            val altoVista = 220.dp
            Box(Modifier.fillMaxWidth().height(altoVista)) {
                if (vista3D != null) {
                    // El recinto de verdad: el plano en miniatura (con el color del evento) o el 3D, nunca un dibujo de relleno.
                    vista3D(altoVista)
                    // Con el plano, un toque abre el mapa completo; el 3D se explora ahí mismo con «Explorar en 3D».
                    if (!(hay3D && en3D)) {
                        Box(
                            Modifier
                                .matchParentSize()
                                .clickable(role = Role.Button, onClickLabel = "Ver el mapa y elegir tu lugar", onClick = onElegirLugares),
                        )
                    }
                } else {
                    V4VistaPrevia(onClick = onElegirLugares)
                }
            }
            if (franja.isNotEmpty()) {
                V4Linea()
                V4RenglonesDeNivel(franja, onElegirLugares)
            }
        }
    }
}

/** Sin mapa del recinto: el título y una tarjeta por zona; elegida una, «Tus boletos» (maquetas 83 y 84). */
@Composable
private fun V4EligeTuZona(contenido: @Composable ColumnScope.() -> Unit) {
    val c = LocalV4.current
    Column {
        V4Seccion("Elige tu zona")
        Text("Los precios ya incluyen cargos e impuestos.", color = c.tx2, style = V4Letra.Body, modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        // Cada zona es su propia tarjeta (maqueta 83): ya no van dentro de una tarjeta grande.
        Column(content = contenido)
    }
}

/** El plano del recinto como vista previa: con el color del evento, sin gestos que peleen con el desplazamiento de la ficha. */
@Composable
private fun V4VistaPrevia(onClick: () -> Unit) {
    val tinte = LocalV4Tinte.current
    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(lerp(tinte.evDeep, tinte.ev, 0.30f), tinte.evDeep)))
            .clickable(role = Role.Button, onClickLabel = "Ver el mapa y elegir tu lugar", onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            V4Icono(V4Gl.MapTrifoldFill, Color.White.copy(alpha = 0.92f), tam = 40.dp)
            Text("Plano del recinto", color = Color.White, style = V4Letra.Strong)
            Text("Toca para elegir tus lugares", color = Color.White.copy(alpha = 0.72f), style = V4Letra.Meta)
        }
    }
}

/**
 * Un renglón por nivel: su color en el plano, el nombre, el precio final, una barra de cuántos quedan y «39 libres». Hasta tres
 * niveles caben de frente; con más, se desliza de lado y la cuarta columna asoma con un desvanecido (se ve que hay más).
 */
@Composable
private fun V4FranjaDePrecios(franja: List<V4NivelDePrecio>, onClick: () -> Unit) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val unaVista = franja.size <= 3 && !letraGrande()
    val desplazamiento = rememberScrollState()
    BoxWithConstraints(Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Elegir lugares", onClick = onClick)) {
        // Con scroll, cada celda mide un poco menos de un tercio: tres completas y la cuarta asomando.
        val ancho = (maxWidth / 3.4f).coerceAtLeast(124.dp)
        Row((if (unaVista) Modifier.fillMaxWidth() else Modifier.horizontalScroll(desplazamiento)).height(IntrinsicSize.Min)) {
            franja.forEachIndexed { i, n ->
                if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().padding(vertical = 14.dp).background(c.line))
                V4CeldaDeNivel(
                    n = n,
                    color = colorDeRampa(tinte, n.posicionEnRampa),
                    modifier = if (unaVista) Modifier.weight(1f) else Modifier.width(ancho),
                )
            }
        }
        if (!unaVista && desplazamiento.canScrollForward) {
            Box(
                Modifier
                    .align(Alignment.CenterEnd)
                    .width(40.dp)
                    .fillMaxHeight()
                    .background(Brush.horizontalGradient(listOf(Color.Transparent, c.card))),
            )
        }
    }
}

@Composable
private fun V4CeldaDeNivel(n: V4NivelDePrecio, color: Color, modifier: Modifier) {
    val c = LocalV4.current
    Column(modifier.padding(horizontal = 16.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(12.dp).clip(RoundedCornerShape(4.dp)).background(if (n.agotado) c.seatOff else color))
            Spacer(Modifier.width(8.dp))
            Text(n.nombre, color = c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        TextoQueSeEncoge(precio(n.desde), style = V4Letra.FigS, color = if (n.agotado) c.tx3 else c.tx)
        Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(c.bg2)) {
            if (n.proporcion > 0f) Box(Modifier.fillMaxWidth(n.proporcion).fillMaxHeight().clip(CircleShape).background(color))
        }
        val libres = V4EventoLogica.textoDeLibres(n)
        if (libres.isNotEmpty()) Text(libres, color = c.tx3, style = V4Letra.Meta, maxLines = 1)
    }
}

/** El color de `posicion` (0 = lo más caro, 1 = lo más barato) en toda la rampa del plano; entre dos pasos, una mezcla. */
private fun colorDeRampa(tinte: V4Tinte, posicion: Float): Color {
    val rampa = tinte.rampa
    val p = posicion.coerceIn(0f, 1f) * (rampa.size - 1)
    val i = p.toInt().coerceAtMost(rampa.size - 2)
    return lerp(rampa[i], rampa[i + 1], p - i)
}

/* ── Agotado, reventa, más datos ── */

@Composable
private fun V4Agotado(onEspera: () -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
            V4PastillaDeGlifo(V4Gl.HourglassHighFill, c.warnBg, c.warn)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Agotado", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                Text("Únete a la lista de espera y te avisamos si se libera un boleto.", color = c.tx2, style = V4Letra.Body)
            }
        }
        Spacer(Modifier.height(16.dp))
        V4Boton("Lista de espera", onEspera, icono = V4Gl.BellFill)
    }
}

/** Ya quedó en la lista de espera (maqueta 87): lo dice y qué sigue; sin botón, no hay nada más que hacer. */
@Composable
private fun V4EsperaUnida() {
    val c = LocalV4.current
    V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            V4PastillaDeGlifo(V4Gl.CheckCircleFill, c.okBg, c.ok)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Te apuntamos a la lista de espera", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                Text("Si se libera un boleto, te avisamos.", color = c.tx2, style = V4Letra.Body)
            }
        }
    }
}

/** Cuadro redondeado con un glifo: el rótulo de una tarjeta de aviso (Agotado, Te apuntamos…). */
@Composable
internal fun V4PastillaDeGlifo(glifo: Int, fondo: Color, tinta: Color, tam: Dp = 56.dp) {
    Box(Modifier.size(tam).clip(RoundedCornerShape(tam * 0.3f)).background(fondo), contentAlignment = Alignment.Center) {
        V4Icono(glifo, tinta, tam = tam * 0.5f)
    }
}

/** «¿Prefieres un boleto de reventa?»: otra salida cuando el evento está agotado o el turno de espera se acabó. */
@Composable
internal fun V4TarjetaDeReventa(onReventa: () -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
            V4IconoModulo("reventa", tam = 48.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("¿Prefieres un boleto de reventa?", color = c.tx, style = V4Letra.Strong)
                Text(
                    "Boletos de otros compradores, verificados, con QR nuevo al comprar.",
                    color = c.tx2,
                    style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
                )
            }
        }
        Spacer(Modifier.height(14.dp))
        V4Boton("Ver boletos en reventa", onReventa, estilo = V4EstiloBoton.Suave, alto = 48.dp)
    }
}

/** Quién se presenta, la edad si es larga, el horario de taquilla con «Puntos de venta» y las dudas por WhatsApp. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4MasDelEvento(
    event: CatalogEvent,
    hayPuntosVenta: Boolean,
    onPuntosVenta: () -> Unit,
    onArtista: (String) -> Unit,
    onWhatsapp: () -> Unit,
) {
    val c = LocalV4.current
    val edadLarga = event.ageSummary?.takeIf { it.isNotBlank() && it.length > 26 }
    if (event.artists.isEmpty() && edadLarga == null && event.boxOfficeHours == null && event.supportWhatsapp == null && event.condicionesDeReembolso == null) return
    V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        var hayAnterior = false
        if (event.artists.isNotEmpty()) {
            Text("Con", color = c.tx3, style = V4Letra.MetaStrong)
            FlowRow(
                Modifier.padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                event.artists.forEach { a -> V4Chip(a.name, seleccionado = false, onClick = { onArtista(a.slug) }) }
            }
            hayAnterior = true
        }
        if (edadLarga != null) {
            if (hayAnterior) Spacer(Modifier.height(16.dp))
            Text(edadLarga, color = c.tx2, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal))
            hayAnterior = true
        }
        event.boxOfficeHours?.let { horas ->
            if (hayAnterior) Spacer(Modifier.height(16.dp))
            FlowRow(verticalArrangement = Arrangement.Center, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "Taquilla: $horas",
                    color = c.tx2,
                    style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
                    modifier = Modifier.align(Alignment.CenterVertically),
                )
                // Puntos de venta: se enseña solo si existen.
                if (hayPuntosVenta) {
                    Box(
                        Modifier.heightIn(min = V4Dim.Tap).clip(RoundedCornerShape(50)).clickable(role = Role.Button, onClick = onPuntosVenta).padding(horizontal = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("Puntos de venta", color = LocalV4.current.goldText, style = V4Letra.LabelStrong) }
                }
            }
            hayAnterior = true
        }
        event.condicionesDeReembolso?.let { condiciones ->
            if (hayAnterior) Spacer(Modifier.height(16.dp))
            V4CondicionesDeReembolso(condiciones)
            hayAnterior = true
        }
        if (event.supportWhatsapp != null) {
            if (hayAnterior) Spacer(Modifier.height(12.dp))
            V4Boton("Dudas por WhatsApp", onWhatsapp, estilo = V4EstiloBoton.Secundario, alto = 48.dp)
        }
    }
}

/** Las condiciones que escribió el organizador. Las largas salen en cuatro renglones, con «Leer todo». */
@Composable
private fun V4CondicionesDeReembolso(texto: String) {
    val c = LocalV4.current
    var completo by remember(texto) { mutableStateOf(false) }
    val largo = texto.length > 180 || texto.count { it == '\n' } > 3
    Text("Reembolsos", color = c.tx3, style = V4Letra.MetaStrong)
    Text(
        texto,
        color = c.tx2,
        style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
        maxLines = if (largo && !completo) 4 else Int.MAX_VALUE,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.padding(top = 4.dp),
    )
    if (largo) {
        Box(
            Modifier.heightIn(min = V4Dim.Tap).clip(RoundedCornerShape(50)).clickable(role = Role.Button) { completo = !completo },
            contentAlignment = Alignment.CenterStart,
        ) { Text(if (completo) "Leer menos" else "Leer todo", color = c.goldText, style = V4Letra.LabelStrong) }
    }
}

/* ── Barra de abajo ── */

/**
 * Flotante: sin zona elegida dice «desde · precio final» y abre el mapa con «Elegir lugares»; con una zona elegida (volviendo del
 * mapa, o desde el aviso de la lista de espera) pasa a ser la de compra, con el desglose a un toque.
 */
@Composable
private fun V4BarraDeLaFicha(
    desde: Double?,
    compra: V4Compra?,
    onElegirLugares: () -> Unit,
    modifier: Modifier = Modifier,
    visible: Boolean = true,
) {
    if (!visible) return
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.R2xl)
    Box(modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 12.dp).padding(bottom = 10.dp)) {
        Column(
            Modifier
                .fillMaxWidth()
                .v4Sombra(3, forma)
                .clip(forma)
                .background(c.card)
                .border(1.dp, if (c.oscuro) c.line2 else c.line, forma)
                .padding(horizontal = 20.dp, vertical = 14.dp),
        ) {
            if (compra != null) V4ContenidoDeCompra(compra) else V4ContenidoDeElegir(desde, onElegirLugares)
        }
    }
}

@Composable
private fun V4ContenidoDeElegir(desde: Double?, onElegirLugares: () -> Unit) {
    val c = LocalV4.current
    val precioDesde: @Composable (Modifier) -> Unit = { m ->
        if (desde != null) Column(m) {
            Text("desde", color = c.tx3, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal), maxLines = 1)
            TextoQueSeEncoge(precio(desde), style = V4Letra.FigL, color = c.tx)
        }
    }
    if (letraGrande()) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            precioDesde(Modifier.fillMaxWidth())
            V4Boton("Elegir lugares", onElegirLugares)
        }
    } else {
        Row(verticalAlignment = Alignment.CenterVertically) {
            precioDesde(Modifier.weight(1f))
            Spacer(Modifier.width(12.dp))
            V4Boton("Elegir lugares", onElegirLugares, modifier = Modifier.widthIn(min = 176.dp), anchoCompleto = false)
        }
    }
}

@Composable
private fun V4ContenidoDeCompra(compra: V4Compra) {
    val c = LocalV4.current
    var verDesglose by remember { mutableStateOf(false) }
    val aToqueDeDesglose = Modifier
        .fillMaxWidth()
        .heightIn(min = V4Dim.Tap)
        .clickable(role = Role.Button, onClickLabel = if (verDesglose) "Ocultar el desglose" else "Ver el desglose") { verDesglose = !verDesglose }
    val accionDeDesglose: @Composable () -> Unit = {
        Text(if (verDesglose) "Ocultar desglose" else "Ver desglose", color = c.goldText, style = V4Letra.LabelStrong)
        V4Icono(if (verDesglose) V4Gl.CaretDown else V4Gl.CaretUp, c.goldText, modifier = Modifier.padding(start = 4.dp), tam = 16.dp)
    }
    // Sin zona elegida (maqueta 83) no hay resumen ni desglose: solo el botón apagado «Elige una zona».
    val conResumen = compra.resumen.isNotBlank()
    if (!conResumen) {
        Spacer(Modifier.height(0.dp))
    } else if (letraGrande()) {
        // Letra grande: «1 boleto · General» arriba completo y «Ver desglose» debajo; en un renglón se partían las dos cosas.
        Column(aToqueDeDesglose.padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(compra.resumen, color = c.tx, style = V4Letra.Label, modifier = Modifier.fillMaxWidth())
            Row(verticalAlignment = Alignment.CenterVertically) { accionDeDesglose() }
        }
    } else {
        Row(aToqueDeDesglose, verticalAlignment = Alignment.CenterVertically) {
            Text(compra.resumen, color = c.tx, style = V4Letra.Label, modifier = Modifier.weight(1f), maxLines = 3, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.width(10.dp))
            accionDeDesglose()
        }
    }
    AnimatedVisibility(verDesglose && conResumen) {
        Column(
            Modifier.padding(bottom = 8.dp).heightIn(max = if (letraGrande()) 280.dp else 160.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            compra.lineas.forEachIndexed { i, (rotulo, valor) ->
                val ultima = i == compra.lineas.lastIndex && compra.lineas.size > 1
                if (letraGrande()) {
                    // En el mismo renglón si caben los dos; si no, el importe baja al siguiente.
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(rotulo, color = if (ultima) c.tx else c.tx2, style = if (ultima) V4Letra.LabelStrong else V4Letra.Label, modifier = Modifier.padding(end = 16.dp))
                        Text(valor, color = c.tx, style = if (ultima) V4Letra.LabelStrong else V4Letra.Label)
                    }
                } else {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(rotulo, color = if (ultima) c.tx else c.tx2, style = if (ultima) V4Letra.LabelStrong else V4Letra.Label, modifier = Modifier.weight(1f))
                        Text(valor, color = c.tx, style = if (ultima) V4Letra.LabelStrong else V4Letra.Label)
                    }
                }
            }
        }
    }
    compra.error?.let { Text(it, color = c.bad, style = V4Letra.Label, modifier = Modifier.padding(bottom = 8.dp)) }
    V4Boton(compra.texto, compra.onComprar, habilitado = compra.habilitado, cargando = compra.cargando)
}

/* ── Tableta y teléfono acostado (maquetas 91) ── */

/**
 * La ficha en las formas anchas. Tableta vertical: una columna centrada de 704 dp con el cartel en banner y el plano grande. Tableta
 * horizontal: el plano a la izquierda (62 %) y a la derecha el cartel, el nombre, cuándo y dónde y los niveles, con la barra de compra
 * abajo. Teléfono acostado: el cartel a la izquierda y todo lo demás a la derecha (el plano se abre con «Elegir lugares»). Con el evento
 * agotado, sin mapa o con la venta por abrir, el cartel ocupa el lugar del plano y los avisos de siempre van a la derecha.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4FichaAncha(
    forma: V4Forma,
    event: CatalogEvent,
    niveles: List<NivelZonas>,
    ahora: Long,
    guardado: Boolean,
    agotado: Boolean,
    onElegirLugares: () -> Unit,
    compra: V4Compra?,
    desde: Double?,
    onVolver: () -> Unit,
    onGuardar: () -> Unit,
    onCompartir: () -> Unit,
    onCalendario: () -> Unit,
    onComoLlegar: () -> Unit,
    onFecha: (String) -> Unit,
    onArtista: (String) -> Unit,
    hayPuntosVenta: Boolean,
    onPuntosVenta: () -> Unit,
    onWhatsapp: () -> Unit,
    onReventa: () -> Unit,
    onEspera: () -> Unit,
    hay3D: Boolean,
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    vista3D: (@Composable (alto: Dp) -> Unit)?,
    avisoVentaProxima: (@Composable () -> Unit)?,
    seguirRecinto: (@Composable () -> Unit)?,
    contenidoSinMapa: (@Composable ColumnScope.() -> Unit)?,
    esperaUnida: Boolean,
) {
    val matiz = rememberMatizDelEvento(event.arte, event.image)
    V4Tema(matiz = matiz, barrasClaras = false, conLavado = false, columna = false) {
        val c = LocalV4.current
        val tinte = LocalV4Tinte.current
        val densidad = LocalDensity.current
        val franja = remember(niveles) { V4EventoLogica.nivelesDePrecio(niveles) }
        val hayVentaEspecial = agotado || contenidoSinMapa != null
        val hayBarra = if (contenidoSinMapa != null) compra != null else (!agotado || compra != null)
        val partes = remember(event.title) { V4BoletoLogica.partirTitulo(event.title) }
        val categoria = event.category?.takeIf { it.isNotBlank() }?.let { V4Mod.categoria(it) }
        val edad = event.ageSummary?.takeIf { it.isNotBlank() && it.length <= 26 }
        val hayEtiquetas = categoria != null || edad != null

        val etiquetas: @Composable () -> Unit = {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (categoria != null) V4Pastilla(categoria.nombre, fondo = tinte.evSoft, letra = tinte.evInk, modulo = categoria.id)
                if (edad != null) V4Pastilla(edad, fondo = c.card, filo = c.line2)
            }
        }
        val acciones: @Composable () -> Unit = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                V4BotonIcono(
                    if (guardado) V4Gl.HeartFill else V4Gl.Heart,
                    if (guardado) "Quitar de guardados" else "Guardar el evento",
                    onGuardar,
                    tinte = if (guardado) Color.hsl(352f, 0.86f, 0.66f) else null,
                )
                V4BotonIcono(V4Gl.Export, "Compartir", onCompartir)
            }
        }
        val nombre: @Composable () -> Unit = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    partes.first,
                    color = c.tx,
                    style = V4Letra.Title,
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                partes.second?.let { Text(it, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            }
        }
        val fechas: @Composable () -> Unit = { if (event.fechas.size > 1) V4EligeFecha(event.fechas, event.id, onFecha) }
        val venta: @Composable () -> Unit = {
            when {
                agotado && avisoVentaProxima != null -> avisoVentaProxima()
                agotado -> if (esperaUnida) V4EsperaUnida() else V4Agotado(onEspera)
                contenidoSinMapa != null -> V4EligeTuZona(contenidoSinMapa)
                else -> Unit
            }
        }
        val extras: @Composable () -> Unit = {
            if (event.allowResale) V4TarjetaDeReventa(onReventa)
            V4MasDelEvento(event, hayPuntosVenta, onPuntosVenta, onArtista, onWhatsapp)
            event.arte?.takeIf { it.tieneCredito }?.let { arte ->
                V4CreditoDeFoto(arte, "Imagen", Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), Modifier.padding(vertical = 14.dp))
            }
        }
        val cartel: @Composable (Modifier) -> Unit = { m ->
            val marco = RoundedCornerShape(V4Dim.R2xl)
            Box(m.v4Sombra(2, marco).clip(marco).background(V4Negro)) {
                V4ImagenEvento(
                    url = event.image,
                    titulo = event.title,
                    modifier = Modifier.fillMaxSize(),
                    arte = event.arte,
                    uso = UsoArte.CARTEL,
                    anchoPx = 1000,
                    tituloDeRespaldo = false,
                )
                Box(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(96.dp)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.5f)))),
                )
                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, Modifier.align(Alignment.TopStart).padding(12.dp), sobreArte = true)
            }
        }
        val plano: @Composable (Modifier, Boolean, Dp?) -> Unit = { m, conFranja, altoDelPlano ->
            V4PlanoGrande(
                modifier = m,
                altoDelPlano = altoDelPlano,
                hay3D = hay3D,
                en3D = en3D,
                onEn3D = onEn3D,
                vista3D = vista3D,
                franja = if (conFranja) franja else emptyList(),
                onElegirLugares = onElegirLugares,
            )
        }

        if (forma == V4Forma.TABLET_V) {
            var altoBarraPx by remember { mutableIntStateOf(0) }
            val desliz = rememberScrollState()
            val altoPortadaPx = with(densidad) { 230.dp.toPx() }
            val pasoLaPortada by remember(desliz, altoPortadaPx) { derivedStateOf { desliz.value > altoPortadaPx } }
            val banner = RoundedCornerShape(V4Dim.R2xl)
            Box(Modifier.fillMaxSize()) {
                Column(
                    // El margen de la hora va fuera de lo que se desliza: adentro, el título subía y se encimaba con el reloj.
                    Modifier.fillMaxSize().statusBarsPadding().v4Desplazable(desliz),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .widthIn(max = V4Forma.ANCHO_TABLET_V + V4Dim.Pad * 2)
                            .padding(horizontal = V4Dim.Pad, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
                    ) {
                        Box(Modifier.fillMaxWidth().height(260.dp).v4Sombra(2, banner).clip(banner).background(V4Negro)) {
                            V4ImagenEvento(
                                url = event.image,
                                titulo = event.title,
                                modifier = Modifier.fillMaxSize(),
                                arte = event.arte,
                                uso = UsoArte.BANNER,
                                anchoPx = 1600,
                                tituloDeRespaldo = false,
                            )
                            V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, Modifier.align(Alignment.TopStart).padding(12.dp), sobreArte = true)
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.weight(1f)) { if (hayEtiquetas) etiquetas() }
                            acciones()
                        }
                        nombre()
                        fechas()
                        V4CuandoYDonde(event, ahora, onCalendario, onComoLlegar, seguirRecinto, enFila = true)
                        if (hayVentaEspecial) venta() else plano(Modifier.fillMaxWidth(), true, if (letraGrande()) 480.dp else 400.dp)
                        extras()
                        Spacer(Modifier.height(with(densidad) { altoBarraPx.toDp() } + 16.dp))
                    }
                }
                // Pasada la portada, la misma barra del teléfono: volver, el nombre, guardar y compartir siguen a la mano.
                androidx.compose.animation.AnimatedVisibility(
                    visible = pasoLaPortada,
                    modifier = Modifier.align(Alignment.TopCenter),
                    enter = androidx.compose.animation.fadeIn(tween(180)),
                    exit = androidx.compose.animation.fadeOut(tween(180)),
                ) {
                    V4EncabezadoDeLaFicha(
                        titulo = event.title,
                        guardado = guardado,
                        progreso = { 1f },
                        velo = { 0f },
                        sobreArte = false,
                        onVolver = onVolver,
                        onGuardar = onGuardar,
                        onCompartir = onCompartir,
                        modifier = Modifier,
                    )
                }
                if (hayBarra) {
                    Box(
                        Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .height(with(densidad) { altoBarraPx.toDp() } + 28.dp)
                            .background(Brush.verticalGradient(listOf(Color.Transparent, c.bg.copy(alpha = 0.94f), c.bg))),
                    )
                    V4BarraDeLaFicha(
                        desde = desde,
                        compra = compra,
                        onElegirLugares = onElegirLugares,
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .widthIn(max = V4Forma.ANCHO_TABLET_V + 24.dp)
                            .onSizeChanged { altoBarraPx = it.height },
                    )
                }
            }
        } else {
            val tabletaH = forma == V4Forma.TABLET_H
            val cartelALaIzquierda = !tabletaH || hayVentaEspecial
            // Sin mapa el cartel no necesita el 62 %: la columna de la derecha lleva las zonas, la cantidad y el botón, y se le da más sitio.
            val pesoCartel = if (tabletaH) (if (contenidoSinMapa != null) 0.46f else 0.62f) else 0.36f
            Row(
                Modifier.fillMaxSize().statusBarsPadding().padding(start = 24.dp, end = 24.dp, top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                Box(Modifier.weight(pesoCartel).fillMaxHeight().navigationBarsPadding().padding(bottom = 12.dp)) {
                    if (cartelALaIzquierda) cartel(Modifier.fillMaxSize()) else plano(Modifier.fillMaxSize(), false, null)
                }
                Column(Modifier.weight(1f - pesoCartel).fillMaxHeight()) {
                    Column(
                        Modifier.weight(1f).fillMaxWidth().v4Desplazable().padding(horizontal = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        if (cartelALaIzquierda) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.weight(1f)) { if (hayEtiquetas) etiquetas() }
                                acciones()
                            }
                            nombre()
                        } else {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
                                Spacer(Modifier.weight(1f))
                                acciones()
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                V4ImagenEvento(
                                    url = event.image,
                                    titulo = event.title,
                                    modifier = Modifier.width(104.dp).height(136.dp).clip(RoundedCornerShape(V4Dim.RLg)),
                                    arte = event.arte,
                                    uso = UsoArte.CARTEL,
                                    anchoPx = 400,
                                    tituloDeRespaldo = false,
                                )
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    if (hayEtiquetas) etiquetas()
                                    nombre()
                                }
                            }
                        }
                        fechas()
                        // Acostada la columna mide unos 470 dp: fecha y recinto lado a lado se cortaban («domingo 10 de en…»); van en dos filas.
                        V4CuandoYDonde(event, ahora, onCalendario, onComoLlegar, seguirRecinto, enFila = false)
                        when {
                            hayVentaEspecial -> venta()
                            tabletaH -> V4ListaDeNiveles(franja, onElegirLugares)
                            franja.isNotEmpty() -> V4FranjaDePrecios(franja, onElegirLugares)
                        }
                        extras()
                        Spacer(Modifier.height(8.dp))
                    }
                    if (hayBarra) V4BarraDeLaFicha(desde = desde, compra = compra, onElegirLugares = onElegirLugares)
                    else Spacer(Modifier.navigationBarsPadding().height(12.dp))
                }
            }
        }
    }
}

/**
 * «Elige tu lugar» en grande: el título, el selector Plano/3D y «Mapa completo» arriba, el recinto llenando la tarjeta y, si se pide,
 * la franja de precios abajo. El plano es una vista previa (un toque abre el mapa completo); el 3D se explora ahí mismo.
 */
@Composable
private fun V4PlanoGrande(
    modifier: Modifier,
    hay3D: Boolean,
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    vista3D: (@Composable (alto: Dp) -> Unit)?,
    franja: List<V4NivelDePrecio>,
    onElegirLugares: () -> Unit,
    /** Con alto fijo (tableta vertical, dentro de la página que se desplaza) el recinto mide eso; sin él, llena lo que deja la tarjeta. */
    altoDelPlano: Dp? = null,
) {
    val c = LocalV4.current
    V4Tarjeta(modifier = modifier, radio = V4Dim.RXl) {
        Row(
            Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 12.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "Elige tu lugar",
                color = c.tx,
                style = V4Letra.Section,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            if (hay3D && vista3D != null) {
                V4Segmentado(
                    opciones = listOf("Plano", "3D"),
                    indice = if (en3D) 1 else 0,
                    onElegir = { onEn3D(it == 1) },
                    modifier = Modifier.width(180.dp),
                )
            }
            Row(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(RoundedCornerShape(50))
                    .clickable(role = Role.Button, onClick = onElegirLugares)
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4Icono(V4Gl.ArrowsOut, c.goldText, tam = 16.dp)
                Spacer(Modifier.width(6.dp))
                Text("Mapa completo", color = c.goldText, style = V4Letra.LabelStrong, maxLines = 1)
            }
        }
        BoxWithConstraints(if (altoDelPlano != null) Modifier.fillMaxWidth().height(altoDelPlano) else Modifier.weight(1f).fillMaxWidth()) {
            val alto = maxHeight
            if (vista3D != null) {
                vista3D(alto)
                if (!(hay3D && en3D)) {
                    Box(
                        Modifier
                            .matchParentSize()
                            .clickable(role = Role.Button, onClickLabel = "Ver el mapa y elegir tu lugar", onClick = onElegirLugares),
                    )
                }
            } else {
                V4VistaPrevia(onClick = onElegirLugares)
            }
        }
        if (franja.isNotEmpty()) V4FranjaDePrecios(franja, onClick = onElegirLugares)
    }
}

/** Los niveles en su propia tarjeta (tableta horizontal). */
@Composable
private fun V4ListaDeNiveles(franja: List<V4NivelDePrecio>, onClick: () -> Unit) {
    if (franja.isEmpty()) return
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl) { V4RenglonesDeNivel(franja, onClick) }
}

/** Un renglón por nivel: su color en el plano, el nombre y cuántos quedan, y el precio final a la derecha. Tocarlo abre el mapa. */
@Composable
private fun V4RenglonesDeNivel(franja: List<V4NivelDePrecio>, onClick: () -> Unit) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    Column(Modifier.fillMaxWidth()) {
        franja.forEachIndexed { i, n ->
            if (i > 0) V4Linea(Modifier.padding(horizontal = 18.dp))
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button, onClickLabel = "Elegir lugares", onClick = onClick)
                    .heightIn(min = 72.dp)
                    .padding(horizontal = 18.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Box(Modifier.size(14.dp, 44.dp).clip(RoundedCornerShape(7.dp)).background(if (n.agotado) c.seatOff else colorDeRampa(tinte, n.posicionEnRampa)))
                Column(Modifier.weight(1f)) {
                    Text(n.nombre, color = if (n.agotado) c.tx3 else c.tx, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val libres = V4EventoLogica.textoDeDisponibles(n)
                    val pocos = V4EventoLogica.quedanPocos(n)
                    if (libres.isNotEmpty()) Text(libres, color = if (pocos) c.goldText else c.tx3, style = if (pocos) V4Letra.LabelStrong else V4Letra.Label, maxLines = 1)
                }
                Text(precio(n.desde), color = if (n.agotado) c.tx3 else c.tx, style = V4Letra.FigS, maxLines = 1, softWrap = false)
                V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
            }
        }
    }
}
