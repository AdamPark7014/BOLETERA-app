package mx.boletera.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.text.style.TextOverflow
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.nombreParaSaludo
import mx.boletera.mobile.ui.comprador.tintaDeEvento
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.EstadoDePedido
import mx.boletera.mobile.data.PAGO_SEGUNDOS_ENTRE_CONSULTAS
import mx.boletera.mobile.data.PaymentAction
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.SiguientePaso
import mx.boletera.mobile.data.debeSeguirConsultando
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.vistaDePago
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.tnum

/**
 * El pedido ya se creó (SISTEMA-V2 §5.5): una sola idea por pantalla. Con tarjeta se abre el banco y aquí se espera; con
 * SPEI u OXXO se enseña la referencia para copiar. El botón dorado único es «Ir a mis boletos»: ahí aparecen en cuanto el
 * banco confirma el pago (la app no calcula ni adivina el pago; lo dice la API). Sin formulario: el pedido ya no se edita.
 */
@Composable
internal fun ConfirmacionDePedido(
    eventTitle: String,
    eventDetail: String,
    seatSummary: String,
    total: Double,
    accion: PaymentAction,
    onAbrirBanco: (String) -> Unit,
    onCopiar: (String) -> Unit,
    onIrBoletos: () -> Unit,
    /** Elegir de nuevo: los lugares se liberaron o el pago no pasó y ya no hay cómo reintentarlo. */
    onVolver: () -> Unit,
    /** Para preguntar cómo va el pago al volver del banco (`GET orders/:id/status`) y reintentar la tarjeta. */
    publicId: String? = null,
    accessToken: String? = null,
    /** Cuándo es el evento (ISO) y dónde: con esto aparece «Añadir al calendario». Sin la fecha el botón no se muestra. */
    inicioIso: String? = null,
    lugar: String = "",
    /** Cartel del evento (URL) para el boleto de la confirmación; sin él el boleto va sin foto. */
    imagen: String? = null,
    /** Primer nombre de quien compró («¡Listo, Ana!») y su correo («Te mandamos el recibo a…»); sin ellos, los textos de siempre. */
    nombre: String? = null,
    correo: String? = null,
    /** «Seguir explorando» y la ×: de vuelta a Inicio. Sin esto no se muestran. */
    onSeguirExplorando: (() -> Unit)? = null,
) {
    val bt = LocalBt.current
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
    Box(Modifier.fillMaxSize().background(bt.canvas)) {
        ContenidoCentrado(maximo = Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize().statusBarsPadding()) {
                val malo = estado == EstadoDePedido.RECHAZADO || estado == EstadoDePedido.VENCIDO
                val pagado = estado == EstadoDePedido.PAGADO
                val tinta = if (malo) bt.danger else bt.gold
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen),
                    verticalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    // Arriba a la izquierda cómo va el pago (palomita dorada al confirmarse) y a la derecha la ×.
                    Row(Modifier.fillMaxWidth().padding(top = Esp.M), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.size(48.dp).clip(CircleShape)
                                .background(if (pagado) bt.gold else if (malo) bt.danger.copy(alpha = 0.14f) else bt.goldWash)
                                .then(if (pagado) Modifier else Modifier.border(1.5.dp, tinta, CircleShape)),
                            contentAlignment = Alignment.Center,
                        ) {
                            val glifo = when (estado) {
                                EstadoDePedido.PAGADO -> Ph.Check
                                EstadoDePedido.RECHAZADO, EstadoDePedido.VENCIDO -> Ph.WarningCircle
                                else -> if (conBanco) Ph.Bank else Ph.Receipt
                            }
                            Icon(glifo, contentDescription = null, tint = if (pagado) bt.onGold else tinta, modifier = Modifier.size(26.dp))
                        }
                        Spacer(Modifier.weight(1f))
                        // «Atrás» y la × llevan al mismo lugar que siempre (Mis boletos) si no hay a dónde explorar.
                        Box(
                            Modifier.size(Alto.Toque).clip(CircleShape)
                                .clickable(role = Role.Button, onClickLabel = if (onSeguirExplorando != null) "Cerrar y seguir explorando" else "Ir a mis boletos", onClick = onSeguirExplorando ?: onIrBoletos),
                            contentAlignment = Alignment.Center,
                        ) { Icon(Ph.X, contentDescription = if (onSeguirExplorando != null) "Cerrar" else "Ir a mis boletos", tint = bt.text1, modifier = Modifier.size(24.dp)) }
                    }
                    val primerNombre = nombreParaSaludo(nombre)
                    val titulo = if (pagado) (if (primerNombre != null) "¡Listo, $primerNombre!" else "¡Listo!") else vista.titulo
                    Text(
                        if (pagado) titulo.uppercase() else titulo,
                        color = bt.text1,
                        style = if (pagado) BtLetra.Hero.estilo else BtLetra.Title.estilo,
                        modifier = Modifier.padding(top = Esp.M).semantics { heading(); liveRegion = LiveRegionMode.Polite },
                    )
                    Text(
                        if (pagado && !correo.isNullOrBlank()) "Pago confirmado. Te mandamos el recibo a $correo." else vista.detalle,
                        color = bt.text2,
                        style = BtLetra.Body.estilo,
                    )
                    falloReintento?.let { Text(it, color = bt.danger, style = BtLetra.Callout.estilo) }

                    // El boleto de lo que se compró: cartel, evento, fecha y lugar, y abajo (tras la perforación) lugares y total.
                    BoletoDeCompra(
                        imagen = imagen, eventTitle = eventTitle, eventDetail = eventDetail, seatSummary = seatSummary, total = total,
                        modifier = Modifier.padding(top = Esp.M),
                    )
                    if (!inicioIso.isNullOrBlank() && !malo) {
                        Row(
                            Modifier.heightIn(min = Alto.Toque).clip(RoundedCornerShape(BtRadio.Pill))
                                .clickable(role = Role.Button, onClickLabel = "Añadir $eventTitle al calendario") {
                                    agregarEventoAlCalendario(contexto, eventTitle, inicioIso, lugar)
                                },
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Ph.CalendarDots, contentDescription = null, tint = bt.goldText, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(Esp.S))
                            Text("Añadir al calendario", color = bt.goldText, style = BtLetra.BodyStrong.estilo)
                        }
                    }

                    if (conReferencia && vista.sigueEsperando) {
                        Column(
                            Modifier.fillMaxWidth().padding(top = Esp.S),
                            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
                        ) {
                            Text("Referencia de pago", color = bt.text1, style = BtLetra.Headline.estilo)
                            accion.reference?.let { DatoCopiable("Referencia", it, onCopiar) }
                            accion.clabe?.let { DatoCopiable("CLABE", it, onCopiar) }
                            accion.concept?.let { Text("Concepto: $it", color = bt.text2, style = BtLetra.Caption.estilo) }
                        }
                    }
                    if (conBanco && vista.sigueEsperando) {
                        BotonBT("Abrir de nuevo el banco", { onAbrirBanco(urlDeBanco.orEmpty()) }, estilo = EstiloBoton.Texto)
                    }
                    Spacer(Modifier.height(Esp.M))
                }
                Box(Modifier.fillMaxWidth().background(bt.glass)) {
                    Column {
                        Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
                        Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S + Esp.Mini)) {
                            val pagadoAbajo = estado == EstadoDePedido.PAGADO
                            when (vista.paso) {
                                SiguientePaso.OTRA_TARJETA -> BotonBT(
                                    "Probar con otra tarjeta",
                                    onClick = {
                                        val id = publicId ?: return@BotonBT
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
                                SiguientePaso.ELEGIR_DE_NUEVO -> BotonBT("Elegir lugares de nuevo", onVolver)
                                else -> BotonBT(if (pagadoAbajo) "Ver mis boletos" else "Ir a mis boletos", onIrBoletos)
                            }
                            // «Seguir explorando» es texto, no otro botón dorado: la acción principal sigue siendo una.
                            if (onSeguirExplorando != null && vista.paso != SiguientePaso.OTRA_TARJETA && vista.paso != SiguientePaso.ELEGIR_DE_NUEVO) {
                                BotonBT("Seguir explorando", onSeguirExplorando, estilo = EstiloBoton.Texto)
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * El boleto de la compra (maqueta 06): cartel arriba, evento y fecha, una perforación con muescas y debajo los lugares y el
 * total. Los lugares salen del resumen de la compra tal cual (la app no los reconstruye).
 */
@Composable
private fun BoletoDeCompra(
    imagen: String?,
    eventTitle: String,
    eventDetail: String,
    seatSummary: String,
    total: Double,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Xl)
    Column(modifier.fillMaxWidth().clip(forma).background(bt.surface2).border(1.dp, bt.line, forma)) {
        if (!imagen.isNullOrBlank()) {
            CartelEvento(imagen, tintaDeEvento(null, eventTitle), Modifier.fillMaxWidth().aspectRatio(2.7f), anchoPx = 900, titulo = eventTitle)
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = Esp.M, vertical = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
            Text(eventTitle, color = bt.text1, style = BtLetra.Title.estilo, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (eventDetail.isNotBlank()) Text(eventDetail, color = bt.text2, style = BtLetra.Callout.estilo)
        }
        // Perforación: línea punteada y media muesca a cada lado (círculos del color del fondo que el recorte de la tarjeta corta por la mitad).
        Box(Modifier.fillMaxWidth().height(28.dp)) {
            val punteado = bt.controlLine
            Canvas(Modifier.fillMaxWidth().height(2.dp).align(Alignment.Center).padding(horizontal = Esp.L)) {
                drawLine(
                    color = punteado, start = Offset(0f, 0f), end = Offset(size.width, 0f), strokeWidth = 2.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx())),
                )
            }
            Box(Modifier.size(28.dp).offset(x = (-14).dp).align(Alignment.CenterStart).clip(CircleShape).background(bt.canvas))
            Box(Modifier.size(28.dp).offset(x = 14.dp).align(Alignment.CenterEnd).clip(CircleShape).background(bt.canvas))
        }
        Row(Modifier.fillMaxWidth().padding(start = Esp.M, end = Esp.M, bottom = Esp.M), verticalAlignment = Alignment.Bottom) {
            Text(
                seatSummary.ifBlank { "Tus boletos" },
                color = bt.text1,
                style = BtLetra.Subhead.estilo,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(Esp.S))
            Column(horizontalAlignment = Alignment.End) {
                Text("Total", color = bt.text2, style = BtLetra.Caption.estilo)
                Text(precio(total), color = bt.text1, style = BtLetra.Figure.estilo, maxLines = 1)
            }
        }
    }
}

@Composable
private fun DatoCopiable(rotulo: String, valor: String, onCopiar: (String) -> Unit) {
    val bt = LocalBt.current
    Row(Modifier.fillMaxWidth().heightIn(min = Alto.Toque), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(rotulo, color = bt.text2, style = BtLetra.Caption.estilo)
            Text(valor, color = bt.goldText, style = BtLetra.BodyStrong.estilo.tnum())
        }
        Spacer(Modifier.width(Esp.S))
        Row(
            Modifier.heightIn(min = Alto.Toque).clip(RoundedCornerShape(BtRadio.Pill))
                .clickable(role = Role.Button, onClickLabel = "Copiar $rotulo") { onCopiar(valor) }.padding(horizontal = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ph.Copy, contentDescription = null, tint = bt.text1, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(6.dp))
            Text("Copiar", color = bt.text1, style = BtLetra.BodyStrong.estilo)
        }
    }
}
