package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.AvisoDePago
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.BuyerTypeChoice
import mx.boletera.mobile.data.CartQuote
import mx.boletera.mobile.data.ConflictoDeOrden
import mx.boletera.mobile.data.CreatedOrder
import mx.boletera.mobile.data.PaymentAction
import mx.boletera.mobile.data.PaymentConfig
import mx.boletera.mobile.data.ResultadoDeCodigo
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.avisoDeConflicto
import mx.boletera.mobile.data.avisoDeFalloDePago
import mx.boletera.mobile.data.correoPlausible
import mx.boletera.mobile.data.cotizacionImpideElPago
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.data.maximoParaTipo
import mx.boletera.mobile.data.puedePagar
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.toqueRepetido
import mx.boletera.mobile.data.validarTipos
import mx.boletera.mobile.ui.ContactoDelPago
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.recintoCorto
import mx.boletera.mobile.ui.copiar
import mx.boletera.mobile.ui.openCustomTab

/*
 * Pago, sistema v4 (maqueta 05-pago). Solo cambia lo que se ve: el apartado y su cuenta atrás, el total y el desglose que manda el
 * servidor, los tipos de boleto, el cupón, los métodos y los meses sin intereses, los avisos de error y el candado contra el doble
 * toque son los mismos de la pantalla de antes. Con el teléfono acostado o la tableta horizontal son las mismas piezas en dos columnas
 * (`acostado`): el evento, el desglose y el total con «Pagar» a la izquierda; los datos y la forma de pago a la derecha.
 * Mismos nombres, orden y textos que el Pago de iPhone (`V4Pago.swift`).
 */

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun V4PagoScreen(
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
    cantidad: Int = 0,
    tipos: List<BuyerTypeChoice> = emptyList(),
    seleccion: Map<String, Int> = emptyMap(),
    cotizacion: CartQuote? = null,
    cotizando: Boolean = false,
    errorCotizacion: String? = null,
    onElegirTipo: (typeId: String, cantidad: Int) -> Unit = { _, _ -> },
    onRecotizar: () -> Unit = {},
    /** Forma de pago y meses que la persona tiene elegidos: la cotización los lleva y se recalcula al cambiarlos. */
    onPago: (metodo: String, meses: Int?) -> Unit = { _, _ -> },
    /** Un 409 con código estable al crear la orden (lugares en otra orden, el total cambió): manda sobre `error`. */
    conflicto: ConflictoDeOrden? = null,
    /** «Continuar mi compra»: retoma la orden propia que el servidor devolvió en el 409. */
    onContinuarCompra: () -> Unit = {},
    /** «Ver mi compra» (con la orden) o «Ir a Mis boletos» del aviso de compra en proceso: nunca vuelve a la pantalla de pago. */
    onRevisarCompra: (publicId: String?) -> Unit = {},
    eventDetail: String = "",
    eventId: String? = null,
    codigoPromo: String? = null,
    onCodigoPromo: (String?) -> Unit = {},
    avisoCodigo: String? = null,
    eventoInicio: String? = null,
    /** `timezone` del evento (IANA): la hora que se paga es la de su recinto; null = Ciudad de México. */
    eventoZona: String? = null,
    eventoLugar: String = "",
    eventoImagen: String? = null,
    defaultPhone: String = "",
    onSeguirExplorando: (() -> Unit)? = null,
    /** Nombre de la zona apartada («Platea baja»). */
    zona: String = "",
    /** Arte del evento (recorte del cartel y matiz del tinte). */
    eventoArte: ArteEvento? = null,
    /** La persona escribió o cambió algo: sigue en el pago (renovar el apartado). */
    onActividad: () -> Unit = {},
    /** Forma de pago y meses que ya se habían elegido: si la pantalla se vuelve a crear no se pierden. */
    metodoInicial: String = "CARD",
    mesesInicial: Int? = null,
    /** Lo escrito en «Tus datos»: lo guarda quien llama. */
    contacto: ContactoDelPago = remember { ContactoDelPago(defaultName, defaultEmail, defaultPhone) },
) {
    val ctx = LocalContext.current
    // Teléfono acostado o tableta horizontal: dos columnas.
    val acostado = v4Forma().acostada
    var name by contacto::nombre
    var email by contacto::correo
    var phone by contacto::celular
    var method by remember { mutableStateOf(metodoInicial) }
    var installments by remember { mutableIntStateOf(mesesInicial ?: 1) }
    // Un doble toque a «Pagar» no manda dos pedidos: el segundo se ignora aunque el estado de «procesando» aún no llegue.
    var ultimoToque by rememberSaveable { mutableStateOf<Long?>(null) }
    var editando by contacto::editando
    // Lo escrito con el teclado del sistema no llega como toque: cuenta el campo que cambia.
    LaunchedEffect(Unit) { snapshotFlow { name + email + phone }.drop(1).collect { onActividad() } }

    val metodos = config?.methods?.ifEmpty { listOf("CARD", "SPEI", "OXXO") } ?: listOf("CARD", "SPEI", "OXXO")
    val msiMin = config?.msiMinTotal ?: 1500.0
    val planes = V4PagoLogica.planes(config?.plans?.ifEmpty { listOf(1, 3, 6, 9, 12) } ?: listOf(1, 3, 6, 9, 12))
    val mostrarMsi = method == "CARD" && estimatedTotal >= msiMin
    // Avisa lo que el servidor rechazaría (p. ej. «Niño» sin ningún boleto general) antes de enviar.
    val avisoTipos = validarTipos(cantidad, tipos.map { it.type }, seleccion)
    val cotizacionFallida = cotizacionImpideElPago(errorCotizacion, seleccion, codigoPromo)
    val mesesElegidos = if (mostrarMsi && installments > 1) installments else null
    LaunchedEffect(method, mesesElegidos) { onPago(method, mesesElegidos) }

    // La cuenta atrás: una sola lectura por segundo, y solo se recompone lo que la lee (la pastilla y, al vencer, la pantalla).
    val ahora = remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(expiresAt) {
        if (expiresAt.isNullOrBlank()) return@LaunchedEffect
        while (true) {
            val ahoraMs = System.currentTimeMillis()
            ahora.longValue = ahoraMs
            if ((V4PagoLogica.segundosHasta(expiresAt, ahoraMs) ?: 0) <= 0) break
            delay(1000)
        }
    }
    val vencido by remember(expiresAt) {
        derivedStateOf { (V4PagoLogica.segundosHasta(expiresAt, ahora.longValue) ?: 1) <= 0 }
    }
    val listoParaPagar = puedePagar(busy, vencido, cotizando, avisoTipos, cotizacionFallida, name, email)

    // El banco se abre una sola vez por orden: si la actividad se recrea (tema, idioma) no vuelve a abrirse encima de la compra.
    var bancoAbierto by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(lastOrder) {
        val url = lastOrder?.paymentAction?.redirectUrl
        if (!url.isNullOrBlank() && url != bancoAbierto) {
            bancoAbierto = url
            openCustomTab(ctx, url)
        }
    }

    // Con o sin acción de pago (un pedido de contado no trae referencia ni banco): el pedido ya existe y se confirma aquí.
    val pedidoCreado = lastOrder?.let { it.paymentAction ?: PaymentAction(null, null, null, null, null, null, null) }
    if (pedidoCreado != null) {
        // El pedido ya existe: la pantalla pasa a la Compra terminada (referencia, banco y «Ver mis boletos»); el formulario ya no se edita.
        V4CompraScreen(
            eventTitle = eventTitle,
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
            zonaHoraria = eventoZona,
            lugar = eventoLugar,
            imagen = eventoImagen,
            arte = eventoArte,
            nombre = name,
            correo = email,
            zona = zona,
            cantidad = cantidad,
            onSeguirExplorando = onSeguirExplorando,
        )
        return
    }

    val matiz = rememberMatizDelEvento(eventoArte, eventoImagen)
    V4Tema(matiz = matiz, ancho = if (acostado) V4Forma.ANCHO_CONTENIDO else v4AnchoDeLectura()) {
        // Con sesión no se vuelve a pedir nombre ni correo: se ve en una línea y un lápiz. Los campos salen solo si falta un dato
        // de la cuenta o si la persona toca el lápiz.
        val datosDeCuenta = defaultName.isNotBlank() && correoPlausible(defaultEmail)
        val deshabilitar = vencido || busy
        val fallo = conflicto?.let { avisoDeConflicto(it) { monto -> precio(monto) } } ?: avisoDeFalloDePago(error)
        val pagar: () -> Unit = pagar@{
            val ahoraMs = System.currentTimeMillis()
            if (!listoParaPagar || toqueRepetido(ahoraMs, ultimoToque)) return@pagar
            ultimoToque = ahoraMs
            onPagar(name, email, phone, method, if (mostrarMsi && installments > 1) installments else null)
        }
        val evento: @Composable () -> Unit = {
            V4PagoEvento(
                titulo = eventTitle,
                inicioIso = eventoInicio,
                zonaHoraria = eventoZona,
                respaldoDeFecha = eventDetail,
                lugar = eventoLugar,
                imagen = eventoImagen,
                arte = eventoArte,
                zona = zona,
                lugares = seatSummary,
            )
            if (vencido) {
                V4PagoAviso(
                    "El apartado venció y los lugares se liberaron. Vuelve al evento para elegir otra vez.",
                    V4PagoTonoAviso.Aviso,
                )
            }
        }
        val formulario: @Composable () -> Unit = {
            if (tipos.isNotEmpty() && cantidad > 0) {
                V4PagoTipos(
                    cantidad = cantidad,
                    tipos = tipos,
                    seleccion = seleccion,
                    cotizacion = cotizacion?.takeIf { !cotizando },
                    avisoTipos = avisoTipos,
                    deshabilitar = deshabilitar,
                    onElegirTipo = onElegirTipo,
                )
            }
            V4PagoComprador(
                nombre = name,
                correo = email,
                celular = phone,
                onNombre = { name = it },
                onCorreo = { email = it },
                onCelular = { phone = it },
                datosDeCuenta = datosDeCuenta,
                editando = editando,
                onEditar = { editando = it },
                habilitado = !vencido,
            )
            V4PagoMetodos(
                metodos = metodos,
                metodo = method,
                onMetodo = {
                    method = it
                    if (it != "CARD") installments = 1
                },
                mostrarMsi = mostrarMsi,
                planes = planes,
                plan = installments,
                onPlan = { installments = it },
                total = estimatedTotal,
                // Mientras se vuelve a cotizar, los totales de antes ya no valen: las filas dicen que se calculan, sin brincar.
                cotizacion = cotizacion?.takeIf { !cotizando },
                calculando = cotizando && !cotizacion?.methodTotals.isNullOrEmpty(),
                habilitado = !vencido,
            )
            if (eventId != null) {
                V4PagoCodigo(
                    eventId = eventId,
                    correo = email,
                    aplicado = codigoPromo,
                    aviso = avisoCodigo,
                    onCambio = onCodigoPromo,
                )
            }
        }
        val totales: @Composable () -> Unit = {
            V4PagoTotales(
                resumenDeBoletos = V4PagoLogica.resumenDeBoletos(cantidad, zona),
                total = estimatedTotal,
                cotizacion = cotizacion,
                cotizando = cotizando,
                errorCotizacion = errorCotizacion,
                avisoTipos = avisoTipos,
                onRecotizar = onRecotizar,
                conTotal = !acostado,
            )
            // Solo en compilaciones de desarrollo: un texto técnico no llega a la tienda (capataz r3, B-05).
            if (config?.demo == true && BuildConfig.DEBUG) {
                V4PagoAviso("Modo demostración: no se hace ningún cargo real.", V4PagoTonoAviso.Info)
            }
        }
        val pie: @Composable () -> Unit = {
            V4PagoPie(
                vencido = vencido,
                procesando = busy,
                calculando = cotizando,
                listo = listoParaPagar,
                metodo = method,
                total = estimatedTotal,
                faltanDatos = name.isBlank() || !correoPlausible(email),
                conMeses = mostrarMsi && installments > 1,
                meses = installments,
                fallo = fallo.takeIf { !acostado },
                conTotal = acostado,
                onVolver = onVolver,
                onContinuarCompra = onContinuarCompra,
                onRevisarCompra = onRevisarCompra,
                onPagar = pagar,
            )
        }
        // Acostado, la cámara y la barra de navegación quedan a los lados.
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)).imePadding()) {
            V4PagoBarra(expiresAt = expiresAt, ahora = ahora, vencido = vencido, onVolver = onVolver)
            if (acostado) {
                val izquierda = rememberScrollState()
                // Un error del cobro va arriba de la columna de «Pagar»: se sube para que se lea.
                LaunchedEffect(fallo) { if (fallo != null) izquierda.animateScrollTo(0) }
                Row(Modifier.weight(1f).fillMaxWidth()) {
                    Column(Modifier.weight(1f).fillMaxHeight()) {
                        V4PagoColumna(izquierda, Modifier.weight(1f)) {
                            if (fallo != null && !vencido) V4PagoFallo(fallo, onVolver, onContinuarCompra, onRevisarCompra, pagar)
                            evento()
                            totales()
                        }
                        pie()
                    }
                    V4PagoColumna(rememberScrollState(), Modifier.weight(1f).fillMaxHeight(), Modifier.navigationBarsPadding()) { formulario() }
                }
            } else {
                V4PagoColumna(rememberScrollState(), Modifier.weight(1f)) {
                    evento()
                    formulario()
                    totales()
                }
                pie()
            }
        }
    }
}

