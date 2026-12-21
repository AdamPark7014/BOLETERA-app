package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.AnaliticaDeEvento
import mx.boletera.mobile.data.CuponDeReporte
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.KpiReporte
import mx.boletera.mobile.data.OcupacionDeZona
import mx.boletera.mobile.data.OrganizacionElegible
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.ReporteDeVentas
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.csvDeReporteDeVentas
import mx.boletera.mobile.data.diasDelPeriodo
import mx.boletera.mobile.data.nombreArchivoAnalitica
import mx.boletera.mobile.data.nombreDeArchivoDeReporte
import mx.boletera.mobile.data.puedeElegirOrganizacion
import mx.boletera.mobile.data.ritmoSeDice
import mx.boletera.mobile.data.textoDeCambio
import mx.boletera.mobile.data.puedeVerConciliacion
import mx.boletera.mobile.data.puedeVerLiquidaciones
import mx.boletera.mobile.data.rangoDelPeriodo
import mx.boletera.mobile.data.rellenarDias
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT

/**
 * Pestaña «Reportes» del Admin (M-ADMIN-2): ventas del periodo contra el anterior, por día y por canal, ocupación de cada evento,
 * cupones, y —según el rol— liquidaciones y conciliación. Hoy · 7 días · 30 días arriba; la plataforma (SUPER_ADMIN) también
 * elige la organización. Todo se puede exportar a CSV y compartir.
 */
@Composable
internal fun ReportesPantalla(
    negocio: AdminNegocioApi,
    rol: String?,
    organizacionPropiaId: String?,
    organizacionPropiaNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
) {
    var periodo by rememberSaveable { mutableStateOf(PeriodoReporte.SIETE) }
    var seccion by rememberSaveable { mutableIntStateOf(0) }
    var orgElegida by rememberSaveable { mutableStateOf<String?>(null) }

    val secciones = remember(rol) {
        buildList {
            add("Ventas")
            if (puedeVerLiquidaciones(rol)) add("Liquidaciones")
            if (puedeVerConciliacion(rol)) add("Conciliación")
        }
    }
    val actual = seccion.coerceIn(0, secciones.lastIndex)
    val puedeOrg = puedeElegirOrganizacion(rol)
    val organizaciones = rememberCarga("organizaciones", 0L, alSinSesion, activa = activa && puedeOrg) { negocio.organizaciones() }
    val lista: List<OrganizacionElegible> = (organizaciones.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    // Elegir la propia equivale a no mandar nada: el API ya la usa.
    val orgApi = orgElegida?.takeIf { it != organizacionPropiaId }
    val orgNombre = if (orgApi != null) lista.firstOrNull { it.id == orgApi }?.nombre else organizacionPropiaNombre

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(horizontal = Esp.Margen), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            TopBarBT("Reportes", margen = 0.dp, subtitulo = orgNombre)
            FilaDeChips {
                if (puedeOrg) {
                    SelectorDeOrganizacion(
                        organizaciones = lista,
                        elegidaId = orgElegida,
                        propiaId = organizacionPropiaId,
                        propiaNombre = organizacionPropiaNombre,
                        onElegir = { orgElegida = it },
                    )
                }
                PeriodoReporte.entries.forEach { p -> ChipFiltro(p.etiqueta, activo = p == periodo, onClick = { periodo = p }) }
            }
            if (secciones.size > 1) SelectorDeSecciones(secciones, actual, onElegir = { seccion = it })
        }
        Spacer(Modifier.height(Esp.S))
        when (secciones[actual]) {
            "Ventas" -> VentasDeReportes(negocio, periodo, orgApi, orgNombre, alSinSesion, activa)
            "Liquidaciones" -> LiquidacionesPantalla(negocio, periodo, orgApi, orgNombre, alSinSesion, activa)
            else -> ConciliacionPantalla(negocio, periodo, orgApi, orgNombre, alSinSesion, activa)
        }
    }
}

