package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.Aparato
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.detalleDeError
import mx.boletera.mobile.ui.comprador.BuscarState
import mx.boletera.mobile.ui.comprador.EstadoProximos
import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.FiltroFecha
import mx.boletera.mobile.ui.comprador.FiltroPrecio
import mx.boletera.mobile.ui.comprador.FiltrosBusqueda
import mx.boletera.mobile.ui.comprador.FiltrosSaver
import mx.boletera.mobile.ui.comprador.MINIMO_PARA_NO_RELLENAR
import mx.boletera.mobile.ui.comprador.aplicarFiltrosBusqueda
import mx.boletera.mobile.ui.comprador.ciudadesPresentes
import mx.boletera.mobile.ui.comprador.estadoDeProximos
import mx.boletera.mobile.ui.comprador.mismaCiudad
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.rememberDictado
import mx.boletera.mobile.ui.comun.Ph

/**
 * Buscar (diseño v4, maquetas 10 y 11). Arriba, fijos: el título, el campo (pastilla blanca de 52 dp con lupa, texto, borrar y voz; con
 * el teclado el título cede su lugar y aparece «Cancelar») y, con resultados, la fila «Filtros · N» con los chips que se quitan.
 * Debajo se desliza: en reposo, lo reciente, lo popular, las categorías y los próximos eventos; con resultados, los carteles en
 * cuadrícula. Misma lógica que antes: el teclado solo se abre solo al llegar tocando la lupa de Inicio, la búsqueda entiende frases y
 * enseña lo que entendió en chips con la ×, los filtros sobreviven a girar el teléfono y las cuatro fallas (sin señal, sesión,
 * servidor, catálogo) dicen lo suyo con «Reintentar».
 */
