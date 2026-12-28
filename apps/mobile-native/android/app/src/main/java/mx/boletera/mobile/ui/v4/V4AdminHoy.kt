package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.AlertaOperativa
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.Decision
import mx.boletera.mobile.data.DestinoAtencion
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ListaDeDecisiones
import mx.boletera.mobile.data.PagoDeLiquidacion
import mx.boletera.mobile.data.PendientesDeDecidir
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.PorDevolver
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.data.TableroHoy
import mx.boletera.mobile.data.TipoDeDecision
import mx.boletera.mobile.data.armarDecisiones
import mx.boletera.mobile.data.deltaDeHoy
import mx.boletera.mobile.data.eventosEnAlerta
import mx.boletera.mobile.data.haceCuantoEspera
import mx.boletera.mobile.data.rangoDelPeriodo
import mx.boletera.mobile.data.tituloDeDecisiones
import mx.boletera.mobile.data.yaEsViejo
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.SalidasDeHoy
import mx.boletera.mobile.ui.admin.etiquetaDeEvento
import mx.boletera.mobile.ui.admin.eventosDeRitmo
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.admin.textoLugar
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * Hoy, en el orden en que se decide: lo que espera tu decisión (lo más urgente en grande, con su botón), las ventas de hoy contra
 * ayer y los próximos eventos con su ritmo. Quien opera un recinto ve primero la función que viene; quien lleva las cuentas, lo que
 * hay por pagar; quien promociona, los eventos que van atrasados. 7 y 30 días y el reparto por canal viven en Reportes.
 */

/** Dinero de las tarjetas del admin v4: centavos solo cuando los hay, como en el resto de la app. */
internal fun v4Pesos(valor: Double): String = FormatoEquipo.pesos(valor)

/** Cuántas filas de pendientes se ven antes de «Ver las N». */
private const val DECISIONES_A_LA_VISTA = 4

@Composable
internal fun HoyV4(
    tablero: Carga<TableroHoy>,
    alertas: List<AlertaOperativa>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    /** null = este rol no decide reembolsos, pagos ni ventas sin red: la sección no sale. */
    decisiones: Carga<PendientesDeDecidir>?,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    salidas: SalidasDeHoy,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
) {
    V4Tema(columna = false) {
        HoyContenido(tablero, alertas, ritmo, eventos, decisiones, scroll, nombre, organizacion, salidas, negocio, alSinSesion)
    }
}

