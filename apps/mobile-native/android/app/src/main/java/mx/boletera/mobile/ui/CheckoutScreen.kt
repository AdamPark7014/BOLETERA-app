package mx.boletera.mobile.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.BuyerTypeChoice
import mx.boletera.mobile.data.CartQuote
import mx.boletera.mobile.data.CreatedOrder
import mx.boletera.mobile.data.PaymentAction
import mx.boletera.mobile.data.PaymentConfig
import mx.boletera.mobile.data.avisoDeFalloDePago
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.data.correoPlausible
import mx.boletera.mobile.data.puedePagar
import mx.boletera.mobile.data.toqueRepetido
import mx.boletera.mobile.data.maximoParaTipo
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.CampoDeCodigo
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.data.validarTipos
import java.time.Instant
import mx.boletera.mobile.ui.comun.Ph

@OptIn(ExperimentalLayoutApi::class)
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
    /** «Sáb 20 dic · 8:30 p. m. · Arena CDMX»: fecha y recinto bajo el nombre del evento (COMP-A4-13). */
    eventDetail: String = "",
    /** Con el id del evento aparece «Código de descuento». Sin él (versión vieja de quien llama) el campo no se muestra. */
    eventId: String? = null,
    /** Cupón ya validado; quien llama lo guarda, vuelve a cotizar con él y lo manda al crear la orden (`promotionCode`). */
    codigoPromo: String? = null,
    onCodigoPromo: (String?) -> Unit = {},
    /** Cuándo es el evento (ISO) y el lugar: con ellos la confirmación ofrece «Añadir al calendario». */
    eventoInicio: String? = null,
    eventoLugar: String = "",
) {
    val ctx = LocalContext.current
    var name by remember { mutableStateOf(defaultName) }
    var email by remember { mutableStateOf(defaultEmail) }
    var phone by remember { mutableStateOf("") }
    var method by remember { mutableStateOf("CARD") }
    var installments by remember { mutableIntStateOf(1) }
    // Un doble toque a «Pagar» no manda dos pedidos: el segundo se ignora aunque el estado de «procesando» aún no llegue.
    var ultimoToque by remember { mutableStateOf<Long?>(null) }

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
    val listoParaPagar = puedePagar(busy, expired, cotizando, avisoTipos, cotizacionFallida, name, email)
    // Lo que duraba el apartado al abrir esta pantalla: la barra de la banda se vacía contra eso.
    val totalApartado = remember(expiresAt) { remain.coerceAtLeast(1) }

    LaunchedEffect(lastOrder) {
        val action = lastOrder?.paymentAction ?: return@LaunchedEffect
        val url = action.redirectUrl
        if (!url.isNullOrBlank()) {
            openCustomTab(ctx, url)
        }
    }

    val grande = letraGrande()
    val configuracion = LocalConfiguration.current
    // Teléfono acostado y tableta horizontal: resumen y botón de pagar a la izquierda, formulario a la derecha (COMP-A4-07).
    val dosColumnas = Adaptable.dosPaneles(configuracion.screenWidthDp.toFloat(), configuracion.screenHeightDp.toFloat())
    val resumen: @Composable () -> Unit = {
        if (eventDetail.isNotBlank()) {
            Text(eventDetail, color = Marca.Tinta, style = Tipo.Cuerpo)
            Spacer(Modifier.height(Esp.Mini))
        }
        Text(seatSummary, color = Marca.Tinta, style = Tipo.Secundario)
        Spacer(Modifier.height(Esp.S))
        Surface(shape = RoundedCornerShape(12.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
            val totales: @Composable (Modifier) -> Unit = { m ->
                Column(m) {
                    Text("Total", color = Marca.TintaSuave, style = Tipo.Etiqueta)
                    Text(precio(estimatedTotal), style = Tipo.Subtitulo.tnum().negrita(), color = Marca.Tinta)
                    Text(
                        if (cotizando) "Calculando el total…" else "Incluye cargos e IVA",
                        color = Marca.TintaSuave,
                        style = Tipo.Etiqueta,
                    )
                    cotizacion?.partidasConTipo?.takeIf { !cotizando }?.let { partidas ->
                        Spacer(Modifier.height(Esp.Mini))
                        partidas.forEach { p ->
                            Text(
                                "${p.quantity} × ${p.buyerTypeName ?: "Con descuento"} · ${precio(p.unitTotal)} c/u",
                                color = Marca.DoradoSuave,
                                style = Tipo.Etiqueta.tnum(),
                            )
                        }
                    }
                }
            }
            totales(Modifier.padding(Esp.S + Esp.Mini + 2.dp).fillMaxWidth())
        }

        if (tipos.isNotEmpty() && cantidad > 0) {
            Spacer(Modifier.height(Esp.M))
            Text("Tipo de boleto", style = Tipo.Cuerpo.seminegrita(), color = Marca.Tinta)
            Text(
                if (cantidad == 1) "Tienes 1 boleto. Si no marcas descuento, es general."
                else "Tienes $cantidad boletos. Los que no marques son generales.",
                style = Tipo.Etiqueta,
                color = Marca.TintaSuave,
            )
            Spacer(Modifier.height(Esp.S))
            tipos.forEach { opcion ->
                val tipo = opcion.type
                val elegidos = seleccion[tipo.id] ?: 0
                val tope = maximoParaTipo(cantidad, tipo, seleccion)
                val textos: @Composable (Modifier) -> Unit = { m ->
                    Column(m) {
                        Text(
                            "${tipo.name} · −${tipo.discountPercent} %",
                            style = Tipo.Cuerpo.seminegrita(),
                            color = Marca.Tinta,
                        )
                        opcion.allInPrice?.let {
                            Text("${precio(it)} c/u", style = Tipo.Etiqueta.tnum(), color = Marca.DoradoSuave)
                        }
                        tipo.maxPerOrder?.let {
                            Text("Máximo $it por compra", style = Tipo.Etiqueta, color = Marca.TintaSuave)
                        }
                        if (tipo.requiresGeneral) {
                            Text(
                                "Va con al menos un boleto general",
                                style = Tipo.Etiqueta,
                                color = Marca.TintaSuave,
                            )
                        }
                        tipo.doorNote?.let {
                            Text("En la puerta: $it", style = Tipo.Etiqueta, color = Marca.TintaSuave)
                        }
                    }
                }
                val paso: @Composable () -> Unit = {
                    IconButton(
                        onClick = { onElegirTipo(tipo.id, elegidos - 1) },
                        enabled = elegidos > 0 && !busy,
                        modifier = Modifier.semantics { contentDescription = "Quitar un boleto ${tipo.name}" },
                    ) { Icon(Ph.Minus, contentDescription = null, tint = if (elegidos > 0) Marca.Tinta else Marca.Borde) }
                    Text(
                        "$elegidos",
                        color = Marca.Tinta,
                        style = Tipo.Cuerpo.tnum().negrita(),
                        modifier = Modifier.widthIn(min = 22.dp),
                    )
                    IconButton(
                        onClick = { onElegirTipo(tipo.id, elegidos + 1) },
                        enabled = elegidos < tope && !busy,
                        modifier = Modifier.semantics { contentDescription = "Agregar un boleto ${tipo.name}" },
                    ) { Icon(Ph.Plus, contentDescription = null, tint = if (elegidos < tope) Marca.Tinta else Marca.Borde) }
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = if (elegidos > 0) Marca.Dorado.copy(alpha = 0.15f) else Marca.Carbon,
                    modifier = Modifier.fillMaxWidth().padding(vertical = Esp.Mini),
                ) {
                    if (grande) {
                        Column(Modifier.padding(start = Esp.S + Esp.Mini + 2.dp, top = Esp.S, bottom = Esp.S, end = Esp.Mini)) {
                            textos(Modifier.fillMaxWidth())
                            Row(Modifier.align(Alignment.End), verticalAlignment = Alignment.CenterVertically) { paso() }
                        }
                    } else {
                        Row(
                            Modifier.padding(start = Esp.S + Esp.Mini + 2.dp, top = Esp.S - 2.dp, bottom = Esp.S - 2.dp, end = Esp.Mini),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            textos(Modifier.weight(1f))
                            paso()
                        }
                    }
                }
            }
            avisoTipos?.let {
                Spacer(Modifier.height(Esp.Mini))
                Text(it, color = Marca.Aviso, style = Tipo.Secundario)
            }
            if (avisoTipos == null) {
                fraseSegura(errorCotizacion, "calcular el total")?.let {
                    Spacer(Modifier.height(Esp.Mini))
                    Text(it, color = Marca.Peligro, style = Tipo.Secundario)
                    TextButton(onClick = onRecotizar, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text("Volver a calcular", color = Marca.Dorado, style = Tipo.Cuerpo)
                    }
                }
            }
        }

    }
    val formulario: @Composable () -> Unit = {
        Spacer(Modifier.height(Esp.M))
        // Campos de la base común (Archivo, 56 dp, borde de la piel); cada uno con su teclado.
        CampoBT(valor = name, onCambio = { name = it }, etiqueta = "Nombre", teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next))
        Spacer(Modifier.height(Esp.S))
        CampoBT(
            valor = email,
            onCambio = { email = it },
            etiqueta = "Correo",
            error = if (email.isNotBlank() && !correoPlausible(email)) "Escribe el correo completo, como nombre@correo.com." else null,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
        )
        Spacer(Modifier.height(Esp.S))
        CampoBT(valor = phone, onCambio = { phone = it }, etiqueta = "Teléfono (opcional)", teclado = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done))

        if (eventId != null) {
            Spacer(Modifier.height(Esp.M))
            CampoDeCodigo(eventId = eventId, correo = email, aplicado = codigoPromo, onCambio = onCodigoPromo)
        }

        Spacer(Modifier.height(Esp.M))
        Text("Método", style = Tipo.Subtitulo, color = Marca.Tinta)
        Spacer(Modifier.height(Esp.S))
        methods.forEach { m ->
            val label = when (m) {
                "CARD" -> "Tarjeta · se abre el banco"
                "SPEI" -> "Transferencia SPEI"
                "OXXO" -> "Efectivo en OXXO"
                else -> m
            }
            val elegido = method == m
            val forma = RoundedCornerShape(12.dp)
            // Radio visible y borde dorado en el elegido: el método ya no se distingue solo por un tinte tenue (B-05).
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(vertical = Esp.Mini)
                    .heightIn(min = Alto.Fila)
                    .clip(forma)
                    .background(if (elegido) Marca.Dorado.copy(alpha = 0.14f) else Marca.Carbon)
                    .border(if (elegido) 2.dp else 1.dp, if (elegido) Marca.Dorado else MedidasComprador.BordeTarjeta, forma)
                    .selectable(selected = elegido, role = Role.RadioButton) { method = m }
                    .padding(horizontal = Esp.S + Esp.Mini + 2.dp, vertical = Esp.S + Esp.Mini),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
                    if (elegido) {
                        Box(Modifier.size(24.dp).background(Marca.Dorado, CircleShape), contentAlignment = Alignment.Center) {
                            Icon(Ph.Check, contentDescription = "Elegido", tint = Marca.Negro, modifier = Modifier.size(16.dp))
                        }
                    } else {
                        Box(Modifier.size(22.dp).border(1.5.dp, MedidasComprador.BordeChip, CircleShape))
                    }
                }
                Spacer(Modifier.width(Esp.S + Esp.Mini))
                Text(label, color = Marca.Tinta, style = if (elegido) Tipo.Cuerpo.seminegrita() else Tipo.Cuerpo)
            }
        }

        if (showMsi) {
            Spacer(Modifier.height(Esp.S + Esp.Mini))
            Text("Meses sin intereses", style = Tipo.Cuerpo.seminegrita(), color = Marca.Tinta)
            Text("Si el banco no los ofrece en este comercio, se cobra de contado.", style = Tipo.Etiqueta, color = Marca.TintaSuave)
            Spacer(Modifier.height(Esp.S))
            // Planes en renglones que se acomodan solos: con letra grande no se aprietan cinco cajas en una fila.
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                msiPlans.forEach { plan ->
                    val active = installments == plan
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (active) Marca.Dorado else Marca.Carbon,
                        modifier = Modifier.defaultMinSize(minWidth = 56.dp, minHeight = Alto.Toque).selectable(selected = active, role = Role.RadioButton) { installments = plan },
                    ) {
                        Box(Modifier.defaultMinSize(minWidth = 56.dp, minHeight = Alto.Toque).padding(horizontal = Esp.S + Esp.Mini), contentAlignment = Alignment.Center) {
                            Text(
                                "$plan",
                                color = if (active) Marca.Negro else Marca.Tinta,
                                style = Tipo.Cuerpo.tnum().negrita(),
                            )
                        }
                    }
                }
            }
        }

        // Solo en compilaciones de desarrollo: un texto técnico no llega a la tienda (capataz r3, B-05).
        config?.takeIf { it.demo && BuildConfig.DEBUG }?.let {
            Spacer(Modifier.height(Esp.S))
            Text("Modo demostración: no se hace ningún cargo real.", color = Marca.Aviso, style = Tipo.Etiqueta)
        }

        avisoDeFalloDePago(error)?.let { aviso ->
            Spacer(Modifier.height(Esp.S))
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Marca.Peligro.copy(alpha = 0.12f))
                    .border(1.dp, Marca.Peligro.copy(alpha = 0.5f), RoundedCornerShape(12.dp)).padding(Esp.S + Esp.Mini),
                verticalArrangement = Arrangement.spacedBy(Esp.Mini),
            ) {
                Text(aviso.titulo, color = Marca.Peligro, style = Tipo.Cuerpo.seminegrita())
                Text(aviso.detalle, color = Marca.Tinta, style = Tipo.Secundario)
                if (aviso.elegirDeNuevo) {
                    TextButton(onClick = onVolver, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text("Elegir lugares de nuevo", color = Marca.Dorado, style = Tipo.Cuerpo)
                    }
                }
            }
        }

        lastOrder?.paymentAction?.let { action ->
            if (!action.redirectUrl.isNullOrBlank()) {
                Spacer(Modifier.height(Esp.S + Esp.Mini))
                Text("Te abrimos el banco. Cuando termines, tus boletos aparecen en Mis boletos.", color = Marca.TintaSuave, style = Tipo.Secundario)
                TextButton(onClick = { openCustomTab(ctx, action.redirectUrl) }, modifier = Modifier.heightIn(min = Alto.Toque)) {
                    Text("Abrir de nuevo el banco", color = Marca.Dorado, style = Tipo.Cuerpo)
                }
            }
            if (!action.reference.isNullOrBlank() || !action.clabe.isNullOrBlank()) {
                Spacer(Modifier.height(Esp.S + Esp.Mini))
                Surface(shape = RoundedCornerShape(12.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(Esp.S + Esp.Mini + 2.dp)) {
                        Text("Referencia de pago", style = Tipo.Cuerpo.seminegrita(), color = Marca.Tinta)
                        action.reference?.let {
                            Text(it, color = Marca.Dorado, style = Tipo.Cuerpo.tnum())
                            TextButton(onClick = { copiar(ctx, it) }, modifier = Modifier.heightIn(min = Alto.Toque)) { Text("Copiar referencia", color = Marca.DoradoSuave, style = Tipo.Secundario) }
                        }
                        action.clabe?.let {
                            Text("CLABE: $it", color = Marca.Tinta, style = Tipo.Secundario.tnum())
                            TextButton(onClick = { copiar(ctx, it) }, modifier = Modifier.heightIn(min = Alto.Toque)) { Text("Copiar CLABE", color = Marca.DoradoSuave, style = Tipo.Secundario) }
                        }
                        action.concept?.let { Text("Concepto: $it", color = Marca.TintaSuave, style = Tipo.Etiqueta) }
                    }
                }
            }
            Spacer(Modifier.height(Esp.S))
            TextButton(onClick = onIrBoletos, modifier = Modifier.heightIn(min = Alto.Toque)) { Text("Ir a mis boletos", color = Marca.Dorado, style = Tipo.Cuerpo) }
        }

        Spacer(Modifier.height(Esp.M))
        Spacer(Modifier.height(Esp.M))
    }
    // El botón de pagar va en un pie fijo con su margen: ya no queda pegado al borde ni bajo el pliegue (capataz r3, B-05).
    val pie: @Composable () -> Unit = {
    Column(Modifier.fillMaxWidth().background(MedidasComprador.FondoBarra)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(MedidasComprador.BordeBarra))
        Box(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S + Esp.Mini)) {
        BotonPrimario(
            texto = when {
                busy -> "Procesando…"
                cotizando -> "Calculando el total…"
                expired -> "El apartado venció"
                method == "CARD" -> "Pagar ${precio(estimatedTotal)}"
                else -> "Generar referencia"
            },
            onClick = {
                val ahora = System.currentTimeMillis()
                if (!listoParaPagar || toqueRepetido(ahora, ultimoToque)) return@BotonPrimario
                ultimoToque = ahora
                onPagar(
                    name,
                    email,
                    phone,
                    method,
                    if (showMsi && installments > 1) installments else null,
                )
            },
            modifier = Modifier.fillMaxWidth(),
            enabled = listoParaPagar,
        )
        }
    }
    }
    // Con o sin acción de pago (un pedido de contado no trae referencia ni banco): el pedido ya existe y se confirma aquí.
    val pedidoCreado = lastOrder?.let { it.paymentAction ?: PaymentAction(null, null, null, null, null, null, null) }
    if (pedidoCreado != null) {
        // El pedido ya existe: la pantalla pasa a la confirmación (referencia, banco y «Ir a mis boletos»); el formulario ya no se edita.
        ConfirmacionDePedido(
            eventTitle = eventTitle,
            eventDetail = eventDetail,
            seatSummary = seatSummary,
            total = estimatedTotal,
            accion = pedidoCreado,
            onAbrirBanco = { openCustomTab(ctx, it) },
            onCopiar = { copiar(ctx, it) },
            onIrBoletos = onIrBoletos,
            onVolver = onVolver,
            publicId = lastOrder?.publicId,
            accessToken = lastOrder?.accessToken,
            inicioIso = eventoInicio,
            lugar = eventoLugar,
        )
        return
    }
    Box(Modifier.fillMaxSize().background(Marca.Fondo)) {
        // En tableta el formulario se centra con tope: un campo de 1000 dp no se lee; acostado va en dos columnas.
        ContenidoCentrado(maximo = if (dosColumnas) Adaptable.AnchoForma * 2 else Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize().imePadding()) {
                BarraTitulo("Pago", subtitulo = eventTitle, onVolver = onVolver)
                // El reloj del apartado corre desde que se aparta el lugar: se ve siempre, aunque el formulario se desplace.
                if (!expiresAt.isNullOrBlank()) BandaDeApartado(restante = remain, vencido = expired, total = totalApartado, onVolver = onVolver)
                val relleno = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini)
                if (dosColumnas) {
                    Row(Modifier.weight(1f).fillMaxWidth()) {
                        Column(Modifier.weight(1f).fillMaxHeight()) {
                            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).then(relleno)) { resumen() }
                            pie()
                        }
                        Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).then(relleno)) { formulario() }
                    }
                } else {
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).then(relleno)) {
                        resumen()
                        formulario()
                    }
                    pie()
                }
            }
        }
    }
}

