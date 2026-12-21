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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.Compra
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.EstadoDeCompra
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.GrupoDeCompras
import mx.boletera.mobile.data.ReembolsoDeCompra
import mx.boletera.mobile.data.agruparIntentos
import mx.boletera.mobile.data.clabeValida
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.esVigente
import mx.boletera.mobile.data.estadoEn
import mx.boletera.mobile.data.medioDeReembolso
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
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Mis compras (Perfil), diseño v4: cada orden con lo que importa: qué evento, cuánto, cómo va y qué puedo hacer. Lo que sigue vivo
 * (por pagar, rechazado, con un reembolso abierto) sube a «En curso»; el resto queda en «Historial». El detalle trae el estado del
 * reembolso en palabras (qué falta, quién lo hace y cuándo), la CLABE para las compras en efectivo, la factura y, con tarjeta
 * rechazada, «Reintentar el pago». Las reglas son las de siempre (`data/MisCompras.kt`); solo cambia cómo se ve. Hora en 24 h.
 */

private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")
private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

private fun fechaConAnio(iso: String?): String {
    val ms = FormatoEquipo.parseInstante(iso) ?: return ""
    return SimpleDateFormat("d MMM yyyy", LOCALE_MX).also { it.timeZone = ZONA_MX }.format(ms).replace(".", "")
}

private fun fechaDePlazo(ms: Long): String =
    SimpleDateFormat("EEE d MMM", LOCALE_MX).also { it.timeZone = ZONA_MX }.format(ms).replace(".", "")

private fun metodoLegible(m: String?): String = when (m?.uppercase()) {
    "CARD", "CLIP", null -> "Tarjeta"
    "APPLE_PAY" -> "Apple Pay"
    "GOOGLE_PAY" -> "Google Pay"
    "SPEI", "BANK_TRANSFER" -> "Transferencia SPEI"
    "OXXO" -> "Pago en OXXO"
    "CASH" -> "Efectivo"
    "PAYPAL" -> "PayPal"
    else -> "Otro medio"
}

/** El tono del estado: ninguno es gris salvo «Cancelada»; la palabra va escrita siempre (el color solo apoya). */
private fun tonoDeEstado(e: EstadoDeCompra): V4Tono = when (e) {
    EstadoDeCompra.Pagada -> V4Tono.Ok
    EstadoDeCompra.PorPagar -> V4Tono.Atencion
    EstadoDeCompra.Vencida -> V4Tono.Atencion
    EstadoDeCompra.Fallida -> V4Tono.Error
    EstadoDeCompra.Cancelada -> V4Tono.Neutro
    EstadoDeCompra.ReembolsoEnCurso -> V4Tono.Info
    EstadoDeCompra.Reembolsada -> V4Tono.Ok
}

private fun glifoDeEstado(e: EstadoDeCompra): Int = when (e) {
    EstadoDeCompra.Pagada -> V4Gl.CheckCircleFill
    EstadoDeCompra.PorPagar -> V4Gl.Clock
    EstadoDeCompra.Vencida -> V4Gl.HourglassHighFill
    EstadoDeCompra.Fallida -> V4Gl.WarningCircleFill
    EstadoDeCompra.Cancelada -> V4Gl.XCircleFill
    EstadoDeCompra.ReembolsoEnCurso -> V4Gl.ArrowCounterClockwise
    EstadoDeCompra.Reembolsada -> V4Gl.ArrowUUpLeft
}

/** Fondo y tinta de un tono (los de la insignia): para el círculo del estado y las frases de aviso. */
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

