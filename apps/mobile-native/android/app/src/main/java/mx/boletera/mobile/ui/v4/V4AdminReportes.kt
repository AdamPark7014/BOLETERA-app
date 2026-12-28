package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.AnaliticaDeEvento
import mx.boletera.mobile.data.CuponDeReporte
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.KpiReporte
import mx.boletera.mobile.data.OrganizacionElegible
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.PuntoDeSerie
import mx.boletera.mobile.data.ReporteDeVentas
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.data.csvDeReporteDeVentas
import mx.boletera.mobile.data.diasDelPeriodo
import mx.boletera.mobile.data.nombreDeArchivoDeReporte
import mx.boletera.mobile.data.puedeElegirOrganizacion
import mx.boletera.mobile.data.puedeVerConciliacion
import mx.boletera.mobile.data.puedeVerLiquidaciones
import mx.boletera.mobile.data.rangoDelPeriodo
import mx.boletera.mobile.data.rellenarDias
import mx.boletera.mobile.data.ritmoSeDice
import mx.boletera.mobile.data.textoDeCambio
import mx.boletera.mobile.ui.admin.ConciliacionPantalla
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaAnaliticaDeEvento
import mx.boletera.mobile.ui.admin.LiquidacionesPantalla
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.bytesDeCsv
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.etiquetaDeEvento
import mx.boletera.mobile.ui.admin.eventosDeRitmo
import mx.boletera.mobile.ui.admin.guardarYCompartirCsv
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * Reportes, diseño v4 (maquetas 33 y 34): título con la organización, Hoy · 7 días · 30 días en pastilla, pestañas subrayadas
 * (Ventas, y según el rol Liquidaciones y Conciliación), la tarjeta de ventas brutas con sus barras por día y cuatro cifras, el
 * reparto por canal en dona, la ocupación por evento, el avance de la meta y el embudo de venta de un evento, los cupones y
 * «Exportar CSV». El dinero va siempre con centavos. Los datos, los permisos y las exportaciones son los de siempre.
 */
