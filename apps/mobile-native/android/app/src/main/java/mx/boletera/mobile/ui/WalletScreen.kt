package mx.boletera.mobile.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.graphics.drawscope.inset
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.avisoDeCopias
import mx.boletera.mobile.data.conPunto
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BoletoDeEvento
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.GrupoBoletos
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.Segmentado
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.agruparBoletos
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.etiquetaBoleto
import mx.boletera.mobile.ui.comprador.filasEnColumnas
import mx.boletera.mobile.ui.comprador.recintoCorto
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum

private val FondoTarjeta = MedidasComprador.FondoTarjeta

/**
 * Boletos (maqueta del comprador, ronda 2 del capataz n.º 50 a 53): un grupo por evento con una fila por
 * boleto (con su número corto) y «Mostrar QR»; Próximos y Pasados; deslizar hacia abajo para actualizar;
 * y «¿Compraste sin cuenta?» como tarjeta discreta al final. Sin señal, los boletos guardados siguen
 * funcionando y la pantalla lo dice.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WalletScreen(
    estado: EstadoCartera,
    visual: (eventId: String) -> VisualEvento,
    ahora: Long,
    onAgregarOrden: (String) -> Unit,
    onAbrirBoleto: (Wallet, WalletTicket) -> Unit,
    onRefrescar: () -> Unit,
    onOlvidar: (String) -> Unit,
    onReenviar: (Wallet) -> Unit,
    onVerCartelera: () -> Unit,
) {
    var agregando by remember { mutableStateOf(false) }
    var segmento by rememberSaveable { mutableIntStateOf(0) }
    var refrescando by remember { mutableStateOf(false) }
    LaunchedEffect(estado.cargando) { if (!estado.cargando) refrescando = false }
    LaunchedEffect(refrescando) { if (refrescando) { delay(8000); refrescando = false } }

    // Un boleto puede venir de la cuenta y de una orden guardada: se muestra una sola vez, agrupado por evento.
    val grupos = remember(estado.carteras, ahora) { agruparBoletos(estado.carteras, ahora) }
    val proximos = remember(grupos) { grupos.filter { !it.pasado } }
    val pasados = remember(grupos) { grupos.filter { it.pasado } }
    val visibles = if (segmento == 0) proximos else pasados
    val hayBoletos = grupos.isNotEmpty()

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo), contentAlignment = Alignment.TopCenter) {
        // Mismo margen y mismo tope de ancho que Inicio y Buscar; en tableta los eventos van en dos o tres columnas.
        val columnas = Adaptable.columnasLista(minOf(maxWidth, Adaptable.AnchoContenido).value)
        val pantallaBaja = maxHeight < 480.dp
        Column(Modifier.widthIn(max = Adaptable.AnchoContenido).fillMaxSize()) {
            BarraTitulo("Boletos", compacto = pantallaBaja)
            if (!estado.sincronizada && hayBoletos) AvisoDeCopias(estado.causa, onRefrescar)
            if (hayBoletos) {
                Segmentado(
                    listOf("Próximos", "Pasados"),
                    segmento,
                    { segmento = it },
                    Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
                )
            }
            PullToRefreshBox(
                isRefreshing = refrescando,
                onRefresh = { refrescando = true; onRefrescar() },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = Adaptable.Margen, end = Adaptable.Margen, top = Esp.Mini, bottom = Esp.L),
                    verticalArrangement = Arrangement.spacedBy(Esp.M),
                ) {
                    estado.error?.let {
                        item(key = "error") {
                            val tituloError = when {
                                estado.causa == CausaDeFalla.SIN_SENAL -> "Sin señal"
                                estado.causa == CausaDeFalla.SESION -> "Tu sesión venció"
                                hayBoletos -> "No pudimos actualizar"
                                else -> "No pudimos cargar tus boletos"
                            }
                            MensajeEstado(
                                titulo = tituloError,
                                detalle = detalleSinRepetirTitulo(tituloError, conPunto(it)) +
                                    if (hayBoletos) " Tus boletos guardados siguen funcionando." else "",
                                boton = "Reintentar",
                                onBoton = onRefrescar,
                            )
                        }
                    }
                    estado.aviso?.let { item(key = "aviso") { Text(it, style = Tipo.Secundario, color = Marca.Aviso) } }

                    when {
                        !hayBoletos && estado.cargando -> item(key = "cargando") { EsqueletoFilas(3) }
                        // Con falla y sin copias en el teléfono no sabemos si hay boletos: decir «Aún no tienes boletos» contradecía
                        // la tarjeta de arriba. Solo el error y su «Reintentar» (A6-COMP-09).
                        !hayBoletos && estado.error != null -> Unit
                        !hayBoletos -> item(key = "sin") { SinBoletos(onVerCartelera) }
                        visibles.isEmpty() -> item(key = "vacio") {
                            if (segmento == 0) {
                                MensajeEstado(
                                    titulo = "No tienes eventos próximos",
                                    detalle = "Tus boletos de eventos que ya pasaron están en «Pasados».",
                                    boton = "Ver cartelera",
                                    onBoton = onVerCartelera,
                                )
                            } else {
                                MensajeEstado(titulo = "Todavía no hay boletos pasados", detalle = "Cuando termine un evento suyo, lo verás aquí.")
                            }
                        }
                        else -> filasEnColumnas(
                            visibles, columnas,
                            clave = { (if (it.pasado) "a-" else "p-") + it.evento.id },
                            prefijo = "grupo", separacion = Esp.M, margen = 0.dp, aireVertical = 0.dp,
                        ) { g ->
                            GrupoDeBoletos(
                                grupo = g,
                                visual = visual(g.evento.id),
                                onAbrir = { b -> onAbrirBoleto(b.cartera, b.boleto) },
                                onReenviar = { onReenviar(g.boletos.first().cartera) },
                                onOlvidar = { onOlvidar(g.boletos.first().cartera.publicId) },
                            )
                        }
                    }

                    item(key = "sin-cuenta") { TarjetaSinCuenta { agregando = true } }
                }
            }
        }
    }

    if (agregando) {
        ModalBottomSheet(
            onDismissRequest = { agregando = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = FondoTarjeta,
            contentColor = Marca.Tinta,
        ) {
            AgregarOrden(
                cargando = estado.cargando,
                onAgregar = { agregando = false; onAgregarOrden(it) },
            )
        }
    }
}

/**
 * UN solo aviso cuando se muestran las copias guardadas (COMP-A4-02): «Sin señal · tus boletos siguen funcionando» si no hay
 * conexión y «No pudimos actualizar tus boletos» (con «Reintentar») si el servidor falló. Antes un error 500 decía «Sin
 * señal» y repetía el aviso debajo.
 */
