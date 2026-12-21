package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MatrizDeVentas
import mx.boletera.mobile.data.PromotorApi
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.VentasPorTipo
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.eventShareUrl
import mx.boletera.mobile.data.nombreArchivoVentas
import mx.boletera.mobile.data.fraseDeRitmo
import mx.boletera.mobile.data.ritmoPromotor
import mx.boletera.mobile.data.zonasOrdenadas
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.admin.AccionesDeEvento
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.GestionDeEvento
import mx.boletera.mobile.ui.admin.BarraAvance
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.FilaDato
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.TituloSeccion
import mx.boletera.mobile.ui.admin.avisoZonasSinOrden
import mx.boletera.mobile.ui.admin.ingresoDeZonaEnFila
import mx.boletera.mobile.ui.admin.textoIngresoDelHero
import mx.boletera.mobile.ui.compartirTexto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.admin.Anillo
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BotonDeFila
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4BarrasPorDia
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.pesosCompactos
import mx.boletera.mobile.ui.v4.ultimosDiasDeVentas
import androidx.compose.material3.Text
import androidx.compose.ui.text.style.TextOverflow

/** Cuántas zonas se ven sin abrir la lista completa. */
private const val ZONAS_VISIBLES = 5

/**
 * Ventas del evento: lo vendido en pesos en grande con su avance, las ventas por día, el ritmo, cada zona (la que más
 * deja primero), los tipos de comprador y «Gestionar» (venta en vivo, cupones, estado de cuenta, exportar). Los botones
 * «Ventas en CSV» y «Compartir evento» quedan fijos abajo, a la vista aunque se desplace; con la letra grande o el
 * teléfono acostado no hay alto para fijarlos y van al final de lo que se desplaza. Se refresca solo cada 30 s y al jalar.
 */
@Composable
internal fun VentasPantalla(
    resumen: Carga<ResumenEvento>,
    tipos: Carga<VentasPorTipo>,
    matriz: Carga<MatrizDeVentas>,
    promotor: PromotorApi,
    snackbar: SnackbarHostState,
    /** La tarjeta del evento: va como primer elemento de lo que se desplaza, no fija (capataz r3, P3-G1). */
    encabezado: @Composable () -> Unit = {},
    /** El desplazamiento sube a quien lo creó: la barra fija del evento solo aparece cuando la tarjeta ya salió (PR-A4-01). */
    scroll: androidx.compose.foundation.ScrollState = rememberScrollState(),
    /** Venta en vivo, cupones, meta, estado de cuenta y exportar; null = sin esa sección. */
    gestion: GestionDeEvento? = null,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    val configuracion = LocalConfiguration.current
    val fija = botonesFijos(configuracion.screenHeightDp, LocalDensity.current.fontScale)
    val cargado = (resumen.estado as? EstadoCarga.Listo)?.dato
    Column(Modifier.fillMaxSize()) {
        PullTodo(
            refrescando = resumen.refrescando,
            // Al jalar se vuelve a pedir también lo de tipos de comprador (si aún no cargó, se queda como está).
            alJalar = {
                scope.launch { resumen.cargar(conIndicador = true) }
                scope.launch { tipos.cargar() }
                scope.launch { matriz.cargar() }
            },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .background(piel.fondo)
                    .verticalScroll(scroll)
                    .padding(horizontal = Esp.Margen)
                    // Aire bajo «Hola, …» (PR-A4-03): la tarjeta ya no queda pegada al saludo.
                    .padding(top = Esp.S, bottom = Esp.L),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                encabezado()
                CargaVista(
                    carga = resumen,
                    alReintentar = { scope.launch { resumen.cargar(conIndicador = true) } },
                    esqueleto = {
                        Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                            Esqueleto(Modifier.fillMaxWidth().height(184.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true)
                            Esqueleto(Modifier.fillMaxWidth().height(152.dp), RoundedCornerShape(Radio.Tarjeta))
                            Esqueleto(Modifier.fillMaxWidth().height(112.dp), RoundedCornerShape(Radio.Tarjeta))
                        }
                    },
                ) { r -> ContenidoVentas(r, tipos, matriz, promotor, snackbar, gestion, accionesAlFinal = !fija) }
            }
        }
        if (fija && cargado != null) {
            // Fijos: un filete y el fondo de la piel para que lo que pasa por debajo no se mezcle con los botones.
            Box(Modifier.fillMaxWidth().height(1.dp).background(piel.borde))
            Column(Modifier.fillMaxWidth().background(piel.fondo).padding(horizontal = Esp.Margen, vertical = Esp.S)) {
                AccionesDeVentas(cargado, promotor, snackbar)
            }
        }
    }
}