@Composable
fun V4BuscarScreen(
    estado: BuscarState,
    proximos: List<EventoCard>,
    onTexto: (String) -> Unit,
    onEnviar: () -> Unit,
    onDictado: (String) -> Unit,
    onSugerencia: (String) -> Unit,
    onLimpiar: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onReintentar: () -> Unit,
    /** El catálogo de «Próximos eventos»: cargando, con falla (y su causa) o ya vacío de verdad. */
    catalogoCargando: Boolean = false,
    catalogoError: String? = null,
    catalogoCausa: CausaDeFalla? = null,
    onReintentarCatalogo: () -> Unit = {},
    /** Verdadero solo cuando se llegó tocando la barra de búsqueda de Inicio. */
    enfocar: Boolean = false,
    onEnfoqueUsado: () -> Unit = {},
    recientes: List<String> = emptyList(),
    onBorrarRecientes: () -> Unit = {},
    onQuitarChip: (String) -> Unit = {},
    guardados: Set<String> = emptySet(),
    onGuardar: (EventoCard) -> Unit = {},
    ahora: Long = System.currentTimeMillis(),
) {
    val ctx = LocalContext.current
    val teclado = LocalSoftwareKeyboardController.current
    val gestorDeFoco = LocalFocusManager.current
    val foco = remember { FocusRequester() }
    var enfocado by remember { mutableStateOf(false) }
    LaunchedEffect(enfocar) {
        if (enfocar) {
            foco.requestFocus()
            onEnfoqueUsado()
        }
    }
    val dictar = rememberDictado(
        onTexto = { teclado?.hide(); onDictado(it) },
        noDisponible = {
            Toast.makeText(ctx, "Este ${Aparato.nombre} no tiene dictado por voz. Escribe lo que buscas.", Toast.LENGTH_LONG).show()
        },
    )

    var filtros by rememberSaveable(stateSaver = FiltrosSaver) { mutableStateOf(FiltrosBusqueda()) }
    var hojaAbierta by remember { mutableStateOf(false) }
    val ciudades = remember(proximos) { ciudadesPresentes(proximos) }

    val hayConsulta = estado.consulta.isNotBlank()
    val filtrados = remember(estado.resultados, filtros, ahora) {
        V4BuscarLogica.agotadosAlFinal(aplicarFiltrosBusqueda(estado.resultados, filtros, ahora))
    }
    val relleno = remember(estado.resultados, proximos) {
        val usados = estado.resultados.map { it.id }.toSet()
        proximos.filter { it.id !in usados && !it.agotado }.take(8)
    }
    val hayDondeBuscar = proximos.isNotEmpty() || catalogoCargando
    val mostrarFiltros = hayConsulta && estado.resultados.isNotEmpty()
    val entendidos = if (estado.inteligente) estado.chips else emptyList()
    val cantidadDeFiltros = V4BuscarLogica.cantidadDeFiltros(filtros, entendidos.size)

    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        val porRenglon = v4CartelesPorRenglon()
        Column(Modifier.fillMaxSize().imePadding()) {
            // La cabecera queda fija: lo que se desliza no pasa por debajo del reloj ni del campo.
            Column(
                Modifier.fillMaxWidth().v4FondoDeModulo(c.bg).statusBarsPadding().padding(top = 8.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                if (!enfocado) {
                    Text(
                        "Buscar",
                        color = c.tx,
                        style = V4Letra.Title,
                        modifier = Modifier.padding(horizontal = V4Dim.Pad).semantics { heading() },
                    )
                }
                V4CampoDeBusqueda(
                    texto = estado.consulta,
                    onTexto = onTexto,
                    onEnviar = { teclado?.hide(); onEnviar() },
                    onBorrar = onLimpiar,
                    onDictar = dictar,
                    foco = foco,
                    enfocado = enfocado,
                    onEnfoque = { enfocado = it },
                    onCancelar = {
                        onLimpiar()
                        gestorDeFoco.clearFocus()
                        teclado?.hide()
                    },
                )
                if (mostrarFiltros) {
                    V4BarraDeFiltros(
                        cantidad = cantidadDeFiltros,
                        puestos = V4BuscarLogica.filtrosPuestos(filtros),
                        entendidos = entendidos,
                        onQuitarPuesto = { clave -> filtros = V4BuscarLogica.sinFiltro(filtros, clave) },
                        onQuitarEntendido = onQuitarChip,
                        onAbrir = { hojaAbierta = true },
                        onQuitarTodo = { filtros = FiltrosBusqueda() },
                    )
                }
                if (estado.cargando) {
                    LinearProgressIndicator(
                        modifier = Modifier.padding(horizontal = V4Dim.Pad).fillMaxWidth().height(3.dp).clip(CircleShape),
                        color = LocalV4.current.goldText,
                        trackColor = c.line,
                    )
                }
            }

            val listaDeResultados = androidx.compose.foundation.lazy.rememberLazyListState()
            LazyColumn(
                Modifier.weight(1f).fillMaxWidth().v4OrillasDeLista(listaDeResultados),
                state = listaDeResultados,
                contentPadding = PaddingValues(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
            ) {
                when {
                    estado.error != null && estado.resultados.isEmpty() && estado.parecidos.isEmpty() -> item(key = "error") {
                        V4Estado(
                            glifo = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                            titulo = when (estado.causa) {
                                CausaDeFalla.SIN_SENAL -> "Sin señal"
                                CausaDeFalla.SESION -> "Tu sesión venció"
                                else -> "No pudimos buscar"
                            },
                            detalle = detalleDeError(estado.error),
                            boton = "Reintentar",
                            onBoton = onReintentar,
                            tono = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                        )
                    }
                    !hayConsulta -> enReposo(
                        proximos = proximos,
                        porRenglon = porRenglon,
                        hayDondeBuscar = hayDondeBuscar,
                        recientes = recientes,
                        catalogoCargando = catalogoCargando,
                        catalogoError = catalogoError,
                        catalogoCausa = catalogoCausa,
                        guardados = guardados,
                        onSugerencia = onSugerencia,
                        onTexto = onTexto,
                        onBorrarRecientes = onBorrarRecientes,
                        onAbrir = onAbrir,
                        onGuardar = onGuardar,
                        onReintentarCatalogo = onReintentarCatalogo,
                    )
                    estado.resultados.isNotEmpty() -> conResultados(
                        estado = estado,
                        porRenglon = porRenglon,
                        filtros = filtros,
                        filtrados = filtrados,
                        relleno = relleno,
                        guardados = guardados,
                        onQuitarFiltros = { filtros = FiltrosBusqueda() },
                        onAbrir = onAbrir,
                        onGuardar = onGuardar,
                    )
                    estado.parecidos.isNotEmpty() -> soloParecidos(estado, porRenglon, guardados, onAbrir, onGuardar)
                    estado.buscado && !estado.cargando -> sinNada(estado, porRenglon, relleno, guardados, onSugerencia, onAbrir, onGuardar)
                    estado.cargando -> item(key = "cargando") { V4EsqueletoDeResultados() }
                }
            }
        }

        if (hojaAbierta) {
            V4HojaDeFiltros(
                inicial = filtros,
                ciudades = ciudades,
                cuantos = { aplicarFiltrosBusqueda(estado.resultados, it, ahora).size },
                onAplicar = { filtros = it; hojaAbierta = false },
                onCerrar = { hojaAbierta = false },
            )
        }
    }
}

/* ── Secciones de la lista ── */

/** Sin texto: lo reciente, lo popular, las categorías y los próximos eventos. */
private fun LazyListScope.enReposo(
    proximos: List<EventoCard>,
    porRenglon: Int,
    hayDondeBuscar: Boolean,
    recientes: List<String>,
    catalogoCargando: Boolean,
    catalogoError: String?,
    catalogoCausa: CausaDeFalla?,
    guardados: Set<String>,
    onSugerencia: (String) -> Unit,
    onTexto: (String) -> Unit,
    onBorrarRecientes: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
    onReintentarCatalogo: () -> Unit,
) {
    // Las búsquedas sugeridas solo se ofrecen si hay un catálogo donde buscar: con la cartelera caída o vacía llevaban a «no
    // encontramos» (eran un camino a ninguna parte).
    if (hayDondeBuscar && recientes.isNotEmpty()) {
        item(key = "recientes") {
            Column(Modifier.padding(horizontal = V4Dim.Pad)) {
                V4Seccion("Recientes", accion = "Borrar", onAccion = onBorrarRecientes, colorAccion = LocalV4.current.goldText)
                Spacer(Modifier.height(4.dp))
                recientes.forEachIndexed { i, frase ->
                    V4FraseTocable(
                        texto = frase,
                        glifo = V4Gl.ClockCounterClockwise,
                        conLinea = i > 0,
                        onClick = { onSugerencia(frase) },
                        onSubir = { onTexto(frase) },
                    )
                }
            }
        }
    }
    if (hayDondeBuscar) {
        item(key = "populares") {
            Column {
                V4Seccion("Búsquedas populares", Modifier.padding(horizontal = V4Dim.Pad))
                Spacer(Modifier.height(V4Dim.TituloAContenido))
                V4Populares(V4BuscarLogica.POPULARES + V4BuscarLogica.EJEMPLOS, onSugerencia)
            }
        }
        item(key = "categorias") {
            Column {
                V4Seccion("Busca por categoría", Modifier.padding(horizontal = V4Dim.Pad))
                Spacer(Modifier.height(V4Dim.TituloAContenido))
                V4CategoriasParaBuscar(V4BuscarLogica.CATEGORIAS) { nombre -> onSugerencia(nombre) }
            }
        }
    }
    if (proximos.isNotEmpty()) {
        item(key = "proximos-t") { V4Seccion("Próximos eventos", Modifier.padding(horizontal = V4Dim.Pad)) }
        cuadricula(proximos.take(8), "p", porRenglon, guardados, onAbrir, onGuardar)
    } else {
        // Cuatro estados distintos, no una sola pantalla de barras grises: cargando (esqueleto), falla con su causa y «Reintentar»,
        // sin señal, y vacío de verdad (A6-COMP-01).
        item(key = "sin-proximos") {
            when (estadoDeProximos(catalogoCargando, catalogoError)) {
                EstadoProximos.CARGANDO -> V4EsqueletoDeResultados()
                EstadoProximos.FALLA -> V4Estado(
                    glifo = if (catalogoCausa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                    titulo = when (catalogoCausa) {
                        CausaDeFalla.SIN_SENAL -> "Sin señal"
                        CausaDeFalla.SESION -> "Tu sesión venció"
                        else -> "No pudimos cargar los eventos"
                    },
                    detalle = detalleDeError(catalogoError),
                    boton = "Reintentar",
                    onBoton = onReintentarCatalogo,
                    tono = if (catalogoCausa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                )
                EstadoProximos.VACIO -> V4Estado(
                    glifo = V4Gl.CalendarFill,
                    titulo = "Aún no hay próximos eventos",
                    detalle = "Cuando se publique uno, aparece aquí. También puedes buscar por nombre, artista o ciudad.",
                )
            }
        }
    }
}

/** Los eventos en cuadrícula, con la misma tarjeta de Inicio. */
private fun LazyListScope.cuadricula(
    eventos: List<EventoCard>,
    clave: String,
    porRenglon: Int,
    guardados: Set<String>,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
) {
    items(eventos.chunked(porRenglon), key = { "$clave-" + it.first().id }) { renglon ->
        V4RenglonDeCarteles(renglon, porRenglon) { e, m ->
            V4TarjetaDeCartel(e, guardado = e.id in guardados, onClick = { onAbrir(e) }, onGuardar = { onGuardar(e) }, modifier = m, alto = 212.dp)
        }
    }
}

/** Con resultados: lo que se buscó y cuántos hay, las tarjetas (los agotados al final) y, si son pocos, un carril de lo que sigue. */
private fun LazyListScope.conResultados(
    estado: BuscarState,
    porRenglon: Int,
    filtros: FiltrosBusqueda,
    filtrados: List<EventoCard>,
    relleno: List<EventoCard>,
    guardados: Set<String>,
    onQuitarFiltros: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
) {
    if (filtrados.isEmpty()) {
        item(key = "sin-filtro") {
            V4Estado(
                glifo = V4Gl.LupaFill,
                titulo = "Ningún resultado cumple los filtros",
                modulo = "buscar",
                detalle = "Hay ${estado.resultados.size} para «${estado.consulta.trim()}» sin filtrar.",
                boton = if (filtros.activos > 0) "Quitar filtros" else null,
                onBoton = if (filtros.activos > 0) onQuitarFiltros else null,
            )
        }
    } else {
        item(key = "cuenta") {
            V4CabeceraDeResultados(V4BuscarLogica.tituloResultados(estado.consulta), V4BuscarLogica.textoResultados(filtrados.size))
        }
        cuadricula(filtrados, "r", porRenglon, guardados, onAbrir, onGuardar)
    }
    // Con pocos resultados la pantalla no se queda en blanco: lo que sigue.
    if (filtrados.size < MINIMO_PARA_NO_RELLENAR && relleno.isNotEmpty()) {
        item(key = "relleno-t") { V4Seccion("También te puede gustar", Modifier.padding(horizontal = V4Dim.Pad)) }
        cuadricula(relleno.take(4), "g", porRenglon, guardados, onAbrir, onGuardar)
    }
}

/** Nada exacto, pero el buscador sí encontró parecidos. */
private fun LazyListScope.soloParecidos(
    estado: BuscarState,
    porRenglon: Int,
    guardados: Set<String>,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
) {
    item(key = "nada-exacto") {
        V4Estado(
            glifo = V4Gl.LupaFill,
            titulo = V4BuscarLogica.mensajeSoloParecidos(estado.consulta),
            detalle = "Quizá te interesen estos.",
        )
    }
    cuadricula(estado.parecidos, "a", porRenglon, guardados, onAbrir, onGuardar)
}

/** Se buscó y no hay nada: lo dice, ofrece búsquedas populares y los próximos eventos para seguir. */
private fun LazyListScope.sinNada(
    estado: BuscarState,
    porRenglon: Int,
    relleno: List<EventoCard>,
    guardados: Set<String>,
    onSugerencia: (String) -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
) {
    item(key = "no-hay") {
        V4Estado(
            glifo = V4Gl.LupaFill,
            titulo = V4BuscarLogica.mensajeSinResultados(estado.consulta),
            detalle = "Revisa cómo está escrito o prueba con la ciudad o el tipo de evento.",
        )
    }
    if (relleno.isNotEmpty()) {
        item(key = "no-hay-pop") {
            Column {
                V4Seccion("Búsquedas populares", Modifier.padding(horizontal = V4Dim.Pad))
                Spacer(Modifier.height(V4Dim.TituloAContenido))
                V4Populares(V4BuscarLogica.POPULARES + V4BuscarLogica.EJEMPLOS, onSugerencia)
            }
        }
        item(key = "no-hay-prox") { V4Seccion("Próximos eventos", Modifier.padding(horizontal = V4Dim.Pad)) }
        cuadricula(relleno.take(4), "n", porRenglon, guardados, onAbrir, onGuardar)
    }
}

/* ── Piezas ── */

/**
 * El campo: pastilla blanca de 52 dp con lupa, el texto (o su ejemplo), la × que borra y el micrófono. Con el teclado, el filo
 * pasa a champaña y «Cancelar» (una palabra, no una equis) vacía el campo y cierra el teclado.
 */
@Composable
private fun V4CampoDeBusqueda(
    texto: String,
    onTexto: (String) -> Unit,
    onEnviar: () -> Unit,
    onBorrar: () -> Unit,
    onDictar: () -> Unit,
    foco: FocusRequester,
    enfocado: Boolean,
    onEnfoque: (Boolean) -> Unit,
    onCancelar: () -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier
                .weight(1f)
                .heightIn(min = 52.dp)
                .v4Sombra(1, forma)
                .clip(forma)
                .background(c.card)
                .border(
                    width = if (enfocado) 1.5.dp else 1.dp,
                    color = if (enfocado) c.goldText else if (c.oscuro) c.line else Color.Transparent,
                    shape = forma,
                )
                .padding(start = 16.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4Icono(V4Gl.LupaRegular, c.tx2, tam = 22.dp)
            Spacer(Modifier.width(12.dp))
            Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                if (texto.isEmpty()) {
                    // Con letra grande la frase completa no cabe en una línea: se queda con lo esencial en vez de cortarse en «arti…».
                    Text(if (letraGrande()) V4BuscarLogica.PLACEHOLDER_CORTO else V4BuscarLogica.PLACEHOLDER, color = c.tx3, style = V4Letra.Body, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                BasicTextField(
                    value = texto,
                    onValueChange = onTexto,
                    singleLine = true,
                    textStyle = V4Letra.Body.copy(color = c.tx),
                    cursorBrush = SolidColor(c.goldText),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { onEnviar() }),
                    modifier = Modifier.fillMaxWidth().focusRequester(foco).onFocusChanged { onEnfoque(it.isFocused) },
                )
            }
            if (texto.isNotEmpty()) {
                Box(
                    Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClickLabel = "Borrar lo escrito", onClick = onBorrar),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.size(24.dp).clip(CircleShape).background(c.tx2), contentAlignment = Alignment.Center) {
                        V4Icono(V4Gl.X, c.card, tam = 12.dp, descripcion = "Borrar lo escrito")
                    }
                }
            }
            Box(
                Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClickLabel = "Buscar con la voz", onClick = onDictar),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Ph.Microphone, contentDescription = "Buscar con la voz", tint = c.tx2, modifier = Modifier.size(22.dp))
            }
        }
        if (enfocado) {
            Box(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(role = Role.Button, onClick = onCancelar)
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text("Cancelar", color = c.goldText, style = V4Letra.Body, maxLines = 1)
            }
        }
    }
}