@Composable
private fun AvisoDeCopias(causa: CausaDeFalla?, onReintentar: () -> Unit) {
    val c = causa ?: CausaDeFalla.SIN_SENAL
    if (c == CausaDeFalla.SIN_SENAL) {
        BannerSinSenal(avisoDeCopias(c))
    } else {
        BannerSinSenal(avisoDeCopias(c), icono = Icons.Outlined.ErrorOutline, accion = "Reintentar", onAccion = onReintentar)
    }
}

/** El aviso de copias guardadas: la copia guardada abre la puerta igual. */
@Composable
private fun BannerSinSenal(
    texto: String,
    icono: androidx.compose.ui.graphics.vector.ImageVector = Icons.Outlined.CloudOff,
    accion: String? = null,
    onAccion: () -> Unit = {},
) {
    Row(
        Modifier
            .padding(horizontal = Adaptable.Margen, vertical = Esp.S)
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Marca.Aviso.copy(alpha = 0.14f))
            .padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, contentDescription = null, tint = Marca.Aviso, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Text(texto, color = Marca.Tinta, style = Tipo.Secundario, modifier = Modifier.weight(1f, fill = false))
        if (accion != null) {
            Spacer(Modifier.width(Esp.S))
            Text(
                accion,
                color = Marca.DoradoSuave,
                style = Tipo.Secundario.seminegrita(),
                modifier = Modifier.heightIn(min = Alto.Toque).clickable(role = Role.Button, onClick = onAccion).wrapContentHeight(Alignment.CenterVertically),
            )
        }
    }
}

