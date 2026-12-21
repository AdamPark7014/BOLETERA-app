package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.conPunto
import mx.boletera.mobile.data.detalleDeError
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.IconosDeEstadoClaros
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum

/**
 * Inicio del comprador, v2 (SISTEMA-V2 §5.1): UN héroe a sangre con el cartel, el sobretítulo de la fecha en oro, el nombre
 * del evento, «desde $…» en blanco y UN botón dorado «Ver boletos»; debajo los chips y los carriles de carteles 3:4.
 * Ya no hay saludo, eslogan, avatar ni buscador duplicado (la lupa de cristal abre Buscar, y Perfil vive en la barra).
 * Con el teléfono horizontal: el héroe a la izquierda y los carriles a la derecha.
 *
 * `nombre`, `correo`, `onDictado` y `onPerfil` se conservan en la firma por compatibilidad con quien llama; ya no se pintan.
 */
@Suppress("UNUSED_PARAMETER")
@Composable
fun InicioScreen(
    nombre: String?,
    correo: String?,
    eventos: List<EventoCard>,
    cargando: Boolean,
    error: String?,
    ciudad: String?,
    ahora: Long,
    onCiudad: (String?) -> Unit,
    onBuscar: () -> Unit,
    onDictado: (String) -> Unit,
    onAbrirEvento: (EventoCard) -> Unit,
    onPerfil: () -> Unit,
    onReintentar: () -> Unit,
    /** Boletos vigentes de eventos que son hoy: «Tu boleto de hoy» abre su QR en un toque. */
    boletosHoy: List<BoletoDeEvento> = emptyList(),
    onAbrirBoleto: (BoletoDeEvento) -> Unit = {},
    /** Para decir «tus boletos siguen funcionando» cuando no hay señal. */
    tieneBoletos: Boolean = false,
    onVerBoletos: () -> Unit = {},
    /** Eventos que la persona guardó con el corazón de la ficha. */
    guardados: Set<String> = emptySet(),
    /** «Ver todo» de «Tus guardados»: abre la lista completa. */
    onVerGuardados: (() -> Unit)? = null,
    /** El corazón de cada tarjeta: guarda o quita el evento de la cuenta. */
    onGuardar: (EventoCard) -> Unit = {},
    /** El error fue falta de señal (y no un error del servidor): el título lo dice. */
    sinSenal: Boolean = false,
) {
    // null = Todos; «semana»; o una categoría (MUSIC…). Un solo chip activo a la vez.
    var seleccion by rememberSaveable { mutableStateOf<String?>(null) }
    var verCiudades by remember { mutableStateOf(false) }

    val enCiudad = remember(eventos, ciudad) { filtrar(eventos, FiltroInicio(ciudad = ciudad), ahora) }
    val categorias = remember(enCiudad) { Categorias.presentes(enCiudad) }
    // Si la ciudad cambia y el chip elegido ya no existe ahí, se suelta.
    val seleccionActiva = seleccion?.takeIf { s -> s == SEMANA || categorias.any { it.equals(s, ignoreCase = true) } }
    val filtro = FiltroInicio(
        ciudad = ciudad,
        estaSemana = seleccionActiva == SEMANA,
        categoria = seleccionActiva?.takeIf { it != SEMANA },
    )
    val destacados = remember(enCiudad) { elegirDestacados(enCiudad) }
    val ids = remember(destacados) { destacados.map { it.id }.toSet() }
    val carriles = remember(enCiudad, ahora, ids) { armarCarriles(enCiudad, ahora, ids) }
    val filtrados = remember(eventos, filtro, ahora) { filtrar(eventos, filtro, ahora) }
    val delGuardado = remember(enCiudad, guardados) { enCiudad.filter { it.id in guardados } }

    // Lo que va debajo del héroe: chips, carriles y estados. Igual en vertical y en horizontal.
    val cuerpo: LazyListScope.(Int) -> Unit = { columnas ->
        when {
            cargando && eventos.isEmpty() -> {
                item { EsqueletoCarril() }
                item { EsqueletoCarril() }
            }
            error != null && eventos.isEmpty() -> item {
                MensajeEstado(
                    titulo = if (sinSenal) "Sin señal" else "No pudimos cargar la cartelera",
                    // Una frase completa con su punto; nunca el cuerpo crudo del servidor pegado a la siguiente frase.
                    detalle = detalleDeError(error) + if (tieneBoletos) " Tus boletos guardados siguen funcionando." else "",
                    modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
                    boton = "Reintentar",
                    onBoton = onReintentar,
                    botonExtra = if (tieneBoletos) "Mis boletos" else null,
                    onBotonExtra = onVerBoletos,
                )
            }
            eventos.isEmpty() -> item {
                MensajeEstado(
                    titulo = "Todavía no hay eventos",
                    detalle = "Cuando se publique la cartelera la verás aquí. Vuelve en un momento.",
                    modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
                    boton = "Actualizar",
                    onBoton = onReintentar,
                )
            }
            else -> {
                item {
                    Filtros(
                        seleccion = seleccionActiva,
                        categorias = categorias,
                        onElegir = { clave -> seleccion = if (seleccionActiva.equals(clave, true)) null else clave },
                    )
                }
                if (seleccionActiva != null) {
                    item { EncabezadoSeccion(tituloCarrusel(filtro), onVerTodo = onBuscar) }
                    if (filtrados.isEmpty()) {
                        item {
                            MensajeEstado(
                                titulo = "Nada por aquí",
                                detalle = buildString {
                                    append("No hay eventos")
                                    if (seleccionActiva == SEMANA) append(" esta semana")
                                    else append(" de ${Categorias.etiqueta(seleccionActiva).lowercase()}")
                                    if (ciudad != null) append(" en $ciudad")
                                    append(". Prueba con otro filtro.")
                                },
                                modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
                                boton = "Quitar filtros",
                                onBoton = { seleccion = null },
                            )
                        }
                    } else {
                        // Una columna en teléfono; dos o tres en tableta: las filas no se estiran a 700 dp.
                        filasEnColumnas(filtrados, columnas, clave = { it.id }) { e -> FilaEvento(e) { onAbrirEvento(e) } }
                    }
                } else {
                    if (delGuardado.isNotEmpty()) {
                        item { EncabezadoSeccion("Tus guardados", onVerTodo = onVerGuardados) }
                        item { CarruselEventos(delGuardado, onAbrirEvento, guardados = guardados, onGuardar = onGuardar) }
                    }
                    carriles.forEach { carril ->
                        item(key = "c-" + carril.clave) { EncabezadoSeccion(carril.titulo, onVerTodo = onBuscar) }
                        item(key = "r-" + carril.clave) { CarruselEventos(carril.eventos, onAbrirEvento, guardados = guardados, onGuardar = onGuardar) }
                    }
                }
            }
        }
    }

    val escala = escalaDeLetra()
    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        // El ancho decide el diseño, no solo la orientación: la tableta vertical también reparte en columnas.
        val anchoUtil = minOf(maxWidth, Adaptable.AnchoContenido)
        val dosPaneles = Adaptable.dosPaneles(maxWidth.value, maxHeight.value)
        val arriba = with(LocalDensity.current) { WindowInsets.statusBars.getTop(this).toDp() }
        ContenidoCentrado {
            if (dosPaneles) {
                Row(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(0.46f).fillMaxHeight()) {
                        if (cargando && eventos.isEmpty()) {
                            CajaEsqueleto(Modifier.fillMaxSize(), radio = 0.dp)
                        } else if (destacados.isNotEmpty()) {
                            Heroe(
                                destacados, ahora, ciudad, onCiudad = { verCiudades = true }, onBuscar = onBuscar,
                                onAbrir = onAbrirEvento, modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            ControlesDeCristal(ciudad, onCiudad = { verCiudades = true }, onBuscar = onBuscar)
                        }
                    }
                    IconosDeEstadoClaros(true)
                    val columnas = Adaptable.columnasLista((anchoUtil * 0.54f).value)
                    LazyColumn(
                        Modifier.weight(0.54f).fillMaxHeight(),
                        contentPadding = PaddingValues(top = arriba, bottom = Esp.L),
                    ) {
                        if (boletosHoy.isNotEmpty()) item { TarjetaBoletoHoy(boletosHoy, onAbrirBoleto) }
                        cuerpo(columnas)
                    }
                }
            } else {
                val columnas = Adaptable.columnasLista(anchoUtil.value)
                // El héroe nunca pasa del 55 % del alto: con letra 2.0 llenaba la pantalla y dejaba el precio y el botón
                // bajo el pliegue. Su letra tiene el mismo tope de 1.3 que la barra; el detalle completo está en la ficha.
                val altoHeroe = minOf(
                    380.dp + arriba + 120.dp * (minOf(escala, 1.3f) - 1f),
                    maxHeight * 0.58f,
                ).coerceAtLeast(300.dp + arriba)
                val lista = rememberLazyListState()
                // El héroe es una foto oscura bajo la barra de estado: sus íconos van claros hasta que el héroe sube y sale.
                val heroeBajoLaBarra by remember { derivedStateOf { lista.firstVisibleItemIndex == 0 && lista.firstVisibleItemScrollOffset < 700 } }
                IconosDeEstadoClaros(heroeBajoLaBarra)
                LazyColumn(Modifier.fillMaxSize(), state = lista, contentPadding = PaddingValues(bottom = Esp.L)) {
                    if (cargando && eventos.isEmpty()) {
                        item { CajaEsqueleto(Modifier.fillMaxWidth().height(altoHeroe), radio = 0.dp) }
                    } else if (destacados.isNotEmpty()) {
                        item {
                            Heroe(
                                destacados, ahora, ciudad, onCiudad = { verCiudades = true }, onBuscar = onBuscar,
                                onAbrir = onAbrirEvento, modifier = Modifier.fillMaxWidth().height(altoHeroe),
                            )
                        }
                    } else {
                        item { Box(Modifier.fillMaxWidth().height(Esp.XXL + arriba)) { ControlesDeCristal(ciudad, { verCiudades = true }, onBuscar) } }
                    }
                    if (boletosHoy.isNotEmpty()) item { TarjetaBoletoHoy(boletosHoy, onAbrirBoleto) }
                    cuerpo(columnas)
                }
            }
        }
    }

    if (verCiudades) {
        // La hoja de ciudades es la de la base común: el título y las opciones alineados a un mismo margen.
        val cuentas = eventos.groupingBy { it.ciudad?.trim().orEmpty() }.eachCount()
        EleccionBT(
            titulo = "¿En qué ciudad?",
            opciones = listOf(OpcionHoja("Todas las ciudades", "${cuentas.values.sum()} eventos", elegida = ciudad == null, clave = "")) +
                ciudadesPresentes(eventos).map { c ->
                    val n = cuentas[c] ?: 0
                    OpcionHoja(c, if (n == 1) "1 evento" else "$n eventos", elegida = mismaCiudad(c, ciudad), clave = c)
                },
            onElegir = { op -> onCiudad(op.clave.ifBlank { null }); verCiudades = false },
            onCerrar = { verCiudades = false },
        )
    }
}

