package mx.boletera.mobile.ui.v4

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
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.AlertaOperativa
import mx.boletera.mobile.data.CanalDeVenta
import mx.boletera.mobile.data.DeltaHoy
import mx.boletera.mobile.data.DestinoAtencion
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Gravedad
import mx.boletera.mobile.data.ItemPorAtender
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.ReporteDeVentas
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.data.TableroHoy
import mx.boletera.mobile.data.deltaDeHoy
import mx.boletera.mobile.data.diasDelPeriodo
import mx.boletera.mobile.data.eventosEnAlerta
import mx.boletera.mobile.data.itemsPorAtender
import mx.boletera.mobile.data.porcionesDeCanales
import mx.boletera.mobile.data.rangoDelPeriodo
import mx.boletera.mobile.data.rellenarDias
import mx.boletera.mobile.data.textoDeCambio
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.SalidasDeHoy
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.eventosDeRitmo
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.admin.textoDeAlerta
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * Hoy, diseño v4 (maqueta 07-admin): logo y lupa; «Hola, Mariana»; Hoy · 7 días · 30 días; la tarjeta de lo vendido con su curva contra
 * ayer; «Por atender» con una fila por pendiente; por canal y los eventos en riesgo o próximos. La lógica es la de siempre
 * (`deltaDeHoy`, `itemsPorAtender`, los destinos de cada fila): aquí solo cambia cómo se presenta.
 */

/** Dinero de las tarjetas del admin v4: siempre con centavos, un solo formato en todas las pantallas. */
internal fun v4Pesos(valor: Double): String = FormatoEquipo.pesos(valor, 2)

@Composable
internal fun HoyV4(
    tablero: Carga<TableroHoy>,
    alertas: List<AlertaOperativa>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    salidas: SalidasDeHoy,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
) {
    V4Tema(columna = false) {
        HoyContenido(tablero, alertas, ritmo, eventos, scroll, nombre, organizacion, salidas, negocio, alSinSesion)
    }
}