/** Una frase que se toca para buscar: lo reciente, con su reloj y la flecha que la sube al campo. */
@Composable
private fun V4FraseTocable(
    texto: String,
    glifo: Int,
    conLinea: Boolean,
    onClick: () -> Unit,
    onSubir: (() -> Unit)? = null,
) {
    val c = LocalV4.current
    Column(Modifier.fillMaxWidth()) {
        if (conLinea) V4Linea(Modifier.padding(start = 24.dp + 16.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 52.dp)
                .clickable(role = Role.Button, onClickLabel = "Buscar «$texto»", onClick = onClick),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4Icono(glifo, c.tx3, tam = 24.dp)
            Spacer(Modifier.width(16.dp))
            Text(texto, color = c.tx, style = V4Letra.Body, modifier = Modifier.weight(1f).padding(vertical = 12.dp))
            if (onSubir != null) {
                Box(
                    Modifier
                        .size(V4Dim.Tap)
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClickLabel = "Poner «$texto» en el campo", onClick = onSubir),
                    contentAlignment = Alignment.Center,
                ) {
                    V4Icono(V4Gl.ArrowUpLeft, c.tx3, tam = 20.dp, descripcion = "Poner «$texto» en el campo")
                }
            }
        }
    }
}

/** Búsquedas populares y frases completas, en pastillas que se deslizan de lado. */
@Composable
private fun V4Populares(populares: List<String>, onElegir: (String) -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val corre = rememberLazyListState()
    LazyRow(Modifier.v4OrillasDeFila(corre), corre, contentPadding = PaddingValues(horizontal = V4Dim.Pad), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(populares, key = { it }) { texto ->
            Box(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(forma)
                    .background(c.card)
                    .border(1.dp, c.line, forma)
                    .clickable(role = Role.Button, onClickLabel = "Buscar $texto") { onElegir(texto) }
                    .padding(horizontal = 18.dp),
                contentAlignment = Alignment.Center,
            ) { Text(texto, color = c.tx, style = V4Letra.LabelStrong, maxLines = 1) }
        }
    }
}

