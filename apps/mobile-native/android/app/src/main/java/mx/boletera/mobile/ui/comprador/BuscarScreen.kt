package mx.boletera.mobile.ui.comprador

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.conPunto
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita

/** Lo que enseña la pantalla Buscar: lo escrito, lo que entendió el buscador y lo que encontró. */
data class BuscarState(
    val consulta: String = "",
    val cargando: Boolean = false,
    /** Ya se corrió alguna búsqueda con el texto actual (para distinguir «aún no» de «nada»). */
    val buscado: Boolean = false,
    val entendido: String? = null,
    val chips: List<String> = emptyList(),
    val inteligente: Boolean = false,
    val resultados: List<EventoCard> = emptyList(),
    val parecidos: List<EventoCard> = emptyList(),
    val error: String? = null,
    /** Por qué falló: sin señal y error del servidor tienen título propio, cada uno con «Reintentar» (COMP-A4-01). */
    val causa: CausaDeFalla? = null,
)

private val FondoCampo = MedidasComprador.FondoTarjeta

/** Cuántos resultados hacen falta para que la pantalla no se sienta vacía; con menos se agrega un carril. */
private const val MINIMO_PARA_NO_RELLENAR = 4

/**
 * Buscar (maqueta «Buscar»): campo con dictado. El teclado solo se abre solo cuando se llega tocando la
 * barra de Inicio (`enfocar`); al volver de un evento o al cambiar de pestaña no sale solo. Al mandar
 * (teclado o micrófono) el buscador inteligente entiende frases como «rock este sábado, menos de $800»
 * y enseña lo que entendió en chips que se quitan con la ×.
 */
/** Qué dice la lista de «Próximos eventos» cuando no trae ninguno (A6-COMP-01). */
enum class EstadoProximos { CARGANDO, FALLA, VACIO }