/** La frase que dice qué sigue o qué falta en una compra, o null si no hay nada pendiente de la persona. */
fun avisoDeCompra(c: Compra, ahora: Long): String? = when {
    c.reembolsoQuePideCuenta != null -> "Falta tu cuenta para devolverte el dinero"
    c.estado == EstadoDeCompra.Fallida && c.sigueApartada(ahora) -> "El banco rechazó el pago"
    c.estado == EstadoDeCompra.Fallida -> "El banco rechazó el pago y se liberaron tus lugares"
    c.estadoEn(ahora) == EstadoDeCompra.Vencida -> "Se liberaron tus lugares"
    c.estado == EstadoDeCompra.PorPagar && c.sePuedeReintentarElPago -> "Termina tu pago para conservar tus lugares"
    c.estado == EstadoDeCompra.PorPagar -> "Esperando tu pago"
    c.estado == EstadoDeCompra.ReembolsoEnCurso -> "Tu reembolso va en camino"
    c.reembolsos.any { it.estado.equals("PENDING", ignoreCase = true) } ->
        "Reembolso de ${precio(c.reembolsos.first { it.estado.equals("PENDING", ignoreCase = true) }.monto)} en camino"
    else -> null
}

@Composable
fun V4MisComprasScreen(
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onVerBoletos: () -> Unit,
    /** Abre directo el detalle de esa compra (viene de «Ver mi compra» en la pantalla de pago). */
    folioInicial: String? = null,
) {
    var carga by remember { mutableStateOf(Carga<List<Compra>>()) }
    var recargas by remember { mutableIntStateOf(0) }
    var abierta by rememberSaveable { mutableStateOf(folioInicial) }
    // «Ahora» se toma al cargar la lista: decide qué compras sin pagar siguen apartadas.
    var ahora by remember { mutableStateOf(System.currentTimeMillis()) }

    LaunchedEffect(recargas) {
        ahora = System.currentTimeMillis()
        carga = carga.copy(cargando = true, error = null)
        runCatching { cuenta.compras() }
            .onSuccess { carga = Carga(datos = it, cargando = false) }
            .onFailure { carga = carga.conError(it, "cargar tus compras") }
    }

    val compra = abierta?.let { f -> carga.datos?.firstOrNull { it.folio == f } }
    BackHandler(enabled = compra != null) { abierta = null }

    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            if (compra != null) {
                V4DetalleDeCompra(
                    compra = compra,
                    ahora = ahora,
                    cuenta = cuenta,
                    onVolver = { abierta = null },
                    onRecargar = { recargas += 1 },
                    onVerBoletos = onVerBoletos,
                )
            } else {
                val lista = carga.datos
                val subtitulo = lista?.size?.takeIf { it > 0 }?.let { if (it == 1) "1 compra" else "$it compras" }.orEmpty()
                V4PantallaTitulo("Mis compras", subtitulo, onVolver, Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp))
                when {
                    lista == null && carga.cargando -> V4EsqueletoDeCompras()
                    lista == null -> {
                        val t = when (carga.causa) {
                            CausaDeFalla.SIN_SENAL -> "Sin señal"
                            CausaDeFalla.SESION -> "Tu sesión venció"
                            else -> "No pudimos cargar tus compras"
                        }
                        V4Estado(
                            glifo = if (carga.causa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                            titulo = t,
                            detalle = detalleSinRepetirTitulo(t, carga.error.orEmpty()),
                            boton = "Reintentar",
                            onBoton = { recargas += 1 },
                            tono = if (carga.causa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                        )
                    }
                    lista.isEmpty() -> V4Estado(
                        glifo = V4Gl.Receipt,
                        titulo = "Aún no tienes compras",
                        detalle = "Cuando compres boletos, aquí verás el recibo, el estado del pago, los reembolsos y podrás pedir tu factura.",
                        boton = "Ver mis boletos",
                        onBoton = onVerBoletos,
                    )
                    else -> V4ListaDeCompras(lista, ahora, onAbrir = { abierta = it.folio })
                }
            }
        }
    }
}

