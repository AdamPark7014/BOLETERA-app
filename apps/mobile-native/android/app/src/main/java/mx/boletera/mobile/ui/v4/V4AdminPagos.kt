package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.PagoAOrganizador
import mx.boletera.mobile.data.PagoAVendedor
import mx.boletera.mobile.data.PagosApi
import mx.boletera.mobile.data.etiquetaDeEstadoDePago
import mx.boletera.mobile.data.importeDePago
import mx.boletera.mobile.data.periodoDePago
import mx.boletera.mobile.data.puedeLiquidar
import mx.boletera.mobile.data.referenciaDePago
import mx.boletera.mobile.data.totalDePagos
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.barrasYTeclado

/*
 * «Pagos»: lo que se le debe a los organizadores y a quien revendió un boleto. Se abre uno y se marca cuando el depósito ya salió del
 * banco, con su referencia. Las reglas viven en `data/PagosAdmin.kt`; gemela de `AdminPagosView.swift` de iPhone.
 */
@Composable
internal fun V4PagosPantalla(api: PagosApi, rol: String?, organizacionId: String?, alSinSesion: () -> Unit, onCerrar: () -> Unit) {
    val alcance = rememberCoroutineScope()
    var seccion by rememberSaveable { mutableIntStateOf(0) }
    var filtro by rememberSaveable { mutableIntStateOf(0) }
    val organizadores = rememberCarga("pagos-org-$organizacionId", 0L, alSinSesion, recordar = true) { api.aOrganizadores() }
    val vendedores = rememberCarga("pagos-reventa-$organizacionId-$filtro", 0L, alSinSesion, recordar = true) {
        api.aVendedores(when (filtro) { 0 -> false; 1 -> true; else -> null })
    }
    var pago by remember { mutableStateOf<PagoAOrganizador?>(null) }
    var deposito by remember { mutableStateOf<PagoAVendedor?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    BackHandler(onBack = onCerrar)
    val activa = if (seccion == 0) organizadores else vendedores

    V4Tema(columna = false) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize().pointerInput(Unit) {}.barrasYTeclado()) {
            V4BarraAdmin("Pagos", onAtras = onCerrar)
            PullTodo(
                refrescando = activa.refrescando,
                alJalar = { alcance.launch { activa.cargar(conIndicador = true) } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                Column(
                    Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Column(Modifier.widthIn(max = 704.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4Segmentado(listOf("Organizadores", "Reventa"), seccion, { seccion = it; aviso = null }, Modifier.fillMaxWidth())
                        aviso?.let {
                            Text(
                                it, color = c.ok, style = V4Letra.Label,
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RSm)).background(c.okBg)
                                    .padding(horizontal = 14.dp, vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
                            )
                        }
                        if (seccion == 0) {
                            Lista(organizadores) { lista ->
                                if (lista.isEmpty()) {
                                    Vacio("Nada por pagar", "Cuando cierre el periodo de una venta, aquí sale lo que le toca al organizador.")
                                } else {
                                    val abiertos = lista.filter { it.abierto }
                                    val pagados = lista.filter { it.pagado }
                                    V4ResumenNegro(
                                        "Por pagar", totalDePagos(abiertos.map { it.neto to it.moneda }),
                                        "Ya pagado", totalDePagos(pagados.map { it.neto to it.moneda }),
                                    )
                                    lista.forEach { p ->
                                        Tarjeta(
                                            periodoDePago(p.desde, p.hasta), "Vendido ${importeDePago(p.vendido, p.moneda)}",
                                            importeDePago(p.neto, p.moneda), etiquetaDeEstadoDePago(p.estado), tonoDePago(p.estado),
                                            p.referencia?.let { "Ref. $it" },
                                        ) { aviso = null; pago = p }
                                    }
                                }
                            }
                        } else {
                            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf("Por pagar", "Pagados", "Todos").forEachIndexed { i, t -> V4Chip(t, filtro == i, { filtro = i; aviso = null }) }
                            }
                            Lista(vendedores) { lista ->
                                if (lista.isEmpty()) {
                                    if (filtro == 0) Vacio("Nada por pagar", "Quien revendió un boleto ya recibió su dinero.")
                                    else Vacio("Sin pagos de reventa", "Cuando alguien revenda un boleto, su pago sale aquí.")
                                } else {
                                    val pendientes = lista.filter { !it.pagado }
                                    if (pendientes.isNotEmpty()) {
                                        V4ResumenNegro(
                                            "Por depositar", totalDePagos(pendientes.map { it.neto to it.moneda }),
                                            "Vendedores", FormatoEquipo.entero(pendientes.size),
                                        )
                                    }
                                    lista.forEach { p ->
                                        Tarjeta(
                                            p.evento, "Orden ${p.folio}", importeDePago(p.neto, p.moneda),
                                            if (p.pagado) "Depositado" else "Por pagar", if (p.pagado) V4Tono.Ok else V4Tono.Atencion,
                                            p.clabe?.let { "CLABE $it" },
                                        ) { aviso = null; deposito = p }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    pago?.let { p ->
        HojaDeOrganizador(api, p, puedeLiquidar(rol), alSinSesion, {
            aviso = it
            pago = null
            alcance.launch { organizadores.cargar() }
        }) { pago = null; alcance.launch { organizadores.cargar() } }
    }
    deposito?.let { p ->
        HojaDeVendedor(api, p, alSinSesion, {
            aviso = it
            deposito = null
            alcance.launch { vendedores.cargar() }
        }) { deposito = null; alcance.launch { vendedores.cargar() } }
    }
}

private fun tonoDePago(estado: String): V4Tono = when (estado) {
    "COMPLETED" -> V4Tono.Ok
    "PENDING", "PROCESSING" -> V4Tono.Atencion
    "FAILED" -> V4Tono.Error
    else -> V4Tono.Neutro
}

@Composable
private fun <T> Lista(carga: Carga<List<T>>, contenido: @Composable (List<T>) -> Unit) {
    val alcance = rememberCoroutineScope()
    when (val e = carga.estado) {
        EstadoCarga.Cargando -> {
            V4Esqueleto(Modifier.fillMaxWidth().height(98.dp), V4Dim.RXl)
            repeat(3) { V4Esqueleto(Modifier.fillMaxWidth().height(116.dp), V4Dim.RLg) }
        }
        is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { carga.cargar() } })
        is EstadoCarga.Listo -> {
            e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
            contenido(e.dato)
        }
    }
}

@Composable
private fun Vacio(titulo: String, detalle: String) = V4Estado(glifo = V4Gl.CheckCircleFill, titulo = titulo, detalle = detalle, modulo = "transferencias")

/** Lo que se debe, en grande sobre negro, y la segunda cifra a su lado. */
@Composable
internal fun V4ResumenNegro(titulo: String, valor: String, otroTitulo: String, otroValor: String) {
    val forma = RoundedCornerShape(V4Dim.RXl)
    val base = Modifier.fillMaxWidth().clip(forma).background(V4Negro)
        .then(if (LocalV4.current.oscuro) Modifier.border(1.dp, V4Oro.C700, forma) else Modifier).padding(20.dp)
    val suave = Color.White.copy(alpha = 0.72f)
    val grande: @Composable (Modifier) -> Unit = { m ->
        Column(m.semantics(mergeDescendants = true) {}) {
            Text(titulo, color = suave, style = V4Letra.Label)
            V4CifraQueCabe(valor, V4Oro.C200, estilo = V4Letra.FigL)
        }
    }
    val chica: @Composable (Modifier) -> Unit = { m ->
        Column(m.semantics(mergeDescendants = true) {}) {
            Text(otroTitulo, color = suave, style = V4Letra.Label)
            V4CifraQueCabe(otroValor, Color.White, estilo = V4Letra.FigS)
        }
    }
    if (LocalDensity.current.fontScale >= 1.6f) {
        Column(base, verticalArrangement = Arrangement.spacedBy(12.dp)) { grande(Modifier); chica(Modifier) }
    } else {
        Row(base, verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            grande(Modifier.weight(1.5f))
            chica(Modifier.weight(1f).padding(bottom = 4.dp))
        }
    }
}

@Composable
private fun Tarjeta(titulo: String, detalle: String, importe: String, estado: String, tono: V4Tono, nota: String?, onClick: () -> Unit) {
    val c = LocalV4.current
    val apilada = LocalDensity.current.fontScale >= 1.6f
    V4Tarjeta(onClick = onClick, etiquetaDeToque = "Ver el pago", relleno = PaddingValues(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong)
                Text(detalle, color = c.tx2, style = V4Letra.Meta)
                if (apilada) Text(importe, color = c.tx, style = V4Letra.FigS)
            }
            if (!apilada) Text(importe, color = c.tx, style = V4Letra.FigS, maxLines = 1)
        }
        Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            V4Insignia(estado, tono)
            Text(if (apilada) "" else nota.orEmpty(), color = c.tx2, style = V4Letra.Meta, modifier = Modifier.weight(1f), maxLines = 2)
            V4Icono(V4Gl.CaretRight, c.tx3, tam = 16.dp)
        }
        // Con letra enorme la referencia se partía al lado del estado: va en su propio renglón.
        if (apilada && !nota.isNullOrBlank()) Text(nota, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 8.dp))
    }
}

@Composable
internal fun V4RenglonDeDato(titulo: String, valor: String, fuerte: Boolean = false) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(titulo, color = if (fuerte) c.tx else c.tx2, style = if (fuerte) V4Letra.Strong else V4Letra.Body, modifier = Modifier.weight(1f))
        Text(valor, color = c.tx, style = V4Letra.Strong, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun HojaDeOrganizador(
    api: PagosApi,
    p: PagoAOrganizador,
    puede: Boolean,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val accion = rememberAccionEnHoja(alSinSesion, p.id)
    val alcance = rememberCoroutineScope()
    var confirmando by remember { mutableStateOf(false) }
    var referencia by rememberSaveable(p.id) { mutableStateOf("") }
    val neto = importeDePago(p.neto, p.moneda)
    HojaDeGestion(
        titulo = neto,
        subtitulo = "Al organizador · ${periodoDePago(p.desde, p.hasta)}",
        onCerrar = onCerrar,
        fija = if (!puede || !p.abierto) null else ({
            MensajesDeAccion(accion)
            V4Boton(if (p.pendiente) "Poner en proceso" else "Marcar como pagada", { accion.limpiar(); confirmando = true }, cargando = accion.trabajando)
        }),
    ) {
        V4Piel {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box { V4Insignia(etiquetaDeEstadoDePago(p.estado), tonoDePago(p.estado)) }
                V4Tarjeta(relleno = PaddingValues(16.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4RenglonDeDato("Vendido", importeDePago(p.vendido, p.moneda))
                        V4RenglonDeDato("Comisión", "−" + importeDePago(p.comision, p.moneda))
                        V4Linea()
                        V4RenglonDeDato("Se le paga", neto, fuerte = true)
                        p.referencia?.let { V4RenglonDeDato("Referencia", it) }
                    }
                }
                val c = LocalV4.current
                if (p.moneda == null) Text("Vendes en varias monedas: revisa en cuál va este pago antes de depositarlo.", color = c.warn, style = V4Letra.Label)
                if (!puede && p.abierto) Text("Lo marca como pagado una persona de administración.", color = c.tx2, style = V4Letra.Label)
            }
        }
    }
    if (confirmando) {
        val limpia = referenciaDePago(referencia)
        ConfirmacionBT(
            titulo = if (p.pendiente) "¿Ponerlo en proceso?" else "¿Ya depositaste $neto?",
            mensaje = if (p.pendiente) "El equipo verá que el pago va en camino. Todavía no queda como pagado."
            else "El organizador recibe el aviso y no se puede deshacer.",
            textoAccion = if (p.pendiente) "Sí, en proceso" else "Sí, ya se pagó",
            accionHabilitada = p.pendiente || limpia != null,
            onConfirmar = {
                confirmando = false
                alcance.launch {
                    val bien = accion.correr { if (p.pendiente) api.ponerEnProceso(p.id, limpia) else api.marcarPagada(p.id, limpia.orEmpty()) }
                    if (bien) alTerminar(if (p.pendiente) "El pago quedó en proceso." else "Quedó marcado como pagado.")
                }
            },
            onCancelar = { confirmando = false },
        ) { CampoDeReferencia(referencia, { referencia = it }, if (p.pendiente) "Referencia (opcional)" else "Referencia del depósito") }
    }
}

@Composable
private fun HojaDeVendedor(
    api: PagosApi,
    p: PagoAVendedor,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val accion = rememberAccionEnHoja(alSinSesion, p.id)
    val alcance = rememberCoroutineScope()
    var confirmando by remember { mutableStateOf(false) }
    var referencia by rememberSaveable(p.id) { mutableStateOf("") }
    val neto = importeDePago(p.neto, p.moneda)
    HojaDeGestion(
        titulo = neto,
        subtitulo = "A quien revendió · orden ${p.folio}",
        onCerrar = onCerrar,
        fija = if (p.pagado) null else ({
            MensajesDeAccion(accion)
            V4Boton("Marcar como depositado", { accion.limpiar(); confirmando = true }, cargando = accion.trabajando)
        }),
    ) {
        V4Piel {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box { V4Insignia(if (p.pagado) "Depositado" else "Por pagar", if (p.pagado) V4Tono.Ok else V4Tono.Atencion) }
                V4Tarjeta(relleno = PaddingValues(16.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4RenglonDeDato("Evento", p.evento)
                        p.vendidoEl?.let { V4RenglonDeDato("Se vendió", FormatoEquipo.fechaEvento24(it)) }
                        V4RenglonDeDato("Cargo de Black Ticket", importeDePago(p.cargo, p.moneda))
                        V4Linea()
                        V4RenglonDeDato("Se le deposita", neto, fuerte = true)
                        V4RenglonDeDato("CLABE", p.clabe ?: "Todavía no la da")
                        p.referencia?.let { V4RenglonDeDato("Referencia", it) }
                        p.pagadoEl?.let { V4RenglonDeDato("Depositado", FormatoEquipo.fechaEvento24(it)) }
                    }
                }
            }
        }
    }
    if (confirmando) {
        val limpia = referenciaDePago(referencia)
        ConfirmacionBT(
            titulo = "¿Ya depositaste $neto?",
            mensaje = "Hazlo cuando la transferencia ya salió del banco. Queda con tu nombre y no se puede deshacer.",
            textoAccion = "Sí, ya se depositó",
            accionHabilitada = limpia != null,
            onConfirmar = {
                confirmando = false
                alcance.launch { if (accion.correr { api.marcarDepositado(p.id, limpia.orEmpty()) }) alTerminar("Quedó marcado como depositado.") }
            },
            onCancelar = { confirmando = false },
        ) { CampoDeReferencia(referencia, { referencia = it }, "Referencia del depósito") }
    }
}

@Composable
private fun CampoDeReferencia(valor: String, onCambio: (String) -> Unit, etiqueta: String) = V4Piel {
    V4Campo(valor, { onCambio(it.take(120)) }, etiqueta, Modifier.padding(vertical = 8.dp), marcador = "Folio o clave de rastreo")
}
