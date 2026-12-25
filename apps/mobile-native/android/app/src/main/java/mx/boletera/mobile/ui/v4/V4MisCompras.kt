package mx.boletera.mobile.ui.v4

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.R
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.Compra
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.EstadoDeCompra
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.GrupoDeCompras
import mx.boletera.mobile.data.ReembolsoDeCompra
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.agruparIntentos
import mx.boletera.mobile.data.clabeValida
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.estadoEn
import mx.boletera.mobile.data.medioDeReembolso
import mx.boletera.mobile.data.CANCELADA_Y_DEVUELTA
import mx.boletera.mobile.data.parseCompras
import mx.boletera.mobile.data.puedeReintentarElPago
import mx.boletera.mobile.data.rfcValido
import mx.boletera.mobile.data.sigueApartada
import mx.boletera.mobile.data.sumarDiasHabiles
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.textoDeReembolso
import mx.boletera.mobile.data.titularDeEstado
import mx.boletera.mobile.ui.comprador.Carga
import mx.boletera.mobile.ui.comprador.conError
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.abrirEnNavegador

/*
 * Mis compras (Perfil), láminas 149 y 150. Arriba, solo lo que le pide algo al comprador (la cuenta para un reembolso, un pago por
 * terminar); luego «En curso» e «Historial» con su estado. El detalle es el recibo: folio, desglose, «Ver mis boletos» y «Pedir
 * factura», y lo que haga falta cuando algo salió distinto (reintentar, reembolso, evento cancelado). Las reglas son las de siempre
 * (`data/MisCompras.kt`) y la presentación está en `V4MisComprasLogica`. Hora en 24 h.
 */

private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")
private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

private fun fechaDePlazo(ms: Long): String =
    SimpleDateFormat("EEE d MMM", LOCALE_MX).also { it.timeZone = ZONA_MX }.format(ms).replace(".", "")

private fun glifoDeEstado(e: EstadoDeCompra): Int = when (e) {
    EstadoDeCompra.Pagada -> V4Gl.CheckCircleFill
    EstadoDeCompra.PorPagar -> V4Gl.Clock
    EstadoDeCompra.Vencida -> V4Gl.HourglassHighFill
    EstadoDeCompra.Fallida -> V4Gl.WarningCircleFill
    EstadoDeCompra.Cancelada -> V4Gl.XCircleFill
    EstadoDeCompra.ReembolsoEnCurso -> V4Gl.ArrowCounterClockwise
    EstadoDeCompra.Reembolsada -> V4Gl.ArrowUUpLeft
}

private fun tonoDeEstado(e: EstadoDeCompra): V4Tono = when (e) {
    EstadoDeCompra.Pagada -> V4Tono.Ok
    EstadoDeCompra.PorPagar -> V4Tono.Atencion
    EstadoDeCompra.Vencida -> V4Tono.Atencion
    EstadoDeCompra.Fallida -> V4Tono.Error
    EstadoDeCompra.Cancelada -> V4Tono.Neutro
    EstadoDeCompra.ReembolsoEnCurso -> V4Tono.Info
    EstadoDeCompra.Reembolsada -> V4Tono.Ok
}

/** Fondo y tinta de un tono (los de la insignia). */
@Composable
private fun colorDeTono(t: V4Tono): Pair<Color, Color> {
    val c = LocalV4.current
    return when (t) {
        V4Tono.Ok -> c.okBg to c.ok
        V4Tono.Atencion -> c.warnBg to c.warn
        V4Tono.Error -> c.badBg to c.bad
        V4Tono.Info -> c.infoBg to c.info
        V4Tono.Neutro -> c.bg2 to c.tx2
    }
}