@Composable
private fun VentasDeReportes(
    negocio: AdminNegocioApi,
    periodo: PeriodoReporte,
    orgApi: String?,
    orgNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
) {
    val alcance = rememberCoroutineScope()
    val clave = remember(periodo, orgApi) { "$periodo|$orgApi" }
    val reporte = rememberCarga(clave, 0L, alSinSesion, activa = activa) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.reporteDeVentas(desde, hasta, orgApi)
    }
    val ritmo = rememberCarga("ritmo|$orgApi", 0L, alSinSesion, activa = activa) { negocio.ritmo(orgApi) }
    val cupones = rememberCarga("cupones|$clave", 0L, alSinSesion, activa = activa) {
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
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Esp.Margen).padding(bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CargaVista(
                carga = reporte,
                alReintentar = { alcance.launch { reporte.cargar() } },
                esqueleto = { EsqueletoDeReportes() },
            ) { r ->
                val ahora = System.currentTimeMillis()
                val dias = remember(r, periodo) { rellenarDias(r.porDia, diasDelPeriodo(periodo, ahora)) }
                ResumenDeVentas(r, periodo, dias)
                val eventos = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                val losCupones = (cupones.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                OcupacionPorEvento(ritmo, eventos) { abierto = it }
                CuponesDeReporte(cupones, losCupones)
                ExportarReporte(periodo, orgNombre, r, dias, eventos, losCupones, alSinSesion)
            }
        }
    }
    abierto?.let { e ->
        HojaAnaliticaDeEvento(e, periodo, orgApi, negocio, alSinSesion, onCerrar = { abierto = null })
    }
}

@Composable
private fun EsqueletoDeReportes() {
    Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(Radio.Tarjeta))
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            Esqueleto(Modifier.weight(1f).height(88.dp), RoundedCornerShape(Radio.Tarjeta))
            Esqueleto(Modifier.weight(1f).height(88.dp), RoundedCornerShape(Radio.Tarjeta))
        }
        Esqueleto(Modifier.fillMaxWidth().height(160.dp), RoundedCornerShape(Radio.Tarjeta))
    }
}

@Composable
private fun ResumenDeVentas(r: ReporteDeVentas, periodo: PeriodoReporte, dias: List<mx.boletera.mobile.data.PuntoDeSerie>) {
    val piel = LocalPiel.current
    val bruto = r.kpi("grossRevenue")
    // Tarjeta «héroe»: las ventas del periodo y, si hay más de un día, su curva.
    Column(
        Modifier.fillMaxWidth().background(piel.destacado, RoundedCornerShape(Radio.Tarjeta)).padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Texto("Ventas brutas · ${periodo.frase}", tam = 14.sp, color = piel.sobreDestacado.copy(alpha = 0.75f), maxLineas = 2)
        Cifra(FormatoEquipo.pesos(bruto?.valor ?: 0.0), 40.sp, piel.sobreDestacado)
        if (bruto != null) TextoDeVariacion(bruto.variacionPct, bruto.anterior, bruto.valor, sobreOscuro = true)
        if (!r.hayVentas) {
            Texto("Todavía no hay ventas en este periodo.", tam = 14.sp, color = piel.sobreDestacado.copy(alpha = 0.75f))
        } else if (dias.size > 1) {
            BarrasPorDia(
                puntos = dias,
                color = Marca.Dorado,
                pista = piel.sobreDestacado.copy(alpha = 0.18f),
                colorTexto = piel.sobreDestacado.copy(alpha = 0.7f),
                modifier = Modifier.padding(top = Esp.S),
            )
        }
    }
    DosColumnas(
        izquierda = { m ->
            val k = r.kpi("ticketsSold")
            CifraDeReporte("Boletos", FormatoEquipo.entero((k?.valor ?: 0.0).toInt()), m, nota = k?.let { notaDeCambio(it) })
        },
        derecha = { m ->
            val k = r.kpi("ordersCompleted")
            CifraDeReporte("Órdenes", FormatoEquipo.entero((k?.valor ?: 0.0).toInt()), m, nota = k?.let { notaDeCambio(it) })
        },
    )
    DosColumnas(
        izquierda = { m -> CifraDeReporte("Promedio por orden", FormatoEquipo.pesos(r.kpi("averageTicketPrice")?.valor ?: 0.0), m) },
        derecha = { m -> CifraDeReporte("Ventas netas", FormatoEquipo.pesos(r.kpi("netRevenue")?.valor ?: 0.0), m) },
    )
    // Si la proyección no pasa de lo ya vendido (el periodo terminó, o va justo al ritmo) no agrega nada: no se enseña.
    r.proyeccionIngresos?.takeIf { periodo != PeriodoReporte.HOY && it > 0.0 && it > (bruto?.valor ?: 0.0) * 1.02 }?.let { p ->
        Carta {
            Texto("Proyección del periodo", tam = 14.sp, color = piel.tintaSuave)
            Cifra(FormatoEquipo.pesos(p), 24.sp, piel.tinta)
            r.proyeccionBoletos?.takeIf { it > 0 }?.let { Texto("Alrededor de ${FormatoEquipo.boletos(it)} si sigue este ritmo.", tam = 14.sp, color = piel.tintaSuave) }
        }
    }
    TituloSeccion("Por canal")
    Carta {
        if (r.porCanal.isEmpty()) {
            Texto("Sin ventas por canal en el periodo.", color = piel.tintaSuave)
        } else {
            RepartoConBarras(r.porCanal, piel.acento)
        }
    }
}