@Composable
private fun HoyContenido(
    tablero: Carga<TableroHoy>,
    alertas: List<AlertaOperativa>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    decisiones: Carga<PendientesDeDecidir>?,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    salidas: SalidasDeHoy,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val llevaCuentas = salidas.onVerCuentas != null && salidas.onVerEventos == null
    val cuentas = rememberCarga("hoy-cuentas", 0L, alSinSesion, activa = llevaCuentas) {
        val (desde, hasta) = rangoDelPeriodo(PeriodoReporte.TREINTA, System.currentTimeMillis())
        negocio.liquidaciones(desde, hasta, null).pagos.filter { it.estado == "PENDING" || it.estado == "PROCESSING" }
    }
    val ahora = System.currentTimeMillis()
    val hoy0 = FormatoEquipo.inicioDelDiaMxMs(ahora)
    val recargar: () -> Unit = {
        scope.launch {
            coroutineScope {
                launch { tablero.cargar(conIndicador = true) }
                launch { ritmo.cargar(conIndicador = true) }
                if (decisiones != null) launch { decisiones.cargar(conIndicador = true) }
                if (llevaCuentas) launch { cuentas.cargar(conIndicador = true) }
            }
        }
    }

    PullTodo(refrescando = tablero.refrescando || ritmo.refrescando, alJalar = recargar, modifier = Modifier.fillMaxSize()) {
        Column(
            Modifier
                .fillMaxSize()
                .v4Desplazable(scroll)
                .padding(horizontal = 16.dp)
                .padding(top = 8.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
        ) {
            CabeceraDeHoy(
                v4TituloDeHoy(nombre),
                FormatoEquipo.fechaLargaMx(ahora).replaceFirstChar { it.uppercase() },
                salidas.onBuscar,
            )

            val falloTablero = tablero.estado as? EstadoCarga.Fallo
            if (falloTablero != null && ritmo.estado is EstadoCarga.Fallo) {
                // Si todo falló por lo mismo, un solo aviso y un solo «Reintentar».
                V4ErrorAdmin(falloTablero.error, onReintentar = recargar)
                return@Column
            }

            val listaRitmo = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()
            val vistos = remember(listaRitmo, eventos) {
                eventosDeRitmo(listaRitmo.filter { !it.terminado }, eventos).sortedBy { it.empieza ?: "9" }
            }
            // Quien opera un recinto (ve eventos, no ventas de personas) abre con la función que sigue.
            val funcionArriba = salidas.onVerEventos != null && salidas.onAbrirOrden == null

            // Los avisos de lugares agotados son de quien lleva los eventos: a Finanzas no le piden una decisión que no puede tomar.
            val avisos = if (salidas.onVerEventos != null) alertas else alertas.filter { it.dominio == "fraud" }
            val decidir: @Composable () -> Unit = {
                if (decisiones != null) {
                    val contracargos = (tablero.estado as? EstadoCarga.Listo)?.dato?.pendientes?.disputas ?: 0
                    DecisionesDeHoy(decisiones, contracargos, avisos, ahora, salidas) { scope.launch { decisiones.cargar(conIndicador = true) } }
                }
            }
            val devolver: @Composable () -> Unit = {
                (decisiones?.estado as? EstadoCarga.Listo)?.dato?.porDevolver?.let {
                    PorDevolverDeHoy(it, ahora, salidas.abrir(DestinoAtencion.Ordenes("PENDING_REFUND")))
                }
            }
            val ventas: @Composable () -> Unit = {
                when (val e = tablero.estado) {
                    EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(340.dp), V4Dim.RXl)
                    is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { scope.launch { tablero.cargar(conIndicador = true) } })
                    is EstadoCarga.Listo -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                        V4SobreColor("hoy") { VentasDeHoy(e.dato, salidas.alTocarVentas(FiltroOrdenes(estado = "COMPLETED", desdeMs = hoy0))) }
                    }
                }
            }
            val losEventos: @Composable () -> Unit = {
                when (val e = ritmo.estado) {
                    EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(280.dp), V4Dim.RXl)
                    is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { scope.launch { ritmo.cargar(conIndicador = true) } })
                    is EstadoCarga.Listo -> {
                        val atrasados = eventosEnAlerta(e.dato).map { it.id }
                        // Quien promociona (ni eventos ni cuentas): lo que va atrasado, primero.
                        if (salidas.onVerEventos == null && !llevaCuentas && atrasados.isNotEmpty()) {
                            NecesitanUnEmpujon(atrasados.mapNotNull { id -> vistos.firstOrNull { it.id == id } }, ahora, salidas.onVerReportes)
                        }
                        ProximosEventos(if (funcionArriba) vistos.drop(1) else vistos, ahora, conFoto = !funcionArriba && (salidas.onVerEventos != null || vistos.firstOrNull()?.imagen != null), salidas)
                    }
                }
            }

            if (funcionArriba) {
                if (ritmo.estado is EstadoCarga.Cargando) V4Esqueleto(Modifier.fillMaxWidth().height(280.dp), V4Dim.RXl)
                vistos.firstOrNull()?.let { FuncionConFoto(it, ahora, salidas.onAbrirEvento) }
            }
            if (llevaCuentas) PorPagar(cuentas, salidas.onVerCuentas ?: {}) { scope.launch { cuentas.cargar(conIndicador = true) } }

            // Tableta horizontal: las ventas a la izquierda; lo que espera decisión y los eventos, a la derecha.
            if (LocalConfiguration.current.let { it.screenWidthDp >= 900 && it.screenHeightDp >= 480 }) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) {
                    Column(Modifier.weight(1f).v4SeQueda(scroll), verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) { devolver(); ventas() }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) { decidir(); losEventos() }
                }
            } else {
                decidir()
                devolver()
                ventas()
                losEventos()
            }
        }
    }
}

