package mx.boletera.mobile.ui.comprador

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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.detalleDeError
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum

/**
 * Inicio del comprador (maqueta 01, aprobada el 20-12-2026): arriba la ciudad y la lupa; un solo evento principal (la foto
 * aparte y el texto debajo, con UN botón dorado «Ver boletos»); las fichas de filtro (Todo, Esta semana, categorías y
 * Guardados) y una lista plana de eventos. Sin carruseles ni pósters recortados.
 *
 * Lo que dejó de verse queda a un toque: «Tus guardados» es la ficha «Guardados», «Ver todo» es Buscar (la lupa) y el
 * atajo «Tu boleto de hoy» sigue arriba del evento principal. Con el teléfono horizontal: el evento principal a la
 * izquierda y las fichas con la lista a la derecha.
 *
 * `nombre`, `correo`, `onDictado`, `onPerfil` y `onVerGuardados` se conservan en la firma por compatibilidad con quien
 * llama; ya no se pintan (Perfil vive en la barra y Guardados es una ficha).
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
    /** Antes abría la lista completa desde «Tus guardados»; ahora la ficha «Guardados» filtra aquí mismo. */
    onVerGuardados: (() -> Unit)? = null,
    /** El corazón vive en la ficha del evento; se conserva en la firma. */
    onGuardar: (EventoCard) -> Unit = {},
    /** El error fue falta de señal (y no un error del servidor): el título lo dice. */
    sinSenal: Boolean = false,
) {
    // null = Todo; «semana»; «guardados»; o una categoría (MUSIC…). Una sola ficha activa a la vez.
    var seleccion by rememberSaveable { mutableStateOf<String?>(null) }
    var verCiudades by remember { mutableStateOf(false) }

    val enCiudad = remember(eventos, ciudad) { filtrar(eventos, FiltroInicio(ciudad = ciudad), ahora) }
    val categorias = remember(enCiudad) { Categorias.presentes(enCiudad) }
    val delGuardado = remember(enCiudad, guardados) { enCiudad.filter { it.id in guardados } }
    // Si la ciudad cambia y la ficha elegida ya no existe ahí, se suelta.
    val seleccionActiva = seleccion?.takeIf { s ->
        s == SEMANA || (s == GUARDADOS && delGuardado.isNotEmpty()) || categorias.any { it.equals(s, ignoreCase = true) }
    }
    val filtro = FiltroInicio(
        ciudad = ciudad,
        estaSemana = seleccionActiva == SEMANA,
        categoria = seleccionActiva?.takeIf { it != SEMANA && it != GUARDADOS },
    )
    val principal = remember(enCiudad) { elegirDestacados(enCiudad, 1).firstOrNull() }
    val filtrados = remember(eventos, filtro, ahora) { filtrar(eventos, filtro, ahora) }
    // El evento principal ya está arriba: no se repite en la lista.
    val lista = remember(filtrados, delGuardado, seleccionActiva, principal) {
        (if (seleccionActiva == GUARDADOS) delGuardado else filtrados).filter { it.id != principal?.id }
    }

    // Lo que va debajo del evento principal: fichas, lista y estados. Igual en vertical y en horizontal.
    val abajo: LazyListScope.(Int) -> Unit = { columnas ->
        when {
            cargando && eventos.isEmpty() -> item(key = "esqueleto") {
                EsqueletoFilas(4, Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.M))
            }
            error != null && eventos.isEmpty() -> item(key = "error") {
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
            eventos.isEmpty() -> item(key = "vacio") {
                MensajeEstado(
                    titulo = "Todavía no hay eventos",
                    detalle = "Cuando se publique la cartelera la verás aquí. Vuelve en un momento.",
                    modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
                    boton = "Actualizar",
                    onBoton = onReintentar,
                )
            }
            else -> {
                item(key = "fichas") {
                    Fichas(
                        seleccion = seleccionActiva,
                        categorias = categorias,
                        hayGuardados = delGuardado.isNotEmpty(),
                        onElegir = { clave -> seleccion = if (seleccionActiva.equals(clave, true)) null else clave },
                        onTodo = { seleccion = null },
                    )
                }
                if (lista.isEmpty()) {
                    if (seleccionActiva != null) item(key = "nada") {
                        MensajeEstado(
                            titulo = "Nada más por aquí",
                            detalle = detalleSinEventos(seleccionActiva, ciudad),
                            modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
                            boton = "Quitar filtros",
                            onBoton = { seleccion = null },
                        )
                    }
                } else {
                    // Una columna en teléfono; dos o tres en tableta: las filas no se estiran a 700 dp.
                    filasEnColumnas(lista, columnas, clave = { it.id }, prefijo = "e", separacion = Esp.L, aireVertical = 0.dp) { e ->
                        FilaPlana(e, conLinea = lista.indexOf(e) >= columnas) { onAbrirEvento(e) }
                    }
                }
            }
        }
    }

    // Lo que va arriba: la barra, el atajo del día y el evento principal (o su esqueleto).
    val arribaDeTodo: LazyListScope.() -> Unit = {
        item(key = "barra") { BarraDeInicio(ciudad, onCiudad = { verCiudades = true }, onBuscar = onBuscar) }
        if (boletosHoy.isNotEmpty()) item(key = "hoy") { TarjetaBoletoHoy(boletosHoy, onAbrirBoleto) }
        if (cargando && eventos.isEmpty()) {
            item(key = "principal-esqueleto") {
                CajaEsqueleto(Modifier.padding(horizontal = Adaptable.Margen).fillMaxWidth().height(340.dp), radio = BtRadio.Lg)
            }
        } else if (principal != null) {
            item(key = "principal") {
                EventoPrincipal(principal, ahora, onClick = { onAbrirEvento(principal) }, modifier = Modifier.padding(horizontal = Adaptable.Margen))
            }
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        // El ancho decide el diseño, no solo la orientación: la tableta vertical también reparte en columnas.
        val anchoUtil = minOf(maxWidth, Adaptable.AnchoContenido)
        val dosPaneles = Adaptable.dosPaneles(maxWidth.value, maxHeight.value)
        val arriba = with(LocalDensity.current) { WindowInsets.statusBars.getTop(this).toDp() }
        ContenidoCentrado {
            if (dosPaneles) {
                Row(Modifier.fillMaxSize()) {
                    LazyColumn(
                        Modifier.weight(0.46f).fillMaxHeight(),
                        contentPadding = PaddingValues(top = arriba, bottom = Esp.L),
                    ) { arribaDeTodo() }
                    val columnas = Adaptable.columnasLista((anchoUtil * 0.54f).value)
                    LazyColumn(
                        Modifier.weight(0.54f).fillMaxHeight(),
                        contentPadding = PaddingValues(top = arriba + Esp.S, bottom = Esp.L),
                    ) { abajo(columnas) }
                }
            } else {
                val columnas = Adaptable.columnasLista(anchoUtil.value)
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = arriba, bottom = Esp.L)) {
                    arribaDeTodo()
                    abajo(columnas)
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
private const val GUARDADOS = "guardados"

private fun detalleSinEventos(seleccion: String, ciudad: String?): String = buildString {
    append("No hay más eventos")
    when (seleccion) {
        SEMANA -> append(" esta semana")
        GUARDADOS -> append(" guardados")
        else -> append(" de ${Categorias.etiqueta(seleccion).lowercase()}")
    }
    if (ciudad != null) append(" en $ciudad")
    append(". Prueba con otra ficha.")
}

/* ── Barra: ciudad y lupa ── */

/** La ciudad (toca para cambiarla) y la lupa que abre Buscar: lo único fijo arriba. 48 dp de zona táctil. */
@Composable
private fun BarraDeInicio(ciudad: String?, onCiudad: () -> Unit, onBuscar: () -> Unit) {
    val bt = LocalBt.current
    Row(
        Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Row(
            Modifier
                .weight(1f)
                .heightIn(min = Alto.Toque)
                .clip(RoundedCornerShape(BtRadio.Pill))
                .clickable(role = Role.Button, onClickLabel = "Elegir ciudad", onClick = onCiudad),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                ciudad ?: "Todas las ciudades",
                color = bt.text1,
                style = BtLetra.Subhead.estilo,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).semantics { heading() },
            )
            Spacer(Modifier.width(Esp.Mini))
            Icon(Ph.CaretDown, contentDescription = null, tint = bt.text2, modifier = Modifier.size(20.dp))
        }
        Box(
            Modifier
                .size(Alto.Toque)
                .clip(CircleShape)
                .background(bt.surface2)
                .border(1.dp, bt.line, CircleShape)
                .clickable(role = Role.Button, onClickLabel = "Buscar eventos", onClick = onBuscar),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Ph.MagnifyingGlass, contentDescription = "Buscar eventos", tint = bt.text1, modifier = Modifier.size(22.dp))
        }
    }
}

/* ── Evento principal: la foto aparte y el texto debajo ── */

/** «HOY · 8:00 P. M.», «MAÑANA · 8:00 P. M.» o «SÁB 26 DIC · 8:00 P. M.»; con aviso de venta o agotado va delante. */
internal fun sobretituloDeEvento(e: EventoCard, ahora: Long): String {
    val urgencia = etiquetaUrgencia(e, ahora)
    val hora = horaConZona(e.inicio, e.zonaHoraria)
    val palabra = urgencia?.substringBefore(' ')?.takeIf { it == "Hoy" || it == "Mañana" }
    val aviso = urgencia?.takeIf { palabra == null && it != "Esta semana" }
    val partes = if (palabra != null) listOf(palabra, hora) else listOf(aviso, diaLargo(e.inicio, e.zonaHoraria), hora)
    return partes.filter { !it.isNullOrBlank() }.joinToString(" · ").uppercase()
}

@Composable
private fun EventoPrincipal(e: EventoCard, ahora: Long, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Lg)
    val grande = letraGrande()
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    val cuando = sobretituloDeEvento(e, ahora)
    val lugar = listOfNotNull(
        lugarDeTarjeta(e),
        e.ciudad?.takeIf { c -> c.isNotBlank() && e.fechas <= 1 && e.recinto?.contains(c, ignoreCase = true) != true },
    ).joinToString(" · ")
    val textoBoton = if (e.agotado) "Ver evento" else "Ver boletos"
    val precioBloque: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            if (e.agotado) {
                Text("Agotado", color = bt.warn, style = BtLetra.BodyStrong.estilo)
            } else e.precioDesde?.let {
                Text("desde", color = bt.text2, style = BtLetra.Caption.estilo)
                Text(precio(it), color = bt.text1, style = BtLetra.Figure.estilo.tnum(), maxLines = 2)
            }
        }
    }
    Column(
        modifier
            .fillMaxWidth()
            .clip(forma)
            .background(bt.surface1)
            .border(1.dp, bt.hairline, forma)
            .clickable(role = Role.Button, onClickLabel = "Ver el evento", onClick = onClick),
    ) {
        // La foto va entera y aparte: nada de letra encima de ella.
        CartelEvento(e.imagen, tinta, Modifier.fillMaxWidth().aspectRatio(2.05f), anchoPx = 1000, titulo = e.titulo)
        Column(Modifier.fillMaxWidth().padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            if (cuando.isNotEmpty()) Text(cuando, color = bt.goldText, style = BtLetra.Overline.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                e.titulo.uppercase(),
                color = bt.text1,
                style = BtLetra.Hero.estilo,
                maxLines = if (grande) 4 else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            if (lugar.isNotEmpty()) Text(lugar, color = bt.text2, style = BtLetra.Callout.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (grande) {
                precioBloque(Modifier.fillMaxWidth().padding(top = Esp.S))
                BotonBT(textoBoton, onClick, Modifier.padding(top = Esp.Mini))
            } else {
                Row(Modifier.fillMaxWidth().padding(top = Esp.S), verticalAlignment = Alignment.Bottom) {
                    precioBloque(Modifier.weight(1f))
                    BotonBT(textoBoton, onClick, anchoCompleto = false, modifier = Modifier.widthIn(min = 148.dp))
                }
            }
        }
    }
}

/* ── Fichas de filtro y lista plana ── */

@Composable
private fun Fichas(seleccion: String?, categorias: List<String>, hayGuardados: Boolean, onElegir: (String) -> Unit, onTodo: () -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = Adaptable.Margen),
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
        modifier = Modifier.padding(top = Esp.M),
    ) {
        item { ChipBT("Todo", seleccion == null, onTodo) }
        item { ChipBT("Esta semana", seleccion == SEMANA, { onElegir(SEMANA) }) }
        items(categorias, key = { it }) { clave ->
            ChipBT(Categorias.etiqueta(clave), seleccion.equals(clave, ignoreCase = true), { onElegir(clave) })
        }
        if (hayGuardados) item { ChipBT("Guardados", seleccion == GUARDADOS, { onElegir(GUARDADOS) }) }
    }
}