private fun notaDeCambio(k: KpiReporte): String? =
    textoDeCambio(k.variacionPct, k.anterior, k.unidad)?.let { if (it.startsWith("▲") || it.startsWith("▼")) "$it vs. antes" else it }

@Composable
private fun OcupacionPorEvento(carga: Carga<List<RitmoEvento>>, eventos: List<RitmoEvento>, onAbrir: (RitmoEvento) -> Unit) {
    val piel = LocalPiel.current
    TituloSeccion("Ocupación por evento")
    when (val e = carga.estado) {
        is EstadoCarga.Fallo -> AvisoAmbar("No pudimos cargar la ocupación de los eventos. Jala hacia abajo para reintentar.")
        EstadoCarga.Cargando -> Esqueleto(Modifier.fillMaxWidth().height(120.dp), RoundedCornerShape(Radio.Tarjeta))
        is EstadoCarga.Listo -> {
            val filas = eventos.filter { it.capacidad > 0 }.sortedWith(compareByDescending<RitmoEvento> { it.ingreso }.thenByDescending { it.ocupacionPct }).take(8)
            if (filas.isEmpty()) {
                Carta { Texto("Todavía no hay eventos con aforo para medir.", color = piel.tintaSuave) }
            } else {
                Texto("Toca un evento para ver sus ventas por día, zona y canal, y exportarlas.", tam = 14.sp, color = piel.tintaSuave)
                filas.forEach { ev ->
                    Carta(Modifier.clickable(role = Role.Button, onClick = { onAbrir(ev) })) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = androidx.compose.ui.Alignment.Top) {
                            Texto(ev.titulo, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.SemiBold, maxLineas = 2)
                            Cifra(FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(ev.ocupacionPct)), 20.sp, piel.tinta)
                        }
                        Spacer(Modifier.height(Esp.S))
                        BarraRitmo(ev.avance, ev.ritmoEsperado.toFloat().takeIf { it > 0f && it < 1f && ritmoSeDice(ev.ritmoEsperado, ev.terminado, ev.vendidos, ev.capacidad) }, colorDeRiesgo(ev.riesgo))
                        Spacer(Modifier.height(Esp.Mini))
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                            Texto(
                                "${FormatoEquipo.entero(ev.vendidos)} de ${FormatoEquipo.entero(ev.capacidad)} · ${FormatoEquipo.pesos(ev.ingreso)}",
                                Modifier.weight(1f).padding(end = Esp.S),
                                tam = 14.sp,
                                color = piel.tintaSuave,
                                maxLineas = 2,
                            )
                            // «Al corriente» solo cuando compara algo (ver ritmoSeDice): agotado dice «Agotado» y sin meta de fecha, nada.
                            if (ritmoSeDice(ev.ritmoEsperado, ev.terminado, ev.vendidos, ev.capacidad)) EtiquetaDeRiesgo(ev.riesgo)
                            else if (!ev.terminado && ev.vendidos >= ev.capacidad) Etiquetita("Agotado", piel.exito)
                        }
                    }
                }
            }
            e.aviso?.let { AvisoDeActualizacion(it, e.actualizadoMs) }
        }
    }
}