@Composable
private fun HoyContenido(
    tablero: Carga<TableroHoy>,
    alertas: List<AlertaOperativa>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    salidas: SalidasDeHoy,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var periodo by rememberSaveable { mutableStateOf(PeriodoReporte.HOY) }
    // 7 y 30 días salen del reporte de ventas; Hoy, del tablero en vivo. «Por atender» es de hoy en los tres.
    val reporte = rememberCarga("hoy-periodo|$periodo", 60_000L, alSinSesion, activa = periodo != PeriodoReporte.HOY) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.reporteDeVentas(desde, hasta, null)
    }
    val fecha = FormatoEquipo.fechaLargaMx(System.currentTimeMillis())
    val hoy0 = FormatoEquipo.inicioDelDiaMxMs(System.currentTimeMillis())

    PullTodo(
        refrescando = tablero.refrescando || ritmo.refrescando || reporte.refrescando,
        alJalar = {
            scope.launch {
                coroutineScope {
                    launch { tablero.cargar(conIndicador = true) }
                    launch { ritmo.cargar(conIndicador = true) }
                    if (periodo != PeriodoReporte.HOY) launch { reporte.cargar(conIndicador = true) }
                }
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(scroll)
                .padding(horizontal = V4Dim.Pad)
                .padding(top = 8.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                CabeceraDeHoy(v4TituloDeHoy(nombre), v4SubtituloDeHoy(organizacion, fecha), salidas.onBuscar)
                V4Segmentado(
                    opciones = PeriodoReporte.entries.map { it.etiqueta },
                    indice = periodo.ordinal,
                    onElegir = { periodo = PeriodoReporte.entries[it] },
                    modifier = Modifier.fillMaxWidth(),
                    alto = V4Dim.Tap,
                )
            }

            val falloTablero = tablero.estado as? EstadoCarga.Fallo
            val falloRitmo = ritmo.estado as? EstadoCarga.Fallo
            if (periodo == PeriodoReporte.HOY && falloTablero != null && falloRitmo != null) {
                // Si todo falló por lo mismo, un solo aviso y un solo «Reintentar».
                V4ErrorAdmin(falloTablero.error, onReintentar = {
                    scope.launch {
                        coroutineScope {
                            launch { tablero.cargar(conIndicador = true) }
                            launch { ritmo.cargar(conIndicador = true) }
                        }
                    }
                })
            } else {
                val listaRitmo = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                val atrasados = eventosEnAlerta(listaRitmo)

                // Tableta horizontal: la tarjeta de lo vendido a la izquierda; «Por atender» y «Por canal» a la derecha.
                val dosColumnas = LocalConfiguration.current.let { it.screenWidthDp >= 900 && it.screenHeightDp >= 480 }
                val tarjeta: @Composable () -> Unit = {
                    if (periodo == PeriodoReporte.HOY) {
                        when (val e = tablero.estado) {
                            EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(380.dp), V4Dim.RXl)
                            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { scope.launch { tablero.cargar(conIndicador = true) } })
                            is EstadoCarga.Listo -> {
                                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                    e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                    HeroDeHoy(e.dato, e.actualizadoMs, e.aviso != null) {
                                        salidas.onAbrirOrdenes(FiltroOrdenes(estado = "COMPLETED", desdeMs = hoy0))
                                    }
                                }
                            }
                        }
                    } else {
                        when (val e = reporte.estado) {
                            EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(380.dp), V4Dim.RXl)
                            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { scope.launch { reporte.cargar(conIndicador = true) } })
                            is EstadoCarga.Listo -> {
                                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                    e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                    HeroDePeriodo(e.dato, periodo) {
                                        salidas.onAbrirOrdenes(
                                            FiltroOrdenes(estado = "COMPLETED", desdeMs = FormatoEquipo.inicioDelDiaMxMs(System.currentTimeMillis(), periodo.dias - 1)),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                val lateral: @Composable () -> Unit = {
                    val t = (tablero.estado as? EstadoCarga.Listo)?.dato
                    if (t != null) {
                        PorAtenderHoy(itemsPorAtender(t.pendientes, alertas, atrasados), atrasados, eventos, salidas)
                        if (periodo == PeriodoReporte.HOY) PorCanalHoy(t.canales, salidas.onAbrirOrdenes)
                    } else if (tablero.estado is EstadoCarga.Cargando) {
                        V4Esqueleto(Modifier.fillMaxWidth().height(200.dp), V4Dim.RLg)
                    }
                }
                if (dosColumnas) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) {
                        Column(Modifier.weight(1f)) { tarjeta() }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) { lateral() }
                    }
                } else {
                    tarjeta()
                    lateral()
                }

                when (val e = ritmo.estado) {
                    EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(160.dp), V4Dim.RLg)
                    is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { scope.launch { ritmo.cargar(conIndicador = true) } })
                    is EstadoCarga.Listo -> {
                        val ahora = System.currentTimeMillis()
                        val vistos = eventosDeRitmo(e.dato.filter { !it.terminado }, eventos)
                        val enRiesgo = eventosEnAlerta(e.dato)
                        EventosDeHoy(
                            vistos = vistos,
                            enRiesgo = vistos.filter { v -> enRiesgo.any { it.id == v.id } },
                            ahora = ahora,
                            onAbrir = salidas.onAbrirEvento,
                            onVerTodos = if (enRiesgo.isNotEmpty()) salidas.onVerAtrasados else salidas.onVerEventos,
                            totalEnRiesgo = enRiesgo.size,
                        )
                    }
                }
            }
        }
    }
}

