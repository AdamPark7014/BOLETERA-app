package mx.boletera.mobile.ui.comprador

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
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
import mx.boletera.mobile.data.puedeReintentarElPago
import mx.boletera.mobile.data.medioDeReembolso
import mx.boletera.mobile.data.rfcValido
import mx.boletera.mobile.data.sigueApartada
import mx.boletera.mobile.data.sumarDiasHabiles
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.textoDeReembolso
import mx.boletera.mobile.data.titularDeEstado
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.AcentoBT
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Mis compras (Perfil): cada orden con lo que importa: qué evento, cuánto, cómo va y qué puedo hacer. Lo que sigue vivo (por
 * pagar, rechazado, con un reembolso abierto) sube a «En curso»; el resto queda en «Historial». El detalle trae el estado del
 * reembolso en palabras (qué falta, quién lo hace y cuándo), la CLABE para las compras en efectivo, la factura y, con
 * tarjeta rechazada, «Reintentar el pago».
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

/** Color del círculo del estado: ninguno es gris; la palabra va escrita siempre (el color solo apoya). */
private fun colorDeEstado(e: EstadoDeCompra): Color = when (e) {
    EstadoDeCompra.Pagada -> AcentoBT.Verde
    EstadoDeCompra.PorPagar -> AcentoBT.Dorado
    EstadoDeCompra.Vencida -> AcentoBT.Dorado
    EstadoDeCompra.Fallida -> AcentoBT.Coral
    EstadoDeCompra.Cancelada -> AcentoBT.Violeta
    EstadoDeCompra.ReembolsoEnCurso -> AcentoBT.Azul
    EstadoDeCompra.Reembolsada -> AcentoBT.Turquesa
}

@Composable
private fun iconoDeEstado(e: EstadoDeCompra): ImageVector = when (e) {
    EstadoDeCompra.Pagada -> Ph.CheckCircleFill
    EstadoDeCompra.PorPagar -> Ph.Clock
    EstadoDeCompra.Vencida -> Ph.Hourglass
    EstadoDeCompra.Fallida -> Ph.WarningCircleFill
    EstadoDeCompra.Cancelada -> Ph.XCircleFill
    EstadoDeCompra.ReembolsoEnCurso -> Ph.ArrowCounterClockwise
    EstadoDeCompra.Reembolsada -> Ph.ArrowCircleDown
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
fun MisComprasScreen(
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onVerBoletos: () -> Unit,
) {
    var carga by remember { mutableStateOf(Carga<List<Compra>>()) }
    var recargas by remember { mutableIntStateOf(0) }
    var abierta by rememberSaveable { mutableStateOf<String?>(null) }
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

    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            if (compra != null) {
                DetalleDeCompra(
                    compra = compra,
                    ahora = ahora,
                    cuenta = cuenta,
                    onVolver = { abierta = null },
                    onRecargar = { recargas += 1 },
                    onVerBoletos = onVerBoletos,
                )
            } else {
                BarraTitulo(
                    "Mis compras",
                    subtitulo = carga.datos?.size?.takeIf { it > 0 }?.let { if (it == 1) "1 compra" else "$it compras" },
                    onVolver = onVolver,
                )
                val lista = carga.datos
                when {
                    lista == null && carga.cargando -> EsqueletoDeCompras()
                    lista == null -> Box(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.M)) {
                        val t = when (carga.causa) {
                            CausaDeFalla.SIN_SENAL -> "Sin señal"
                            CausaDeFalla.SESION -> "Tu sesión venció"
                            else -> "No pudimos cargar tus compras"
                        }
                        MensajeEstado(t, detalleSinRepetirTitulo(t, carga.error.orEmpty()), boton = "Reintentar", onBoton = { recargas += 1 })
                    }
                    lista.isEmpty() -> SinCompras(onVerBoletos)
                    else -> ListaDeCompras(lista, ahora, onAbrir = { abierta = it.folio })
                }
            }
        }
    }
}