@Composable
fun V4MisComprasScreen(
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onVerBoletos: () -> Unit,
    /** Abre directo el detalle de esa compra (viene de «Ver mi compra» en la pantalla de pago). */
    folioInicial: String? = null,
    /**
     * Con esto se lee `orders/mine` una sola vez y además salen el cartel de cada compra y el desglose del recibo (cargo, IVA y
     * lugares), que el modelo `Compra` todavía no lee. Sin él, la lista y el recibo salen con lo que hay en `Compra`.
     */
    api: ApiClient? = null,
) {
    var carga by remember { mutableStateOf(Carga<List<Compra>>()) }
    var extras by remember { mutableStateOf(emptyMap<String, V4ExtraDeCompra>()) }
    var recargas by remember { mutableIntStateOf(0) }
    var abierta by rememberSaveable { mutableStateOf(folioInicial) }
    // «Dar mi cuenta» desde el aviso de arriba: de qué compra y de qué reembolso.
    var cuentaDeFolio by rememberSaveable { mutableStateOf<String?>(null) }
    // «Ahora» se toma al cargar la lista: decide qué compras sin pagar siguen apartadas.
    var ahora by remember { mutableStateOf(System.currentTimeMillis()) }

    LaunchedEffect(recargas, api) {
        ahora = System.currentTimeMillis()
        carga = carga.copy(cargando = true, error = null)
        try {
            val lista = if (api == null) {
                cuenta.compras()
            } else {
                val raw = api.get("orders/mine")
                val (compras, deMas) = withContext(Dispatchers.Default) { parseCompras(raw) to V4MisComprasLogica.extras(raw) }
                extras = deMas
                compras
            }
            carga = Carga(datos = lista, cargando = false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            carga = carga.conError(e, "cargar tus compras")
        }
    }

    val compra = abierta?.let { f -> carga.datos?.firstOrNull { it.folio == f } }
    BackHandler(enabled = compra != null) { abierta = null }

    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            if (compra != null) {
                V4DetalleDeCompra(
                    compra = compra,
                    extra = extras[compra.folio],
                    ahora = ahora,
                    cuenta = cuenta,
                    onVolver = { abierta = null },
                    onRecargar = { recargas += 1 },
                    onVerBoletos = onVerBoletos,
                )
            } else {
                val lista = carga.datos
                val encabezado: @Composable (Modifier) -> Unit = { m ->
                    V4PantallaTitulo("Mis compras", "Recibos, reembolsos y facturas", onVolver, m)
                }
                val margen = Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp)
                when {
                    lista == null && carga.cargando -> {
                        encabezado(margen)
                        V4EsqueletoDeCompras()
                    }
                    lista == null -> {
                        encabezado(margen)
                        val t = when (carga.causa) {
                            CausaDeFalla.SIN_SENAL -> "Sin señal"
                            CausaDeFalla.SESION -> "Tu sesión venció"
                            else -> "No pudimos cargar tus compras"
                        }
                        Column(Modifier.verticalScroll(rememberScrollState())) {
                            V4Estado(
                                glifo = if (carga.causa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                                titulo = t,
                                detalle = detalleSinRepetirTitulo(t, carga.error.orEmpty()),
                                boton = "Reintentar",
                                onBoton = { recargas += 1 },
                                tono = if (carga.causa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                            )
                        }
                    }
                    lista.isEmpty() -> {
                        encabezado(margen)
                        Column(Modifier.verticalScroll(rememberScrollState())) {
                            V4Estado(
                                glifo = V4Gl.Receipt,
                                titulo = "Aún no tienes compras",
                                detalle = "Cuando compres boletos, aquí verás el recibo, el estado del pago, los reembolsos y podrás pedir tu factura.",
                                boton = "Ver mis boletos",
                                onBoton = onVerBoletos,
                            )
                        }
                    }
                    else -> V4ListaDeCompras(
                        lista = lista,
                        extras = extras,
                        ahora = ahora,
                        encabezado = encabezado,
                        sinActualizar = carga.error != null,
                        sinSenal = carga.causa == CausaDeFalla.SIN_SENAL,
                        onReintentar = { recargas += 1 },
                        onAbrir = { abierta = it.folio },
                        onDarCuenta = { cuentaDeFolio = it.folio },
                    )
                }
            }
        }

        val conCuentaPendiente = cuentaDeFolio?.let { f -> carga.datos?.firstOrNull { it.folio == f } }
        val pendienteDeCuenta = conCuentaPendiente?.reembolsoQuePideCuenta
        if (compra == null && conCuentaPendiente != null && pendienteDeCuenta != null) {
            V4HojaDeCuentaDeReembolso(
                cuenta = cuenta,
                compra = conCuentaPendiente,
                reembolso = pendienteDeCuenta,
                onCerrar = { cuentaDeFolio = null },
                onGuardada = { cuentaDeFolio = null; recargas += 1 },
            )
        }
    }
}

