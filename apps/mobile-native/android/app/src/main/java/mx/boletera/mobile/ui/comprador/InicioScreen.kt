package mx.boletera.mobile.ui.comprador

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.OpcionHoja

private val FondoCampo = MedidasComprador.FondoTarjeta
private val BordeCampo = MedidasComprador.BordeTarjeta

/**
 * Inicio del comprador (maqueta «3 · Comprador: Inicio»): saludo con el nombre y la ciudad, búsqueda con
 * micrófono, «Tu boleto de hoy» cuando toca, el carrusel de destacados, filtros y carriles que no se
 * repiten. Con el teléfono horizontal: el carrusel a la izquierda y los carriles a la derecha.
 */
@OptIn(ExperimentalMaterial3Api::class)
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
) {
    val ctx = LocalContext.current
    // null = Todos; «semana»; o una categoría (MUSIC…). Un solo chip activo a la vez.
    var seleccion by rememberSaveable { mutableStateOf<String?>(null) }
    var verCiudades by remember { mutableStateOf(false) }

    val dictar = rememberDictado(
        onTexto = onDictado,
        noDisponible = {
            Toast.makeText(ctx, "Este teléfono no tiene dictado por voz. Escribe lo que buscas.", Toast.LENGTH_LONG).show()
        },
    )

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

    val cabecera: @Composable () -> Unit = { Cabecera(nombre, ciudad, onCiudad = { verCiudades = true }, onPerfil = onPerfil, iniciales = iniciales(nombre, correo)) }

    // Lo que va debajo del carrusel: filtros, carriles y estados. Igual en vertical y en horizontal.
    val cuerpo: LazyListScope.() -> Unit = {
        when {
            cargando && eventos.isEmpty() -> {
                item { EsqueletoCarril() }
                item { EsqueletoCarril() }
            }
            error != null && eventos.isEmpty() -> item {
                MensajeEstado(
                    titulo = "No pudimos cargar la cartelera",
                    detalle = error + if (tieneBoletos) " Tus boletos guardados siguen funcionando." else "",
                    modifier = Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 12.dp),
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
                    modifier = Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 12.dp),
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
                                modifier = Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 12.dp),
                                boton = "Quitar filtros",
                                onBoton = { seleccion = null },
                            )
                        }
                    } else {
                        items(filtrados, key = { "f-" + it.id }) { e ->
                            Box(Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 5.dp)) { FilaEvento(e) { onAbrirEvento(e) } }
                        }
                    }
                } else {
                    if (delGuardado.isNotEmpty()) {
                        item { EncabezadoSeccion("Tus guardados", onVerTodo = null) }
                        item { CarruselEventos(delGuardado, onAbrirEvento) }
                    }
                    carriles.forEach { carril ->
                        item(key = "c-" + carril.clave) { EncabezadoSeccion(carril.titulo, onVerTodo = onBuscar) }
                        item(key = "r-" + carril.clave) { CarruselEventos(carril.eventos, onAbrirEvento) }
                    }
                }
            }
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        val horizontal = maxWidth > maxHeight && maxWidth >= 560.dp
        if (horizontal) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.weight(0.46f).fillMaxHeight()) {
                    cabecera()
                    BarraBusqueda(onBuscar = onBuscar, onMicrofono = dictar)
                    if (cargando && eventos.isEmpty()) {
                        CajaEsqueleto(Modifier.padding(20.dp).weight(1f).fillMaxWidth(), radio = 20.dp)
                    } else if (destacados.isNotEmpty()) {
                        HeroPager(destacados, ahora, onAbrirEvento, compacto = true, modifier = Modifier.weight(1f).fillMaxWidth().padding(top = 4.dp, bottom = 12.dp))
                    }
                }
                LazyColumn(Modifier.weight(0.54f).fillMaxHeight(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    if (boletosHoy.isNotEmpty()) item { TarjetaBoletoHoy(boletosHoy, onAbrirBoleto) }
                    cuerpo()
                }
            }
        } else {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                item { cabecera() }
                item { BarraBusqueda(onBuscar = onBuscar, onMicrofono = dictar) }
                if (boletosHoy.isNotEmpty()) item { TarjetaBoletoHoy(boletosHoy, onAbrirBoleto) }
                if (cargando && eventos.isEmpty()) {
                    item { CajaEsqueleto(Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 10.dp).fillMaxWidth().height(318.dp), radio = 20.dp) }
                } else if (destacados.isNotEmpty()) {
                    item { HeroPager(destacados, ahora, onAbrirEvento, compacto = false, modifier = Modifier.fillMaxWidth().height(330.dp).padding(top = 6.dp)) }
                }
                cuerpo()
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