/** Tarjeta discreta con borde punteado y un único enlace dorado. */
@Composable
private fun TarjetaSinCuenta(onClick: () -> Unit) {
    val borde = Marca.TintaSuave.copy(alpha = 0.55f)
    Column(
        Modifier
            .fillMaxWidth()
            .drawBehind {
                // El trazo se centra en el borde: se mete medio grosor para que el punteado no se salga del margen (C-m6).
                val grosor = 1.5.dp.toPx()
                inset(grosor / 2) {
                    drawRoundRect(
                        color = borde,
                        cornerRadius = CornerRadius(16.dp.toPx()),
                        style = Stroke(width = grosor, pathEffect = PathEffect.dashPathEffect(floatArrayOf(10.dp.toPx(), 8.dp.toPx()))),
                    )
                }
            }
            .padding(horizontal = Esp.M + 2.dp, vertical = Esp.S + Esp.Mini + 2.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text("¿Compraste sin cuenta?", color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita())
        Text(
            "Si pagaste como invitado, agrega tus boletos con el código del correo de tu orden.",
            color = Marca.TintaSuave,
            style = Tipo.Secundario,
        )
        Text(
            "Agregar con código de orden",
            modifier = Modifier
                .heightIn(min = Alto.Toque)
                .clickable(role = Role.Button, onClick = onClick)
                .wrapContentHeight(Alignment.CenterVertically),
            color = Marca.DoradoSuave,
            style = Tipo.Secundario.seminegrita(),
        )
    }
}

@Composable
private fun SinBoletos(onVerCartelera: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = Esp.XL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
    ) {
        Box(
            Modifier.size(72.dp).background(Marca.Dorado.copy(alpha = 0.16f), RoundedCornerShape(24.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.ConfirmationNumber, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(34.dp))
        }
        Text("Aún no tienes boletos", style = Tipo.Subtitulo, color = Marca.Tinta, textAlign = TextAlign.Center)
        Text(
            "Cuando compres, tus boletos aparecen aquí. El QR abre la puerta aunque no tengas internet.",
            style = Tipo.Secundario,
            color = Marca.TintaSuave,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(Esp.Mini))
        BotonPrimario("Ver cartelera", onVerCartelera, Modifier.fillMaxWidth())
    }
}

@Composable
private fun AgregarOrden(cargando: Boolean, onAgregar: (String) -> Unit) {
    var texto by remember { mutableStateOf("") }
    Column(
        Modifier.padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XL),
        verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
    ) {
        Text("Agregar con código de orden", color = Marca.Tinta, style = Tipo.Subtitulo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold))
        Text(
            "Si compraste sin cuenta, el código viene en el correo de tu orden. Al agregarlo, el boleto queda en este teléfono.",
            style = Tipo.Secundario,
            color = Marca.TintaSuave,
        )
        // El campo de la base común (Archivo, 56 dp, borde de la piel), no el de Material suelto.
        CampoBT(
            valor = texto,
            onCambio = { texto = it.trim() },
            etiqueta = "Código de orden",
            ayuda = "Ejemplo: BLT-XXXXXX",
            teclado = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Done,
            ),
        )
        BotonPrimario(
            texto = "Añadir",
            onClick = { if (texto.isNotBlank() && !cargando) onAgregar(texto) },
            modifier = Modifier.fillMaxWidth(),
            enabled = texto.isNotBlank(),
            cargando = cargando,
        )
    }
}

/**
 * Un evento, todos sus boletos: arriba el cartel con la fecha y los datos del evento; abajo una fila por
 * boleto («Boleto 1», «Boleto 2»…) y «Mostrar QR». Con letra grande el texto crece hacia abajo: ningún renglón
 * se corta y los botones bajan debajo de lo que explican.
 */