@Composable
private fun CuponesDeReporte(carga: Carga<List<CuponDeReporte>>, cupones: List<CuponDeReporte>) {
    val piel = LocalPiel.current
    when (carga.estado) {
        is EstadoCarga.Fallo -> {
            TituloSeccion("Cupones")
            AvisoAmbar("No pudimos cargar los cupones. Jala hacia abajo para reintentar.")
        }
        EstadoCarga.Cargando -> Unit
        is EstadoCarga.Listo -> {
            if (cupones.isEmpty()) return
            TituloSeccion("Cupones")
            Carta {
                cupones.take(8).forEachIndexed { i, c ->
                    if (i > 0) Divisor(Modifier.padding(vertical = Esp.S))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(Modifier.weight(1f).padding(end = Esp.S)) {
                            Texto(c.codigo.ifBlank { c.nombre }, peso = FontWeight.SemiBold, maxLineas = 1)
                            if (c.nombre.isNotBlank() && c.nombre != c.codigo) Texto(c.nombre, tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
                        }
                        Texto(FormatoEquipo.pesos(c.ingresos), peso = FontWeight.SemiBold, maxLineas = 1, tabular = true)
                    }
                    val partes = buildList {
                        add(cuantos(c.ordenes, "orden", "órdenes"))
                        if (c.descuento > 0.0) add("descuento ${FormatoEquipo.pesos(c.descuento)}")
                        add(if (c.limite != null) "${c.usos} de ${c.limite} usos" else cuantos(c.usos, "uso", "usos"))
                    }
                    Texto(partes.joinToString(" · "), tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
                }
            }
        }
    }
}

@Composable
private fun ExportarReporte(
    periodo: PeriodoReporte,
    organizacion: String?,
    reporte: ReporteDeVentas,
    dias: List<mx.boletera.mobile.data.PuntoDeSerie>,
    eventos: List<RitmoEvento>,
    cupones: List<CuponDeReporte>,
    alSinSesion: () -> Unit,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, periodo)
    var nota by remember(periodo) { mutableStateOf<String?>(null) }
    BotonBT(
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
        estilo = EstiloBoton.Secundario,
        icono = Ph.Export,
        cargando = accion.trabajando,
    )
    MensajesDeAccion(accion)
    nota?.let { Texto(it, tam = 14.sp, color = LocalPiel.current.aviso) }
}

// ───────────────────────── Analítica de un evento ─────────────────────────

/** Ventas por día, embudo, canal, método de pago, zona y ocupación de un evento; con el CSV del servidor para compartir. */
@Composable
internal fun HojaAnaliticaDeEvento(
    evento: RitmoEvento,
    periodo: PeriodoReporte,
    orgApi: String?,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val piel = LocalPiel.current
    val clave = "${evento.id}|$periodo|$orgApi"
    val analitica = rememberCarga(clave, 0L, alSinSesion) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.analiticaDeEvento(evento.id, desde, hasta, orgApi)
    }
    val zonas = rememberCarga("zonas|$clave", 0L, alSinSesion) { negocio.ocupacionDeZonas(evento.id, orgApi) }
    val accion = rememberAccionEnHoja(alSinSesion, clave)
    var nota by remember(clave) { mutableStateOf<String?>(null) }

    HojaDeGestion(
        titulo = evento.titulo,
        subtitulo = "Analítica · ${periodo.frase}",
        onCerrar = onCerrar,
        fija = {
            BotonBT(
                "Exportar CSV",
                {
                    nota = null
                    alcance.launch {
                        accion.correr(null) {
                            val ahora = System.currentTimeMillis()
                            val (desde, hasta) = rangoDelPeriodo(periodo, ahora)
                            val bytes = negocio.analiticaCsv(evento.id, desde, hasta, orgApi)
                            nota = guardarYCompartirCsv(contexto, nombreArchivoAnalitica(evento.titulo, ahora), bytes)
                        }
                    }
                },
                estilo = EstiloBoton.Secundario,
                icono = Ph.Export,
                cargando = accion.trabajando,
            )
            MensajesDeAccion(accion)
            nota?.let { Texto(it, tam = 14.sp, color = piel.aviso) }
        },
    ) {
        CargaVista(
            carga = analitica,
            alReintentar = { alcance.launch { analitica.cargar() } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(180.dp), RoundedCornerShape(Radio.Tarjeta)) },
        ) { a -> AnaliticaDeEventoContenido(a, evento, periodo, zonas) }
    }
}

