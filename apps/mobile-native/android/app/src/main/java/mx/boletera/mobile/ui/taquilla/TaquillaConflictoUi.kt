package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.CobroConTerminal
import mx.boletera.mobile.data.DevolucionPendiente
import mx.boletera.mobile.data.OrigenDeDevolucion
import mx.boletera.mobile.data.TextosDeDevolucion
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.textosDeDevolucion
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Chip
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Fuentes
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono

/*
 * Lo que se ve cuando el servidor contesta uno de los tres 409 del cobro (21-12-2026):
 *  - «Devuelve $X al cliente»: pantalla completa, sin «vendido», boletos ni impresión, que no se cierra hasta «Ya lo devolví».
 *    Si hubo terminal (cobrado sin boleto o parte en tarjeta) se anota la referencia de la devolución, o lo resuelve el gerente.
 *  - «El total cambió»: hoja inferior con antes y ahora para confirmar antes de cobrar.
 * Los textos salen de `TaquillaConflictos.kt` (los mismos de la web y del iPhone, letra por letra). Sin animaciones: con «reducir
 * movimiento» no hay nada que apagar.
 */

/** ¿Hubo cobro en la terminal? Entonces la devolución se anota con su referencia. */
internal fun devueltaEnTerminal(d: DevolucionPendiente): Boolean =
    d.origen == OrigenDeDevolucion.COBRADO_SIN_BOLETO || d.tarjeta > 0

/** Lo tecleado es más que la cifra de la venta: se avisa antes de mandar; el servidor decide. */
internal fun esMasQueLaVenta(d: DevolucionPendiente, tecleado: Double?): Boolean =
    d.montoPorConfirmar && tecleado != null && d.montoDeLaVenta != null && tecleado > d.montoDeLaVenta + 0.004

/** ¿Algo vuelve a la tarjeta? En efectivo del cajón, o si solo queda efectivo, la terminal no se usa. */
internal fun devueltaALaTarjeta(d: DevolucionPendiente, delCajon: Boolean? = d.delCajon): Boolean =
    devueltaEnTerminal(d) && delCajon != true &&
        !(!d.seReparteAMano && !d.montoPorConfirmar && d.efectivo > 0.004 && d.tarjeta <= 0.004)

/**
 * «Marcar devuelto». Con PIN: motivo y PIN de gerente. Sin PIN (sin conexión, o sin nada que avisar): a la tarjeta, la
 * referencia de la devolución (y la del cobro, si no la traía) o el motivo de que no la haya; del cajón (o en efectivo de
 * una venta del API), el motivo.
 */
internal fun puedeMarcarDevuelta(
    d: DevolucionPendiente,
    devolucion: String,
    terminal: String,
    motivo: String,
    pin: String = "",
    pidePin: Boolean = false,
    delCajon: Boolean? = d.delCajon,
): Boolean = when {
    pidePin -> motivo.isNotBlank() && pin.isNotBlank()
    !devueltaEnTerminal(d) -> d.origen != OrigenDeDevolucion.SERVIDOR || motivo.isNotBlank()
    !devueltaALaTarjeta(d, delCajon) -> motivo.isNotBlank()
    else -> motivo.isNotBlank() || (devolucion.isNotBlank() && (!d.referencia.isNullOrBlank() || terminal.isNotBlank()))
}

/** Lo que tarda en poder tocarse «Ya lo devolví» desde que aparece: un toque sin querer no cierra una devolución. */
internal const val GUARDA_DE_DEVOLUCION_MS = 800L

/**
 * «Devuelve $X al cliente». Cubre TODA la taquilla (es una ventana propia), sin Atrás ni gesto para cerrarla: sale con «Ya lo
 * devolví» o, si hubo terminal, con «Marcar devuelto» o «Lo resuelve el gerente» (el registro se conserva y sale en el Corte).
 * Con varias devoluciones se atiende primero la más vieja y se dice «1 de N».
 */