@Composable
internal fun ReportesV4(
    negocio: AdminNegocioApi,
    rol: String?,
    organizacionPropiaId: String?,
    organizacionPropiaNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
    onAtras: (() -> Unit)? = null,
    enCuentas: Boolean = false,
) {
    var periodo by rememberSaveable { mutableStateOf(if (enCuentas) PeriodoReporte.TREINTA else PeriodoReporte.SIETE) }
    var seccion by rememberSaveable { mutableIntStateOf(if (enCuentas && puedeVerLiquidaciones(rol)) 1 else 0) }
    var orgElegida by rememberSaveable { mutableStateOf<String?>(null) }
    var hojaOrg by remember { mutableStateOf(false) }

    val secciones = remember(rol) {
        buildList {
            add("Resumen")
            if (puedeVerLiquidaciones(rol)) add("Cuentas")
            if (puedeVerConciliacion(rol)) add("Conciliación")
        }
    }
    val actual = seccion.coerceIn(0, secciones.lastIndex)
    val puedeOrg = puedeElegirOrganizacion(rol)
    val organizaciones = rememberCarga("organizaciones", 0L, alSinSesion, activa = activa && puedeOrg, recordar = true) { negocio.organizaciones() }
    val lista: List<OrganizacionElegible> = (organizaciones.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    // Elegir la propia equivale a no mandar nada: el API ya la usa.
    val orgApi = orgElegida?.takeIf { it != organizacionPropiaId }
    val orgNombre = if (orgApi != null) lista.firstOrNull { it.id == orgApi }?.nombre else organizacionPropiaNombre

    V4Tema(columna = false) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.padding(horizontal = V4Dim.Pad).padding(top = 8.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                val acostado = LocalConfiguration.current.screenHeightDp < 480
                if (onAtras != null && !acostado) V4BotonIcono(V4Gl.CaretLeft, "Volver", onAtras, tam = 48.dp)
                // Teléfono acostado (menos de 480 dp de alto): título y organización en un renglón, periodo y pestañas en otro; apilados
                // se comían la pantalla y la cifra principal quedaba bajo el pliegue.
                if (acostado) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (onAtras != null) V4BotonIcono(V4Gl.CaretLeft, "Volver", onAtras, tam = 48.dp)
                        Text(
                            "Reportes",
                            color = c.tx,
                            style = if (onAtras != null) V4Letra.Section else V4Letra.Title,
                            maxLines = 1,
                            modifier = Modifier.weight(1f).semantics { heading() },
                        )
                        if (puedeOrg) {
                            V4ChipFiltro(orgNombre ?: "Mi organización", activo = orgApi != null, onClick = { hojaOrg = true }, desplegable = true)
                        } else if (!orgNombre.isNullOrBlank()) {
                            Text(orgNombre, color = c.tx2, style = V4Letra.Label, textAlign = TextAlign.End, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 240.dp))
                        }
                    }
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                        V4Segmentado(
                            opciones = PeriodoReporte.entries.map { it.etiqueta },
                            indice = periodo.ordinal,
                            onElegir = { periodo = PeriodoReporte.entries[it] },
                            modifier = Modifier.weight(1f),
                            alto = V4Dim.Tap,
                        )
                        if (secciones.size > 1) V4PestanasSubrayadas(secciones, actual, onElegir = { seccion = it }, modifier = Modifier.weight(1f))
                    }
                } else {
                    V4AdminCabecera("Reportes") {
                        if (!puedeOrg && !orgNombre.isNullOrBlank()) {
                            Text(
                                orgNombre,
                                color = c.tx2,
                                style = V4Letra.Label,
                                textAlign = TextAlign.End,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.widthIn(max = 150.dp),
                            )
                        }
                    }
                    if (puedeOrg) {
                        Row {
                            V4ChipFiltro(
                                orgNombre ?: "Mi organización",
                                activo = orgApi != null,
                                onClick = { hojaOrg = true },
                                desplegable = true,
                            )
                        }
                    }
                    V4Segmentado(
                        opciones = PeriodoReporte.entries.map { it.etiqueta },
                        indice = periodo.ordinal,
                        onElegir = { periodo = PeriodoReporte.entries[it] },
                        modifier = Modifier.fillMaxWidth(),
                        alto = V4Dim.Tap,
                    )
                    if (secciones.size > 1) V4PestanasSubrayadas(secciones, actual, onElegir = { seccion = it })
                }
            }
            Spacer(Modifier.height(8.dp))
            when (secciones[actual]) {
                "Resumen" -> VentasV4(negocio, periodo, orgApi, orgNombre, alSinSesion, activa)
                "Cuentas" -> LiquidacionesPantalla(negocio, periodo, orgApi, orgNombre, alSinSesion, activa)
                else -> ConciliacionPantalla(negocio, periodo, orgApi, orgNombre, alSinSesion, activa)
            }
        }
        if (hojaOrg) {
            val propia = organizacionPropiaId.orEmpty()
            val opciones = lista.ifEmpty { listOf(OrganizacionElegible(propia, organizacionPropiaNombre ?: "Mi organización", 0)) }
                .map { o ->
                    val nombre = if (o.id == propia) "${o.nombre} · la tuya" else o.nombre
                    Triple(nombre, o.id == (orgElegida ?: propia), o.id)
                }
            V4HojaDeOpciones(
                titulo = "Organización",
                opciones = opciones,
                onElegir = { id -> orgElegida = id.takeIf { it.isNotEmpty() && it != propia } },
                onCerrar = { hojaOrg = false },
            )
        }
    }
}

/** Pestañas de texto con una raya champaña bajo la elegida: Resumen · Cuentas · Conciliación. Corren de lado si no caben. */
@Composable
private fun V4PestanasSubrayadas(etiquetas: List<String>, activa: Int, onElegir: (Int) -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Box(modifier.fillMaxWidth()) {
        V4Linea(Modifier.align(Alignment.BottomCenter))
        val corre = rememberScrollState()
        Row(Modifier.fillMaxWidth().v4OrillasDeFila(corre).horizontalScroll(corre), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            etiquetas.forEachIndexed { i, e ->
                val elegida = i == activa
                Column(
                    Modifier
                        .width(IntrinsicSize.Max)
                        .selectable(selected = elegida, role = Role.Tab, onClick = { onElegir(i) }),
                ) {
                    Text(
                        e,
                        color = if (elegida) c.tx else c.tx3,
                        style = if (elegida) V4Letra.Strong else V4Letra.Body,
                        maxLines = 1,
                        modifier = Modifier.heightIn(min = 45.dp).padding(top = 12.dp),
                    )
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(3.dp)
                            .clip(RoundedCornerShape(50))
                            .background(if (elegida) LocalV4Modulo.current?.let { v4Acento(it, c.oscuro) } ?: c.goldText else Color.Transparent),
                    )
                }
            }
        }
    }
}

