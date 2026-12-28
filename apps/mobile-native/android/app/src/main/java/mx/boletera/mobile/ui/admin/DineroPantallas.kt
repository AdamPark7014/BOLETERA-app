package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.Conciliacion
import mx.boletera.mobile.data.CuadreDeMoneda
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Liquidaciones
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.csvDeConciliacion
import mx.boletera.mobile.data.csvDeLiquidaciones
import mx.boletera.mobile.data.etiquetaDeEstadoDePago
import mx.boletera.mobile.data.nombreDeArchivoDeReporte
import mx.boletera.mobile.data.rangoDelPeriodo
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.v4Desplazable

// ───────────────────────── Liquidaciones (solo lectura) ─────────────────────────

/**
 * Lo que se liquida a la organización en el periodo: total, comisión, reembolsos, lo que falta por pagar, lo que deja cada evento y
 * las liquidaciones. Solo se lee y se baja; procesarlas o cerrarlas se hace en el panel web.
 */
@Composable
internal fun LiquidacionesPantalla(
    negocio: AdminNegocioApi,
    periodo: PeriodoReporte,
    orgApi: String?,
    orgNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("liquidaciones|$periodo|$orgApi", 0L, alSinSesion, activa = activa, recordar = true) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.liquidaciones(desde, hasta, orgApi)
    }
    PullTodo(refrescando = carga.refrescando, alJalar = { alcance.launch { carga.cargar(conIndicador = true) } }, modifier = Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CargaVista(
                carga = carga,
                alReintentar = { alcance.launch { carga.cargar() } },
                esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(Radio.Tarjeta)) },
            ) { l -> LiquidacionesContenido(l, periodo, orgNombre, alSinSesion) }
        }
    }
}

/** «−$1,200» para lo que resta; «$0» (sin signo) si no hay nada. */
private fun restando(monto: Double): String = if (monto > 0.004) "−" + FormatoEquipo.pesos(monto) else FormatoEquipo.pesos(0.0)

@Composable
private fun LiquidacionesContenido(l: Liquidaciones, periodo: PeriodoReporte, orgNombre: String?, alSinSesion: () -> Unit) {
    val piel = LocalPiel.current
    val r = l.resumen
    Carta {
        Texto("Neto a pagar · ${periodo.frase}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
        Cifra(FormatoEquipo.pesos(r.netoAPagar), 36.sp, piel.tinta)
        Divisor(Modifier.padding(vertical = Esp.S))
        FilaDato("Ventas brutas", FormatoEquipo.pesos(r.ventasBrutas))
        // «−$0» no existe: un monto en cero va sin signo (y lo que resta, con él).
        FilaDato("Comisión", restando(r.comision))
        FilaDato("Reembolsos", restando(r.reembolsos), colorValor = if (r.reembolsos > 0.0) piel.aviso else piel.tinta)
        Divisor(Modifier.padding(vertical = Esp.S))
        FilaDato("Pagos por hacer", FormatoEquipo.pesos(r.pagosPendientes), colorValor = if (r.pagosPendientes > 0.0) piel.aviso else piel.tinta)
        FilaDato("Pagos hechos", FormatoEquipo.pesos(r.pagosCompletados), colorValor = piel.exito.takeIf { r.pagosCompletados > 0.0 } ?: piel.tinta)
    }
    if (l.vacia) {
        EstadoVacio(
            icono = Icons.Outlined.AccountBalanceWallet,
            titulo = "Sin liquidaciones en este periodo",
            frase = "Cuando haya ventas aparecerá aquí lo que le toca a la organización. Prueba con 30 días.",
            modulo = "liquidaciones",
        )
    }
    if (l.porEvento.isNotEmpty()) {
        TituloSeccion("Por evento")
        Carta {
            l.porEvento.take(12).forEachIndexed { i, e ->
                if (i > 0) Divisor(Modifier.padding(vertical = Esp.S))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                    Texto(e.titulo, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.SemiBold, maxLineas = 2)
                    Texto(FormatoEquipo.pesos(e.neto), peso = FontWeight.Bold, maxLineas = 1, tabular = true)
                }
                val partes = buildList {
                    add("Vendido ${FormatoEquipo.pesos(e.vendido)}")
                    if (e.comisiones > 0.0) add("comisión ${FormatoEquipo.pesos(e.comisiones)}")
                    if (e.reembolsos > 0.0) add("reembolsos ${FormatoEquipo.pesos(e.reembolsos)}")
                }
                Texto(partes.joinToString(" · "), tam = 12.sp, color = piel.tintaSuave, maxLineas = 3)
            }
            if (l.porEvento.size > 12) Texto("y ${l.porEvento.size - 12} eventos más en el archivo", tam = 12.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.S))
        }
    }
    if (l.pagos.isNotEmpty()) {
        TituloSeccion("Liquidaciones")
        Carta {
            l.pagos.take(12).forEachIndexed { i, p ->
                if (i > 0) Divisor(Modifier.padding(vertical = Esp.S))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end = Esp.S)) {
                        Texto(
                            listOfNotNull(p.desde?.take(10)?.let { mx.boletera.mobile.data.etiquetaDeDia(it) }, p.hasta?.take(10)?.let { mx.boletera.mobile.data.etiquetaDeDia(it) })
                                .joinToString(" al ").ifBlank { "Periodo sin fechas" },
                            peso = FontWeight.SemiBold,
                            maxLineas = 2,
                        )
                        p.referencia?.let { Texto("Referencia $it", tam = 12.sp, color = piel.tintaSuave, maxLineas = 1) }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Texto(FormatoEquipo.pesos(p.neto), peso = FontWeight.Bold, maxLineas = 1, tabular = true)
                        Etiquetita(etiquetaDeEstadoDePago(p.estado), colorDeEstadoDePago(p.estado))
                    }
                }
            }
        }
    }
    BotonDeArchivo(
        texto = "Exportar CSV",
        nombre = { nombreDeArchivoDeReporte("liquidaciones", periodo, it) },
        csv = { csvDeLiquidaciones(l, periodo, orgNombre) },
        alSinSesion = alSinSesion,
    )
}

