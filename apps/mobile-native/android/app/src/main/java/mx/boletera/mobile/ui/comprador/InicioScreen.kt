package mx.boletera.mobile.ui.comprador

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.Marca

private val FondoCampo = Color(0xFF141414)
private val BordeCampo = Color(0xFF2A2A2A)
private val BordeChip = Color(0xFF3A3A3A)

/**
 * Inicio del comprador (maqueta «3 · Comprador: Inicio»): saludo y ciudad, búsqueda con
 * micrófono, el evento destacado a pantalla, filtros y carruseles con cartel.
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
) {
    val ctx = LocalContext.current
    var estaSemana by rememberSaveable { mutableStateOf(false) }
    var categoria by rememberSaveable { mutableStateOf<String?>(null) }
    var verCiudades by remember { mutableStateOf(false) }

    val dictar = rememberDictado(
        onTexto = onDictado,
        noDisponible = {
            Toast.makeText(ctx, "Este teléfono no tiene dictado por voz. Escribe lo que buscas.", Toast.LENGTH_LONG).show()
        },
    )

    // Las categorías salen de lo que de verdad hay (en la ciudad elegida), no de una lista fija.
    val enCiudad = remember(eventos, ciudad) { filtrar(eventos, FiltroInicio(ciudad = ciudad), ahora) }
    val categorias = remember(enCiudad) { Categorias.presentes(enCiudad) }
    // Si la ciudad cambia y la categoría elegida ya no existe ahí, se suelta.
    val categoriaActiva = categoria?.takeIf { c -> categorias.any { it.equals(c, ignoreCase = true) } }
    val filtro = FiltroInicio(ciudad, estaSemana, categoriaActiva)
    val destacado = remember(enCiudad) { elegirDestacado(enCiudad) }
    val lista = remember(eventos, filtro, destacado) {
        val f = filtrar(eventos, filtro, ahora)
        if (destacado != null && f.size > 1) f.filter { it.id != destacado.id } else f
    }
    val sinFiltros = !estaSemana && categoriaActiva == null
    val estaSemanaLista = remember(enCiudad, destacado) {
        filtrar(enCiudad, FiltroInicio(estaSemana = true), ahora).filter { it.id != destacado?.id }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(Marca.Fondo),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        item { Cabecera(nombre, correo, ciudad, onCiudad = { verCiudades = true }, onPerfil = onPerfil) }
        item { BarraBusqueda(onBuscar = onBuscar, onMicrofono = dictar) }

        when {
            cargando && eventos.isEmpty() -> item { CargandoInicio() }
            error != null && eventos.isEmpty() -> item { ErrorInicio(error, onReintentar) }
            eventos.isEmpty() -> item {
                VacioInicio(
                    titulo = "Todavía no hay eventos",
                    detalle = "Cuando se publique la cartelera la verás aquí. Vuelve en un momento.",
                    boton = "Actualizar",
                    onBoton = onReintentar,
                )
            }
            else -> {
                if (destacado != null) {
                    item { Destacado(destacado, etiquetaVenta(destacado.ventaAbre, ahora), onClick = { onAbrirEvento(destacado) }) }
                }
                item {
                    Filtros(
                        estaSemana = estaSemana,
                        categoriaActiva = categoriaActiva,
                        categorias = categorias,
                        onEstaSemana = { estaSemana = !estaSemana },
                        onCategoria = { clave -> categoria = if (categoriaActiva.equals(clave, true)) null else clave },
                    )
                }
                item {
                    EncabezadoSeccion(tituloCarrusel(filtro), onVerTodo = onBuscar)
                }
                if (lista.isEmpty()) {
                    item {
                        VacioInicio(
                            titulo = "Nada por aquí",
                            detalle = buildString {
                                append("No hay eventos")
                                if (estaSemana) append(" esta semana")
                                if (categoriaActiva != null) append(" de ${Categorias.etiqueta(categoriaActiva).lowercase()}")
                                if (ciudad != null) append(" en $ciudad")
                                append(". Prueba con otro filtro.")
                            },
                            boton = "Quitar filtros",
                            onBoton = { estaSemana = false; categoria = null },
                        )
                    }
                } else {
                    item { CarruselEventos(lista, onAbrirEvento) }
                }
                if (sinFiltros && estaSemanaLista.isNotEmpty()) {
                    item { EncabezadoSeccion("Esta semana", onVerTodo = onBuscar) }
                    item { CarruselEventos(estaSemanaLista, onAbrirEvento) }
                }
            }
        }
    }

    if (verCiudades) {
        val hoja = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { verCiudades = false },
            sheetState = hoja,
            containerColor = Color(0xFF141414),
            contentColor = Marca.Tinta,
        ) {
            SelectorCiudad(
                ciudades = ciudadesPresentes(eventos),
                cuentas = eventos.groupingBy { it.ciudad?.trim().orEmpty() }.eachCount(),
                elegida = ciudad,
                onElegir = { onCiudad(it); verCiudades = false },
            )
        }
    }
}

@Composable
private fun Cabecera(
    nombre: String?,
    correo: String?,
    ciudad: String?,
    onCiudad: () -> Unit,
    onPerfil: () -> Unit,
) {
    val primero = primerNombre(nombre, correo)
    Row(
        Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column {
            Text(
                if (primero.isEmpty()) "Hola" else "Hola, $primero",
                color = Marca.TintaSuave,
                fontSize = 14.sp,
            )
            Row(
                Modifier
                    .heightIn(min = 48.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(role = Role.Button, onClickLabel = "Elegir ciudad", onClick = onCiudad),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    ciudad ?: "Todas las ciudades",
                    color = Marca.Tinta,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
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
                Modifier.size(44.dp).background(Marca.Dorado, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(iniciales(nombre, correo), color = Marca.Negro, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
        }
    }
}

@Composable
private fun BarraBusqueda(onBuscar: () -> Unit, onMicrofono: () -> Unit) {
    Row(
        Modifier
            .padding(horizontal = 20.dp, vertical = 8.dp)
            .fillMaxWidth()
            .height(52.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(FondoCampo)
            .border(1.dp, BordeCampo, RoundedCornerShape(14.dp))
            .clickable(role = Role.Button, onClickLabel = "Buscar eventos", onClick = onBuscar)
            .padding(start = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Search, contentDescription = null, tint = Marca.TintaSuave, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Text(
            "«rock este sábado, menos de \$800»",
            color = Marca.TintaSuave,
            fontSize = 15.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        IconButton(onClick = onMicrofono, modifier = Modifier.size(52.dp)) {
            Icon(Icons.Outlined.Mic, contentDescription = "Buscar con la voz", tint = Marca.DoradoSuave)
        }
    }
}

@Composable
private fun Destacado(evento: EventoCard, etiquetaVenta: String?, onClick: () -> Unit) {
    val tinta = remember(evento.id, evento.categoria) { tintaDeEvento(evento.categoria, evento.id) }
    val resumen = "${evento.titulo}. ${lineaDestacado(evento)}"
    Box(
        Modifier
            .padding(start = 20.dp, end = 20.dp, top = 10.dp)
            .fillMaxWidth()
            .height(264.dp)
            .clip(RoundedCornerShape(20.dp))
            .clickable(role = Role.Button, onClickLabel = "Ver el evento", onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = resumen },
    ) {
        CartelEvento(evento.imagen, tinta, Modifier.fillMaxSize(), anchoPx = 1000)
        Column(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.92f))))
                .padding(start = 18.dp, end = 18.dp, bottom = 18.dp, top = 56.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (etiquetaVenta != null) {
                Surface(shape = RoundedCornerShape(6.dp), color = Marca.Aviso) {
                    Text(
                        etiquetaVenta.uppercase(),
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        color = Marca.Negro,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.sp,
                        style = Tnum,
                    )
                }
            }
            Text(
                evento.titulo,
                color = Marca.Tinta,
                fontFamily = Fuentes.Titulos,
                fontWeight = FontWeight.Bold,
                fontSize = 32.sp,
                lineHeight = 34.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                lineaDestacado(evento),
                color = Color(0xFFD8D0C4),
                fontSize = 14.sp,
                style = Tnum,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun Filtros(
    estaSemana: Boolean,
    categoriaActiva: String?,
    categorias: List<String>,
    onEstaSemana: () -> Unit,
    onCategoria: (String) -> Unit,
) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.padding(top = 8.dp),
    ) {
        item { ChipFiltro("Esta semana", estaSemana, onEstaSemana) }
        items(categorias, key = { it }) { clave ->
            ChipFiltro(Categorias.etiqueta(clave), categoriaActiva.equals(clave, ignoreCase = true)) { onCategoria(clave) }
        }
    }
}

/** Chip de 40 dp visibles con zona táctil de 48 dp. */
@Composable
private fun ChipFiltro(texto: String, activo: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .heightIn(min = 48.dp)
            .selectable(selected = activo, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .height(40.dp)
                .clip(RoundedCornerShape(20.dp))
                .then(
                    if (activo) Modifier.background(Marca.Tinta)
                    else Modifier.border(BorderStroke(1.dp, BordeChip), RoundedCornerShape(20.dp)),
                )
                .padding(horizontal = 16.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                texto,
                color = if (activo) Marca.Negro else Marca.Tinta,
                fontSize = 14.sp,
                fontWeight = if (activo) FontWeight.SemiBold else FontWeight.Normal,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun EncabezadoSeccion(titulo: String, onVerTodo: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            titulo,
            color = Marca.Tinta,
            fontFamily = Fuentes.Titulos,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.semantics { heading() },
        )
        TextButton(onClick = onVerTodo, modifier = Modifier.heightIn(min = 48.dp)) {
            Text("Ver todo", color = Marca.DoradoSuave, fontSize = 14.sp)
        }
    }
}

@Composable
private fun CarruselEventos(eventos: List<EventoCard>, onAbrir: (EventoCard) -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(eventos, key = { it.id }) { e -> TarjetaCarrusel(e, onClick = { onAbrir(e) }) }
    }
}