/** Con falla se dice la falla aunque el catálogo siga reintentando; el esqueleto es solo para cuando de verdad carga. */
fun estadoDeProximos(cargando: Boolean, error: String?): EstadoProximos = when {
    error != null && !cargando -> EstadoProximos.FALLA
    cargando -> EstadoProximos.CARGANDO
    error != null -> EstadoProximos.FALLA
    else -> EstadoProximos.VACIO
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BuscarScreen(
    estado: BuscarState,
    proximos: List<EventoCard>,
    onTexto: (String) -> Unit,
    onEnviar: () -> Unit,
    onDictado: (String) -> Unit,
    onSugerencia: (String) -> Unit,
    onLimpiar: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onReintentar: () -> Unit,
    /** El catálogo de «Próximos eventos»: cargando, con falla (y su causa) o ya vacío de verdad (A6-COMP-01). */
    catalogoCargando: Boolean = false,
    catalogoError: String? = null,
    catalogoCausa: CausaDeFalla? = null,
    onReintentarCatalogo: () -> Unit = {},
    /** Verdadero solo cuando se llegó tocando la barra de búsqueda de Inicio. */
    enfocar: Boolean = false,
    onEnfoqueUsado: () -> Unit = {},
    recientes: List<String> = emptyList(),
    onQuitarChip: (String) -> Unit = {},
    ahora: Long = System.currentTimeMillis(),
) {
    val ctx = LocalContext.current
    val teclado = LocalSoftwareKeyboardController.current
    val foco = remember { FocusRequester() }
    LaunchedEffect(enfocar) {
        if (enfocar) {
            foco.requestFocus()
            onEnfoqueUsado()
        }
    }

    val dictar = rememberDictado(
        onTexto = { teclado?.hide(); onDictado(it) },
        noDisponible = {
            Toast.makeText(ctx, "Este teléfono no tiene dictado por voz. Escribe lo que buscas.", Toast.LENGTH_LONG).show()
        },
    )

    var filtros by rememberSaveable(stateSaver = FiltrosSaver) { mutableStateOf(FiltrosBusqueda()) }
    var hoja by remember { mutableStateOf<HojaFiltro?>(null) }
    val ciudades = remember(proximos) { ciudadesPresentes(proximos) }

    val hayConsulta = estado.consulta.isNotBlank()
    val filtrados = remember(estado.resultados, filtros, ahora) { aplicarFiltrosBusqueda(estado.resultados, filtros, ahora) }
    val relleno = remember(filtrados, estado.resultados, proximos) {
        val usados = estado.resultados.map { it.id }.toSet()
        proximos.filter { it.id !in usados && !it.agotado }.take(8)
    }

    // imePadding: con el teclado abierto, los resultados quedan por encima de él, no debajo.
    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo).imePadding(), contentAlignment = Alignment.TopCenter) {
        // El contenido se centra con un tope de ancho y se reparte en columnas según el ancho (no la orientación).
        val columnas = Adaptable.columnasLista(minOf(maxWidth, Adaptable.AnchoContenido).value)
        val baja = maxHeight < 480.dp
        Column(Modifier.widthIn(max = Adaptable.AnchoContenido).fillMaxSize()) {
            BarraTitulo("Buscar", compacto = baja)
            OutlinedTextField(
                value = estado.consulta,
                onValueChange = onTexto,
                modifier = Modifier
                    .padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini)
                    .fillMaxWidth()
                    .heightIn(min = MedidasComprador.AltoCampo)
                    .focusRequester(foco),
                singleLine = true,
                // La familia Archivo del sistema: un campo suelto de Material saldría en Roboto (capataz r2, G-03).
                textStyle = Tipo.Cuerpo,
                shape = RoundedCornerShape(MedidasComprador.RadioBoton),
                placeholder = { Text(EJEMPLO_BUSQUEDA, color = Marca.TintaSuave, style = Tipo.Cuerpo, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null, tint = Marca.TintaSuave) },
                trailingIcon = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (estado.consulta.isNotEmpty()) {
                            IconButton(onClick = onLimpiar, modifier = Modifier.size(Alto.Toque)) {
                                Icon(Icons.Filled.Close, contentDescription = "Borrar lo escrito", tint = Marca.TintaSuave)
                            }
                        }
                        IconButton(onClick = dictar, modifier = Modifier.size(Alto.Toque)) {
                            Icon(Icons.Outlined.Mic, contentDescription = "Buscar con la voz", tint = Marca.DoradoSuave)
                        }
                    }
                },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { teclado?.hide(); onEnviar() }),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = FondoCampo,
                    unfocusedContainerColor = FondoCampo,
                    focusedTextColor = Marca.Tinta,
                    unfocusedTextColor = Marca.Tinta,
                    focusedBorderColor = Marca.Dorado,
                    unfocusedBorderColor = MedidasComprador.BordeTarjeta,
                    cursorColor = Marca.Dorado,
                ),
            )
            if (estado.cargando) {
                LinearProgressIndicator(
                    modifier = Modifier.padding(horizontal = Adaptable.Margen).fillMaxWidth(),
                    color = Marca.Dorado,
                    trackColor = Marca.Borde,
                )
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(top = Esp.Mini, bottom = Esp.L),
                verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
            ) {
                // Con lo que entendió el buscador: chips que se quitan con la × (no un «Entendí» sin salida).
                if (estado.inteligente && estado.chips.isNotEmpty()) {
                    item(key = "chips") {
                        Column(Modifier.padding(horizontal = Adaptable.Margen)) {
                            Text("Buscaste:", color = Marca.TintaSuave, style = Tipo.Secundario)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                                estado.chips.forEach { chip -> ChipQuitable(chip) { onQuitarChip(chip) } }
                            }
                        }
                    }
                }

                when {
                    estado.error != null && estado.resultados.isEmpty() && estado.parecidos.isEmpty() -> item {
                        Box(Modifier.padding(horizontal = Adaptable.Margen)) {
                            MensajeEstado(
                                titulo = when (estado.causa) {
                                    CausaDeFalla.SIN_SENAL -> "Sin señal"
                                    CausaDeFalla.SESION -> "Tu sesión venció"
                                    else -> "No pudimos buscar"
                                },
                                detalle = conPunto(estado.error),
                                boton = "Reintentar",
                                onBoton = onReintentar,
                            )
                        }
                    }
                    !hayConsulta -> {
                        item(key = "populares-t") { Encabezado("Búsquedas populares") }
                        item(key = "populares") {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = Adaptable.Margen),
                                horizontalArrangement = Arrangement.spacedBy(Esp.S),
                            ) {
                                items(SUGERENCIAS_BUSQUEDA, key = { it }) { s -> ChipSugerencia(s) { onSugerencia(s) } }
                            }
                        }
                        if (recientes.isNotEmpty()) {
                            item(key = "recientes-t") { Encabezado("Recientes") }
                            item(key = "recientes") {
                                LazyRow(
                                    contentPadding = PaddingValues(horizontal = Adaptable.Margen),
                                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                                ) {
                                    items(recientes, key = { it }) { s -> ChipSugerencia(s) { onSugerencia(s) } }
                                }
                            }
                        }
                        if (proximos.isNotEmpty()) {
                            item(key = "proximos-t") { Encabezado("Próximos eventos") }
                            filasEnColumnas(proximos.take(8), columnas, clave = { it.id }, prefijo = "p") { e -> FilaEvento(e) { onAbrir(e) } }
                        } else {
                            // Cuatro estados distintos, no una sola pantalla de barras grises: cargando (esqueleto), falla con su causa
                            // y «Reintentar», sin señal, y vacío de verdad (A6-COMP-01).
                            item(key = "sin-proximos") {
                                Box(Modifier.padding(horizontal = Adaptable.Margen)) {
                                    when (estadoDeProximos(catalogoCargando, catalogoError)) {
                                        EstadoProximos.CARGANDO -> EsqueletoFilas(3)
                                        EstadoProximos.FALLA -> MensajeEstado(
                                            titulo = when (catalogoCausa) {
                                                CausaDeFalla.SIN_SENAL -> "Sin señal"
                                                CausaDeFalla.SESION -> "Tu sesión venció"
                                                else -> "No pudimos cargar los eventos"
                                            },
                                            detalle = conPunto(catalogoError ?: "Inténtalo de nuevo"),
                                            boton = "Reintentar",
                                            onBoton = onReintentarCatalogo,
                                        )
                                        EstadoProximos.VACIO -> MensajeEstado(
                                            titulo = "Aún no hay próximos eventos",
                                            detalle = "Cuando se publique uno, aparece aquí. También puedes buscar por nombre, artista o ciudad.",
                                        )
                                    }
                                }
                            }
                        }
                    }
                    estado.resultados.isNotEmpty() -> {
                        item(key = "filtros") {
                            FilaFiltros(
                                filtros = filtros,
                                onAbrir = { hoja = it },
                                onQuitar = { filtros = FiltrosBusqueda() },
                            )
                        }
                        item(key = "cuenta") {
                            val n = filtrados.size
                            Encabezado(
                                when {
                                    n == 0 -> "Sin resultados con estos filtros"
                                    n == 1 -> "1 resultado"
                                    else -> "$n resultados"
                                },
                            )
                        }
                        if (filtrados.isEmpty()) {
                            item(key = "sin-filtro") {
                                Box(Modifier.padding(horizontal = Adaptable.Margen)) {
                                    MensajeEstado(
                                        titulo = "Ningún resultado cumple los filtros",
                                        detalle = "Hay ${estado.resultados.size} para «${estado.consulta}» sin filtrar.",
                                        boton = "Quitar filtros",
                                        onBoton = { filtros = FiltrosBusqueda() },
                                    )
                                }
                            }
                        } else {
                            filasEnColumnas(filtrados, columnas, clave = { it.id }, prefijo = "r") { e -> FilaEvento(e) { onAbrir(e) } }
                        }
                        // Con pocos resultados la pantalla no se queda en blanco: un carril de lo que sigue.
                        if (filtrados.size < MINIMO_PARA_NO_RELLENAR && relleno.isNotEmpty()) {
                            item(key = "relleno-t") { Encabezado("También te puede gustar") }
                            item(key = "relleno") { CarruselEventos(relleno, onAbrir) }
                        }
                    }
                    estado.parecidos.isNotEmpty() -> {
                        item(key = "nada-exacto") {
                            Box(Modifier.padding(horizontal = Adaptable.Margen)) {
                                MensajeEstado(
                                    titulo = "Nada exacto para «${estado.consulta}»",
                                    detalle = "Quizá te interesen estos.",
                                )
                            }
                        }
                        filasEnColumnas(estado.parecidos, columnas, clave = { it.id }, prefijo = "a") { e -> FilaEvento(e) { onAbrir(e) } }
                    }
                    estado.buscado && !estado.cargando -> {
                        item(key = "no-hay") {
                            Box(Modifier.padding(horizontal = Adaptable.Margen)) {
                                MensajeEstado(
                                    titulo = "No encontramos «${estado.consulta}»",
                                    detalle = "Revisa cómo está escrito o prueba con la ciudad o el tipo de evento.",
                                )
                            }
                        }
                        item(key = "no-hay-t") { Encabezado("Búsquedas populares") }
                        item(key = "no-hay-s") {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = Adaptable.Margen),
                                horizontalArrangement = Arrangement.spacedBy(Esp.S),
                            ) {
                                items(SUGERENCIAS_BUSQUEDA, key = { it }) { s -> ChipSugerencia(s) { onSugerencia(s) } }
                            }
                        }
                        if (relleno.isNotEmpty()) {
                            item(key = "no-hay-r-t") { Encabezado("Próximos eventos") }
                            item(key = "no-hay-r") { CarruselEventos(relleno, onAbrir) }
                        }
                    }
                    estado.cargando -> item(key = "cargando") {
                        Box(Modifier.padding(horizontal = Adaptable.Margen)) { EsqueletoFilas(3) }
                    }
                }
            }
        }
    }

    hoja?.let { h ->
        HojaDeFiltro(
            hoja = h,
            filtros = filtros,
            ciudades = ciudades,
            onElegir = { filtros = it; hoja = null },
            onCerrar = { hoja = null },
        )
    }
}