@Composable
internal fun PantallaDeDevolucion(
    devoluciones: List<DevolucionPendiente>,
    onYaDevolvi: (
        id: String, referencia: String?, referenciaTerminal: String?, motivo: String?, pin: String, delCajon: Boolean?,
        monto: Double?, reparto: Pair<Double, Double>?,
    ) -> Unit,
    onGerente: (String) -> Unit,
    /** Con la referencia tecleada y lo que se contestó del cajón, ¿hacen falta motivo y PIN de gerente? */
    pidePin: (DevolucionPendiente, String, Boolean?) -> Boolean = { _, _, _ -> false },
    /** ¿Hay que preguntar cómo se devuelve lo de tarjeta? */
    preguntaComo: (DevolucionPendiente) -> Boolean = { false },
    error: String? = null,
    enviando: Boolean = false,
    /** Al enseñar cada devolución: se lee la venta en el servidor por si ya la devolvieron. */
    onMostrar: (String) -> Unit = {},
    /** Sin señal: qué pasará con esta devolución. */
    avisoSinSenal: (DevolucionPendiente, String, Boolean?) -> String? = { _, _, _ -> null },
    /** Efectivo de una venta rechazada que devuelve quien la cobró: un toque, sin PIN. */
    unToque: (DevolucionPendiente) -> Boolean = { false },
) {
    val actual = devoluciones.firstOrNull() ?: return
    val textos = remember(actual) { textosDeDevolucion(actual) }
    // Se arma otra vez con cada devolución: la siguiente tampoco se cierra de un toque sin querer.
    var lista by remember(actual.id) { mutableStateOf(false) }
    LaunchedEffect(actual.id) {
        onMostrar(actual.id)
        delay(GUARDA_DE_DEVOLUCION_MS)
        lista = true
    }
    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false, usePlatformDefaultWidth = false),
    ) {
        ContenidoDeDevolucion(
            actual = actual,
            textos = textos,
            total = devoluciones.size,
            botonListo = lista && !enviando,
            onYaDevolvi = { referencia, terminal, motivo, pin, delCajon, monto, reparto ->
                if (lista) onYaDevolvi(actual.id, referencia, terminal, motivo, pin, delCajon, monto, reparto)
            },
            onGerente = { if (lista) onGerente(actual.id) },
            pidePin = { referencia, delCajon -> pidePin(actual, referencia, delCajon) },
            preguntaComo = preguntaComo(actual),
            avisoSinSenal = { referencia, delCajon -> avisoSinSenal(actual, referencia, delCajon) },
            unToque = unToque(actual),
            error = error,
        )
    }
}