@Composable
private fun V4ListaDeCompras(
    lista: List<Compra>,
    extras: Map<String, V4ExtraDeCompra>,
    ahora: Long,
    encabezado: @Composable (Modifier) -> Unit,
    sinActualizar: Boolean,
    sinSenal: Boolean,
    onReintentar: () -> Unit,
    onAbrir: (Compra) -> Unit,
    onDarCuenta: (Compra) -> Unit,
) {
    val c = LocalV4.current
    val pendientes = remember(lista, ahora) { V4MisComprasLogica.pendientes(lista, ahora) }
    val porSeccion = remember(lista, ahora) { lista.groupBy { V4MisComprasLogica.seccion(it, ahora) } }
    // Los intentos sin pagar del mismo evento se ven como una sola fila; los demás van debajo.
    val enCurso = remember(porSeccion, ahora) { agruparIntentos(porSeccion[V4SeccionDeCompra.EN_CURSO].orEmpty(), ahora) }
    val historial = remember(porSeccion, ahora) { agruparIntentos(porSeccion[V4SeccionDeCompra.HISTORIAL].orEmpty(), ahora) }
    Box(Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = 40.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "encabezado") { encabezado(Modifier.padding(bottom = 4.dp)) }
            if (sinActualizar) item(key = "sin-actualizar") { V4ListaDeAntes(sinSenal, onReintentar) }
            items(pendientes, key = { "p-" + it.tipo.name + it.compra.folio }) { p ->
                V4AvisoDePendiente(p, onBoton = {
                    if (p.tipo == V4TipoDePendiente.DAR_CUENTA) onDarCuenta(p.compra) else onAbrir(p.compra)
                })
            }
            if (enCurso.isNotEmpty()) {
                item(key = "h-en-curso") { V4RotuloDeSeccion("En curso", Modifier.padding(top = 10.dp)) }
                items(enCurso, key = { "v-" + it.principal.folio }) { g -> V4GrupoDeCompras(g, extras, ahora, onAbrir) }
            }
            if (historial.isNotEmpty()) {
                item(key = "h-historial") { V4RotuloDeSeccion("Historial", Modifier.padding(top = 10.dp)) }
                items(historial, key = { "h-" + it.principal.folio }) { g -> V4GrupoDeCompras(g, extras, ahora, onAbrir) }
            }
        }
        // El desvanecido del pie de la lámina: dice que la lista sigue. No estorba al toque (no tiene gestos).
        Box(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(28.dp)
                .background(Brush.verticalGradient(listOf(c.bg.copy(alpha = 0f), c.bg))),
        )
    }
}

/** Lámina 149: el aviso de arriba, con lo que se pide y su botón. */
@Composable
private fun V4AvisoDePendiente(p: V4Pendiente, onBoton: () -> Unit) {
    val c = LocalV4.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(c.warnBg).padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(V4Gl.WarningCircleFill, c.warn, Modifier.padding(top = 2.dp), tam = 24.dp)
        Column(Modifier.weight(1f)) {
            Text(p.titulo, color = c.tx, style = V4Letra.Strong, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(2.dp))
            Text(p.detalle, color = c.tx, style = V4Letra.Body.copy(fontSize = 14.5.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium))
            Spacer(Modifier.height(10.dp))
            V4BotonGris(
                p.boton,
                onClick = onBoton,
                icono = if (p.tipo == V4TipoDePendiente.DAR_CUENTA) R.drawable.ph_bank else null,
                alto = V4Dim.Tap,
            )
        }
    }
}

