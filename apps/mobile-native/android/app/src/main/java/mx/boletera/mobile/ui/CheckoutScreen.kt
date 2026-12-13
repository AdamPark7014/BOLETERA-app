package mx.boletera.mobile.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.BuyerTypeChoice
import mx.boletera.mobile.data.CartQuote
import mx.boletera.mobile.data.CreatedOrder
import mx.boletera.mobile.data.PaymentConfig
import mx.boletera.mobile.data.maximoParaTipo
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.Tnum
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.data.validarTipos
import java.time.Instant

@Composable
fun CheckoutScreen(
    eventTitle: String,
    seatSummary: String,
    estimatedTotal: Double,
    expiresAt: String?,
    config: PaymentConfig?,
    defaultName: String,
    defaultEmail: String,
    busy: Boolean,
    error: String?,
    lastOrder: CreatedOrder?,
    onPagar: (name: String, email: String, phone: String, method: String, installments: Int?) -> Unit,
    onVolver: () -> Unit,
    onIrBoletos: () -> Unit,
    /** Boletos apartados; con esto se reparten entre general y los tipos con descuento. */
    cantidad: Int = 0,
    /** Tipos de comprador que aplican a la zona apartada (vacío = solo general). */
    tipos: List<BuyerTypeChoice> = emptyList(),
    /** Cuántos boletos van con cada tipo (id del tipo a cantidad); el resto es general. */
    seleccion: Map<String, Int> = emptyMap(),
    /** Cotización del servidor: de aquí sale el total y el desglose por tipo. */
    cotizacion: CartQuote? = null,
    cotizando: Boolean = false,
    errorCotizacion: String? = null,
    onElegirTipo: (typeId: String, cantidad: Int) -> Unit = { _, _ -> },
    onRecotizar: () -> Unit = {},
) {
    val ctx = LocalContext.current
    var name by remember { mutableStateOf(defaultName) }
    var email by remember { mutableStateOf(defaultEmail) }
    var phone by remember { mutableStateOf("") }
    var method by remember { mutableStateOf("CARD") }
    var installments by remember { mutableIntStateOf(1) }
    var locked by remember { mutableStateOf(false) }

    val methods = config?.methods?.ifEmpty { listOf("CARD", "SPEI", "OXXO") }
        ?: listOf("CARD", "SPEI", "OXXO")
    val msiMin = config?.msiMinTotal ?: 1500.0
    val msiPlans = config?.plans?.ifEmpty { listOf(1, 3, 6, 9, 12) } ?: listOf(1, 3, 6, 9, 12)
    val showMsi = method == "CARD" && estimatedTotal >= msiMin
    // Avisa lo que el servidor rechazaría (p. ej. "Niño" sin ningún boleto general) antes de enviar.
    val avisoTipos = validarTipos(cantidad, tipos.map { it.type }, seleccion)
    val cotizacionFallida = errorCotizacion != null && seleccion.isNotEmpty()

    var remain by remember { mutableIntStateOf(secondsUntil(expiresAt)) }
    LaunchedEffect(expiresAt) {
        while (true) {
            remain = secondsUntil(expiresAt)
            delay(1000)
        }
    }
    val expired = remain <= 0 && !expiresAt.isNullOrBlank()

    LaunchedEffect(lastOrder) {
        val action = lastOrder?.paymentAction ?: return@LaunchedEffect
        val url = action.redirectUrl
        if (!url.isNullOrBlank()) {
            openCustomTab(ctx, url)
        }
    }

    Column(Modifier.fillMaxSize().background(Marca.Fondo)) {
    BarraTitulo("Pago", subtitulo = eventTitle, onVolver = onVolver)
    Column(
        Modifier
            .weight(1f)
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = MedidasComprador.MargenH, vertical = 12.dp),
    ) {
        Text(seatSummary, color = Marca.Tinta, fontSize = 14.sp)
        Spacer(Modifier.height(8.dp))
        Surface(shape = RoundedCornerShape(12.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Total", color = Marca.TintaSuave, fontSize = 12.sp)
                    Text(precio(estimatedTotal), style = Tnum, fontWeight = FontWeight.Bold, color = Marca.Tinta, fontSize = 20.sp)
                    Text(
                        if (cotizando) "Calculando el total…" else "Incluye cargos e IVA",
                        color = Marca.TintaSuave,
                        fontSize = 11.sp,
                    )
                    cotizacion?.partidasConTipo?.takeIf { !cotizando }?.let { partidas ->
                        Spacer(Modifier.height(4.dp))
                        partidas.forEach { p ->
                            Text(
                                "${p.quantity} × ${p.buyerTypeName ?: "Con descuento"} · ${precio(p.unitTotal)} c/u",
                                color = Marca.DoradoSuave,
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
                if (!expiresAt.isNullOrBlank()) {
                    Text(
                        if (expired) "Venció" else formatMmSs(remain),
                        color = if (expired || remain < 120) Marca.Peligro else Marca.Dorado,
                        fontWeight = FontWeight.Bold,
                        fontSize = 18.sp,
                    )
                }
            }
        }

        if (tipos.isNotEmpty() && cantidad > 0) {
            Spacer(Modifier.height(16.dp))
            Text("Tipo de boleto", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
            Text(
                if (cantidad == 1) "Tienes 1 boleto. Si no marcas descuento, es general."
                else "Tienes $cantidad boletos. Los que no marques son generales.",
                fontSize = 12.sp,
                color = Marca.TintaSuave,
            )
            Spacer(Modifier.height(8.dp))
            tipos.forEach { opcion ->
                val tipo = opcion.type
                val elegidos = seleccion[tipo.id] ?: 0
                val tope = maximoParaTipo(cantidad, tipo, seleccion)
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = if (elegidos > 0) Marca.Dorado.copy(alpha = 0.15f) else Marca.Carbon,
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                ) {
                    Row(
                        Modifier.padding(start = 14.dp, top = 6.dp, bottom = 6.dp, end = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                "${tipo.name} · −${tipo.discountPercent} %",
                                fontWeight = FontWeight.SemiBold,
                                color = Marca.Tinta,
                            )
                            opcion.allInPrice?.let {
                                Text("${precio(it)} c/u", fontSize = 12.sp, color = Marca.DoradoSuave)
                            }
                            tipo.maxPerOrder?.let {
                                Text("Máximo $it por compra", fontSize = 11.sp, color = Marca.TintaSuave)
                            }
                            if (tipo.requiresGeneral) {
                                Text(
                                    "Va con al menos un boleto general",
                                    fontSize = 11.sp,
                                    color = Marca.TintaSuave,
                                )
                            }
                            tipo.doorNote?.let {
                                Text("En la puerta: $it", fontSize = 11.sp, color = Marca.TintaSuave)
                            }
                        }
                        IconButton(
                            onClick = { onElegirTipo(tipo.id, elegidos - 1) },
                            enabled = elegidos > 0 && !busy,
                            modifier = Modifier.semantics { contentDescription = "Quitar un boleto ${tipo.name}" },
                        ) { Text("−", color = if (elegidos > 0) Marca.Tinta else Marca.Borde, fontSize = 22.sp) }
                        Text(
                            "$elegidos",
                            color = Marca.Tinta,
                            fontWeight = FontWeight.Bold,
                            fontSize = 16.sp,
                            modifier = Modifier.widthIn(min = 22.dp),
                        )
                        IconButton(
                            onClick = { onElegirTipo(tipo.id, elegidos + 1) },
                            enabled = elegidos < tope && !busy,
                            modifier = Modifier.semantics { contentDescription = "Agregar un boleto ${tipo.name}" },
                        ) { Text("+", color = if (elegidos < tope) Marca.Tinta else Marca.Borde, fontSize = 22.sp) }
                    }
                }
            }
            avisoTipos?.let {
                Spacer(Modifier.height(4.dp))
                Text(it, color = Marca.Aviso, fontSize = 13.sp)
            }
            if (avisoTipos == null) {
                errorCotizacion?.let {
                    Spacer(Modifier.height(4.dp))
                    Text(it, color = Marca.Peligro, fontSize = 13.sp)
                    TextButton(onClick = onRecotizar, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Volver a calcular", color = Marca.Dorado)
                    }
                }
            }
        }

        Spacer(Modifier.height(16.dp))
        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Nombre") }, shape = RoundedCornerShape(MedidasComprador.RadioBoton), modifier = Modifier.fillMaxWidth().heightIn(min = MedidasComprador.AltoCampo), colors = btFieldColors(), singleLine = true)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Correo") }, shape = RoundedCornerShape(MedidasComprador.RadioBoton), modifier = Modifier.fillMaxWidth().heightIn(min = MedidasComprador.AltoCampo), colors = btFieldColors(), singleLine = true)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Teléfono (opcional)") }, shape = RoundedCornerShape(MedidasComprador.RadioBoton), modifier = Modifier.fillMaxWidth().heightIn(min = MedidasComprador.AltoCampo), colors = btFieldColors(), singleLine = true)

        Spacer(Modifier.height(16.dp))
        Text("Método", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
        Spacer(Modifier.height(8.dp))
        methods.forEach { m ->
            val label = when (m) {
                "CARD" -> "Tarjeta · se abre el banco"
                "SPEI" -> "Transferencia SPEI"
                "OXXO" -> "Efectivo en OXXO"
                else -> m
            }
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = if (method == m) Marca.Dorado.copy(alpha = 0.18f) else Marca.Carbon,
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp).clickable { method = m },
            ) {
                Text(label, Modifier.padding(14.dp), color = Marca.Tinta)
            }
        }

        if (showMsi) {
            Spacer(Modifier.height(12.dp))
            Text("Meses sin intereses", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
            Text("Si el banco no los ofrece en este comercio, se cobra de contado.", fontSize = 12.sp, color = Marca.TintaSuave)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                msiPlans.forEach { plan ->
                    val active = installments == plan
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (active) Marca.Dorado else Marca.Carbon,
                        modifier = Modifier.weight(1f).clickable { installments = plan },
                    ) {
                        Text(
                            if (plan == 1) "1" else "$plan",
                            Modifier.padding(vertical = 10.dp).fillMaxWidth(),
                            color = if (active) Marca.Negro else Marca.Tinta,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }

        config?.takeIf { it.demo }?.let {
            Spacer(Modifier.height(8.dp))
            Text("Modo demostración: no se hace ningún cargo real.", color = Marca.Aviso, fontSize = 12.sp)
        }

        error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = Marca.Peligro, fontSize = 13.sp)
        }

        lastOrder?.paymentAction?.let { action ->
            if (!action.redirectUrl.isNullOrBlank()) {
                Spacer(Modifier.height(12.dp))
                Text("Te abrimos el banco. Cuando termines, tus boletos aparecen en Mis boletos.", color = Marca.TintaSuave, fontSize = 13.sp)
                TextButton(onClick = { openCustomTab(ctx, action.redirectUrl) }) {
                    Text("Abrir de nuevo el banco", color = Marca.Dorado)
                }
            }
            if (!action.reference.isNullOrBlank() || !action.clabe.isNullOrBlank()) {
                Spacer(Modifier.height(12.dp))
                Surface(shape = RoundedCornerShape(12.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp)) {
                        Text("Referencia de pago", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
                        action.reference?.let {
                            Text(it, color = Marca.Dorado, fontSize = 16.sp)
                            TextButton(onClick = { copiar(ctx, it) }) { Text("Copiar referencia", color = Marca.DoradoSuave) }
                        }
                        action.clabe?.let {
                            Text("CLABE: $it", color = Marca.Tinta, fontSize = 14.sp)
                            TextButton(onClick = { copiar(ctx, it) }) { Text("Copiar CLABE", color = Marca.DoradoSuave) }
                        }
                        action.concept?.let { Text("Concepto: $it", color = Marca.TintaSuave, fontSize = 12.sp) }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = onIrBoletos) { Text("Ir a mis boletos", color = Marca.Dorado) }
        }

        Spacer(Modifier.height(16.dp))
        BotonPrimario(
            texto = when {
                busy -> "Procesando…"
                cotizando -> "Calculando el total…"
                expired -> "El apartado venció"
                method == "CARD" -> "Pagar ${precio(estimatedTotal)}"
                else -> "Generar referencia"
            },
            onClick = {
                if (locked || busy || expired || cotizando || avisoTipos != null || cotizacionFallida) return@BotonPrimario
                locked = true
                onPagar(
                    name,
                    email,
                    phone,
                    method,
                    if (showMsi && installments > 1) installments else null,
                )
                locked = false
            },
            modifier = Modifier.fillMaxWidth(),
            enabled = !busy && !expired && !cotizando && avisoTipos == null && !cotizacionFallida &&
                name.isNotBlank() && email.contains("@"),
        )
        Spacer(Modifier.height(40.dp))
    }
    }
}

private fun secondsUntil(iso: String?): Int {
    if (iso.isNullOrBlank()) return Int.MAX_VALUE
    val end = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return Int.MAX_VALUE
    return ((end - System.currentTimeMillis()) / 1000).toInt().coerceAtLeast(0)
}

private fun formatMmSs(sec: Int): String {
    val m = sec / 60
    val s = sec % 60
    return "%d:%02d".format(m, s)
}

fun openCustomTab(context: Context, url: String) {
    runCatching {
        CustomTabsIntent.Builder().build().launchUrl(context, Uri.parse(url))
    }.onFailure {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    }
}

fun copiar(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText("boletera", text))
}
