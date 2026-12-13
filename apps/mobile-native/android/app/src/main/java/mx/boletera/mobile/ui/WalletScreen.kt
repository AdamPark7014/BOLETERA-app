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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BoletoDeEvento
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.GrupoBoletos
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.Segmentado
import mx.boletera.mobile.ui.comprador.Tnum
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.agruparBoletos
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.numerosDeBoleto
import mx.boletera.mobile.ui.comprador.recintoCorto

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

    Box(Modifier.fillMaxSize().background(Marca.Fondo), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 720.dp).fillMaxSize()) {
            BarraTitulo("Boletos")
            if (!estado.sincronizada && hayBoletos) BannerSinSenal()
            if (hayBoletos) {
                Segmentado(
                    listOf("Próximos", "Pasados"),
                    segmento,
                    { segmento = it },
                    Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 10.dp),
                )
            }
            PullToRefreshBox(
                isRefreshing = refrescando,
                onRefresh = { refrescando = true; onRefrescar() },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = MedidasComprador.MargenH, end = MedidasComprador.MargenH, top = 4.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    estado.error?.let {
                        item(key = "error") {
                            MensajeEstado(
                                titulo = if (hayBoletos) "No pudimos actualizar" else "No pudimos cargar tus boletos",
                                detalle = it + if (hayBoletos) " Tus boletos guardados siguen funcionando." else "",
                                boton = "Reintentar",
                                onBoton = onRefrescar,
                            )
                        }
                    }
                    estado.aviso?.let { item(key = "aviso") { Text(it, fontSize = 13.sp, color = Marca.Aviso) } }

                    when {
                        !hayBoletos && estado.cargando -> item(key = "cargando") { EsqueletoFilas(3) }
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
                        else -> items(visibles, key = { (if (it.pasado) "a-" else "p-") + it.evento.id }) { g ->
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

/** «Sin señal · tus boletos siguen funcionando»: la copia guardada abre la puerta igual. */
@Composable
private fun BannerSinSenal() {
    Row(
        Modifier
            .padding(horizontal = MedidasComprador.MargenH, vertical = 6.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Marca.Aviso.copy(alpha = 0.14f))
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = Marca.Aviso, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Text("Sin señal · tus boletos siguen funcionando", color = Marca.Tinta, fontSize = 13.sp)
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
                drawRoundRect(
                    color = borde,
                    cornerRadius = CornerRadius(16.dp.toPx()),
                    style = Stroke(width = 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(10.dp.toPx(), 8.dp.toPx()))),
                )
            }
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text("¿Compraste sin cuenta?", color = Marca.Tinta, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        Text(
            "Si pagaste como invitado, agrega tus boletos con el código del correo de tu orden.",
            color = Marca.TintaSuave,
            fontSize = 13.sp,
        )
        Text(
            "Agregar con código de orden",
            modifier = Modifier
                .heightIn(min = 48.dp)
                .clickable(role = Role.Button, onClick = onClick)
                .wrapContentHeight(Alignment.CenterVertically),
            color = Marca.DoradoSuave,
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun SinBoletos(onVerCartelera: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier.size(72.dp).background(Marca.Dorado.copy(alpha = 0.16f), RoundedCornerShape(24.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.ConfirmationNumber, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(34.dp))
        }
        Text("Aún no tienes boletos", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
        Text(
            "Cuando compres, tus boletos aparecen aquí. El QR abre la puerta aunque no tengas internet.",
            fontSize = 14.sp,
            color = Marca.TintaSuave,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(4.dp))
        BotonPrimario("Ver cartelera", onVerCartelera, Modifier.fillMaxWidth())
    }
}

@Composable
private fun AgregarOrden(cargando: Boolean, onAgregar: (String) -> Unit) {
    var texto by remember { mutableStateOf("") }
    Column(
        Modifier.padding(horizontal = MedidasComprador.MargenH).padding(bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("Agregar con código de orden", fontFamily = Fuentes.Titulos, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Marca.Tinta)
        Text(
            "Si compraste sin cuenta, el código viene en el correo de tu orden. Al agregarlo, el boleto queda en este teléfono.",
            fontSize = 14.sp,
            color = Marca.TintaSuave,
        )
        OutlinedTextField(
            value = texto,
            onValueChange = { texto = it.trim() },
            label = { Text("Código de orden") },
            placeholder = { Text("BLT-XXXXXX") },
            singleLine = true,
            shape = RoundedCornerShape(MedidasComprador.RadioBoton),
            modifier = Modifier.fillMaxWidth().heightIn(min = MedidasComprador.AltoCampo),
            colors = btFieldColors(),
            keyboardOptions = KeyboardOptions(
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
 * boleto con su número corto y «Mostrar QR». Con varios boletos se asoman dos tarjetas detrás, como en Wallet.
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
    val numeros = remember(grupo.boletos) { numerosDeBoleto(grupo.boletos.map { it.boleto.code }) }
    val primero = grupo.boletos.firstOrNull { it.boleto.esUtilizable } ?: grupo.boletos.first()
    val varios = grupo.boletos.size > 1
    val resumen = buildString {
        append("Boleto de ${ev.title}. ${diaYHora(ev.startsAt)}.")
        append(if (varios) " ${grupo.boletos.size} boletos." else " ${primero.boleto.ubicacion}.")
        if (!primero.boleto.esUtilizable) append(" ${etiquetaEstado(primero.boleto.status)}.")
    }
    val forma = RoundedCornerShape(18.dp)
    Box(Modifier.fillMaxWidth().padding(bottom = if (varios) 10.dp else 0.dp)) {
        if (varios) {
            Box(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth(0.86f).height(40.dp).offset(y = 10.dp)
                    .clip(RoundedCornerShape(14.dp)).background(Color(0xFF0F0F0F)).border(1.dp, Marca.Borde, RoundedCornerShape(14.dp)),
            )
            Box(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth(0.93f).height(40.dp).offset(y = 5.dp)
                    .clip(RoundedCornerShape(14.dp)).background(Color(0xFF111111)).border(1.dp, Marca.Borde, RoundedCornerShape(14.dp)),
            )
        }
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
                                    style = Tnum,
                                    fontFamily = Fuentes.Titulos,
                                    fontSize = 32.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White,
                                )
                                Text(
                                    fecha.second,
                                    fontSize = 12.sp,
                                    letterSpacing = 1.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White,
                                )
                            }
                        }
                    }
                    Perforacion()
                    Column(
                        Modifier.weight(1f).padding(start = 4.dp, end = 44.dp, top = 12.dp, bottom = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                    ) {
                        Text(
                            ev.title,
                            fontFamily = Fuentes.Titulos,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = Marca.Tinta,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        // Una sola línea: «20:00 · Arena CDMX». El día ya está en la fecha de la izquierda.
                        Text(
                            listOfNotNull(horaDe(ev.startsAt).takeIf { it.isNotEmpty() }, recintoCorto(ev.venue)).joinToString(" · "),
                            style = Tnum,
                            fontSize = 13.sp,
                            color = Marca.TintaSuave,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (varios) {
                            Text("${grupo.boletos.size} boletos", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Marca.DoradoSuave)
                        }
                    }
                }
                Box(Modifier.align(Alignment.TopEnd)) {
                    IconButton(onClick = { menu = true }) {
                        Icon(Icons.Outlined.MoreVert, contentDescription = "Más opciones del boleto", tint = Marca.TintaSuave)
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Color(0xFF1C1C1C)) {
                        DropdownMenuItem(
                            text = { Text("Reenviar al correo", color = Marca.Tinta) },
                            onClick = { menu = false; onReenviar() },
                        )
                        if (!grupo.boletos.first().cartera.publicId.startsWith("mine:")) {
                            DropdownMenuItem(
                                text = { Text("Quitar de este teléfono", color = Marca.Tinta) },
                                onClick = { menu = false; onOlvidar() },
                            )
                        }
                    }
                }
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Marca.Borde))
            grupo.boletos.forEachIndexed { i, b ->
                FilaBoleto(b, numeros[i], grupo.pasado) { onAbrir(b) }
            }
        }
    }
}

/** Un boleto: su número corto, dónde es, y el botón que abre el QR. */
@Composable
private fun FilaBoleto(b: BoletoDeEvento, numero: String, pasado: Boolean, onClick: () -> Unit) {
    val t = b.boleto
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable(role = Role.Button, onClickLabel = "Mostrar el código QR del boleto $numero", onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(numero, fontFamily = FontFamily.Monospace, fontSize = 13.sp, color = Marca.TintaSuave)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(t.ubicacion, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Marca.Tinta, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!t.esUtilizable) Text(etiquetaEstado(t.status), color = Marca.Aviso, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
        t.buyerType?.let {
            EtiquetaTipo(it)
            Spacer(Modifier.width(8.dp))
        }
        if (t.esUtilizable && !pasado) {
            Row(
                Modifier
                    .height(36.dp)
                    .clip(RoundedCornerShape(MedidasComprador.RadioChip))
                    .background(Marca.Dorado.copy(alpha = 0.2f))
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Mostrar QR", color = Marca.DoradoSuave, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
    }
}

/** Línea punteada vertical con muescas arriba y abajo, como el corte de un boleto. */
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
        // Muesca de arriba: del color de la pantalla. Abajo el corte ya no toca el borde (siguen las filas).
        drawCircle(Marca.Fondo, radius = 7.dp.toPx(), center = Offset(centro, 0f))
    }
}

/** Tipo de comprador del boleto («Niño», «INAPAM») junto a la zona y el asiento. */
@Composable
internal fun EtiquetaTipo(tipo: String) {
    Surface(shape = RoundedCornerShape(6.dp), color = Marca.Dorado.copy(alpha = 0.18f)) {
        Text(
            tipo,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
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
)