@Composable
internal fun colorDeEstadoDePago(estado: String): Color {
    val piel = LocalPiel.current
    return when (estado) {
        "COMPLETED" -> piel.exito
        "PENDING", "PROCESSING" -> piel.aviso
        "FAILED" -> piel.peligro
        else -> piel.tintaSuave
    }
}

// ───────────────────────── Conciliación (solo lectura) ─────────────────────────

/** Lo esperado por las órdenes contra lo que la pasarela dice haber cobrado, por moneda, con las órdenes que no cuadran. */
@Composable
internal fun ConciliacionPantalla(
    negocio: AdminNegocioApi,
    periodo: PeriodoReporte,
    orgApi: String?,
    orgNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("conciliacion|$periodo|$orgApi", 0L, alSinSesion, activa = activa, recordar = true) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.conciliacion(desde, hasta, orgApi)
    }
    PullTodo(refrescando = carga.refrescando, alJalar = { alcance.launch { carga.cargar(conIndicador = true) } }, modifier = Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CargaVista(
                carga = carga,
                alReintentar = { alcance.launch { carga.cargar() } },
                esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(Radio.Tarjeta)) },
            ) { c -> ConciliacionContenido(c, periodo, orgNombre, alSinSesion) }
        }
    }
}

@Composable
private fun ConciliacionContenido(c: Conciliacion, periodo: PeriodoReporte, orgNombre: String?, alSinSesion: () -> Unit) {
    val piel = LocalPiel.current
    // El veredicto primero: ¿cuadra o no? Lo demás explica por qué.
    Carta {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Cifra(if (c.cuadra) "Todo cuadra" else "Hay diferencias", 26.sp, piel.tinta, Modifier.weight(1f).padding(end = Esp.S), maxLineas = 2)
            Etiquetita(if (c.cuadra) "Cuadra" else "Revisar", if (c.cuadra) piel.exito else piel.peligro)
        }
        Texto(
            "${cuantos(c.ordenesRevisadas, "orden revisada", "órdenes revisadas")} en ${periodo.frase}.",
            tam = 14.sp,
            color = piel.tintaSuave,
            modifier = Modifier.padding(top = Esp.Mini),
        )
        if (c.incompleta) {
            Texto(
                "El periodo tiene demasiadas órdenes y se revisó solo una parte. Prueba con un periodo más corto.",
                tam = 14.sp,
                color = piel.aviso,
                modifier = Modifier.padding(top = Esp.S),
            )
        }
        c.nota?.let { Texto(it, tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.S)) }
    }
    c.monedas.forEach { CuadreDeMonedaTarjeta(it) }
    if (c.monedas.isEmpty()) {
        EstadoVacio(
            icono = Icons.Outlined.AccountBalanceWallet,
            titulo = "Sin movimientos en este periodo",
            frase = "No hay órdenes que conciliar. Prueba con 30 días.",
            modulo = "liquidaciones",
        )
    }
    if (c.descuadres.isNotEmpty()) {
        TituloSeccion("Órdenes que no cuadran")
        Carta {
            c.descuadres.take(15).forEachIndexed { i, d ->
                if (i > 0) Divisor(Modifier.padding(vertical = Esp.S))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                    Texto(d.folio.ifBlank { "Orden" }, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.SemiBold, maxLineas = 1)
                    d.diferencia?.let { Texto(FormatoEquipo.pesos(it, 2), color = piel.peligro, peso = FontWeight.Bold, maxLineas = 1, tabular = true) }
                }
                Texto(textoDeDescuadre(d.motivo), tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
                val cifras = listOfNotNull(
                    d.esperado?.let { "Esperado ${FormatoEquipo.pesos(it, 2)}" },
                    d.liquidado?.let { "Liquidado ${FormatoEquipo.pesos(it, 2)}" },
                )
                if (cifras.isNotEmpty()) Texto(cifras.joinToString(" · "), tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
            }
            if (c.descuadres.size > 15) Texto("y ${c.descuadres.size - 15} más en el archivo CSV", tam = 12.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.S))
        }
    }
    if (c.revisiones.isNotEmpty()) {
        TituloSeccion("Revisiones automáticas")
        Carta {
            c.revisiones.forEachIndexed { i, r ->
                if (i > 0) Divisor(Modifier.padding(vertical = Esp.S))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end = Esp.S)) {
                        Texto(r.etiqueta, maxLineas = 3)
                        if (r.cantidad > 0) explicacionDeRevision(r.id)?.let { Texto(it, tam = 14.sp, color = piel.tintaSuave, maxLineas = 4) }
                    }
                    val (texto, color) = when (r.estado) {
                        "ok" -> "Bien" to piel.exito
                        "warn" -> "${r.cantidad}" to piel.aviso
                        else -> "${r.cantidad}" to piel.peligro
                    }
                    Etiquetita(texto, color)
                }
            }
        }
    }
    Texto("Solo lectura: lo que no cuadra se corrige desde el panel web.", tam = 14.sp, color = piel.tintaSuave)
    BotonDeArchivo(
        texto = "Exportar CSV",
        nombre = { nombreDeArchivoDeReporte("conciliacion", periodo, it) },
        csv = { csvDeConciliacion(c, periodo, orgNombre) },
        alSinSesion = alSinSesion,
    )
}