/** Una fila; si hay intentos anteriores del mismo evento sin pagar, un renglón dice cuántos y los muestra o los oculta. */
@Composable
private fun V4GrupoDeCompras(g: GrupoDeCompras, extras: Map<String, V4ExtraDeCompra>, ahora: Long, onAbrir: (Compra) -> Unit) {
    val c = LocalV4.current
    var abiertos by rememberSaveable(g.principal.folio) { mutableStateOf(false) }
    val otros = g.anteriores.size
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        V4FilaDeCompra(g.principal, extras[g.principal.folio], ahora, onClick = { onAbrir(g.principal) })
        if (otros > 0) {
            val cuando = if (g.principal.sigueApartada(ahora)) "se liberan solos al vencer su apartado" else "ya se liberaron"
            Text(
                (if (otros == 1) "1 intento anterior de este evento sin pagar: " else "$otros intentos anteriores de este evento sin pagar: ") + cuando + ".",
                color = c.tx2,
                style = V4Letra.Meta,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
            Row(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClickLabel = if (abiertos) "Ocultar los intentos anteriores" else "Ver los intentos anteriores") { abiertos = !abiertos }
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(if (abiertos) "Ocultar los anteriores" else "Ver los anteriores", color = c.goldText, style = V4Letra.LabelStrong)
            }
            if (abiertos) g.anteriores.forEach { a -> V4FilaDeCompra(a, extras[a.folio], ahora, intentoAnterior = true, onClick = { onAbrir(a) }) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4FilaDeCompra(compra: Compra, extra: V4ExtraDeCompra?, ahora: Long, intentoAnterior: Boolean = false, onClick: () -> Unit) {
    val c = LocalV4.current
    val texto = V4MisComprasLogica.fila(compra, ahora, intentoAnterior)
    val (fondo, tinta) = colorDeTono(texto.tono)
    val titulo = compra.evento?.titulo?.ifBlank { null } ?: "Compra ${compra.folio}"
    // Con letra grande o un estado largo («Cancelada · dinero devuelto») no caben a la derecha: bajan con el texto y nada se corta.
    val apilada = LocalDensity.current.fontScale >= 1.3f || compra.devolucion != null
    val cifra: @Composable () -> Unit = {
        Text(precio(texto.importe), color = c.tx, style = V4Letra.CifraTexto, maxLines = 1, softWrap = false)
    }
    V4Tarjeta(Modifier.fillMaxWidth(), onClick = onClick, etiquetaDeToque = "Ver la compra de $titulo") {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            V4ImagenEvento(
                url = extra?.imagen,
                titulo = titulo,
                modifier = Modifier.size(56.dp).clip(RoundedCornerShape(V4Dim.RSm)),
                arte = extra?.arte,
                uso = UsoArte.ICONO,
                anchoPx = 180,
            )
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong)
                if (texto.detalle.isNotEmpty()) Text(texto.detalle, color = c.tx3, style = V4Letra.Meta)
                if (apilada) {
                    FlowRow(
                        Modifier.padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        cifra()
                        V4Etiqueta(texto.estado, fondo, tinta)
                    }
                }
            }
            if (!apilada) {
                Spacer(Modifier.width(10.dp))
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    cifra()
                    V4Etiqueta(texto.estado, fondo, tinta)
                }
            }
        }
    }
}

@Composable
private fun V4EsqueletoDeCompras() {
    Column(
        Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp).semantics { contentDescription = "Cargando tus compras" },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(4) { V4Esqueleto(Modifier.fillMaxWidth().height(84.dp), radio = V4Dim.RLg) }
    }
}

/* ── Detalle (lámina 150) ── */