@Composable
private fun Cabecera(
    nombre: String?,
    ciudad: String?,
    onCiudad: () -> Unit,
    onPerfil: () -> Unit,
    iniciales: String,
) {
    Row(
        // El avatar mide 48 dp con el círculo de 44 dp al centro: el círculo cae justo en el margen del buscador.
        Modifier.fillMaxWidth().padding(start = MedidasComprador.MargenH, end = MedidasComprador.MargenH - 2.dp, top = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(Modifier.weight(1f)) {
            Text(saludo(nombre), color = Marca.TintaSuave, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(
                Modifier
                    .padding(top = 2.dp)
                    .heightIn(min = 48.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(role = Role.Button, onClickLabel = "Elegir ciudad", onClick = onCiudad),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.LocationOn, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(4.dp))
                Text(
                    ciudad ?: "Todas las ciudades",
                    color = Marca.Tinta,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Icon(Icons.Filled.KeyboardArrowDown, contentDescription = null, tint = Marca.DoradoSuave)
            }
        }
        Box(
            Modifier
                .size(48.dp)
                .clickable(role = Role.Button, onClickLabel = "Abrir mi perfil", onClick = onPerfil),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.size(44.dp).background(Marca.DoradoSuave, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(iniciales, color = Marca.Negro, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
        }
    }
}

@Composable
private fun BarraBusqueda(onBuscar: () -> Unit, onMicrofono: () -> Unit) {
    Row(
        Modifier
            .padding(horizontal = MedidasComprador.MargenH, vertical = 8.dp)
            .fillMaxWidth()
            .height(MedidasComprador.AltoCampo)
            .clip(RoundedCornerShape(MedidasComprador.RadioBoton))
            .background(FondoCampo)
            .border(1.dp, BordeCampo, RoundedCornerShape(MedidasComprador.RadioBoton))
            .clickable(role = Role.Button, onClickLabel = "Buscar eventos", onClick = onBuscar)
            .padding(start = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Search, contentDescription = null, tint = Marca.TintaSuave, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Text(
            "Artista, evento o ciudad",
            color = Marca.TintaSuave,
            fontSize = 15.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        IconButton(onClick = onMicrofono, modifier = Modifier.size(MedidasComprador.AltoCampo)) {
            Icon(Icons.Outlined.Mic, contentDescription = "Buscar con la voz", tint = Marca.DoradoSuave)
        }
    }
}

/** El atajo del día del evento: título, hora y lugar, y «Mostrar QR» que abre el código en un toque. */
@Composable
private fun TarjetaBoletoHoy(boletos: List<BoletoDeEvento>, onAbrir: (BoletoDeEvento) -> Unit) {
    val primero = boletos.first()
    val ev = primero.cartera.event
    val cuantos = boletos.size
    val detalle = listOfNotNull(
        horaDe(ev.startsAt).takeIf { it.isNotEmpty() },
        recintoCorto(ev.venue),
        if (cuantos > 1) "$cuantos boletos" else primero.boleto.ubicacion,
    ).joinToString(" · ")
    Row(
        Modifier
            .padding(horizontal = MedidasComprador.MargenH, vertical = 8.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Marca.Dorado.copy(alpha = 0.14f))
            .border(1.dp, Marca.Dorado, RoundedCornerShape(16.dp))
            .clickable(role = Role.Button, onClickLabel = "Mostrar el código QR", onClick = { onAbrir(primero) })
            .padding(start = 14.dp, top = 12.dp, bottom = 12.dp, end = 12.dp)
            .semantics(mergeDescendants = true) { contentDescription = "Tu boleto de hoy. ${ev.title}. $detalle" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("TU BOLETO DE HOY", color = Marca.DoradoSuave, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
            Text(ev.title, color = Marca.Tinta, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detalle, color = Marca.TintaSuave, fontSize = 13.sp, style = Tnum, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(10.dp))
        Row(
            Modifier
                .height(48.dp)
                .clip(RoundedCornerShape(MedidasComprador.RadioBoton))
                .background(Marca.DoradoSuave)
                .padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = Marca.Negro, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(6.dp))
            Text("Mostrar QR", color = Marca.Negro, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1)
        }
    }
}

/** Carrusel de 3 a 5 destacados con puntos de página. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HeroPager(
    destacados: List<EventoCard>,
    ahora: Long,
    onAbrir: (EventoCard) -> Unit,
    compacto: Boolean,
    modifier: Modifier,
) {
    val estado = rememberPagerState(pageCount = { destacados.size })
    Column(modifier) {
        HorizontalPager(
            state = estado,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = MedidasComprador.MargenH),
            pageSpacing = 12.dp,
        ) { i -> PaginaHero(destacados[i], ahora, compacto) { onAbrir(destacados[i]) } }
        if (destacados.size > 1) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp)
                    .semantics { contentDescription = "Destacado ${estado.currentPage + 1} de ${destacados.size}" },
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(destacados.size) { i ->
                    val actual = i == estado.currentPage
                    Box(
                        Modifier
                            .padding(horizontal = 3.dp)
                            .height(6.dp)
                            .width(if (actual) 18.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (actual) Marca.DoradoSuave else Marca.Borde),
                    )
                }
            }
        }
    }
}

@Composable
private fun PaginaHero(evento: EventoCard, ahora: Long, compacto: Boolean, onClick: () -> Unit) {
    val tinta = remember(evento.id, evento.categoria) { tintaDeEvento(evento.categoria, evento.id) }
    val urgencia = etiquetaUrgencia(evento, ahora)
    val resumen = "${evento.titulo}. ${lineaDestacado(evento)}"
    Box(
        Modifier
            .fillMaxSize()
            .clip(RoundedCornerShape(20.dp))
            .clickable(role = Role.Button, onClickLabel = "Ver el evento", onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = resumen },
    ) {
        CartelEvento(evento.imagen, tinta, Modifier.fillMaxSize(), anchoPx = 1000)
        // Scrim fuerte: oscurece arriba (para la etiqueta) y abajo (para el título y el botón).
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    colorStops = arrayOf(
                        0f to Color.Black.copy(alpha = 0.45f),
                        0.22f to Color.Transparent,
                        0.34f to Color.Transparent,
                        0.72f to Color.Black.copy(alpha = 0.86f),
                        1f to Color.Black.copy(alpha = 0.97f),
                    ),
                ),
            ),
        )
        if (urgencia != null) {
            Insignia(
                urgencia.uppercase(),
                fondo = Marca.Aviso,
                tinta = Marca.Negro,
                modifier = Modifier.align(Alignment.TopStart).padding(14.dp),
            )
        }
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                evento.titulo,
                color = Marca.Tinta,
                fontFamily = Fuentes.Titulos,
                fontWeight = FontWeight.Bold,
                fontSize = if (compacto) 26.sp else 32.sp,
                lineHeight = if (compacto) 28.sp else 34.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(diaLargo(evento.inicio).takeIf { it.isNotEmpty() }, recintoCorto(evento.recinto)).joinToString(" · "),
                color = Color(0xFFE6DFD2),
                fontSize = 14.sp,
                style = Tnum,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    if (evento.agotado) {
                        Text("Agotado", color = Marca.Aviso, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    } else evento.precioDesde?.let {
                        Text("desde", color = Color(0xFFE6DFD2), fontSize = 12.sp)
                        Text(precio(it), color = Marca.Tinta, fontSize = 20.sp, fontWeight = FontWeight.Bold, style = Tnum)
                    }
                }
                BotonPrimario(
                    texto = if (evento.agotado) "Ver" else "Comprar",
                    onClick = onClick,
                    modifier = Modifier.width(140.dp),
                    anchoCompleto = false,
                )
            }
        }
    }
}

@Composable
private fun Filtros(seleccion: String?, categorias: List<String>, onElegir: (String) -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = MedidasComprador.MargenH),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.padding(top = 8.dp),
    ) {
        item { ChipBT("Todos", seleccion == null, { seleccion?.let(onElegir) }) }
        item { ChipBT("Esta semana", seleccion == SEMANA, { onElegir(SEMANA) }) }
        items(categorias, key = { it }) { clave ->
            ChipBT(Categorias.etiqueta(clave), seleccion.equals(clave, ignoreCase = true), { onElegir(clave) })
        }
    }
}

@Composable
private fun EncabezadoSeccion(titulo: String, onVerTodo: (() -> Unit)?) {
    Row(
        Modifier.fillMaxWidth().padding(start = MedidasComprador.MargenH, end = 8.dp, top = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            titulo,
            color = Marca.Tinta,
            fontFamily = Fuentes.Titulos,
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.semantics { heading() }.padding(vertical = 12.dp),
        )
        if (onVerTodo != null) {
            TextButton(onClick = onVerTodo, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("Ver todo", color = Marca.DoradoSuave, fontSize = 14.sp)
            }
        }
    }
}