/** ¿Hay alto y letra normal para dejar los botones fijos abajo? Teléfono acostado o letra 1.3 o más: van al final de la lista. */
internal fun botonesFijos(altoDp: Int, fontScale: Float): Boolean = altoDp >= 600 && fontScale < MedidasEquipo.LETRA_TOPE

@Composable
private fun ContenidoVentas(
    r: ResumenEvento,
    tipos: Carga<VentasPorTipo>,
    matriz: Carga<MatrizDeVentas>,
    promotor: PromotorApi,
    snackbar: SnackbarHostState,
    gestion: GestionDeEvento?,
    accionesAlFinal: Boolean,
) {
    val piel = LocalPiel.current
    val t = r.totales
    val apagado = piel.sobreDestacado.copy(alpha = 0.78f)
    Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        // La tarjeta del diseño v4: el anillo de lo vendido, «Boletos vendidos 535 de 738» y «Disponibles»; debajo, lo cobrado en pesos
        // (sin centavos). El anillo se repite en Entradas, donde sí es lo principal, pero con las personas que ya entraron.
        TarjetaDeVendido(r)

        // Lo primero que se mira después del dinero: cómo ha ido día por día (gráfica de los últimos 7 días).
        TituloSeccion("Ventas por día")
        VentasPorDiaV4(r)

        RitmoDeVenta(r)

        // Por zona, UNA sola sección: la que más deja primero; con ventas lleva el selector de canal, tipo o día (la «matriz de ventas»
        // de la web del promotor) y sin ellas la lista simple de siempre. Antes eran dos secciones («Por zona» y «Ventas por zona») con
        // lo mismo repetido.
        SeccionPorZona(matriz, r.zonas, r.id) { PorZona(r) }

        // Adulto, niño, INAPAM…: solo con dos tipos o más y con ventas (ver SeccionTiposDeComprador).
        SeccionTiposDeComprador(tipos, r.id)

        if (gestion != null) {
            // El Promotor solo tiene reportes (el grupo ya se titula «Reportes»): sin un título de más.
            if (gestion.completo) TituloSeccion("Gestionar")
            AccionesDeEvento(gestion, r.id, r.titulo, t.vendidos, t.ingresoBoletos)
        }

        if (accionesAlFinal) AccionesDeVentas(r, promotor, snackbar)
    }
}