/** «Hola, Mariana», la fecha y la lupa. */
@Composable
private fun CabeceraDeHoy(titulo: String, fecha: String, onBuscar: (() -> Unit)?) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp).heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(titulo, color = c.tx, style = V4Letra.Title, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
            Text(fecha, color = c.tx2, style = V4Letra.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (onBuscar != null) {
            Spacer(Modifier.width(12.dp))
            V4BotonIcono(V4Gl.LupaRegular, "Buscar una venta, boleto o persona", onBuscar, tam = 48.dp)
        }
    }
}

// ───────────────────────── Lo que espera tu decisión ─────────────────────────

/** Qué abre cada destino; null = no hay a dónde ir desde el teléfono y la fila no promete un toque. */
private fun SalidasDeHoy.abrir(d: DestinoAtencion): (() -> Unit)? = when (d) {
    is DestinoAtencion.Ordenes -> alTocarVentas(FiltroOrdenes(estado = d.estado))
    DestinoAtencion.Reembolsos -> onAbrirReembolsos
    DestinoAtencion.EventosAtrasados -> onVerAtrasados
    DestinoAtencion.Eventos -> onVerEventos
    is DestinoAtencion.Evento -> onAbrirEvento?.let { abrir -> ({ abrir(d.id) }) }
    is DestinoAtencion.Orden -> onAbrirOrden?.let { abrir -> ({ abrir(d.id, d.folio) }) }
    DestinoAtencion.Cajas -> onVerCajas
    DestinoAtencion.Ninguno -> null
}

@Composable
private fun DecisionesDeHoy(
    carga: Carga<PendientesDeDecidir>,
    contracargos: Int,
    alertas: List<AlertaOperativa>,
    ahora: Long,
    salidas: SalidasDeHoy,
    onReintentar: () -> Unit,
) {
    val c = LocalV4.current
    var todas by rememberSaveable { mutableStateOf(false) }
    when (val e = carga.estado) {
        EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(230.dp), V4Dim.RXl)
        is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar)
        is EstadoCarga.Listo -> {
            val lista: ListaDeDecisiones = remember(e.dato, contracargos, alertas) { armarDecisiones(e.dato, contracargos, alertas) }
            val caben = lista.filas.size <= DECISIONES_A_LA_VISTA
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                V4Seccion(
                    titulo = tituloDeDecisiones(lista.total),
                    modifier = Modifier.padding(horizontal = 4.dp),
                    accion = if (caben) null else if (todas) "Ver menos" else "Ver las ${lista.total}",
                    onAccion = if (caben) null else ({ todas = !todas }),
                )
                if (e.dato.incompleto || e.aviso != null) {
                    V4Tarjeta {
                        V4Fila(
                            titulo = "No pudimos revisar todos tus pendientes",
                            onClick = onReintentar,
                            fin = { Text("Reintentar", color = c.goldText, style = V4Letra.LabelStrong) },
                        )
                    }
                } else if (lista.filas.isEmpty()) {
                    V4Tarjeta { V4Fila(titulo = "Todo en orden", fin = { V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 24.dp) }) }
                }
                lista.filas.firstOrNull()?.let { Siguiente(it, ahora, salidas, alEntregar = onReintentar) }
                val resto = lista.filas.drop(1).let { if (todas) it else it.take(DECISIONES_A_LA_VISTA - 1) }
                if (resto.isNotEmpty()) {
                    V4Tarjeta(radio = V4Dim.RLg) { resto.forEachIndexed { i, d -> FilaDeDecision(d, ahora, conLinea = i > 0, salidas.abrir(d.destino)) } }
                }
            }
        }
    }
}