@Composable
private fun ListaDeCompras(lista: List<Compra>, ahora: Long, onAbrir: (Compra) -> Unit) {
    val vigentes = remember(lista, ahora) { lista.filter { esVigente(it, ahora) } }
    val resto = remember(lista, ahora) { lista.filterNot { esVigente(it, ahora) } }
    // Los intentos sin pagar del mismo evento se ven como una sola fila; los demás van debajo (antes: tres «Por pagar» idénticos).
    val gruposVigentes = remember(vigentes, ahora) { agruparIntentos(vigentes, ahora) }
    val gruposResto = remember(resto, ahora) { agruparIntentos(resto, ahora) }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = Adaptable.Margen, vertical = Esp.S),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        if (vigentes.isNotEmpty()) {
            item(key = "h-en-curso") { Etiqueta("En curso") }
            items(gruposVigentes, key = { "v-" + it.principal.folio }) { g -> GrupoDeFilas(g, ahora, onAbrir) }
        }
        if (resto.isNotEmpty()) {
            item(key = "h-historial") { Etiqueta(if (vigentes.isEmpty()) "Compras" else "Historial", Modifier.padding(top = if (vigentes.isEmpty()) 0.dp else Esp.M)) }
            items(gruposResto, key = { "h-" + it.principal.folio }) { g -> GrupoDeFilas(g, ahora, onAbrir) }
        }
    }
}

@Composable
private fun Etiqueta(texto: String, modifier: Modifier = Modifier) {
    Text(
        texto.uppercase(),
        style = Tipo.Etiqueta,
        color = LocalPiel.current.tintaSuave,
        modifier = modifier.padding(start = Esp.Mini, bottom = Esp.Mini).semantics { contentDescription = texto },
    )
}

/** Una fila; si hay intentos anteriores del mismo evento sin pagar, un renglón dice cuántos y los muestra o los oculta. */
@Composable
private fun GrupoDeFilas(g: GrupoDeCompras, ahora: Long, onAbrir: (Compra) -> Unit) {
    val piel = LocalPiel.current
    var abiertos by rememberSaveable(g.principal.folio) { mutableStateOf(false) }
    val otros = g.anteriores.size
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        FilaDeCompra(g.principal, ahora, onClick = { onAbrir(g.principal) })
        if (otros > 0) {
            val cuando = if (g.principal.sigueApartada(ahora)) "se liberan solos al vencer su apartado" else "ya se liberaron"
            Text(
                (if (otros == 1) "1 intento anterior de este evento sin pagar: " else "$otros intentos anteriores de este evento sin pagar: ") + cuando + ".",
                style = Tipo.Secundario,
                color = piel.tintaSuave,
                modifier = Modifier.padding(horizontal = Esp.Mini),
            )
            Row(
                Modifier.heightIn(min = Alto.Toque).clip(RoundedCornerShape(Alto.Toque / 2))
                    .clickable(role = Role.Button, onClickLabel = if (abiertos) "Ocultar los intentos anteriores" else "Ver los intentos anteriores") { abiertos = !abiertos }
                    .padding(horizontal = Esp.Mini),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(if (abiertos) "Ocultar los anteriores" else "Ver los anteriores", style = Tipo.Cuerpo.seminegrita(), color = piel.acento.comoTexto(piel))
            }
            if (abiertos) g.anteriores.forEach { c -> FilaDeCompra(c, ahora, onClick = { onAbrir(c) }) }
        }
    }
}