@Composable
private fun ContenidoDeDevolucion(
    actual: DevolucionPendiente,
    textos: TextosDeDevolucion,
    total: Int,
    botonListo: Boolean,
    onYaDevolvi: (String?, String?, String?, String, Boolean?, Double?, Pair<Double, Double>?) -> Unit,
    onGerente: () -> Unit,
    pidePin: (String, Boolean?) -> Boolean,
    preguntaComo: Boolean,
    avisoSinSenal: (String, Boolean?) -> String?,
    unToque: Boolean,
    error: String?,
) {
    val c = LocalV4.current
    val disp = rememberDisposicion()
    val enTerminal = devueltaEnTerminal(actual) && !unToque
    var referencia by rememberSaveable(actual.id) { mutableStateOf("") }
    var referenciaTerminal by rememberSaveable(actual.id) { mutableStateOf("") }
    var motivo by rememberSaveable(actual.id) { mutableStateOf("") }
    // El PIN solo vive aquí mientras la pantalla está abierta: no se guarda ni con la rotación.
    var pin by remember(actual.id) { mutableStateOf("") }
    var delCajon by rememberSaveable(actual.id) { mutableStateOf(actual.delCajon) }
    var tecleado by rememberSaveable(actual.id) { mutableStateOf("") }
    val monto = CobroConTerminal.montoTecleado(tecleado)
    var enEfectivo by rememberSaveable(actual.id) { mutableStateOf("") }
    var aTarjeta by rememberSaveable(actual.id) { mutableStateOf("") }
    val parteEfectivo = CobroConTerminal.parteTecleada(enEfectivo)
    val parteTarjeta = CobroConTerminal.parteTecleada(aTarjeta)
    // Con el monto por confirmar no hay total contra el cual cuadrar.
    val totalCobrado = if (actual.montoPorConfirmar) null else actual.montoDeLaVenta ?: actual.monto
    val cuadra = !actual.seReparteAMano || CobroConTerminal.repartoCuadra(parteEfectivo, parteTarjeta, totalCobrado)
    val reparto =
        if (actual.seReparteAMano && parteEfectivo != null && parteTarjeta != null) parteEfectivo to parteTarjeta else null
    // En efectivo del cajón no se usa la terminal.
    val soloEfectivo = !actual.seReparteAMano && !actual.montoPorConfirmar && actual.efectivo > 0.004 && actual.tarjeta <= 0.004
    val aLaTarjeta = enTerminal && !(preguntaComo && delCajon == true) && !soloEfectivo
    val conPin = pidePin(referencia, delCajon)
    val pideMotivo = conPin || enTerminal || (!unToque && actual.origen == OrigenDeDevolucion.SERVIDOR)
    val contestado = (!preguntaComo || delCajon != null) &&
        (!actual.montoPorConfirmar || actual.seReparteAMano || monto != null) && cuadra
    val campos: @Composable () -> Unit = {
        if (actual.montoPorConfirmar && !actual.seReparteAMano) {
            CampoDeAutorizacion(
                valor = tecleado,
                onCambio = { tecleado = it.filter { x -> x.isDigit() || x == '.' || x == ',' }.take(12) },
                etiqueta = CobroConTerminal.CUANTO_DEVUELVES,
                teclado = KeyboardType.Decimal,
            )
            actual.montoDeLaVenta?.let { Texto("Monto de la venta: ${dinero(it)}", color = c.tx2) }
            if (esMasQueLaVenta(actual, monto)) Texto(CobroConTerminal.MAS_QUE_LA_VENTA, color = c.bad, peso = FontWeight.SemiBold)
        }
        if (actual.seReparteAMano) {
            CampoDeAutorizacion(
                valor = enEfectivo,
                onCambio = { enEfectivo = it.filter { x -> x.isDigit() || x == '.' || x == ',' }.take(12) },
                etiqueta = CobroConTerminal.CUANTO_EN_EFECTIVO,
                teclado = KeyboardType.Decimal,
            )
            CampoDeAutorizacion(
                valor = aTarjeta,
                onCambio = { aTarjeta = it.filter { x -> x.isDigit() || x == '.' || x == ',' }.take(12) },
                etiqueta = CobroConTerminal.CUANTO_A_LA_TARJETA,
                teclado = KeyboardType.Decimal,
            )
            totalCobrado?.let { Texto(CobroConTerminal.tienenQueSumar(dinero(it)), color = if (cuadra) c.tx2 else c.bad) }
        }
        if (preguntaComo) {
            Texto(CobroConTerminal.COMO_SE_DEVUELVE, color = c.tx, peso = FontWeight.SemiBold)
            V4Chip(CobroConTerminal.A_LA_TARJETA, delCajon == false, { delCajon = false }, Modifier.fillMaxWidth().heightIn(min = 48.dp))
            V4Chip(CobroConTerminal.EN_EFECTIVO_DEL_CAJON, delCajon == true, { delCajon = true }, Modifier.fillMaxWidth().heightIn(min = 48.dp))
            // La pantalla dice «anula en la terminal»: quien entrega efectivo no debe además anular.
            if (delCajon == true) Texto(CobroConTerminal.NO_ANULES, color = c.bad, peso = FontWeight.SemiBold)
        }
        if (aLaTarjeta) {
            CampoDeAutorizacion(
                valor = referencia,
                onCambio = { referencia = it.filter(Char::isLetterOrDigit).take(12) },
                etiqueta = "Referencia de la devolución",
                teclado = KeyboardType.Ascii,
                ejemplo = "La que imprime la terminal",
            )
            if (actual.referencia.isNullOrBlank()) {
                CampoDeAutorizacion(
                    valor = referenciaTerminal,
                    onCambio = { referenciaTerminal = it.filter(Char::isLetterOrDigit).take(12) },
                    etiqueta = CobroConTerminal.CAMPO_REFERENCIA,
                    teclado = KeyboardType.Ascii,
                )
            }
        }
        // Sin PIN, con terminal, el motivo es la salida cuando no hay referencia (o el dinero sale del cajón).
        if (pideMotivo) {
            CampoDeAutorizacion(
                valor = motivo,
                onCambio = { motivo = it.take(80) },
                etiqueta = if (conPin || !aLaTarjeta) "Motivo" else CobroConTerminal.CAMPO_MOTIVO,
                teclado = KeyboardType.Text,
            )
        }
        if (conPin) {
            CampoDeAutorizacion(
                valor = pin,
                onCambio = { pin = it.filter(Char::isDigit).take(8) },
                etiqueta = "PIN de gerente",
                teclado = KeyboardType.NumberPassword,
                oculto = true,
            )
        }
    }
    // Teléfono acostado o tableta ancha: dos columnas (la cifra a la izquierda, el detalle a la derecha) con el mismo ancho de lectura.
    val enDos = disp.apaisado || disp.anchoDp >= 700
    Box(
        Modifier
            .fillMaxSize()
            .background(c.bg)
            .statusBarsPadding()
            .navigationBarsPadding(),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(Modifier.fillMaxSize().widthIn(max = if (enDos) 880.dp else V4Dim.AnchoLectura).imePadding()) {
            if (enTerminal && !disp.apaisado) BarraDelTerminal(onVolver = null)
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = V4Dim.Pad, vertical = if (disp.apaisado) 12.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                val lugar: @Composable () -> Unit = {
                    if (actual.funcion != null || actual.lugares != null) {
                        V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 16.dp, vertical = 12.dp)) {
                            actual.funcion?.let { Texto(it, color = c.tx2) }
                            actual.lugares?.let { Texto(it, color = c.tx, peso = FontWeight.SemiBold) }
                        }
                    }
                }
                if (enDos) {
                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            lugar()
                            CifraDeDevolucion(actual, textos, total, compacta = disp.apaisado)
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            DetalleDeDevolucion(actual, textos, campos)
                        }
                    }
                } else {
                    lugar()
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        CifraDeDevolucion(actual, textos, total, compacta = false)
                    }
                    DetalleDeDevolucion(actual, textos, campos)
                }
            }
            // Fijos abajo y apagados el primer instante (guarda contra un toque sin querer).
            Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 12.dp)) {
                avisoSinSenal(referencia, delCajon)?.let { Texto(it, color = c.tx2, modifier = Modifier.padding(bottom = 8.dp)) }
                error?.let {
                    Texto(
                        it,
                        color = c.bad,
                        peso = FontWeight.SemiBold,
                        modifier = Modifier.padding(bottom = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
                if (enTerminal) {
                    BotonGrande(
                        "Marcar devuelto",
                        { onYaDevolvi(referencia, referenciaTerminal, motivo, pin, delCajon, monto, reparto) },
                        habilitado = botonListo && contestado &&
                            puedeMarcarDevuelta(actual, referencia, referenciaTerminal, motivo, pin, conPin, delCajon),
                        alto = AlturaBotonPrincipal,
                    )
                } else {
                    BotonGrande(
                        if (unToque) CobroConTerminal.botonYaDevolvi(dinero(actual.monto)) else textos.boton,
                        { onYaDevolvi(null, null, motivo.takeIf { pideMotivo }, pin, delCajon, monto, reparto) },
                        habilitado = botonListo && contestado &&
                            (unToque || puedeMarcarDevuelta(actual, "", "", motivo, pin, conPin, delCajon)),
                        alto = AlturaBotonPrincipal,
                    )
                }
                if (enTerminal || conPin) {
                    Spacer(Modifier.height(8.dp))
                    BotonContorno("Lo resuelve el gerente", onGerente, habilitado = botonListo)
                }
            }
        }
    }
}