/** Una fila de la lista: foto cuadrada, título, «Vie 25 dic · Arena Monterrey» y «desde $480.00» a la derecha; una sola capa con línea de 1 px. */
@Composable
private fun FilaPlana(e: EventoCard, conLinea: Boolean, onClick: () -> Unit) {
    val bt = LocalBt.current
    val grande = letraGrande()
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    val sub = listOfNotNull(diaLargo(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() }, lugarDeTarjeta(e)).joinToString(" · ")
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick),
    ) {
        if (conLinea) Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(vertical = Esp.S + Esp.Mini),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CartelEvento(e.imagen, tinta, Modifier.size(56.dp).clip(RoundedCornerShape(BtRadio.Sm)), anchoPx = 240)
            Spacer(Modifier.width(Esp.M - Esp.Mini))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini / 2)) {
                Text(e.titulo, color = bt.text1, style = BtLetra.BodyStrong.estilo, maxLines = if (grande) 3 else 2, overflow = TextOverflow.Ellipsis)
                if (sub.isNotEmpty()) Text(sub, color = bt.text2, style = BtLetra.Callout.estilo, maxLines = if (grande) 3 else 2, overflow = TextOverflow.Ellipsis)
                // Con letra grande el precio baja debajo del texto: no aprieta el título a una columna angosta.
                if (grande) PrecioDeFila(e, Alignment.Start)
            }
            if (!grande) {
                Spacer(Modifier.width(Esp.S + Esp.Mini))
                PrecioDeFila(e, Alignment.End)
            }
        }
    }
}

@Composable
private fun PrecioDeFila(e: EventoCard, alineacion: Alignment.Horizontal) {
    val bt = LocalBt.current
    Column(horizontalAlignment = alineacion) {
        if (e.agotado) {
            Text("Agotado", color = bt.warn, style = BtLetra.BodyStrong.estilo, maxLines = 1)
        } else e.precioDesde?.let {
            Text("desde", color = bt.text2, style = BtLetra.Caption.estilo, maxLines = 1)
            Text(precio(it), color = bt.text1, style = BtLetra.BodyStrong.estilo.tnum(), maxLines = 1)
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
        horaConZona(ev.startsAt, ev.timezone).takeIf { it.isNotEmpty() },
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