private const val SEMANA = "semana"

/* ── Héroe a sangre ── */

/**
 * La ciudad (píldora de cristal) y la lupa (círculo de cristal) que flotan sobre el cartel. Son lo único que queda arriba:
 * 48 dp de zona táctil, letra acotada a 1.3.
 */
@Composable
private fun ControlesDeCristal(ciudad: String?, onCiudad: () -> Unit, onBuscar: () -> Unit, modifier: Modifier = Modifier) = ConLetraAcotada {
    val cristal = Color.Black.copy(alpha = 0.42f)
    val filo = Color.White.copy(alpha = 0.14f)
    Row(
        modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = Adaptable.Margen, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            Modifier
                .heightIn(min = Alto.Toque)
                .clip(RoundedCornerShape(BtRadio.Pill))
                .background(cristal)
                .border(1.dp, filo, RoundedCornerShape(BtRadio.Pill))
                .clickable(role = Role.Button, onClickLabel = "Elegir ciudad", onClick = onCiudad)
                .padding(horizontal = Esp.M, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ph.MapPin, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(Esp.Mini + 2.dp))
            Text(
                ciudad ?: "Todas las ciudades",
                color = Color.White,
                style = Tipo.Secundario.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = 200.dp),
            )
            Spacer(Modifier.width(Esp.Mini))
            Icon(Ph.CaretDown, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
        }
        Box(
            Modifier
                .size(Alto.Toque)
                .clip(CircleShape)
                .background(cristal)
                .border(1.dp, filo, CircleShape)
                .clickable(role = Role.Button, onClickLabel = "Buscar eventos", onClick = onBuscar),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Ph.MagnifyingGlass, contentDescription = "Buscar eventos", tint = Color.White, modifier = Modifier.size(22.dp))
        }
    }
}