@Composable
private fun V4DetalleDeCompra(
    compra: Compra,
    extra: V4ExtraDeCompra?,
    ahora: Long,
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onRecargar: () -> Unit,
    onVerBoletos: () -> Unit,
) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    var verFactura by rememberSaveable { mutableStateOf(false) }
    var cuentaDe by rememberSaveable { mutableStateOf<String?>(null) }
    var reintentando by remember { mutableStateOf(false) }
    var errorDeReintento by remember { mutableStateOf<String?>(null) }
    var facturaPedida by rememberSaveable { mutableStateOf<String?>(null) }
    val estado = compra.estadoEn(ahora)
    val (fondo, tinta) = colorDeTono(tonoDeEstado(estado))

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(22.dp),
    ) {
        // El título grande es el del evento, no la palabra «Compra».
        V4PantallaTitulo(
            compra.evento?.titulo?.ifBlank { null } ?: "Tu compra",
            V4MisComprasLogica.subtituloDelDetalle(compra, ahora),
            onVolver,
        )

        // Cómo va, solo cuando no es lo normal (una compra pagada de un evento en pie no necesita decirlo dos veces).
        val cancelado = compra.evento?.cancelado == true
        if (estado != EstadoDeCompra.Pagada || cancelado) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    Modifier.clip(CircleShape).background(fondo).padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    V4Icono(glifoDeEstado(estado), tinta, tam = 18.dp)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        if (compra.devolucion != null) CANCELADA_Y_DEVUELTA else titularDeEstado(estado),
                        color = tinta,
                        style = V4Letra.LabelStrong,
                    )
                }
                V4MisComprasLogica.fraseDeDevolucion(compra, ahora)?.let { Text(it, color = c.tx, style = V4Letra.Body) }
                if (estado == EstadoDeCompra.Vencida || (estado == EstadoDeCompra.Fallida && !compra.sigueApartada(ahora))) {
                    Text(
                        // «No te cobramos nada» solo si el servidor dice FAILED; «vencida» se deduce con el reloj del teléfono y no lo confirma.
                        "Se acabó el tiempo para pagar y tus lugares se liberaron. Si todavía los quieres, elígelos otra vez en el evento. " +
                            if (estado == EstadoDeCompra.Fallida) "No te cobramos nada." else "Si ya pagaste, revisa Mis boletos.",
                        color = c.tx2,
                        style = V4Letra.Body,
                    )
                }
                if (cancelado) {
                    Text(
                        "El evento se canceló" + (compra.evento?.motivoDeCancelacion?.let { ": $it" } ?: "") + ".",
                        color = c.bad,
                        style = V4Letra.Body,
                    )
                }
            }
        }

        // Acciones que la persona puede hacer ahora, arriba y con palabras claras.
        if (compra.puedeReintentarElPago(ahora)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                V4Boton(
                    "Reintentar el pago",
                    icono = V4Gl.CreditCardFill,
                    cargando = reintentando,
                    onClick = {
                        if (reintentando) return@V4Boton
                        reintentando = true
                        errorDeReintento = null
                        alcance.launch {
                            runCatching { cuenta.reintentarPago(compra.folio) }
                                .onSuccess { r ->
                                    reintentando = false
                                    if (!r.urlDePago.isNullOrBlank()) abrirEnNavegador(contexto, r.urlDePago) else onRecargar()
                                }
                                .onFailure { reintentando = false; errorDeReintento = textoDeFalla(it, "abrir otro intento de pago") }
                        }
                    },
                )
                errorDeReintento?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
                Text("Tus lugares siguen apartados unos minutos. Si pasa el tiempo, tendrás que elegirlos de nuevo.", color = c.tx2, style = V4Letra.Meta)
            }
        }

        // Reembolso en trámite pero sin renglón todavía: se dice igual, con quién lo hace y cómo se entera la persona.
        if (estado == EstadoDeCompra.ReembolsoEnCurso && compra.reembolsos.isEmpty()) {
            V4Tarjeta(relleno = PaddingValues(16.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Estamos preparando tu reembolso", color = c.tx, style = V4Letra.Strong)
                    Text(
                        "Ya quedó registrado por ${precio(compra.total)}. Cuando salga el dinero te avisamos por correo, con la fecha en que debe llegar a ${medioDeReembolso(compra.metodo)}.",
                        color = c.tx2,
                        style = V4Letra.Body,
                    )
                }
            }
        }

        // Reembolsos: qué falta, quién lo hace y cuándo; nunca solo «pendiente».
        compra.reembolsos.forEach { r -> V4TarjetaDeReembolso(compra, r, onDarCuenta = { cuentaDe = r.id }) }

        // Folio, con su botón para copiarlo (para escribir a soporte o buscarlo en el correo).
        V4Tarjeta {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Folio", color = c.tx3, style = V4Letra.Meta)
                    Text(compra.folio, color = c.tx, style = V4Letra.Mono.copy(fontSize = 16.sp, lineHeight = 21.sp))
                }
                Spacer(Modifier.width(12.dp))
                V4BotonIcono(R.drawable.ph_copy, "Copiar el folio", onClick = {
                    val portapapeles = contexto.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    portapapeles.setPrimaryClip(ClipData.newPlainText("Folio", compra.folio))
                    Toast.makeText(contexto, "Folio copiado", Toast.LENGTH_SHORT).show()
                })
            }
        }

        V4Recibo(
            lineas = V4MisComprasLogica.lineasDelRecibo(compra, extra),
            rotuloDelTotal = V4MisComprasLogica.rotuloDelTotal(compra, ahora),
            total = precio(compra.total),
        )

        if (compra.estado == EstadoDeCompra.Pagada) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                V4Boton("Ver mis boletos", onVerBoletos, icono = V4Gl.TicketFill)
                val pedida = facturaPedida
                if (pedida == null) {
                    V4BotonGris("Pedir factura", onClick = { verFactura = true }, icono = R.drawable.ph_file_text)
                    Text("Con tu RFC, lista en minutos.", color = c.tx3, style = V4Letra.Meta, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                } else {
                    V4AvisoDeTono(pedida, V4Tono.Ok)
                }
            }
        }
    }

    if (verFactura) {
        V4HojaDeFactura(
            cuenta = cuenta,
            compra = compra,
            onCerrar = { verFactura = false },
            onPedida = { mensaje -> facturaPedida = mensaje; verFactura = false },
        )
    }
    val reembolsoParaCuenta = cuentaDe?.let { id -> compra.reembolsos.firstOrNull { it.id == id } }
    if (reembolsoParaCuenta != null) {
        V4HojaDeCuentaDeReembolso(
            cuenta = cuenta,
            compra = compra,
            reembolso = reembolsoParaCuenta,
            onCerrar = { cuentaDe = null },
            onGuardada = { cuentaDe = null; onRecargar() },
        )
    }
}