@Composable
private fun TarjetaCarrusel(e: EventoCard, onClick: () -> Unit) {
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    Column(
        Modifier
            .width(160.dp)
            .clip(RoundedCornerShape(14.dp))
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick),
    ) {
        CartelEvento(
            e.imagen, tinta,
            Modifier.fillMaxWidth().height(104.dp).clip(RoundedCornerShape(14.dp)),
            anchoPx = 480,
        )
        Text(
            e.titulo,
            modifier = Modifier.padding(top = 8.dp),
            color = Marca.Tinta,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            lineaTarjeta(e),
            modifier = Modifier.padding(top = 2.dp),
            color = Marca.TintaSuave,
            fontSize = 13.sp,
            style = Tnum,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        e.precioDesde?.let {
            Text(
                "desde ${FormatoEquipo.pesos(it)}",
                modifier = Modifier.padding(top = 2.dp, bottom = 4.dp),
                color = Marca.DoradoSuave,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                style = Tnum,
            )
        }
    }
}

@Composable
private fun CargandoInicio() {
    Box(
        Modifier
            .padding(horizontal = 20.dp, vertical = 10.dp)
            .fillMaxWidth()
            .height(264.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(FondoCampo),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator(color = Marca.Dorado)
    }
}

@Composable
private fun ErrorInicio(mensaje: String, onReintentar: () -> Unit) {
    VacioInicio(
        titulo = "No pudimos cargar la cartelera",
        detalle = mensaje,
        boton = "Reintentar",
        onBoton = onReintentar,
    )
}

@Composable
private fun VacioInicio(titulo: String, detalle: String, boton: String, onBoton: () -> Unit) {
    Column(
        Modifier
            .padding(horizontal = 20.dp, vertical = 12.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(FondoCampo)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(titulo, color = Marca.Tinta, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        Text(detalle, color = Marca.TintaSuave, fontSize = 14.sp)
        Spacer(Modifier.height(6.dp))
        OutlinedButton(
            onClick = onBoton,
            modifier = Modifier.heightIn(min = 48.dp),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = Marca.DoradoSuave),
            border = BorderStroke(1.dp, Marca.Dorado),
        ) { Text(boton) }
    }
}

@Composable
private fun SelectorCiudad(
    ciudades: List<String>,
    cuentas: Map<String, Int>,
    elegida: String?,
    onElegir: (String?) -> Unit,
) {
    Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
        Text("¿En qué ciudad?", fontFamily = Fuentes.Titulos, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Marca.Tinta)
        Spacer(Modifier.height(8.dp))
        FilaCiudad("Todas las ciudades", cuentas.values.sum(), elegida == null) { onElegir(null) }
        ciudades.forEach { c -> FilaCiudad(c, cuentas[c] ?: 0, mismaCiudad(c, elegida)) { onElegir(c) } }
    }
}

@Composable
private fun FilaCiudad(nombre: String, cuenta: Int, activa: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clip(RoundedCornerShape(12.dp))
            .selectable(selected = activa, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            nombre,
            modifier = Modifier.weight(1f),
            color = if (activa) Marca.Dorado else Marca.Tinta,
            fontSize = 16.sp,
            fontWeight = if (activa) FontWeight.SemiBold else FontWeight.Normal,
        )
        Text(if (cuenta == 1) "1 evento" else "$cuenta eventos", color = Marca.TintaSuave, fontSize = 13.sp, style = Tnum)
        if (activa) {
            Spacer(Modifier.width(8.dp))
            Icon(Icons.Filled.Check, contentDescription = "Elegida", tint = Marca.Dorado)
        }
    }
}