@Composable
private fun FilaDeCompra(c: Compra, ahora: Long, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val estado = c.estadoEn(ahora)
    val color = colorDeEstado(estado)
    val aviso = avisoDeCompra(c, ahora)
    val titulo = c.evento?.titulo?.ifBlank { null } ?: "Compra ${c.folio}"
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(piel.superficie)
            .border(1.dp, piel.borde, RoundedCornerShape(20.dp))
            .clickable(role = Role.Button, onClickLabel = "Ver la compra de $titulo", onClick = onClick)
            .padding(Esp.M),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(44.dp).background(color.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(iconoDeEstado(estado), null, tint = color.comoTexto(piel), modifier = Modifier.size(24.dp))
        }
        Spacer(Modifier.size(Esp.M))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(titulo, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                listOfNotNull(
                    titularDeEstado(estado),
                    if (c.boletos > 0) (if (c.boletos == 1) "1 boleto" else "${c.boletos} boletos") else null,
                    precio(c.total),
                ).joinToString(" · "),
                style = Tipo.Secundario.tnum(),
                color = piel.tintaSuave,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            val fecha = fechaConAnio(c.creadaEn)
            // Un intento sin pagar se distingue por la hora; «Compraste el…» solo cuando de verdad se compró.
            val sinPagar = c.estado == EstadoDeCompra.PorPagar || c.estado == EstadoDeCompra.Fallida
            if (fecha.isNotEmpty()) {
                Text(
                    if (sinPagar) "Intento del $fecha · ${horaDe(c.creadaEn)}" else "Compraste el $fecha",
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                )
            }
            if (aviso != null) Text(aviso, style = Tipo.Secundario.seminegrita(), color = if (c.estado == EstadoDeCompra.Fallida) piel.peligro else color.comoTexto(piel))
        }
        Icon(Ph.CaretRight, null, tint = piel.tintaSuave, modifier = Modifier.size(24.dp))
    }
}

@Composable
private fun SinCompras(onVerBoletos: () -> Unit) {
    val piel = LocalPiel.current
    Column(
        Modifier.fillMaxSize().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XXL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(Modifier.size(88.dp).background(piel.acento.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Ph.Receipt, null, tint = piel.acento, modifier = Modifier.size(40.dp))
        }
        Spacer(Modifier.height(Esp.L))
        Text("Aún no tienes compras", style = Tipo.Grande, color = piel.tinta)
        Text(
            "Cuando compres boletos, aquí verás el recibo, el estado del pago, los reembolsos y podrás pedir tu factura.",
            style = Tipo.Cuerpo,
            color = piel.tintaSuave,
            modifier = Modifier.padding(top = Esp.S),
        )
        Spacer(Modifier.height(Esp.L))
        BotonBT("Ver mis boletos", onClick = onVerBoletos, anchoCompleto = false)
    }
}

@Composable
private fun EsqueletoDeCompras() {
    Column(
        Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S).semantics { contentDescription = "Cargando tus compras" },
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        repeat(4) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                CajaEsqueleto(Modifier.size(44.dp), radio = 22.dp)
                Spacer(Modifier.size(Esp.M))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    CajaEsqueleto(Modifier.fillMaxWidth(0.7f).height(16.dp), radio = 6.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.5f).height(14.dp), radio = 6.dp)
                }
            }
        }
    }
}

/* ── Detalle ── */