/** Lo más urgente: desde cuándo espera, cuánto dinero es y el botón que lo resuelve. */
@Composable
private fun Siguiente(d: Decision, ahora: Long, salidas: SalidasDeHoy, alEntregar: () -> Unit) {
    val c = LocalV4.current
    val hace = haceCuantoEspera(d.desde, ahora)
    V4Tarjeta(radio = V4Dim.RLg) {
        Row(Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f).padding(16.dp)) {
                Row {
                    V4IconoModulo(d.icono, tam = 48.dp)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("Lo siguiente" + if (hace.isEmpty()) "" else " · $hace", color = c.goldText, style = V4Letra.LabelStrong)
                        Text(d.titulo, color = c.tx, style = V4Letra.Section, maxLines = 4, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (d.detalle.isNotBlank() || d.monto != null) {
                    Spacer(Modifier.height(14.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(d.detalle, color = c.tx2, style = V4Letra.Label, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        d.monto?.let {
                            Spacer(Modifier.width(12.dp))
                            Text(v4Pesos(it), color = c.tx, style = V4Letra.FigM, maxLines = 1)
                        }
                    }
                }
                BotonesDeSiguiente(d, salidas, alEntregar)
            }
        }
    }
}

private fun textoDeAccion(t: TipoDeDecision): String = when (t) {
    TipoDeDecision.SIN_BOLETOS -> "Ver venta"
    TipoDeDecision.REEMBOLSO -> "Revisar reembolso"
    TipoDeDecision.SIN_RED -> "Revisar ventas"
    TipoDeDecision.PAGOS -> "Ver pagos"
    TipoDeDecision.CONTRACARGOS, TipoDeDecision.AVISO -> "Revisar"
}

/**
 * El botón que resuelve. Una venta cobrada sin boletos ofrece «Entregar boletos» solo si el servidor dice que todavía puede darlos
 * (`GET admin/orders/:id/entrega`); si no, o con un servidor que no tiene esa ruta, queda «Ver venta».
 */
@Composable
private fun BotonesDeSiguiente(d: Decision, salidas: SalidasDeHoy, alEntregar: () -> Unit) {
    val c = LocalV4.current
    val scope = rememberCoroutineScope()
    val ver = salidas.abrir(d.destino)
    val orden = (d.destino as? DestinoAtencion.Orden)?.id?.takeIf { d.tipo == TipoDeDecision.SIN_BOLETOS }
    val puedeEntregar by produceState(false, orden) { value = orden != null && salidas.puedeEntregar(orden) }
    var enviando by remember(orden) { mutableStateOf(false) }
    var porConfirmar by remember(orden) { mutableStateOf<String?>(null) }
    var error by remember(orden) { mutableStateOf<String?>(null) }
    if (ver == null && !puedeEntregar) return

    porConfirmar?.let { Text(it, color = c.warn, style = V4Letra.Label, modifier = Modifier.padding(top = 12.dp)) }
    error?.let { Text(it, color = c.bad, style = V4Letra.Label, modifier = Modifier.padding(top = 12.dp)) }
    Spacer(Modifier.height(16.dp))
    if (orden == null || !puedeEntregar) {
        V4Boton(textoDeAccion(d.tipo), { ver?.invoke() }, alto = V4Dim.Tap)
        return
    }
    val entregar: () -> Unit = {
        scope.launch {
            enviando = true
            error = null
            try {
                salidas.entregar(orden, porConfirmar != null)
                porConfirmar = null
                alEntregar()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.errorCode == "CONFIRMAR") porConfirmar = e.message else error = "No se entregaron. ${e.message}"
            } catch (_: Throwable) {
                error = "No se entregaron. Revisa tu conexión e inténtalo de nuevo."
            } finally {
                enviando = false
            }
        }
    }
    val texto = if (porConfirmar != null) "Sí, entregar" else "Entregar boletos"
    // Con letra grande los dos botones no caben lado a lado sin cortarse: van uno bajo otro.
    if (LocalDensity.current.fontScale > 1.15f || LocalConfiguration.current.screenWidthDp < 350) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            V4Boton(texto, entregar, cargando = enviando, alto = V4Dim.Tap)
            if (ver != null) V4Boton("Ver venta", ver, estilo = V4EstiloBoton.Suave, alto = V4Dim.Tap)
        }
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            V4Boton(texto, entregar, Modifier.weight(1.25f), cargando = enviando, alto = V4Dim.Tap)
            if (ver != null) V4Boton("Ver venta", ver, Modifier.weight(1f), estilo = V4EstiloBoton.Suave, alto = V4Dim.Tap)
        }
    }
}