/**
 * El héroe: de 3 a 5 destacados que se pasan con el dedo (segmentos de 20×3 abajo a la izquierda). Cada página es el cartel a
 * sangre con un velo que baja a negro profundo: en Noche se funde con el fondo; en Marfil termina en esquinas de 28.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Heroe(
    destacados: List<EventoCard>,
    ahora: Long,
    ciudad: String?,
    onCiudad: () -> Unit,
    onBuscar: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    modifier: Modifier,
) {
    val bt = LocalBt.current
    val estado = rememberPagerState(pageCount = { destacados.size })
    val forma = if (bt.oscuro) RoundedCornerShape(0.dp) else RoundedCornerShape(bottomStart = BtRadio.Xl, bottomEnd = BtRadio.Xl)
    Box(modifier.clip(forma)) {
        HorizontalPager(state = estado, modifier = Modifier.fillMaxSize()) { i ->
            PaginaHero(destacados[i], ahora, difuminarAlFondo = bt.oscuro) { onAbrir(destacados[i]) }
        }
        ControlesDeCristal(ciudad, onCiudad, onBuscar, Modifier.align(Alignment.TopCenter))
        if (destacados.size > 1) {
            Row(
                Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = Adaptable.Margen, bottom = Esp.S + Esp.Mini)
                    .semantics { contentDescription = "Destacado ${estado.currentPage + 1} de ${destacados.size}" },
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(destacados.size) { i ->
                    Box(
                        Modifier
                            .width(20.dp)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = if (i == estado.currentPage) 1f else 0.30f)),
                    )
                }
            }
        }
    }
}

@Composable
private fun PaginaHero(evento: EventoCard, ahora: Long, difuminarAlFondo: Boolean, onClick: () -> Unit) {
    // El héroe va sobre un cartel: su letra es la de Noche en los dos temas.
    val n = BtTemas.Noche
    val tinta = remember(evento.id, evento.categoria) { tintaDeEvento(evento.categoria, evento.id) }
    val urgencia = etiquetaUrgencia(evento, ahora)
    val resumen = "${evento.titulo}. ${lineaDestacado(evento)}"
    val fondo = n.canvas
    Box(
        Modifier
            .fillMaxSize()
            .clickable(role = Role.Button, onClickLabel = "Ver el evento", onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = resumen },
    ) {
        CartelEvento(evento.imagen, tinta, Modifier.fillMaxSize(), anchoPx = 1000, titulo = evento.titulo)
        // Velo de SISTEMA-V2: oscuro arriba (para la ciudad y la lupa) y casi negro desde la mitad (para el título y el precio).
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    colorStops = arrayOf(
                        0f to fondo.copy(alpha = 0.62f),
                        0.20f to fondo.copy(alpha = 0f),
                        0.36f to fondo.copy(alpha = 0.18f),
                        0.46f to fondo.copy(alpha = 0.58f),
                        0.58f to fondo.copy(alpha = 0.88f),
                        0.72f to fondo.copy(alpha = 0.96f),
                        1f to fondo.copy(alpha = if (difuminarAlFondo) 1f else 0.94f),
                    ),
                ),
            ),
        )
        ConLetraAcotada {
            val grande = letraGrande()
            Column(
                Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start = Adaptable.Margen, end = Adaptable.Margen, bottom = Esp.XL),
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                val cuando = buildAnnotatedString {
                    // «MAÑANA · DOM 20 DIC · 8:00 p. m.»: la urgencia en ámbar, la fecha en oro y la hora tal cual (no en mayúsculas).
                    val hora = horaDe(evento.inicio)
                    val palabra = urgencia?.substringBefore(' ')?.takeIf { it == "Hoy" || it == "Mañana" }
                    val aviso = if (palabra != null) palabra else urgencia
                    if (aviso != null) {
                        withStyle(SpanStyle(color = n.warn)) { append(aviso.uppercase()) }
                        append(" · ")
                    }
                    append(diaLargo(evento.inicio).uppercase())
                    if (hora.isNotEmpty()) append(" · $hora")
                }
                Text(cuando, color = n.gold, style = BtLetra.Overline.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(
                    evento.titulo.uppercase(),
                    color = n.text1,
                    style = BtLetra.Hero.estilo,
                    maxLines = if (grande) 4 else 3,
                    overflow = TextOverflow.Ellipsis,
                )
                lugarDeTarjeta(evento)?.let {
                    Text(it, color = n.text2, style = BtLetra.Callout.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                val precioBloque: @Composable (Modifier) -> Unit = { m ->
                    Column(m) {
                        if (evento.agotado) {
                            Text("Agotado", color = n.warn, style = BtLetra.BodyStrong.estilo)
                        } else evento.precioDesde?.let {
                            Text("desde", color = n.text2, style = BtLetra.Caption.estilo)
                            Text(precio(it), color = n.text1, style = BtLetra.Subhead.estilo.copy(fontFamily = BtLetra.Figure.estilo.fontFamily, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, fontFeatureSettings = "tnum"), maxLines = 2)
                        }
                    }
                }
                val textoBoton = if (evento.agotado) "Ver evento" else "Ver boletos"
                // El héroe es siempre una foto oscura: su botón es el dorado de Noche también en Marfil (el de tinta se perdería en la foto).
                if (grande) {
                    precioBloque(Modifier.fillMaxWidth())
                    CompositionLocalProvider(LocalBt provides BtTemas.Noche) { BotonBT(textoBoton, onClick, Modifier.padding(top = Esp.Mini)) }
                } else {
                    Row(Modifier.fillMaxWidth().padding(top = Esp.Mini), verticalAlignment = Alignment.Bottom) {
                        precioBloque(Modifier.weight(1f))
                        CompositionLocalProvider(LocalBt provides BtTemas.Noche) {
                            BotonBT(textoBoton, onClick, anchoCompleto = false, modifier = Modifier.widthIn(min = 148.dp))
                        }
                    }
                }
            }
        }
    }
}

/** El atajo del día del evento: título, hora y lugar, y «Mostrar QR» que abre el código en un toque. */
@Composable
private fun TarjetaBoletoHoy(boletos: List<BoletoDeEvento>, onAbrir: (BoletoDeEvento) -> Unit) {
    val primero = boletos.first()
    val ev = primero.cartera.event
    val cuantos = boletos.size
    val grande = letraGrande()
    val detalle = listOfNotNull(
        horaDe(ev.startsAt).takeIf { it.isNotEmpty() },
        recintoCorto(ev.venue),
        if (cuantos > 1) "$cuantos boletos" else primero.boleto.ubicacion,
    ).joinToString(" · ")
    val texto: @Composable (Modifier) -> Unit = { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("TU BOLETO DE HOY", color = Marca.DoradoSuave, style = BtLetra.Overline.estilo)
            Text(ev.title, color = Marca.Tinta, style = BtLetra.BodyStrong.estilo, maxLines = if (grande) 3 else 1, overflow = TextOverflow.Ellipsis)
            Text(detalle, color = Marca.TintaSuave, style = Tipo.Secundario.tnum(), maxLines = if (grande) 4 else 2, overflow = TextOverflow.Ellipsis)
        }
    }
    val boton: @Composable (Modifier) -> Unit = { m ->
        Row(
            m
                .heightIn(min = Alto.Toque)
                .clip(RoundedCornerShape(BtRadio.Pill))
                .background(LocalBt.current.surface4)
                .padding(horizontal = Esp.M),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            // Tonal, no dorado: el único botón dorado de Inicio es «Ver boletos» del héroe.
            Icon(Ph.QrCode, contentDescription = null, tint = Marca.Tinta, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(Esp.S))
            Text("Mostrar QR", color = Marca.Tinta, style = Tipo.Secundario.seminegrita(), maxLines = 1)
        }
    }
    Box(
        Modifier
            .padding(horizontal = Adaptable.Margen, vertical = Esp.S)
            .fillMaxWidth()
            .clip(RoundedCornerShape(BtRadio.Md))
            .background(LocalBt.current.goldWash)
            .border(1.dp, Marca.Dorado, RoundedCornerShape(BtRadio.Md))
            .clickable(role = Role.Button, onClickLabel = "Mostrar el código QR", onClick = { onAbrir(primero) })
            .padding(start = Esp.M, top = Esp.S + Esp.Mini, bottom = Esp.S + Esp.Mini, end = Esp.S + Esp.Mini)
            .semantics(mergeDescendants = true) { contentDescription = "Tu boleto de hoy. ${ev.title}. $detalle" },
    ) {
        if (grande) {
            // Con letra grande el botón baja debajo del texto en vez de apretarlo a una columna angosta.
            Column(verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
                texto(Modifier.fillMaxWidth())
                boton(Modifier.fillMaxWidth())
            }
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                texto(Modifier.weight(1f))
                Spacer(Modifier.width(Esp.S + Esp.Mini))
                boton(Modifier)
            }
        }
    }
}