@Composable
private fun DetalleDeCompra(
    compra: Compra,
    ahora: Long,
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onRecargar: () -> Unit,
    onVerBoletos: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    var verFactura by rememberSaveable { mutableStateOf(false) }
    var cuentaDe by rememberSaveable { mutableStateOf<String?>(null) }
    var reintentando by remember { mutableStateOf(false) }
    var errorDeReintento by remember { mutableStateOf<String?>(null) }
    var facturaPedida by rememberSaveable { mutableStateOf<String?>(null) }
    val estado = compra.estadoEn(ahora)
    val color = colorDeEstado(estado)

    // Barra de un renglón: el título grande de la pantalla es el del evento, no la palabra «Compra».
    BarraTitulo("Compra", compacto = true, onVolver = onVolver)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XL),
        verticalArrangement = Arrangement.spacedBy(Esp.M),
    ) {
        // Lo primero: qué es y cómo va. El estado va en palabras y con su color; el color solo apoya.
        Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            Text(
                compra.evento?.titulo?.ifBlank { null } ?: "Tu compra",
                style = Tipo.Grande,
                color = piel.tinta,
                modifier = Modifier.semantics { contentDescription = "Compra de ${compra.evento?.titulo.orEmpty()}" },
            )
            val cuando = listOfNotNull(diaYHora(compra.evento?.inicio).takeIf { it.isNotEmpty() }, compra.evento?.recinto).joinToString(" · ")
            if (cuando.isNotEmpty()) Text(cuando, style = Tipo.Cuerpo, color = piel.tintaSuave)
            Row(
                Modifier.clip(RoundedCornerShape(50)).background(color.copy(alpha = 0.14f)).padding(horizontal = Esp.M, vertical = Esp.S),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(iconoDeEstado(estado), null, tint = color.comoTexto(piel), modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(Esp.S))
                Text(titularDeEstado(estado), style = Tipo.Secundario.negrita(), color = color.comoTexto(piel))
            }
            if (estado == EstadoDeCompra.Vencida || (estado == EstadoDeCompra.Fallida && !compra.sigueApartada(ahora))) {
                Text(
                    "Se acabó el tiempo para pagar y tus lugares se liberaron. Si todavía los quieres, elígelos otra vez en el evento. No te cobramos nada.",
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                )
            }
            if (compra.evento?.cancelado == true) {
                Text(
                    "El evento se canceló" + (compra.evento.motivoDeCancelacion?.let { ": $it" } ?: "") + ".",
                    style = Tipo.Secundario,
                    color = piel.peligro,
                )
            }
        }

        // Acciones que la persona puede hacer ahora, arriba y con palabras claras.
        if (compra.puedeReintentarElPago(ahora)) {
            Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                BotonBT(
                    "Reintentar el pago",
                    onClick = {
                        if (reintentando) return@BotonBT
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
                    cargando = reintentando,
                    icono = Ph.CreditCard,
                )
                errorDeReintento?.let { Text(it, style = Tipo.Secundario, color = piel.peligro) }
                Text(
                    "Tus lugares siguen apartados unos minutos. Si pasa el tiempo, tendrás que elegirlos de nuevo.",
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                )
            }
        }

        // Reembolso en trámite pero sin renglón todavía: se dice igual, con quién lo hace y cómo se entera la persona.
        if (estado == EstadoDeCompra.ReembolsoEnCurso && compra.reembolsos.isEmpty()) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(piel.superficie)
                    .border(1.dp, piel.borde, RoundedCornerShape(20.dp)).padding(Esp.M),
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                Text("Estamos preparando tu reembolso", style = Tipo.Cuerpo.seminegrita(), color = piel.tinta)
                Text(
                    "Ya quedó registrado por ${precio(compra.total)}. Cuando salga el dinero te avisamos por correo, con la fecha en que debe llegar a ${medioDeReembolso(compra.metodo)}.",
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                )
            }
        }

        // Reembolsos: qué falta, quién lo hace y cuándo; nunca solo «pendiente».
        compra.reembolsos.forEach { r -> TarjetaDeReembolso(compra, r, onDarCuenta = { cuentaDe = r.id }) }

        GrupoBT(
            titulo = "Recibo",
            filas = buildList {
                add(DatosFila("Total", Ph.Receipt, valor = precio(compra.total), chevron = false, colorIcono = AcentoBT.Dorado))
                if (compra.boletos > 0) add(DatosFila("Boletos", Ph.Ticket, valor = compra.boletos.toString(), chevron = false, colorIcono = AcentoBT.Azul))
                add(DatosFila("Pago", Ph.CreditCard, valor = metodoLegible(compra.metodo), chevron = false, colorIcono = AcentoBT.Violeta))
                fechaConAnio(compra.creadaEn).takeIf { it.isNotEmpty() }?.let {
                    add(DatosFila("Fecha de compra", Ph.CalendarBlank, valor = it, chevron = false, colorIcono = AcentoBT.Turquesa))
                }
                add(
                    DatosFila(
                        "Folio", Ph.Tag, subtitulo = compra.folio, chevron = false, colorIcono = AcentoBT.Coral,
                        // Un toque lo copia: para escribir a soporte o buscarlo en el correo.
                        onClick = {
                            val portapapeles = contexto.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            portapapeles.setPrimaryClip(ClipData.newPlainText("Folio", compra.folio))
                            Toast.makeText(contexto, "Folio copiado", Toast.LENGTH_SHORT).show()
                        },
                    ),
                )
            },
        )

        if (compra.estado == EstadoDeCompra.Pagada) {
            GrupoBT(
                filas = buildList {
                    add(DatosFila("Ver mis boletos", Ph.QrCode, chevron = true, colorIcono = AcentoBT.Dorado, onClick = onVerBoletos))
                    add(
                        DatosFila(
                            "Pedir factura",
                            Ph.FileText,
                            subtitulo = facturaPedida ?: "Con tu RFC, lista en minutos",
                            chevron = facturaPedida == null,
                            colorIcono = AcentoBT.Verde,
                            onClick = if (facturaPedida == null) ({ verFactura = true }) else null,
                        ),
                    )
                },
            )
        }
    }

    if (verFactura) {
        HojaDeFactura(
            cuenta = cuenta,
            compra = compra,
            onCerrar = { verFactura = false },
            onPedida = { mensaje -> facturaPedida = mensaje; verFactura = false },
        )
    }
    val reembolsoParaCuenta = cuentaDe?.let { id -> compra.reembolsos.firstOrNull { it.id == id } }
    if (reembolsoParaCuenta != null) {
        HojaDeCuentaDeReembolso(
            cuenta = cuenta,
            compra = compra,
            reembolso = reembolsoParaCuenta,
            onCerrar = { cuentaDe = null },
            onGuardada = { cuentaDe = null; onRecargar() },
        )
    }
}