@Composable
private fun FilaDeDecision(d: Decision, ahora: Long, conLinea: Boolean, onClick: (() -> Unit)?) {
    val c = LocalV4.current
    val hace = haceCuantoEspera(d.desde, ahora)
    if (conLinea) V4Linea(Modifier.padding(horizontal = 16.dp))
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClickLabel = textoDeAccion(d.tipo), onClick = onClick) else Modifier)
            .heightIn(min = 72.dp)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4IconoModulo(d.icono, tam = 44.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(d.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (d.detalle.isNotBlank()) Text(d.detalle, color = c.tx2, style = V4Letra.Meta, maxLines = if (LocalDensity.current.fontScale >= 1.3f) 5 else 2, overflow = TextOverflow.Ellipsis)
        }
        if (d.monto != null || hace.isNotEmpty()) {
            Spacer(Modifier.width(10.dp))
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                d.monto?.let { Text(v4Pesos(it), color = c.tx, style = V4Letra.FigS.copy(fontSize = 16.sp, lineHeight = 20.sp), maxLines = 1) }
                if (hace.isNotEmpty()) Text(hace, color = if (yaEsViejo(d.desde, ahora)) c.warn else c.tx3, style = V4Letra.Meta, maxLines = 1)
            }
        }
    }
}

/** «Por devolver»: lo cobrado sin boleto, una cifra por moneda, y desde cuándo espera el más viejo. */
@Composable
private fun PorDevolverDeHoy(p: PorDevolver, ahora: Long, onClick: (() -> Unit)?) {
    val c = LocalV4.current
    V4Tarjeta(radio = V4Dim.RLg) {
        Row(
            Modifier
                .fillMaxWidth()
                .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClickLabel = "Ver las ventas por devolver", onClick = onClick) else Modifier)
                .semantics(mergeDescendants = true) {}
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4IconoModulo("reembolsos", tam = 48.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Por devolver", color = c.tx, style = V4Letra.Strong)
                p.cifras.forEach { Text(it, color = c.bad, style = V4Letra.FigM, maxLines = 1) }
                Text(p.detalle(ahora), color = if (yaEsViejo(p.desde, ahora)) c.warn else c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

// ───────────────────────── Ventas de hoy ─────────────────────────

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VentasDeHoy(t: TableroHoy, onClick: (() -> Unit)?) {
    val c = LocalV4.current
    val delta = remember(t) { deltaDeHoy(t) }
    V4Tarjeta(radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = "Ver las ventas de hoy", relleno = PaddingValues(20.dp)) {
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Ventas de hoy", color = c.tx2, style = V4Letra.Label, modifier = Modifier.padding(vertical = 4.dp))
            if (!t.sinVentas && delta != null) PildoraDeCambio(delta.sentido, delta.texto)
        }
        Spacer(Modifier.height(4.dp))
        TextoQueSeEncoge(v4Pesos(t.ventasHoy), V4Letra.FigXl.copy(fontSize = 44.sp), c.tx)
        if (t.sinVentas) {
            Spacer(Modifier.height(8.dp))
            // Una frase en lugar de tres ceros y una curva vacía.
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    t.ayerALaHora?.takeIf { it > 0.0 }?.let { "Ayer a esta hora iban ${v4Pesos(it)}" } ?: "Aún no hay ventas hoy",
                    color = c.tx2, style = V4Letra.Body, modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(12.dp))
                V4IconoModulo("reportes", tam = 56.dp)
            }
        } else {
            Spacer(Modifier.height(16.dp))
            V4CurvaDeHoy(t, Modifier.fillMaxWidth().height(132.dp))
            Spacer(Modifier.height(6.dp))
            V4EjeDeHoras()
            if (t.ayerPorHora != null) {
                Spacer(Modifier.height(10.dp))
                V4LeyendaHoyAyer(conAyer = true)
            }
            Spacer(Modifier.height(16.dp))
            CifrasDeTarjeta(
                listOf(
                    "boletos" to FormatoEquipo.entero(t.boletosHoy),
                    "ventas" to FormatoEquipo.entero(t.ordenesHoy),
                    "por venta" to if (t.ordenesHoy > 0) v4Pesos(t.ticketPromedio) else "–",
                ),
                iconos = listOf("boletos", "ordenes", "tarjeta"),
            )
        }
    }
}

