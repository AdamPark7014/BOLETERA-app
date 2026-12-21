package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.EstadoDePedido
import mx.boletera.mobile.data.PAGO_SEGUNDOS_ENTRE_CONSULTAS
import mx.boletera.mobile.data.PaymentAction
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.SiguientePaso
import mx.boletera.mobile.data.debeSeguirConsultando
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.vistaDePago
import mx.boletera.mobile.ui.agregarEventoAlCalendario
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.animacionesActivas

/*
 * Compra terminada, sistema v4 (maqueta 15-confirmacion). El boleto es el protagonista: un sello del color del evento, «¡Listo!» y la
 * tarjeta negra con lo que se pagó. La lógica es la de `ConfirmacionDePedido` (que queda para el teléfono acostado): se pregunta
 * `GET orders/:id/status` mientras la pantalla está a la vista, con tarjeta se puede abrir el banco otra vez o probar con otra tarjeta,
 * con SPEI u OXXO sale la referencia para copiar, y «atrás» lleva a Mis boletos. Nada de dinero se calcula aquí.
 */

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun V4CompraScreen(
    eventTitle: String,
    seatSummary: String,
    total: Double,
    accion: PaymentAction,
    onAbrirBanco: (String) -> Unit,
    onCopiar: (String) -> Unit,
    onIrBoletos: () -> Unit,
    /** Elegir de nuevo: los lugares se liberaron o el pago no pasó y ya no hay cómo reintentarlo. */
    onVolver: () -> Unit,
    publicId: String?,
    accessToken: String?,
    inicioIso: String?,
    /** `timezone` del evento: la hora de la tarjeta es la de su recinto; null = Ciudad de México. */
    zonaHoraria: String? = null,
    lugar: String,
    imagen: String?,
    arte: ArteEvento?,
    nombre: String?,
    correo: String?,
    zona: String,
    cantidad: Int,
    onSeguirExplorando: (() -> Unit)?,
) {
    val contexto = LocalContext.current
    val dueno = LocalLifecycleOwner.current
    val alcance = rememberCoroutineScope()
    val buyer = remember { SessionStore(contexto).let { BuyerApi(ApiClient(it), it) } }
    var estado by remember { mutableStateOf(EstadoDePedido.PENDIENTE) }
    var consultas by remember { mutableIntStateOf(0) }
    var urlDeBanco by remember(accion.redirectUrl) { mutableStateOf(accion.redirectUrl) }
    var reintentando by remember { mutableStateOf(false) }
    var falloReintento by remember { mutableStateOf<String?>(null) }
    val conBanco = !urlDeBanco.isNullOrBlank()
    val conReferencia = !accion.reference.isNullOrBlank() || !accion.clabe.isNullOrBlank()
    val vista = vistaDePago(estado, conBanco, conReferencia)

    // Al volver del banco (o de cualquier otra app) la pantalla vuelve a preguntar; con la pantalla apagada no consulta.
    LaunchedEffect(publicId) {
        val id = publicId ?: return@LaunchedEffect
        dueno.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (debeSeguirConsultando(estado, consultas)) {
                try {
                    estado = buyer.estadoDePedido(id)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    // Sin señal un momento: se sigue esperando, la pantalla no cambia de idea.
                }
                consultas += 1
                if (!debeSeguirConsultando(estado, consultas)) break
                delay(PAGO_SEGUNDOS_ENTRE_CONSULTAS * 1000L)
            }
        }
    }
    // El pedido ya existe y el formulario no se edita: «atrás» (gesto o botón) lleva a Mis boletos, no a la ficha con lugares ya apartados.
    BackHandler(onBack = onIrBoletos)

    val pagado = estado == EstadoDePedido.PAGADO
    val malo = estado == EstadoDePedido.RECHAZADO || estado == EstadoDePedido.VENCIDO
    val matiz = rememberMatizDelEvento(arte, imagen)
    V4Tema(matiz = matiz, ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = V4Dim.Pad, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                V4CompraEncabezado(
                    pagado = pagado,
                    malo = malo,
                    conBanco = conBanco,
                    titulo = if (pagado) "¡Listo!" else vista.titulo,
                    detalle = if (pagado) {
                        listOfNotNull("Pago confirmado. Tus boletos ya están en tu cuenta.", V4CompraLogica.recibo(correo)).joinToString(" ")
                    } else {
                        vista.detalle
                    },
                )
                falloReintento?.let {
                    Text(
                        it,
                        color = c.bad,
                        style = V4Letra.Body,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
                V4CompraTarjeta(
                    titulo = eventTitle,
                    inicioIso = inicioIso,
                    zonaHoraria = zonaHoraria,
                    lugar = lugar,
                    imagen = imagen,
                    arte = arte,
                    pagado = pagado,
                    total = total,
                    folio = publicId?.takeIf { it.isNotBlank() },
                    zona = zona,
                    lugares = V4CompraLogica.lugares(seatSummary),
                    titular = V4CompraLogica.titular(nombre, correo),
                    cantidad = V4CompraLogica.cantidad(cantidad),
                    onCopiar = onCopiar,
                )
                if (conReferencia && vista.sigueEsperando) V4CompraReferencia(accion, total, onCopiar)
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    when (vista.paso) {
                        SiguientePaso.OTRA_TARJETA -> V4Boton(
                            "Probar con otra tarjeta",
                            onClick = {
                                val id = publicId ?: return@V4Boton
                                if (reintentando) return@V4Boton // dos toques en el mismo cuadro: el segundo no abre otro intento
                                reintentando = true
                                alcance.launch {
                                    reintentando = true
                                    falloReintento = null
                                    try {
                                        val r = buyer.reintentarTarjeta(id, accessToken)
                                        val url = r.urlDePago
                                        if (url.isNullOrBlank()) {
                                            falloReintento = "No pudimos abrir otro intento. Elige tus lugares de nuevo."
                                        } else {
                                            urlDeBanco = url
                                            estado = EstadoDePedido.PENDIENTE
                                            consultas = 0
                                            onAbrirBanco(url)
                                        }
                                    } catch (e: CancellationException) {
                                        throw e
                                    } catch (e: Exception) {
                                        falloReintento = textoDeFalla(e, "abrir otro intento de pago")
                                    }
                                    reintentando = false
                                }
                            },
                            cargando = reintentando,
                            habilitado = !reintentando && publicId != null,
                        )
                        SiguientePaso.ELEGIR_DE_NUEVO -> V4Boton("Elegir lugares de nuevo", onClick = onVolver)
                        else -> V4Boton(if (pagado) "Ver mis boletos" else "Ir a mis boletos", onClick = onIrBoletos)
                    }
                    if (conBanco && vista.sigueEsperando) {
                        V4Boton(
                            "Abrir de nuevo el banco",
                            onClick = { onAbrirBanco(urlDeBanco.orEmpty()) },
                            estilo = V4EstiloBoton.Secundario,
                            icono = V4Gl.BankFill,
                        )
                    }
                    if (!inicioIso.isNullOrBlank() && !malo) {
                        V4Boton(
                            "Agregar al calendario",
                            onClick = { agregarEventoAlCalendario(contexto, eventTitle, inicioIso, lugar) },
                            estilo = V4EstiloBoton.Suave,
                            icono = V4Gl.CalendarPlus,
                        )
                    }
                    // «Seguir explorando» es texto, no otro botón grande: la acción principal sigue siendo una.
                    if (onSeguirExplorando != null && vista.paso != SiguientePaso.OTRA_TARJETA && vista.paso != SiguientePaso.ELEGIR_DE_NUEVO) {
                        V4Boton("Seguir explorando", onClick = onSeguirExplorando, estilo = V4EstiloBoton.Texto)
                    }
                }
            }
        }
    }
}