/**
 * Los motivos del API vienen en minúsculas, sin punto y a veces con una palabra en inglés («orden sin Payment asociado»): se dicen
 * en español claro, por lo que de verdad pasa. Un motivo que no se conoce se capitaliza y se le pone punto.
 */
internal fun textoDeDescuadre(motivo: String): String {
    val m = motivo.trim()
    val moneda = Regex("""moneda liquidada (\S+)\s*≠\s*moneda de la orden (\S+)""", RegexOption.IGNORE_CASE).find(m)
    return when {
        m.contains("sin payment", ignoreCase = true) -> "La orden no tiene un pago registrado."
        m.startsWith("importe liquidado", ignoreCase = true) -> "El importe cobrado no coincide con el total de la orden."
        moneda != null -> "El pago está en ${moneda.groupValues[1]} y la orden en ${moneda.groupValues[2]}."
        else -> m.replace(Regex("payment", RegexOption.IGNORE_CASE), "pago").replaceFirstChar { it.uppercase() }
            .let { if (it.endsWith(".")) it else "$it." }
    }
}

/**
 * Qué significa una revisión con pendientes. La descripción del API habla de estados y columnas («COMPLETED sin paymentId») y no se
 * enseña; una revisión nueva que aún no está aquí sale solo con su nombre. Igual que iPhone (`NegDescuadreTexto.revision`).
 */