/** «Busca por categoría»: una fila de íconos de color que se desliza de lado; tocar uno busca esa categoría. */
@Composable
private fun V4CategoriasParaBuscar(ids: List<String>, onElegir: (String) -> Unit) {
    val c = LocalV4.current
    val corre = rememberLazyListState()
    LazyRow(
        Modifier.v4OrillasDeFila(corre),
        corre,
        contentPadding = PaddingValues(horizontal = V4Dim.Pad),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(ids, key = { it }) { id ->
            val m = V4Mod.de(id)
            Column(
                Modifier
                    // El mosaico crece con el nombre (con letra grande «Festivales» no cabe en 76 dp): la fila se desliza de lado.
                    .widthIn(min = 76.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(role = Role.Button, onClickLabel = "Buscar ${m.nombre}") { onElegir(m.nombre) }
                    .padding(vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                // El cuadro del ícono ocupa ~83 % del lienzo: un lienzo de 78 dp da un cuadro de unos 64 dp.
                Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
                    V4IconoModulo(id, modifier = Modifier.requiredSize(78.dp), tam = 78.dp)
                }
                Text(m.nombre, color = c.tx, style = V4Letra.Label, maxLines = 1, softWrap = false, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 4.dp))
            }
        }
    }
}

/** Lo que se buscó y cuántos hay, en una línea; con letra grande el título pasa a dos renglones y nada se corta. */
@Composable
private fun V4CabeceraDeResultados(titulo: String, cuantos: String) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad), verticalAlignment = Alignment.Top) {
        Text(
            titulo,
            color = c.tx,
            style = V4Letra.Strong,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        Spacer(Modifier.width(12.dp))
        Text(cuantos, color = c.tx3, style = V4Letra.Body, maxLines = 1)
    }
}