@Composable
private fun Filtros(seleccion: String?, categorias: List<String>, onElegir: (String) -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = Adaptable.Margen),
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
        modifier = Modifier.padding(top = Esp.S),
    ) {
        item { ChipBT("Todo", seleccion == null, { seleccion?.let(onElegir) }) }
        item { ChipBT("Esta semana", seleccion == SEMANA, { onElegir(SEMANA) }) }
        items(categorias, key = { it }) { clave ->
            ChipBT(Categorias.etiqueta(clave), seleccion.equals(clave, ignoreCase = true), { onElegir(clave) })
        }
    }
}

/** Título de sección (`headline`, condensada en minúsculas) y «Ver todo ›» en gris: el oro se queda para la acción. */
@Composable
private fun EncabezadoSeccion(titulo: String, onVerTodo: (() -> Unit)?) {
    Row(
        Modifier.fillMaxWidth().padding(start = Adaptable.Margen, end = Esp.S, top = Esp.L),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            titulo,
            color = Marca.Tinta,
            style = BtLetra.Headline.estilo,
            modifier = Modifier.weight(1f).semantics { heading() }.padding(vertical = Esp.S),
        )
        if (onVerTodo != null) {
            Row(
                Modifier
                    .heightIn(min = Alto.Toque)
                    .clip(RoundedCornerShape(BtRadio.Pill))
                    .clickable(role = Role.Button, onClickLabel = "Ver todo: $titulo", onClick = onVerTodo)
                    .padding(horizontal = Esp.S + Esp.Mini),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Ver todo", color = Marca.TintaSuave, style = Tipo.Secundario, maxLines = 1)
                Icon(Ph.CaretRight, contentDescription = null, tint = Marca.TintaSuave, modifier = Modifier.size(16.dp))
            }
        }
    }
}
