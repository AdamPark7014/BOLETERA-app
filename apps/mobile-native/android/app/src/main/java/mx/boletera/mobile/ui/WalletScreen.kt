package mx.boletera.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Canvas
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.Tnum
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.eventoYaPaso

private val FondoTarjeta = Color(0xFF141414)

/**
 * Boletos (maqueta del comprador): una tarjeta de boleto por cada boleto, los próximos primero.
 * Entrar al boleto abre el QR; el código de orden queda como acción discreta para quien compró
 * sin cuenta.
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

    // Un boleto puede venir de la cuenta y de una orden guardada: se muestra una sola vez.
    val todos = remember(estado.carteras) {
        val vistos = HashSet<String>()
        estado.carteras.flatMap { w -> w.tickets.map { w to it } }.filter { (_, t) -> vistos.add(t.id) }
    }
    val proximos = remember(todos, ahora) {
        todos.filter { (w, _) -> !eventoYaPaso(w.event.startsAt, ahora) }.sortedBy { (w, _) -> w.event.startsAt ?: "9999" }
    }
    val anteriores = remember(todos, ahora) {
        todos.filter { (w, _) -> eventoYaPaso(w.event.startsAt, ahora) }.sortedByDescending { (w, _) -> w.event.startsAt ?: "" }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(Marca.Fondo),
        contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column {
                Text(
                    "Boletos",
                    modifier = Modifier.semantics { heading() },
                    fontFamily = Fuentes.Titulos,
                    fontSize = 28.sp,
                    fontWeight = FontWeight.Bold,
                    color = Marca.Tinta,
                )
                Text(
                    "Próximos primero · el QR funciona sin señal",
                    fontSize = 13.sp,
                    color = Marca.TintaSuave,
                )
            }
        }

        estado.error?.let {
            item {
                Surface(shape = RoundedCornerShape(12.dp), color = FondoTarjeta, modifier = Modifier.fillMaxWidth()) {
                    Text(it, modifier = Modifier.padding(14.dp), color = Marca.Peligro, fontSize = 14.sp)
                }
            }
        }
        estado.aviso?.let {
            item { Text(it, fontSize = 13.sp, color = Marca.Aviso) }
        }

        if (todos.isEmpty()) {
            item {
                if (estado.cargando) {
                    Box(Modifier.fillMaxWidth().padding(top = 48.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = Marca.Dorado)
                    }
                } else {
                    SinBoletos(onVerCartelera)
                }
            }
        } else {
            if (proximos.isNotEmpty()) {
                item { Seccion("Próximos") }
                items(proximos, key = { (_, t) -> "p-" + t.id }) { (w, t) ->
                    TarjetaBoleto(w, t, visual(w.event.id), pasado = false, onAbrir = { onAbrirBoleto(w, t) },
                        onReenviar = { onReenviar(w) }, onOlvidar = { onOlvidar(w.publicId) })
                }
            }
            if (anteriores.isNotEmpty()) {
                item { Seccion("Anteriores") }
                items(anteriores, key = { (_, t) -> "a-" + t.id }) { (w, t) ->
                    TarjetaBoleto(w, t, visual(w.event.id), pasado = true, onAbrir = { onAbrirBoleto(w, t) },
                        onReenviar = { onReenviar(w) }, onOlvidar = { onOlvidar(w.publicId) })
                }
            }
        }

        item {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                if (todos.isNotEmpty()) {
                    TextButton(onClick = onRefrescar, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(if (estado.cargando) "Actualizando…" else "Actualizar", color = Marca.TintaSuave)
                    }
                }
                TextButton(onClick = { agregando = true }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(
                        "¿Compraste sin cuenta? Agregar con código de orden",
                        color = Marca.TintaSuave,
                        fontSize = 13.sp,
                        textAlign = TextAlign.Center,
                    )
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

@Composable
private fun Seccion(titulo: String) {
    Text(
        titulo,
        modifier = Modifier.padding(top = 4.dp).semantics { heading() },
        fontFamily = Fuentes.Titulos,
        fontSize = 18.sp,
        fontWeight = FontWeight.Bold,
        color = Marca.Tinta,
    )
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
        Button(
            onClick = onVerCartelera,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Marca.Dorado, contentColor = Marca.Negro),
        ) { Text("Ver cartelera", fontWeight = FontWeight.Bold) }
    }
}

@Composable
private fun AgregarOrden(cargando: Boolean, onAgregar: (String) -> Unit) {
    var texto by remember { mutableStateOf("") }
    Column(
        Modifier.padding(horizontal = 20.dp).padding(bottom = 28.dp),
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
            modifier = Modifier.fillMaxWidth(),
            colors = btFieldColors(),
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Done,
            ),
        )
        Button(
            onClick = { if (texto.isNotBlank() && !cargando) onAgregar(texto) },
            enabled = texto.isNotBlank() && !cargando,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Marca.Dorado, contentColor = Marca.Negro),
        ) {
            if (cargando) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Marca.Negro)
            else Text("Añadir", fontWeight = FontWeight.Bold)
        }
    }
}

/** Tarjeta de boleto: cartel con la fecha a la izquierda, línea punteada y los datos a la derecha. */
@Composable
private fun TarjetaBoleto(
    cartera: Wallet,
    boleto: WalletTicket,
    visual: VisualEvento,
    pasado: Boolean,
    onAbrir: () -> Unit,
    onReenviar: () -> Unit,
    onOlvidar: () -> Unit,
) {
    val fecha = diaYMes(cartera.event.startsAt)
    var menu by remember { mutableStateOf(false) }
    val resumen = buildString {
        append("Boleto de ${cartera.event.title}. ${diaYHora(cartera.event.startsAt)}. ${boleto.ubicacion}.")
        if (!boleto.esUtilizable) append(" ${etiquetaEstado(boleto.status)}.")
    }
    Box(
        Modifier
            .fillMaxWidth()
            .alpha(if (pasado || !boleto.esUtilizable) 0.72f else 1f)
            .clip(RoundedCornerShape(18.dp))
            .background(FondoTarjeta)
            .border(1.dp, Marca.Borde, RoundedCornerShape(18.dp))
            .clickable(role = Role.Button, onClickLabel = "Abrir el boleto", onClick = onAbrir)
            .semantics(mergeDescendants = true) { contentDescription = resumen },
    ) {
        Row(Modifier.height(IntrinsicSize.Min).heightIn(min = 112.dp)) {
            Box(Modifier.width(92.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
                CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 360)
                Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = 0.38f)))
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
                    cartera.event.title,
                    fontFamily = Fuentes.Titulos,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    color = Marca.Tinta,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    listOfNotNull(diaYHora(cartera.event.startsAt).takeIf { it.isNotEmpty() }, cartera.event.venue).joinToString(" · "),
                    style = Tnum,
                    fontSize = 13.sp,
                    color = Marca.TintaSuave,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        boleto.ubicacion,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Marca.Tinta,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    boleto.buyerType?.let {
                        Spacer(Modifier.width(8.dp))
                        EtiquetaTipo(it)
                    }
                }
                if (!boleto.esUtilizable) {
                    Text(etiquetaEstado(boleto.status), color = Marca.Aviso, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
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
                if (!cartera.publicId.startsWith("mine:")) {
                    DropdownMenuItem(
                        text = { Text("Quitar de este teléfono", color = Marca.Tinta) },
                        onClick = { menu = false; onOlvidar() },
                    )
                }
            }
        }
        if (boleto.esUtilizable && !pasado) {
            Icon(
                Icons.Outlined.QrCode2,
                contentDescription = null,
                tint = Marca.Dorado,
                modifier = Modifier.align(Alignment.BottomEnd).padding(end = 14.dp, bottom = 12.dp).size(26.dp),
            )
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