/** El resumen de arriba de Ventas (diseño v4): anillo con el % vendido, boletos vendidos de la capacidad, disponibles y lo cobrado. */
@Composable
private fun TarjetaDeVendido(r: ResumenEvento) {
    val c = LocalV4.current
    val t = r.totales
    val ingreso = textoIngresoDelHero(r)
    val avance = if (t.capacidad > 0) (t.vendidos.toFloat() / t.capacidad).coerceIn(0f, 1f) else 0f
    // Con letra grande el anillo y las cifras no caben lado a lado: el anillo pasa arriba.
    val apilado = LocalDensity.current.fontScale >= 1.3f
    val anillo: @Composable () -> Unit = {
        Anillo(avance, VerdePromotor, c.bg2, Modifier.size(if (apilado) 132.dp else 120.dp), grosor = 12.dp) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    FormatoEquipo.pctSuave(t.vendidos, t.capacidad).replace(' ', '\u00A0'),
                    color = c.tx,
                    style = V4Letra.FigM.copy(fontFeatureSettings = "tnum"),
                    maxLines = 1,
                )
                Text("vendido", color = c.tx2, style = V4Letra.Label)
            }
        }
    }
    val cifras: @Composable ColumnScope.() -> Unit = {
        Text("Boletos vendidos", color = c.tx2, style = V4Letra.Label.copy(fontSize = 15.sp))
        Row(verticalAlignment = Alignment.Bottom) {
            ConLetraAcotada {
                Text(FormatoEquipo.entero(t.vendidos), color = c.tx, style = V4Letra.FigL.copy(fontFeatureSettings = "tnum"), maxLines = 1)
            }
            Spacer(Modifier.width(6.dp))
            Text(
                "de ${FormatoEquipo.entero(t.capacidad)}",
                color = c.tx2,
                style = V4Letra.Body.copy(fontSize = 16.sp, fontFeatureSettings = "tnum"),
                maxLines = 1,
                modifier = Modifier.padding(bottom = 6.dp),
            )
        }
        V4Linea(Modifier.padding(vertical = 8.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Disponibles", color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp), modifier = Modifier.weight(1f))
            Text(FormatoEquipo.entero(t.disponibles), color = c.tx, style = V4Letra.FigM.copy(fontFeatureSettings = "tnum"), maxLines = 1)
        }
    }
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(Esp.L)) {
        if (apilado) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { anillo() }
            Spacer(Modifier.height(Esp.M))
            Column(content = cifras)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                anillo()
                Spacer(Modifier.width(Esp.L))
                Column(Modifier.weight(1f), content = cifras)
            }
        }
        Spacer(Modifier.height(Esp.M))
        V4Linea()
        Spacer(Modifier.height(Esp.M))
        // Lo cobrado: «Ingreso de boletos» (o «Cobrado por órdenes» si el API no separa el cargo por servicio).
        Text(ingreso.etiqueta, color = c.tx2, style = V4Letra.Label.copy(fontSize = 15.sp))
        TextoQueSeEncoge(
            if (t.ordenes == 0) ingreso.cifra else FormatoEquipo.pesos(t.ingresoBoletos, 0),
            BtLetra.MoneyXL.estilo,
            c.tx,
            Modifier.padding(top = Esp.Mini),
        )
        ingreso.segunda?.let {
            Text(it, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), modifier = Modifier.padding(top = Esp.Mini))
        }
    }
}

/**
 * «Ventas por día» (diseño v4): lo cobrado en los últimos 7 días y una barra por día (los que no vendieron quedan en cero), con la
 * cifra sobre cada barra y el día abajo; hoy en color pleno. Siempre lleva la gráfica, también con uno o dos días de venta.
 */
@Composable
private fun VentasPorDiaV4(r: ResumenEvento) {
    val c = LocalV4.current
    val ahora = System.currentTimeMillis()
    val dias = remember(r.dias, ahora / 3_600_000L) { ultimosDiasDeVentas(r.dias, ahora) }
    val ingreso = dias.sumOf { it.ingreso }
    val boletos = dias.sumOf { it.boletos }
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(Esp.L)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Text("Últimos 7 días", color = c.tx2, style = V4Letra.Label.copy(fontSize = 15.sp))
                ConLetraAcotada {
                    Text(FormatoEquipo.pesos(ingreso, 0), color = c.tx, style = V4Letra.FigL.copy(fontFeatureSettings = "tnum"), maxLines = 1)
                }
            }
            Text(
                FormatoEquipo.boletos(boletos),
                color = c.tx2,
                style = V4Letra.Body.copy(fontSize = 16.sp, fontFeatureSettings = "tnum"),
                maxLines = 1,
                modifier = Modifier.padding(start = Esp.S, bottom = 6.dp),
            )
        }
        Spacer(Modifier.height(Esp.M))
        V4BarrasPorDia(
            valores = dias.map { it.ingreso },
            cifras = dias.map { pesosCompactos(it.ingreso) },
            rotulos = dias.map { if (it.esHoy) "hoy" else it.rotulo },
            resaltada = dias.lastIndex,
            color = VerdePromotor,
            alto = 168.dp,
        )
        if (ingreso <= 0.0) {
            Spacer(Modifier.height(Esp.S))
            Text("Todavía no hay ventas por orden en estos días.", color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp))
        }
    }
}