/** El desglose del recibo: renglones con su línea y el total en grande. */
@Composable
private fun V4Recibo(lineas: List<V4LineaDeRecibo>, rotuloDelTotal: String, total: String) {
    val c = LocalV4.current
    V4Tarjeta(relleno = PaddingValues(horizontal = 16.dp, vertical = 6.dp)) {
        lineas.forEach { l ->
            Row(
                Modifier.fillMaxWidth().padding(vertical = 10.dp).semantics(mergeDescendants = true) {},
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(l.concepto, color = c.tx2, style = V4Letra.Body, modifier = Modifier.weight(1f))
                Text(l.valor, color = c.tx2, style = V4Letra.Body.copy(fontFeatureSettings = "tnum"))
            }
            V4Linea()
        }
        Row(
            Modifier.fillMaxWidth().padding(vertical = 12.dp).semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val grande = V4Letra.Strong.copy(fontSize = 17.sp, fontFeatureSettings = "tnum")
            Text(rotuloDelTotal, color = c.tx, style = grande, modifier = Modifier.weight(1f))
            Text(total, color = c.tx, style = grande)
        }
    }
}

@Composable
private fun V4TarjetaDeReembolso(compra: Compra, r: ReembolsoDeCompra, onDarCuenta: () -> Unit) {
    val c = LocalV4.current
    val base = FormatoEquipo.parseInstante(r.procesadoEn ?: r.solicitadoEn) ?: System.currentTimeMillis()
    val enviadoA = sumarDiasHabiles(base, compra.diasDeLiquidacion)
    val visibleEn = sumarDiasHabiles(enviadoA, compra.diasDeBanco)
    val texto = textoDeReembolso(r.estado, medioDeReembolso(compra.metodo), fechaDePlazo(enviadoA), fechaDePlazo(visibleEn))
    val tono = when {
        texto.alerta -> V4Tono.Error
        texto.listo -> V4Tono.Ok
        else -> V4Tono.Info
    }
    val (fondo, tinta) = colorDeTono(tono)
    val pideCuenta = compra.reembolsoQuePideCuenta?.id == r.id
    V4Tarjeta(relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(36.dp).background(fondo, CircleShape), contentAlignment = Alignment.Center) {
                    V4Icono(
                        if (texto.listo) V4Gl.CheckCircleFill else if (texto.alerta) V4Gl.WarningCircleFill else V4Gl.ArrowCounterClockwise,
                        tinta,
                        tam = 20.dp,
                    )
                }
                Spacer(Modifier.width(12.dp))
                Text(texto.titular, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text(precio(r.monto), color = c.tx, style = V4Letra.Strong)
            }
            Text(texto.detalle, color = c.tx2, style = V4Letra.Body)
            if (r.yaDioSuCuenta) {
                Text("Tu cuenta: ${r.clabe}" + (r.titular?.let { " · $it" } ?: ""), color = c.tx, style = V4Letra.LabelStrong)
            } else if (pideCuenta) {
                V4Boton("Dar mi cuenta para el reembolso", onClick = onDarCuenta, estilo = V4EstiloBoton.Secundario, icono = V4Gl.BankFill)
            }
        }
    }
}