private fun cifraDe(d: DevolucionPendiente) = if (d.montoPorConfirmar) "Por confirmar" else dinero(d.monto)

/**
 * Lo primero que se lee: «Devuelve», la cifra más grande de la pantalla y «al cliente». El lector de pantalla anuncia el título
 * completo («Devuelve $500.00 al cliente») en cuanto aparece y de nuevo si cambia la devolución.
 */
@Composable
private fun CifraDeDevolucion(actual: DevolucionPendiente, textos: TextosDeDevolucion, total: Int, compacta: Boolean) {
    val c = LocalV4.current
    val sinBoleto = actual.origen == OrigenDeDevolucion.COBRADO_SIN_BOLETO
    if (total > 1) V4Insignia("1 de $total", V4Tono.Atencion)
    if (sinBoleto && !compacta) {
        Box(Modifier.size(64.dp).background(c.badBg, androidx.compose.foundation.shape.CircleShape), contentAlignment = Alignment.Center) {
            V4Icono(V4Gl.X, c.bad, tam = 30.dp)
        }
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clearAndSetSemantics {
                heading()
                liveRegion = LiveRegionMode.Assertive
                contentDescription = if (sinBoleto) "$TITULO_POR_DEVOLVER: ${cifraDe(actual)}" else textos.titulo
            },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Texto(
            if (sinBoleto) TITULO_POR_DEVOLVER else "Devuelve",
            color = if (sinBoleto) c.tx else c.tx2,
            tamano = if (compacta) 20.sp else if (sinBoleto) 20.sp else 24.sp,
            peso = if (sinBoleto) FontWeight.Bold else FontWeight.SemiBold,
            alineacion = TextAlign.Center,
            fuente = V4Fuentes.Ancho,
        )
        Monto(cifraDe(actual), color = if (sinBoleto) c.tx else c.bad, tamano = if (compacta) 44.sp else 56.sp, alineacion = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        if (!sinBoleto) {
            Texto("al cliente", color = c.tx2, tamano = if (compacta) 20.sp else 24.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center, fuente = V4Fuentes.Ancho)
        }
    }
}

/** El título en pantalla de un cobro sin boletos (maqueta del 26-12-2026). */
internal const val TITULO_POR_DEVOLVER = "Cobrado sin boleto: por devolver"

/** Con terminal, qué pasó y qué hacer: «… Devuelve en la terminal (ref. 482913) y anota la devolución.» */
internal fun explicacionDeDevolucion(d: DevolucionPendiente, porOmision: String): String {
    if (!devueltaEnTerminal(d)) return porOmision
    val que = d.motivo?.takeIf(String::isNotBlank)?.trim()?.let { if (it.endsWith('.')) it else "$it." } ?: porOmision
    val ref = d.referencia?.takeIf(String::isNotBlank)?.let { " (ref. $it)" }.orEmpty()
    return "$que Devuelve en la terminal$ref y anota la devolución."
}

/** Por qué, el folio, la referencia de la devolución, cuánto en efectivo y cuánto en tarjeta, y lo que NO se hace con esta venta. */
@Composable
private fun DetalleDeDevolucion(actual: DevolucionPendiente, textos: TextosDeDevolucion, campos: @Composable () -> Unit) {
    val c = LocalV4.current
    Texto(explicacionDeDevolucion(actual, textos.explicacion), color = c.tx, tamano = 18.sp, alineacion = TextAlign.Start)
    textos.folio?.takeIf { actual.publicId != null }?.let { Texto(it, color = c.tx2, peso = FontWeight.SemiBold) }
    campos()
    // Una fila por forma de pago: la misma cuenta que se le hace al cliente (efectivo y, aparte, anular el cobro de la terminal).
    val claves = if (actual.mixtoSinReparto) {
        listOf("mixto")
    } else {
        buildList {
            if (actual.efectivo > 0) add("efectivo")
            if (actual.tarjeta > 0) add("tarjeta")
        }
    }
    if (textos.lineas.isNotEmpty()) {
        V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
            textos.lineas.forEachIndexed { i, linea ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap).padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    V4IconoModulo(claves.getOrElse(i) { "efectivo" }, tam = 40.dp)
                    Texto(linea, tamano = 18.sp, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                }
            }
        }
    }
    Row(
        Modifier
            .fillMaxWidth()
            .background(c.badBg, RoundedCornerShape(V4Dim.RMd))
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(V4Gl.WarningFill, c.bad, tam = 24.dp)
        Texto(textos.aviso, color = c.bad, peso = FontWeight.Bold, tamano = 17.sp, modifier = Modifier.weight(1f))
    }
}