/**
 * Cómo va la venta: hoy contra ayer (en boletos, sin porcentaje: hoy todavía no termina), el promedio de la
 * semana y, si sigue así, en cuántos días se acaba lo que falta.
 */
@Composable
private fun RitmoDeVenta(r: ResumenEvento) {
    val piel = LocalPiel.current
    val ritmo = remember(r) { ritmoPromotor(r, System.currentTimeMillis()) }
    val ahora = System.currentTimeMillis()
    val cuando = FormatoEquipo.cuandoEmpieza(r.empieza, ahora)
    Carta {
        Texto("Ritmo de venta", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
        FilaDato("Hoy, hasta ahora", FormatoEquipo.boletos(ritmo.boletosHoy), fuerte = true)
        FilaDato("Ayer, todo el día", FormatoEquipo.boletos(ritmo.boletosAyer))
        FilaDato(
            "Promedio de los últimos 7 días",
            if (ritmo.promedioSemana > 0.0) "${FormatoEquipo.entero(Math.round(ritmo.promedioSemana).toInt())} al día" else "Sin ventas",
        )
        val frase = fraseDeRitmo(r, ritmo, ahora, cuando)
        if (frase != null) {
            Divisor()
            Texto(
                frase,
                tam = 14.sp,
                color = piel.tintaSuave,
                modifier = Modifier.padding(top = Esp.S),
            )
        }
    }
}

private fun cuantos(n: Int, uno: String, varios: String) = if (n == 1) "1 $uno" else "$n $varios"

@Composable
private fun PorZona(r: ResumenEvento) {
    val piel = LocalPiel.current
    if (r.zonas.isEmpty()) {
        Carta { Texto("Este evento todavía no tiene zonas a la venta.", color = piel.tintaSuave) }
        return
    }
    val ordenadas = remember(r) { zonasOrdenadas(r.zonas) }
    var todas by rememberSaveable(r.id) { mutableStateOf(false) }
    val visibles = if (todas) ordenadas else ordenadas.take(ZONAS_VISIBLES)
    Carta {
        visibles.forEachIndexed { i, z ->
            if (i > 0) Divisor(Modifier.padding(vertical = if (z.vendidos == 0) Esp.S else Esp.S + 4.dp))
            // Una zona sin ventas no necesita barra ni dos renglones: con 45 zonas la lista abierta era un muro (PR-A4-15).
            if (z.vendidos == 0) FilaZonaSinVentas(z) else FilaZona(z)
        }
        avisoZonasSinOrden(r.zonas)?.let {
            Spacer(Modifier.height(Esp.S + Esp.Mini))
            Texto(it, color = piel.tintaSuave, tam = 14.sp)
        }
        if (ordenadas.size > ZONAS_VISIBLES) {
            Spacer(Modifier.height(Esp.S))
            // Botón con forma y flecha: antes era un texto suelto que no parecía tocable (PR-A4-15).
            BotonBT(
                if (todas) "Ver menos zonas" else "Ver las ${ordenadas.size} zonas",
                { todas = !todas },
                estilo = EstiloBoton.Secundario,
                icono = if (todas) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
            )
        }
    }
}

/** Una zona que todavía no vende: un solo renglón con el nombre y «Sin ventas». */
@Composable
private fun FilaZonaSinVentas(z: ZonaResumen) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().heightIn(min = 32.dp), verticalAlignment = Alignment.CenterVertically) {
        Texto(z.nombre, Modifier.weight(1f).padding(end = Esp.S), color = piel.tintaSuave, maxLineas = 2)
        Texto("Sin ventas", color = piel.tintaSuave, tam = 14.sp, maxLineas = 1)
    }
}