@Composable
internal fun PildoraDeCambio(sentido: SentidoDelta, texto: String) {
    val c = LocalV4.current
    val (fondo, letra) = when (sentido) {
        SentidoDelta.SUBE -> c.okBg to c.ok
        SentidoDelta.BAJA -> c.badBg to c.bad
        SentidoDelta.IGUAL -> c.bg2 to c.tx2
    }
    val glifo = when (sentido) {
        SentidoDelta.SUBE -> V4Gl.ArrowUpRight
        SentidoDelta.BAJA -> V4AdminGl.TendenciaBaja
        SentidoDelta.IGUAL -> V4Gl.Minus
    }
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(glifo, letra, tam = 14.dp)
        Spacer(Modifier.width(5.dp))
        Text(texto, color = letra, style = V4Letra.LabelStrong.copy(fontSize = 13.sp, fontFeatureSettings = "tnum"), maxLines = 2)
    }
}

/**
 * Tres cifras con su etiqueta, separadas por líneas finas. Con letra grande o una pantalla angosta pasan a una debajo de otra
 * (etiqueta a la izquierda, cifra a la derecha) para que ninguna se corte.
 */
@Composable
private fun CifrasDeTarjeta(cifras: List<Pair<String, String>>, iconos: List<String> = emptyList()) {
    val c = LocalV4.current
    val enColumnas = v4ColumnasDeCifras(LocalConfiguration.current.screenWidthDp, LocalDensity.current.fontScale > 1.15f) > 1
    if (enColumnas) {
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            cifras.forEachIndexed { i, (etiqueta, valor) ->
                if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(c.line))
                Column(Modifier.weight(1f).padding(start = if (i == 0) 0.dp else 14.dp, end = 6.dp)) {
                    iconos.getOrNull(i)?.let { V4IconoModulo(it, Modifier.padding(bottom = 4.dp), tam = 28.dp) }
                    Text(etiqueta, color = c.tx3, style = V4Letra.Meta, maxLines = 2)
                    Spacer(Modifier.height(2.dp))
                    TextoQueSeEncoge(valor, V4Letra.FigM.copy(fontSize = 20.sp, lineHeight = 24.sp), c.tx)
                }
            }
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            cifras.forEach { (etiqueta, valor) ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(etiqueta, color = c.tx2, style = V4Letra.Label, modifier = Modifier.weight(1f))
                    Spacer(Modifier.width(8.dp))
                    Text(valor, color = c.tx, style = V4Letra.FigS, maxLines = 1)
                }
            }
        }
    }
}

// ───────────────────────── Cuentas por pagar ─────────────────────────

/** Lo que se debe a promotores en las cuentas de los últimos 30 días; la barra reparte el total entre las cuentas. */
@Composable
private fun PorPagar(carga: Carga<List<PagoDeLiquidacion>>, onVer: () -> Unit, onReintentar: () -> Unit) {
    when (val e = carga.estado) {
        EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(170.dp), V4Dim.RXl)
        is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar)
        is EstadoCarga.Listo -> {
            val pagos = e.dato.sortedByDescending { it.neto }
            val tonos = listOf(V4Oro.C300, V4Oro.C400, V4Oro.C500, V4Oro.C600)
            // El color de Pagos, a donde lleva.
            V4SobreColor("transferencias") {
                val c = LocalV4.current
                V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, onClick = onVer, etiquetaDeToque = "Ver las cuentas", relleno = PaddingValues(20.dp)) {
                    Text("Por pagar a promotores, últimos 30 días", color = c.tx2, style = V4Letra.Label)
                    Spacer(Modifier.height(4.dp))
                    TextoQueSeEncoge(v4Pesos(pagos.sumOf { it.neto }), V4Letra.FigXl.copy(fontSize = 44.sp), c.tx)
                    if (pagos.any { it.neto > 0.0 }) {
                        Spacer(Modifier.height(14.dp))
                        Row(Modifier.fillMaxWidth().height(14.dp).clip(RoundedCornerShape(7.dp)).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                            pagos.filter { it.neto > 0.0 }.take(8).forEachIndexed { i, p ->
                                Box(Modifier.weight(p.neto.toFloat()).fillMaxHeight().background(tonos[i.coerceAtMost(tonos.lastIndex)]))
                            }
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Text(
                        when (pagos.size) {
                            0 -> "Ninguna cuenta pendiente"
                            1 -> "1 cuenta pendiente"
                            else -> "${pagos.size} cuentas pendientes"
                        },
                        color = c.tx2, style = V4Letra.Label,
                    )
                }
            }
        }
    }
}