@Composable
private fun VentasV4(
    negocio: AdminNegocioApi,
    periodo: PeriodoReporte,
    orgApi: String?,
    orgNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
) {
    val alcance = rememberCoroutineScope()
    val clave = remember(periodo, orgApi) { "$periodo|$orgApi" }
    val reporte = rememberCarga(clave, 0L, alSinSesion, activa = activa, recordar = true) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.reporteDeVentas(desde, hasta, orgApi)
    }
    val ritmo = rememberCarga("ritmo|$orgApi", 0L, alSinSesion, activa = activa, recordar = true) { negocio.ritmo(orgApi) }
    val cupones = rememberCarga("cupones|$clave", 0L, alSinSesion, activa = activa, recordar = true) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.cupones(desde, hasta, orgApi)
    }
    var abierto by remember(clave) { mutableStateOf<RitmoEvento?>(null) }

    PullTodo(
        refrescando = reporte.refrescando,
        alJalar = {
            alcance.launch { ritmo.cargar() }
            alcance.launch { cupones.cargar() }
            alcance.launch { reporte.cargar(conIndicador = true) }
        },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .v4Desplazable()
                .padding(horizontal = V4Dim.Pad)
                .padding(top = 4.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            when (val e = reporte.estado) {
                EstadoCarga.Cargando -> {
                    V4Esqueleto(Modifier.fillMaxWidth().height(330.dp), V4Dim.RXl)
                    V4Esqueleto(Modifier.fillMaxWidth().height(170.dp), V4Dim.RXl)
                }
                is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { reporte.cargar() } })
                is EstadoCarga.Listo -> {
                    val r = e.dato
                    val ahora = System.currentTimeMillis()
                    val dias = remember(r, periodo) { rellenarDias(r.porDia, diasDelPeriodo(periodo, ahora)) }
                    val eventos = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                    val losCupones = (cupones.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                    e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                    ResumenDeVentasV4(r, periodo, dias)
                    if (r.porCanal.isNotEmpty()) {
                        V4SeccionConCuenta("Por canal", null)
                        V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) { PorCanalV4(r) }
                    }
                    OcupacionV4(ritmo.estado is EstadoCarga.Fallo, ritmo.estado is EstadoCarga.Cargando, eventos) { abierto = it }
                    MetaYEmbudoV4(eventos, periodo, orgApi, negocio, alSinSesion, activa)
                    CuponesV4(cupones.estado is EstadoCarga.Fallo, losCupones)
                    ExportarV4(periodo, orgNombre, r, dias, eventos, losCupones, alSinSesion)
                }
            }
        }
    }
    abierto?.let { ev ->
        HojaAnaliticaDeEvento(ev, periodo, orgApi, negocio, alSinSesion, onCerrar = { abierto = null })
    }
}

// ───────────────────────── Ventas brutas y cifras ─────────────────────────