@Composable
private fun GrupoDeBoletos(
    grupo: GrupoBoletos,
    visual: VisualEvento,
    onAbrir: (BoletoDeEvento) -> Unit,
    onReenviar: () -> Unit,
    onOlvidar: () -> Unit,
) {
    val ev = grupo.evento
    val fecha = diaYMes(ev.startsAt)
    var menu by remember { mutableStateOf(false) }
    val grande = letraGrande()
    val primero = grupo.boletos.firstOrNull { it.boleto.esUtilizable } ?: grupo.boletos.first()
    val varios = grupo.boletos.size > 1
    val resumen = buildString {
        append("Boleto de ${ev.title}. ${diaYHora(ev.startsAt)}.")
        append(if (varios) " ${grupo.boletos.size} boletos." else " ${primero.boleto.ubicacion}.")
        if (!primero.boleto.esUtilizable) append(" ${etiquetaEstado(primero.boleto.status)}.")
    }
    val forma = RoundedCornerShape(18.dp)
    // Sin tarjetas asomadas detrás: los dos arcos finos bajo el grupo parecían un defecto de dibujo (C-m6).
    Column(
        Modifier
            .fillMaxWidth()
            .alpha(if (grupo.pasado) 0.88f else 1f)
            .clip(forma)
            .background(FondoTarjeta)
            .border(1.dp, Marca.Borde, forma)
            .clickable(role = Role.Button, onClickLabel = "Mostrar el código QR", onClick = { onAbrir(primero) })
            .semantics(mergeDescendants = true) { contentDescription = resumen },
    ) {
        Box {
            Row(Modifier.height(IntrinsicSize.Min).heightIn(min = 104.dp)) {
                Box(Modifier.width(92.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
                    CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 360)
                    // Velo fuerte detrás de la fecha: se lee sobre cualquier cartel, claro u oscuro.
                    Box(
                        Modifier.matchParentSize().background(
                            Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.62f), Color.Black.copy(alpha = 0.78f))),
                        ),
                    )
                    if (fecha != null) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                fecha.first,
                                style = Tipo.Titulo.tnum(),
                                color = Color.White,
                                maxLines = 1,
                            )
                            Text(
                                fecha.second,
                                style = Tipo.Etiqueta.negrita().copy(letterSpacing = 1.5.sp),
                                color = Color.White,
                                maxLines = 1,
                            )
                        }
                    }
                }
                Perforacion()
                Column(
                    Modifier.weight(1f).padding(start = Esp.Mini, end = 44.dp, top = Esp.S + Esp.Mini, bottom = Esp.S + Esp.Mini),
                    verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                ) {
                    Text(
                        ev.title,
                        style = Tipo.Cuerpo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold),
                        color = Marca.Tinta,
                        maxLines = if (grande) 4 else 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    // «20:00 · Arena CDMX»: el día ya está en la fecha de la izquierda. Con letra grande baja a otro renglón.
                    Text(
                        listOfNotNull(horaDe(ev.startsAt).takeIf { it.isNotEmpty() }, recintoCorto(ev.venue)).joinToString(" · "),
                        style = Tipo.Secundario.tnum(),
                        color = Marca.TintaSuave,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (varios) {
                        Text("${grupo.boletos.size} boletos", style = Tipo.Secundario.seminegrita(), color = Marca.DoradoSuave)
                    }
                }
            }
            Box(Modifier.align(Alignment.TopEnd)) {
                IconButton(onClick = { menu = true }) {
                    Icon(Icons.Outlined.MoreVert, contentDescription = "Más opciones del boleto", tint = Marca.TintaSuave)
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Color(0xFF1C1C1C)) {
                    DropdownMenuItem(
                        text = { Text("Reenviar al correo", color = Marca.Tinta, style = Tipo.Cuerpo) },
                        onClick = { menu = false; onReenviar() },
                    )
                    if (!grupo.boletos.first().cartera.publicId.startsWith("mine:")) {
                        DropdownMenuItem(
                            text = { Text("Quitar de este teléfono", color = Marca.Tinta, style = Tipo.Cuerpo) },
                            onClick = { menu = false; onOlvidar() },
                        )
                    }
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Marca.Borde))
        grupo.boletos.forEachIndexed { i, b ->
            FilaBoleto(b, if (varios) etiquetaBoleto(i + 1, grupo.boletos.size) else null, grupo.pasado, grande) { onAbrir(b) }
        }
    }
}

/**
 * Un boleto: «Boleto 1 de 2» (si hay varios), dónde es, y el botón que abre el QR. Con letra grande el botón
 * baja debajo del texto y ocupa el ancho; con letra normal va a la derecha.
 */