@Composable
private fun AnaliticaDeEventoContenido(a: AnaliticaDeEvento, evento: RitmoEvento, periodo: PeriodoReporte, zonas: Carga<List<OcupacionDeZona>>) {
    val piel = LocalPiel.current
    DosColumnas(
        izquierda = { m -> CifraDeReporte("Ventas", FormatoEquipo.pesos(a.ingresos), m, nota = a.metaIngresos?.let { "Meta ${FormatoEquipo.pesos(it)}" }) },
        derecha = { m ->
            // «Ventas» y «Boletos» son del MISMO periodo. Antes los boletos salían del mayor entre el periodo y el acumulado del
            // evento: con «Hoy» enseñaba los de toda la venta junto al dinero de hoy. El acumulado va como nota.
            val acumulado = "El evento lleva ${FormatoEquipo.entero(evento.vendidos)} de ${FormatoEquipo.entero(evento.capacidad)}"
            CifraDeReporte(
                "Boletos",
                FormatoEquipo.entero(a.boletos),
                m,
                nota = a.metaBoletos?.let { "Meta ${FormatoEquipo.entero(it)} · $acumulado" } ?: acumulado,
            )
        },
    )
    if (!a.hayVentas) {
        Texto("Este evento no tiene ventas en el periodo. Prueba con 30 días.", color = piel.tintaSuave)
    }
    val dias = rellenarDias(a.porDia, diasDelPeriodo(periodo, System.currentTimeMillis()))
    if (dias.size > 1 && a.hayVentas) {
        Carta {
            Texto("Ventas por día", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            BarrasPorDia(dias, color = piel.acento, pista = piel.borde, colorTexto = piel.tintaSuave)
        }
    }
    Carta {
        Texto("Embudo de venta", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
        FilaDato("Visitas a la ficha", FormatoEquipo.entero(a.embudo.visitas))
        FilaDato("Apartados", FormatoEquipo.entero(a.embudo.apartados))
        FilaDato("Órdenes", FormatoEquipo.entero(a.embudo.ordenes))
        FilaDato("Pagadas", FormatoEquipo.entero(a.embudo.pagadas), fuerte = true)
    }
    if (a.porCanal.isNotEmpty()) {
        Carta {
            Texto("Por canal", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            RepartoConBarras(a.porCanal, piel.acento)
        }
    }
    if (a.porMetodo.isNotEmpty()) {
        Carta {
            Texto("Por método de pago", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            RepartoConBarras(a.porMetodo, piel.acento)
        }
    }
    if (a.porZona.isNotEmpty()) {
        Carta {
            Texto("Ventas por zona", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            RepartoConBarras(a.porZona, piel.acento)
        }
    }
    val ocupacion = (zonas.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    if (ocupacion.isNotEmpty()) {
        Carta {
            Texto("Ocupación por zona", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                ocupacion.take(12).forEach { z ->
                    Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Texto(z.zona, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.Medium, maxLineas = 2)
                            Texto(FormatoEquipo.pctSuave(z.vendidos, z.total), peso = FontWeight.SemiBold, maxLineas = 1, tabular = true)
                        }
                        BarraAvance((z.ocupacionPct / 100.0).toFloat(), piel.acento)
                        val extra = if (z.apartados > 0) " · ${FormatoEquipo.entero(z.apartados)} apartados" else ""
                        Texto("${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.total)} vendidos$extra", tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
                    }
                }
                if (ocupacion.size > 12) Texto("y ${ocupacion.size - 12} zonas más", tam = 12.sp, color = piel.tintaSuave)
            }
        }
    }
}