/** «▲ 12 % vs. antes» o «Antes: $60» para una cifra; null si no hay nada con qué comparar. */
private fun v4NotaDeCambio(k: KpiReporte): String? =
    textoDeCambio(k.variacionPct, k.anterior, k.unidad)?.let { if (it.startsWith("▲") || it.startsWith("▼")) "$it vs. antes" else it }

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ResumenDeVentasV4(r: ReporteDeVentas, periodo: PeriodoReporte, dias: List<PuntoDeSerie>) {
    val letraGrande = LocalDensity.current.fontScale > 1.3f
    val bruto = r.kpi("grossRevenue")
    val cambio = bruto?.let { textoDeCambio(it.variacionPct, it.anterior, it.unidad) }
    V4SobreColor("reportes") {
        val c = LocalV4.current
        V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("Ventas brutas · ${periodo.etiqueta}", color = c.tx2, style = V4Letra.LabelStrong, maxLines = 2)
                // Sin ventas no se dice «▼ 100 %»: abajo va cuánto llevaba el periodo anterior.
                if (cambio != null && r.hayVentas) {
                    val (sentido, texto) = v4SeparaCambio(cambio)
                    PildoraDeCambio(sentido, if (sentido == SentidoDelta.IGUAL) texto else "$texto vs. el periodo anterior")
                }
            }
            Spacer(Modifier.height(12.dp))
            TextoQueSeEncoge(v4Pesos(bruto?.valor ?: 0.0), V4Letra.FigXl, c.tx)
            Spacer(Modifier.height(16.dp))
            if (!r.hayVentas) {
                val antes = bruto?.anterior?.takeIf { it > 0.0 && periodo != PeriodoReporte.HOY }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    V4IconoModulo("reportes", tam = 56.dp)
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Todavía no hay ventas en este periodo.", color = c.tx, style = V4Letra.Strong)
                        if (antes != null) Text("En el periodo anterior vendiste ${v4Pesos(antes)}.", color = c.tx2, style = V4Letra.Label)
                    }
                }
            } else {
                if (dias.size > 1) {
                    V4BarrasDeDias(dias)
                    Spacer(Modifier.height(16.dp))
                }
                val boletos = r.kpi("ticketsSold")
                val ordenes = r.kpi("ordersCompleted")
                val iconos = listOf("boletos", "ordenes", "tarjeta", "efectivo")
                val celdas = listOf(
                    Triple("Boletos", FormatoEquipo.entero((boletos?.valor ?: 0.0).toInt()), boletos?.let { v4NotaDeCambio(it) }),
                    Triple("Ventas", FormatoEquipo.entero((ordenes?.valor ?: 0.0).toInt()), ordenes?.let { v4NotaDeCambio(it) }),
                    Triple("Promedio por venta", v4Pesos(r.kpi("averageTicketPrice")?.valor ?: 0.0), null),
                    Triple("Ventas netas", v4Pesos(r.kpi("netRevenue")?.valor ?: 0.0), null),
                )
                V4Linea()
                if (letraGrande) {
                    celdas.forEachIndexed { i, celda ->
                        if (i > 0) V4Linea()
                        CeldaDeCifra(iconos[i], celda.first, celda.second, celda.third, Modifier.fillMaxWidth().padding(vertical = 12.dp))
                    }
                } else {
                    for (fila in 0..1) {
                        if (fila > 0) V4Linea()
                        val izquierda = celdas[fila * 2]
                        val derecha = celdas[fila * 2 + 1]
                        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                            CeldaDeCifra(iconos[fila * 2], izquierda.first, izquierda.second, izquierda.third, Modifier.weight(1f).padding(vertical = 14.dp).padding(end = 12.dp))
                            Box(Modifier.width(1.dp).fillMaxHeight().padding(vertical = 10.dp).background(c.line))
                            CeldaDeCifra(iconos[fila * 2 + 1], derecha.first, derecha.second, derecha.third, Modifier.weight(1f).padding(vertical = 14.dp).padding(start = 16.dp))
                        }
                    }
                }
            }
        }
    }
    // Si la proyección no pasa de lo ya vendido (el periodo terminó, o va justo al ritmo) no agrega nada: no se enseña.
    val proyeccion = r.proyeccionIngresos?.takeIf { periodo != PeriodoReporte.HOY && it > 0.0 && it > (bruto?.valor ?: 0.0) * 1.02 }
    if (proyeccion != null) {
        val c = LocalV4.current
        V4Tarjeta(relleno = PaddingValues(horizontal = 20.dp, vertical = 16.dp)) {
            Text("Proyección del periodo", color = c.tx2, style = V4Letra.Label)
            TextoQueSeEncoge(v4Pesos(proyeccion), V4Letra.FigM, c.tx)
            val boletosProyectados = r.proyeccionBoletos
            if (boletosProyectados != null && boletosProyectados > 0) {
                Text("Alrededor de ${FormatoEquipo.boletos(boletosProyectados)} si sigue este ritmo.", color = c.tx3, style = V4Letra.Meta)
            }
        }
    }
}

@Composable
private fun CeldaDeCifra(icono: String, etiqueta: String, valor: String, nota: String?, modifier: Modifier) {
    val c = LocalV4.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        V4IconoModulo(icono, Modifier.padding(bottom = 4.dp), tam = 32.dp)
        Text(etiqueta, color = c.tx2, style = V4Letra.Label, maxLines = 2)
        TextoQueSeEncoge(valor, V4Letra.FigM, c.tx)
        if (nota != null) Text(nota, color = c.tx3, style = V4Letra.Meta, maxLines = 2)
    }
}

// ───────────────────────── Por canal ─────────────────────────