@Composable
private fun V4ListaDeCompras(lista: List<Compra>, ahora: Long, onAbrir: (Compra) -> Unit) {
    val c = LocalV4.current
    val vigentes = remember(lista, ahora) { lista.filter { esVigente(it, ahora) } }
    val resto = remember(lista, ahora) { lista.filterNot { esVigente(it, ahora) } }
    // Los intentos sin pagar del mismo evento se ven como una sola fila; los demás van debajo (antes: tres «Por pagar» idénticos).
    val gruposVigentes = remember(vigentes, ahora) { agruparIntentos(vigentes, ahora) }
    val gruposResto = remember(resto, ahora) { agruparIntentos(resto, ahora) }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (vigentes.isNotEmpty()) {
            item(key = "h-en-curso") { Text("En curso", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() }) }
            items(gruposVigentes, key = { "v-" + it.principal.folio }) { g -> V4GrupoDeCompras(g, ahora, onAbrir) }
        }
        if (resto.isNotEmpty()) {
            item(key = "h-historial") {
                Text(
                    if (vigentes.isEmpty()) "Compras" else "Historial",
                    color = c.tx,
                    style = V4Letra.Section,
                    modifier = Modifier.padding(top = if (vigentes.isEmpty()) 0.dp else 16.dp).semantics { heading() },
                )
            }
            items(gruposResto, key = { "h-" + it.principal.folio }) { g -> V4GrupoDeCompras(g, ahora, onAbrir) }
        }
    }
}

/** Una fila; si hay intentos anteriores del mismo evento sin pagar, un renglón dice cuántos y los muestra o los oculta. */
@Composable
private fun V4GrupoDeCompras(g: GrupoDeCompras, ahora: Long, onAbrir: (Compra) -> Unit) {
    val c = LocalV4.current
    var abiertos by rememberSaveable(g.principal.folio) { mutableStateOf(false) }
    val otros = g.anteriores.size
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        V4FilaDeCompra(g.principal, ahora, onClick = { onAbrir(g.principal) })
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
            if (abiertos) g.anteriores.forEach { a -> V4FilaDeCompra(a, ahora, onClick = { onAbrir(a) }) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4FilaDeCompra(compra: Compra, ahora: Long, onClick: () -> Unit) {
    val c = LocalV4.current
    val estado = compra.estadoEn(ahora)
    val tono = tonoDeEstado(estado)
    val (fondo, tinta) = colorDeTono(tono)
    val aviso = avisoDeCompra(compra, ahora)
    val titulo = compra.evento?.titulo?.ifBlank { null } ?: "Compra ${compra.folio}"
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = "Ver la compra de $titulo") {
        Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).background(fondo, CircleShape), contentAlignment = Alignment.Center) {
                V4Icono(glifoDeEstado(estado), tinta, tam = 24.dp)
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                // Con letra grande el estado y «2 boletos · $1,600.00» no caben juntos: el texto baja a otro renglón y el precio nunca se corta.
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    V4Insignia(titularDeEstado(estado), tono, modifier = Modifier.align(Alignment.CenterVertically))
                    Text(
                        listOfNotNull(
                            if (compra.boletos > 0) (if (compra.boletos == 1) "1 boleto" else "${compra.boletos} boletos") else null,
                            precio(compra.total),
                        ).joinToString(" · "),
                        color = c.tx2,
                        style = V4Letra.Meta,
                        modifier = Modifier.align(Alignment.CenterVertically),
                    )
                }
                val fecha = fechaConAnio(compra.creadaEn)
                // Un intento sin pagar se distingue por la hora; «Compraste el…» solo cuando de verdad se compró.
                val sinPagar = compra.estado == EstadoDeCompra.PorPagar || compra.estado == EstadoDeCompra.Fallida
                if (fecha.isNotEmpty()) {
                    Text(
                        if (sinPagar) "Intento del $fecha · ${V4EventoLogica.hora24(compra.creadaEn)}" else "Compraste el $fecha",
                        color = c.tx3,
                        style = V4Letra.Meta,
                    )
                }
                if (aviso != null) Text(aviso, color = if (compra.estado == EstadoDeCompra.Fallida) c.bad else tinta, style = V4Letra.MetaStrong)
            }
            Spacer(Modifier.width(8.dp))
            V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
        }
    }
}

@Composable
private fun V4EsqueletoDeCompras() {
    Column(
        Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp).semantics { contentDescription = "Cargando tus compras" },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(4) { V4Esqueleto(Modifier.fillMaxWidth().height(104.dp), radio = V4Dim.RXl) }
    }
}

/* ── Detalle ── */