/* ── Hojas ── */

/** La hoja de un formulario: título, la frase que explica, sus campos, el error y el botón de acción. */
@Composable
private fun V4HojaDeFormulario(
    titulo: String,
    explicacion: String?,
    textoAccion: String,
    error: String?,
    enviando: Boolean,
    onCerrar: () -> Unit,
    onEnviar: () -> Unit,
    contenido: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    V4HojaDeCuenta(onCerrar = onCerrar, cerrable = !enviando) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(titulo, color = c.tx, style = V4Letra.Title.copy(fontSize = 24.sp, lineHeight = 28.sp), modifier = Modifier.semantics { heading() })
            if (explicacion != null) Text(explicacion, color = c.tx3, style = V4Letra.Body)
        }
        contenido()
        error?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
        V4Boton(textoAccion, cargando = enviando, onClick = onEnviar)
        V4BotonCancelar(onCerrar, habilitado = !enviando)
    }
}

private val USOS_CFDI = listOf(
    Triple("Gastos en general", "G03", "G03"),
    Triple("Sin efectos fiscales", "S01", "S01"),
    Triple("Por definir", "P01", "P01"),
)

@Composable
private fun V4HojaDeFactura(cuenta: CuentaApi, compra: Compra, onCerrar: () -> Unit, onPedida: (String) -> Unit) {
    val c = LocalV4.current
    val alcance = rememberCoroutineScope()
    var rfc by rememberSaveable { mutableStateOf("") }
    var nombre by rememberSaveable { mutableStateOf("") }
    var uso by rememberSaveable { mutableStateOf("G03") }
    var enviando by remember { mutableStateOf(false) }
    var errorRfc by remember { mutableStateOf<String?>(null) }
    var errorNombre by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    V4HojaDeFormulario(
        titulo = "Pedir factura",
        explicacion = "Escribe los datos fiscales tal como están en tu Constancia de Situación Fiscal. Factura de ${precio(compra.total)}.",
        textoAccion = "Pedir factura",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@V4HojaDeFormulario
            errorRfc = if (rfcValido(rfc)) null else "Revisa tu RFC: 12 o 13 caracteres, con homoclave."
            errorNombre = if (nombre.trim().length >= 3) null else "Escribe tu nombre o razón social, como en tu constancia."
            if (errorRfc != null || errorNombre != null) return@V4HojaDeFormulario
            enviando = true
            error = null
            alcance.launch {
                runCatching { cuenta.pedirFactura(compra.folio, rfc, nombre, uso) }
                    .onSuccess { f ->
                        enviando = false
                        onPedida(if (f.pruebas) "Solicitada (timbrado de prueba)" else "Solicitada: llegará a tu correo")
                    }
                    .onFailure { enviando = false; error = textoDeFalla(it, "pedir la factura") }
            }
        },
    ) {
        V4Campo(
            valor = rfc,
            onCambio = { rfc = it.uppercase().filter { d -> d.isLetterOrDigit() || d == '&' || d == 'Ñ' }.take(13); errorRfc = null },
            etiqueta = "RFC",
            error = errorRfc,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii),
        )
        V4Campo(
            valor = nombre,
            onCambio = { nombre = it.take(160); errorNombre = null },
            etiqueta = "Nombre o razón social",
            error = errorNombre,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Uso de la factura", color = c.tx2, style = V4Letra.LabelStrong)
            V4Tarjeta(radio = V4Dim.RMd) {
                USOS_CFDI.forEachIndexed { i, (titulo, clave, _) ->
                    V4Fila(
                        titulo = titulo,
                        subtitulo = clave,
                        conLinea = i > 0,
                        onClick = { uso = clave },
                        fin = { if (uso == clave) V4Icono(V4Gl.CheckCircleFill, c.ink, tam = 22.dp, descripcion = "Elegido") },
                    )
                }
            }
        }
    }
}