/** El color de cada canal: Web azul, App violeta, Taquilla verde, Promotor ámbar, Cortesía magenta; los demás van en la gama de respaldo. */
private fun v4ColorDeCanal(clave: String, indice: Int): Color = when (clave.uppercase()) {
    "WEB" -> V4Modulos.Azul
    "MOBILE", "APP" -> V4Modulos.Violeta
    "TAQUILLA", "BOX_OFFICE", "POS" -> V4Modulos.Esmeralda
    "PROMOTER", "PROMOTOR" -> V4Modulos.Ambar
    "COURTESY", "CORTESIA" -> V4Modulos.Magenta
    else -> listOf(V4Modulos.Pizarra, V4Modulos.Turquesa, V4Modulos.Orquidea, V4Modulos.Lima, V4Modulos.Coral)[indice % 5]
}

@Composable
private fun PorCanalV4(r: ReporteDeVentas) {
    val c = LocalV4.current
    val letraGrande = LocalDensity.current.fontScale > 1.15f
    val filas = r.porCanal.take(6)
    val colores = filas.mapIndexed { i, f -> v4ColorDeCanal(f.clave, i) }
    val ordenes = (r.kpi("ordersCompleted")?.valor ?: 0.0).toInt().takeIf { it > 0 } ?: filas.sumOf { it.ordenes }
    val dona: @Composable () -> Unit = {
        V4Dona(
            partes = filas.mapIndexed { i, f -> (f.porcentaje / 100.0).toFloat() to colores[i] },
            pista = c.line,
            descripcion = "Ventas por canal. " + filas.joinToString(". ") { "${it.etiqueta} ${v4TextoDePorcentaje(it.porcentaje, it.valor)}" },
            tam = 124.dp,
            grosor = 18.dp,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(FormatoEquipo.entero(ordenes), color = c.tx, style = V4Letra.FigM, maxLines = 1)
                Text("ventas", color = c.tx3, style = V4Letra.Meta, maxLines = 1)
            }
        }
    }
    val leyenda: @Composable (Modifier) -> Unit = { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            filas.forEachIndexed { i, f ->
                Row(verticalAlignment = Alignment.Top) {
                    Box(Modifier.padding(top = 5.dp).size(12.dp).clip(RoundedCornerShape(4.dp)).background(colores[i]))
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(f.etiqueta, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            Spacer(Modifier.width(8.dp))
                            Text(v4TextoDePorcentaje(f.porcentaje, f.valor), color = c.tx, style = V4Letra.CifraTexto, maxLines = 1)
                        }
                        Text(v4Pesos(f.valor), color = c.tx2, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"), maxLines = 1)
                    }
                }
            }
            if (r.porCanal.size > filas.size) {
                Text("y ${r.porCanal.size - filas.size} más en el archivo CSV", color = c.tx3, style = V4Letra.Meta)
            }
        }
    }
    if (letraGrande) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            dona()
            leyenda(Modifier.fillMaxWidth())
        }
    } else {
        Row(verticalAlignment = Alignment.CenterVertically) {
            dona()
            Spacer(Modifier.width(18.dp))
            leyenda(Modifier.weight(1f))
        }
    }
}

// ───────────────────────── Ocupación por evento ─────────────────────────

@Composable
private fun OcupacionV4(fallo: Boolean, cargando: Boolean, eventos: List<RitmoEvento>, onAbrir: (RitmoEvento) -> Unit) {
    val c = LocalV4.current
    V4SeccionConCuenta("Ocupación por evento", null)
    when {
        fallo -> Text("No pudimos cargar la ocupación de los eventos. Jala hacia abajo para reintentar.", color = c.warn, style = V4Letra.Label)
        cargando -> V4Esqueleto(Modifier.fillMaxWidth().height(110.dp), V4Dim.RLg)
        else -> {
            val filas = eventos.filter { it.capacidad > 0 }
                .sortedWith(compareByDescending<RitmoEvento> { it.ingreso }.thenByDescending { it.ocupacionPct })
                .take(8)
            if (filas.isEmpty()) {
                V4Tarjeta(relleno = PaddingValues(16.dp)) {
                    Text("Todavía no hay eventos con aforo para medir.", color = c.tx2, style = V4Letra.Body)
                }
            } else {
                filas.forEach { ev -> FilaDeOcupacion(ev, onClick = { onAbrir(ev) }) }
            }
        }
    }
}

