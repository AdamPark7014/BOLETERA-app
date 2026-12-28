package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EstadoDeRitmo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MatrizDeVentas
import mx.boletera.mobile.data.PromotorApi
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.VentasPorTipo
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.curvaDeRitmo
import mx.boletera.mobile.data.descripcionDeCurva
import mx.boletera.mobile.data.eventShareUrl
import mx.boletera.mobile.data.nombreArchivoVentas
import mx.boletera.mobile.data.fraseDeRitmo
import mx.boletera.mobile.data.ritmoPromotor
import mx.boletera.mobile.data.zonasOrdenadas
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.admin.AccionesDeEvento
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
import mx.boletera.mobile.ui.v4.V4CurvaDeRitmo
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4SobreColor
import mx.boletera.mobile.ui.v4.V4BarrasPorDia
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.v4DineroCompacto
import mx.boletera.mobile.ui.v4.ultimosDiasDeVentas
import androidx.compose.material3.Text
import androidx.compose.ui.text.style.TextOverflow

/** Cuántas zonas se ven sin abrir la lista completa. */
private const val ZONAS_VISIBLES = 5

/**
 * Ventas del evento: lo vendido en pesos en grande con su avance, las ventas por día, el ritmo, cada zona (la que más
 * deja primero), los tipos de comprador y «Gestionar» (venta en vivo, cupones, estado de cuenta, exportar). Los botones
 * «Ventas en CSV» y «Compartir evento» van al final de lo que se desplaza: fijos abajo tapaban la gráfica y el ritmo de venta
 * (diseño v4). Se refresca solo cada 30 s y al jalar.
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
    val scope = rememberCoroutineScope()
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
                ) { r -> ContenidoVentas(r, tipos, matriz, promotor, snackbar, gestion, accionesAlFinal = true) }
            }
        }
    }
}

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
        V4SobreColor("promotor") { TarjetaDeVendido(r) }

        // Lo primero que se mira después del dinero: cómo ha ido día por día (gráfica de los últimos 7 días).
        TituloSeccion("Ventas por día")
        VentasPorDiaV4(r)

        RitmoDeVenta(r)

        // Por zona, UNA sola sección: la que más deja primero; con ventas lleva el selector de canal, tipo o día (la «matriz de ventas»
        // de la web del promotor) y sin ellas la lista simple de siempre. Antes eran dos secciones («Por zona» y «Ventas por zona») con
        // lo mismo repetido.
        SeccionPorZona(matriz, r.zonas, r.id) { PorZona(r) }

        SeccionPorVender(r.zonas, r.id)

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
        Anillo(avance, c.brillo ?: ColorPromotor, c.bg2, Modifier.size(if (apilado) 132.dp else 120.dp), grosor = 12.dp) {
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
        Row {
            ConLetraAcotada {
                Text(FormatoEquipo.entero(t.vendidos), color = c.tx, style = V4Letra.FigL.copy(fontFeatureSettings = "tnum"), maxLines = 1, modifier = Modifier.alignByBaseline())
            }
            Spacer(Modifier.width(6.dp))
            Text(
                "de ${FormatoEquipo.entero(t.capacidad)}",
                color = c.tx2,
                style = V4Letra.Body.copy(fontSize = 16.sp, fontFeatureSettings = "tnum"),
                maxLines = 1,
                modifier = Modifier.alignByBaseline(),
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
            cifras = dias.map { v4DineroCompacto(it.ingreso) },
            rotulos = dias.map { if (it.esHoy) "hoy" else it.rotulo },
            resaltada = dias.lastIndex,
            color = ColorPromotor,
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
    // La curva por hora solo existe si el API ya manda `hourly` y hay algo que dibujar; si no, la tarjeta queda como siempre.
    val curva = remember(r) { curvaDeRitmo(r.porHora) }
    val ahora = System.currentTimeMillis()
    val cuando = FormatoEquipo.cuandoEmpieza(r.empieza, ahora, r.zona)
    Carta {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Texto("Ritmo de venta", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            curva?.estado?.let { ChipDeRitmo(it) }
        }
        if (curva != null) {
            Spacer(Modifier.height(Esp.S))
            V4CurvaDeRitmo(
                real = curva.real,
                esperado = curva.esperado,
                color = ColorPromotor,
                fondo = piel.superficie,
                descripcion = descripcionDeCurva(curva),
            )
            Spacer(Modifier.height(Esp.S))
            LeyendaDeRitmo()
            Divisor(Modifier.padding(vertical = Esp.S))
        }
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

/** «Adelantado», «En ritmo» o «Atrasado» frente a lo esperado a esta hora: punto de color y palabra, nunca solo color. */
@Composable
private fun ChipDeRitmo(estado: EstadoDeRitmo) {
    val c = LocalV4.current
    val (fondo, tinta) = when (estado) {
        EstadoDeRitmo.ADELANTADO -> c.okBg to c.ok
        EstadoDeRitmo.EN_RITMO -> c.bg2 to c.tx2
        EstadoDeRitmo.ATRASADO -> c.warnBg to c.warn
    }
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(tinta))
        Spacer(Modifier.width(6.dp))
        Text(estado.etiqueta, color = tinta, style = V4Letra.MetaStrong, maxLines = 1, softWrap = false)
    }
}

/** «Real» (línea llena) y «Esperado» (punteada): debajo de la curva, con lo que mide el eje. */
@Composable
private fun LeyendaDeRitmo() {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(18.dp).height(3.dp).clip(RoundedCornerShape(2.dp)).background(ColorPromotor))
        Spacer(Modifier.width(6.dp))
        Text("Real", color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 1, softWrap = false)
        Spacer(Modifier.width(16.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            repeat(2) { Box(Modifier.width(6.dp).height(2.dp).background(c.tx3)) }
        }
        Spacer(Modifier.width(6.dp))
        Text("Esperado", color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 1, softWrap = false)
    }
        Text("Boletos acumulados hoy", color = c.tx3, style = V4Letra.Meta.copy(fontSize = 13.sp))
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
    BarraAvance(z.avance, ColorPromotor)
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
                val cuando = FormatoEquipo.fechaEvento24ConZona(r.empieza, r.zona)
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