/** Una zona en dos renglones y su barra: nombre y %, barra, y «vendidos de aforo» con lo que dejó. */
@Composable
private fun FilaZona(z: ZonaResumen) {
    val piel = LocalPiel.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Texto(z.nombre, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.SemiBold, maxLineas = 1)
        Texto(FormatoEquipo.pctTexto(z.porcentaje), peso = FontWeight.Bold, tabular = true, maxLineas = 1)
    }
    Spacer(Modifier.height(Esp.S))
    BarraAvance(z.avance, VerdePromotor)
    Spacer(Modifier.height(Esp.Mini))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Texto(
            "${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.capacidad)}",
            color = piel.tintaSuave,
            tam = 14.sp,
            tabular = true,
            maxLineas = 1,
        )
        ingresoDeZonaEnFila(z)?.let {
            Texto(it, color = piel.tintaSuave, tam = 14.sp, tabular = true, maxLineas = 1)
        }
    }
}

/**
 * «Ventas en Excel» (baja el CSV y abre la hoja de compartir: sirve en cualquier Android) y «Compartir»
 * (el enlace público del evento). Los dos miden lo mismo.
 */
@Composable
private fun AccionesDeVentas(r: ResumenEvento, promotor: PromotorApi, snackbar: SnackbarHostState) {
    val contexto = LocalContext.current
    val scope = rememberCoroutineScope()
    var bajando by remember(r.id) { mutableStateOf(false) }
    // Con letra grande dos botones de media pantalla cortan su texto: se apilan, cada uno de todo el ancho.
    val apilados = LocalDensity.current.fontScale >= MedidasEquipo.LETRA_TOPE

    val botonExcel: @Composable (Modifier) -> Unit = { modificador ->
        V4BotonDeFila(
            // «CSV» y no «Excel»: es lo que se descarga (Excel lo abre igual); el nombre sale del título del evento (A6-PROMOTOR-11).
            "Ventas en CSV",
            {
                if (bajando) return@V4BotonDeFila
                bajando = true
                scope.launch {
                    try {
                        val bytes = promotor.ventasCsv(r.id)
                        val archivo = guardarCsv(
                            contexto,
                            nombreArchivoVentas(r.titulo, System.currentTimeMillis()),
                            bytes,
                        )
                        bajando = false
                        if (!compartirCsv(contexto, archivo)) {
                            snackbar.showSnackbar("No hay una app para mandar el archivo. Quedó en ${archivo.dondeQuedo}.")
                        } else if (archivo.dondeQuedo == "la carpeta Descargas") {
                            snackbar.showSnackbar("${archivo.nombre} también quedó en Descargas.")
                        }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        bajando = false
                        val error = clasificarError(e)
                        snackbar.showSnackbar(
                            if (error is ErrorEquipo.SinSenal) "Sin señal. No se pudo bajar el archivo."
                            else error.mensaje,
                        )
                    } finally {
                        bajando = false
                    }
                }
            },
            modificador,
            icono = V4GlEquipo.DownloadSimpleBold,
            cargando = bajando,
        )
    }
    val botonCompartir: @Composable (Modifier) -> Unit = { modificador ->
        V4BotonDeFila(
            // Comparte la ficha del evento (título, fecha, lugar y enlace), no el reporte de ventas: se dice (A6-PROMOTOR-12).
            "Compartir evento",
            {
                val slug = r.slug
                val cuando = FormatoEquipo.fechaEvento24(r.empieza)
                val texto = listOf(r.titulo, cuando, r.lugar).filter { it.isNotBlank() }.joinToString(" · ") +
                    (if (slug != null) "\n" + eventShareUrl(BuildConfig.WEB_BASE_URL, slug) else "")
                compartirTexto(contexto, r.titulo, texto)
            },
            modificador,
            principal = true,
            icono = V4GlEquipo.ShareNetworkBold,
        )
    }
    if (apilados) {
        Column(verticalArrangement = Arrangement.spacedBy(Esp.S), modifier = Modifier.fillMaxWidth()) {
            botonCompartir(Modifier.fillMaxWidth())
            botonExcel(Modifier.fillMaxWidth())
        }
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S + 4.dp), modifier = Modifier.fillMaxWidth()) {
            botonCompartir(Modifier.weight(1.2f))
            botonExcel(Modifier.weight(1f))
        }
    }
}