@Composable
private fun FilaBoleto(b: BoletoDeEvento, etiqueta: String?, pasado: Boolean, grande: Boolean, onClick: () -> Unit) {
    val t = b.boleto
    val mostrarQr = t.esUtilizable && !pasado
    val descripcion = if (etiqueta != null) "Mostrar el código QR del ${etiqueta.lowercase()}" else "Mostrar el código QR"
    val boton: @Composable (Modifier) -> Unit = { m ->
        Row(
            m
                .heightIn(min = 40.dp)
                .clip(RoundedCornerShape(MedidasComprador.RadioChip))
                .background(Marca.Dorado.copy(alpha = 0.2f))
                .padding(horizontal = Esp.S + Esp.Mini),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text("Mostrar QR", color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita(), maxLines = 1)
        }
    }
    val datos: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            if (etiqueta != null) Text(etiqueta, style = Tipo.Etiqueta, color = Marca.TintaSuave)
            Text(t.ubicacion, style = Tipo.Secundario.seminegrita(), color = Marca.Tinta, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (!t.esUtilizable) Text(etiquetaEstado(t.status), color = Marca.Aviso, style = Tipo.Etiqueta.seminegrita())
        }
    }
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .padding(horizontal = Esp.M, vertical = Esp.S),
    ) {
        if (grande) {
            datos(Modifier.fillMaxWidth())
            t.buyerType?.let { Box(Modifier.padding(top = Esp.Mini)) { EtiquetaTipo(it) } }
            if (mostrarQr) boton(Modifier.fillMaxWidth().padding(top = Esp.S))
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                datos(Modifier.weight(1f))
                t.buyerType?.let {
                    EtiquetaTipo(it)
                    Spacer(Modifier.width(Esp.S))
                }
                if (mostrarQr) boton(Modifier)
            }
        }
    }
}

/** Línea punteada vertical con muesca arriba y abajo, como el corte de un boleto. */
@Composable
private fun Perforacion() {
    Canvas(Modifier.width(14.dp).fillMaxHeight()) {
        val centro = size.width / 2
        drawLine(
            color = Marca.Borde,
            start = Offset(centro, 8.dp.toPx()),
            end = Offset(centro, size.height - 8.dp.toPx()),
            strokeWidth = 2.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx())),
        )
        // Las dos muescas del corte, del color de la pantalla: una en cada extremo de la línea.
        drawCircle(Marca.Fondo, radius = 7.dp.toPx(), center = Offset(centro, 0f))
        drawCircle(Marca.Fondo, radius = 7.dp.toPx(), center = Offset(centro, size.height))
    }
}

/** Tipo de comprador del boleto («Niño», «INAPAM») junto a la zona y el asiento. */
@Composable
internal fun EtiquetaTipo(tipo: String) {
    Surface(shape = RoundedCornerShape(6.dp), color = Marca.Dorado.copy(alpha = 0.18f)) {
        Text(
            tipo,
            modifier = Modifier.padding(horizontal = Esp.S, vertical = 2.dp),
            style = Tipo.Etiqueta.seminegrita(),
            color = Marca.DoradoSuave,
        )
    }
}

internal fun etiquetaEstado(status: String) = when (status.uppercase()) {
    "USED" -> "Ya usado"
    "REFUNDED" -> "Reembolsado"
    "CANCELLED" -> "Cancelado"
    "TRANSFERRED" -> "Transferido"
    else -> status.lowercase().replaceFirstChar { it.uppercase() }
}

@Composable
fun btFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Marca.Tinta,
    unfocusedTextColor = Marca.Tinta,
    focusedBorderColor = Marca.Dorado,
    unfocusedBorderColor = Marca.Borde,
    focusedLabelColor = Marca.DoradoSuave,
    unfocusedLabelColor = Marca.TintaSuave,
    cursorColor = Marca.Dorado,
)

data class EstadoCartera(
    val carteras: List<Wallet> = emptyList(),
    val cargando: Boolean = false,
    val error: String? = null,
    val aviso: String? = null,
    val sincronizada: Boolean = true,
    /** Por qué no se pudo actualizar (para decir «Sin señal» o «No pudimos actualizar», nunca lo uno por lo otro). */
    val causa: CausaDeFalla? = null,
)