@Composable
private fun TarjetaDeReembolso(compra: Compra, r: ReembolsoDeCompra, onDarCuenta: () -> Unit) {
    val piel = LocalPiel.current
    val base = FormatoEquipo.parseInstante(r.procesadoEn ?: r.solicitadoEn) ?: System.currentTimeMillis()
    val enviadoA = sumarDiasHabiles(base, compra.diasDeLiquidacion)
    val visibleEn = sumarDiasHabiles(enviadoA, compra.diasDeBanco)
    val texto = textoDeReembolso(r.estado, medioDeReembolso(compra.metodo), fechaDePlazo(enviadoA), fechaDePlazo(visibleEn))
    val color = when {
        texto.alerta -> AcentoBT.Coral
        texto.listo -> AcentoBT.Verde
        else -> AcentoBT.Azul
    }
    val pideCuenta = compra.reembolsoQuePideCuenta?.id == r.id
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(piel.superficie)
            .border(1.dp, if (texto.alerta) color.copy(alpha = 0.6f) else piel.borde, RoundedCornerShape(20.dp))
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(36.dp).background(color.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
                Icon(if (texto.listo) Ph.CheckCircleFill else if (texto.alerta) Ph.WarningCircleFill else Ph.ArrowCounterClockwise, null, tint = color.comoTexto(piel), modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.size(Esp.M))
            Text(texto.titular, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, modifier = Modifier.weight(1f))
            Text(precio(r.monto), style = Tipo.Cuerpo.negrita().tnum(), color = piel.tinta)
        }
        Text(texto.detalle, style = Tipo.Secundario, color = piel.tintaSuave)
        if (r.yaDioSuCuenta) {
            Text(
                "Tu cuenta: ${r.clabe}" + (r.titular?.let { " · $it" } ?: ""),
                style = Tipo.Secundario.seminegrita().tnum(),
                color = piel.tinta,
            )
        } else if (pideCuenta) {
            BotonBT("Dar mi cuenta para el reembolso", onClick = onDarCuenta, estilo = EstiloBoton.Secundario, icono = Ph.Bank)
        }
    }
}

/* ── Hojas ── */

private val USOS_CFDI = listOf(
    OpcionHoja("Gastos en general", "G03", clave = "G03"),
    OpcionHoja("Sin efectos fiscales", "S01", clave = "S01"),
    OpcionHoja("Por definir", "P01", clave = "P01"),
)

