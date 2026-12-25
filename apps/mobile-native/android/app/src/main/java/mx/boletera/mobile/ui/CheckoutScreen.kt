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
import kotlinx.coroutines.flow.drop
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.graphics.vector.ImageVector
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.tintaDeEvento
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.BuyerTypeChoice
import mx.boletera.mobile.data.CartQuote
import mx.boletera.mobile.data.ConflictoDeOrden
import mx.boletera.mobile.data.CreatedOrder
import mx.boletera.mobile.data.PaymentAction
import mx.boletera.mobile.data.PaymentConfig
import mx.boletera.mobile.data.avisoDeConflicto
import mx.boletera.mobile.data.avisoDeFalloDePago
import mx.boletera.mobile.data.cotizacionImpideElPago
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

/**
 * Nombre, correo y teléfono que la persona escribe en el Pago. El vertical y el acostado son dos pantallas distintas: comparten este
 * objeto para que girar el teléfono no borre lo escrito. Vive solo en memoria mientras el Pago está abierto; no lleva datos de tarjeta.
 */
@Stable
class ContactoDelPago(nombre: String, correo: String, celular: String) {
    var nombre by mutableStateOf(nombre)
    var correo by mutableStateOf(correo)
    var celular by mutableStateOf(celular)

    /** Tocó «Cambiar»: los campos están abiertos. */
    var editando by mutableStateOf(false)
}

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
    /** Forma de pago y meses elegidos: la cotización los lleva y se recalcula al cambiarlos. */
    onPago: (metodo: String, meses: Int?) -> Unit = { _, _ -> },
    /** Un 409 con código estable al crear la orden (lugares en otra orden, el total cambió): manda sobre `error`. */
    conflicto: ConflictoDeOrden? = null,
    /** «Continuar mi compra»: retoma la orden propia que el servidor devolvió en el 409. */
    onContinuarCompra: () -> Unit = {},
    /** «Ver mi compra» (con la orden) o «Ir a Mis boletos» del aviso de compra en proceso: nunca vuelve a la pantalla de pago. */
    onRevisarCompra: (publicId: String?) -> Unit = {},
    /** «Sáb 20 dic · 8:30 p. m. · Arena CDMX»: fecha y recinto bajo el nombre del evento (COMP-A4-13). */
    eventDetail: String = "",
    /** Con el id del evento aparece «Código de descuento». Sin él (versión vieja de quien llama) el campo no se muestra. */
    eventId: String? = null,
    /** Cupón ya validado; quien llama lo guarda, vuelve a cotizar con él y lo manda al crear la orden (`promotionCode`). */
    codigoPromo: String? = null,
    onCodigoPromo: (String?) -> Unit = {},
    /** Por qué se quitó el cupón («no descuenta nada en esta compra»): el servidor cotizó sin descuento. */
    avisoCodigo: String? = null,
    /** Cuándo es el evento (ISO) y el lugar: con ellos la confirmación ofrece «Añadir al calendario». */
    eventoInicio: String? = null,
    eventoLugar: String = "",
    /** Cartel del evento (URL) para la miniatura del resumen; sin él el resumen va solo con texto. */
    eventoImagen: String? = null,
    /** Celular de la cuenta, si lo hay: viaja con el pedido sin volver a pedirlo. */
    defaultPhone: String = "",
    /** «Seguir explorando» de la confirmación: de vuelta a Inicio. Sin esto el botón no se muestra. */
    onSeguirExplorando: (() -> Unit)? = null,
    /** La persona escribió o cambió algo: sigue en el pago (renovar el apartado). */
    onActividad: () -> Unit = {},
    /** Forma de pago y meses que ya se habían elegido: al girar el teléfono se pasa a la otra pantalla de Pago sin perderlos. */
    metodoInicial: String = "CARD",
    mesesInicial: Int? = null,
    /** Lo escrito en «Tus datos»; quien llama lo comparte entre el Pago vertical y el acostado. */
    contacto: ContactoDelPago = remember { ContactoDelPago(defaultName, defaultEmail, defaultPhone) },
) {
    val ctx = LocalContext.current
    var name by contacto::nombre
    var email by contacto::correo
    var phone by contacto::celular
    var method by remember { mutableStateOf(metodoInicial) }
    var installments by remember { mutableIntStateOf(mesesInicial ?: 1) }
    // Un doble toque a «Pagar» no manda dos pedidos: el segundo se ignora aunque el estado de «procesando» aún no llegue.
    var ultimoToque by remember { mutableStateOf<Long?>(null) }
    // Lo escrito con el teclado del sistema no llega como toque: cuenta el campo que cambia.
    LaunchedEffect(Unit) { snapshotFlow { name + email + phone }.drop(1).collect { onActividad() } }

    val methods = config?.methods?.ifEmpty { listOf("CARD", "SPEI", "OXXO") }
        ?: listOf("CARD", "SPEI", "OXXO")
    val msiMin = config?.msiMinTotal ?: 1500.0
    val msiPlans = config?.plans?.ifEmpty { listOf(1, 3, 6, 9, 12) } ?: listOf(1, 3, 6, 9, 12)
    val showMsi = method == "CARD" && estimatedTotal >= msiMin
    val mesesElegidos = if (showMsi && installments > 1) installments else null
    LaunchedEffect(method, mesesElegidos) { onPago(method, mesesElegidos) }
    // Avisa lo que el servidor rechazaría (p. ej. "Niño" sin ningún boleto general) antes de enviar.
    val avisoTipos = validarTipos(cantidad, tipos.map { it.type }, seleccion)
    val cotizacionFallida = cotizacionImpideElPago(errorCotizacion, seleccion, codigoPromo)

    var remain by remember { mutableIntStateOf(secondsUntil(expiresAt)) }
    LaunchedEffect(expiresAt) {
        while (true) {
            remain = secondsUntil(expiresAt)
            delay(1000)
        }
    }
    val expired = remain <= 0 && !expiresAt.isNullOrBlank()
    val listoParaPagar = puedePagar(busy, expired, cotizando, avisoTipos, cotizacionFallida, name, email)

    LaunchedEffect(lastOrder) {
        val action = lastOrder?.paymentAction ?: return@LaunchedEffect
        val url = action.redirectUrl
        if (!url.isNullOrBlank()) {
            openCustomTab(ctx, url)
        }
    }

    val grande = letraGrande()
    val bt = LocalBt.current
    val configuracion = LocalConfiguration.current
    // Teléfono acostado y tableta horizontal: resumen y botón de pagar a la izquierda, formulario a la derecha (COMP-A4-07).
    val dosColumnas = Adaptable.dosPaneles(configuracion.screenWidthDp.toFloat(), configuracion.screenHeightDp.toFloat())
    // Con sesión no se vuelve a pedir nombre ni correo: «Los boletos llegan a … · Cambiar». Los campos salen solo si falta un
    // dato o si la persona toca «Cambiar».
    val faltaContacto = defaultName.isBlank() || !correoPlausible(defaultEmail)
    var cambiarContacto by contacto::editando
    val pedirContacto = cambiarContacto || faltaContacto
    var verDesglose by remember { mutableStateOf(false) }
    var verCodigo by remember { mutableStateOf(!codigoPromo.isNullOrBlank()) }
    val resumen: @Composable () -> Unit = {
        Row(verticalAlignment = Alignment.Top) {
            if (!eventoImagen.isNullOrBlank()) {
                CartelEvento(eventoImagen, tintaDeEvento(null, eventTitle), Modifier.size(64.dp).clip(RoundedCornerShape(BtRadio.Sm)), anchoPx = 240)
                Spacer(Modifier.width(Esp.M - Esp.Mini))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(eventTitle, color = bt.text1, style = BtLetra.Subhead.estilo, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (eventDetail.isNotBlank()) Text(eventDetail, color = bt.text2, style = BtLetra.Callout.estilo, maxLines = 3, overflow = TextOverflow.Ellipsis)
                Text(seatSummary, color = bt.text2, style = BtLetra.Callout.estilo)
            }
        }
        Spacer(Modifier.height(Esp.L))
        Text(
            if (cotizando) "Calculando el total…" else "Total a pagar · incluye cargos e IVA",
            color = bt.text2,
            style = BtLetra.Callout.estilo,
        )
        ConLetraAcotada {
            val enlace: @Composable () -> Unit = {
                EnlaceDeAccion(if (verDesglose) "Ocultar desglose" else "Ver desglose") { verDesglose = !verDesglose }
            }
            if (grande) {
                Text(if (cotizando) "—" else precio(estimatedTotal), color = bt.text1, style = BtLetra.Money.estilo, maxLines = 1)
                enlace()
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(if (cotizando) "—" else precio(estimatedTotal), color = bt.text1, style = BtLetra.Money.estilo, maxLines = 1, modifier = Modifier.weight(1f))
                    enlace()
                }
            }
        }
        if (verDesglose) {
            Column(Modifier.fillMaxWidth().padding(top = Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.Mini + 2.dp)) {
                if (cotizacion == null || cotizando) {
                    Text("El desglose aparece cuando termina de calcularse el total.", color = bt.text2, style = BtLetra.Callout.estilo)
                } else {
                    LineaDeDesglose("Boletos", precio(cotizacion.subtotal))
                    if (cotizacion.discount > 0.0) LineaDeDesglose("Descuento", "−" + precio(cotizacion.discount))
                    LineaDeDesglose("Cargos por servicio", precio(cotizacion.fees))
                    LineaDeDesglose("IVA", precio(cotizacion.taxes))
                    cotizacion.partidasConTipo.forEach { p ->
                        Text(
                            "${p.quantity} × ${p.buyerTypeName ?: "Con descuento"} · ${precio(p.unitTotal)} c/u",
                            color = bt.goldText,
                            style = BtLetra.Caption.estilo.tnum(),
                        )
                    }
                    Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
                    LineaDeDesglose("Total", precio(estimatedTotal), fuerte = true)
                }
            }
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
        Spacer(Modifier.height(Esp.L))
        Text("Forma de pago", color = bt.text1, style = BtLetra.Headline.estilo, modifier = Modifier.semantics { heading() })
        Spacer(Modifier.height(Esp.S))
        methods.forEachIndexed { i, m ->
            val (etiqueta, icono, nota) = when (m) {
                "CARD" -> Triple("Tarjeta de crédito o débito", Ph.CreditCard, "Se abre el banco para confirmar el pago.")
                "SPEI" -> Triple("SPEI", Ph.Bank, "Te damos una CLABE y una referencia para transferir.")
                "OXXO" -> Triple("OXXO", Ph.Money, "Te damos una referencia para pagar en efectivo en la tienda.")
                else -> Triple(m, Ph.CreditCard, "")
            }
            FormaDePago(etiqueta, icono, elegido = method == m, conLinea = i > 0, onElegir = { method = m }, total = cotizacion?.takeIf { !cotizando }?.methodTotals?.get(m), ahorro = cotizacion?.takeIf { !cotizando }?.ahorroCon(m)) {
                if (m == "CARD" && showMsi) {
                    Text("Meses sin intereses", color = bt.text2, style = BtLetra.Callout.estilo)
                    Spacer(Modifier.height(Esp.S))
                    // Planes en renglones que se acomodan solos: con letra grande no se aprietan cinco fichas en una fila.
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                        msiPlans.forEach { plan ->
                            FichaDePlan(if (plan == 1) "Un pago" else "$plan", activa = installments == plan) { installments = plan }
                        }
                    }
                    Text(
                        if (installments > 1) "$installments pagos de ${precio(estimatedTotal / installments)}, sin intereses si tu banco los ofrece"
                        else "Si el banco no ofrece meses sin intereses en este comercio, se cobra de contado.",
                        color = bt.text2,
                        style = BtLetra.Callout.estilo,
                        modifier = Modifier.padding(top = Esp.S),
                    )
                }
                if (nota.isNotEmpty()) Text(nota, color = bt.text2, style = BtLetra.Callout.estilo, modifier = Modifier.padding(top = if (m == "CARD" && showMsi) Esp.Mini else 0.dp))
            }
        }

        Spacer(Modifier.height(Esp.S))
        Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
        if (!pedirContacto) {
            Row(Modifier.fillMaxWidth().heightIn(min = 64.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Ph.EnvelopeSimple, contentDescription = null, tint = bt.text2, modifier = Modifier.size(24.dp))
                Spacer(Modifier.width(Esp.M - Esp.Mini))
                Column(Modifier.weight(1f)) {
                    Text("Los boletos llegan a", color = bt.text2, style = BtLetra.Callout.estilo)
                    Text(email, color = bt.text1, style = BtLetra.BodyStrong.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                EnlaceDeAccion("Cambiar") { cambiarContacto = true }
            }
        } else {
            Spacer(Modifier.height(Esp.M))
            Text(
                if (faltaContacto) "¿A quién le mandamos los boletos?" else "Datos para los boletos",
                color = bt.text1,
                style = BtLetra.BodyStrong.estilo,
            )
            Spacer(Modifier.height(Esp.S))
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
            Spacer(Modifier.height(Esp.S))
        }

        if (eventId != null) {
            if (verCodigo || !codigoPromo.isNullOrBlank()) {
                Spacer(Modifier.height(Esp.S))
                CampoDeCodigo(eventId = eventId, correo = email, aplicado = codigoPromo, onCambio = onCodigoPromo)
                if (codigoPromo.isNullOrBlank() && !avisoCodigo.isNullOrBlank()) {
                    Spacer(Modifier.height(Esp.Mini))
                    Text(
                        avisoCodigo,
                        color = Marca.Aviso,
                        style = Tipo.Secundario,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
            } else {
                EnlaceDeAccion("¿Tienes un código de descuento?") { verCodigo = true }
            }
        }

        // Solo en compilaciones de desarrollo: un texto técnico no llega a la tienda (capataz r3, B-05).
        config?.takeIf { it.demo && BuildConfig.DEBUG }?.let {
            Spacer(Modifier.height(Esp.S))
            Text("Modo demostración: no se hace ningún cargo real.", color = Marca.Aviso, style = Tipo.Etiqueta)
        }

        (conflicto?.let { avisoDeConflicto(it) { monto -> precio(monto) } } ?: avisoDeFalloDePago(error))?.let { aviso ->
            val tono = if (aviso.soloAviso) Marca.Aviso else Marca.Peligro
            Spacer(Modifier.height(Esp.S))
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(tono.copy(alpha = 0.12f))
                    .border(1.dp, tono.copy(alpha = 0.5f), RoundedCornerShape(12.dp)).padding(Esp.S + Esp.Mini),
                verticalArrangement = Arrangement.spacedBy(Esp.Mini),
            ) {
                Text(aviso.titulo, color = tono, style = Tipo.Cuerpo.seminegrita())
                Text(aviso.detalle, color = Marca.Tinta, style = Tipo.Secundario)
                if (aviso.continuarCompra) {
                    TextButton(onClick = onContinuarCompra, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text("Continuar mi compra", color = Marca.Dorado, style = Tipo.Cuerpo)
                    }
                }
                if (aviso.elegirDeNuevo) {
                    TextButton(onClick = onVolver, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text(aviso.etiquetaElegir, color = Marca.Dorado, style = Tipo.Cuerpo)
                    }
                }
                if (aviso.compraEnProceso) {
                    TextButton(onClick = { onRevisarCompra(aviso.publicIdDeCompra) }, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text(aviso.etiquetaRevisar, color = Marca.Dorado, style = Tipo.Cuerpo)
                    }
                    // «Revisar otra vez»: repite el pago con la misma llave de idempotencia (no crea otra orden).
                    TextButton(
                        onClick = {
                            val ahora = System.currentTimeMillis()
                            if (!listoParaPagar || toqueRepetido(ahora, ultimoToque)) return@TextButton
                            ultimoToque = ahora
                            onPagar(name, email, phone, method, if (showMsi && installments > 1) installments else null)
                        },
                        modifier = Modifier.heightIn(min = Alto.Toque),
                    ) {
                        Text(aviso.etiquetaOtraVez, color = Marca.Dorado, style = Tipo.Cuerpo)
                    }
                }
            }
        }

        Spacer(Modifier.height(Esp.L))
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
                    icono = if (method == "CARD" && listoParaPagar) Ph.LockFill else null,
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
            imagen = eventoImagen,
            nombre = name,
            correo = email,
            onSeguirExplorando = onSeguirExplorando,
        )
        return
    }
    Box(Modifier.fillMaxSize().background(Marca.Fondo)) {
        // En tableta el formulario se centra con tope: un campo de 1000 dp no se lee; acostado va en dos columnas.
        ContenidoCentrado(maximo = if (dosColumnas) Adaptable.AnchoForma * 2 else Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize().imePadding()) {
                BarraTitulo("Pago", onVolver = onVolver)
                // El reloj del apartado corre desde que se aparta el lugar: se ve siempre, aunque el formulario se desplace.
                if (!expiresAt.isNullOrBlank()) BandaDeApartado(restante = remain, vencido = expired, onVolver = onVolver)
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
 * «Tu apartado vence en 14:45». Fija bajo el título; a los 2 minutos se pone roja y al vencer dice qué hacer (volver a
 * elegir). Es el mismo reloj del pie de pago: pagar o dejarlo vencer, sin sorpresas.
 */
@Composable
private fun BandaDeApartado(restante: Int, vencido: Boolean, onVolver: () -> Unit) {
    val bt = LocalBt.current
    val urgente = vencido || restante < 120
    val color = if (urgente) bt.danger else bt.goldText
    Row(
        Modifier
            .padding(horizontal = Adaptable.Margen, vertical = Esp.S)
            .fillMaxWidth()
            .clip(RoundedCornerShape(BtRadio.Md))
            .background(if (urgente) bt.dangerWash else bt.goldWash)
            .heightIn(min = Alto.Toque + Esp.S)
            .padding(horizontal = Esp.M, vertical = Esp.S)
            .semantics(mergeDescendants = true) {
                contentDescription = if (vencido) "Tu apartado venció" else "Tu lugar está apartado. Te quedan ${formatMmSs(restante)}"
            },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Ph.Clock, contentDescription = null, tint = color, modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Column(Modifier.weight(1f)) {
            Text(if (vencido) "Tu apartado venció" else "Tu apartado vence en", color = bt.text1, style = BtLetra.Body.estilo)
            if (vencido) Text("Vuelve a elegir tus boletos para apartarlos de nuevo.", color = bt.text2, style = BtLetra.Callout.estilo)
        }
        if (vencido) {
            TextButton(onClick = onVolver, modifier = Modifier.heightIn(min = Alto.Toque)) {
                Text("Elegir de nuevo", color = bt.goldText, style = Tipo.Secundario.seminegrita())
            }
        } else {
            Text(formatMmSs(restante), color = color, style = BtLetra.Subhead.estilo.tnum())
        }
    }
}

/** Texto dorado que se toca («Ver desglose», «Cambiar», «¿Tienes un código…?»): 48 dp de alto, sin caja. */
@Composable
private fun EnlaceDeAccion(texto: String, onClick: () -> Unit) {
    val bt = LocalBt.current
    Box(
        Modifier
            .heightIn(min = Alto.Toque)
            .clip(RoundedCornerShape(BtRadio.Pill))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Esp.S),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, color = bt.goldText, style = BtLetra.Callout.estilo.seminegrita())
    }
}

@Composable
private fun LineaDeDesglose(etiqueta: String, valor: String, fuerte: Boolean = false) {
    val bt = LocalBt.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(etiqueta, color = if (fuerte) bt.text1 else bt.text2, style = if (fuerte) BtLetra.BodyStrong.estilo else BtLetra.Callout.estilo, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(Esp.S))
        Text(valor, color = bt.text1, style = (if (fuerte) BtLetra.BodyStrong.estilo else BtLetra.Callout.estilo).tnum())
    }
}

/**
 * Una forma de pago: círculo, nombre e ícono a la derecha, en una sola capa con línea de 1 px. Lo que cuelga de la elegida
 * (meses sin intereses, qué pasa al pagar) se despliega debajo, alineado con el nombre.
 */
@Composable
private fun FormaDePago(
    etiqueta: String,
    icono: ImageVector,
    elegido: Boolean,
    conLinea: Boolean,
    onElegir: () -> Unit,
    /** Total de la compra con esta forma, cuando no todas cuestan igual. */
    total: Double? = null,
    ahorro: Double? = null,
    detalle: @Composable ColumnScope.() -> Unit,
) {
    val bt = LocalBt.current
    Column(Modifier.fillMaxWidth()) {
        if (conLinea) Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .selectable(selected = elegido, role = Role.RadioButton, onClick = onElegir),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(24.dp).border(2.dp, if (elegido) bt.gold else bt.text3, CircleShape), contentAlignment = Alignment.Center) {
                if (elegido) Box(Modifier.size(12.dp).background(bt.gold, CircleShape))
            }
            Spacer(Modifier.width(Esp.M))
            Column(Modifier.weight(1f)) {
                Text(etiqueta, color = bt.text1, style = BtLetra.BodyStrong.estilo)
                if (ahorro != null) Text("Ahorras ${precio(ahorro)}", color = bt.success, style = BtLetra.Callout.estilo.tnum())
            }
            if (total != null) {
                Text(precio(total), color = bt.text1, style = BtLetra.BodyStrong.estilo.tnum(), maxLines = 1, modifier = Modifier.padding(horizontal = Esp.S))
            }
            Icon(icono, contentDescription = null, tint = bt.text1, modifier = Modifier.size(24.dp))
        }
        if (elegido) Column(Modifier.fillMaxWidth().padding(start = 40.dp, bottom = Esp.M), content = detalle)
    }
}

/** «Un pago», «3», «6»…: ficha de plan a meses; la elegida lleva lavado dorado y filo dorado. */
@Composable
private fun FichaDePlan(texto: String, activa: Boolean, onClick: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Box(
        Modifier
            .defaultMinSize(minWidth = 52.dp, minHeight = Alto.Toque)
            .clip(forma)
            .background(if (activa) bt.goldWash else bt.surface2)
            .border(if (activa) 1.5.dp else 1.dp, if (activa) bt.gold else bt.line, forma)
            .selectable(selected = activa, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, color = if (activa) bt.goldText else bt.text1, style = BtLetra.BodyStrong.estilo.tnum(), maxLines = 1)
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