/** El sello del color del evento y, a su lado, «¡Listo!» y la frase. Si algo falló, el sello va rojo y dice qué pasó. */
@Composable
private fun V4CompraEncabezado(pagado: Boolean, malo: Boolean, conBanco: Boolean, titulo: String, detalle: String) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { visible = true }
    val conMovimiento = animacionesActivas()
    val escala by animateFloatAsState(
        if (visible || !conMovimiento) 1f else 0.6f,
        spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow),
        label = "v4-sello",
    )
    val (arriba, abajo) = if (malo) c.bad to lerp(c.bad, Color.Black, 0.35f) else tinte.ev to tinte.evDeep
    val glifo = when {
        pagado -> V4Gl.Check
        malo -> V4Gl.WarningFill
        conBanco -> V4Gl.BankFill
        else -> V4Gl.Receipt
    }
    Row(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Box(
            Modifier
                .graphicsLayer { scaleX = escala; scaleY = escala; alpha = if (conMovimiento) escala.coerceIn(0f, 1f) else 1f }
                .v4Sombra(2, CircleShape)
                .size(64.dp)
                .clip(CircleShape)
                .background(Brush.verticalGradient(listOf(arriba, abajo)))
                .border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            V4Icono(glifo, Color.White, tam = 28.dp)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                titulo,
                color = c.tx,
                style = if (pagado) V4Letra.Title else V4Letra.Title.copy(fontSize = 26.sp, lineHeight = 30.sp),
                modifier = Modifier.semantics { heading() },
            )
            Text(detalle, color = c.tx2, style = V4Letra.Body)
        }
    }
}

