package mx.boletera.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.ResaleCheckout
import mx.boletera.mobile.data.ResaleListing
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.Tnum
import org.json.JSONArray
import java.text.NumberFormat
import java.util.Locale

private val mxn = NumberFormat.getCurrencyInstance(Locale("es", "MX"))

/**
 * Reventa oficial. Ya no es pestaña: se entra desde el boleto («Vender», con ese boleto elegido)
 * y desde la ficha del evento («Comprar en reventa», solo anuncios de ese evento).
 */
@Composable
fun ResaleScreen(
    listings: List<ResaleListing>,
    sales: JSONArray?,
    loggedIn: Boolean,
    cargando: Boolean,
    error: String?,
    lastCheckout: ResaleCheckout?,
    /** Boletos que se pueden vender, con el nombre de su evento. */
    sellable: List<Pair<String, WalletTicket>>,
    clabeMasked: String?,
    clabeMsg: String?,
    clabeBusy: Boolean,
    onRefresh: () -> Unit,
    onBuy: (String) -> Unit,
    onSell: (ticketId: String, price: Double) -> Unit,
    onSaveClabe: (String) -> Unit,
    onLoginHint: () -> Unit,
    onVolver: () -> Unit = {},
    /** Boleto que viene de «Vender» en Mi boleto: se abre la pestaña Vender con él elegido. */
    ticketInicial: String? = null,
    /** Evento de la ficha desde la que se entró; null = toda la reventa. */
    eventoTitulo: String? = null,
    onVerTodas: () -> Unit = {},
    aviso: String? = null,
    /** 0 Comprar, 1 Vender, 2 Mis ventas; null = según de dónde se entró. */
    pestanaInicial: Int? = null,
) {
    var tab by remember { mutableIntStateOf(pestanaInicial ?: if (ticketInicial != null) 1 else 0) }
    var priceText by remember { mutableStateOf("") }
    var selectedId by remember(ticketInicial) { mutableStateOf(ticketInicial) }
    val selectedTicket = sellable.firstOrNull { it.second.id == selectedId }?.second
    var clabeInput by remember { mutableStateOf("") }
    // Al publicar un anuncio se pasa solo a «Mis ventas» para verlo ahí.
    LaunchedEffect(aviso) { if (aviso != null) tab = 2 }

    Column(Modifier.fillMaxSize().background(Marca.Fondo).padding(horizontal = 20.dp)) {
        Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onVolver, modifier = Modifier.size(48.dp)) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = Marca.Tinta)
            }
            Column(Modifier.padding(start = 4.dp)) {
                Text(
                    "Reventa oficial",
                    modifier = Modifier.semantics { heading() },
                    fontFamily = Fuentes.Titulos,
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold,
                    color = Marca.Tinta,
                )
                Text("Verificado · QR nuevo al comprar", fontSize = 13.sp, color = Marca.TintaSuave)
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("Comprar", "Vender", "Mis ventas").forEachIndexed { i, texto ->
                FilterChip(
                    selected = tab == i,
                    onClick = { tab = i },
                    label = { Text(texto) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = Marca.Dorado,
                        selectedLabelColor = Marca.Negro,
                        labelColor = Marca.Tinta,
                    ),
                )
            }
        }
        error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = Marca.Peligro, fontSize = 13.sp)
        }
        aviso?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = Marca.Exito, fontSize = 13.sp)
        }
        lastCheckout?.let {
            Spacer(Modifier.height(8.dp))
            Text("Compra ${it.publicId}: ${it.status}", color = Marca.Exito, fontSize = 13.sp)
            it.redirectUrl?.let { url ->
                val ctx = androidx.compose.ui.platform.LocalContext.current
                TextButton(onClick = { openCustomTab(ctx, url) }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Continuar pago", color = Marca.Dorado)
                }
            }
        }

        when (tab) {
            0 -> {
                if (eventoTitulo != null) {
                    Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "Solo de $eventoTitulo",
                            modifier = Modifier.weight(1f),
                            color = Marca.DoradoSuave,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        TextButton(onClick = onVerTodas, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text("Ver toda la reventa", color = Marca.TintaSuave, fontSize = 13.sp)
                        }
                    }
                }
                if (cargando) {
                    CircularProgressIndicator(color = Marca.Dorado, modifier = Modifier.padding(24.dp))
                } else if (listings.isEmpty() && error == null) {
                    Column(Modifier.padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            if (eventoTitulo != null) "Nadie vende boletos de este evento" else "Nadie está revendiendo ahora",
                            color = Marca.Tinta,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 17.sp,
                        )
                        Text(
                            "Cuando alguien publique un boleto, aparece aquí con el precio y la zona. Los anuncios son verificados.",
                            color = Marca.TintaSuave,
                            fontSize = 14.sp,
                        )
                        TextButton(onClick = onRefresh, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text("Actualizar", color = Marca.Dorado)
                        }
                    }
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        contentPadding = PaddingValues(top = 12.dp, bottom = 24.dp),
                    ) {
                        items(listings, key = { it.id }) { item ->
                            Surface(shape = RoundedCornerShape(14.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp)) {
                                    Text(item.eventTitle ?: "Boleto en reventa", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
                                    item.seatLabel?.let { Text(it, fontSize = 13.sp, color = Marca.TintaSuave) }
                                    Text(mxn.format(item.askingPrice), style = Tnum, color = Marca.Dorado, fontWeight = FontWeight.Bold)
                                    Spacer(Modifier.height(8.dp))
                                    Button(
                                        onClick = {
                                            if (!loggedIn) onLoginHint() else onBuy(item.id)
                                        },
                                        modifier = Modifier.heightIn(min = 48.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = Marca.Dorado,
                                            contentColor = Marca.Negro,
                                        ),
                                    ) { Text("Comprar") }
                                }
                            }
                        }
                        item {
                            TextButton(onClick = onRefresh, modifier = Modifier.heightIn(min = 48.dp)) {
                                Text("Actualizar", color = Marca.TintaSuave)
                            }
                        }
                    }
                }
            }
            1 -> {
                if (!loggedIn) {
                    Text("Tu sesión venció. Vuelve a entrar para vender un boleto.", color = Marca.TintaSuave)
                    TextButton(onClick = onLoginHint, modifier = Modifier.heightIn(min = 48.dp)) { Text("Ir a mi perfil", color = Marca.Dorado) }
                } else if (sellable.isEmpty()) {
                    Column(Modifier.padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("No tienes boletos para vender", color = Marca.Tinta, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                        Text(
                            "Solo se pueden vender boletos vigentes que estén en este teléfono.",
                            color = Marca.TintaSuave,
                            fontSize = 14.sp,
                        )
                    }
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(top = 12.dp, bottom = 24.dp),
                    ) {
                        item {
                            Text("Elige el boleto", color = Marca.TintaSuave, fontSize = 13.sp)
                        }
                        items(sellable, key = { it.second.id }) { (evento, t) ->
                            val active = selectedTicket?.id == t.id
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (active) Marca.Dorado.copy(alpha = 0.15f) else Marca.Carbon,
                                onClick = { selectedId = t.id },
                                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
                            ) {
                                Column(Modifier.padding(12.dp)) {
                                    Text(evento, color = Marca.Tinta, fontWeight = FontWeight.SemiBold)
                                    Text(t.ubicacion, color = Marca.TintaSuave, fontSize = 13.sp)
                                    Text(t.code, color = Marca.TintaSuave, fontSize = 12.sp)
                                }
                            }
                        }
                        item {
                            OutlinedTextField(
                                value = priceText,
                                onValueChange = { priceText = it.filter { c -> c.isDigit() || c == '.' } },
                                label = { Text("Precio pedido (MXN)") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                colors = btFieldColors(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(8.dp))
                            Button(
                                onClick = {
                                    val t = selectedTicket ?: return@Button
                                    val p = priceText.toDoubleOrNull() ?: return@Button
                                    onSell(t.id, p)
                                },
                                enabled = selectedTicket != null && (priceText.toDoubleOrNull() ?: 0.0) > 0,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = Marca.Dorado,
                                    contentColor = Marca.Negro,
                                ),
                                modifier = Modifier.fillMaxWidth().height(52.dp),
                            ) { Text("Publicar anuncio", fontWeight = FontWeight.Bold) }
                        }
                    }
                }
            }
            else -> {
                if (!loggedIn) {
                    Text("Tu sesión venció. Vuelve a entrar para ver tus ventas.", color = Marca.TintaSuave)
                } else {
                    LazyColumn(contentPadding = PaddingValues(top = 12.dp, bottom = 24.dp)) {
                        item {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = Marca.Carbon,
                                modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp),
                            ) {
                                Column(Modifier.padding(14.dp)) {
                                    Text("CLABE para depósito", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
                                    Text(
                                        clabeMsg
                                            ?: if (clabeMasked != null) "Guardada: $clabeMasked. Estado del depósito en cada venta."
                                            else "La usamos solo para depositarte lo de tus ventas.",
                                        fontSize = 12.sp,
                                        color = Marca.TintaSuave,
                                    )
                                    Spacer(Modifier.height(8.dp))
                                    OutlinedTextField(
                                        value = clabeInput,
                                        onValueChange = {
                                            clabeInput = it.filter { c -> c.isDigit() }.take(18)
                                        },
                                        label = { Text("18 dígitos") },
                                        placeholder = { Text(clabeMasked ?: "CLABE") },
                                        singleLine = true,
                                        colors = btFieldColors(),
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                    Spacer(Modifier.height(8.dp))
                                    Button(
                                        onClick = { onSaveClabe(clabeInput) },
                                        enabled = !clabeBusy && clabeInput.length == 18,
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = Marca.Dorado,
                                            contentColor = Marca.Negro,
                                        ),
                                        modifier = Modifier.fillMaxWidth().height(48.dp),
                                    ) {
                                        Text(if (clabeBusy) "Guardando…" else "Guardar CLABE")
                                    }
                                }
                            }
                        }
                        if (sales == null || sales.length() == 0) {
                            item {
                                Text("Aún no tienes ventas en reventa.", color = Marca.TintaSuave)
                            }
                        } else {
                            items(sales.length()) { i ->
                                val o = sales.getJSONObject(i)
                                val payout = o.optJSONObject("payout")
                                val estadoAnuncio = o.optString("status")
                                val estadoPago = payout?.optString("status")
                                    ?: o.optString("payoutStatus")
                                val payoutLabel = etiquetaPagoVenta(estadoPago, estadoAnuncio)
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = Marca.Carbon,
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                                ) {
                                    Column(Modifier.padding(12.dp)) {
                                        Text(
                                            o.optJSONObject("event")?.optString("title")
                                                ?: o.optString("eventTitle", o.optString("status", "Venta")),
                                            color = Marca.Tinta,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        Text("Anuncio: ${etiquetaAnuncio(estadoAnuncio)}", color = Marca.TintaSuave, fontSize = 13.sp)
                                        Text(payoutLabel, color = Marca.DoradoSuave, fontSize = 13.sp)
                                        val price = when {
                                            payout != null && payout.has("amount") -> payout.optDouble("amount", 0.0)
                                            o.has("askingPrice") -> o.optDouble("askingPrice", 0.0)
                                            else -> o.optDouble("sellerPayout", 0.0)
                                        }
                                        if (price > 0) Text(mxn.format(price), style = Tnum, color = Marca.Dorado)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}


/** Estado del anuncio en español sencillo (el API manda ACTIVE, SOLD…). */
fun etiquetaAnuncio(status: String?): String = when (status.orEmpty().trim().uppercase()) {
    "ACTIVE", "LISTED", "OPEN" -> "Publicado"
    "SOLD", "COMPLETED" -> "Vendido"
    "PENDING", "RESERVED" -> "En proceso de compra"
    "CANCELLED", "CANCELED" -> "Cancelado"
    "EXPIRED" -> "Venció"
    "" -> "Publicado"
    else -> status.orEmpty().lowercase().replaceFirstChar { it.uppercase() }
}

/**
 * Línea de pago de una venta. Mientras nadie compra no hay depósito: se dice eso,
 * no «Pago: ACTIVE».
 */
fun etiquetaPagoVenta(estadoPago: String?, estadoAnuncio: String?): String {
    val pago = estadoPago.orEmpty().trim().uppercase()
    val anuncio = estadoAnuncio.orEmpty().trim().uppercase()
    return when {
        pago == "PAID" -> "Depositado"
        pago == "PENDING" -> "Depósito en proceso"
        pago == "FAILED" -> "Depósito con problema: escríbenos"
        anuncio in setOf("ACTIVE", "LISTED", "OPEN", "") -> "Aún sin comprador: no hay depósito"
        anuncio in setOf("CANCELLED", "CANCELED", "EXPIRED") -> "Sin depósito"
        else -> "Depósito en proceso"
    }
}