// ───────────────────────── Eventos ─────────────────────────

/** «Hoy, 21:00», «Mañana, 20:30» o «sáb 27 feb · 21:00», en la hora del recinto. */
internal fun v4CuandoDeEvento(empieza: String?, zona: String?, ahora: Long): String {
    val id = AdminFechaZona.idDelEvento(zona, null)
    val fecha = AdminFechaZona.fechaConNota(empieza, zona)
    val palabra = when (FormatoEquipo.diasDeCalendarioHasta(empieza, ahora, id)) {
        0 -> "Hoy"
        1 -> "Mañana"
        else -> return fecha
    }
    return "$palabra, " + fecha.substringAfter(" · ")
}

@Composable
private fun ProximosEventos(vistos: List<EventoVista>, ahora: Long, conFoto: Boolean, salidas: SalidasDeHoy) {
    if (vistos.isEmpty() && !conFoto) return
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        V4Seccion(
            titulo = "Próximos eventos",
            modifier = Modifier.padding(horizontal = 4.dp),
            accion = if (salidas.onVerEventos != null && vistos.isNotEmpty()) "Ver todos" else null,
            onAccion = salidas.onVerEventos,
        )
        if (vistos.isEmpty()) {
            V4Tarjeta { V4Estado(glifo = V4AdminGl.EventosLinea, titulo = "Sin eventos próximos", detalle = "Cuando publiques uno, aquí verás cómo va su venta.") }
            return@Column
        }
        if (conFoto) FuncionConFoto(vistos.first(), ahora, salidas.onAbrirEvento)
        val filas = if (conFoto) vistos.drop(1).take(3) else vistos.take(4)
        if (filas.isNotEmpty()) V4Tarjeta(radio = V4Dim.RLg) { filas.forEachIndexed { i, e -> FilaDeEvento(e, ahora, conLinea = i > 0, salidas.onAbrirEvento) } }
    }
}

@Composable
private fun NecesitanUnEmpujon(eventos: List<EventoVista>, ahora: Long, onVerReportes: (() -> Unit)?) {
    if (eventos.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        V4Seccion(
            titulo = "Necesitan un empujón",
            modifier = Modifier.padding(horizontal = 4.dp),
            accion = if (onVerReportes != null) "Ver reportes" else null,
            onAccion = onVerReportes,
        )
        V4Tarjeta(radio = V4Dim.RLg) { eventos.take(3).forEachIndexed { i, e -> FilaDeEvento(e, ahora, conLinea = i > 0, null) } }
    }
}

/** La función que sigue, con su foto grande: el texto va abajo, sobre el velo, y la cara del artista queda libre. */
@Composable
private fun FuncionConFoto(e: EventoVista, ahora: Long, onAbrir: ((String) -> Unit)?) {
    val n = V4Paleta.Noche
    val forma = RoundedCornerShape(V4Dim.RXl)
    val lugar = textoLugar(e.lugar)
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 300.dp)
            .v4Sombra(1, forma)
            .clip(forma)
            .background(V4Negro)
            .then(if (onAbrir != null) Modifier.clickable(role = Role.Button, onClickLabel = "Abrir ${e.titulo}") { onAbrir(e.id) } else Modifier),
        propagateMinConstraints = true,
    ) {
        V4ImagenEvento(e.imagen, e.titulo, Modifier.matchParentSize(), anchoPx = 1080, tituloDeRespaldo = false)
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 0.68f to Color.Black.copy(alpha = 0.72f), 1f to Color.Black.copy(alpha = 0.92f))))
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.SpaceBetween) {
            Text(
                v4CuandoDeEvento(e.empieza, e.zona, ahora),
                color = Color.White,
                style = V4Letra.LabelStrong,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.66f)).padding(horizontal = 12.dp, vertical = 7.dp),
            )
            Column(Modifier.fillMaxWidth().padding(top = 96.dp)) {
                Text(e.titulo, color = Color.White, style = V4Letra.Title, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (lugar.isNotBlank()) Text(lugar, color = n.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (e.capacidad > 0) {
                    Spacer(Modifier.height(10.dp))
                    Row {
                        Text(FormatoEquipo.entero(e.vendidos), color = Color.White, style = V4Letra.FigM, maxLines = 1, modifier = Modifier.alignByBaseline())
                        Text(" de ${FormatoEquipo.entero(e.capacidad)} vendidos", color = n.tx2, style = V4Letra.Label, maxLines = 2, modifier = Modifier.alignByBaseline())
                    }
                    Spacer(Modifier.height(8.dp))
                    BarraDeAvance(e.avance, null, V4Oro.C300, Color.White.copy(alpha = 0.22f), Color.White)
                }
            }
        }
    }
}