/* ── La tarjeta negra ── */

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4CompraTarjeta(
    titulo: String,
    inicioIso: String?,
    zonaHoraria: String?,
    lugar: String,
    imagen: String?,
    arte: ArteEvento?,
    pagado: Boolean,
    total: Double,
    folio: String?,
    zona: String,
    lugares: String?,
    titular: String,
    cantidad: String?,
    onCopiar: (String) -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.R2xl)
    val modo = remember(arte, imagen) { V4InicioBoletoLogica.modoDeImagen(arte, imagen) }
    val contexto = LocalContext.current
    val tenue = Color.White.copy(alpha = 0.62f)
    val linea = Color.White.copy(alpha = 0.14f)
    Column(Modifier.fillMaxWidth()) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val ancho = maxWidth
            Column(
                Modifier
                    .fillMaxWidth()
                    .v4Sombra(2, forma)
                    .clip(forma)
                    .background(V4Negro)
                    .border(1.dp, V4Oro.C300.copy(alpha = if (c.oscuro) 0.34f else 0.24f), forma),
            ) {
                V4BoletoCabeza(titulo, inicioIso, lugar, imagen, arte, modo, ancho, zonaHoraria)
                V4Perforacion(c.bg)
                Column(
                    Modifier.fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 12.dp, bottom = V4Dim.Pad),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(if (pagado) "Total pagado" else "Total a pagar", color = tenue, style = V4Letra.LabelStrong)
                        V4CifraQueCabe(precio(total), V4Oro.C200, estilo = V4Letra.FigXl)
                    }
                    Box(Modifier.fillMaxWidth().height(1.dp).background(linea))
                    if (folio != null) {
                        V4CompraFolio(folio, onCopiar)
                        Box(Modifier.fillMaxWidth().height(1.dp).background(linea))
                    }
                    if (zona.isNotBlank() || lugares != null) {
                        FlowRow(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(20.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (zona.isNotBlank()) {
                                Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("Zona", color = tenue, style = V4Letra.LabelStrong)
                                    Text(zona, color = Color.White, style = V4Letra.FigM, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            if (lugares != null) {
                                Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("Lugares", color = tenue, style = V4Letra.LabelStrong)
                                    Text(lugares, color = Color.White, style = V4Letra.Strong, maxLines = 4, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                        Box(Modifier.fillMaxWidth().height(1.dp).background(linea))
                    }
                    FlowRow(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("Titular", color = tenue, style = V4Letra.LabelStrong)
                            Text(titular, color = Color.White, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        if (cantidad != null) {
                            Text(
                                cantidad,
                                color = V4Oro.C300,
                                style = V4Letra.Strong,
                                modifier = Modifier.align(Alignment.Bottom),
                            )
                        }
                    }
                }
            }
        }
        // El crédito de la foto (licencias que lo exigen): lleva a la página de la foto si el API la manda.
        if (arte != null && arte.tieneCredito && modo == V4ModoDeImagen.RETRATO) {
            val destino = arte.creditoUrl
            Text(
                "Foto: ${arte.credito}",
                color = c.tx3,
                style = V4Letra.Meta,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .align(Alignment.End)
                    .padding(top = 8.dp, end = 4.dp)
                    .then(
                        if (destino != null) Modifier.clickable(role = Role.Button, onClickLabel = "Abrir la página de la foto") { abrirEnNavegador(contexto, destino) }
                        else Modifier,
                    ),
            )
        }
    }
}

/** «Folio · BT-0227-48213» con su botón de copiar (para hablar con soporte). */
@Composable
private fun V4CompraFolio(folio: String, onCopiar: (String) -> Unit) {
    var copiado by remember { mutableStateOf(false) }
    LaunchedEffect(copiado) {
        if (!copiado) return@LaunchedEffect
        delay(2000)
        copiado = false
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("Folio", color = Color.White.copy(alpha = 0.62f), style = V4Letra.LabelStrong)
        Spacer(Modifier.width(12.dp))
        Text(
            folio,
            color = Color.White,
            style = V4Letra.Mono.copy(fontSize = 16.sp, lineHeight = 22.sp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
            textAlign = androidx.compose.ui.text.style.TextAlign.End,
        )
        Box(
            Modifier
                .size(V4Dim.Tap)
                .clip(CircleShape)
                .clickable(role = Role.Button) {
                    onCopiar(folio)
                    copiado = true
                }
                .semantics { contentDescription = if (copiado) "Folio copiado" else "Copiar el folio" },
            contentAlignment = Alignment.Center,
        ) {
            V4Icono(if (copiado) V4Gl.Check else V4Gl.CopyFill, if (copiado) V4Oro.C200 else Color.White.copy(alpha = 0.72f), tam = 18.dp)
        }
    }
}

/* ── Referencia de SPEI u OXXO ── */

/** La referencia de SPEI u OXXO: cada dato con su «Copiar», el monto y cómo seguir. */
@Composable
private fun V4CompraReferencia(accion: PaymentAction, total: Double, onCopiar: (String) -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(relleno = PaddingValues(20.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text("Referencia de pago", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
            accion.reference?.takeIf { it.isNotBlank() }?.let { V4CompraCampo("Referencia", it, onCopiar) }
            accion.clabe?.takeIf { it.isNotBlank() }?.let { V4CompraCampo("CLABE", it, onCopiar) }
            accion.concept?.takeIf { it.isNotBlank() }?.let { Text("Concepto: $it", color = c.tx2, style = V4Letra.Meta) }
            Text("Monto a pagar: ${precio(total)}", color = c.tx, style = V4Letra.Strong)
        }
    }
}

/** Un dato de la referencia (referencia, CLABE) que se copia con un toque. */
@Composable
private fun V4CompraCampo(rotulo: String, valor: String, onCopiar: (String) -> Unit) {
    val c = LocalV4.current
    var copiado by remember { mutableStateOf(false) }
    LaunchedEffect(copiado) {
        if (!copiado) return@LaunchedEffect
        delay(2000)
        copiado = false
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RSm)).background(c.card2).padding(start = 16.dp, top = 8.dp, bottom = 8.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(rotulo, color = c.tx2, style = V4Letra.Meta)
            Text(valor, color = c.tx, style = V4Letra.Mono.copy(fontSize = 17.sp, lineHeight = 24.sp))
        }
        Row(
            Modifier
                .heightIn(min = V4Dim.Tap)
                .clip(CircleShape)
                .background(c.bg2)
                .clickable(role = Role.Button, onClickLabel = "Copiar $rotulo") {
                    onCopiar(valor)
                    copiado = true
                }
                .padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4Icono(if (copiado) V4Gl.Check else V4Gl.CopyFill, if (copiado) c.ok else c.tx, tam = 16.dp)
            Spacer(Modifier.width(6.dp))
            Text(if (copiado) "Copiado" else "Copiar", color = if (copiado) c.ok else c.tx, style = V4Letra.LabelStrong, maxLines = 1)
        }
    }
}