@Composable
private fun FilaDeOcupacion(ev: RitmoEvento, onClick: () -> Unit) {
    val c = LocalV4.current
    val dice = ritmoSeDice(ev.ritmoEsperado, ev.terminado, ev.vendidos, ev.capacidad)
    val esperado = ev.ritmoEsperado.toFloat().takeIf { dice && it > 0f && it < 1f }
    // La misma palabra que la lista de Eventos y que Hoy. Con letra grande va en su renglón, para no partir la cifra.
    val etiqueta = etiquetaDeEvento(eventosDeRitmo(listOf(ev), emptyList()).first())
    val letraGrande = mx.boletera.mobile.ui.comprador.letraGrande()
    V4Tarjeta(onClick = onClick, etiquetaDeToque = "Ver las ventas de ${ev.titulo}", relleno = PaddingValues(16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
            Text(ev.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Text(FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(ev.ocupacionPct)), color = c.tx, style = V4Letra.FigS, maxLines = 1)
        }
        Spacer(Modifier.height(10.dp))
        BarraDeOcupacion(ev.avance, esperado, V4Oro.C500)
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                "${FormatoEquipo.entero(ev.vendidos)} de ${FormatoEquipo.entero(ev.capacidad)} · ${v4Pesos(ev.ingreso)}",
                color = c.tx2,
                style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"),
                maxLines = 2,
                modifier = Modifier.weight(1f),
            )
            if (!letraGrande) etiqueta?.let {
                Spacer(Modifier.width(8.dp))
                V4Insignia(it.texto, v4TonoDeEtiqueta(it))
            }
        }
        if (letraGrande) etiqueta?.let { V4Insignia(it.texto, v4TonoDeEtiqueta(it), Modifier.padding(top = 8.dp)) }
    }
}

/** Barra de avance en champaña y, si hay meta de fecha, una marca donde debería ir. */
@Composable
private fun BarraDeOcupacion(avance: Float, esperado: Float?, color: Color) {
    val c = LocalV4.current
    Box(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(50)).background(c.line)) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(avance.coerceIn(0f, 1f)).clip(RoundedCornerShape(50)).background(color))
        if (esperado != null) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(esperado.coerceIn(0f, 1f)), contentAlignment = Alignment.CenterEnd) {
                Box(Modifier.width(2.dp).fillMaxHeight().background(c.tx))
            }
        }
    }
}

// ───────────────────────── Avance de la meta y embudo ─────────────────────────

/**
 * Avance de la meta y embudo de venta de un evento (por omisión el que más vende; el selector cambia de evento). Lo vendido es del
 * periodo elegido arriba. Sin meta puesta no se pinta el anillo: solo el embudo.
 */