@Composable
private fun FilaDeEvento(e: EventoVista, ahora: Long, conLinea: Boolean, onAbrir: ((String) -> Unit)?) {
    val c = LocalV4.current
    val etiqueta = etiquetaDeEvento(e, ahora)
    val tono = etiqueta?.let { v4TonoDeEtiqueta(it) } ?: V4Tono.Neutro
    val color = when (tono) {
        V4Tono.Ok -> c.ok
        V4Tono.Atencion -> c.warn
        V4Tono.Error -> c.bad
        V4Tono.Info -> c.info
        V4Tono.Neutro -> v4Acento("eventos", c.oscuro)
    }
    if (conLinea) V4Linea(Modifier.padding(horizontal = 16.dp))
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onAbrir != null) Modifier.clickable(role = Role.Button, onClickLabel = "Abrir ${e.titulo}") { onAbrir(e.id) } else Modifier)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(66.dp, 78.dp).clip(RoundedCornerShape(16.dp)).background(V4Negro)) {
            val dia = AdminFechaZona.fechaConNota(e.empieza, e.zona).substringBefore(" · ").split(' ')
            if (e.imagen == null && dia.size >= 3) {
                // Finanzas no recibe las fotos de los eventos: el día se lee en lugar de un cuadro vacío.
                V4LetraTopada {
                    Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(dia[1], color = Color.White, style = V4Letra.FigM, maxLines = 1)
                        Text(dia[2], color = V4Oro.C300, style = V4Letra.MetaStrong, maxLines = 1)
                    }
                }
            } else {
                V4ImagenEvento(e.imagen, e.titulo, Modifier.fillMaxSize(), anchoPx = 300, tituloDeRespaldo = false)
            }
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Text(e.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (e.capacidad > 0) {
                    Spacer(Modifier.width(10.dp))
                    Text("${e.porcentaje} %", color = c.tx, style = V4Letra.FigS, textAlign = TextAlign.End, maxLines = 1)
                }
            }
            Text(v4CuandoDeEvento(e.empieza, e.zona, ahora), color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (etiqueta != null) V4Insignia(etiqueta.texto, tono, Modifier.padding(top = 2.dp))
            if (e.capacidad > 0) {
                Spacer(Modifier.height(4.dp))
                Box(Modifier.semantics { contentDescription = v4DescripcionDeAnillo(e.porcentaje, "vendido", e.esperadoPct) }) {
                    BarraDeAvance(e.avance, e.esperado, color, c.bg2, c.tx)
                }
            }
        }
    }
}

/** Lo vendido y, con una raya, dónde debería ir por la fecha. */
@Composable
private fun BarraDeAvance(avance: Float, esperado: Float?, color: Color, pista: Color, marca: Color) {
    Canvas(Modifier.fillMaxWidth().height(16.dp)) {
        val alto = 8.dp.toPx()
        val arriba = (size.height - alto) / 2f
        val radio = CornerRadius(alto / 2f)
        drawRoundRect(pista, Offset(0f, arriba), Size(size.width, alto), radio)
        if (avance > 0f) drawRoundRect(color, Offset(0f, arriba), Size(size.width * avance.coerceIn(0.03f, 1f), alto), radio)
        if (esperado != null) {
            val ancho = 3.dp.toPx()
            drawRoundRect(marca, Offset((size.width - ancho) * esperado.coerceIn(0f, 1f), 0f), Size(ancho, size.height), CornerRadius(ancho / 2f))
        }
    }
}