internal fun explicacionDeRevision(id: String): String? = when (id) {
    "orders_without_payment" -> "Se marcaron como completadas, pero no tienen un pago confirmado."
    "payment_without_order" -> "Se cobró, pero el cobro no está ligado a ninguna orden."
    "orphan_tickets" -> "Están vendidos o apartados sin una orden vigente."
    "expired_active_holds" -> "El tiempo del apartado ya terminó y los lugares siguen ocupados."
    "sold_tickets_open_order" -> "El boleto dice vendido, pero su orden no está completada."
    "available_ticket_order_link" -> "Están a la venta, pero siguen ligados a una orden."
    "hold_on_sold_seat" -> "Hay un apartado activo en un lugar que ya se vendió."
    "refunded_order_no_refund" -> "La orden dice reembolsada, pero no hay una devolución terminada."
    "refund_completed_order_open" -> "El dinero ya se devolvió y la orden sigue como completada."
    "payment_refunded_order_open" -> "El pago dice reembolsado, pero la orden no."
    "closed_order_with_money" -> "La orden se canceló o falló y el cobro no se ha devuelto completo."
    "refund_amount_mismatch" -> "Lo devuelto no coincide con el total de la orden."
    else -> null
}

@Composable
private fun CuadreDeMonedaTarjeta(m: CuadreDeMoneda) {
    val piel = LocalPiel.current
    Carta {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Texto("Cobros en ${m.moneda}", peso = FontWeight.SemiBold, modifier = Modifier.weight(1f).padding(end = Esp.S), maxLineas = 2)
            Etiquetita(if (m.cuadra) "Cuadra" else "No cuadra", if (m.cuadra) piel.exito else piel.peligro)
        }
        FilaDato("Esperado por las órdenes", FormatoEquipo.pesos(m.esperado, 2))
        FilaDato("Liquidado por la pasarela", FormatoEquipo.pesos(m.liquidado, 2))
        FilaDato("Reembolsado", FormatoEquipo.pesos(m.reembolsado, 2))
        if (m.reembolsosPendientes > 0.0) FilaDato("Reembolsos por cerrar", FormatoEquipo.pesos(m.reembolsosPendientes, 2), colorValor = piel.aviso)
        Divisor(Modifier.padding(vertical = Esp.Mini))
        FilaDato("Diferencia", FormatoEquipo.pesos(m.diferencia, 2), fuerte = true, colorValor = if (m.diferencia != 0.0) piel.peligro else piel.tinta)
        FilaDato("Neto", FormatoEquipo.pesos(m.neto, 2), fuerte = true)
        if (m.sinPago > 0) Texto("${cuantos(m.sinPago, "orden", "órdenes")} sin pago registrado.", tam = 14.sp, color = piel.aviso)
        if (m.descuadradas > 0) Texto("${cuantos(m.descuadradas, "orden", "órdenes")} con importe distinto.", tam = 14.sp, color = piel.aviso)
        // «No cuadra» sin qué hacer era un callejón: una frase con el siguiente paso.
        if (!m.cuadra) Texto("Qué hacer: abre cada orden de abajo y confirma en el panel de pagos si el cobro llegó. Aquí solo se ve; se corrige en el panel web.", tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini))
    }
}

// ───────────────────────── Botón de archivo ─────────────────────────

/** «Exportar CSV» de una pantalla que ya tiene sus datos: arma el archivo en el teléfono y abre «Compartir». */
@Composable
internal fun BotonDeArchivo(
    texto: String,
    nombre: (Long) -> String,
    csv: () -> String,
    alSinSesion: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion)
    var nota by remember { mutableStateOf<String?>(null) }
    BotonBT(
        texto,
        {
            nota = null
            alcance.launch {
                accion.correr(null) {
                    nota = guardarYCompartirCsv(contexto, nombre(System.currentTimeMillis()), bytesDeCsv(csv()))
                }
            }
        },
        modifier,
        estilo = EstiloBoton.Secundario,
        icono = Ph.Export,
        cargando = accion.trabajando,
    )
    MensajesDeAccion(accion)
    nota?.let { Texto(it, tam = 14.sp, color = LocalPiel.current.aviso) }
}