@Composable
private fun HojaDeFactura(cuenta: CuentaApi, compra: Compra, onCerrar: () -> Unit, onPedida: (String) -> Unit) {
    val alcance = rememberCoroutineScope()
    var rfc by rememberSaveable { mutableStateOf("") }
    var nombre by rememberSaveable { mutableStateOf("") }
    var uso by rememberSaveable { mutableStateOf("G03") }
    var eligiendoUso by remember { mutableStateOf(false) }
    var enviando by remember { mutableStateOf(false) }
    var errorRfc by remember { mutableStateOf<String?>(null) }
    var errorNombre by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    HojaDeFormulario(
        titulo = "Pedir factura",
        explicacion = "Escribe los datos fiscales tal como están en tu Constancia de Situación Fiscal. Factura de ${precio(compra.total)}.",
        textoAccion = "Pedir factura",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@HojaDeFormulario
            errorRfc = if (rfcValido(rfc)) null else "Revisa tu RFC: 12 o 13 caracteres, con homoclave."
            errorNombre = if (nombre.trim().length >= 3) null else "Escribe tu nombre o razón social, como en tu constancia."
            if (errorRfc != null || errorNombre != null) return@HojaDeFormulario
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
        CampoBT(
            valor = rfc,
            onCambio = { rfc = it.uppercase().filter { c -> c.isLetterOrDigit() || c == '&' || c == 'Ñ' }.take(13); errorRfc = null },
            etiqueta = "RFC",
            error = errorRfc,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii),
        )
        Spacer(Modifier.height(Esp.S))
        CampoBT(
            valor = nombre,
            onCambio = { nombre = it.take(160); errorNombre = null },
            etiqueta = "Nombre o razón social",
            error = errorNombre,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        Spacer(Modifier.height(Esp.S))
        GrupoBT(
            filas = listOf(
                DatosFila(
                    "Uso de la factura",
                    Ph.FileText,
                    valor = USOS_CFDI.firstOrNull { it.clave == uso }?.let { "${it.titulo} · ${it.clave}" },
                    colorIcono = AcentoBT.Verde,
                    onClick = { eligiendoUso = true },
                ),
            ),
        )
    }
    if (eligiendoUso) {
        EleccionBT(
            titulo = "Uso de la factura",
            opciones = USOS_CFDI.map { it.copy(elegida = it.clave == uso) },
            onElegir = { uso = it.clave },
            onCerrar = { eligiendoUso = false },
        )
    }
}

@Composable
private fun HojaDeCuentaDeReembolso(cuenta: CuentaApi, compra: Compra, reembolso: ReembolsoDeCompra, onCerrar: () -> Unit, onGuardada: () -> Unit) {
    val alcance = rememberCoroutineScope()
    var clabe by rememberSaveable { mutableStateOf("") }
    var titular by rememberSaveable { mutableStateOf("") }
    var enviando by remember { mutableStateOf(false) }
    var errorClabe by remember { mutableStateOf<String?>(null) }
    var errorTitular by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    HojaDeFormulario(
        titulo = "¿A qué cuenta te devolvemos?",
        explicacion = "Pagaste en efectivo, así que no hay tarjeta a la que volver. Te depositamos ${precio(reembolso.monto)} por transferencia SPEI. " +
            "La cuenta debe estar a tu nombre.",
        textoAccion = "Guardar mi cuenta",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@HojaDeFormulario
            errorClabe = if (clabeValida(clabe)) null else "La CLABE lleva 18 dígitos. Revisa que estén bien."
            errorTitular = if (titular.trim().length >= 3) null else "Escribe el nombre del titular de la cuenta."
            if (errorClabe != null || errorTitular != null) return@HojaDeFormulario
            enviando = true
            error = null
            alcance.launch {
                runCatching { cuenta.guardarCuentaDeReembolso(compra.folio, reembolso.id, clabe, titular) }
                    .onSuccess { enviando = false; onGuardada() }
                    .onFailure { enviando = false; error = textoDeFalla(it, "guardar tu cuenta") }
            }
        },
    ) {
        CampoBT(
            valor = clabe,
            onCambio = { clabe = it.filter { c -> c.isDigit() }.take(18); errorClabe = null },
            etiqueta = "CLABE (18 dígitos)",
            error = errorClabe,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
        )
        Spacer(Modifier.height(Esp.S))
        CampoBT(
            valor = titular,
            onCambio = { titular = it.take(120); errorTitular = null },
            etiqueta = "Nombre del titular",
            error = errorTitular,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
    }
}
