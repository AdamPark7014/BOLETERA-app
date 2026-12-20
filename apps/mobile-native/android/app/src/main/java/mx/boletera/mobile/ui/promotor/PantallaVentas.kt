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
import mx.boletera.mobile.ui.admin.Anillo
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
import mx.boletera.mobile.ui.admin.VentasPorDia
import mx.boletera.mobile.ui.admin.avisoZonasSinOrden
import mx.boletera.mobile.ui.admin.ingresoDeZonaEnFila
import mx.boletera.mobile.ui.admin.textoIngresoDelHero
import mx.boletera.mobile.ui.compartirTexto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Radio

/** Cuántas zonas se ven sin abrir la lista completa. */
private const val ZONAS_VISIBLES = 5

/**
 * Ventas del evento: avance de venta, ritmo, cada zona (la que más deja primero), ventas por día y los
 * botones «Ventas en Excel» y «Compartir», cada uno de la mitad del ancho. Se refresca solo cada 30 s y al jalar.
 */
@Composable
internal fun VentasPantalla(
    resumen: Carga<ResumenEvento>,
    tipos: Carga<VentasPorTipo>,
    promotor: PromotorApi,
    snackbar: SnackbarHostState,
    /** La tarjeta del evento: va como primer elemento de lo que se desplaza, no fija (capataz r3, P3-G1). */
    encabezado: @Composable () -> Unit = {},
    /** El desplazamiento sube a quien lo creó: la barra fija del evento solo aparece cuando la tarjeta ya salió (PR-A4-01). */
    scroll: androidx.compose.foundation.ScrollState = rememberScrollState(),
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    PullTodo(
        refrescando = resumen.refrescando,
        // Al jalar se vuelve a pedir también lo de tipos de comprador (si aún no cargó, se queda como está).
        alJalar = {
            scope.launch { resumen.cargar(conIndicador = true) }
            scope.launch { tipos.cargar() }
        },
        modifier = Modifier.fillMaxSize(),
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
                        Esqueleto(Modifier.fillMaxWidth().height(232.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true)
                        Esqueleto(Modifier.fillMaxWidth().height(56.dp), RoundedCornerShape(Radio.Boton))
                        Esqueleto(Modifier.fillMaxWidth().height(152.dp), RoundedCornerShape(Radio.Tarjeta))
                    }
                },
            ) { r -> ContenidoVentas(r, tipos, promotor, snackbar) }
        }
    }
}

@Composable
private fun ContenidoVentas(r: ResumenEvento, tipos: Carga<VentasPorTipo>, promotor: PromotorApi, snackbar: SnackbarHostState) {
    val piel = LocalPiel.current
    val t = r.totales
    val apagado = piel.sobreDestacado.copy(alpha = 0.78f)
    Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        // Tarjeta verde oscuro: anillo de % vendido, vendidos y aforo, ingreso
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.destacado, RoundedCornerShape(Radio.Tarjeta))
                .padding(Esp.L),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Anillo(
                    progreso = if (t.capacidad > 0) t.vendidos.toFloat() / t.capacidad else 0f,
                    color = MentaPromotor,
                    pista = Color.White.copy(alpha = 0.16f),
                    modifier = Modifier.size(120.dp),
                    grosor = 12.dp,
                ) { Cifra(FormatoEquipo.pctSuave(t.vendidos, t.capacidad), 24.sp, Color.White) }
                Spacer(Modifier.width(Esp.L - Esp.S))
                Column(Modifier.weight(1f)) {
                    Texto("Boletos vendidos", color = apagado, tam = 14.sp)
                    Cifra(FormatoEquipo.entero(t.vendidos), 48.sp, Color.White)
                    Texto(
                        "de ${FormatoEquipo.entero(t.capacidad)} del aforo",
                        color = piel.sobreDestacado,
                        tam = 14.sp,
                        tabular = true,
                    )
                    Texto(
                        "Disponibles ${FormatoEquipo.entero(t.disponibles)}",
                        color = apagado,
                        tam = 14.sp,
                        tabular = true,
                    )
                }
            }
            Spacer(Modifier.height(Esp.M))
            Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.16f)))
            Spacer(Modifier.height(Esp.M - 2.dp))
            val ingreso = textoIngresoDelHero(r)
            Texto(ingreso.etiqueta, color = apagado, tam = 14.sp)
            Cifra(ingreso.cifra, 28.sp, Color.White)
            ingreso.segunda?.let {
                Texto(it, color = apagado, tam = 14.sp, modifier = Modifier.padding(top = Esp.Mini))
            }
        }

        RitmoDeVenta(r)

        AccionesDeVentas(r, promotor, snackbar)

        // Por zona: la que más deja, primero.
        TituloSeccion("Por zona")
        PorZona(r)

        // Adulto, niño, INAPAM…: solo con dos tipos o más y con ventas (ver SeccionTiposDeComprador).
        SeccionTiposDeComprador(tipos, r.id)

        TituloSeccion("Ventas por día")
        VentasPorDia(r, VerdePromotor)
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
        BotonBT(
            // «CSV» y no «Excel»: es lo que se descarga (Excel lo abre igual); el nombre sale del título del evento (A6-PROMOTOR-11).
            "Ventas en CSV",
            {
                if (bajando) return@BotonBT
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
            icono = Icons.Outlined.Download,
            cargando = bajando,
            anchoCompleto = false,
        )
    }
    val botonCompartir: @Composable (Modifier) -> Unit = { modificador ->
        BotonBT(
            // Comparte la ficha del evento (título, fecha, lugar y enlace), no el reporte de ventas: se dice (A6-PROMOTOR-12).
            "Compartir evento",
            {
                val slug = r.slug
                val cuando = FormatoEquipo.fechaEvento(r.empieza)
                val texto = listOf(r.titulo, cuando, r.lugar).filter { it.isNotBlank() }.joinToString(" · ") +
                    (if (slug != null) "\n" + eventShareUrl(BuildConfig.WEB_BASE_URL, slug) else "")
                compartirTexto(contexto, r.titulo, texto)
            },
            modificador,
            estilo = EstiloBoton.Secundario,
            icono = Icons.Outlined.Share,
            anchoCompleto = false,
        )
    }
    if (apilados) {
        Column(verticalArrangement = Arrangement.spacedBy(Esp.S), modifier = Modifier.fillMaxWidth()) {
            botonExcel(Modifier.fillMaxWidth())
            botonCompartir(Modifier.fillMaxWidth())
        }
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S + 4.dp), modifier = Modifier.fillMaxWidth()) {
            botonExcel(Modifier.weight(1f))
            botonCompartir(Modifier.weight(1f))
        }
    }
}