/** Un chip de filtro o de lo que entendió la búsqueda: champaña suave con la × (tocarlo lo quita). */
@Composable
private fun V4ChipQuitableDeBusqueda(texto: String, onQuitar: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        Modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(if (c.oscuro) V4Oro.C300.copy(alpha = 0.16f) else V4Oro.C100)
            .clickable(role = Role.Button, onClickLabel = "Quitar $texto", onClick = onQuitar)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(texto, color = c.goldText, style = V4Letra.Body, maxLines = 1)
        Spacer(Modifier.width(8.dp))
        V4Icono(V4Gl.X, c.goldText, tam = 14.dp)
    }
}

/**
 * «Filtros · N» (tinta) y, a su lado, cada filtro puesto y cada cosa que la búsqueda entendió, con su ×. Se desliza de lado cuando
 * no caben. Con más de un chip aparece «Quitar todo».
 */
@Composable
private fun V4BarraDeFiltros(
    cantidad: Int,
    puestos: List<V4BuscarLogica.FiltroPuesto>,
    entendidos: List<String>,
    onQuitarPuesto: (String) -> Unit,
    onQuitarEntendido: (String) -> Unit,
    onAbrir: () -> Unit,
    onQuitarTodo: () -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val corre = rememberLazyListState()
    LazyRow(
        Modifier.v4OrillasDeFila(corre),
        corre,
        contentPadding = PaddingValues(horizontal = V4Dim.Pad),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        item(key = "filtros") {
            Row(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(forma)
                    .background(c.ink)
                    .clickable(role = Role.Button, onClickLabel = "Abrir los filtros", onClick = onAbrir)
                    .padding(horizontal = 20.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4Icono(V4Gl.SlidersHorizontalFill, c.onInk, tam = 20.dp)
                Spacer(Modifier.width(8.dp))
                Text(V4BuscarLogica.textoFiltros(cantidad), color = c.onInk, style = V4Letra.Strong, maxLines = 1)
            }
        }
        items(puestos, key = { "f-" + it.clave }) { f -> V4ChipQuitableDeBusqueda(f.texto) { onQuitarPuesto(f.clave) } }
        items(entendidos, key = { "e-$it" }) { texto -> V4ChipQuitableDeBusqueda(texto) { onQuitarEntendido(texto) } }
        if (puestos.size + entendidos.size > 1) {
            item(key = "todo") {
                Text(
                    "Quitar todo",
                    color = c.goldText,
                    style = V4Letra.Label,
                    maxLines = 1,
                    modifier = Modifier
                        .heightIn(min = V4Dim.Tap)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(role = Role.Button, onClickLabel = "Quitar todos los filtros", onClick = onQuitarTodo)
                        .padding(horizontal = 8.dp, vertical = 14.dp),
                )
            }
        }
    }
}

/** Los carteles en gris que respiran mientras llega la búsqueda, del mismo tamaño que los reales. */
@Composable
private fun V4EsqueletoDeResultados() {
    val porRenglon = v4CartelesPorRenglon()
    Column(verticalArrangement = Arrangement.spacedBy(28.dp)) {
        repeat(2) {
            V4RenglonDeCarteles(List(porRenglon) { it }, porRenglon) { _, m -> V4Esqueleto(m.height(280.dp), radio = 26.dp) }
        }
    }
}

/* ── Hoja de filtros ── */

/**
 * «Filtros»: fecha, precio y ciudad como fichas, «Limpiar» arriba y, abajo, «Ver N resultados». Lo elegido se aplica solo al tocar
 * el botón; cerrar la hoja lo descarta.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4HojaDeFiltros(
    inicial: FiltrosBusqueda,
    ciudades: List<String>,
    cuantos: (FiltrosBusqueda) -> Int,
    onAplicar: (FiltrosBusqueda) -> Unit,
    onCerrar: () -> Unit,
) {
    val c = LocalV4.current
    var f by remember { mutableStateOf(inicial) }
    V4HojaModal(onCerrar = onCerrar) {
        Row(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 12.dp).heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
            Text(
                "Filtros",
                color = c.tx,
                style = V4Letra.Title.copy(fontSize = 26.sp, lineHeight = 30.sp),
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            if (f.activos > 0) {
                Text(
                    "Limpiar",
                    color = c.goldText,
                    style = V4Letra.Strong,
                    modifier = Modifier
                        .heightIn(min = V4Dim.Tap)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(role = Role.Button, onClickLabel = "Quitar todos los filtros") { f = FiltrosBusqueda() }
                        .padding(horizontal = 8.dp, vertical = 12.dp),
                )
            }
        }
        Column(
            Modifier.weight(1f, fill = false).v4Desplazable(fondo = c.card),
            verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
        ) {
            V4GrupoDeFichas("Fecha") {
                FiltroFecha.entries.forEach { opcion ->
                    V4Chip(opcion.etiqueta, f.fecha == opcion, { f = f.copy(fecha = opcion) }, Modifier.heightIn(min = V4Dim.Tap))
                }
            }
            V4GrupoDeFichas("Precio") {
                FiltroPrecio.entries.forEach { opcion ->
                    V4Chip(opcion.etiqueta, f.precio == opcion, { f = f.copy(precio = opcion) }, Modifier.heightIn(min = V4Dim.Tap))
                }
            }
            if (ciudades.isNotEmpty()) {
                V4GrupoDeFichas("Ciudad") {
                    V4Chip("Todas las ciudades", f.ciudad == null, { f = f.copy(ciudad = null) }, Modifier.heightIn(min = V4Dim.Tap))
                    ciudades.forEach { ciudad ->
                        V4Chip(ciudad, mismaCiudad(ciudad, f.ciudad), { f = f.copy(ciudad = ciudad) }, Modifier.heightIn(min = V4Dim.Tap))
                    }
                }
            }
        }
        V4Boton(
            V4BuscarLogica.textoVerResultados(cuantos(f)),
            { onAplicar(f) },
            Modifier.padding(top = 20.dp),
        )
    }
}

/** Un grupo de fichas de la hoja: su título y las fichas en renglones que se acomodan. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4GrupoDeFichas(titulo: String, fichas: @Composable () -> Unit) {
    Column {
        V4Seccion(titulo)
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) { fichas() }
    }
}