/* ── Filtros: fecha, precio y ciudad ── */

private enum class HojaFiltro { FECHA, PRECIO, CIUDAD }

/** Los filtros sobreviven a girar el teléfono: se guardan como tres números y un texto. */
private val FiltrosSaver = Saver<FiltrosBusqueda, List<String>>(
    save = { listOf(it.fecha.name, it.precio.name, it.ciudad.orEmpty()) },
    restore = {
        FiltrosBusqueda(
            fecha = FiltroFecha.valueOf(it[0]),
            precio = FiltroPrecio.valueOf(it[1]),
            ciudad = it[2].ifBlank { null },
        )
    },
)

@Composable
private fun FilaFiltros(filtros: FiltrosBusqueda, onAbrir: (HojaFiltro) -> Unit, onQuitar: () -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = Adaptable.Margen),
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        item {
            ChipFiltro(
                if (filtros.fecha == FiltroFecha.CUALQUIERA) "Fecha" else filtros.fecha.etiqueta,
                filtros.fecha != FiltroFecha.CUALQUIERA,
            ) { onAbrir(HojaFiltro.FECHA) }
        }
        item {
            ChipFiltro(
                if (filtros.precio == FiltroPrecio.CUALQUIERA) "Precio" else filtros.precio.etiqueta,
                filtros.precio != FiltroPrecio.CUALQUIERA,
            ) { onAbrir(HojaFiltro.PRECIO) }
        }
        item { ChipFiltro(filtros.ciudad ?: "Ciudad", filtros.ciudad != null) { onAbrir(HojaFiltro.CIUDAD) } }
        if (filtros.activos > 0) {
            item {
                TextButton(onClick = onQuitar, modifier = Modifier.heightIn(min = Alto.Toque)) {
                    Text("Quitar", color = Marca.DoradoSuave, style = Tipo.Secundario, maxLines = 1)
                }
            }
        }
    }
}

