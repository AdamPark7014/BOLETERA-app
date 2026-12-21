package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.DevolucionPendiente
import mx.boletera.mobile.data.TextosDeDevolucion
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.textosDeDevolucion
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.v4.LocalV4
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
 *  - «El total cambió»: hoja inferior con antes y ahora para confirmar antes de cobrar.
 * Los textos salen de `TaquillaConflictos.kt` (los mismos de la web y del iPhone, letra por letra). Sin animaciones: con «reducir
 * movimiento» no hay nada que apagar.
 */

/** Lo que tarda en poder tocarse «Ya lo devolví» desde que aparece: un toque sin querer no cierra una devolución. */
internal const val GUARDA_DE_DEVOLUCION_MS = 800L

/**
 * «Devuelve $X al cliente». Cubre TODA la taquilla (es una ventana propia), sin Atrás ni gesto para cerrarla, con un solo botón.
 * Con varias devoluciones se atiende primero la más vieja y se dice «1 de N».
 */
@Composable
internal fun PantallaDeDevolucion(devoluciones: List<DevolucionPendiente>, onYaDevolvi: (String) -> Unit) {
    val actual = devoluciones.firstOrNull() ?: return
    val textos = remember(actual) { textosDeDevolucion(actual) }
    // Se arma otra vez con cada devolución: la siguiente tampoco se cierra de un toque sin querer.
    var lista by remember(actual.id) { mutableStateOf(false) }
    LaunchedEffect(actual.id) {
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
            botonListo = lista,
            onYaDevolvi = { if (lista) onYaDevolvi(actual.id) },
        )
    }
}

@Composable
private fun ContenidoDeDevolucion(
    actual: DevolucionPendiente,
    textos: TextosDeDevolucion,
    total: Int,
    botonListo: Boolean,
    onYaDevolvi: () -> Unit,
) {
    val c = LocalV4.current
    val disp = rememberDisposicion()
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
        Column(Modifier.fillMaxSize().widthIn(max = if (enDos) 880.dp else V4Dim.AnchoLectura)) {
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = V4Dim.Pad, vertical = if (disp.apaisado) 12.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                if (enDos) {
                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            CifraDeDevolucion(actual, textos, total, compacta = disp.apaisado)
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            DetalleDeDevolucion(actual, textos)
                        }
                    }
                } else {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        CifraDeDevolucion(actual, textos, total, compacta = false)
                    }
                    DetalleDeDevolucion(actual, textos)
                }
            }
            // Un solo botón, fijo abajo: «Ya lo devolví». Apagado el primer instante (guarda contra un toque sin querer).
            Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 12.dp)) {
                BotonGrande(textos.boton, onYaDevolvi, habilitado = botonListo, alto = AlturaBotonPrincipal)
            }
        }
    }
}

/**
 * Lo primero que se lee: «Devuelve», la cifra más grande de la pantalla y «al cliente». El lector de pantalla anuncia el título
 * completo («Devuelve $500.00 al cliente») en cuanto aparece y de nuevo si cambia la devolución.
 */
@Composable
private fun CifraDeDevolucion(actual: DevolucionPendiente, textos: TextosDeDevolucion, total: Int, compacta: Boolean) {
    val c = LocalV4.current
    if (total > 1) V4Insignia("1 de $total", V4Tono.Atencion)
    Column(
        Modifier
            .fillMaxWidth()
            .clearAndSetSemantics {
                heading()
                liveRegion = LiveRegionMode.Assertive
                contentDescription = textos.titulo
            },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Texto("Devuelve", color = c.tx2, tamano = if (compacta) 20.sp else 24.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center, fuente = V4Fuentes.Ancho)
        Monto(dinero(actual.monto), color = c.bad, tamano = if (compacta) 44.sp else 64.sp, alineacion = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        Texto("al cliente", color = c.tx2, tamano = if (compacta) 20.sp else 24.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center, fuente = V4Fuentes.Ancho)
    }
}

/** Por qué, el folio, cuánto en efectivo y cuánto en tarjeta, y lo que NO se hace con esta venta. */
@Composable
private fun DetalleDeDevolucion(actual: DevolucionPendiente, textos: TextosDeDevolucion) {
    val c = LocalV4.current
    Texto(textos.explicacion, color = c.tx, tamano = 18.sp, alineacion = TextAlign.Start)
    textos.folio?.let { Texto(it, color = c.tx2, peso = FontWeight.SemiBold) }
    // Una fila por forma de pago: la misma cuenta que se le hace al cliente (efectivo y, aparte, anular el cobro de la terminal).
    val claves = buildList {
        if (actual.efectivo > 0) add("efectivo")
        if (actual.tarjeta > 0) add("tarjeta")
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
internal fun HojaTotalCambiado(pendiente: TotalCambiadoPendiente, enviando: Boolean, onConfirmar: () -> Unit, onCancelar: () -> Unit) {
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