@Composable
private fun V4HojaDeCuentaDeReembolso(cuenta: CuentaApi, compra: Compra, reembolso: ReembolsoDeCompra, onCerrar: () -> Unit, onGuardada: () -> Unit) {
    val alcance = rememberCoroutineScope()
    var clabe by rememberSaveable { mutableStateOf("") }
    var titular by rememberSaveable { mutableStateOf("") }
    var enviando by remember { mutableStateOf(false) }
    var errorClabe by remember { mutableStateOf<String?>(null) }
    var errorTitular by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    V4HojaDeFormulario(
        titulo = "¿A qué cuenta te devolvemos?",
        explicacion = "Pagaste en efectivo, así que no hay tarjeta a la que volver. Te depositamos ${precio(reembolso.monto)} por transferencia SPEI. " +
            "La cuenta debe estar a tu nombre.",
        textoAccion = "Guardar mi cuenta",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@V4HojaDeFormulario
            errorClabe = if (clabeValida(clabe)) null else "La CLABE lleva 18 dígitos. Revisa que estén bien."
            errorTitular = if (titular.trim().length >= 3) null else "Escribe el nombre del titular de la cuenta."
            if (errorClabe != null || errorTitular != null) return@V4HojaDeFormulario
            enviando = true
            error = null
            alcance.launch {
                runCatching { cuenta.guardarCuentaDeReembolso(compra.folio, reembolso.id, clabe, titular) }
                    .onSuccess { enviando = false; onGuardada() }
                    .onFailure { enviando = false; error = textoDeFalla(it, "guardar tu cuenta") }
            }
        },
    ) {
        V4Campo(
            valor = clabe,
            onCambio = { clabe = it.filter { d -> d.isDigit() }.take(18); errorClabe = null },
            etiqueta = "CLABE (18 dígitos)",
            error = errorClabe,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
        )
        V4Campo(
            valor = titular,
            onCambio = { titular = it.take(120); errorTitular = null },
            etiqueta = "Nombre del titular",
            error = errorTitular,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
    }
}