/** Logo y lupa arriba; debajo el saludo y «organización · fecha». La campana de la maqueta no existe en Android (no hay avisos en el admin). */
@Composable
private fun CabeceraDeHoy(titulo: String, subtitulo: String, onBuscar: (() -> Unit)?) {
    val c = LocalV4.current
    if (LocalConfiguration.current.screenHeightDp < 480) {
        // Teléfono acostado: el logo, el saludo y la lupa en un solo renglón; apilados se comían media pantalla.
        Row(Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
            PlacaMarca(ancho = 44.dp)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(titulo, color = c.tx, style = V4Letra.Title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (subtitulo.isNotBlank()) Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (onBuscar != null) V4BotonIcono(V4Gl.LupaRegular, "Buscar una orden, boleto o persona", onBuscar, tam = 48.dp)
        }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
            PlacaMarca(ancho = 48.dp)
            Spacer(Modifier.weight(1f))
            if (onBuscar != null) V4BotonIcono(V4Gl.LupaRegular, "Buscar una orden, boleto o persona", onBuscar, tam = 48.dp)
        }
        Column {
            Text(titulo, color = c.tx, style = V4Letra.Title, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (subtitulo.isNotBlank()) Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

// ───────────────────────── La tarjeta de lo vendido ─────────────────────────

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HeroDeHoy(t: TableroHoy, actualizadoMs: Long, sinSenal: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val delta = remember(t) { deltaDeHoy(t) }
    V4Tarjeta(radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = "Ver las órdenes de hoy", relleno = PaddingValues(20.dp)) {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            IndicadorEnVivo(actualizadoMs, sinSenal)
            if (!t.sinVentas && delta != null) PildoraDeDelta(delta)
        }
        Spacer(Modifier.height(16.dp))
        Text("Vendido hoy", color = c.tx2, style = V4Letra.Label, modifier = Modifier.padding(bottom = 4.dp))
        TextoQueSeEncoge(v4Pesos(t.ventasHoy), V4Letra.FigXl, c.tx)
        if (t.sinVentas) {
            Spacer(Modifier.height(12.dp))
            // Una frase en lugar de «0 boletos · 0 órdenes» y una curva vacía.
            Text("Todavía no hay ventas hoy. En cuanto entre la primera orden la verás aquí.", color = c.tx2, style = V4Letra.Body)
            t.ayerALaHora?.takeIf { it > 0.0 }?.let {
                Text("Ayer a esta hora llevaba ${v4Pesos(it)}.", color = c.tx3, style = V4Letra.Meta, modifier = Modifier.padding(top = 6.dp))
            }
        } else {
            Spacer(Modifier.height(18.dp))
            V4CurvaDeHoy(t, Modifier.fillMaxWidth().height(124.dp))
            Spacer(Modifier.height(6.dp))
            V4EjeDeHoras()
            Spacer(Modifier.height(12.dp))
            V4LeyendaHoyAyer(conAyer = t.ayerPorHora != null)
            Spacer(Modifier.height(16.dp))
            V4Linea()
            Spacer(Modifier.height(16.dp))
            CifrasDeTarjeta(
                listOf(
                    "Boletos" to FormatoEquipo.entero(t.boletosHoy),
                    "Órdenes" to FormatoEquipo.entero(t.ordenesHoy),
                    "Promedio" to if (t.ordenesHoy > 0) v4Pesos(t.ticketPromedio) else "–",
                ),
            )
            t.neto?.let { neto ->
                Spacer(Modifier.height(14.dp))
                FilaDeNeto("Neto de hoy", v4Pesos(neto), "Sin comisión ni reembolsos")
            }
        }
    }
}

@Composable
private fun IndicadorEnVivo(actualizadoMs: Long, sinSenal: Boolean) {
    val c = LocalV4.current
    val color = if (sinSenal) c.warn else c.ok
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(8.dp))
        Text(
            if (sinSenal) "Sin señal · ${FormatoEquipo.horaLocal24(actualizadoMs)}" else "En vivo · ${FormatoEquipo.horaLocal24(actualizadoMs)}",
            color = color,
            style = V4Letra.LabelStrong.copy(fontFeatureSettings = "tnum"),
            maxLines = 2,
        )
    }
}

/** El cambio contra ayer a esta hora: verde con la flecha arriba, rojo abajo, neutro si es igual. */
@Composable
private fun PildoraDeDelta(d: DeltaHoy) {
    PildoraDeCambio(d.sentido, d.texto)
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
private fun CifrasDeTarjeta(cifras: List<Pair<String, String>>) {
    val c = LocalV4.current
    val enColumnas = v4ColumnasDeCifras(LocalConfiguration.current.screenWidthDp, LocalDensity.current.fontScale > 1.15f) > 1
    if (enColumnas) {
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            cifras.forEachIndexed { i, (etiqueta, valor) ->
                if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(c.line))
                Column(Modifier.weight(1f).padding(start = if (i == 0) 0.dp else 14.dp, end = 6.dp)) {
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

@Composable
private fun FilaDeNeto(titulo: String, valor: String, nota: String?) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(titulo, color = c.tx2, style = V4Letra.LabelStrong)
            if (nota != null) Text(nota, color = c.tx3, style = V4Letra.Meta, maxLines = 2)
        }
        Spacer(Modifier.width(8.dp))
        Text(valor, color = c.tx, style = V4Letra.FigS, maxLines = 1)
    }
}

/** Lo vendido en 7 o 30 días: la cifra, el cambio contra el periodo anterior, las barras por día y las cifras del periodo. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HeroDePeriodo(r: ReporteDeVentas, periodo: PeriodoReporte, onClick: () -> Unit) {
    val c = LocalV4.current
    val bruto = r.kpi("grossRevenue")
    val ahora = System.currentTimeMillis()
    val dias = remember(r, periodo) { rellenarDias(r.porDia, diasDelPeriodo(periodo, ahora)) }
    val cambio = bruto?.let { textoDeCambio(it.variacionPct, it.anterior, it.unidad) }
    V4Tarjeta(radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = "Ver las órdenes de ${periodo.frase}", relleno = PaddingValues(20.dp)) {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Ventas brutas · ${periodo.etiqueta}", color = c.tx2, style = V4Letra.LabelStrong, maxLines = 2)
            if (cambio != null) {
                val (sentido, texto) = v4SeparaCambio(cambio)
                PildoraDeCambio(sentido, if (sentido == SentidoDelta.IGUAL) texto else "$texto vs. periodo anterior")
            }
        }
        Spacer(Modifier.height(12.dp))
        TextoQueSeEncoge(v4Pesos(bruto?.valor ?: 0.0), V4Letra.FigXl, c.tx)
        Spacer(Modifier.height(18.dp))
        if (!r.hayVentas) {
            Text("Todavía no hay ventas en este periodo.", color = c.tx2, style = V4Letra.Body)
        } else {
            if (dias.size > 1) {
                V4BarrasDeDias(dias)
                Spacer(Modifier.height(16.dp))
            }
            V4Linea()
            Spacer(Modifier.height(16.dp))
            CifrasDeTarjeta(
                listOf(
                    "Boletos" to FormatoEquipo.entero((r.kpi("ticketsSold")?.valor ?: 0.0).toInt()),
                    "Órdenes" to FormatoEquipo.entero((r.kpi("ordersCompleted")?.valor ?: 0.0).toInt()),
                    "Promedio por orden" to v4Pesos(r.kpi("averageTicketPrice")?.valor ?: 0.0),
                ),
            )
            r.kpi("netRevenue")?.let {
                Spacer(Modifier.height(14.dp))
                FilaDeNeto("Ventas netas", v4Pesos(it.valor), null)
            }
        }
    }
}

// ───────────────────────── Por atender ─────────────────────────

/**
 * Lo que alguien del equipo tiene que mover. Cada fila abre la lista ya filtrada; una que no se resuelve desde el teléfono
 * (una disputa) lo dice y no promete un toque. Sin pendientes: «Todo al corriente», y no una alerta de relleno.
 */
@Composable
private fun PorAtenderHoy(
    items: List<ItemPorAtender>,
    atrasados: List<RitmoEvento>,
    eventos: List<EventoLista>,
    salidas: SalidasDeHoy,
) {
    val c = LocalV4.current
    val total = items.sumOf { it.cantidad }
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4SeccionConCuenta("Por atender", if (items.isEmpty()) null else cuantos(total, "pendiente", "pendientes"))
        V4Tarjeta {
            if (items.isEmpty()) {
                V4Fila(
                    titulo = "Todo al corriente",
                    subtitulo = "No hay reembolsos, pagos ni eventos que atender.",
                    fin = { V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 24.dp) },
                )
            } else {
                items.forEachIndexed { i, item ->
                    val peor = atrasados.firstOrNull()
                    val detalle = if (item.clave == "atrasados" && peor != null) {
                        val real = eventos.firstOrNull { it.id == peor.id }?.porcentaje ?: FormatoEquipo.porcentaje(peor.ritmoReal * 100.0)
                        peor.titulo + ": " + textoDeAlerta(real, FormatoEquipo.porcentaje(peor.ritmoEsperado * 100.0), 0)
                    } else item.detalle ?: if (item.clave == "reembolsos") "Esperan tu decisión" else null
                    val sale: (() -> Unit)? = when (val d = item.destino) {
                        is DestinoAtencion.Ordenes -> ({ salidas.onAbrirOrdenes(FiltroOrdenes(estado = d.estado)) })
                        DestinoAtencion.Reembolsos -> salidas.onAbrirReembolsos
                        DestinoAtencion.EventosAtrasados -> salidas.onVerAtrasados
                        DestinoAtencion.Eventos -> salidas.onVerEventos
                        is DestinoAtencion.Evento -> ({ salidas.onAbrirEvento(d.id) })
                        is DestinoAtencion.Orden -> salidas.onAbrirOrden?.let { abrir -> ({ abrir(d.id, d.folio) }) }
                        DestinoAtencion.Ninguno -> null
                    }
                    val (titulo, cuenta) = v4TituloSinCuenta(item.titulo, item.cantidad)
                    val (glifo, tono) = v4TileDeAtencion(item.clave, item.gravedad == Gravedad.CRITICA)
                    V4FilaConTile(
                        titulo = titulo,
                        subtitulo = detalle,
                        claveDeModulo = v4ModuloDeAtencion(item.clave),
                        glifo = glifo,
                        color = tono,
                        onClick = sale,
                        conLinea = i > 0,
                        fin = {
                            if (cuenta != null) InsigniaDeCuenta(cuenta, item.gravedad == Gravedad.CRITICA)
                            if (sale != null) {
                                Spacer(Modifier.width(8.dp))
                                V4Icono(V4Gl.CaretRight, c.tx3, tam = 14.dp)
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun InsigniaDeCuenta(cuenta: Int, critica: Boolean) {
    val c = LocalV4.current
    Box(
        Modifier
            .defaultMinSize(minWidth = 28.dp, minHeight = 28.dp)
            .clip(RoundedCornerShape(50))
            .background(if (critica) c.bad else c.warn)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(FormatoEquipo.entero(cuenta), color = Color.White, style = V4Letra.FigS.copy(fontSize = 14.sp, lineHeight = 18.sp), maxLines = 1)
    }
}

// ───────────────────────── Por canal ─────────────────────────

/**
 * Cómo se reparte lo vendido hoy: una barra apilada y, debajo, una fila por canal con su importe y su porcentaje. El color nunca va
 * solo: el orden (el que más deja, primero) y los números dicen lo mismo. Con un solo canal no hay nada que repartir y no se pinta.
 */
@Composable
private fun PorCanalHoy(canales: List<CanalDeVenta>, abrir: (FiltroOrdenes) -> Unit) {
    if (canales.size < 2) return
    val c = LocalV4.current
    val porciones = porcionesDeCanales(canales)
    if (porciones.isEmpty()) return
    val hoy0 = FormatoEquipo.inicioDelDiaMxMs(System.currentTimeMillis())
    val tonos = if (c.oscuro) listOf(V4Oro.C300, V4Oro.C400, V4Oro.C500, V4Oro.C600) else listOf(V4Oro.C700, V4Oro.C500, V4Oro.C400, V4Oro.C300)
    val resumen = canales.indices.joinToString(", ") { i ->
        "${canales[i].etiqueta} ${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(porciones[i] * 100.0))}"
    }
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4SeccionConCuenta("Por canal", null)
        V4Tarjeta(relleno = PaddingValues(top = 16.dp)) {
            Row(
                Modifier
                    .padding(horizontal = 16.dp)
                    .fillMaxWidth()
                    .height(12.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .clearAndSetSemantics { contentDescription = "Ventas de hoy por canal: $resumen" },
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                porciones.forEachIndexed { i, p ->
                    Box(Modifier.weight(p.coerceAtLeast(0.03f)).fillMaxHeight().background(tonos[i.coerceAtMost(tonos.lastIndex)]))
                }
            }
            Spacer(Modifier.height(4.dp))
            canales.forEachIndexed { i, canal ->
                val orden = v4CanalDeOrden(canal.clave)
                val pct = FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(porciones[i] * 100.0))
                if (i > 0) V4Linea(Modifier.padding(start = 40.dp))
                Row(
                    Modifier
                        .fillMaxWidth()
                        .then(
                            if (orden != null) {
                                Modifier.clickable(
                                    role = Role.Button,
                                    onClickLabel = "Ver las órdenes de ${canal.etiqueta}",
                                    onClick = { abrir(FiltroOrdenes(estado = "COMPLETED", desdeMs = hoy0, canal = orden)) },
                                )
                            } else Modifier,
                        )
                        .heightIn(min = 60.dp)
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(tonos[i.coerceAtMost(tonos.lastIndex)]))
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f)) {
                        Text(canal.etiqueta, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text("${FormatoEquipo.boletos(canal.boletos)} · $pct", color = c.tx3, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"), maxLines = 2)
                    }
                    Spacer(Modifier.width(12.dp))
                    Text(v4Pesos(canal.importe), color = c.tx, style = V4Letra.FigS.copy(fontSize = 16.sp, lineHeight = 20.sp), maxLines = 1)
                }
            }
        }
    }
}

// ───────────────────────── Eventos ─────────────────────────

/** Los eventos que van atrasados (hasta 3) o, si ninguno lo está, los próximos; con un enlace a la lista completa. */
@Composable
private fun EventosDeHoy(
    vistos: List<EventoVista>,
    enRiesgo: List<EventoVista>,
    ahora: Long,
    onAbrir: (String) -> Unit,
    onVerTodos: () -> Unit,
    totalEnRiesgo: Int,
) {
    val mostrar = if (enRiesgo.isNotEmpty()) enRiesgo else vistos
    val titulo = if (enRiesgo.isNotEmpty()) "Eventos en riesgo" else "Próximos eventos"
    val total = if (enRiesgo.isNotEmpty()) totalEnRiesgo else vistos.size
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4Seccion(
            titulo = titulo,
            accion = if (total > 3) "Ver los $total" else null,
            glifoAccion = if (total > 3) V4Gl.ArrowRight else null,
            onAccion = if (total > 3) onVerTodos else null,
        )
        if (mostrar.isEmpty()) {
            V4Tarjeta {
                V4Estado(
                    glifo = V4AdminGl.EventosLinea,
                    titulo = "Sin eventos próximos",
                    detalle = "Cuando publiques uno, aquí verás cómo va su venta.",
                )
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                mostrar.take(3).forEach { e -> V4TarjetaEventoAdmin(e, ahora, onClick = { onAbrir(e.id) }) }
            }
        }
    }
}