@Composable
private fun V4DetalleDeCompra(
    compra: Compra,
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
    val tono = tonoDeEstado(estado)
    val (fondo, tinta) = colorDeTono(tono)
    val cuando = listOfNotNull(V4EventoLogica.diaYHora24(compra.evento?.inicio, compra.evento?.timezone).takeIf { it.isNotEmpty() }, compra.evento?.recinto).joinToString(" · ")

    // El título grande de la pantalla es el del evento, no la palabra «Compra».
    V4PantallaTitulo(
        compra.evento?.titulo?.ifBlank { null } ?: "Tu compra",
        cuando,
        onVolver,
        Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp),
    )
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
    ) {
        // Lo primero: cómo va. El estado va en palabras y con su color; el color solo apoya.
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                Modifier.clip(CircleShape).background(fondo).padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4Icono(glifoDeEstado(estado), tinta, tam = 18.dp)
                Spacer(Modifier.width(8.dp))
                Text(titularDeEstado(estado), color = tinta, style = V4Letra.LabelStrong)
            }
            if (estado == EstadoDeCompra.Vencida || (estado == EstadoDeCompra.Fallida && !compra.sigueApartada(ahora))) {
                Text(
                    // «No te cobramos nada» solo si el servidor dice FAILED; «vencida» se deduce con el reloj del teléfono y no lo confirma.
                    "Se acabó el tiempo para pagar y tus lugares se liberaron. Si todavía los quieres, elígelos otra vez en el evento. " +
                        if (estado == EstadoDeCompra.Fallida) "No te cobramos nada." else "Si ya pagaste, revisa Mis boletos.",
                    color = c.tx2,
                    style = V4Letra.Body,
                )
            }
            if (compra.evento?.cancelado == true) {
                Text(
                    "El evento se canceló" + (compra.evento.motivoDeCancelacion?.let { ": $it" } ?: "") + ".",
                    color = c.bad,
                    style = V4Letra.Body,
                )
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
            V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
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

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Recibo", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
            V4Tarjeta(radio = V4Dim.RXl) {
                V4Fila("Total", fin = { Text(precio(compra.total), color = c.tx, style = V4Letra.Strong) })
                if (compra.boletos > 0) V4Fila("Boletos", conLinea = true, fin = { Text(compra.boletos.toString(), color = c.tx, style = V4Letra.Strong) })
                V4Fila("Pago", conLinea = true, fin = { Text(metodoLegible(compra.metodo), color = c.tx, style = V4Letra.Strong) })
                fechaConAnio(compra.creadaEn).takeIf { it.isNotEmpty() }?.let { f ->
                    V4Fila("Fecha de compra", conLinea = true, fin = { Text(f, color = c.tx, style = V4Letra.Strong) })
                }
                V4Fila(
                    "Folio",
                    subtitulo = compra.folio,
                    conLinea = true,
                    // Un toque lo copia: para escribir a soporte o buscarlo en el correo.
                    onClick = {
                        val portapapeles = contexto.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        portapapeles.setPrimaryClip(ClipData.newPlainText("Folio", compra.folio))
                        Toast.makeText(contexto, "Folio copiado", Toast.LENGTH_SHORT).show()
                    },
                    fin = { V4Icono(V4Gl.CopyFill, c.tx3, tam = 20.dp, descripcion = "Copiar el folio") },
                )
            }
        }

        if (compra.estado == EstadoDeCompra.Pagada) {
            V4Tarjeta(radio = V4Dim.RXl) {
                V4Fila(
                    "Ver mis boletos",
                    onClick = onVerBoletos,
                    fin = { V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp) },
                )
                V4Fila(
                    "Pedir factura",
                    subtitulo = facturaPedida ?: "Con tu RFC, lista en minutos",
                    conLinea = true,
                    onClick = if (facturaPedida == null) ({ verFactura = true }) else null,
                    fin = {
                        if (facturaPedida == null) V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp) else V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 22.dp)
                    },
                )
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
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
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
    V4HojaModal(onCerrar = { if (!enviando) onCerrar() }, cerrable = !enviando) {
        Column(
            Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Title, modifier = Modifier.semantics { heading() })
                if (explicacion != null) Text(explicacion, color = c.tx2, style = V4Letra.Body)
            }
            contenido()
            error?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
            V4Boton(textoAccion, cargando = enviando, onClick = onEnviar)
        }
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