@Composable
private fun MetaYEmbudoV4(
    eventos: List<RitmoEvento>,
    periodo: PeriodoReporte,
    orgApi: String?,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
    activa: Boolean,
) {
    val c = LocalV4.current
    val candidatos = remember(eventos) {
        eventos.filter { it.capacidad > 0 }
            .sortedWith(compareByDescending<RitmoEvento> { it.ingreso }.thenByDescending { it.ocupacionPct })
            .take(8)
    }
    var elegidoId by rememberSaveable { mutableStateOf<String?>(null) }
    var hoja by remember { mutableStateOf(false) }
    val alcance = rememberCoroutineScope()
    if (candidatos.isEmpty()) return
    val ev = candidatos.firstOrNull { it.id == elegidoId } ?: candidatos.first()
    val analitica = rememberCarga("meta|${ev.id}|$periodo|$orgApi", 0L, alSinSesion, activa = activa) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.analiticaDeEvento(ev.id, desde, hasta, orgApi)
    }
    val tinte = remember(ev.id, c.oscuro) { V4Tinte.de(v4MatizDe(ev.id), c.oscuro) }

    when (val e = analitica.estado) {
        EstadoCarga.Cargando -> {
            V4SeccionConCuenta("Embudo de venta", null)
            V4Esqueleto(Modifier.fillMaxWidth().height(200.dp), V4Dim.RXl)
        }
        is EstadoCarga.Fallo -> {
            V4SeccionConCuenta("Embudo de venta", null)
            V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
                SelectorDeEvento(ev.titulo, candidatos.size > 1) { hoja = true }
                Spacer(Modifier.height(8.dp))
                V4ErrorAdmin(e.error, onReintentar = { alcance.launch { analitica.cargar() } })
            }
        }
        is EstadoCarga.Listo -> {
            val a = e.dato
            val conMeta = a.metaIngresos != null || a.metaBoletos != null
            if (conMeta) {
                V4SeccionConCuenta("Avance de la meta", null)
                V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
                    SelectorDeEvento(ev.titulo, candidatos.size > 1) { hoja = true }
                    Spacer(Modifier.height(16.dp))
                    AvanceDeMeta(a)
                }
            }
            V4SeccionConCuenta("Embudo de venta", null)
            V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
                if (!conMeta) {
                    SelectorDeEvento(ev.titulo, candidatos.size > 1) { hoja = true }
                    Spacer(Modifier.height(16.dp))
                }
                val emb = a.embudo
                CompositionLocalProvider(LocalV4Tinte provides tinte) {
                    V4EmbudoDeVenta(
                        visitas = emb.visitas,
                        etapas = listOf(
                            Triple("Con boletos apartados", emb.apartados, v4PorcentajeDe(emb.apartados, emb.visitas)?.let { "$it de las visitas" }),
                            Triple("Ventas iniciadas", emb.ordenes, v4PorcentajeDe(emb.ordenes, emb.apartados)?.let { "$it de los apartados" }),
                            Triple("Ventas pagadas", emb.pagadas, v4PorcentajeDe(emb.pagadas, emb.ordenes)?.let { "$it de las iniciadas" }),
                        ),
                    )
                }
            }
        }
    }
    if (hoja) {
        V4HojaDeOpciones(
            titulo = "Evento",
            opciones = candidatos.map { Triple(it.titulo, it.id == ev.id, it.id) },
            onElegir = { elegidoId = it },
            onCerrar = { hoja = false },
        )
    }
}

/** El evento que se mira: su nombre y, si hay más de uno, la flecha que abre la lista. */
@Composable
private fun SelectorDeEvento(titulo: String, puedeCambiar: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Column {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = V4Dim.Tap)
                .then(if (puedeCambiar) Modifier.clickable(role = Role.Button, onClickLabel = "Elegir otro evento", onClick = onClick) else Modifier),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (puedeCambiar) {
                Spacer(Modifier.width(8.dp))
                V4Icono(V4Gl.CaretDown, c.tx2, tam = 20.dp)
            }
        }
        V4Linea()
    }
}

@Composable
private fun AvanceDeMeta(a: AnaliticaDeEvento) {
    val c = LocalV4.current
    val letraGrande = LocalDensity.current.fontScale > 1.3f
    val metaIngresos = a.metaIngresos
    val metaBoletos = a.metaBoletos
    val pIng = v4ProgresoDeMeta(a.ingresos, metaIngresos)
    val pBol = v4ProgresoDeMeta(a.boletos.toDouble(), metaBoletos?.toDouble())
    // Ingresos en negro (blanco en Noche) y boletos en champaña: dos anillos que no se confunden.
    val tinta = c.tx
    val champana = V4Oro.C500
    val anillos: @Composable () -> Unit = {
        Box(contentAlignment = Alignment.Center) {
            if (pIng != null && pBol != null) {
                V4AnilloMeta(
                    progreso = pIng, arco = tinta, pista = tinta.copy(alpha = 0.16f), marca = Color.Transparent,
                    descripcion = "Ingresos ${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(pIng * 100.0))} de la meta",
                    tam = 148.dp, grosor = 14.dp,
                )
                V4AnilloMeta(
                    progreso = pBol, arco = champana, pista = champana.copy(alpha = 0.18f), marca = Color.Transparent,
                    descripcion = "Boletos ${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(pBol * 100.0))} de la meta",
                    tam = 94.dp, grosor = 12.dp,
                )
            } else {
                val unico = pIng ?: pBol ?: 0f
                val color = if (pIng != null) tinta else champana
                V4AnilloMeta(
                    progreso = unico, arco = color, pista = color.copy(alpha = 0.16f), marca = Color.Transparent,
                    descripcion = "${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(unico * 100.0))} de la meta",
                    tam = 120.dp, grosor = 14.dp,
                )
            }
        }
    }
    val cifras: @Composable (Modifier) -> Unit = { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (pIng != null && metaIngresos != null) {
                CifraDeMeta("Ingresos", pIng, "${v4Pesos(a.ingresos)} de ${v4Pesos(metaIngresos)}", tinta)
            }
            if (pBol != null && metaBoletos != null) {
                CifraDeMeta("Boletos", pBol, "${FormatoEquipo.entero(a.boletos)} de ${FormatoEquipo.entero(metaBoletos)}", champana)
            }
        }
    }
    if (letraGrande) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            anillos()
            cifras(Modifier.fillMaxWidth())
        }
    } else {
        Row(verticalAlignment = Alignment.CenterVertically) {
            anillos()
            Spacer(Modifier.width(20.dp))
            cifras(Modifier.weight(1f))
        }
    }
    Spacer(Modifier.height(12.dp))
    Text("Lo vendido en este periodo contra la meta del evento.", color = c.tx3, style = V4Letra.Meta)
}