/**
 * «Tu lugar está apartado · 09:42». Fija bajo el título, con una barra que se vacía; a los 2 minutos se pone roja y al vencer
 * dice qué hacer (volver a elegir). Es el mismo reloj que el pie del pago: pagar o dejarlo vencer, sin sorpresas.
 */
@Composable
private fun BandaDeApartado(restante: Int, vencido: Boolean, total: Int, onVolver: () -> Unit) {
    val urgente = vencido || restante < 120
    val color = if (urgente) Marca.Peligro else Marca.Dorado
    val fraccion = if (vencido) 0f else (restante.toFloat() / total.coerceAtLeast(1)).coerceIn(0f, 1f)
    Column(
        Modifier
            .fillMaxWidth()
            .background(color.copy(alpha = 0.12f))
            .semantics(mergeDescendants = true) {
                contentDescription = if (vencido) "Tu apartado venció" else "Tu lugar está apartado. Te quedan ${formatMmSs(restante)}"
            },
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = Alto.Toque).padding(horizontal = Adaptable.Margen, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ph.Clock, contentDescription = null, tint = color, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(Esp.S))
            Column(Modifier.weight(1f)) {
                Text(
                    if (vencido) "Tu apartado venció" else "Tu lugar está apartado",
                    color = Marca.Tinta,
                    style = Tipo.Secundario.seminegrita(),
                )
                if (vencido) Text("Vuelve a elegir tus boletos para apartarlos de nuevo.", color = Marca.TintaSuave, style = Tipo.Etiqueta)
            }
            if (vencido) {
                TextButton(onClick = onVolver, modifier = Modifier.heightIn(min = Alto.Toque)) {
                    Text("Elegir de nuevo", color = Marca.Dorado, style = Tipo.Secundario.seminegrita())
                }
            } else {
                Text(formatMmSs(restante), color = color, style = Tipo.Subtitulo.tnum().negrita())
            }
        }
        Box(Modifier.fillMaxWidth().height(3.dp).background(color.copy(alpha = 0.18f))) {
            Box(Modifier.fillMaxWidth(fraccion).fillMaxHeight().background(color))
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