/** Una columna del Pago que se desliza. */
@Composable
private fun V4PagoColumna(
    desliza: ScrollState,
    modifier: Modifier,
    dentro: Modifier = Modifier,
    contenido: @Composable () -> Unit,
) {
    Column(
        modifier
            .fillMaxWidth()
            .verticalScroll(desliza)
            .then(dentro)
            .padding(horizontal = V4Dim.Pad, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        contenido()
        Spacer(Modifier.height(4.dp))
    }
}

// ── Barra de arriba ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Volver, «Pago» al centro y la cuenta atrás del apartado a la derecha. */
@Composable
private fun V4PagoBarra(
    expiresAt: String?,
    ahora: androidx.compose.runtime.LongState,
    vencido: Boolean,
    onVolver: () -> Unit,
) {
    val c = LocalV4.current
    val grande = letraGrande()
    Box(
        Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .heightIn(min = V4Dim.Tap),
    ) {
        V4BotonIcono(glifo = V4Gl.CaretLeft, descripcion = "Volver", onClick = onVolver, modifier = Modifier.align(Alignment.CenterStart))
        Text(
            "Pago",
            color = c.tx,
            style = V4Letra.Section,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                // Con letra grande el reloj crece y el título centrado quedaba pegado a él: va junto a «Volver».
                .align(if (grande) Alignment.CenterStart else Alignment.Center)
                .padding(start = if (grande) 60.dp else 112.dp, end = 112.dp)
                .semantics { heading() },
        )
        Box(Modifier.align(Alignment.CenterEnd)) {
            val segundos = V4PagoLogica.segundosHasta(expiresAt, ahora.longValue)
            when (val reloj = V4PagoLogica.reloj(segundos, vencido)) {
                V4PagoReloj.Oculto -> Spacer(Modifier.size(44.dp))
                is V4PagoReloj.Corriendo -> V4PagoCuentaAtras(reloj.segundos)
                V4PagoReloj.Vencido -> V4PagoVencio()
            }
        }
    }
}

/** Anillo que se vacía y «9:40». Roja con menos de 2 minutos. */
@Composable
private fun V4PagoCuentaAtras(segundos: Int) {
    val c = LocalV4.current
    var maximo by remember { mutableIntStateOf(0) }
    LaunchedEffect(segundos) { if (segundos > maximo) maximo = segundos }
    val poco = V4PagoLogica.porVencer(segundos)
    val color = if (poco) c.bad else c.tx
    val lleno = V4PagoLogica.fraccion(segundos, maxOf(maximo, segundos))
    val texto = V4PagoLogica.mmSs(segundos)
    Row(
        Modifier
            .heightIn(min = 44.dp)
            .clip(CircleShape)
            .background(if (poco) c.badBg else c.bg2)
            .padding(start = 12.dp, end = 16.dp)
            .semantics(mergeDescendants = true) { contentDescription = "Tu apartado vence en $texto" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val pista = c.line2
        Canvas(Modifier.size(24.dp)) {
            val trazo = 3.dp.toPx()
            val lado = size.minDimension - trazo
            val esquina = Offset(trazo / 2f, trazo / 2f)
            val medida = Size(lado, lado)
            drawArc(pista, startAngle = 0f, sweepAngle = 360f, useCenter = false, topLeft = esquina, size = medida, style = Stroke(trazo))
            drawArc(
                color,
                startAngle = -90f,
                sweepAngle = 360f * lleno,
                useCenter = false,
                topLeft = esquina,
                size = medida,
                style = Stroke(trazo, cap = StrokeCap.Round),
            )
        }
        Spacer(Modifier.width(8.dp))
        Text(texto, color = color, style = V4Letra.Strong.copy(fontFeatureSettings = "tnum"), maxLines = 1)
    }
}

@Composable
private fun V4PagoVencio() {
    val c = LocalV4.current
    Row(
        Modifier
            .heightIn(min = 44.dp)
            .clip(CircleShape)
            .background(c.badBg)
            .padding(horizontal = 16.dp)
            .semantics(mergeDescendants = true) { contentDescription = "Tu apartado venció" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(V4Gl.ClockCountdownFill, c.bad, tam = 18.dp)
        Spacer(Modifier.width(6.dp))
        Text("Venció", color = c.bad, style = V4Letra.Strong, maxLines = 1)
    }
}

// ── Avisos ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

private enum class V4PagoTonoAviso { Info, Aviso, Error }

/** Un aviso del pago (modo demostración, un error, un recordatorio): glifo y texto sobre un fondo suave del color del tono. */
@Composable
private fun V4PagoAviso(texto: String, tono: V4PagoTonoAviso, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val (fondo, color, glifo) = when (tono) {
        V4PagoTonoAviso.Info -> Triple(c.infoBg, c.info, V4Gl.InfoFill)
        V4PagoTonoAviso.Aviso -> Triple(c.warnBg, c.warn, V4Gl.WarningFill)
        V4PagoTonoAviso.Error -> Triple(c.badBg, c.bad, V4Gl.WarningOctagonFill)
    }
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(V4Dim.RMd))
            .background(fondo)
            .padding(16.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(glifo, color, tam = 20.dp)
        Text(texto, color = c.tx, style = V4Letra.Body, modifier = Modifier.weight(1f))
    }
}

// ── Evento ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** El evento que se paga: cartel, título, cuándo y dónde, y la zona con sus lugares. */
@Composable
private fun V4PagoEvento(
    titulo: String,
    inicioIso: String?,
    zonaHoraria: String?,
    respaldoDeFecha: String,
    lugar: String,
    imagen: String?,
    arte: ArteEvento?,
    zona: String,
    lugares: String,
) {
    val c = LocalV4.current
    // La hora va en 24 h en toda la app: se arma aquí desde la fecha del evento y no con el texto que ya venía hecho.
    val cuando = V4InicioBoletoLogica.fechaYHoraEn(inicioIso, zonaHoraria).ifBlank { respaldoDeFecha.ifBlank { "Fecha por confirmar" } }
    val linea = listOfNotNull(cuando, recintoCorto(lugar)).joinToString(" · ")
    V4Tarjeta(relleno = PaddingValues(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            V4ImagenEvento(
                url = imagen,
                titulo = titulo,
                modifier = Modifier.size(width = 74.dp, height = 98.dp).clip(RoundedCornerShape(V4Dim.RSm)),
                arte = arte,
                uso = UsoArte.CARTEL,
                anchoPx = 240,
                tituloDeRespaldo = false,
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    titulo,
                    color = c.tx,
                    style = V4Letra.Section,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                V4Renglones(linea, color = c.tx2, style = V4Letra.Meta)
                if (zona.isNotBlank()) V4PagoEtiquetaDeZona(zona)
                if (lugares.isNotBlank()) Text(lugares, color = c.tx2, style = V4Letra.Meta, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** «Platea baja» con su butaca, en el tinte del evento. */
@Composable
private fun V4PagoEtiquetaDeZona(nombre: String) {
    val tinte = LocalV4Tinte.current
    Row(
        Modifier
            .heightIn(min = 30.dp)
            .clip(CircleShape)
            .background(tinte.evSoft)
            .padding(horizontal = 12.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(V4Gl.ArmchairFill, tinte.evInk, tam = 15.dp)
        Spacer(Modifier.width(6.dp))
        Text(nombre, color = tinte.evInk, style = V4Letra.LabelStrong, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

// ── Comprador ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Con quién se compra: iniciales, nombre y correo en una línea y un lápiz para cambiarlos. Si la cuenta no trae los datos completos
 * (o la persona toca el lápiz) se abren los tres campos de siempre, con las mismas validaciones.
 */
@Composable
private fun V4PagoComprador(
    nombre: String,
    correo: String,
    celular: String,
    onNombre: (String) -> Unit,
    onCorreo: (String) -> Unit,
    onCelular: (String) -> Unit,
    datosDeCuenta: Boolean,
    editando: Boolean,
    onEditar: (Boolean) -> Unit,
    habilitado: Boolean,
) {
    val c = LocalV4.current
    if (datosDeCuenta && !editando) {
        val iniciales = V4PagoLogica.iniciales(nombre, correo)
        V4Tarjeta(relleno = PaddingValues(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(56.dp).clip(CircleShape).background(c.ink), contentAlignment = Alignment.Center) {
                    if (iniciales.isEmpty()) {
                        V4Icono(V4Gl.UserCircleFill, c.onInk, tam = 28.dp)
                    } else {
                        Text(iniciales, color = c.onInk, style = V4Letra.FigS, maxLines = 1)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(nombre, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    // Aquí llegan los boletos: el correo se lee entero, nunca con «…».
                    Text(correo.v4CorreoAlPintar(), color = c.tx2, style = if (letraGrande()) V4Letra.Meta else V4Letra.Body)
                }
                Box(
                    Modifier
                        .size(V4Dim.Tap)
                        .clip(CircleShape)
                        .clickable(enabled = habilitado, role = Role.Button, onClickLabel = "Cambiar mis datos") { onEditar(true) }
                        .semantics { contentDescription = "Cambiar mis datos" },
                    contentAlignment = Alignment.Center,
                ) {
                    V4Icono(V4Gl.Pencil, c.tx2, tam = 22.dp)
                }
            }
        }
    } else {
        V4Tarjeta(relleno = PaddingValues(20.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Tus datos", color = c.tx, style = V4Letra.Section, modifier = Modifier.weight(1f).semantics { heading() })
                    if (datosDeCuenta && nombre.isNotBlank() && correoPlausible(correo)) {
                        Box(
                            Modifier
                                .heightIn(min = V4Dim.Tap)
                                .widthIn(min = V4Dim.Tap)
                                .clip(CircleShape)
                                .clickable(role = Role.Button) { onEditar(false) }
                                .padding(horizontal = 12.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("Listo", color = c.tx, style = V4Letra.Strong)
                        }
                    }
                }
                V4Campo(
                    valor = nombre,
                    onCambio = onNombre,
                    etiqueta = "Nombre completo",
                    marcador = "Nombre y apellido",
                    habilitado = habilitado,
                    teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                )
                V4Campo(
                    valor = correo,
                    onCambio = onCorreo,
                    etiqueta = "Correo",
                    marcador = "nombre@correo.com",
                    error = if (correo.isNotBlank() && !correoPlausible(correo)) "Escribe el correo completo, como nombre@correo.com." else null,
                    habilitado = habilitado,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                )
                V4Campo(
                    valor = celular,
                    onCambio = onCelular,
                    etiqueta = "Celular (opcional)",
                    marcador = "10 dígitos",
                    habilitado = habilitado,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
                )
                Text("Aquí te mandamos tus boletos y el comprobante.", color = c.tx2, style = V4Letra.Meta)
            }
        }
    }
}

// ── Tipos de boleto ────────────────────────────────────────────────────────────────────────────────────────────────────

/** «Tipo de boleto» (niño, estudiante…) cuando la zona los tiene: un renglón por tipo con − y +. Mismas cantidades, topes y avisos. */
@Composable
private fun V4PagoTipos(
    cantidad: Int,
    tipos: List<BuyerTypeChoice>,
    seleccion: Map<String, Int>,
    cotizacion: CartQuote?,
    avisoTipos: String?,
    deshabilitar: Boolean,
    onElegirTipo: (String, Int) -> Unit,
) {
    val c = LocalV4.current
    V4Tarjeta(relleno = PaddingValues(20.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Tipo de boleto", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
            Text(
                if (cantidad == 1) "Tienes 1 boleto. Si no marcas descuento, es general."
                else "Tienes $cantidad boletos. Los que no marques son generales.",
                color = c.tx2,
                style = V4Letra.Meta,
            )
            tipos.forEach { opcion ->
                val tipo = opcion.type
                val elegidos = seleccion[tipo.id] ?: 0
                val tope = maximoParaTipo(cantidad, tipo, seleccion)
                V4PagoTipoFila(
                    nombre = tipo.name,
                    descuento = tipo.discountPercent,
                    precioUnitario = opcion.allInPrice,
                    maximo = tipo.maxPerOrder,
                    conGeneral = tipo.requiresGeneral,
                    nota = tipo.doorNote,
                    elegidos = elegidos,
                    puedeQuitar = elegidos > 0 && !deshabilitar,
                    puedeAgregar = elegidos < tope && !deshabilitar,
                    onQuitar = { onElegirTipo(tipo.id, elegidos - 1) },
                    onAgregar = { onElegirTipo(tipo.id, elegidos + 1) },
                )
            }
            if (avisoTipos != null) V4PagoAviso(avisoTipos, V4PagoTonoAviso.Aviso)
            val conTipo = cotizacion?.partidasConTipo.orEmpty()
            if (conTipo.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    conTipo.forEach { p ->
                        Text(
                            "${p.quantity} × ${p.buyerTypeName ?: "Con descuento"} · ${precio(p.unitTotal)} c/u",
                            color = c.goldText,
                            style = V4Letra.LabelStrong.copy(fontFeatureSettings = "tnum"),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun V4PagoTipoFila(
    nombre: String,
    descuento: Int,
    precioUnitario: Double?,
    maximo: Int?,
    conGeneral: Boolean,
    nota: String?,
    elegidos: Int,
    puedeQuitar: Boolean,
    puedeAgregar: Boolean,
    onQuitar: () -> Unit,
    onAgregar: () -> Unit,
) {
    val c = LocalV4.current
    val grande = letraGrande()
    val textos: @Composable (Modifier) -> Unit = { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(nombre, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (descuento > 0) V4Insignia("−$descuento %", V4Tono.Ok)
            }
            if (precioUnitario != null) Text("${precio(precioUnitario)} c/u", color = c.tx2, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"))
            if (maximo != null) Text("Máximo $maximo por compra", color = c.tx2, style = V4Letra.Meta)
            if (conGeneral) Text("Va con al menos un boleto general", color = c.tx2, style = V4Letra.Meta)
            if (!nota.isNullOrBlank()) Text("En la puerta: $nota", color = c.tx2, style = V4Letra.Meta)
        }
    }
    val pasos: @Composable () -> Unit = {
        V4PagoPaso(V4Gl.Minus, "Quitar un boleto $nombre", puedeQuitar, onQuitar)
        Text(
            "$elegidos",
            color = c.tx,
            style = V4Letra.FigS,
            modifier = Modifier.widthIn(min = 24.dp),
            maxLines = 1,
        )
        V4PagoPaso(V4Gl.Plus, "Agregar un boleto $nombre", puedeAgregar, onAgregar)
    }
    if (grande) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            textos(Modifier.fillMaxWidth())
            Row(Modifier.align(Alignment.End), verticalAlignment = Alignment.CenterVertically) { pasos() }
        }
    } else {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            textos(Modifier.weight(1f))
            pasos()
        }
    }
}

/** − o +: círculo gris de 44 dp con 48 dp de zona táctil. */
@Composable
private fun V4PagoPaso(glifo: Int, descripcion: String, activo: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(V4Dim.Tap)
            .clip(CircleShape)
            .clickable(enabled = activo, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(44.dp).clip(CircleShape).background(c.bg2), contentAlignment = Alignment.Center) {
            V4Icono(glifo, if (activo) c.tx else c.tx3, tam = 18.dp)
        }
    }
}

// ── Método de pago ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** «Método de pago»: tarjeta, SPEI y OXXO con su ícono; con tarjeta y un total que llegue al mínimo del banco, los meses sin intereses. */
@Composable
private fun V4PagoMetodos(
    metodos: List<String>,
    metodo: String,
    onMetodo: (String) -> Unit,
    mostrarMsi: Boolean,
    planes: List<Int>,
    plan: Int,
    onPlan: (Int) -> Unit,
    total: Double,
    cotizacion: CartQuote?,
    calculando: Boolean,
    habilitado: Boolean,
) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            "Método de pago",
            color = c.tx2,
            style = V4Letra.LabelStrong,
            modifier = Modifier.padding(start = 4.dp, top = 8.dp).semantics { heading() },
        )
        V4Tarjeta {
            metodos.forEachIndexed { i, clave ->
                V4PagoMetodoFila(
                    clave = clave,
                    activo = metodo.equals(clave, ignoreCase = true),
                    conLinea = i < metodos.lastIndex || mostrarMsi,
                    habilitado = habilitado,
                    total = cotizacion?.methodTotals?.get(clave.uppercase()),
                    ahorro = cotizacion?.ahorroCon(clave),
                    calculando = calculando,
                    onElegir = { onMetodo(clave) },
                )
            }
            if (mostrarMsi) {
                Column(Modifier.fillMaxWidth().padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Meses sin intereses", color = c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.padding(horizontal = 16.dp))
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 2.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        planes.forEach { meses ->
                            V4PagoPlan(
                                meses = meses,
                                cuota = V4PagoLogica.cuota(total, meses),
                                activo = plan == meses,
                                habilitado = habilitado,
                                onElegir = { onPlan(meses) },
                            )
                        }
                    }
                    Text(
                        "Si el banco no los ofrece en este comercio, se cobra de contado.",
                        color = c.tx2,
                        style = V4Letra.Meta,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
            }
        }
    }
}

/** Un método: ícono, nombre, cómo se paga y el círculo de elegido. Con precios por forma de pago, también su total y lo que se ahorra. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4PagoMetodoFila(
    clave: String,
    activo: Boolean,
    conLinea: Boolean,
    habilitado: Boolean,
    total: Double?,
    ahorro: Double?,
    calculando: Boolean,
    onElegir: () -> Unit,
) {
    val c = LocalV4.current
    val nombre = V4PagoLogica.nombreDeMetodo(clave)
    val detalle = V4PagoLogica.detalleDeMetodo(clave)
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 72.dp)
                .selectable(selected = activo, enabled = habilitado, role = Role.RadioButton, onClick = onElegir)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            V4IconoModulo(V4PagoLogica.claveDeIcono(clave), tam = 48.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(nombre, color = c.tx, style = V4Letra.Strong)
                Text(detalle, color = c.tx2, style = V4Letra.Meta)
                if (calculando) Text("Calculando…", color = c.tx2, style = V4Letra.Strong, modifier = Modifier.padding(top = 2.dp))
                if (total != null) {
                    FlowRow(
                        Modifier.padding(top = 2.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(precio(total), color = c.tx, style = V4Letra.Strong.copy(fontFeatureSettings = "tnum"))
                        if (ahorro != null) Text("Ahorras ${precio(ahorro)}", color = c.ok, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"), modifier = Modifier.align(Alignment.CenterVertically))
                    }
                }
            }
            Box(
                Modifier
                    .size(30.dp)
                    .clip(CircleShape)
                    .then(if (activo) Modifier.background(c.ink) else Modifier.border(2.dp, c.line2, CircleShape)),
                contentAlignment = Alignment.Center,
            ) {
                if (activo) V4Icono(V4Gl.Check, c.onInk, tam = 16.dp)
            }
        }
        if (conLinea) Box(Modifier.padding(start = 80.dp).fillMaxWidth().height(1.dp).background(c.line))
    }
}

/** Un plan de meses sin intereses: «3 meses» y lo que se paga cada mes. El elegido lleva el filo de la tinta. */
@Composable
private fun V4PagoPlan(meses: Int, cuota: Double, activo: Boolean, habilitado: Boolean, onElegir: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    val etiqueta = V4PagoLogica.etiquetaDePlan(meses)
    Column(
        Modifier
            .widthIn(min = 96.dp)
            .heightIn(min = 58.dp)
            .clip(forma)
            .background(if (activo) c.card else c.bg2)
            .border(if (activo) 2.dp else 0.dp, if (activo) c.ink else Color.Transparent, forma)
            .selectable(selected = activo, enabled = habilitado, role = Role.RadioButton, onClick = onElegir)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(etiqueta, color = c.tx, style = V4Letra.Strong, maxLines = 1)
        Text(precio(cuota), color = c.tx2, style = V4Letra.Label.copy(fontFeatureSettings = "tnum"), maxLines = 1)
    }
}

// ── Código de descuento ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * «¿Tienes un código de descuento?»: valida el cupón con el servidor (`POST campaigns/validate-code`). Un 200 con `valid:false`
 * (código falso o vencido) NO se aplica y se dice el motivo; sin señal se dice y se puede volver a intentar. Mismo comportamiento
 * que `CampoDeCodigo`.
 */
@Composable
private fun V4PagoCodigo(
    eventId: String,
    correo: String,
    aplicado: String?,
    aviso: String?,
    onCambio: (String?) -> Unit,
) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val buyer = remember { SessionStore(contexto).let { BuyerApi(ApiClient(it), it) } }
    val alcance = rememberCoroutineScope()
    var abierto by remember { mutableStateOf(!aplicado.isNullOrBlank()) }
    var texto by remember { mutableStateOf("") }
    var validando by remember { mutableStateOf(false) }
    var mensaje by remember { mutableStateOf<String?>(null) }

    if (!abierto && aplicado.isNullOrBlank()) {
        V4Tarjeta(onClick = { abierto = true }, relleno = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                V4Icono(V4Gl.Tag, c.tx2, tam = 22.dp)
                Text("¿Tienes un código de descuento?", color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                V4Icono(V4Gl.CaretRight, c.tx3, tam = 16.dp)
            }
        }
        return
    }
    V4Tarjeta(relleno = PaddingValues(20.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!aplicado.isNullOrBlank()) {
                Row(Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "Código $aplicado aplicado. El total ya lo incluye.",
                        color = c.goldText,
                        style = V4Letra.Strong,
                        modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                    )
                    V4Boton(
                        "Quitar",
                        onClick = {
                            mensaje = null
                            texto = ""
                            abierto = false
                            onCambio(null)
                        },
                        estilo = V4EstiloBoton.Texto,
                        anchoCompleto = false,
                        alto = V4Dim.Tap,
                    )
                }
            } else {
                V4Campo(
                    valor = texto,
                    onCambio = { texto = it.uppercase(); mensaje = null },
                    etiqueta = "Código de descuento (opcional)",
                    error = mensaje,
                    habilitado = !validando,
                    teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done),
                )
                V4Boton(
                    if (validando) "Validando…" else "Aplicar código",
                    onClick = {
                        val codigo = texto.trim()
                        if (codigo.isEmpty()) return@V4Boton
                        alcance.launch {
                            validando = true
                            mensaje = null
                            try {
                                when (val r = buyer.validarCodigo(codigo, eventId, correo)) {
                                    is ResultadoDeCodigo.Aplicado -> onCambio(r.codigo)
                                    is ResultadoDeCodigo.NoAplica -> mensaje = r.motivo
                                }
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                mensaje = textoDeFalla(e, "validar el código")
                            }
                            validando = false
                        }
                    },
                    estilo = V4EstiloBoton.Secundario,
                    cargando = validando,
                    habilitado = !validando && texto.isNotBlank(),
                    anchoCompleto = false,
                    alto = V4Dim.Tap,
                )
                if (!aviso.isNullOrBlank()) {
                    Text(
                        aviso,
                        color = c.warn,
                        style = V4Letra.Meta,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
            }
        }
    }
}

// ── Totales ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** El desglose y el total que manda el servidor. Mientras llega, o si falló, no se inventa ninguno. */
@Composable
private fun V4PagoTotales(
    resumenDeBoletos: String,
    total: Double,
    cotizacion: CartQuote?,
    cotizando: Boolean,
    errorCotizacion: String?,
    avisoTipos: String?,
    onRecotizar: () -> Unit,
    /** Acostado, el total va fijo junto a «Pagar» y aquí queda solo el desglose. */
    conTotal: Boolean = true,
) {
    val c = LocalV4.current
    V4Tarjeta(relleno = PaddingValues(20.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (cotizacion != null && !cotizando) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    V4PagoLogica.desglose(
                        boletos = resumenDeBoletos,
                        subtotal = cotizacion.subtotal,
                        cargos = cotizacion.fees,
                        impuestos = cotizacion.taxes,
                        descuento = cotizacion.discount,
                        precio = ::precio,
                    ).forEach { linea ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text(linea.titulo, color = if (linea.descuento) c.ok else c.tx2, style = V4Letra.Body, modifier = Modifier.weight(1f))
                            Text(
                                linea.valor,
                                color = if (linea.descuento) c.ok else c.tx,
                                style = V4Letra.Strong.copy(fontFeatureSettings = "tnum"),
                                maxLines = 1,
                            )
                        }
                    }
                }
            } else if (cotizando || (errorCotizacion == null && avisoTipos == null)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(Modifier.size(18.dp), color = c.tx2, strokeWidth = 2.dp)
                    Text("Calculando el total…", color = c.tx2, style = V4Letra.Body)
                }
            } else {
                Text(resumenDeBoletos, color = c.tx2, style = V4Letra.Body)
            }
            if (conTotal) {
                Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
                V4PagoTotal(total, cotizando)
            }
            val falla = fraseSegura(errorCotizacion, "calcular el total")
            if (falla != null) {
                V4PagoAviso(falla, V4PagoTonoAviso.Error)
                V4Boton("Volver a calcular", onClick = onRecotizar, estilo = V4EstiloBoton.Secundario, icono = V4Gl.ArrowClockwise, alto = V4Dim.Tap)
            }
        }
    }
}

/** «Total a pagar» y su cifra. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4PagoTotal(total: Double, cotizando: Boolean) {
    val c = LocalV4.current
    // Con letra grande el total pasa a su propio renglón en lugar de apretarse junto al texto.
    FlowRow(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Column(Modifier.align(Alignment.CenterVertically)) {
            Text("Total a pagar", color = c.tx, style = V4Letra.Strong)
            Text("Incluye cargos e IVA", color = c.tx2, style = V4Letra.Meta)
        }
        // Mientras recalcula no se enseña el total de antes: puede ser el de otra forma de pago.
        V4CifraQueCabe(if (cotizando) "—" else precio(total), if (cotizando) c.tx2 else c.tx, Modifier.align(Alignment.CenterVertically))
    }
}

/** La cifra del total en una línea: si una cantidad de ocho dígitos no cabe, se encoge hasta caber en lugar de cortarse. */
@Composable
internal fun V4CifraQueCabe(texto: String, color: Color, modifier: Modifier = Modifier, estilo: TextStyle = V4Letra.FigL) {
    var escala by remember(texto) { mutableFloatStateOf(1f) }
    Text(
        texto,
        color = color,
        style = estilo,
        fontSize = estilo.fontSize * escala,
        maxLines = 1,
        softWrap = false,
        modifier = modifier,
        onTextLayout = { if (it.hasVisualOverflow && escala > 0.5f) escala *= 0.9f },
    )
}

// ── Barra de abajo ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * «Pagar $3,348.00» con candado, sola abajo. Con el apartado vencido, «Volver al evento». Arriba del botón, si hace falta: el error
 * del cobro, por qué está apagado o con qué se paga a meses.
 */
@Composable
private fun V4PagoPie(
    vencido: Boolean,
    procesando: Boolean,
    calculando: Boolean,
    listo: Boolean,
    metodo: String,
    total: Double,
    faltanDatos: Boolean,
    conMeses: Boolean,
    meses: Int,
    fallo: AvisoDePago?,
    /** Acostado: el total queda fijo arriba del botón y nada lo tapa. */
    conTotal: Boolean,
    onVolver: () -> Unit,
    onContinuarCompra: () -> Unit,
    onRevisarCompra: (String?) -> Unit,
    onPagar: () -> Unit,
) {
    val c = LocalV4.current
    val linea = c.line
    Column(
        Modifier
            .fillMaxWidth()
            .background(c.bg)
            .drawBehind { drawRect(linea, size = Size(size.width, 1.dp.toPx())) }
            .navigationBarsPadding()
            .padding(horizontal = V4Dim.Pad)
            .padding(top = 12.dp, bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (vencido) {
            V4Boton("Volver al evento", onClick = onVolver, icono = V4Gl.ArrowUUpLeft)
        } else {
            if (conTotal) V4PagoTotal(total, calculando)
            if (fallo != null) V4PagoFallo(fallo, onVolver, onContinuarCompra, onRevisarCompra, onPagar)
            val apoyo = V4PagoLogica.motivoDelBloqueo(vencido, calculando, faltanDatos)
                ?: if (conMeses && metodo.equals("CARD", ignoreCase = true)) V4PagoLogica.resumenDePago(metodo, meses) else null
            if (apoyo != null) {
                Text(apoyo, color = c.tx2, style = V4Letra.Meta, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            }
            V4Boton(
                V4PagoLogica.textoDelBoton(procesando, calculando, vencido, metodo, precio(total)),
                onClick = onPagar,
                icono = if (metodo.equals("CARD", ignoreCase = true)) V4Gl.LockSimpleFill else V4Gl.Receipt,
                habilitado = listo || procesando,
                cargando = procesando,
            )
        }
    }
}

/** El error del cobro o del pedido, con lo que se puede hacer. */
@Composable
private fun V4PagoFallo(
    fallo: AvisoDePago,
    onVolver: () -> Unit,
    onContinuarCompra: () -> Unit,
    onRevisarCompra: (String?) -> Unit,
    onPagar: () -> Unit,
) {
    val c = LocalV4.current
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(V4Dim.RMd))
            .background(if (fallo.soloAviso) c.warnBg else c.badBg)
            .padding(16.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val tono = if (fallo.soloAviso) c.warn else c.bad
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            V4Icono(if (fallo.soloAviso) V4Gl.WarningFill else V4Gl.WarningOctagonFill, tono, tam = 20.dp)
            Text(fallo.titulo, color = tono, style = V4Letra.Strong, modifier = Modifier.weight(1f))
        }
        Text(fallo.detalle, color = c.tx, style = V4Letra.Body)
        if (fallo.continuarCompra) {
            V4Boton("Continuar mi compra", onClick = onContinuarCompra, alto = V4Dim.Tap)
        }
        if (fallo.elegirDeNuevo) {
            V4Boton(fallo.etiquetaElegir, onClick = onVolver, estilo = V4EstiloBoton.Secundario, alto = V4Dim.Tap)
        }
        if (fallo.compraEnProceso) {
            V4Boton(fallo.etiquetaRevisar, onClick = { onRevisarCompra(fallo.publicIdDeCompra) }, alto = V4Dim.Tap)
            V4Boton(fallo.etiquetaOtraVez, onClick = onPagar, estilo = V4EstiloBoton.Secundario, alto = V4Dim.Tap)
        }
    }
}