@Composable
private fun CifraDeMeta(etiqueta: String, progreso: Float, detalle: String, color: Color) {
    val c = LocalV4.current
    Row(Modifier.height(IntrinsicSize.Min)) {
        Box(Modifier.width(4.dp).fillMaxHeight().clip(RoundedCornerShape(50)).background(color))
        Spacer(Modifier.width(12.dp))
        Column {
            Text(etiqueta, color = c.tx2, style = V4Letra.Label)
            Text(FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(progreso * 100.0)), color = c.tx, style = V4Letra.FigL, maxLines = 1)
            Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"), maxLines = 3)
        }
    }
}

// ───────────────────────── Cupones y exportar ─────────────────────────

@Composable
private fun CuponesV4(fallo: Boolean, cupones: List<CuponDeReporte>) {
    val c = LocalV4.current
    if (fallo) {
        V4SeccionConCuenta("Cupones", null)
        Text("No pudimos cargar los cupones. Jala hacia abajo para reintentar.", color = c.warn, style = V4Letra.Label)
        return
    }
    if (cupones.isEmpty()) return
    V4SeccionConCuenta("Cupones", null)
    V4Tarjeta(relleno = PaddingValues(16.dp)) {
        cupones.take(8).forEachIndexed { i, cu ->
            if (i > 0) V4Linea(Modifier.padding(vertical = 12.dp))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                Column(Modifier.weight(1f).padding(end = 8.dp)) {
                    Text(cu.codigo.ifBlank { cu.nombre }, color = c.tx, style = V4Letra.Strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (cu.nombre.isNotBlank() && cu.nombre != cu.codigo) {
                        Text(cu.nombre, color = c.tx3, style = V4Letra.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Text(v4Pesos(cu.ingresos), color = c.tx, style = V4Letra.CifraTexto, maxLines = 1)
            }
            val partes = buildList {
                add(cuantos(cu.ordenes, "venta", "ventas"))
                if (cu.descuento > 0.0) add("descuento ${v4Pesos(cu.descuento)}")
                add(if (cu.limite != null) "${cu.usos} de ${cu.limite} usos" else cuantos(cu.usos, "uso", "usos"))
            }
            Text(partes.joinToString(" · "), color = c.tx3, style = V4Letra.Meta, maxLines = 2)
        }
    }
}

@Composable
private fun ExportarV4(
    periodo: PeriodoReporte,
    organizacion: String?,
    reporte: ReporteDeVentas,
    dias: List<PuntoDeSerie>,
    eventos: List<RitmoEvento>,
    cupones: List<CuponDeReporte>,
    alSinSesion: () -> Unit,
) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, periodo)
    var nota by remember(periodo) { mutableStateOf<String?>(null) }
    V4Boton(
        "Exportar CSV",
        {
            nota = null
            alcance.launch {
                accion.correr(null) {
                    val csv = csvDeReporteDeVentas(periodo, organizacion, reporte, dias, eventos, cupones)
                    nota = guardarYCompartirCsv(contexto, nombreDeArchivoDeReporte("reporte-ventas", periodo, System.currentTimeMillis()), bytesDeCsv(csv))
                }
            }
        },
        estilo = V4EstiloBoton.Secundario,
        icono = V4Gl.Export,
        cargando = accion.trabajando,
    )
    val aviso = accion.aviso
    val error = accion.error
    if (aviso != null) Text(aviso, color = c.ok, style = V4Letra.LabelStrong)
    if (error != null) Text(error, color = c.bad, style = V4Letra.LabelStrong)
    val avisoDeNota = nota
    if (avisoDeNota != null) Text(avisoDeNota, color = c.warn, style = V4Letra.Label)
}