/** Chip de filtro de 48 dp de alto (el chip entero es la zona táctil, no un óvalo de 40 dentro de una caja de 48). */
@Composable
private fun ChipFiltro(texto: String, activo: Boolean, onClick: () -> Unit) {
    val forma = RoundedCornerShape(MedidasComprador.RadioChip)
    Row(
        Modifier
            .heightIn(min = Alto.Toque)
            .clip(forma)
            .then(
                if (activo) Modifier.background(Marca.Dorado.copy(alpha = 0.22f))
                else Modifier.border(BorderStroke(1.dp, MedidasComprador.BordeChip), forma),
            )
            .selectable(selected = activo, role = Role.Button, onClick = onClick)
            .padding(start = Esp.M, end = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            texto,
            color = if (activo) Marca.DoradoSuave else Marca.Tinta,
            style = if (activo) Tipo.Secundario.seminegrita() else Tipo.Secundario,
            maxLines = 1,
        )
        Icon(
            Icons.Filled.KeyboardArrowDown,
            contentDescription = null,
            tint = if (activo) Marca.DoradoSuave else Marca.TintaSuave,
            modifier = Modifier.size(20.dp),
        )
    }
}

/** La hoja de cada filtro es la de la base común: título, opciones y palomita en la elegida. */
@Composable
private fun HojaDeFiltro(
    hoja: HojaFiltro,
    filtros: FiltrosBusqueda,
    ciudades: List<String>,
    onElegir: (FiltrosBusqueda) -> Unit,
    onCerrar: () -> Unit,
) {
    when (hoja) {
        HojaFiltro.FECHA -> EleccionBT(
            titulo = "Fecha",
            opciones = FiltroFecha.entries.map { OpcionHoja(it.etiqueta, elegida = filtros.fecha == it, clave = it.name) },
            onElegir = { op -> onElegir(filtros.copy(fecha = FiltroFecha.valueOf(op.clave))) },
            onCerrar = onCerrar,
        )
        HojaFiltro.PRECIO -> EleccionBT(
            titulo = "Precio",
            opciones = FiltroPrecio.entries.map { OpcionHoja(it.etiqueta, elegida = filtros.precio == it, clave = it.name) },
            onElegir = { op -> onElegir(filtros.copy(precio = FiltroPrecio.valueOf(op.clave))) },
            onCerrar = onCerrar,
        )
        HojaFiltro.CIUDAD -> EleccionBT(
            titulo = "Ciudad",
            opciones = listOf(OpcionHoja("Todas las ciudades", elegida = filtros.ciudad == null, clave = "")) +
                ciudades.map { OpcionHoja(it, elegida = mismaCiudad(it, filtros.ciudad), clave = it) },
            onElegir = { op -> onElegir(filtros.copy(ciudad = op.clave.ifBlank { null })) },
            onCerrar = onCerrar,
        )
    }
}

@Composable
private fun Encabezado(texto: String) {
    Text(
        texto,
        modifier = Modifier
            .padding(start = Adaptable.Margen, end = Adaptable.Margen, top = Esp.S)
            .semantics { heading() },
        color = Marca.Tinta,
        style = Tipo.Subtitulo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold),
    )
}

@Composable
private fun ChipSugerencia(texto: String, onClick: () -> Unit) {
    Box(
        Modifier
            .heightIn(min = Alto.Toque)
            .clip(RoundedCornerShape(MedidasComprador.RadioChip))
            .border(BorderStroke(1.dp, MedidasComprador.BordeChip), RoundedCornerShape(MedidasComprador.RadioChip))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, color = Marca.Tinta, style = Tipo.Secundario, maxLines = 1)
    }
}