/**
 * «El total cambió». Hoja inferior propia (una ventana): en efectivo se cierra con Atrás o tocando fuera (= Cancelar); con la
 * terminal ya cobrada NO se puede cerrar de ninguna forma, solo con uno de sus dos botones, porque cerrar sin elegir dejaría una
 * devolución sin anotar. Mientras se reenvía («enviando») no se toca nada.
 */
@Composable
internal fun HojaTotalCambiado(
    pendiente: TotalCambiadoPendiente, enviando: Boolean, onConfirmar: () -> Unit, onCancelar: () -> Unit, error: String? = null,
) {
    val c = LocalV4.current
    val piel = LocalPiel.current
    val hoja = pendiente.hoja
    val enEfectivo = hoja.devolverAlCancelar == null
    val puedeCerrar = enEfectivo && !enviando
    val altoPantalla = LocalConfiguration.current.screenHeightDp
    Dialog(
        onDismissRequest = { if (puedeCerrar) onCancelar() },
        properties = DialogProperties(dismissOnBackPress = puedeCerrar, dismissOnClickOutside = false, usePlatformDefaultWidth = false),
    ) {
        Box(
            Modifier
                .fillMaxSize()
                // Tocar fuera de la hoja equivale a «Cancelar», pero solo en efectivo.
                .pointerInput(puedeCerrar) { detectTapGestures { if (puedeCerrar) onCancelar() } }
                .statusBarsPadding(),
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                Modifier
                    .widthIn(max = V4Dim.AnchoLectura)
                    .fillMaxWidth()
                    .heightIn(max = (altoPantalla * 0.96f).dp)
                    .background(c.bg, RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp))
                    // La hoja se come los toques que no son de un botón: no llegan al fondo (que equivale a «Cancelar»).
                    .pointerInput(Unit) { detectTapGestures { } }
                    .navigationBarsPadding()
                    .padding(horizontal = V4Dim.Pad)
                    .padding(top = 24.dp, bottom = 12.dp),
            ) {
                Column(
                    Modifier.weight(1f, fill = false).fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Texto(
                        hoja.titulo,
                        tamano = 26.sp,
                        peso = FontWeight.Bold,
                        fuente = V4Fuentes.Ancho,
                        modifier = Modifier.semantics {
                            heading()
                            liveRegion = LiveRegionMode.Assertive
                        },
                    )
                    if (enEfectivo && hoja.lineas.size >= 3) {
                        // Antes / Ahora / confirmar con el cliente: la cifra nueva es la que manda.
                        Texto(hoja.lineas[0], color = c.tx2, tamano = 18.sp)
                        Texto(hoja.lineas[1], tamano = 30.sp, peso = FontWeight.Bold, fuente = V4Fuentes.Ancho)
                        Texto(hoja.lineas[2], tamano = 18.sp)
                    } else {
                        hoja.lineas.forEach { Texto(it, tamano = 18.sp) }
                    }
                }
                error?.let {
                    Texto(
                        it,
                        color = c.bad,
                        peso = FontWeight.SemiBold,
                        modifier = Modifier.padding(bottom = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
                BotonGrande(hoja.etiquetaConfirmar, onConfirmar, cargando = enviando, alto = AlturaBotonPrincipal)
                Spacer(Modifier.height(8.dp))
                // Cancelar con la terminal ya cobrada devuelve dinero: va en el color del peligro, no como un «Cancelar» cualquiera.
                BotonContorno(
                    hoja.etiquetaCancelar,
                    onCancelar,
                    habilitado = !enviando,
                    color = if (enEfectivo) piel.tinta else piel.peligro,
                )
            }
        }
    }
}
